import type { RoutineTag } from './catalog';
import type { TagKind } from './taxonomy';

export interface RoutineTagGroup {
  kind: TagKind;
  label: string;
  tags: RoutineTag[];
}

export function groupRoutineTags(tags: RoutineTag[]): RoutineTagGroup[] {
  throw new Error('not implemented');
}

export function buildRoutineShareUrl(origin: string, routineId: string): string {
  throw new Error('not implemented');
}
