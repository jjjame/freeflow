import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { CHANNEL_ID, CHANNEL_YOUTUBE_ID } from '../../src/lib/catalog-fixture';
import type { Tag, TagKind } from '../../src/lib/taxonomy';
import { createAdminAccount } from '../../src/lib/server/admin';
import {
  ChannelError,
  getChannelImportProfile,
  listChannels,
  registerChannel as registerChannelBase,
  updateChannelDefaults,
} from '../../src/lib/server/channels';
import type { RegisterChannelInput } from '../../src/lib/server/channels';
import { TaxonomyError, createTag, deleteTag } from '../../src/lib/server/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const actorPassword = 'freeflow-channels-actor-password';

interface ChannelDefaultRow {
  tag_id: string;
  kind: string;
}

interface DatabaseFailure {
  code: string | undefined;
  message: string;
}

interface ChannelAuditMetadata {
  channelId: string;
  youtubeChannelId: string;
  method?: string;
  defaults: Array<{ kind: string; tagId: string; tagName: string }>;
  previousDefaults?: Array<{ kind: string; tagId: string; tagName: string }>;
}

type RegisterChannelMethod = 'manual' | 'lookup-single';
type RegisterChannelLookupOutcome = 'resolved' | 'no_key' | 'no_match' | 'failed';
type RegisterChannelTestInput = Omit<RegisterChannelInput, 'method'> & {
  method?: RegisterChannelMethod;
  youtubeHandle?: string | null;
  lookupOutcome?: RegisterChannelLookupOutcome;
};

async function registerChannel(databaseUrl: string, input: RegisterChannelTestInput) {
  return registerChannelBase(databaseUrl, {
    ...input,
    method: input.method ?? 'manual',
  } as RegisterChannelInput);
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
  const email = `channels-actor-${randomUUID()}@freeflow.test`;
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email,
    password: actorPassword,
  });
  return { id: account.id, password: actorPassword };
}

function uniqueSuffix(): string {
  return randomUUID();
}

function uniqueYoutubeChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

async function tableCount(table: 'routines' | 'import_runs' | 'import_issues'): Promise<number> {
  const rows = await query(`SELECT count(*)::int AS count FROM ${table}`);
  return Number(rows[0]?.count);
}

async function createChannelTag(
  kind: TagKind,
  label: string,
  suffix: string,
  actorUserId: string,
): Promise<Tag> {
  return createTag(TEST_DATABASE_URL, {
    kind,
    name: `${label} ${suffix}`,
    actorUserId,
  });
}

async function countChannels(youtubeChannelId: string): Promise<number> {
  const rows = await query(
    'SELECT count(*)::int AS count FROM channels WHERE youtube_channel_id = $1',
    [youtubeChannelId],
  );
  return Number(rows[0]?.count);
}

async function channelDefaultsRows(channelId: string): Promise<ChannelDefaultRow[]> {
  const rows = await query(
    'SELECT tag_id, kind FROM channel_default_tags WHERE channel_id = $1 ORDER BY tag_id',
    [channelId],
  );
  return rows as unknown as ChannelDefaultRow[];
}

async function auditCount(actorUserId: string, action: string): Promise<number> {
  const rows = await query(
    'SELECT count(*)::int AS count FROM audit_events WHERE actor_user_id = $1 AND action = $2',
    [actorUserId, action],
  );
  return Number(rows[0]?.count);
}

async function insertChannel(youtubeChannelId: string, displayName: string): Promise<string> {
  const rows = await query(
    'INSERT INTO channels (youtube_channel_id, display_name) VALUES ($1, $2) RETURNING id',
    [youtubeChannelId, displayName],
  );
  return String(rows[0]?.id);
}

async function assertChannelDefaultsTable(): Promise<void> {
  const rows = await query("SELECT to_regclass('public.channel_default_tags')::text AS table_name");
  expect(rows[0]?.table_name).toBe('channel_default_tags');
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

async function captureChannelError(operation: Promise<unknown>): Promise<ChannelError> {
  try {
    await operation;
  } catch (error) {
    expect(error).toBeInstanceOf(ChannelError);
    return error as ChannelError;
  }
  throw new Error('Expected the channel operation to fail');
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

afterAll(async () => {
  await pool.end();
});

describe('channel allowlist registration', () => {
  it('registers trimmed defaults readable by the import profile', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Body Default', suffix, actorUserId);
    const disciplineTag = await createChannelTag(
      'discipline',
      'Discipline Default',
      suffix,
      actorUserId,
    );
    const youtubeChannelId = uniqueYoutubeChannelId();
    const displayName = `Free Flow ${suffix}`;

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: `  ${youtubeChannelId}  `,
      displayName: `\t${displayName}\n`,
      defaults: [
        { kind: 'body_focus', tagId: bodyTag.id },
        { kind: 'discipline', tagId: disciplineTag.id },
        { kind: 'body_focus', tagId: bodyTag.id },
      ],
      actorUserId,
    });

    expect(channel.youtubeChannelId).toBe(youtubeChannelId);
    expect(channel.displayName).toBe(displayName);
    expect(channel.defaults).toHaveLength(2);
    expect(channel.defaults).toEqual(
      expect.arrayContaining([
        { kind: 'body_focus', tagId: bodyTag.id, tagName: bodyTag.name },
        { kind: 'discipline', tagId: disciplineTag.id, tagName: disciplineTag.name },
      ]),
    );

    const profile = await getChannelImportProfile(TEST_DATABASE_URL, youtubeChannelId);

    expect(profile).not.toBeNull();
    expect(profile?.channel).toMatchObject({
      id: channel.id,
      youtubeChannelId,
      displayName,
    });
    expect(profile?.defaults).toHaveLength(2);
    expect(profile?.defaults).toEqual(
      expect.arrayContaining([
        { kind: 'body_focus', tagId: bodyTag.id, tagName: bodyTag.name },
        { kind: 'discipline', tagId: disciplineTag.id, tagName: disciplineTag.name },
      ]),
    );
  });

  it('returns no import profile for an unknown YouTube channel id', async () => {
    await expect(
      getChannelImportProfile(TEST_DATABASE_URL, uniqueYoutubeChannelId()),
    ).resolves.toBeNull();
  });

  it('rejects a channel id outside the allowed pattern without creating a channel', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const equipmentTag = await createChannelTag(
      'equipment',
      'Validation Equipment',
      suffix,
      actorUserId,
    );

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId: 'bad id',
        displayName: `Rejected ${suffix}`,
        defaults: [{ kind: 'equipment', tagId: equipmentTag.id }],
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await countChannels('bad id')).toBe(0);
  });

  it('rejects a whitespace-only display name without creating a channel', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Name Body', suffix, actorUserId);
    const youtubeChannelId = uniqueYoutubeChannelId();

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: ' \t\n ',
        defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await countChannels(youtubeChannelId)).toBe(0);
  });

  it('rejects an unknown default tag without creating a channel', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const youtubeChannelId = uniqueYoutubeChannelId();

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: `Unknown Tag ${suffix}`,
        defaults: [{ kind: 'equipment', tagId: randomUUID() }],
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await countChannels(youtubeChannelId)).toBe(0);
  });

  it('rejects a default whose kind does not match the tag kind', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const disciplineTag = await createChannelTag(
      'discipline',
      'Cross Kind Discipline',
      suffix,
      actorUserId,
    );
    const youtubeChannelId = uniqueYoutubeChannelId();

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: `Cross Kind ${suffix}`,
        defaults: [{ kind: 'equipment', tagId: disciplineTag.id }],
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await countChannels(youtubeChannelId)).toBe(0);
  });

  it('rejects a duplicate channel id and keeps one stored channel', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Duplicate Body', suffix, actorUserId);
    const youtubeChannelId = uniqueYoutubeChannelId();
    const displayName = `Original ${suffix}`;

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId,
    });

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId: ` ${youtubeChannelId} `,
        displayName: `Second ${suffix}`,
        defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
        actorUserId,
      }),
    );

    expect(error.code).toBe('duplicate');
    const stored = await query(
      'SELECT id, display_name FROM channels WHERE youtube_channel_id = $1',
      [youtubeChannelId],
    );
    expect(stored).toEqual([{ id: channel.id, display_name: displayName }]);
    expect(await channelDefaultsRows(channel.id)).toEqual([
      { tag_id: bodyTag.id, kind: 'body_focus' },
    ]);
  });
});

describe('channel default updates', () => {
  it('replaces the stored defaults with a de-duplicated set', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Initial Body', suffix, actorUserId);
    const disciplineTag = await createChannelTag(
      'discipline',
      'Initial Discipline',
      suffix,
      actorUserId,
    );
    const equipmentTag = await createChannelTag(
      'equipment',
      'Replacement Equipment',
      suffix,
      actorUserId,
    );
    const youtubeChannelId = uniqueYoutubeChannelId();

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `Updating ${suffix}`,
      defaults: [
        { kind: 'body_focus', tagId: bodyTag.id },
        { kind: 'discipline', tagId: disciplineTag.id },
      ],
      actorUserId,
    });

    const updated = await updateChannelDefaults(TEST_DATABASE_URL, {
      channelId: channel.id,
      defaults: [
        { kind: 'equipment', tagId: equipmentTag.id },
        { kind: 'equipment', tagId: equipmentTag.id },
      ],
      expectedUpdatedAt: channel.updatedAt,
      actorUserId,
    });

    expect(updated.defaults).toEqual([
      { kind: 'equipment', tagId: equipmentTag.id, tagName: equipmentTag.name },
    ]);
    expect(await channelDefaultsRows(channel.id)).toEqual([
      { tag_id: equipmentTag.id, kind: 'equipment' },
    ]);
    const profile = await getChannelImportProfile(TEST_DATABASE_URL, youtubeChannelId);
    expect(profile?.defaults).toEqual([
      { kind: 'equipment', tagId: equipmentTag.id, tagName: equipmentTag.name },
    ]);
  });

  it('rejects a stale update token and keeps the earlier defaults', async () => {
    const suffix = uniqueSuffix();
    const seededAdminUserId = await seededAdminId();
    const actor = await createFreshActor();
    const initialBody = await createChannelTag(
      'body_focus',
      'Concurrent Body',
      suffix,
      seededAdminUserId,
    );
    const firstEquipment = await createChannelTag(
      'equipment',
      'Concurrent Equipment',
      suffix,
      seededAdminUserId,
    );
    const staleDiscipline = await createChannelTag(
      'discipline',
      'Concurrent Discipline',
      suffix,
      seededAdminUserId,
    );

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Concurrent ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: initialBody.id }],
      actorUserId: actor.id,
    });
    const loadedUpdatedAt = channel.updatedAt;

    const updated = await updateChannelDefaults(TEST_DATABASE_URL, {
      channelId: channel.id,
      defaults: [{ kind: 'equipment', tagId: firstEquipment.id }],
      expectedUpdatedAt: loadedUpdatedAt,
      actorUserId: actor.id,
    });

    expect(updated.updatedAt).not.toBe(loadedUpdatedAt);

    const error = await captureChannelError(
      updateChannelDefaults(TEST_DATABASE_URL, {
        channelId: channel.id,
        defaults: [{ kind: 'discipline', tagId: staleDiscipline.id }],
        expectedUpdatedAt: loadedUpdatedAt,
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('conflict');
    expect(await channelDefaultsRows(channel.id)).toEqual([
      { tag_id: firstEquipment.id, kind: 'equipment' },
    ]);
    expect(await auditCount(actor.id, 'channel.defaults.updated')).toBe(1);
  });

  it('rejects an unknown channel with not_found', async () => {
    const actorUserId = await seededAdminId();

    const error = await captureChannelError(
      updateChannelDefaults(TEST_DATABASE_URL, {
        channelId: randomUUID(),
        defaults: [],
        expectedUpdatedAt: new Date().toISOString(),
        actorUserId,
      }),
    );

    expect(error.code).toBe('not_found');
  });

  it('keeps the existing defaults when an update assigns a cross-kind tag', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Rollback Body', suffix, actorUserId);
    const equipmentTag = await createChannelTag(
      'equipment',
      'Rollback Equipment',
      suffix,
      actorUserId,
    );

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Rollback ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId,
    });

    const error = await captureChannelError(
      updateChannelDefaults(TEST_DATABASE_URL, {
        channelId: channel.id,
        defaults: [{ kind: 'body_focus', tagId: equipmentTag.id }],
        expectedUpdatedAt: channel.updatedAt,
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await channelDefaultsRows(channel.id)).toEqual([
      { tag_id: bodyTag.id, kind: 'body_focus' },
    ]);
  });

  it('keeps the existing defaults when an update assigns an unknown tag', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag(
      'body_focus',
      'Unknown Rollback Body',
      suffix,
      actorUserId,
    );

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Unknown Rollback ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId,
    });

    const error = await captureChannelError(
      updateChannelDefaults(TEST_DATABASE_URL, {
        channelId: channel.id,
        defaults: [{ kind: 'equipment', tagId: randomUUID() }],
        expectedUpdatedAt: channel.updatedAt,
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await channelDefaultsRows(channel.id)).toEqual([
      { tag_id: bodyTag.id, kind: 'body_focus' },
    ]);
  });

  it('leaves existing routines and routine tags unchanged when defaults change', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Future Body', suffix, actorUserId);
    const disciplineTag = await createChannelTag(
      'discipline',
      'Future Discipline',
      suffix,
      actorUserId,
    );
    const routinesBefore = await query(
      'SELECT id, title, status, source_status, channel_id FROM routines ORDER BY id',
    );
    const routineTagsBefore = await query(
      'SELECT routine_id, tag_id FROM routine_tags ORDER BY routine_id, tag_id',
    );

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Future Drafts ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId,
    });
    await updateChannelDefaults(TEST_DATABASE_URL, {
      channelId: channel.id,
      defaults: [{ kind: 'discipline', tagId: disciplineTag.id }],
      expectedUpdatedAt: channel.updatedAt,
      actorUserId,
    });

    expect(
      await query('SELECT id, title, status, source_status, channel_id FROM routines ORDER BY id'),
    ).toEqual(routinesBefore);
    expect(
      await query('SELECT routine_id, tag_id FROM routine_tags ORDER BY routine_id, tag_id'),
    ).toEqual(routineTagsBefore);
  });
});

describe('channel listing', () => {
  it('orders channels by display name and defaults by kind then tag name', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Alpha Body', suffix, actorUserId);
    const ableTag = await createChannelTag('discipline', 'Able Discipline', suffix, actorUserId);
    const bravoTag = await createChannelTag('discipline', 'Bravo Discipline', suffix, actorUserId);
    const alphaName = `Alpha Channel ${suffix}`;
    const zuluName = `Zulu Channel ${suffix}`;

    const alpha = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: alphaName,
      defaults: [
        { kind: 'discipline', tagId: bravoTag.id },
        { kind: 'body_focus', tagId: bodyTag.id },
        { kind: 'discipline', tagId: ableTag.id },
      ],
      actorUserId,
    });
    const zulu = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: zuluName,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId,
    });

    const listed = (await listChannels(TEST_DATABASE_URL)).filter((channel) =>
      [alpha.id, zulu.id].includes(channel.id),
    );

    expect(listed.map((channel) => channel.displayName)).toEqual([alphaName, zuluName]);
    expect(listed[0]?.defaults).toEqual([
      { kind: 'body_focus', tagId: bodyTag.id, tagName: bodyTag.name },
      { kind: 'discipline', tagId: ableTag.id, tagName: ableTag.name },
      { kind: 'discipline', tagId: bravoTag.id, tagName: bravoTag.name },
    ]);
    expect(listed[1]?.defaults).toEqual([
      { kind: 'body_focus', tagId: bodyTag.id, tagName: bodyTag.name },
    ]);
  });

  it('orders channels with the same display name by id', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Tie Body', suffix, actorUserId);
    const displayName = `Tie Channel ${suffix}`;

    const first = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId,
    });
    const second = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId,
    });

    const createdIds = [first.id, second.id];
    const listed = (await listChannels(TEST_DATABASE_URL))
      .filter((channel) => createdIds.includes(channel.id))
      .map((channel) => channel.id);
    const listedAgain = (await listChannels(TEST_DATABASE_URL))
      .filter((channel) => createdIds.includes(channel.id))
      .map((channel) => channel.id);

    expect(listed).toEqual([...createdIds].sort());
    expect(listedAgain).toEqual(listed);
  });

  it('reports the latest channel audit action and timestamp in the list', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const initialBody = await createChannelTag(
      'body_focus',
      'List Audit Body',
      suffix,
      actorUserId,
    );
    const replacementEquipment = await createChannelTag(
      'equipment',
      'List Audit Equipment',
      suffix,
      actorUserId,
    );

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `List Audit ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: initialBody.id }],
      actorUserId,
    });

    const registered = await listChannels(TEST_DATABASE_URL);
    const registeredChannel = registered.find((listed) => listed.id === channel.id);
    expect(registeredChannel?.lastAuditAction).toBe('channel.registered');
    expect(typeof registeredChannel?.lastAuditAt).toBe('string');
    expect(registeredChannel?.lastAuditAt).not.toBe('');

    await updateChannelDefaults(TEST_DATABASE_URL, {
      channelId: channel.id,
      defaults: [{ kind: 'equipment', tagId: replacementEquipment.id }],
      expectedUpdatedAt: channel.updatedAt,
      actorUserId,
    });

    const updated = await listChannels(TEST_DATABASE_URL);
    const updatedChannel = updated.find((listed) => listed.id === channel.id);
    expect(updatedChannel?.lastAuditAction).toBe('channel.defaults.updated');
    expect(typeof updatedChannel?.lastAuditAt).toBe('string');
    expect(updatedChannel?.lastAuditAt).not.toBe('');
  });
});

describe('channel default database integrity', () => {
  it('defines the agreed columns, composite key, tag index and tag-kind uniqueness', async () => {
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
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const bodyTag = await createChannelTag('body_focus', 'Pair Body', suffix, actorUserId);
    const channelId = await insertChannel(uniqueYoutubeChannelId(), `Pair Channel ${suffix}`);
    await query('INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)', [
      channelId,
      bodyTag.id,
      'body_focus',
    ]);

    const error = await captureDatabaseError(
      query('INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)', [
        channelId,
        bodyTag.id,
        'body_focus',
      ]),
    );

    expect(error.code).toBe('23505');
    expect(await channelDefaultsRows(channelId)).toEqual([
      { tag_id: bodyTag.id, kind: 'body_focus' },
    ]);
  });

  it('rejects a cross-kind pair with SQLSTATE 23503', async () => {
    await assertChannelDefaultsTable();
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const disciplineTag = await createChannelTag(
      'discipline',
      'Database Cross Kind',
      suffix,
      actorUserId,
    );
    const channelId = await insertChannel(uniqueYoutubeChannelId(), `Cross Channel ${suffix}`);

    const error = await captureDatabaseError(
      query('INSERT INTO channel_default_tags (channel_id, tag_id, kind) VALUES ($1, $2, $3)', [
        channelId,
        disciplineTag.id,
        'body_focus',
      ]),
    );

    expect(error.code).toBe('23503');
    expect(await channelDefaultsRows(channelId)).toEqual([]);
  });

  it('rejects a duplicate YouTube channel id with SQLSTATE 23505', async () => {
    const suffix = uniqueSuffix();
    const youtubeChannelId = uniqueYoutubeChannelId();
    await insertChannel(youtubeChannelId, `First Channel ${suffix}`);

    const error = await captureDatabaseError(
      insertChannel(youtubeChannelId, `Second Channel ${suffix}`),
    );

    expect(error.code).toBe('23505');
    expect(await countChannels(youtubeChannelId)).toBe(1);
  });

  it('blocks deleting a tag that is only a channel default with in_use', async () => {
    const suffix = uniqueSuffix();
    const actorUserId = await seededAdminId();
    const equipmentTag = await createChannelTag(
      'equipment',
      'Delete Default Equipment',
      suffix,
      actorUserId,
    );
    await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Delete Default ${suffix}`,
      defaults: [{ kind: 'equipment', tagId: equipmentTag.id }],
      actorUserId,
    });

    const error = await captureTaxonomyError(
      deleteTag(TEST_DATABASE_URL, equipmentTag.id, { actorUserId }),
    );

    expect(error.code).toBe('in_use');
    const rows = await query('SELECT id FROM tags WHERE id = $1', [equipmentTag.id]);
    expect(rows).toEqual([{ id: equipmentTag.id }]);
  });
});

describe('channel audit events', () => {
  it('audits registration with the resulting defaults and without secrets', async () => {
    const suffix = uniqueSuffix();
    const seededAdminUserId = await seededAdminId();
    const actor = await createFreshActor();
    const bodyTag = await createChannelTag(
      'body_focus',
      'Audit Register Body',
      suffix,
      seededAdminUserId,
    );

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Audit Register ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId: actor.id,
    });

    const events = await query(
      "SELECT action, metadata FROM audit_events WHERE actor_user_id = $1 AND action = 'channel.registered'",
      [actor.id],
    );

    expect(events).toHaveLength(1);
    const metadata = events[0]?.metadata as ChannelAuditMetadata;
    expect(metadata).toMatchObject({
      channelId: channel.id,
      youtubeChannelId: channel.youtubeChannelId,
      method: 'manual',
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id, tagName: bodyTag.name }],
    });
    const serialised = JSON.stringify(metadata);
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain(actor.password);
    expect(serialised).not.toContain('postgres://');
  });

  it('audits a defaults update with the previous and resulting defaults', async () => {
    const suffix = uniqueSuffix();
    const seededAdminUserId = await seededAdminId();
    const actor = await createFreshActor();
    const bodyTag = await createChannelTag(
      'body_focus',
      'Audit Previous Body',
      suffix,
      seededAdminUserId,
    );
    const disciplineTag = await createChannelTag(
      'discipline',
      'Audit Result Discipline',
      suffix,
      seededAdminUserId,
    );
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Audit Update ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId: actor.id,
    });

    await updateChannelDefaults(TEST_DATABASE_URL, {
      channelId: channel.id,
      defaults: [{ kind: 'discipline', tagId: disciplineTag.id }],
      expectedUpdatedAt: channel.updatedAt,
      actorUserId: actor.id,
    });

    const events = await query(
      "SELECT action, metadata FROM audit_events WHERE actor_user_id = $1 AND action = 'channel.defaults.updated'",
      [actor.id],
    );

    expect(events).toHaveLength(1);
    const metadata = events[0]?.metadata as ChannelAuditMetadata;
    expect(metadata).toMatchObject({
      channelId: channel.id,
      youtubeChannelId: channel.youtubeChannelId,
      defaults: [{ kind: 'discipline', tagId: disciplineTag.id, tagName: disciplineTag.name }],
      previousDefaults: [{ kind: 'body_focus', tagId: bodyTag.id, tagName: bodyTag.name }],
    });
    const serialised = JSON.stringify(metadata);
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain(actor.password);
    expect(serialised).not.toContain('postgres://');
  });

  it('writes no audit row when a duplicate registration is rejected', async () => {
    const suffix = uniqueSuffix();
    const seededAdminUserId = await seededAdminId();
    const actor = await createFreshActor();
    const bodyTag = await createChannelTag(
      'body_focus',
      'Audit Duplicate Body',
      suffix,
      seededAdminUserId,
    );
    const youtubeChannelId = uniqueYoutubeChannelId();
    await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `Audit Duplicate ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId: actor.id,
    });
    const before = await auditCount(actor.id, 'channel.registered');

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: `Audit Duplicate Again ${suffix}`,
        defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('duplicate');
    expect(await auditCount(actor.id, 'channel.registered')).toBe(before);
    expect(await countChannels(youtubeChannelId)).toBe(1);
  });

  it('writes no audit row when registration has an invalid default tag', async () => {
    const suffix = uniqueSuffix();
    const actor = await createFreshActor();
    const before = await auditCount(actor.id, 'channel.registered');
    const youtubeChannelId = uniqueYoutubeChannelId();

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: `Audit Invalid ${suffix}`,
        defaults: [{ kind: 'equipment', tagId: randomUUID() }],
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await auditCount(actor.id, 'channel.registered')).toBe(before);
    expect(await countChannels(youtubeChannelId)).toBe(0);
  });

  it('writes no audit row or defaults change when an update is rejected', async () => {
    const suffix = uniqueSuffix();
    const seededAdminUserId = await seededAdminId();
    const actor = await createFreshActor();
    const bodyTag = await createChannelTag(
      'body_focus',
      'Audit Rollback Body',
      suffix,
      seededAdminUserId,
    );
    const equipmentTag = await createChannelTag(
      'equipment',
      'Audit Rollback Equipment',
      suffix,
      seededAdminUserId,
    );
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Audit Rollback ${suffix}`,
      defaults: [{ kind: 'body_focus', tagId: bodyTag.id }],
      actorUserId: actor.id,
    });
    const before = await auditCount(actor.id, 'channel.defaults.updated');

    const error = await captureChannelError(
      updateChannelDefaults(TEST_DATABASE_URL, {
        channelId: channel.id,
        defaults: [{ kind: 'body_focus', tagId: equipmentTag.id }],
        expectedUpdatedAt: channel.updatedAt,
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await auditCount(actor.id, 'channel.defaults.updated')).toBe(before);
    expect(await channelDefaultsRows(channel.id)).toEqual([
      { tag_id: bodyTag.id, kind: 'body_focus' },
    ]);
  });
});

describe('channel registration identity and method', () => {
  it('registers a strict canonical id and audits the manual method without the raw input', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();
    const submittedChannelId = `  ${youtubeChannelId}  `;
    const displayName = `Strict Manual ${uniqueSuffix()}`;

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: submittedChannelId,
      displayName,
      defaults: [],
      actorUserId: actor.id,
      method: 'manual',
    });

    expect(channel.youtubeChannelId).toBe(youtubeChannelId);
    expect(channel.displayName).toBe(displayName);
    expect(await countChannels(youtubeChannelId)).toBe(1);

    const events = await query(
      "SELECT metadata FROM audit_events WHERE actor_user_id = $1 AND action = 'channel.registered'",
      [actor.id],
    );
    expect(events).toHaveLength(1);
    const metadata = events[0]?.metadata as ChannelAuditMetadata;
    expect(metadata).toMatchObject({
      channelId: channel.id,
      youtubeChannelId,
      method: 'manual',
      defaults: [],
    });
    const serialised = JSON.stringify(metadata);
    expect(serialised).not.toContain(submittedChannelId);
    expect(serialised).not.toContain('https://');
    expect(serialised).not.toContain('http://');
    expect(serialised).not.toContain('YOUTUBE_API_KEY');
    expect(serialised).not.toContain(actor.password);
  });

  it('audits the lookup-single method for a URL registration', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `Strict Url ${uniqueSuffix()}`,
      defaults: [],
      actorUserId: actor.id,
      method: 'lookup-single',
    });

    const events = await query(
      "SELECT metadata FROM audit_events WHERE actor_user_id = $1 AND action = 'channel.registered'",
      [actor.id],
    );
    expect(events).toHaveLength(1);
    const metadata = events[0]?.metadata as ChannelAuditMetadata;
    expect(metadata).toMatchObject({
      channelId: channel.id,
      youtubeChannelId,
      method: 'lookup-single',
      defaults: [],
    });
    const serialised = JSON.stringify(metadata);
    expect(serialised).not.toContain('youtube.com');
    expect(serialised).not.toContain('https://');
  });

  it.each([
    ['a 23-character', `UC${'a'.repeat(21)}`],
    ['a 25-character', `UC${'a'.repeat(23)}`],
  ])(
    'rejects %s channel id without creating a channel or audit',
    async (_label, youtubeChannelId) => {
      const actor = await createFreshActor();

      const error = await captureChannelError(
        registerChannel(TEST_DATABASE_URL, {
          youtubeChannelId,
          displayName: `Wrong Length ${uniqueSuffix()}`,
          defaults: [],
          actorUserId: actor.id,
        }),
      );

      expect(error.code).toBe('invalid');
      expect(await countChannels(youtubeChannelId)).toBe(0);
      expect(await auditCount(actor.id, 'channel.registered')).toBe(0);
    },
  );

  it('rejects a legacy non-strict channel id without creating a channel or audit', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = `UC-${randomUUID()}`;

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: `Legacy ${uniqueSuffix()}`,
        defaults: [],
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await countChannels(youtubeChannelId)).toBe(0);
    expect(await auditCount(actor.id, 'channel.registered')).toBe(0);
  });

  it('creates no routines or import history when a channel is registered', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();
    const before = {
      routines: await tableCount('routines'),
      importRuns: await tableCount('import_runs'),
      importIssues: await tableCount('import_issues'),
    };

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `No Import ${uniqueSuffix()}`,
      defaults: [],
      actorUserId: actor.id,
    });

    expect(await tableCount('routines')).toBe(before.routines);
    expect(await tableCount('import_runs')).toBe(before.importRuns);
    expect(await tableCount('import_issues')).toBe(before.importIssues);
    expect(await query('SELECT id FROM routines WHERE channel_id = $1', [channel.id])).toEqual([]);
    expect(
      await query('SELECT id FROM import_issues WHERE source_item_id = $1', [youtubeChannelId]),
    ).toEqual([]);
  });

  it('creates one channel and one audit for concurrent duplicate submissions', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();
    const input = {
      youtubeChannelId,
      displayName: `Concurrent ${uniqueSuffix()}`,
      defaults: [],
      actorUserId: actor.id,
    };

    const results = await Promise.allSettled([
      registerChannel(TEST_DATABASE_URL, input),
      registerChannel(TEST_DATABASE_URL, input),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result) => result.status === 'rejected');
    if (rejected?.status !== 'rejected') {
      throw new Error('Expected a rejected concurrent registration');
    }
    expect(rejected.reason).toBeInstanceOf(ChannelError);
    expect((rejected.reason as ChannelError).code).toBe('duplicate');
    expect(await countChannels(youtubeChannelId)).toBe(1);
    expect(await auditCount(actor.id, 'channel.registered')).toBe(1);
  });
});

describe('channel handle context', () => {
  it('stores youtube_handle as a nullable column without changing existing canonical ids', async () => {
    const columns = await query(
      `SELECT data_type, is_nullable
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'channels'
          AND column_name = 'youtube_handle'`,
    );

    expect(columns).toEqual([{ data_type: 'text', is_nullable: 'YES' }]);

    const existing = await query(
      'SELECT youtube_channel_id, youtube_handle FROM channels WHERE id = $1',
      [CHANNEL_ID],
    );
    expect(existing).toEqual([{ youtube_channel_id: CHANNEL_YOUTUBE_ID, youtube_handle: null }]);
  });

  it('stores a lowercased handle without the leading at sign and returns it', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `Handle Context ${uniqueSuffix()}`,
      youtubeHandle: '@E2E-Mixed-Handle',
      defaults: [],
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });

    expect(channel.youtubeHandle).toBe('e2e-mixed-handle');
    expect(await query('SELECT youtube_handle FROM channels WHERE id = $1', [channel.id])).toEqual([
      { youtube_handle: 'e2e-mixed-handle' },
    ]);
  });

  it('allows two channels to share a handle while canonical ids stay unique', async () => {
    const actor = await createFreshActor();
    const sharedHandle = `shared-${uniqueSuffix()}`;
    const first = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Shared Handle First ${uniqueSuffix()}`,
      youtubeHandle: sharedHandle,
      defaults: [],
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });
    const second = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Shared Handle Second ${uniqueSuffix()}`,
      youtubeHandle: sharedHandle,
      defaults: [],
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });

    expect(first.id).not.toBe(second.id);
    expect(first.youtubeHandle).toBe(sharedHandle);
    expect(second.youtubeHandle).toBe(sharedHandle);
    expect(
      await query('SELECT count(*)::int AS count FROM channels WHERE youtube_handle = $1', [
        sharedHandle,
      ]),
    ).toEqual([{ count: 2 }]);
  });

  it('rejects a duplicate canonical id even when the supplied handle differs', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();
    await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `Handle Duplicate ${uniqueSuffix()}`,
      youtubeHandle: 'first-handle-context',
      defaults: [],
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: `Handle Duplicate Again ${uniqueSuffix()}`,
        youtubeHandle: 'second-handle-context',
        defaults: [],
        actorUserId: actor.id,
        method: 'lookup-single',
        lookupOutcome: 'resolved',
      }),
    );

    expect(error.code).toBe('duplicate');
    expect(await countChannels(youtubeChannelId)).toBe(1);
  });

  it('reads a legacy stored non-strict id through the import profile', async () => {
    const youtubeChannelId = `UC-${randomUUID()}`;
    await insertChannel(youtubeChannelId, `Legacy Profile ${uniqueSuffix()}`);

    const profile = await getChannelImportProfile(TEST_DATABASE_URL, youtubeChannelId);

    expect(profile).not.toBeNull();
    expect(profile?.channel).toMatchObject({
      youtubeChannelId,
      youtubeHandle: null,
    });
  });

  it('lists the stored handle as context on the channel list', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();
    const youtubeHandle = `listed-${uniqueSuffix()}`;
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `Listed Handle ${uniqueSuffix()}`,
      youtubeHandle: `@${youtubeHandle}`,
      defaults: [],
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });

    const listed = (await listChannels(TEST_DATABASE_URL)).find((entry) => entry.id === channel.id);

    expect(listed?.youtubeHandle).toBe(youtubeHandle);
  });

  it('audits canonical id, handle context, method and lookup outcome without raw input or key', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();
    const submittedHandle = `@Audit-${uniqueSuffix()}`;
    const expectedHandle = submittedHandle.slice(1).toLowerCase();
    const submittedUrl = `https://youtube.com/${submittedHandle}`;
    const youtubeApiKey = 'audit-youtube-secret-marker';

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `Audit Handle ${uniqueSuffix()}`,
      youtubeHandle: submittedHandle,
      defaults: [],
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });

    const events = await query(
      "SELECT metadata FROM audit_events WHERE actor_user_id = $1 AND action = 'channel.registered'",
      [actor.id],
    );
    expect(events).toHaveLength(1);
    const metadata = events[0]?.metadata as {
      channelId: string;
      youtubeChannelId: string;
      youtubeHandle: string;
      method: string;
      lookupOutcome: string;
      defaults: unknown[];
    };
    expect(metadata).toMatchObject({
      channelId: channel.id,
      youtubeChannelId,
      youtubeHandle: expectedHandle,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
      defaults: [],
    });
    const serialised = JSON.stringify(metadata);
    expect(serialised).not.toContain(submittedHandle);
    expect(serialised).not.toContain(submittedUrl);
    expect(serialised).not.toContain(youtubeApiKey);
    expect(serialised).not.toContain('youtube.com');
  });
});
