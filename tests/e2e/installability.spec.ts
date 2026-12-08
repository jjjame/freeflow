import { expect, test } from '@playwright/test';
import { PUBLISHED_ROUTINE_ID } from '../../src/lib/catalog-fixture';

const MANIFEST_PATH = '/manifest.webmanifest';
const REQUIRED_ICON_SIZES = ['192x192', '512x512'];
const PUBLIC_PATHS = ['/', `/routines/${PUBLISHED_ROUTINE_ID}`, '/privacy/data-request'];

interface ManifestIcon {
  src?: string;
  sizes?: string;
  type?: string;
}

interface Manifest {
  id?: string;
  name?: string;
  short_name?: string;
  start_url?: string;
  scope?: string;
  display?: string;
  theme_color?: string;
  background_color?: string;
  icons?: ManifestIcon[];
}

function parseSvgDimensions(body: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(body)?.[0];
  if (!root) {
    return null;
  }
  const width = /\swidth\s*=\s*["'](\d+)(?:px)?["']/i.exec(root)?.[1];
  const height = /\sheight\s*=\s*["'](\d+)(?:px)?["']/i.exec(root)?.[1];
  if (!width || !height) {
    return null;
  }
  return { width: Number(width), height: Number(height) };
}

test('serves an installable manifest with the stable app identity', async ({ request }) => {
  const response = await request.get(MANIFEST_PATH);

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^application\/(?:manifest\+json|json)\b/);

  const manifest = (await response.json()) as Manifest;

  expect(manifest.id).toBe('/');
  expect(manifest.name).toBe('Freeflow');
  expect(manifest.short_name).toBe('Freeflow');
  expect(manifest.start_url).toBe('/');
  expect(manifest.scope).toBe('/');
  expect(manifest.display).toBe('standalone');
  expect(typeof manifest.theme_color).toBe('string');
  expect(manifest.theme_color?.trim()).not.toBe('');
  expect(typeof manifest.background_color).toBe('string');
  expect(manifest.background_color?.trim()).not.toBe('');
  expect(manifest.icons?.length ?? 0).toBeGreaterThanOrEqual(2);
  for (const size of REQUIRED_ICON_SIZES) {
    expect(manifest.icons?.some((icon) => icon.sizes === size)).toBe(true);
  }
});

test('serves same-origin SVG icons whose root size matches every declared size', async ({
  request,
}) => {
  const manifestResponse = await request.get(MANIFEST_PATH);
  expect(manifestResponse.status()).toBe(200);
  const manifest = (await manifestResponse.json()) as Manifest;
  const icons = manifest.icons ?? [];

  expect(icons.length).toBeGreaterThanOrEqual(2);

  for (const icon of icons) {
    expect(icon.src).toMatch(/^\/icons\//);
    expect(icon.type).toBe('image/svg+xml');
    const size = icon.sizes ?? '';
    expect(size).toMatch(/^\d+x\d+$/);
    const [width, height] = size.split('x').map(Number);

    const iconResponse = await request.get(icon.src ?? '');
    expect(iconResponse.status()).toBe(200);
    expect(iconResponse.headers()['content-type']).toMatch(/^image\/svg\+xml\b/);
    const dimensions = parseSvgDimensions(await iconResponse.text());
    expect(dimensions).not.toBeNull();
    expect(dimensions?.width).toBe(width);
    expect(dimensions?.height).toBe(height);
  }
});

test('links the manifest and the matching theme colour from every public page head', async ({
  page,
  request,
}) => {
  const manifestResponse = await request.get(MANIFEST_PATH);
  expect(manifestResponse.status()).toBe(200);
  const manifest = (await manifestResponse.json()) as Manifest;
  expect(manifest.theme_color).toBeTruthy();

  for (const path of PUBLIC_PATHS) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);

    const manifestLink = page.locator('head link[rel="manifest"]');
    await expect(manifestLink).toHaveCount(1);
    await expect(manifestLink).toHaveAttribute('href', MANIFEST_PATH);

    const themeMeta = page.locator('head meta[name="theme-color"]');
    await expect(themeMeta).toHaveCount(1);
    await expect(themeMeta).toHaveAttribute('content', manifest.theme_color ?? '');
  }
});

test('registers no service worker and makes no offline catalog or video promise', async ({
  page,
}) => {
  for (const path of PUBLIC_PATHS) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator('head link[rel="manifest"]')).toHaveCount(1);

    const registrations = await page.evaluate(async () =>
      (await navigator.serviceWorker.getRegistrations()).map((registration) => registration.scope),
    );
    expect(registrations).toEqual([]);

    const cacheNames = await page.evaluate(() => caches.keys());
    expect(cacheNames).toEqual([]);
  }

  for (const path of ['/', `/routines/${PUBLISHED_ROUTINE_ID}`]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByText(
        /works offline|available offline|offline catalog|offline video|(?:catalog|video)[^.]{0,40}offline/i,
      ),
    ).toHaveCount(0);
  }
});
