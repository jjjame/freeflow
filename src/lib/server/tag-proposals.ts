import type { PoolClient } from 'pg';
import { ReviewError } from '../review';
import { matchRoutineTags, type TagAliasTag } from '../tag-rules';
import type { TagKind } from '../taxonomy';
import { writeAuditEvent } from './audit';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';
import type { Logger } from './logger';

export interface BackfillSummary {
  status: 'completed' | 'skipped';
  routinesProcessed: number;
  routinesFailed: number;
  draftsUpdated: number;
  draftTagsAdded: number;
  publishedRoutinesProposed: number;
  publishedProposalsCreated: number;
}

export interface RoutineTagProposal {
  id: string;
  routineId: string;
  tagId: string;
  kind: TagKind;
  name: string;
  origin: 'backfill' | 'suggest';
  status: 'pending' | 'applied' | 'dismissed';
  createdAt: string;
  appliedAt: string | null;
  appliedByUserId: string | null;
}

type ListRoutineTagProposals = (
  databaseUrl: string,
  routineId: string,
  databaseSsl?: DatabaseSslMode,
) => Promise<RoutineTagProposal[]>;

type SuggestRoutineTagProposals = (
  databaseUrl: string,
  input: { routineId: string; actorUserId: string },
  databaseSsl?: DatabaseSslMode,
) => Promise<RoutineTagProposal[]>;

type ApplyRoutineTagProposals = (
  databaseUrl: string,
  input: {
    routineId: string;
    expectedVersion: number;
    proposalIds: string[];
    actorUserId: string;
  },
  databaseSsl?: DatabaseSslMode,
) => Promise<RoutineTagProposal[]>;

type DismissRoutineTagProposals = (
  databaseUrl: string,
  input: { routineId: string; proposalIds: string[]; actorUserId: string },
  databaseSsl?: DatabaseSslMode,
) => Promise<RoutineTagProposal[]>;

interface ProposalRow {
  id: string;
  routine_id: string;
  tag_id: string;
  kind: TagKind;
  name: string;
  origin: RoutineTagProposal['origin'];
  status: RoutineTagProposal['status'];
  created_at: Date;
  applied_at: Date | null;
  applied_by_user_id: string | null;
}

interface TagAliasRow {
  id: string;
  kind: TagKind;
  name: string;
  alias: string | null;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const backfillLockKey = 734022;

interface BackfillRoutineRow {
  id: string;
  status: string;
  source_title: string;
  source_description: string;
}

function toProposal(row: ProposalRow): RoutineTagProposal {
  return {
    id: row.id,
    routineId: row.routine_id,
    tagId: row.tag_id,
    kind: row.kind,
    name: row.name,
    origin: row.origin,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    appliedAt: row.applied_at === null ? null : new Date(row.applied_at).toISOString(),
    appliedByUserId: row.applied_by_user_id,
  };
}

async function loadProposals(
  database: Pick<PoolClient, 'query'>,
  routineId: string,
): Promise<RoutineTagProposal[]> {
  const result = await database.query<ProposalRow>(
    `SELECT p.id, p.routine_id, p.tag_id, t.kind, t.name, p.origin, p.status,
            p.created_at, p.applied_at, p.applied_by_user_id
       FROM routine_tag_proposals p
       JOIN tags t ON t.id = p.tag_id
      WHERE p.routine_id = $1
      ORDER BY t.kind, lower(t.name), t.id`,
    [routineId],
  );
  return result.rows.map(toProposal);
}

async function loadTagAliases(database: Pick<PoolClient, 'query'>): Promise<TagAliasTag[]> {
  const result = await database.query<TagAliasRow>(
    `SELECT t.id, t.kind, t.name, a.alias
       FROM tags t
       LEFT JOIN tag_aliases a ON a.tag_id = t.id
      ORDER BY t.id, a.normalized_alias`,
  );
  const byId = new Map<string, TagAliasTag>();
  for (const row of result.rows) {
    const tag = byId.get(row.id) ?? { id: row.id, kind: row.kind, name: row.name, aliases: [] };
    if (row.alias !== null) {
      tag.aliases.push(row.alias);
    }
    byId.set(row.id, tag);
  }
  return [...byId.values()];
}

function databaseErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : '';
}

function translateError(error: unknown): unknown {
  if (error instanceof ReviewError) {
    return error;
  }
  const code = databaseErrorCode(error);
  if (code === '23503' || code === '23514' || code === '22P02') {
    return new ReviewError('invalid');
  }
  return error;
}

async function requireEnabledActor(
  database: Pick<PoolClient, 'query'>,
  actorUserId: string,
): Promise<void> {
  const result = await database.query(
    `SELECT 1
       FROM users u
       JOIN admin_profiles p ON p.user_id = u.id
      WHERE u.id = $1 AND p.disabled = false
      LIMIT 1`,
    [actorUserId],
  );
  if (!result.rowCount) {
    throw new ReviewError('invalid');
  }
}

async function requireRoutine(
  database: Pick<PoolClient, 'query'>,
  routineId: string,
): Promise<void> {
  if (!uuidPattern.test(routineId)) {
    throw new ReviewError('not_found');
  }
  const result = await database.query('SELECT 1 FROM routines WHERE id = $1', [routineId]);
  if (!result.rowCount) {
    throw new ReviewError('not_found');
  }
}

async function lockRoutineVersion(client: PoolClient, routineId: string): Promise<number> {
  if (!uuidPattern.test(routineId)) {
    throw new ReviewError('not_found');
  }
  const result = await client.query<{ version: number }>(
    'SELECT version FROM routines WHERE id = $1 FOR UPDATE',
    [routineId],
  );
  const row = result.rows[0];
  if (!row) {
    throw new ReviewError('not_found');
  }
  return Number(row.version);
}

async function validatePendingProposalIds(
  client: PoolClient,
  routineId: string,
  proposalIds: string[],
): Promise<string[]> {
  const unique = [...new Set(proposalIds)];
  if (unique.length === 0 || unique.some((proposalId) => !uuidPattern.test(proposalId))) {
    throw new ReviewError('invalid');
  }
  const result = await client.query<{ id: string }>(
    `SELECT id
       FROM routine_tag_proposals
      WHERE routine_id = $1 AND status = 'pending' AND id = ANY($2::uuid[])`,
    [routineId, unique],
  );
  if (result.rowCount !== unique.length) {
    throw new ReviewError('invalid');
  }
  return unique;
}

export const listRoutineTagProposals: ListRoutineTagProposals = async (
  databaseUrl,
  routineId,
  databaseSsl = 'disable',
) => {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const id = routineId.trim();
  await requireRoutine(pool, id);
  return loadProposals(pool, id);
};

export const suggestRoutineTagProposals: SuggestRoutineTagProposals = async (
  databaseUrl,
  input,
  databaseSsl = 'disable',
) => {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const routineId = input.routineId.trim();
  try {
    await requireEnabledActor(pool, input.actorUserId);
    if (!uuidPattern.test(routineId)) {
      throw new ReviewError('not_found');
    }
    const result = await pool.query<{ source_title: string; source_description: string }>(
      'SELECT source_title, source_description FROM routines WHERE id = $1',
      [routineId],
    );
    const routine = result.rows[0];
    if (!routine) {
      throw new ReviewError('not_found');
    }
    const matched = matchRoutineTags({
      title: routine.source_title,
      description: routine.source_description,
      tags: await loadTagAliases(pool),
    });
    for (const tag of matched) {
      await pool.query(
        `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin, status)
         SELECT $1, $2, 'suggest', 'pending'
          WHERE NOT EXISTS (
            SELECT 1 FROM routine_tags WHERE routine_id = $1 AND tag_id = $2
          )
         ON CONFLICT (routine_id, tag_id) DO UPDATE
            SET status = 'pending', applied_at = null, applied_by_user_id = null
          WHERE routine_tag_proposals.status <> 'pending'`,
        [routineId, tag.id],
      );
    }
  } catch (error) {
    throw translateError(error);
  }
  return loadProposals(pool, routineId);
};

export const applyRoutineTagProposals: ApplyRoutineTagProposals = async (
  databaseUrl,
  input,
  databaseSsl = 'disable',
) => {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  const routineId = input.routineId.trim();
  try {
    await client.query('BEGIN');
    await requireEnabledActor(client, input.actorUserId);
    const version = await lockRoutineVersion(client, routineId);
    if (version !== input.expectedVersion) {
      throw new ReviewError('conflict');
    }
    const proposalIds = await validatePendingProposalIds(client, routineId, input.proposalIds);
    await client.query(
      `INSERT INTO routine_tags (routine_id, tag_id)
       SELECT routine_id, tag_id
         FROM routine_tag_proposals
        WHERE routine_id = $1 AND id = ANY($2::uuid[])
       ON CONFLICT DO NOTHING`,
      [routineId, proposalIds],
    );
    await client.query(
      `UPDATE routine_tag_proposals
          SET status = 'applied', applied_at = now(), applied_by_user_id = $2
        WHERE routine_id = $1 AND id = ANY($3::uuid[]) AND status = 'pending'`,
      [routineId, input.actorUserId, proposalIds],
    );
    await client.query(
      'UPDATE routines SET version = version + 1, updated_at = now() WHERE id = $1',
      [routineId],
    );
    await writeAuditEvent(client, {
      action: 'routine.tags.applied',
      actorUserId: input.actorUserId,
      entity: 'routine',
      metadata: { routineId, proposalIds },
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error);
  } finally {
    client.release();
  }
  return loadProposals(pool, routineId);
};

async function backfillRoutine(
  client: PoolClient,
  routine: BackfillRoutineRow,
  tags: TagAliasTag[],
  actorUserId: string,
  summary: BackfillSummary,
): Promise<void> {
  const matched = matchRoutineTags({
    title: routine.source_title,
    description: routine.source_description,
    tags,
  });
  if (matched.length === 0) {
    return;
  }
  const tagIds = matched.map((tag) => tag.id);
  await client.query('BEGIN');
  try {
    if (routine.status === 'published') {
      const inserted = await client.query<{ tag_id: string }>(
        `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin, status)
         SELECT $1, matched.tag_id, 'backfill', 'pending'
           FROM unnest($2::uuid[]) AS matched(tag_id)
          WHERE NOT EXISTS (
            SELECT 1 FROM routine_tags
             WHERE routine_id = $1 AND tag_id = matched.tag_id
          )
         ON CONFLICT (routine_id, tag_id) DO NOTHING
         RETURNING tag_id`,
        [routine.id, tagIds],
      );
      if (inserted.rows.length > 0) {
        summary.publishedRoutinesProposed += 1;
        summary.publishedProposalsCreated += inserted.rows.length;
      }
    } else {
      const inserted = await client.query<{ tag_id: string }>(
        `INSERT INTO routine_tags (routine_id, tag_id)
         SELECT $1, matched.tag_id
           FROM unnest($2::uuid[]) AS matched(tag_id)
         ON CONFLICT DO NOTHING
         RETURNING tag_id`,
        [routine.id, tagIds],
      );
      const insertedIds = inserted.rows.map((row) => row.tag_id);
      if (insertedIds.length > 0) {
        await client.query(
          'UPDATE routines SET version = version + 1, updated_at = now() WHERE id = $1',
          [routine.id],
        );
        await writeAuditEvent(client, {
          action: 'routine.tags.backfilled',
          actorUserId,
          entity: 'routine',
          metadata: { routineId: routine.id, tagIds: insertedIds },
        });
        summary.draftsUpdated += 1;
        summary.draftTagsAdded += insertedIds.length;
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

export async function backfillRoutineTags(
  databaseUrl: string,
  input: { actorUserId: string; logger?: Logger },
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<BackfillSummary> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  await requireEnabledActor(pool, input.actorUserId);
  const client = await pool.connect();
  let lockAcquired = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [backfillLockKey],
    );
    lockAcquired = lock.rows[0]?.locked === true;
    if (!lockAcquired) {
      input.logger?.info('tag.backfill.skipped');
      return {
        status: 'skipped',
        routinesProcessed: 0,
        routinesFailed: 0,
        draftsUpdated: 0,
        draftTagsAdded: 0,
        publishedRoutinesProposed: 0,
        publishedProposalsCreated: 0,
      };
    }
    input.logger?.info('tag.backfill.started');
    const tags = await loadTagAliases(client);
    const routines = await client.query<BackfillRoutineRow>(
      `SELECT id, status, source_title, source_description FROM routines ORDER BY id`,
    );
    const summary: BackfillSummary = {
      status: 'completed',
      routinesProcessed: 0,
      routinesFailed: 0,
      draftsUpdated: 0,
      draftTagsAdded: 0,
      publishedRoutinesProposed: 0,
      publishedProposalsCreated: 0,
    };
    for (const routine of routines.rows) {
      summary.routinesProcessed += 1;
      try {
        await backfillRoutine(client, routine, tags, input.actorUserId, summary);
      } catch (error) {
        summary.routinesFailed += 1;
        input.logger?.error('tag.backfill.routine_failed', error, { routineId: routine.id });
      }
    }
    input.logger?.info('tag.backfill.completed', { ...summary });
    return summary;
  } finally {
    if (lockAcquired) {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [backfillLockKey]);
      } finally {
        client.release();
      }
    } else {
      client.release();
    }
  }
}

export const dismissRoutineTagProposals: DismissRoutineTagProposals = async (
  databaseUrl,
  input,
  databaseSsl = 'disable',
) => {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  const routineId = input.routineId.trim();
  try {
    await client.query('BEGIN');
    await requireEnabledActor(client, input.actorUserId);
    await requireRoutine(client, routineId);
    const proposalIds = await validatePendingProposalIds(client, routineId, input.proposalIds);
    await client.query(
      `UPDATE routine_tag_proposals
          SET status = 'dismissed'
        WHERE routine_id = $1 AND id = ANY($2::uuid[]) AND status = 'pending'`,
      [routineId, proposalIds],
    );
    await writeAuditEvent(client, {
      action: 'routine.tags.dismissed',
      actorUserId: input.actorUserId,
      entity: 'routine',
      metadata: { routineId, proposalIds },
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error);
  } finally {
    client.release();
  }
  return loadProposals(pool, routineId);
};
