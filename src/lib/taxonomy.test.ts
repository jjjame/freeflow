import { describe, expect, it } from 'vitest';
import { normalizeTagName, slugifyTagName } from './taxonomy';

describe('tag name normalization', () => {
  it('trims surrounding whitespace and lowercases ASCII letters', () => {
    expect(normalizeTagName('  Upper Body  ')).toBe('upper body');
  });

  it('trims tabs and newlines around the name', () => {
    expect(normalizeTagName('\tUpper Body\n')).toBe('upper body');
  });

  it('normalizes decomposed Unicode to the composed NFKC form', () => {
    expect(normalizeTagName('Cafe\u0301')).toBe('café');
  });

  it('normalizes full-width Unicode characters with NFKC', () => {
    expect(normalizeTagName('ＵＰＰＥＲ')).toBe('upper');
  });
});

describe('tag name slugging', () => {
  it('derives a lowercase hyphenated slug from the normalized name', () => {
    expect(slugifyTagName('  Upper Body ')).toBe('upper-body');
  });

  it('collapses every non-alphanumeric run to one hyphen', () => {
    expect(slugifyTagName('  Hip & Lower-Back (Release)  ')).toBe('hip-lower-back-release');
  });

  it('drops non-ASCII letters while keeping digits', () => {
    expect(slugifyTagName('Café Level 2')).toBe('caf-level-2');
  });

  it('trims leading and trailing separators', () => {
    expect(slugifyTagName('--Upper Body--')).toBe('upper-body');
  });
});
