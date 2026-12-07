import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canonicalPreferences,
  isDailySelectionCurrent,
  localDateKey,
  parseDailyRequest,
  preferencesKey,
  sanitizePreferences,
  type KnownFacetValues,
} from './daily';
import type { VisitorPreferences } from './local-data';

const CHANNEL_A = '11111111-1111-4111-8111-111111111111';
const CHANNEL_B = '77777777-7777-4777-8777-777777777777';
const CURRENT_ROUTINE_ID = '10000000-0000-4000-8000-000000000016';

const KNOWN: KnownFacetValues = {
  body: ['full-body', 'lower-body'],
  discipline: ['yoga', 'stretching'],
  level: ['beginner', 'intermediate'],
  equipment: ['mat', 'strap'],
  duration: ['10-20', '20-30'],
  channel: [CHANNEL_A, CHANNEL_B],
};

function emptyPreferences(): VisitorPreferences {
  return {
    body: [],
    discipline: [],
    level: [],
    equipment: [],
    duration: [],
    channel: [],
  };
}

describe('canonical preferences', () => {
  it('trims, removes blanks and duplicates, sorts every facet and fills empty facets', () => {
    const canonical = canonicalPreferences({
      body: [' upper-body ', '', 'upper-body', 'hips', '  '],
      discipline: ['yoga', 'yoga', ''],
      level: ['intermediate'],
      equipment: ['strap', ' strap '],
      duration: ['10-20', 'under-10', '10-20'],
      channel: ['channel-b', 'channel-a', 'channel-a', ' '],
    });

    expect(canonical).toEqual({
      body: ['hips', 'upper-body'],
      discipline: ['yoga'],
      level: ['intermediate'],
      equipment: ['strap'],
      duration: ['10-20', 'under-10'],
      channel: ['channel-a', 'channel-b'],
    });
  });

  it('treats absent facets as empty arrays', () => {
    expect(canonicalPreferences({ body: ['full-body'] })).toEqual({
      body: ['full-body'],
      discipline: [],
      level: [],
      equipment: [],
      duration: [],
      channel: [],
    });
  });

  it('produces the same key for differently ordered equivalent preferences', () => {
    const first = canonicalPreferences({
      body: ['hips', 'upper-body'],
      discipline: ['stretching', 'yoga'],
      channel: [CHANNEL_A, CHANNEL_B],
    });
    const second = canonicalPreferences({
      body: [' upper-body ', 'hips ', 'upper-body'],
      discipline: ['yoga', 'stretching', 'yoga'],
      channel: [CHANNEL_B, CHANNEL_A],
    });

    expect(second).toEqual(first);
    expect(preferencesKey(second)).toBe(preferencesKey(first));
    expect(preferencesKey(first).trim()).not.toBe('');
  });

  it('keeps the preference key stable across repeated calls', () => {
    const preferences = canonicalPreferences({
      body: ['lower-body'],
      duration: ['10-20'],
      channel: [CHANNEL_B],
    });

    expect(preferencesKey(preferences)).toBe(preferencesKey(preferences));
  });
});

describe('sanitising preferences against known options', () => {
  it('drops unknown values, canonicalises and never invents values', () => {
    const sanitized = sanitizePreferences(
      {
        body: [' lower-body ', 'unknown-body', 'full-body', 'full-body'],
        discipline: ['yoga', 'pilates'],
        level: [' intermediate '],
        equipment: ['blocks', 'strap'],
        duration: ['20-30', '60-plus'],
        channel: ['channel-b', 'channel-c'],
      },
      KNOWN,
    );

    expect(sanitized).toEqual({
      body: ['full-body', 'lower-body'],
      discipline: ['yoga'],
      level: ['intermediate'],
      equipment: ['strap'],
      duration: ['20-30'],
      channel: ['channel-b'],
    });
  });

  it('returns empty facets when every requested value is unknown', () => {
    const sanitized = sanitizePreferences(
      {
        body: ['unknown-body'],
        discipline: ['unknown-discipline'],
        level: ['unknown-level'],
        equipment: ['unknown-equipment'],
        duration: ['unknown-duration'],
        channel: ['unknown-channel'],
      },
      KNOWN,
    );

    expect(sanitized).toEqual(emptyPreferences());
  });

  it('accepts every known option for each facet', () => {
    const sanitized = sanitizePreferences(
      {
        body: ['full-body', 'lower-body'],
        discipline: ['yoga', 'stretching'],
        level: ['beginner', 'intermediate'],
        equipment: ['mat', 'strap'],
        duration: ['10-20', '20-30'],
        channel: [CHANNEL_A, CHANNEL_B],
      },
      KNOWN,
    );

    expect(sanitized).toEqual({
      body: ['full-body', 'lower-body'],
      discipline: ['stretching', 'yoga'],
      level: ['beginner', 'intermediate'],
      equipment: ['mat', 'strap'],
      duration: ['10-20', '20-30'],
      channel: [CHANNEL_A, CHANNEL_B],
    });
  });
});

describe('local date key', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses local calendar parts at the start and end of the local day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 17, 0, 0, 0));
    expect(localDateKey()).toBe('2026-05-17');

    vi.setSystemTime(new Date(2026, 4, 17, 23, 59, 59));
    expect(localDateKey()).toBe('2026-05-17');

    vi.setSystemTime(new Date(2026, 4, 18, 0, 0, 0));
    expect(localDateKey()).toBe('2026-05-18');
  });

  it('derives the key from local date parts rather than the UTC ISO string', () => {
    const date = new Date(2026, 0, 1, 0, 30, 0);
    date.toISOString = () => '2025-12-31T15:30:00.000Z';

    expect(localDateKey(date)).toBe('2026-01-01');
  });

  it('keeps the previous local date just before local midnight', () => {
    expect(localDateKey(new Date(2025, 11, 31, 23, 59, 59))).toBe('2025-12-31');
  });
});

describe('daily selection currency', () => {
  const selection = {
    date: '2026-05-17',
    preferencesKey: 'body=hips',
    routineId: CURRENT_ROUTINE_ID,
  };

  it('accepts a selection with the same local date and preference key', () => {
    expect(isDailySelectionCurrent(selection, '2026-05-17', 'body=hips')).toBe(true);
  });

  it('rejects a missing selection', () => {
    expect(isDailySelectionCurrent(null, '2026-05-17', 'body=hips')).toBe(false);
  });

  it('rejects a selection from a different local date', () => {
    expect(isDailySelectionCurrent(selection, '2026-05-18', 'body=hips')).toBe(false);
  });

  it('rejects a selection for a different preference key', () => {
    expect(isDailySelectionCurrent(selection, '2026-05-17', 'body=hamstrings')).toBe(false);
  });
});

describe('daily request parsing', () => {
  function requestParams(entries: [string, string][]): URLSearchParams {
    const params = new URLSearchParams();
    for (const [key, value] of entries) {
      params.append(key, value);
    }
    return params;
  }

  it('reads the local date, repeated facets and current routine id', () => {
    const params = requestParams([
      ['date', '2026-05-17'],
      ['body', 'hamstrings'],
      ['body', 'hips'],
      ['discipline', 'stretching'],
      ['level', 'intermediate'],
      ['equipment', 'strap'],
      ['duration', '10-20'],
      ['channel', CHANNEL_A],
      ['current', CURRENT_ROUTINE_ID],
    ]);

    expect(parseDailyRequest(params)).toEqual({
      ok: true,
      request: {
        date: '2026-05-17',
        preferences: {
          body: ['hamstrings', 'hips'],
          discipline: ['stretching'],
          level: ['intermediate'],
          equipment: ['strap'],
          duration: ['10-20'],
          channel: [CHANNEL_A],
        },
        currentRoutineId: CURRENT_ROUTINE_ID,
      },
    });
  });

  it('treats an absent current routine id as no current routine', () => {
    const result = parseDailyRequest(requestParams([['date', '2026-05-17']]));

    expect(result).toEqual({
      ok: true,
      request: {
        date: '2026-05-17',
        preferences: emptyPreferences(),
        currentRoutineId: null,
      },
    });
  });

  it('ignores free-text and unknown query parameters', () => {
    const params = requestParams([
      ['date', '2026-05-17'],
      ['q', 'back pain'],
      ['freeText', 'morning'],
      ['body', 'hamstrings'],
    ]);

    expect(parseDailyRequest(params)).toEqual({
      ok: true,
      request: {
        date: '2026-05-17',
        preferences: { ...emptyPreferences(), body: ['hamstrings'] },
        currentRoutineId: null,
      },
    });
  });

  const invalidDates: [string, string[]][] = [
    ['an absent date', []],
    ['an empty date', ['date=']],
    ['a non-padded date', ['date=2026-5-17']],
    ['a compact date', ['date=20260517']],
    ['an impossible calendar date', ['date=2026-02-30']],
    ['an out-of-range month', ['date=2026-13-01']],
    ['a date with a time', ['date=2026-05-17T00:00:00.000Z']],
  ];

  for (const [label, entries] of invalidDates) {
    it(`rejects ${label} with invalid_date`, () => {
      const dateEntries = entries.map((entry) => {
        const [key, value] = entry.split('=');
        return [key, value] as [string, string];
      });

      expect(parseDailyRequest(requestParams(dateEntries))).toEqual({
        ok: false,
        error: 'invalid_date',
      });
    });
  }

  const invalidCurrentValues: [string, string][] = [
    ['a non-uuid value', 'not-a-current-routine'],
    ['a numeric value', '123'],
    ['a uuid with a non-hex character', '10000000-0000-4000-8000-00000000000g'],
    ['a truncated uuid', '10000000-0000-4000-8000-00000000001'],
  ];

  for (const [label, current] of invalidCurrentValues) {
    it(`rejects ${label} as an invalid_request`, () => {
      const params = requestParams([
        ['date', '2026-05-17'],
        ['current', current],
      ]);

      expect(parseDailyRequest(params)).toEqual({ ok: false, error: 'invalid_request' });
    });
  }
});
