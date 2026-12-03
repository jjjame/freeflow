import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const { Pool } = pg;

const migrationsFolder = resolve('drizzle');

export function resolveMigrationsFolder(moduleUrl: string | URL): string {
  void moduleUrl;
  throw new Error('not implemented');
}

export function expectedRevisionFromModule(moduleUrl: string | URL): number {
  void moduleUrl;
  throw new Error('not implemented');
}

export async function runMigrations(databaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await migrate(drizzle(pool), { migrationsFolder });
  } finally {
    await pool.end();
  }
}
