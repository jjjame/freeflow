import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  PUBLISHED_YOUTUBE_ID,
} from '../../src/lib/catalog-fixture';

const routinePath = `/routines/${PUBLISHED_ROUTINE_ID}`;
const embedOrigin = 'https://www.youtube-nocookie.com';
const embedPath = `/embed/${PUBLISHED_YOUTUBE_ID}`;
const blankPlayerDocument = '<!doctype html><html><body>Player</body></html>';

function onlineRequiredAlert(page: Page): Locator {
  return page.getByRole('alert').filter({ hasText: /catalog/i });
}

function retryConnectionControl(page: Page): Locator {
  return page.getByRole('button', { name: /retry connection/i });
}

function playerErrorAlert(page: Page): Locator {
  return page
    .getByRole('alert')
    .filter({ hasText: /player/i })
    .filter({ has: page.getByRole('button', { name: /retry/i }) });
}

async function setOffline(page: Page, offline: boolean): Promise<void> {
  await page.context().setOffline(offline);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(!offline);
}

async function openCatalog(page: Page): Promise<void> {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Routine catalog' })).toBeVisible();
}

async function stubPlayer(page: Page): Promise<void> {
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: blankPlayerDocument }),
  );
}

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 200): Promise<void> {
  if ((await target.count()) === 0) {
    return;
  }
  for (let step = 0; step < maximumSteps; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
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

test('offline catalog shows the online-required alert and advertises no offline cache', async ({
  page,
}) => {
  await openCatalog(page);
  await setOffline(page, true);

  const alert = onlineRequiredAlert(page);
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(/offline/i);
  await expect(alert).toContainText(/catalog/i);
  await expect(alert).toContainText(/video|playback/i);
  await expect(alert).toContainText(/internet connection|online|reconnect/i);
  await expect(alert).toContainText(
    /(?:not|isn't|aren't|unavailable)[^.]{0,120}offline|offline[^.]{0,120}(?:not|isn't|aren't|unavailable)/i,
  );
  await expect(retryConnectionControl(page)).toBeVisible();

  const cacheNames = await page.evaluate(() => caches.keys());
  expect(cacheNames).toEqual([]);
  const registrations = await page.evaluate(
    async () => (await navigator.serviceWorker.getRegistrations()).length,
  );
  expect(registrations).toBe(0);
});

test('retry while offline keeps the alert and announces that the visitor is still offline', async ({
  page,
}) => {
  await openCatalog(page);
  await setOffline(page, true);

  const alert = onlineRequiredAlert(page);
  await expect(alert).toBeVisible();

  await retryConnectionControl(page).click();

  await expect(alert).toBeVisible();
  const announcement = page
    .getByRole('status')
    .filter({ hasText: /still offline/i })
    .or(alert.filter({ hasText: /still offline/i }));
  await expect(announcement).toBeVisible();
});

test('returning connectivity removes the alert and announces that the visitor is online again', async ({
  page,
}) => {
  await openCatalog(page);
  await setOffline(page, true);
  await expect(onlineRequiredAlert(page)).toBeVisible();

  await setOffline(page, false);

  await expect(onlineRequiredAlert(page)).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: /online again|back online/i }),
  ).toBeVisible();
});

test('losing connectivity after play keeps the privacy-enhanced embed and shows a retryable player error', async ({
  page,
}) => {
  await stubPlayer(page);
  const youtubeRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('youtube')) {
      youtubeRequests.push(request.url());
    }
  });

  const response = await page.goto(routinePath);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PUBLISHED_ROUTINE_TITLE);
  expect(youtubeRequests).toEqual([]);

  await page.getByRole('button', { name: /play video/i }).click();

  const frame = page.locator('iframe');
  await expect(frame).toHaveCount(1);
  const embedSource = (await frame.getAttribute('src')) ?? '';
  expect(embedSource).not.toBe('');
  const embedUrl = new URL(embedSource);
  expect(embedUrl.origin).toBe(embedOrigin);
  expect(embedUrl.pathname).toBe(embedPath);

  await setOffline(page, true);

  await expect(onlineRequiredAlert(page)).toBeVisible();
  await expect(playerErrorAlert(page)).toBeVisible();
  await expect(frame).toHaveCount(1);
  expect(await frame.getAttribute('src')).toBe(embedSource);
});

test('retrying playback while offline keeps the player alert and announces that the visitor is still offline', async ({
  page,
}) => {
  await stubPlayer(page);

  const response = await page.goto(routinePath);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PUBLISHED_ROUTINE_TITLE);

  await page.getByRole('button', { name: /play video/i }).click();
  await expect(page.locator('iframe')).toHaveCount(1);

  await setOffline(page, true);

  const alert = playerErrorAlert(page);
  await expect(alert).toBeVisible();

  await alert.getByRole('button', { name: /retry playback/i }).click();

  await expect(alert).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /still offline/i })).toBeVisible();
});

test('catalog and offline states fit 375x667 with axe, touch-size retry and visible keyboard focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openCatalog(page);

  const catalogResults = await new AxeBuilder({ page }).analyze();
  expect(catalogResults.violations).toEqual([]);
  const catalogOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(catalogOverflow).toBeLessThanOrEqual(1);

  await setOffline(page, true);

  const alert = onlineRequiredAlert(page);
  await expect(alert).toBeVisible();

  const offlineResults = await new AxeBuilder({ page }).analyze();
  expect(offlineResults.violations).toEqual([]);
  const offlineOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(offlineOverflow).toBeLessThanOrEqual(1);

  const retry = retryConnectionControl(page);
  await expect(retry).toBeVisible();
  const box = await retry.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);

  await tabUntilFocused(page, retry);
  await expect(retry).toBeFocused();
  expect(await hasVisibleFocus(retry)).toBe(true);
  await page.keyboard.press('Enter');

  await expect(alert).toBeVisible();
  const announcement = page
    .getByRole('status')
    .filter({ hasText: /still offline/i })
    .or(alert.filter({ hasText: /still offline/i }));
  await expect(announcement).toBeVisible();
});
