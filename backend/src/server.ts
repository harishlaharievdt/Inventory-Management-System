import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { pool } from './database/pool.js';
import { inventoryKafkaConsumer } from './kafka/consumer.js';
import { inventoryKafkaProducer } from './kafka/producer.js';
import { pgSseBridge } from './modules/events/pg.sse.bridge.js';
import { sseHub } from './modules/events/sse.hub.js';
import { simulatorService } from './modules/simulator/simulator.service.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Backend HTTP API server listening');
});

pgSseBridge.onControl((message) => {
  if (message.kind === 'worker_status') {
    const status = message.payload['status'];
    if (status === 'running' || status === 'stopped') {
      simulatorService.setRemoteWorkerStatus(status);
    }
    return;
  }

  const eventId = message.payload['event_id'];
  const status = message.payload['status'];
  if (
    typeof eventId === 'string' &&
    (status === 'processed' || status === 'duplicate' || status === 'dlq')
  ) {
    simulatorService.recordOutcome(eventId, status);
  }
});

void pgSseBridge.startListener();

if (env.KAFKA_CONSUMER_ENABLED) {
  void inventoryKafkaConsumer.start().catch((err: unknown) => {
    logger.error(
      { err },
      'Embedded Kafka consumer failed to start; HTTP server remains available for health and REST APIs'
    );
  });
}

let isShuttingDown = false;

function shutdown(signal: string): void {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal }, 'Graceful shutdown initiated');

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out; forcing process exit');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  server.close((serverErr) => {
    if (serverErr) {
      logger.error({ err: serverErr }, 'Error closing HTTP server');
    } else {
      logger.info('HTTP server closed');
    }

    sseHub.closeAll();

    void Promise.allSettled([
      pgSseBridge.stop(),
      inventoryKafkaConsumer.stop(),
      inventoryKafkaProducer.disconnect(),
    ])
      .then(() => pool.end())
      .then(() => {
        logger.info('Kafka clients and PostgreSQL connection pool closed');
        clearTimeout(forceExitTimer);
        process.exit(serverErr ? 1 : 0);
      })
      .catch((cleanupErr: unknown) => {
        logger.error({ err: cleanupErr }, 'Error during shutdown cleanup');
        clearTimeout(forceExitTimer);
        process.exit(1);
      });
  });
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
