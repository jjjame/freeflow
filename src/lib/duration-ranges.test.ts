import { describe, expect, it } from 'vitest';
import {
  DURATION_RANGES,
  normalizeDurationRangeIds,
  validateDurationRanges,
  type DurationRange,
} from './duration-ranges';
import { loadDurationRanges } from './server/duration-config';

const approvedRanges: DurationRange[] = [
  {
    id: 'under-10',
    label: 'Under 10 min (0:00–9:59)',
    lowerSeconds: 0,
    upperSeconds: 600,
  },
  {
    id: '10-20',
    label: '10–20 min (10:00–19:59)',
    lowerSeconds: 600,
    upperSeconds: 1200,
  },
  {
    id: '20-30',
    label: '20–30 min (20:00–29:59)',
    lowerSeconds: 1200,
    upperSeconds: 1800,
  },
  {
    id: '30-45',
    label: '30–45 min (30:00–44:59)',
    lowerSeconds: 1800,
    upperSeconds: 2700,
  },
  {
    id: '45-60',
    label: '45–60 min (45:00–59:59)',
    lowerSeconds: 2700,
    upperSeconds: 3600,
  },
  {
    id: '60-plus',
    label: '60+ min (60:00 and over)',
    lowerSeconds: 3600,
    upperSeconds: null,
  },
];

function range(
  id: string,
  lowerSeconds: number,
  upperSeconds: number | null,
  label = `Duration ${id}`,
): DurationRange {
  return { id, label, lowerSeconds, upperSeconds };
}

describe('DURATION_RANGES', () => {
  it('records the approved ordered non-overlapping table with exact labels', () => {
    expect(DURATION_RANGES).toEqual(approvedRanges);
  });

  it.each<[number, string]>([
    [0, 'under-10'],
    [1, 'under-10'],
    [599, 'under-10'],
    [600, '10-20'],
    [601, '10-20'],
    [1199, '10-20'],
    [1200, '20-30'],
    [1201, '20-30'],
    [1799, '20-30'],
    [1800, '30-45'],
    [1801, '30-45'],
    [2699, '30-45'],
    [2700, '45-60'],
    [2701, '45-60'],
    [3599, '45-60'],
    [3600, '60-plus'],
    [3601, '60-plus'],
    [7200, '60-plus'],
  ])('classifies %i seconds only into %s', (seconds, expectedId) => {
    const matchingIds = DURATION_RANGES.filter(
      (durationRange) =>
        seconds >= durationRange.lowerSeconds &&
        (durationRange.upperSeconds === null || seconds < durationRange.upperSeconds),
    ).map((durationRange) => durationRange.id);
    expect(matchingIds).toEqual([expectedId]);
  });
});

describe('normalizeDurationRangeIds', () => {
  it('returns an empty selection for no values', () => {
    expect(normalizeDurationRangeIds([])).toEqual([]);
  });

  it('trims values and drops empty or whitespace-only values', () => {
    expect(normalizeDurationRangeIds([' under-10 ', '', '   ', '60-plus '])).toEqual([
      'under-10',
      '60-plus',
    ]);
  });

  it('removes duplicates while preserving the first occurrence order', () => {
    expect(normalizeDurationRangeIds(['20-30', 'under-10', '20-30', 'under-10'])).toEqual([
      '20-30',
      'under-10',
    ]);
  });

  it('ignores unknown ids while keeping known ids', () => {
    expect(normalizeDurationRangeIds(['not-a-range', '20-30', 'bogus', '60-plus'])).toEqual([
      '20-30',
      '60-plus',
    ]);
  });

  it('preserves the caller order rather than the table order', () => {
    expect(normalizeDurationRangeIds(['60-plus', 'under-10', '20-30'])).toEqual([
      '60-plus',
      'under-10',
      '20-30',
    ]);
  });
});

describe('validateDurationRanges', () => {
  it('accepts the approved table', () => {
    expect(() => validateDurationRanges(DURATION_RANGES)).not.toThrow();
  });

  it('rejects an empty table', () => {
    expect(() => validateDurationRanges([])).toThrow(/DURATION_RANGES/);
  });

  it.each<[string, DurationRange[]]>([
    ['a blank id', [range('   ', 0, 600), range('10-20', 600, 1200)]],
    ['a blank label', [{ id: 'under-10', label: '   ', lowerSeconds: 0, upperSeconds: 600 }]],
    ['a non-integer lower bound', [range('under-10', 0.5, 600.5)]],
    ['a negative lower bound', [range('under-10', -1, 600)]],
    ['a zero upper width', [range('under-10', 600, 600)]],
    ['a negative upper width', [range('under-10', 600, 599)]],
    ['a non-integer upper width', [range('under-10', 0, 600.5)]],
    ['a duplicate id', [range('under-10', 0, 600), range('under-10', 600, 1200)]],
    [
      'an open-ended range followed by another range',
      [range('under-10', 0, null), range('10-20', 600, 1200)],
    ],
    [
      'a lower bound below the previous lower bound',
      [range('under-10', 600, 1200), range('10-20', 0, 600)],
    ],
    ['overlapping ranges', [range('under-10', 0, 700), range('10-20', 600, 1200)]],
  ])('rejects %s', (_, ranges) => {
    expect(() => validateDurationRanges(ranges)).toThrow(/DURATION_RANGES/);
  });

  it('does not reorder a valid supplied table', () => {
    const supplied = [
      { id: 'z-first', label: 'Z first', lowerSeconds: 0, upperSeconds: 600 },
      { id: 'a-second', label: 'A second', lowerSeconds: 600, upperSeconds: 1200 },
    ];
    validateDurationRanges(supplied);
    expect(supplied.map((durationRange) => durationRange.id)).toEqual(['z-first', 'a-second']);
  });

  it('does not reorder a rejected supplied table', () => {
    const supplied = [range('under-10', 600, 1200), range('10-20', 0, 600)];
    expect(() => validateDurationRanges(supplied)).toThrow(/DURATION_RANGES/);
    expect(supplied.map((durationRange) => durationRange.id)).toEqual(['under-10', '10-20']);
  });
});

describe('loadDurationRanges', () => {
  it('returns the approved table by default', () => {
    expect(loadDurationRanges()).toEqual(approvedRanges);
  });

  it('returns a supplied valid table', () => {
    const supplied = [range('z-first', 0, 600), range('a-second', 600, 1200)];
    expect(loadDurationRanges(supplied)).toEqual(supplied);
  });

  it('throws for an invalid table', () => {
    expect(() => loadDurationRanges([range('under-10', 600, 600)])).toThrow(/DURATION_RANGES/);
  });
});
