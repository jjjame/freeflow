import { describe, expect, it } from 'vitest';
import {
  buildCatalogSearchHref,
  formatDuration,
  isPubliclyVisible,
  parseSearchQuery,
  SEARCH_QUERY_MAX_LENGTH,
} from './catalog';

describe('isPubliclyVisible', () => {
  it('exposes a published routine with an available source', () => {
    expect(isPubliclyVisible({ status: 'published', sourceStatus: 'available' })).toBe(true);
  });

  it('hides a draft routine', () => {
    expect(isPubliclyVisible({ status: 'draft', sourceStatus: 'available' })).toBe(false);
  });

  it('hides an unpublished routine', () => {
    expect(isPubliclyVisible({ status: 'unpublished', sourceStatus: 'available' })).toBe(false);
  });

  it('hides a published routine with an unavailable source', () => {
    expect(isPubliclyVisible({ status: 'published', sourceStatus: 'unavailable' })).toBe(false);
  });
});

describe('parseSearchQuery', () => {
  it('trims surrounding whitespace from a search query', () => {
    expect(parseSearchQuery('  Morning Mobility  ')).toEqual({
      text: 'Morning Mobility',
      tooLong: false,
    });
  });

  it('treats a whitespace-only query as empty', () => {
    expect(parseSearchQuery('   ')).toEqual({ text: '', tooLong: false });
  });

  it('treats a missing query as empty', () => {
    expect(parseSearchQuery(null)).toEqual({ text: '', tooLong: false });
    expect(parseSearchQuery(undefined)).toEqual({ text: '', tooLong: false });
  });

  it('accepts a query at the maximum length', () => {
    const query = 'a'.repeat(SEARCH_QUERY_MAX_LENGTH);
    expect(parseSearchQuery(query)).toEqual({ text: query, tooLong: false });
  });

  it('rejects a query one character over the maximum length', () => {
    const query = 'a'.repeat(SEARCH_QUERY_MAX_LENGTH + 1);
    expect(parseSearchQuery(query)).toEqual({ text: query, tooLong: true });
  });

  it('measures the maximum length after trimming surrounding whitespace', () => {
    const query = 'a'.repeat(SEARCH_QUERY_MAX_LENGTH);
    expect(parseSearchQuery(`  ${query}  `)).toEqual({ text: query, tooLong: false });
  });

  it('rejects an over-limit query after trimming surrounding whitespace', () => {
    const query = 'a'.repeat(SEARCH_QUERY_MAX_LENGTH + 1);
    expect(parseSearchQuery(`  ${query}  `)).toEqual({ text: query, tooLong: true });
  });
});

describe('formatDuration', () => {
  it('formats a duration under one hour', () => {
    expect(formatDuration(754)).toBe('12:34');
  });

  it('pads seconds below ten', () => {
    expect(formatDuration(605)).toBe('10:05');
  });

  it('formats a duration of an hour or more', () => {
    expect(formatDuration(3725)).toBe('1:02:05');
  });
});

describe('buildCatalogSearchHref', () => {
  it('builds a bare catalog link for an empty search state', () => {
    expect(buildCatalogSearchHref({ query: '', body: [] })).toBe('/');
  });

  it('preserves the query, every body value and the cursor', () => {
    expect(
      buildCatalogSearchHref({
        query: 'morning',
        body: ['hips', 'upper-body'],
        cursor: 'next-page',
      }),
    ).toBe('/?q=morning&body=hips&body=upper-body&cursor=next-page');
  });

  it('omits an absent cursor while keeping the query and body values', () => {
    expect(
      buildCatalogSearchHref({
        query: 'desk',
        body: ['lower-body'],
        cursor: null,
      }),
    ).toBe('/?q=desk&body=lower-body');
  });

  it('encodes query and body values for use in a URL', () => {
    expect(
      buildCatalogSearchHref({
        query: 'mobility & balance',
        body: ['hips'],
      }),
    ).toBe('/?q=mobility+%26+balance&body=hips');
  });
});
