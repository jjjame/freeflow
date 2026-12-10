import type { TagKind } from './taxonomy';

export interface TagAliasTag {
  id: string;
  kind: TagKind;
  name: string;
  aliases: string[];
}

export interface MatchedTag {
  id: string;
  kind: TagKind;
  name: string;
}

export interface MatchRoutineTagsInput {
  title: string;
  description: string;
  tags: TagAliasTag[];
}

function normalizeText(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function matchesAlias(texts: string[], alias: string): boolean {
  const normalized = normalizeText(alias);
  if (!normalized) {
    return false;
  }
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u');
  return texts.some((text) => pattern.test(text));
}

const multiValueKinds: TagKind[] = ['body_focus', 'equipment'];
const singleValueKinds: TagKind[] = ['discipline', 'experience_level'];

export function matchRoutineTags(input: MatchRoutineTagsInput): MatchedTag[] {
  const texts = [normalizeText(input.title), normalizeText(input.description)];
  const matched = new Map<string, TagAliasTag>();
  for (const tag of input.tags) {
    if (tag.aliases.some((alias) => matchesAlias(texts, alias))) {
      matched.set(tag.id, tag);
    }
  }

  const byKind = new Map<TagKind, TagAliasTag[]>();
  for (const tag of matched.values()) {
    const group = byKind.get(tag.kind);
    if (group) {
      group.push(tag);
    } else {
      byKind.set(tag.kind, [tag]);
    }
  }

  const selected: TagAliasTag[] = [];
  for (const kind of multiValueKinds) {
    selected.push(...(byKind.get(kind) ?? []));
  }
  for (const kind of singleValueKinds) {
    const group = byKind.get(kind) ?? [];
    if (group.length === 1) {
      selected.push(group[0]);
    }
  }

  return selected
    .sort((left, right) => {
      if (left.kind !== right.kind) {
        return left.kind < right.kind ? -1 : 1;
      }
      const leftName = left.name.toLowerCase();
      const rightName = right.name.toLowerCase();
      if (leftName !== rightName) {
        return leftName < rightName ? -1 : 1;
      }
      if (left.id !== right.id) {
        return left.id < right.id ? -1 : 1;
      }
      return 0;
    })
    .map((tag) => ({ id: tag.id, kind: tag.kind, name: tag.name }));
}
