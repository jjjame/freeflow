import pg from 'pg';
import { beforeAll } from 'vitest';
import { runMigrations } from '../../src/lib/server/db/migrate';
import { seedCatalog } from '../../src/lib/server/db/seed';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const migrationLockKey = 260026;

beforeAll(async () => {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [migrationLockKey]);
    await runMigrations(TEST_DATABASE_URL);
    await seedCatalog(TEST_DATABASE_URL);
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [migrationLockKey]);
    } finally {
      client.release();
      await pool.end();
    }
  }
});
