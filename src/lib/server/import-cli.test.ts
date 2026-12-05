import { existsSync, readFileSync } from 'node:fs';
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

  it('runs the compiled sync entrypoint that build:migrate emits and CI asserts', () => {
    const packageJson = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as { scripts?: Record<string, string> };
    const jobsSync = packageJson.scripts?.['jobs:sync'] ?? '';
    expect(jobsSync).toBe('node build/sync.js');
    expect(jobsSync).not.toContain('tsx');
    expect(jobsSync).not.toContain('src/');

    const buildScript = `${packageJson.scripts?.['build'] ?? ''} ${
      packageJson.scripts?.['build:migrate'] ?? ''
    }`;
    const configMatch = buildScript.match(/--config\s+(\S+)/);
    expect(configMatch).not.toBeNull();
    const configUrl = new URL(`../../../${configMatch?.[1] ?? ''}`, import.meta.url);
    expect(existsSync(configUrl)).toBe(true);
    const buildConfig = readFileSync(configUrl, 'utf8');
    expect(buildConfig).toMatch(
      /\bsync\s*:\s*['"]\.?\/?src\/lib\/server\/import-cli\.ts['"]/,
    );

    const workflow = readFileSync(
      new URL('../../../.github/workflows/ci.yml', import.meta.url),
      'utf8',
    );
    const imageContentsMatch = workflow.match(
      /- name: Assert the image contents\n([\s\S]*?)(?=\n\s*- name:)/,
    );
    expect(imageContentsMatch).not.toBeNull();
    const requiredPaths =
      (imageContentsMatch?.[1] ?? '').match(/for path in ([^;]+); do/)?.[1] ?? '';
    expect(requiredPaths).toContain('build/sync.js');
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
