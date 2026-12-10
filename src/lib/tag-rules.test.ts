import { describe, expect, it } from 'vitest';
import { matchRoutineTags, type MatchedTag, type TagAliasTag } from './tag-rules';

const seededTags: TagAliasTag[] = [
  { id: 'body-full-body', kind: 'body_focus', name: 'Full Body', aliases: ['full body'] },
  { id: 'body-upper-body', kind: 'body_focus', name: 'Upper Body', aliases: ['upper body'] },
  { id: 'body-lower-body', kind: 'body_focus', name: 'Lower Body', aliases: ['lower body'] },
  { id: 'body-hips', kind: 'body_focus', name: 'Hips', aliases: ['hips'] },
  {
    id: 'body-hamstrings',
    kind: 'body_focus',
    name: 'Hamstrings',
    aliases: ['hamstring', 'hamstrings'],
  },
  {
    id: 'body-shoulders',
    kind: 'body_focus',
    name: 'Shoulders',
    aliases: ['shoulder', 'shoulders'],
  },
  { id: 'body-neck', kind: 'body_focus', name: 'Neck', aliases: ['neck'] },
  {
    id: 'body-core',
    kind: 'body_focus',
    name: 'Core',
    aliases: ['core', 'core strength', 'abdominal', 'abdominals', 'abs'],
  },
  { id: 'body-back', kind: 'body_focus', name: 'Back', aliases: ['back'] },
  {
    id: 'body-hip-flexors',
    kind: 'body_focus',
    name: 'Hip Flexors',
    aliases: ['hip flexor', 'hip flexors'],
  },
  { id: 'discipline-mobility', kind: 'discipline', name: 'Mobility', aliases: ['mobility'] },
  { id: 'discipline-yoga', kind: 'discipline', name: 'Yoga', aliases: ['yoga'] },
  { id: 'discipline-stretching', kind: 'discipline', name: 'Stretching', aliases: ['stretching'] },
  {
    id: 'discipline-combination',
    kind: 'discipline',
    name: 'Combination',
    aliases: ['combination'],
  },
  {
    id: 'experience-beginner',
    kind: 'experience_level',
    name: 'Beginner',
    aliases: ['beginner'],
  },
  {
    id: 'experience-intermediate',
    kind: 'experience_level',
    name: 'Intermediate',
    aliases: ['intermediate'],
  },
  { id: 'experience-advanced', kind: 'experience_level', name: 'Advanced', aliases: ['advanced'] },
  { id: 'equipment-mat', kind: 'equipment', name: 'Mat', aliases: ['mat'] },
  {
    id: 'equipment-blocks',
    kind: 'equipment',
    name: 'Blocks',
    aliases: ['block', 'blocks', 'yoga block', 'yoga blocks'],
  },
  { id: 'equipment-strap', kind: 'equipment', name: 'Strap', aliases: ['strap'] },
];

function match(text: string, tags: TagAliasTag[] = seededTags): MatchedTag[] {
  return matchRoutineTags({ title: text, description: '', tags });
}

function matchTitleAndDescription(title: string, description: string): MatchedTag[] {
  return matchRoutineTags({ title, description, tags: seededTags });
}

function labels(tags: MatchedTag[]): string[] {
  return tags.map((tag) => `${tag.kind}:${tag.name}`);
}

describe('seeded alias matching', () => {
  it.each(['core', 'core strength', 'abdominal', 'abdominals', 'abs'])(
    'matches the Core alias %s',
    (alias) => {
      expect(labels(match(alias))).toEqual(['body_focus:Core']);
    },
  );

  it('matches the Back alias', () => {
    expect(labels(match('back'))).toEqual(['body_focus:Back']);
  });

  it.each(['hip flexor', 'hip flexors'])('matches the Hip Flexors alias %s', (alias) => {
    expect(labels(match(alias))).toEqual(['body_focus:Hip Flexors']);
  });

  it.each([
    ['block', ['equipment:Blocks']],
    ['blocks', ['equipment:Blocks']],
    ['yoga block', ['discipline:Yoga', 'equipment:Blocks']],
    ['yoga blocks', ['discipline:Yoga', 'equipment:Blocks']],
  ])('matches the Blocks alias %s', (alias, expected) => {
    expect(labels(match(alias))).toEqual(expected);
  });

  it.each(['hamstring', 'hamstrings'])('matches the Hamstrings alias %s', (alias) => {
    expect(labels(match(alias))).toEqual(['body_focus:Hamstrings']);
  });

  it.each(['shoulder', 'shoulders'])('matches the Shoulders alias %s', (alias) => {
    expect(labels(match(alias))).toEqual(['body_focus:Shoulders']);
  });
});

describe('normalised matching', () => {
  it('matches regardless of letter casing', () => {
    expect(labels(match('CORE STRENGTH'))).toEqual(['body_focus:Core']);
    expect(labels(match('Hip Flexors'))).toEqual(['body_focus:Hip Flexors']);
  });

  it('matches around surrounding whitespace', () => {
    expect(labels(match('\n\t  hips  \r\n'))).toEqual(['body_focus:Hips']);
  });

  it('matches around punctuation', () => {
    expect(labels(match('(abs).'))).toEqual(['body_focus:Core']);
    expect(labels(match('"blocks"!'))).toEqual(['equipment:Blocks']);
  });

  it('normalises Unicode compatibility forms', () => {
    expect(labels(match('ＣＯＲＥ'))).toEqual(['body_focus:Core']);
    expect(labels(match('ｈｉｐ　ｆｌｅｘｏｒｓ'))).toEqual(['body_focus:Hip Flexors']);
  });

  it('collapses inner whitespace before matching a phrase alias', () => {
    expect(labels(match('core\t\tstrength'))).toEqual(['body_focus:Core']);
    expect(labels(match('hip\nflexors'))).toEqual(['body_focus:Hip Flexors']);
  });

  it('matches a title or a description independently', () => {
    expect(labels(matchTitleAndDescription('Evening session', 'A gentle mobility flow'))).toEqual([
      'discipline:Mobility',
    ]);
  });

  it('matches an empty description with a title phrase', () => {
    expect(labels(matchTitleAndDescription('Core strength', ''))).toEqual(['body_focus:Core']);
  });
});

describe('leading quantities', () => {
  it.each([
    ['1 block', ['equipment:Blocks']],
    ['2 blocks', ['equipment:Blocks']],
    ['three yoga blocks', ['discipline:Yoga', 'equipment:Blocks']],
  ])('matches %s without treating the quantity as part of the alias', (text, expected) => {
    expect(labels(match(text))).toEqual(expected);
  });
});

describe('whole phrase boundaries', () => {
  it.each([
    'absolute',
    'score',
    'encore',
    'blocking',
    'shipshape',
    'backpack',
    'necklace',
    'material',
    'strapping',
  ])('does not match an alias inside the longer word %s', (word) => {
    expect(labels(match(word))).toEqual([]);
  });

  it('ignores an unknown phrase without creating a tag', () => {
    expect(match('quiet evening wind down')).toEqual([]);
  });

  it('returns nothing for empty text', () => {
    expect(match('')).toEqual([]);
  });
});

describe('facet selection', () => {
  it('selects every matched body-focus and equipment tag', () => {
    expect(labels(match('hips and core with blocks and a strap'))).toEqual([
      'body_focus:Core',
      'body_focus:Hips',
      'equipment:Blocks',
      'equipment:Strap',
    ]);
  });

  it('selects a single matched experience level', () => {
    expect(labels(match('beginner'))).toEqual(['experience_level:Beginner']);
  });

  it('selects a single matched discipline', () => {
    expect(labels(match('yoga'))).toEqual(['discipline:Yoga']);
  });

  it('leaves the experience facet unspecified when several experience levels match', () => {
    expect(labels(match('beginner advanced'))).toEqual([]);
  });

  it('leaves the discipline facet unspecified when several disciplines match', () => {
    expect(labels(match('mobility yoga'))).toEqual([]);
  });

  it('keeps body tags while an ambiguous experience and discipline facet stays unspecified', () => {
    expect(labels(match('beginner advanced yoga mobility hips'))).toEqual(['body_focus:Hips']);
  });

  it('counts a tag matched by several aliases once', () => {
    expect(labels(match('core strength, abs, abdominal and abdominals'))).toEqual([
      'body_focus:Core',
    ]);
  });

  it('counts a tag matched in both title and description once', () => {
    expect(labels(matchTitleAndDescription('Core work', 'Core strength focus'))).toEqual([
      'body_focus:Core',
    ]);
  });

  it('co-matches Yoga and Blocks for the overlapping yoga block phrase', () => {
    expect(labels(match('yoga block'))).toEqual(['discipline:Yoga', 'equipment:Blocks']);
  });
});

describe('deterministic output', () => {
  it('produces the same matches for repeated processing', () => {
    const first = match('hips, core strength, 2 blocks, strap, beginner, stretching');
    const second = match('hips, core strength, 2 blocks, strap, beginner, stretching');

    expect(second).toEqual(first);
  });

  it('sorts by kind, lower name and id', () => {
    const shuffled = [...seededTags].reverse();

    expect(
      labels(match('hips hip flexors back core yoga strap blocks beginner', shuffled)),
    ).toEqual([
      'body_focus:Back',
      'body_focus:Core',
      'body_focus:Hip Flexors',
      'body_focus:Hips',
      'discipline:Yoga',
      'equipment:Blocks',
      'equipment:Strap',
      'experience_level:Beginner',
    ]);
  });
});
