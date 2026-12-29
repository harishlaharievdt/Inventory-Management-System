import { checkKafkaHealth } from '../../config/kafka.js';
import { ApiError } from '../../utils/ApiError.js';
import { healthRepository, type DatabasePingResult } from './health.repository.js';

export interface SystemHealthResult {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  timestamp: string;
  services: {
    postgres: DatabasePingResult;
    redpanda: 'up' | 'down';
  };
}

export class HealthService {
  async getSystemHealth(): Promise<SystemHealthResult> {
    const [postgres, kafkaHealthy] = await Promise.all([
      healthRepository.pingDatabase(),
      checkKafkaHealth(),
    ]);

    const status = postgres.connected && kafkaHealthy ? 'ok' : 'degraded';

    return {
      status,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      services: {
        postgres,
        redpanda: kafkaHealthy ? 'up' : 'down',
      },
    };
  }

  async getDatabaseHealth(): Promise<DatabasePingResult> {
    const dbStatus = await healthRepository.pingDatabase();
    if (!dbStatus.connected) {
      throw ApiError.serviceUnavailable('PostgreSQL database is unreachable', [
        {
          field: 'database',
          message: dbStatus.error ?? 'PostgreSQL connection failed',
          code: 'DATABASE_UNAVAILABLE',
        },
      ]);
    }
    return dbStatus;
  }
}

export const healthService = new HealthService();
