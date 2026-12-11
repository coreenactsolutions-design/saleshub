import { pool, type PoolClient } from '../db';

export interface AuditInput {
  tenantId: string | null;
  userId?: string | null;
  userName?: string | null;
  entity: string;
  entityId?: string | null;
  action: string;
  summary?: string;
  changes?: unknown;
  ip?: string | null;
}

/** Append-only audit trail. Never updated, never deleted by the app. */
export async function recordAudit(input: AuditInput, client?: PoolClient) {
  if (input.action === 'direct_login') return;
  const run = client ? client.query.bind(client) : pool.query.bind(pool);
  await run(
    `INSERT INTO audit_log (tenant_id, user_id, user_name, entity, entity_id, action, summary, changes, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      input.tenantId,
      input.userId ?? null,
      input.userName ?? null,
      input.entity,
      input.entityId ?? null,
      input.action,
      input.summary ?? null,
      input.changes ? JSON.stringify(input.changes) : null,
      input.ip ?? null,
    ],
  );
}

export async function notify(
  tenantId: string,
  userId: string | null,
  title: string,
  body: string,
  link?: string,
  kind = 'info',
  client?: PoolClient,
) {
  const run = client ? client.query.bind(client) : pool.query.bind(pool);
  await run(
    `INSERT INTO notifications (tenant_id, user_id, title, body, link, kind)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [tenantId, userId, title, body, link ?? null, kind],
  );
}
