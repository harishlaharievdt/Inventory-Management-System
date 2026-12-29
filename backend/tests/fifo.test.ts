import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import {
  calculateFifoAllocation,
  calculateInventoryValuation,
} from '../src/modules/inventory/fifo.service.js';
import type {
  IInventoryTxRepository,
  IInventoryUnitOfWork,
  InventoryBatchEntity,
  LockedProductRecord,
  SaleBatchAllocationEntity,
  TransactionEntity,
} from '../src/modules/inventory/inventory.repository.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import type { ListTransactionsQuery } from '../src/modules/inventory/inventory.validation.js';
import type { ApiErrorResponse, ApiSuccessResponse } from '../src/types/api.types.js';

interface InMemoryDbState {
  products: Map<string, LockedProductRecord>;
  transactions: Map<string, TransactionEntity>;
  batches: Map<string, InventoryBatchEntity>;
  allocations: SaleBatchAllocationEntity[];
  processedEvents: Map<string, { event_type: string; status: string }>;
}

function cloneState(state: InMemoryDbState): InMemoryDbState {
  return {
    products: new Map(
      Array.from(state.products.entries()).map(([k, v]) => [k, { ...v }])
    ),
    transactions: new Map(
      Array.from(state.transactions.entries()).map(([k, v]) => [
        k,
        { ...v, occurred_at: new Date(v.occurred_at), processed_at: new Date(v.processed_at) },
      ])
    ),
    batches: new Map(
      Array.from(state.batches.entries()).map(([k, v]) => [
        k,
        { ...v, purchased_at: new Date(v.purchased_at), created_at: new Date(v.created_at) },
      ])
    ),
    allocations: state.allocations.map((a) => ({ ...a, created_at: new Date(a.created_at) })),
    processedEvents: new Map(
      Array.from(state.processedEvents.entries()).map(([k, v]) => [k, { ...v }])
    ),
  };
}

/**
 * Transactional in-memory UnitOfWork that serializes transactions (simulating PostgreSQL
 * row locks) and performs full state snapshot rollback when any error occurs mid-transaction.
 */
class InMemoryInventoryUnitOfWork implements IInventoryUnitOfWork {
  public state: InMemoryDbState = {
    products: new Map(),
    transactions: new Map(),
    batches: new Map(),
    allocations: [],
    processedEvents: new Map(),
  };

  private txChain: Promise<void> = Promise.resolve();
  public failOnInsertAllocations = false;

  seedProduct(product: LockedProductRecord): void {
    this.state.products.set(product.id, product);
  }

  async runInTransaction<T>(fn: (txRepo: IInventoryTxRepository) => Promise<T>): Promise<T> {
    let releaseLock!: () => void;
    const prev = this.txChain;
    this.txChain = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    await prev;

    const workingState = cloneState(this.state);

    const txRepo: IInventoryTxRepository = {
      claimEvent: (eventId, eventType) => {
        if (workingState.processedEvents.has(eventId)) {
          return Promise.resolve(false);
        }
        workingState.processedEvents.set(eventId, { event_type: eventType, status: 'PROCESSING' });
        return Promise.resolve(true);
      },

      markEventProcessed: (eventId) => {
        const entry = workingState.processedEvents.get(eventId);
        if (entry) {
          entry.status = 'PROCESSED';
        }
        return Promise.resolve();
      },

      findTransactionByEventId: (eventId) => {
        for (const tx of workingState.transactions.values()) {
          if (tx.event_id === eventId) return Promise.resolve(tx);
        }
        return Promise.resolve(null);
      },

      lockProductByIdentifier: (identifier) => {
        const byId = workingState.products.get(identifier);
        if (byId) return Promise.resolve(byId);
        for (const p of workingState.products.values()) {
          if (p.product_id === identifier) return Promise.resolve(p);
        }
        return Promise.resolve(null);
      },

      insertTransaction: (params) => {
        const entity: TransactionEntity = {
          id: crypto.randomUUID(),
          event_id: params.event_id,
          product_id: params.product_id,
          transaction_type: params.transaction_type,
          quantity: params.quantity,
          total_cost: params.total_cost,
          occurred_at: params.occurred_at,
          processed_at: new Date(),
        };
        workingState.transactions.set(entity.id, entity);
        return Promise.resolve(entity);
      },

      insertBatch: (params) => {
        const entity: InventoryBatchEntity = {
          id: crypto.randomUUID(),
          product_id: params.product_id,
          purchase_transaction_id: params.purchase_transaction_id,
          purchased_quantity: params.purchased_quantity,
          remaining_quantity: params.remaining_quantity,
          unit_cost: params.unit_cost,
          purchased_at: params.purchased_at,
          created_at: new Date(),
        };
        workingState.batches.set(entity.id, entity);
        return Promise.resolve(entity);
      },

      lockAvailableBatchesForProduct: (productUuid) => {
        const matching = Array.from(workingState.batches.values())
          .filter((b) => b.product_id === productUuid && b.remaining_quantity > 0)
          .sort((a, b) => {
            const pDiff = a.purchased_at.getTime() - b.purchased_at.getTime();
            if (pDiff !== 0) return pDiff;
            const cDiff = a.created_at.getTime() - b.created_at.getTime();
            if (cDiff !== 0) return cDiff;
            return a.id.localeCompare(b.id);
          });
        return Promise.resolve(matching);
      },

      updateBatchRemainingQuantity: (batchId, newRemainingQuantity, consumedQuantity) => {
        const batch = workingState.batches.get(batchId);
        if (!batch || batch.remaining_quantity < consumedQuantity || newRemainingQuantity < 0) {
          return Promise.reject(new Error('Negative or concurrent batch conflict'));
        }
        batch.remaining_quantity = newRemainingQuantity;
        return Promise.resolve();
      },

      insertSaleAllocations: (allocations) => {
        if (this.failOnInsertAllocations) {
          return Promise.reject(new Error('Simulated database error during allocation insert'));
        }
        const inserted: SaleBatchAllocationEntity[] = allocations.map((a) => ({
          id: crypto.randomUUID(),
          sale_transaction_id: a.sale_transaction_id,
          inventory_batch_id: a.inventory_batch_id,
          quantity_consumed: a.quantity_consumed,
          unit_cost: a.unit_cost,
          total_cost: a.total_cost,
          created_at: new Date(),
        }));
        workingState.allocations.push(...inserted);
        return Promise.resolve(inserted);
      },

      getSaleAllocationsByTransactionId: (saleTransactionId) => {
        return Promise.resolve(
          workingState.allocations.filter((a) => a.sale_transaction_id === saleTransactionId)
        );
      },
    };

    try {
      const result = await fn(txRepo);
      this.state = workingState;
      return result;
    } finally {
      // If fn threw, workingState is discarded (simulating ROLLBACK)
      releaseLock();
    }
  }

  findProductByIdentifier(identifier: string): Promise<LockedProductRecord | null> {
    const byId = this.state.products.get(identifier);
    if (byId) return Promise.resolve(byId);
    for (const p of this.state.products.values()) {
      if (p.product_id === identifier) return Promise.resolve(p);
    }
    return Promise.resolve(null);
  }

  getActiveBatchesForProduct(productUuid: string): Promise<InventoryBatchEntity[]> {
    return Promise.resolve(
      Array.from(this.state.batches.values())
        .filter((b) => b.product_id === productUuid && b.remaining_quantity > 0)
        .sort((a, b) => a.purchased_at.getTime() - b.purchased_at.getTime())
    );
  }

  async listTransactions(query: ListTransactionsQuery): Promise<{
    items: TransactionEntity[];
    total: number;
  }> {
    let items = Array.from(this.state.transactions.values());
    if (query.product_id) {
      const product = await this.findProductByIdentifier(query.product_id);
      if (!product) return { items: [], total: 0 };
      items = items.filter((t) => t.product_id === product.id);
    }
    if (query.transaction_type) {
      items = items.filter((t) => t.transaction_type === query.transaction_type);
    }
    items.sort((a, b) => b.occurred_at.getTime() - a.occurred_at.getTime());
    const total = items.length;
    const offset = (query.page - 1) * query.limit;
    return { items: items.slice(offset, offset + query.limit), total };
  }

  getSaleAllocations(saleTransactionId: string): Promise<SaleBatchAllocationEntity[]> {
    return Promise.resolve(
      this.state.allocations.filter((a) => a.sale_transaction_id === saleTransactionId)
    );
  }
}

function makeProduct(productCode = 'PRD001'): LockedProductRecord {
  return {
    id: crypto.randomUUID(),
    product_id: productCode,
    name: `Product ${productCode}`,
    sku: `SKU-${productCode}`,
    unit: 'pcs',
    is_active: true,
  };
}

describe('Phase 5 Pure FIFO Algorithm (decimal.js)', () => {
  it('handles single batch sale and decimal precision accurately', () => {
    const result = calculateFifoAllocation(
      [
        {
          id: 'batch-1',
          remaining_quantity: 30,
          unit_cost: '0.1000',
          purchased_at: new Date('2026-01-01T10:00:00Z'),
          created_at: new Date('2026-01-01T10:00:00Z'),
        },
      ],
      3
    );

    expect(result.totalConsumedQuantity).toBe(3);
    expect(result.totalSaleCost).toBe('0.3000');
    expect(result.remainingQuantity).toBe(27);
    expect(result.remainingInventoryCost).toBe('2.7000');
    expect(result.averageRemainingCost).toBe('0.1000');
    expect(result.allocations).toHaveLength(1);
    expect(result.allocations[0]?.quantity_consumed).toBe(3);
  });

  it('handles 3-batch sale (50@100, 30@120, 20@150, sell 60) with exact FIFO cost', () => {
    const result = calculateFifoAllocation(
      [
        {
          id: 'b3',
          remaining_quantity: 20,
          unit_cost: '150.0000',
          purchased_at: new Date('2026-01-03T10:00:00Z'),
          created_at: new Date('2026-01-03T10:00:00Z'),
        },
        {
          id: 'b1',
          remaining_quantity: 50,
          unit_cost: '100.0000',
          purchased_at: new Date('2026-01-01T10:00:00Z'),
          created_at: new Date('2026-01-01T10:00:00Z'),
        },
        {
          id: 'b2',
          remaining_quantity: 30,
          unit_cost: '120.0000',
          purchased_at: new Date('2026-01-02T10:00:00Z'),
          created_at: new Date('2026-01-02T10:00:00Z'),
        },
      ],
      60
    );

    expect(result.allocations).toHaveLength(2);
    expect(result.allocations[0]?.inventory_batch_id).toBe('b1');
    expect(result.allocations[0]?.quantity_consumed).toBe(50);
    expect(result.allocations[0]?.total_cost).toBe('5000.0000');
    expect(result.allocations[1]?.inventory_batch_id).toBe('b2');
    expect(result.allocations[1]?.quantity_consumed).toBe(10);
    expect(result.allocations[1]?.total_cost).toBe('1200.0000');
    expect(result.totalSaleCost).toBe('6200.0000');
    expect(result.remainingQuantity).toBe(40);
    expect(result.remainingInventoryCost).toBe('5400.0000');
    expect(result.averageRemainingCost).toBe('135.0000');
  });

  it('breaks timestamp ties deterministically using created_at then id ASC', () => {
    const samePurchasedAt = new Date('2026-01-01T10:00:00Z');
    const sameCreatedAt = new Date('2026-01-01T10:00:01Z');
    const result = calculateFifoAllocation(
      [
        {
          id: 'batch-b',
          remaining_quantity: 10,
          unit_cost: '200.0000',
          purchased_at: samePurchasedAt,
          created_at: sameCreatedAt,
        },
        {
          id: 'batch-a',
          remaining_quantity: 10,
          unit_cost: '100.0000',
          purchased_at: samePurchasedAt,
          created_at: sameCreatedAt,
        },
      ],
      5
    );

    expect(result.allocations[0]?.inventory_batch_id).toBe('batch-a');
    expect(result.totalSaleCost).toBe('500.0000');
  });
});

describe('Phase 5 Transactional Inventory Service Tests', () => {
  it('1 & 3. Single batch sale and partial batch consumption', async () => {
    const uow = new InMemoryInventoryUnitOfWork();
    const service = new InventoryService(uow);
    const product = makeProduct('PRD001');
    uow.seedProduct(product);

    await service.recordPurchase({
      product_id: 'PRD001',
      quantity: 50,
      unit_price: '100.0000',
      occurred_at: '2026-01-01T10:00:00Z',
    });

    const sale = await service.recordSale({
      product_id: 'PRD001',
      quantity: 15,
      occurred_at: '2026-01-02T10:00:00Z',
    });

    expect(sale.transaction.total_cost).toBe('1500.0000');
    expect(sale.allocations).toHaveLength(1);
    expect(sale.allocations[0]?.quantity_consumed).toBe(15);
    expect(sale.inventorySummary.totalQuantity).toBe(35);
    expect(sale.inventorySummary.totalValue).toBe('3500.0000');
    expect(sale.inventorySummary.averageUnitCost).toBe('100.0000');
  });

  it('2 & 4. Multiple batch sale and exact batch exhaustion', async () => {
    const uow = new InMemoryInventoryUnitOfWork();
    const service = new InventoryService(uow);
    const product = makeProduct('PRD002');
    uow.seedProduct(product);

    await service.recordPurchase({
      product_id: 'PRD002',
      quantity: 50,
      unit_price: '100.0000',
      occurred_at: '2026-01-01T10:00:00Z',
    });
    await service.recordPurchase({
      product_id: 'PRD002',
      quantity: 30,
      unit_price: '120.0000',
      occurred_at: '2026-01-02T10:00:00Z',
    });
    await service.recordPurchase({
      product_id: 'PRD002',
      quantity: 20,
      unit_price: '150.0000',
      occurred_at: '2026-01-03T10:00:00Z',
    });

    // Exhaust batch 1 (50) and take 10 from batch 2
    const sale1 = await service.recordSale({
      product_id: 'PRD002',
      quantity: 60,
      occurred_at: '2026-01-04T10:00:00Z',
    });

    expect(sale1.transaction.total_cost).toBe('6200.0000');
    expect(sale1.allocations).toHaveLength(2);
    expect(sale1.inventorySummary.totalQuantity).toBe(40);
    expect(sale1.inventorySummary.totalValue).toBe('5400.0000');
    expect(sale1.inventorySummary.averageUnitCost).toBe('135.0000');

    // Exact exhaustion of all remaining stock (40)
    const sale2 = await service.recordSale({
      product_id: 'PRD002',
      quantity: 40,
      occurred_at: '2026-01-05T10:00:00Z',
    });

    expect(sale2.transaction.total_cost).toBe('5400.0000');
    expect(sale2.inventorySummary.totalQuantity).toBe(0);
    expect(sale2.inventorySummary.totalValue).toBe('0.0000');
    expect(sale2.inventorySummary.averageUnitCost).toBe('0.0000');
  });

  it('5. Rejects sale when stock is insufficient and never creates negative inventory', async () => {
    const uow = new InMemoryInventoryUnitOfWork();
    const service = new InventoryService(uow);
    const product = makeProduct('PRD003');
    uow.seedProduct(product);

    await service.recordPurchase({
      product_id: 'PRD003',
      quantity: 10,
      unit_price: '50.0000',
      occurred_at: '2026-01-01T10:00:00Z',
    });

    await expect(
      service.recordSale({ product_id: 'PRD003', quantity: 11 })
    ).rejects.toThrow(/Insufficient stock/);

    const summary = await service.getProductInventorySummary('PRD003');
    expect(summary.summary.totalQuantity).toBe(10);
    expect(uow.state.allocations).toHaveLength(0);
  });

  it('6. Multiple consecutive sales maintain exact cumulative FIFO cost', async () => {
    const uow = new InMemoryInventoryUnitOfWork();
    const service = new InventoryService(uow);
    const product = makeProduct('PRD004');
    uow.seedProduct(product);

    await service.recordPurchase({
      product_id: 'PRD004',
      quantity: 20,
      unit_price: '10.0000',
      occurred_at: '2026-01-01T10:00:00Z',
    });
    await service.recordPurchase({
      product_id: 'PRD004',
      quantity: 20,
      unit_price: '20.0000',
      occurred_at: '2026-01-02T10:00:00Z',
    });

    const s1 = await service.recordSale({ product_id: 'PRD004', quantity: 12 });
    const s2 = await service.recordSale({ product_id: 'PRD004', quantity: 15 }); // 8@10 + 7@20 = 220
    const s3 = await service.recordSale({ product_id: 'PRD004', quantity: 5 }); // 5@20 = 100

    expect(s1.transaction.total_cost).toBe('120.0000');
    expect(s2.transaction.total_cost).toBe('220.0000');
    expect(s3.transaction.total_cost).toBe('100.0000');

    const summary = await service.getProductInventorySummary('PRD004');
    expect(summary.summary.totalQuantity).toBe(8);
    expect(summary.summary.totalValue).toBe('160.0000');
    expect(summary.summary.averageUnitCost).toBe('20.0000');
  });

  it('7. Concurrent sales are serialized safely without overselling or negative stock', async () => {
    const uow = new InMemoryInventoryUnitOfWork();
    const service = new InventoryService(uow);
    const product = makeProduct('PRD005');
    uow.seedProduct(product);

    await service.recordPurchase({
      product_id: 'PRD005',
      quantity: 100,
      unit_price: '25.0000',
      occurred_at: '2026-01-01T10:00:00Z',
    });

    // 10 concurrent sales of 15 units each = 150 requested against 100 available
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => service.recordSale({ product_id: 'PRD005', quantity: 15 }))
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(6);
    expect(rejected).toHaveLength(4);

    const summary = await service.getProductInventorySummary('PRD005');
    expect(summary.summary.totalQuantity).toBe(10);
    expect(summary.summary.totalValue).toBe('250.0000');

    const batchValuation = calculateInventoryValuation(summary.activeBatches);
    expect(batchValuation.totalQuantity).toBe(10);
  });

  it('8. Duplicate event_id processing is idempotent for both purchases and sales', async () => {
    const uow = new InMemoryInventoryUnitOfWork();
    const service = new InventoryService(uow);
    const product = makeProduct('PRD006');
    uow.seedProduct(product);

    const purchaseEvt = 'evt-purchase-unique-001';
    const p1 = await service.recordPurchase({
      event_id: purchaseEvt,
      product_id: 'PRD006',
      quantity: 30,
      unit_price: '40.0000',
    });
    const p2 = await service.recordPurchase({
      event_id: purchaseEvt,
      product_id: 'PRD006',
      quantity: 30,
      unit_price: '40.0000',
    });

    expect(p1.duplicate).toBe(false);
    expect(p2.duplicate).toBe(true);
    expect(p2.transaction.id).toBe(p1.transaction.id);

    const saleEvt = 'evt-sale-unique-001';
    const [s1, s2] = await Promise.all([
      service.recordSale({ event_id: saleEvt, product_id: 'PRD006', quantity: 10 }),
      service.recordSale({ event_id: saleEvt, product_id: 'PRD006', quantity: 10 }),
    ]);

    expect([s1.duplicate, s2.duplicate].filter(Boolean)).toHaveLength(1);

    const summary = await service.getProductInventorySummary('PRD006');
    expect(summary.summary.totalQuantity).toBe(20);
  });

  it('9. Rolls back all batch updates, transactions, and event claims on database error', async () => {
    const uow = new InMemoryInventoryUnitOfWork();
    const service = new InventoryService(uow);
    const product = makeProduct('PRD007');
    uow.seedProduct(product);

    await service.recordPurchase({
      product_id: 'PRD007',
      quantity: 40,
      unit_price: '80.0000',
    });

    uow.failOnInsertAllocations = true;

    await expect(
      service.recordSale({
        event_id: 'evt-will-rollback',
        product_id: 'PRD007',
        quantity: 20,
      })
    ).rejects.toThrow(/Simulated database error/);

    // Everything must remain completely untouched after rollback
    const summary = await service.getProductInventorySummary('PRD007');
    expect(summary.summary.totalQuantity).toBe(40);
    expect(summary.summary.totalValue).toBe('3200.0000');
    expect(uow.state.allocations).toHaveLength(0);
    expect(uow.state.transactions.size).toBe(1);
    expect(uow.state.processedEvents.has('evt-will-rollback')).toBe(false);

    // Retry with same event_id succeeds once DB recovers
    uow.failOnInsertAllocations = false;
    const retrySale = await service.recordSale({
      event_id: 'evt-will-rollback',
      product_id: 'PRD007',
      quantity: 20,
    });
    expect(retrySale.duplicate).toBe(false);
    expect(retrySale.inventorySummary.totalQuantity).toBe(20);
  });
});

describe('Phase 5 Inventory HTTP API Integration', () => {
  let server: http.Server;
  let baseUrl: string;
  let authToken: string;
  const uow = new InMemoryInventoryUnitOfWork();

  beforeAll(async () => {
    uow.seedProduct(makeProduct('PRD100'));
    authToken = jwt.sign({ sub: crypto.randomUUID(), username: 'tester' }, env.JWT_SECRET, {
      expiresIn: '1h',
      issuer: 'inventory-management-api',
    });

    const app = createApp({
      inventoryService: new InventoryService(uow),
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (address && typeof address === 'object') {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });

  it('executes purchase, FIFO sale, summary, ledger, and allocations endpoints', async () => {
    const p1 = await fetch(`${baseUrl}/api/inventory/purchases`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        product_id: 'PRD100',
        quantity: 20,
        unit_price: '100.5000',
        occurred_at: '2026-01-01T10:00:00Z',
      }),
    });
    expect(p1.status).toBe(201);

    const s1 = await fetch(`${baseUrl}/api/inventory/sales`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        product_id: 'PRD100',
        quantity: 5,
        occurred_at: '2026-01-02T10:00:00Z',
      }),
    });
    expect(s1.status).toBe(201);
    const saleBody = (await s1.json()) as ApiSuccessResponse<{
      transaction: TransactionEntity;
      allocations: SaleBatchAllocationEntity[];
      inventorySummary: { totalQuantity: number; totalValue: string; averageUnitCost: string };
    }>;
    expect(saleBody.data.transaction.total_cost).toBe('502.5000');
    expect(saleBody.data.inventorySummary.totalQuantity).toBe(15);
    expect(saleBody.data.inventorySummary.totalValue).toBe('1507.5000');

    const badSale = await fetch(`${baseUrl}/api/inventory/sales`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ product_id: 'PRD100', quantity: -5 }),
    });
    expect(badSale.status).toBe(400);
    const badBody = (await badSale.json()) as ApiErrorResponse;
    expect(badBody.success).toBe(false);

    const summaryRes = await fetch(`${baseUrl}/api/inventory/products/PRD100/summary`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(summaryRes.status).toBe(200);

    const txRes = await fetch(`${baseUrl}/api/inventory/transactions?product_id=PRD100`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(txRes.status).toBe(200);

    const allocRes = await fetch(
      `${baseUrl}/api/inventory/sales/${saleBody.data.transaction.id}/allocations`,
      { headers: { authorization: `Bearer ${authToken}` } }
    );
    expect(allocRes.status).toBe(200);
  });
});
