import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { RecordMetadata } from 'kafkajs';
import {
  InventoryKafkaConsumer,
  type IDlqRecorder,
} from '../src/kafka/consumer.js';
import type { InventoryKafkaEvent } from '../src/kafka/event.types.js';
import {
  InvalidKafkaEventError,
  parseInventoryEvent,
} from '../src/kafka/event.validation.js';
import {
  InventoryKafkaProducer,
  type IKafkaProducerTransport,
} from '../src/kafka/producer.js';
import { INVENTORY_TOPICS } from '../src/kafka/topics.js';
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

interface SentRecord {
  topic: string;
  acks: number;
  messages: Array<{ key: string; value: string; headers?: Record<string, string> }>;
}

class FakeProducerTransport implements IKafkaProducerTransport {
  public connected = false;
  public disconnected = false;
  public shouldFailConnect = false;
  public sentRecords: SentRecord[] = [];

  connect(): Promise<void> {
    if (this.shouldFailConnect) {
      return Promise.reject(new Error('Broker connection refused'));
    }
    this.connected = true;
    return Promise.resolve();
  }

  send(record: SentRecord): Promise<RecordMetadata[]> {
    this.sentRecords.push(record);
    return Promise.resolve([
      {
        topicName: record.topic,
        partition: 0,
        errorCode: 0,
        baseOffset: String(this.sentRecords.length - 1),
      },
    ]);
  }

  disconnect(): Promise<void> {
    this.disconnected = true;
    this.connected = false;
    return Promise.resolve();
  }
}

class TestInventoryUnitOfWork implements IInventoryUnitOfWork {
  public products = new Map<string, LockedProductRecord>();
  public transactions = new Map<string, TransactionEntity>();
  public batches = new Map<string, InventoryBatchEntity>();
  public allocations: SaleBatchAllocationEntity[] = [];
  public processedEvents = new Map<string, { event_type: string; status: string }>();
  public failTransientCount = 0;

  seedProduct(product: LockedProductRecord): void {
    this.products.set(product.id, product);
  }

  async runInTransaction<T>(fn: (txRepo: IInventoryTxRepository) => Promise<T>): Promise<T> {
    if (this.failTransientCount > 0) {
      this.failTransientCount -= 1;
      throw new Error('ECONNREFUSED: Temporary PostgreSQL outage');
    }

    const txRepo: IInventoryTxRepository = {
      claimEvent: (eventId, eventType) => {
        if (this.processedEvents.has(eventId)) return Promise.resolve(false);
        this.processedEvents.set(eventId, { event_type: eventType, status: 'PROCESSING' });
        return Promise.resolve(true);
      },
      markEventProcessed: (eventId) => {
        const entry = this.processedEvents.get(eventId);
        if (entry) entry.status = 'PROCESSED';
        return Promise.resolve();
      },
      findTransactionByEventId: (eventId) => {
        for (const tx of this.transactions.values()) {
          if (tx.event_id === eventId) return Promise.resolve(tx);
        }
        return Promise.resolve(null);
      },
      lockProductByIdentifier: (identifier) => {
        const byId = this.products.get(identifier);
        if (byId) return Promise.resolve(byId);
        for (const p of this.products.values()) {
          if (p.product_id === identifier) return Promise.resolve(p);
        }
        return Promise.resolve(null);
      },
      insertTransaction: (params) => {
        const tx: TransactionEntity = {
          id: crypto.randomUUID(),
          event_id: params.event_id,
          product_id: params.product_id,
          transaction_type: params.transaction_type,
          quantity: params.quantity,
          total_cost: params.total_cost,
          occurred_at: params.occurred_at,
          processed_at: new Date(),
        };
        this.transactions.set(tx.id, tx);
        return Promise.resolve(tx);
      },
      insertBatch: (params) => {
        const batch: InventoryBatchEntity = {
          id: crypto.randomUUID(),
          product_id: params.product_id,
          purchase_transaction_id: params.purchase_transaction_id,
          purchased_quantity: params.purchased_quantity,
          remaining_quantity: params.remaining_quantity,
          unit_cost: params.unit_cost,
          purchased_at: params.purchased_at,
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
      getSaleAllocationsByTransactionId: (txId) => {
        return Promise.resolve(this.allocations.filter((a) => a.sale_transaction_id === txId));
      },
    };

    try {
      return await fn(txRepo);
    } catch (err) {
      // Remove PROCESSING claim on rollback if not yet PROCESSED
      for (const [key, val] of this.processedEvents.entries()) {
        if (val.status === 'PROCESSING') {
          this.processedEvents.delete(key);
        }
      }
      throw err;
    }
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

  listTransactions(_query: ListTransactionsQuery): Promise<{
    items: TransactionEntity[];
    total: number;
  }> {
    return Promise.resolve({ items: Array.from(this.transactions.values()), total: this.transactions.size });
  }

  getSaleAllocations(saleTransactionId: string): Promise<SaleBatchAllocationEntity[]> {
    return Promise.resolve(
      this.allocations.filter((a) => a.sale_transaction_id === saleTransactionId)
    );
  }
}

describe('Phase 6 Kafka Event Contract Validation', () => {
  it('validates purchase and sale event contracts using Zod', () => {
    const purchase = parseInventoryEvent(
      JSON.stringify({
        event_id: crypto.randomUUID(),
        event_version: 1,
        product_id: 'PRD001',
        event_type: 'purchase',
        quantity: 50,
        unit_price: '100.00',
        timestamp: '2026-12-28T10:00:00.000Z',
      })
    );
    expect(purchase.event_type).toBe('purchase');
    if (purchase.event_type === 'purchase') {
      expect(purchase.unit_price).toBe('100.0000');
    }

    const sale = parseInventoryEvent(
      JSON.stringify({
        event_id: crypto.randomUUID(),
        event_version: 1,
        product_id: 'PRD001',
        event_type: 'sale',
        quantity: 20,
        timestamp: '2026-12-28T11:00:00.000Z',
      })
    );
    expect(sale.event_type).toBe('sale');
    expect(sale.quantity).toBe(20);
  });

  it('accepts assignment PDF event format without event_id or event_version using deterministic fallback', async () => {
    const uow = new TestInventoryUnitOfWork();
    uow.seedProduct({
      id: crypto.randomUUID(),
      product_id: 'PRD001',
      name: 'Scanner',
      sku: 'SKU-001',
      unit: 'pcs',
      is_active: true,
    });
    const service = new InventoryService(uow);
    const dlqTransport = new FakeProducerTransport();
    const consumer = new InventoryKafkaConsumer({
      inventoryService: service,
      producer: new InventoryKafkaProducer(dlqTransport),
      dlqRecorder: { recordDlqFailure: () => Promise.resolve() },
    });

    const pdfPurchasePayload = JSON.stringify({
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 50,
      unit_price: 100.0,
      timestamp: '2025-07-12T10:00:00Z',
    });

    const parsed = parseInventoryEvent(pdfPurchasePayload, {
      fallbackEventId: '00000000-0000-4000-a000-000000000001',
    });
    expect(parsed.event_version).toBe(1);
    expect(parsed.event_id).toBe('00000000-0000-4000-a000-000000000001');

    const firstStatus = await consumer.processMessage({
      topic: 'inventory-events',
      partition: 0,
      message: {
        key: Buffer.from('PRD001'),
        value: Buffer.from(pdfPurchasePayload),
        offset: '42',
      },
      commitOffset: () => Promise.resolve(),
    });
    expect(firstStatus).toBe('processed');

    // Replaying same topic/partition/offset generates same deterministic ID and deduplicates
    const replayStatus = await consumer.processMessage({
      topic: 'inventory-events',
      partition: 0,
      message: {
        key: Buffer.from('PRD001'),
        value: Buffer.from(pdfPurchasePayload),
        offset: '42',
      },
      commitOffset: () => Promise.resolve(),
    });
    expect(replayStatus).toBe('duplicate');
    expect(dlqTransport.sentRecords).toHaveLength(0);
  });

  it('rejects malformed JSON and invalid contract fields', () => {
    expect(() => parseInventoryEvent('{bad')).toThrow(InvalidKafkaEventError);
    expect(() =>
      parseInventoryEvent(
        JSON.stringify({
          event_id: 'not-a-uuid',
          event_version: 2,
          product_id: 'PRD001',
          event_type: 'sale',
          quantity: -5,
          timestamp: '2026-12-28T11:00:00.000Z',
        })
      )
    ).toThrow(InvalidKafkaEventError);
  });
});

describe('Phase 6 Kafka Producer', () => {
  it('publishes events to inventory-events with product_id key and acks=-1', async () => {
    const transport = new FakeProducerTransport();
    const producer = new InventoryKafkaProducer(transport);

    const event: InventoryKafkaEvent = {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 50,
      unit_price: '100.00',
      timestamp: '2026-12-28T10:00:00.000Z',
    };

    const metadata = await producer.publishInventoryEvent(event);
    expect(metadata[0]?.topicName).toBe(INVENTORY_TOPICS.EVENTS);
    expect(transport.sentRecords[0]?.acks).toBe(-1);
    expect(transport.sentRecords[0]?.messages[0]?.key).toBe('PRD001');

    await producer.disconnect();
    expect(transport.disconnected).toBe(true);
  });

  it('handles broker connection failures gracefully', async () => {
    const transport = new FakeProducerTransport();
    transport.shouldFailConnect = true;
    const producer = new InventoryKafkaProducer(transport);

    await expect(
      producer.publishInventoryEvent({
        event_id: crypto.randomUUID(),
        event_version: 1,
        product_id: 'PRD001',
        event_type: 'sale',
        quantity: 5,
        timestamp: '2026-12-28T11:00:00.000Z',
      })
    ).rejects.toThrow(/Unable to connect to Redpanda/);
  });
});

describe('Phase 6 Kafka Consumer Processing, Idempotency, Retries & DLQ', () => {
  it('processes purchase and sale events, updates FIFO stock, and commits offset after DB commit', async () => {
    const uow = new TestInventoryUnitOfWork();
    uow.seedProduct({
      id: crypto.randomUUID(),
      product_id: 'PRD001',
      name: 'Scanner',
      sku: 'SKU-001',
      unit: 'pcs',
      is_active: true,
    });

    const service = new InventoryService(uow);
    const dlqTransport = new FakeProducerTransport();
    const dlqProducer = new InventoryKafkaProducer(dlqTransport);
    const dlqRecords: Array<{ eventId: string; status: string }> = [];
    const dlqRecorder: IDlqRecorder = {
      recordDlqFailure: (eventId) => {
        dlqRecords.push({ eventId, status: 'DLQ' });
        return Promise.resolve();
      },
    };

    const consumer = new InventoryKafkaConsumer({
      inventoryService: service,
      producer: dlqProducer,
      dlqRecorder,
      baseRetryDelayMs: 5,
    });

    let committedOffsets: string[] = [];

    const purchaseEventId = crypto.randomUUID();
    const res1 = await consumer.processMessage({
      topic: INVENTORY_TOPICS.EVENTS,
      partition: 0,
      message: {
        key: Buffer.from('PRD001'),
        value: Buffer.from(
          JSON.stringify({
            event_id: purchaseEventId,
            event_version: 1,
            product_id: 'PRD001',
            event_type: 'purchase',
            quantity: 50,
            unit_price: '100.00',
            timestamp: '2026-12-28T10:00:00.000Z',
          })
        ),
        offset: '0',
      },
      commitOffset: () => {
        committedOffsets.push('1');
        return Promise.resolve();
      },
    });
    expect(res1).toBe('processed');
    expect(committedOffsets).toEqual(['1']);

    // Duplicate delivery of same purchase event (e.g. crash before commit on restart)
    const resDup = await consumer.processMessage({
      topic: INVENTORY_TOPICS.EVENTS,
      partition: 0,
      message: {
        key: Buffer.from('PRD001'),
        value: Buffer.from(
          JSON.stringify({
            event_id: purchaseEventId,
            event_version: 1,
            product_id: 'PRD001',
            event_type: 'purchase',
            quantity: 50,
            unit_price: '100.00',
            timestamp: '2026-12-28T10:00:00.000Z',
          })
        ),
        offset: '0',
      },
      commitOffset: () => {
        committedOffsets.push('1-dup');
        return Promise.resolve();
      },
    });
    expect(resDup).toBe('duplicate');

    const saleEventId = crypto.randomUUID();
    const res2 = await consumer.processMessage({
      topic: INVENTORY_TOPICS.EVENTS,
      partition: 0,
      message: {
        key: Buffer.from('PRD001'),
        value: Buffer.from(
          JSON.stringify({
            event_id: saleEventId,
            event_version: 1,
            product_id: 'PRD001',
            event_type: 'sale',
            quantity: 20,
            timestamp: '2026-12-28T11:00:00.000Z',
          })
        ),
        offset: '1',
      },
      commitOffset: () => {
        committedOffsets.push('2');
        return Promise.resolve();
      },
    });
    expect(res2).toBe('processed');

    const summary = await service.getProductInventorySummary('PRD001');
    expect(summary.summary.totalQuantity).toBe(30);
    expect(summary.summary.totalValue).toBe('3000.0000');

    // Insufficient stock sale -> routed to DLQ and offset committed
    const badSaleEventId = crypto.randomUUID();
    const resDlq = await consumer.processMessage({
      topic: INVENTORY_TOPICS.EVENTS,
      partition: 0,
      message: {
        key: Buffer.from('PRD001'),
        value: Buffer.from(
          JSON.stringify({
            event_id: badSaleEventId,
            event_version: 1,
            product_id: 'PRD001',
            event_type: 'sale',
            quantity: 999,
            timestamp: '2026-12-28T12:00:00.000Z',
          })
        ),
        offset: '2',
      },
      commitOffset: () => {
        committedOffsets.push('3');
        return Promise.resolve();
      },
    });
    expect(resDlq).toBe('dlq');
    expect(dlqTransport.sentRecords[0]?.topic).toBe(INVENTORY_TOPICS.DLQ);
    expect(dlqRecords[0]?.eventId).toBe(badSaleEventId);
    expect(committedOffsets).toContain('3');

    // Transient DB failure retries then does NOT commit offset if retries exhaust
    uow.failTransientCount = 5;
    let committedOnTransientFail = false;
    await expect(
      consumer.processMessage({
        topic: INVENTORY_TOPICS.EVENTS,
        partition: 0,
        message: {
          key: Buffer.from('PRD001'),
          value: Buffer.from(
            JSON.stringify({
              event_id: crypto.randomUUID(),
              event_version: 1,
              product_id: 'PRD001',
              event_type: 'sale',
              quantity: 5,
              timestamp: '2026-12-28T13:00:00.000Z',
            })
          ),
          offset: '3',
        },
        commitOffset: () => {
          committedOnTransientFail = true;
          return Promise.resolve();
        },
      })
    ).rejects.toThrow(/Temporary PostgreSQL outage/);
    expect(committedOnTransientFail).toBe(false);
  });
});
