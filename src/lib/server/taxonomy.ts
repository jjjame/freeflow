import type { Tag, TagKind } from '../taxonomy';
import type { DatabaseSslMode } from './config';

export interface CreateTagInput {
  kind: TagKind;
  name: string;
  parentId?: string | null;
  actorUserId: string;
}

export interface UpdateTagInput {
  name: string;
  parentId?: string | null;
  actorUserId: string;
}

export interface DeleteTagInput {
  actorUserId: string;
}

export type TaxonomyErrorCode = 'invalid' | 'duplicate' | 'cycle' | 'in_use';

export class TaxonomyError extends Error {
  readonly code: TaxonomyErrorCode;

  constructor(code: TaxonomyErrorCode) {
    super(code);
    this.name = 'TaxonomyError';
    this.code = code;
  }
}

export async function listTags(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<Tag[]> {
  void databaseUrl;
  void databaseSsl;
  throw new Error('not implemented');
}

export async function createTag(
  databaseUrl: string,
  input: CreateTagInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<Tag> {
  void databaseUrl;
  void input;
  void databaseSsl;
  throw new Error('not implemented');
}

export async function updateTag(
  databaseUrl: string,
  id: string,
  input: UpdateTagInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<Tag> {
  void databaseUrl;
  void id;
  void input;
  void databaseSsl;
  throw new Error('not implemented');
}

export async function deleteTag(
  databaseUrl: string,
  id: string,
  input: DeleteTagInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<void> {
  void databaseUrl;
  void id;
  void input;
  void databaseSsl;
  throw new Error('not implemented');
}
