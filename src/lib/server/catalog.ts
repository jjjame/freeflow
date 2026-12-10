import { and, eq, exists, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  normalizeFacetValues,
  SEARCH_PAGE_SIZE,
  type CatalogChannelOption,
  type CatalogRoutine,
  type CatalogRoutineDetail,
  type CatalogSearchFilters,
  type CatalogSearchResult,
  type CatalogService,
} from '../catalog';
import { resolveDurationRanges } from '../duration-ranges';
import type { TagKind } from '../taxonomy';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';
import { channels, routines, routineTags, tags } from './db/schema';

export type { CatalogRoutine, CatalogService };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const publishedRoutineFields = {
  id: routines.id,
  title: routines.title,
  channel: channels.displayName,
  durationSeconds: routines.durationSeconds,
  sourceStatus: routines.sourceStatus,
};

const publishedRoutineFilter = and(
  eq(routines.status, 'published'),
  eq(routines.sourceStatus, 'available'),
);

const publishedRoutineDetailFields = {
  ...publishedRoutineFields,
  youtubeVideoId: routines.youtubeVideoId,
};

const publishedRoutineDetailFilter = eq(routines.status, 'published');

interface CursorPosition {
  title: string;
  id: string;
}

function encodeCursor(title: string, id: string): string {
  return Buffer.from(JSON.stringify({ title, id })).toString('base64url');
}

function parseCursor(cursor: string | null | undefined): CursorPosition | null {
  if (!cursor) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const { title, id } = parsed as { title?: unknown; id?: unknown };
    if (typeof title === 'string' && typeof id === 'string' && uuidPattern.test(id)) {
      return { title, id };
    }
  } catch {
    return null;
  }
  return null;
}

function escapeLikeText(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}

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

export async function listAllowlistedChannelOptions(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<CatalogChannelOption[]> {
  const db = databaseFor(databaseUrl, databaseSsl);
  return queryCatalog(() =>
    db
      .select({ id: channels.id, displayName: channels.displayName })
      .from(channels)
      .orderBy(sql`lower(${channels.displayName})`, channels.id),
  );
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
    async searchPublishedRoutines(
      query: string,
      cursor?: string | null,
      filters?: CatalogSearchFilters,
    ): Promise<CatalogSearchResult> {
      return queryCatalog(() =>
        db.transaction(
          async (tx) => {
            const selectedTagIds = async (kind: TagKind, slugs: string[]): Promise<string[]> => {
              if (slugs.length === 0) {
                return [];
              }
              const rows = await tx
                .select({ id: tags.id })
                .from(tags)
                .where(and(eq(tags.kind, kind), inArray(tags.slug, slugs)));
              return rows.map((row) => row.id);
            };
            const tagExistsFilter = (ids: string[]) => {
              if (ids.length === 0) {
                return undefined;
              }
              return exists(
                tx
                  .select({ match: sql`1` })
                  .from(routineTags)
                  .where(
                    and(eq(routineTags.routineId, routines.id), inArray(routineTags.tagId, ids)),
                  ),
              );
            };
            const text = query.trim();
            const position = parseCursor(cursor);
            const matchFilter = text
              ? sql`(${routines.title} ilike ${`%${escapeLikeText(text)}%`} escape '\\' or ${channels.displayName} ilike ${`%${escapeLikeText(text)}%`} escape '\\')`
              : undefined;
            const bodySlugs = normalizeFacetValues(filters?.body);
            const bodyTagRows =
              bodySlugs.length > 0
                ? await tx.execute<{ id: string }>(sql`
                WITH RECURSIVE selected_body_tags AS (
                  SELECT id FROM tags
                  WHERE kind = 'body_focus' AND slug = ANY(${sql.param(bodySlugs)}::text[])
                  UNION
                  SELECT child.id FROM tags child
                  JOIN selected_body_tags parent ON child.parent_id = parent.id
                  WHERE child.kind = 'body_focus'
                )
                SELECT id FROM selected_body_tags
              `)
                : null;
            const bodyTagIds = bodyTagRows?.rows.map((row) => row.id) ?? [];
            const disciplineFilter = tagExistsFilter(
              await selectedTagIds('discipline', normalizeFacetValues(filters?.discipline)),
            );
            const levelFilter = tagExistsFilter(
              await selectedTagIds('experience_level', normalizeFacetValues(filters?.level)),
            );
            const equipmentFilter = tagExistsFilter(
              await selectedTagIds('equipment', normalizeFacetValues(filters?.equipment)),
            );
            const requestedChannelIds = normalizeFacetValues(filters?.channel).filter((id) =>
              uuidPattern.test(id),
            );
            const channelIds =
              requestedChannelIds.length > 0
                ? (
                    await tx
                      .select({ id: channels.id })
                      .from(channels)
                      .where(inArray(channels.id, requestedChannelIds))
                  ).map((row) => row.id)
                : [];
            const channelFilter =
              channelIds.length > 0 ? inArray(routines.channelId, channelIds) : undefined;
            const durationRanges = resolveDurationRanges(filters?.duration);
            const durationFilter =
              durationRanges.length > 0
                ? or(
                    ...durationRanges.map((range) => {
                      const lowerBound = gte(routines.durationSeconds, range.lowerSeconds);
                      return range.upperSeconds === null
                        ? lowerBound
                        : and(lowerBound, lt(routines.durationSeconds, range.upperSeconds));
                    }),
                  )
                : undefined;
            const matchingFilter = and(
              publishedRoutineFilter,
              matchFilter,
              tagExistsFilter(bodyTagIds),
              disciplineFilter,
              levelFilter,
              equipmentFilter,
              channelFilter,
              durationFilter,
            );
            const [totalRow] = await tx
              .select({ count: sql<number>`count(*)::int` })
              .from(routines)
              .innerJoin(channels, eq(routines.channelId, channels.id))
              .where(matchingFilter);
            const totalCount = totalRow?.count ?? 0;
            let pageNumber = 1;
            if (position) {
              const [beforeRow] = await tx
                .select({ count: sql<number>`count(*)::int` })
                .from(routines)
                .innerJoin(channels, eq(routines.channelId, channels.id))
                .where(
                  and(
                    matchingFilter,
                    sql`(lower(${routines.title}) < lower(${position.title}) or (lower(${routines.title}) = lower(${position.title}) and ${routines.id} < ${position.id}::uuid))`,
                  ),
                );
              const rowsBefore = beforeRow?.count ?? 0;
              pageNumber = Math.floor((rowsBefore + 1) / SEARCH_PAGE_SIZE) + 1;
            }
            const pageFilter = position
              ? sql`(lower(${routines.title}) > lower(${position.title}) or (lower(${routines.title}) = lower(${position.title}) and ${routines.id} > ${position.id}::uuid))`
              : undefined;
            const rows = await tx
              .select(publishedRoutineFields)
              .from(routines)
              .innerJoin(channels, eq(routines.channelId, channels.id))
              .where(and(matchingFilter, pageFilter))
              .orderBy(sql`lower(${routines.title})`, routines.id)
              .limit(SEARCH_PAGE_SIZE + 1);
            const pageRoutines = rows.slice(0, SEARCH_PAGE_SIZE);
            const lastRoutine = pageRoutines[pageRoutines.length - 1];
            const nextCursor =
              rows.length > SEARCH_PAGE_SIZE && lastRoutine
                ? encodeCursor(lastRoutine.title, lastRoutine.id)
                : null;
            return {
              routines: pageRoutines,
              totalCount,
              pageNumber,
              pageCount: Math.max(1, Math.ceil(totalCount / SEARCH_PAGE_SIZE)),
              nextCursor,
            };
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        ),
      );
    },
    async listChannelOptions(): Promise<CatalogChannelOption[]> {
      return queryCatalog(async () => {
        const rows = await db
          .select({ id: channels.id, displayName: channels.displayName })
          .from(channels)
          .where(
            exists(
              db
                .select({ match: sql`1` })
                .from(routines)
                .where(and(eq(routines.channelId, channels.id), publishedRoutineFilter)),
            ),
          )
          .orderBy(sql`lower(${channels.displayName})`, channels.id);
        return rows;
      });
    },
    async getPublishedRoutine(id: string): Promise<CatalogRoutineDetail | null> {
      if (!uuidPattern.test(id)) {
        return null;
      }
      return queryCatalog(() =>
        db.transaction(
          async (tx) => {
            const rows = await tx
              .select(publishedRoutineDetailFields)
              .from(routines)
              .innerJoin(channels, eq(routines.channelId, channels.id))
              .where(and(publishedRoutineDetailFilter, eq(routines.id, id)))
              .limit(1);
            const routine = rows[0];
            if (!routine) {
              return null;
            }
            const routineTagRows = await tx
              .select({ id: tags.id, kind: tags.kind, name: tags.name, slug: tags.slug })
              .from(routineTags)
              .innerJoin(tags, eq(routineTags.tagId, tags.id))
              .where(eq(routineTags.routineId, id))
              .orderBy(tags.kind, sql`lower(${tags.name})`, tags.id);
            return { ...routine, tags: routineTagRows };
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        ),
      );
    },
  };
}
