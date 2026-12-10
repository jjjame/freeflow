import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const journal = JSON.parse(
  readFileSync(new URL('../../drizzle/meta/_journal.json', import.meta.url), 'utf8'),
) as { entries: Array<{ when: number }> };
const expectedRevision = Math.max(...journal.entries.map((entry) => entry.when));
const securedPaths = ['/', '/health/live', '/health/ready', '/health/version'];

function directiveSources(policy: string, name: string): string[] {
  const directive = policy
    .split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name} `));
  if (!directive) {
    return [];
  }
  return directive.split(/\s+/).slice(1);
}

test('liveness route reports process liveness', async ({ page }) => {
  const response = await page.goto('/health/live');

  expect(response?.status()).toBe(200);
  expect(await response?.text()).toBe('ok');
});

test('readiness route reports database and revision readiness', async ({ page }) => {
  const response = await page.goto('/health/ready');

  expect(response?.status()).toBe(200);
  const body = (await response?.json()) as {
    status?: string;
    expectedRevision?: number;
    appliedRevision?: number;
  };
  expect(body).toMatchObject({
    status: 'ready',
    expectedRevision,
    appliedRevision: expectedRevision,
  });
});

test('version route reports the build revision and nullable deployment identity', async ({
  page,
}) => {
  const response = await page.goto('/health/version');

  expect(response?.status()).toBe(200);
  const body = (await response?.json()) as {
    branch?: unknown;
    commit?: unknown;
    expectedRevision?: unknown;
  };
  expect(body.expectedRevision).toBe(expectedRevision);
  expect(body).toHaveProperty('branch', null);
  expect(body).toHaveProperty('commit', null);
});

test('secured responses carry the approved security headers', async ({ page }) => {
  for (const path of securedPaths) {
    const response = await page.goto(path);
    const headers = response?.headers() ?? {};
    const contentSecurityPolicy = headers['content-security-policy'] ?? '';
    const permissionsPolicy = headers['permissions-policy'] ?? '';

    expect(response?.status()).toBe(200);
    expect(contentSecurityPolicy).toContain("default-src 'self'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(permissionsPolicy).toContain('camera=()');
    expect(permissionsPolicy).toContain('microphone=()');
    expect(permissionsPolicy).toContain('geolocation=()');
  }
});

test('page scripts use a nonce without inline script permissions', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });

  const response = await page.goto('/');
  const contentSecurityPolicy = response?.headers()['content-security-policy'] ?? '';
  const scriptSources = directiveSources(contentSecurityPolicy, 'script-src');
  const nonceSource = scriptSources.find((source) => source.startsWith("'nonce-"));
  const nonceMatch = /^'nonce-(.+)'$/.exec(nonceSource ?? '');
  const nonce = nonceMatch?.[1] ?? '';

  expect(response?.status()).toBe(200);
  expect(scriptSources).not.toContain("'unsafe-inline'");
  expect(nonce).not.toBe('');
  const html = (await response?.text()) ?? '';
  expect(html).toContain(`nonce="${nonce}"`);
  expect(consoleErrors.filter((error) => error.includes('Content Security Policy'))).toEqual([]);
});

test('omits strict transport security outside production', async ({ page }) => {
  for (const path of securedPaths) {
    const response = await page.goto(path);

    expect(response?.status()).toBe(200);
    expect(response?.headers()['strict-transport-security']).toBeUndefined();
  }
});
