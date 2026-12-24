import crypto from 'crypto';
import type { QueryResult, QueryResultRow } from 'pg';

type DbRunner = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
};

function sid(prefix: string, seed: string): string {
  const hash = crypto.createHash('sha1').update(`d365bc:${prefix}:${seed}`).digest('hex');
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

export const DEFAULT_BC_MASTER_MAPPINGS: Array<{
  entity_type: string;
  display_name: string;
  system_of_record: string;
  sync_direction: 'bc_to_crm' | 'crm_to_bc' | 'bidirectional';
  bc_endpoint: string;
  crm_target: string;
  sort_order: number;
}> = [
  { entity_type: 'customer', display_name: 'Customer', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/customers', crm_target: 'edg_bc_master_records', sort_order: 1 },
  { entity_type: 'vendor', display_name: 'Vendor', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/vendors', crm_target: 'edg_bc_master_records', sort_order: 2 },
  { entity_type: 'item', display_name: 'Item / Product Catalog', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/items', crm_target: 'edg_bc_master_records', sort_order: 3 },
  { entity_type: 'inventory', display_name: 'Inventory & Stock Balance', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/itemLedgerEntries', crm_target: 'edg_bc_master_records', sort_order: 4 },
  { entity_type: 'unit_of_measure', display_name: 'Units of Measure', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/unitsOfMeasure', crm_target: 'edg_master_items', sort_order: 5 },
  { entity_type: 'tax_group', display_name: 'Tax / GST Codes', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/taxGroups', crm_target: 'edg_master_items', sort_order: 6 },
  { entity_type: 'payment_term', display_name: 'Payment Terms', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/paymentTerms', crm_target: 'edg_bc_master_records', sort_order: 7 },
  { entity_type: 'location', display_name: 'Warehouse / Locations', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/locations', crm_target: 'edg_bc_master_records', sort_order: 8 },
  { entity_type: 'sales_order', display_name: 'Sales Order & Execution Status', system_of_record: 'D365 BC', sync_direction: 'bidirectional', bc_endpoint: '/api/v2.0/companies({id})/salesOrders', crm_target: 'edg_order_executions', sort_order: 9 },
  { entity_type: 'invoice_payment', display_name: 'Invoices & Payment Milestones', system_of_record: 'D365 BC', sync_direction: 'bc_to_crm', bc_endpoint: '/api/v2.0/companies({id})/salesInvoices', crm_target: 'edg_invoices', sort_order: 10 },
];

export async function applyD365BcSchema(db: DbRunner): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS edg_bc_connection (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
      mode text NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'live')),
      environment_name text NOT NULL DEFAULT 'CRONUS-Sandbox-IN',
      company_name text NOT NULL DEFAULT 'CRONUS India Pvt. Ltd. · Edgetech Air Systems Sandbox',
      company_id text,
      api_version text NOT NULL DEFAULT 'v2.0',
      auto_sync_enabled boolean NOT NULL DEFAULT true,
      sync_interval_minutes int NOT NULL DEFAULT 15,
      last_ping_at timestamptz,
      last_ping_status text NOT NULL DEFAULT 'not_tested',
      last_full_sync_at timestamptz,
      status text NOT NULL DEFAULT 'active',
      updated_by_name text,
      updated_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_bc_master_mappings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      entity_type text NOT NULL,
      display_name text NOT NULL,
      system_of_record text NOT NULL DEFAULT 'D365 BC',
      sync_direction text NOT NULL CHECK (sync_direction IN ('bc_to_crm', 'crm_to_bc', 'bidirectional')),
      bc_endpoint text NOT NULL,
      crm_target text NOT NULL,
      enabled boolean NOT NULL DEFAULT true,
      record_count int NOT NULL DEFAULT 0,
      last_synced_at timestamptz,
      last_sync_status text NOT NULL DEFAULT 'idle',
      sort_order int NOT NULL DEFAULT 0,
      UNIQUE (tenant_id, entity_type)
    );

    CREATE TABLE IF NOT EXISTS edg_bc_master_records (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      entity_type text NOT NULL,
      bc_no text NOT NULL,
      crm_ref_id text,
      display_name text NOT NULL,
      category text,
      status text NOT NULL DEFAULT 'active',
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      sync_direction text NOT NULL DEFAULT 'bc_to_crm',
      last_synced_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, entity_type, bc_no)
    );

    CREATE TABLE IF NOT EXISTS edg_bc_sync_queue (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      txn_id text NOT NULL,
      entity_type text NOT NULL,
      direction text NOT NULL CHECK (direction IN ('crm_to_bc', 'bc_to_crm')),
      source_ref text NOT NULL,
      source_id text,
      bc_document_no text,
      validation_status text NOT NULL DEFAULT 'pending' CHECK (validation_status IN ('pending', 'passed', 'failed')),
      validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
      approval_status text NOT NULL DEFAULT 'not_required' CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected')),
      approved_by text,
      approved_at timestamptz,
      sync_status text NOT NULL DEFAULT 'queued' CHECK (sync_status IN ('queued', 'validating', 'awaiting_approval', 'syncing', 'synced', 'failed', 'retrying', 'rejected')),
      payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      response_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
      retry_count int NOT NULL DEFAULT 0,
      error_message text,
      requested_by text,
      synced_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, txn_id)
    );

    CREATE TABLE IF NOT EXISTS edg_bc_payment_milestones (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      so_number text NOT NULL,
      bc_invoice_no text,
      customer_name text NOT NULL,
      milestone_label text NOT NULL,
      milestone_pct numeric(6,2) NOT NULL DEFAULT 0,
      amount_due numeric(16,2) NOT NULL DEFAULT 0,
      amount_received numeric(16,2) NOT NULL DEFAULT 0,
      due_date date,
      paid_date date,
      status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'due', 'partially_paid', 'paid', 'overdue')),
      alert_level text NOT NULL DEFAULT 'none' CHECK (alert_level IN ('none', 'reminder', 'warning', 'critical')),
      alert_acknowledged boolean NOT NULL DEFAULT false,
      last_synced_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, so_number, milestone_label)
    );
  `);
}

export async function ensureD365BcTenantInitialized(
  db: DbRunner,
  tenantId: string,
  companyName = 'Workspace Company',
  ownerName = 'Workspace Admin',
): Promise<void> {
  // Fast check avoids multi-statement DDL inside PGlite transactions when schema already exists
  const existsRes = await db.query<{ conn_tbl: string | null }>(
    `SELECT to_regclass('public.edg_bc_connection')::text AS conn_tbl`,
  );
  if (!existsRes.rows[0]?.conn_tbl) {
    await applyD365BcSchema(db);
  }

  await db.query(
    `INSERT INTO edg_bc_connection (tenant_id, mode, environment_name, company_name, api_version, updated_by_name)
     VALUES ($1, 'sandbox', 'Sandbox-IN', $2, 'v2.0', $3)
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId, companyName, ownerName],
  );

  for (const m of DEFAULT_BC_MASTER_MAPPINGS) {
    await db.query(
      `INSERT INTO edg_bc_master_mappings (id, tenant_id, entity_type, display_name, system_of_record, sync_direction, bc_endpoint, crm_target, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (tenant_id, entity_type) DO NOTHING`,
      [sid(`map-${tenantId}`, m.entity_type), tenantId, m.entity_type, m.display_name, m.system_of_record, m.sync_direction, m.bc_endpoint, m.crm_target, m.sort_order],
    );
  }
}

export async function seedEdgetechD365BcExtras(db: DbRunner, tenantId: string): Promise<void> {
  await ensureD365BcTenantInitialized(db, tenantId, 'Edgetech Air Systems Pvt. Ltd.', 'Rajesh Kulkarni');

  const countRes = await db.query<{ c: number }>(
    'SELECT COUNT(*)::int AS c FROM edg_bc_master_records WHERE tenant_id = $1',
    [tenantId],
  );
  if ((countRes.rows[0]?.c ?? 0) > 0) return;

  const masters: Array<{ type: string; no: string; name: string; cat: string; meta: Record<string, unknown> }> = [
    // Customers (BC -> CRM)
    { type: 'customer', no: 'CUST-10041', name: 'ABC Manufacturing Pvt. Ltd.', cat: 'Direct End Customer', meta: { gstin: '27AABCA1234F1Z5', city: 'Pune', state: 'MH', payment_term: 'NET30', credit_limit: 25000000, balance_due: 3250000 } },
    { type: 'customer', no: 'CUST-10042', name: 'Bharat Steel Corp', cat: 'Enterprise', meta: { gstin: '20AAACB9912E1Z2', city: 'Jamshedpur', state: 'JH', payment_term: 'ADV30-DISP60', credit_limit: 40000000, balance_due: 9856000 } },
    { type: 'customer', no: 'CUST-10043', name: 'Zenith Lifesciences Ltd.', cat: 'Pharma Cleanroom', meta: { gstin: '29AAICZ4411K1Z8', city: 'Bengaluru', state: 'KA', payment_term: 'NET45', credit_limit: 18000000, balance_due: 0 } },
    { type: 'customer', no: 'CUST-10044', name: 'Nova Data Centers India', cat: 'Data Center', meta: { gstin: '07AAECN8823M1Z9', city: 'Noida', state: 'UP', payment_term: 'LC60', credit_limit: 60000000, balance_due: 1450000 } },
    // Vendors (BC -> CRM)
    { type: 'vendor', no: 'VEND-20011', name: 'Bharat Bijlee Motors Ltd.', cat: 'Motors & Drives', meta: { gstin: '27AAACB0419B1ZV', lead_time_days: 14, city: 'Navi Mumbai', currency: 'INR', rating: 'A+' } },
    { type: 'vendor', no: 'VEND-20012', name: 'Camfil Air Filtration India', cat: 'HEPA / Filters', meta: { gstin: '06AAACC8871J1ZQ', lead_time_days: 18, city: 'Gurugram', currency: 'INR', rating: 'A' } },
    { type: 'vendor', no: 'VEND-20013', name: 'Ziehl-Abegg India Pvt. Ltd.', cat: 'EC Fans & Blowers', meta: { gstin: '27AABCZ1922L1Z1', lead_time_days: 28, city: 'Pune', currency: 'INR', rating: 'A+' } },
    { type: 'vendor', no: 'VEND-20014', name: 'Danfoss Industries Pvt. Ltd.', cat: 'VFDs & Controls', meta: { gstin: '33AAACD1910R1Z4', lead_time_days: 12, city: 'Chennai', currency: 'INR', rating: 'A' } },
    // Items / Products (BC -> CRM)
    { type: 'item', no: 'ET-AHU-15K', name: 'Double-Skin AHU 15,000 CFM (SS304)', cat: 'Air Handling Units', meta: { uom: 'NOS', hsn: '84158290', gst_pct: 18, unit_price: 825000, std_cost: 642000 } },
    { type: 'item', no: 'ET-AHU-25K', name: 'Cleanroom HEPA AHU 25,000 CFM', cat: 'Cleanroom HVAC', meta: { uom: 'NOS', hsn: '84158290', gst_pct: 18, unit_price: 1480000, std_cost: 1160000 } },
    { type: 'item', no: 'ET-BLW-30HP', name: 'Centrifugal Blower SISW 30 HP', cat: 'Centrifugal Blowers', meta: { uom: 'NOS', hsn: '84145930', gst_pct: 18, unit_price: 390000, std_cost: 298000 } },
    { type: 'item', no: 'ET-FIL-H14', name: 'Terminal HEPA Filter Module H14', cat: 'Air Filtration Systems', meta: { uom: 'NOS', hsn: '84213990', gst_pct: 18, unit_price: 42000, std_cost: 28500 } },
    // Inventory & Stock (BC -> CRM)
    { type: 'inventory', no: 'INV-MTR-30HP', name: '30 HP IE3 Induction Motor (Frame 200L)', cat: 'Raw Material / Bought-out', meta: { location: 'PUNE-MAIN', qty_on_hand: 14, qty_reserved: 6, qty_available: 8, reorder_point: 5, uom: 'NOS' } },
    { type: 'inventory', no: 'INV-FAN-EC630', name: 'EC Plug Fan 630mm Assembly', cat: 'Sub-Assembly', meta: { location: 'PUNE-MAIN', qty_on_hand: 9, qty_reserved: 4, qty_available: 5, reorder_point: 4, uom: 'NOS' } },
    { type: 'inventory', no: 'INV-FLT-H14', name: 'HEPA H14 Media Pack 610x610x150', cat: 'Bought-out', meta: { location: 'PUNE-FG', qty_on_hand: 38, qty_reserved: 12, qty_available: 26, reorder_point: 10, uom: 'NOS' } },
    // Payment Terms (BC -> CRM)
    { type: 'payment_term', no: 'ADV30-DISP60', name: '30% Advance / 60% Dispatch / 10% Commissioning', cat: 'Milestone', meta: { due_days: 0, milestones: [30, 60, 10] } },
    { type: 'payment_term', no: 'NET30', name: '30 Days Credit from Invoice', cat: 'Credit', meta: { due_days: 30 } },
    { type: 'payment_term', no: 'NET45', name: '45 Days Credit from Invoice', cat: 'Credit', meta: { due_days: 45 } },
    // Locations / Warehouses (BC -> CRM)
    { type: 'location', no: 'PUNE-MAIN', name: 'Pune Chakan Manufacturing Plant', cat: 'Production', meta: { city: 'Pune', state: 'MH', capacity_pct: 78 } },
    { type: 'location', no: 'PUNE-FG', name: 'Chakan Finished Goods Yard', cat: 'Dispatch', meta: { city: 'Pune', state: 'MH', capacity_pct: 64 } },
    { type: 'location', no: 'BLR-SPARE', name: 'Bengaluru Regional Spare Depot', cat: 'Service', meta: { city: 'Bengaluru', state: 'KA', capacity_pct: 42 } },
  ];

  for (const r of masters) {
    await db.query(
      `INSERT INTO edg_bc_master_records (id, tenant_id, entity_type, bc_no, display_name, category, metadata, sync_direction)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'bc_to_crm')
       ON CONFLICT (tenant_id, entity_type, bc_no) DO NOTHING`,
      [sid(`rec-${tenantId}`, `${r.type}:${r.no}`), tenantId, r.type, r.no, r.name, r.cat, JSON.stringify(r.meta)],
    );
  }

  // Update mapping counts
  const counts: Record<string, number> = {
    customer: 4, vendor: 4, item: 4, inventory: 3, unit_of_measure: 6,
    tax_group: 4, payment_term: 3, location: 3, sales_order: 1, invoice_payment: 2,
  };
  for (const [et, c] of Object.entries(counts)) {
    await db.query(
      `UPDATE edg_bc_master_mappings SET record_count = $3, last_synced_at = now(), last_sync_status = 'synced'
        WHERE tenant_id = $1 AND entity_type = $2`,
      [tenantId, et, c],
    );
  }

  // Seed Integration Layer Queue (Validation -> Approval -> API Sync -> Transaction ID)
  const txns = [
    {
      txn_id: 'BC-TXN-2026-0001',
      entity_type: 'sales_order',
      direction: 'crm_to_bc',
      source_ref: 'SO-EDGE-000128',
      bc_document_no: 'BC-SO-2026-99421',
      validation_status: 'passed',
      validation_errors: [],
      approval_status: 'approved',
      approved_by: 'Vikramaditya Deshmukh',
      sync_status: 'synced',
      payload: { customer_bc_no: 'CUST-10042', po_number: 'BSC/PO/2026/8891', order_value: 11200000, gst_value: 2016000 },
      response_summary: { status: 'created', bc_order_no: 'BC-SO-2026-99421', prod_order: 'PROD-2026-4410', api: 'salesOrders v2.0' },
      retry_count: 0,
      error_message: null,
      requested_by: 'Rajesh Kulkarni',
      synced_at: new Date(Date.now() - 1000 * 60 * 60 * 18).toISOString(),
    },
    {
      txn_id: 'BC-TXN-2026-0002',
      entity_type: 'sales_order',
      direction: 'crm_to_bc',
      source_ref: 'ABC/PO/2026/00125',
      bc_document_no: null,
      validation_status: 'failed',
      validation_errors: ['Commercial deviation detected: PO value ₹9.50L differs from Quotation ₹10.00L', 'Payment terms deviate: 60 days vs quoted 30 days'],
      approval_status: 'pending',
      approved_by: null,
      sync_status: 'awaiting_approval',
      payload: { customer_bc_no: 'CUST-10041', po_number: 'ABC/PO/2026/00125', po_value: 950000, quoted_value: 1000000 },
      response_summary: {},
      retry_count: 0,
      error_message: null,
      requested_by: 'Rajesh Kulkarni',
      synced_at: null,
    },
    {
      txn_id: 'BC-TXN-2026-0003',
      entity_type: 'invoice_payment',
      direction: 'bc_to_crm',
      source_ref: 'EDGE/2026-27/INV/0128',
      bc_document_no: 'PSI-2026-00412',
      validation_status: 'passed',
      validation_errors: [],
      approval_status: 'not_required',
      approved_by: null,
      sync_status: 'synced',
      payload: { so_number: 'SO-EDGE-000128', amount: 3360000, receipt_status: 'Received' },
      response_summary: { synced_to: 'edg_invoices', payment_milestone: '30% Advance' },
      retry_count: 0,
      error_message: null,
      requested_by: 'D365 BC Scheduler',
      synced_at: new Date(Date.now() - 1000 * 60 * 60 * 4).toISOString(),
    },
    {
      txn_id: 'BC-TXN-2026-0004',
      entity_type: 'inventory',
      direction: 'bc_to_crm',
      source_ref: 'INV-MTR-30HP',
      bc_document_no: null,
      validation_status: 'passed',
      validation_errors: [],
      approval_status: 'not_required',
      approved_by: null,
      sync_status: 'failed',
      payload: { item_no: 'INV-MTR-30HP', location: 'PUNE-MAIN', qty_requested: 6 },
      response_summary: {},
      retry_count: 2,
      error_message: 'D365 BC API rate limit / timeout while fetching itemLedgerEntries (retry available).',
      requested_by: 'D365 BC Scheduler',
      synced_at: null,
    },
  ];

  for (const t of txns) {
    await db.query(
      `INSERT INTO edg_bc_sync_queue (
         id, tenant_id, txn_id, entity_type, direction, source_ref, bc_document_no,
         validation_status, validation_errors, approval_status, approved_by, sync_status,
         payload, response_summary, retry_count, error_message, requested_by, synced_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,$17,$18)
       ON CONFLICT (tenant_id, txn_id) DO NOTHING`,
      [
        sid(`txn-${tenantId}`, t.txn_id), tenantId, t.txn_id, t.entity_type, t.direction, t.source_ref,
        t.bc_document_no, t.validation_status, JSON.stringify(t.validation_errors), t.approval_status,
        t.approved_by, t.sync_status, JSON.stringify(t.payload), JSON.stringify(t.response_summary),
        t.retry_count, t.error_message, t.requested_by, t.synced_at,
      ],
    );
  }

  // Seed Payment Milestones & Collection Alerts (BC -> CRM Live Feedback)
  const milestones = [
    { so: 'SO-EDGE-000128', inv: 'PSI-2026-00412', cust: 'Bharat Steel Corp', label: '30% Advance on PO', pct: 30, due: 3964800, rec: 3964800, due_date: daysAgo(25), paid_date: daysAgo(24), status: 'paid', alert: 'none' },
    { so: 'SO-EDGE-000128', inv: 'PSI-2026-00458', cust: 'Bharat Steel Corp', label: '60% Against Dispatch (FAT Cleared)', pct: 60, due: 7929600, rec: 0, due_date: daysAgo(9), paid_date: null, status: 'overdue', alert: 'critical' },
    { so: 'SO-EDGE-000128', inv: null, cust: 'Bharat Steel Corp', label: '10% Commissioning & Handover', pct: 10, due: 1321600, rec: 0, due_date: daysAhead(28), paid_date: null, status: 'upcoming', alert: 'none' },
    { so: 'SO-EDGE-000125', inv: 'PSI-2026-00462', cust: 'ABC Manufacturing Pvt. Ltd.', label: '50% Dispatch Milestone', pct: 50, due: 560500, rec: 250000, due_date: daysAhead(4), paid_date: null, status: 'partially_paid', alert: 'warning' },
  ];

  for (const m of milestones) {
    await db.query(
      `INSERT INTO edg_bc_payment_milestones (
         id, tenant_id, so_number, bc_invoice_no, customer_name, milestone_label, milestone_pct,
         amount_due, amount_received, due_date, paid_date, status, alert_level
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (tenant_id, so_number, milestone_label) DO NOTHING`,
      [sid(`ms-${tenantId}`, `${m.so}:${m.label}`), tenantId, m.so, m.inv, m.cust, m.label, m.pct, m.due, m.rec, m.due_date, m.paid_date, m.status, m.alert],
    );
  }
}
