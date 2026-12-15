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

export function getIndianFiscalYearTag(dateInput?: string | Date | null): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const month = valid.getUTCMonth() + 1; // 1-12
  const year = valid.getUTCFullYear();
  const fyStart = month >= 4 ? year : year - 1;
  const fyEnd = fyStart + 1;
  return `${String(fyStart).slice(-2)}${String(fyEnd).slice(-2)}`;
}

/**
 * Allocates a GST Rule 46 compliant statutory serial number on document issue:
 * - Resets independently per Indian Financial Year (Apr–Mar, e.g., FY 2627)
 * - Row-locked per tenant & financial year via `sequences`
 * - Strictly guarantees <= 16 characters total (e.g., INV/2627/00001 = 14 chars, CN/2627/00001 = 13 chars)
 */
export async function nextGstStatutoryCode(
  tenantId: string,
  docType: 'tax_invoice' | 'credit_note',
  issueDate?: string | Date | null,
  client?: PoolClient,
  customPrefix?: string | null,
): Promise<{ code: string; fiscalYear: string }> {
  const run = client ? client.query.bind(client) : pool.query.bind(pool);
  const fyTag = getIndianFiscalYearTag(issueDate);
  const seqName = `${docType}:FY${fyTag}`;
  const rawBase =
    docType === 'credit_note'
      ? 'CN'
      : String(customPrefix ?? 'INV')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '') || 'INV';
  // Keep total code <= 16 chars: "<BASE>/<4-char FY>/<seq>". Max 5 chars for BASE leaves 6 chars for seq (e.g. 00001 = 5).
  const safeBase = rawBase.slice(0, 5);
  const prefix = `${safeBase}/${fyTag}`;

  const res = await run(
    `INSERT INTO sequences (tenant_id, name, prefix, next_value, padding)
     VALUES ($1, $2, $3, 2, 5)
     ON CONFLICT (tenant_id, name)
     DO UPDATE SET next_value = sequences.next_value + 1
     RETURNING next_value, padding`,
    [tenantId, seqName, prefix],
  );
  const row = res.rows[0] as { next_value: number; padding: number };
  const value = Number(row.next_value) - 1;
  const numStr = String(value);
  const maxDigits = Math.max(1, 16 - (prefix.length + 1));
  const padded = numStr.length >= Math.min(Number(row.padding || 5), maxDigits)
    ? numStr
    : numStr.padStart(Math.min(Number(row.padding || 5), maxDigits), '0');
  const code = `${prefix}/${padded}`;
  if (code.length > 16) {
    throw new Error(`Statutory GST document number "${code}" exceeds 16-character limit`);
  }
  return { code, fiscalYear: fyTag };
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
    tax_invoice_draft: 'DRF-INV',
    credit_note_draft: 'DRF-CN',
    credit_note: 'CN',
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
