import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('import documentation', () => {
  it('documents the uploads-playlist spike, lifecycle fixture shapes and ticket 10 ownership', () => {
    const design = readFileSync(
      new URL('../../../docs/freeflow-v1/design.md', import.meta.url),
      'utf8',
    ).toLowerCase();

    expect(design).toContain('uploads-playlist');
    expect(design).toMatch(/ticket\s+10/);
    for (const shape of ['private', 'deleted', 'live/upcoming', 'non-embeddable']) {
      expect(design).toContain(shape);
    }
    expect(design).toContain('server-only');
  });
});
