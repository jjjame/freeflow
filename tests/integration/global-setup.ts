import pg from 'pg';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const migrationLockKey = 260026;

export async function setup(): Promise<void> {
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
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [migrationLockKey]);
    } finally {
      client.release();
      await pool.end();
    }
  }
}
