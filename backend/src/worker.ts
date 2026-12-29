import { logger } from './config/logger.js';
import { checkPostgresHealth, pool } from './database/pool.js';
import { InventoryKafkaConsumer } from './kafka/consumer.js';
import { inventoryKafkaProducer } from './kafka/producer.js';
import { ensureInventoryTopics } from './kafka/topics.js';
import { SseInventoryNotifier } from './modules/events/inventory.notifier.js';
import { pgSseBridge } from './modules/events/pg.sse.bridge.js';
import { InventoryService } from './modules/inventory/inventory.service.js';

const workerNotifier = new SseInventoryNotifier({
  broadcast: (eventName, payload) => {
    void pgSseBridge.publish(eventName, payload).catch((err: unknown) => {
      logger.debug({ err, eventName }, 'Skipped pg_notify SSE broadcast from worker');
    });
  },
});

const workerInventoryService = new InventoryService(undefined, undefined, workerNotifier);
const workerKafkaConsumer = new InventoryKafkaConsumer({
  inventoryService: workerInventoryService,
});

let heartbeatTimer: NodeJS.Timeout | null = null;

function publishWorkerStatus(status: 'running' | 'stopped'): Promise<void> {
  return pgSseBridge
    .publishControl('worker_status', {
      status,
      timestamp: new Date().toISOString(),
    })
    .catch((err: unknown) => {
      logger.debug({ err, status }, 'Skipped pg_notify worker_status broadcast');
    });
}

async function startWorker(): Promise<void> {
  logger.info('Starting dedicated Kafka consumer worker process');

  const dbUp = await checkPostgresHealth();
  if (!dbUp) {
    throw new Error('PostgreSQL database is unreachable on worker startup');
  }

  try {
    await ensureInventoryTopics();
  } catch (err) {
    logger.warn(
      { err },
      'Could not auto-create Kafka topics (continuing assuming topics are pre-created)'
    );
  }

  workerKafkaConsumer.onOutcome(({ eventId, status }) => {
    void pgSseBridge
      .publishControl('worker_outcome', {
        event_id: eventId,
        status,
        timestamp: new Date().toISOString(),
      })
      .catch((err: unknown) => {
        logger.debug({ err }, 'Skipped pg_notify worker_outcome broadcast');
      });
  });

  await workerKafkaConsumer.start();
  await publishWorkerStatus('running');

  heartbeatTimer = setInterval(() => {
    void publishWorkerStatus('running');
  }, 15_000);
  heartbeatTimer.unref();

  logger.info('Kafka consumer worker is running and listening for inventory events');
}

let isShuttingDown = false;

function shutdown(signal: string): void {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal }, 'Worker graceful shutdown initiated');

  const forceExitTimer = setTimeout(() => {
    logger.error('Worker graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  void Promise.allSettled([
    publishWorkerStatus('stopped'),
    workerKafkaConsumer.stop(),
    inventoryKafkaProducer.disconnect(),
  ])
    .then(() => pool.end())
    .then(() => {
      logger.info('Worker Kafka clients and PostgreSQL pool closed');
      clearTimeout(forceExitTimer);
      process.exit(0);
    })
    .catch((err: unknown) => {
      logger.error({ err }, 'Worker shutdown cleanup error');
      clearTimeout(forceExitTimer);
      process.exit(1);
    });
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});

startWorker().catch(async (err: unknown) => {
  logger.fatal({ err }, 'Kafka worker failed to start');
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  await workerKafkaConsumer.stop();
  await inventoryKafkaProducer.disconnect();
  await pool.end();
  process.exit(1);
});
