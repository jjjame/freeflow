import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import type { Tag, TagKind } from '../../src/lib/taxonomy';
import { getCatalogService } from '../../src/lib/server/catalog';
import * as channelService from '../../src/lib/server/channels';
import { createTag, deleteTag, TaxonomyError } from '../../src/lib/server/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const migrationPath = fileURLToPath(
  new URL('../../drizzle/0014_delete_channel_defaults.sql', import.meta.url),
);
const journalPath = fileURLToPath(new URL('../../drizzle/meta/_journal.json', import.meta.url));
const previousSnapshotPath = fileURLToPath(
  new URL('../../drizzle/meta/0013_snapshot.json', import.meta.url),
);
const snapshotPath = fileURLToPath(
  new URL('../../drizzle/meta/0014_snapshot.json', import.meta.url),
);

interface JournalEntry {
  idx: number;
  when: number;
  tag: string;
}

interface ReducedChannel {
  id: string;
  youtubeChannelId: string;
  youtubeHandle: string | null;
  displayName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastAuditAction?: string | null;
  lastAuditAt?: string | null;
}

interface ReducedUpdateInput {
  channelId: string;
  displayName: string;
  expectedUpdatedAt: string;
  actorUserId: string;
}

interface ReducedStatusInput {
  channelId: string;
  enabled: boolean;
  expectedUpdatedAt: string;
  actorUserId: string;
}

interface DatabaseFailure {
  code: string | undefined;
}

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

function uniqueYoutubeChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

async function seededAdminId(): Promise<string> {
  const rows = await query('SELECT id FROM users WHERE email = $1', ['admin@freeflow.test']);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  return String(id);
}

async function insertChannel(
  displayName: string,
): Promise<{ id: string; youtubeChannelId: string }> {
  const youtubeChannelId = uniqueYoutubeChannelId();
  const rows = await query(
    `INSERT INTO channels (youtube_channel_id, youtube_handle, display_name)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [youtubeChannelId, `defaults-${uniqueToken()}`, displayName],
  );
  return { id: String(rows[0]?.id), youtubeChannelId };
}

async function currentUpdatedAt(channelId: string): Promise<string> {
  const rows = await query('SELECT updated_at FROM channels WHERE id = $1', [channelId]);
  const value = rows[0]?.updated_at;
  if (!value) {
    throw new Error('The channel updated_at token is required');
  }
  return new Date(value as string | Date).toISOString();
}

async function tagsByKind(): Promise<Array<{ id: string; kind: TagKind }>> {
  const rows = await query(
    `SELECT DISTINCT ON (kind) id, kind
       FROM tags
      WHERE kind::text = ANY($1::text[])
      ORDER BY kind, id`,
    [['body_focus', 'discipline', 'experience_level', 'equipment']],
  );
  return rows.map((row) => ({ id: String(row.id), kind: row.kind as TagKind }));
}

async function channelDefaultsRows(
  channelId: string,
): Promise<Array<{ tag_id: string; kind: string }>> {
  const rows = await query(
    'SELECT tag_id, kind FROM channel_default_tags WHERE channel_id = $1 ORDER BY tag_id',
    [channelId],
  );
  return rows as unknown as Array<{ tag_id: string; kind: string }>;
}

async function insertDefaultRows(
  channelId: string,
  tags: Array<{ id: string; kind: TagKind }>,
): Promise<void> {
  for (const tag of tags) {
    await query('INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)', [
      channelId,
      tag.id,
      tag.kind,
    ]);
  }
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

async function assertChannelDefaultsTable(): Promise<void> {
  const rows = await query("SELECT to_regclass('public.channel_default_tags')::text AS table_name");
  expect(rows[0]?.table_name).toBe('channel_default_tags');
}

async function updateChannel(
  databaseUrl: string,
  input: ReducedUpdateInput,
): Promise<ReducedChannel> {
  const implementation = (channelService as { updateChannel?: unknown }).updateChannel;
  if (typeof implementation !== 'function') {
    expect.fail('updateChannel must be exported');
  }
  return (implementation as (url: string, value: ReducedUpdateInput) => Promise<ReducedChannel>)(
    databaseUrl,
    input,
  );
}

async function setChannelEnabled(
  databaseUrl: string,
  input: ReducedStatusInput,
): Promise<{ channel: ReducedChannel; changed: boolean; unpublishedRoutines: number }> {
  const implementation = channelService.setChannelEnabled as unknown as (
    url: string,
    value: ReducedStatusInput,
  ) => Promise<{ channel: ReducedChannel; changed: boolean; unpublishedRoutines: number }>;
  return implementation(databaseUrl, input);
}

function snapshotBody(path: string): Record<string, unknown> {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  const { id, prevId, ...rest } = parsed;
  expect(typeof id).toBe('string');
  expect(typeof prevId).toBe('string');
  return rest;
}

function createTagFixture(kind: TagKind, label: string, actorUserId: string): Promise<Tag> {
  return createTag(TEST_DATABASE_URL, {
    kind,
    name: `${label} ${uniqueToken()}`,
    actorUserId,
  });
}

afterAll(async () => {
  await pool.end();
});

describe('channel default retirement migration', () => {
  it('ships the data migration after revision 0013 with an unchanged schema snapshot', () => {
    expect(existsSync(migrationPath)).toBe(true);
    expect(existsSync(snapshotPath)).toBe(true);

    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: JournalEntry[] };
    const previous = journal.entries.find((entry) => entry.idx === 13);
    const migration = journal.entries.find((entry) => entry.idx === 14);

    expect(previous).toMatchObject({
      idx: 13,
      when: 1735689600013,
      tag: '0013_import_run_channel',
    });
    expect(migration).toMatchObject({
      idx: 14,
      tag: '0014_delete_channel_defaults',
    });
    expect(migration?.when).toBeGreaterThan(1735689600013);
    expect(journal.entries.some((entry) => entry.idx === 14)).toBe(true);
    expect(journal.entries.at(-1)?.idx).toBeGreaterThanOrEqual(14);

    const sql = readFileSync(migrationPath, 'utf8');
    expect(sql).toMatch(/DELETE\s+FROM\s+"?channel_default_tags"?/i);
    expect(sql).not.toMatch(/DROP\s+TABLE/i);
    expect(sql).not.toMatch(/ALTER\s+TABLE/i);
    expect(sql).not.toMatch(/CREATE\s+TABLE/i);
    expect(sql).not.toMatch(/TRUNCATE/i);

    expect(snapshotBody(snapshotPath)).toEqual(snapshotBody(previousSnapshotPath));
  });

  it('deletes every default row while keeping the table, routine tags and channel filtering', async () => {
    expect(existsSync(migrationPath)).toBe(true);
    if (!existsSync(migrationPath)) {
      return;
    }
    await assertChannelDefaultsTable();
    const channel = await insertChannel(`Retirement Channel ${uniqueToken()}`);
    const tags = await tagsByKind();
    expect(tags.map((tag) => tag.kind).sort()).toEqual([
      'body_focus',
      'discipline',
      'equipment',
      'experience_level',
    ]);
    const videoId = `v${uniqueToken()}`;
    const filterToken = uniqueToken();
    const title = `Retirement Routine ${filterToken}`;
    const routineRows = await query(
      `INSERT INTO routines (
         youtube_video_id, channel_id, title, source_title, source_description,
         duration_seconds, status, source_status, classification, version
       ) VALUES ($1, $2, $3, $3, '', 600, 'published', 'available', 'clear', 1)
       RETURNING id`,
      [videoId, channel.id, title],
    );
    const routineId = String(routineRows[0]?.id);
    const bodyTag = tags.find((tag) => tag.kind === 'body_focus');
    if (!bodyTag) {
      throw new Error('A body focus tag is required');
    }

    try {
      await query('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
        routineId,
        bodyTag.id,
      ]);
      await insertDefaultRows(channel.id, tags);
      const routineTagsBefore = await query(
        'SELECT routine_id, tag_id FROM routine_tags ORDER BY routine_id, tag_id',
      );
      const catalog = getCatalogService(TEST_DATABASE_URL);
      const filteredBefore = await catalog.searchPublishedRoutines(filterToken, null, {
        channel: [channel.id],
      });
      expect(filteredBefore.routines.map((routine) => routine.id)).toEqual([routineId]);

      await pool.query(readFileSync(migrationPath, 'utf8'));

      await assertChannelDefaultsTable();
      expect(await query('SELECT count(*)::int AS count FROM channel_default_tags')).toEqual([
        { count: 0 },
      ]);
      expect(
        await query('SELECT routine_id, tag_id FROM routine_tags ORDER BY routine_id, tag_id'),
      ).toEqual(routineTagsBefore);
      const filteredAfter = await catalog.searchPublishedRoutines(filterToken, null, {
        channel: [channel.id],
      });
      expect(filteredAfter.routines.map((routine) => routine.id)).toEqual(
        filteredBefore.routines.map((routine) => routine.id),
      );
    } finally {
      await query('DELETE FROM routine_tags WHERE routine_id = $1', [routineId]);
      await query('DELETE FROM routines WHERE id = $1', [routineId]);
      await query('DELETE FROM channel_default_tags WHERE channel_id = $1', [channel.id]);
      await query('DELETE FROM channels WHERE id = $1', [channel.id]);
    }
  });

  it('keeps the channel default table constraints available for rollback', async () => {
    await assertChannelDefaultsTable();

    const columns = await query(
      `SELECT a.attname AS column_name,
              format_type(a.atttypid, a.atttypmod) AS data_type,
              a.attnotnull AS not_null,
              pg_get_expr(d.adbin, d.adrelid) AS column_default
         FROM pg_attribute a
         JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname = 'public'
          AND c.relname = 'channel_default_tags'
          AND a.attnum > 0
          AND NOT a.attisdropped
        ORDER BY a.attnum`,
    );
    expect(columns).toHaveLength(4);
    expect(columns).toEqual(
      expect.arrayContaining([
        { column_name: 'channel_id', data_type: 'uuid', not_null: true, column_default: null },
        { column_name: 'tag_id', data_type: 'uuid', not_null: true, column_default: null },
        { column_name: 'kind', data_type: 'tag_kind', not_null: true, column_default: null },
        {
          column_name: 'created_at',
          data_type: 'timestamp with time zone',
          not_null: true,
          column_default: 'now()',
        },
      ]),
    );

    const primaryKey = await query(
      `SELECT array_agg(a.attname::text ORDER BY k.ordinality) AS columns
         FROM pg_index i
         CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ordinality)
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = 'channel_default_tags'::regclass AND i.indisprimary
        GROUP BY i.indexrelid`,
    );
    expect(primaryKey).toEqual([{ columns: ['channel_id', 'tag_id'] }]);

    const indexColumns = await query(
      `SELECT array_agg(a.attname::text ORDER BY k.ordinality) AS columns
         FROM pg_index i
         CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ordinality)
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = 'channel_default_tags'::regclass AND NOT i.indisprimary
        GROUP BY i.indexrelid`,
    );
    expect(indexColumns).toContainEqual({ columns: ['tag_id'] });

    const foreignKeys = await query(
      `SELECT pg_get_constraintdef(oid) AS definition
         FROM pg_constraint
        WHERE conrelid = 'channel_default_tags'::regclass AND contype = 'f'`,
    );
    const definitions = foreignKeys.map((row) => String(row.definition));
    expect(
      definitions.some((definition) =>
        definition.includes('FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE'),
      ),
    ).toBe(true);
    expect(
      definitions.some((definition) =>
        definition.includes(
          'FOREIGN KEY (tag_id, kind) REFERENCES tags(id, kind) ON DELETE RESTRICT',
        ),
      ),
    ).toBe(true);

    const tagIndexes = await query(
      `SELECT pg_get_indexdef(i.indexrelid) AS definition
         FROM pg_index i
        WHERE i.indrelid = 'tags'::regclass`,
    );
    expect(tagIndexes.some((row) => String(row.definition).includes('(id, kind)'))).toBe(true);
  });

  it('rejects a duplicate channel and tag pair with SQLSTATE 23505', async () => {
    await assertChannelDefaultsTable();
    const actorUserId = await seededAdminId();
    const bodyTag = await createTagFixture('body_focus', 'Pair Body', actorUserId);
    const channel = await insertChannel(`Pair Channel ${uniqueToken()}`);

    try {
      await query(
        'INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)',
        [channel.id, bodyTag.id, 'body_focus'],
      );

      const error = await captureDatabaseError(
        query('INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)', [
          channel.id,
          bodyTag.id,
          'body_focus',
        ]),
      );

      expect(error.code).toBe('23505');
      expect(await channelDefaultsRows(channel.id)).toEqual([
        { tag_id: bodyTag.id, kind: 'body_focus' },
      ]);
    } finally {
      await query('DELETE FROM channel_default_tags WHERE channel_id = $1', [channel.id]);
      await query('DELETE FROM channels WHERE id = $1', [channel.id]);
      await query('DELETE FROM tags WHERE id = $1', [bodyTag.id]);
    }
  });

  it('rejects a cross-kind pair with SQLSTATE 23503', async () => {
    await assertChannelDefaultsTable();
    const actorUserId = await seededAdminId();
    const disciplineTag = await createTagFixture('discipline', 'Database Cross Kind', actorUserId);
    const channel = await insertChannel(`Cross Channel ${uniqueToken()}`);

    try {
      const error = await captureDatabaseError(
        query('INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)', [
          channel.id,
          disciplineTag.id,
          'body_focus',
        ]),
      );

      expect(error.code).toBe('23503');
      expect(await channelDefaultsRows(channel.id)).toEqual([]);
    } finally {
      await query('DELETE FROM channel_default_tags WHERE channel_id = $1', [channel.id]);
      await query('DELETE FROM channels WHERE id = $1', [channel.id]);
      await query('DELETE FROM tags WHERE id = $1', [disciplineTag.id]);
    }
  });

  it('blocks deleting a tag that is only a channel default with in_use', async () => {
    await assertChannelDefaultsTable();
    const actorUserId = await seededAdminId();
    const equipmentTag = await createTagFixture(
      'equipment',
      'Delete Default Equipment',
      actorUserId,
    );
    const channel = await insertChannel(`Delete Default ${uniqueToken()}`);

    try {
      await query(
        'INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)',
        [channel.id, equipmentTag.id, 'equipment'],
      );

      let failure: TaxonomyError | undefined;
      try {
        await deleteTag(TEST_DATABASE_URL, equipmentTag.id, { actorUserId });
      } catch (error) {
        expect(error).toBeInstanceOf(TaxonomyError);
        failure = error as TaxonomyError;
      }

      expect(failure?.code).toBe('in_use');
      const rows = await query('SELECT id FROM tags WHERE id = $1', [equipmentTag.id]);
      expect(rows).toEqual([{ id: equipmentTag.id }]);
    } finally {
      await query('DELETE FROM channel_default_tags WHERE channel_id = $1', [channel.id]);
      await query('DELETE FROM channels WHERE id = $1', [channel.id]);
      await query('DELETE FROM tags WHERE id = $1', [equipmentTag.id]);
    }
  });

  it('stops listing, reading and writing channel default rows in product code', async () => {
    await assertChannelDefaultsTable();
    const actorUserId = await seededAdminId();
    const channel = await insertChannel(`No Default Reads ${uniqueToken()}`);
    const bodyTag = await createTagFixture('body_focus', 'No Reads Body', actorUserId);

    try {
      await query(
        'INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)',
        [channel.id, bodyTag.id, 'body_focus'],
      );
      const directRows = await channelDefaultsRows(channel.id);
      expect(directRows).toEqual([{ tag_id: bodyTag.id, kind: 'body_focus' }]);

      const listed = (await channelService.listChannels(TEST_DATABASE_URL)).find(
        (entry) => entry.id === channel.id,
      );
      expect(listed).toBeDefined();
      expect(Object.hasOwn(listed ?? {}, 'defaults')).toBe(false);
      expect(JSON.stringify(listed)).not.toContain(bodyTag.id);

      const profile = await channelService.getChannelImportProfile(
        TEST_DATABASE_URL,
        channel.youtubeChannelId,
      );
      expect(profile).toMatchObject({ id: channel.id, enabled: true });
      expect(Object.hasOwn(profile ?? {}, 'defaults')).toBe(false);
      expect(JSON.stringify(profile)).not.toContain(bodyTag.id);

      const updated = await updateChannel(TEST_DATABASE_URL, {
        channelId: channel.id,
        displayName: `Renamed Without Defaults ${uniqueToken()}`,
        expectedUpdatedAt: await currentUpdatedAt(channel.id),
        actorUserId,
      });
      expect(updated.displayName).toMatch(/^Renamed Without Defaults /);
      expect(Object.hasOwn(updated, 'defaults')).toBe(false);
      expect(await channelDefaultsRows(channel.id)).toEqual(directRows);

      const toggled = await setChannelEnabled(TEST_DATABASE_URL, {
        channelId: channel.id,
        enabled: false,
        expectedUpdatedAt: updated.updatedAt,
        actorUserId,
      });
      expect(toggled.channel.enabled).toBe(false);
      expect(Object.hasOwn(toggled.channel, 'defaults')).toBe(false);
      expect(await channelDefaultsRows(channel.id)).toEqual(directRows);
    } finally {
      await query('DELETE FROM channel_default_tags WHERE channel_id = $1', [channel.id]);
      await query('DELETE FROM channels WHERE id = $1', [channel.id]);
      await query('DELETE FROM tags WHERE id = $1', [bodyTag.id]);
    }
  });
});
