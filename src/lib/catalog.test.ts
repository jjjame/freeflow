import { describe, expect, it } from 'vitest';
import { formatDuration, isPubliclyVisible } from './catalog';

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
