import crypto from 'crypto';
import type { QueryResult, QueryResultRow } from 'pg';
import {
  DEFAULT_BOQ_THRESHOLDS,
  DEFAULT_BOQ_WEIGHTS,
  DEFAULT_TERMINOLOGY_MAP,
} from '../core/edgetechBoqEngine';
import {
  applyD365BcSchema,
  ensureD365BcTenantInitialized,
  seedEdgetechD365BcExtras,
} from './d365BcSchema';
import {
  applyPfWorkspaceSchema,
  ensurePfWorkspaceTenantInitialized,
  seedEdgetechWorkspaceExtras,
} from './pfWorkspaceSchema';

type DbRunner = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
};

function sid(prefix: string, seed: string): string {
  const hash = crypto.createHash('sha1').update(`projectflow:${prefix}:${seed}`).digest('hex');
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

export const PROJECT_FLOW_OPPORTUNITY_STAGES = [
  { code: 'qualification', label: 'Qualification', probability: 10 },
  { code: 'requirement_analysis', label: 'Requirement Analysis', probability: 20 },
  { code: 'technical_evaluation', label: 'Technical Evaluation', probability: 35 },
  { code: 'costing_estimation', label: 'Costing & Estimation', probability: 45 },
  { code: 'quotation_submitted', label: 'Quotation Submitted', probability: 60 },
  { code: 'commercial_negotiation', label: 'Commercial Negotiation', probability: 75 },
  { code: 'finalization_loi', label: 'Finalization / LOI', probability: 90 },
  { code: 'order_won', label: 'Order Won', probability: 100 },
] as const;

export const DEFAULT_PROJECT_FLOW_MASTERS: Array<{ category: string; code: string; label: string; meta?: Record<string, unknown> }> = [
  // Lead sources (Section 2)
  ...['Direct enquiry', 'Website enquiry', 'IndiaMART', 'Consultant reference', 'Dealer reference', 'Contractor reference', 'EPC reference', 'Existing customer', 'Cold calling', 'Site visit', 'Exhibition', 'Tender portal', 'Email enquiry', 'Management reference', 'Channel partner', 'LinkedIn'].map((label) => ({
    category: 'lead_source',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    label,
  })),
  // Product categories
  ...['Air Handling Units', 'Ventilation Systems', 'Industrial Air Systems', 'Air Filtration Systems', 'Centrifugal Blowers', 'Exhaust Systems', 'Axial Fans', 'Dampers & Accessories', 'Cleanroom HVAC', 'Spare Parts', 'Installation & Commissioning', 'AMC Services'].map((label) => ({
    category: 'product_category',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    label,
  })),
  // Industries
  ...['Pharmaceuticals', 'Automotive & EV', 'Food & Beverage', 'Steel & Metallurgy', 'Data Centers', 'Hospitals & Healthcare', 'Chemicals & Petrochem', 'Textiles', 'Commercial Buildings', 'Semiconductor & Electronics'].map((label) => ({
    category: 'industry',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    label,
  })),
  // Enquiring party types (Section 4)
  ...['End user', 'Consultant', 'EPC contractor', 'HVAC contractor', 'Dealer', 'Distributor', 'OEM', 'Procurement agency', 'PMC – Project Management Consultant', 'General contractor', 'Other intermediary'].map((label) => ({
    category: 'enquiring_party',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    label,
  })),
  // Opportunity stages (Section 8)
  ...PROJECT_FLOW_OPPORTUNITY_STAGES.map((s) => ({
    category: 'opportunity_stage',
    code: s.code,
    label: s.label,
    meta: { probability: s.probability },
  })),
  // Win reasons (Section 27)
  ...['Competitive pricing', 'Technical compliance', 'Product quality', 'Existing relationship', 'Delivery commitment', 'Commercial terms', 'Consultant recommendation', 'Service capability', 'Product performance'].map((label) => ({
    category: 'win_reason',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    label,
  })),
  // Loss reasons (Section 27)
  ...['High price', 'Technical rejection', 'Delivery timeline', 'Competitor relationship', 'Project cancelled', 'Budget unavailable', 'Payment terms', 'Customer selected alternate product', 'Project postponed', 'No response', 'Internal ownership issue'].map((label) => ({
    category: 'loss_reason',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    label,
  })),
  // Commercial terms
  ...['30% advance, 60% against dispatch, 10% commissioning', '100% advance', '30 days credit from invoice', '45 days credit from dispatch', '60 days LC at sight'].map((label) => ({
    category: 'payment_terms',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48),
    label,
  })),
  ...['6-8 weeks Ex-Works', '8-10 weeks Ex-Works', '10-12 weeks Ex-Works', 'Immediate from stock'].map((label) => ({
    category: 'delivery_terms',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    label,
  })),
  ...['12 months from commissioning / 18 months from dispatch', '24 months comprehensive', '18 months manufacturing warranty'].map((label) => ({
    category: 'warranty_terms',
    code: label.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48),
    label,
  })),
  // Document numbering prefixes (Section 23)
  ...[
    { code: 'lead', label: 'Lead', prefix: 'LD-' },
    { code: 'enquiry', label: 'Enquiry / RFQ', prefix: 'ENQ-' },
    { code: 'project', label: 'Project', prefix: 'PRJ-' },
    { code: 'boq', label: 'BOQ', prefix: 'BOQ-' },
    { code: 'opportunity', label: 'Opportunity', prefix: 'OPP-' },
    { code: 'technical', label: 'Technical Evaluation', prefix: 'TEC-' },
    { code: 'costing', label: 'Costing', prefix: 'CST-' },
    { code: 'quotation', label: 'Quotation', prefix: 'QTN-' },
    { code: 'approval', label: 'Approval', prefix: 'APR-' },
    { code: 'sales_order', label: 'Sales Order', prefix: 'SO-' },
    { code: 'installation', label: 'Installation', prefix: 'INS-' },
    { code: 'service', label: 'Service Ticket', prefix: 'SRV-' },
    { code: 'amc', label: 'AMC Contract', prefix: 'AMC-' },
  ].map((n) => ({
    category: 'document_numbering',
    code: n.code,
    label: n.label,
    meta: { prefix: n.prefix, padding: 6 },
  })),
];

export async function applyProjectFlowLifecycleSchema(db: DbRunner): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS edg_leads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      lead_code text NOT NULL,
      lead_date date NOT NULL DEFAULT CURRENT_DATE,
      lead_name text NOT NULL,
      company_name text NOT NULL,
      contact_person text NOT NULL,
      designation text,
      mobile text NOT NULL,
      email text,
      industry text NOT NULL,
      lead_source text NOT NULL,
      zone_code text NOT NULL DEFAULT 'NORTH',
      territory text,
      owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      owner_name text NOT NULL,
      product_interest text[] NOT NULL DEFAULT '{}',
      estimated_value numeric(16,2) DEFAULT 0,
      expected_req_date date,
      next_follow_up_date date,
      priority text NOT NULL DEFAULT 'warm',
      status text NOT NULL DEFAULT 'new',
      remarks text,
      supporting_doc_name text,
      -- Stage 2: Lead Qualification
      business_requirement text,
      product_requirement text,
      project_availability text,
      customer_type text,
      budget_availability text,
      qualified_order_value numeric(16,2) DEFAULT 0,
      purchase_authority text,
      expected_purchase_timeline text,
      decision_making_process text,
      competitor_involvement text,
      technical_requirement text,
      qualification_remarks text,
      qualification_status text,
      disqualify_reason text,
      linked_project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      converted_enquiry_id uuid REFERENCES edg_enquiries(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, lead_code)
    );

    CREATE TABLE IF NOT EXISTS edg_opportunities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      opp_code text NOT NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      enquiry_id uuid REFERENCES edg_enquiries(id) ON DELETE SET NULL,
      opportunity_name text NOT NULL,
      customer_name text NOT NULL,
      owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      owner_name text NOT NULL,
      zone_code text NOT NULL DEFAULT 'NORTH',
      product_category text NOT NULL,
      estimated_value numeric(16,2) NOT NULL DEFAULT 0,
      expected_order_date date,
      stage text NOT NULL DEFAULT 'qualification',
      probability_pct int NOT NULL DEFAULT 10,
      competitor_details text,
      customer_budget numeric(16,2),
      decision_maker text,
      purchase_process text,
      technical_status text NOT NULL DEFAULT 'pending',
      commercial_status text NOT NULL DEFAULT 'pending',
      risk_level text NOT NULL DEFAULT 'medium',
      next_action text,
      next_follow_up_date date,
      -- Closure & Win/Loss (Section 27)
      closure_status text,
      closure_date date,
      final_value numeric(16,2),
      winning_competitor text,
      competitor_price numeric(16,2),
      win_loss_reason text,
      management_remarks text,
      future_opportunity boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, opp_code)
    );

    CREATE TABLE IF NOT EXISTS edg_customer_pos (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      po_number text NOT NULL,
      po_date date NOT NULL DEFAULT CURRENT_DATE,
      received_date date NOT NULL DEFAULT CURRENT_DATE,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      opportunity_id uuid REFERENCES edg_opportunities(id) ON DELETE SET NULL,
      quotation_id uuid REFERENCES edg_quotations(id) ON DELETE SET NULL,
      quotation_ref text,
      customer_name text NOT NULL,
      billing_address text,
      shipping_address text,
      po_value numeric(16,2) NOT NULL DEFAULT 0,
      gst_amount numeric(16,2) NOT NULL DEFAULT 0,
      total_value numeric(16,2) NOT NULL DEFAULT 0,
      payment_terms text,
      advance_payment numeric(16,2) NOT NULL DEFAULT 0,
      delivery_schedule text,
      warranty_terms text,
      ld_clause text,
      retention_amount numeric(16,2) NOT NULL DEFAULT 0,
      installation_required boolean NOT NULL DEFAULT true,
      special_conditions text,
      attachment_name text,
      comparison_matrix jsonb NOT NULL DEFAULT '[]'::jsonb,
      has_deviation boolean NOT NULL DEFAULT false,
      deviation_approved_by text,
      status text NOT NULL DEFAULT 'received',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, po_number)
    );

    CREATE TABLE IF NOT EXISTS edg_order_executions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      so_number text NOT NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      production_order_no text,
      bom_ref text,
      material_planning_status text NOT NULL DEFAULT 'Pending',
      procurement_status text NOT NULL DEFAULT 'Pending',
      manufacturing_status text NOT NULL DEFAULT 'Not Started',
      stage text NOT NULL DEFAULT 'order_released',
      planned_start date,
      planned_completion date,
      actual_completion date,
      progress_pct int NOT NULL DEFAULT 0,
      delay_reason text,
      revised_delivery_date date,
      responsible_dept text NOT NULL DEFAULT 'Production Planning',
      updated_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_qc_inspections (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      inspection_ref text NOT NULL,
      so_number text NOT NULL,
      equipment_tag text,
      inspection_date date NOT NULL DEFAULT CURRENT_DATE,
      inspection_type text NOT NULL DEFAULT 'FAT',
      result text NOT NULL DEFAULT 'pending',
      quality_remarks text,
      ncr_ref text,
      corrective_action text,
      approved_by text,
      certificate_ref text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, inspection_ref)
    );

    CREATE TABLE IF NOT EXISTS edg_dispatches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      dispatch_no text NOT NULL,
      so_number text NOT NULL,
      delivery_challan text,
      dispatch_date date NOT NULL DEFAULT CURRENT_DATE,
      transporter text,
      vehicle_no text,
      lr_number text,
      eway_bill_ref text,
      dispatch_qty numeric(12,2) NOT NULL DEFAULT 1,
      delivery_address text,
      expected_delivery date,
      actual_delivery date,
      pod_ref text,
      status text NOT NULL DEFAULT 'scheduled',
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, dispatch_no)
    );

    CREATE TABLE IF NOT EXISTS edg_invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      invoice_no text NOT NULL,
      invoice_type text NOT NULL DEFAULT 'tax_invoice',
      invoice_date date NOT NULL DEFAULT CURRENT_DATE,
      so_number text,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      customer_name text NOT NULL,
      invoice_value numeric(16,2) NOT NULL DEFAULT 0,
      gst_amount numeric(16,2) NOT NULL DEFAULT 0,
      total_amount numeric(16,2) NOT NULL DEFAULT 0,
      due_date date,
      payment_received numeric(16,2) NOT NULL DEFAULT 0,
      receipt_date date,
      retention_amount numeric(16,2) NOT NULL DEFAULT 0,
      tds_amount numeric(16,2) NOT NULL DEFAULT 0,
      credit_note_amount numeric(16,2) NOT NULL DEFAULT 0,
      outstanding_amount numeric(16,2) NOT NULL DEFAULT 0,
      collection_owner text,
      status text NOT NULL DEFAULT 'pending',
      remarks text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, invoice_no)
    );

    CREATE TABLE IF NOT EXISTS edg_project_closures (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid REFERENCES edg_projects(id) ON DELETE CASCADE,
      final_order_value numeric(16,2) NOT NULL DEFAULT 0,
      final_invoiced_value numeric(16,2) NOT NULL DEFAULT 0,
      final_payment_received numeric(16,2) NOT NULL DEFAULT 0,
      outstanding_amount numeric(16,2) NOT NULL DEFAULT 0,
      actual_completion_date date,
      operational_status text NOT NULL DEFAULT 'in_progress',
      commercial_status text NOT NULL DEFAULT 'open',
      installation_completed boolean NOT NULL DEFAULT false,
      customer_accepted boolean NOT NULL DEFAULT false,
      warranty_active boolean NOT NULL DEFAULT false,
      amc_opportunity boolean NOT NULL DEFAULT false,
      final_margin_pct numeric(6,2) DEFAULT 0,
      closure_status text NOT NULL DEFAULT 'warranty_active',
      closure_remarks text,
      approved_by text,
      closed_by text,
      closure_date date,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, project_id)
    );

    CREATE TABLE IF NOT EXISTS edg_master_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      category text NOT NULL,
      code text NOT NULL,
      label text NOT NULL,
      meta jsonb NOT NULL DEFAULT '{}'::jsonb,
      is_active boolean NOT NULL DEFAULT true,
      sort_order int NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, category, code)
    );

    CREATE TABLE IF NOT EXISTS edg_sales_targets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      fiscal_year text NOT NULL DEFAULT '2026-27',
      zone_code text NOT NULL,
      owner_name text NOT NULL,
      role_label text NOT NULL DEFAULT 'Sales Executive',
      target_amount numeric(16,2) NOT NULL DEFAULT 0,
      booked_amount numeric(16,2) NOT NULL DEFAULT 0,
      invoiced_amount numeric(16,2) NOT NULL DEFAULT 0,
      incentive_pct numeric(6,2) NOT NULL DEFAULT 1.5,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, fiscal_year, zone_code, owner_name)
    );
  `);
  await applyD365BcSchema(db);
  await applyPfWorkspaceSchema(db);
}

/**
 * Idempotently initializes AI config, starter zones, and standard Section 24 Master Data
 * for ANY tenant provisioned with the "project_flow" module.
 */
export async function ensureProjectFlowTenantInitialized(
  db: DbRunner,
  tenantId: string,
  ownerName = 'Workspace Admin',
): Promise<void> {
  // Fast check avoids executing multi-statement DDL inside PGlite transactions when schema is already applied
  const existsRes = await db.query<{ leads_tbl: string | null; masters_tbl: string | null }>(
    `SELECT to_regclass('public.edg_leads')::text AS leads_tbl,
            to_regclass('public.edg_master_items')::text AS masters_tbl`,
  );
  if (!existsRes.rows[0]?.leads_tbl || !existsRes.rows[0]?.masters_tbl) {
    await applyProjectFlowLifecycleSchema(db);
  }

  // Ensure AI config row exists
  await db.query(
    `INSERT INTO edg_ai_config (tenant_id, algorithm_version, weights, thresholds, terminology_map, updated_by_name)
     VALUES ($1,'v2.4-weighted-semantic',$2::jsonb,$3::jsonb,$4::jsonb,$5)
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId, JSON.stringify(DEFAULT_BOQ_WEIGHTS), JSON.stringify(DEFAULT_BOQ_THRESHOLDS), JSON.stringify(DEFAULT_TERMINOLOGY_MAP), ownerName],
  );

  // Ensure default zones exist for brand new Project Flow tenants
  const zoneCount = await db.query<{ c: number }>(
    'SELECT COUNT(*)::int AS c FROM edg_zones WHERE tenant_id = $1',
    [tenantId],
  );
  if ((zoneCount.rows[0]?.c ?? 0) === 0) {
    for (const [code, name, branch, target] of [
      ['NORTH', 'North Zone', 'Delhi NCR', 50000000],
      ['WEST', 'West Zone', 'Mumbai / Pune', 60000000],
      ['SOUTH', 'South Zone', 'Bengaluru', 45000000],
      ['EAST', 'East Zone', 'Kolkata', 30000000],
      ['CENTRAL', 'Central Zone', 'Indore', 25000000],
    ] as const) {
      await db.query(
        `INSERT INTO edg_zones (id, tenant_id, code, name, regional_manager_name, branch_office, annual_target, achieved_value)
         VALUES ($1,$2,$3,$4,$5,$6,$7,0)
         ON CONFLICT (tenant_id, code) DO NOTHING`,
        [sid(`pf-zone-${tenantId}`, code), tenantId, code, name, ownerName, branch, target],
      );
    }
  }

  // Ensure Section 24 master items exist
  const masterCount = await db.query<{ c: number }>(
    'SELECT COUNT(*)::int AS c FROM edg_master_items WHERE tenant_id = $1',
    [tenantId],
  );
  if ((masterCount.rows[0]?.c ?? 0) === 0) {
    let sort = 1;
    for (const item of DEFAULT_PROJECT_FLOW_MASTERS) {
      await db.query(
        `INSERT INTO edg_master_items (id, tenant_id, category, code, label, meta, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
         ON CONFLICT (tenant_id, category, code) DO NOTHING`,
        [sid(`pf-m-${tenantId}`, `${item.category}:${item.code}`), tenantId, item.category, item.code, item.label, JSON.stringify(item.meta ?? {}), sort++],
      );
    }
  }

  // Always ensure D365 BC connection metadata & master mappings exist for any Project Flow tenant
  await ensureD365BcTenantInitialized(db, tenantId, 'Workspace Company', ownerName);
  await ensurePfWorkspaceTenantInitialized(db, tenantId);
}

/**
 * Seeds rich Edgetech Air Systems records across all newly added 20-stage tables.
 * Idempotent: skips if records already exist for this tenant.
 */
export async function seedEdgetechLifecycleExtras(
  db: DbRunner,
  tenantId: string,
  refs: {
    userIds: Record<string, string>;
    prj125: string;
    prj126: string;
    prj127: string;
    prj128: string;
    qt125: string;
  },
): Promise<void> {
  await ensureProjectFlowTenantInitialized(db, tenantId, 'Rajesh Kulkarni');

  await seedEdgetechD365BcExtras(db, tenantId);
  await seedEdgetechWorkspaceExtras(db, tenantId);

  const leadCheck = await db.query<{ c: number }>(
    'SELECT COUNT(*)::int AS c FROM edg_leads WHERE tenant_id = $1',
    [tenantId],
  );
  if ((leadCheck.rows[0]?.c ?? 0) > 0) return;

  // Stage 1 & 2: Leads
  const leads = [
    {
      code: 'LD-000001', name: 'Pune Plant AHU Expansion', company: 'ABC Manufacturing Plant', contact: 'Rakesh Tiwari',
      desig: 'Plant Head', mobile: '9820112233', email: 'rakesh@abcmfg.in', industry: 'Automotive & EV', source: 'Consultant reference',
      zone: 'NORTH', territory: 'Pune Industrial', owner: refs.userIds.sales_north, ownerName: 'Rohit Verma',
      products: ['Air Handling Units', 'Air Filtration Systems'], value: 5000000, priority: 'hot', status: 'converted',
      qualStatus: 'Qualified', linkedPrj: refs.prj125,
    },
    {
      code: 'LD-000002', name: 'Cleanroom Ventilation Phase II', company: 'MedCore Biologics', contact: 'Dr. Ananya Rao',
      desig: 'VP Engineering', mobile: '9845113344', email: 'ananya@medcore.in', industry: 'Pharmaceuticals', source: 'IndiaMART',
      zone: 'SOUTH', territory: 'Hyderabad Pharma Belt', owner: refs.userIds.rsm_west, ownerName: 'Snehal Joshi',
      products: ['Cleanroom HVAC', 'Air Handling Units'], value: 8500000, priority: 'hot', status: 'qualified',
      qualStatus: 'Hot lead', linkedPrj: null,
    },
    {
      code: 'LD-000003', name: 'Foundry Fume Exhaust Upgrade', company: 'Kalyani Forge Works', contact: 'Nitin Joshi',
      desig: 'Maintenance Manager', mobile: '9822990011', email: 'nitin@kalyaniforge.in', industry: 'Steel & Metallurgy', source: 'Site visit',
      zone: 'WEST', territory: 'Chakan MIDC', owner: refs.userIds.sales_west, ownerName: 'Priya Nair',
      products: ['Exhaust Systems', 'Centrifugal Blowers'], value: 3800000, priority: 'warm', status: 'under_qualification',
      qualStatus: 'Budget pending', linkedPrj: null,
    },
    {
      code: 'LD-000004', name: 'Data Center Precision Air Intake', company: 'Noida Cloud Infra', contact: 'Karan Kapoor',
      desig: 'Procurement Lead', mobile: '9811445566', email: 'karan@noidacloud.in', industry: 'Data Centers', source: 'Tender portal',
      zone: 'NORTH', territory: 'Noida Expressway', owner: refs.userIds.sales_north, ownerName: 'Rohit Verma',
      products: ['Air Filtration Systems', 'Ventilation Systems'], value: 6400000, priority: 'warm', status: 'new',
      qualStatus: null, linkedPrj: null,
    },
  ];
  for (const l of leads) {
    await db.query(
      `INSERT INTO edg_leads (
         id, tenant_id, lead_code, lead_date, lead_name, company_name, contact_person, designation,
         mobile, email, industry, lead_source, zone_code, territory, owner_user_id, owner_name,
         product_interest, estimated_value, expected_req_date, next_follow_up_date, priority, status,
         business_requirement, product_requirement, project_availability, customer_type,
         qualified_order_value, expected_purchase_timeline, technical_requirement, qualification_remarks,
         qualification_status, linked_project_id, remarks
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,
                 $23,$24,'Yes','End user',$18,'Q1 2027','Standard industrial HVAC compliance','Validated by sales team.',$25,$26,$27)
       ON CONFLICT (tenant_id, lead_code) DO NOTHING`,
      [
        sid('edg-lead', l.code), tenantId, l.code, daysAgo(12), l.name, l.company, l.contact, l.desig,
        l.mobile, l.email, l.industry, l.source, l.zone, l.territory, l.owner ?? null, l.ownerName,
        l.products, l.value, daysAhead(45), daysAhead(2), l.priority, l.status,
        l.name, l.products.join(', '), l.qualStatus, l.linkedPrj, `Lead captured via ${l.source}.`,
      ],
    );
  }

  // Stage 7: Opportunities (8-stage pipeline 10% -> 100%)
  const opp1 = sid('edg-opp', 'OPP-000001');
  const opp2 = sid('edg-opp', 'OPP-000002');
  const opp3 = sid('edg-opp', 'OPP-000003');
  for (const o of [
    {
      id: opp1, code: 'OPP-000001', prj: refs.prj125, name: 'ABC Plant – 4x AHU Package', cust: 'ABC Manufacturing Plant',
      owner: refs.userIds.sales_north, ownerName: 'Rohit Verma', zone: 'NORTH', cat: 'Air Handling Units',
      val: 5000000, stage: 'commercial_negotiation', prob: 75, risk: 'medium', tech: 'approved', comm: 'pending_approval',
      next: 'Close R01 pricing negotiation & request PO', closure: null, reason: null,
    },
    {
      id: opp2, code: 'OPP-000002', prj: refs.prj126, name: 'Zenith Cleanroom HVAC Turnkey', cust: 'Zenith Pharma Labs',
      owner: refs.userIds.rsm_west, ownerName: 'Snehal Joshi', zone: 'SOUTH', cat: 'Cleanroom HVAC',
      val: 7800000, stage: 'technical_evaluation', prob: 35, risk: 'low', tech: 'under_evaluation', comm: 'pending',
      next: 'Share GA drawing & HEPA filtration sheet', closure: null, reason: null,
    },
    {
      id: opp3, code: 'OPP-000003', prj: refs.prj128, name: 'Bharat Steel High-Static Ventilation', cust: 'Bharat Steel Corp',
      owner: refs.userIds.rsm_north, ownerName: 'Ankit Sharma', zone: 'EAST', cat: 'Centrifugal Blowers',
      val: 11200000, stage: 'order_won', prob: 100, risk: 'low', tech: 'approved', comm: 'approved',
      next: 'Monitor production & dispatch', closure: 'won', reason: 'Technical compliance',
    },
  ]) {
    await db.query(
      `INSERT INTO edg_opportunities (
         id, tenant_id, opp_code, project_id, opportunity_name, customer_name, owner_user_id, owner_name,
         zone_code, product_category, estimated_value, expected_order_date, stage, probability_pct,
         competitor_details, customer_budget, decision_maker, technical_status, commercial_status,
         risk_level, next_action, next_follow_up_date, closure_status, closure_date, final_value, win_loss_reason
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'Zeco / Carrier',$11,'Plant Director',$15,$16,$17,$18,$19,$20,$21,$22,$23)
       ON CONFLICT (tenant_id, opp_code) DO NOTHING`,
      [
        o.id, tenantId, o.code, o.prj, o.name, o.cust, o.owner ?? null, o.ownerName,
        o.zone, o.cat, o.val, daysAhead(30), o.stage, o.prob, o.tech, o.comm, o.risk, o.next, daysAhead(3),
        o.closure, o.closure ? daysAgo(18) : null, o.closure ? o.val : null, o.reason,
      ],
    );
  }

  // Stage 13: Customer PO with automated quotation-vs-PO deviation matrix (Section 14 exact example!)
  await db.query(
    `INSERT INTO edg_customer_pos (
       id, tenant_id, po_number, po_date, received_date, project_id, opportunity_id, quotation_id,
       quotation_ref, customer_name, billing_address, shipping_address, po_value, gst_amount, total_value,
       payment_terms, advance_payment, delivery_schedule, warranty_terms, ld_clause, retention_amount,
       installation_required, special_conditions, comparison_matrix, has_deviation, status
     ) VALUES ($1,$2,'ABC/PO/2026/00125',$3,$4,$5,$6,$7,'EDGE/NORTH/2026-27/QTN/000125/R01','ABC Manufacturing Plant',
       'Plot 12, Chakan Industrial Park, Pune','Plot 12, Chakan Industrial Park, Pune',950000,171000,1121000,
       '60 days credit',0,'8 weeks','12 months from commissioning','0.5% per week capped at 5%',50000,
       true,'Deviation detected against approved offer — management approval required before booking.',
       $8::jsonb,true,'deviation_identified')
     ON CONFLICT (tenant_id, po_number) DO NOTHING`,
    [
      sid('edg-po', 'ABC/PO/2026/00125'), tenantId, daysAgo(3), daysAgo(2), refs.prj125, opp1, refs.qt125,
      JSON.stringify([
        { parameter: 'Quantity', quotation: '4', po: '4', result: 'Match' },
        { parameter: 'Order value', quotation: '₹10,00,000', po: '₹9,50,000', result: 'Deviation' },
        { parameter: 'Payment terms', quotation: '30 days', po: '60 days', result: 'Deviation' },
        { parameter: 'Delivery', quotation: '8 weeks', po: '8 weeks', result: 'Match' },
        { parameter: 'Warranty', quotation: '12 months', po: '12 months', result: 'Match' },
      ]),
    ],
  );

  // Stage 15: Order Execution (ERP tracking)
  await db.query(
    `INSERT INTO edg_order_executions (
       id, tenant_id, so_number, project_id, production_order_no, bom_ref,
       material_planning_status, procurement_status, manufacturing_status, stage,
       planned_start, planned_completion, progress_pct, responsible_dept
     ) VALUES ($1,$2,'SO-EDGE-000128',$3,'PROD-2026-0418','BOM-BLW-128-R01',
       'Completed','Completed','In Assembly','production',$4,$5,68,'Production Planning')
     ON CONFLICT DO NOTHING`,
    [sid('edg-exec', 'SO-EDGE-000128'), tenantId, refs.prj128, daysAgo(15), daysAhead(28)],
  );

  // Stage 16: Quality & Dispatch
  await db.query(
    `INSERT INTO edg_qc_inspections (
       id, tenant_id, inspection_ref, so_number, equipment_tag, inspection_date,
       inspection_type, result, quality_remarks, approved_by, certificate_ref
     ) VALUES ($1,$2,'QC-2026-0128','SO-EDGE-000128','BLW-01 / BLW-02',$3,'FAT','passed',
       'Static pressure & vibration test within ISO 10816 Zone A limits.','Dr. Suresh Menon','FAT-CERT-0128')
     ON CONFLICT (tenant_id, inspection_ref) DO NOTHING`,
    [sid('edg-qc', 'QC-2026-0128'), tenantId, daysAgo(2)],
  );
  await db.query(
    `INSERT INTO edg_dispatches (
       id, tenant_id, dispatch_no, so_number, delivery_challan, dispatch_date,
       transporter, vehicle_no, lr_number, eway_bill_ref, dispatch_qty,
       delivery_address, expected_delivery, status
     ) VALUES ($1,$2,'DSP-2026-0128','SO-EDGE-000128','DC/EDGE/26-27/0128',$3,
       'VRL Logistics','MH-14-HG-4421','LR-8829104','EWB-2710994218',2,
       'Bharat Steel Corp, Jamshedpur Bay 4',$4,'in_transit')
     ON CONFLICT (tenant_id, dispatch_no) DO NOTHING`,
    [sid('edg-dsp', 'DSP-2026-0128'), tenantId, daysAgo(1), daysAhead(4)],
  );

  // Stage 18: Invoicing & Collection
  await db.query(
    `INSERT INTO edg_invoices (
       id, tenant_id, invoice_no, invoice_type, invoice_date, so_number, project_id,
       customer_name, invoice_value, gst_amount, total_amount, due_date, payment_received,
       receipt_date, retention_amount, tds_amount, credit_note_amount, outstanding_amount,
       collection_owner, status, remarks
     ) VALUES
       ($1,$2,'EDGE/2026-27/INV/0128','tax_invoice',$3,'SO-EDGE-000128',$4,'Bharat Steel Corp',3360000,604800,3964800,$5,3360000,$3,168000,67200,0,369600,'Arvind Mehta','partially_paid','30% advance milestone settled; retention due after SAT.'),
       ($6,$2,'EDGE/2026-27/PI/0129','proforma_invoice',$7,'SO-EDGE-000128',$4,'Bharat Steel Corp',7840000,1411200,9251200,$8,0,null,392000,0,0,9251200,'Arvind Mehta','pending','Pre-dispatch progressive billing milestone.')
     ON CONFLICT (tenant_id, invoice_no) DO NOTHING`,
    [
      sid('edg-inv', '128'), tenantId, daysAgo(14), refs.prj128, daysAhead(16),
      sid('edg-inv', '129'), daysAgo(2), daysAhead(28),
    ],
  );

  // Stage 20: Project Closure (operational vs commercial tracked separately)
  await db.query(
    `INSERT INTO edg_project_closures (
       id, tenant_id, project_id, final_order_value, final_invoiced_value, final_payment_received,
       outstanding_amount, operational_status, commercial_status, installation_completed,
       customer_accepted, warranty_active, amc_opportunity, final_margin_pct, closure_status, closure_remarks
     ) VALUES ($1,$2,$3,11200000,3360000,3360000,9856000,'in_progress','open',false,false,true,true,21.5,'warranty_active','Active execution — warranty and AMC renewal opportunity flagged.')
     ON CONFLICT (tenant_id, project_id) DO NOTHING`,
    [sid('edg-cls', '128'), tenantId, refs.prj128],
  );

  // Sales Targets & Incentives
  for (const [zone, owner, role, target, booked, invoiced, pct] of [
    ['NORTH', 'Rohit Verma', 'Senior Sales Executive', 40000000, 32500000, 26000000, 1.5],
    ['NORTH', 'Ankit Sharma', 'Regional Sales Manager', 65000000, 53300000, 41200000, 1.0],
    ['WEST', 'Priya Nair', 'Sales Executive', 35000000, 24800000, 19500000, 1.5],
    ['WEST', 'Snehal Joshi', 'Regional Sales Manager', 75000000, 55500000, 43000000, 1.0],
    ['SOUTH', 'Karthik Iyer', 'Regional Sales Manager', 50000000, 32500000, 25000000, 1.0],
    ['EAST', 'Subhash Chatterjee', 'Regional Sales Manager', 35000000, 20300000, 15200000, 1.0],
  ] as const) {
    await db.query(
      `INSERT INTO edg_sales_targets (id, tenant_id, fiscal_year, zone_code, owner_name, role_label, target_amount, booked_amount, invoiced_amount, incentive_pct)
       VALUES ($1,$2,'2026-27',$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (tenant_id, fiscal_year, zone_code, owner_name) DO NOTHING`,
      [sid('edg-tgt', `${zone}:${owner}`), tenantId, zone, owner, role, target, booked, invoiced, pct],
    );
  }
}
