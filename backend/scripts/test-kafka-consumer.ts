import { logger } from '../src/config/logger.js';
import { pool } from '../src/database/pool.js';
import { inventoryKafkaConsumer } from '../src/kafka/consumer.js';
import { inventoryKafkaProducer } from '../src/kafka/producer.js';
import { ensureInventoryTopics } from '../src/kafka/topics.js';

async function main(): Promise<void> {
  await ensureInventoryTopics();
  await inventoryKafkaConsumer.start();
  logger.info('Kafka consumer test script running. Press Ctrl+C to stop.');
}

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Stopping Kafka consumer test script');
  await inventoryKafkaConsumer.stop();
  await inventoryKafkaProducer.disconnect();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

main().catch(async (err: unknown) => {
  logger.error({ err }, 'Kafka consumer test script failed');
  await inventoryKafkaConsumer.stop();
  await inventoryKafkaProducer.disconnect();
  await pool.end();
  process.exit(1);
});
