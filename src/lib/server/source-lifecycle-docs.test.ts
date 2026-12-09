import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readDocument(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8').toLowerCase();
}

const documentation = [
  readDocument('../../../README.md'),
  readDocument('../../../docs/freeflow-v1/deployment.md'),
].join('\n');

describe('source availability lifecycle documentation', () => {
  it('documents withdrawal from discovery while preserving the existing public URL', () => {
    expect(documentation).toContain('source availability');
    expect(documentation).toMatch(/source[- ]unavailable/);
    expect(documentation).toMatch(/discovery|catalog|search/);
    expect(documentation).toMatch(/existing (public )?url|stable (public )?url|detail page/);
    expect(documentation).toMatch(/disappear|hidden|excluded|withdraw/);
  });

  it('documents recovery without a new publication review', () => {
    expect(documentation).toMatch(/recover|restore|eligible again/);
    expect(documentation).toMatch(
      /without (a )?(new )?(publication )?review|no new publication review|without review/,
    );
  });

  it('documents failed checks as non-destructive', () => {
    expect(documentation).toMatch(/failed|failure/);
    expect(documentation).toMatch(/youtube (is )?(slow|down)|quota|timeout|malformed|request fail/);
    expect(documentation).toMatch(
      /unchanged|not changed|no .*unavailable|does not mark|without mass/,
    );
  });

  it('documents the administrator inspection and manual check path', () => {
    expect(documentation).toMatch(/\/admin\/routines|\/admin\/imports/);
    expect(documentation).toMatch(/source check|manual check|source availability/);
    expect(documentation).toMatch(/audit/);
  });
});
