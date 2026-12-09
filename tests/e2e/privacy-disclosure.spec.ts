import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const PRIVACY_PATH = '/privacy/data-request';
const PRODUCT_KEYS = [
  'freeflow:favourites',
  'freeflow:preferences',
  'freeflow:daily-selection',
  'freeflow:recommendation-history',
];
const ROUTINE_ID = '33333333-3333-4333-8333-333333333333';
const SEEDED_PRODUCT_KEYS: Record<string, string> = {
  'freeflow:favourites': JSON.stringify({
    version: 1,
    entries: [{ id: ROUTINE_ID, title: 'Synthetic Favourite', channel: 'Synthetic Channel' }],
  }),
  'freeflow:preferences': JSON.stringify({
    version: 1,
    value: { body: [], discipline: [], level: [], equipment: [], duration: [], channel: [] },
  }),
  'freeflow:daily-selection': JSON.stringify({
    version: 1,
    value: { date: '2026-12-07', preferencesKey: '{}', routineId: ROUTINE_ID },
  }),
  'freeflow:recommendation-history': JSON.stringify({ version: 1, entries: [ROUTINE_ID] }),
  'unrelated-app-key': 'keep-me',
};

function clearDataControl(page: Page): Locator {
  return page
    .getByRole('button', { name: /clear my data/i })
    .or(page.getByRole('link', { name: /clear my data/i }));
}

function privacyMain(page: Page): Locator {
  return page.getByRole('main');
}

async function seedAndBlockStorage(page: Page): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      window.localStorage.setItem(key, value);
    }
    Storage.prototype.setItem = function () {
      throw new DOMException('full', 'QuotaExceededError');
    };
  }, SEEDED_PRODUCT_KEYS);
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

async function remainingStorage(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => Object.fromEntries(Object.entries(window.localStorage)));
}

test('explains every product-owned browser key and that no account is needed', async ({ page }) => {
  const response = await page.goto(PRIVACY_PATH);
  expect(response?.status()).toBe(200);

  const main = privacyMain(page);
  await expect(main).toBeVisible();
  for (const key of PRODUCT_KEYS) {
    await expect(main).toContainText(key);
  }
  await expect(main).toContainText(/browser/i);
  await expect(main).toContainText(/(?:no|without)[^.]{0,60}(?:account|sign[- ]in|login)/i);
});

test('discloses Google and YouTube requests with privacy-enhanced playback', async ({ page }) => {
  const response = await page.goto(PRIVACY_PATH);
  expect(response?.status()).toBe(200);

  const main = privacyMain(page);
  await expect(main).toContainText(/Google/i);
  await expect(main).toContainText(/YouTube/i);
  await expect(main).toContainText('youtube-nocookie.com');
  await expect(main).toContainText(/privacy[- ]enhanced/i);
});

test('states that no custom product analytics or telemetry is used', async ({ page }) => {
  const response = await page.goto(PRIVACY_PATH);
  expect(response?.status()).toBe(200);

  const main = privacyMain(page);
  await expect(main).toContainText(
    /no custom[^.]{0,80}(?:analytics|telemetry)|(?:does not|doesn't|never)[^.]{0,50}(?:use|include)[^.]{0,50}(?:analytics|telemetry)/i,
  );
  await expect(main).toContainText(/analytics/i);
  await expect(main).toContainText(/telemetry/i);
});

test('discloses server-side operational error reporting and its exclusions', async ({ page }) => {
  const response = await page.goto(PRIVACY_PATH);
  expect(response?.status()).toBe(200);

  const section = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: /analytics and telemetry/i }) });
  await expect(section).toBeVisible();
  await expect(section).toContainText(/Sentry|error reporting/i);
  await expect(section).toContainText(/server[- ]side/i);
  await expect(section).toContainText(/errors?/i);
  for (const excluded of [
    /preferences/i,
    /favourites/i,
    /daily selection/i,
    /recommendation history/i,
    /search (?:text|terms?|queries)/i,
    /cookies?/i,
    /account details?|admin (?:account|details)/i,
  ]) {
    await expect(section).toContainText(excluded);
  }
  await expect(section).toContainText(
    /no session replay|does not (?:record|collect) session replay/i,
  );
  await expect(section).toContainText(/no profiling|does not profile/i);
  await expect(section).toContainText(
    /no custom (?:product )?analytics|does not (?:use|include) custom (?:product )?analytics/i,
  );
});

test('states that installation adds no offline catalog or offline video', async ({ page }) => {
  const response = await page.goto(PRIVACY_PATH);
  expect(response?.status()).toBe(200);

  const main = privacyMain(page);
  await expect(main).toContainText(/install/i);
  await expect(main).toContainText(
    /offline[^.]{0,100}(?:catalog|video)|(?:catalog|video)[^.]{0,100}offline/i,
  );
  await expect(main).toContainText(
    /(?:no|not|doesn't|does not)[^.]{0,140}offline|offline[^.]{0,140}(?:no|not|doesn't|does not)/i,
  );
});

test('Clear my data removes every named product key, keeps unrelated storage and sends no request', async ({
  page,
}) => {
  const response = await page.goto(PRIVACY_PATH);
  expect(response?.status()).toBe(200);

  const main = privacyMain(page);
  for (const key of PRODUCT_KEYS) {
    await expect(main).toContainText(key);
  }

  await page.evaluate((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      window.localStorage.setItem(key, value);
    }
  }, SEEDED_PRODUCT_KEYS);

  const mutations: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      mutations.push(`${request.method()} ${request.url()}`);
    }
  });

  await clearDataControl(page).click();

  await expect(page.getByRole('status').filter({ hasText: /clear/i })).toBeVisible();

  const remaining = await remainingStorage(page);
  for (const key of PRODUCT_KEYS) {
    expect(remaining[key]).toBeUndefined();
  }
  expect(remaining['unrelated-app-key']).toBe('keep-me');
  expect(mutations).toEqual([]);
});

test('Clear my data still removes persisted keys when full storage forces the memory fallback', async ({
  page,
}) => {
  await seedAndBlockStorage(page);

  const response = await page.goto(PRIVACY_PATH);
  expect(response?.status()).toBe(200);

  const main = privacyMain(page);
  for (const key of PRODUCT_KEYS) {
    await expect(main).toContainText(key);
  }
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /cannot be saved|not be saved|storage[^.]*unavailable/i }),
  ).toBeVisible();

  await clearDataControl(page).click();

  await expect(page.getByRole('status').filter({ hasText: /clear/i })).toBeVisible();

  const remaining = await remainingStorage(page);
  for (const key of PRODUCT_KEYS) {
    expect(remaining[key]).toBeUndefined();
  }
  expect(remaining['unrelated-app-key']).toBe('keep-me');
});

test('the privacy disclosure and clear control meet the narrow-viewport, focus and axe baseline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const response = await page.goto(PRIVACY_PATH);
  expect(response?.status()).toBe(200);

  const main = privacyMain(page);
  await expect(main).toContainText('freeflow:favourites');
  await expect(main).toContainText('freeflow:preferences');

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  const clear = clearDataControl(page);
  await expect(clear).toBeVisible();
  const box = await clear.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);

  await tabUntilFocused(page, clear);
  await expect(clear).toBeFocused();
  expect(await hasVisibleFocus(clear)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: /clear/i })).toBeVisible();
});
