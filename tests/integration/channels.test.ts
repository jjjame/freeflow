import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { CHANNEL_ID, CHANNEL_YOUTUBE_ID } from '../../src/lib/catalog-fixture';
import { createAdminAccount } from '../../src/lib/server/admin';
import * as channelService from '../../src/lib/server/channels';
import { ChannelError } from '../../src/lib/server/channels';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const actorPassword = 'freeflow-channels-actor-password';

type LookupMethod = 'lookup-single' | 'lookup-selected' | 'manual';
type LookupOutcome = 'resolved' | 'no_key' | 'no_match' | 'failed';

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

interface ReducedRegisterInput {
  youtubeChannelId: string;
  youtubeHandle?: string | null;
  displayName: string;
  enabled: boolean;
  actorUserId: string;
  method: LookupMethod;
  lookupOutcome?: LookupOutcome;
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

interface ChannelState {
  displayName: string;
  enabled: boolean;
  updatedAt: string;
}

interface ChannelAuditMetadata {
  channelId: string;
  youtubeChannelId: string;
  youtubeHandle?: string | null;
  method?: string;
  lookupOutcome?: string;
  enabled?: boolean;
  displayName?: string;
  previousDisplayName?: string;
}

async function registerChannel(
  databaseUrl: string,
  input: ReducedRegisterInput,
): Promise<ReducedChannel> {
  const implementation = channelService.registerChannel as unknown as (
    url: string,
    value: ReducedRegisterInput,
  ) => Promise<ReducedChannel>;
  try {
    return await implementation(databaseUrl, input);
  } catch (error) {
    if (error instanceof TypeError) {
      expect.fail(
        `registerChannel must accept the reduced registration contract: ${error.message}`,
      );
    }
    throw error;
  }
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

async function countChannels(youtubeChannelId: string): Promise<number> {
  const rows = await query(
    'SELECT count(*)::int AS count FROM channels WHERE youtube_channel_id = $1',
    [youtubeChannelId],
  );
  return Number(rows[0]?.count);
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

async function auditCount(actorUserId: string, action: string): Promise<number> {
  const rows = await query(
    'SELECT count(*)::int AS count FROM audit_events WHERE actor_user_id = $1 AND action = $2',
    [actorUserId, action],
  );
  return Number(rows[0]?.count);
}

async function auditCountForChannel(channelId: string, action: string): Promise<number> {
  const rows = await query(
    "SELECT count(*)::int AS count FROM audit_events WHERE metadata->>'channelId' = $1 AND action = $2",
    [channelId, action],
  );
  return Number(rows[0]?.count);
}

async function channelState(channelId: string): Promise<ChannelState> {
  const rows = await query('SELECT display_name, enabled, updated_at FROM channels WHERE id = $1', [
    channelId,
  ]);
  const row = rows[0];
  if (!row) {
    throw new Error('The channel is required');
  }
  return {
    displayName: String(row.display_name),
    enabled: Boolean(row.enabled),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

async function insertChannel(youtubeChannelId: string, displayName: string): Promise<string> {
  const rows = await query(
    'INSERT INTO channels (youtube_channel_id, display_name) VALUES ($1, $2) RETURNING id',
    [youtubeChannelId, displayName],
  );
  return String(rows[0]?.id);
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

afterAll(async () => {
  await pool.end();
});

describe('channel registration', () => {
  it('registers trimmed identity and persists a disabled channel without default data', async () => {
    const actorUserId = await seededAdminId();
    const youtubeChannelId = uniqueYoutubeChannelId();
    const displayName = `Free Flow ${uniqueSuffix()}`;

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: `  ${youtubeChannelId}  `,
      displayName: `\t${displayName}\n`,
      enabled: false,
      actorUserId,
      method: 'manual',
    });

    expect(channel).toMatchObject({
      youtubeChannelId,
      displayName,
      enabled: false,
    });
    expect(Object.hasOwn(channel, 'defaults')).toBe(false);
    expect(await channelDefaultsRows(channel.id)).toEqual([]);

    const profile = await channelService.getChannelImportProfile(
      TEST_DATABASE_URL,
      youtubeChannelId,
    );

    expect(profile).not.toBeNull();
    expect(profile).toMatchObject({
      id: channel.id,
      youtubeChannelId,
      displayName,
      enabled: false,
    });
    expect(Object.hasOwn(profile ?? {}, 'defaults')).toBe(false);
  });

  it('persists an enabled channel when the submitted status is enabled', async () => {
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Enabled Registration ${uniqueSuffix()}`,
      enabled: true,
      actorUserId: await seededAdminId(),
      method: 'manual',
    });

    expect(channel.enabled).toBe(true);
    const listed = (await channelService.listChannels(TEST_DATABASE_URL)).find(
      (entry) => entry.id === channel.id,
    );
    expect(listed?.enabled).toBe(true);
  });

  it('returns no import profile for an unknown YouTube channel id', async () => {
    await expect(
      channelService.getChannelImportProfile(TEST_DATABASE_URL, uniqueYoutubeChannelId()),
    ).resolves.toBeNull();
  });

  it('rejects a channel id outside the allowed pattern without creating a channel', async () => {
    const youtubeChannelId = 'bad id';
    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: `Rejected ${uniqueSuffix()}`,
        enabled: true,
        actorUserId: await seededAdminId(),
        method: 'manual',
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await countChannels(youtubeChannelId)).toBe(0);
  });

  it('rejects a whitespace-only display name without creating a channel', async () => {
    const youtubeChannelId = uniqueYoutubeChannelId();
    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: ' \t\n ',
        enabled: true,
        actorUserId: await seededAdminId(),
        method: 'manual',
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await countChannels(youtubeChannelId)).toBe(0);
  });

  it('rejects a duplicate channel id and keeps one stored channel without default data', async () => {
    const youtubeChannelId = uniqueYoutubeChannelId();
    const displayName = `Original ${uniqueSuffix()}`;

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName,
      enabled: true,
      actorUserId: await seededAdminId(),
      method: 'manual',
    });

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId: ` ${youtubeChannelId} `,
        displayName: `Second ${uniqueSuffix()}`,
        enabled: false,
        actorUserId: await seededAdminId(),
        method: 'manual',
      }),
    );

    expect(error.code).toBe('duplicate');
    const stored = await query(
      'SELECT id, display_name FROM channels WHERE youtube_channel_id = $1',
      [youtubeChannelId],
    );
    expect(stored).toEqual([{ id: channel.id, display_name: displayName }]);
    expect(await channelDefaultsRows(channel.id)).toEqual([]);
  });
});

describe('channel display-name updates', () => {
  it('updates only the display name and advances the optimistic token', async () => {
    const actorUserId = await seededAdminId();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Before ${uniqueSuffix()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    const displayName = `After ${uniqueSuffix()}`;

    const updated = await updateChannel(TEST_DATABASE_URL, {
      channelId: channel.id,
      displayName: `  ${displayName}  `,
      expectedUpdatedAt: channel.updatedAt,
      actorUserId,
    });

    expect(updated).toMatchObject({
      id: channel.id,
      displayName,
      enabled: true,
    });
    expect(updated.updatedAt).not.toBe(channel.updatedAt);
    expect(Object.hasOwn(updated, 'defaults')).toBe(false);
    expect(await channelState(channel.id)).toEqual({
      displayName,
      enabled: true,
      updatedAt: updated.updatedAt,
    });
    expect(await auditCount(actorUserId, 'channel.updated')).toBe(1);
  });

  it('rejects a blank display name without changing the channel or writing audit', async () => {
    const actorUserId = await seededAdminId();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Blank Guard ${uniqueSuffix()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    const before = await channelState(channel.id);

    const error = await captureChannelError(
      updateChannel(TEST_DATABASE_URL, {
        channelId: channel.id,
        displayName: ' \t\n ',
        expectedUpdatedAt: channel.updatedAt,
        actorUserId,
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await channelState(channel.id)).toEqual(before);
    expect(await auditCountForChannel(channel.id, 'channel.updated')).toBe(0);
  });

  it('rejects an unknown channel with not_found', async () => {
    const error = await captureChannelError(
      updateChannel(TEST_DATABASE_URL, {
        channelId: randomUUID(),
        displayName: `Unknown ${uniqueSuffix()}`,
        expectedUpdatedAt: new Date(0).toISOString(),
        actorUserId: await seededAdminId(),
      }),
    );

    expect(error.code).toBe('not_found');
  });

  it('rejects a stale token and keeps the first display-name edit', async () => {
    const actor = await createFreshActor();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Concurrent ${uniqueSuffix()}`,
      enabled: true,
      actorUserId: actor.id,
      method: 'manual',
    });
    const loadedUpdatedAt = channel.updatedAt;
    const firstDisplayName = `First ${uniqueSuffix()}`;

    const updated = await updateChannel(TEST_DATABASE_URL, {
      channelId: channel.id,
      displayName: firstDisplayName,
      expectedUpdatedAt: loadedUpdatedAt,
      actorUserId: actor.id,
    });

    expect(updated.updatedAt).not.toBe(loadedUpdatedAt);

    const error = await captureChannelError(
      updateChannel(TEST_DATABASE_URL, {
        channelId: channel.id,
        displayName: `Stale ${uniqueSuffix()}`,
        expectedUpdatedAt: loadedUpdatedAt,
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('conflict');
    expect(await channelState(channel.id)).toEqual({
      displayName: firstDisplayName,
      enabled: true,
      updatedAt: updated.updatedAt,
    });
    expect(await auditCount(actor.id, 'channel.updated')).toBe(1);
  });

  it('allows exactly one of two concurrent edits with the same token', async () => {
    const actor = await createFreshActor();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Race Base ${uniqueSuffix()}`,
      enabled: true,
      actorUserId: actor.id,
      method: 'manual',
    });
    const firstDisplayName = `Race First ${uniqueSuffix()}`;
    const secondDisplayName = `Race Second ${uniqueSuffix()}`;

    const results = await Promise.allSettled([
      updateChannel(TEST_DATABASE_URL, {
        channelId: channel.id,
        displayName: firstDisplayName,
        expectedUpdatedAt: channel.updatedAt,
        actorUserId: actor.id,
      }),
      updateChannel(TEST_DATABASE_URL, {
        channelId: channel.id,
        displayName: secondDisplayName,
        expectedUpdatedAt: channel.updatedAt,
        actorUserId: actor.id,
      }),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result) => result.status === 'rejected');
    if (rejected?.status !== 'rejected') {
      throw new Error('Expected a rejected concurrent edit');
    }
    expect(rejected.reason).toBeInstanceOf(ChannelError);
    expect((rejected.reason as ChannelError).code).toBe('conflict');
    const state = await channelState(channel.id);
    expect([firstDisplayName, secondDisplayName]).toContain(state.displayName);
    expect(state.enabled).toBe(true);
    expect(await auditCount(actor.id, 'channel.updated')).toBe(1);
  });

  it('audits a display-name change with the identity and both names without default data', async () => {
    const actor = await createFreshActor();
    const previousDisplayName = `Audit Before ${uniqueSuffix()}`;
    const displayName = `Audit After ${uniqueSuffix()}`;
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: previousDisplayName,
      enabled: true,
      actorUserId: actor.id,
      method: 'manual',
    });

    await updateChannel(TEST_DATABASE_URL, {
      channelId: channel.id,
      displayName,
      expectedUpdatedAt: channel.updatedAt,
      actorUserId: actor.id,
    });

    const events = await query(
      "SELECT action, metadata FROM audit_events WHERE actor_user_id = $1 AND action = 'channel.updated'",
      [actor.id],
    );

    expect(events).toHaveLength(1);
    const metadata = events[0]?.metadata as ChannelAuditMetadata;
    expect(metadata).toMatchObject({
      channelId: channel.id,
      youtubeChannelId: channel.youtubeChannelId,
      displayName,
      previousDisplayName,
    });
    expect(Object.hasOwn(metadata, 'defaults')).toBe(false);
    expect(Object.hasOwn(metadata, 'previousDefaults')).toBe(false);
    expect(Object.hasOwn(metadata, 'tags')).toBe(false);
    const serialised = JSON.stringify(metadata);
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain(actor.password);
    expect(serialised).not.toContain('postgres://');
  });

  it('leaves routines and routine tags unchanged when the display name changes', async () => {
    const actorUserId = await seededAdminId();
    const routinesBefore = await query(
      'SELECT id, title, status, source_status, channel_id FROM routines ORDER BY id',
    );
    const routineTagsBefore = await query(
      'SELECT routine_id, tag_id FROM routine_tags ORDER BY routine_id, tag_id',
    );

    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Future Drafts ${uniqueSuffix()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    await updateChannel(TEST_DATABASE_URL, {
      channelId: channel.id,
      displayName: `Renamed Drafts ${uniqueSuffix()}`,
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

describe('channel status changes', () => {
  it('unpublishes only published routines and advances the optimistic token', async () => {
    const actorUserId = await seededAdminId();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Status Disable ${uniqueSuffix()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    const published = await query(
      `INSERT INTO routines (
         youtube_video_id, channel_id, title, source_title, source_description,
         duration_seconds, status, source_status, classification, version
       ) VALUES ($1, $2, $3, $3, '', 600, 'published', 'available', 'clear', 4)
       RETURNING id`,
      [
        `v${uniqueSuffix().replaceAll('-', '').slice(0, 10)}`,
        channel.id,
        `Published ${uniqueSuffix()}`,
      ],
    );
    const draft = await query(
      `INSERT INTO routines (
         youtube_video_id, channel_id, title, source_title, source_description,
         duration_seconds, status, source_status, classification, version
       ) VALUES ($1, $2, $3, $3, '', 600, 'draft', 'available', 'clear', 2)
       RETURNING id`,
      [
        `v${uniqueSuffix().replaceAll('-', '').slice(0, 10)}`,
        channel.id,
        `Draft ${uniqueSuffix()}`,
      ],
    );

    const result = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: channel.updatedAt,
      actorUserId,
    });

    expect(result.changed).toBe(true);
    expect(result.unpublishedRoutines).toBe(1);
    expect(result.channel).toMatchObject({ id: channel.id, enabled: false });
    expect(Object.hasOwn(result.channel, 'defaults')).toBe(false);
    expect(result.channel.updatedAt).not.toBe(channel.updatedAt);
    expect(
      await query('SELECT status, version FROM routines WHERE id = $1', [published[0]?.id]),
    ).toEqual([{ status: 'unpublished', version: 5 }]);
    expect(
      await query('SELECT status, version FROM routines WHERE id = $1', [draft[0]?.id]),
    ).toEqual([{ status: 'draft', version: 2 }]);
    expect(await channelState(channel.id)).toEqual({
      displayName: channel.displayName,
      enabled: false,
      updatedAt: result.channel.updatedAt,
    });
  });

  it('re-enables the channel without republishing any routine', async () => {
    const actorUserId = await seededAdminId();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Status Enable ${uniqueSuffix()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    const published = await query(
      `INSERT INTO routines (
         youtube_video_id, channel_id, title, source_title, source_description,
         duration_seconds, status, source_status, classification, version
       ) VALUES ($1, $2, $3, $3, '', 600, 'published', 'available', 'clear', 1)
       RETURNING id`,
      [
        `v${uniqueSuffix().replaceAll('-', '').slice(0, 10)}`,
        channel.id,
        `Re-enable ${uniqueSuffix()}`,
      ],
    );

    const disabled = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: channel.updatedAt,
      actorUserId,
    });
    const enabled = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: disabled.channel.updatedAt,
      actorUserId,
    });

    expect(enabled.changed).toBe(true);
    expect(enabled.unpublishedRoutines).toBe(0);
    expect(enabled.channel).toMatchObject({ id: channel.id, enabled: true });
    expect(
      await query('SELECT status, version FROM routines WHERE id = $1', [published[0]?.id]),
    ).toEqual([{ status: 'unpublished', version: 2 }]);
    expect(await channelState(channel.id)).toEqual({
      displayName: channel.displayName,
      enabled: true,
      updatedAt: enabled.channel.updatedAt,
    });
  });

  it('treats repeated disable and enable calls with fresh tokens as idempotent', async () => {
    const actor = await createFreshActor();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Repeat State ${uniqueSuffix()}`,
      enabled: true,
      actorUserId: actor.id,
      method: 'manual',
    });

    const firstDisable = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: channel.updatedAt,
      actorUserId: actor.id,
    });
    const secondDisable = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: firstDisable.channel.updatedAt,
      actorUserId: actor.id,
    });
    const firstEnable = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: secondDisable.channel.updatedAt,
      actorUserId: actor.id,
    });
    const secondEnable = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: firstEnable.channel.updatedAt,
      actorUserId: actor.id,
    });

    expect(firstDisable).toMatchObject({ changed: true, unpublishedRoutines: 0 });
    expect(secondDisable).toMatchObject({ changed: false, unpublishedRoutines: 0 });
    expect(secondDisable.channel.enabled).toBe(false);
    expect(secondDisable.channel.updatedAt).toBe(firstDisable.channel.updatedAt);
    expect(firstEnable).toMatchObject({ changed: true, unpublishedRoutines: 0 });
    expect(secondEnable).toMatchObject({ changed: false, unpublishedRoutines: 0 });
    expect(secondEnable.channel.enabled).toBe(true);
    expect(secondEnable.channel.updatedAt).toBe(firstEnable.channel.updatedAt);
    expect(await auditCount(actor.id, 'channel.disabled')).toBe(1);
    expect(await auditCount(actor.id, 'channel.enabled')).toBe(1);
  });

  it('rejects a stale status token before changing the channel, routines or audit', async () => {
    const actor = await createFreshActor();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Stale Status ${uniqueSuffix()}`,
      enabled: true,
      actorUserId: actor.id,
      method: 'manual',
    });
    const published = await query(
      `INSERT INTO routines (
         youtube_video_id, channel_id, title, source_title, source_description,
         duration_seconds, status, source_status, classification, version
       ) VALUES ($1, $2, $3, $3, '', 600, 'published', 'available', 'clear', 1)
       RETURNING id`,
      [
        `v${uniqueSuffix().replaceAll('-', '').slice(0, 10)}`,
        channel.id,
        `Stale ${uniqueSuffix()}`,
      ],
    );
    const staleToken = channel.updatedAt;
    const disabled = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: staleToken,
      actorUserId: actor.id,
    });

    const error = await captureChannelError(
      setChannelEnabled(TEST_DATABASE_URL, {
        channelId: channel.id,
        enabled: true,
        expectedUpdatedAt: staleToken,
        actorUserId: actor.id,
      }),
    );

    expect(error.code).toBe('conflict');
    expect(await channelState(channel.id)).toEqual({
      displayName: channel.displayName,
      enabled: false,
      updatedAt: disabled.channel.updatedAt,
    });
    expect(
      await query('SELECT status, version FROM routines WHERE id = $1', [published[0]?.id]),
    ).toEqual([{ status: 'unpublished', version: 2 }]);
    expect(await auditCount(actor.id, 'channel.disabled')).toBe(1);
    expect(await auditCountForChannel(channel.id, 'channel.enabled')).toBe(0);
  });

  it('records one audited event per effective status change with the acting admin', async () => {
    const actor = await createFreshActor();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Audit Removal ${uniqueSuffix()}`,
      enabled: true,
      actorUserId: actor.id,
      method: 'manual',
    });
    const published = await query(
      `INSERT INTO routines (
         youtube_video_id, channel_id, title, source_title, source_description,
         duration_seconds, status, source_status, classification, version
       ) VALUES ($1, $2, $3, $3, '', 600, 'published', 'available', 'clear', 1)
       RETURNING id`,
      [
        `v${uniqueSuffix().replaceAll('-', '').slice(0, 10)}`,
        channel.id,
        `Audit Status ${uniqueSuffix()}`,
      ],
    );

    const disabled = await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: false,
      expectedUpdatedAt: channel.updatedAt,
      actorUserId: actor.id,
    });
    await setChannelEnabled(TEST_DATABASE_URL, {
      channelId: channel.id,
      enabled: true,
      expectedUpdatedAt: disabled.channel.updatedAt,
      actorUserId: actor.id,
    });

    const events = await query(
      `SELECT action, entity, actor_user_id, metadata
         FROM audit_events
        WHERE actor_user_id = $1 AND action IN ('channel.disabled', 'channel.enabled')
        ORDER BY action`,
      [actor.id],
    );

    expect(events).toHaveLength(2);
    const disabledEvent = events.find((event) => event.action === 'channel.disabled');
    const enabledEvent = events.find((event) => event.action === 'channel.enabled');
    expect(disabledEvent).toMatchObject({
      entity: 'channel',
      actor_user_id: actor.id,
      metadata: {
        channelId: channel.id,
        youtubeChannelId: channel.youtubeChannelId,
        enabled: false,
        previousEnabled: true,
        unpublishedRoutines: 1,
      },
    });
    expect(enabledEvent).toMatchObject({
      entity: 'channel',
      actor_user_id: actor.id,
      metadata: {
        channelId: channel.id,
        youtubeChannelId: channel.youtubeChannelId,
        enabled: true,
        previousEnabled: false,
        unpublishedRoutines: 0,
      },
    });
    expect(
      await query('SELECT status, version FROM routines WHERE id = $1', [published[0]?.id]),
    ).toEqual([{ status: 'unpublished', version: 2 }]);
    const serialised = JSON.stringify(events);
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain(actor.password);
    expect(serialised).not.toContain('postgres://');
  });

  it('returns not_found for an unknown channel without writing an audit event', async () => {
    const channelId = randomUUID();
    const error = await captureChannelError(
      setChannelEnabled(TEST_DATABASE_URL, {
        channelId,
        enabled: false,
        expectedUpdatedAt: new Date(0).toISOString(),
        actorUserId: await seededAdminId(),
      }),
    );

    expect(error.code).toBe('not_found');
    const rows = await query(
      `SELECT count(*)::int AS count
         FROM audit_events
        WHERE metadata->>'channelId' = $1
          AND action IN ('channel.disabled', 'channel.enabled')`,
      [channelId],
    );
    expect(rows[0]?.count).toBe(0);
  });

  it('rejects a non-admin actor with invalid and leaves the channel unchanged', async () => {
    const actorUserId = await seededAdminId();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Non Admin ${uniqueSuffix()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    const before = await channelState(channel.id);

    const error = await captureChannelError(
      setChannelEnabled(TEST_DATABASE_URL, {
        channelId: channel.id,
        enabled: false,
        expectedUpdatedAt: channel.updatedAt,
        actorUserId: randomUUID(),
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await channelState(channel.id)).toEqual(before);
    expect(await auditCountForChannel(channel.id, 'channel.disabled')).toBe(0);
  });

  it('rejects a disabled admin actor with invalid and leaves the channel unchanged', async () => {
    const actorUserId = await seededAdminId();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Disabled Admin ${uniqueSuffix()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    const disabledRows = await query('SELECT id FROM users WHERE email = $1', [
      'disabled@freeflow.test',
    ]);
    const disabledAdminId = disabledRows[0]?.id;
    if (!disabledAdminId) {
      throw new Error('The seeded disabled admin account is required');
    }
    const before = await channelState(channel.id);

    const error = await captureChannelError(
      setChannelEnabled(TEST_DATABASE_URL, {
        channelId: channel.id,
        enabled: false,
        expectedUpdatedAt: channel.updatedAt,
        actorUserId: String(disabledAdminId),
      }),
    );

    expect(error.code).toBe('invalid');
    expect(await channelState(channel.id)).toEqual(before);
    expect(await auditCountForChannel(channel.id, 'channel.disabled')).toBe(0);
  });
});

describe('channel listing', () => {
  it('orders channels by display name', async () => {
    const actorUserId = await seededAdminId();
    const suffix = uniqueSuffix();
    const alphaName = `Alpha Channel ${suffix}`;
    const zuluName = `Zulu Channel ${suffix}`;

    const alpha = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: alphaName,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    const zulu = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: zuluName,
      enabled: true,
      actorUserId,
      method: 'manual',
    });

    const listed = (await channelService.listChannels(TEST_DATABASE_URL)).filter((channel) =>
      [alpha.id, zulu.id].includes(channel.id),
    );

    expect(listed.map((channel) => channel.displayName)).toEqual([alphaName, zuluName]);
    expect(listed.every((channel) => !Object.hasOwn(channel, 'defaults'))).toBe(true);
  });

  it('orders channels with the same display name by id', async () => {
    const actorUserId = await seededAdminId();
    const displayName = `Tie Channel ${uniqueSuffix()}`;

    const first = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName,
      enabled: true,
      actorUserId,
      method: 'manual',
    });
    const second = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName,
      enabled: true,
      actorUserId,
      method: 'manual',
    });

    const createdIds = [first.id, second.id];
    const listed = (await channelService.listChannels(TEST_DATABASE_URL))
      .filter((channel) => createdIds.includes(channel.id))
      .map((channel) => channel.id);
    const listedAgain = (await channelService.listChannels(TEST_DATABASE_URL))
      .filter((channel) => createdIds.includes(channel.id))
      .map((channel) => channel.id);

    expect(listed).toEqual([...createdIds].sort());
    expect(listedAgain).toEqual(listed);
  });

  it('reports the latest channel audit action and timestamp without default data', async () => {
    const actorUserId = await seededAdminId();
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `List Audit ${uniqueSuffix()}`,
      enabled: true,
      actorUserId,
      method: 'manual',
    });

    const registered = await channelService.listChannels(TEST_DATABASE_URL);
    const registeredChannel = registered.find((listed) => listed.id === channel.id);
    expect(registeredChannel?.lastAuditAction).toBe('channel.registered');
    expect(typeof registeredChannel?.lastAuditAt).toBe('string');
    expect(registeredChannel?.lastAuditAt).not.toBe('');
    expect(Object.hasOwn(registeredChannel ?? {}, 'defaults')).toBe(false);

    await updateChannel(TEST_DATABASE_URL, {
      channelId: channel.id,
      displayName: `List Audit Renamed ${uniqueSuffix()}`,
      expectedUpdatedAt: channel.updatedAt,
      actorUserId,
    });

    const updated = await channelService.listChannels(TEST_DATABASE_URL);
    const updatedChannel = updated.find((listed) => listed.id === channel.id);
    expect(updatedChannel?.lastAuditAction).toBe('channel.updated');
    expect(typeof updatedChannel?.lastAuditAt).toBe('string');
    expect(updatedChannel?.lastAuditAt).not.toBe('');
    expect(Object.hasOwn(updatedChannel ?? {}, 'defaults')).toBe(false);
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
      enabled: true,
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
      enabled: true,
    });
    expect(Object.hasOwn(metadata, 'defaults')).toBe(false);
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
      enabled: true,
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
      enabled: true,
    });
    expect(Object.hasOwn(metadata, 'defaults')).toBe(false);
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
          enabled: true,
          actorUserId: actor.id,
          method: 'manual',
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
        enabled: true,
        actorUserId: actor.id,
        method: 'manual',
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
      enabled: true,
      actorUserId: actor.id,
      method: 'manual',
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
    const input: ReducedRegisterInput = {
      youtubeChannelId,
      displayName: `Concurrent ${uniqueSuffix()}`,
      enabled: true,
      actorUserId: actor.id,
      method: 'manual',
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
      enabled: true,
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
      enabled: true,
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });
    const second = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId: uniqueYoutubeChannelId(),
      displayName: `Shared Handle Second ${uniqueSuffix()}`,
      youtubeHandle: sharedHandle,
      enabled: true,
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
      enabled: true,
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });

    const error = await captureChannelError(
      registerChannel(TEST_DATABASE_URL, {
        youtubeChannelId,
        displayName: `Handle Duplicate Again ${uniqueSuffix()}`,
        youtubeHandle: 'second-handle-context',
        enabled: true,
        actorUserId: actor.id,
        method: 'lookup-single',
        lookupOutcome: 'resolved',
      }),
    );

    expect(error.code).toBe('duplicate');
    expect(await countChannels(youtubeChannelId)).toBe(1);
  });

  it('reads a legacy stored non-strict id through the import profile without default data', async () => {
    const youtubeChannelId = `UC-${randomUUID()}`;
    await insertChannel(youtubeChannelId, `Legacy Profile ${uniqueSuffix()}`);

    const profile = await channelService.getChannelImportProfile(
      TEST_DATABASE_URL,
      youtubeChannelId,
    );

    expect(profile).not.toBeNull();
    expect(profile).toMatchObject({
      youtubeChannelId,
      youtubeHandle: null,
    });
    expect(Object.hasOwn(profile ?? {}, 'defaults')).toBe(false);
  });

  it('lists the stored handle as context on the channel list', async () => {
    const actor = await createFreshActor();
    const youtubeChannelId = uniqueYoutubeChannelId();
    const youtubeHandle = `listed-${uniqueSuffix()}`;
    const channel = await registerChannel(TEST_DATABASE_URL, {
      youtubeChannelId,
      displayName: `Listed Handle ${uniqueSuffix()}`,
      youtubeHandle: `@${youtubeHandle}`,
      enabled: true,
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
    });

    const listed = (await channelService.listChannels(TEST_DATABASE_URL)).find(
      (entry) => entry.id === channel.id,
    );

    expect(listed?.youtubeHandle).toBe(youtubeHandle);
  });

  it('audits canonical id, handle context, method, outcome and enabled without raw input or key', async () => {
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
      enabled: false,
      actorUserId: actor.id,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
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
      youtubeHandle: expectedHandle,
      method: 'lookup-single',
      lookupOutcome: 'resolved',
      enabled: false,
    });
    expect(Object.hasOwn(metadata, 'defaults')).toBe(false);
    const serialised = JSON.stringify(metadata);
    expect(serialised).not.toContain(submittedHandle);
    expect(serialised).not.toContain(submittedUrl);
    expect(serialised).not.toContain(youtubeApiKey);
    expect(serialised).not.toContain('youtube.com');
  });
});
