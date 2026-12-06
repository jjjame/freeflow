import type { RoutineTag } from './catalog';
import type { TagKind } from './taxonomy';

export interface RoutineTagGroup {
  kind: TagKind;
  label: string;
  tags: RoutineTag[];
}

const tagGroupKinds: { kind: TagKind; label: string }[] = [
  { kind: 'body_focus', label: 'Body focus' },
  { kind: 'discipline', label: 'Discipline' },
  { kind: 'experience_level', label: 'Experience level' },
  { kind: 'equipment', label: 'Equipment' },
];

export function groupRoutineTags(tags: RoutineTag[]): RoutineTagGroup[] {
  return tagGroupKinds
    .map(({ kind, label }) => ({
      kind,
      label,
      tags: tags.filter((tag) => tag.kind === kind),
    }))
    .filter((group) => group.tags.length > 0);
}

export function buildRoutineShareUrl(origin: string, routineId: string): string {
  return `${origin.replace(/\/+$/, '')}/routines/${routineId}`;
}
