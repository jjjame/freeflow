import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { createAdminAccount } from '../../src/lib/server/admin';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;
const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const suiteStartedAt = new Date();
const createdUserIds = new Set<string>();
const createdThrottleKeys = new Set<string>();
const createdVerificationIds = new Set<string>();
let uniqueSequence = 0;

interface SyntheticAdmin {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  accessToken: string;
  refreshToken: string;
  idToken: string;
  sessionToken: string;
  throttleKey: string;
  verificationId: string;
  verificationValue: string;
}

function uniqueEmail(label: string): string {
  uniqueSequence += 1;
  return `${label}-${Date.now()}-${process.pid}-${uniqueSequence}@retention-e2e.invalid`;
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

async function createSyntheticAdmin(label: string): Promise<SyntheticAdmin> {
  const email = uniqueEmail(label);
  const password = 'freeflow-e2e-retention-password';
  const account = await createAdminAccount(TEST_DATABASE_URL, { email, password });
  createdUserIds.add(account.id);
  const accessToken = `access-token-${account.id}`;
  const refreshToken = `refresh-token-${account.id}`;
  const idToken = `id-token-${account.id}`;
  const sessionToken = `session-token-${account.id}`;
  const throttleKey = `${email}|203.0.113.80`;
  const verificationId = `verification-${account.id}`;
  const verificationValue = `verification-value-${account.id}`;

  await queryRows(
    `UPDATE accounts
     SET access_token = $2, refresh_token = $3, id_token = $4
     WHERE user_id = $1`,
    [account.id, accessToken, refreshToken, idToken],
  );
  const userRows = await queryRows('SELECT name FROM users WHERE id = $1', [account.id]);
  const passwordRows = await queryRows(
    "SELECT password FROM accounts WHERE user_id = $1 AND provider_id = 'credential'",
    [account.id],
  );
  await queryRows(
    `INSERT INTO sessions
       (id, token, user_id, expires_at, created_at, updated_at, ip_address, user_agent)
     VALUES ($1, $2, $3, now() + interval '1 hour', now(), now(), $4, $5)`,
    [`session-${account.id}`, sessionToken, account.id, '203.0.113.81', 'retention-e2e'],
  );
  await queryRows(
    `INSERT INTO login_failures (throttle_key, failure_count, window_started_at, updated_at)
     VALUES ($1, 2, now(), now())`,
    [throttleKey],
  );
  await queryRows(
    `INSERT INTO verifications (id, identifier, value, expires_at, created_at, updated_at)
     VALUES ($1, $2, $3, now() + interval '1 hour', now(), now())`,
    [verificationId, email, verificationValue],
  );
  await queryRows(
    `INSERT INTO audit_events (actor_user_id, action, entity, metadata, created_at)
     VALUES ($1, 'auth.sign_in.succeeded', 'admin', $2, now())`,
    [account.id, JSON.stringify({ email, clientAddress: '203.0.113.82' })],
  );
  createdThrottleKeys.add(throttleKey);
  createdVerificationIds.add(verificationId);

  return {
    id: account.id,
    email,
    name: String(userRows[0]?.name),
    passwordHash: String(passwordRows[0]?.password),
    accessToken,
    refreshToken,
    idToken,
    sessionToken,
    throttleKey,
    verificationId,
    verificationValue,
  };
}

async function cleanupSyntheticAdmins(): Promise<void> {
  if (createdUserIds.size > 0) {
    const userIds = [...createdUserIds];
    await queryRows('DELETE FROM audit_events WHERE actor_user_id = ANY($1::text[])', [userIds]);
    await queryRows('DELETE FROM users WHERE id = ANY($1::text[])', [userIds]);
  }
  if (createdThrottleKeys.size > 0) {
    await queryRows('DELETE FROM login_failures WHERE throttle_key = ANY($1::text[])', [
      [...createdThrottleKeys],
    ]);
  }
  if (createdVerificationIds.size > 0) {
    await queryRows('DELETE FROM verifications WHERE id = ANY($1::text[])', [
      [...createdVerificationIds],
    ]);
  }
  createdUserIds.clear();
  createdThrottleKeys.clear();
  createdVerificationIds.clear();
}

test.afterEach(cleanupSyntheticAdmins);

function retentionForm(page: Page, name: RegExp): Locator {
  return page.getByRole('form', { name });
}

function statusSummary(page: Page, pattern: RegExp): Locator {
  return page.getByRole('status').filter({ hasText: pattern }).first();
}

async function fillLogin(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel(/^email/i).fill(email);
  await page.getByLabel(/^password/i).fill(password);
}

async function signInThroughForm(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/admin/login');
  await fillLogin(page, email, password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 80): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
  }
}

async function hasVisibleFocus(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const style = getComputedStyle(element);
    const hasOutline = style.outlineStyle !== 'none' && style.outlineWidth !== '0px';
    const hasShadow = style.boxShadow !== 'none';
    return hasOutline || hasShadow;
  });
}

async function expectNoSecrets(page: Page, forbidden: string[]): Promise<void> {
  const text = await page.locator('body').innerText();
  for (const value of ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'SENTRY_DSN', 'postgres://']) {
    expect(text).not.toContain(value);
  }
  for (const value of forbidden) {
    expect(text).not.toContain(value);
  }
}

test('redirects an unauthenticated visitor away from the retention page', async ({ request, page }) => {
  const response = await request.get('/admin/retention', { maxRedirects: 0 });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');
  await page.goto('/admin/retention');
  await expect(page).toHaveURL(/\/admin\/login/);
});

test('rejects every retention form action without an authenticated session', async ({
  request,
}) => {
  const actions = ['purge', 'verify', 'export', 'delete'];
  for (const action of actions) {
    const before = await countRows(
      `SELECT count(*)::int AS count FROM audit_events
       WHERE action IN ('retention.purge', 'retention.verification', 'retention.admin.export', 'retention.admin.deletion')
         AND created_at >= $1`,
      [suiteStartedAt],
    );
    const response = await request.post(`/admin/retention?/${action}`, {
      form: {
        email: uniqueEmail('unauthorised-target'),
        requestReference: 'UNAUTHORISED-REQUEST',
        confirmed: 'on',
      },
      headers: { accept: 'text/html', origin: 'http://127.0.0.1:4173' },
      maxRedirects: 0,
    });

    expect([303, 401, 403]).toContain(response.status());
    expect(
      await countRows(
        `SELECT count(*)::int AS count FROM audit_events
         WHERE action IN ('retention.purge', 'retention.verification', 'retention.admin.export', 'retention.admin.deletion')
           AND created_at >= $1`,
        [suiteStartedAt],
      ),
    ).toBe(before);
  }
});

test('links the retention page from the admin area with visible text', async ({ page }) => {
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);

  const link = page.getByRole('link', { name: /retention/i });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', '/admin/retention');
});

test('shows the approved retention policy and current preview counts', async ({ page }) => {
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  const response = await page.goto('/admin/retention');

  expect(response?.status()).toBe(200);
  const main = page.getByRole('main');
  const text = await main.innerText();
  expect(text).toMatch(/90\s*-?\s*day/i);
  expect(text).toMatch(/boundary/i);
  expect(text).toMatch(/older/i);
  expect(text).toMatch(/catalog[^.]{0,60}(unchanged|untouched|not changed)/i);
  expect(text).toMatch(/disabled (admins?|administrators?)/i);
  expect(text).toMatch(/anonymis|anonymiz|remov|delet/i);
  expect(text).toMatch(/active (admins?|administrators?)[^.]{0,80}(intact|unchanged|retained)/i);
  expect(text).toMatch(/older than[^.]{0,40}(cutoff|window)/i);
  expect(text).toMatch(/exactly[^.]{0,40}(cutoff|boundary)/i);
  expect(text).toMatch(/\d+/);
  await expectNoSecrets(page, []);
});

test('runs the purge with the signed-in administrator and shows counts and the audit entry', async ({
  page,
}) => {
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  const oldAudit = await queryRows(
    `INSERT INTO audit_events (actor_user_id, action, entity, metadata, created_at)
     VALUES (NULL, 'retention-test.e2e.purge-old', 'synthetic-retention', '{}', now() - interval '91 days')
     RETURNING id`,
  );
  const oldAuditId = String(oldAudit[0]?.id);
  const response = await page.goto('/admin/retention');
  expect(response?.status()).toBe(200);
  const form = retentionForm(page, /purge/i);

  await expect(form).toBeVisible();
  await expect(form).toHaveAttribute('method', /post/i);
  await form.getByRole('button', { name: /run purge/i }).click();

  await expect(statusSummary(page, /deleted/i)).toBeVisible();
  await expect(statusSummary(page, /retained/i)).toBeVisible();
  await expect(statusSummary(page, /newer/i)).toBeVisible();
  await expect(statusSummary(page, /anonymis|anonymiz/i)).toBeVisible();
  await expect(statusSummary(page, /active/i)).toBeVisible();
  await expect(page.getByText('retention.purge').first()).toBeVisible();
  expect(await queryRows('SELECT id FROM audit_events WHERE id = $1', [oldAuditId])).toHaveLength(0);
});

test('runs the boundary verification and shows every passing outcome and audit entry', async ({
  page,
}) => {
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  const response = await page.goto('/admin/retention');
  expect(response?.status()).toBe(200);
  const form = retentionForm(page, /verif/i);

  await expect(form).toBeVisible();
  await expect(form).toHaveAttribute('method', /post/i);
  await form.getByRole('button', { name: /verif/i }).click();

  const summary = statusSummary(page, /pass/i);
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(/boundary[^.]{0,60}retain/i);
  await expect(summary).toContainText(/older[^.]{0,60}delet/i);
  await expect(summary).toContainText(/newer[^.]{0,60}unchanged/i);
  await expect(summary).toContainText(/catalog[^.]{0,60}unchanged/i);
  await expect(summary).toContainText(/active admin[^.]{0,60}intact/i);
  await expect(summary).toContainText(
    /(disabled admin[^.]{0,60}anonymis|disabled admin[^.]{0,60}anonymiz)/i,
  );
  await expect(page.getByText('retention.verification').first()).toBeVisible();
});

test('exports a verified administrator request without credentials or PII in the URL', async ({
  page,
}) => {
  const target = await createSyntheticAdmin('export-target');
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  const response = await page.goto('/admin/retention');
  expect(response?.status()).toBe(200);
  const form = retentionForm(page, /export/i);
  const requestReference = `REQ-EXPORT-E2E-${target.id}`;

  await form.getByLabel(/target admin email/i).fill(target.email);
  await form.getByLabel(/request reference/i).fill(requestReference);
  await form.getByLabel(/verified this request/i).check();
  await form.getByRole('button', { name: /export/i }).click();

  await expect(statusSummary(page, /export/i)).toBeVisible();
  const text = await page.locator('body').innerText();
  expect(text).toContain(target.email);
  expect(text).toContain(target.id);
  expect(new URL(page.url()).search).not.toContain(target.email);
  expect(new URL(page.url()).search).not.toContain(requestReference);
  await expectNoSecrets(page, [
    target.passwordHash,
    target.accessToken,
    target.refreshToken,
    target.idToken,
    target.sessionToken,
    target.verificationValue,
  ]);
  await expect(page.getByText('retention.admin.export').first()).toBeVisible();
  const events = await queryRows(
    "SELECT metadata FROM audit_events WHERE action = 'retention.admin.export' AND metadata->>'requestReference' = $1",
    [requestReference],
  );
  expect(events).toHaveLength(1);
  expect(events[0].metadata).toMatchObject({
    targetUserId: target.id,
    requestReference,
  });
  const serialised = JSON.stringify(events[0].metadata);
  expect(serialised).not.toContain(target.email);
  expect(serialised).not.toContain(target.passwordHash);
  expect(serialised).not.toContain(target.sessionToken);
});

test('an unknown deletion target fails visibly without changing data', async ({ page }) => {
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  const response = await page.goto('/admin/retention');
  expect(response?.status()).toBe(200);
  const form = retentionForm(page, /delete/i);
  const requestReference = `REQ-MISSING-E2E-${Date.now()}`;

  await form.getByLabel(/target admin email/i).fill(uniqueEmail('missing-target'));
  await form.getByLabel(/request reference/i).fill(requestReference);
  await form.getByLabel(/verified this request/i).check();
  await form.getByRole('button', { name: /delete/i }).click();

  await expect(page.getByRole('alert')).toContainText(/not found|unknown|no admin/i);
  expect(
    await queryRows(
      "SELECT id FROM audit_events WHERE action = 'retention.admin.deletion' AND metadata->>'requestReference' = $1",
      [requestReference],
    ),
  ).toHaveLength(0);
});

test('deletes a verified administrator request and records the audit entry', async ({ page }) => {
  const target = await createSyntheticAdmin('deletion-target');
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  const response = await page.goto('/admin/retention');
  expect(response?.status()).toBe(200);
  const form = retentionForm(page, /delete/i);
  const requestReference = `REQ-DELETE-E2E-${target.id}`;

  await form.getByLabel(/target admin email/i).fill(target.email);
  await form.getByLabel(/request reference/i).fill(requestReference);
  await form.getByLabel(/verified this request/i).check();
  await form.getByRole('button', { name: /delete/i }).click();

  await expect(statusSummary(page, /delet|anonymis|anonymiz|remov/i)).toBeVisible();
  const user = await queryRows(
    'SELECT email, name, email_verified, image FROM users WHERE id = $1',
    [target.id],
  );
  expect(String(user[0]?.email)).toMatch(/@anonymised\.invalid$/);
  expect(user[0]?.name).not.toBe(target.name);
  expect(user[0]?.email_verified).toBe(false);
  expect(user[0]?.image).toBeNull();
  const profile = await queryRows('SELECT disabled FROM admin_profiles WHERE user_id = $1', [
    target.id,
  ]);
  expect(profile[0]?.disabled).toBe(true);
  expect(
    await countRows('SELECT count(*)::int AS count FROM accounts WHERE user_id = $1', [target.id]),
  ).toBe(0);
  expect(
    await countRows('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [target.id]),
  ).toBe(0);
  await expect(page.getByText('retention.admin.deletion').first()).toBeVisible();
  const events = await queryRows(
    "SELECT metadata FROM audit_events WHERE action = 'retention.admin.deletion' AND metadata->>'requestReference' = $1",
    [requestReference],
  );
  expect(events).toHaveLength(1);
  expect(events[0].metadata).toMatchObject({
    targetUserId: target.id,
    requestReference,
  });
  const serialised = JSON.stringify(events[0].metadata);
  expect(serialised).not.toContain(target.email);
  expect(serialised).not.toContain(target.passwordHash);
  expect(serialised).not.toContain(target.sessionToken);
});

test('the retention page has no axe accessibility violations', async ({ page }) => {
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  const response = await page.goto('/admin/retention');
  expect(response?.status()).toBe(200);

  const results = await new AxeBuilder({ page }).analyze();

  expect(results.violations).toEqual([]);
});

test('the retention export controls are reachable by keyboard with visible focus', async ({
  page,
}) => {
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  const response = await page.goto('/admin/retention');
  expect(response?.status()).toBe(200);
  const form = retentionForm(page, /export/i);
  const email = form.getByLabel(/target admin email/i);

  await tabUntilFocused(page, email);
  await expect(email).toBeFocused();
  expect(await hasVisibleFocus(email)).toBe(true);
});

test('the retention page fits a 375x667 viewport with 24x24 controls', async ({ page }) => {
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);
  await page.setViewportSize({ width: 375, height: 667 });
  const response = await page.goto('/admin/retention');
  expect(response?.status()).toBe(200);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  const controls = page.locator('main form input, main form button, main form select, main form textarea');
  const controlCount = await controls.count();
  expect(controlCount).toBeGreaterThan(0);
  for (let index = 0; index < controlCount; index += 1) {
    const control = controls.nth(index);
    if (!(await control.isVisible())) {
      continue;
    }
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
});
