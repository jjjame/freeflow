import { describe, expect, it } from 'vitest';
import type { RoutineTag } from './catalog';
import { buildRoutineShareUrl, groupRoutineTags } from './routine-detail';

const routineTags: RoutineTag[] = [
  {
    id: 'tag-body-upper',
    kind: 'body_focus',
    name: 'Upper Body',
    slug: 'upper-body',
  },
  {
    id: 'tag-discipline-yoga',
    kind: 'discipline',
    name: 'Yoga',
    slug: 'yoga',
  },
  {
    id: 'tag-level-intermediate',
    kind: 'experience_level',
    name: 'Intermediate',
    slug: 'intermediate',
  },
  {
    id: 'tag-equipment-strap',
    kind: 'equipment',
    name: 'Strap',
    slug: 'strap',
  },
  {
    id: 'tag-body-shoulders',
    kind: 'body_focus',
    name: 'Shoulders',
    slug: 'shoulders',
  },
];

describe('groupRoutineTags', () => {
  it('groups every assigned tag under the four editorial kinds in display order', () => {
    expect(groupRoutineTags(routineTags)).toEqual([
      {
        kind: 'body_focus',
        label: 'Body focus',
        tags: [routineTags[0], routineTags[4]],
      },
      {
        kind: 'discipline',
        label: 'Discipline',
        tags: [routineTags[1]],
      },
      {
        kind: 'experience_level',
        label: 'Experience level',
        tags: [routineTags[2]],
      },
      {
        kind: 'equipment',
        label: 'Equipment',
        tags: [routineTags[3]],
      },
    ]);
  });

  it('keeps every assigned tag of a kind in its assigned order', () => {
    const grouped = groupRoutineTags([routineTags[4], routineTags[0]]);
    expect(grouped).toEqual([
      {
        kind: 'body_focus',
        label: 'Body focus',
        tags: [routineTags[4], routineTags[0]],
      },
    ]);
  });

  it('returns no groups for an empty assignment list', () => {
    expect(groupRoutineTags([])).toEqual([]);
  });
});

describe('buildRoutineShareUrl', () => {
  it('builds an absolute routine URL from the configured origin', () => {
    expect(
      buildRoutineShareUrl(
        'https://freeflow.example',
        '33333333-3333-4333-8333-333333333333',
      ),
    ).toBe('https://freeflow.example/routines/33333333-3333-4333-8333-333333333333');
  });

  it('trims a trailing slash from the origin', () => {
    expect(
      buildRoutineShareUrl(
        'https://freeflow.example/',
        '33333333-3333-4333-8333-333333333333',
      ),
    ).toBe('https://freeflow.example/routines/33333333-3333-4333-8333-333333333333');
  });
});
