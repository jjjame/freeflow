import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { CHANNEL_ID, UNAVAILABLE_ROUTINE_ID } from '../../src/lib/catalog-fixture';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const e2eAdminPassword = 'freeflow-source-check-e2e-password';
const appOrigin = 'http://127.0.0.1:4173';
const withdrawVideoId = 'e2e-source-check-withdraw';
const restoreVideoId = 'e2e-source-check-restore';
const failureVideoId = 'e2e-source-check-fail';
const unauthorisedVideoId = 'e2e-source-check-unauthorised';
const disabledAdminVideoId = 'e2e-source-check-disabled-admin';
const createdRoutineIds = new Set<string>();
const createdUserIds = new Set<string>();

interface FreshRoutine {
  id: string;
  videoId: string;
  title: string;
}

interface Submission {
  url: string;
  fields: Record<string, string>;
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

function uniqueToken(): string {
  return randomUUID().replaceAll('-', '').slice(0, 12);
}

async function insertRoutine(
  videoId: string,
  status: 'draft' | 'published' | 'unpublished',
  sourceStatus: 'available' | 'unavailable',
): Promise<FreshRoutine> {
  const id = randomUUID();
  const title = `Source Check Browser ${uniqueToken()}`;
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification
     ) VALUES ($1, $2, $3, $4, $5, $6, 600, $7, $8, 'clear')`,
    [
      id,
      videoId,
      CHANNEL_ID,
      title,
      `${title} Source`,
      `${title} source description`,
      status,
      sourceStatus,
    ],
  );
  createdRoutineIds.add(id);
  return { id, videoId, title };
}

async function readRoutineState(
  routineId: string,
): Promise<{ status: string; source_status: string; version: number; title: string } | undefined> {
  const rows = await queryRows(
    'SELECT status, source_status, version, title FROM routines WHERE id = $1',
    [routineId],
  );
  return rows[0] as
    | { status: string; source_status: string; version: number; title: string }
    | undefined;
}

async function routineAuditActions(routineId: string): Promise<string[]> {
  const rows = await queryRows(
    `SELECT action FROM audit_events
      WHERE metadata->>'routineId' = $1
      ORDER BY created_at ASC, ctid ASC`,
    [routineId],
  );
  return rows.map((row) => String(row.action));
}

async function signInAs(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/admin/login');
  await page.getByLabel(/^email/i).fill(email);
  await page.getByLabel(/^password/i).fill(password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
}

async function signIn(page: Page): Promise<void> {
  await signInAs(page, seededAdmin.email, seededAdmin.password);
}

function sourceCheckForm(page: Page): Locator {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Run source check', exact: true }) });
}

function sourceCheckButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Run source check', exact: true });
}

async function submitSourceCheck(page: Page, routineId: string): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/admin/routines/${routineId}`,
  );
  await sourceCheckButton(page).click();
  return (await responsePromise).status();
}

async function submissionFor(page: Page, form: Locator, button: Locator): Promise<Submission> {
  const action =
    (await button.getAttribute('formaction')) ?? (await form.getAttribute('action')) ?? '';
  const fields = await form.evaluate((element) => {
    const data = new FormData(element as HTMLFormElement);
    const values: Record<string, string> = {};
    for (const [key, value] of data.entries()) {
      if (typeof value === 'string') {
        values[key] = value;
      }
    }
    return values;
  });
  return { url: new URL(action, page.url()).toString(), fields };
}

test.beforeEach(async ({ browserName }) => {
  test.skip(
    browserName !== 'chromium',
    'fixture source checks share one database across projects',
  );
});

test.afterEach(async () => {
  const routineIds = [...createdRoutineIds];
  createdRoutineIds.clear();
  const userIds = [...createdUserIds];
  createdUserIds.clear();
  if (routineIds.length > 0) {
    await queryRows('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await queryRows("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
      routineIds,
    ]);
    await queryRows('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  }
  if (userIds.length > 0) {
    await queryRows('DELETE FROM sessions WHERE user_id = ANY($1::text[])', [userIds]);
    await queryRows('DELETE FROM accounts WHERE user_id = ANY($1::text[])', [userIds]);
    await queryRows('DELETE FROM audit_events WHERE actor_user_id = ANY($1::text[])', [userIds]);
    await queryRows('DELETE FROM admin_profiles WHERE user_id = ANY($1::text[])', [userIds]);
    await queryRows('DELETE FROM users WHERE id = ANY($1::text[])', [userIds]);
  }
});

test('shows the current source availability on the review page', async ({ page }) => {
  await signIn(page);
  const response = await page.goto(`/admin/routines/${UNAVAILABLE_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  const main = page.getByRole('main');
  await expect(main).toContainText(/source availability/i);
  await expect(main).toContainText(/\bunavailable\b/i);
});

test('withdraws a routine source through the admin check action', async ({ page }) => {
  const routine = await insertRoutine(withdrawVideoId, 'draft', 'available');
  await signIn(page);
  await page.goto(`/admin/routines/${routine.id}`);
  await expect(page.getByRole('main')).toContainText(/source availability/i);
  await expect(page.getByRole('main')).toContainText(/\bavailable\b/i);
  await expect(sourceCheckButton(page)).toBeVisible();

  const status = await submitSourceCheck(page, routine.id);
  expect(status).toBeLessThan(400);

  await page.goto(`/admin/routines/${routine.id}`);
  await expect(page.getByRole('main')).toContainText(/source availability/i);
  await expect(page.getByRole('main')).toContainText(/\bunavailable\b/i);
  expect(await readRoutineState(routine.id)).toMatchObject({
    status: 'draft',
    source_status: 'unavailable',
    version: 1,
    title: routine.title,
  });
  expect(await routineAuditActions(routine.id)).toContain('routine.source.checked');
  const publicPage = await page.goto(`/routines/${routine.id}`);
  expect(publicPage?.status()).toBe(404);
});

test('restores a routine source through the admin check action without publication review', async ({
  page,
}) => {
  const routine = await insertRoutine(restoreVideoId, 'draft', 'unavailable');
  await signIn(page);
  await page.goto(`/admin/routines/${routine.id}`);
  await expect(page.getByRole('main')).toContainText(/source availability/i);
  await expect(page.getByRole('main')).toContainText(/\bunavailable\b/i);
  await expect(sourceCheckButton(page)).toBeVisible();

  const status = await submitSourceCheck(page, routine.id);
  expect(status).toBeLessThan(400);

  await page.goto(`/admin/routines/${routine.id}`);
  await expect(page.getByRole('main')).toContainText(/source availability/i);
  await expect(page.getByRole('main')).toContainText(/\bavailable\b/i);
  expect(await readRoutineState(routine.id)).toMatchObject({
    status: 'draft',
    source_status: 'available',
    version: 1,
    title: routine.title,
  });
  const actions = await routineAuditActions(routine.id);
  expect(actions).toContain('routine.source.checked');
  expect(actions).not.toContain('routine.published');
});

test('reports a safe failure and leaves the source status unchanged', async ({ page }) => {
  const routine = await insertRoutine(failureVideoId, 'draft', 'available');
  await signIn(page);
  await page.goto(`/admin/routines/${routine.id}`);
  await expect(sourceCheckButton(page)).toBeVisible();

  const status = await submitSourceCheck(page, routine.id);
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
  const alert = page.getByRole('alert').first();
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(/source check/i);
  await expect(alert).toContainText(/failed|unchanged|not changed|could not/i);
  expect(await readRoutineState(routine.id)).toMatchObject({
    status: 'draft',
    source_status: 'available',
    version: 1,
  });
});

test('redirects an unauthenticated source check to login without mutation', async ({
  page,
  request,
}) => {
  const routine = await insertRoutine(unauthorisedVideoId, 'draft', 'available');
  await signIn(page);
  await page.goto(`/admin/routines/${routine.id}`);
  await expect(sourceCheckForm(page)).toBeVisible();
  const submission = await submissionFor(
    page,
    sourceCheckForm(page),
    sourceCheckButton(page),
  );

  const response = await request.post(submission.url, {
    form: submission.fields,
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await readRoutineState(routine.id)).toMatchObject({
    status: 'draft',
    source_status: 'available',
    version: 1,
  });
  expect(await routineAuditActions(routine.id)).toEqual([]);
});

test('redirects a disabled admin source check to login without mutation', async ({ page }) => {
  const routine = await insertRoutine(disabledAdminVideoId, 'draft', 'available');
  const email = `source-check-disabled-${uniqueToken()}@freeflow.test`;
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email,
    password: e2eAdminPassword,
  });
  createdUserIds.add(account.id);
  await signInAs(page, email, e2eAdminPassword);
  await page.goto(`/admin/routines/${routine.id}`);
  await expect(sourceCheckForm(page)).toBeVisible();
  const submission = await submissionFor(
    page,
    sourceCheckForm(page),
    sourceCheckButton(page),
  );
  await setAdminDisabled(TEST_DATABASE_URL, email, true);

  const response = await page.request.post(submission.url, {
    form: submission.fields,
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await readRoutineState(routine.id)).toMatchObject({
    status: 'draft',
    source_status: 'available',
    version: 1,
  });
  expect(await routineAuditActions(routine.id)).toEqual([]);
});

test('shows source availability counts on the imports page', async ({ page }) => {
  await signIn(page);
  const response = await page.goto('/admin/imports');
  expect(response?.status()).toBe(200);
  const region = page.getByRole('region', { name: /source availability/i });
  await expect(region).toBeVisible();
  const text = await region.innerText();
  expect(text).toMatch(/available\s*[:\-]?\s*\d+/i);
  expect(text).toMatch(/unavailable\s*[:\-]?\s*\d+/i);
});
