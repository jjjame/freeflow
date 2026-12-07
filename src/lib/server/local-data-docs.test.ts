import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readRepositoryFile(path: string): string {
  return readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
}

function operationalDocumentation(): string {
  return `${readRepositoryFile('README.md')}\n${readRepositoryFile('docs/freeflow-v1/deployment.md')}`;
}

describe('browser-local favourites and data documentation', () => {
  it('documents favourites added and removed without an account and stored once', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(
      /without (a |an )?(public )?(user )?(account|sign-in|login)|no (public )?(user )?(account|sign-in|login)/i,
    );
    expect(docs).toMatch(/(add|save)[^.]{0,80}favourites?|favourites?[^.]{0,40}(add|save)/i);
    expect(docs).toMatch(/remov[^.]{0,80}favourites?|favourites?[^.]{0,40}remov/i);
    expect(docs).toMatch(
      /only (one|a single)|stored (only )?once|saved (only )?once|one entry|single entry/i,
    );
  });

  it('documents the id, title and channel snapshot kept for unavailable routines', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/snapshot/i);
    expect(docs).toMatch(/\b(id|identifier)\b/i);
    expect(docs).toMatch(/title/i);
    expect(docs).toMatch(/channel/i);
    expect(docs).toMatch(/unavailable/i);
    expect(docs).toMatch(
      /(keep|retain|preserve|store)[^.]{0,80}snapshot|snapshot[^.]{0,80}(keep|retain|preserve|store|remain)/i,
    );
  });

  it('documents versioned and validated browser storage with a memory fallback notice', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(
      /version(ed)?[^.]{0,80}(storage|data|state)|(storage|data|state)[^.]{0,80}version/i,
    );
    expect(docs).toMatch(/validat/i);
    expect(docs).toMatch(/browser[- ]local|local storage/i);
    expect(docs).toMatch(/in-memory|memory/i);
    expect(docs).toMatch(/fallback/i);
    expect(docs).toMatch(/cannot be saved|not be saved|non-persistence|does not persist/i);
  });

  it('documents Clear my data removing every product key and leaving unrelated storage', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/Clear my data/i);
    expect(docs).toMatch(/freeflow:/);
    expect(docs).toMatch(/(every|all|each)[^.]{0,80}(product[- ]owned|freeflow:|namespaced)/i);
    expect(docs).toMatch(/(unrelated|other|non-freeflow)[^.]{0,80}(key|storage)/i);
  });

  it('documents browser-only state that never synchronises and the namespaced history key', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/favourites/i);
    expect(docs).toMatch(/preferences/i);
    expect(docs).toMatch(/recommendation history/i);
    expect(docs).toMatch(/(no|never|not)[^.]{0,120}(synchronis|synchroniz|server|upload)/i);
    expect(docs).toMatch(/browser/i);
    expect(docs).toMatch(
      /freeflow:recommendation-history|recommendation[- ]history[^.]{0,80}namespac|namespac[^.]{0,80}recommendation[- ]history/i,
    );
  });

  it('documents the six daily preference facets stored only in the browser', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/daily preferences|daily selection/i);
    expect(docs).toMatch(/body[- ]focus/i);
    expect(docs).toMatch(/duration/i);
    expect(docs).toMatch(/discipline/i);
    expect(docs).toMatch(/experience[- ]level/i);
    expect(docs).toMatch(/equipment/i);
    expect(docs).toMatch(/\bchannel\b/i);
    expect(docs).toMatch(/freeflow:daily-selection/i);
  });

  it('documents the admin-curated general pool used only for empty preferences', () => {
    const docs = operationalDocumentation();

    expect(docs).toMatch(/general (daily |recommendation )?pool/i);
    expect(docs).toMatch(/admin[- ]curated|curated by an admin|admin selects|admin marks/i);
    expect(docs).toMatch(
      /(no|empty|without)[^.]{0,80}preferences[^.]{0,120}(general|curated)[^.]{0,40}pool|(general|curated)[^.]{0,40}pool[^.]{0,120}(no|empty|without)[^.]{0,40}preferences/i,
    );
  });
});
