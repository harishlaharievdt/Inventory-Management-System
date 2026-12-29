import { pool } from '../../database/pool.js';

export interface DatabasePingResult {
  connected: boolean;
  latencyMs: number;
  databaseName?: string;
  utcNow?: string;
  error?: string;
}

export class HealthRepository {
  async pingDatabase(): Promise<DatabasePingResult> {
    const start = performance.now();
    try {
      const result = await pool.query<{
        ok: number;
        utc_now: string;
        db_name: string;
      }>(
        "SELECT $1::int AS ok, timezone('UTC', CURRENT_TIMESTAMP)::text AS utc_now, current_database() AS db_name",
        [1]
      );
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      const row = result.rows[0];

      return {
        connected: row?.ok === 1,
        latencyMs,
        ...(row?.db_name ? { databaseName: row.db_name } : {}),
        ...(row?.utc_now ? { utcNow: row.utc_now } : {}),
      };
    } catch (err) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      const message = err instanceof Error ? err.message : 'Database connection failed';
      return {
        connected: false,
        latencyMs,
        error: message,
      };
    }
  }
}

export const healthRepository = new HealthRepository();
