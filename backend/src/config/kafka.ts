import { Kafka, type KafkaConfig, type SASLOptions, logLevel } from 'kafkajs';
import { env } from './env.js';
import { logger } from './logger.js';

function buildSaslConfig(): SASLOptions | undefined {
  if (!env.KAFKA_SASL_ENABLED) {
    return undefined;
  }

  if (!env.KAFKA_SASL_USERNAME || !env.KAFKA_SASL_PASSWORD) {
    throw new Error(
      'KAFKA_SASL_USERNAME and KAFKA_SASL_PASSWORD are required when SASL is enabled'
    );
  }

  return {
    mechanism: env.KAFKA_SASL_MECHANISM,
    username: env.KAFKA_SASL_USERNAME,
    password: env.KAFKA_SASL_PASSWORD,
  };
}

const sasl = buildSaslConfig();

export const kafkaConfig: KafkaConfig = {
  clientId: env.KAFKA_CLIENT_ID,
  brokers: env.KAFKA_BROKERS.split(',').map((broker) => broker.trim()),
  ssl: env.KAFKA_SSL,
  ...(sasl ? { sasl } : {}),
  connectionTimeout: 10_000,
  requestTimeout: 30_000,
  logLevel: logLevel.WARN,
};

export const kafka = new Kafka(kafkaConfig);

export async function checkKafkaHealth(): Promise<boolean> {
  const healthKafka = new Kafka({
    ...kafkaConfig,
    connectionTimeout: 1500,
    requestTimeout: 1500,
    retry: { retries: 0 },
  });
  const admin = healthKafka.admin();
  try {
    await admin.connect();
    await admin.fetchTopicMetadata();
    await admin.disconnect();
    return true;
  } catch (err) {
    logger.warn({ err }, 'Redpanda / Kafka health check failed');
    return false;
  }
}
