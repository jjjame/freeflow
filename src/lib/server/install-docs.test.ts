import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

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

const REQUIRED_ICON_SIZES = ['192x192', '512x512'];

function repositoryPath(relativePath: string): string {
  return fileURLToPath(new URL(relativePath, import.meta.url));
}

function readRequiredFile(relativePath: string): string {
  const path = repositoryPath(relativePath);
  expect(existsSync(path), `${relativePath} should exist`).toBe(true);
  return readFileSync(path, 'utf8');
}

function readStaticFile(path: string): string {
  return readRequiredFile(`../../../static/${path.replace(/^\/+/, '')}`);
}

function readManifest(): Manifest {
  return JSON.parse(readStaticFile('manifest.webmanifest')) as Manifest;
}

function svgRootDimensions(body: string): { width: number; height: number } | null {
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

function installationDocuments(): Array<[string, string]> {
  return [
    ['README.md', readRequiredFile('../../../README.md')],
    ['docs/freeflow-v1/deployment.md', readRequiredFile('../../../docs/freeflow-v1/deployment.md')],
  ];
}

describe('web manifest', () => {
  it('declares the stable install identity and standalone display', () => {
    const manifest = readManifest();

    expect(manifest.id).toBe('/');
    expect(manifest.name).toBe('Freeflow');
    expect(manifest.short_name).toBe('Freeflow');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
  });

  it('declares theme and background colours', () => {
    const manifest = readManifest();

    expect(typeof manifest.theme_color).toBe('string');
    expect(manifest.theme_color?.trim()).not.toBe('');
    expect(typeof manifest.background_color).toBe('string');
    expect(manifest.background_color?.trim()).not.toBe('');
  });

  it('declares at least two same-origin SVG icons covering the required sizes', () => {
    const icons = readManifest().icons ?? [];

    expect(icons.length).toBeGreaterThanOrEqual(2);
    for (const icon of icons) {
      expect(icon.src).toMatch(/^\/icons\//);
      expect(icon.type).toBe('image/svg+xml');
    }
    for (const size of REQUIRED_ICON_SIZES) {
      expect(icons.some((icon) => icon.sizes === size)).toBe(true);
    }
  });

  it('serves icon files whose SVG root dimensions match every declared size', () => {
    const icons = readManifest().icons ?? [];
    expect(icons.length).toBeGreaterThanOrEqual(2);

    for (const icon of icons) {
      expect(icon.src).toMatch(/^\/icons\//);
      const size = icon.sizes ?? '';
      expect(size).toMatch(/^\d+x\d+$/);
      const [width, height] = size.split('x').map(Number);
      const svg = readStaticFile(icon.src ?? '');
      const dimensions = svgRootDimensions(svg);

      expect(dimensions).not.toBeNull();
      expect(dimensions?.width).toBe(width);
      expect(dimensions?.height).toBe(height);
    }
  });
});

describe('installation and privacy documentation', () => {
  it('documents the installable manifest, icons and standalone display in both documents', () => {
    for (const [name, text] of installationDocuments()) {
      expect(text, `${name} should document installation`).toMatch(/install/i);
      expect(text, `${name} should document the manifest`).toMatch(/manifest/i);
      expect(text, `${name} should document icons`).toMatch(/icon/i);
      expect(text, `${name} should document standalone display`).toMatch(/standalone/i);
    }
  });

  it('documents online-only catalog and playback in both documents', () => {
    for (const [name, text] of installationDocuments()) {
      expect(text, `${name} should document the online requirement`).toMatch(
        /online[- ]only|internet connection|online experience/i,
      );
      expect(text, `${name} should mention the catalog`).toMatch(/catalog/i);
      expect(text, `${name} should mention video or playback`).toMatch(/video|playback/i);
    }
  });

  it('documents the Google and YouTube privacy-enhanced disclosure in both documents', () => {
    for (const [name, text] of installationDocuments()) {
      expect(text, `${name} should document Google or YouTube`).toMatch(/Google|YouTube/i);
      expect(text, `${name} should document privacy-enhanced playback`).toMatch(
        /privacy[- ]enhanced/i,
      );
      expect(text, `${name} should document the no-cookie host`).toContain('youtube-nocookie.com');
    }
  });

  it('documents that no custom product analytics or telemetry is used in both documents', () => {
    for (const [name, text] of installationDocuments()) {
      expect(text, `${name} should disclaim custom analytics`).toMatch(
        /no custom[^.]{0,80}(?:analytics|telemetry)|(?:does not|doesn't|never)[^.]{0,50}(?:use|include)[^.]{0,50}(?:analytics|telemetry)/i,
      );
      expect(text, `${name} should mention analytics or telemetry`).toMatch(/analytics|telemetry/i);
    }
  });
});
