import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  DRAFT_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  UNAVAILABLE_ROUTINE_ID,
  UNAVAILABLE_ROUTINE_TITLE,
  UNPUBLISHED_ROUTINE_ID,
  UNPUBLISHED_ROUTINE_TITLE,
} from '../../src/lib/catalog-fixture';

const routinePath = `/routines/${PUBLISHED_ROUTINE_ID}`;
const unavailablePath = `/routines/${UNAVAILABLE_ROUTINE_ID}`;
const unpublishedPath = `/routines/${UNPUBLISHED_ROUTINE_ID}`;
const failureTerm = /could not|couldn't|did not|didn't|failed|blocked|denied|unavailable/i;

type ClipboardBehaviour = 'success' | 'reject' | 'reject-after-success' | 'absent';

function shareControl(page: Page): Locator {
  return page.getByRole('button', { name: /share/i });
}

function liveRegions(page: Page): Locator {
  return page.locator('[role="status"], [role="alert"]');
}

function shareUrlField(page: Page): Locator {
  return page.getByRole('textbox').and(page.locator('[readonly]'));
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

async function expectVisibleFocus(target: Locator): Promise<void> {
  const styles = await target.evaluate((element) => {
    const computed = getComputedStyle(element);
    return { outlineStyle: computed.outlineStyle, outlineWidth: computed.outlineWidth };
  });
  expect(styles.outlineStyle).not.toBe('none');
  expect(styles.outlineWidth).not.toBe('0px');
}

async function stubNativeShare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        const store = window as unknown as { __shareData?: ShareData; __shareCalls?: number };
        store.__shareData = data;
        store.__shareCalls = (store.__shareCalls ?? 0) + 1;
      },
    });
  });
}

async function stubClipboard(page: Page, behaviour: ClipboardBehaviour): Promise<void> {
  await page.addInitScript((mode: ClipboardBehaviour) => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    if (mode === 'absent') {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      return;
    }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          const store = window as unknown as { __copiedText?: string; __clipboardCalls?: number };
          store.__copiedText = text;
          store.__clipboardCalls = (store.__clipboardCalls ?? 0) + 1;
          const shouldReject =
            mode === 'reject' || (mode === 'reject-after-success' && store.__clipboardCalls > 1);
          if (shouldReject) {
            throw new Error('clipboard denied');
          }
        },
      },
    });
  }, behaviour);
}

async function openRoutine(page: Page, path = routinePath): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await expect(shareControl(page)).toBeVisible();
}

async function readSharedData(page: Page): Promise<ShareData | undefined> {
  return page.evaluate(() => (window as unknown as { __shareData?: ShareData }).__shareData);
}

async function readShareCalls(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as { __shareCalls?: number }).__shareCalls ?? 0,
  );
}

async function readCopiedText(page: Page): Promise<string | undefined> {
  return page.evaluate(() => (window as unknown as { __copiedText?: string }).__copiedText);
}

test('native sharing receives only the canonical routine URL and title', async ({ page }) => {
  await stubNativeShare(page);
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('freeflow:favourites', '["synthetic-favourite"]');
    localStorage.setItem('freeflow:preferences', '{"theme":"synthetic-preference"}');
    localStorage.setItem('freeflow:recommendation-history', '["synthetic-history"]');
    localStorage.setItem('unrelated-app-key', 'keep-me');
  });
  await openRoutine(page);
  const canonicalUrl = new URL(routinePath, page.url()).toString();
  const pageUrlBefore = page.url();
  await shareControl(page).click();
  await expect.poll(() => readShareCalls(page)).toBe(1);
  const shared = await readSharedData(page);
  expect(shared?.title).toBe(PUBLISHED_ROUTINE_TITLE);
  expect(shared?.url).toBe(canonicalUrl);
  expect(new URL(shared?.url ?? '').search).toBe('');
  expect(new URL(shared?.url ?? '').hash).toBe('');
  expect(Object.keys(shared ?? {}).sort()).toEqual(['title', 'url']);
  expect(JSON.stringify(shared ?? {})).not.toMatch(
    /synthetic|preferences|favourites|history|keep-me/i,
  );
  expect(page.url()).toBe(pageUrlBefore);
});

test('clipboard sharing copies the canonical URL, announces success and keeps focus on Share', async ({
  page,
}) => {
  await stubClipboard(page, 'success');
  await openRoutine(page);
  const canonicalUrl = new URL(routinePath, page.url()).toString();
  const share = shareControl(page);
  await tabUntilFocused(page, share);
  await expect(share).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => readCopiedText(page)).toBe(canonicalUrl);
  const announcement = liveRegions(page).filter({ hasText: /copied|clipboard/i });
  await expect(announcement).toBeVisible();
  await expect(announcement).not.toContainText(
    /could not|couldn't|did not|didn't|failed|blocked|denied|unavailable/i,
  );
  await expect(share).toBeFocused();
});

test('clipboard rejection shows the canonical URL and announces that copying did not happen', async ({
  page,
}) => {
  await stubClipboard(page, 'reject-after-success');
  await openRoutine(page);
  const canonicalUrl = new URL(routinePath, page.url()).toString();
  const share = shareControl(page);
  await share.click();
  const successAnnouncement = liveRegions(page).filter({ hasText: /copied|clipboard/i });
  await expect(successAnnouncement).toBeVisible();
  const successText = await successAnnouncement.innerText();
  await share.click();
  const selectable = shareUrlField(page);
  await expect(selectable).toBeVisible();
  await expect(selectable).toBeEnabled();
  await expect(selectable).toHaveValue(canonicalUrl);
  await expect(selectable).toHaveAccessibleName(/\S/);
  const failureAnnouncement = liveRegions(page).filter({ hasText: failureTerm });
  await expect(failureAnnouncement).toBeVisible();
  await expect(failureAnnouncement).toContainText(/cop(y|ied|ying)|clipboard/i);
  await expect(liveRegions(page).filter({ hasText: successText })).toHaveCount(0);
});

test('an unavailable clipboard API shows the canonical URL and announces the manual fallback', async ({
  page,
}) => {
  await stubClipboard(page, 'absent');
  await openRoutine(page);
  const canonicalUrl = new URL(routinePath, page.url()).toString();
  await shareControl(page).click();
  const selectable = shareUrlField(page);
  await expect(selectable).toBeVisible();
  await expect(selectable).toBeEnabled();
  await expect(selectable).toHaveValue(canonicalUrl);
  await expect(selectable).toHaveAccessibleName(/\S/);
  const failureAnnouncement = liveRegions(page).filter({ hasText: failureTerm });
  await expect(failureAnnouncement).toBeVisible();
  await expect(failureAnnouncement).toContainText(/cop(y|ied|ying)|clipboard/i);
});

test('the shared URL for a source-unavailable routine shows the unavailable state without a player', async ({
  page,
}) => {
  const response = await page.goto(unavailablePath);
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe(unavailablePath);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(UNAVAILABLE_ROUTINE_TITLE);
  await expect(liveRegions(page).filter({ hasText: /source.*unavailable/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /play/i })).toHaveCount(0);
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(0);
});

test('the shared URL for an unpublished routine returns a generic not-found without its metadata', async ({
  page,
}) => {
  const response = await page.goto(unpublishedPath);
  expect(response?.status()).toBe(404);
  expect(new URL(page.url()).pathname).toBe(unpublishedPath);
  const main = page.getByRole('main');
  await expect(main).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/not found/i);
  await expect(main).not.toContainText(UNPUBLISHED_ROUTINE_TITLE);
  await expect(main).not.toContainText(DRAFT_ROUTINE_CHANNEL);
  await expect(main).not.toContainText('10:20');
});

test('native sharing is keyboard operable and announces the outcome', async ({ page }) => {
  await stubNativeShare(page);
  await openRoutine(page);
  const share = shareControl(page);
  await tabUntilFocused(page, share);
  await expect(share).toBeFocused();
  await expectVisibleFocus(share);
  await page.keyboard.press('Enter');
  await expect.poll(() => readShareCalls(page)).toBe(1);
  await expect(liveRegions(page).filter({ hasText: /\S/ })).toBeVisible();
  await expect(share).toBeFocused();
});

test('clipboard sharing is keyboard operable and announces success', async ({ page }) => {
  await stubClipboard(page, 'success');
  await openRoutine(page);
  const canonicalUrl = new URL(routinePath, page.url()).toString();
  const share = shareControl(page);
  await tabUntilFocused(page, share);
  await expect(share).toBeFocused();
  await expectVisibleFocus(share);
  await page.keyboard.press('Space');
  await expect.poll(() => readCopiedText(page)).toBe(canonicalUrl);
  const announcement = liveRegions(page).filter({ hasText: /copied|clipboard/i });
  await expect(announcement).toBeVisible();
  await expect(share).toBeFocused();
});

test('the clipboard-failure fallback is keyboard reachable, accessible, touch sized and overflow free', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await stubClipboard(page, 'reject');
  await openRoutine(page);
  const canonicalUrl = new URL(routinePath, page.url()).toString();
  const share = shareControl(page);
  await tabUntilFocused(page, share);
  await expect(share).toBeFocused();
  await expectVisibleFocus(share);
  await page.keyboard.press('Enter');
  const selectable = shareUrlField(page);
  await expect(selectable).toBeVisible();
  await expect(selectable).toBeEnabled();
  await expect(selectable).toHaveValue(canonicalUrl);
  await expect(selectable).toHaveAccessibleName(/\S/);
  const failureAnnouncement = liveRegions(page).filter({ hasText: failureTerm });
  await expect(failureAnnouncement).toBeVisible();
  await expect(failureAnnouncement).toContainText(/cop(y|ied|ying)|clipboard/i);
  await expect(share).toBeFocused();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  await tabUntilFocused(page, selectable);
  await expect(selectable).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(selectable).not.toBeFocused();
  const box = await share.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  const overflowsHorizontally = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowsHorizontally).toBe(false);
});
