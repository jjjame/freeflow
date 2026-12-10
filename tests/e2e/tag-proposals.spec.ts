import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { CHANNEL_ID } from '../../src/lib/catalog-fixture';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import type { TagKind } from '../../src/lib/taxonomy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const appOrigin = 'http://127.0.0.1:4173';
const e2eAdminPassword = 'freeflow-tag-proposal-e2e-password';
const conflictMessage = 'This routine was changed by another administrator. Reload and try again.';

const createdRoutineIds: string[] = [];
const createdTagIds: string[] = [];
const createdActorIds: string[] = [];

interface InsertRoutineInput {
  sourceTitle: string;
  sourceDescription?: string;
  status?: 'draft' | 'published' | 'unpublished';
  sourceStatus?: 'available' | 'unavailable';
  generalDaily?: boolean;
}

interface ProposalRow {
  name: string;
  origin: string;
  status: string;
  applied_at: Date | null;
  applied_by_user_id: string | null;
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
  return `v${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

function matchingSourceTitle(): string {
  return `Core Mobility Beginner Block ${uniqueToken()}`;
}

async function insertRoutine(input: InsertRoutineInput): Promise<string> {
  const id = randomUUID();
  await queryRows(
    `INSERT INTO routines (
       id, youtube_video_id, channel_id, title, source_title, source_description,
       duration_seconds, status, source_status, classification, general_daily
     ) VALUES ($1, $2, $3, $4, $5, $6, 600, $7, $8, 'clear', $9)`,
    [
      id,
      uniqueVideoId(),
      CHANNEL_ID,
      `Tag Proposal Journey ${uniqueToken()}`,
      input.sourceTitle,
      input.sourceDescription ?? 'A steady practice description',
      input.status ?? 'published',
      input.sourceStatus ?? 'available',
      input.generalDaily ?? false,
    ],
  );
  createdRoutineIds.push(id);
  return id;
}

async function insertTag(kind: TagKind, name: string, aliases: string[]): Promise<string> {
  const id = randomUUID();
  await queryRows('INSERT INTO tags (id, kind, name, slug) VALUES ($1, $2, $3, $4)', [
    id,
    kind,
    name,
    `tag-proposal-${id}`,
  ]);
  for (const alias of aliases) {
    await queryRows('INSERT INTO tag_aliases (tag_id, alias) VALUES ($1, $2)', [id, alias]);
  }
  createdTagIds.push(id);
  return id;
}

async function routineState(routineId: string): Promise<Record<string, unknown> | undefined> {
  const rows = await queryRows(
    'SELECT status, version, source_status, general_daily FROM routines WHERE id = $1',
    [routineId],
  );
  return rows[0];
}

async function routineTagNames(routineId: string): Promise<string[]> {
  const rows = await queryRows(
    `SELECT t.name
       FROM routine_tags rt
       JOIN tags t ON t.id = rt.tag_id
      WHERE rt.routine_id = $1
      ORDER BY t.name`,
    [routineId],
  );
  return rows.map((row) => String(row.name));
}

async function proposalRows(routineId: string): Promise<ProposalRow[]> {
  const rows = await queryRows(
    `SELECT t.name, p.origin, p.status, p.applied_at, p.applied_by_user_id
       FROM routine_tag_proposals p
       JOIN tags t ON t.id = p.tag_id
      WHERE p.routine_id = $1
      ORDER BY t.name`,
    [routineId],
  );
  return rows as unknown as ProposalRow[];
}

async function routineAuditActions(routineId: string): Promise<string[]> {
  const rows = await queryRows(
    `SELECT action
       FROM audit_events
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

async function openReview(page: Page, routineId: string): Promise<void> {
  await signIn(page);
  const response = await page.goto(`/admin/routines/${routineId}`);
  expect(response?.status()).toBe(200);
}

function proposalsRegion(page: Page): Locator {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Tag proposals', exact: true }) });
}

function reviewForm(page: Page): Locator {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Publish', exact: true }) });
}

function applyForm(page: Page): Locator {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Apply selected', exact: true }) });
}

function discardForm(page: Page): Locator {
  return page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Discard selected', exact: true }) });
}

async function submitAndWait(page: Page, button: Locator, routineId: string): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/admin/routines/${routineId}`,
  );
  await button.click();
  return (await responsePromise).status();
}

async function suggestion(
  page: Page,
  routineId: string,
  expectedProposalName = 'Core',
): Promise<void> {
  const suggestButton = proposalsRegion(page).getByRole('button', {
    name: 'Suggest tags',
    exact: true,
  });
  await expect(suggestButton).toBeVisible();
  const status = await submitAndWait(page, suggestButton, routineId);
  expect(status).toBeLessThan(400);
  await expect(
    proposalsRegion(page).getByRole('checkbox', { name: expectedProposalName, exact: true }),
  ).toBeVisible();
}

async function formValues(form: Locator): Promise<Record<string, string>> {
  return form.evaluate((element) => {
    const data = new FormData(element as HTMLFormElement);
    const values: Record<string, string> = {};
    for (const [key, value] of data.entries()) {
      if (typeof value === 'string') {
        values[key] = value;
      }
    }
    return values;
  });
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

test.afterEach(async () => {
  const routineIds = createdRoutineIds.splice(0, createdRoutineIds.length);
  const tagIds = createdTagIds.splice(0, createdTagIds.length);
  const actorIds = createdActorIds.splice(0, createdActorIds.length);
  if (routineIds.length > 0) {
    await queryRows("DELETE FROM audit_events WHERE metadata->>'routineId' = ANY($1::text[])", [
      routineIds,
    ]);
    await queryRows('DELETE FROM routine_tags WHERE routine_id = ANY($1::uuid[])', [routineIds]);
    await queryRows('DELETE FROM routines WHERE id = ANY($1::uuid[])', [routineIds]);
  }
  if (tagIds.length > 0) {
    await queryRows('DELETE FROM tags WHERE id = ANY($1::uuid[])', [tagIds]);
  }
  if (actorIds.length > 0) {
    await queryRows('DELETE FROM audit_events WHERE actor_user_id = ANY($1::text[])', [actorIds]);
    await queryRows('DELETE FROM sessions WHERE user_id = ANY($1::text[])', [actorIds]);
    await queryRows('DELETE FROM accounts WHERE user_id = ANY($1::text[])', [actorIds]);
    await queryRows('DELETE FROM admin_profiles WHERE user_id = ANY($1::text[])', [actorIds]);
    await queryRows('DELETE FROM users WHERE id = ANY($1::text[])', [actorIds]);
  }
});

test('suggests pending tag proposals and changes no routine state', async ({ page }) => {
  const routineId = await insertRoutine({
    sourceTitle: matchingSourceTitle(),
    status: 'published',
    sourceStatus: 'available',
    generalDaily: true,
  });

  await openReview(page, routineId);
  const region = proposalsRegion(page);
  await expect(region.getByRole('heading', { name: 'Tag proposals', exact: true })).toBeVisible();
  await expect(region.getByRole('button', { name: 'Suggest tags', exact: true })).toBeVisible();
  await suggestion(page, routineId);

  for (const name of ['Core', 'Mobility', 'Beginner', 'Blocks']) {
    const checkbox = region.getByRole('checkbox', { name, exact: true });
    await expect(checkbox).toBeVisible();
    expect(await checkbox.evaluate((element) => element.closest('fieldset') !== null)).toBe(true);
  }
  await expect(region.getByRole('button', { name: 'Apply selected', exact: true })).toBeVisible();
  await expect(region.getByRole('button', { name: 'Discard selected', exact: true })).toBeVisible();
  const versionInput = applyForm(page).locator('input[name="version"]');
  await expect(versionInput).toHaveAttribute('type', 'hidden');
  await expect(versionInput).toHaveValue('1');
  await expect(region.getByText('No pending tag proposals.', { exact: true })).toHaveCount(0);

  expect(await routineState(routineId)).toMatchObject({
    status: 'published',
    version: 1,
    source_status: 'available',
    general_daily: true,
  });
  expect(await routineTagNames(routineId)).toEqual([]);
  expect(await routineAuditActions(routineId)).toEqual([]);
  const rows = await proposalRows(routineId);
  expect(rows).toHaveLength(4);
  for (const row of rows) {
    expect(row).toMatchObject({ origin: 'suggest', status: 'pending' });
  }
});

test('applies selected proposals and leaves publication and source state unchanged', async ({
  page,
}) => {
  const routineId = await insertRoutine({
    sourceTitle: matchingSourceTitle(),
    status: 'published',
    sourceStatus: 'available',
    generalDaily: true,
  });
  await openReview(page, routineId);
  await suggestion(page, routineId);

  const region = proposalsRegion(page);
  await region.getByRole('checkbox', { name: 'Core', exact: true }).check();
  await region.getByRole('checkbox', { name: 'Beginner', exact: true }).check();
  const status = await submitAndWait(
    page,
    region.getByRole('button', { name: 'Apply selected', exact: true }),
    routineId,
  );
  expect(status).toBeLessThan(400);

  await expect(reviewForm(page).getByRole('checkbox', { name: 'Core', exact: true })).toBeChecked();
  await expect(
    reviewForm(page).getByRole('checkbox', { name: 'Beginner', exact: true }),
  ).toBeChecked();
  await expect(region.getByRole('checkbox', { name: 'Mobility', exact: true })).toBeVisible();
  await expect(region.getByRole('checkbox', { name: 'Blocks', exact: true })).toBeVisible();
  await expect(region.getByRole('checkbox', { name: 'Core', exact: true })).toHaveCount(0);
  await expect(region.getByRole('checkbox', { name: 'Beginner', exact: true })).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText(/version\s*2/i);
  await expect(page.getByRole('main')).toContainText('routine.tags.applied');

  expect(await routineState(routineId)).toMatchObject({
    status: 'published',
    version: 2,
    source_status: 'available',
    general_daily: true,
  });
  expect((await routineTagNames(routineId)).sort()).toEqual(['Beginner', 'Core'].sort());
  const rows = await proposalRows(routineId);
  for (const name of ['Core', 'Beginner']) {
    expect(rows.find((row) => row.name === name)).toMatchObject({ status: 'applied' });
  }
  for (const name of ['Mobility', 'Blocks']) {
    expect(rows.find((row) => row.name === name)).toMatchObject({ status: 'pending' });
  }
  expect(await routineAuditActions(routineId)).toEqual(['routine.tags.applied']);
});

test('discards selected proposals and audits without changing tags', async ({ page }) => {
  const routineId = await insertRoutine({
    sourceTitle: matchingSourceTitle(),
    status: 'published',
    sourceStatus: 'available',
    generalDaily: true,
  });
  await openReview(page, routineId);
  await suggestion(page, routineId);

  const region = proposalsRegion(page);
  await region.getByRole('checkbox', { name: 'Mobility', exact: true }).check();
  await region.getByRole('checkbox', { name: 'Blocks', exact: true }).check();
  const status = await submitAndWait(
    page,
    region.getByRole('button', { name: 'Discard selected', exact: true }),
    routineId,
  );
  expect(status).toBeLessThan(400);

  await expect(region.getByRole('checkbox', { name: 'Core', exact: true })).toBeVisible();
  await expect(region.getByRole('checkbox', { name: 'Beginner', exact: true })).toBeVisible();
  await expect(region.getByRole('checkbox', { name: 'Mobility', exact: true })).toHaveCount(0);
  await expect(region.getByRole('checkbox', { name: 'Blocks', exact: true })).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText('routine.tags.dismissed');
  await expect(page.getByRole('main')).toContainText(/version\s*1/i);

  expect(await routineState(routineId)).toMatchObject({
    status: 'published',
    version: 1,
    source_status: 'available',
    general_daily: true,
  });
  expect(await routineTagNames(routineId)).toEqual([]);
  const rows = await proposalRows(routineId);
  for (const name of ['Mobility', 'Blocks']) {
    expect(rows.find((row) => row.name === name)).toMatchObject({ status: 'dismissed' });
  }
  for (const name of ['Core', 'Beginner']) {
    expect(rows.find((row) => row.name === name)).toMatchObject({ status: 'pending' });
  }
  expect(await routineAuditActions(routineId)).toEqual(['routine.tags.dismissed']);
});

test('shows the no pending proposals message when no tag matches', async ({ page }) => {
  const routineId = await insertRoutine({
    sourceTitle: `Quiet Rest ${uniqueToken()}`,
    sourceDescription: 'Gentle breathing without named equipment',
    status: 'draft',
  });
  await openReview(page, routineId);
  const region = proposalsRegion(page);
  await expect(region).toBeVisible();
  const status = await submitAndWait(
    page,
    region.getByRole('button', { name: 'Suggest tags', exact: true }),
    routineId,
  );
  expect(status).toBeLessThan(400);

  await expect(region.getByText('No pending tag proposals.', { exact: true })).toBeVisible();
  expect(await proposalRows(routineId)).toEqual([]);
  expect(await routineState(routineId)).toMatchObject({ status: 'draft', version: 1 });
  expect(await routineTagNames(routineId)).toEqual([]);
  expect(await routineAuditActions(routineId)).toEqual([]);
});

test('rejects a stale apply with the conflict message and changes nothing', async ({ page }) => {
  const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
  await openReview(page, routineId);
  await suggestion(page, routineId);
  await proposalsRegion(page).getByRole('checkbox', { name: 'Core', exact: true }).check();
  const fields = await formValues(applyForm(page));

  const response = await page.request.post(`/admin/routines/${routineId}?/apply`, {
    form: { ...fields, version: '999' },
    headers: { accept: 'text/html', origin: appOrigin },
  });

  expect(response.status()).toBe(409);
  expect(await response.text()).toContain(conflictMessage);
  expect(await routineState(routineId)).toMatchObject({ version: 1 });
  expect(await routineTagNames(routineId)).toEqual([]);
  expect((await proposalRows(routineId)).every((row) => row.status === 'pending')).toBe(true);
  expect(await routineAuditActions(routineId)).toEqual([]);
});

test('redirects unauthenticated suggest, apply and discard posts to login without mutation', async ({
  request,
}) => {
  const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });

  for (const action of ['suggest', 'apply', 'discard']) {
    const response = await request.post(`/admin/routines/${routineId}?/${action}`, {
      form: { version: '1' },
      headers: { accept: 'text/html', origin: appOrigin },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(303);
    expect(response.headers()['location'] ?? '').toContain('/admin/login');
  }

  expect(await routineState(routineId)).toMatchObject({ version: 1 });
  expect(await proposalRows(routineId)).toEqual([]);
  expect(await routineTagNames(routineId)).toEqual([]);
  expect(await routineAuditActions(routineId)).toEqual([]);
});

test('redirects a disabled admin post to login without mutation', async ({ page }) => {
  const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
  const email = `tag-proposal-disabled-${uniqueToken()}@freeflow.test`;
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email,
    password: e2eAdminPassword,
  });
  createdActorIds.push(account.id);
  await signInAs(page, email, e2eAdminPassword);
  await setAdminDisabled(TEST_DATABASE_URL, email, true);

  const response = await page.request.post(`/admin/routines/${routineId}?/suggest`, {
    form: {},
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await proposalRows(routineId)).toEqual([]);
  expect(await routineState(routineId)).toMatchObject({ version: 1 });
  expect(await routineAuditActions(routineId)).toEqual([]);
});

test('redirects an expired session post to login without mutation', async ({ page }) => {
  const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
  const email = `tag-proposal-expired-${uniqueToken()}@freeflow.test`;
  const account = await createAdminAccount(TEST_DATABASE_URL, {
    email,
    password: e2eAdminPassword,
  });
  createdActorIds.push(account.id);
  await signInAs(page, email, e2eAdminPassword);
  await queryRows('DELETE FROM sessions WHERE user_id = $1', [account.id]);

  const response = await page.request.post(`/admin/routines/${routineId}?/suggest`, {
    form: {},
    headers: { accept: 'text/html', origin: appOrigin },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  expect(await proposalRows(routineId)).toEqual([]);
  expect(await routineState(routineId)).toMatchObject({ version: 1 });
  expect(await routineAuditActions(routineId)).toEqual([]);
});

test('rejects a cross-origin proposal post with 403 and no mutation', async ({ page }) => {
  const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
  await openReview(page, routineId);
  const region = proposalsRegion(page);

  const response = await page.request.post(`/admin/routines/${routineId}?/suggest`, {
    form: {},
    headers: { accept: 'text/html', origin: 'https://evil.example' },
  });

  expect(response.status()).toBe(403);
  await expect(region.getByRole('button', { name: 'Suggest tags', exact: true })).toBeVisible();
  expect(await proposalRows(routineId)).toEqual([]);
  expect(await routineState(routineId)).toMatchObject({ version: 1 });
  expect(await routineAuditActions(routineId)).toEqual([]);
});

test('renders markup in a proposal name and stored source text as text', async ({ page }) => {
  const token = `markup${uniqueToken()}`;
  const proposalName = `<img src=x onerror="alert('proposal')"> ${token}`;
  await insertTag('body_focus', proposalName, [token]);
  const routineId = await insertRoutine({
    sourceTitle: `<img src=x onerror="alert('source')"> ${token}`,
    sourceDescription: `<script>alert('description')</script> ${token}`,
  });
  let dialogSeen = false;
  page.on('dialog', async (dialog) => {
    dialogSeen = true;
    await dialog.dismiss();
  });

  await openReview(page, routineId);
  await suggestion(page, routineId, proposalName);

  const main = page.getByRole('main');
  await expect(
    proposalsRegion(page).getByRole('checkbox', { name: proposalName, exact: true }),
  ).toBeVisible();
  await expect(main).toContainText('<img src=x onerror="alert(\'source\')">');
  await expect(main).toContainText("<script>alert('description')</script>");
  await expect(main.locator('img')).toHaveCount(0);
  await expect(main.locator('script')).toHaveCount(0);
  expect(dialogSeen).toBe(false);
});

test('has no axe violations with pending tag proposals', async ({ page }) => {
  test.setTimeout(120_000);
  const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
  await openReview(page, routineId);
  await suggestion(page, routineId);

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('operates the proposal controls with the keyboard and visible focus', async ({ page }) => {
  test.setTimeout(120_000);
  const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
  await openReview(page, routineId);
  const region = proposalsRegion(page);
  const suggestButton = region.getByRole('button', { name: 'Suggest tags', exact: true });

  await expect(suggestButton).toBeVisible();
  await tabUntilFocused(page, suggestButton);
  await expect(suggestButton).toBeFocused();
  await expectVisibleFocus(suggestButton);
  const suggestionResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/admin/routines/${routineId}`,
  );
  await page.keyboard.press('Enter');
  expect((await suggestionResponse).status()).toBeLessThan(400);

  const proposalCheckbox = region.getByRole('checkbox', { name: 'Core', exact: true });
  await expect(proposalCheckbox).toBeVisible();
  await tabUntilFocused(page, proposalCheckbox);
  await expect(proposalCheckbox).toBeFocused();
  await expectVisibleFocus(proposalCheckbox);
  await page.keyboard.press(' ');
  await expect(proposalCheckbox).toBeChecked();

  const applyButton = region.getByRole('button', { name: 'Apply selected', exact: true });
  await tabUntilFocused(page, applyButton);
  await expect(applyButton).toBeFocused();
  await expectVisibleFocus(applyButton);
  const applyResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/admin/routines/${routineId}`,
  );
  await page.keyboard.press('Enter');
  expect((await applyResponse).status()).toBeLessThan(400);

  expect(await routineTagNames(routineId)).toEqual(['Core']);
  expect(await routineState(routineId)).toMatchObject({ version: 2 });
});

test('keeps proposal controls usable at a narrow viewport with minimum touch targets', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const routineId = await insertRoutine({ sourceTitle: matchingSourceTitle() });
  await page.setViewportSize({ width: 375, height: 667 });
  await openReview(page, routineId);
  const region = proposalsRegion(page);
  await expect(region.getByRole('button', { name: 'Suggest tags', exact: true })).toBeVisible();
  const status = await submitAndWait(
    page,
    region.getByRole('button', { name: 'Suggest tags', exact: true }),
    routineId,
  );
  expect(status).toBeLessThan(400);

  const controls = [
    region.getByRole('button', { name: 'Suggest tags', exact: true }),
    region.getByRole('checkbox', { name: 'Core', exact: true }),
    region.getByRole('button', { name: 'Apply selected', exact: true }),
    region.getByRole('button', { name: 'Discard selected', exact: true }),
  ];
  for (const control of controls) {
    await expect(control).toBeVisible();
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
  await expect(applyForm(page)).toBeVisible();
  await expect(discardForm(page)).toBeVisible();
});
