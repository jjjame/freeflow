import { describe, expect, it } from 'vitest';
import {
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
