export interface DurationRange {
  id: string;
  label: string;
  lowerSeconds: number;
  upperSeconds: number | null;
}

export const DURATION_RANGES: DurationRange[] = [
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

const knownDurationRangeIds = new Set(DURATION_RANGES.map((range) => range.id));

function durationRangeError(message: string): Error {
  const error = new Error(`DURATION_RANGES ${message}`);
  error.name = 'DurationRangesError';
  return error;
}

export function normalizeDurationRangeIds(values: readonly string[]): string[] {
  const normalized: string[] = [];
  for (const value of values) {
    const id = value.trim();
    if (id && knownDurationRangeIds.has(id) && !normalized.includes(id)) {
      normalized.push(id);
    }
  }
  return normalized;
}

export function resolveDurationRanges(values: readonly string[] = []): DurationRange[] {
  const resolved: DurationRange[] = [];
  for (const id of normalizeDurationRangeIds(values)) {
    const range = DURATION_RANGES.find((candidate) => candidate.id === id);
    if (range) {
      resolved.push(range);
    }
  }
  return resolved;
}

export function validateDurationRanges(ranges: readonly DurationRange[]): void {
  if (ranges.length === 0) {
    throw durationRangeError('must contain at least one range');
  }
  const ids = new Set<string>();
  let previous: DurationRange | undefined;
  for (const range of ranges) {
    if (!range.id.trim()) {
      throw durationRangeError('has a blank id');
    }
    if (!range.label.trim()) {
      throw durationRangeError(`has a blank label for ${range.id}`);
    }
    if (!Number.isInteger(range.lowerSeconds) || range.lowerSeconds < 0) {
      throw durationRangeError(`has an invalid lower bound for ${range.id}`);
    }
    if (
      range.upperSeconds !== null &&
      (!Number.isInteger(range.upperSeconds) || range.upperSeconds - range.lowerSeconds <= 0)
    ) {
      throw durationRangeError(`has an invalid upper bound for ${range.id}`);
    }
    if (ids.has(range.id)) {
      throw durationRangeError(`has a duplicate id ${range.id}`);
    }
    ids.add(range.id);
    if (previous) {
      if (previous.upperSeconds === null) {
        throw durationRangeError(`has an open-ended range before ${range.id}`);
      }
      if (range.lowerSeconds < previous.lowerSeconds) {
        throw durationRangeError(`has a lower bound below ${previous.id}`);
      }
      if (range.lowerSeconds < previous.upperSeconds) {
        throw durationRangeError(`has overlapping bounds for ${range.id}`);
      }
    }
    previous = range;
  }
}
