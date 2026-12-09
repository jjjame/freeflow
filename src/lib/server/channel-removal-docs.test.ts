import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function administratorSection(): string {
  const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
  const start = readme.toLowerCase().indexOf('## administrator access');
  const rest = readme.slice(start);
  const nextHeading = rest.indexOf('\n## ', 1);
  return (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).toLowerCase();
}

describe('channel removal documentation', () => {
  it('documents disabling a channel and unpublishing its published routines', () => {
    const section = administratorSection();

    expect(section).toMatch(/disabl\w*\s+(a\s+|the\s+)?channel/);
    expect(section).toMatch(/unpublish/);
  });

  it('documents re-enabling a channel and keeping former routines unpublished until review', () => {
    const section = administratorSection();

    expect(section).toMatch(/re-?enabl/);
    expect(section).toMatch(/(stay|remain)\w*\s+unpublished/);
    expect(section).toMatch(/review/);
  });

  it('documents that effective channel status changes are audited', () => {
    const section = administratorSection();
    const paragraphs = section.split(/\n\s*\n/);

    expect(
      paragraphs.some(
        (paragraph) =>
          /channel/.test(paragraph) && /(disabl|enabl)/.test(paragraph) && /audit/.test(paragraph),
      ),
    ).toBe(true);
  });
});
