import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  DRAFT_ROUTINE_CHANNEL,
  DRAFT_ROUTINE_DURATION_LABEL,
  DRAFT_ROUTINE_DURATION_SECONDS,
  DRAFT_ROUTINE_ID,
  DRAFT_ROUTINE_TITLE,
  NON_PUBLIC_ROUTINES,
  PUBLIC_ROUTINE_ORDER,
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_DURATION_LABEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
} from '../../src/lib/catalog-fixture';

async function tabUntilFocused(page: Page, target: Locator, maximumSteps = 40): Promise<void> {
  for (let step = 0; step < maximumSteps; step += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
  }
}

test('catalog first page lists eligible routines with exact published values', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  const body = (await response?.text()) ?? '';
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  const entries = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.locator('a[href^="/routines/"]') });
  await expect(entries).toHaveCount(24);
  const links = page.getByRole('main').locator('a[href^="/routines/"]');
  await expect(links).toHaveCount(24);
  const hrefs = await links.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href')),
  );
  expect(hrefs).toEqual(PUBLIC_ROUTINE_ORDER.slice(0, 24).map((id) => `/routines/${id}`));
  const publishedEntry = entries.filter({ hasText: PUBLISHED_ROUTINE_TITLE });
  await expect(publishedEntry).toContainText(PUBLISHED_ROUTINE_CHANNEL);
  await expect(publishedEntry).toContainText(PUBLISHED_ROUTINE_DURATION_LABEL);
  const routineLink = publishedEntry.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE });
  await expect(routineLink).toHaveAttribute('href', `/routines/${PUBLISHED_ROUTINE_ID}`);
  for (const routine of NON_PUBLIC_ROUTINES) {
    await expect(page.getByText(routine.title)).toHaveCount(0);
    expect(body).not.toContain(routine.title);
  }
  expect(body).not.toContain(DRAFT_ROUTINE_CHANNEL);
});

test('opens the published routine detail from its stable UUID', async ({ page }) => {
  const response = await page.goto(`/routines/${PUBLISHED_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  const main = page.getByRole('main');
  await expect(main).toContainText(PUBLISHED_ROUTINE_TITLE);
  await expect(main).toContainText(PUBLISHED_ROUTINE_CHANNEL);
  await expect(main).toContainText(PUBLISHED_ROUTINE_DURATION_LABEL);
});

const detailDurationCases = [
  {
    id: 'b1000000-0000-4000-8000-000000000600',
    duration: '10:00',
  },
  {
    id: 'b1000000-0000-4000-8000-000000003599',
    duration: '59:59',
  },
  {
    id: 'b1000000-0000-4000-8000-000000003600',
    duration: '1:00:00',
  },
];

for (const detailDurationCase of detailDurationCases) {
  test(`shows the exact source duration ${detailDurationCase.duration} on the detail page`, async ({
    page,
  }) => {
    const response = await page.goto(`/routines/${detailDurationCase.id}`);
    expect(response?.status()).toBe(200);
    const main = page.getByRole('main');
    await expect(main).toContainText(detailDurationCase.duration);
    await expect(main).toContainText('Boundary Range Studio');
  });
}

test('cards keep the exact source duration while a duration range is selected', async ({
  page,
}) => {
  const response = await page.goto('/?duration=20-30');
  expect(response?.status()).toBe(200);
  const entries = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.locator('a[href^="/routines/"]') });
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText('Zzz Duration Boundary 1200 Seconds');
  await expect(entries.first()).toContainText('20:00');
  await expect(entries.nth(1)).toContainText('Zzz Duration Boundary 1799 Seconds');
  await expect(entries.nth(1)).toContainText('29:59');
});

test('returns a generic not-found for the draft routine UUID', async ({ page }) => {
  const response = await page.goto(`/routines/${DRAFT_ROUTINE_ID}`);
  expect(response?.status()).toBe(404);
  const body = (await response?.text()) ?? '';
  const main = page.getByRole('main');
  await expect(main).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(main).not.toContainText(String(DRAFT_ROUTINE_DURATION_SECONDS));
  expect(body).not.toContain(DRAFT_ROUTINE_TITLE);
  expect(body).not.toContain(DRAFT_ROUTINE_CHANNEL);
  expect(body).not.toContain(DRAFT_ROUTINE_DURATION_LABEL);
});

test('reaches the routine detail with keyboard navigation', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  const routineLink = page.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE });
  await expect(routineLink).toBeVisible();
  await tabUntilFocused(page, routineLink, 160);
  await expect(routineLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/routines/${PUBLISHED_ROUTINE_ID}$`));
  await expect(page.getByRole('heading', { level: 1 })).toContainText(PUBLISHED_ROUTINE_TITLE);
});

test('catalog exposes the required landmarks', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeVisible();
});

test('catalog page has no axe accessibility violations', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('catalog remains usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE })).toBeVisible();
});

test('detail page has no axe accessibility violations', async ({ page }) => {
  const response = await page.goto(`/routines/${PUBLISHED_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
