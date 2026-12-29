import crypto from 'node:crypto';
import { logger } from '../src/config/logger.js';
import type { InventoryKafkaEvent } from '../src/kafka/event.types.js';
import { inventoryKafkaProducer } from '../src/kafka/producer.js';
import { ensureInventoryTopics } from '../src/kafka/topics.js';

async function main(): Promise<void> {
  await ensureInventoryTopics();

  const productId = process.argv[2] ?? 'PRD001';
  const now = new Date();

  const purchaseEvent: InventoryKafkaEvent = {
    event_id: crypto.randomUUID(),
    event_version: 1,
    product_id: productId,
    event_type: 'purchase',
    quantity: 50,
    unit_price: '100.00',
    timestamp: now.toISOString(),
  };

  const saleEvent: InventoryKafkaEvent = {
    event_id: crypto.randomUUID(),
    event_version: 1,
    product_id: productId,
    event_type: 'sale',
    quantity: 20,
    timestamp: new Date(now.getTime() + 1000).toISOString(),
  };

  await inventoryKafkaProducer.publishInventoryEvent(purchaseEvent);
  await inventoryKafkaProducer.publishInventoryEvent(saleEvent);

  logger.info(
    { purchaseEventId: purchaseEvent.event_id, saleEventId: saleEvent.event_id, productId },
    'Kafka producer test script published purchase and sale events successfully'
  );
}

main()
  .catch((err: unknown) => {
    logger.error({ err }, 'Kafka producer test script failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    await inventoryKafkaProducer.disconnect();
  });
