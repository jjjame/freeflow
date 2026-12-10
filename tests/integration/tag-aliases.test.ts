import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { PUBLISHED_ROUTINE_ID, SEEDED_TAGS } from '../../src/lib/catalog-fixture';
import type { TagKind } from '../../src/lib/taxonomy';
import { getCatalogService } from '../../src/lib/server/catalog';
import { seedCatalog } from '../../src/lib/server/db/seed';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });

const ddlPath = fileURLToPath(new URL('../../drizzle/0010_tag_aliases.sql', import.meta.url));
const seedPath = fileURLToPath(new URL('../../drizzle/0011_seed_tag_aliases.sql', import.meta.url));
const journalPath = fileURLToPath(new URL('../../drizzle/meta/_journal.json', import.meta.url));

interface ExpectedTag {
  kind: TagKind;
  name: string;
  parent: string | null;
  aliases: string[];
}

interface TagRow {
  id: string;
  parent_id: string | null;
}

interface AliasRow {
  alias: string;
  normalized_alias: string;
}

interface DatabaseFailure {
  code: string | undefined;
}

const seededVocabulary: ExpectedTag[] = [
  { kind: 'body_focus', name: 'Full Body', parent: null, aliases: ['full body'] },
  { kind: 'body_focus', name: 'Upper Body', parent: null, aliases: ['upper body'] },
  { kind: 'body_focus', name: 'Lower Body', parent: null, aliases: ['lower body'] },
  { kind: 'body_focus', name: 'Hips', parent: 'Lower Body', aliases: ['hips'] },
  {
    kind: 'body_focus',
    name: 'Hamstrings',
    parent: 'Lower Body',
    aliases: ['hamstring', 'hamstrings'],
  },
  {
    kind: 'body_focus',
    name: 'Shoulders',
    parent: 'Upper Body',
    aliases: ['shoulder', 'shoulders'],
  },
  { kind: 'body_focus', name: 'Neck', parent: 'Shoulders', aliases: ['neck'] },
  {
    kind: 'body_focus',
    name: 'Core',
    parent: null,
    aliases: ['core', 'core strength', 'abdominal', 'abdominals', 'abs'],
  },
  { kind: 'body_focus', name: 'Back', parent: null, aliases: ['back'] },
  {
    kind: 'body_focus',
    name: 'Hip Flexors',
    parent: 'Hips',
    aliases: ['hip flexor', 'hip flexors'],
  },
  { kind: 'discipline', name: 'Mobility', parent: null, aliases: ['mobility'] },
  { kind: 'discipline', name: 'Yoga', parent: null, aliases: ['yoga'] },
  { kind: 'discipline', name: 'Stretching', parent: null, aliases: ['stretching'] },
  { kind: 'discipline', name: 'Combination', parent: null, aliases: ['combination'] },
  { kind: 'experience_level', name: 'Beginner', parent: null, aliases: ['beginner'] },
  { kind: 'experience_level', name: 'Intermediate', parent: null, aliases: ['intermediate'] },
  { kind: 'experience_level', name: 'Advanced', parent: null, aliases: ['advanced'] },
  { kind: 'equipment', name: 'Mat', parent: null, aliases: ['mat'] },
  {
    kind: 'equipment',
    name: 'Blocks',
    parent: null,
    aliases: ['block', 'blocks', 'yoga block', 'yoga blocks'],
  },
  { kind: 'equipment', name: 'Strap', parent: null, aliases: ['strap'] },
];

async function query<T extends object>(text: string, values: unknown[] = []): Promise<T[]> {
  const result = await pool.query(text, values);
  return result.rows as T[];
}

async function tagAliasesTableExists(): Promise<boolean> {
  const rows = await query<{ present: boolean }>(
    "SELECT to_regclass('public.tag_aliases') IS NOT NULL AS present",
  );
  return rows[0]?.present === true;
}

async function requireTagAliasesTable(): Promise<void> {
  expect(await tagAliasesTableExists()).toBe(true);
}

async function findTag(kind: TagKind, name: string): Promise<TagRow | undefined> {
  const rows = await query<TagRow>(
    'SELECT id, parent_id FROM tags WHERE kind = $1 AND normalized_name = $2',
    [kind, name.toLowerCase()],
  );
  return rows[0];
}

async function tagName(id: string): Promise<string | null> {
  const rows = await query<{ name: string }>('SELECT name FROM tags WHERE id = $1', [id]);
  return rows[0]?.name ?? null;
}

async function insertTag(kind: TagKind = 'body_focus'): Promise<string> {
  const suffix = randomUUID();
  const rows = await query<{ id: string }>(
    'INSERT INTO tags (kind, name, slug) VALUES ($1, $2, $3) RETURNING id',
    [kind, `Alias Fixture ${suffix}`, `alias-fixture-${suffix}`],
  );
  return String(rows[0]?.id);
}

async function aliasRowsFor(tagId: string): Promise<AliasRow[]> {
  return query<AliasRow>(
    'SELECT alias, normalized_alias FROM tag_aliases WHERE tag_id = $1 ORDER BY normalized_alias',
    [tagId],
  );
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

function expectedTaxonomySnapshot(): Array<{
  kind: TagKind;
  name: string;
  parent: string | null;
  aliases: string[];
}> {
  return seededVocabulary.map((tag) => ({
    ...tag,
    aliases: [...tag.aliases].sort(),
  }));
}

async function readSeededTaxonomy(): Promise<
  Array<{ kind: TagKind; name: string; parent: string | null; aliases: string[] }>
> {
  const snapshot: Array<{
    kind: TagKind;
    name: string;
    parent: string | null;
    aliases: string[];
  }> = [];
  for (const expected of seededVocabulary) {
    const tag = await findTag(expected.kind, expected.name);
    expect(tag, `${expected.kind}:${expected.name}`).toBeDefined();
    const parent = tag?.parent_id ? await tagName(tag.parent_id) : null;
    const aliases = tag ? await aliasRowsFor(tag.id) : [];
    snapshot.push({
      kind: expected.kind,
      name: expected.name,
      parent,
      aliases: aliases.map((row) => row.normalized_alias).sort(),
    });
  }
  return snapshot;
}

afterAll(async () => {
  await pool.end();
});

describe('tag alias migration files', () => {
  it('ships the DDL and data migrations in journal order', () => {
    expect(existsSync(ddlPath)).toBe(true);
    expect(existsSync(seedPath)).toBe(true);

    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
      entries: Array<{ when: number; tag: string }>;
    };
    const retirement = journal.entries.find((entry) => entry.tag.startsWith('0014_'));

    expect(journal.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ when: 1735689600010, tag: '0010_tag_aliases' }),
        expect.objectContaining({ when: 1735689600011, tag: '0011_seed_tag_aliases' }),
        expect.objectContaining({ when: 1735689600012, tag: '0012_routine_tag_proposals' }),
      ]),
    );
    expect(retirement).toBeDefined();
    expect(retirement?.tag).toMatch(/^0014_/);
    expect(retirement?.when).toBeGreaterThan(1735689600013);
    expect(retirement?.when).toBe(1735689600014);
    expect(
      Math.max(
        ...journal.entries
          .filter((entry) => Number(entry.tag.slice(0, 4)) <= 14)
          .map((entry) => entry.when),
      ),
    ).toBe(retirement?.when);
  });
});

describe('tag aliases table', () => {
  it('creates the documented columns with their nullability', async () => {
    await requireTagAliasesTable();

    const columns = await query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
    }>(
      `SELECT column_name, data_type, is_nullable
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tag_aliases'`,
    );
    const byName = new Map(columns.map((column) => [column.column_name, column]));

    expect([...byName.keys()].sort()).toEqual([
      'alias',
      'created_at',
      'id',
      'normalized_alias',
      'tag_id',
      'updated_at',
    ]);
    expect(byName.get('id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
    expect(byName.get('tag_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
    expect(byName.get('alias')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    expect(byName.get('normalized_alias')).toMatchObject({
      data_type: 'text',
      is_nullable: 'NO',
    });
    expect(byName.get('created_at')).toMatchObject({
      data_type: 'timestamp with time zone',
      is_nullable: 'NO',
    });
    expect(byName.get('updated_at')).toMatchObject({
      data_type: 'timestamp with time zone',
      is_nullable: 'NO',
    });
  });

  it('cascades aliases from their tag and enforces one alias per tag and normalised value', async () => {
    await requireTagAliasesTable();

    const constraints = await query<{ conname: string; contype: string; definition: string }>(
      `SELECT conname, contype, pg_get_constraintdef(oid) AS definition
         FROM pg_constraint
        WHERE conrelid = 'public.tag_aliases'::regclass`,
    );

    const foreignKey = constraints.find(
      (constraint) => constraint.contype === 'f' && constraint.definition.includes('tag_id'),
    );
    expect(foreignKey?.definition).toMatch(/REFERENCES\s+(public\.)?tags\(id\)/i);
    expect(foreignKey?.definition).toMatch(/ON DELETE CASCADE/i);

    const unique = constraints.find(
      (constraint) =>
        constraint.contype === 'u' &&
        constraint.definition.includes('tag_id') &&
        constraint.definition.includes('normalized_alias'),
    );
    expect(unique).toBeDefined();
  });

  it('indexes the normalised alias for lookup', async () => {
    await requireTagAliasesTable();

    const indexes = await query<{ index_name: string; column_name: string; indnatts: number }>(
      `SELECT c.relname AS index_name, a.attname AS column_name, i.indnatts
         FROM pg_index i
         JOIN pg_class c ON c.oid = i.indexrelid
         JOIN pg_class t ON t.oid = i.indrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey)
        WHERE n.nspname = 'public' AND t.relname = 'tag_aliases'`,
    );

    expect(
      indexes.some(
        (index) => index.column_name === 'normalized_alias' && Number(index.indnatts) === 1,
      ),
    ).toBe(true);
  });

  it('normalises an inserted and updated alias while keeping the submitted value', async () => {
    await requireTagAliasesTable();
    const tagId = await insertTag();
    try {
      const inserted = await query<AliasRow>(
        'INSERT INTO tag_aliases (tag_id, alias) VALUES ($1, $2) RETURNING alias, normalized_alias',
        [tagId, '  ＣＯＲＥ   Strength\t'],
      );
      expect(inserted[0]).toEqual({
        alias: '  ＣＯＲＥ   Strength\t',
        normalized_alias: 'core strength',
      });

      const updated = await query<AliasRow>(
        'UPDATE tag_aliases SET alias = $2 WHERE tag_id = $1 RETURNING alias, normalized_alias',
        [tagId, '  HIPS  '],
      );
      expect(updated[0]).toEqual({ alias: '  HIPS  ', normalized_alias: 'hips' });
    } finally {
      await query('DELETE FROM tags WHERE id = $1', [tagId]);
    }
  });

  it('rejects a duplicate normalised alias for the same tag', async () => {
    await requireTagAliasesTable();
    const tagId = await insertTag();
    try {
      await query('INSERT INTO tag_aliases (tag_id, alias) VALUES ($1, $2)', [tagId, 'core']);

      const error = await captureDatabaseError(
        query('INSERT INTO tag_aliases (tag_id, alias) VALUES ($1, $2)', [tagId, '  CORE  ']),
      );

      expect(error.code).toBe('23505');
      expect(await aliasRowsFor(tagId)).toEqual([{ alias: 'core', normalized_alias: 'core' }]);
    } finally {
      await query('DELETE FROM tags WHERE id = $1', [tagId]);
    }
  });

  it('deletes aliases with their tag', async () => {
    await requireTagAliasesTable();
    const tagId = await insertTag();
    await query('INSERT INTO tag_aliases (tag_id, alias) VALUES ($1, $2)', [tagId, 'hips']);
    expect(await aliasRowsFor(tagId)).toHaveLength(1);

    await query('DELETE FROM tags WHERE id = $1', [tagId]);

    expect(await aliasRowsFor(tagId)).toEqual([]);
  });

  it('never creates a tag when an alias is stored', async () => {
    await requireTagAliasesTable();
    const tagId = await insertTag();
    try {
      const before = await query<{ count: number }>('SELECT count(*)::int AS count FROM tags');

      await query('INSERT INTO tag_aliases (tag_id, alias) VALUES ($1, $2)', [
        tagId,
        'core strength',
      ]);

      expect(await query<{ count: number }>('SELECT count(*)::int AS count FROM tags')).toEqual(
        before,
      );
    } finally {
      await query('DELETE FROM tags WHERE id = $1', [tagId]);
    }
  });
});

describe('seeded taxonomy migration', () => {
  it('seeds every design tag, parent and alias', async () => {
    expect(existsSync(seedPath)).toBe(true);
    await requireTagAliasesTable();

    expect(await readSeededTaxonomy()).toEqual(expectedTaxonomySnapshot());

    let aliasCount = 0;
    for (const expected of seededVocabulary) {
      const tag = await findTag(expected.kind, expected.name);
      expect(tag).toBeDefined();
      if (tag) {
        aliasCount += (await aliasRowsFor(tag.id)).length;
      }
    }
    expect(aliasCount).toBe(30);
  });

  it('keeps the existing V1 taxonomy values available', async () => {
    expect(existsSync(seedPath)).toBe(true);
    await requireTagAliasesTable();

    for (const fixtureTag of SEEDED_TAGS) {
      expect(
        await findTag(fixtureTag.kind, fixtureTag.name),
        `${fixtureTag.kind}:${fixtureTag.name}`,
      ).toBeDefined();
    }
  });

  it('reapplies the data migration without duplicate tags or aliases', async () => {
    expect(existsSync(seedPath)).toBe(true);
    await requireTagAliasesTable();
    const before = await readSeededTaxonomy();
    const sql = readFileSync(seedPath, 'utf8');

    await pool.query(sql);
    await pool.query(sql);

    expect(await readSeededTaxonomy()).toEqual(before);
  });

  it('keeps the local seed idempotent for the seeded tags and aliases', async () => {
    await requireTagAliasesTable();
    const before = await readSeededTaxonomy();

    await seedCatalog(TEST_DATABASE_URL);
    await seedCatalog(TEST_DATABASE_URL);

    expect(await readSeededTaxonomy()).toEqual(before);
  });
});

describe('public body focus filtering', () => {
  it('includes a Hip Flexors routine when Hips is selected and keeps V1 filters working', async () => {
    const hipFlexors = await findTag('body_focus', 'Hip Flexors');
    expect(hipFlexors, 'body_focus:Hip Flexors').toBeDefined();
    const channelId = randomUUID();
    const routineId = randomUUID();
    const token = randomUUID().replaceAll('-', '').slice(0, 12);

    await query(
      `INSERT INTO channels (id, youtube_channel_id, display_name)
       VALUES ($1, $2, $3)`,
      [channelId, `UChips${token}`, `Hip Filter Channel ${token}`],
    );
    try {
      await query(
        `INSERT INTO routines (
           id, youtube_video_id, channel_id, title, source_title, source_description,
           duration_seconds, status, source_status, classification
         ) VALUES ($1, $2, $3, $4, $4, '', 600, 'published', 'available', 'clear')`,
        [routineId, `hips${token}`, channelId, `Hip Flexor Journey ${token}`],
      );
      await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
        routineId,
        hipFlexors?.id,
      ]);

      const catalog = getCatalogService(TEST_DATABASE_URL);
      const hips = await catalog.searchPublishedRoutines(token, null, { body: ['hips'] });
      expect(hips.totalCount).toBe(1);
      expect(hips.routines.map((routine) => routine.id)).toEqual([routineId]);

      const detail = await catalog.getPublishedRoutine(routineId);
      expect(detail?.tags.map((tag) => tag.name)).toEqual(['Hip Flexors']);

      const existingV1Filter = await catalog.searchPublishedRoutines('', null, {
        body: ['upper-body'],
      });
      expect(existingV1Filter.routines.map((routine) => routine.id)).toContain(
        PUBLISHED_ROUTINE_ID,
      );
    } finally {
      await query('DELETE FROM routine_tags WHERE routine_id = $1', [routineId]);
      await query('DELETE FROM routines WHERE id = $1', [routineId]);
      await query('DELETE FROM channels WHERE id = $1', [channelId]);
    }
  });
});
