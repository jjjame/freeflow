import { describe, expect, it } from 'vitest';
import { AUDIT_RETENTION_DAYS, retentionCutoff } from './retention';

describe('retention cutoff', () => {
  it('exports the shared ninety-day audit retention window', () => {
    expect(AUDIT_RETENTION_DAYS).toBe(90);
    expect(retentionCutoff(new Date('2026-12-06T12:00:00.000Z'))).toEqual(
      new Date('2026-09-07T12:00:00.000Z'),
    );
  });

  it.each([
    ['2026-12-06T12:00:00.000Z', '2026-09-07T12:00:00.000Z'],
    ['2026-03-01T00:00:00.000Z', '2025-12-01T00:00:00.000Z'],
    ['2026-01-01T00:00:00.000Z', '2025-10-03T00:00:00.000Z'],
  ])('subtracts exactly ninety days from %s', (now, expected) => {
    const input = new Date(now);

    expect(retentionCutoff(input)).toEqual(new Date(expected));
  });

  it('does not mutate the supplied reference time', () => {
    const now = new Date('2026-12-06T12:00:00.000Z');

    retentionCutoff(now);

    expect(now).toEqual(new Date('2026-12-06T12:00:00.000Z'));
  });
});
