import { Pool, type PoolClient } from 'pg';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ...(env.DATABASE_SSL
    ? { ssl: { rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED } }
    : {}),
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected PostgreSQL pool error');
});

export interface PostgresHealthStatus {
  healthy: boolean;
  latencyMs: number;
  utcNow?: string;
  error?: string;
}

export async function getPostgresHealthStatus(): Promise<PostgresHealthStatus> {
  const start = performance.now();
  try {
    const result = await pool.query<{ utc_now: string }>(
      "SELECT timezone('UTC', CURRENT_TIMESTAMP)::text AS utc_now"
    );
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    const utcNow = result.rows[0]?.utc_now;
    return utcNow !== undefined
      ? { healthy: true, latencyMs, utcNow }
      : { healthy: true, latencyMs };
  } catch (err) {
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    const message = err instanceof Error ? err.message : 'Unknown database error';
    logger.warn({ err, latencyMs }, 'PostgreSQL health check failed');
    return { healthy: false, latencyMs, error: message };
  }
}

export async function checkPostgresHealth(): Promise<boolean> {
  const status = await getPostgresHealthStatus();
  return status.healthy;
}

/**
 * Executes a callback inside an atomic PostgreSQL transaction.
 * Automatically commits on success and rolls back on any thrown error.
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("SET TIME ZONE 'UTC'");
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      logger.error({ rollbackErr }, 'Failed to rollback PostgreSQL transaction');
    }
    throw err;
  } finally {
    client.release();
  }
}
