import type { PoolClient } from 'pg';
import { slugifyTagName, type Tag, type TagKind } from '../taxonomy';
import { writeAuditEvent } from './audit';
import type { DatabaseSslMode } from './config';
import { getSharedPool } from './db/pool';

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

interface TagRow {
  id: string;
  kind: TagKind;
  name: string;
  normalized_name: string;
  slug: string;
  parent_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const tagFields = 'id, kind, name, normalized_name, slug, parent_id, created_at, updated_at';

function toTag(row: TagRow): Tag {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    normalizedName: row.normalized_name,
    slug: row.slug,
    parentId: row.parent_id,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function translateError(error: unknown, foreignKeyError: TaxonomyErrorCode): unknown {
  if (error instanceof TaxonomyError) {
    return error;
  }
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  if (code === '23505') {
    return new TaxonomyError('duplicate');
  }
  if (code === '23514' || code === 'P0001') {
    return new TaxonomyError('cycle');
  }
  if (code === '23503') {
    return new TaxonomyError(foreignKeyError);
  }
  return error;
}

async function requireBodyFocusParent(client: PoolClient, parentId: string): Promise<void> {
  const result = await client.query<{ kind: TagKind }>('SELECT kind FROM tags WHERE id = $1', [
    parentId,
  ]);
  if (result.rows[0]?.kind !== 'body_focus') {
    throw new TaxonomyError('invalid');
  }
}

export async function listTags(
  databaseUrl: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<Tag[]> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const result = await pool.query<TagRow>(
    `SELECT ${tagFields} FROM tags ORDER BY kind ASC, normalized_name ASC`,
  );
  return result.rows.map(toTag);
}

export async function createTag(
  databaseUrl: string,
  input: CreateTagInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<Tag> {
  const name = input.name.trim();
  const parentId = input.parentId || null;
  if (!name) {
    throw new TaxonomyError('invalid');
  }
  if (parentId && input.kind !== 'body_focus') {
    throw new TaxonomyError('invalid');
  }

  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (parentId) {
      await requireBodyFocusParent(client, parentId);
    }
    const result = await client.query<TagRow>(
      `INSERT INTO tags (kind, name, slug, parent_id) VALUES ($1, $2, $3, $4)
       RETURNING ${tagFields}`,
      [input.kind, name, slugifyTagName(name), parentId],
    );
    const row = result.rows[0];
    await writeAuditEvent(client, {
      action: 'taxonomy.tag.created',
      actorUserId: input.actorUserId,
      entity: 'tag',
      metadata: {
        kind: row.kind,
        name: row.name,
        slug: row.slug,
        parentId: row.parent_id,
      },
    });
    await client.query('COMMIT');
    return toTag(row);
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error, 'invalid');
  } finally {
    client.release();
  }
}

export async function updateTag(
  databaseUrl: string,
  id: string,
  input: UpdateTagInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<Tag> {
  const name = input.name.trim();
  const parentId = input.parentId === undefined ? undefined : input.parentId || null;
  if (!name) {
    throw new TaxonomyError('invalid');
  }

  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query<{ kind: TagKind }>('SELECT kind FROM tags WHERE id = $1', [
      id,
    ]);
    const kind = current.rows[0]?.kind;
    if (!kind) {
      throw new TaxonomyError('invalid');
    }
    if (parentId) {
      if (kind !== 'body_focus') {
        throw new TaxonomyError('invalid');
      }
      await requireBodyFocusParent(client, parentId);
    }
    const result =
      parentId === undefined
        ? await client.query<TagRow>(
            `UPDATE tags SET name = $2, slug = $3, updated_at = now()
             WHERE id = $1 RETURNING ${tagFields}`,
            [id, name, slugifyTagName(name)],
          )
        : await client.query<TagRow>(
            `UPDATE tags SET name = $2, slug = $3, parent_id = $4, updated_at = now()
             WHERE id = $1 RETURNING ${tagFields}`,
            [id, name, slugifyTagName(name), parentId],
          );
    const row = result.rows[0];
    await writeAuditEvent(client, {
      action: 'taxonomy.tag.updated',
      actorUserId: input.actorUserId,
      entity: 'tag',
      metadata: {
        kind: row.kind,
        name: row.name,
        slug: row.slug,
        parentId: row.parent_id,
      },
    });
    await client.query('COMMIT');
    return toTag(row);
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error, 'invalid');
  } finally {
    client.release();
  }
}

export async function deleteTag(
  databaseUrl: string,
  id: string,
  input: DeleteTagInput,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<void> {
  const pool = getSharedPool({ role: 'web', databaseUrl, databaseSsl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inUse = await client.query<{ in_use: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM routine_tags WHERE tag_id = $1)
        OR EXISTS (SELECT 1 FROM tags WHERE parent_id = $1) AS in_use`,
      [id],
    );
    if (inUse.rows[0]?.in_use) {
      throw new TaxonomyError('in_use');
    }
    const result = await client.query<TagRow>(
      `DELETE FROM tags WHERE id = $1 RETURNING ${tagFields}`,
      [id],
    );
    const row = result.rows[0];
    if (!row) {
      throw new TaxonomyError('invalid');
    }
    await writeAuditEvent(client, {
      action: 'taxonomy.tag.deleted',
      actorUserId: input.actorUserId,
      entity: 'tag',
      metadata: {
        kind: row.kind,
        name: row.name,
        slug: row.slug,
        parentId: row.parent_id,
      },
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw translateError(error, 'in_use');
  } finally {
    client.release();
  }
}
