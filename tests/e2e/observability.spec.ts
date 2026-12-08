import { expect, test, type Page } from '@playwright/test';
import {
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  PUBLISHED_YOUTUBE_ID,
} from '../../src/lib/catalog-fixture';

const routinePath = `/routines/${PUBLISHED_ROUTINE_ID}`;
const sourceUrl = `https://www.youtube.com/watch?v=${PUBLISHED_YOUTUBE_ID}`;
const embedOrigin = 'https://www.youtube-nocookie.com';
const embedPath = `/embed/${PUBLISHED_YOUTUBE_ID}`;

async function expectCatalog(page: Page): Promise<void> {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE })).toBeVisible();
}

test('browse and playback stay responsive while error telemetry is unreachable', async ({
  page,
}) => {
  test.slow();
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body>Player</body></html>',
    }),
  );

  await expectCatalog(page);

  const routineResponse = await page.goto(routinePath);
  expect(routineResponse?.status()).toBe(200);
  await expect(page.getByRole('main')).toContainText(PUBLISHED_ROUTINE_TITLE);
  await page.getByRole('button', { name: /play/i }).click();
  const frame = page.locator('iframe');
  await expect(frame).toHaveCount(1);
  const source = (await frame.getAttribute('src')) ?? '';
  expect(new URL(source).origin).toBe(embedOrigin);
  expect(new URL(source).pathname).toBe(embedPath);
  await expect(page.locator(`a[href="${sourceUrl}"]`)).toBeVisible();

  const started = performance.now();
  const errorResponse = await page.request.post('/admin/login', {
    headers: { 'content-type': 'application/json' },
    data: '{"probe":"synthetic"}',
  });
  const elapsed = performance.now() - started;
  expect(errorResponse.status()).toBe(500);
  const errorBody = await errorResponse.text();
  expect(errorBody).not.toContain('synthetic');
  expect(elapsed).toBeLessThan(3000);

  await expectCatalog(page);
});
