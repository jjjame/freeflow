export interface DurationRange {
  id: string;
  label: string;
  lowerSeconds: number;
  upperSeconds: number | null;
}

export const DURATION_RANGES: DurationRange[] = [];

export function normalizeDurationRangeIds(values: readonly string[]): string[] {
  throw new Error('duration range normalisation not implemented');
}

export function validateDurationRanges(ranges: readonly DurationRange[]): void {
  throw new Error('duration range validation not implemented');
}
