import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  INTERMEDIATE_TAG,
  PUBLISHED_ROUTINE_CHANNEL,
  PUBLISHED_ROUTINE_DURATION_LABEL,
  PUBLISHED_ROUTINE_ID,
  PUBLISHED_ROUTINE_TITLE,
  PUBLISHED_YOUTUBE_ID,
  STRAP_TAG,
  UPPER_BODY_TAG,
  YOGA_TAG,
} from '../../src/lib/catalog-fixture';

const routinePath = `/routines/${PUBLISHED_ROUTINE_ID}`;
const sourceUrl = `https://www.youtube.com/watch?v=${PUBLISHED_YOUTUBE_ID}`;
const embedOrigin = 'https://www.youtube-nocookie.com';
const appOrigin = 'http://127.0.0.1:4173';
const embedPath = `/embed/${PUBLISHED_YOUTUBE_ID}`;
const legacyTimeoutWait = 6000;

const blankPlayerDocument = '<!doctype html><html><body>Player</body></html>';

function playerErrorDocument(code: number): string {
  return `<!doctype html><script>setTimeout(() => parent.postMessage(JSON.stringify({ event: 'onError', info: ${code} }), '*'), 50)</script>`;
}

function playerReadyWithoutPlaybackDocument(): string {
  return `<!doctype html><script>setTimeout(() => parent.postMessage(JSON.stringify({ event: 'onReady' }), '*'), 50)</script>`;
}

async function stubPlayer(page: Page, body = blankPlayerDocument): Promise<void> {
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body }),
  );
}

async function openRoutine(page: Page, body = blankPlayerDocument): Promise<void> {
  await stubPlayer(page, body);
  const response = await page.goto(routinePath);
  expect(response?.status()).toBe(200);
}

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

function playControl(page: Page): Locator {
  return page.getByRole('button', { name: /play/i });
}

function shareControl(page: Page): Locator {
  return page.getByRole('button', { name: /share/i });
}

function retryControl(page: Page): Locator {
  return page.getByRole('button', { name: /retry/i });
}

function playerFrame(page: Page): Locator {
  return page.locator('iframe');
}

function playerAlert(page: Page): Locator {
  return page
    .getByRole('alert')
    .filter({ hasText: /player|playback|video|embedding|youtube/i });
}

function loadingStatus(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: /loading/i });
}

function sourceUnavailableStatus(page: Page): Locator {
  return page
    .getByRole('status')
    .filter({ hasText: /source (?:is )?(?:currently )?unavailable/i });
}

function editorialGroup(page: Page, label: string): Locator {
  return page.locator('legend, h2, h3').filter({ hasText: new RegExp(`^${label}$`) });
}

async function clickPlay(page: Page): Promise<void> {
  await expect(playControl(page)).toBeVisible();
  await playControl(page).click();
}

async function clickShare(page: Page): Promise<void> {
  await expect(shareControl(page)).toBeVisible();
  await shareControl(page).click();
}

async function expectEmbedConfiguration(frame: Locator): Promise<void> {
  const source = (await frame.getAttribute('src')) ?? '';
  const url = new URL(source);
  expect(url.origin).toBe(embedOrigin);
  expect(url.pathname).toBe(embedPath);
  expect(url.searchParams.get('enablejsapi')).toBe('1');
  expect(url.searchParams.get('origin')).toBe(appOrigin);
  expect(url.searchParams.get('playsinline')).toBe('1');
  expect(url.searchParams.has('autoplay')).toBe(false);
  expect(source).not.toContain('autoplay');
}

async function expectRoutineMetadata(page: Page): Promise<void> {
  const main = page.getByRole('main');
  await expect(main).toContainText(PUBLISHED_ROUTINE_TITLE);
  await expect(main).toContainText(PUBLISHED_ROUTINE_CHANNEL);
  await expect(main).toContainText(PUBLISHED_ROUTINE_DURATION_LABEL);
  await expect(main).toContainText(UPPER_BODY_TAG.name);
  await expect(page.locator(`a[href="${sourceUrl}"]`)).toBeVisible();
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

function directiveSources(policy: string, name: string): string[] {
  const directive = policy
    .split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name} `));
  return directive ? directive.split(/\s+/).slice(1) : [];
}

test('shows editorial detail, source link, share action and a click-to-play facade', async ({
  page,
}) => {
  const youtubeRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('youtube')) {
      youtubeRequests.push(request.url());
    }
  });

  await openRoutine(page);

  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(PUBLISHED_ROUTINE_TITLE);
  const main = page.getByRole('main');
  await expect(main).toContainText(PUBLISHED_ROUTINE_CHANNEL);
  await expect(main).toContainText(PUBLISHED_ROUTINE_DURATION_LABEL);
  await expect(editorialGroup(page, 'Body focus')).toBeVisible();
  await expect(editorialGroup(page, 'Discipline')).toBeVisible();
  await expect(editorialGroup(page, 'Experience level')).toBeVisible();
  await expect(editorialGroup(page, 'Equipment')).toBeVisible();
  await expect(main).toContainText(UPPER_BODY_TAG.name);
  await expect(main).toContainText(YOGA_TAG.name);
  await expect(main).toContainText(INTERMEDIATE_TAG.name);
  await expect(main).toContainText(STRAP_TAG.name);
  await expect(page.locator(`a[href="${sourceUrl}"]`)).toBeVisible();
  await expect(shareControl(page)).toBeVisible();
  await expect(playControl(page)).toBeVisible();
  await expect(playerFrame(page)).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(0);
  expect(youtubeRequests).toEqual([]);
});

test('loads exactly one configured player after activation with accessible frame semantics', async ({
  page,
}) => {
  const pageErrors = collectPageErrors(page);
  await openRoutine(page);
  await clickPlay(page);
  const frame = playerFrame(page);
  await expect(frame).toHaveCount(1);
  await expectEmbedConfiguration(frame);
  const title = (await frame.getAttribute('title')) ?? '';
  expect(title.trim()).not.toBe('');
  expect(await frame.getAttribute('allowfullscreen')).not.toBeNull();
  await expect(page.locator('video')).toHaveCount(0);
  await expect(loadingStatus(page)).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('shares the absolute routine URL through the native share sheet when available', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        (window as unknown as { __sharedData?: ShareData }).__sharedData = data;
      },
    });
  });
  await openRoutine(page);
  const absoluteUrl = new URL(routinePath, page.url()).toString();
  await clickShare(page);
  const shared = await page.evaluate(
    () => (window as unknown as { __sharedData?: { url?: string } }).__sharedData,
  );
  expect(shared?.url).toBe(absoluteUrl);
});

test('copies the routine URL and announces success when native sharing is unavailable', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { __copiedUrl?: string }).__copiedUrl = text;
        },
      },
    });
  });
  await openRoutine(page);
  const absoluteUrl = new URL(routinePath, page.url()).toString();
  await clickShare(page);
  const copied = await page.evaluate(
    () => (window as unknown as { __copiedUrl?: string }).__copiedUrl,
  );
  expect(copied).toBe(absoluteUrl);
  await expect(page.getByRole('status').filter({ hasText: /copied/i })).toBeVisible();
});

test('exposes a selectable routine URL when clipboard writing fails', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('clipboard denied');
        },
      },
    });
  });
  await openRoutine(page);
  const absoluteUrl = new URL(routinePath, page.url()).toString();
  await clickShare(page);
  const selectable = page.locator('input[readonly]:visible, textarea[readonly]:visible').first();
  await expect(selectable).toBeVisible();
  await expect(selectable).toHaveValue(absoluteUrl);
});

const couldNotStartCodes = [2, 5, 100, 42];
const embeddingBlockedCodes = [101, 150];

for (const code of couldNotStartCodes) {
  test(`shows a player-could-not-start error with retry, metadata and no page error for code ${code}`, async ({
    page,
  }) => {
    const pageErrors = collectPageErrors(page);
    let embedRequests = 0;
    await page.route('https://www.youtube-nocookie.com/**', (route) => {
      embedRequests += 1;
      const body = embedRequests === 1 ? playerErrorDocument(code) : blankPlayerDocument;
      return route.fulfill({ status: 200, contentType: 'text/html', body });
    });
    const response = await page.goto(routinePath);
    expect(response?.status()).toBe(200);
    await clickPlay(page);
    const alert = playerAlert(page);
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(/could not start/i);
    await expect(retryControl(page)).toBeVisible();
    await expectRoutineMetadata(page);
    await expect(sourceUnavailableStatus(page)).toHaveCount(0);
    await retryControl(page).click();
    await expect(alert).toHaveCount(0);
    await expect(loadingStatus(page)).toBeVisible();
    expect(embedRequests).toBeGreaterThanOrEqual(2);
    expect(pageErrors).toEqual([]);
  });
}

for (const code of embeddingBlockedCodes) {
  test(`explains blocked embedding and directs the visitor to YouTube for code ${code}`, async ({
    page,
  }) => {
    const pageErrors = collectPageErrors(page);
    await openRoutine(page, playerErrorDocument(code));
    await clickPlay(page);
    const alert = playerAlert(page);
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(/embedding/i);
    await expect(alert).toContainText(/youtube/i);
    await expect(retryControl(page)).toBeVisible();
    await expectRoutineMetadata(page);
    await expect(page.locator(`a[href="${sourceUrl}"]`)).toHaveText(
      'View original on YouTube',
    );
    await expect(sourceUnavailableStatus(page)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
}

test('retry returns to loading, reinitialises the player without autoplay and does not reload the page', async ({
  page,
}) => {
  const pageErrors = collectPageErrors(page);
  let embedRequests = 0;
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    embedRequests += 1;
    const body = embedRequests === 1 ? playerErrorDocument(150) : blankPlayerDocument;
    return route.fulfill({ status: 200, contentType: 'text/html', body });
  });
  const response = await page.goto(routinePath);
  expect(response?.status()).toBe(200);
  await clickPlay(page);
  await expect(playerAlert(page)).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __playbackRetryMarker?: string }).__playbackRetryMarker =
      'same-document';
  });
  await retryControl(page).click();
  await expect(playerAlert(page)).toHaveCount(0);
  const frame = playerFrame(page);
  await expect(frame).toHaveCount(1);
  await expectEmbedConfiguration(frame);
  expect(embedRequests).toBeGreaterThanOrEqual(2);
  const marker = await page.evaluate(
    () => (window as unknown as { __playbackRetryMarker?: string }).__playbackRetryMarker,
  );
  expect(marker).toBe('same-document');
  await expect(loadingStatus(page)).toBeVisible();
  await page.waitForTimeout(legacyTimeoutWait);
  await expect(loadingStatus(page)).toBeVisible();
  await expect(playerAlert(page)).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('ignores player messages from an untrusted origin', async ({ page }) => {
  await openRoutine(page);
  await clickPlay(page);
  await page.evaluate(() => {
    window.postMessage(JSON.stringify({ event: 'onError', info: 150 }), '*');
  });
  await expect(playerAlert(page)).toHaveCount(0);
});

test('keeps a never-ready player loading beyond five seconds without a timeout error', async ({
  page,
}) => {
  const pageErrors = collectPageErrors(page);
  await openRoutine(page);
  await clickPlay(page);
  await expect(playerFrame(page)).toHaveCount(1);
  await page.waitForTimeout(legacyTimeoutWait);
  await expect(playerAlert(page)).toHaveCount(0);
  await expect(loadingStatus(page)).toBeVisible();
  await expect(playerFrame(page)).toHaveCount(1);
  await expectRoutineMetadata(page);
  expect(pageErrors).toEqual([]);
});

test('keeps a ready player that has not started playing free of a timeout error', async ({
  page,
}) => {
  const pageErrors = collectPageErrors(page);
  await openRoutine(page, playerReadyWithoutPlaybackDocument());
  await clickPlay(page);
  await expect(playerFrame(page)).toHaveCount(1);
  await page.waitForTimeout(legacyTimeoutWait);
  await expect(playerAlert(page)).toHaveCount(0);
  await expect(playerFrame(page)).toHaveCount(1);
  await expectRoutineMetadata(page);
  expect(pageErrors).toEqual([]);
});

test('a slow embed does not block catalog navigation', async ({ page }) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('https://www.youtube-nocookie.com/**', async (route) => {
    await gate;
    await route.fulfill({ status: 200, contentType: 'text/html', body: blankPlayerDocument });
  });
  try {
    const response = await page.goto(routinePath);
    expect(response?.status()).toBe(200);
    await clickPlay(page);
    await expect(playerFrame(page)).toHaveCount(1);
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link', { name: 'Freeflow' })
      .click({ timeout: 5000 });
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Routine catalog' })).toBeVisible();
  } finally {
    release();
  }
});

test('limits the CSP to the required YouTube frame origins and no rehosted media', async ({
  page,
}) => {
  const mediaRequests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/\.(mp4|webm|m3u8)$/.test(path)) {
      mediaRequests.push(request.url());
    }
  });
  await stubPlayer(page);
  const response = await page.goto(routinePath);
  expect(response?.status()).toBe(200);
  const headers = response?.headers() ?? {};
  const policy = headers['content-security-policy'] ?? '';
  expect(directiveSources(policy, 'frame-src')).toEqual([
    'https://www.youtube-nocookie.com',
    'https://www.youtube.com',
  ]);
  expect(directiveSources(policy, 'media-src')).toEqual(["'none'"]);
  expect(directiveSources(policy, 'connect-src')).toEqual(["'self'"]);
  expect(directiveSources(policy, 'script-src').some((source) => source.includes('youtube'))).toBe(
    false,
  );
  const allSources = policy
    .split(';')
    .flatMap((directive) => directive.trim().split(/\s+/).slice(1));
  expect(allSources).not.toContain('*');
  expect(allSources).not.toContain('https:');
  expect(headers['x-frame-options']).toBe('DENY');
  await expect(page.locator('video')).toHaveCount(0);
  await clickPlay(page);
  const source = (await playerFrame(page).getAttribute('src')) ?? '';
  const embedUrl = new URL(source);
  expect(embedUrl.origin).toBe(embedOrigin);
  expect(embedUrl.searchParams.has('autoplay')).toBe(false);
  expect(mediaRequests).toEqual([]);
});

test('the click-to-play facade has no axe accessibility violations', async ({ page }) => {
  await openRoutine(page);
  await expect(editorialGroup(page, 'Body focus')).toBeVisible();
  await expect(playControl(page)).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('the player loading state has no axe accessibility violations', async ({ page }) => {
  await openRoutine(page);
  await clickPlay(page);
  await expect(loadingStatus(page)).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('the player error state has no axe accessibility violations', async ({ page }) => {
  await openRoutine(page, playerErrorDocument(150));
  await clickPlay(page);
  const alert = playerAlert(page);
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(/embedding/i);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('play, share and source controls are keyboard reachable with visible focus', async ({
  page,
}) => {
  await openRoutine(page);
  const share = shareControl(page);
  await tabUntilFocused(page, share);
  await expect(share).toBeFocused();
  await expectVisibleFocus(share);
  const source = page.locator(`a[href="${sourceUrl}"]`);
  await tabUntilFocused(page, source);
  await expect(source).toBeFocused();
  await expectVisibleFocus(source);
  const play = playControl(page);
  await expect(play).toBeVisible();
  await tabUntilFocused(page, play);
  await expect(play).toBeFocused();
  await expectVisibleFocus(play);
  await page.keyboard.press('Enter');
  await expect(playerFrame(page)).toHaveCount(1);
});

test('the player error retry control is keyboard reachable with visible focus and activates with Space', async ({
  page,
}) => {
  let embedRequests = 0;
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    embedRequests += 1;
    const body = embedRequests === 1 ? playerErrorDocument(150) : blankPlayerDocument;
    return route.fulfill({ status: 200, contentType: 'text/html', body });
  });
  const response = await page.goto(routinePath);
  expect(response?.status()).toBe(200);
  await clickPlay(page);
  await expect(playerAlert(page)).toBeVisible();
  const retry = retryControl(page);
  await tabUntilFocused(page, retry);
  await expect(retry).toBeFocused();
  await expectVisibleFocus(retry);
  await page.keyboard.press('Space');
  await expect(playerAlert(page)).toHaveCount(0);
  await expect(playerFrame(page)).toHaveCount(1);
  await expect(loadingStatus(page)).toBeVisible();
});

test('keeps the player error and fallback controls usable at a narrow touch viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openRoutine(page, playerErrorDocument(150));
  await clickPlay(page);
  const alert = playerAlert(page);
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(/embedding/i);
  const controls = [retryControl(page), page.locator(`a[href="${sourceUrl}"]`)];
  for (const control of controls) {
    await expect(control).toBeVisible();
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const overflowsHorizontally = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowsHorizontally).toBe(false);
});

test('avoids horizontal overflow and keeps controls at touch size on a narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openRoutine(page);
  await expect(page.getByRole('main')).toContainText(PUBLISHED_ROUTINE_TITLE);
  const overflowsHorizontally = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflowsHorizontally).toBe(false);
  const controls = [
    playControl(page),
    shareControl(page),
    page.locator(`a[href="${sourceUrl}"]`),
  ];
  for (const control of controls) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});
