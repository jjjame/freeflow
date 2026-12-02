import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  DRAFT_ROUTINE_CHANNEL,
  DRAFT_ROUTINE_DURATION_LABEL,
  DRAFT_ROUTINE_DURATION_SECONDS,
  DRAFT_ROUTINE_ID,
  DRAFT_ROUTINE_TITLE,
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_DURATION_LABEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
} from '../../src/lib/catalog-fixture';

test('catalog lists only the published routine with exact values', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  const body = (await response?.text()) ?? '';
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  const entries = page.getByRole('main').getByRole('listitem');
  await expect(entries).toHaveCount(1);
  const entry = entries.first();
  await expect(entry).toContainText(PUBLISHED_ROUTINE_TITLE);
  await expect(entry).toContainText(PUBLISHED_ROUTINE_CHANNEL);
  await expect(entry).toContainText(PUBLISHED_ROUTINE_DURATION_LABEL);
  const routineLink = entry.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE });
  await expect(routineLink).toHaveAttribute('href', `/routines/${PUBLISHED_ROUTINE_ID}`);
  await expect(page.getByText(DRAFT_ROUTINE_TITLE)).toHaveCount(0);
  expect(body).not.toContain(DRAFT_ROUTINE_TITLE);
  expect(body).not.toContain(DRAFT_ROUTINE_CHANNEL);
});

test('opens the published routine detail from its stable UUID', async ({ page }) => {
  const response = await page.goto(`/routines/${PUBLISHED_ROUTINE_ID}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  const main = page.getByRole('main');
  await expect(main).toContainText(PUBLISHED_ROUTINE_TITLE);
  await expect(main).toContainText(PUBLISHED_ROUTINE_CHANNEL);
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
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press('Tab');
    if (await routineLink.evaluate((element) => element === document.activeElement)) {
      break;
    }
  }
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
