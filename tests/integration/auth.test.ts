import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { createAdminAccount, setAdminDisabled, setAdminPassword } from '../../src/lib/server/admin';
import {
  resolveAdminSession,
  signInAdmin,
  signOutAdmin,
  type AdminSessionResult,
  type AdminSignInResult,
} from '../../src/lib/server/auth';
import { loginThrottleKey } from '../../src/lib/server/auth-policy';
import { TEST_DATABASE_URL } from '../fixtures/database';

const { Pool } = pg;

const adminPassword = 'freeflow-integration-admin-password';
const changedPassword = 'freeflow-integration-changed-password';
const wrongPassword = 'freeflow-integration-wrong-password';
const firstClientAddress = '203.0.113.10';
const secondClientAddress = '203.0.113.11';
const seededEnabledAdmin = {
  email: 'admin@freeflow.test',
  password: 'freeflow-test-admin-password',
};
const seededDisabledAdmin = {
  email: 'disabled@freeflow.test',
  password: 'freeflow-test-admin-password',
};

async function queryRows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const result = await pool.query(text, values);
    return result.rows as Record<string, unknown>[];
  } finally {
    await pool.end();
  }
}

function uniqueEmail(label: string): string {
  return `${label}-${randomUUID()}@freeflow.test`;
}

async function createTestAdmin(label: string) {
  const email = uniqueEmail(label);
  const account = await createAdminAccount(TEST_DATABASE_URL, { email, password: adminPassword });
  return { id: account.id, email, password: adminPassword };
}

function attemptSignIn(
  email: string,
  password: string,
  clientAddress = firstClientAddress,
): Promise<AdminSignInResult> {
  return signInAdmin(
    TEST_DATABASE_URL,
    { email, password },
    { clientAddress, userAgent: 'vitest-auth' },
  );
}

function resolveSession(token: string): Promise<AdminSessionResult> {
  return resolveAdminSession(TEST_DATABASE_URL, token);
}

function signOut(token: string): Promise<void> {
  return signOutAdmin(TEST_DATABASE_URL, token);
}

async function readSessionByToken(token: string): Promise<Record<string, unknown> | undefined> {
  const rows = await queryRows(
    'SELECT id, token, user_id, expires_at, created_at, ip_address, user_agent FROM sessions WHERE token = $1',
    [token],
  );
  return rows[0];
}

async function countSessionsForUser(userId: string): Promise<number> {
  const rows = await queryRows('SELECT count(*)::int AS count FROM sessions WHERE user_id = $1', [
    userId,
  ]);
  return Number(rows[0]?.count);
}

async function countAuditEvents(): Promise<number> {
  const rows = await queryRows('SELECT count(*)::int AS count FROM audit_events');
  return Number(rows[0]?.count);
}

async function readAuditEvents(): Promise<Record<string, unknown>[]> {
  return queryRows(
    'SELECT action, actor_user_id, entity, metadata, created_at FROM audit_events ORDER BY created_at ASC, ctid ASC',
  );
}

async function readFailureWindow(
  email: string,
  clientAddress: string,
): Promise<Record<string, unknown> | undefined> {
  const rows = await queryRows(
    'SELECT throttle_key, failure_count, window_started_at FROM login_failures WHERE throttle_key = $1',
    [loginThrottleKey(email, clientAddress)],
  );
  return rows[0];
}

function expectSafeAuditMetadata(metadata: unknown, secrets: string[]): void {
  expect(metadata).not.toBeNull();
  expect(metadata).not.toBeUndefined();
  const serialised = JSON.stringify(metadata);

  for (const secret of secrets) {
    expect(secret.length).toBeGreaterThan(0);
    expect(serialised).not.toContain(secret);
  }
  expect(serialised).not.toContain('BETTER_AUTH_SECRET');
  expect(serialised).not.toContain('DATABASE_URL');
  expect(serialised).not.toContain('test-secret-marker');
}

async function expectAuditRecorded(beforeCount: number, secrets: string[]): Promise<void> {
  const events = await readAuditEvents();

  expect(events.length).toBeGreaterThan(beforeCount);
  for (const event of events.slice(beforeCount)) {
    expect(typeof event.action).toBe('string');
    expect(String(event.action).length).toBeGreaterThan(0);
    expectSafeAuditMetadata(event.metadata, secrets);
  }
}

describe('seeded catalog administrators', () => {
  it('signs in the enabled seeded administrator', async () => {
    const result = await attemptSignIn(seededEnabledAdmin.email, seededEnabledAdmin.password);

    expect(result.status).toBe('authenticated');
    if (result.status !== 'authenticated') {
      return;
    }
    const session = await readSessionByToken(result.token);
    expect(session).toBeDefined();
    expect(typeof session?.id).toBe('string');
    expect(typeof session?.token).toBe('string');
    expect(String(session?.id).length).toBeGreaterThan(0);
    expect(String(session?.token).length).toBeGreaterThan(0);
  });

  it('rejects the disabled seeded administrator', async () => {
    const result = await attemptSignIn(seededDisabledAdmin.email, seededDisabledAdmin.password);
    await queryRows('DELETE FROM login_failures WHERE throttle_key = $1', [
      loginThrottleKey(seededDisabledAdmin.email, firstClientAddress),
    ]);

    expect(result).toEqual({ status: 'invalid' });
  });
});

describe('administrator session policy', () => {
  it('creates twelve-hour absolute sessions with unique identifiers', async () => {
    const account = await createTestAdmin('session-policy');
    const first = await attemptSignIn(account.email, account.password);
    const second = await attemptSignIn(account.email, account.password);

    expect(first.status).toBe('authenticated');
    expect(second.status).toBe('authenticated');
    if (first.status !== 'authenticated' || second.status !== 'authenticated') {
      return;
    }
    expect(first.sessionId).not.toBe(second.sessionId);
    expect(first.token).not.toBe(second.token);
    expect(typeof first.sessionId).toBe('string');
    expect(typeof first.token).toBe('string');

    for (const token of [first.token, second.token]) {
      const session = await readSessionByToken(token);
      expect(session).toBeDefined();
      expect(session?.user_id).toBe(account.id);
      expect(typeof session?.id).toBe('string');
      expect(typeof session?.token).toBe('string');
      expect(String(session?.id).length).toBeGreaterThan(0);
      expect(String(session?.token).length).toBeGreaterThan(0);
      expect(session?.ip_address).toBe(firstClientAddress);
      expect(session?.user_agent).toBe('vitest-auth');
    }

    const ttlRows = await queryRows(
      'SELECT extract(epoch FROM (expires_at - created_at)) AS ttl FROM sessions WHERE token = $1',
      [first.token],
    );
    expect(Math.abs(Number(ttlRows[0]?.ttl) - 43200)).toBeLessThanOrEqual(5);
  });

  it('does not slide the expiry or reissue the identifier on an authenticated request', async () => {
    const account = await createTestAdmin('session-sliding');
    const signIn = await attemptSignIn(account.email, account.password);

    expect(signIn.status).toBe('authenticated');
    if (signIn.status !== 'authenticated') {
      return;
    }
    const before = await readSessionByToken(signIn.token);
    const resolved = await resolveSession(signIn.token);
    const after = await readSessionByToken(signIn.token);

    expect(resolved).toMatchObject({
      status: 'authenticated',
      userId: account.id,
      email: account.email,
      sessionId: signIn.sessionId,
    });
    expect(after?.expires_at).toEqual(before?.expires_at);
    expect(after?.created_at).toEqual(before?.created_at);
    expect(after?.token).toBe(signIn.token);
  });

  it('rejects an unknown session token', async () => {
    const result = await resolveSession(`unknown-${randomUUID()}`);

    expect(result).toEqual({ status: 'anonymous' });
  });

  it('rejects an expired session', async () => {
    const account = await createTestAdmin('session-expired');
    const signIn = await attemptSignIn(account.email, account.password);

    expect(signIn.status).toBe('authenticated');
    if (signIn.status !== 'authenticated') {
      return;
    }
    await queryRows(
      "UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token = $1",
      [signIn.token],
    );

    expect(await resolveSession(signIn.token)).toEqual({ status: 'anonymous' });
  });

  it('revokes every session for the administrator on logout', async () => {
    const account = await createTestAdmin('session-logout');
    const first = await attemptSignIn(account.email, account.password);
    const second = await attemptSignIn(account.email, account.password);

    expect(first.status).toBe('authenticated');
    expect(second.status).toBe('authenticated');
    if (first.status !== 'authenticated' || second.status !== 'authenticated') {
      return;
    }
    await signOut(first.token);

    expect(await countSessionsForUser(account.id)).toBe(0);
    expect(await resolveSession(first.token)).toEqual({ status: 'anonymous' });
    expect(await resolveSession(second.token)).toEqual({ status: 'anonymous' });
  });

  it('rotates the session identifier after a password change', async () => {
    const account = await createTestAdmin('session-password-change');
    const original = await attemptSignIn(account.email, account.password);

    expect(original.status).toBe('authenticated');
    if (original.status !== 'authenticated') {
      return;
    }
    await setAdminPassword(TEST_DATABASE_URL, account.email, changedPassword);

    expect(await resolveSession(original.token)).toEqual({ status: 'anonymous' });
    expect(await attemptSignIn(account.email, account.password)).toEqual({ status: 'invalid' });
    const rotated = await attemptSignIn(account.email, changedPassword);
    expect(rotated.status).toBe('authenticated');
    if (rotated.status !== 'authenticated') {
      return;
    }
    expect(rotated.sessionId).not.toBe(original.sessionId);
    expect(rotated.token).not.toBe(original.token);
    expect(await countSessionsForUser(account.id)).toBe(1);
  });

  it('revokes every session when an administrator is disabled', async () => {
    const account = await createTestAdmin('session-disabled');
    const first = await attemptSignIn(account.email, account.password);
    const second = await attemptSignIn(account.email, account.password);

    expect(first.status).toBe('authenticated');
    expect(second.status).toBe('authenticated');
    if (first.status !== 'authenticated' || second.status !== 'authenticated') {
      return;
    }
    await setAdminDisabled(TEST_DATABASE_URL, account.email, true);

    expect(await countSessionsForUser(account.id)).toBe(0);
    expect(await resolveSession(first.token)).toEqual({ status: 'anonymous' });
    expect(await resolveSession(second.token)).toEqual({ status: 'anonymous' });
    expect(await attemptSignIn(account.email, account.password)).toEqual({ status: 'invalid' });
  });

  it('keeps another administrator signed in when one is disabled', async () => {
    const disabledAccount = await createTestAdmin('session-disabled-one');
    const otherAccount = await createTestAdmin('session-enabled-other');
    const disabledSession = await attemptSignIn(disabledAccount.email, disabledAccount.password);
    const otherSession = await attemptSignIn(otherAccount.email, otherAccount.password);

    expect(disabledSession.status).toBe('authenticated');
    expect(otherSession.status).toBe('authenticated');
    if (disabledSession.status !== 'authenticated' || otherSession.status !== 'authenticated') {
      return;
    }
    await setAdminDisabled(TEST_DATABASE_URL, disabledAccount.email, true);

    expect(await resolveSession(disabledSession.token)).toEqual({ status: 'anonymous' });
    expect(await resolveSession(otherSession.token)).toMatchObject({
      status: 'authenticated',
      userId: otherAccount.id,
    });
  });
});

describe('database-backed login throttling', () => {
  it('allows the correct password after four failures', async () => {
    const account = await createTestAdmin('throttle-four');

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(await attemptSignIn(account.email, wrongPassword)).toEqual({ status: 'invalid' });
    }
    expect(await attemptSignIn(account.email, account.password)).toMatchObject({
      status: 'authenticated',
    });
  });

  it('rejects the sixth attempt after five failures in the window', async () => {
    const account = await createTestAdmin('throttle-five');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await attemptSignIn(account.email, wrongPassword)).toEqual({ status: 'invalid' });
    }
    expect(await attemptSignIn(account.email, account.password)).toEqual({ status: 'throttled' });
  });

  it('normalises email case and whitespace in the failure window', async () => {
    const account = await createTestAdmin('throttle-normalised');
    const mixedCaseEmail = `  ${account.email.toUpperCase()}  `;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await attemptSignIn(mixedCaseEmail, wrongPassword)).toEqual({ status: 'invalid' });
    }
    expect(await attemptSignIn(account.email, account.password)).toEqual({ status: 'throttled' });
  });

  it('does not throttle a different account from the same address', async () => {
    const throttledAccount = await createTestAdmin('throttle-account-one');
    const otherAccount = await createTestAdmin('throttle-account-two');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await attemptSignIn(throttledAccount.email, wrongPassword)).toEqual({
        status: 'invalid',
      });
    }
    expect(await attemptSignIn(otherAccount.email, otherAccount.password)).toMatchObject({
      status: 'authenticated',
    });
  });

  it('does not throttle the same account from a different address', async () => {
    const account = await createTestAdmin('throttle-address');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await attemptSignIn(account.email, wrongPassword)).toEqual({ status: 'invalid' });
    }
    expect(await attemptSignIn(account.email, account.password, secondClientAddress)).toMatchObject(
      { status: 'authenticated' },
    );
  });

  it('does not throttle after the fifteen-minute window has passed', async () => {
    const account = await createTestAdmin('throttle-window');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await attemptSignIn(account.email, wrongPassword)).toEqual({ status: 'invalid' });
    }
    await queryRows(
      "UPDATE login_failures SET window_started_at = now() - interval '901 seconds' WHERE throttle_key = $1",
      [loginThrottleKey(account.email, firstClientAddress)],
    );

    expect(await attemptSignIn(account.email, account.password)).toMatchObject({
      status: 'authenticated',
    });
  });

  it('stores the failure count and window start for the key', async () => {
    const account = await createTestAdmin('throttle-storage');

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await attemptSignIn(account.email, wrongPassword)).toEqual({ status: 'invalid' });
    }
    const window = await readFailureWindow(account.email, firstClientAddress);

    expect(window).toBeDefined();
    expect(Number(window?.failure_count)).toBe(3);
    const startedAt = new Date(String(window?.window_started_at)).getTime();
    expect(Math.abs(Date.now() - startedAt)).toBeLessThanOrEqual(60_000);
  });
});

describe('generic authentication responses', () => {
  it('returns the same result for an unknown account and a wrong password', async () => {
    const account = await createTestAdmin('generic-response');
    const unknownAccount = await attemptSignIn(uniqueEmail('missing-account'), wrongPassword);
    const wrongAccountPassword = await attemptSignIn(account.email, wrongPassword);

    expect(unknownAccount).toEqual({ status: 'invalid' });
    expect(wrongAccountPassword).toEqual(unknownAccount);
  });

  it('returns the same result for a disabled account and a wrong password', async () => {
    const account = await createTestAdmin('generic-disabled');
    await setAdminDisabled(TEST_DATABASE_URL, account.email, true);

    const disabled = await attemptSignIn(account.email, account.password);
    const wrong = await attemptSignIn(account.email, wrongPassword);

    expect(disabled).toEqual({ status: 'invalid' });
    expect(wrong).toEqual(disabled);
    expect(await countSessionsForUser(account.id)).toBe(0);
  });
});

describe('security audit events', () => {
  it('audits a successful sign-in without secrets', async () => {
    const account = await createTestAdmin('audit-sign-in');
    const before = await countAuditEvents();
    const result = await attemptSignIn(account.email, account.password);

    expect(result.status).toBe('authenticated');
    if (result.status !== 'authenticated') {
      return;
    }
    const configuredSecret = process.env.BETTER_AUTH_SECRET;
    const secrets = [
      account.password,
      result.token,
      TEST_DATABASE_URL,
      ...(configuredSecret ? [configuredSecret] : []),
    ];
    await expectAuditRecorded(before, secrets);
  });

  it('audits a failed sign-in without secrets', async () => {
    await createTestAdmin('audit-failed');
    const before = await countAuditEvents();

    expect(await attemptSignIn(uniqueEmail('audit-missing'), wrongPassword)).toEqual({
      status: 'invalid',
    });
    await expectAuditRecorded(before, [wrongPassword, TEST_DATABASE_URL]);
  });

  it('audits a throttled sign-in without secrets', async () => {
    const account = await createTestAdmin('audit-throttled');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await attemptSignIn(account.email, wrongPassword)).toEqual({ status: 'invalid' });
    }
    const before = await countAuditEvents();

    expect(await attemptSignIn(account.email, account.password)).toEqual({ status: 'throttled' });
    await expectAuditRecorded(before, [account.password, TEST_DATABASE_URL]);
  });

  it('audits logout without secrets', async () => {
    const account = await createTestAdmin('audit-logout');
    const result = await attemptSignIn(account.email, account.password);

    expect(result.status).toBe('authenticated');
    if (result.status !== 'authenticated') {
      return;
    }
    const before = await countAuditEvents();
    await signOut(result.token);

    await expectAuditRecorded(before, [result.token, TEST_DATABASE_URL]);
  });

  it('audits a password change without secrets', async () => {
    const account = await createTestAdmin('audit-password-change');
    const before = await countAuditEvents();
    await setAdminPassword(TEST_DATABASE_URL, account.email, changedPassword);

    await expectAuditRecorded(before, [account.password, changedPassword, TEST_DATABASE_URL]);
  });

  it('audits disabling an administrator without secrets', async () => {
    const account = await createTestAdmin('audit-disable');
    const before = await countAuditEvents();
    await setAdminDisabled(TEST_DATABASE_URL, account.email, true);

    await expectAuditRecorded(before, [account.password, TEST_DATABASE_URL]);
  });
});

describe('operator administrator operations', () => {
  it('creates an enabled administrator who can sign in', async () => {
    const account = await createTestAdmin('operator-create');

    expect(typeof account.id).toBe('string');
    expect(account.id.length).toBeGreaterThan(0);
    expect(await attemptSignIn(account.email, account.password)).toMatchObject({
      status: 'authenticated',
    });
  });

  it('changes the password and rejects the previous password', async () => {
    const account = await createTestAdmin('operator-password');

    await setAdminPassword(TEST_DATABASE_URL, account.email, changedPassword);

    expect(await attemptSignIn(account.email, account.password)).toEqual({ status: 'invalid' });
    expect(await attemptSignIn(account.email, changedPassword)).toMatchObject({
      status: 'authenticated',
    });
  });

  it('disables an administrator and rejects their password', async () => {
    const account = await createTestAdmin('operator-disable');

    await setAdminDisabled(TEST_DATABASE_URL, account.email, true);

    expect(await attemptSignIn(account.email, account.password)).toEqual({ status: 'invalid' });
  });
});
