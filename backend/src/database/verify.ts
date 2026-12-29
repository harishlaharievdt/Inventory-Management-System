import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';
import { logger } from '../config/logger.js';

const __filename = fileURLToPath(import.meta.url);

const EXPECTED_TABLES = [
  'schema_migrations',
  'users',
  'products',
  'transactions',
  'inventory_batches',
  'sale_batch_allocations',
  'processed_events',
] as const;

export async function verifySchema(): Promise<void> {
  const tablesResult = await pool.query<{ table_name: string }>(
    `
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
    `
  );

  const presentTables = new Set(tablesResult.rows.map((r) => r.table_name));
  const missingTables = EXPECTED_TABLES.filter((table) => !presentTables.has(table));

  if (missingTables.length > 0) {
    throw new Error(`Missing expected database tables: ${missingTables.join(', ')}`);
  }

  const fkResult = await pool.query<{
    table_name: string;
    constraint_name: string;
  }>(
    `
    SELECT table_name, constraint_name
    FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY'
    ORDER BY table_name, constraint_name
    `
  );

  const checkResult = await pool.query<{
    table_name: string;
    constraint_name: string;
  }>(
    `
    SELECT table_name, constraint_name
    FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND constraint_type = 'CHECK'
      AND constraint_name NOT LIKE '%_not_null'
    ORDER BY table_name, constraint_name
    `
  );

  const indexResult = await pool.query<{
    tablename: string;
    indexname: string;
  }>(
    `
    SELECT tablename, indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
    ORDER BY tablename, indexname
    `
  );

  const countsResult = await pool.query<{ users_count: string; products_count: string }>(
    `
    SELECT
      (SELECT COUNT(*)::text FROM users) AS users_count,
      (SELECT COUNT(*)::text FROM products) AS products_count
    `
  );

  logger.info(
    {
      tables: Array.from(presentTables),
      foreignKeyCount: fkResult.rowCount,
      checkConstraintCount: checkResult.rowCount,
      indexCount: indexResult.rowCount,
      seedCounts: countsResult.rows[0],
    },
    'PostgreSQL schema verification passed'
  );
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isCliEntry) {
  verifySchema()
    .then(() => pool.end())
    .catch(async (err: unknown) => {
      logger.error({ err }, 'PostgreSQL schema verification failed');
      await pool.end();
      process.exit(1);
    });
}
