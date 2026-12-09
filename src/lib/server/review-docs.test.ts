import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function administratorSection(): string {
  const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
  const start = readme.toLowerCase().indexOf('## administrator access');
  const rest = readme.slice(start);
  const nextHeading = rest.indexOf('\n## ', 1);
  return (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).toLowerCase();
}

describe('review documentation', () => {
  it('documents the review, publish and unpublish flow with validation, concurrency and transaction guarantees', () => {
    const section = administratorSection();

    expect(section).toContain('review');
    expect(section).toContain('publish');
    expect(section).toContain('unpublish');
    expect(section).toContain('publication');
    expect(section).toContain('optimistic concurrency');
    expect(section).toContain('transactional');
    expect(section).toContain('audit');
  });
});
