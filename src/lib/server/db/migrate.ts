import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const { Pool } = pg;

export function resolveMigrationsFolder(moduleUrl: string | URL): string {
  const folder = join(dirname(fileURLToPath(moduleUrl)), 'drizzle');
  const journal = join(folder, 'meta', '_journal.json');
  if (!existsSync(folder) || !existsSync(journal)) {
    throw new Error(`Migrations folder is missing or incomplete: ${folder}`);
  }
  return folder;
}

export function expectedRevisionFromModule(moduleUrl: string | URL): number {
  const journalPath = join(resolveMigrationsFolder(moduleUrl), 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries?: unknown };
  if (!Array.isArray(journal.entries) || journal.entries.length === 0) {
    throw new Error(`Migrations journal is empty: ${journalPath}`);
  }
  const revisions = journal.entries.map((entry) => {
    const when =
      typeof entry === 'object' && entry !== null ? (entry as { when?: unknown }).when : undefined;
    if (typeof when !== 'number' || !Number.isFinite(when)) {
      throw new Error(`Migrations journal entry is invalid: ${journalPath}`);
    }
    return when;
  });
  return Math.max(...revisions);
}

export async function runMigrations(
  databaseUrl: string,
  migrationsFolder = resolveMigrationsFolder(new URL('../../../../package.json', import.meta.url)),
): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await migrate(drizzle(pool), { migrationsFolder });
  } finally {
    await pool.end();
  }
}
