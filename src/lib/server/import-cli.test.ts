import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('sync command wiring', () => {
  it('exposes make sync through npm run jobs:sync without overriding caller configuration', () => {
    const makefile = readFileSync(new URL('../../../Makefile', import.meta.url), 'utf8');
    const match = makefile.match(/^sync:[^\n]*\n((?:\t.*\n?)*)/m);

    expect(match).not.toBeNull();
    const recipe = match?.[1] ?? '';
    expect(recipe).toContain('npm run jobs:sync');
    expect(recipe).not.toContain('local-env');
    expect(recipe).not.toContain('LOCAL_ENV');
    expect(recipe).not.toContain('LOCAL_TEST_ENV');
  });

  it('defines the jobs:sync package script', () => {
    const packageJson = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as { scripts?: Record<string, string> };

    expect(packageJson.scripts?.['jobs:sync']).toEqual(expect.any(String));
    expect(packageJson.scripts?.['jobs:sync']?.trim()).not.toBe('');
    expect(packageJson.scripts?.['jobs:sync']).not.toContain('local-env');
  });

  it('documents the six-hour Railway schedule with the same jobs:sync import path as make sync', () => {
    const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
    const deployment = readFileSync(
      new URL('../../../docs/freeflow-v1/deployment.md', import.meta.url),
      'utf8',
    );
    const operationalDocs = `${readme}\n${deployment}`;
    const makefile = readFileSync(new URL('../../../Makefile', import.meta.url), 'utf8');
    const match = makefile.match(/^sync:[^\n]*\n((?:\t.*\n?)*)/m);

    expect(operationalDocs).toMatch(/Railway/);
    expect(operationalDocs).toMatch(/cron|schedul/i);
    expect(operationalDocs).toMatch(/\b(?:six|6)\s*(?:-|\s)?hours?\b/i);
    expect(operationalDocs).toContain('npm run jobs:sync');
    expect(match?.[1] ?? '').toContain('npm run jobs:sync');
  });
});
