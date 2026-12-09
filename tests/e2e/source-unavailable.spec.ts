import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { formatDuration } from '../../src/lib/catalog';
import {
  DISABLED_ROUTINE_CHANNEL,
  DISABLED_ROUTINE_DURATION_LABEL,
  DISABLED_ROUTINE_ID,
  DISABLED_ROUTINE_TITLE,
  DRAFT_ROUTINE_CHANNEL,
  DRAFT_ROUTINE_DURATION_LABEL,
  DRAFT_ROUTINE_ID,
  DRAFT_ROUTINE_TITLE,
  HIPS_TAG,
  REVIEW_BEGINNER_TAG,
  REVIEW_MAT_TAG,
  REVIEW_MOBILITY_TAG,
  UNAVAILABLE_CHANNEL_ID,
  UNAVAILABLE_ROUTINE_CHANNEL,
  UNAVAILABLE_ROUTINE_DURATION_LABEL,
  UNAVAILABLE_ROUTINE_ID,
  UNAVAILABLE_ROUTINE_TITLE,
  UNPUBLISHED_ROUTINE_DURATION_SECONDS,
  UNPUBLISHED_ROUTINE_ID,
  UNPUBLISHED_ROUTINE_TITLE,
} from '../../src/lib/catalog-fixture';

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 200): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
}

function sourceUnavailableMessage(page: Page): Locator {
  return page
    .locator('[role="status"], [role="alert"]')
    .filter({ hasText: /source (?:is )?(?:currently )?unavailable/i });
}

test('renders a source-unavailable page at the published routine URL', async ({ page }) => {
  const response = await page.goto(`/routines/${UNAVAILABLE_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(UNAVAILABLE_ROUTINE_TITLE);
  const main = page.getByRole('main');
  await expect(main).toContainText(UNAVAILABLE_ROUTINE_CHANNEL);
  await expect(main).toContainText(UNAVAILABLE_ROUTINE_DURATION_LABEL);
  await expect(sourceUnavailableMessage(page)).toBeVisible();
});

test('replaces playback with the unavailable explanation while keeping editorial metadata', async ({
  page,
}) => {
  const response = await page.goto(`/routines/${UNAVAILABLE_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  const main = page.getByRole('main');
  await expect(main).toContainText(UNAVAILABLE_ROUTINE_TITLE);
  await expect(main).toContainText(UNAVAILABLE_ROUTINE_CHANNEL);
  await expect(main).toContainText(UNAVAILABLE_ROUTINE_DURATION_LABEL);
  await expect(main).toContainText(HIPS_TAG.name);
  await expect(main).toContainText(REVIEW_MOBILITY_TAG.name);
  await expect(main).toContainText(REVIEW_BEGINNER_TAG.name);
  await expect(main).toContainText(REVIEW_MAT_TAG.name);
  await expect(sourceUnavailableMessage(page)).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /play/i })).toHaveCount(0);
});

test('the source-unavailable page has no axe accessibility violations', async ({ page }) => {
  const response = await page.goto(`/routines/${UNAVAILABLE_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  await expect(sourceUnavailableMessage(page)).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('keeps the source-unavailable page keyboard reachable and usable on a narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const response = await page.goto(`/routines/${UNAVAILABLE_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  await expect(sourceUnavailableMessage(page)).toBeVisible();
  const mainLink = page.getByRole('main').getByRole('link').first();
  await expect(mainLink).toBeVisible();
  await tabUntilFocused(page, mainLink);
  await expect(mainLink).toBeFocused();
  const overflowsHorizontally = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowsHorizontally).toBe(false);
});

test('keeps the source-unavailable routine out of catalog and search results', async ({ page }) => {
  const search = await page.goto(`/?q=${encodeURIComponent(UNAVAILABLE_ROUTINE_TITLE)}`);
  expect(search?.status()).toBe(200);
  await expect(page.getByRole('link', { name: UNAVAILABLE_ROUTINE_TITLE })).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText(UNAVAILABLE_ROUTINE_TITLE);

  const catalog = await page.goto('/');
  expect(catalog?.status()).toBe(200);
  await expect(
    page.locator(`input[name="channel"][value="${UNAVAILABLE_CHANNEL_ID}"]`),
  ).toHaveCount(0);
  const body = (await catalog?.text()) ?? '';
  expect(body).not.toContain(UNAVAILABLE_ROUTINE_TITLE);
  expect(body).not.toContain(UNAVAILABLE_ROUTINE_CHANNEL);
});

const missingCases = [
  {
    label: 'draft',
    id: DRAFT_ROUTINE_ID,
    title: DRAFT_ROUTINE_TITLE,
    channel: DRAFT_ROUTINE_CHANNEL,
    duration: DRAFT_ROUTINE_DURATION_LABEL,
  },
  {
    label: 'unpublished',
    id: UNPUBLISHED_ROUTINE_ID,
    title: UNPUBLISHED_ROUTINE_TITLE,
    channel: DRAFT_ROUTINE_CHANNEL,
    duration: formatDuration(UNPUBLISHED_ROUTINE_DURATION_SECONDS),
  },
  {
    label: 'disabled-channel',
    id: DISABLED_ROUTINE_ID,
    title: DISABLED_ROUTINE_TITLE,
    channel: DISABLED_ROUTINE_CHANNEL,
    duration: DISABLED_ROUTINE_DURATION_LABEL,
  },
];

for (const missing of missingCases) {
  test(`returns a generic not-found for the ${missing.label} routine`, async ({ page }) => {
    const response = await page.goto(`/routines/${missing.id}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const body = (await response?.text()) ?? '';
    expect(body).not.toContain(missing.title);
    expect(body).not.toContain(missing.channel);
    expect(body).not.toContain(missing.duration);
  });
}

test('returns a generic not-found for an unknown routine UUID', async ({ page }) => {
  const response = await page.goto('/routines/00000000-0000-4000-8000-000000000000');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('main')).toBeVisible();
  const body = (await response?.text()) ?? '';
  expect(body).not.toContain('Free Flow Studio');
  expect(body).not.toContain('12:34');
});
