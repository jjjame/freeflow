export type TagKind = 'body_focus' | 'discipline' | 'experience_level' | 'equipment';

export interface Tag {
  id: string;
  kind: TagKind;
  name: string;
  normalizedName: string;
  slug: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export function normalizeTagName(name: string): string {
  void name;
  throw new Error('not implemented');
}

export function slugifyTagName(name: string): string {
  void name;
  throw new Error('not implemented');
}
