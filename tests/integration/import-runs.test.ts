import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SyncResult } from '../../src/lib/server/import';
import { runSync } from '../../src/lib/server/import';
import { listImportRuns } from '../../src/lib/server/import-runs';
import { YoutubeRequestError, type YoutubeClient } from '../../src/lib/server/youtube';
import { TEST_DATABASE_URL } from '../fixtures/database';
import { runForChannel, syncRuns, type SyncRunSummary } from '../fixtures/sync-runs';
import {
  asUploadsPage,
  asYoutubeVideos,
  recordedPlaylistItem,
  recordedVideo,
  type RecordedUpload,
} from '../fixtures/youtube';

const { Pool } = pg;

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const createdChannelIds = new Set<string>();
const createdRunIds = new Set<string>();
const channelStates: Array<{ id: string; enabled: boolean }> = [];
const shippedRevision = 1735689600012;
const journalPath = fileURLToPath(new URL('../../drizzle/meta/_journal.json', import.meta.url));

interface ChannelFixture {
  id: string;
  youtubeChannelId: string;
}

interface SyntheticRunInput {
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  channelId?: string | null;
  issues?: Array<{ sourceItemId: string; reasonCode: string }>;
}

interface JournalEntry {
  when: number;
  tag: string;
}

async function query(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const result = await pool.query(text, values);
  return result.rows as Record<string, unknown>[];
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

function uniqueYoutubeChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

function trackRunIds(result: SyncResult): void {
  const runs = (result as SyncResult & { runs?: SyncRunSummary[] }).runs;
  if (Array.isArray(runs)) {
    for (const run of runs) {
      createdRunIds.add(run.runId);
    }
  }
  const legacyRunId = (result as SyncResult & { runId?: string }).runId;
  if (legacyRunId) {
    createdRunIds.add(legacyRunId);
  }
}

async function sync(client: YoutubeClient): Promise<SyncResult> {
  const result = await runSync({
    databaseUrl: TEST_DATABASE_URL,
    client,
    retryDelayMs: 0,
  });
  trackRunIds(result);
  return result;
}

async function createChannel(displayName: string): Promise<ChannelFixture> {
  const id = randomUUID();
  const youtubeChannelId = uniqueYoutubeChannelId();
  await query('INSERT INTO channels (id, youtube_channel_id, display_name) VALUES ($1, $2, $3)', [
    id,
    youtubeChannelId,
    displayName,
  ]);
  createdChannelIds.add(id);
  return { id, youtubeChannelId };
}

async function insertRun(input: SyntheticRunInput): Promise<string> {
  const id = randomUUID();
  if (input.channelId === undefined) {
    await query(
      'INSERT INTO import_runs (id, status, started_at, finished_at) VALUES ($1, $2, $3, $4)',
      [id, input.status, input.startedAt, input.finishedAt],
    );
  } else {
    await query(
      `INSERT INTO import_runs (id, status, started_at, finished_at, channel_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, input.status, input.startedAt, input.finishedAt, input.channelId],
    );
  }
  for (const issue of input.issues ?? []) {
    await query(
      `INSERT INTO import_issues (run_id, source_item_id, reason_code, created_at)
       VALUES ($1, $2, $3, $4)`,
      [id, issue.sourceItemId, issue.reasonCode, input.startedAt],
    );
  }
  createdRunIds.add(id);
  return id;
}

function uploadRecord(
  youtubeChannelId: string,
  videoId: string,
  title: string,
  description: string,
  duration: string,
): RecordedUpload {
  return {
    playlistItem: recordedPlaylistItem(youtubeChannelId, videoId, title, description),
    video: recordedVideo(youtubeChannelId, videoId, title, description, duration),
  };
}

function createClient(
  fixtures: ChannelFixture[],
  failures: Set<string> = new Set(),
): { client: YoutubeClient; attempts: (youtubeChannelId: string) => number } {
  const uploadsByChannel = new Map<string, RecordedUpload[]>();
  for (const fixture of fixtures) {
    uploadsByChannel.set(fixture.youtubeChannelId, []);
  }
  const attemptsByChannel = new Map<string, number>();
  const channelForPlaylist = (playlistId: string) => {
    const youtubeChannelId = playlistId.startsWith('UU-')
      ? playlistId.slice(3)
      : playlistId.replace(/^UU-empty-/, '');
    return youtubeChannelId;
  };
  const client: YoutubeClient = {
    async resolveUploadsPlaylistId(channelId) {
      return `UU-${channelId}`;
    },
    async listUploads(playlistId) {
      const youtubeChannelId = channelForPlaylist(playlistId);
      attemptsByChannel.set(youtubeChannelId, (attemptsByChannel.get(youtubeChannelId) ?? 0) + 1);
      if (failures.has(youtubeChannelId)) {
        throw new YoutubeRequestError();
      }
      const uploads = uploadsByChannel.get(youtubeChannelId) ?? [];
      return asUploadsPage(uploads);
    },
    async getVideos(videoIds) {
      return fixtures
        .flatMap((fixture) => asYoutubeVideos(uploadsByChannel.get(fixture.youtubeChannelId) ?? []))
        .filter((video) => video.videoId !== undefined && videoIds.includes(video.videoId));
    },
  };
  return {
    client,
    attempts: (youtubeChannelId) => attemptsByChannel.get(youtubeChannelId) ?? 0,
  };
}

function clientWithUploads(
  channel: ChannelFixture,
  uploads: RecordedUpload[],
  failures: Set<string> = new Set(),
) {
  const built = createClient([channel], failures);
  const uploadsByChannel = new Map([[channel.youtubeChannelId, uploads]]);
  return {
    attempts: built.attempts,
    client: {
      ...built.client,
      async getVideos(videoIds) {
        return asYoutubeVideos(uploads).filter(
          (video) => video.videoId !== undefined && videoIds.includes(video.videoId),
        );
      },
      async listUploads(playlistId) {
        if (failures.has(channel.youtubeChannelId)) {
          return built.client.listUploads(playlistId);
        }
        return asUploadsPage(uploadsByChannel.get(channel.youtubeChannelId) ?? []);
      },
    } satisfies YoutubeClient,
  };
}

async function issuesForRun(
  runId: string,
): Promise<Array<{ source_item_id: string; reason_code: string }>> {
  const rows = await query(
    'SELECT source_item_id, reason_code FROM import_issues WHERE run_id = $1 ORDER BY source_item_id',
    [runId],
  );
  return rows.map((row) => ({
    source_item_id: String(row.source_item_id),
    reason_code: String(row.reason_code),
  }));
}

async function readRoutine(videoId: string): Promise<Record<string, unknown> | undefined> {
  const rows = await query(
    'SELECT id, youtube_video_id, channel_id, status FROM routines WHERE youtube_video_id = $1',
    [videoId],
  );
  return rows[0];
}

async function countRuns(): Promise<number> {
  const rows = await query('SELECT count(*)::int AS count FROM import_runs');
  return Number(rows[0]?.count);
}

async function disableAllChannels(): Promise<void> {
  await query('UPDATE channels SET enabled = false');
}

function deferredSignal(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function cleanCreatedRows(): Promise<void> {
  const runIds = [...createdRunIds];
  const channelIds = [...createdChannelIds];
  if (runIds.length > 0) {
    await query('DELETE FROM import_issues WHERE run_id = ANY($1::uuid[])', [runIds]);
    await query('DELETE FROM import_runs WHERE id = ANY($1::uuid[])', [runIds]);
  }
  if (channelIds.length > 0) {
    await query(
      `DELETE FROM routine_tags
        WHERE routine_id IN (SELECT id FROM routines WHERE channel_id = ANY($1::uuid[]))`,
      [channelIds],
    );
    await query('DELETE FROM routines WHERE channel_id = ANY($1::uuid[])', [channelIds]);
    await query('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [
      channelIds,
    ]);
    await query('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  }
  createdRunIds.clear();
  createdChannelIds.clear();
}

beforeAll(async () => {
  const rows = await query('SELECT id, enabled FROM channels');
  for (const row of rows) {
    channelStates.push({ id: String(row.id), enabled: Boolean(row.enabled) });
  }
  await disableAllChannels();
});

afterEach(async () => {
  await cleanCreatedRows();
});

afterAll(async () => {
  await cleanCreatedRows();
  for (const channel of channelStates) {
    await query('UPDATE channels SET enabled = $2 WHERE id = $1', [channel.id, channel.enabled]);
  }
  await pool.end();
});

describe('import attribution migration', () => {
  it('appends the import attribution migration after the shipped revision without backfilling runs', () => {
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: JournalEntry[] };
    const shippedIndex = journal.entries.findIndex(
      (entry) => entry.tag === '0012_routine_tag_proposals',
    );
    const attributionIndex = journal.entries.findIndex(
      (entry) => entry.tag === '0013_import_run_channel',
    );
    const shipped = journal.entries[shippedIndex];
    const attribution = journal.entries[attributionIndex];

    expect(shipped).toMatchObject({
      when: shippedRevision,
      tag: '0012_routine_tag_proposals',
    });
    expect(attribution).toBeDefined();
    expect(attributionIndex).toBeGreaterThan(shippedIndex);
    expect(attribution?.when).toBeGreaterThan(shippedRevision);
    const whens = journal.entries.map((entry) => entry.when);
    expect(whens).toEqual([...whens].sort((first, second) => first - second));

    const migrationPath = fileURLToPath(
      new URL('../../drizzle/0013_import_run_channel.sql', import.meta.url),
    );
    const migrationSql = readFileSync(migrationPath, 'utf8');
    expect(migrationSql).toMatch(/"channel_id"/);
    expect(migrationSql).not.toMatch(/\bUPDATE\s+"?import_runs"?/i);
  });

  it('adds a nullable uuid channel_id with a cascading channel foreign key and the started_at index', async () => {
    const columns = await query(
      `SELECT column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'import_runs'`,
    );
    const channelColumn = columns.find((column) => column.column_name === 'channel_id');

    expect(channelColumn).toMatchObject({
      data_type: 'uuid',
      is_nullable: 'YES',
      column_default: null,
    });

    const constraints = await query(
      `SELECT conname, contype, confdeltype, pg_get_constraintdef(oid) AS definition
         FROM pg_constraint
        WHERE conrelid = 'public.import_runs'::regclass`,
    );
    const channelForeignKey = constraints.find(
      (constraint) =>
        constraint.contype === 'f' &&
        String(constraint.definition).includes('channel_id') &&
        /REFERENCES\s+(public\.)?channels\(id\)/i.test(String(constraint.definition)),
    );
    expect(channelForeignKey).toBeDefined();
    expect(channelForeignKey?.confdeltype).toBe('c');

    const indexes = await query(
      `SELECT i.indnatts::int AS column_count,
              array_agg(a.attname::text ORDER BY keys.ordinality) AS columns
         FROM pg_index i
         CROSS JOIN LATERAL generate_subscripts(i.indkey, 1) AS keys(ordinality)
         JOIN pg_attribute a
           ON a.attrelid = i.indrelid AND a.attnum = i.indkey[keys.ordinality]
        WHERE i.indrelid = 'public.import_runs'::regclass
        GROUP BY i.indexrelid, i.indnatts`,
    );
    expect(
      indexes.some((index) => {
        const columnsForIndex = (index.columns as string[] | null) ?? [];
        return (
          Number(index.column_count) === 2 &&
          columnsForIndex[0] === 'channel_id' &&
          columnsForIndex[1] === 'started_at'
        );
      }),
    ).toBe(true);
  });
});

describe('per-channel sync attribution', () => {
  it('creates one completed run per enabled channel with its channel id', async () => {
    const alpha = await createChannel('Attribution Alpha');
    const beta = await createChannel('Attribution Beta');
    const alphaUpload = uploadRecord(
      alpha.youtubeChannelId,
      uniqueVideoId(),
      'Alpha Routine',
      'Alpha source',
      'PT5M',
    );
    const betaUpload = uploadRecord(
      beta.youtubeChannelId,
      uniqueVideoId(),
      'Beta Routine',
      'Beta source',
      'PT6M',
    );
    const { client } = createClient([alpha, beta]);
    const fixtures = new Map([
      [alpha.youtubeChannelId, [alphaUpload]],
      [beta.youtubeChannelId, [betaUpload]],
    ]);
    const runnableClient: YoutubeClient = {
      ...client,
      async listUploads(playlistId) {
        const youtubeChannelId = playlistId.startsWith('UU-') ? playlistId.slice(3) : playlistId;
        return asUploadsPage(fixtures.get(youtubeChannelId) ?? []);
      },
      async getVideos(videoIds) {
        return asYoutubeVideos([...fixtures.values()].flat()).filter(
          (video) => video.videoId !== undefined && videoIds.includes(video.videoId),
        );
      },
    };

    const result = await sync(runnableClient);
    const runs = syncRuns(result);

    expect(result.status).toBe('completed');
    expect(runs).toHaveLength(2);
    expect(runs.map((run) => ({ channelId: run.channelId, status: run.status }))).toEqual(
      expect.arrayContaining([
        { channelId: alpha.id, status: 'completed' },
        { channelId: beta.id, status: 'completed' },
      ]),
    );
    const rows = await query(
      'SELECT id, channel_id, status FROM import_runs WHERE id = ANY($1::uuid[])',
      [runs.map((run) => run.runId)],
    );
    expect(rows).toHaveLength(2);
    for (const run of runs) {
      expect(rows.find((row) => String(row.id) === run.runId)).toMatchObject({
        channel_id: run.channelId,
        status: 'completed',
      });
    }
  });

  it('scopes each issue to the channel run that created it and leaves a historical run untouched', async () => {
    const historicalRunId = await insertRun({
      status: 'completed',
      startedAt: new Date('2099-01-01T00:00:00Z'),
      finishedAt: new Date('2099-01-01T00:01:00Z'),
      issues: [{ sourceItemId: 'historical-issue', reasonCode: 'invalid_metadata' }],
    });
    const alpha = await createChannel('Issue Alpha');
    const beta = await createChannel('Issue Beta');
    const alphaVideoId = uniqueVideoId();
    const betaVideoId = uniqueVideoId();
    const alphaUpload = uploadRecord(
      alpha.youtubeChannelId,
      alphaVideoId,
      'Zero Alpha',
      '',
      'PT0S',
    );
    const betaUpload = uploadRecord(beta.youtubeChannelId, betaVideoId, '   ', '', 'PT5M');
    const fixtures = new Map([
      [alpha.youtubeChannelId, [alphaUpload]],
      [beta.youtubeChannelId, [betaUpload]],
    ]);
    const client: YoutubeClient = {
      async resolveUploadsPlaylistId(channelId) {
        return `UU-${channelId}`;
      },
      async listUploads(playlistId) {
        const youtubeChannelId = playlistId.startsWith('UU-') ? playlistId.slice(3) : playlistId;
        return asUploadsPage(fixtures.get(youtubeChannelId) ?? []);
      },
      async getVideos(videoIds) {
        return asYoutubeVideos([...fixtures.values()].flat()).filter(
          (video) => video.videoId !== undefined && videoIds.includes(video.videoId),
        );
      },
    };

    const result = await sync(client);
    const alphaRun = runForChannel(result, alpha.id);
    const betaRun = runForChannel(result, beta.id);

    expect(result.status).toBe('completed');
    expect(await issuesForRun(alphaRun.runId)).toEqual([
      { source_item_id: alphaVideoId, reason_code: 'non_positive_duration' },
    ]);
    expect(await issuesForRun(betaRun.runId)).toEqual([
      { source_item_id: betaVideoId, reason_code: 'missing_title' },
    ]);
    expect(await issuesForRun(historicalRunId)).toEqual([
      { source_item_id: 'historical-issue', reason_code: 'invalid_metadata' },
    ]);
  });

  it('fails only the channel that exhausts its retries and completes the other channel', async () => {
    const failing = await createChannel('Failing Channel');
    const healthy = await createChannel('Healthy Channel');
    const healthyVideoId = uniqueVideoId();
    const healthyUpload = uploadRecord(
      healthy.youtubeChannelId,
      healthyVideoId,
      'Healthy Routine',
      'Healthy source',
      'PT5M',
    );
    const fixtures = new Map([[healthy.youtubeChannelId, [healthyUpload]]]);
    let failingAttempts = 0;
    const client: YoutubeClient = {
      async resolveUploadsPlaylistId(channelId) {
        return `UU-${channelId}`;
      },
      async listUploads(playlistId) {
        const youtubeChannelId = playlistId.startsWith('UU-') ? playlistId.slice(3) : playlistId;
        if (youtubeChannelId === failing.youtubeChannelId) {
          failingAttempts += 1;
          throw new YoutubeRequestError();
        }
        return asUploadsPage(fixtures.get(youtubeChannelId) ?? []);
      },
      async getVideos(videoIds) {
        return asYoutubeVideos([...fixtures.values()].flat()).filter(
          (video) => video.videoId !== undefined && videoIds.includes(video.videoId),
        );
      },
    };

    const result = await sync(client);
    const failingRun = runForChannel(result, failing.id);
    const healthyRun = runForChannel(result, healthy.id);

    expect(result.status).toBe('failed');
    expect(failingRun.status).toBe('failed');
    expect(healthyRun.status).toBe('completed');
    expect(failingAttempts).toBe(3);
    expect(await issuesForRun(failingRun.runId)).toEqual([
      { source_item_id: failing.youtubeChannelId, reason_code: 'request_failed' },
    ]);
    expect(await issuesForRun(healthyRun.runId)).toEqual([]);
    expect(await readRoutine(healthyVideoId)).toMatchObject({
      channel_id: healthy.id,
      status: 'draft',
    });
  });

  it('records one skipped null-channel run while the advisory lock is held and performs no channel work', async () => {
    const channel = await createChannel('Locked Channel');
    const videoId = uniqueVideoId();
    const upload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      'Locked Routine',
      'Locked source',
      'PT5M',
    );
    const first = clientWithUploads(channel, [upload]);
    const started = deferredSignal();
    const release = deferredSignal();
    let blocked = false;
    const firstClient: YoutubeClient = {
      ...first.client,
      async listUploads(playlistId) {
        if (!blocked) {
          blocked = true;
          started.resolve();
          await release.promise;
        }
        return first.client.listUploads(playlistId);
      },
    };
    const second = clientWithUploads(channel, [upload]);
    let secondCalls = 0;
    const secondClient: YoutubeClient = {
      ...second.client,
      async resolveUploadsPlaylistId(channelId) {
        secondCalls += 1;
        return second.client.resolveUploadsPlaylistId(channelId);
      },
      async listUploads(playlistId) {
        secondCalls += 1;
        return second.client.listUploads(playlistId);
      },
      async getVideos(videoIds) {
        secondCalls += 1;
        return second.client.getVideos(videoIds);
      },
    };
    const firstSync = runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: firstClient,
      retryDelayMs: 0,
    });
    await started.promise;
    const secondResult = await (async () => {
      try {
        return await runSync({
          databaseUrl: TEST_DATABASE_URL,
          client: secondClient,
          retryDelayMs: 0,
        });
      } finally {
        release.resolve();
      }
    })();
    const firstResult = await firstSync;
    trackRunIds(firstResult);
    trackRunIds(secondResult);

    const secondRuns = syncRuns(secondResult);
    expect(secondResult.status).toBe('skipped');
    expect(secondRuns).toHaveLength(1);
    expect(secondRuns[0]).toMatchObject({ channelId: null, status: 'skipped' });
    expect(secondCalls).toBe(0);
    const rows = await query('SELECT channel_id, status FROM import_runs WHERE id = $1', [
      secondRuns[0]?.runId,
    ]);
    expect(rows[0]).toEqual({ channel_id: null, status: 'skipped' });
    expect(firstResult.status).toBe('completed');
  });

  it('creates no run and reports completed with an empty run list when no channel is enabled', async () => {
    await disableAllChannels();
    const runsBefore = await countRuns();
    const { client } = createClient([]);

    const result = await sync(client);

    expect(result.status).toBe('completed');
    expect(syncRuns(result)).toEqual([]);
    expect(await countRuns()).toBe(runsBefore);
  });

  it('leaves a historical null-channel run and its issues unchanged during a new sync', async () => {
    const historicalRunId = await insertRun({
      status: 'completed',
      startedAt: new Date('2099-02-01T00:00:00Z'),
      finishedAt: new Date('2099-02-01T00:01:00Z'),
      issues: [
        { sourceItemId: 'historical-one', reasonCode: 'invalid_metadata' },
        { sourceItemId: 'historical-two', reasonCode: 'request_failed' },
      ],
    });
    const channel = await createChannel('Preservation Channel');
    const videoId = uniqueVideoId();
    const upload = uploadRecord(
      channel.youtubeChannelId,
      videoId,
      'Preserved Routine',
      'Preserved source',
      'PT5M',
    );
    const { client } = clientWithUploads(channel, [upload]);

    const result = await sync(client);
    const run = runForChannel(result, channel.id);
    const rows = await query(
      'SELECT id, channel_id, status, started_at, finished_at FROM import_runs WHERE id = $1',
      [historicalRunId],
    );

    expect(run.status).toBe('completed');
    expect(rows[0]).toMatchObject({
      id: historicalRunId,
      channel_id: null,
      status: 'completed',
    });
    expect(await issuesForRun(historicalRunId)).toEqual([
      { source_item_id: 'historical-one', reason_code: 'invalid_metadata' },
      { source_item_id: 'historical-two', reason_code: 'request_failed' },
    ]);
  });
});

describe('channel deletion cascade', () => {
  it('deletes a channel run and its issues while preserving another channel and historical runs', async () => {
    const removed = await createChannel('Removed Channel');
    const kept = await createChannel('Kept Channel');
    const historicalRunId = await insertRun({
      status: 'completed',
      startedAt: new Date('2099-03-01T00:00:00Z'),
      finishedAt: new Date('2099-03-01T00:01:00Z'),
      issues: [{ sourceItemId: 'historical-survivor', reasonCode: 'invalid_metadata' }],
    });
    const removedRunId = await insertRun({
      status: 'completed',
      startedAt: new Date('2099-03-02T00:00:00Z'),
      finishedAt: new Date('2099-03-02T00:01:00Z'),
      channelId: removed.id,
      issues: [{ sourceItemId: 'removed-issue', reasonCode: 'request_failed' }],
    });
    const keptRunId = await insertRun({
      status: 'completed',
      startedAt: new Date('2099-03-03T00:00:00Z'),
      finishedAt: new Date('2099-03-03T00:01:00Z'),
      channelId: kept.id,
      issues: [{ sourceItemId: 'kept-issue', reasonCode: 'invalid_metadata' }],
    });

    await query('DELETE FROM channels WHERE id = $1', [removed.id]);

    expect(await query('SELECT id FROM import_runs WHERE id = $1', [removedRunId])).toEqual([]);
    expect(await query('SELECT id FROM import_issues WHERE run_id = $1', [removedRunId])).toEqual(
      [],
    );
    expect(
      await query('SELECT id, channel_id FROM import_runs WHERE id = $1', [keptRunId]),
    ).toEqual([{ id: keptRunId, channel_id: kept.id }]);
    expect(await issuesForRun(keptRunId)).toEqual([
      { source_item_id: 'kept-issue', reason_code: 'invalid_metadata' },
    ]);
    expect(
      await query('SELECT id, channel_id FROM import_runs WHERE id = $1', [historicalRunId]),
    ).toEqual([{ id: historicalRunId, channel_id: null }]);
    expect(await issuesForRun(historicalRunId)).toEqual([
      { source_item_id: 'historical-survivor', reason_code: 'invalid_metadata' },
    ]);
  });
});

describe('import run listing attribution', () => {
  it('joins the channel display name and reports null for a sync-wide run', async () => {
    const token = uniqueToken();
    const channel = await createChannel(`Listing Channel ${token}`);
    const channelRunId = await insertRun({
      status: 'completed',
      startedAt: new Date('2099-04-02T00:00:00Z'),
      finishedAt: new Date('2099-04-02T00:01:00Z'),
      channelId: channel.id,
      issues: [{ sourceItemId: `listing-${token}`, reasonCode: 'invalid_metadata' }],
    });
    const syncWideRunId = await insertRun({
      status: 'skipped',
      startedAt: new Date('2099-04-01T00:00:00Z'),
      finishedAt: new Date('2099-04-01T00:01:00Z'),
    });

    const runs = await listImportRuns(TEST_DATABASE_URL);
    const channelRun = runs.find((run) => run.id === channelRunId);
    const syncWideRun = runs.find((run) => run.id === syncWideRunId);

    expect(channelRun).toMatchObject({
      status: 'completed',
      channelName: `Listing Channel ${token}`,
    });
    expect(channelRun?.issues).toEqual([
      { sourceItemId: `listing-${token}`, reasonCode: 'invalid_metadata' },
    ]);
    expect(syncWideRun).toMatchObject({ status: 'skipped', channelName: null });
  });
});
