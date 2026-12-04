import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { createAdminAccount, setAdminDisabled } from '../../src/lib/server/admin';
import { GENERIC_LOGIN_ERROR } from '../../src/lib/server/auth-policy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const e2eAuthSecret = 'freeflow-e2e-better-auth-secret';
const seededAdmin = { email: 'admin@freeflow.test', password: 'freeflow-test-admin-password' };
const wrongPassword = 'freeflow-e2e-wrong-password';

let uniqueSequence = 0;

function uniqueEmail(label: string): string {
  uniqueSequence += 1;
  return `${label}-${Date.now()}-${process.pid}-${uniqueSequence}@freeflow.test`;
}

async function createE2eAdmin(label: string) {
  const email = uniqueEmail(label);
  const password = 'freeflow-e2e-admin-password';
  const account = await createAdminAccount(TEST_DATABASE_URL, { email, password });
  return { id: account.id, email, password };
}

async function disableE2eAdmin(email: string): Promise<void> {
  await setAdminDisabled(TEST_DATABASE_URL, email, true);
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

async function fillLogin(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel(/^email/i).fill(email);
  await page.getByLabel(/^password/i).fill(password);
}

async function submitLogin(page: Page) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith('/admin/login') && response.request().method() === 'POST',
    ),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
  return response;
}

async function readLoginError(page: Page): Promise<string> {
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  return (await alert.innerText()).trim();
}

async function attemptFailedLogin(page: Page, email: string, password: string) {
  await page.goto('/admin/login');
  await fillLogin(page, email, password);
  const response = await submitLogin(page);
  return { status: response?.status() ?? 0, message: await readLoginError(page) };
}

async function signInThroughForm(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/admin/login');
  await fillLogin(page, email, password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
}

function signOutControl(page: Page) {
  return page
    .getByRole('button', { name: /sign out/i })
    .or(page.getByRole('link', { name: /sign out/i }));
}

test('redirects an unauthenticated visitor away from the admin area', async ({ page, request }) => {
  const response = await request.get('/admin', { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin/login');

  const pageResponse = await page.goto('/admin');
  expect(pageResponse?.status()).toBe(200);
  await expect(page).toHaveURL(/\/admin\/login/);
  await expect(signOutControl(page)).toHaveCount(0);
});

test('renders an accessible sign-in form without public account links', async ({ page }) => {
  const response = await page.goto('/admin/login');
  expect(response?.status()).toBe(200);

  const form = page.locator('form').first();
  await expect(form).toHaveAttribute('method', 'post');
  const email = page.getByLabel(/^email/i);
  const password = page.getByLabel(/^password/i);
  const submit = page.getByRole('button', { name: 'Sign in' });

  await expect(email).toBeVisible();
  await expect(password).toBeVisible();
  await expect(submit).toBeVisible();
  await expect(page.locator('label').filter({ hasText: /email/i }).first()).toBeVisible();
  await expect(
    page
      .locator('label')
      .filter({ hasText: /password/i })
      .first(),
  ).toBeVisible();
  await expect(email).toHaveAttribute('autocomplete', 'username');
  await expect(password).toHaveAttribute('autocomplete', 'current-password');
  await expect(email).toHaveAttribute('name', 'email');
  await expect(password).toHaveAttribute('name', 'password');
  await expect(page.getByRole('link', { name: /sign up|register|forgot|reset/i })).toHaveCount(0);
});

test('redirects a valid form sign-in to the admin area', async ({ request }) => {
  const response = await request.post('/admin/login', {
    form: { email: seededAdmin.email, password: seededAdmin.password },
    headers: { accept: 'text/html', origin: 'http://127.0.0.1:4173' },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(303);
  expect(response.headers()['location'] ?? '').toContain('/admin');
  expect(response.headers()['set-cookie']).toBeDefined();
});

test('signs in an enabled administrator and issues a twelve-hour session cookie', async ({
  page,
  context,
}) => {
  const startedAt = new Date(Date.now() - 5000);
  await signInThroughForm(page, seededAdmin.email, seededAdmin.password);

  await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible();
  await expect(signOutControl(page)).toBeVisible();

  const cookies = await context.cookies();
  const sessionCookie = cookies.find((cookie) => cookie.name.includes('session_token'));
  expect(sessionCookie).toBeDefined();
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.sameSite).toBe('Lax');
  expect(sessionCookie?.path).toBe('/');
  expect(sessionCookie?.secure).toBe(false);
  const remainingSeconds = (sessionCookie?.expires ?? 0) - Date.now() / 1000;
  expect(remainingSeconds).toBeGreaterThan(43080);
  expect(remainingSeconds).toBeLessThanOrEqual(43205);

  const secondVisit = await page.goto('/admin');
  expect(secondVisit?.status()).toBe(200);
  const cookiesAfterSecondVisit = await context.cookies();
  const sessionCookieAfterSecondVisit = cookiesAfterSecondVisit.find((cookie) =>
    cookie.name.includes('session_token'),
  );
  expect(sessionCookieAfterSecondVisit?.expires).toBe(sessionCookie?.expires);
  expect(sessionCookieAfterSecondVisit?.value).toBe(sessionCookie?.value);

  const sessionToken = sessionCookie?.value ?? '';
  const sessions = await queryRows(
    'SELECT id, token, user_id, expires_at, created_at, ip_address, user_agent FROM sessions WHERE token = $1',
    [sessionToken],
  );
  expect(sessions).toHaveLength(1);
  const session = sessions[0];
  expect(typeof session.id).toBe('string');
  expect(typeof session.token).toBe('string');
  expect(session.token).toBe(sessionToken);
  expect(String(session.id).length).toBeGreaterThan(0);
  expect(String(session.token).length).toBeGreaterThan(0);

  const ttlRows = await queryRows(
    'SELECT extract(epoch FROM (expires_at - created_at)) AS ttl FROM sessions WHERE id = $1',
    [session.id],
  );
  expect(Math.abs(Number(ttlRows[0]?.ttl) - 43200)).toBeLessThanOrEqual(5);

  const auditEvents = await queryRows(
    'SELECT action, actor_user_id, entity, metadata, created_at FROM audit_events WHERE actor_user_id = $1 AND created_at >= $2',
    [session.user_id, startedAt],
  );
  expect(auditEvents.length).toBeGreaterThan(0);
  for (const event of auditEvents) {
    expect(typeof event.action).toBe('string');
    expect(String(event.action).length).toBeGreaterThan(0);
    const serialised = JSON.stringify(event.metadata);
    const cookieValue = sessionCookie?.value ?? '';
    expect(serialised).not.toContain(seededAdmin.password);
    expect(serialised).not.toContain(String(session.token));
    if (cookieValue.length > 0) {
      expect(serialised).not.toContain(cookieValue);
    }
    expect(serialised).not.toContain(TEST_DATABASE_URL);
    expect(serialised).not.toContain('BETTER_AUTH_SECRET');
    expect(serialised).not.toContain('DATABASE_URL');
    expect(serialised).not.toContain(e2eAuthSecret);
    expect(serialised).not.toContain('test-secret-marker');
  }
});

test('logs out an administrator and revokes their sessions', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'destructive logout journey runs once');

  const loginResponse = await page.goto('/admin/login');
  expect(loginResponse?.status()).toBe(200);
  const account = await createE2eAdmin('logout-admin');

  await signInThroughForm(page, account.email, account.password);
  const before = await queryRows('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [
    account.id,
  ]);
  expect(Number(before[0]?.count)).toBeGreaterThan(0);

  const logoutResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith('/admin/logout') && response.request().method() === 'POST',
  );
  await Promise.all([page.waitForURL(/\/admin\/login$/), signOutControl(page).click()]);
  expect((await logoutResponse).status()).toBe(303);

  const after = await queryRows('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [
    account.id,
  ]);
  expect(Number(after[0]?.count)).toBe(0);
});

test('returns one generic message for unknown, wrong-password and disabled sign-ins', async ({
  page,
}) => {
  const unknownAccount = await attemptFailedLogin(
    page,
    uniqueEmail('unknown-admin'),
    wrongPassword,
  );
  const wrongPasswordAccount = await createE2eAdmin('generic-wrong-password');
  const wrongAccountPassword = await attemptFailedLogin(
    page,
    wrongPasswordAccount.email,
    wrongPassword,
  );
  const disabledAccountRecord = await createE2eAdmin('generic-disabled');
  await disableE2eAdmin(disabledAccountRecord.email);
  const disabledAccount = await attemptFailedLogin(
    page,
    disabledAccountRecord.email,
    disabledAccountRecord.password,
  );

  for (const attempt of [unknownAccount, wrongAccountPassword, disabledAccount]) {
    expect([400, 401]).toContain(attempt.status);
    expect(attempt.message).toBe(GENERIC_LOGIN_ERROR);
    expect(attempt.message.length).toBeGreaterThan(0);
    expect(attempt.message.toLowerCase()).not.toMatch(
      /not found|no account|does not exist|unknown user/,
    );
  }
  expect(wrongAccountPassword.message).toBe(unknownAccount.message);
  expect(disabledAccount.message).toBe(unknownAccount.message);
});

test('signs in with the keyboard only', async ({ page }) => {
  await page.goto('/admin/login');
  const email = page.getByLabel(/^email/i);
  const password = page.getByLabel(/^password/i);
  const submit = page.getByRole('button', { name: 'Sign in' });

  for (let step = 0; step < 8; step += 1) {
    if (await email.evaluate((element) => element === document.activeElement)) {
      break;
    }
    await page.keyboard.press('Tab');
  }
  await expect(email).toBeFocused();
  await page.keyboard.type(seededAdmin.email);

  for (let step = 0; step < 8; step += 1) {
    if (await password.evaluate((element) => element === document.activeElement)) {
      break;
    }
    await page.keyboard.press('Tab');
  }
  await expect(password).toBeFocused();
  await page.keyboard.type(seededAdmin.password);

  for (let step = 0; step < 8; step += 1) {
    if (await submit.evaluate((element) => element === document.activeElement)) {
      break;
    }
    await page.keyboard.press('Tab');
  }
  await expect(submit).toBeFocused();
  await Promise.all([page.waitForURL(/\/admin$/), page.keyboard.press('Enter')]);

  await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible();
});

test('admin login and admin area have no axe accessibility violations', async ({ page }) => {
  const response = await page.goto('/admin/login');
  expect(response?.status()).toBe(200);
  const loginResults = await new AxeBuilder({ page }).analyze();
  expect(loginResults.violations).toEqual([]);

  await fillLogin(page, seededAdmin.email, seededAdmin.password);
  await Promise.all([
    page.waitForURL(/\/admin$/),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ]);
  await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible();
  const adminResults = await new AxeBuilder({ page }).analyze();
  expect(adminResults.violations).toEqual([]);
});

test('admin login remains usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const response = await page.goto('/admin/login');
  expect(response?.status()).toBe(200);
  await expect(page.getByLabel(/^email/i)).toBeVisible();
  await expect(page.getByLabel(/^password/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('sign-in controls meet the minimum touch target size', async ({ page }) => {
  await page.goto('/admin/login');
  const controls = [
    page.getByLabel(/^email/i),
    page.getByLabel(/^password/i),
    page.getByRole('button', { name: 'Sign in' }),
  ];

  for (const control of controls) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
  }
});

test('does not expose public registration or password reset', async ({ request }) => {
  for (const path of ['/register', '/reset-password', '/forgot-password']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(404);
  }

  const signUpEmail = uniqueEmail('signup-attempt');
  const signUpPassword = 'freeflow-e2e-signup-password';
  const signUp = await request.post('/api/auth/sign-up/email', {
    data: { email: signUpEmail, password: signUpPassword, name: 'Signup Attempt' },
    maxRedirects: 0,
  });
  expect([400, 403, 404]).toContain(signUp.status());
  const signUpSignIn = await request.post('/admin/login', {
    form: { email: signUpEmail, password: signUpPassword },
    headers: { accept: 'text/html', origin: 'http://127.0.0.1:4173' },
    maxRedirects: 0,
  });
  expect([400, 401]).toContain(signUpSignIn.status());

  const resetEmail = uniqueEmail('reset-attempt');
  for (const path of [
    '/api/auth/forget-password',
    '/api/auth/request-password-reset',
    '/api/auth/reset-password',
  ]) {
    const response = await request.post(path, { data: { email: resetEmail }, maxRedirects: 0 });
    expect([400, 403, 404, 405]).toContain(response.status());
  }

  const publicSignInAccount = await createE2eAdmin('auth-api-bypass');
  const publicSignIn = await request.post('/api/auth/sign-in/email', {
    data: { email: publicSignInAccount.email, password: publicSignInAccount.password },
    maxRedirects: 0,
  });
  expect([404, 405]).toContain(publicSignIn.status());
  const publicSignInSessions = await queryRows(
    'SELECT count(*)::int AS count FROM sessions WHERE user_id = $1',
    [publicSignInAccount.id],
  );
  expect(Number(publicSignInSessions[0]?.count)).toBe(0);
});

test('rejects a cross-origin sign-in mutation without creating a session', async ({ request }) => {
  const loginPage = await request.get('/admin/login', { maxRedirects: 0 });
  expect(loginPage.status()).toBe(200);
  const account = await createE2eAdmin('cross-origin');
  const response = await request.post('/admin/login', {
    form: { email: account.email, password: account.password },
    headers: { accept: 'text/html', origin: 'https://evil.example' },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(403);
  expect(response.headers()['set-cookie']).toBeUndefined();
  const sessions = await queryRows(
    'SELECT count(*)::int AS count FROM sessions WHERE user_id = $1',
    [account.id],
  );
  expect(Number(sessions[0]?.count)).toBe(0);
});

test('throttles repeated failed sign-ins after five attempts', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'shared throttle state runs once');
  const email = uniqueEmail('throttle-admin');
  const attempts: Array<{ status: number; message: string }> = [];

  for (let attempt = 0; attempt < 6; attempt += 1) {
    attempts.push(await attemptFailedLogin(page, email, wrongPassword));
  }

  for (const attempt of attempts.slice(0, 5)) {
    expect([400, 401]).toContain(attempt.status);
    expect(attempt.message).toBe(GENERIC_LOGIN_ERROR);
    expect(attempt.message.length).toBeGreaterThan(0);
  }
  expect(attempts[5].status).toBe(429);
  expect(attempts[5].message).toBe(GENERIC_LOGIN_ERROR);
  for (const attempt of attempts) {
    expect(attempt.message).toBe(attempts[0].message);
  }
});
