import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogRoutineDetail } from './catalog';
import {
  canonicalPreferences,
  isDailySelectionCurrent,
  localDateKey,
  parseDailyRequest,
  preferencesKey,
  pruneRecommendationHistory,
  sanitizePreferences,
  selectDailyCandidate,
  type DailySelectionInput,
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
        channel: [CHANNEL_B, 'channel-c'],
      },
      KNOWN,
    );

    expect(sanitized).toEqual({
      body: ['full-body', 'lower-body'],
      discipline: ['yoga'],
      level: ['intermediate'],
      equipment: ['strap'],
      duration: ['20-30'],
      channel: [CHANNEL_B],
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

describe('daily candidate selection', () => {
  const SELECTION_DATE = '2026-05-17';
  const SELECTION_KEY =
    '{"body":[],"discipline":[],"level":[],"equipment":[],"duration":[],"channel":[]}';

  function candidate(id: string): CatalogRoutineDetail {
    return {
      id,
      title: `Synthetic Routine ${id}`,
      channel: 'Synthetic Selection Channel',
      durationSeconds: 600,
      sourceStatus: 'available',
      youtubeVideoId: `synthetic-video-${id}`,
      tags: [],
    };
  }

  function selectionInput(overrides: Partial<DailySelectionInput> = {}): DailySelectionInput {
    return {
      candidates: [],
      selection: null,
      history: [],
      date: SELECTION_DATE,
      preferencesKey: SELECTION_KEY,
      alternative: false,
      ...overrides,
    };
  }

  function storedSelection(
    routineId: string,
    overrides: Partial<{ date: string; preferencesKey: string }> = {},
  ) {
    return {
      date: SELECTION_DATE,
      preferencesKey: SELECTION_KEY,
      routineId,
      ...overrides,
    };
  }

  it('returns no_match when there are no candidates', () => {
    expect(selectDailyCandidate(selectionInput())).toEqual({ status: 'no_match', routine: null });
  });

  it('keeps the stored routine when the local date and preference key still match', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second],
        selection: storedSelection(first.id),
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: first });
  });

  it('selects the first candidate outside the recent history when no current selection applies', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');
    const third = candidate('candidate-c');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second, third],
        history: [first.id, second.id],
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: third });
  });

  it('rejects a stored selection from a different preference key', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second],
        selection: storedSelection(first.id, { preferencesKey: 'different-key' }),
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: first });
  });

  it('rejects a stored selection from a different local date', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second],
        selection: storedSelection(first.id, { date: '2026-05-16' }),
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: first });
  });

  it('does not keep a stored routine that is no longer a candidate', () => {
    const second = candidate('candidate-b');
    const third = candidate('candidate-c');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [second, third],
        selection: storedSelection('candidate-a'),
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: second });
  });

  it('treats the history entry at index 29 as inside the exclusion window', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');
    const history = Array.from({ length: 29 }, (_, index) => `history-${index}`);
    history.push(first.id);

    const outcome = selectDailyCandidate(selectionInput({ candidates: [first, second], history }));

    expect(outcome).toEqual({ status: 'selected', routine: second });
  });

  it('treats the history entry at index 30 as outside the exclusion window', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');
    const history = Array.from({ length: 30 }, (_, index) => `history-${index}`);
    history.push(first.id);

    const outcome = selectDailyCandidate(selectionInput({ candidates: [first, second], history }));

    expect(outcome).toEqual({ status: 'selected', routine: first });
  });

  it('reuses the first candidate when every candidate appears in the recent history', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second],
        history: [second.id, first.id],
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: first });
  });

  it('chooses a different candidate for an alternative request', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second],
        selection: storedSelection(first.id),
        alternative: true,
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: second });
  });

  it('excludes the previously stored routine from alternatives when its selection date is stale', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second],
        selection: storedSelection(second.id, { date: '2026-05-16' }),
        history: [second.id],
        alternative: true,
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: first });
  });

  it('prefers an alternative outside the recent history', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');
    const third = candidate('candidate-c');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second, third],
        selection: storedSelection(first.id),
        history: [second.id],
        alternative: true,
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: third });
  });

  it('falls back to the first different candidate when every alternative is in history', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first, second],
        selection: storedSelection(first.id),
        history: [second.id],
        alternative: true,
      }),
    );

    expect(outcome).toEqual({ status: 'selected', routine: second });
  });

  it('keeps the current routine and reports no different match when no alternative exists', () => {
    const first = candidate('candidate-a');

    const outcome = selectDailyCandidate(
      selectionInput({
        candidates: [first],
        selection: storedSelection(first.id),
        alternative: true,
      }),
    );

    expect(outcome).toEqual({ status: 'no_different_match', routine: first });
  });

  it('produces the same outcome for repeated identical inputs', () => {
    const first = candidate('candidate-a');
    const second = candidate('candidate-b');
    const input = selectionInput({
      candidates: [first, second],
      history: [first.id],
    });

    expect(selectDailyCandidate(input)).toEqual(selectDailyCandidate(input));
  });
});

describe('recommendation history pruning', () => {
  const ELIGIBLE = ['candidate-a', 'candidate-b'];

  it('keeps only ids present in the eligible candidate set in stored order', () => {
    const history = [
      'candidate-b',
      'deleted-routine',
      'candidate-a',
      'draft-routine',
      'unavailable-routine',
    ];

    expect(pruneRecommendationHistory(history, ELIGIBLE)).toEqual(['candidate-b', 'candidate-a']);
  });

  it('removes duplicate history ids and keeps the first occurrence', () => {
    const history = ['candidate-a', 'candidate-a', 'candidate-b', 'candidate-a'];

    expect(pruneRecommendationHistory(history, ELIGIBLE)).toEqual(['candidate-a', 'candidate-b']);
  });

  it('returns no history entries when the eligible candidate set is empty', () => {
    const history = ['deleted-routine', 'unavailable-routine'];

    expect(pruneRecommendationHistory(history, [])).toEqual([]);
  });
});
