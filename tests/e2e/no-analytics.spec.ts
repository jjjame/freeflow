import { expect, test } from '@playwright/test';
import { PUBLISHED_ROUTINE_TITLE } from '../../src/lib/catalog-fixture';

const analyticsHosts = [
  'google-analytics.com',
  'googletagmanager.com',
  'plausible.io',
  'mixpanel.com',
  'segment.io',
  'segment.com',
  'amplitude.com',
  'posthog.com',
  'matomo.cloud',
];

test('installs no custom analytics tracker', async ({ page }) => {
  const requestedUrls: string[] = [];
  page.on('request', (request) => {
    requestedUrls.push(request.url());
  });
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE })).toBeVisible();
  const scriptElements = page.locator('script[src]');
  const scriptSources = await scriptElements.evaluateAll((scripts) =>
    scripts.map((script) => (script as HTMLScriptElement).src),
  );
  const analyticsRequests = [...requestedUrls, ...scriptSources].filter((url) =>
    analyticsHosts.some((host) => url.includes(host)),
  );
  expect(analyticsRequests).toEqual([]);
  const analyticsGlobals = await page.evaluate(() => {
    const names = ['gtag', 'dataLayer', 'plausible', 'mixpanel', 'analytics'];
    return names.filter((key) => key in globalThis);
  });
  expect(analyticsGlobals).toEqual([]);
});
