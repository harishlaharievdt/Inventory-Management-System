import type { Consumer, KafkaMessage } from 'kafkajs';
import { env } from '../config/env.js';
import { kafka } from '../config/kafka.js';
import { logger } from '../config/logger.js';
import { pool } from '../database/pool.js';
import { inventoryService, type InventoryService } from '../modules/inventory/inventory.service.js';
import { ApiError } from '../utils/ApiError.js';
import type { DlqEventEnvelope, InventoryKafkaEvent } from './event.types.js';
import {
  buildDeterministicEventId,
  InvalidKafkaEventError,
  parseInventoryEvent,
} from './event.validation.js';
import { inventoryKafkaProducer, type InventoryKafkaProducer } from './producer.js';
import { INVENTORY_TOPICS } from './topics.js';

export interface IDlqRecorder {
  recordDlqFailure(eventId: string, eventType: string, errorMessage: string): Promise<void>;
}

class PgDlqRecorder implements IDlqRecorder {
  async recordDlqFailure(eventId: string, eventType: string, errorMessage: string): Promise<void> {
    await pool.query(
      `
      INSERT INTO processed_events (event_id, event_type, status, error_message)
      VALUES ($1, $2, 'DLQ', $3)
      ON CONFLICT (event_id) DO UPDATE
        SET status = 'DLQ',
            error_message = EXCLUDED.error_message,
            processed_at = CURRENT_TIMESTAMP
      `,
      [eventId, eventType, errorMessage]
    );
  }
}

export type ConsumerOutcomeListener = (info: {
  eventId: string;
  status: 'processed' | 'duplicate' | 'dlq';
}) => void;

export interface ConsumerOptions {
  inventoryService?: InventoryService;
  producer?: InventoryKafkaProducer;
  dlqRecorder?: IDlqRecorder;
  maxTransientRetries?: number;
  baseRetryDelayMs?: number;
  fromBeginning?: boolean;
  onEventOutcome?: ConsumerOutcomeListener;
}

export interface ProcessMessageInput {
  topic: string;
  partition: number;
  message: Pick<KafkaMessage, 'key' | 'value' | 'offset'>;
  commitOffset: () => Promise<void>;
}

function isPermanentDomainError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.statusCode >= 400 && err.statusCode < 500;
}

function tryExtractEventMeta(rawValue: Buffer | string | null): {
  eventId?: string;
  eventType?: string;
} {
  if (!rawValue) return {};
  try {
    const rawStr = Buffer.isBuffer(rawValue) ? rawValue.toString('utf8') : rawValue;
    const obj = JSON.parse(rawStr) as Record<string, unknown>;
    return {
      ...(typeof obj['event_id'] === 'string' ? { eventId: obj['event_id'] } : {}),
      ...(typeof obj['event_type'] === 'string' ? { eventType: obj['event_type'] } : {}),
    };
  } catch {
    return {};
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class InventoryKafkaConsumer {
  private readonly service: InventoryService;
  private readonly dlqProducer: InventoryKafkaProducer;
  private readonly dlqRecorder: IDlqRecorder;
  private readonly maxTransientRetries: number;
  private readonly baseRetryDelayMs: number;
  private readonly fromBeginning: boolean;
  private readonly outcomeListeners = new Set<ConsumerOutcomeListener>();
  private consumer: Consumer | null = null;
  private isRunning = false;

  constructor(options: ConsumerOptions = {}) {
    this.service = options.inventoryService ?? inventoryService;
    this.dlqProducer = options.producer ?? inventoryKafkaProducer;
    this.dlqRecorder = options.dlqRecorder ?? new PgDlqRecorder();
    this.maxTransientRetries = options.maxTransientRetries ?? 3;
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? 200;
    this.fromBeginning = options.fromBeginning ?? true;
    if (options.onEventOutcome) {
      this.outcomeListeners.add(options.onEventOutcome);
    }
  }

  getStatus(): 'running' | 'stopped' {
    return this.isRunning ? 'running' : 'stopped';
  }

  onOutcome(listener: ConsumerOutcomeListener): () => void {
    this.outcomeListeners.add(listener);
    return () => {
      this.outcomeListeners.delete(listener);
    };
  }

  private emitOutcome(eventId: string, status: 'processed' | 'duplicate' | 'dlq'): void {
    for (const listener of this.outcomeListeners) {
      listener({ eventId, status });
    }
  }

  private async routeValidatedEvent(event: InventoryKafkaEvent): Promise<{ duplicate: boolean }> {
    if (event.event_type === 'purchase') {
      const result = await this.service.recordPurchase({
        event_id: event.event_id,
        product_id: event.product_id,
        quantity: event.quantity,
        unit_price: event.unit_price,
        occurred_at: event.timestamp,
      });
      return { duplicate: result.duplicate };
    }

    const result = await this.service.recordSale({
      event_id: event.event_id,
      product_id: event.product_id,
      quantity: event.quantity,
      occurred_at: event.timestamp,
    });
    return { duplicate: result.duplicate };
  }

  private async sendToDlqAndCommit(params: {
    input: ProcessMessageInput;
    errorCode: string;
    errorMessage: string;
    eventId?: string;
    eventType?: string;
  }): Promise<void> {
    const { input, errorCode, errorMessage, eventId, eventType } = params;
    const rawPayload = input.message.value
      ? input.message.value.toString('utf8')
      : '<empty-message-value>';

    const envelope: DlqEventEnvelope = {
      failed_at: new Date().toISOString(),
      original_topic: input.topic,
      partition: input.partition,
      offset: input.message.offset,
      key: input.message.key ? input.message.key.toString('utf8') : null,
      error_code: errorCode,
      error_message: errorMessage,
      raw_payload: rawPayload,
    };

    await this.dlqProducer.publishToDlq(envelope);

    if (eventId) {
      try {
        await this.dlqRecorder.recordDlqFailure(eventId, eventType ?? 'unknown', errorMessage);
      } catch (dbErr) {
        logger.warn({ dbErr, eventId }, 'Could not persist DLQ audit record to processed_events');
      }
    }

    // Commit offset only after DLQ write succeeds so poison pills never block the partition
    await input.commitOffset();
  }

  /**
   * Processes one Kafka message cleanly:
   * - Validates JSON + Zod contract
   * - Runs idempotent PostgreSQL transaction via InventoryService
   * - Retries transient failures with exponential backoff
   * - Routes permanent domain/validation errors to DLQ
   * - Commits Kafka offset ONLY AFTER DB commit or DLQ acknowledgement
   *
   * Note: Kafka offset commits and PostgreSQL transactions cannot be atomic in one 2PC;
   * crash recovery relies on processed_events idempotency on replay.
   */
  async processMessage(input: ProcessMessageInput): Promise<'processed' | 'duplicate' | 'dlq'> {
    let parsedEvent: InventoryKafkaEvent;
    const fallbackEventId = buildDeterministicEventId(
      input.topic,
      input.partition,
      input.message.offset
    );

    try {
      parsedEvent = parseInventoryEvent(input.message.value, { fallbackEventId });
    } catch (err) {
      const meta = tryExtractEventMeta(input.message.value);
      const errorCode = err instanceof InvalidKafkaEventError ? err.code : 'INVALID_EVENT';
      const errorMessage = err instanceof Error ? err.message : 'Invalid event payload';

      await this.sendToDlqAndCommit({
        input,
        errorCode,
        errorMessage,
        ...(meta.eventId ? { eventId: meta.eventId } : {}),
        ...(meta.eventType ? { eventType: meta.eventType } : {}),
      });
      if (meta.eventId) {
        this.emitOutcome(meta.eventId, 'dlq');
      }
      return 'dlq';
    }

    for (let attempt = 1; attempt <= this.maxTransientRetries; attempt++) {
      try {
        const outcome = await this.routeValidatedEvent(parsedEvent);

        // Database transaction is now committed; safe to commit Kafka offset
        await input.commitOffset();

        logger.info(
          {
            eventId: parsedEvent.event_id,
            eventType: parsedEvent.event_type,
            productId: parsedEvent.product_id,
            partition: input.partition,
            offset: input.message.offset,
            duplicate: outcome.duplicate,
          },
          outcome.duplicate
            ? 'Skipped duplicate inventory event idempotently and committed offset'
            : 'Processed inventory event and committed Kafka offset'
        );

        const finalStatus = outcome.duplicate ? 'duplicate' : 'processed';
        this.emitOutcome(parsedEvent.event_id, finalStatus);
        return finalStatus;
      } catch (err) {
        if (isPermanentDomainError(err)) {
          const code = err.errors[0]?.code ?? 'DOMAIN_REJECTED';
          await this.sendToDlqAndCommit({
            input,
            errorCode: code,
            errorMessage: err.message,
            eventId: parsedEvent.event_id,
            eventType: parsedEvent.event_type,
          });
          this.emitOutcome(parsedEvent.event_id, 'dlq');
          return 'dlq';
        }

        const isLastAttempt = attempt === this.maxTransientRetries;
        logger.warn(
          {
            err,
            attempt,
            maxRetries: this.maxTransientRetries,
            eventId: parsedEvent.event_id,
            offset: input.message.offset,
          },
          isLastAttempt
            ? 'Transient error exhausted retries; offset will NOT be committed'
            : 'Transient error processing Kafka event; scheduling retry'
        );

        if (isLastAttempt) {
          throw err;
        }

        await sleep(this.baseRetryDelayMs * attempt);
      }
    }

    throw new Error('Unreachable consumer retry state');
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      return;
    }

    const consumer = kafka.consumer({
      groupId: env.KAFKA_GROUP_ID,
      sessionTimeout: 30_000,
      heartbeatInterval: 3_000,
    });

    this.consumer = consumer;
    await consumer.connect();
    await consumer.subscribe({
      topic: INVENTORY_TOPICS.EVENTS,
      fromBeginning: this.fromBeginning,
    });

    this.isRunning = true;
    logger.info(
      { topic: INVENTORY_TOPICS.EVENTS, groupId: env.KAFKA_GROUP_ID },
      'Kafka consumer connected and subscribed to Redpanda'
    );

    await consumer.run({
      autoCommit: false,
      partitionsConsumedConcurrently: 1,
      eachMessage: async ({ topic, partition, message }) => {
        const nextOffset = (BigInt(message.offset) + 1n).toString();
        await this.processMessage({
          topic,
          partition,
          message,
          commitOffset: async () => {
            await consumer.commitOffsets([
              {
                topic,
                partition,
                offset: nextOffset,
              },
            ]);
          },
        });
      },
    });
  }

  async stop(): Promise<void> {
    if (!this.consumer) {
      return;
    }

    const activeConsumer = this.consumer;
    this.consumer = null;
    this.isRunning = false;

    try {
      await activeConsumer.stop();
      await activeConsumer.disconnect();
      logger.info('Kafka consumer stopped and disconnected gracefully');
    } catch (err) {
      logger.error({ err }, 'Error during Kafka consumer shutdown');
    }
  }
}

export const inventoryKafkaConsumer = new InventoryKafkaConsumer();
