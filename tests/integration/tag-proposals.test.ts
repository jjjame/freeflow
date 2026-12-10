import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { CHANNEL_ID } from '../../src/lib/catalog-fixture';
import { ReviewError } from '../../src/lib/review';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import {
  applyRoutineTagProposals,
  dismissRoutineTagProposals,
  listRoutineTagProposals,
  suggestRoutineTagProposals,
  type RoutineTagProposal,
} from '../../src/lib/server/tag-proposals';
import type { TagKind } from '../../src/lib/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const seededAdminEmail = 'admin@freeflow.test';
const actorPassword = 'freeflow-tag-proposal-actor-password';
const proposalMigrationPath = fileURLToPath(
  new URL('../../drizzle/0012_routine_tag_proposals.sql', import.meta.url),
);
const journalPath = fileURLToPath(new URL('../../drizzle/meta/_journal.json', import.meta.url));

const createdRoutineIds = new Set<string>();
const createdTagIds = new Set<string>();
const createdActorIds = new Set<string>();

interface RoutineSnapshot {
  status: string;
  version: number;
  source_status: string;
  general_daily: boolean;
  source_title: string;
  source_description: string;
}

interface InsertRoutineInput {
  sourceTitle: string;
  sourceDescription?: string;
  title?: string;
  status?: 'draft' | 'published' | 'unpublished';
  sourceStatus?: 'available' | 'unavailable';
  classification?: 'clear' | 'uncertain';
  generalDaily?: boolean;
}

interface SeededTag {
  id: string;
  kind: TagKind;
  name: string;
}

interface ProposalRow {
  id: string;
  routine_id: string;
  tag_id: string;
  origin: string;
  status: string;
  applied_at: Date | null;
  applied_by_user_id: string | null;
}

interface AuditRow {
  action: string;
  entity: string | null;
  actor_user_id: string | null;
  metadata: Record<string, unknown>;
}

interface DatabaseFailure {
  code: string | undefined;
}

async function query<T extends object>(text: string, values: unknown[] = []): Promise<T[]> {
  const result = await pool.query(text, values);
  return result.rows as T[];
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

async function seededAdminId(): Promise<string> {
  const rows = await query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    seededAdminEmail,
  ]);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  return String(id);
}

async function createFreshActor(): Promise<{ id: string; email: string }> {
  const email = `tag-proposal-actor-${randomUUID()}@freeflow.test`;
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email,
    password: actorPassword,
  });
  createdActorIds.add(account.id);
  return { id: account.id, email };
}

async function createDisabledActor(): Promise<string> {
  const actor = await createFreshActor();
  await setAdminDisabled(TEST_DATABASE_URL, actor.email, true);
  return actor.id;
}

async function insertRoutine(input: InsertRoutineInput): Promise<string> {
  const id = randomUUID();
  const title = input.title ?? `Tag Proposal Routine ${randomUUID()}`;
  await query(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification, general_daily
     ) VALUES ($1, $2, $3, $4, $5, $6, 600, $7, $8, $9, $10)`,
    [
      id,
      uniqueVideoId(),
      CHANNEL_ID,
      title,
      input.sourceTitle,
      input.sourceDescription ?? 'A steady practice description',
      input.status ?? 'published',
      input.sourceStatus ?? 'available',
      input.classification ?? 'clear',
      input.generalDaily ?? false,
    ],
  );
  createdRoutineIds.add(id);
  return id;
}

async function insertTag(kind: TagKind, name: string): Promise<string> {
  const suffix = randomUUID();
  const rows = await query<{ id: string }>(
    'INSERT INTO tags (kind, name, slug) VALUES ($1, $2, $3) RETURNING id',
    [kind, name, `tag-proposal-${suffix}`],
  );
  const id = String(rows[0]?.id);
  createdTagIds.add(id);
  return id;
}

async function seededTag(kind: TagKind, name: string): Promise<SeededTag> {
  const rows = await query<{ id: string; name: string }>(
    'SELECT id, name FROM tags WHERE kind = $1 AND normalized_name = $2',
    [kind, name.toLowerCase()],
  );
  const row = rows[0];
  if (!row) {
    throw new Error(`The seeded tag ${kind}:${name} is required`);
  }
  return { id: String(row.id), kind, name: row.name };
}

async function matchingSeedTags(): Promise<SeededTag[]> {
  return [
    await seededTag('body_focus', 'Core'),
    await seededTag('discipline', 'Mobility'),
    await seededTag('experience_level', 'Beginner'),
    await seededTag('equipment', 'Blocks'),
  ];
}

function matchingSourceTitle(): string {
  return `Core Mobility Beginner Block ${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

async function routineSnapshot(routineId: string): Promise<RoutineSnapshot> {
  const rows = await query<RoutineSnapshot>(
    `SELECT status, version, source_status, general_daily, source_title, source_description
       FROM routines WHERE id = $1`,
    [routineId],
  );
  const row = rows[0];
  if (!row) {
    throw new Error('The routine should exist');
  }
  return { ...row, version: Number(row.version) };
}

async function routineTagIds(routineId: string): Promise<string[]> {
  const rows = await query<{ tag_id: string }>(
    'SELECT tag_id FROM routine_tags WHERE routine_id = $1 ORDER BY tag_id',
    [routineId],
  );
  return rows.map((row) => String(row.tag_id));
}

async function proposalRows(routineId: string): Promise<ProposalRow[]> {
  return query<ProposalRow>(
    `SELECT id, routine_id, tag_id, origin, status, applied_at, applied_by_user_id
       FROM routine_tag_proposals
      WHERE routine_id = $1
      ORDER BY id`,
    [routineId],
  );
}

async function routineAuditEvents(routineId: string, action?: string): Promise<AuditRow[]> {
  const values: unknown[] = [routineId];
  const actionClause = action ? 'AND action = $2' : '';
  if (action) {
    values.push(action);
  }
  return query<AuditRow>(
    `SELECT action, entity, actor_user_id, metadata
       FROM audit_events
      WHERE metadata->>'routineId' = $1 ${actionClause}
      ORDER BY created_at ASC, ctid ASC`,
    values,
  );
}

async function captureReviewError(operation: Promise<unknown>): Promise<ReviewError> {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(ReviewError);
    return error as ReviewError;
  }
  throw new Error('Expected the tag proposal operation to fail');
}

async function captureDatabaseError(operation: Promise<unknown>): Promise<DatabaseFailure> {
  try {
    await operation;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : undefined;
    return { code };
  }
  throw new Error('Expected the database to reject the statement');
}

async function requireProposalTable(): Promise<void> {
  const rows = await query<{ present: boolean }>(
    "SELECT to_regclass('public.routine_tag_proposals') IS NOT NULL AS present",
  );
  expect(rows[0]?.present).toBe(true);
}

function compareByKindNameId(
  left: { kind: TagKind; name: string; id: string },
  right: { kind: TagKind; name: string; id: string },
): number {
  const kindOrder = left.kind.localeCompare(right.kind);
  if (kindOrder !== 0) {
    return kindOrder;
  }
  const nameOrder = left.name.toLowerCase().localeCompare(right.name.toLowerCase());
  if (nameOrder !== 0) {
    return nameOrder;
  }
  return left.id.localeCompare(right.id);
}

function sortProposals(proposals: RoutineTagProposal[]): RoutineTagProposal[] {
  return [...proposals].sort((left, right) =>
    compareByKindNameId(
      { kind: left.kind, name: left.name, id: left.tagId },
      { kind: right.kind, name: right.name, id: right.tagId },
    ),
  );
}

function sortTags(tags: SeededTag[]): SeededTag[] {
  return [...tags].sort(compareByKindNameId);
}

function expectedProposalShape(routineId: string, tag: SeededTag) {
  return {
    routineId,
    tagId: tag.id,
    kind: tag.kind,
    name: tag.name,
    origin: 'suggest',
    status: 'pending',
    appliedAt: null,
    appliedByUserId: null,
  };
}

afterAll(async () => {
  const routineIds = [...createdRoutineIds];
  const tagIds = [...createdTagIds];
  const actorIds = [...createdActorIds];
  if (routineIds.length > 0) {
    await query("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
      routineIds,
    ]);
    await query('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await query('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  }
  if (tagIds.length > 0) {
    await query('DELETE FROM tags WHERE id = ANY($1::uuid[])', [tagIds]);
  }
  if (actorIds.length > 0) {
    await query('DELETE FROM audit_events WHERE actor_user_id = ANY($1::text[])', [actorIds]);
    await query('DELETE FROM sessions WHERE user_id = ANY($1::text[])', [actorIds]);
    await query('DELETE FROM accounts WHERE user_id = ANY($1::text[])', [actorIds]);
    await query('DELETE FROM admin_profiles WHERE user_id = ANY($1::text[])', [actorIds]);
    await query('DELETE FROM users WHERE id = ANY($1::text[])', [actorIds]);
  }
  await pool.end();
});

describe('routine tag proposals migration', () => {
  it('ships the proposal migration as journal revision 1735689600012', () => {
    expect(existsSync(proposalMigrationPath)).toBe(true);

    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
      entries: Array<{ idx: number; version: string; when: number; tag: string }>;
    };

    expect(journal.entries.find((entry) => entry.idx === 12)).toEqual({
      idx: 12,
      version: '7',
      when: 1735689600012,
      tag: '0012_routine_tag_proposals',
      breakpoints: true,
    });
  });

  it('creates the documented columns with their types, nullability and defaults', async () => {
    await requireProposalTable();

    const columns = await query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'routine_tag_proposals'`,
    );
    const byName = new Map(columns.map((column) => [column.column_name, column]));

    expect([...byName.keys()].sort()).toEqual([
      'applied_at',
      'applied_by_user_id',
      'created_at',
      'id',
      'origin',
      'routine_id',
      'status',
      'tag_id',
    ]);
    expect(byName.get('id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
    expect(byName.get('routine_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
    expect(byName.get('tag_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
    expect(byName.get('origin')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    expect(byName.get('status')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    expect(byName.get('created_at')).toMatchObject({
      data_type: 'timestamp with time zone',
      is_nullable: 'NO',
    });
    expect(byName.get('applied_at')).toMatchObject({
      data_type: 'timestamp with time zone',
      is_nullable: 'YES',
    });
    expect(byName.get('applied_by_user_id')).toMatchObject({
      data_type: 'text',
      is_nullable: 'YES',
    });
    expect(byName.get('status')?.column_default ?? '').toContain('pending');
    expect(byName.get('created_at')?.column_default ?? '').toContain('now()');
    expect(byName.get('applied_at')?.column_default ?? '').toBe('');
    expect(byName.get('applied_by_user_id')?.column_default ?? '').toBe('');
  });

  it('uses a uuid primary key and a unique routine and tag pair', async () => {
    await requireProposalTable();
    const routineId = await insertRoutine({ sourceTitle: 'Unique Pair Fixture' });
    const tagId = await insertTag('body_focus', `Unique Pair ${randomUUID()}`);
    const user = await createFreshActor();

    const constraints = await query<{ conname: string; contype: string; definition: string }>(
      `SELECT conname, contype, pg_get_constraintdef(oid) AS definition
         FROM pg_constraint
        WHERE conrelid = to_regclass('public.routine_tag_proposals')`,
    );
    const primaryKey = constraints.find((constraint) => constraint.contype === 'p');
    expect(primaryKey?.definition).toMatch(/PRIMARY KEY\s*\(id\)/i);

    await query(
      `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin, applied_by_user_id)
       VALUES ($1, $2, 'suggest', $3)`,
      [routineId, tagId, user.id],
    );
    const error = await captureDatabaseError(
      query(
        `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin)
         VALUES ($1, $2, 'backfill')`,
        [routineId, tagId],
      ),
    );

    expect(error.code).toBe('23505');
    expect(await proposalRows(routineId)).toHaveLength(1);
  });

  it('rejects an origin outside backfill and suggest', async () => {
    await requireProposalTable();
    const routineId = await insertRoutine({ sourceTitle: 'Origin Fixture' });
    const tagId = await insertTag('body_focus', `Origin Fixture ${randomUUID()}`);

    const error = await captureDatabaseError(
      query(
        `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin)
         VALUES ($1, $2, 'other')`,
        [routineId, tagId],
      ),
    );

    expect(error.code).toBe('23514');
    expect(await proposalRows(routineId)).toEqual([]);
  });

  it('rejects a status outside pending, applied and dismissed', async () => {
    await requireProposalTable();
    const routineId = await insertRoutine({ sourceTitle: 'Status Fixture' });
    const tagId = await insertTag('body_focus', `Status Fixture ${randomUUID()}`);

    const error = await captureDatabaseError(
      query(
        `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin, status)
         VALUES ($1, $2, 'suggest', 'other')`,
        [routineId, tagId],
      ),
    );

    expect(error.code).toBe('23514');
    expect(await proposalRows(routineId)).toEqual([]);
  });

  it('defaults a new proposal to pending with no applied attribution', async () => {
    await requireProposalTable();
    const routineId = await insertRoutine({ sourceTitle: 'Default Fixture' });
    const tagId = await insertTag('body_focus', `Default Fixture ${randomUUID()}`);

    const inserted = await query<{
      status: string;
      created_at: Date;
      applied_at: Date | null;
      applied_by_user_id: string | null;
    }>(
      `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin)
       VALUES ($1, $2, 'suggest')
       RETURNING status, created_at, applied_at, applied_by_user_id`,
      [routineId, tagId],
    );

    expect(inserted[0]).toMatchObject({
      status: 'pending',
      applied_at: null,
      applied_by_user_id: null,
    });
    expect(inserted[0]?.created_at).toBeInstanceOf(Date);
  });

  it('cascades proposals when the routine is deleted', async () => {
    await requireProposalTable();
    const routineId = await insertRoutine({ sourceTitle: 'Routine Cascade Fixture' });
    const tagId = await insertTag('body_focus', `Routine Cascade ${randomUUID()}`);
    await query(
      `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin)
       VALUES ($1, $2, 'suggest')`,
      [routineId, tagId],
    );

    await query('DELETE FROM routines WHERE id = $1', [routineId]);
    createdRoutineIds.delete(routineId);

    expect(await proposalRows(routineId)).toEqual([]);
  });

  it('cascades proposals when the tag is deleted', async () => {
    await requireProposalTable();
    const routineId = await insertRoutine({ sourceTitle: 'Tag Cascade Fixture' });
    const tagId = await insertTag('body_focus', `Tag Cascade ${randomUUID()}`);
    await query(
      `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin)
       VALUES ($1, $2, 'suggest')`,
      [routineId, tagId],
    );

    await query('DELETE FROM tags WHERE id = $1', [tagId]);
    createdTagIds.delete(tagId);

    expect(await proposalRows(routineId)).toEqual([]);
  });

  it('rejects proposals for an unknown routine, tag or applied user', async () => {
    await requireProposalTable();
    const routineId = await insertRoutine({ sourceTitle: 'Reference Fixture' });
    const tagId = await insertTag('body_focus', `Reference Fixture ${randomUUID()}`);

    const unknownRoutine = await captureDatabaseError(
      query(
        `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin)
         VALUES ($1, $2, 'suggest')`,
        [randomUUID(), tagId],
      ),
    );
    expect(unknownRoutine.code).toBe('23503');

    const unknownTag = await captureDatabaseError(
      query(
        `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin)
         VALUES ($1, $2, 'suggest')`,
        [routineId, randomUUID()],
      ),
    );
    expect(unknownTag.code).toBe('23503');

    const unknownUser = await captureDatabaseError(
      query(
        `INSERT INTO routine_tag_proposals (routine_id, tag_id, origin, applied_by_user_id)
         VALUES ($1, $2, 'suggest', $3)`,
        [routineId, tagId, randomUUID()],
      ),
    );
    expect(unknownUser.code).toBe('23503');
    expect(await proposalRows(routineId)).toEqual([]);
  });

  it('indexes routine and status', async () => {
    await requireProposalTable();

    const indexes = await query<{ indexdef: string }>(
      `SELECT indexdef
         FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'routine_tag_proposals'`,
    );

    expect(indexes.some((index) => /\(routine_id,\s*status\)/i.test(index.indexdef))).toBe(true);
  });
});

describe('routine tag proposal listing', () => {
  it('returns no proposals for a routine without any', async () => {
    const routineId = await insertRoutine({ sourceTitle: 'Empty Proposal Fixture' });

    await expect(listRoutineTagProposals(TEST_DATABASE_URL, routineId)).resolves.toEqual([]);
  });

  it('rejects an unknown or malformed routine with not_found', async () => {
    for (const routineId of [randomUUID(), 'not-a-routine-id']) {
      const error = await captureReviewError(listRoutineTagProposals(TEST_DATABASE_URL, routineId));
      expect(error.code).toBe('not_found');
    }
  });
});

describe('routine tag suggestions', () => {
  it('creates pending suggest proposals from stored source text without changing the routine', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'published',
      sourceStatus: 'unavailable',
      generalDaily: true,
    });
    const before = await routineSnapshot(routineId);
    const expected = sortTags(await matchingSeedTags());

    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId: await seededAdminId(),
    });

    expect(sortProposals(suggestions)).toEqual(
      expected.map((tag) => expect.objectContaining(expectedProposalShape(routineId, tag))),
    );
    for (const proposal of suggestions) {
      expect(typeof proposal.id).toBe('string');
      expect(proposal.id).not.toBe('');
      expect(typeof proposal.createdAt).toBe('string');
      expect(proposal.createdAt).not.toBe('');
    }
    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    expect(await routineAuditEvents(routineId)).toEqual([]);

    const rows = await proposalRows(routineId);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row).toMatchObject({
        routine_id: routineId,
        origin: 'suggest',
        status: 'pending',
        applied_at: null,
        applied_by_user_id: null,
      });
    }
    expect(sortProposals(await listRoutineTagProposals(TEST_DATABASE_URL, routineId))).toEqual(
      sortProposals(suggestions),
    );
  });

  it('does not propose a matching tag that is already on the routine', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const [core, mobility, beginner, blocks] = await matchingSeedTags();
    await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      routineId,
      core.id,
    ]);

    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId: await seededAdminId(),
    });

    expect(sortProposals(suggestions).map((proposal) => proposal.tagId)).toEqual(
      sortTags([mobility, beginner, blocks]).map((tag) => tag.id),
    );
    expect(await routineTagIds(routineId)).toEqual([core.id]);
  });

  it('creates no proposal when the stored source text matches no alias', async () => {
    const routineId = await insertRoutine({
      sourceTitle: `Quiet Rest ${randomUUID().replaceAll('-', '').slice(0, 10)}`,
      sourceDescription: 'Gentle breathing without named equipment',
    });
    const before = await routineSnapshot(routineId);

    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId: await seededAdminId(),
    });

    expect(suggestions).toEqual([]);
    expect(await listRoutineTagProposals(TEST_DATABASE_URL, routineId)).toEqual([]);
    expect(await proposalRows(routineId)).toEqual([]);
    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('keeps one proposal per match when suggest is repeated', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const first = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId: await seededAdminId(),
    });

    const second = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId: await seededAdminId(),
    });

    expect(sortProposals(second)).toEqual(sortProposals(first));
    expect(await proposalRows(routineId)).toHaveLength(4);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('keeps one proposal per match across concurrent suggestions', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();

    await Promise.all([
      suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId }),
      suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId }),
    ]);

    const rows = await proposalRows(routineId);
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((row) => row.tag_id)).size).toBe(4);
  });

  it('resets an applied match that is no longer on the routine to pending', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const first = await suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId });
    const core = first.find((proposal) => proposal.name === 'Core');
    expect(core).toBeDefined();

    await applyRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      proposalIds: [core?.id ?? ''],
      actorUserId,
    });
    await query('DELETE FROM routine_tags WHERE routine_id = $1 AND tag_id = $2', [
      routineId,
      core?.tagId,
    ]);

    const second = await suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId });
    const reset = second.find((proposal) => proposal.id === core?.id);

    expect(reset).toMatchObject({ status: 'pending', appliedAt: null, appliedByUserId: null });
    expect(await proposalRows(routineId)).toHaveLength(4);
  });

  it('resets a dismissed match back to pending', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const first = await suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId });
    const mobility = first.find((proposal) => proposal.name === 'Mobility');
    expect(mobility).toBeDefined();

    await dismissRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      proposalIds: [mobility?.id ?? ''],
      actorUserId,
    });

    const second = await suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId });
    const reset = second.find((proposal) => proposal.id === mobility?.id);

    expect(reset).toMatchObject({ status: 'pending', appliedAt: null, appliedByUserId: null });
    expect(await proposalRows(routineId)).toHaveLength(4);
  });

  it('rejects a disabled actor with invalid and no changes', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const disabledActorId = await createDisabledActor();
    const before = await routineSnapshot(routineId);

    const error = await captureReviewError(
      suggestRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        actorUserId: disabledActorId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await proposalRows(routineId)).toEqual([]);
    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('rejects an unknown or malformed routine with not_found', async () => {
    const actorUserId = await seededAdminId();
    for (const routineId of [randomUUID(), 'not-a-routine-id']) {
      const error = await captureReviewError(
        suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId }),
      );
      expect(error.code).toBe('not_found');
    }
  });
});

describe('routine tag proposal application', () => {
  it('adds only selected tags, marks them applied, increments the version once and audits', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'published',
      sourceStatus: 'unavailable',
      generalDaily: true,
    });
    const actorUserId = await seededAdminId();
    const before = await routineSnapshot(routineId);
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const selected = suggestions.filter((proposal) => ['Core', 'Beginner'].includes(proposal.name));
    const unselected = suggestions.filter(
      (proposal) => !['Core', 'Beginner'].includes(proposal.name),
    );

    const applied = await applyRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: before.version,
      proposalIds: selected.map((proposal) => proposal.id),
      actorUserId,
    });

    const after = await routineSnapshot(routineId);
    expect(after).toEqual({
      ...before,
      version: before.version + 1,
      status: before.status,
      source_status: before.source_status,
      general_daily: before.general_daily,
    });
    expect(await routineTagIds(routineId)).toEqual(
      selected.map((proposal) => proposal.tagId).sort(),
    );

    const rows = await proposalRows(routineId);
    for (const proposal of selected) {
      const row = rows.find((candidate) => candidate.id === proposal.id);
      expect(row).toMatchObject({
        status: 'applied',
        applied_by_user_id: actorUserId,
      });
      expect(row?.applied_at).toBeInstanceOf(Date);
      const returned = applied.find((candidate) => candidate.id === proposal.id);
      expect(returned).toMatchObject({
        status: 'applied',
        appliedByUserId: actorUserId,
      });
      expect(typeof returned?.appliedAt).toBe('string');
      expect(returned?.appliedAt).not.toBe('');
    }
    for (const proposal of unselected) {
      const row = rows.find((candidate) => candidate.id === proposal.id);
      expect(row).toMatchObject({
        status: 'pending',
        applied_at: null,
        applied_by_user_id: null,
      });
    }

    const audits = await routineAuditEvents(routineId);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'routine.tags.applied',
      entity: 'routine',
      actor_user_id: actorUserId,
    });
    expect(JSON.stringify(audits[0]?.metadata)).toContain(routineId);
    expect(JSON.stringify(audits[0]?.metadata)).not.toContain(TEST_DATABASE_URL);
    expect(JSON.stringify(audits[0]?.metadata)).not.toContain('postgres://');
  });

  it('adds a selected tag once when the tag is already on the routine', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const core = suggestions.find((proposal) => proposal.name === 'Core');
    expect(core).toBeDefined();
    await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      routineId,
      core?.tagId,
    ]);

    await applyRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      proposalIds: [core?.id ?? ''],
      actorUserId,
    });

    const assigned = await query<{ count: number }>(
      'SELECT count(*)::int AS count FROM routine_tags WHERE routine_id = $1 AND tag_id = $2',
      [routineId, core?.tagId],
    );
    expect(Number(assigned[0]?.count)).toBe(1);
    expect(await routineSnapshot(routineId)).toMatchObject({ version: 2 });
    const auditRows = await routineAuditEvents(routineId, 'routine.tags.applied');
    expect(auditRows).toHaveLength(1);
  });

  it('leaves an unselected dismissed proposal dismissed when applying', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const core = suggestions.find((proposal) => proposal.name === 'Core');
    const mobility = suggestions.find((proposal) => proposal.name === 'Mobility');
    expect(core).toBeDefined();
    expect(mobility).toBeDefined();
    await dismissRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      proposalIds: [mobility?.id ?? ''],
      actorUserId,
    });

    await applyRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      proposalIds: [core?.id ?? ''],
      actorUserId,
    });

    const rows = await proposalRows(routineId);
    expect(rows.find((row) => row.id === mobility?.id)).toMatchObject({ status: 'dismissed' });
    expect(rows.find((row) => row.id === core?.id)).toMatchObject({ status: 'applied' });
    expect(await routineTagIds(routineId)).toEqual([core?.tagId]);
    expect(await routineSnapshot(routineId)).toMatchObject({ version: 2 });
    expect(await routineAuditEvents(routineId)).toEqual([
      expect.objectContaining({ action: 'routine.tags.dismissed' }),
      expect.objectContaining({ action: 'routine.tags.applied' }),
    ]);
  });

  it('rejects a stale version with conflict and changes nothing', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    await query('UPDATE routines SET version = 2 WHERE id = $1', [routineId]);
    const before = await routineSnapshot(routineId);

    const error = await captureReviewError(
      applyRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 1,
        proposalIds: [suggestions[0]?.id ?? ''],
        actorUserId,
      }),
    );

    expect(error.code).toBe('conflict');
    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    expect((await proposalRows(routineId)).every((row) => row.status === 'pending')).toBe(true);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('rejects a selection containing a proposal from another routine atomically', async () => {
    const firstRoutineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const secondRoutineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const firstSuggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId: firstRoutineId,
      actorUserId,
    });
    const secondSuggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId: secondRoutineId,
      actorUserId,
    });
    const firstBefore = await routineSnapshot(firstRoutineId);
    const secondBefore = await routineSnapshot(secondRoutineId);

    const error = await captureReviewError(
      applyRoutineTagProposals(TEST_DATABASE_URL, {
        routineId: firstRoutineId,
        expectedVersion: firstBefore.version,
        proposalIds: [firstSuggestions[0]?.id ?? '', secondSuggestions[0]?.id ?? ''],
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await routineSnapshot(firstRoutineId)).toEqual(firstBefore);
    expect(await routineSnapshot(secondRoutineId)).toEqual(secondBefore);
    expect(await routineTagIds(firstRoutineId)).toEqual([]);
    expect((await proposalRows(firstRoutineId)).every((row) => row.status === 'pending')).toBe(
      true,
    );
    expect((await proposalRows(secondRoutineId)).every((row) => row.status === 'pending')).toBe(
      true,
    );
    expect(await routineAuditEvents(firstRoutineId)).toEqual([]);
  });

  it('rejects an unknown or malformed proposal id with invalid and no changes', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    await suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId });
    const before = await routineSnapshot(routineId);

    for (const proposalId of [randomUUID(), 'not-a-proposal-id']) {
      const error = await captureReviewError(
        applyRoutineTagProposals(TEST_DATABASE_URL, {
          routineId,
          expectedVersion: before.version,
          proposalIds: [proposalId],
          actorUserId,
        }),
      );
      expect(error.code).toBe('invalid');
    }

    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    expect((await proposalRows(routineId)).every((row) => row.status === 'pending')).toBe(true);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('rejects an already applied proposal with invalid and does not duplicate the assignment', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const core = suggestions.find((proposal) => proposal.name === 'Core');
    expect(core).toBeDefined();
    await applyRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      expectedVersion: 1,
      proposalIds: [core?.id ?? ''],
      actorUserId,
    });

    const error = await captureReviewError(
      applyRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 2,
        proposalIds: [core?.id ?? ''],
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await routineTagIds(routineId)).toEqual([core?.tagId]);
    expect(await routineSnapshot(routineId)).toMatchObject({ version: 2 });
    expect(await routineAuditEvents(routineId, 'routine.tags.applied')).toHaveLength(1);
  });

  it('rejects a disabled actor with invalid and no changes', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const disabledActorId = await createDisabledActor();
    const before = await routineSnapshot(routineId);

    const error = await captureReviewError(
      applyRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: before.version,
        proposalIds: [suggestions[0]?.id ?? ''],
        actorUserId: disabledActorId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    expect((await proposalRows(routineId)).every((row) => row.status === 'pending')).toBe(true);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('commits one of two concurrent applies at the same version', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const first = suggestions.find((proposal) => proposal.name === 'Core');
    const second = suggestions.find((proposal) => proposal.name === 'Beginner');
    expect(first).toBeDefined();
    expect(second).toBeDefined();

    const outcomes = await Promise.allSettled([
      applyRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 1,
        proposalIds: [first?.id ?? ''],
        actorUserId,
      }),
      applyRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: 1,
        proposalIds: [second?.id ?? ''],
        actorUserId,
      }),
    ]);

    const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const rejected = outcomes.filter(
      (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const conflict = rejected[0]?.reason as ReviewError;
    expect(conflict).toBeInstanceOf(ReviewError);
    expect(conflict.code).toBe('conflict');
    expect(await routineSnapshot(routineId)).toMatchObject({ version: 2 });
    expect(await routineTagIds(routineId)).toHaveLength(1);
    expect(await routineAuditEvents(routineId, 'routine.tags.applied')).toHaveLength(1);
    const rows = await proposalRows(routineId);
    expect(rows.filter((row) => row.status === 'applied')).toHaveLength(1);
    expect(rows.filter((row) => row.status === 'pending')).toHaveLength(3);
  });

  it('rejects an unknown or malformed routine with not_found', async () => {
    const actorUserId = await seededAdminId();
    for (const routineId of [randomUUID(), 'not-a-routine-id']) {
      const error = await captureReviewError(
        applyRoutineTagProposals(TEST_DATABASE_URL, {
          routineId,
          expectedVersion: 1,
          proposalIds: [],
          actorUserId,
        }),
      );
      expect(error.code).toBe('not_found');
    }
  });
});

describe('routine tag proposal dismissal', () => {
  it('dismisses only selected pending proposals and audits without changing tags', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'published',
      sourceStatus: 'unavailable',
      generalDaily: true,
    });
    const actorUserId = await seededAdminId();
    const before = await routineSnapshot(routineId);
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const selected = suggestions.filter((proposal) =>
      ['Mobility', 'Blocks'].includes(proposal.name),
    );
    const unselected = suggestions.filter(
      (proposal) => !['Mobility', 'Blocks'].includes(proposal.name),
    );

    await dismissRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      proposalIds: selected.map((proposal) => proposal.id),
      actorUserId,
    });

    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    const rows = await proposalRows(routineId);
    for (const proposal of selected) {
      expect(rows.find((row) => row.id === proposal.id)).toMatchObject({
        status: 'dismissed',
      });
    }
    for (const proposal of unselected) {
      expect(rows.find((row) => row.id === proposal.id)).toMatchObject({
        status: 'pending',
        applied_at: null,
        applied_by_user_id: null,
      });
    }
    const audits = await routineAuditEvents(routineId);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'routine.tags.dismissed',
      entity: 'routine',
      actor_user_id: actorUserId,
    });
    expect(JSON.stringify(audits[0]?.metadata)).toContain(routineId);
    expect(await routineAuditEvents(routineId, 'routine.tags.applied')).toEqual([]);
  });

  it('rejects a dismissed proposal on both apply and dismiss with no changes', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const mobility = suggestions.find((proposal) => proposal.name === 'Mobility');
    expect(mobility).toBeDefined();
    await dismissRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      proposalIds: [mobility?.id ?? ''],
      actorUserId,
    });
    const before = await routineSnapshot(routineId);

    const dismissError = await captureReviewError(
      dismissRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        proposalIds: [mobility?.id ?? ''],
        actorUserId,
      }),
    );
    expect(dismissError.code).toBe('invalid');

    const applyError = await captureReviewError(
      applyRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        expectedVersion: before.version,
        proposalIds: [mobility?.id ?? ''],
        actorUserId,
      }),
    );
    expect(applyError.code).toBe('invalid');

    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    expect(await routineAuditEvents(routineId, 'routine.tags.applied')).toEqual([]);
    expect(await routineAuditEvents(routineId, 'routine.tags.dismissed')).toHaveLength(1);
  });

  it('rejects a proposal from another routine with invalid and no changes', async () => {
    const firstRoutineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const secondRoutineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const firstSuggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId: firstRoutineId,
      actorUserId,
    });
    const secondSuggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId: secondRoutineId,
      actorUserId,
    });
    const secondBefore = await routineSnapshot(secondRoutineId);

    const error = await captureReviewError(
      dismissRoutineTagProposals(TEST_DATABASE_URL, {
        routineId: firstRoutineId,
        proposalIds: [secondSuggestions[0]?.id ?? ''],
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await routineSnapshot(firstRoutineId)).toMatchObject({ version: 1 });
    expect(await routineSnapshot(secondRoutineId)).toEqual(secondBefore);
    expect((await proposalRows(firstRoutineId)).every((row) => row.status === 'pending')).toBe(
      true,
    );
    expect((await proposalRows(secondRoutineId)).every((row) => row.status === 'pending')).toBe(
      true,
    );
    expect(await routineAuditEvents(firstRoutineId)).toEqual([]);
    expect(await routineAuditEvents(secondRoutineId)).toEqual([]);
    expect(firstSuggestions).toHaveLength(4);
  });

  it('rejects an unknown or malformed proposal id with invalid and no changes', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    await suggestRoutineTagProposals(TEST_DATABASE_URL, { routineId, actorUserId });
    const before = await routineSnapshot(routineId);

    for (const proposalId of [randomUUID(), 'not-a-proposal-id']) {
      const error = await captureReviewError(
        dismissRoutineTagProposals(TEST_DATABASE_URL, {
          routineId,
          proposalIds: [proposalId],
          actorUserId,
        }),
      );
      expect(error.code).toBe('invalid');
    }

    expect(await routineSnapshot(routineId)).toEqual(before);
    expect((await proposalRows(routineId)).every((row) => row.status === 'pending')).toBe(true);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('rejects a disabled actor with invalid and no changes', async () => {
    const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
    const actorUserId = await seededAdminId();
    const suggestions = await suggestRoutineTagProposals(TEST_DATABASE_URL, {
      routineId,
      actorUserId,
    });
    const disabledActorId = await createDisabledActor();
    const before = await routineSnapshot(routineId);

    const error = await captureReviewError(
      dismissRoutineTagProposals(TEST_DATABASE_URL, {
        routineId,
        proposalIds: [suggestions[0]?.id ?? ''],
        actorUserId: disabledActorId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await routineSnapshot(routineId)).toEqual(before);
    expect((await proposalRows(routineId)).every((row) => row.status === 'pending')).toBe(true);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('rejects an unknown or malformed routine with not_found', async () => {
    const actorUserId = await seededAdminId();
    for (const routineId of [randomUUID(), 'not-a-routine-id']) {
      const error = await captureReviewError(
        dismissRoutineTagProposals(TEST_DATABASE_URL, {
          routineId,
          proposalIds: [],
          actorUserId,
        }),
      );
      expect(error.code).toBe('not_found');
    }
  });
});
