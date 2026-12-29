import { logger } from '../src/config/logger.js';
import { pool } from '../src/database/pool.js';
import { inventoryKafkaProducer } from '../src/kafka/producer.js';
import { ensureInventoryTopics } from '../src/kafka/topics.js';
import { buildDemoSimulationEvents } from '../src/modules/simulator/simulator.service.js';

async function loadProductIds(): Promise<string[]> {
  const cliArgs = process.argv.slice(2).filter((arg) => arg.trim().length > 0);
  if (cliArgs.length > 0) {
    return cliArgs;
  }

  try {
    const result = await pool.query<{ product_id: string }>(
      'SELECT product_id FROM products WHERE is_active = TRUE ORDER BY product_id ASC LIMIT 5'
    );
    if (result.rows.length > 0) {
      return result.rows.map((r) => r.product_id);
    }
  } catch (err) {
    logger.warn(
      { err },
      'Could not query PostgreSQL for active products; falling back to default PRD001-PRD003'
    );
  }

  return ['PRD001', 'PRD002', 'PRD003'];
}

async function main(): Promise<void> {
  await ensureInventoryTopics();

  const productIds = await loadProductIds();
  const events = buildDemoSimulationEvents(productIds);

  logger.info(
    { totalEvents: events.length, productIds },
    'Starting Kafka demo simulation publisher'
  );

  let published = 0;
  for (const event of events) {
    await inventoryKafkaProducer.publishInventoryEvent(event);
    published += 1;
    logger.info(
      {
        step: `${String(published)}/${String(events.length)}`,
        eventId: event.event_id,
        productId: event.product_id,
        eventType: event.event_type,
        quantity: event.quantity,
      },
      'Simulated event published to Redpanda'
    );
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  logger.info({ published }, 'Demo simulation finished publishing all events');
}

main()
  .catch((err: unknown) => {
    logger.error({ err }, 'Kafka event simulator failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    await inventoryKafkaProducer.disconnect();
    await pool.end();
  });
