import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { kafka } from '../config/kafka.js';
import { logger } from '../config/logger.js';

export const INVENTORY_TOPICS = {
  EVENTS: env.KAFKA_TOPIC_EVENTS,
  DLQ: env.KAFKA_TOPIC_DLQ,
} as const;

export async function ensureInventoryTopics(): Promise<void> {
  const admin = kafka.admin();
  try {
    await admin.connect();
    const existingTopics = await admin.listTopics();
    const existingSet = new Set(existingTopics);

    const topicsToCreate = [
      {
        topic: INVENTORY_TOPICS.EVENTS,
        numPartitions: env.KAFKA_TOPIC_PARTITIONS,
        replicationFactor: env.KAFKA_REPLICATION_FACTOR,
      },
      {
        topic: INVENTORY_TOPICS.DLQ,
        numPartitions: 1,
        replicationFactor: env.KAFKA_REPLICATION_FACTOR,
      },
    ].filter((t) => !existingSet.has(t.topic));

    if (topicsToCreate.length === 0) {
      logger.info(
        { eventsTopic: INVENTORY_TOPICS.EVENTS, dlqTopic: INVENTORY_TOPICS.DLQ },
        'Kafka topics already exist'
      );
      return;
    }

    await admin.createTopics({
      waitForLeaders: true,
      topics: topicsToCreate,
    });

    logger.info(
      { createdTopics: topicsToCreate.map((t) => t.topic) },
      'Created Kafka topics successfully'
    );
  } finally {
    await admin.disconnect();
  }
}

const __filename = fileURLToPath(import.meta.url);
const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isCliEntry) {
  ensureInventoryTopics().catch((err: unknown) => {
    logger.error({ err }, 'Failed to ensure Kafka topics');
    process.exit(1);
  });
}
