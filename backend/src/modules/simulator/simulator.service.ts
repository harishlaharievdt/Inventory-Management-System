import crypto from 'node:crypto';
import { logger } from '../../config/logger.js';
import { pool } from '../../database/pool.js';
import { inventoryKafkaConsumer, type InventoryKafkaConsumer } from '../../kafka/consumer.js';
import type { InventoryKafkaEvent } from '../../kafka/event.types.js';
import { inventoryKafkaProducer, type InventoryKafkaProducer } from '../../kafka/producer.js';
import { ApiError } from '../../utils/ApiError.js';
import { sseHub, type SseHub } from '../events/sse.hub.js';

export interface SimulationRunStatus {
  runId: string;
  status: 'idle' | 'running' | 'completed' | 'failed';
  totalEvents: number;
  eventsPublished: number;
  eventsProcessed: number;
  eventsFailed: number;
  consumerStatus: 'running' | 'stopped';
  startedAt: string;
  completedAt?: string;
  errorMessage?: string;
}

export function buildDemoSimulationEvents(
  activeProductIds: readonly string[],
  baseTimestamp = new Date()
): InventoryKafkaEvent[] {
  if (activeProductIds.length === 0) {
    return [];
  }

  const pickProduct = (index: number): string => {
    const picked = activeProductIds[index % activeProductIds.length];
    if (!picked) {
      throw new Error('Active product list is empty');
    }
    return picked;
  };

  const p1 = pickProduct(0);
  const p2 = pickProduct(1);
  const p3 = pickProduct(2);

  const atOffset = (secondsOffset: number): string =>
    new Date(baseTimestamp.getTime() + secondsOffset * 1000).toISOString();

  // 8 sequential & multi-product FIFO events with varying purchase prices
  return [
    {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: p1,
      event_type: 'purchase',
      quantity: 40,
      unit_price: '100.00',
      timestamp: atOffset(1),
    },
    {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: p1,
      event_type: 'purchase',
      quantity: 25,
      unit_price: '125.00',
      timestamp: atOffset(2),
    },
    {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: p2,
      event_type: 'purchase',
      quantity: 60,
      unit_price: '45.00',
      timestamp: atOffset(3),
    },
    {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: p1,
      event_type: 'sale',
      quantity: 50,
      timestamp: atOffset(4),
    },
    {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: p3,
      event_type: 'purchase',
      quantity: 30,
      unit_price: '80.00',
      timestamp: atOffset(5),
    },
    {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: p2,
      event_type: 'sale',
      quantity: 25,
      timestamp: atOffset(6),
    },
    {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: p2,
      event_type: 'purchase',
      quantity: 20,
      unit_price: '52.50',
      timestamp: atOffset(7),
    },
    {
      event_id: crypto.randomUUID(),
      event_version: 1,
      product_id: p1,
      event_type: 'sale',
      quantity: 10,
      timestamp: atOffset(8),
    },
  ];
}

async function fetchActiveProductIdsFromDb(): Promise<string[]> {
  const result = await pool.query<{ product_id: string }>(
    `
    SELECT product_id
    FROM products
    WHERE is_active = TRUE
    ORDER BY product_id ASC
    LIMIT 5
    `
  );
  return result.rows.map((r) => r.product_id);
}

const REMOTE_WORKER_TTL_MS = 45_000;

export class SimulatorService {
  private currentRun: SimulationRunStatus | null = null;
  private activeEventIds = new Set<string>();
  private unsubscribeOutcome: (() => void) | null = null;
  private remoteWorkerStatus: { status: 'running' | 'stopped'; updatedAtMs: number } | null = null;

  constructor(
    private readonly producer: InventoryKafkaProducer = inventoryKafkaProducer,
    private readonly consumer: InventoryKafkaConsumer = inventoryKafkaConsumer,
    private readonly hub: SseHub = sseHub,
    private readonly loadActiveProductIds: () => Promise<string[]> = fetchActiveProductIdsFromDb,
    private readonly publishDelayMs = 200
  ) {}

  private resolveConsumerStatus(): 'running' | 'stopped' {
    if (this.consumer.getStatus() === 'running') {
      return 'running';
    }
    if (
      this.remoteWorkerStatus?.status === 'running' &&
      Date.now() - this.remoteWorkerStatus.updatedAtMs <= REMOTE_WORKER_TTL_MS
    ) {
      return 'running';
    }
    return 'stopped';
  }

  setRemoteWorkerStatus(status: 'running' | 'stopped'): void {
    this.remoteWorkerStatus = { status, updatedAtMs: Date.now() };
    if (this.currentRun) {
      this.currentRun.consumerStatus = this.resolveConsumerStatus();
      this.broadcastSimulatorUpdate();
    }
  }

  recordOutcome(eventId: string, status: 'processed' | 'duplicate' | 'dlq'): void {
    if (!this.activeEventIds.has(eventId) || !this.currentRun) {
      return;
    }
    this.activeEventIds.delete(eventId);

    if (status === 'dlq') {
      this.currentRun.eventsFailed += 1;
    } else {
      this.currentRun.eventsProcessed += 1;
    }

    this.currentRun.consumerStatus = this.resolveConsumerStatus();

    if (
      this.currentRun.eventsProcessed + this.currentRun.eventsFailed >=
      this.currentRun.totalEvents
    ) {
      this.currentRun.status =
        this.currentRun.eventsFailed > 0 && this.currentRun.eventsProcessed === 0
          ? 'failed'
          : 'completed';
      this.currentRun.completedAt = new Date().toISOString();
      if (this.unsubscribeOutcome) {
        this.unsubscribeOutcome();
        this.unsubscribeOutcome = null;
      }
    }

    this.broadcastSimulatorUpdate();
  }

  getStatus(): {
    consumerStatus: 'running' | 'stopped';
    currentRun: SimulationRunStatus | null;
  } {
    const consumerStatus = this.resolveConsumerStatus();
    if (this.currentRun) {
      this.currentRun.consumerStatus = consumerStatus;
    }
    return {
      consumerStatus,
      currentRun: this.currentRun ? { ...this.currentRun } : null,
    };
  }

  async startSimulation(): Promise<SimulationRunStatus> {
    if (this.currentRun?.status === 'running') {
      throw ApiError.conflict('A demo simulation is already running', [
        { field: 'simulator', message: 'Simulation already in progress', code: 'SIMULATION_BUSY' },
      ]);
    }

    const activeProductIds = await this.loadActiveProductIds();
    if (activeProductIds.length === 0) {
      throw ApiError.badRequest(
        'No active products found. Create or seed products before running the simulator.',
        [
          {
            field: 'products',
            message: 'At least one active product is required',
            code: 'NO_ACTIVE_PRODUCTS',
          },
        ]
      );
    }

    const events = buildDemoSimulationEvents(activeProductIds);
    const runId = crypto.randomUUID();
    this.activeEventIds = new Set(events.map((e) => e.event_id));

    if (this.unsubscribeOutcome) {
      this.unsubscribeOutcome();
      this.unsubscribeOutcome = null;
    }

    const runState: SimulationRunStatus = {
      runId,
      status: 'running',
      totalEvents: events.length,
      eventsPublished: 0,
      eventsProcessed: 0,
      eventsFailed: 0,
      consumerStatus: this.resolveConsumerStatus(),
      startedAt: new Date().toISOString(),
    };
    this.currentRun = runState;

    this.unsubscribeOutcome = this.consumer.onOutcome(({ eventId, status }) => {
      if (this.currentRun?.runId !== runId) {
        return;
      }
      this.recordOutcome(eventId, status);
    });

    this.broadcastSimulatorUpdate();

    // Publish asynchronously so the HTTP API returns 202 immediately without blocking
    void this.executePublishingPipeline(runId, events);

    return { ...runState };
  }

  private async executePublishingPipeline(
    runId: string,
    events: readonly InventoryKafkaEvent[]
  ): Promise<void> {
    try {
      for (const event of events) {
        if (!this.currentRun || this.currentRun.runId !== runId) {
          return;
        }

        await this.producer.publishInventoryEvent(event);
        this.currentRun.eventsPublished += 1;
        this.currentRun.consumerStatus = this.resolveConsumerStatus();
        this.broadcastSimulatorUpdate();

        if (this.publishDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.publishDelayMs));
        }
      }

      if (
        this.currentRun &&
        this.currentRun.runId === runId &&
        this.resolveConsumerStatus() === 'stopped' &&
        this.currentRun.status === 'running'
      ) {
        this.currentRun.status = 'completed';
        this.currentRun.completedAt = new Date().toISOString();
        this.broadcastSimulatorUpdate();
      }
    } catch (err) {
      logger.error({ err, runId }, 'Demo simulation failed during Kafka publishing');
      if (this.currentRun && this.currentRun.runId === runId) {
        const remainingUnpublished = Math.max(
          0,
          this.currentRun.totalEvents - this.currentRun.eventsPublished
        );
        this.currentRun.eventsFailed += remainingUnpublished;
        this.currentRun.status = 'failed';
        this.currentRun.completedAt = new Date().toISOString();
        this.currentRun.errorMessage =
          err instanceof Error ? err.message : 'Failed to publish events to Redpanda';
        this.currentRun.consumerStatus = this.resolveConsumerStatus();
        this.broadcastSimulatorUpdate();
      }
    }
  }

  private broadcastSimulatorUpdate(): void {
    if (!this.currentRun) return;
    this.hub.broadcast('simulator.updated', {
      ...this.currentRun,
    });
  }
}

export const simulatorService = new SimulatorService();
