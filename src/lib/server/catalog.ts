import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { CatalogRoutine, CatalogSearchResult, CatalogService } from '../catalog';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';
import { channels, routines } from './db/schema';

export type { CatalogRoutine, CatalogService };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const publishedRoutineFields = {
  id: routines.id,
  title: routines.title,
  channel: channels.displayName,
  durationSeconds: routines.durationSeconds,
};

const publishedRoutineFilter = and(
  eq(routines.status, 'published'),
  eq(routines.sourceStatus, 'available'),
);

const publishedRoutineDetailFilter = eq(routines.status, 'published');

export class CatalogUnavailableError extends Error {
  constructor() {
    super('Catalog unavailable');
    this.name = 'CatalogUnavailableError';
  }
}

function databaseFor(databaseUrl: string, databaseSsl: DatabaseSslMode) {
  return drizzle(getSharedPool({ role: 'web', databaseUrl, databaseSsl }));
}

async function queryCatalog<T>(operation: () => PromiseLike<T>): Promise<T> {
  try {
    return await operation();
  } catch {
    throw new CatalogUnavailableError();
  }
}

export function getCatalogService(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): CatalogService {
  const db = databaseFor(databaseUrl, databaseSsl);
  return {
    async listPublishedRoutines(): Promise<CatalogRoutine[]> {
      return queryCatalog(() =>
        db
          .select(publishedRoutineFields)
          .from(routines)
          .innerJoin(channels, eq(routines.channelId, channels.id))
          .where(publishedRoutineFilter)
          .orderBy(sql`lower(${routines.title})`, routines.id),
      );
    },
    async searchPublishedRoutines(): Promise<CatalogSearchResult> {
      throw new Error('not implemented');
    },
    async getPublishedRoutine(id: string): Promise<CatalogRoutine | null> {
      if (!uuidPattern.test(id)) {
        return null;
      }
      return queryCatalog(async () => {
        const rows = await db
          .select(publishedRoutineFields)
          .from(routines)
          .innerJoin(channels, eq(routines.channelId, channels.id))
          .where(and(publishedRoutineDetailFilter, eq(routines.id, id)))
          .limit(1);
        return rows[0] ?? null;
      });
    },
  };
}
