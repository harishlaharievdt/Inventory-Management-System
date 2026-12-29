import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RecordMetadata } from 'kafkajs';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { InventoryKafkaConsumer } from '../src/kafka/consumer.js';
import {
  InventoryKafkaProducer,
  type IKafkaProducerTransport,
} from '../src/kafka/producer.js';
import { SseInventoryNotifier } from '../src/modules/events/inventory.notifier.js';
import { SseHub } from '../src/modules/events/sse.hub.js';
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
import {
  buildDemoSimulationEvents,
  SimulatorService,
  type SimulationRunStatus,
} from '../src/modules/simulator/simulator.service.js';
import type { ApiSuccessResponse } from '../src/types/api.types.js';

class MinimalUnitOfWork implements IInventoryUnitOfWork {
  public products = new Map<string, LockedProductRecord>();
  public transactions = new Map<string, TransactionEntity>();
  public batches = new Map<string, InventoryBatchEntity>();
  public allocations: SaleBatchAllocationEntity[] = [];
  public processed = new Map<string, string>();

  seedProduct(p: LockedProductRecord): void {
    this.products.set(p.id, p);
  }

  async runInTransaction<T>(fn: (txRepo: IInventoryTxRepository) => Promise<T>): Promise<T> {
    const txRepo: IInventoryTxRepository = {
      claimEvent: (eventId) => {
        if (this.processed.has(eventId)) return Promise.resolve(false);
        this.processed.set(eventId, 'PROCESSING');
        return Promise.resolve(true);
      },
      markEventProcessed: (eventId) => {
        this.processed.set(eventId, 'PROCESSED');
        return Promise.resolve();
      },
      findTransactionByEventId: (eventId) => {
        for (const t of this.transactions.values()) {
          if (t.event_id === eventId) return Promise.resolve(t);
        }
        return Promise.resolve(null);
      },
      lockProductByIdentifier: (id) => this.findProductByIdentifier(id),
      insertTransaction: (params) => {
        const tx: TransactionEntity = { id: crypto.randomUUID(), ...params, processed_at: new Date() };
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
        const b = this.batches.get(batchId);
        if (b) b.remaining_quantity = newRemaining;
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

class InMemoryKafkaBridgeTransport implements IKafkaProducerTransport {
  public publishedMessages: Array<{ topic: string; key: string; value: string }> = [];
  constructor(private readonly onPublish: (topic: string, key: string, value: string) => void) {}

  connect(): Promise<void> {
    return Promise.resolve();
  }

  send(record: {
    topic: string;
    acks: number;
    messages: Array<{ key: string; value: string }>;
  }): Promise<RecordMetadata[]> {
    for (const msg of record.messages) {
      this.publishedMessages.push({ topic: record.topic, key: msg.key, value: msg.value });
      this.onPublish(record.topic, msg.key, msg.value);
    }
    return Promise.resolve([
      { topicName: record.topic, partition: 0, errorCode: 0, baseOffset: '0' },
    ]);
  }

  disconnect(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Phase 9 SSE Real-Time Stream & Kafka Event Simulator', () => {
  let server: http.Server;
  let baseUrl: string;
  let authToken: string;

  const uow = new MinimalUnitOfWork();
  const sseHub = new SseHub(60_000);
  const invService = new InventoryService(uow, undefined, new SseInventoryNotifier(sseHub));
  const dlqProducer = new InventoryKafkaProducer(
    new InMemoryKafkaBridgeTransport(() => {
      /* noop dlq */
    })
  );
  const consumer = new InventoryKafkaConsumer({
    inventoryService: invService,
    producer: dlqProducer,
    dlqRecorder: { recordDlqFailure: () => Promise.resolve() },
  });

  const bridgeTransport = new InMemoryKafkaBridgeTransport((topic, key, value) => {
    void consumer.processMessage({
      topic,
      partition: 0,
      message: {
        key: Buffer.from(key),
        value: Buffer.from(value),
        offset: String(bridgeTransport.publishedMessages.length - 1),
      },
      commitOffset: () => Promise.resolve(),
    });
  });
  const simProducer = new InventoryKafkaProducer(bridgeTransport);
  const simService = new SimulatorService(
    simProducer,
    consumer,
    sseHub,
    () => Promise.resolve(['PRD001', 'PRD002', 'PRD003']),
    5
  );

  beforeAll(async () => {
    for (const code of ['PRD001', 'PRD002', 'PRD003']) {
      uow.seedProduct({
        id: crypto.randomUUID(),
        product_id: code,
        name: `Product ${code}`,
        sku: `SKU-${code}`,
        unit: 'pcs',
        is_active: true,
      });
    }

    authToken = jwt.sign({ sub: crypto.randomUUID(), username: 'sse_tester' }, env.JWT_SECRET, {
      expiresIn: '1h',
      issuer: 'inventory-management-api',
    });

    const app = createApp({
      inventoryService: invService,
      sseHub,
      simulatorService: simService,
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
    sseHub.closeAll();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });

  it('rejects unauthenticated SSE connections and enforces single-use SSE tickets', async () => {
    const unauthStream = await fetch(`${baseUrl}/api/events/stream`);
    expect(unauthStream.status).toBe(401);

    const unauthToken = await fetch(`${baseUrl}/api/events/sse-token`, { method: 'POST' });
    expect(unauthToken.status).toBe(401);

    const ticketRes = await fetch(`${baseUrl}/api/events/sse-token`, {
      method: 'POST',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(ticketRes.status).toBe(200);
    const ticketBody = (await ticketRes.json()) as ApiSuccessResponse<{ ticket: string }>;
    const ticket = ticketBody.data.ticket;

    // First connection using ticket succeeds and receives initial connected event
    const controller = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events/stream?ticket=${ticket}`, {
      signal: controller.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type') ?? '').toMatch(/text\/event-stream/);

    const reader = sseRes.body!.getReader();
    const firstChunk = await reader.read();
    const text = new TextDecoder().decode(firstChunk.value);
    expect(text).toMatch(/event: connected/);

    // Reusing the same single-use ticket must be rejected
    const replayRes = await fetch(`${baseUrl}/api/events/stream?ticket=${ticket}`);
    expect(replayRes.status).toBe(401);

    controller.abort();
    await new Promise((r) => setTimeout(r, 30));
    expect(sseHub.getClientCount()).toBe(0);
  });

  it('emits inventory.updated, transaction.created, and dashboard.updated to multiple clients ONLY after DB commit', async () => {
    const t1Res = await fetch(`${baseUrl}/api/events/sse-token`, {
      method: 'POST',
      headers: { authorization: `Bearer ${authToken}` },
    });
    const t2Res = await fetch(`${baseUrl}/api/events/sse-token`, {
      method: 'POST',
      headers: { authorization: `Bearer ${authToken}` },
    });
    const t1 = ((await t1Res.json()) as ApiSuccessResponse<{ ticket: string }>).data.ticket;
    const t2 = ((await t2Res.json()) as ApiSuccessResponse<{ ticket: string }>).data.ticket;

    const ac1 = new AbortController();
    const ac2 = new AbortController();

    const s1 = await fetch(`${baseUrl}/api/events/stream?ticket=${t1}`, { signal: ac1.signal });
    const s2 = await fetch(`${baseUrl}/api/events/stream?ticket=${t2}`, { signal: ac2.signal });

    const r1 = s1.body!.getReader();
    const r2 = s2.body!.getReader();
    await r1.read(); // connected
    await r2.read(); // connected
    expect(sseHub.getClientCount()).toBe(2);

    // Failed sale (insufficient stock) must NOT emit any SSE events
    await expect(invService.recordSale({ product_id: 'PRD001', quantity: 999 })).rejects.toThrow();

    // Successful purchase commits and broadcasts to both clients
    await invService.recordPurchase({
      product_id: 'PRD001',
      quantity: 20,
      unit_price: '50.00',
    });

    const decoder = new TextDecoder();
    const chunk1 = decoder.decode((await r1.read()).value);
    const chunk2 = decoder.decode((await r2.read()).value);

    expect(chunk1).toMatch(/event: inventory\.updated/);
    expect(chunk1).toMatch(/event: transaction\.created/);
    expect(chunk1).toMatch(/event: dashboard\.updated/);
    expect(chunk2).toMatch(/event: inventory\.updated/);

    ac1.abort();
    ac2.abort();
    await new Promise((r) => setTimeout(r, 30));
  });

  it('builds 5-10 realistic simulation events and triggers non-blocking POST /api/simulator/run', async () => {
    const sampleEvents = buildDemoSimulationEvents(['PRD001', 'PRD002', 'PRD003']);
    expect(sampleEvents.length).toBeGreaterThanOrEqual(5);
    expect(sampleEvents.length).toBeLessThanOrEqual(10);
    expect(sampleEvents.some((e) => e.event_type === 'purchase')).toBe(true);
    expect(sampleEvents.some((e) => e.event_type === 'sale')).toBe(true);

    const runRes = await fetch(`${baseUrl}/api/simulator/run`, {
      method: 'POST',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(runRes.status).toBe(202);
    const runBody = (await runRes.json()) as ApiSuccessResponse<{ run: SimulationRunStatus }>;
    expect(runBody.data.run.totalEvents).toBe(8);

    // Wait briefly for the async 8-event pipeline to publish and process through consumer
    for (let i = 0; i < 25; i++) {
      const statusRes = await fetch(`${baseUrl}/api/simulator/status`, {
        headers: { authorization: `Bearer ${authToken}` },
      });
      const statusBody = (await statusRes.json()) as ApiSuccessResponse<{
        currentRun: SimulationRunStatus | null;
      }>;
      if (statusBody.data.currentRun?.eventsProcessed === 8) {
        expect(statusBody.data.currentRun.eventsPublished).toBe(8);
        expect(statusBody.data.currentRun.eventsFailed).toBe(0);
        expect(statusBody.data.currentRun.status).toBe('completed');
        return;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error('Simulator did not finish processing all 8 events in time');
  });

  it('tracks simulation completion when processed asynchronously by a remote worker process', async () => {
    const publishedIds: string[] = [];
    const remoteProducer = new InventoryKafkaProducer(
      new InMemoryKafkaBridgeTransport((_topic, _key, value) => {
        const parsed = JSON.parse(value) as { event_id: string };
        publishedIds.push(parsed.event_id);
      })
    );
    const stoppedLocalConsumer = new InventoryKafkaConsumer({
      inventoryService: invService,
      producer: dlqProducer,
      dlqRecorder: { recordDlqFailure: () => Promise.resolve() },
    });
    const splitSimService = new SimulatorService(
      remoteProducer,
      stoppedLocalConsumer,
      sseHub,
      () => Promise.resolve(['PRD001', 'PRD002', 'PRD003']),
      0
    );

    splitSimService.setRemoteWorkerStatus('running');
    expect(splitSimService.getStatus().consumerStatus).toBe('running');

    const run = await splitSimService.startSimulation();
    expect(run.consumerStatus).toBe('running');

    await new Promise((r) => setTimeout(r, 20));
    expect(publishedIds).toHaveLength(8);
    expect(splitSimService.getStatus().currentRun?.status).toBe('running');

    for (const eventId of publishedIds) {
      splitSimService.recordOutcome(eventId, 'processed');
    }

    const finalState = splitSimService.getStatus();
    expect(finalState.currentRun?.status).toBe('completed');
    expect(finalState.currentRun?.eventsProcessed).toBe(8);
    expect(finalState.currentRun?.eventsFailed).toBe(0);
  });
});
