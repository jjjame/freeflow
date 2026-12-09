import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { DatabaseSslMode } from '../config';
import { getSharedPool } from './pool';

export function resolveMigrationsFolder(moduleUrl: string | URL): string {
  const folder = join(dirname(fileURLToPath(moduleUrl)), 'drizzle');
  const journal = join(folder, 'meta', '_journal.json');
  if (!existsSync(folder) || !existsSync(journal)) {
    throw new Error(`Migrations folder is missing or incomplete: ${folder}`);
  }
  return folder;
}

export function expectedRevisionFromJournal(journal: unknown): number {
  if (
    typeof journal !== 'object' ||
    journal === null ||
    !Array.isArray((journal as { entries?: unknown }).entries) ||
    (journal as { entries: unknown[] }).entries.length === 0
  ) {
    throw new Error('Migrations journal is empty');
  }
  const revisions = (journal as { entries: unknown[] }).entries.map((entry) => {
    const when =
      typeof entry === 'object' && entry !== null ? (entry as { when?: unknown }).when : undefined;
    if (typeof when !== 'number' || !Number.isFinite(when)) {
      throw new Error('Migrations journal entry is invalid');
    }
    return when;
  });
  return Math.max(...revisions);
}

export function expectedRevisionFromModule(moduleUrl: string | URL): number {
  const journalPath = join(resolveMigrationsFolder(moduleUrl), 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as unknown;
  try {
    return expectedRevisionFromJournal(journal);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}: ${journalPath}`);
  }
}

export async function runMigrations(
  databaseUrl: string,
  migrationsFolder = resolveMigrationsFolder(new URL('../../../../package.json', import.meta.url)),
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<void> {
  const pool = getSharedPool({ role: 'migrate', databaseUrl, databaseSsl });
  await migrate(drizzle(pool), { migrationsFolder });
}
