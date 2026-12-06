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

  it('preserves every selected facet with the query and cursor', () => {
    const href = buildCatalogSearchHref({
      query: 'morning',
      body: ['hips'],
      discipline: ['yoga'],
      level: ['beginner'],
      equipment: ['mat'],
      channel: ['11111111-1111-4111-8111-111111111111'],
      cursor: 'next-page',
    });
    const url = new URL(href, 'http://localhost');
    expect(url.pathname).toBe('/');
    expect(url.searchParams.get('q')).toBe('morning');
    expect(url.searchParams.getAll('body')).toEqual(['hips']);
    expect(url.searchParams.getAll('discipline')).toEqual(['yoga']);
    expect(url.searchParams.getAll('level')).toEqual(['beginner']);
    expect(url.searchParams.getAll('equipment')).toEqual(['mat']);
    expect(url.searchParams.getAll('channel')).toEqual(['11111111-1111-4111-8111-111111111111']);
    expect(url.searchParams.get('cursor')).toBe('next-page');
  });

  it('appends every value of a repeated facet in selection order', () => {
    const href = buildCatalogSearchHref({
      query: '',
      body: [],
      discipline: ['mobility', 'yoga', 'combination'],
      level: ['beginner', 'advanced'],
      equipment: ['mat', 'strap'],
      channel: ['11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777'],
    });
    const url = new URL(href, 'http://localhost');
    expect(url.searchParams.getAll('discipline')).toEqual(['mobility', 'yoga', 'combination']);
    expect(url.searchParams.getAll('level')).toEqual(['beginner', 'advanced']);
    expect(url.searchParams.getAll('equipment')).toEqual(['mat', 'strap']);
    expect(url.searchParams.getAll('channel')).toEqual([
      '11111111-1111-4111-8111-111111111111',
      '77777777-7777-4777-8777-777777777777',
    ]);
  });

  it('trims facet values and drops empty values', () => {
    const href = buildCatalogSearchHref({
      query: '',
      body: ['  hips  ', '', '   '],
      discipline: [' yoga '],
      level: ['  '],
      equipment: [' mat ', ''],
      channel: ['   ', ' 11111111-1111-4111-8111-111111111111 '],
    });
    const url = new URL(href, 'http://localhost');
    expect(url.searchParams.getAll('body')).toEqual(['hips']);
    expect(url.searchParams.getAll('discipline')).toEqual(['yoga']);
    expect(url.searchParams.getAll('level')).toEqual([]);
    expect(url.searchParams.getAll('equipment')).toEqual(['mat']);
    expect(url.searchParams.getAll('channel')).toEqual(['11111111-1111-4111-8111-111111111111']);
  });

  it('removes duplicate facet values', () => {
    const href = buildCatalogSearchHref({
      query: '',
      body: ['hips', 'hips', 'upper-body'],
      discipline: ['yoga', 'yoga'],
      level: ['beginner', 'beginner'],
      equipment: ['mat', 'mat'],
      channel: ['11111111-1111-4111-8111-111111111111', '11111111-1111-4111-8111-111111111111'],
    });
    const url = new URL(href, 'http://localhost');
    expect(url.searchParams.getAll('body')).toEqual(['hips', 'upper-body']);
    expect(url.searchParams.getAll('discipline')).toEqual(['yoga']);
    expect(url.searchParams.getAll('level')).toEqual(['beginner']);
    expect(url.searchParams.getAll('equipment')).toEqual(['mat']);
    expect(url.searchParams.getAll('channel')).toEqual(['11111111-1111-4111-8111-111111111111']);
  });

  it('encodes facet values for use in a URL', () => {
    const href = buildCatalogSearchHref({
      query: '',
      body: [],
      discipline: ['yoga & balance'],
      level: ['beginner level'],
      equipment: [],
      channel: [],
    });
    expect(href).toContain('discipline=yoga+%26+balance');
    expect(href).toContain('level=beginner+level');
    const url = new URL(href, 'http://localhost');
    expect(url.searchParams.getAll('discipline')).toEqual(['yoga & balance']);
    expect(url.searchParams.getAll('level')).toEqual(['beginner level']);
  });

  it('keeps the cursor when only new facets are selected', () => {
    const href = buildCatalogSearchHref({
      query: '',
      body: [],
      discipline: ['yoga'],
      level: [],
      equipment: ['mat'],
      channel: [],
      cursor: 'next-page',
    });
    const url = new URL(href, 'http://localhost');
    expect(url.searchParams.getAll('discipline')).toEqual(['yoga']);
    expect(url.searchParams.getAll('equipment')).toEqual(['mat']);
    expect(url.searchParams.get('cursor')).toBe('next-page');
  });

  it('appends a single duration range', () => {
    expect(buildCatalogSearchHref({ query: '', body: [], duration: ['20-30'] })).toBe(
      '/?duration=20-30',
    );
  });

  it('appends every repeated duration range in selection order', () => {
    const href = buildCatalogSearchHref({
      query: '',
      body: [],
      duration: ['60-plus', 'under-10', '30-45'],
    });
    expect(href).toBe('/?duration=60-plus&duration=under-10&duration=30-45');
  });

  it('trims duration values, drops empty values and removes duplicates', () => {
    const href = buildCatalogSearchHref({
      query: '',
      body: [],
      duration: [' 10-20 ', '', '10-20', '   ', ' 20-30 '],
    });
    const url = new URL(href, 'http://localhost');
    expect(url.searchParams.getAll('duration')).toEqual(['10-20', '20-30']);
  });

  it('places duration parameters after channel and before the cursor', () => {
    const href = buildCatalogSearchHref({
      query: 'morning',
      body: ['hips'],
      discipline: ['yoga'],
      level: ['beginner'],
      equipment: ['mat'],
      channel: ['11111111-1111-4111-8111-111111111111'],
      duration: ['10-20', '60-plus'],
      cursor: 'next-page',
    });
    expect(href).toBe(
      '/?q=morning&body=hips&discipline=yoga&level=beginner&equipment=mat&channel=11111111-1111-4111-8111-111111111111&duration=10-20&duration=60-plus&cursor=next-page',
    );
  });

  it('keeps links without duration byte-identical', () => {
    expect(buildCatalogSearchHref({ query: '', body: [], duration: [] })).toBe('/');
    expect(
      buildCatalogSearchHref({
        query: 'desk',
        body: ['lower-body'],
        duration: [],
        cursor: null,
      }),
    ).toBe('/?q=desk&body=lower-body');
  });
});
