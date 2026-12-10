import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import pg from 'pg';
import { CHANNEL_ID } from '../../src/lib/catalog-fixture';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const appOrigin = 'http://127.0.0.1:4173';
const e2eAdminPassword = 'freeflow-backfill-e2e-password';

const createdRoutineIds = new WeakMap<TestInfo, string[]>();
const createdActorIds = new WeakMap<TestInfo, string[]>();

interface BackfillState {
  routine: Record<string, unknown> | undefined;
  tags: unknown[];
  proposals: unknown[];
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

function uniqueVideoId(): string {
  return `b${randomUUID().replaceAll('-', '').slice(0, 11)}`;
}

function matchingSourceTitle(): string {
  return `Core Mobility Beginner Block ${uniqueToken()}`;
}

function trackRoutine(testInfo: TestInfo, routineId: string): void {
  const routineIds = createdRoutineIds.get(testInfo) ?? [];
  routineIds.push(routineId);
  createdRoutineIds.set(testInfo, routineIds);
}

function trackActor(testInfo: TestInfo, actorId: string): void {
  const actorIds = createdActorIds.get(testInfo) ?? [];
  actorIds.push(actorId);
  createdActorIds.set(testInfo, actorIds);
}

async function createTestAdmin(testInfo: TestInfo, email: string): Promise<string> {
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email,
    password: e2eAdminPassword,
  });
  trackActor(testInfo, account.id);
  return account.id;
}

async function insertRoutine(testInfo: TestInfo, status: 'draft' | 'published'): Promise<string> {
  const id = randomUUID();
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification, general_daily
     ) VALUES ($1, $2, $3, $4, $5, $6, 600, $7, 'available', 'clear', false)`,
    [
      id,
      uniqueVideoId(),
      CHANNEL_ID,
      `Backfill journey routine ${uniqueToken()}`,
      matchingSourceTitle(),
      'A steady practice description',
      status,
    ],
  );
  trackRoutine(testInfo, id);
  return id;
}

async function backfillState(routineId: string): Promise<BackfillState> {
  const routines = await queryRows(
    'SELECT version, status, source_status, general_daily FROM routines WHERE id = $1',
    [routineId],
  );
  const tags = await queryRows(
    'SELECT tag_id FROM routine_tags WHERE routine_id = $1 ORDER BY tag_id',
    [routineId],
  );
  const proposals = await queryRows(
    `SELECT tag_id, origin, status
       FROM routine_tag_proposals
      WHERE routine_id = $1
      ORDER BY tag_id`,
    [routineId],
  );
  return { routine: routines[0], tags: tags.map((row) => row.tag_id), proposals };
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

async function openImports(page: Page): Promise<void> {
  await signIn(page);
  const importsLink = page.getByRole('link', { name: /import/i }).first();
  await expect(importsLink).toBeVisible();
  await expect(importsLink).toHaveAttribute('href', '/admin/imports');
  await Promise.all([page.waitForURL(/\/admin\/imports$/), importsLink.click()]);
  await expect(page).toHaveURL(/\/admin\/imports$/);
}

function backfillSection(page: Page): Locator {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Tag backfill', exact: true }) });
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 240): Promise<void> {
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

test.afterEach(async (_fixtures, testInfo) => {
  const routineIds = createdRoutineIds.get(testInfo) ?? [];
  const actorIds = createdActorIds.get(testInfo) ?? [];
  createdRoutineIds.delete(testInfo);
  createdActorIds.delete(testInfo);
  if (routineIds.length > 0) {
    await queryRows("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
      routineIds,
    ]);
    await queryRows('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await queryRows('DELETE FROM routine_tag_proposals WHERE routine_id = ANY($1::uuid[])', [
      routineIds,
    ]);
    await queryRows('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  }
  if (actorIds.length > 0) {
    await queryRows('DELETE FROM audit_events WHERE actor_user_id = ANY($1::text[])', [actorIds]);
    await queryRows('DELETE FROM sessions WHERE user_id = ANY($1::text[])', [actorIds]);
    await queryRows('DELETE FROM accounts WHERE user_id = ANY($1::text[])', [actorIds]);
    await queryRows('DELETE FROM admin_profiles WHERE user_id = ANY($1::text[])', [actorIds]);
    await queryRows('DELETE FROM users WHERE id = ANY($1::text[])', [actorIds]);
  }
});

test('redirects an unauthenticated backfill post to login without mutation', async ({
  request,
}, testInfo) => {
  const draftRoutineId = await insertRoutine(testInfo, 'draft');
  const publishedRoutineId = await insertRoutine(testInfo, 'published');
  const draftBefore = await backfillState(draftRoutineId);
  const publishedBefore = await backfillState(publishedRoutineId);

  const response = await request.post('/admin/imports?/backfill', {
    form: {},
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await backfillState(draftRoutineId)).toEqual(draftBefore);
  expect(await backfillState(publishedRoutineId)).toEqual(publishedBefore);
});

test('redirects a disabled admin backfill post to login without mutation', async ({
  page,
}, testInfo) => {
  const email = `backfill-disabled-${uniqueToken()}@freeflow.test`;
  await createTestAdmin(testInfo, email);
  await signInAs(page, email, e2eAdminPassword);
  await setAdminDisabled(TEST_DATABASE_URL, email, true);
  const draftRoutineId = await insertRoutine(testInfo, 'draft');
  const publishedRoutineId = await insertRoutine(testInfo, 'published');
  const draftBefore = await backfillState(draftRoutineId);
  const publishedBefore = await backfillState(publishedRoutineId);

  const response = await page.request.post('/admin/imports?/backfill', {
    form: {},
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await backfillState(draftRoutineId)).toEqual(draftBefore);
  expect(await backfillState(publishedRoutineId)).toEqual(publishedBefore);
});

test('redirects an expired session backfill post to login without mutation', async ({
  page,
}, testInfo) => {
  const email = `backfill-expired-${uniqueToken()}@freeflow.test`;
  const actorId = await createTestAdmin(testInfo, email);
  await signInAs(page, email, e2eAdminPassword);
  await queryRows('DELETE FROM sessions WHERE user_id = $1', [actorId]);
  const draftRoutineId = await insertRoutine(testInfo, 'draft');
  const publishedRoutineId = await insertRoutine(testInfo, 'published');
  const draftBefore = await backfillState(draftRoutineId);
  const publishedBefore = await backfillState(publishedRoutineId);

  const response = await page.request.post('/admin/imports?/backfill', {
    form: {},
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await backfillState(draftRoutineId)).toEqual(draftBefore);
  expect(await backfillState(publishedRoutineId)).toEqual(publishedBefore);
});

test('rejects a cross-origin backfill post with 403 and no mutation', async ({
  page,
}, testInfo) => {
  await signIn(page);
  const draftRoutineId = await insertRoutine(testInfo, 'draft');
  const publishedRoutineId = await insertRoutine(testInfo, 'published');
  const draftBefore = await backfillState(draftRoutineId);
  const publishedBefore = await backfillState(publishedRoutineId);

  const response = await page.request.post('/admin/imports?/backfill', {
    form: {},
    headers: { accept: 'text/html', origin: 'https://evil.example' },
  });

  expect(response.status()).toBe(403);
  expect(await backfillState(draftRoutineId)).toEqual(draftBefore);
  expect(await backfillState(publishedRoutineId)).toEqual(publishedBefore);
});

test('shows the backfill control through visible navigation with accessible keyboard focus', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openImports(page);
  const section = backfillSection(page);
  await expect(section.getByRole('heading', { name: 'Tag backfill', exact: true })).toBeVisible();

  const form = section.locator('form');
  await expect(form).toHaveAttribute('method', 'post');
  expect(await form.getAttribute('action')).toBe('?/backfill');
  const labelledBy = await form.getAttribute('aria-labelledby');
  expect(labelledBy).toBeTruthy();
  for (const id of (labelledBy ?? '').split(/\s+/).filter(Boolean)) {
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  }
  await expect(form).toHaveAccessibleName('Tag backfill');

  const runButton = form.getByRole('button', { name: 'Run tag backfill', exact: true });
  await expect(runButton).toBeVisible();
  expect(await runButton.evaluate((element) => element.tagName)).toBe('BUTTON');
  await expect(runButton).toHaveAttribute('type', 'submit');

  await tabUntilFocused(page, runButton);
  await expect(runButton).toBeFocused();
  await expectVisibleFocus(runButton);

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('keeps the backfill control visible with a minimum touch target at 375px', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await openImports(page);
  const section = backfillSection(page);
  await expect(section).toBeVisible();
  const runButton = section.getByRole('button', { name: 'Run tag backfill', exact: true });
  await expect(runButton).toBeVisible();
  const box = await runButton.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
});
