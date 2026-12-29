import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from './pool.js';
import { logger } from '../config/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

export async function runMigrations(): Promise<string[]> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const entries = await fs.readdir(MIGRATIONS_DIR, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const appliedResult = await pool.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations ORDER BY filename ASC'
  );
  const appliedSet = new Set(appliedResult.rows.map((row) => row.filename));

  const newlyApplied: string[] = [];

  for (const filename of sqlFiles) {
    if (appliedSet.has(filename)) {
      logger.debug({ filename }, 'Skipping already applied migration');
      continue;
    }

    const fullPath = path.join(MIGRATIONS_DIR, filename);
    const sql = await fs.readFile(fullPath, 'utf8');

    logger.info({ filename }, 'Applying database migration');
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
    });

    newlyApplied.push(filename);
    logger.info({ filename }, 'Migration applied successfully');
  }

  return newlyApplied;
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isCliEntry) {
  runMigrations()
    .then((applied) => {
      logger.info(
        { count: applied.length, applied },
        applied.length > 0 ? 'All pending migrations applied' : 'Database schema is up to date'
      );
      return pool.end();
    })
    .catch(async (err: unknown) => {
      logger.error({ err }, 'Database migration failed');
      await pool.end();
      process.exit(1);
    });
}
