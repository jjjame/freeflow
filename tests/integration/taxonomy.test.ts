import { randomUUID } from 'node:crypto';
import pg from 'pg';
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

    const createdIds = [
      parent.id,
      child.id,
      discipline.id,
      experience.id,
      equipment.id,
    ];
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
    expect(tags.filter((tag) => tag.normalizedName === normalizedName('Upper Body', suffix))).toHaveLength(1);
    expect(tags.find((tag) => tag.id === original.id)?.name).toBe(name);
  });

  it('rejects directly inserted Unicode-equivalent duplicate names', async () => {
    const suffix = uniqueSuffix();
    const composedName = `Café ${suffix}`;
    const decomposedName = `Cafe\u0301 ${suffix}`;

    const originalId = await insertTag(
      'body_focus',
      composedName,
      `cafe-${suffix}-composed`,
    );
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
    const bodyId = await insertTag('body_focus', `Non Body Parent ${suffix}`, `non-body-parent-${suffix}`);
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
});

describe('taxonomy audit events', () => {
  it('audits successful create, update and delete for the actor without secrets', async () => {
    const suffix = uniqueSuffix();
    const actor = await createFreshActor();
    const name = `Audited ${suffix}`;
    const updatedName = `Audited Updated ${suffix}`;

    const created = await createTag(TEST_DATABASE_URL, {
      kind: 'discipline',
      name,
      actorUserId: actor.id,
    });
    await updateTag(TEST_DATABASE_URL, created.id, {
      name: updatedName,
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
    for (const event of events) {
      expect(event.actor_user_id).toBe(actor.id);
      const serialised = JSON.stringify(event.metadata);
      expect(serialised).not.toContain(TEST_DATABASE_URL);
      expect(serialised).not.toContain(actor.password);
    }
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
