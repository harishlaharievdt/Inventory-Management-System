import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import type {
  DashboardSummaryData,
  DateValuationPoint,
  IDashboardRepository,
  InventoryValuationData,
  ProductValuationItem,
} from '../src/modules/dashboard/dashboard.repository.js';
import type {
  InventoryValuationQuery,
  RecentTransactionsQuery,
  StockOverviewQuery,
} from '../src/modules/dashboard/dashboard.schema.js';
import { DashboardService } from '../src/modules/dashboard/dashboard.service.js';
import { FifoDecimal } from '../src/modules/inventory/fifo.service.js';
import type {
  GlobalInventorySummary,
  IInventoryQueryRepository,
  InventoryOverviewItem,
  ProductInventoryDetail,
} from '../src/modules/inventory/inventory.query.repository.js';
import type {
  IInventoryTxRepository,
  IInventoryUnitOfWork,
  InventoryBatchEntity,
  LockedProductRecord,
  SaleBatchAllocationEntity,
  TransactionEntity,
} from '../src/modules/inventory/inventory.repository.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import type {
  ListBatchesQuery,
  ListInventoryQuery,
  ListTransactionsQuery,
} from '../src/modules/inventory/inventory.validation.js';
import type {
  ITransactionsRepository,
  LedgerBatchAllocationItem,
  TransactionLedgerItem,
} from '../src/modules/transactions/transactions.repository.js';
import type { ListTransactionsLedgerQuery } from '../src/modules/transactions/transactions.schema.js';
import { TransactionsService } from '../src/modules/transactions/transactions.service.js';
import type { ApiErrorResponse, ApiSuccessResponse } from '../src/types/api.types.js';

interface SharedProduct extends LockedProductRecord {
  description: string | null;
}

class UnifiedInMemoryReadWriteStore
  implements
    IInventoryUnitOfWork,
    IInventoryQueryRepository,
    ITransactionsRepository,
    IDashboardRepository
{
  public products = new Map<string, SharedProduct>();
  public transactions = new Map<string, TransactionEntity>();
  public batches = new Map<string, InventoryBatchEntity>();
  public allocations: SaleBatchAllocationEntity[] = [];
  public processedEvents = new Map<string, string>();

  seedProduct(product: SharedProduct): void {
    this.products.set(product.id, product);
  }

  async runInTransaction<T>(fn: (txRepo: IInventoryTxRepository) => Promise<T>): Promise<T> {
    const txRepo: IInventoryTxRepository = {
      claimEvent: (eventId) => {
        if (this.processedEvents.has(eventId)) return Promise.resolve(false);
        this.processedEvents.set(eventId, 'PROCESSING');
        return Promise.resolve(true);
      },
      markEventProcessed: (eventId) => {
        this.processedEvents.set(eventId, 'PROCESSED');
        return Promise.resolve();
      },
      findTransactionByEventId: (eventId) => {
        for (const tx of this.transactions.values()) {
          if (tx.event_id === eventId) return Promise.resolve(tx);
        }
        return Promise.resolve(null);
      },
      lockProductByIdentifier: (identifier) => this.findProductByIdentifier(identifier),
      insertTransaction: (params) => {
        const tx: TransactionEntity = {
          id: crypto.randomUUID(),
          ...params,
          processed_at: new Date(),
        };
        this.transactions.set(tx.id, tx);
        return Promise.resolve(tx);
      },
      insertBatch: (params) => {
        const batch: InventoryBatchEntity = {
          id: crypto.randomUUID(),
          ...params,
          created_at: new Date(),
        };
        this.batches.set(batch.id, batch);
        return Promise.resolve(batch);
      },
      lockAvailableBatchesForProduct: (productUuid) => {
        return Promise.resolve(
          Array.from(this.batches.values())
            .filter((b) => b.product_id === productUuid && b.remaining_quantity > 0)
            .sort((a, b) => a.purchased_at.getTime() - b.purchased_at.getTime())
        );
      },
      updateBatchRemainingQuantity: (batchId, newRemaining) => {
        const batch = this.batches.get(batchId);
        if (batch) batch.remaining_quantity = newRemaining;
        return Promise.resolve();
      },
      insertSaleAllocations: (allocs) => {
        const inserted = allocs.map((a) => ({
          id: crypto.randomUUID(),
          ...a,
          created_at: new Date(),
        }));
        this.allocations.push(...inserted);
        return Promise.resolve(inserted);
      },
      getSaleAllocationsByTransactionId: (txId) =>
        Promise.resolve(this.allocations.filter((a) => a.sale_transaction_id === txId)),
    };

    return fn(txRepo);
  }

  findProductByIdentifier(identifier: string): Promise<LockedProductRecord | null> {
    for (const p of this.products.values()) {
      if (p.id === identifier || p.product_id === identifier) return Promise.resolve(p);
    }
    return Promise.resolve(null);
  }

  getActiveBatchesForProduct(productUuid: string): Promise<InventoryBatchEntity[]> {
    return Promise.resolve(
      Array.from(this.batches.values()).filter(
        (b) => b.product_id === productUuid && b.remaining_quantity > 0
      )
    );
  }

  listTransactions(query: ListTransactionsLedgerQuery): Promise<{
    items: TransactionLedgerItem[];
    total: number;
  }>;
  listTransactions(query: ListTransactionsQuery): Promise<{
    items: TransactionEntity[];
    total: number;
  }>;
  listTransactions(
    query: ListTransactionsLedgerQuery | ListTransactionsQuery
  ): Promise<{ items: Array<TransactionLedgerItem | TransactionEntity>; total: number }> {
    const ledgerMode = 'sort_by' in query;
    let items = Array.from(this.transactions.values());

    if (query.product_id) {
      const target = Array.from(this.products.values()).find(
        (p) => p.id === query.product_id || p.product_id === query.product_id
      );
      items = target ? items.filter((t) => t.product_id === target.id) : [];
    }

    if (query.transaction_type) {
      items = items.filter((t) => t.transaction_type === query.transaction_type);
    }

    if (ledgerMode && query.search) {
      const term = query.search.toLowerCase();
      items = items.filter((t) => {
        const p = this.products.get(t.product_id);
        return (
          t.event_id.toLowerCase().includes(term) ||
          t.id.toLowerCase().includes(term) ||
          (p?.product_id.toLowerCase().includes(term) ?? false) ||
          (p?.name.toLowerCase().includes(term) ?? false)
        );
      });
    }

    if (ledgerMode && query.start_date) {
      const startMs = new Date(query.start_date).getTime();
      items = items.filter((t) => t.occurred_at.getTime() >= startMs);
    }

    if (ledgerMode && query.end_date) {
      const endMs = new Date(query.end_date).getTime();
      items = items.filter((t) => t.occurred_at.getTime() <= endMs);
    }

    const sortBy = ledgerMode ? query.sort_by : 'occurred_at';
    const sortDir = ledgerMode && query.sort_order === 'asc' ? 1 : -1;

    items.sort((a, b) => {
      if (sortBy === 'quantity') return (a.quantity - b.quantity) * sortDir;
      if (sortBy === 'total_cost') {
        return new FifoDecimal(a.total_cost).cmp(new FifoDecimal(b.total_cost)) * sortDir;
      }
      if (sortBy === 'processed_at') {
        return (a.processed_at.getTime() - b.processed_at.getTime()) * sortDir;
      }
      return (a.occurred_at.getTime() - b.occurred_at.getTime()) * sortDir;
    });

    const total = items.length;
    const offset = (query.page - 1) * query.limit;
    const paged = items.slice(offset, offset + query.limit);

    if (!ledgerMode) {
      return Promise.resolve({ items: paged, total });
    }

    const ledgerItems: TransactionLedgerItem[] = paged.map((t) => this.toLedgerItem(t));
    return Promise.resolve({ items: ledgerItems, total });
  }

  private toLedgerItem(t: TransactionEntity): TransactionLedgerItem {
    const p = this.products.get(t.product_id)!;
    const allocs: LedgerBatchAllocationItem[] =
      t.transaction_type === 'sale'
        ? this.allocations
            .filter((a) => a.sale_transaction_id === t.id)
            .map((a) => ({
              ...a,
              purchased_at: this.batches.get(a.inventory_batch_id)?.purchased_at ?? null,
            }))
        : [];
    return {
      id: t.id,
      event_id: t.event_id,
      product: {
        id: p.id,
        product_id: p.product_id,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
      },
      transaction_type: t.transaction_type,
      quantity: t.quantity,
      occurred_at: t.occurred_at,
      processed_at: t.processed_at,
      fifo_total_cost: t.total_cost,
      allocations: allocs,
    };
  }

  getSaleAllocations(saleTransactionId: string): Promise<SaleBatchAllocationEntity[]> {
    return Promise.resolve(
      this.allocations.filter((a) => a.sale_transaction_id === saleTransactionId)
    );
  }

  findById(id: string): Promise<TransactionLedgerItem | null> {
    const tx = this.transactions.get(id);
    return Promise.resolve(tx ? this.toLedgerItem(tx) : null);
  }

  getAllocationsByTransactionId(id: string): Promise<{
    transaction: TransactionLedgerItem | null;
    allocations: LedgerBatchAllocationItem[];
  }> {
    const tx = this.transactions.get(id);
    if (!tx) return Promise.resolve({ transaction: null, allocations: [] });
    const item = this.toLedgerItem(tx);
    return Promise.resolve({ transaction: item, allocations: item.allocations });
  }

  private computeOverviewItems(): ProductInventoryDetail[] {
    return Array.from(this.products.values()).map((p) => {
      const activeBatches = Array.from(this.batches.values()).filter(
        (b) => b.product_id === p.id && b.remaining_quantity > 0
      );
      let qty = 0;
      let costDec = new FifoDecimal(0);
      for (const b of activeBatches) {
        qty += b.remaining_quantity;
        costDec = costDec.add(new FifoDecimal(b.unit_cost).mul(b.remaining_quantity));
      }
      const avgDec = qty > 0 ? costDec.div(qty) : new FifoDecimal(0);
      return {
        id: p.id,
        product_id: p.product_id,
        product_name: p.name,
        sku: p.sku,
        description: p.description,
        unit: p.unit,
        is_active: p.is_active,
        current_quantity: qty,
        total_inventory_cost: costDec.toFixed(4),
        average_cost_per_unit: avgDec.toFixed(4),
        active_batches_count: activeBatches.length,
      };
    });
  }

  listInventoryOverview(query: ListInventoryQuery): Promise<{
    items: InventoryOverviewItem[];
    total: number;
  }> {
    let items = this.computeOverviewItems();
    if (query.search) {
      const term = query.search.toLowerCase();
      items = items.filter(
        (i) =>
          i.product_id.toLowerCase().includes(term) ||
          i.product_name.toLowerCase().includes(term) ||
          i.sku.toLowerCase().includes(term)
      );
    }
    if (query.is_active !== undefined) {
      items = items.filter((i) => i.is_active === query.is_active);
    }
    if (query.in_stock_only) {
      items = items.filter((i) => i.current_quantity > 0);
    }

    const dir = query.sort_order === 'desc' ? -1 : 1;
    items.sort((a, b) => {
      if (query.sort_by === 'current_quantity') return (a.current_quantity - b.current_quantity) * dir;
      if (query.sort_by === 'total_inventory_cost') {
        return (
          new FifoDecimal(a.total_inventory_cost).cmp(new FifoDecimal(b.total_inventory_cost)) * dir
        );
      }
      if (query.sort_by === 'average_cost_per_unit') {
        return (
          new FifoDecimal(a.average_cost_per_unit).cmp(new FifoDecimal(b.average_cost_per_unit)) *
          dir
        );
      }
      if (query.sort_by === 'product_name') return a.product_name.localeCompare(b.product_name) * dir;
      return a.product_id.localeCompare(b.product_id) * dir;
    });

    const total = items.length;
    const offset = (query.page - 1) * query.limit;
    return Promise.resolve({ items: items.slice(offset, offset + query.limit), total });
  }

  getGlobalSummary(): Promise<GlobalInventorySummary> {
    const items = this.computeOverviewItems();
    let totalQty = 0;
    let totalCostDec = new FifoDecimal(0);
    let activeBatchesCount = 0;
    for (const item of items) {
      totalQty += item.current_quantity;
      totalCostDec = totalCostDec.add(new FifoDecimal(item.total_inventory_cost));
      activeBatchesCount += item.active_batches_count;
    }
    const avgDec = totalQty > 0 ? totalCostDec.div(totalQty) : new FifoDecimal(0);
    return Promise.resolve({
      total_products: items.length,
      active_products: items.filter((i) => i.is_active).length,
      in_stock_products: items.filter((i) => i.current_quantity > 0).length,
      total_current_quantity: totalQty,
      total_inventory_cost: totalCostDec.toFixed(4),
      average_cost_per_unit: avgDec.toFixed(4),
      active_batches_count: activeBatchesCount,
    });
  }

  getProductInventory(productIdentifier: string): Promise<ProductInventoryDetail | null> {
    const found = this.computeOverviewItems().find(
      (i) => i.id === productIdentifier || i.product_id === productIdentifier
    );
    return Promise.resolve(found ?? null);
  }

  listProductBatches(
    productUuid: string,
    query: ListBatchesQuery
  ): Promise<{ items: InventoryBatchEntity[]; total: number }> {
    let batches = Array.from(this.batches.values()).filter((b) => b.product_id === productUuid);
    if (!query.include_exhausted) {
      batches = batches.filter((b) => b.remaining_quantity > 0);
    }
    const dir = query.sort_order === 'desc' ? -1 : 1;
    batches.sort((a, b) => {
      if (query.sort_by === 'remaining_quantity') {
        return (a.remaining_quantity - b.remaining_quantity) * dir;
      }
      if (query.sort_by === 'unit_cost') {
        return new FifoDecimal(a.unit_cost).cmp(new FifoDecimal(b.unit_cost)) * dir;
      }
      if (query.sort_by === 'created_at') {
        return (a.created_at.getTime() - b.created_at.getTime()) * dir;
      }
      return (a.purchased_at.getTime() - b.purchased_at.getTime()) * dir;
    });
    const total = batches.length;
    const offset = (query.page - 1) * query.limit;
    return Promise.resolve({ items: batches.slice(offset, offset + query.limit), total });
  }

  async getSummary(): Promise<DashboardSummaryData> {
    const inv = await this.getGlobalSummary();
    const txs = Array.from(this.transactions.values());
    const purchases = txs.filter((t) => t.transaction_type === 'purchase');
    const sales = txs.filter((t) => t.transaction_type === 'sale');
    const purchaseTotal = purchases.reduce(
      (acc, t) => acc.add(new FifoDecimal(t.total_cost)),
      new FifoDecimal(0)
    );
    const saleTotal = sales.reduce(
      (acc, t) => acc.add(new FifoDecimal(t.total_cost)),
      new FifoDecimal(0)
    );

    return {
      ...inv,
      out_of_stock_products: Math.max(0, inv.total_products - inv.in_stock_products),
      total_transactions_count: txs.length,
      total_purchases_count: purchases.length,
      total_sales_count: sales.length,
      total_purchase_cost: purchaseTotal.toFixed(4),
      total_sale_fifo_cost: saleTotal.toFixed(4),
    };
  }

  async getStockOverview(query: StockOverviewQuery): Promise<InventoryOverviewItem[]> {
    const result = await this.listInventoryOverview({
      search: query.search,
      in_stock_only: query.in_stock_only,
      sort_by: query.sort_by,
      sort_order: query.sort_order,
      page: 1,
      limit: query.limit,
    });
    return result.items;
  }

  async getRecentTransactions(query: RecentTransactionsQuery): Promise<TransactionLedgerItem[]> {
    const result = await this.listTransactions({
      product_id: query.product_id,
      transaction_type: query.transaction_type,
      sort_by: 'occurred_at',
      sort_order: 'desc',
      page: 1,
      limit: query.limit,
    });
    return result.items;
  }

  getInventoryValuation(query: InventoryValuationQuery): Promise<InventoryValuationData> {
    let activeBatches = Array.from(this.batches.values()).filter((b) => b.remaining_quantity > 0);

    if (query.product_id) {
      const target = Array.from(this.products.values()).find(
        (p) => p.id === query.product_id || p.product_id === query.product_id
      );
      activeBatches = target ? activeBatches.filter((b) => b.product_id === target.id) : [];
    }
    if (query.start_date) {
      const startMs = new Date(query.start_date).getTime();
      activeBatches = activeBatches.filter((b) => b.purchased_at.getTime() >= startMs);
    }
    if (query.end_date) {
      const endMs = new Date(query.end_date).getTime();
      activeBatches = activeBatches.filter((b) => b.purchased_at.getTime() <= endMs);
    }

    let totalQty = 0;
    let totalCostDec = new FifoDecimal(0);
    const byProductMap = new Map<
      string,
      { qty: number; costDec: InstanceType<typeof FifoDecimal>; batches: number }
    >();
    const byDateMap = new Map<
      string,
      { batchCount: number; qty: number; valueDec: InstanceType<typeof FifoDecimal> }
    >();

    for (const b of activeBatches) {
      const batchVal = new FifoDecimal(b.unit_cost).mul(b.remaining_quantity);
      totalQty += b.remaining_quantity;
      totalCostDec = totalCostDec.add(batchVal);

      const pEntry = byProductMap.get(b.product_id) ?? {
        qty: 0,
        costDec: new FifoDecimal(0),
        batches: 0,
      };
      pEntry.qty += b.remaining_quantity;
      pEntry.costDec = pEntry.costDec.add(batchVal);
      pEntry.batches += 1;
      byProductMap.set(b.product_id, pEntry);

      const dateKey = b.purchased_at.toISOString().slice(0, 10);
      const dEntry = byDateMap.get(dateKey) ?? {
        batchCount: 0,
        qty: 0,
        valueDec: new FifoDecimal(0),
      };
      dEntry.batchCount += 1;
      dEntry.qty += b.remaining_quantity;
      dEntry.valueDec = dEntry.valueDec.add(batchVal);
      byDateMap.set(dateKey, dEntry);
    }

    const avgCostDec = totalQty > 0 ? totalCostDec.div(totalQty) : new FifoDecimal(0);

    const byProduct: ProductValuationItem[] = Array.from(byProductMap.entries()).map(
      ([productUuid, entry]) => {
        const p = this.products.get(productUuid)!;
        const avgDec = entry.qty > 0 ? entry.costDec.div(entry.qty) : new FifoDecimal(0);
        const shareDec = totalCostDec.gt(0)
          ? entry.costDec.div(totalCostDec).mul(100)
          : new FifoDecimal(0);
        return {
          id: p.id,
          product_id: p.product_id,
          product_name: p.name,
          sku: p.sku,
          unit: p.unit,
          is_active: p.is_active,
          current_quantity: entry.qty,
          total_inventory_cost: entry.costDec.toFixed(4),
          average_cost_per_unit: avgDec.toFixed(4),
          active_batches_count: entry.batches,
          share_percentage: shareDec.toFixed(2),
        };
      }
    );

    const byPurchaseDate: DateValuationPoint[] = Array.from(byDateMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, entry]) => ({
        date,
        batch_count: entry.batchCount,
        remaining_quantity: entry.qty,
        remaining_value: entry.valueDec.toFixed(4),
      }));

    return Promise.resolve({
      summary: {
        total_quantity: totalQty,
        total_inventory_cost: totalCostDec.toFixed(4),
        average_cost_per_unit: avgCostDec.toFixed(4),
        active_batches_count: activeBatches.length,
      },
      by_product: byProduct,
      by_purchase_date: byPurchaseDate,
    });
  }
}

describe('Phase 7 Inventory, Transactions & Dashboard REST APIs', () => {
  let server: http.Server;
  let baseUrl: string;
  let authToken: string;
  const store = new UnifiedInMemoryReadWriteStore();
  const invService = new InventoryService(store, store);
  let saleTxId = '';
  let purchaseTxId = '';

  beforeAll(async () => {
    store.seedProduct({
      id: crypto.randomUUID(),
      product_id: 'PRD001',
      name: 'Barcode Scanner',
      sku: 'SKU-001',
      description: 'Wireless scanner',
      unit: 'pcs',
      is_active: true,
    });
    store.seedProduct({
      id: crypto.randomUUID(),
      product_id: 'PRD002',
      name: 'Thermal Labels',
      sku: 'SKU-002',
      description: 'Roll of labels',
      unit: 'roll',
      is_active: true,
    });
    store.seedProduct({
      id: crypto.randomUUID(),
      product_id: 'PRD003',
      name: 'Packaging Tape',
      sku: 'SKU-003',
      description: null,
      unit: 'roll',
      is_active: true,
    });

    // Seed realistic purchases & FIFO sale
    const p1 = await invService.recordPurchase({
      product_id: 'PRD001',
      quantity: 50,
      unit_price: '100.00',
      occurred_at: '2026-12-01T10:00:00.000Z',
    });
    purchaseTxId = p1.transaction.id;

    await invService.recordPurchase({
      product_id: 'PRD001',
      quantity: 30,
      unit_price: '120.00',
      occurred_at: '2026-12-02T10:00:00.000Z',
    });
    await invService.recordPurchase({
      product_id: 'PRD002',
      quantity: 20,
      unit_price: '50.00',
      occurred_at: '2026-12-03T10:00:00.000Z',
    });

    const sale1 = await invService.recordSale({
      product_id: 'PRD001',
      quantity: 60,
      occurred_at: '2026-12-04T12:00:00.000Z',
    });
    saleTxId = sale1.transaction.id;

    authToken = jwt.sign({ sub: crypto.randomUUID(), username: 'analyst' }, env.JWT_SECRET, {
      expiresIn: '1h',
      issuer: 'inventory-management-api',
    });

    const app = createApp({
      inventoryService: invService,
      transactionsService: new TransactionsService(store),
      dashboardService: new DashboardService(store),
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

  it('requires authentication on inventory, transactions, and dashboard endpoints', async () => {
    const r1 = await fetch(`${baseUrl}/api/inventory`);
    const r2 = await fetch(`${baseUrl}/api/transactions`);
    const r3 = await fetch(`${baseUrl}/api/dashboard/summary`);
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(401);
  });

  it('GET /api/inventory supports overview, search, sorting, pagination, and Zod validation', async () => {
    const res = await fetch(
      `${baseUrl}/api/inventory?sort_by=total_inventory_cost&sort_order=desc&page=1&limit=2`,
      { headers: { authorization: `Bearer ${authToken}` } }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiSuccessResponse<{
      items: InventoryOverviewItem[];
      pagination: { total: number; page: number; limit: number };
    }>;
    expect(body.success).toBe(true);
    expect(body.data.pagination.total).toBe(3);
    expect(body.data.items).toHaveLength(2);
    expect(body.data.items[0]?.product_id).toBe('PRD001');
    expect(body.data.items[0]?.current_quantity).toBe(20);
    expect(body.data.items[0]?.total_inventory_cost).toBe('2400.0000');
    expect(body.data.items[0]?.average_cost_per_unit).toBe('120.0000');

    const searchRes = await fetch(`${baseUrl}/api/inventory?search=Thermal`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    const searchBody = (await searchRes.json()) as ApiSuccessResponse<{
      items: InventoryOverviewItem[];
    }>;
    expect(searchBody.data.items).toHaveLength(1);
    expect(searchBody.data.items[0]?.product_id).toBe('PRD002');

    // SQL-injection-like string in search query returns safely with 200 and 0 items
    const sqliRes = await fetch(
      `${baseUrl}/api/inventory?search=${encodeURIComponent("' OR 1=1; DROP TABLE products;--")}`,
      { headers: { authorization: `Bearer ${authToken}` } }
    );
    expect(sqliRes.status).toBe(200);

    const invalidQueryRes = await fetch(`${baseUrl}/api/inventory?sort_by=invalid_col`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(invalidQueryRes.status).toBe(400);
  });

  it('GET /api/inventory/summary, /:productId, and /:productId/batches return batch-derived totals', async () => {
    const summaryRes = await fetch(`${baseUrl}/api/inventory/summary`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(summaryRes.status).toBe(200);
    const summaryBody = (await summaryRes.json()) as ApiSuccessResponse<{
      summary: GlobalInventorySummary;
    }>;
    expect(summaryBody.data.summary.total_current_quantity).toBe(40);
    expect(summaryBody.data.summary.total_inventory_cost).toBe('3400.0000');
    expect(summaryBody.data.summary.average_cost_per_unit).toBe('85.0000');

    const detailRes = await fetch(`${baseUrl}/api/inventory/PRD001`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as ApiSuccessResponse<{
      inventory: ProductInventoryDetail;
    }>;
    expect(detailBody.data.inventory.current_quantity).toBe(20);

    const activeBatchesRes = await fetch(`${baseUrl}/api/inventory/PRD001/batches`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(activeBatchesRes.status).toBe(200);
    const activeBatchesBody = (await activeBatchesRes.json()) as ApiSuccessResponse<{
      items: InventoryBatchEntity[];
    }>;
    expect(activeBatchesBody.data.items).toHaveLength(1);

    const allBatchesRes = await fetch(
      `${baseUrl}/api/inventory/PRD001/batches?include_exhausted=true`,
      { headers: { authorization: `Bearer ${authToken}` } }
    );
    const allBatchesBody = (await allBatchesRes.json()) as ApiSuccessResponse<{
      items: InventoryBatchEntity[];
    }>;
    expect(allBatchesBody.data.items).toHaveLength(2);
  });

  it('GET /api/transactions, /:id, and /:id/allocations support filters, date range, sorting, and allocations', async () => {
    const listRes = await fetch(
      `${baseUrl}/api/transactions?product_id=PRD001&transaction_type=sale&start_date=2026-12-04&end_date=2026-12-04`,
      { headers: { authorization: `Bearer ${authToken}` } }
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as ApiSuccessResponse<{
      items: TransactionLedgerItem[];
      pagination: { total: number };
    }>;
    expect(listBody.data.items).toHaveLength(1);
    expect(listBody.data.items[0]?.fifo_total_cost).toBe('6200.0000');
    expect(listBody.data.items[0]?.allocations).toHaveLength(2);

    const invalidDateRes = await fetch(
      `${baseUrl}/api/transactions?start_date=2026-12-10&end_date=2026-12-01`,
      { headers: { authorization: `Bearer ${authToken}` } }
    );
    expect(invalidDateRes.status).toBe(400);
    const invalidBody = (await invalidDateRes.json()) as ApiErrorResponse;
    expect(invalidBody.success).toBe(false);

    const byIdRes = await fetch(`${baseUrl}/api/transactions/${saleTxId}`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(byIdRes.status).toBe(200);

    const allocsRes = await fetch(`${baseUrl}/api/transactions/${saleTxId}/allocations`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(allocsRes.status).toBe(200);
    const allocsBody = (await allocsRes.json()) as ApiSuccessResponse<{
      fifo_total_cost: string;
      allocations: LedgerBatchAllocationItem[];
    }>;
    expect(allocsBody.data.fifo_total_cost).toBe('6200.0000');
    expect(allocsBody.data.allocations).toHaveLength(2);

    const purchaseAllocsRes = await fetch(
      `${baseUrl}/api/transactions/${purchaseTxId}/allocations`,
      { headers: { authorization: `Bearer ${authToken}` } }
    );
    expect(purchaseAllocsRes.status).toBe(200);
    const purchaseAllocsBody = (await purchaseAllocsRes.json()) as ApiSuccessResponse<{
      allocations: LedgerBatchAllocationItem[];
    }>;
    expect(purchaseAllocsBody.data.allocations).toHaveLength(0);
  });

  it('GET /api/dashboard/* endpoints return summary, stock overview, recent transactions, and valuation', async () => {
    const dashSummaryRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(dashSummaryRes.status).toBe(200);
    const dashSummaryBody = (await dashSummaryRes.json()) as ApiSuccessResponse<{
      summary: DashboardSummaryData;
    }>;
    expect(dashSummaryBody.data.summary.total_products).toBe(3);
    expect(dashSummaryBody.data.summary.in_stock_products).toBe(2);
    expect(dashSummaryBody.data.summary.out_of_stock_products).toBe(1);
    expect(dashSummaryBody.data.summary.total_inventory_cost).toBe('3400.0000');
    expect(dashSummaryBody.data.summary.total_sale_fifo_cost).toBe('6200.0000');

    const stockRes = await fetch(`${baseUrl}/api/dashboard/stock-overview?limit=5`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(stockRes.status).toBe(200);
    const stockBody = (await stockRes.json()) as ApiSuccessResponse<{
      items: InventoryOverviewItem[];
    }>;
    expect(stockBody.data.items).toHaveLength(3);

    const recentRes = await fetch(`${baseUrl}/api/dashboard/recent-transactions?limit=2`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(recentRes.status).toBe(200);
    const recentBody = (await recentRes.json()) as ApiSuccessResponse<{
      items: TransactionLedgerItem[];
    }>;
    expect(recentBody.data.items).toHaveLength(2);
    expect(recentBody.data.items[0]?.id).toBe(saleTxId);

    const valRes = await fetch(`${baseUrl}/api/dashboard/inventory-valuation`, {
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(valRes.status).toBe(200);
    const valBody = (await valRes.json()) as ApiSuccessResponse<InventoryValuationData>;
    expect(valBody.data.summary.total_quantity).toBe(40);
    expect(valBody.data.summary.total_inventory_cost).toBe('3400.0000');
    expect(valBody.data.by_product).toHaveLength(2);
    expect(valBody.data.by_purchase_date).toHaveLength(2);
  });
});
