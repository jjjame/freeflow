import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { REVIEW_SEED_CHANNELS, SEEDED_CHANNELS } from '../../src/lib/catalog-fixture';
import { registerChannel } from '../../src/lib/server/channels';
import { runSync, type SyncResult } from '../../src/lib/server/import';
import type { UploadsPage, YoutubeClient } from '../../src/lib/server/youtube';
import { TEST_DATABASE_URL } from '../fixtures/database';
import {
  asUploadsPage,
  asYoutubeVideos,
  recordedPlaylistItem,
  recordedVideo,
  type RecordedUpload,
} from '../fixtures/youtube';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };

const createdChannelIds: string[] = [];
const createdRoutineIds: string[] = [];
const createdRunIds: string[] = [];

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'catalog tag journeys share one database across projects');
});

test.afterEach(async () => {
  const channelIds = createdChannelIds.splice(0, createdChannelIds.length);
  const routineIds = createdRoutineIds.splice(0, createdRoutineIds.length);
  const runIds = createdRunIds.splice(0, createdRunIds.length);
  if (runIds.length > 0) {
    await queryRows('DELETE FROM import_issues WHERE run_id = ANY($1::uuid[])', [runIds]);
    await queryRows('DELETE FROM import_runs WHERE id = ANY($1::uuid[])', [runIds]);
  }
  if (routineIds.length > 0) {
    await queryRows('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await queryRows('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  }
  if (channelIds.length > 0) {
    await queryRows("DELETE FROM audit_events WHERE metadata->>'channelId' = ANY($1::text[])", [
      channelIds,
    ]);
    await queryRows('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  }
});

async function queryRows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const result = await pool.query(text, values);
    return result.rows as Record<string, unknown>[];
  } finally {
    await pool.end();
  }
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

function uniqueChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

async function seededAdminId(): Promise<string> {
  const rows = await queryRows('SELECT id FROM users WHERE email = $1', [seededAdmin.email]);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('The seeded admin account is required');
  }
  return String(id);
}

async function taggedRoutineId(videoId: string): Promise<string> {
  const rows = await queryRows('SELECT id FROM routines WHERE youtube_video_id = $1', [videoId]);
  const id = rows[0]?.id;
  if (!id) {
    throw new Error('Expected the imported routine');
  }
  return String(id);
}

async function seededTag(kind: string, name: string): Promise<string | undefined> {
  const rows = await queryRows('SELECT id FROM tags WHERE kind = $1 AND normalized_name = $2', [
    kind,
    name.toLowerCase(),
  ]);
  return rows[0]?.id === undefined ? undefined : String(rows[0].id);
}

const seededChannelIds = [...SEEDED_CHANNELS, ...REVIEW_SEED_CHANNELS].map((channel) => channel.id);

async function disableSeededChannels(): Promise<Array<{ id: string; enabled: boolean }>> {
  const rows = await queryRows('SELECT id, enabled FROM channels WHERE id = ANY($1::uuid[])', [
    seededChannelIds,
  ]);
  const states = rows.map((row) => ({ id: String(row.id), enabled: Boolean(row.enabled) }));
  await queryRows('UPDATE channels SET enabled = false WHERE id = ANY($1::uuid[])', [
    seededChannelIds,
  ]);
  return states;
}

async function restoreChannelStates(
  states: Array<{ id: string; enabled: boolean }>,
): Promise<void> {
  for (const state of states) {
    await queryRows('UPDATE channels SET enabled = $2 WHERE id = $1', [state.id, state.enabled]);
  }
}

function uploadRecord(
  channelId: string,
  videoId: string,
  title: string,
  description: string,
  duration = 'PT10M',
): RecordedUpload {
  return {
    playlistItem: recordedPlaylistItem(channelId, videoId, title, description),
    video: recordedVideo(channelId, videoId, title, description, duration),
  };
}

function fakeClientFor(channelId: string, playlistId: string, uploads: RecordedUpload[]) {
  const pages: UploadsPage[] = [asUploadsPage(uploads)];
  const videos = asYoutubeVideos(uploads);
  const client: YoutubeClient = {
    async resolveUploadsPlaylistId(candidateChannelId) {
      return candidateChannelId === channelId ? playlistId : `UU-empty-${candidateChannelId}`;
    },
    async listUploads(candidatePlaylistId, pageToken) {
      if (candidatePlaylistId !== playlistId) {
        return { items: [], nextPageToken: null };
      }
      return (
        pages[pageToken === undefined ? 0 : Number(pageToken)] ?? {
          items: [],
          nextPageToken: null,
        }
      );
    },
    async getVideos(videoIds) {
      return videos.filter(
        (video) => video.videoId !== undefined && videoIds.includes(video.videoId),
      );
    },
  };
  return client;
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/admin/login');
  await page.getByLabel(/^email/i).fill(seededAdmin.email);
  await page.getByLabel(/^password/i).fill(seededAdmin.password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
}

function bodyFocusGroup(page: Page) {
  return page.getByRole('group', { name: 'Body focus', exact: true });
}

function nestedOptionList(page: Page, parentSlug: string, childSlug: string) {
  const parentCheckbox = page.locator(`input[name="body"][value="${parentSlug}"]`);
  const childCheckbox = page.locator(`input[name="body"][value="${childSlug}"]`);
  const parentItem = page
    .locator('fieldset li')
    .filter({ has: parentCheckbox })
    .filter({ has: childCheckbox })
    .last();
  return parentItem.locator('ul').filter({ has: childCheckbox });
}

test('first import auto-tags a draft with seeded aliases and keeps it out of the public catalog', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const channelId = uniqueChannelId();
  const videoId = uniqueVideoId();
  const coreTagId = await seededTag('body_focus', 'Core');
  const blocksTagId = await seededTag('equipment', 'Blocks');
  const beginnerTagId = await seededTag('experience_level', 'Beginner');
  const mobilityTagId = await seededTag('discipline', 'Mobility');
  expect(coreTagId, 'body_focus:Core').toBeDefined();
  expect(blocksTagId, 'equipment:Blocks').toBeDefined();
  expect(beginnerTagId, 'experience_level:Beginner').toBeDefined();
  expect(mobilityTagId, 'discipline:Mobility').toBeDefined();

  const channel = await registerChannel(TEST_DATABASE_URL, {
    youtubeChannelId: channelId,
    displayName: `First Import Channel ${token}`,
    enabled: true,
    actorUserId: await seededAdminId(),
    method: 'manual',
  });
  createdChannelIds.push(channel.id);
  const sourceTitle = `First Import Journey ${token} Core`;
  const sourceDescription = 'A beginner mobility session with 1 block';
  const upload = uploadRecord(channelId, videoId, sourceTitle, sourceDescription);
  const channelStates = await disableSeededChannels();
  let result: SyncResult;
  try {
    result = await runSync({
      databaseUrl: TEST_DATABASE_URL,
      client: fakeClientFor(channelId, `UU-${channelId}`, [upload]),
      retryDelayMs: 0,
    });
  } finally {
    await restoreChannelStates(channelStates);
  }
  const runs = (
    result as SyncResult & {
      runs?: Array<{ runId: string; channelId: string | null; status: string }>;
    }
  ).runs;
  expect(Array.isArray(runs)).toBe(true);
  for (const run of runs ?? []) {
    createdRunIds.push(run.runId);
  }
  expect(result.status).toBe('completed');
  const routineId = await taggedRoutineId(videoId);
  createdRoutineIds.push(routineId);

  const assigned = await queryRows(
    'SELECT tag_id FROM routine_tags WHERE routine_id = $1 ORDER BY tag_id',
    [routineId],
  );
  expect(assigned.map((row) => String(row.tag_id)).sort()).toEqual(
    [coreTagId, blocksTagId, beginnerTagId, mobilityTagId].sort(),
  );

  await signIn(page);
  const routinesLink = page.getByRole('link', { name: /routines/i }).first();
  await expect(routinesLink).toBeVisible();
  await Promise.all([page.waitForURL(/\/admin\/routines$/), routinesLink.click()]);
  const draftLink = page.getByRole('link', { name: sourceTitle, exact: true });
  await expect(draftLink).toBeVisible();
  await Promise.all([
    page.waitForURL(new RegExp(`/admin/routines/${routineId}$`)),
    draftLink.click(),
  ]);
  await expect(page.getByRole('main')).toContainText(/draft/i);
  await expect(page.getByRole('checkbox', { name: 'Core', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Blocks', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Beginner', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Mobility', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Strap', exact: true })).not.toBeChecked();

  const searchResponse = await page.goto(`/?q=${token}`);
  expect(searchResponse?.status()).toBe(200);
  await expect(page.locator(`a[href="/routines/${routineId}"]`)).toHaveCount(0);
  const detailResponse = await page.goto(`/routines/${routineId}`);
  expect(detailResponse?.status()).toBe(404);
});

test('the public Hips filter finds a Hip Flexors routine and shows the seeded body tree', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const channelId = randomUUID();
  const routineId = randomUUID();
  const title = `Hip Filter Journey ${token}`;
  const hipFlexorsTagId = await seededTag('body_focus', 'Hip Flexors');
  expect(hipFlexorsTagId, 'body_focus:Hip Flexors').toBeDefined();

  await queryRows(
    'INSERT INTO channels (id, youtube_channel_id, display_name) VALUES ($1, $2, $3)',
    [channelId, `UChipfilter${token}`, `Hip Filter Channel ${token}`],
  );
  createdChannelIds.push(channelId);
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $4, '', 600, 'published', 'available', 'clear')`,
    [routineId, `hipfilter${token}`, channelId, title],
  );
  createdRoutineIds.push(routineId);
  await queryRows('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
    routineId,
    hipFlexorsTagId,
  ]);

  await page.goto(`/?q=${token}&body=hips`);
  const resultLink = page.getByRole('link', { name: title, exact: true });
  await expect(resultLink).toBeVisible();
  await expect(resultLink).toHaveAttribute('href', `/routines/${routineId}`);

  const group = bodyFocusGroup(page);
  await expect(group).toBeVisible();
  await expect(group.locator('input[name="body"][value="hips"]')).toBeChecked();
  await expect(group.locator('input[name="body"][value="hip-flexors"]')).toBeVisible();
  await expect(nestedOptionList(page, 'hips', 'hip-flexors')).toHaveCount(1);

  for (const slug of ['core', 'back']) {
    const checkbox = group.locator(`input[name="body"][value="${slug}"]`);
    await expect(checkbox).toBeVisible();
    const isTopLevel = await checkbox.evaluate((element) => {
      const item = element.closest('li');
      return item !== null && item.parentElement?.closest('li') === null;
    });
    expect(isTopLevel).toBe(true);
  }

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
