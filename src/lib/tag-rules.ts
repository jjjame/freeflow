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

export function matchRoutineTags(input: MatchRoutineTagsInput): MatchedTag[] {
  void input;
  throw new Error('not implemented');
}
