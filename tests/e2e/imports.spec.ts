import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { CHANNEL_ID } from '../../src/lib/catalog-fixture';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const appOrigin = 'http://127.0.0.1:4173';
const sessionCookieName = 'better-auth.session_token';

interface SyntheticIssue {
  sourceItemId: string;
  reasonCode: string;
  createdAt?: Date;
}

interface SyntheticRun {
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  channelId?: string | null;
  issues?: SyntheticIssue[];
}

const createdRunIds: string[] = [];
const createdChannelIds: string[] = [];
const createdUserIds: string[] = [];
const createdRoutineIds: string[] = [];

test.describe.configure({ mode: 'serial' });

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

function secondsAfter(base: Date, seconds: number): Date {
  return new Date(base.getTime() + seconds * 1000);
}

async function insertChannel(displayName: string): Promise<string> {
  const id = randomUUID();
  await queryRows(
    'INSERT INTO channels (id, youtube_channel_id, display_name) VALUES ($1, $2, $3)',
    [id, `UCimports${uniqueToken()}`, displayName],
  );
  createdChannelIds.push(id);
  return id;
}

async function insertRun(run: SyntheticRun): Promise<string> {
  const id = randomUUID();
  if (run.channelId === undefined) {
    await queryRows(
      `INSERT INTO import_runs (id, status, started_at, finished_at)
       VALUES ($1, $2, $3, $4)`,
      [id, run.status, run.startedAt, run.finishedAt],
    );
  } else {
    await queryRows(
      `INSERT INTO import_runs (id, status, started_at, finished_at, channel_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, run.status, run.startedAt, run.finishedAt, run.channelId],
    );
  }
  for (const issue of run.issues ?? []) {
    await queryRows(
      `INSERT INTO import_issues (run_id, source_item_id, reason_code, created_at)
       VALUES ($1, $2, $3, $4)`,
      [id, issue.sourceItemId, issue.reasonCode, issue.createdAt ?? run.startedAt],
    );
  }
  createdRunIds.push(id);
  return id;
}

async function insertUserWithoutAdminProfile(): Promise<{ userId: string; token: string }> {
  const userId = randomUUID();
  const token = randomUUID();
  await queryRows('INSERT INTO users (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    'Imports Denied User',
    `imports-denied-${userId}@freeflow.test`,
  ]);
  await queryRows(
    "INSERT INTO sessions (id, token, user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')",
    [randomUUID(), token, userId],
  );
  createdUserIds.push(userId);
  return { userId, token };
}

async function insertBackfillCandidate(): Promise<string> {
  const id = randomUUID();
  const token = uniqueToken();
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, '', 600, 'draft', 'available', 'clear')`,
    [id, `backfill${token}`, CHANNEL_ID, `Backfill Routine ${token}`, `Core Mobility ${token}`],
  );
  createdRoutineIds.push(id);
  return id;
}

async function backfillState(
  routineId: string,
): Promise<{ tags: unknown[]; proposals: unknown[] }> {
  const tags = await queryRows('SELECT tag_id FROM routine_tags WHERE routine_id = $1', [
    routineId,
  ]);
  const proposals = await queryRows(
    'SELECT tag_id FROM routine_tag_proposals WHERE routine_id = $1',
    [routineId],
  );
  return { tags, proposals };
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 240) {
  for (let step = 0; step < maximumSteps; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
}

async function expectVisibleFocus(control: Locator): Promise<void> {
  const style = await control.evaluate((element) => {
    const computed = getComputedStyle(element);
    return {
      outlineStyle: computed.outlineStyle,
      outlineWidth: computed.outlineWidth,
      boxShadow: computed.boxShadow,
    };
  });
  const visibleOutline = style.outlineStyle !== 'none' && style.outlineWidth !== '0px';
  expect(visibleOutline || style.boxShadow !== 'none').toBe(true);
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

async function openImports(page: Page): Promise<void> {
  await signIn(page);
  const importsLink = page.getByRole('link', { name: /import/i }).first();
  await expect(importsLink).toBeVisible();
  await expect(importsLink).toHaveAttribute('href', '/admin/imports');
  await Promise.all([page.waitForURL(/\/admin\/imports$/), importsLink.click()]);
  await expect(page).toHaveURL(/\/admin\/imports$/);
}

async function expectSemanticRunsTable(page: Page) {
  const table = page.getByRole('table').first();
  await expect(table).toBeVisible();
  const caption = table.locator('caption');
  await expect(caption).toBeVisible();
  await expect(caption).not.toHaveText('');
  await expect(table.locator('thead')).toHaveCount(1);
  await expect(table.locator('tbody')).toHaveCount(1);
  const scopes = await table
    .locator('th')
    .evaluateAll((headers) => headers.map((header) => header.getAttribute('scope')));
  expect(scopes.length).toBeGreaterThan(0);
  for (const scope of scopes) {
    expect(['col', 'row']).toContain(scope);
  }
  const region = page.locator('[role="region"][aria-labelledby]').filter({ has: table });
  await expect(region).toHaveCount(1);
  await expect(region).toHaveAttribute('tabindex', '0');
  const labelledBy = await region.getAttribute('aria-labelledby');
  expect(labelledBy).toBeTruthy();
  for (const id of (labelledBy ?? '').split(/\s+/).filter(Boolean)) {
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  }
  return table;
}

test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'import run bounds share one database across projects');
  await queryRows('DELETE FROM import_runs');
});

test.afterEach(async () => {
  const runIds = createdRunIds.splice(0, createdRunIds.length);
  const routineIds = createdRoutineIds.splice(0, createdRoutineIds.length);
  const channelIds = createdChannelIds.splice(0, createdChannelIds.length);
  const userIds = createdUserIds.splice(0, createdUserIds.length);
  if (runIds.length > 0) {
    await queryRows('DELETE FROM import_issues WHERE run_id = ANY($1::uuid[])', [runIds]);
    await queryRows('DELETE FROM import_runs WHERE id = ANY($1::uuid[])', [runIds]);
  }
  if (routineIds.length > 0) {
    await queryRows("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
      routineIds,
    ]);
    await queryRows('DELETE FROM routine_tag_proposals WHERE routine_id = ANY($1::uuid[])', [
      routineIds,
    ]);
    await queryRows('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await queryRows('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  }
  if (channelIds.length > 0) {
    await queryRows('DELETE FROM channel_default_tags WHERE channel_id = ANY($1::uuid[])', [
      channelIds,
    ]);
    await queryRows('DELETE FROM channels WHERE id = ANY($1::uuid[])', [channelIds]);
  }
  if (userIds.length > 0) {
    await queryRows('DELETE FROM sessions WHERE user_id = ANY($1::text[])', [userIds]);
    await queryRows('DELETE FROM accounts WHERE user_id = ANY($1::text[])', [userIds]);
    await queryRows('DELETE FROM admin_profiles WHERE user_id = ANY($1::text[])', [userIds]);
    await queryRows('DELETE FROM users WHERE id = ANY($1::text[])', [userIds]);
  }
});

test('redirects an unauthenticated visitor from the import runs page', async ({
  page,
  request,
}) => {
  const response = await request.get('/admin/imports', { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');

  const pageResponse = await page.goto('/admin/imports');
  expect(pageResponse?.status()).toBe(200);
  await expect(page).toHaveURL(/\/admin\/login/);
});

test('shows bounded runs and issues through visible navigation with an accessible semantic table', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const completedIssue = `completed-${token}`;
  const failedIssue = `failed-${token}`;
  const maliciousIssue = `<img src=x onerror="window.__imports=1">-${token}`;
  const now = new Date();

  await insertRun({
    status: 'completed',
    startedAt: new Date('2088-12-31T23:58:00Z'),
    finishedAt: new Date('2089-01-01T00:02:00Z'),
    issues: [{ sourceItemId: completedIssue, reasonCode: 'invalid_metadata' }],
  });
  await insertRun({
    status: 'failed',
    startedAt: new Date(now.getTime() - 80_000),
    finishedAt: new Date(now.getTime() - 70_000),
    issues: [
      { sourceItemId: failedIssue, reasonCode: 'request_failed' },
      { sourceItemId: maliciousIssue, reasonCode: 'invalid_metadata' },
    ],
  });
  await insertRun({
    status: 'skipped',
    startedAt: new Date(now.getTime() - 60_000),
    finishedAt: new Date(now.getTime() - 59_000),
  });
  await insertRun({
    status: 'running',
    startedAt: new Date(now.getTime() - 50_000),
    finishedAt: null,
  });

  await openImports(page);
  const table = await expectSemanticRunsTable(page);
  const tableText = await table.innerText();

  expect(tableText).toMatch(/completed/i);
  expect(tableText).toMatch(/failed/i);
  expect(tableText).toMatch(/skipped/i);
  expect(tableText).toMatch(/running/i);
  expect(tableText).toMatch(/already\s+(?:running|active)/i);
  expect(tableText).toContain('2088');
  expect(tableText).toContain('2089');
  expect(tableText).toContain(completedIssue);
  expect(tableText).toContain(failedIssue);
  expect(tableText).toContain('request_failed');
  expect(tableText).toContain(maliciousIssue);
  await expect(table.locator('img[src="x"]')).toHaveCount(0);
  await expect(table.locator('script')).toHaveCount(0);

  const pageText = await page.locator('body').innerText();
  expect(pageText).not.toContain('YOUTUBE_API_KEY');
  expect(pageText).not.toContain('DATABASE_URL');
  expect(pageText).not.toContain('BETTER_AUTH_SECRET');
  expect(pageText).not.toContain('postgres://');

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('bounds the run list and the issues shown for one run', async ({ page }) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const base = new Date('2100-01-01T00:00:00Z');
  const runMarkers: string[] = [];

  for (let index = 0; index < 27; index += 1) {
    const marker = `run-bound-${token}-${String(index).padStart(2, '0')}`;
    runMarkers.push(marker);
    await insertRun({
      status: 'failed',
      startedAt: secondsAfter(base, index),
      finishedAt: secondsAfter(base, index + 0.5),
      issues: [{ sourceItemId: marker, reasonCode: 'request_failed' }],
    });
  }

  const boundedIssueBase = new Date('2100-02-01T00:00:00Z');
  await insertRun({
    status: 'failed',
    startedAt: boundedIssueBase,
    finishedAt: secondsAfter(boundedIssueBase, 1),
    issues: Array.from({ length: 22 }, (_, index) => ({
      sourceItemId: `issue-bound-${token}-${String(index).padStart(2, '0')}`,
      reasonCode: 'request_failed',
      createdAt: secondsAfter(boundedIssueBase, index),
    })),
  });

  await openImports(page);
  await expectSemanticRunsTable(page);
  const bodyText = (await page.locator('body').textContent()) ?? '';

  expect(bodyText).toContain(runMarkers[26]);
  expect(bodyText).not.toContain(runMarkers[0]);
  const issueMarkers = new Set(bodyText.match(new RegExp(`issue-bound-${token}-\\d+`, 'g')) ?? []);
  expect(issueMarkers.size).toBeGreaterThan(0);
  expect(issueMarkers.size).toBeLessThanOrEqual(20);
});

test('shows the channel display name and labels a null-channel run sync-wide', async ({ page }) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const displayName = `Import Attribution Channel ${token}`;
  const channelId = await insertChannel(displayName);
  const channelIssue = `channel-issue-${token}`;
  const now = new Date();

  await insertRun({
    status: 'completed',
    startedAt: new Date(now.getTime() - 30_000),
    finishedAt: new Date(now.getTime() - 20_000),
    channelId,
    issues: [{ sourceItemId: channelIssue, reasonCode: 'invalid_metadata' }],
  });
  await insertRun({
    status: 'skipped',
    startedAt: new Date(now.getTime() - 10_000),
    finishedAt: new Date(now.getTime() - 9_000),
    channelId: null,
  });

  await openImports(page);
  const table = await expectSemanticRunsTable(page);
  const channelHeader = table.locator('thead th').filter({ hasText: /^Channel$/ });

  await expect(channelHeader).toHaveCount(1);
  await expect(channelHeader).toHaveAttribute('scope', 'col');
  await expect(
    table.locator('tbody tr').filter({ hasText: channelIssue }).locator('td').filter({
      hasText: displayName,
    }),
  ).toHaveCount(1);
  await expect(
    table
      .locator('tbody tr')
      .filter({ hasText: /skipped/i })
      .locator('td')
      .filter({
        hasText: /^Sync-wide$/,
      }),
  ).toHaveCount(1);

  const region = page.locator('[role="region"][aria-labelledby]').filter({ has: table });
  await tabUntilFocused(page, region);
  await expect(region).toBeFocused();
  await expectVisibleFocus(region);
  await page.keyboard.press('PageDown');
  await expect(region).toBeFocused();

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('renders an admin-entered channel display name as escaped text', async ({ page }) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const displayName = `<img src=x onerror="window.__channel=1"> Encoded Channel ${token}`;
  const channelId = await insertChannel(displayName);
  const issueMarker = `encoded-channel-${token}`;

  await insertRun({
    status: 'failed',
    startedAt: new Date('2089-06-01T00:00:00Z'),
    finishedAt: new Date('2089-06-01T00:01:00Z'),
    channelId,
    issues: [{ sourceItemId: issueMarker, reasonCode: 'request_failed' }],
  });

  await openImports(page);
  const table = await expectSemanticRunsTable(page);
  await expect(
    table.locator('tbody tr').filter({ hasText: issueMarker }).locator('td').filter({
      hasText: displayName,
    }),
  ).toHaveCount(1);
  const pageText = await page.locator('body').innerText();
  expect(pageText).toContain(displayName);
  await expect(table.locator('img[src="x"]')).toHaveCount(0);
  await expect(table.locator('script')).toHaveCount(0);
  const executed = await page.evaluate(() => (globalThis as { __channel?: unknown }).__channel);
  expect(executed).toBeUndefined();
});

test('denies a session without an enabled admin profile from the import runs page', async ({
  page,
  context,
}) => {
  const { token } = await insertUserWithoutAdminProfile();
  await context.addCookies([{ name: sessionCookieName, value: token, url: appOrigin }]);

  const response = await page.request.get('/admin/imports', { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');

  const pageResponse = await page.goto('/admin/imports');
  expect(pageResponse?.status()).toBe(200);
  await expect(page).toHaveURL(/\/admin\/login/);
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('rejects cross-origin and non-admin backfill posts without database change', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  const routineId = await insertBackfillCandidate();
  const before = await backfillState(routineId);
  const runsBefore = Number(
    (await queryRows('SELECT count(*)::int AS count FROM import_runs'))[0]?.count,
  );

  const crossOrigin = await page.request.post('/admin/imports?/backfill', {
    form: {},
    headers: { accept: 'text/html', origin: 'https://evil.example' },
  });
  expect(crossOrigin.status()).toBe(403);

  const nonAdmin = await request.post('/admin/imports?/backfill', {
    form: {},
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });
  expect(nonAdmin.status()).toBe(303);
  expect(nonAdmin.headers()['location'] ?? '').toContain('/admin/login');

  expect(await backfillState(routineId)).toEqual(before);
  const runsAfter = Number(
    (await queryRows('SELECT count(*)::int AS count FROM import_runs'))[0]?.count,
  );
  expect(runsAfter).toBe(runsBefore);
  expect(
    await queryRows("SELECT id FROM audit_events WHERE metadata->>'routineId' = $1", [routineId]),
  ).toEqual([]);
});
