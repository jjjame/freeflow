import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const appOrigin = 'http://127.0.0.1:4173';

interface CleanupState {
  channelIds: Set<string>;
  youtubeChannelIds: Set<string>;
  routineIds: Set<string>;
  runIds: Set<string>;
}

interface ChannelFixture {
  id: string;
  youtubeChannelId: string;
  displayName: string;
}

interface RoutineFixture {
  id: string;
  videoId: string;
  title: string;
}

const cleanupStates = new Map<string, CleanupState>();

function cleanupState(): CleanupState {
  const testId = test.info().testId;
  let state = cleanupStates.get(testId);
  if (!state) {
    state = {
      channelIds: new Set<string>(),
      youtubeChannelIds: new Set<string>(),
      routineIds: new Set<string>(),
      runIds: new Set<string>(),
    };
    cleanupStates.set(testId, state);
  }
  return state;
}

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

function uniqueYoutubeChannelId(): string {
  return `UC${randomUUID().replaceAll('-', '').slice(0, 22)}`;
}

function uniqueVideoId(): string {
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

async function queryRows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const result = await pool.query(text, values);
    return result.rows as Record<string, unknown>[];
  } finally {
    await pool.end();
  }
}

async function countRows(text: string, values: unknown[] = []): Promise<number> {
  const rows = await queryRows(text, values);
  return Number(rows[0]?.count);
}

async function insertChannelFixture(): Promise<ChannelFixture> {
  const state = cleanupState();
  const youtubeChannelId = uniqueYoutubeChannelId();
  const displayName = `Delete Channel ${uniqueToken()}`;
  const rows = await queryRows(
    `INSERT INTO channels (youtube_channel_id, display_name)
     VALUES ($1, $2)
     RETURNING id`,
    [youtubeChannelId, displayName],
  );
  const id = String(rows[0]?.id);
  state.channelIds.add(id);
  state.youtubeChannelIds.add(youtubeChannelId);
  return { id, youtubeChannelId, displayName };
}

async function insertRoutineFixture(
  channelId: string,
  status: 'draft' | 'published' | 'unpublished' = 'published',
): Promise<RoutineFixture> {
  const state = cleanupState();
  const videoId = uniqueVideoId();
  const title = `Deleted Routine ${uniqueToken()}`;
  const rows = await queryRows(
    `INSERT INTO routines (
       youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification, general_daily, version
     ) VALUES ($1, $2, $3, $3, '', 600, $4, 'available', 'clear', true, 1)
     RETURNING id`,
    [videoId, channelId, title, status],
  );
  const id = String(rows[0]?.id);
  state.routineIds.add(id);
  return { id, videoId, title };
}

async function attachRoutineTag(routineId: string): Promise<void> {
  const rows = await queryRows(
    "SELECT id FROM tags WHERE kind::text = 'body_focus' AND slug = 'core'",
  );
  const tagId = rows[0]?.id;
  if (!tagId) {
    throw new Error('The seeded Core body-focus tag is required');
  }
  await queryRows('INSERT INTO routine_tags (routine_id, tag_id) VALUES ($1, $2)', [
    routineId,
    String(tagId),
  ]);
}

async function insertImportRun(channelId: string | null): Promise<string> {
  const state = cleanupState();
  const rows = await queryRows(
    `INSERT INTO import_runs (status, channel_id) VALUES ('completed', $1) RETURNING id`,
    [channelId],
  );
  const id = String(rows[0]?.id);
  state.runIds.add(id);
  return id;
}

async function insertImportIssue(runId: string, sourceItemId: string): Promise<void> {
  await queryRows(
    `INSERT INTO import_issues (run_id, source_item_id, reason_code)
     VALUES ($1, $2, 'request_failed')`,
    [runId, sourceItemId],
  );
}

async function insertChannelAudit(channelId: string, action = 'channel.updated'): Promise<void> {
  await queryRows(
    `INSERT INTO audit_events (action, entity, metadata)
     VALUES ($1, 'channel', $2::jsonb)`,
    [action, JSON.stringify({ channelId })],
  );
}

async function channelCount(channelId: string): Promise<number> {
  return countRows('SELECT count(*)::int AS count FROM channels WHERE id = $1', [channelId]);
}

async function routineCountForChannel(channelId: string): Promise<number> {
  return countRows('SELECT count(*)::int AS count FROM routines WHERE channel_id = $1', [
    channelId,
  ]);
}

async function routineTagCountForChannel(channelId: string): Promise<number> {
  return countRows(
    `SELECT count(*)::int AS count
       FROM routine_tags
      WHERE routine_id IN (SELECT id FROM routines WHERE channel_id = $1)`,
    [channelId],
  );
}

async function channelAuditCount(channelId: string): Promise<number> {
  return countRows(
    "SELECT count(*)::int AS count FROM audit_events WHERE entity = 'channel' AND metadata->>'channelId' = $1",
    [channelId],
  );
}

async function importRunCountForChannel(channelId: string): Promise<number> {
  return countRows('SELECT count(*)::int AS count FROM import_runs WHERE channel_id = $1', [
    channelId,
  ]);
}

async function importIssueCountForChannel(channelId: string): Promise<number> {
  return countRows(
    `SELECT count(*)::int AS count
       FROM import_issues
      WHERE run_id IN (SELECT id FROM import_runs WHERE channel_id = $1)`,
    [channelId],
  );
}

async function deletionEventsFor(youtubeChannelId: string): Promise<Record<string, unknown>[]> {
  return queryRows(
    `SELECT id, action, entity, actor_user_id, metadata, created_at
       FROM audit_events
      WHERE action = 'channel.deleted' AND metadata->>'youtubeChannelId' = $1`,
    [youtubeChannelId],
  );
}

async function snapshotForChannel(channelId: string): Promise<Record<string, number>> {
  const [channel, routines, routineTags, channelAudit, importRuns, importIssues] =
    await Promise.all([
      channelCount(channelId),
      routineCountForChannel(channelId),
      routineTagCountForChannel(channelId),
      channelAuditCount(channelId),
      importRunCountForChannel(channelId),
      importIssueCountForChannel(channelId),
    ]);
  return { channel, routines, routineTags, channelAudit, importRuns, importIssues };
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

async function openChannels(page: Page): Promise<void> {
  await signIn(page);
  const response = await page.goto('/admin/channels');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Channel allowlist', exact: true })).toBeVisible();
}

function channelItem(page: Page, displayName: string): Locator {
  return page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: displayName, exact: true }) });
}

function deleteAction(page: Page, displayName: string): Locator {
  return channelItem(page, displayName).getByRole('button', {
    name: 'Delete channel',
    exact: true,
  });
}

function confirmationForm(page: Page): Locator {
  return page.locator('form[action="?/delete"]');
}

function confirmButton(page: Page): Locator {
  return confirmationForm(page).getByRole('button', { name: /delete/i });
}

function cancelControl(page: Page): Locator {
  return page
    .getByRole('button', { name: /cancel|dismiss|go back/i })
    .or(page.getByRole('link', { name: /cancel|dismiss|go back/i }))
    .first();
}

async function submitAndWait(page: Page, button: Locator): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await button.click();
  const response = await responsePromise;
  return response.status();
}

async function requestDelete(page: Page, channel: ChannelFixture): Promise<void> {
  const action = deleteAction(page, channel.displayName);
  await expect(action).toBeVisible();
  const status = await submitAndWait(page, action);
  expect(status).toBeLessThan(400);
  await expect(confirmationForm(page)).toBeVisible();
}

async function deleteThroughUi(page: Page, channel: ChannelFixture): Promise<void> {
  await requestDelete(page, channel);
  const status = await submitAndWait(page, confirmButton(page));
  expect(status).toBeLessThan(400);
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 500): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
}

async function expectVisibleFocus(target: Locator): Promise<void> {
  const styles = await target.evaluate((element) => {
    const computed = getComputedStyle(element);
    return {
      outlineStyle: computed.outlineStyle,
      outlineWidth: computed.outlineWidth,
      boxShadow: computed.boxShadow,
    };
  });
  const visibleOutline = styles.outlineStyle !== 'none' && styles.outlineWidth !== '0px';
  expect(visibleOutline || styles.boxShadow !== 'none').toBe(true);
}

test.afterEach(async () => {
  const state = cleanupStates.get(test.info().testId);
  if (!state) {
    return;
  }
  cleanupStates.delete(test.info().testId);
  const channelIds = [...state.channelIds];
  const routineIds = [...state.routineIds];
  const runIds = [...state.runIds];
  const youtubeChannelIds = [...state.youtubeChannelIds];
  await queryRows('DELETE FROM routine_tag_proposals WHERE routine_id = ANY($1::uuid[])', [
    routineIds,
  ]);
  await queryRows('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
  await queryRows(
    'DELETE FROM routines WHERE id = ANY($1::uuid[]) OR channel_id = ANY($2::uuid[])',
    [routineIds, channelIds],
  );
  await queryRows(
    `DELETE FROM audit_events
      WHERE metadata->>'channelId' = ANY($1::text[])
         OR metadata->>'routineId' = ANY($2::text[])
         OR metadata->>'youtubeChannelId' = ANY($3::text[])`,
    [channelIds, routineIds, youtubeChannelIds],
  );
  await queryRows('DELETE FROM import_issues WHERE run_id = ANY($1::uuid[])', [runIds]);
  await queryRows(
    'DELETE FROM import_runs WHERE id = ANY($1::uuid[]) OR channel_id = ANY($2::uuid[])',
    [runIds, channelIds],
  );
  await queryRows('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
});

test('shows a delete channel control separate from the status toggle', async ({ page }) => {
  const channel = await insertChannelFixture();
  await openChannels(page);

  const item = channelItem(page, channel.displayName);
  await expect(item).toBeVisible();
  const action = deleteAction(page, channel.displayName);
  await expect(action).toBeVisible();
  await expect(
    item.getByRole('button', { name: /disable channel|enable channel/i }).first(),
  ).toBeVisible();
  const form = item.locator('form[action="?/delete"]');
  await expect(form).toHaveAttribute('method', 'post');
  await expect(form).toHaveAttribute('action', '?/delete');
  await expect(item.getByRole('link', { name: /delete/i })).toHaveCount(0);
});

test('requesting deletion names the channel and warns in text without changing any row', async ({
  page,
}) => {
  const channel = await insertChannelFixture();
  const routine = await insertRoutineFixture(channel.id);
  await attachRoutineTag(routine.id);
  const runId = await insertImportRun(channel.id);
  await insertImportIssue(runId, `snapshot-${uniqueToken()}`);
  await insertChannelAudit(channel.id);
  await openChannels(page);
  const before = await snapshotForChannel(channel.id);

  await requestDelete(page, channel);

  const form = confirmationForm(page);
  const text = (await form.innerText()).toLowerCase();
  expect(text).toContain(channel.displayName.toLowerCase());
  expect(text).toMatch(/routines/);
  expect(text).toMatch(/published/);
  expect(text).toMatch(/audit/);
  expect(text).toMatch(/import/);
  expect(text).toMatch(/permanent/);
  await expect(form).toHaveAttribute('method', 'post');
  await expect(form).toHaveAttribute('action', '?/delete');
  expect(await snapshotForChannel(channel.id)).toEqual(before);

  await cancelControl(page).click();
  await expect(
    page.getByRole('button', { name: 'Delete channel permanently', exact: true }),
  ).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/channels$/);
  expect(await snapshotForChannel(channel.id)).toEqual(before);
});

test('confirms hard deletion of the channel routines audit and import history', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const channel = await insertChannelFixture();
  const routine = await insertRoutineFixture(channel.id);
  await attachRoutineTag(routine.id);
  const runId = await insertImportRun(channel.id);
  await insertImportIssue(runId, `confirm-${uniqueToken()}`);
  await insertChannelAudit(channel.id);
  await openChannels(page);

  await deleteThroughUi(page, channel);

  await expect(page.getByRole('heading', { name: channel.displayName, exact: true })).toHaveCount(
    0,
  );
  expect(await channelCount(channel.id)).toBe(0);
  expect(await routineCountForChannel(channel.id)).toBe(0);
  expect(await routineTagCountForChannel(channel.id)).toBe(0);
  expect(await channelAuditCount(channel.id)).toBe(0);
  expect(await importRunCountForChannel(channel.id)).toBe(0);
  expect(await importIssueCountForChannel(channel.id)).toBe(0);
  const events = await deletionEventsFor(channel.youtubeChannelId);
  expect(events).toHaveLength(1);
  expect(events[0]?.metadata).toMatchObject({
    youtubeChannelId: channel.youtubeChannelId,
    displayName: channel.displayName,
    deletedRoutineCount: 1,
  });
  expect(events[0]?.metadata).not.toHaveProperty('channelId');
});

test('reports an absent channel on a repeated delete without a second event', async ({ page }) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id);
  await openChannels(page);
  await deleteThroughUi(page, channel);

  const response = await page.request.post('/admin/channels?/delete', {
    form: { channelId: channel.id },
    headers: { accept: 'text/html', origin: appOrigin },
  });

  expect(response.status()).toBeLessThan(500);
  expect(await response.text()).toMatch(
    /absent|already deleted|no longer exists|does not exist|could not be found/i,
  );
  expect(await channelCount(channel.id)).toBe(0);
  expect(await deletionEventsFor(channel.youtubeChannelId)).toHaveLength(1);
});

test('redirects an unauthenticated delete post to login without deleting', async ({
  page,
  request,
}) => {
  const channel = await insertChannelFixture();
  const protectedChannel = await insertChannelFixture();
  await openChannels(page);

  const sameOrigin = await page.request.post('/admin/channels?/delete', {
    form: { channelId: channel.id },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });
  expect(sameOrigin.status()).toBe(303);
  expect(await channelCount(channel.id)).toBe(0);

  const response = await request.post('/admin/channels?/delete', {
    form: { channelId: protectedChannel.id },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await channelCount(protectedChannel.id)).toBe(1);
  expect(await deletionEventsFor(protectedChannel.youtubeChannelId)).toEqual([]);
});

test('rejects a foreign-origin delete post with 403 and changes nothing', async ({ page }) => {
  const channel = await insertChannelFixture();
  const protectedChannel = await insertChannelFixture();
  await openChannels(page);

  const sameOrigin = await page.request.post('/admin/channels?/delete', {
    form: { channelId: channel.id },
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });
  expect(sameOrigin.status()).toBe(303);
  expect(await channelCount(channel.id)).toBe(0);

  const response = await page.request.post('/admin/channels?/delete', {
    form: { channelId: protectedChannel.id },
    headers: { accept: 'text/html', origin: 'https://evil.example' },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(403);
  expect(await channelCount(protectedChannel.id)).toBe(1);
  expect(await deletionEventsFor(protectedChannel.youtubeChannelId)).toEqual([]);
});

test('serves the generic not-found page for a deleted routine without metadata or redirect', async ({
  page,
}) => {
  const channel = await insertChannelFixture();
  const routine = await insertRoutineFixture(channel.id);
  await openChannels(page);
  await deleteThroughUi(page, channel);

  const response = await page.goto(`/routines/${routine.id}`);

  expect(response?.status()).toBe(404);
  expect(response?.request().redirectedFrom()).toBeNull();
  expect(await page.locator('body').innerText()).not.toContain(routine.title);
  expect(await page.locator('body').innerText()).not.toContain(channel.displayName);
  expect(await page.locator(`meta[name="description"]`).count()).toBe(0);
});

test('excludes the deleted channel from search discovery and daily selection', async ({ page }) => {
  const channel = await insertChannelFixture();
  const routine = await insertRoutineFixture(channel.id);
  const token = routine.title.split(' ').at(-1) ?? routine.title;
  await openChannels(page);
  await deleteThroughUi(page, channel);

  const search = await page.goto(`/?q=${encodeURIComponent(token)}`);
  expect(search?.status()).toBe(200);
  await expect(page.locator(`a[href="/routines/${routine.id}"]`)).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toContain(routine.title);

  const filtered = await page.goto(`/?channel=${channel.id}`);
  expect(filtered?.status()).toBe(200);
  expect(await page.locator('body').innerText()).not.toContain(routine.title);
  await expect(page.locator(`option[value="${channel.id}"]`)).toHaveCount(0);
  await expect(page.locator(`input[name="channel"][value="${channel.id}"]`)).toHaveCount(0);

  const daily = await page.request.get(`/api/daily?date=2026-12-10&channel=${channel.id}`);
  expect(daily.status()).toBe(200);
  expect(await daily.json()).toMatchObject({ status: 'no_match', routine: null, candidates: [] });
});

test('offers no undo or restore control after deletion', async ({ page }) => {
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id);
  await openChannels(page);
  await deleteThroughUi(page, channel);

  await expect(page.getByRole('button', { name: /undo|restore|recover|reinstate/i })).toHaveCount(
    0,
  );
  await expect(page.getByRole('link', { name: /undo|restore|recover|reinstate/i })).toHaveCount(0);
});

test('operates deletion from the keyboard with visible focus', async ({ page }) => {
  const channel = await insertChannelFixture();
  await openChannels(page);

  const action = deleteAction(page, channel.displayName);
  await expect(action).toBeVisible();
  await tabUntilFocused(page, action);
  await expect(action).toBeFocused();
  await expectVisibleFocus(action);
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/admin/channels',
  );
  await page.keyboard.press('Enter');
  expect((await responsePromise).status()).toBeLessThan(400);
  await expect(confirmationForm(page)).toBeVisible();
  const confirm = confirmButton(page);
  await expect(confirm).toHaveAccessibleName(/delete/i);
  await tabUntilFocused(page, confirm);
  await expect(confirm).toBeFocused();
  await expectVisibleFocus(confirm);
});

test('keeps deletion usable at a narrow touch viewport with no axe violations', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 667 });
  const channel = await insertChannelFixture();
  await openChannels(page);

  const initial = await new AxeBuilder({ page }).analyze();
  expect(initial.violations).toEqual([]);
  const action = deleteAction(page, channel.displayName);
  await expect(action).toBeVisible();
  const actionBox = await action.boundingBox();
  expect(actionBox).not.toBeNull();
  expect(actionBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(actionBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  await requestDelete(page, channel);

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  const confirmBox = await confirmButton(page).boundingBox();
  expect(confirmBox).not.toBeNull();
  expect(confirmBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(confirmBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  const cancelBox = await cancelControl(page).boundingBox();
  expect(cancelBox).not.toBeNull();
  expect(cancelBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(cancelBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  const overflowsHorizontally = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowsHorizontally).toBe(false);
});

test('does not expose the deletion audit event through any editable admin control', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const channel = await insertChannelFixture();
  await insertRoutineFixture(channel.id);
  await openChannels(page);
  await deleteThroughUi(page, channel);
  const events = await deletionEventsFor(channel.youtubeChannelId);
  expect(events).toHaveLength(1);
  const eventId = String(events[0]?.id);

  for (const path of [
    '/admin',
    '/admin/channels',
    '/admin/routines',
    '/admin/imports',
    '/admin/taxonomy',
    '/admin/retention',
  ]) {
    const response = await page.goto(path);
    expect(response?.status()).toBeLessThan(500);
    const offenders = await page.evaluate((targetEventId) => {
      const found: string[] = [];
      for (const form of document.querySelectorAll('form')) {
        const action = form.getAttribute('action') ?? '';
        if (/audit/i.test(action)) {
          found.push(action);
        }
        for (const control of form.querySelectorAll('input, textarea, select')) {
          const value = (control as HTMLInputElement | HTMLTextAreaElement).value ?? '';
          if (value.includes(targetEventId)) {
            found.push(value);
          }
        }
      }
      for (const element of document.querySelectorAll('[contenteditable="true"]')) {
        if ((element.textContent ?? '').includes(targetEventId)) {
          found.push(element.textContent ?? '');
        }
      }
      return found;
    }, eventId);
    expect(offenders).toEqual([]);
    await expect(
      page.getByRole('button', { name: /edit.*audit|audit.*edit|delete.*audit/i }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: /edit.*audit|audit.*edit|delete.*audit/i }),
    ).toHaveCount(0);
  }
});
