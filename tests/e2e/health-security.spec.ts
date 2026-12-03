import { expect, test } from '@playwright/test';

const expectedRevision = 1735689600000;
const securedPaths = ['/', '/health/live', '/health/ready', '/health/version'];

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

test('omits strict transport security outside production', async ({ page }) => {
  for (const path of securedPaths) {
    const response = await page.goto(path);

    expect(response?.status()).toBe(200);
    expect(response?.headers()['strict-transport-security']).toBeUndefined();
  }
});
