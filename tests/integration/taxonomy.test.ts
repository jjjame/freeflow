import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import type { PoolClient } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { PUBLISHED_ROUTINE_ID } from '../../src/lib/catalog-fixture';
import type { TagKind } from '../../src/lib/taxonomy';
import { createAdminAccount } from '../../src/lib/server/admin';
import {
  TaxonomyError,
  createTag,
  deleteTag,
  listTags,
  updateTag,
} from '../../src/lib/server/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const actorPassword = 'freeflow-taxonomy-actor-password';

interface TagRow {
  id: string;
  kind: string;
  name: string;
  normalized_name: string;
  slug: string;
  parent_id: string | null;
}

interface DatabaseFailure {
  code: string | undefined;
  message: string;
}

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

async function seededAdminId(): Promise<string> {
  const rows = await query('SELECT id FROM users WHERE email = $1', ['admin@freeflow.test']);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  return String(id);
}

async function createFreshActor(): Promise<{ id: string; password: string }> {
  const email = `taxonomy-actor-${randomUUID()}@freeflow.test`;
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email,
    password: actorPassword,
  });
  return { id: account.id, password: actorPassword };
}

function uniqueSuffix(): string {
  return randomUUID();
}

function normalizedName(label: string, suffix: string): string {
  return `${label.toLowerCase()} ${suffix}`;
}

function tagSlug(label: string, suffix: string): string {
  return `${label.toLowerCase().replaceAll(' ', '-')}-${suffix}`;
}

async function insertTag(
  kind: TagKind,
  name: string,
  slug: string,
  parentId: string | null = null,
): Promise<string> {
  const rows = await query(
    'INSERT INTO tags (kind, name, slug, parent_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [kind, name, slug, parentId],
  );
  return String(rows[0]?.id);
}

async function readTag(id: string): Promise<TagRow | undefined> {
  const rows = await query(
    'SELECT id, kind, name, normalized_name, slug, parent_id FROM tags WHERE id = $1',
    [id],
  );
  return rows[0] as unknown as TagRow | undefined;
}

async function captureDatabaseError(operation: Promise<unknown>): Promise<DatabaseFailure> {
  try {
    await operation;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : undefined;
    return {
      code,
      message: error instanceof Error ? error.message : String(error),
    };
  }
  throw new Error('Expected the database to reject the statement');
}

async function captureTaxonomyError(operation: Promise<unknown>): Promise<TaxonomyError> {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(TaxonomyError);
    return error as TaxonomyError;
  }
  throw new Error('Expected the taxonomy operation to fail');
}

async function waitUntilBlockedOrSettled(
  monitor: PoolClient,
  pid: number,
  settled: Promise<unknown>,
): Promise<boolean> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const blocked = await monitor.query(
      'SELECT 1 FROM pg_locks WHERE pid = $1 AND NOT granted LIMIT 1',
      [pid],
    );
    if ((blocked.rowCount ?? 0) > 0) {
      return true;
    }
    const finished = await Promise.race([settled.then(() => true), delay(20).then(() => false)]);
    if (finished) {
      return false;
    }
  }
  return false;
}

function expectDatabaseRejection(error: DatabaseFailure): void {
  expect(['23514', 'P0001']).toContain(error.code);
}

async function taxonomyAuditCount(actorUserId: string): Promise<number> {
  const rows = await query(
    "SELECT count(*)::int AS count FROM audit_events WHERE actor_user_id = $1 AND action LIKE 'taxonomy.tag.%'",
    [actorUserId],
  );
  return Number(rows[0]?.count);
}

afterAll(async () => {
  await pool.end();
});

describe('taxonomy persistence', () => {
  it('creates flat tags of every kind and nested body-focus tags', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const parentName = `Body Parent ${suffix}`;
    const childName = `Body Child ${suffix}`;
    const disciplineName = `Discipline ${suffix}`;
    const experienceName = `Experience ${suffix}`;
    const equipmentName = `Equipment ${suffix}`;

    const parent = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: parentName,
      actorUserId,
    });
    const child = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: childName,
      parentId: parent.id,
      actorUserId,
    });
    const discipline = await createTag(TEST_DATABASE_URL, {
      kind: 'discipline',
      name: disciplineName,
      actorUserId,
    });
    const experience = await createTag(TEST_DATABASE_URL, {
      kind: 'experience_level',
      name: experienceName,
      actorUserId,
    });
    const equipment = await createTag(TEST_DATABASE_URL, {
      kind: 'equipment',
      name: equipmentName,
      actorUserId,
    });

    const createdIds = [parent.id, child.id, discipline.id, experience.id, equipment.id];
    const tags = await listTags(TEST_DATABASE_URL);
    const created = tags.filter((tag) => createdIds.includes(tag.id));

    expect(created).toEqual([
      {
        id: child.id,
        kind: 'body_focus',
        name: childName,
        normalizedName: normalizedName('Body Child', suffix),
        slug: tagSlug('Body Child', suffix),
        parentId: parent.id,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
      {
        id: parent.id,
        kind: 'body_focus',
        name: parentName,
        normalizedName: normalizedName('Body Parent', suffix),
        slug: tagSlug('Body Parent', suffix),
        parentId: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
      {
        id: discipline.id,
        kind: 'discipline',
        name: disciplineName,
        normalizedName: normalizedName('Discipline', suffix),
        slug: tagSlug('Discipline', suffix),
        parentId: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
      {
        id: experience.id,
        kind: 'experience_level',
        name: experienceName,
        normalizedName: normalizedName('Experience', suffix),
        slug: tagSlug('Experience', suffix),
        parentId: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
      {
        id: equipment.id,
        kind: 'equipment',
        name: equipmentName,
        normalizedName: normalizedName('Equipment', suffix),
        slug: tagSlug('Equipment', suffix),
        parentId: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
    ]);

    await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      PUBLISHED_ROUTINE_ID,
      equipment.id,
    ]);
    const assignments = await query(
      'SELECT routine_id, tag_id FROM routine_tags WHERE tag_id = $1',
      [equipment.id],
    );
    expect(assignments).toEqual([{ routine_id: PUBLISHED_ROUTINE_ID, tag_id: equipment.id }]);
    await query('DELETE FROM routine_tags WHERE tag_id = $1', [equipment.id]);
  });

  it('rejects a service duplicate that differs by surrounding whitespace and case', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const name = `Upper Body ${suffix}`;
    const duplicateName = `  UPPER BODY ${suffix.toUpperCase()}  `;

    const original = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name,
      actorUserId,
    });
    const error = await captureTaxonomyError(
      createTag(TEST_DATABASE_URL, {
        kind: 'body_focus',
        name: duplicateName,
        actorUserId,
      }),
    );

    expect(error.code).toBe('duplicate');
    const tags = await listTags(TEST_DATABASE_URL);
    expect(
      tags.filter((tag) => tag.normalizedName === normalizedName('Upper Body', suffix)),
    ).toHaveLength(1);
    expect(tags.find((tag) => tag.id === original.id)?.name).toBe(name);
  });

  it('rejects directly inserted Unicode-equivalent duplicate names', async () => {
    const suffix = uniqueSuffix();
    const composedName = `Café ${suffix}`;
    const decomposedName = `Cafe\u0301 ${suffix}`;

    const originalId = await insertTag('body_focus', composedName, `cafe-${suffix}-composed`);
    const error = await captureDatabaseError(
      query('INSERT INTO tags (kind, name, slug) VALUES ($1, $2, $3)', [
        'body_focus',
        decomposedName,
        `cafe-${suffix}-decomposed`,
      ]),
    );

    expect(error.code).toBe('23505');
    const original = await readTag(originalId);
    expect(original).toMatchObject({
      name: composedName,
      normalized_name: `café ${suffix}`,
      slug: `cafe-${suffix}-composed`,
    });
    const matches = await query('SELECT id FROM tags WHERE normalized_name = $1', [
      `café ${suffix}`,
    ]);
    expect(matches).toHaveLength(1);
  });

  it('rejects directly inserted case and whitespace duplicate names', async () => {
    const suffix = uniqueSuffix();
    const originalName = `Direct Case ${suffix}`;
    const variantName = `  DIRECT CASE ${suffix.toUpperCase()}  `;

    const originalId = await insertTag(
      'discipline',
      originalName,
      `direct-case-${suffix}-original`,
    );
    const error = await captureDatabaseError(
      query('INSERT INTO tags (kind, name, slug) VALUES ($1, $2, $3)', [
        'discipline',
        variantName,
        `direct-case-${suffix}-variant`,
      ]),
    );

    expect(error.code).toBe('23505');
    const original = await readTag(originalId);
    expect(original).toMatchObject({
      name: originalName,
      normalized_name: normalizedName('Direct Case', suffix),
      slug: `direct-case-${suffix}-original`,
    });
  });

  it('rejects a direct self-parent update and keeps the existing parent link', async () => {
    const suffix = uniqueSuffix();
    const id = await insertTag('body_focus', `Self Parent ${suffix}`, `self-parent-${suffix}`);

    const error = await captureDatabaseError(
      query('UPDATE tags SET parent_id = id WHERE id = $1', [id]),
    );

    expectDatabaseRejection(error);
    const tag = await readTag(id);
    expect(tag?.parent_id).toBeNull();
  });

  it('rejects a direct three-level cycle update and preserves the prior tree', async () => {
    const suffix = uniqueSuffix();
    const rootId = await insertTag('body_focus', `Cycle Root ${suffix}`, `cycle-root-${suffix}`);
    const childId = await insertTag(
      'body_focus',
      `Cycle Child ${suffix}`,
      `cycle-child-${suffix}`,
      rootId,
    );
    const grandchildId = await insertTag(
      'body_focus',
      `Cycle Grandchild ${suffix}`,
      `cycle-grandchild-${suffix}`,
      childId,
    );

    const error = await captureDatabaseError(
      query('UPDATE tags SET parent_id = $2 WHERE id = $1', [rootId, grandchildId]),
    );

    expectDatabaseRejection(error);
    expect((await readTag(rootId))?.parent_id).toBeNull();
    expect((await readTag(childId))?.parent_id).toBe(rootId);
    expect((await readTag(grandchildId))?.parent_id).toBe(childId);
  });

  it('rejects a service cycle update without changing the tree', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const parent = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Service Cycle Parent ${suffix}`,
      actorUserId,
    });
    const child = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Service Cycle Child ${suffix}`,
      parentId: parent.id,
      actorUserId,
    });

    const error = await captureTaxonomyError(
      updateTag(TEST_DATABASE_URL, parent.id, {
        name: parent.name,
        parentId: child.id,
        actorUserId,
      }),
    );

    expect(error.code).toBe('cycle');
    const tags = await listTags(TEST_DATABASE_URL);
    expect(tags.find((tag) => tag.id === parent.id)?.parentId).toBeNull();
    expect(tags.find((tag) => tag.id === child.id)?.parentId).toBe(parent.id);
  });

  it('rejects a non-body parent directly in the database', async () => {
    const suffix = uniqueSuffix();
    const bodyId = await insertTag(
      'body_focus',
      `Non Body Parent ${suffix}`,
      `non-body-parent-${suffix}`,
    );
    const disciplineSlug = `non-body-discipline-${suffix}`;

    const error = await captureDatabaseError(
      query('INSERT INTO tags (kind, name, slug, parent_id) VALUES ($1, $2, $3, $4)', [
        'discipline',
        `Non Body Discipline ${suffix}`,
        disciplineSlug,
        bodyId,
      ]),
    );

    expectDatabaseRejection(error);
    const rows = await query('SELECT id FROM tags WHERE slug = $1', [disciplineSlug]);
    expect(rows).toEqual([]);
  });

  it('rejects a non-body parent through the service as invalid', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const parent = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Invalid Parent ${suffix}`,
      actorUserId,
    });

    const error = await captureTaxonomyError(
      createTag(TEST_DATABASE_URL, {
        kind: 'equipment',
        name: `Invalid Equipment ${suffix}`,
        parentId: parent.id,
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
  });

  it('rejects an empty or whitespace-only name as invalid', async () => {
    const actorUserId = await seededAdminId();

    const error = await captureTaxonomyError(
      createTag(TEST_DATABASE_URL, {
        kind: 'discipline',
        name: '   ',
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
  });

  it('requires reassigning children before deleting a parent tag', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const parent = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Delete Parent ${suffix}`,
      actorUserId,
    });
    const child = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Delete Child ${suffix}`,
      parentId: parent.id,
      actorUserId,
    });

    const blocked = await captureTaxonomyError(
      deleteTag(TEST_DATABASE_URL, parent.id, { actorUserId }),
    );
    expect(blocked.code).toBe('in_use');
    let tags = await listTags(TEST_DATABASE_URL);
    expect(tags.find((tag) => tag.id === parent.id)).toBeDefined();
    expect(tags.find((tag) => tag.id === child.id)?.parentId).toBe(parent.id);

    await updateTag(TEST_DATABASE_URL, child.id, {
      name: child.name,
      parentId: null,
      actorUserId,
    });
    await deleteTag(TEST_DATABASE_URL, parent.id, { actorUserId });

    tags = await listTags(TEST_DATABASE_URL);
    expect(tags.find((tag) => tag.id === parent.id)).toBeUndefined();
    expect(tags.find((tag) => tag.id === child.id)?.parentId).toBeNull();
  });

  it('requires clearing routine assignments before deleting a tag', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const tag = await createTag(TEST_DATABASE_URL, {
      kind: 'equipment',
      name: `Routine Tag ${suffix}`,
      actorUserId,
    });
    await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
      PUBLISHED_ROUTINE_ID,
      tag.id,
    ]);

    const blocked = await captureTaxonomyError(
      deleteTag(TEST_DATABASE_URL, tag.id, { actorUserId }),
    );
    expect(blocked.code).toBe('in_use');
    const tagsBeforeCleanup = await listTags(TEST_DATABASE_URL);
    expect(tagsBeforeCleanup.find((current) => current.id === tag.id)).toBeDefined();

    await query('DELETE FROM routine_tags WHERE tag_id = $1', [tag.id]);
    await deleteTag(TEST_DATABASE_URL, tag.id, { actorUserId });

    const tagsAfterCleanup = await listTags(TEST_DATABASE_URL);
    expect(tagsAfterCleanup.find((current) => current.id === tag.id)).toBeUndefined();
  });

  it('serializes concurrent parent updates so the committed hierarchy stays acyclic', async () => {
    const suffix = uniqueSuffix();
    const firstId = await insertTag(
      'body_focus',
      `Concurrent First ${suffix}`,
      `concurrent-first-${suffix}`,
    );
    const secondId = await insertTag(
      'body_focus',
      `Concurrent Second ${suffix}`,
      `concurrent-second-${suffix}`,
    );
    const first = await pool.connect();
    const second = await pool.connect();
    const monitor = await pool.connect();

    try {
      await first.query("SET statement_timeout = '5000'");
      await second.query("SET statement_timeout = '5000'");
      const pidRows = await second.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const secondPid = pidRows.rows[0]?.pid;
      if (!secondPid) {
        throw new Error('Expected a backend identifier for the concurrent update');
      }

      await first.query('BEGIN');
      await first.query('UPDATE tags SET parent_id = $2 WHERE id = $1', [firstId, secondId]);

      await second.query('BEGIN');
      const secondOutcome = (async (): Promise<'committed' | 'rejected'> => {
        try {
          await second.query('UPDATE tags SET parent_id = $2 WHERE id = $1', [secondId, firstId]);
          await second.query('COMMIT');
          return 'committed';
        } catch {
          return 'rejected';
        }
      })();

      await waitUntilBlockedOrSettled(monitor, secondPid, secondOutcome);
      const firstCommitted = await first.query('COMMIT').then(
        () => true,
        () => false,
      );
      const secondCommitted = (await secondOutcome) === 'committed';

      expect(Number(firstCommitted) + Number(secondCommitted)).toBe(1);

      const firstTag = await readTag(firstId);
      const secondTag = await readTag(secondId);
      const mutuallyLinked = firstTag?.parent_id === secondId && secondTag?.parent_id === firstId;
      expect(mutuallyLinked).toBe(false);
      expect(
        [firstTag?.parent_id, secondTag?.parent_id].filter(
          (parentId) => parentId === firstId || parentId === secondId,
        ),
      ).toHaveLength(1);

      const probe = await pool.connect();
      try {
        await probe.query("SET statement_timeout = '2000'");
        const ancestors = await probe.query<{ count: number }>(
          `WITH RECURSIVE ancestors AS (
             SELECT id, parent_id FROM tags WHERE id = $1
             UNION ALL
             SELECT tags.id, tags.parent_id FROM tags JOIN ancestors ON tags.id = ancestors.parent_id
           ) SELECT count(*)::int AS count FROM ancestors`,
          [firstId],
        );
        expect(Number(ancestors.rows[0]?.count)).toBeGreaterThan(0);
      } finally {
        probe.release(true);
      }
    } finally {
      first.release(true);
      second.release(true);
      monitor.release();
      await query('UPDATE tags SET parent_id = NULL WHERE id = ANY($1::uuid[])', [
        [firstId, secondId],
      ]);
      await query('DELETE FROM tags WHERE id = ANY($1::uuid[])', [[firstId, secondId]]);
    }
  });

  it('indexes routine tag usage and body-focus parent lookups', async () => {
    const indexes = await query(
      `SELECT c.relname AS index_name, t.relname AS table_name, a.attname AS column_name
         FROM pg_class c
         JOIN pg_index i ON i.indexrelid = c.oid
         JOIN pg_class t ON t.oid = i.indrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey)
        WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])
        ORDER BY c.relname, a.attnum`,
      [['routine_tags_tag_id_idx', 'tags_parent_id_idx']],
    );

    expect(indexes).toEqual([
      { index_name: 'routine_tags_tag_id_idx', table_name: 'routine_tags', column_name: 'tag_id' },
      { index_name: 'tags_parent_id_idx', table_name: 'tags', column_name: 'parent_id' },
    ]);
  });

  it('rejects a name whose generated slug is empty without creating a tag', async () => {
    const actorUserId = await seededAdminId();
    const name = '瑜伽';

    await query("DELETE FROM tags WHERE normalized_name = $1 AND slug = ''", [name]);
    const error = await captureTaxonomyError(
      createTag(TEST_DATABASE_URL, { kind: 'discipline', name, actorUserId }),
    );

    expect(error.code).toBe('name');
    const matches = await query('SELECT id FROM tags WHERE normalized_name = $1', [name]);
    expect(matches).toEqual([]);
  });

  it('rejects a distinct name that produces an existing slug without creating a tag', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const originalName = `Full Body ${suffix}`;
    const conflictName = `Full-Body ${suffix}`;
    const original = await createTag(TEST_DATABASE_URL, {
      kind: 'discipline',
      name: originalName,
      actorUserId,
    });

    const error = await captureTaxonomyError(
      createTag(TEST_DATABASE_URL, {
        kind: 'discipline',
        name: conflictName,
        actorUserId,
      }),
    );

    expect(error.code).toBe('slug');
    const matches = await query('SELECT id, name FROM tags WHERE kind = $1 AND slug = $2', [
      'discipline',
      tagSlug('Full Body', suffix),
    ]);
    expect(matches).toEqual([{ id: original.id, name: originalName }]);
    const conflicting = await query('SELECT id FROM tags WHERE normalized_name = $1', [
      normalizedName('Full-Body', suffix),
    ]);
    expect(conflicting).toEqual([]);
  });
});

describe('taxonomy audit events', () => {
  it('audits successful create, update and delete for the actor without secrets', async () => {
    const suffix = uniqueSuffix();
    const actor = await createFreshActor();
    const seededAdminUserId = await seededAdminId();
    const name = `Audited ${suffix}`;
    const updatedName = `Audited Updated ${suffix}`;
    const parent = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Audit Parent ${suffix}`,
      actorUserId: seededAdminUserId,
    });

    const created = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name,
      parentId: parent.id,
      actorUserId: actor.id,
    });
    await updateTag(TEST_DATABASE_URL, created.id, {
      name: updatedName,
      parentId: null,
      actorUserId: actor.id,
    });
    await deleteTag(TEST_DATABASE_URL, created.id, { actorUserId: actor.id });

    const events = await query(
      "SELECT action, actor_user_id, metadata FROM audit_events WHERE actor_user_id = $1 AND action LIKE 'taxonomy.tag.%' ORDER BY created_at ASC, ctid ASC",
      [actor.id],
    );
    expect(events.map((event) => event.action)).toEqual([
      'taxonomy.tag.created',
      'taxonomy.tag.updated',
      'taxonomy.tag.deleted',
    ]);
    expect(events[0]?.metadata).toMatchObject({
      tagId: created.id,
      kind: 'body_focus',
      name,
      slug: tagSlug('Audited', suffix),
      parentId: parent.id,
    });
    expect(events[1]?.metadata).toMatchObject({
      tagId: created.id,
      kind: 'body_focus',
      name: updatedName,
      slug: tagSlug('Audited Updated', suffix),
      parentId: null,
      previousName: name,
      previousParentId: parent.id,
    });
    expect(events[2]?.metadata).toMatchObject({
      tagId: created.id,
      kind: 'body_focus',
      name: updatedName,
      slug: tagSlug('Audited Updated', suffix),
      parentId: null,
    });
    for (const event of events) {
      expect(event.actor_user_id).toBe(actor.id);
      const serialised = JSON.stringify(event.metadata);
      expect(serialised).not.toContain(TEST_DATABASE_URL);
      expect(serialised).not.toContain(actor.password);
    }
  });

  it('records a null previous parent for an update on a root tag', async () => {
    const suffix = uniqueSuffix();
    const actor = await createFreshActor();
    const name = `Audit Root ${suffix}`;
    const updatedName = `Audit Root Updated ${suffix}`;

    const created = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name,
      actorUserId: actor.id,
    });
    await updateTag(TEST_DATABASE_URL, created.id, {
      name: updatedName,
      actorUserId: actor.id,
    });

    const events = await query(
      "SELECT metadata FROM audit_events WHERE actor_user_id = $1 AND action = 'taxonomy.tag.updated'",
      [actor.id],
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.metadata).toMatchObject({
      tagId: created.id,
      name: updatedName,
      parentId: null,
      previousName: name,
      previousParentId: null,
    });
  });

  it('writes no mutation or audit row when a duplicate create fails', async () => {
    const suffix = uniqueSuffix();
    const actor = await createFreshActor();
    const name = `Audit Duplicate ${suffix}`;
    const duplicateName = `  AUDIT DUPLICATE ${suffix.toUpperCase()}  `;

    const original = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name,
      actorUserId: actor.id,
    });
    const before = await taxonomyAuditCount(actor.id);
    const error = await captureTaxonomyError(
      createTag(TEST_DATABASE_URL, {
        kind: 'body_focus',
        name: duplicateName,
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('duplicate');
    expect(await taxonomyAuditCount(actor.id)).toBe(before);
    const matches = await query('SELECT id, name FROM tags WHERE normalized_name = $1', [
      normalizedName('Audit Duplicate', suffix),
    ]);
    expect(matches).toEqual([{ id: original.id, name }]);
  });

  it('writes no mutation or audit row when a cycle update fails', async () => {
    const suffix = uniqueSuffix();
    const actor = await createFreshActor();
    const parent = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Audit Cycle Parent ${suffix}`,
      actorUserId: actor.id,
    });
    const child = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Audit Cycle Child ${suffix}`,
      parentId: parent.id,
      actorUserId: actor.id,
    });
    const before = await taxonomyAuditCount(actor.id);
    const error = await captureTaxonomyError(
      updateTag(TEST_DATABASE_URL, parent.id, {
        name: parent.name,
        parentId: child.id,
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('cycle');
    expect(await taxonomyAuditCount(actor.id)).toBe(before);
    expect((await readTag(parent.id))?.parent_id).toBeNull();
    expect((await readTag(child.id))?.parent_id).toBe(parent.id);
  });

  it('writes no mutation or audit row when an in-use delete fails', async () => {
    const suffix = uniqueSuffix();
    const actor = await createFreshActor();
    const parent = await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Audit Delete Parent ${suffix}`,
      actorUserId: actor.id,
    });
    await createTag(TEST_DATABASE_URL, {
      kind: 'body_focus',
      name: `Audit Delete Child ${suffix}`,
      parentId: parent.id,
      actorUserId: actor.id,
    });
    const before = await taxonomyAuditCount(actor.id);
    const error = await captureTaxonomyError(
      deleteTag(TEST_DATABASE_URL, parent.id, { actorUserId: actor.id }),
    );

    expect(error.code).toBe('in_use');
    expect(await taxonomyAuditCount(actor.id)).toBe(before);
    expect(await readTag(parent.id)).toBeDefined();
  });
});
