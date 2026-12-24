import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { DbRunner } from './index';
import { MODULE_ENTITLEMENTS } from '../core/permissions';
import {
  DEFAULT_BOQ_THRESHOLDS,
  DEFAULT_BOQ_WEIGHTS,
  DEFAULT_TERMINOLOGY_MAP,
  generateBoqFingerprints,
  type ParsedBoqItem,
} from '../core/edgetechBoqEngine';
import {
  applyProjectFlowLifecycleSchema,
  seedEdgetechLifecycleExtras,
} from './projectFlowSchema';
import { ensureEdgetechConsolidatedUpgrade } from './edgetechConsolidatedScope';

function sid(namespace: string, key: string): string {
  const hex = crypto
    .createHash('sha256')
    .update(`edgetech-seed:${namespace}:${key.toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);
  const chars = hex.split('');
  chars[12] = '5';
  chars[16] = ['8', '9', 'a', 'b'][parseInt(chars[16], 16) % 4];
  const h = chars.join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};
const daysAhead = (n: number) => daysAgo(-n);

export const EDGETECH_TENANT_CODE = 'EDG';
export const EDGETECH_DEFAULT_PASSWORD = process.env.EDGETECH_SEED_PASSWORD || 'Edgetech@123';

export async function applyEdgetechSchema(db: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS edg_zones (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      code text NOT NULL,
      name text NOT NULL,
      regional_manager_id uuid REFERENCES users(id) ON DELETE SET NULL,
      regional_manager_name text,
      states_covered text[] NOT NULL DEFAULT '{}',
      branch_office text,
      product_responsibility text[] NOT NULL DEFAULT '{}',
      annual_target numeric(16,2) NOT NULL DEFAULT 0,
      achieved_value numeric(16,2) NOT NULL DEFAULT 0,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    );

    CREATE TABLE IF NOT EXISTS edg_territories (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      zone_id uuid NOT NULL REFERENCES edg_zones(id) ON DELETE CASCADE,
      country text NOT NULL DEFAULT 'India',
      state text NOT NULL,
      city text NOT NULL,
      district text,
      industrial_area text,
      assigned_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      assigned_user_name text,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_intermediaries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      code text NOT NULL,
      name text NOT NULL,
      category text NOT NULL DEFAULT 'dealer' CHECK (category IN ('direct_customer','end_customer','dealer','distributor','consultant','contractor','epc','channel_partner','oem','government')),
      gstin text,
      pan text,
      industry text,
      city text,
      state text,
      zone_code text,
      contact_person text,
      email text,
      mobile text,
      credit_terms text DEFAULT '30 days net',
      classification text DEFAULT 'B',
      owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      owner_name text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    );

    CREATE TABLE IF NOT EXISTS edg_projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_code text NOT NULL,
      project_name text NOT NULL,
      end_customer_name text,
      disclosure_status text NOT NULL DEFAULT 'disclosed' CHECK (disclosure_status IN ('disclosed','not_disclosed','confidential','awaiting_confirmation','not_known')),
      location text,
      industry text,
      project_type text DEFAULT 'Greenfield',
      project_phase text DEFAULT 'Phase I',
      estimated_value numeric(16,2) NOT NULL DEFAULT 0,
      primary_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      primary_owner_name text,
      zone_code text NOT NULL DEFAULT 'NORTH',
      status text NOT NULL DEFAULT 'registered' CHECK (status IN ('pending_verification','registered','technical_evaluation','costing','quotation_submitted','negotiation','order_won','on_hold','lost','closed')),
      ownership_locked boolean NOT NULL DEFAULT true,
      duplicate_verified boolean NOT NULL DEFAULT false,
      technical_approved boolean NOT NULL DEFAULT false,
      costing_approved boolean NOT NULL DEFAULT false,
      notes text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, project_code)
    );

    CREATE TABLE IF NOT EXISTS edg_project_aliases (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      alias_name text NOT NULL,
      added_by_name text,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_project_intermediaries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      intermediary_id uuid REFERENCES edg_intermediaries(id) ON DELETE SET NULL,
      intermediary_name text NOT NULL,
      role_type text NOT NULL,
      linked_by_name text,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_project_team (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      user_name text NOT NULL,
      zone_code text NOT NULL,
      role_label text NOT NULL DEFAULT 'supporting_sales',
      credit_pct numeric(5,2) NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_project_assignments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      from_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      from_owner_name text,
      to_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      to_owner_name text NOT NULL,
      to_zone_code text NOT NULL,
      action text NOT NULL,
      reason text NOT NULL,
      decided_by_name text,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_enquiries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      enquiry_no text NOT NULL,
      enquiry_date date NOT NULL DEFAULT CURRENT_DATE,
      source text NOT NULL DEFAULT 'website',
      sales_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      sales_owner_name text,
      zone_code text NOT NULL,
      enquiring_company text NOT NULL,
      intermediary_id uuid REFERENCES edg_intermediaries(id) ON DELETE SET NULL,
      contact_person text NOT NULL,
      contact_email text,
      contact_mobile text,
      project_name text,
      end_customer_name text,
      disclosure_status text NOT NULL DEFAULT 'disclosed',
      project_location text,
      product_category text NOT NULL,
      estimated_value numeric(16,2) DEFAULT 0,
      expected_closure date NOT NULL,
      next_follow_up date NOT NULL,
      requirement_summary text NOT NULL,
      linked_project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      verification_status text NOT NULL DEFAULT 'new' CHECK (verification_status IN ('new','boq_pending','pending_verification','verified_new','verified_duplicate','linked')),
      pipeline_stage text NOT NULL DEFAULT 'new_enquiry' CHECK (pipeline_stage IN ('new_enquiry','qualified','technical_evaluation','costing','quotation_submitted','negotiation','final_approval','order_won','on_hold','lost','cancelled','budget_pending','customer_decision_pending','future_requirement','dormant')),
      probability int NOT NULL DEFAULT 10,
      competitor text,
      remarks text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, enquiry_no)
    );

    CREATE TABLE IF NOT EXISTS edg_boq_documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      boq_code text NOT NULL,
      parent_boq_id uuid REFERENCES edg_boq_documents(id) ON DELETE SET NULL,
      revision text NOT NULL DEFAULT 'R00',
      is_latest boolean NOT NULL DEFAULT true,
      enquiry_id uuid REFERENCES edg_enquiries(id) ON DELETE SET NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      file_name text NOT NULL,
      file_format text NOT NULL DEFAULT 'xlsx',
      uploaded_by_id uuid REFERENCES users(id) ON DELETE SET NULL,
      uploaded_by_name text,
      zone_code text NOT NULL,
      processing_status text NOT NULL DEFAULT 'uploaded' CHECK (processing_status IN ('uploaded','queued','processing','extraction_completed','review_required','matching_in_progress','potential_duplicate','pending_approval','verified_duplicate','verified_new','processing_failed')),
      file_fingerprint text NOT NULL,
      content_fingerprint text NOT NULL,
      technical_fingerprint text NOT NULL,
      project_name text,
      end_customer text,
      consultant_name text,
      contractor_name text,
      project_location text,
      drawing_number text,
      tender_number text,
      rfq_number text,
      document_date date,
      project_phase text,
      raw_text_excerpt text,
      extraction_accuracy_pct numeric(5,2) NOT NULL DEFAULT 94.0,
      error_message text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, boq_code)
    );

    CREATE TABLE IF NOT EXISTS edg_boq_line_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      boq_id uuid NOT NULL REFERENCES edg_boq_documents(id) ON DELETE CASCADE,
      line_no int NOT NULL DEFAULT 1,
      equipment_type text NOT NULL,
      normalized_type text NOT NULL,
      equipment_model text,
      equipment_tag text,
      description text NOT NULL,
      quantity numeric(12,2) NOT NULL DEFAULT 1,
      capacity text,
      airflow_cfm numeric(12,2),
      static_pressure_mmwc numeric(10,2),
      motor_rating_hp numeric(10,2),
      motor_speed text,
      electrical_rating text,
      moc text,
      efficiency text,
      dimensions text,
      noise_level text,
      temperature text,
      humidity text,
      accessories text,
      standards text,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_duplicate_matches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      source_boq_id uuid NOT NULL REFERENCES edg_boq_documents(id) ON DELETE CASCADE,
      matched_boq_id uuid NOT NULL REFERENCES edg_boq_documents(id) ON DELETE CASCADE,
      matched_project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      similarity_score int NOT NULL,
      severity text NOT NULL CHECK (severity IN ('very_high','high','possible','low')),
      evidence_strength text NOT NULL CHECK (evidence_strength IN ('strong','moderate','weak')),
      parameter_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
      matching_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
      conflicting_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
      missing_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
      diff_rows jsonb NOT NULL DEFAULT '[]'::jsonb,
      ai_explanation text,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed_duplicate','rejected','linked','new_approved','escalated','merged','info_requested')),
      reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
      reviewer_name text,
      review_remarks text,
      reviewed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_ai_config (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
      algorithm_version text NOT NULL DEFAULT 'v2.4-weighted-semantic',
      weights jsonb NOT NULL DEFAULT '{}'::jsonb,
      thresholds jsonb NOT NULL DEFAULT '{}'::jsonb,
      terminology_map jsonb NOT NULL DEFAULT '{}'::jsonb,
      require_manager_verification_above int NOT NULL DEFAULT 75,
      hold_quotation_above int NOT NULL DEFAULT 90,
      updated_by_name text,
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_ownership_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      request_type text NOT NULL CHECK (request_type IN ('reassignment','collaboration','separate_quotation','dispute_escalation')),
      requested_by_id uuid REFERENCES users(id) ON DELETE SET NULL,
      requested_by_name text,
      requested_zone text NOT NULL,
      target_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      target_owner_name text,
      reason text NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','escalated')),
      approver_name text,
      decision_remarks text,
      decided_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_technical_evaluations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      eval_code text NOT NULL,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      boq_id uuid REFERENCES edg_boq_documents(id) ON DELETE SET NULL,
      assigned_engineer_name text NOT NULL,
      drawing_ref text,
      compliance_matrix jsonb NOT NULL DEFAULT '[]'::jsonb,
      deviations text,
      manufacturing_feasible boolean NOT NULL DEFAULT true,
      estimated_delivery_weeks int NOT NULL DEFAULT 8,
      status text NOT NULL DEFAULT 'in_review' CHECK (status IN ('pending','in_review','deviation_review','approved','rejected')),
      approved_by_name text,
      remarks text,
      updated_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, eval_code)
    );

    CREATE TABLE IF NOT EXISTS edg_costings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      costing_code text NOT NULL,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      boq_id uuid REFERENCES edg_boq_documents(id) ON DELETE SET NULL,
      version_no int NOT NULL DEFAULT 1,
      raw_material numeric(14,2) NOT NULL DEFAULT 0,
      bought_out numeric(14,2) NOT NULL DEFAULT 0,
      motor_cost numeric(14,2) NOT NULL DEFAULT 0,
      electrical_cost numeric(14,2) NOT NULL DEFAULT 0,
      labour_cost numeric(14,2) NOT NULL DEFAULT 0,
      overhead_cost numeric(14,2) NOT NULL DEFAULT 0,
      engineering_cost numeric(14,2) NOT NULL DEFAULT 0,
      qc_cost numeric(14,2) NOT NULL DEFAULT 0,
      packing_cost numeric(14,2) NOT NULL DEFAULT 0,
      freight_cost numeric(14,2) NOT NULL DEFAULT 0,
      installation_cost numeric(14,2) NOT NULL DEFAULT 0,
      commissioning_cost numeric(14,2) NOT NULL DEFAULT 0,
      warranty_cost numeric(14,2) NOT NULL DEFAULT 0,
      other_cost numeric(14,2) NOT NULL DEFAULT 0,
      total_cost numeric(14,2) NOT NULL DEFAULT 0,
      target_margin_pct numeric(5,2) NOT NULL DEFAULT 20,
      min_margin_pct numeric(5,2) NOT NULL DEFAULT 15,
      discount_pct numeric(5,2) NOT NULL DEFAULT 0,
      gst_pct numeric(5,2) NOT NULL DEFAULT 18,
      recommended_price numeric(14,2) NOT NULL DEFAULT 0,
      net_selling_price numeric(14,2) NOT NULL DEFAULT 0,
      effective_margin_pct numeric(5,2) NOT NULL DEFAULT 20,
      grand_total numeric(14,2) NOT NULL DEFAULT 0,
      status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','approved','rejected')),
      approved_by_name text,
      remarks text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, costing_code)
    );

    CREATE TABLE IF NOT EXISTS edg_quotations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      quote_number text NOT NULL,
      revision text NOT NULL DEFAULT 'R00',
      quote_type text NOT NULL DEFAULT 'commercial' CHECK (quote_type IN ('budgetary','technical','commercial','final','revised','spare_parts','service','amc')),
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      boq_id uuid REFERENCES edg_boq_documents(id) ON DELETE SET NULL,
      costing_id uuid REFERENCES edg_costings(id) ON DELETE SET NULL,
      customer_name text NOT NULL,
      intermediary_type text DEFAULT 'direct_customer',
      zone_code text NOT NULL,
      owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      owner_name text,
      subtotal numeric(14,2) NOT NULL DEFAULT 0,
      discount_pct numeric(5,2) NOT NULL DEFAULT 0,
      gst_pct numeric(5,2) NOT NULL DEFAULT 18,
      freight_charges numeric(14,2) NOT NULL DEFAULT 0,
      installation_charges numeric(14,2) NOT NULL DEFAULT 0,
      grand_total numeric(14,2) NOT NULL DEFAULT 0,
      gross_margin_pct numeric(5,2) NOT NULL DEFAULT 20,
      payment_terms text DEFAULT '30% advance, 60% against dispatch, 10% commissioning',
      delivery_terms text DEFAULT '8-10 weeks Ex-Works Pune',
      warranty_terms text DEFAULT '12 months from commissioning / 18 months from dispatch',
      validity_days int NOT NULL DEFAULT 30,
      is_separate_contractor_quote boolean NOT NULL DEFAULT false,
      status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','approved','submitted','accepted','rejected','expired')),
      approval_remarks text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, quote_number)
    );

    CREATE TABLE IF NOT EXISTS edg_sales_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      so_number text NOT NULL,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      quotation_id uuid REFERENCES edg_quotations(id) ON DELETE SET NULL,
      customer_name text NOT NULL,
      customer_po_no text NOT NULL,
      customer_po_date date NOT NULL,
      zone_code text NOT NULL,
      order_value numeric(16,2) NOT NULL DEFAULT 0,
      gst_value numeric(16,2) NOT NULL DEFAULT 0,
      advance_paid numeric(16,2) NOT NULL DEFAULT 0,
      outstanding_amount numeric(16,2) NOT NULL DEFAULT 0,
      po_verified boolean NOT NULL DEFAULT true,
      erp_sync_status text NOT NULL DEFAULT 'pending' CHECK (erp_sync_status IN ('pending','synced','failed','retrying')),
      erp_ref text,
      material_status text DEFAULT 'Planned',
      procurement_status text DEFAULT 'Pending',
      production_status text DEFAULT 'Scheduled',
      quality_status text DEFAULT 'Pending',
      dispatch_status text DEFAULT 'Pending',
      invoice_no text,
      invoice_value numeric(16,2) DEFAULT 0,
      payment_status text DEFAULT 'Awaiting Advance',
      installation_status text DEFAULT 'Pending',
      expected_completion date,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, so_number)
    );

    CREATE TABLE IF NOT EXISTS edg_erp_sync_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      sales_order_id uuid REFERENCES edg_sales_orders(id) ON DELETE SET NULL,
      transaction_ref text NOT NULL,
      entity_type text NOT NULL,
      direction text NOT NULL DEFAULT 'crm_to_erp',
      status text NOT NULL CHECK (status IN ('synced','failed','retrying')),
      retry_count int NOT NULL DEFAULT 0,
      error_message text,
      synced_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_installations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      so_number text,
      customer_site text NOT NULL,
      equipment_summary text NOT NULL,
      serial_no text,
      installation_team text,
      planned_date date,
      actual_date date,
      commissioning_date date,
      site_ready boolean NOT NULL DEFAULT false,
      stage text NOT NULL DEFAULT 'dispatch' CHECK (stage IN ('dispatch','site_readiness','installation','testing','commissioning','signed_off')),
      pending_issues text,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_installed_assets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      customer_name text NOT NULL,
      equipment_category text NOT NULL,
      model text NOT NULL,
      serial_no text NOT NULL,
      commissioning_date date,
      warranty_start date,
      warranty_end date,
      amc_status text NOT NULL DEFAULT 'active' CHECK (amc_status IN ('active','due_renewal','expired','none')),
      service_count int NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, serial_no)
    );

    CREATE TABLE IF NOT EXISTS edg_service_tickets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      ticket_no text NOT NULL,
      customer_name text NOT NULL,
      asset_serial text,
      subject text NOT NULL,
      priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
      assigned_engineer text,
      is_warranty boolean NOT NULL DEFAULT true,
      is_billable boolean NOT NULL DEFAULT false,
      spare_parts text,
      status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','scheduled','in_progress','resolved','closed')),
      scheduled_date date,
      resolution_notes text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, ticket_no)
    );

    CREATE TABLE IF NOT EXISTS edg_amc_contracts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      amc_no text NOT NULL,
      customer_name text NOT NULL,
      equipment_coverage text NOT NULL,
      contract_value numeric(14,2) NOT NULL DEFAULT 0,
      start_date date NOT NULL,
      end_date date NOT NULL,
      pm_frequency text NOT NULL DEFAULT 'Quarterly',
      status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','renewal_due','renewed','expired')),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, amc_no)
    );

    CREATE TABLE IF NOT EXISTS edg_sales_contributions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      so_number text,
      order_value numeric(16,2) NOT NULL DEFAULT 0,
      user_name text NOT NULL,
      zone_code text NOT NULL,
      contribution_role text NOT NULL CHECK (contribution_role IN ('primary_owner','lead_generation','supporting_zone')),
      credit_pct numeric(5,2) NOT NULL,
      credit_value numeric(16,2) NOT NULL DEFAULT 0,
      approval_status text NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending','approved','rejected')),
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_approvals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      approval_type text NOT NULL,
      entity_type text NOT NULL,
      entity_ref text NOT NULL,
      entity_id uuid,
      required_role text NOT NULL,
      requested_by_name text,
      summary text NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','escalated')),
      decided_by_name text,
      decision_remarks text,
      decided_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_activities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      customer_name text NOT NULL,
      sales_owner_name text NOT NULL,
      activity_type text NOT NULL,
      activity_date date NOT NULL DEFAULT CURRENT_DATE,
      discussion text NOT NULL,
      outcome text,
      next_action text,
      next_follow_up date,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

async function ensureEdgetechPlatformAdmin(db: DbRunner, tenantId: string): Promise<void> {
  // Rename EDG tenant_admin to "Workspace Admin" so only true platform admins carry Platform Administrator / Super Admin scope
  await db.query(
    `UPDATE roles SET name = 'Workspace Admin'
      WHERE tenant_id = $1 AND code = 'tenant_admin' AND name = 'Super Admin'`,
    [tenantId],
  ).catch(() => undefined);

  const paRoleId = sid('role', `${EDGETECH_TENANT_CODE}:platform_admin`);
  await db.query(
    `INSERT INTO roles (id, tenant_id, code, name, description, permissions, is_system)
     VALUES ($1,$2,'platform_admin','Platform Administrator','Full platform and multi-tenant Super Admin access across all workspaces.',$3,true)
     ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name, permissions = EXCLUDED.permissions`,
    [paRoleId, tenantId, ['*']],
  );
  const actualPaRole = await db.query<{ id: string }>(
    `SELECT id FROM roles WHERE tenant_id = $1 AND code = 'platform_admin' LIMIT 1`,
    [tenantId],
  );
  const resolvedPaRoleId = actualPaRole.rows[0]?.id ?? paRoleId;

  const platformEmail = 'shalv@coreenact.com';
  const existingUser = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 1`,
    [platformEmail],
  );
  let shalvId = existingUser.rows[0]?.id;
  if (!shalvId) {
    shalvId = sid('user', platformEmail);
    const defaultHash = await bcrypt.hash(process.env.DEMO_PASSWORD || 'Flo360@123', 10);
    await db.query(
      `INSERT INTO users (id, email, full_name, password_hash, avatar_initials, is_platform_admin, status)
       VALUES ($1,$2,'Shalv Sharma',$3,'SS',true,'active')
       ON CONFLICT (email) DO NOTHING`,
      [shalvId, platformEmail, defaultHash],
    );
    const fetched = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 1`,
      [platformEmail],
    );
    shalvId = fetched.rows[0]?.id ?? shalvId;
  } else {
    await db.query(
      `UPDATE users SET is_platform_admin = true, status = 'active' WHERE id = $1`,
      [shalvId],
    );
  }

  await db.query(
    `INSERT INTO tenant_users (id, tenant_id, user_id, role_id, title, department, status)
     VALUES ($1,$2,$3,$4,'Platform Super Admin','Executive Leadership','active')
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id, status = 'active'`,
    [sid('tu', `${tenantId}:${platformEmail}`), tenantId, shalvId, resolvedPaRoleId],
  );
  await db.query(
    `UPDATE subscriptions
        SET seats_used = (SELECT COUNT(*)::int FROM tenant_users WHERE tenant_id = $1 AND status <> 'disabled')
      WHERE tenant_id = $1`,
    [tenantId],
  ).catch(() => undefined);
}

async function ensureEdgetechProjectFlowModule(db: DbRunner, tenantId: string): Promise<void> {
  await db.query(
    `UPDATE tenants
        SET settings = jsonb_set(
          jsonb_set(COALESCE(settings, '{}'::jsonb), '{features,edgetech_suite}', 'true'::jsonb, true),
          '{features,project_flow}', 'true'::jsonb, true
        )
      WHERE id = $1`,
    [tenantId],
  ).catch(() => undefined);
  await db.query(
    `UPDATE subscriptions SET modules = ARRAY['project_flow']::text[] WHERE tenant_id = $1`,
    [tenantId],
  ).catch(() => undefined);
}

export async function ensureEdgetechTenantSeeded(db: DbRunner): Promise<void> {
  await applyEdgetechSchema(db);
  await applyProjectFlowLifecycleSchema(db);

  const existing = await db.query<{ id: string }>(
    'SELECT id FROM tenants WHERE code = $1 LIMIT 1',
    [EDGETECH_TENANT_CODE],
  );
  if (existing.rows[0]?.id) {
    const tid = existing.rows[0].id;
    await ensureEdgetechProjectFlowModule(db, tid);
    // Always ensure shalv@coreenact.com is linked as EDG's Platform Administrator
    await ensureEdgetechPlatformAdmin(db, tid);
    const adminCheck = await db.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
        WHERE tu.tenant_id = $1 AND lower(u.email) = 'admin@edgetech.in'`,
      [tid],
    );
    const prjCheck = await db.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM edg_projects WHERE tenant_id = $1`,
      [tid],
    );
    if ((adminCheck.rows[0]?.c ?? 0) > 0 && (prjCheck.rows[0]?.c ?? 0) > 0) {
      const userRows = await db.query<{ email: string; id: string }>(
        `SELECT u.email, u.id FROM tenant_users tu JOIN users u ON u.id = tu.user_id WHERE tu.tenant_id = $1`,
        [tid],
      );
      const uByEmail = new Map(userRows.rows.map((r) => [r.email.toLowerCase(), r.id]));
      const prjRows = await db.query<{ project_code: string; id: string }>(
        `SELECT project_code, id FROM edg_projects WHERE tenant_id = $1`,
        [tid],
      );
      const pByCode = new Map(prjRows.rows.map((r) => [r.project_code, r.id]));
      const qtRow = await db.query<{ id: string }>(
        `SELECT id FROM edg_quotations WHERE tenant_id = $1 ORDER BY created_at ASC LIMIT 1`,
        [tid],
      );
      if (pByCode.get('PRJ-000125') && qtRow.rows[0]?.id) {
        await seedEdgetechLifecycleExtras(db, tid, {
          userIds: {
            sales_north: uByEmail.get('sales.north@edgetech.in') ?? '',
            sales_west: uByEmail.get('sales.west@edgetech.in') ?? '',
            rsm_north: uByEmail.get('rsm.north@edgetech.in') ?? '',
            rsm_west: uByEmail.get('rsm.west@edgetech.in') ?? '',
          },
          prj125: pByCode.get('PRJ-000125')!,
          prj126: pByCode.get('PRJ-000126') ?? pByCode.get('PRJ-000125')!,
          prj127: pByCode.get('PRJ-000127') ?? pByCode.get('PRJ-000125')!,
          prj128: pByCode.get('PRJ-000128') ?? pByCode.get('PRJ-000125')!,
          qt125: qtRow.rows[0].id,
        });
      }
      await ensureEdgetechConsolidatedUpgrade(db, tid);
      return;
    }
  }

  console.log('[db] provisioning Edgetech Air Systems tenant (EDG) and scoped CRM intelligence suite...');

  const tenantId = existing.rows[0]?.id ?? sid('tenant', EDGETECH_TENANT_CODE);
  await db.query(
    `INSERT INTO tenants (
       id, code, name, legal_name, mode, plan, gstin, pan, state_code,
       address_line1, city, state, pincode, logo_initials, brand_color, status, settings
     ) VALUES ($1,$2,$3,$4,'saas','enterprise',$5,$6,'27',$7,'Pune','Maharashtra','411019','ET','#0284c7','active',$8::jsonb)
     ON CONFLICT (code) DO UPDATE SET
       settings = jsonb_set(COALESCE(tenants.settings, '{}'::jsonb), '{features,edgetech_suite}', 'true'::jsonb, true)`,
    [
      tenantId,
      EDGETECH_TENANT_CODE,
      'Edgetech Air Systems',
      'Edgetech Air Systems Pvt Ltd',
      '27AAECE4812M1Z4',
      'AAECE4812M',
      'Plot 42, Chakan Industrial Area, Phase II',
      JSON.stringify({
        fiscal_year_start: '04-01',
        invoice_prefix: 'EDGE',
        invoice_tagline: 'HVAC · Air Handling Units · Industrial Air Systems',
        enable_whatsapp: true,
        features: { edgetech_suite: true },
        migrations: { remove_predefined_users_roles_2026_12_15: true },
      }),
    ],
  );

  // Scoped roles for Edgetech Air Systems ONLY
  const roleDefs = [
    {
      code: 'platform_admin',
      name: 'Platform Administrator',
      description: 'Full platform and multi-tenant Super Admin access across all workspaces.',
      permissions: ['*'],
    },
    {
      code: 'tenant_admin',
      name: 'Workspace Admin',
      description: 'Complete Edgetech CRM configuration and tenant administration.',
      permissions: ['*'],
    },
    {
      code: 'national_sales_head',
      name: 'National Sales Head',
      description: 'All zones, cross-zone project allocation, ownership disputes, and consolidated dashboards.',
      permissions: ['dashboard:read', 'leads:*', 'accounts:*', 'contacts:*', 'opportunities:*', 'tasks:*', 'activities:*', 'products:read', 'quotations:*', 'orders:*', 'projects:*', 'contracts:*', 'tickets:read', 'approvals:*', 'reports:*', 'ai:*', 'users:read'],
    },
    {
      code: 'regional_sales_manager',
      name: 'Regional Sales Manager',
      description: 'Zone approvals, duplicate BOQ verification, team oversight, and quote review.',
      permissions: ['dashboard:read', 'leads:*', 'accounts:read', 'accounts:write', 'contacts:*', 'opportunities:*', 'tasks:*', 'activities:*', 'products:read', 'quotations:read', 'quotations:write', 'quotations:approve', 'orders:read', 'projects:*', 'approvals:*', 'reports:read', 'ai:read', 'ai:use', 'ai:approve'],
    },
    {
      code: 'sales_executive',
      name: 'Sales Executive',
      description: 'Assigned projects, enquiries, BOQ uploads, follow-ups, and controlled quotations.',
      permissions: ['dashboard:read', 'leads:read', 'leads:write', 'accounts:read', 'contacts:read', 'contacts:write', 'opportunities:read', 'opportunities:write', 'tasks:read', 'tasks:write', 'activities:read', 'activities:write', 'products:read', 'quotations:read', 'quotations:write', 'orders:read', 'projects:read', 'ai:read', 'ai:use'],
    },
    {
      code: 'engineering_head',
      name: 'Engineering Head',
      description: 'Technical evaluation, compliance sheets, deviations, and engineering approval.',
      permissions: ['dashboard:read', 'projects:read', 'products:read', 'approvals:read', 'approvals:approve', 'tasks:read', 'tasks:write', 'ai:read', 'ai:use'],
    },
    {
      code: 'costing_manager',
      name: 'Costing Manager',
      description: 'Cost estimation, standard cost master, margin guardrails, and costing approvals.',
      permissions: ['dashboard:read', 'projects:read', 'products:read', 'quotations:read', 'approvals:read', 'approvals:approve', 'reports:read', 'ai:read'],
    },
    {
      code: 'finance_head',
      name: 'Finance Head',
      description: 'Credit approval, commercial terms, invoicing, and payment visibility.',
      permissions: ['dashboard:read', 'projects:read', 'quotations:read', 'orders:read', 'invoices:*', 'payments:*', 'approvals:*', 'reports:read'],
    },
    {
      code: 'service_manager',
      name: 'Service Manager',
      description: 'Installation, commissioning, installed assets, warranty, service tickets, and AMC.',
      permissions: ['dashboard:read', 'projects:read', 'orders:read', 'contracts:*', 'tickets:*', 'tasks:read', 'tasks:write', 'reports:read'],
    },
  ];

  const roleIds: Record<string, string> = {};
  for (const r of roleDefs) {
    const rid = sid('role', `${EDGETECH_TENANT_CODE}:${r.code}`);
    await db.query(
      `INSERT INTO roles (id, tenant_id, code, name, description, permissions, is_system)
       VALUES ($1,$2,$3,$4,$5,$6,true)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name, permissions = EXCLUDED.permissions`,
      [rid, tenantId, r.code, r.name, r.description, r.permissions],
    );
    const actualRole = await db.query<{ id: string }>('SELECT id FROM roles WHERE tenant_id = $1 AND code = $2 LIMIT 1', [tenantId, r.code]);
    roleIds[r.code] = actualRole.rows[0]?.id ?? rid;
  }

  const passwordHash = await bcrypt.hash(EDGETECH_DEFAULT_PASSWORD, 10);
  const users = [
    { key: 'admin', email: 'admin@edgetech.in', name: 'Rajesh Kulkarni', role: 'tenant_admin', title: 'Managing Director', dept: 'Executive Leadership' },
    { key: 'nsh', email: 'nsh@edgetech.in', name: 'Vikramaditya Deshmukh', role: 'national_sales_head', title: 'National Sales Head', dept: 'National Sales' },
    { key: 'rsm_north', email: 'rsm.north@edgetech.in', name: 'Ankit Sharma', role: 'regional_sales_manager', title: 'Regional Sales Manager - North', dept: 'North Zone' },
    { key: 'rsm_west', email: 'rsm.west@edgetech.in', name: 'Snehal Joshi', role: 'regional_sales_manager', title: 'Regional Sales Manager - West', dept: 'West Zone' },
    { key: 'sales_north', email: 'sales.north@edgetech.in', name: 'Rohit Verma', role: 'sales_executive', title: 'Senior Sales Executive - North', dept: 'North Zone' },
    { key: 'sales_west', email: 'sales.west@edgetech.in', name: 'Priya Nair', role: 'sales_executive', title: 'Sales Executive - West', dept: 'West Zone' },
    { key: 'eng_head', email: 'eng.head@edgetech.in', name: 'Dr. Suresh Menon', role: 'engineering_head', title: 'Head of Engineering', dept: 'Engineering' },
    { key: 'costing', email: 'costing@edgetech.in', name: 'Kavita Rao', role: 'costing_manager', title: 'Costing & Estimation Manager', dept: 'Costing' },
    { key: 'finance', email: 'finance@edgetech.in', name: 'Arvind Mehta', role: 'finance_head', title: 'Finance Head', dept: 'Finance' },
    { key: 'service', email: 'service@edgetech.in', name: 'Mahesh Patil', role: 'service_manager', title: 'Service & Commissioning Head', dept: 'After-Sales' },
  ];

  const userIds: Record<string, string> = {};
  for (const u of users) {
    const uid = sid('user', u.email);
    await db.query(
      `INSERT INTO users (id, email, full_name, password_hash, avatar_initials, is_platform_admin, status)
       VALUES ($1,$2,$3,$4,$5,false,'active')
       ON CONFLICT (email) DO NOTHING`,
      [uid, u.email, u.name, passwordHash, u.name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase()],
    );
    const actualUser = await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 1', [u.email]);
    const finalUid = actualUser.rows[0]?.id ?? uid;
    userIds[u.key] = finalUid;

    await db.query(
      `INSERT INTO tenant_users (id, tenant_id, user_id, role_id, title, department, status)
       VALUES ($1,$2,$3,$4,$5,$6,'active')
       ON CONFLICT (tenant_id, user_id) DO NOTHING`,
      [sid('tu', `${tenantId}:${u.email}`), tenantId, finalUid, roleIds[u.role], u.title, u.dept],
    );
  }

  // Enterprise subscription for Edgetech — strictly scoped to dedicated "project_flow" module
  await db.query(
    `INSERT INTO subscriptions (id, tenant_id, plan, modules, seats, seats_used, mrr, status, renews_on)
     VALUES ($1,$2,'enterprise',ARRAY['project_flow']::text[],50,$3,145000,'active',$4)
     ON CONFLICT DO NOTHING`,
    [sid('sub', EDGETECH_TENANT_CODE), tenantId, users.length, daysAhead(320)],
  );
  await ensureEdgetechProjectFlowModule(db, tenantId);

  // Ensure shalv@coreenact.com is linked as Platform Administrator (Super Admin) on EDG
  await ensureEdgetechPlatformAdmin(db, tenantId);

  // Seed AI Configuration
  await db.query(
    `INSERT INTO edg_ai_config (tenant_id, algorithm_version, weights, thresholds, terminology_map, updated_by_name)
     VALUES ($1,'v2.4-weighted-semantic',$2::jsonb,$3::jsonb,$4::jsonb,'Rajesh Kulkarni')
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId, JSON.stringify(DEFAULT_BOQ_WEIGHTS), JSON.stringify(DEFAULT_BOQ_THRESHOLDS), JSON.stringify(DEFAULT_TERMINOLOGY_MAP)],
  );

  // Zones (Section 4 & 30)
  const zoneData = [
    { code: 'NORTH', name: 'North Zone', mgr: userIds.rsm_north, mgrName: 'Ankit Sharma', states: ['Delhi', 'Haryana', 'Punjab', 'Uttar Pradesh', 'Rajasthan', 'Uttarakhand'], branch: 'Gurugram', products: ['Air Handling Units', 'Ventilation systems', 'Air filtration systems'], target: 65000000, achieved: 53300000 },
    { code: 'WEST', name: 'West Zone', mgr: userIds.rsm_west, mgrName: 'Snehal Joshi', states: ['Maharashtra', 'Gujarat', 'Goa'], branch: 'Pune HQ', products: ['Air Handling Units', 'Industrial air systems', 'Blowers', 'Exhaust systems'], target: 75000000, achieved: 55500000 },
    { code: 'SOUTH', name: 'South Zone', mgr: null, mgrName: 'Karthik Iyer', states: ['Karnataka', 'Tamil Nadu', 'Telangana', 'Kerala', 'Andhra Pradesh'], branch: 'Bengaluru', products: ['Air Handling Units', 'Air filtration systems', 'Dampers'], target: 50000000, achieved: 32500000 },
    { code: 'EAST', name: 'East Zone', mgr: null, mgrName: 'Subhash Chatterjee', states: ['West Bengal', 'Odisha', 'Jharkhand', 'Bihar', 'Assam'], branch: 'Kolkata', products: ['Fans', 'Blowers', 'Exhaust systems'], target: 35000000, achieved: 20300000 },
    { code: 'CENTRAL', name: 'Central Zone', mgr: null, mgrName: 'Manoj Tiwari', states: ['Madhya Pradesh', 'Chhattisgarh'], branch: 'Indore', products: ['Ventilation systems', 'Spare parts', 'Installation services'], target: 25000000, achieved: 11500000 },
  ];
  const zoneIds: Record<string, string> = {};
  for (const z of zoneData) {
    const zid = sid('zone', z.code);
    zoneIds[z.code] = zid;
    await db.query(
      `INSERT INTO edg_zones (id, tenant_id, code, name, regional_manager_id, regional_manager_name, states_covered, branch_office, product_responsibility, annual_target, achieved_value)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (tenant_id, code) DO NOTHING`,
      [zid, tenantId, z.code, z.name, z.mgr, z.mgrName, z.states, z.branch, z.products, z.target, z.achieved],
    );
  }

  // Territories
  const territories = [
    ['NORTH', 'Haryana', 'Gurugram', 'Gurugram', 'IMT Manesar', userIds.sales_north, 'Rohit Verma'],
    ['NORTH', 'Uttar Pradesh', 'Noida', 'Gautam Buddha Nagar', 'Sector 63 Industrial Area', userIds.sales_north, 'Rohit Verma'],
    ['WEST', 'Maharashtra', 'Pune', 'Pune', 'Chakan MIDC Phase II', userIds.sales_west, 'Priya Nair'],
    ['WEST', 'Gujarat', 'Ahmedabad', 'Ahmedabad', 'Sanand GIDC', userIds.sales_west, 'Priya Nair'],
    ['SOUTH', 'Karnataka', 'Bengaluru', 'Bengaluru Urban', 'Peenya Industrial Area', null, 'Karthik Iyer'],
    ['EAST', 'West Bengal', 'Kolkata', 'Howrah', 'Sankrail Industrial Park', null, 'Subhash Chatterjee'],
    ['CENTRAL', 'Madhya Pradesh', 'Indore', 'Indore', 'Pithampur SEZ', null, 'Manoj Tiwari'],
  ] as const;
  for (const t of territories) {
    await db.query(
      `INSERT INTO edg_territories (id, tenant_id, zone_id, state, city, district, industrial_area, assigned_user_id, assigned_user_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
      [sid('terr', `${t[0]}:${t[2]}`), tenantId, zoneIds[t[0]], t[1], t[2], t[3], t[4], t[5], t[6]],
    );
  }

  // Intermediaries (Dealer A, Consultant B, Contractor C, EPC Company D)
  const intermediaries = [
    ['INT-0001', 'Apex HVAC Dealers Pvt Ltd (Dealer A)', 'dealer', '27AABCA1122K1Z5', 'HVAC Distribution', 'Pune', 'Maharashtra', 'WEST', 'Ramesh Gupta', 'ramesh@apexhvac.in', '+91 98230 11220', userIds.sales_west, 'Priya Nair'],
    ['INT-0002', 'Mehta MEP Consultants (Consultant B)', 'consultant', '07AABCM3344L1Z2', 'MEP Engineering', 'New Delhi', 'Delhi', 'NORTH', 'Alok Mehta', 'alok@mehtamep.in', '+91 98110 44551', userIds.sales_north, 'Rohit Verma'],
    ['INT-0003', 'Prime Air Contractors LLP (Contractor C)', 'contractor', '27AABCP5566M1Z8', 'Industrial Contracting', 'Mumbai', 'Maharashtra', 'WEST', 'Sunil More', 'sunil@primeair.in', '+91 98200 77882', userIds.sales_west, 'Priya Nair'],
    ['INT-0004', 'Vanguard EPC Solutions (EPC Company D)', 'epc', '29AABCV7788N1Z4', 'Turnkey EPC', 'Bengaluru', 'Karnataka', 'SOUTH', 'Deepak Rao', 'deepak@vanguardepc.in', '+91 99001 66773', userIds.nsh, 'Vikramaditya Deshmukh'],
    ['INT-0005', 'ABC Manufacturing Plant', 'end_customer', '27AAECA9988P1Z1', 'Automotive Manufacturing', 'Pune', 'Maharashtra', 'WEST', 'Sanjay Kapoor', 's.kapoor@abcmfg.in', '+91 98500 22334', userIds.sales_north, 'Rohit Verma'],
    ['INT-0006', 'Zenith Pharma Labs', 'end_customer', '36AABCZ1234R1Z9', 'Pharmaceuticals', 'Hyderabad', 'Telangana', 'SOUTH', 'Dr. Anita Reddy', 'anita@zenithpharma.in', '+91 98480 99881', null, 'Karthik Iyer'],
  ] as const;
  const intIds: Record<string, string> = {};
  for (const x of intermediaries) {
    const id = sid('int', x[0]);
    intIds[x[0]] = id;
    await db.query(
      `INSERT INTO edg_intermediaries (id, tenant_id, code, name, category, gstin, industry, city, state, zone_code, contact_person, email, mobile, owner_user_id, owner_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (tenant_id, code) DO NOTHING`,
      [id, tenantId, x[0], x[1], x[2], x[3], x[4], x[5], x[6], x[7], x[8], x[9], x[10], x[11], x[12]],
    );
  }

  // Centralized Projects (PRJ-000125 matches the scope doc!)
  const prj125 = sid('prj', 'PRJ-000125');
  const prj126 = sid('prj', 'PRJ-000126');
  const prj127 = sid('prj', 'PRJ-000127');
  const prj128 = sid('prj', 'PRJ-000128');

  const projectsSeed = [
    [prj125, 'PRJ-000125', 'ABC Manufacturing Plant', 'ABC Manufacturing Plant', 'disclosed', 'Pune', 'Automotive', 'Expansion', 'Phase II', 5000000, userIds.sales_north, 'Rohit Verma', 'NORTH', 'quotation_submitted', true, true, true, 'Primary flagship project with multiple intermediaries across North & West zones.'],
    [prj126, 'PRJ-000126', 'Zenith Cleanroom HVAC', 'Zenith Pharma Labs', 'disclosed', 'Hyderabad', 'Pharmaceuticals', 'Greenfield', 'Phase I', 8400000, userIds.rsm_west, 'Snehal Joshi', 'SOUTH', 'technical_evaluation', true, true, false, 'GMP cleanroom double-skin AHU package requiring HEPA filtration.'],
    [prj127, 'PRJ-000127', 'Confidential Industrial Exhaust', null, 'not_disclosed', 'Ahmedabad', 'Chemicals', 'Retrofit', 'Phase I', 3200000, userIds.sales_west, 'Priya Nair', 'WEST', 'pending_verification', false, false, false, 'Submitted via Contractor C; awaiting end-customer disclosure and duplicate review.'],
    [prj128, 'PRJ-000128', 'Bharat Steel Ventilation', 'Bharat Steel Corp', 'disclosed', 'Jamshedpur', 'Steel & Metals', 'Brownfield', 'Phase III', 11200000, userIds.nsh, 'Vikramaditya Deshmukh', 'EAST', 'order_won', true, true, true, 'Confirmed ERP sales order in production and dispatch queue.'],
  ] as const;

  for (const p of projectsSeed) {
    await db.query(
      `INSERT INTO edg_projects (id, tenant_id, project_code, project_name, end_customer_name, disclosure_status, location, industry, project_type, project_phase, estimated_value, primary_owner_id, primary_owner_name, zone_code, status, duplicate_verified, technical_approved, costing_approved, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT (tenant_id, project_code) DO NOTHING`,
      [p[0], tenantId, p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[10], p[11], p[12], p[13], p[14], p[15], p[16], p[17]],
    );
  }

  // Project aliases for PRJ-000125 (Section 13)
  for (const alias of ['ABC Automotive Plant', 'Project Alpha', 'Pune Expansion', 'Industrial Plant Phase II', 'Confidential Project']) {
    await db.query(
      `INSERT INTO edg_project_aliases (id, tenant_id, project_id, alias_name, added_by_name)
       VALUES ($1,$2,$3,$4,'Vikramaditya Deshmukh') ON CONFLICT DO NOTHING`,
      [sid('alias', `125:${alias}`), tenantId, prj125, alias],
    );
  }

  // Multi-intermediary mapping for PRJ-000125 (Section 5)
  for (const [ikey, name, role] of [
    ['INT-0001', 'Apex HVAC Dealers Pvt Ltd (Dealer A)', 'dealer'],
    ['INT-0002', 'Mehta MEP Consultants (Consultant B)', 'consultant'],
    ['INT-0003', 'Prime Air Contractors LLP (Contractor C)', 'contractor'],
    ['INT-0004', 'Vanguard EPC Solutions (EPC Company D)', 'epc'],
  ] as const) {
    await db.query(
      `INSERT INTO edg_project_intermediaries (id, tenant_id, project_id, intermediary_id, intermediary_name, role_type, linked_by_name)
       VALUES ($1,$2,$3,$4,$5,$6,'Ankit Sharma') ON CONFLICT DO NOTHING`,
      [sid('pint', `125:${ikey}`), tenantId, prj125, intIds[ikey], name, role],
    );
  }

  // Supporting team (Section 14.1)
  for (const [uKey, uName, zone, roleLabel, pct] of [
    ['sales_west', 'Priya Nair', 'WEST', 'Supporting Sales', 20],
    ['rsm_north', 'Ankit Sharma', 'NORTH', 'Regional Lead', 20],
  ] as const) {
    await db.query(
      `INSERT INTO edg_project_team (id, tenant_id, project_id, user_id, user_name, zone_code, role_label, credit_pct)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [sid('ptm', `125:${uKey}`), tenantId, prj125, userIds[uKey], uName, zone, roleLabel, pct],
    );
  }

  // Assignment history
  await db.query(
    `INSERT INTO edg_project_assignments (id, tenant_id, project_id, to_owner_id, to_owner_name, to_zone_code, action, reason, decided_by_name)
     VALUES ($1,$2,$3,$4,'Rohit Verma','NORTH','initial_allocation','Consultant B HQ in North Zone established primary ownership.','Vikramaditya Deshmukh')
     ON CONFLICT DO NOTHING`,
    [sid('pasgn', '125:1'), tenantId, prj125, userIds.sales_north],
  );

  // Enquiries
  const enq1 = sid('enq', 'ENQ-2026-0001');
  const enq2 = sid('enq', 'ENQ-2026-0002');
  const enq3 = sid('enq', 'ENQ-2026-0003');
  const enq4 = sid('enq', 'ENQ-2026-0004');
  for (const e of [
    [enq1, 'ENQ-2026-0001', 'consultant', userIds.sales_north, 'Rohit Verma', 'NORTH', 'Mehta MEP Consultants', intIds['INT-0002'], 'Alok Mehta', 'ABC Manufacturing Plant', 'ABC Manufacturing Plant', 'disclosed', 'Pune', 'Air Handling Units', 5000000, daysAhead(25), daysAhead(2), '4 Double Skin AHUs, 5000 CFM, 75 mm WC, 15 HP motor with epoxy coil.', prj125, 'verified_new', 'quotation_submitted', 60],
    [enq2, 'ENQ-2026-0002', 'dealer', userIds.sales_west, 'Priya Nair', 'WEST', 'Apex HVAC Dealers Pvt Ltd', intIds['INT-0001'], 'Ramesh Gupta', 'Industrial Project Requirement', null, 'not_disclosed', 'Pune', 'Air Handling Units', 5250000, daysAhead(30), daysAhead(1), 'Urgent tender RFQ for 4-5 Air Handling Units, 5000 CFM, 75 mm WC ESP, 15 HP.', prj125, 'pending_verification', 'qualified', 20],
    [enq3, 'ENQ-2026-0003', 'direct_calling', userIds.rsm_west, 'Snehal Joshi', 'SOUTH', 'Zenith Pharma Labs', intIds['INT-0006'], 'Dr. Anita Reddy', 'Zenith Cleanroom HVAC', 'Zenith Pharma Labs', 'disclosed', 'Hyderabad', 'Air filtration systems', 8400000, daysAhead(45), daysAhead(3), 'Cleanroom AHU + HEPA H14 filtration bank for API expansion wing.', prj126, 'verified_new', 'technical_evaluation', 35],
    [enq4, 'ENQ-2026-0004', 'tender', userIds.nsh, 'Vikramaditya Deshmukh', 'EAST', 'Bharat Steel Corp', null, 'V.K. Sinha', 'Bharat Steel Ventilation', 'Bharat Steel Corp', 'disclosed', 'Jamshedpur', 'Industrial air systems', 11200000, daysAhead(5), daysAhead(4), 'High-static centrifugal blowers and roof exhaust system for blast furnace hall.', prj128, 'verified_new', 'order_won', 100],
  ] as const) {
    await db.query(
      `INSERT INTO edg_enquiries (id, tenant_id, enquiry_no, source, sales_owner_id, sales_owner_name, zone_code, enquiring_company, intermediary_id, contact_person, project_name, end_customer_name, disclosure_status, project_location, product_category, estimated_value, expected_closure, next_follow_up, requirement_summary, linked_project_id, verification_status, pipeline_stage, probability)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
       ON CONFLICT (tenant_id, enquiry_no) DO NOTHING`,
      [e[0], tenantId, e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8], e[9], e[10], e[11], e[12], e[13], e[14], e[15], e[16], e[17], e[18], e[19], e[20], e[21]],
    );
  }

  // BOQ Library including revisions R00->R03 and the iconic BOQ-000125 vs BOQ-000189 cross-zone 94% match!
  const boq125 = sid('boq', 'BOQ-000125');
  const boq125r1 = sid('boq', 'BOQ-000125-R01');
  const boq125r2 = sid('boq', 'BOQ-000125-R02');
  const boq125r3 = sid('boq', 'BOQ-000125-R03');
  const boq189 = sid('boq', 'BOQ-000189');
  const boq190 = sid('boq', 'BOQ-000190');

  const items125: ParsedBoqItem[] = [
    { equipment_type: 'AHU', normalized_type: 'Air Handling Unit', equipment_tag: 'AHU-01', description: 'Double Skin Air Handling Unit 5000 CFM with chilled water coil', quantity: 4, capacity: '5,000 CFM', airflow_cfm: 5000, static_pressure_mmwc: 75, motor_rating_hp: 15, moc: 'GI', efficiency: '85%', noise_level: '62 dB', accessories: 'Epoxy coating, VFD ready' },
    { equipment_type: 'Damper', normalized_type: 'Fire/Volume Control Damper', equipment_tag: 'FCD-01', description: 'Motorized Fire Cum Volume Control Damper', quantity: 8, capacity: '5,000 CFM', airflow_cfm: 5000, static_pressure_mmwc: 25, motor_rating_hp: 0.5, moc: 'GI' },
  ];
  const items189: ParsedBoqItem[] = [
    { equipment_type: 'Air Handling Unit', normalized_type: 'Air Handling Unit', equipment_tag: 'AHU-01', description: 'Air Handling Unit 5000 CFM ESP 75 mmWC 15 HP Industrial duty', quantity: 5, capacity: '5,000 CFM', airflow_cfm: 5000, static_pressure_mmwc: 75, motor_rating_hp: 15, moc: 'GI', efficiency: '85%', noise_level: '62 dB' },
    { equipment_type: 'Fire Damper', normalized_type: 'Fire/Volume Control Damper', equipment_tag: 'FCD-01', description: 'Motorized damper assembly', quantity: 8, capacity: '5,000 CFM', airflow_cfm: 5000, static_pressure_mmwc: 25, motor_rating_hp: 0.5, moc: 'GI' },
  ];
  const items190: ParsedBoqItem[] = [
    { equipment_type: 'Centrifugal Blower', normalized_type: 'Centrifugal Blower', equipment_tag: 'BLW-04', description: 'High-pressure centrifugal blower for pharma exhaust', quantity: 3, capacity: '12,000 CFM', airflow_cfm: 12000, static_pressure_mmwc: 180, motor_rating_hp: 30, moc: 'SS 304' },
  ];

  const fp125 = generateBoqFingerprints('ABC_Plant_BOQ.xlsx', items125);
  const fp189 = generateBoqFingerprints('Industrial_Project_Requirement.pdf', items189);
  const fp190 = generateBoqFingerprints('Zenith_Cleanroom_BOQ.xlsx', items190);

  const boqSeeds = [
    [boq125, null, 'BOQ-000125', 'R00', false, enq1, prj125, 'ABC_Plant_BOQ.xlsx', 'xlsx', userIds.sales_north, 'Rohit Verma', 'NORTH', 'verified_new', fp125, 'ABC Manufacturing Plant', 'ABC Manufacturing Plant', 'Mehta MEP Consultants', null, 'Pune', 'DWG-HVAC-125', 'TND-2026-042', 'RFQ-8841', 45],
    [boq125r1, boq125, 'BOQ-000125-R01', 'R01', false, enq1, prj125, 'ABC_Plant_BOQ_R01.xlsx', 'xlsx', userIds.sales_north, 'Rohit Verma', 'NORTH', 'extraction_completed', fp125, 'ABC Manufacturing Plant', 'ABC Manufacturing Plant', 'Mehta MEP Consultants', null, 'Pune', 'DWG-HVAC-125', 'TND-2026-042', 'RFQ-8841', 48],
    [boq125r2, boq125, 'BOQ-000125-R02', 'R02', false, enq1, prj125, 'ABC_Plant_BOQ_R02.xlsx', 'xlsx', userIds.sales_north, 'Rohit Verma', 'NORTH', 'extraction_completed', fp125, 'ABC Manufacturing Plant', 'ABC Manufacturing Plant', 'Mehta MEP Consultants', null, 'Pune', 'DWG-HVAC-125', 'TND-2026-042', 'RFQ-8841', 52],
    [boq125r3, boq125, 'BOQ-000125-R03', 'R03', true, enq1, prj125, 'ABC_Plant_BOQ_R03_Final.xlsx', 'xlsx', userIds.sales_north, 'Rohit Verma', 'NORTH', 'verified_new', fp125, 'ABC Manufacturing Plant', 'ABC Manufacturing Plant', 'Mehta MEP Consultants', null, 'Pune', 'DWG-HVAC-125', 'TND-2026-042', 'RFQ-8841', 50],
    [boq189, null, 'BOQ-000189', 'R00', true, enq2, prj125, 'Industrial_Project_Requirement.pdf', 'pdf', userIds.sales_west, 'Priya Nair', 'WEST', 'potential_duplicate', fp189, 'Industrial Project Requirement', null, null, 'Apex HVAC Dealers Pvt Ltd', 'Pune', 'DWG-HVAC-125', 'TND-2026-042', 'RFQ-8841-W', 1],
    [boq190, null, 'BOQ-000190', 'R00', true, enq3, prj126, 'Zenith_Cleanroom_BOQ.xlsx', 'xlsx', userIds.rsm_west, 'Snehal Joshi', 'SOUTH', 'extraction_completed', fp190, 'Zenith Cleanroom HVAC', 'Zenith Pharma Labs', null, null, 'Hyderabad', 'DWG-ZP-901', 'TND-ZP-11', 'RFQ-9902', 1],
  ] as const;

  for (const b of boqSeeds) {
    await db.query(
      `INSERT INTO edg_boq_documents (
         id, tenant_id, parent_boq_id, boq_code, revision, is_latest, enquiry_id, project_id,
         file_name, file_format, uploaded_by_id, uploaded_by_name, zone_code, processing_status,
         file_fingerprint, content_fingerprint, technical_fingerprint,
         project_name, end_customer, consultant_name, contractor_name, project_location,
         drawing_number, tender_number, rfq_number, document_date, raw_text_excerpt
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
       ON CONFLICT (tenant_id, boq_code) DO NOTHING`,
      [
        b[0], tenantId, b[1], b[2], b[3], b[4], b[5], b[6],
        b[7], b[8], b[9], b[10], b[11], b[12],
        b[13].fileFingerprint, b[13].contentFingerprint, b[13].technicalFingerprint,
        b[14], b[15], b[16], b[17], b[18], b[19], b[20], b[21], daysAgo(b[22]),
        `${b[2]} · ${b[7]} · ${b[18]} · Drawing ${b[19]}`,
      ],
    );
  }

  for (const [bid, list] of [[boq125, items125], [boq125r3, items125], [boq189, items189], [boq190, items190]] as const) {
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      await db.query(
        `INSERT INTO edg_boq_line_items (
           id, tenant_id, boq_id, line_no, equipment_type, normalized_type, equipment_tag, description,
           quantity, capacity, airflow_cfm, static_pressure_mmwc, motor_rating_hp, moc, efficiency, noise_level, accessories
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT DO NOTHING`,
        [sid('bli', `${bid}:${i}`), tenantId, bid, i + 1, it.equipment_type, it.normalized_type, it.equipment_tag ?? null, it.description, it.quantity, it.capacity ?? null, it.airflow_cfm ?? null, it.static_pressure_mmwc ?? null, it.motor_rating_hp ?? null, it.moc ?? null, it.efficiency ?? null, it.noise_level ?? null, it.accessories ?? null],
      );
    }
  }

  // Flagship 94% Cross-Zone Duplicate Match Alert (Sections 11 & 12)
  await db.query(
    `INSERT INTO edg_duplicate_matches (
       id, tenant_id, source_boq_id, matched_boq_id, matched_project_id,
       similarity_score, severity, evidence_strength, parameter_scores,
       matching_evidence, conflicting_evidence, missing_evidence, diff_rows, ai_explanation, status
     ) VALUES (
       $1,$2,$3,$4,$5,94,'very_high','strong',$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,'pending'
     ) ON CONFLICT DO NOTHING`,
    [
      sid('dup', '189:125'),
      tenantId,
      boq189,
      boq125,
      prj125,
      JSON.stringify({
        drawing_ref: { weight: 15, score: 100, status: 'match' },
        equipment_specs: { weight: 15, score: 100, status: 'match' },
        airflow_capacity: { weight: 10, score: 100, status: 'match' },
        static_pressure: { weight: 8, score: 100, status: 'match' },
        motor_rating: { weight: 7, score: 100, status: 'match' },
        equipment_qty: { weight: 8, score: 80, status: 'partial' },
        equipment_tags: { weight: 10, score: 100, status: 'match' },
        line_item_similarity: { weight: 10, score: 92, status: 'match' },
        project_location: { weight: 7, score: 100, status: 'match' },
        tender_rfq_ref: { weight: 5, score: 90, status: 'match' },
        customer_project_alias: { weight: 5, score: null, status: 'missing' },
      }),
      JSON.stringify([
        'Equipment type matches (Air Handling Unit)',
        'Airflow capacity matches (5,000 CFM)',
        'Static pressure matches (75 mm WC)',
        'Motor rating matches (15 HP)',
        'Equipment tag numbers match (AHU-01, FCD-01)',
        'Drawing reference matches (DWG-HVAC-125)',
        'Project location matches (Pune)',
      ]),
      JSON.stringify(['Equipment quantity changed: Existing 4 vs New 5 AHUs']),
      JSON.stringify(['End customer not disclosed in newly uploaded BOQ-000189']),
      JSON.stringify([
        { parameter: 'Equipment', existingValue: 'AHU', newValue: 'AHU', status: 'match' },
        { parameter: 'Capacity', existingValue: '5,000 CFM', newValue: '5,000 CFM', status: 'match' },
        { parameter: 'Pressure', existingValue: '75 mm WC', newValue: '75 mm WC', status: 'match' },
        { parameter: 'Motor', existingValue: '15 HP', newValue: '15 HP', status: 'match' },
        { parameter: 'Quantity', existingValue: '4', newValue: '5', status: 'changed' },
        { parameter: 'Tag', existingValue: 'AHU-01', newValue: 'AHU-01', status: 'match' },
        { parameter: 'Location', existingValue: 'Pune', newValue: 'Pune', status: 'match' },
      ]),
      'Cross-zone match detected between West Zone BOQ-000189 (Dealer A) and North Zone BOQ-000125 (PRJ-000125). 6 matching parameters, 1 changed parameter (quantity 4 → 5), end customer undisclosed. Hold independent quotation for manager verification.',
    ],
  );

  // Technical evaluation (Section 18)
  await db.query(
    `INSERT INTO edg_technical_evaluations (id, tenant_id, eval_code, project_id, boq_id, assigned_engineer_name, drawing_ref, compliance_matrix, deviations, estimated_delivery_weeks, status, approved_by_name, remarks)
     VALUES ($1,$2,'TE-000125',$3,$4,'Dr. Suresh Menon','DWG-HVAC-125',$5::jsonb,'Special epoxy coating requested on cooling coil fins — lead time +1 week.',9,'approved','Dr. Suresh Menon','Feasible for Chakan Line 2 production.')
     ON CONFLICT (tenant_id, eval_code) DO NOTHING`,
    [
      sid('te', '125'), tenantId, prj125, boq125r3,
      JSON.stringify([
        { requirement: 'Airflow', customer_spec: '5,000 CFM', proposed_spec: '5,000 CFM', status: 'Compliant' },
        { requirement: 'Motor rating', customer_spec: '15 HP', proposed_spec: '15 HP', status: 'Compliant' },
        { requirement: 'Material', customer_spec: 'GI', proposed_spec: 'GI', status: 'Compliant' },
        { requirement: 'Pressure', customer_spec: '75 mm WC', proposed_spec: '75 mm WC', status: 'Compliant' },
        { requirement: 'Special coating', customer_spec: 'Epoxy', proposed_spec: 'Epoxy (optional)', status: 'Review required' },
      ]),
    ],
  );

  // Costing (Section 19 exact numbers: ₹8,00,000 cost, 20% margin -> ₹10,00,000 selling price per unit lot)
  const cos125 = sid('cos', 'COS-000125');
  await db.query(
    `INSERT INTO edg_costings (
       id, tenant_id, costing_code, project_id, boq_id, version_no,
       raw_material, bought_out, motor_cost, electrical_cost, labour_cost, overhead_cost,
       freight_cost, installation_cost, total_cost, target_margin_pct, min_margin_pct,
       discount_pct, gst_pct, recommended_price, net_selling_price, effective_margin_pct, grand_total,
       status, approved_by_name, remarks
     ) VALUES ($1,$2,'COS-000125',$3,$4,1,450000,180000,0,0,75000,50000,25000,20000,800000,20,15,0,18,1000000,1000000,20,1180000,'approved','Kavita Rao','Standard batch costing per Chakan sheet.')
     ON CONFLICT (tenant_id, costing_code) DO NOTHING`,
    [cos125, tenantId, prj125, boq125r3],
  );

  // Quotation (Section 20 exact numbering format!)
  const qt125 = sid('qt', 'EDGE/NORTH/2026-27/QTN/000125/R01');
  await db.query(
    `INSERT INTO edg_quotations (
       id, tenant_id, quote_number, revision, quote_type, project_id, boq_id, costing_id,
       customer_name, intermediary_type, zone_code, owner_id, owner_name,
       subtotal, discount_pct, gst_pct, freight_charges, installation_charges, grand_total, gross_margin_pct,
       status, approval_remarks
     ) VALUES ($1,$2,'EDGE/NORTH/2026-27/QTN/000125/R01','R01','commercial',$3,$4,$5,'ABC Manufacturing Plant','consultant','NORTH',$6,'Rohit Verma',4000000,0,18,85000,150000,4955000,20,'submitted','Approved after duplicate verification & costing sign-off.')
     ON CONFLICT (tenant_id, quote_number) DO NOTHING`,
    [qt125, tenantId, prj125, boq125r3, cos125, userIds.sales_north],
  );

  // Sales Order + ERP Sync Logs (including one failed sync for manual retry testing)
  const so128 = sid('so', 'SO-EDGE-000128');
  await db.query(
    `INSERT INTO edg_sales_orders (
       id, tenant_id, so_number, project_id, customer_name, customer_po_no, customer_po_date, zone_code,
       order_value, gst_value, advance_paid, outstanding_amount, po_verified, erp_sync_status, erp_ref,
       material_status, procurement_status, production_status, quality_status, dispatch_status,
       invoice_no, invoice_value, payment_status, installation_status, expected_completion
     ) VALUES ($1,$2,'SO-EDGE-000128',$3,'Bharat Steel Corp','BSC/PO/2026/8891',$4,'EAST',11200000,2016000,3360000,9856000,true,'synced','ERP-ORD-99421','Available','Completed','In Assembly','Pending','Scheduled','EDGE/2026-27/INV/0128',3360000,'Advance Received','Scheduled',$5)
     ON CONFLICT (tenant_id, so_number) DO NOTHING`,
    [so128, tenantId, prj128, daysAgo(18), daysAhead(28)],
  );
  await db.query(
    `INSERT INTO edg_erp_sync_logs (id, tenant_id, sales_order_id, transaction_ref, entity_type, status, retry_count, error_message)
     VALUES
       ($1,$2,$3,'TXN-EDGE-99421','sales_order','synced',0,null),
       ($4,$2,$3,'TXN-EDGE-99422','inventory_reserve','failed',2,'ERP timeout while reserving 30 HP motor stock (retry available).')
     ON CONFLICT DO NOTHING`,
    [sid('erp', '1'), tenantId, so128, sid('erp', '2')],
  );

  // Installation, Installed Asset, Service Ticket, AMC
  await db.query(
    `INSERT INTO edg_installations (id, tenant_id, project_id, so_number, customer_site, equipment_summary, serial_no, installation_team, planned_date, site_ready, stage, pending_issues)
     VALUES ($1,$2,$3,'SO-EDGE-000128','Jamshedpur Plant Bay 4','3x High-Static Centrifugal Blowers','ET-BLW-2026-041','Team East-2',$4,true,'installation','Foundation bolt alignment sign-off pending')
     ON CONFLICT DO NOTHING`,
    [sid('inst', '1'), tenantId, prj128, daysAhead(12)],
  );
  await db.query(
    `INSERT INTO edg_installed_assets (id, tenant_id, project_id, customer_name, equipment_category, model, serial_no, commissioning_date, warranty_start, warranty_end, amc_status, service_count)
     VALUES ($1,$2,$3,'Bharat Steel Corp','Air Handling Units','ET-AHU-5000DS','ET-AHU-2025-118',$4,$4,$5,'due_renewal',2)
     ON CONFLICT (tenant_id, serial_no) DO NOTHING`,
    [sid('asset', '1'), tenantId, prj128, daysAgo(340), daysAhead(25)],
  );
  await db.query(
    `INSERT INTO edg_service_tickets (id, tenant_id, ticket_no, customer_name, asset_serial, subject, priority, assigned_engineer, is_warranty, is_billable, spare_parts, status, scheduled_date)
     VALUES ($1,$2,'SRV-EDGE-0041','Bharat Steel Corp','ET-AHU-2025-118','Belt tension vibration noise on AHU-02','high','Mahesh Patil',true,false,'V-Belt B-68','scheduled',$3)
     ON CONFLICT (tenant_id, ticket_no) DO NOTHING`,
    [sid('srv', '1'), tenantId, daysAhead(1)],
  );
  await db.query(
    `INSERT INTO edg_amc_contracts (id, tenant_id, amc_no, customer_name, equipment_coverage, contract_value, start_date, end_date, pm_frequency, status)
     VALUES ($1,$2,'AMC-EDGE-2026-09','Bharat Steel Corp','4x AHUs + 2x Exhaust Fans',480000,$3,$4,'Quarterly','renewal_due')
     ON CONFLICT (tenant_id, amc_no) DO NOTHING`,
    [sid('amc', '1'), tenantId, daysAgo(330), daysAhead(35)],
  );

  // Sales Contribution Allocation (Section 28 exact 60/20/20 example on ₹50,00,000!)
  for (const [k, uName, zone, role, pct] of [
    ['1', 'Rohit Verma', 'NORTH', 'primary_owner', 60],
    ['2', 'Ankit Sharma', 'NORTH', 'lead_generation', 20],
    ['3', 'Priya Nair', 'WEST', 'supporting_zone', 20],
  ] as const) {
    await db.query(
      `INSERT INTO edg_sales_contributions (id, tenant_id, project_id, order_value, user_name, zone_code, contribution_role, credit_pct, credit_value, approval_status)
       VALUES ($1,$2,$3,5000000,$4,$5,$6,$7,$8,'approved') ON CONFLICT DO NOTHING`,
      [sid('contrib', k), tenantId, prj125, uName, zone, role, pct, 5000000 * (pct / 100)],
    );
  }

  // Approvals Queue (Section 22)
  for (const [k, type, eType, ref, role, by, summary] of [
    ['1', 'duplicate_confirmation', 'duplicate_match', 'BOQ-000189 ↔ BOQ-000125', 'Sales Manager', 'Priya Nair', 'Verify 94% cross-zone BOQ similarity between West Zone (Dealer A) and North Zone (PRJ-000125).'],
    ['2', 'technical_deviation', 'technical_eval', 'TE-000125', 'Engineering Head', 'Rohit Verma', 'Approve epoxy coating deviation for cooling coil fins (+1 week lead time).'],
    ['3', 'separate_contractor_quote', 'ownership_request', 'PRJ-000125', 'National Sales Head', 'Priya Nair', 'Request separate owner-controlled quotation approval for Dealer B on Pune Expansion.'],
  ] as const) {
    await db.query(
      `INSERT INTO edg_approvals (id, tenant_id, approval_type, entity_type, entity_ref, required_role, requested_by_name, summary, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending') ON CONFLICT DO NOTHING`,
      [sid('eapp', k), tenantId, type, eType, ref, role, by, summary],
    );
  }

  // Ownership request sample
  await db.query(
    `INSERT INTO edg_ownership_requests (id, tenant_id, project_id, request_type, requested_by_id, requested_by_name, requested_zone, target_owner_name, reason, status)
     VALUES ($1,$2,$3,'separate_quotation',$4,'Priya Nair','WEST','Rohit Verma','Dealer B requested budgetary quote for same Pune Expansion tender. Holding until NSH approves.','pending')
     ON CONFLICT DO NOTHING`,
    [sid('owr', '1'), tenantId, prj125, userIds.sales_west],
  );

  // Activities
  for (const [k, pid, cust, owner, type, ago, disc, out, next, ahead] of [
    ['1', prj125, 'ABC Manufacturing Plant', 'Rohit Verma', 'Technical discussion', 2, 'Reviewed epoxy coil spec and airflow balance sheet with Consultant B.', 'Aligned', 'Submit final R01 commercial revision', 1],
    ['2', prj125, 'Apex HVAC Dealers Pvt Ltd', 'Priya Nair', 'Telephone call', 1, 'Dealer A asked for urgent budgetary quote without disclosing end customer.', 'Held pending duplicate check', 'Await RSM verification', 1],
    ['3', prj126, 'Zenith Pharma Labs', 'Snehal Joshi', 'Site visit', 3, 'Measured cleanroom plant room height & duct clearance in Hyderabad.', 'Feasible', 'Share GA drawing', 2],
  ] as const) {
    await db.query(
      `INSERT INTO edg_activities (id, tenant_id, project_id, customer_name, sales_owner_name, activity_type, activity_date, discussion, outcome, next_action, next_follow_up)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
      [sid('eact', k), tenantId, pid, cust, owner, type, daysAgo(ago), disc, out, next, daysAhead(ahead)],
    );
  }

  // Seed full 20-stage lifecycle extras (Leads, Opportunities, Customer PO, Execution, QC/Dispatch, Invoices, Closure, Targets, Masters)
  await seedEdgetechLifecycleExtras(db, tenantId, {
    userIds,
    prj125,
    prj126,
    prj127,
    prj128,
    qt125,
  });

  await ensureEdgetechConsolidatedUpgrade(db, tenantId);

  console.log('[db] Edgetech Air Systems (EDG) tenant & full Project Flow lifecycle ready.');
}
