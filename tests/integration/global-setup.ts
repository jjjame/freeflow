import pg from 'pg';
import { runMigrations } from '../../src/lib/server/db/migrate';
import { closeSharedPools } from '../../src/lib/server/db/pool';
import { seedCatalog } from '../../src/lib/server/db/seed';
import { TEST_DATABASE_URL } from '../fixtures/database';
import { assertDisposableDatabaseUrl } from '../fixtures/disposable-database';

const { Pool } = pg;

const migrationLockKey = 260026;

export async function setup(): Promise<void> {
  assertDisposableDatabaseUrl(TEST_DATABASE_URL);
  process.env.NODE_ENV = 'test';
  process.env.BETTER_AUTH_SECRET ??= 'freeflow-integration-better-auth-secret';
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [migrationLockKey]);
    const tables = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
    if (tables.rows.length > 0) {
      const names = tables.rows
        .map(({ tablename }) => `"${tablename.replaceAll('"', '""')}"`)
        .join(', ');
      await client.query(`TRUNCATE TABLE ${names} RESTART IDENTITY CASCADE`);
    }
    await runMigrations(TEST_DATABASE_URL);
    await seedCatalog(TEST_DATABASE_URL);
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [migrationLockKey]);
    } finally {
      client.release();
      await pool.end();
      await closeSharedPools();
    }
  }
}
