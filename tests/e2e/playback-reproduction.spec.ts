import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_DURATION_LABEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  PUBLISHED_YOUTUBE_ID,
  STRAP_TAG,
  UPPER_BODY_TAG,
} from '../../src/lib/catalog-fixture';

const routinePath = `/routines/${PUBLISHED_ROUTINE_ID}`;
const sourceUrl = `https://www.youtube.com/watch?v=${PUBLISHED_YOUTUBE_ID}`;
const neverReadyPlayerDocument = '<!doctype html><html><body>Player</body></html>';
const legacyTimeoutWait = 6000;

function playControl(page: Page): Locator {
  return page.getByRole('button', { name: 'Play video' });
}

function retryControl(page: Page): Locator {
  return page.getByRole('button', { name: 'Retry playback' });
}

function playerFrame(page: Page): Locator {
  return page.locator('iframe');
}

function loadingStatus(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: /loading/i });
}

function playbackError(page: Page): Locator {
  return page.getByRole('alert').filter({ hasText: 'The video player could not start.' });
}

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function openNeverReadyRoutine(page: Page): Promise<void> {
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: neverReadyPlayerDocument }),
  );
  const response = await page.goto(routinePath);
  expect(response?.status()).toBe(200);
  await page.waitForLoadState('networkidle');
}

test('keeps the never-ready player loading after the facade click without a timeout error', async ({
  page,
}) => {
  const pageErrors = collectPageErrors(page);
  await openNeverReadyRoutine(page);
  await expect(playerFrame(page)).toHaveCount(0);
  await expect(playControl(page)).toBeVisible();
  await playControl(page).click();
  await expect(playerFrame(page)).toHaveCount(1);
  await page.waitForTimeout(legacyTimeoutWait);
  await expect(loadingStatus(page)).toBeVisible();
  await expect(playbackError(page)).toHaveCount(0);
  await expect(retryControl(page)).toHaveCount(0);
  await expect(playerFrame(page)).toHaveCount(1);

  const main = page.getByRole('main');
  await expect(main).toContainText(PUBLISHED_ROUTINE_TITLE);
  await expect(main).toContainText(PUBLISHED_ROUTINE_CHANNEL);
  await expect(main).toContainText(PUBLISHED_ROUTINE_DURATION_LABEL);
  await expect(main).toContainText(UPPER_BODY_TAG.name);
  await expect(main).toContainText(STRAP_TAG.name);

  const sourceLink = page.locator(`a[href="${sourceUrl}"]`);
  await expect(sourceLink).toBeVisible();
  await expect(sourceLink).toHaveText('View original on YouTube');
  expect(pageErrors).toEqual([]);
});

test('keeps discovery, routine detail and daily selection usable while the player is stuck and loading', async ({
  page,
}) => {
  const pageErrors = collectPageErrors(page);
  await openNeverReadyRoutine(page);
  await playControl(page).click();
  await expect(playerFrame(page)).toHaveCount(1);
  await page.waitForTimeout(legacyTimeoutWait);
  await expect(loadingStatus(page)).toBeVisible();
  await expect(playbackError(page)).toHaveCount(0);

  const primaryNavigation = page.getByRole('navigation', { name: 'Primary' });
  await primaryNavigation.getByRole('link', { name: 'Freeflow' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Routine catalog', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: PUBLISHED_ROUTINE_TITLE })).toBeVisible();

  await primaryNavigation.getByRole('link', { name: 'Daily' }).click();

  await expect(page).toHaveURL(/\/daily$/);
  await expect(page.getByRole('heading', { name: 'Daily routine', level: 1 })).toBeVisible();
  await expect(
    page.getByText(/page not found|internal server error|something went wrong/i),
  ).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
