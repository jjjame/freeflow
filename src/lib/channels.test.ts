import { describe, expect, it } from 'vitest';
import {
  isValidYoutubeChannelId,
  normalizeChannelDisplayName,
  normalizeYoutubeChannelId,
} from './channels';

describe('YouTube channel id normalization', () => {
  it('trims surrounding spaces and leaves the remaining value unchanged', () => {
    expect(normalizeYoutubeChannelId('  UC-AbC_123  ')).toBe('UC-AbC_123');
  });

  it('trims tabs and newlines around the value', () => {
    expect(normalizeYoutubeChannelId('\tUC-AbC_123\n')).toBe('UC-AbC_123');
  });

  it('preserves internal whitespace and letter case', () => {
    expect(normalizeYoutubeChannelId('  AB cd  ')).toBe('AB cd');
  });
});

describe('channel display name normalization', () => {
  it('trims surrounding spaces without collapsing internal spacing', () => {
    expect(normalizeChannelDisplayName('  Free  Flow Studio  ')).toBe('Free  Flow Studio');
  });

  it('trims tabs and newlines around the name', () => {
    expect(normalizeChannelDisplayName('\tFree Flow Studio\n')).toBe('Free Flow Studio');
  });
});

describe('YouTube channel id validation', () => {
  it('accepts the minimum and maximum lengths', () => {
    expect(isValidYoutubeChannelId('abc')).toBe(true);
    expect(isValidYoutubeChannelId('A'.repeat(100))).toBe(true);
  });

  it('accepts letters, digits, underscores and hyphens', () => {
    expect(isValidYoutubeChannelId('A_b-9')).toBe(true);
  });

  it('rejects values below the minimum length', () => {
    expect(isValidYoutubeChannelId('ab')).toBe(false);
  });

  it('rejects values above the maximum length', () => {
    expect(isValidYoutubeChannelId('A'.repeat(101))).toBe(false);
  });

  it('rejects blank and whitespace-only values', () => {
    expect(isValidYoutubeChannelId('')).toBe(false);
    expect(isValidYoutubeChannelId('   ')).toBe(false);
  });

  it('rejects whitespace-padded values', () => {
    expect(isValidYoutubeChannelId(' UCabc123 ')).toBe(false);
  });

  it('rejects punctuation and internal whitespace', () => {
    expect(isValidYoutubeChannelId('UC.abc123')).toBe(false);
    expect(isValidYoutubeChannelId('UC/abc123')).toBe(false);
    expect(isValidYoutubeChannelId('UC abc123')).toBe(false);
    expect(isValidYoutubeChannelId('UC\nabc123')).toBe(false);
  });

  it('rejects non-ASCII letters', () => {
    expect(isValidYoutubeChannelId('UC-é')).toBe(false);
  });
});
