import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CHANNEL_ID } from '../../src/lib/catalog-fixture';
import type { CatalogRoutineDetail } from '../../src/lib/catalog';
import type { VisitorPreferences } from '../../src/lib/local-data';
import { ReviewError } from '../../src/lib/review';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { getCatalogService } from '../../src/lib/server/catalog';
import { selectDailyRoutine } from '../../src/lib/server/daily';
import { createLogger } from '../../src/lib/server/logger';
import {
  applyRoutineTagProposals,
  backfillRoutineTags,
  dismissRoutineTagProposals,
  type BackfillSummary,
} from '../../src/lib/server/tag-proposals';
import type { TagKind } from '../../src/lib/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const seededAdminEmail = 'admin@freeflow.test';
const actorPassword = 'freeflow-backfill-actor-password';
const backfillLockKey = 734022;
const dailyDate = '2026-12-10';

const createdRoutineIds = new Set<string>();
const createdTagIds = new Set<string>();
const createdActorIds = new Set<string>();
const originalRoutineSourceText = new Map<
  string,
  { source_title: string; source_description: string }
>();

interface RoutineSnapshot {
  status: string;
  version: number;
  source_status: string;
  general_daily: boolean;
  source_title: string;
  source_description: string;
  updated_at: Date;
}

interface InsertRoutineInput {
  sourceTitle: string;
  sourceDescription?: string;
  title?: string;
  status?: 'draft' | 'published' | 'unpublished';
  sourceStatus?: 'available' | 'unavailable';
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

interface CreatedTag extends SeededTag {
  slug: string;
}

async function query<T extends object>(text: string, values: unknown[] = []): Promise<T[]> {
  const result = await pool.query(text, values);
  return result.rows as T[];
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 12);
}

function uniqueVideoId(): string {
  return `b${randomUUID().replaceAll('-', '').slice(0, 11)}`;
}

function matchingSourceTitle(token = uniqueToken()): string {
  return `Core Mobility Beginner Block ${token}`;
}

function matchingSourceDescription(token = uniqueToken()): string {
  return `Steady practice description ${token}`;
}

function preferences(overrides: Partial<VisitorPreferences> = {}): VisitorPreferences {
  return {
    body: [],
    discipline: [],
    level: [],
    equipment: [],
    duration: [],
    channel: [],
    ...overrides,
  };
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
  const email = `tag-backfill-actor-${randomUUID()}@freeflow.test`;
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
  const title = input.title ?? `Backfill routine ${randomUUID()}`;
  await query(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification, general_daily, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 600, $7, $8, 'clear', $9,
       '2000-01-01T00:00:00Z', '2000-01-01T00:00:00Z')`,
    [
      id,
      uniqueVideoId(),
      CHANNEL_ID,
      title,
      input.sourceTitle,
      input.sourceDescription ?? matchingSourceDescription(),
      input.status ?? 'draft',
      input.sourceStatus ?? 'available',
      input.generalDaily ?? false,
    ],
  );
  createdRoutineIds.add(id);
  return id;
}

async function insertTag(kind: TagKind, name: string): Promise<CreatedTag> {
  const id = randomUUID();
  const slug = `backfill-${id}`;
  await query('INSERT INTO tags (id, kind, name, slug) VALUES ($1, $2, $3, $4)', [
    id,
    kind,
    name,
    slug,
  ]);
  createdTagIds.add(id);
  return { id, kind, name, slug };
}

async function assignTags(routineId: string, tagIds: string[]): Promise<void> {
  for (const tagId of tagIds) {
    await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      routineId,
      tagId,
    ]);
  }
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

async function routineSnapshot(routineId: string): Promise<RoutineSnapshot> {
  const rows = await query<RoutineSnapshot>(
    `SELECT status, version, source_status, general_daily, source_title, source_description,
            updated_at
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

async function totalRoutineCount(): Promise<number> {
  const rows = await query<{ count: number }>('SELECT count(*)::int AS count FROM routines');
  return Number(rows[0]?.count ?? 0);
}

async function captureReviewError(operation: Promise<unknown>): Promise<ReviewError> {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(ReviewError);
    return error as ReviewError;
  }
  throw new Error('Expected the backfill operation to fail');
}

async function expectNoRoutineChange(
  routineId: string,
  before: RoutineSnapshot,
  expectedTagIds: string[] = [],
): Promise<void> {
  expect(await routineSnapshot(routineId)).toEqual(before);
  expect(await routineTagIds(routineId)).toEqual([...expectedTagIds].sort());
  expect(await proposalRows(routineId)).toEqual([]);
  expect(await routineAuditEvents(routineId)).toEqual([]);
}

async function expectAdvisoryLockFree(): Promise<void> {
  const client = await pool.connect();
  try {
    const result = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS acquired',
      [backfillLockKey],
    );
    expect(result.rows[0]?.acquired).toBe(true);
    await client.query('SELECT pg_advisory_unlock($1)', [backfillLockKey]);
  } finally {
    client.release();
  }
}

function expectZeroSummary(
  summary: BackfillSummary,
  status: BackfillSummary['status'] = 'completed',
): void {
  const zeroCounts = {
    routinesFailed: 0,
    draftsUpdated: 0,
    draftTagsAdded: 0,
    publishedRoutinesProposed: 0,
    publishedProposalsCreated: 0,
  };
  if (status === 'skipped') {
    expect(summary).toEqual({ status: 'skipped', routinesProcessed: 0, ...zeroCounts });
    return;
  }
  expect(summary).toMatchObject({ status: 'completed', ...zeroCounts });
}

beforeAll(async () => {
  const rows = await query<{ id: string; source_title: string; source_description: string }>(
    'SELECT id, source_title, source_description FROM routines',
  );
  for (const row of rows) {
    originalRoutineSourceText.set(row.id, {
      source_title: row.source_title,
      source_description: row.source_description,
    });
  }
  const isolationText = `zz${uniqueToken()}`;
  await query('UPDATE routines SET source_title = $1, source_description = $1', [isolationText]);
});

afterEach(async () => {
  const routineIds = [...createdRoutineIds];
  const tagIds = [...createdTagIds];
  const actorIds = [...createdActorIds];
  createdRoutineIds.clear();
  createdTagIds.clear();
  createdActorIds.clear();
  if (routineIds.length > 0) {
    await query("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
      routineIds,
    ]);
    await query('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await query('DELETE FROM routine_tag_proposals WHERE routine_id = ANY($1::uuid[])', [
      routineIds,
    ]);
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
});

afterAll(async () => {
  for (const [routineId, sourceText] of originalRoutineSourceText) {
    await query('UPDATE routines SET source_title = $2, source_description = $3 WHERE id = $1', [
      routineId,
      sourceText.source_title,
      sourceText.source_description,
    ]);
  }
  await pool.end();
});

describe('backfill authorisation', () => {
  it('rejects a disabled actor with invalid and changes nothing', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'draft',
    });
    const actorUserId = await createDisabledActor();
    const before = await routineSnapshot(routineId);

    const error = await captureReviewError(
      backfillRoutineTags(TEST_DATABASE_URL, { actorUserId }),
    );

    expect(error.code).toBe('invalid');
    await expectNoRoutineChange(routineId, before);
  });

  it('rejects an unknown actor id with invalid and changes nothing', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'draft',
    });
    const before = await routineSnapshot(routineId);

    const error = await captureReviewError(
      backfillRoutineTags(TEST_DATABASE_URL, { actorUserId: randomUUID() }),
    );

    expect(error.code).toBe('invalid');
    await expectNoRoutineChange(routineId, before);
  });

  it('leaves the advisory lock free after a rejected call so the next run completes', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'draft',
    });
    const disabledActorId = await createDisabledActor();

    const error = await captureReviewError(
      backfillRoutineTags(TEST_DATABASE_URL, { actorUserId: disabledActorId }),
    );
    expect(error.code).toBe('invalid');
    await expectAdvisoryLockFree();

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    expect(summary.status).toBe('completed');
    expect(summary.draftsUpdated).toBe(1);
    expect(summary.draftTagsAdded).toBe(4);
    expect(await routineTagIds(routineId)).toEqual(
      (await matchingSeedTags()).map((tag) => tag.id).sort(),
    );
  });
});

describe('backfill draft routines', () => {
  it('adds matched tags once, increments the version and audits the added tag ids', async () => {
    const token = uniqueToken();
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(token),
      sourceDescription: matchingSourceDescription(token),
      status: 'draft',
    });
    const actorUserId = await seededAdminId();
    const before = await routineSnapshot(routineId);
    const expectedTags = await matchingSeedTags();
    const totalRoutines = await totalRoutineCount();

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, { actorUserId });

    expect(summary).toEqual({
      status: 'completed',
      routinesProcessed: totalRoutines,
      routinesFailed: 0,
      draftsUpdated: 1,
      draftTagsAdded: 4,
      publishedRoutinesProposed: 0,
      publishedProposalsCreated: 0,
    });
    expect(await routineTagIds(routineId)).toEqual(
      expectedTags.map((tag) => tag.id).sort(),
    );

    const after = await routineSnapshot(routineId);
    expect(after.version).toBe(before.version + 1);
    expect(after.updated_at.getTime()).toBeGreaterThan(before.updated_at.getTime());
    expect(after).toMatchObject({
      status: before.status,
      source_status: before.source_status,
      general_daily: before.general_daily,
    });
    expect(await proposalRows(routineId)).toEqual([]);

    const audits = await routineAuditEvents(routineId, 'routine.tags.backfilled');
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'routine.tags.backfilled',
      entity: 'routine',
      actor_user_id: actorUserId,
    });
    const metadata = JSON.stringify(audits[0]?.metadata);
    expect(metadata).toContain(routineId);
    for (const tag of expectedTags) {
      expect(metadata).toContain(tag.id);
    }
    expect(metadata).not.toContain(token);
    expect(metadata).not.toContain(TEST_DATABASE_URL);
    expect(metadata).not.toContain('postgres://');
  });

  it('treats an unpublished routine as a draft and updates it', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'unpublished',
    });
    const before = await routineSnapshot(routineId);

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    expect(summary).toMatchObject({
      status: 'completed',
      draftsUpdated: 1,
      draftTagsAdded: 4,
    });
    expect((await routineSnapshot(routineId)).version).toBe(before.version + 1);
    expect(await routineTagIds(routineId)).toHaveLength(4);
    expect(await routineAuditEvents(routineId, 'routine.tags.backfilled')).toHaveLength(1);
  });

  it('leaves a draft with no alias match completely unchanged', async () => {
    const token = uniqueToken();
    const routineId = await insertRoutine({
      sourceTitle: `zz${token}`,
      sourceDescription: `zz${token}`,
      status: 'draft',
    });
    const before = await routineSnapshot(routineId);

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    expectZeroSummary(summary);
    await expectNoRoutineChange(routineId, before);
  });

  it('inserts nothing and writes no audit when the only match is already assigned', async () => {
    const token = uniqueToken();
    const [core] = await matchingSeedTags();
    const routineId = await insertRoutine({
      sourceTitle: `Core ${token}`,
      sourceDescription: `zz${token}`,
      status: 'draft',
    });
    await assignTags(routineId, [core.id]);
    const before = await routineSnapshot(routineId);

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    expectZeroSummary(summary);
    await expectNoRoutineChange(routineId, before, [core.id]);
  });

  it('adds nothing for an ambiguous single-value facet but keeps other matched facets', async () => {
    const token = uniqueToken();
    const [core] = await matchingSeedTags();
    const routineId = await insertRoutine({
      sourceTitle: `Core Mobility Yoga ${token}`,
      sourceDescription: `zz${token}`,
      status: 'draft',
    });

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    expect(summary).toMatchObject({
      status: 'completed',
      draftsUpdated: 1,
      draftTagsAdded: 1,
      publishedRoutinesProposed: 0,
      publishedProposalsCreated: 0,
    });
    expect(await routineTagIds(routineId)).toEqual([core.id]);
    expect(await routineAuditEvents(routineId, 'routine.tags.backfilled')).toHaveLength(1);
  });
});

describe('backfill published routines', () => {
  it('creates pending backfill proposals without changing the routine', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'published',
      sourceStatus: 'unavailable',
      generalDaily: true,
    });
    const before = await routineSnapshot(routineId);
    const expectedTags = await matchingSeedTags();
    const totalRoutines = await totalRoutineCount();

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    expect(summary).toEqual({
      status: 'completed',
      routinesProcessed: totalRoutines,
      routinesFailed: 0,
      draftsUpdated: 0,
      draftTagsAdded: 0,
      publishedRoutinesProposed: 1,
      publishedProposalsCreated: 4,
    });
    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([]);
    expect(await routineAuditEvents(routineId)).toEqual([]);

    const rows = await proposalRows(routineId);
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.tag_id).sort()).toEqual(
      expectedTags.map((tag) => tag.id).sort(),
    );
    for (const row of rows) {
      expect(row).toMatchObject({
        routine_id: routineId,
        origin: 'backfill',
        status: 'pending',
        applied_at: null,
        applied_by_user_id: null,
      });
    }
  });

  it('creates no proposal when the only match is already assigned', async () => {
    const token = uniqueToken();
    const [core] = await matchingSeedTags();
    const routineId = await insertRoutine({
      sourceTitle: `Core ${token}`,
      sourceDescription: `zz${token}`,
      status: 'published',
    });
    await assignTags(routineId, [core.id]);
    const before = await routineSnapshot(routineId);

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    expectZeroSummary(summary);
    expect(await routineSnapshot(routineId)).toEqual(before);
    expect(await routineTagIds(routineId)).toEqual([core.id]);
    expect(await proposalRows(routineId)).toEqual([]);
    expect(await routineAuditEvents(routineId)).toEqual([]);
  });

  it('creates no proposal for an ambiguous single-value facet on a published routine', async () => {
    const token = uniqueToken();
    const routineId = await insertRoutine({
      sourceTitle: `Mobility Yoga ${token}`,
      sourceDescription: `zz${token}`,
      status: 'published',
    });
    const before = await routineSnapshot(routineId);

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    expectZeroSummary(summary);
    await expectNoRoutineChange(routineId, before);
  });
});

describe('backfill repetition', () => {
  it('is idempotent and does not resurrect applied or dismissed proposals', async () => {
    const draftRoutineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'draft',
    });
    const publishedRoutineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'published',
    });
    const actorUserId = await seededAdminId();
    const expectedTags = await matchingSeedTags();

    const first = await backfillRoutineTags(TEST_DATABASE_URL, { actorUserId });
    expect(first).toMatchObject({
      status: 'completed',
      draftsUpdated: 1,
      draftTagsAdded: 4,
      publishedRoutinesProposed: 1,
      publishedProposalsCreated: 4,
    });

    const firstProposals = await proposalRows(publishedRoutineId);
    const coreProposal = firstProposals.find((row) => row.tag_id === expectedTags[0]?.id);
    const mobilityProposal = firstProposals.find((row) => row.tag_id === expectedTags[1]?.id);
    expect(coreProposal).toBeDefined();
    expect(mobilityProposal).toBeDefined();

    await applyRoutineTagProposals(TEST_DATABASE_URL, {
      routineId: publishedRoutineId,
      expectedVersion: 1,
      proposalIds: [coreProposal?.id ?? ''],
      actorUserId,
    });
    await dismissRoutineTagProposals(TEST_DATABASE_URL, {
      routineId: publishedRoutineId,
      proposalIds: [mobilityProposal?.id ?? ''],
      actorUserId,
    });

    const draftBeforeSecond = await routineSnapshot(draftRoutineId);
    const publishedBeforeSecond = await routineSnapshot(publishedRoutineId);
    const second = await backfillRoutineTags(TEST_DATABASE_URL, { actorUserId });

    expectZeroSummary(second);
    expect(await routineSnapshot(draftRoutineId)).toEqual(draftBeforeSecond);
    expect(await routineSnapshot(publishedRoutineId)).toEqual(publishedBeforeSecond);
    expect(await routineTagIds(draftRoutineId)).toHaveLength(4);
    expect(await routineTagIds(publishedRoutineId)).toEqual([expectedTags[0]?.id]);
    expect(await routineAuditEvents(draftRoutineId, 'routine.tags.backfilled')).toHaveLength(1);
    expect(
      await routineAuditEvents(publishedRoutineId, 'routine.tags.backfilled'),
    ).toHaveLength(0);

    const rowsAfterSecond = await proposalRows(publishedRoutineId);
    expect(rowsAfterSecond).toHaveLength(4);
    expect(rowsAfterSecond.find((row) => row.id === coreProposal?.id)).toMatchObject({
      status: 'applied',
    });
    expect(rowsAfterSecond.find((row) => row.id === mobilityProposal?.id)).toMatchObject({
      status: 'dismissed',
    });
  });
});

describe('backfill failure isolation', () => {
  it('rolls back only the failing routine and reports sanitised logs and counts', async () => {
    const token = uniqueToken();
    const failingRoutineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(token),
      sourceDescription: matchingSourceDescription(token),
      title: `Backfill failing routine ${token}`,
      status: 'draft',
    });
    const workingRoutineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      sourceDescription: matchingSourceDescription(),
      status: 'draft',
    });
    const failingBefore = await routineSnapshot(failingRoutineId);
    const functionName = `fail_backfill_${randomUUID().replaceAll('-', '')}`;
    const triggerName = `fail_backfill_${randomUUID().replaceAll('-', '')}`;
    const records: Record<string, unknown>[] = [];
    const logger = createLogger({
      role: 'web',
      identifier: 'tag-backfill-failure-test',
      sink: (record) => {
        records.push(record);
      },
    });

    await query(
      `CREATE FUNCTION "${functionName}"() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         IF NEW.id = TG_ARGV[0]::uuid THEN
           RAISE EXCEPTION 'forced backfill failure';
         END IF;
         RETURN NEW;
       END;
       $$`,
    );
    await query(
      `CREATE TRIGGER "${triggerName}" BEFORE UPDATE ON routines
       FOR EACH ROW EXECUTE FUNCTION "${functionName}"('${failingRoutineId}')`,
    );

    try {
      const totalRoutines = await totalRoutineCount();
      const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
        actorUserId: await seededAdminId(),
        logger,
      });

      expect(summary).toEqual({
        status: 'completed',
        routinesProcessed: totalRoutines,
        routinesFailed: 1,
        draftsUpdated: 1,
        draftTagsAdded: 4,
        publishedRoutinesProposed: 0,
        publishedProposalsCreated: 0,
      });
      expect(await routineSnapshot(failingRoutineId)).toEqual(failingBefore);
      expect(await routineTagIds(failingRoutineId)).toEqual([]);
      expect(await proposalRows(failingRoutineId)).toEqual([]);
      expect(await routineAuditEvents(failingRoutineId)).toEqual([]);
      expect((await routineSnapshot(workingRoutineId)).version).toBe(2);
      expect(await routineTagIds(workingRoutineId)).toHaveLength(4);
      expect(
        await routineAuditEvents(workingRoutineId, 'routine.tags.backfilled'),
      ).toHaveLength(1);
    } finally {
      await query(`DROP TRIGGER IF EXISTS "${triggerName}" ON routines`);
      await query(`DROP FUNCTION IF EXISTS "${functionName}"()`);
    }

    const failureRecord = records.find((record) => record.event === 'tag.backfill.routine_failed');
    expect(failureRecord).toBeDefined();
    expect(JSON.stringify(failureRecord)).toContain('forced backfill failure');
    const serialized = JSON.stringify(records);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain(TEST_DATABASE_URL);
    expect(serialized).not.toContain('postgres://');
  });
});

describe('backfill lock', () => {
  it('skips without changes while the advisory lock is held and completes after release', async () => {
    const routineId = await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'draft',
    });
    const before = await routineSnapshot(routineId);
    const records: Record<string, unknown>[] = [];
    const logger = createLogger({
      role: 'web',
      identifier: 'tag-backfill-lock-test',
      sink: (record) => {
        records.push(record);
      },
    });
    const lockClient = await pool.connect();

    try {
      await lockClient.query('SELECT pg_advisory_lock($1)', [backfillLockKey]);
      const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
        actorUserId: await seededAdminId(),
        logger,
      });

      expectZeroSummary(summary, 'skipped');
      await expectNoRoutineChange(routineId, before);
    } finally {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [backfillLockKey]);
      lockClient.release();
    }

    expect(records.filter((record) => record.event === 'tag.backfill.skipped')).toHaveLength(1);

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });
    expect(summary.status).toBe('completed');
    expect(summary.draftsUpdated).toBe(1);
    expect(summary.draftTagsAdded).toBe(4);
  });

  it('releases the advisory lock after a completed run and after a rejected run', async () => {
    await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'draft',
    });

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });
    expect(summary.status).toBe('completed');
    await expectAdvisoryLockFree();

    const disabledActorId = await createDisabledActor();
    const error = await captureReviewError(
      backfillRoutineTags(TEST_DATABASE_URL, { actorUserId: disabledActorId }),
    );
    expect(error.code).toBe('invalid');
    await expectAdvisoryLockFree();
  });
});

describe('backfill logging', () => {
  it('logs sanitised started and completed events with the summary counts', async () => {
    const token = uniqueToken();
    await insertRoutine({
      sourceTitle: matchingSourceTitle(token),
      sourceDescription: matchingSourceDescription(token),
      title: `Backfill logged routine ${token}`,
      status: 'draft',
    });
    await insertRoutine({
      sourceTitle: matchingSourceTitle(),
      status: 'published',
    });
    const records: Record<string, unknown>[] = [];
    const logger = createLogger({
      role: 'web',
      identifier: 'tag-backfill-log-test',
      sink: (record) => {
        records.push(record);
      },
    });

    const summary = await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
      logger,
    });

    const started = records.filter((record) => record.event === 'tag.backfill.started');
    const completed = records.filter((record) => record.event === 'tag.backfill.completed');
    expect(started).toHaveLength(1);
    expect(completed).toHaveLength(1);
    expect(started[0]?.level).toBe('info');
    expect(completed[0]?.level).toBe('info');

    const completedRecord = JSON.stringify(completed[0]);
    for (const field of [
      'routinesProcessed',
      'routinesFailed',
      'draftsUpdated',
      'draftTagsAdded',
      'publishedRoutinesProposed',
      'publishedProposalsCreated',
    ] as const) {
      expect(completedRecord).toContain(`"${field}":${summary[field]}`);
    }

    const serialized = JSON.stringify(records);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain(seededAdminEmail);
    expect(serialized).not.toContain(TEST_DATABASE_URL);
    expect(serialized).not.toContain('postgres://');
  });
});

describe('public availability during and after backfill', () => {
  it('keeps public reads available and never exposes drafts while the lock is held', async () => {
    const token = uniqueToken();
    const publishedTitle = `Backfill public routine ${token}`;
    const publishedRoutineId = await insertRoutine({
      title: publishedTitle,
      sourceTitle: matchingSourceTitle(token),
      sourceDescription: matchingSourceDescription(token),
      status: 'published',
      sourceStatus: 'available',
    });
    const draftRoutineId = await insertRoutine({
      title: `Backfill hidden draft ${token}`,
      sourceTitle: matchingSourceTitle(),
      sourceDescription: matchingSourceDescription(),
      status: 'draft',
    });
    const dailyTag = await insertTag('body_focus', `Daily backfill ${token}`);
    await assignTags(publishedRoutineId, [dailyTag.id]);
    const service = getCatalogService(TEST_DATABASE_URL);

    await backfillRoutineTags(TEST_DATABASE_URL, {
      actorUserId: await seededAdminId(),
    });

    const detailBeforeLock = await service.getPublishedRoutine(publishedRoutineId);
    expect(detailBeforeLock).not.toBeNull();
    expect(detailBeforeLock?.tags.map((tag) => tag.id)).toEqual([dailyTag.id]);

    const lockClient = await pool.connect();
    try {
      await lockClient.query('SELECT pg_advisory_lock($1)', [backfillLockKey]);

      const listed = await service.listPublishedRoutines();
      const listedIds = listed.map((routine) => routine.id);
      expect(listedIds).toContain(publishedRoutineId);
      expect(listedIds).not.toContain(draftRoutineId);

      const searched = await service.searchPublishedRoutines(publishedTitle);
      expect(searched.routines.map((routine) => routine.id)).toEqual([publishedRoutineId]);

      expect(await service.getPublishedRoutine(draftRoutineId)).toBeNull();
      const detail = await service.getPublishedRoutine(publishedRoutineId);
      expect(detail).toEqual(detailBeforeLock);

      const daily = await selectDailyRoutine(TEST_DATABASE_URL, {
        preferences: preferences({ body: [dailyTag.slug] }),
        date: dailyDate,
      });
      expect(daily.status).toBe('selected');
      expect(daily.routine?.id).toBe(publishedRoutineId);
      for (const candidate of daily.candidates as CatalogRoutineDetail[]) {
        expect(candidate.id).not.toBe(draftRoutineId);
      }
    } finally {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [backfillLockKey]);
      lockClient.release();
    }
  });
});
