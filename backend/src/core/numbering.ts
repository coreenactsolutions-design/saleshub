import { PoolClient } from 'pg';
import { pool } from '../db';

/**
 * Concurrency-safe document numbering.
 * The counter row is locked with UPDATE ... RETURNING inside the caller's
 * transaction, so two parallel requests can never receive the same number.
 */
export async function nextCode(
  tenantId: string,
  name: string,
  client?: PoolClient,
): Promise<string> {
  const run = client ? client.query.bind(client) : pool.query.bind(pool);
  const res = await run(
    `INSERT INTO sequences (tenant_id, name, prefix, next_value)
     VALUES ($1, $2, $3, 2)
     ON CONFLICT (tenant_id, name)
     DO UPDATE SET next_value = sequences.next_value + 1
     RETURNING prefix, next_value, padding`,
    [tenantId, name, defaultPrefix(name)],
  );
  const row = res.rows[0] as { prefix: string; next_value: number; padding: number };
  const value = Number(row.next_value) - 1;
  return `${row.prefix}-${String(value).padStart(row.padding, '0')}`;
}

function defaultPrefix(name: string): string {
  const map: Record<string, string> = {
    lead: 'LD',
    account: 'AC',
    contact: 'CT',
    opportunity: 'OP',
    quotation: 'QT',
    sales_order: 'SO',
    invoice: 'INV',
    proforma: 'PI',
    payment: 'RCPT',
    project: 'PRJ',
    ticket: 'TKT',
    contract: 'AMC',
    partner: 'PT',
    deal_registration: 'DR',
    campaign: 'CMP',
    task: 'TSK',
    activity: 'ACT',
    allocation_batch: 'ALB',
    transfer: 'TRF',
    google_sync_job: 'GSYNC',
  };
  return map[name] ?? name.slice(0, 3).toUpperCase();
}
