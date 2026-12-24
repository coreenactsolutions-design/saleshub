import crypto from 'crypto';
import type { QueryResult, QueryResultRow } from 'pg';

type DbRunner = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
};

function sid(prefix: string, seed: string): string {
  const hash = crypto.createHash('sha1').update(`pfws:${prefix}:${seed}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

function daysAhead(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const DEFAULT_ESCALATION_RULES: Array<{
  event_key: string;
  event_label: string;
  days_offset: number;
  recipient_role: string;
  channel: string;
  sort_order: number;
}> = [
  { event_key: 'due_minus_7', event_label: '7 days before due', days_offset: -7, recipient_role: 'Sales owner', channel: 'In-App + Email', sort_order: 1 },
  { event_key: 'due_minus_3', event_label: '3 days before due', days_offset: -3, recipient_role: 'Sales owner and finance', channel: 'In-App + Email', sort_order: 2 },
  { event_key: 'due_today', event_label: 'Due date', days_offset: 0, recipient_role: 'Sales owner and finance', channel: 'In-App + Email', sort_order: 3 },
  { event_key: 'overdue_1', event_label: '1 day overdue', days_offset: 1, recipient_role: 'Sales owner', channel: 'In-App + Email', sort_order: 4 },
  { event_key: 'overdue_7', event_label: '7 days overdue', days_offset: 7, recipient_role: 'Zone manager', channel: 'In-App + Email', sort_order: 5 },
  { event_key: 'overdue_15', event_label: '15 days overdue', days_offset: 15, recipient_role: 'Finance head', channel: 'In-App + Email', sort_order: 6 },
  { event_key: 'overdue_30', event_label: '30 days overdue', days_offset: 30, recipient_role: 'Management', channel: 'In-App + Email + Escalation', sort_order: 7 },
  { event_key: 'payment_received', event_label: 'Payment received', days_offset: 0, recipient_role: 'Sales owner and finance', channel: 'In-App + Email', sort_order: 8 },
  { event_key: 'dispatch_hold', event_label: 'Dispatch payment pending', days_offset: 0, recipient_role: 'Dispatch and finance', channel: 'In-App + Alert', sort_order: 9 },
];

export async function applyPfWorkspaceSchema(db: DbRunner): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS edg_purchase_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      po_no text NOT NULL,
      so_number text,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      vendor_bc_no text NOT NULL,
      vendor_name text NOT NULL,
      item_code text NOT NULL,
      item_description text NOT NULL,
      required_qty numeric(12,2) NOT NULL DEFAULT 0,
      ordered_qty numeric(12,2) NOT NULL DEFAULT 0,
      received_qty numeric(12,2) NOT NULL DEFAULT 0,
      pending_qty numeric(12,2) NOT NULL DEFAULT 0,
      unit_cost numeric(14,2) NOT NULL DEFAULT 0,
      expected_delivery date,
      actual_receipt_date date,
      stage text NOT NULL DEFAULT 'purchase_order',
      status text NOT NULL DEFAULT 'open',
      delay_reason text,
      bc_ref text,
      sync_status text NOT NULL DEFAULT 'synced',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, po_no)
    );

    CREATE TABLE IF NOT EXISTS edg_inventory_reservations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      reservation_no text NOT NULL,
      item_no text NOT NULL,
      item_description text NOT NULL,
      location_code text NOT NULL DEFAULT 'PUNE-MAIN',
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      so_number text,
      available_qty numeric(12,2) NOT NULL DEFAULT 0,
      reserved_qty numeric(12,2) NOT NULL DEFAULT 0,
      required_qty numeric(12,2) NOT NULL DEFAULT 0,
      shortage_qty numeric(12,2) NOT NULL DEFAULT 0,
      incoming_qty numeric(12,2) NOT NULL DEFAULT 0,
      serial_lot_no text,
      stage text NOT NULL DEFAULT 'availability_check',
      status text NOT NULL DEFAULT 'reserved',
      last_synced_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, reservation_no)
    );

    CREATE TABLE IF NOT EXISTS edg_transaction_comments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      entity_type text NOT NULL,
      entity_id text NOT NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      author_name text NOT NULL,
      entry_type text NOT NULL DEFAULT 'comment',
      message text NOT NULL,
      next_follow_up date,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_transaction_documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      entity_type text NOT NULL,
      entity_id text NOT NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      doc_name text NOT NULL,
      doc_type text NOT NULL DEFAULT 'supporting_doc',
      version text NOT NULL DEFAULT 'v1.0',
      file_size_label text,
      uploaded_by text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_escalation_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      event_key text NOT NULL,
      event_label text NOT NULL,
      days_offset int NOT NULL DEFAULT 0,
      recipient_role text NOT NULL,
      channel text NOT NULL DEFAULT 'In-App + Email',
      enabled boolean NOT NULL DEFAULT true,
      sort_order int NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, event_key)
    );

    ALTER TABLE edg_dispatches ADD COLUMN IF NOT EXISTS payment_clearance_status text NOT NULL DEFAULT 'pending';
    ALTER TABLE edg_dispatches ADD COLUMN IF NOT EXISTS dispatch_hold boolean NOT NULL DEFAULT false;
    ALTER TABLE edg_dispatches ADD COLUMN IF NOT EXISTS hold_override_by text;
    ALTER TABLE edg_dispatches ADD COLUMN IF NOT EXISTS hold_override_reason text;
    ALTER TABLE edg_customer_pos ADD COLUMN IF NOT EXISTS bc_idempotency_key text;
    ALTER TABLE edg_customer_pos ADD COLUMN IF NOT EXISTS financial_year text NOT NULL DEFAULT '2026-27';
  `);
}

export async function ensurePfWorkspaceTenantInitialized(db: DbRunner, tenantId: string): Promise<void> {
  const existsRes = await db.query<{ tbl: string | null }>(
    `SELECT to_regclass('public.edg_purchase_orders')::text AS tbl`,
  );
  if (!existsRes.rows[0]?.tbl) {
    await applyPfWorkspaceSchema(db);
  }

  for (const r of DEFAULT_ESCALATION_RULES) {
    await db.query(
      `INSERT INTO edg_escalation_rules (id, tenant_id, event_key, event_label, days_offset, recipient_role, channel, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (tenant_id, event_key) DO NOTHING`,
      [sid(`esc-${tenantId}`, r.event_key), tenantId, r.event_key, r.event_label, r.days_offset, r.recipient_role, r.channel, r.sort_order],
    );
  }
}

export async function seedEdgetechWorkspaceExtras(db: DbRunner, tenantId: string): Promise<void> {
  await ensurePfWorkspaceTenantInitialized(db, tenantId);

  const check = await db.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_purchase_orders WHERE tenant_id = $1', [tenantId]);
  if ((check.rows[0]?.c ?? 0) > 0) return;

  // Lookup PRJ-000128 & PRJ-000125 so everything links centrally by Project ID
  const prj128Res = await db.query<{ id: string }>(`SELECT id FROM edg_projects WHERE tenant_id = $1 AND project_code = 'PRJ-000128' LIMIT 1`, [tenantId]);
  const prj125Res = await db.query<{ id: string }>(`SELECT id FROM edg_projects WHERE tenant_id = $1 AND project_code = 'PRJ-000125' LIMIT 1`, [tenantId]);
  const prj128 = prj128Res.rows[0]?.id ?? null;
  const prj125 = prj125Res.rows[0]?.id ?? null;

  // Seed Procurement POs (Section I, BC -> CRM)
  const pos = [
    { no: 'BC-PO-2026-4101', so: 'SO-EDGE-000128', prj: prj128, vno: 'VEND-20011', vname: 'Bharat Bijlee Motors Ltd.', item: 'INV-MTR-30HP', desc: '30 HP IE3 Induction Motor (Frame 200L)', req: 6, ord: 6, rec: 4, pend: 2, cost: 88000, exp: daysAhead(5), act: null, stage: 'vendor_confirmation', status: 'partially_received', delay: '2 units pending factory dynamic balancing test' },
    { no: 'BC-PO-2026-4102', so: 'SO-EDGE-000128', prj: prj128, vno: 'VEND-20012', vname: 'Camfil Air Filtration India', item: 'INV-FLT-H14', desc: 'HEPA H14 Media Pack 610x610x150', req: 24, ord: 24, rec: 24, pend: 0, cost: 28500, exp: daysAgo(6), act: daysAgo(7), stage: 'quality_check', status: 'received', delay: null },
    { no: 'BC-PO-2026-4103', so: 'SO-EDGE-000125', prj: prj125, vno: 'VEND-20013', vname: 'Ziehl-Abegg India Pvt. Ltd.', item: 'INV-FAN-EC630', desc: 'EC Plug Fan 630mm Assembly', req: 8, ord: 8, rec: 0, pend: 8, cost: 112000, exp: daysAhead(16), act: null, stage: 'purchase_order', status: 'open', delay: 'Import lead time 4 weeks' },
  ];
  for (const p of pos) {
    await db.query(
      `INSERT INTO edg_purchase_orders (
         id, tenant_id, po_no, so_number, project_id, vendor_bc_no, vendor_name, item_code, item_description,
         required_qty, ordered_qty, received_qty, pending_qty, unit_cost, expected_delivery, actual_receipt_date,
         stage, status, delay_reason, bc_ref, sync_status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$3,'synced')
       ON CONFLICT (tenant_id, po_no) DO NOTHING`,
      [sid(`po-${tenantId}`, p.no), tenantId, p.no, p.so, p.prj, p.vno, p.vname, p.item, p.desc, p.req, p.ord, p.rec, p.pend, p.cost, p.exp, p.act, p.stage, p.status, p.delay],
    );
  }

  // Seed Inventory Reservations (Section J, BC -> CRM — includes one shortage!)
  const invs = [
    { no: 'RSV-2026-001', item: 'INV-MTR-30HP', desc: '30 HP IE3 Induction Motor (Frame 200L)', loc: 'PUNE-MAIN', prj: prj128, so: 'SO-EDGE-000128', avail: 4, resv: 4, req: 6, short: 2, inc: 2, lot: 'LOT-BB-2604', stage: 'procurement_if_short', status: 'shortage' },
    { no: 'RSV-2026-002', item: 'INV-FLT-H14', desc: 'HEPA H14 Media Pack 610x610x150', loc: 'PUNE-FG', prj: prj128, so: 'SO-EDGE-000128', avail: 38, resv: 24, req: 24, short: 0, inc: 0, lot: 'LOT-CM-8812', stage: 'material_allocation', status: 'reserved' },
    { no: 'RSV-2026-003', item: 'INV-FAN-EC630', desc: 'EC Plug Fan 630mm Assembly', loc: 'PUNE-MAIN', prj: prj125, so: 'SO-EDGE-000125', avail: 5, resv: 5, req: 8, short: 3, inc: 8, lot: 'LOT-ZA-1129', stage: 'procurement_if_short', status: 'shortage' },
  ];
  for (const i of invs) {
    await db.query(
      `INSERT INTO edg_inventory_reservations (
         id, tenant_id, reservation_no, item_no, item_description, location_code, project_id, so_number,
         available_qty, reserved_qty, required_qty, shortage_qty, incoming_qty, serial_lot_no, stage, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT (tenant_id, reservation_no) DO NOTHING`,
      [sid(`rsv-${tenantId}`, i.no), tenantId, i.no, i.item, i.desc, i.loc, i.prj, i.so, i.avail, i.resv, i.req, i.short, i.inc, i.lot, i.stage, i.status],
    );
  }

  // Flag one seeded dispatch with Payment Hold so Section L payment-hold control is live & demonstrable!
  await db.query(
    `UPDATE edg_dispatches
        SET payment_clearance_status = 'pending',
            dispatch_hold = true
      WHERE tenant_id = $1 AND so_number = 'SO-EDGE-000128'`,
    [tenantId],
  );

  // Seed one activity & one document linked to PRJ-000128
  if (prj128) {
    await db.query(
      `INSERT INTO edg_transaction_comments (id, tenant_id, entity_type, entity_id, project_id, author_name, entry_type, message, next_follow_up)
       VALUES ($1,$2,'project',$3::text,$3::uuid,'Rajesh Kulkarni','call','Confirmed FAT readiness with Bharat Steel utilities lead. Pre-dispatch 60% milestone release requested.',$4)
       ON CONFLICT DO NOTHING`,
      [sid(`cmt-${tenantId}`, '1'), tenantId, prj128, daysAhead(2)],
    );
    await db.query(
      `INSERT INTO edg_transaction_documents (id, tenant_id, entity_type, entity_id, project_id, doc_name, doc_type, version, file_size_label, uploaded_by)
       VALUES ($1,$2,'project',$3::text,$3::uuid,'BSC_AHU_GA_Drawing_Rev3.pdf','technical_drawing','v3.0','2.4 MB','Vikramaditya Deshmukh')
       ON CONFLICT DO NOTHING`,
      [sid(`doc-${tenantId}`, '1'), tenantId, prj128],
    );
  }
}
