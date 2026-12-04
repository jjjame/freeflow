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
  return name.trim().normalize('NFKC').toLowerCase();
}

export function slugifyTagName(name: string): string {
  return normalizeTagName(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
