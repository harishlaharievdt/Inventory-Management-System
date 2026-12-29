import { Partitioners, type Producer, type RecordMetadata } from 'kafkajs';
import { kafka } from '../config/kafka.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';
import type { DlqEventEnvelope, InventoryKafkaEvent } from './event.types.js';
import { inventoryEventSchema } from './event.validation.js';
import { INVENTORY_TOPICS } from './topics.js';

export interface IKafkaProducerTransport {
  connect(): Promise<void>;
  send(record: {
    topic: string;
    acks: number;
    messages: Array<{
      key: string;
      value: string;
      headers?: Record<string, string>;
    }>;
  }): Promise<RecordMetadata[]>;
  disconnect(): Promise<void>;
}

class KafkaJsProducerTransport implements IKafkaProducerTransport {
  private readonly producer: Producer;

  constructor() {
    this.producer = kafka.producer({
      createPartitioner: Partitioners.DefaultPartitioner,
      idempotent: true,
      allowAutoTopicCreation: false,
      maxInFlightRequests: 5,
    });
  }

  connect(): Promise<void> {
    return this.producer.connect();
  }

  send(record: {
    topic: string;
    acks: number;
    messages: Array<{
      key: string;
      value: string;
      headers?: Record<string, string>;
    }>;
  }): Promise<RecordMetadata[]> {
    return this.producer.send(record);
  }

  disconnect(): Promise<void> {
    return this.producer.disconnect();
  }
}

export class InventoryKafkaProducer {
  private connected = false;
  private connectPromise: Promise<void> | null = null;

  constructor(
    private readonly transport: IKafkaProducerTransport = new KafkaJsProducerTransport()
  ) {}

  async connect(): Promise<void> {
    if (this.connected) {
      return;
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = this.transport
      .connect()
      .then(() => {
        this.connected = true;
        logger.info('Kafka producer connected to Redpanda');
      })
      .catch((err: unknown) => {
        this.connected = false;
        logger.error({ err }, 'Kafka producer failed to connect');
        throw ApiError.serviceUnavailable('Unable to connect to Redpanda Kafka broker', [
          {
            field: 'kafka',
            message: err instanceof Error ? err.message : 'Kafka connection failed',
            code: 'KAFKA_CONNECTION_ERROR',
          },
        ]);
      })
      .finally(() => {
        this.connectPromise = null;
      });

    return this.connectPromise;
  }

  async publishInventoryEvent(rawEvent: InventoryKafkaEvent): Promise<RecordMetadata[]> {
    const validated = inventoryEventSchema.parse(rawEvent);
    await this.connect();

    try {
      const metadata = await this.transport.send({
        topic: INVENTORY_TOPICS.EVENTS,
        acks: -1, // Wait for all in-sync replicas / broker acknowledgement
        messages: [
          {
            key: validated.product_id, // Preserve strict per-product partition ordering
            value: JSON.stringify(validated),
            headers: {
              'x-event-id': validated.event_id,
              'x-event-type': validated.event_type,
              'x-event-version': String(validated.event_version),
            },
          },
        ],
      });

      logger.info(
        {
          eventId: validated.event_id,
          eventType: validated.event_type,
          productId: validated.product_id,
          metadata,
        },
        'Published inventory event to Redpanda'
      );

      return metadata;
    } catch (err) {
      logger.error(
        { err, eventId: validated.event_id, productId: validated.product_id },
        'Failed to publish inventory event to Redpanda'
      );
      throw ApiError.serviceUnavailable('Failed to publish event to Redpanda', [
        {
          field: 'kafka',
          message: err instanceof Error ? err.message : 'Kafka publish error',
          code: 'KAFKA_PUBLISH_ERROR',
        },
      ]);
    }
  }

  async publishBatch(events: readonly InventoryKafkaEvent[]): Promise<RecordMetadata[]> {
    const validatedEvents = events.map((event) => inventoryEventSchema.parse(event));
    if (validatedEvents.length === 0) {
      return [];
    }

    await this.connect();

    try {
      const metadata = await this.transport.send({
        topic: INVENTORY_TOPICS.EVENTS,
        acks: -1,
        messages: validatedEvents.map((event) => ({
          key: event.product_id,
          value: JSON.stringify(event),
          headers: {
            'x-event-id': event.event_id,
            'x-event-type': event.event_type,
            'x-event-version': String(event.event_version),
          },
        })),
      });

      logger.info(
        { count: validatedEvents.length, topic: INVENTORY_TOPICS.EVENTS },
        'Published batch of inventory events to Redpanda'
      );
      return metadata;
    } catch (err) {
      logger.error({ err, count: validatedEvents.length }, 'Failed to publish event batch');
      throw ApiError.serviceUnavailable('Failed to publish event batch to Redpanda');
    }
  }

  async publishToDlq(envelope: DlqEventEnvelope): Promise<RecordMetadata[]> {
    await this.connect();
    try {
      const metadata = await this.transport.send({
        topic: INVENTORY_TOPICS.DLQ,
        acks: -1,
        messages: [
          {
            key: envelope.key ?? 'unknown-product',
            value: JSON.stringify(envelope),
            headers: {
              'x-dlq-reason': envelope.error_code,
              'x-original-topic': envelope.original_topic,
            },
          },
        ],
      });

      logger.warn(
        {
          dlqTopic: INVENTORY_TOPICS.DLQ,
          errorCode: envelope.error_code,
          offset: envelope.offset,
          partition: envelope.partition,
        },
        'Routed unprocessable Kafka event to DLQ'
      );

      return metadata;
    } catch (err) {
      logger.error({ err, envelope }, 'Failed to publish message to DLQ');
      throw err;
    }
  }

  async disconnect(): Promise<void> {
    if (!this.connected) {
      return;
    }
    try {
      await this.transport.disconnect();
      this.connected = false;
      logger.info('Kafka producer disconnected gracefully');
    } catch (err) {
      logger.error({ err }, 'Error disconnecting Kafka producer');
    }
  }
}

export const inventoryKafkaProducer = new InventoryKafkaProducer();
