import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readmeAdministratorSection(): string {
  const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8').toLowerCase();
  const start = readme.indexOf('## administrator access');
  const rest = readme.slice(start);
  const nextHeading = rest.indexOf('\n## ', 1);
  return nextHeading === -1 ? rest : rest.slice(0, nextHeading);
}

function deploymentChannelRemovalSection(): string {
  const deployment = readFileSync(
    new URL('../../../docs/freeflow-v1/deployment.md', import.meta.url),
    'utf8',
  ).toLowerCase();
  const start = deployment.indexOf('## channel removal operations');
  const rest = deployment.slice(start);
  const nextHeading = rest.indexOf('\n## ', 1);
  return nextHeading === -1 ? rest : rest.slice(0, nextHeading);
}

describe('channel deletion documentation', () => {
  it('documents irreversible hard deletion with no undo or restore control', () => {
    const section = readmeAdministratorSection();

    expect(section).toMatch(/hard[- ]delet|permanently remove|permanent removal/);
    expect(section).toMatch(
      /irreversib|cannot be (?:undone|reversed)|permanent|no in-app recovery/,
    );
    expect(section).toMatch(/no (?:in-app )?(?:undo|restore)/);
    expect(section).toMatch(/published/);
  });

  it('documents backup and point-in-time restore consequences with re-import limited to drafts', () => {
    const section = readmeAdministratorSection();

    expect(section).toMatch(/backup|point[- ]in[- ]time|\bpitr\b/);
    expect(section).toMatch(/restor\w*/);
    expect(section).toMatch(/reintroduc|returns? the catalog|restores? the catalog/);
    expect(section).toMatch(/re-?import\w*[\s\S]{0,160}drafts?/);
    expect(section).toMatch(/retention|expire|expiry/);
  });

  it('documents the same hard-deletion runbook for operators', () => {
    const section = deploymentChannelRemovalSection();

    expect(section).toMatch(/delete channel|hard[- ]delet/);
    expect(section).toMatch(/published/);
    expect(section).toMatch(
      /irreversib|cannot be (?:undone|reversed)|permanent|no in-app recovery/,
    );
    expect(section).toMatch(/backup|point[- ]in[- ]time|\bpitr\b/);
    expect(section).toMatch(/reintroduc|returns? the catalog|restores? the catalog/);
    expect(section).toMatch(/re-?import\w*[\s\S]{0,160}drafts?/);
    expect(section).toMatch(/retention|expire|expiry/);
    expect(section).toMatch(/no (?:in-app )?(?:undo|restore)/);
  });
});
