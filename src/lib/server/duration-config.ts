import { DURATION_RANGES, validateDurationRanges, type DurationRange } from '../duration-ranges';

export function loadDurationRanges(
  ranges: readonly DurationRange[] = DURATION_RANGES,
): readonly DurationRange[] {
  validateDurationRanges(ranges);
  return ranges;
}
