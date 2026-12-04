import type { Pool, PoolClient } from 'pg';

export interface AuditEventInput {
  action: string;
  actorUserId?: string | null;
  entity?: string | null;
  metadata?: Record<string, unknown>;
}

export async function writeAuditEvent(
  database: Pool | PoolClient,
  event: AuditEventInput,
): Promise<void> {
  await database.query(
    'INSERT INTO audit_events (actor_user_id, action, entity, metadata) VALUES ($1, $2, $3, $4)',
    [
      event.actorUserId ?? null,
      event.action,
      event.entity ?? null,
      JSON.stringify(event.metadata ?? {}),
    ],
  );
}
