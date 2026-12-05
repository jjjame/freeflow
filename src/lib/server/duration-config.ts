import { DURATION_RANGES, type DurationRange } from '../duration-ranges';

export function loadDurationRanges(
  _ranges: readonly DurationRange[] = DURATION_RANGES,
): readonly DurationRange[] {
  throw new Error('duration range loading not implemented');
}
