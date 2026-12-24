import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { DbRunner } from './index';
import { calculateEdgetechCosting, generateBoqFingerprints, type ParsedBoqItem } from '../core/edgetechBoqEngine';

function sid(namespace: string, key: string): string {
  const hex = crypto
    .createHash('sha256')
    .update(`edgetech-scope:${namespace}:${key.toLowerCase()}`)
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
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const daysAhead = (n: number) => daysAgo(-n);

export async function applyEdgetechConsolidatedSchema(db: DbRunner): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS edg_user_profiles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      employee_code text NOT NULL,
      full_name text NOT NULL,
      designation text NOT NULL,
      department text NOT NULL,
      business_unit text NOT NULL DEFAULT 'HVAC / AHU Systems',
      email text NOT NULL,
      mobile text,
      office_location text NOT NULL,
      sales_region text NOT NULL,
      zone_code text NOT NULL,
      territory text,
      bc_salesperson_code text,
      reporting_manager_name text,
      regional_head_name text,
      crm_role_code text NOT NULL,
      profile_category text NOT NULL DEFAULT 'sales_team'
        CHECK (profile_category IN ('sales_leadership', 'sales_engineer', 'sales_support', 'pending_profile', 'functional_demo')),
      lifecycle_status text NOT NULL DEFAULT 'active'
        CHECK (lifecycle_status IN ('draft', 'pending_validation', 'approved', 'active', 'inactive', 'suspended')),
      approval_authority text[] NOT NULL DEFAULT '{}',
      is_demo_placeholder boolean NOT NULL DEFAULT true,
      validation_note text,
      profile_source text NOT NULL DEFAULT 'Research-based placeholder (pending Edgetech validation)',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, employee_code)
    )`,
    `CREATE TABLE IF NOT EXISTS edg_approval_matrix (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      rule_code text NOT NULL,
      transaction_type text NOT NULL,
      rule_name text NOT NULL,
      min_value numeric(16,2) NOT NULL DEFAULT 0,
      max_value numeric(16,2),
      max_discount_pct numeric(6,2),
      min_margin_pct numeric(6,2),
      region_code text NOT NULL DEFAULT 'ALL',
      product_category text NOT NULL DEFAULT 'ALL',
      routing_chain jsonb NOT NULL DEFAULT '[]'::jsonb,
      sla_hours int NOT NULL DEFAULT 24,
      escalation_role text,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, rule_code)
    )`,
    `CREATE TABLE IF NOT EXISTS edg_approval_history (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      approval_id uuid NOT NULL REFERENCES edg_approvals(id) ON DELETE CASCADE,
      action text NOT NULL,
      actor_name text NOT NULL,
      from_status text,
      to_status text NOT NULL,
      delegated_to text,
      comments text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS edg_technical_submissions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      submission_no text NOT NULL,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      boq_id uuid REFERENCES edg_boq_documents(id) ON DELETE SET NULL,
      revision text NOT NULL DEFAULT 'R00',
      drawing_ref text,
      datasheet_ref text,
      compliance_summary text,
      consultant_name text,
      consultant_comments text,
      submitted_date date,
      resubmission_date date,
      status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft','submitted','under_review','approved','approved_with_comments','revise_and_resubmit','rejected','not_applicable')),
      created_by_name text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, submission_no)
    )`,
    `CREATE TABLE IF NOT EXISTS edg_payment_receipts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      receipt_no text NOT NULL,
      invoice_id uuid REFERENCES edg_invoices(id) ON DELETE SET NULL,
      invoice_no text,
      so_number text,
      customer_name text NOT NULL,
      amount numeric(16,2) NOT NULL DEFAULT 0,
      tds_amount numeric(16,2) NOT NULL DEFAULT 0,
      receipt_date date NOT NULL DEFAULT CURRENT_DATE,
      payment_mode text NOT NULL DEFAULT 'NEFT/RTGS',
      reference_no text,
      allocated_status text NOT NULL DEFAULT 'allocated'
        CHECK (allocated_status IN ('allocated', 'partial', 'unallocated', 'advance')),
      remarks text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, receipt_no)
    )`,
    `ALTER TABLE edg_costings ADD COLUMN IF NOT EXISTS gross_profit numeric(16,2) NOT NULL DEFAULT 0`,
    `ALTER TABLE edg_costings ADD COLUMN IF NOT EXISTS markup_pct numeric(8,2) NOT NULL DEFAULT 0`,
  ];

  for (const sql of statements) {
    await db.query(sql);
  }

  // Safely widen CHECK constraints on edg_approvals.status and edg_duplicate_matches.status
  await db.query(`
    DO $$
    DECLARE cname text;
    BEGIN
      FOR cname IN
        SELECT conname FROM pg_constraint
         WHERE conrelid = 'edg_approvals'::regclass AND contype = 'c'
      LOOP
        EXECUTE format('ALTER TABLE edg_approvals DROP CONSTRAINT IF EXISTS %I', cname);
      END LOOP;
      ALTER TABLE edg_approvals ADD CONSTRAINT edg_approvals_status_check
        CHECK (status IN ('pending','approved','rejected','escalated','returned','clarification_requested','delegated','reassigned','resubmitted'));
    EXCEPTION WHEN undefined_table THEN NULL;
    END $$;
  `).catch(() => undefined);

  await db.query(`
    DO $$
    DECLARE cname text;
    BEGIN
      FOR cname IN
        SELECT conname FROM pg_constraint
         WHERE conrelid = 'edg_duplicate_matches'::regclass AND contype = 'c'
           AND pg_get_constraintdef(oid) LIKE '%status%'
      LOOP
        EXECUTE format('ALTER TABLE edg_duplicate_matches DROP CONSTRAINT IF EXISTS %I', cname);
      END LOOP;
      ALTER TABLE edg_duplicate_matches ADD CONSTRAINT edg_duplicate_matches_status_check
        CHECK (status IN ('pending','confirmed_duplicate','rejected','linked','new_approved','escalated','info_requested','merged','register_separate'));
    EXCEPTION WHEN undefined_table THEN NULL;
    END $$;
  `).catch(() => undefined);
}

interface EdgetechProfileSpec {
  code: string;
  name: string;
  designation: string;
  department: string;
  email: string;
  mobile: string;
  office: string;
  region: string;
  zone: string;
  territory: string;
  bcCode: string;
  manager: string;
  regionalHead: string;
  role: string;
  category: 'sales_leadership' | 'sales_engineer' | 'sales_support' | 'pending_profile' | 'functional_demo';
  lifecycle: 'active' | 'pending_validation' | 'inactive';
  authorities: string[];
  note: string;
}

const EDGETECH_PROFILES: EdgetechProfileSpec[] = [
  // === Sales Leadership (3) ===
  {
    code: 'EDG-EMP-001',
    name: 'Praveen Bhardwaj',
    designation: 'VP – Sales Operations',
    department: 'Sales Leadership',
    email: 'praveen.bhardwaj.demo@edgetech-demo.local',
    mobile: '+91 98100 10001',
    office: 'Delhi NCR',
    region: 'Pan India',
    zone: 'NORTH',
    territory: 'All India (HQ)',
    bcCode: 'SP-PB01',
    manager: 'Managing Director (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'national_sales_head',
    category: 'sales_leadership',
    lifecycle: 'active',
    authorities: ['quote_approval', 'discount_l3', 'margin_exception', 'duplicate_override', 'po_deviation', 'dispatch_override'],
    note: 'Provisional research profile — pending official Edgetech HR/email validation.',
  },
  {
    code: 'EDG-EMP-002',
    name: 'Santosh Dandin',
    designation: 'AGM – Sales & Business Development',
    department: 'Sales Leadership',
    email: 'santosh.dandin.demo@edgetech-demo.local',
    mobile: '+91 98450 10002',
    office: 'Bengaluru',
    region: 'SOUTH',
    zone: 'SOUTH',
    territory: 'Karnataka, Telangana, Tamil Nadu, Kerala',
    bcCode: 'SP-SD02',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Santosh Dandin',
    role: 'regional_sales_manager',
    category: 'sales_leadership',
    lifecycle: 'active',
    authorities: ['quote_approval', 'discount_l2', 'duplicate_review', 'territory_assign'],
    note: 'Provisional Regional Sales Head – South (pending Edgetech validation).',
  },
  {
    code: 'EDG-EMP-003',
    name: 'Nitin Karnik',
    designation: 'Regional Head – West',
    department: 'Sales Leadership',
    email: 'nitin.karnik.demo@edgetech-demo.local',
    mobile: '+91 98200 10003',
    office: 'Mumbai',
    region: 'WEST',
    zone: 'WEST',
    territory: 'Maharashtra, Gujarat, Goa',
    bcCode: 'SP-NK03',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Nitin Karnik',
    role: 'regional_sales_manager',
    category: 'sales_leadership',
    lifecycle: 'active',
    authorities: ['quote_approval', 'discount_l2', 'duplicate_review', 'territory_assign'],
    note: 'Provisional Regional Sales Head – West (pending Edgetech validation).',
  },
  // === Sales Engineers & Executives (6) ===
  {
    code: 'EDG-EMP-004',
    name: 'Ajay Sharma',
    designation: 'Sales Engineer – East',
    department: 'Sales',
    email: 'ajay.sharma.demo@edgetech-demo.local',
    mobile: '+91 98110 10004',
    office: 'Delhi',
    region: 'EAST',
    zone: 'EAST',
    territory: 'West Bengal, Odisha, Jharkhand, Bihar, Assam',
    bcCode: 'SP-AS04',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'sales_executive',
    category: 'sales_engineer',
    lifecycle: 'active',
    authorities: ['lead_create', 'enquiry_manage', 'boq_upload', 'quote_draft'],
    note: 'Office location: Delhi | Assigned sales region: EAST (kept distinct per scope).',
  },
  {
    code: 'EDG-EMP-005',
    name: 'Shubham Mishra',
    designation: 'Sales Engineer',
    department: 'Sales',
    email: 'shubham.mishra.demo@edgetech-demo.local',
    mobile: '+91 98200 10005',
    office: 'Mumbai',
    region: 'WEST',
    zone: 'WEST',
    territory: 'Mumbai MMR, Navi Mumbai, Thane',
    bcCode: 'SP-SM05',
    manager: 'Nitin Karnik (Provisional)',
    regionalHead: 'Nitin Karnik',
    role: 'sales_executive',
    category: 'sales_engineer',
    lifecycle: 'active',
    authorities: ['lead_create', 'enquiry_manage', 'boq_upload', 'quote_draft'],
    note: 'Provisional research profile — pending Edgetech validation.',
  },
  {
    code: 'EDG-EMP-006',
    name: 'Umesh Tarmude',
    designation: 'Product Sales Engineer',
    department: 'Sales',
    email: 'umesh.tarmude.demo@edgetech-demo.local',
    mobile: '+91 98480 10006',
    office: 'Hyderabad',
    region: 'SOUTH',
    zone: 'SOUTH',
    territory: 'Telangana, Andhra Pradesh',
    bcCode: 'SP-UT06',
    manager: 'Santosh Dandin (Provisional)',
    regionalHead: 'Santosh Dandin',
    role: 'sales_executive',
    category: 'sales_engineer',
    lifecycle: 'active',
    authorities: ['lead_create', 'enquiry_manage', 'boq_upload', 'quote_draft'],
    note: 'Provisional research profile — pending Edgetech validation.',
  },
  {
    code: 'EDG-EMP-007',
    name: 'Sachin Sharma',
    designation: 'Sales Engineer',
    department: 'Sales',
    email: 'sachin.sharma.demo@edgetech-demo.local',
    mobile: '+91 98110 10007',
    office: 'Delhi',
    region: 'NORTH',
    zone: 'NORTH',
    territory: 'Delhi, Noida, Ghaziabad, Haryana',
    bcCode: 'SP-SS07',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'sales_executive',
    category: 'sales_engineer',
    lifecycle: 'active',
    authorities: ['lead_create', 'enquiry_manage', 'boq_upload', 'quote_draft'],
    note: 'Provisional research profile — pending Edgetech validation.',
  },
  {
    code: 'EDG-EMP-008',
    name: 'Arpan Pandey',
    designation: 'HVAC Sales & Service Engineer',
    department: 'Sales & Service',
    email: 'arpan.pandey.demo@edgetech-demo.local',
    mobile: '+91 98110 10008',
    office: 'Delhi',
    region: 'NORTH',
    zone: 'NORTH',
    territory: 'NCR, Uttarakhand, Western UP',
    bcCode: 'SP-AP08',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'sales_executive',
    category: 'sales_engineer',
    lifecycle: 'active',
    authorities: ['lead_create', 'enquiry_manage', 'service_ticket', 'amc_quote'],
    note: 'Dual Sales & Service profile (provisional — pending validation).',
  },
  {
    code: 'EDG-EMP-009',
    name: 'Vineet Kumar',
    designation: 'Sales Manager – Provisional',
    department: 'Sales',
    email: 'vineet.kumar.demo@edgetech-demo.local',
    mobile: '+91 98110 10009',
    office: 'Delhi',
    region: 'NORTH',
    zone: 'NORTH',
    territory: 'Punjab, Chandigarh, Rajasthan',
    bcCode: 'SP-VK09',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'regional_sales_manager',
    category: 'sales_engineer',
    lifecycle: 'active',
    authorities: ['lead_create', 'quote_approval', 'discount_l1', 'duplicate_review'],
    note: 'Provisional title — confirm official designation with Edgetech.',
  },
  // === Sales Support & Coordination (6) ===
  {
    code: 'EDG-EMP-010',
    name: 'Niketa Singh',
    designation: 'Sales Support Executive',
    department: 'Sales Support',
    email: 'niketa.singh.demo@edgetech-demo.local',
    mobile: '+91 98110 10010',
    office: 'Delhi',
    region: 'NORTH',
    zone: 'NORTH',
    territory: 'North Desk Support',
    bcCode: 'SP-NS10',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'sales_executive',
    category: 'sales_support',
    lifecycle: 'active',
    authorities: ['enquiry_manage', 'quote_draft', 'follow_up'],
    note: 'Sales support coordination (provisional).',
  },
  {
    code: 'EDG-EMP-011',
    name: 'Hukam Chand',
    designation: 'Assistant Manager – Sales & Marketing Coordination',
    department: 'Sales & Marketing',
    email: 'hukam.chand.demo@edgetech-demo.local',
    mobile: '+91 98110 10011',
    office: 'Delhi',
    region: 'NORTH',
    zone: 'NORTH',
    territory: 'Pan-India Marketing & CRM Coord',
    bcCode: 'SP-HC11',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'sales_executive',
    category: 'sales_support',
    lifecycle: 'active',
    authorities: ['lead_create', 'enquiry_manage', 'campaign_coord', 'quote_draft'],
    note: 'Provisional research profile — pending Edgetech validation.',
  },
  {
    code: 'EDG-EMP-012',
    name: 'Jitesh Sarang',
    designation: 'Sales Order Processing & Quotations',
    department: 'Sales Operations',
    email: 'jitesh.sarang.demo@edgetech-demo.local',
    mobile: '+91 98200 10012',
    office: 'Mumbai',
    region: 'WEST',
    zone: 'WEST',
    territory: 'West Desk Order Processing',
    bcCode: 'SP-JS12',
    manager: 'Nitin Karnik (Provisional)',
    regionalHead: 'Nitin Karnik',
    role: 'sales_executive',
    category: 'sales_support',
    lifecycle: 'active',
    authorities: ['quote_draft', 'po_validate', 'so_create'],
    note: 'Order processing & quotation desk (provisional).',
  },
  {
    code: 'EDG-EMP-013',
    name: 'Gopal',
    designation: 'Sales Support & Export Division',
    department: 'Export Sales',
    email: 'gopal.export.demo@edgetech-demo.local',
    mobile: '+91 98110 10013',
    office: 'Delhi',
    region: 'EXPORT',
    zone: 'EXPORT',
    territory: 'Middle East, Africa, SAARC, SE Asia',
    bcCode: 'SP-GP13',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'sales_executive',
    category: 'sales_support',
    lifecycle: 'active',
    authorities: ['lead_create', 'enquiry_manage', 'boq_upload', 'quote_draft'],
    note: 'Office: Delhi | Assigned division/region: EXPORT (International).',
  },
  {
    code: 'EDG-EMP-014',
    name: 'Deepanshu Dayal',
    designation: 'Sales Coordinator – Backend',
    department: 'Sales Operations',
    email: 'deepanshu.dayal.demo@edgetech-demo.local',
    mobile: '+91 98110 10014',
    office: 'Delhi',
    region: 'NORTH',
    zone: 'NORTH',
    territory: 'Backend Coordination & MIS',
    bcCode: 'SP-DD14',
    manager: 'Praveen Bhardwaj (Provisional)',
    regionalHead: 'Praveen Bhardwaj',
    role: 'sales_executive',
    category: 'sales_support',
    lifecycle: 'active',
    authorities: ['enquiry_manage', 'quote_draft', 'activity_coord'],
    note: 'Backend sales coordination (provisional).',
  },
  {
    code: 'EDG-EMP-015',
    name: 'Om Soni',
    designation: 'Sales Operations, Technical Support & Procurement',
    department: 'Sales Ops & Tech Support',
    email: 'om.soni.demo@edgetech-demo.local',
    mobile: '+91 98250 10015',
    office: 'Ahmedabad',
    region: 'WEST',
    zone: 'WEST',
    territory: 'Gujarat & Western Industrial Belt',
    bcCode: 'SP-OS15',
    manager: 'Nitin Karnik (Provisional)',
    regionalHead: 'Nitin Karnik',
    role: 'sales_executive',
    category: 'sales_support',
    lifecycle: 'active',
    authorities: ['enquiry_manage', 'boq_upload', 'tech_coord', 'procurement_coord'],
    note: 'Multi-functional sales ops, technical & procurement support (provisional).',
  },
  // === Additional Pending Profile (1) — MUST stay inactive / pending_validation ===
  {
    code: 'EDG-EMP-016',
    name: 'Raj Shah',
    designation: 'Pending Validation Profile',
    department: 'Unassigned (Pending)',
    email: 'raj.shah.pending@edgetech-demo.local',
    mobile: '+91 98200 10016',
    office: 'Mumbai',
    region: 'WEST',
    zone: 'WEST',
    territory: 'Unassigned',
    bcCode: 'SP-RS16',
    manager: 'Pending Validation',
    regionalHead: 'Nitin Karnik',
    role: 'sales_executive',
    category: 'pending_profile',
    lifecycle: 'pending_validation',
    authorities: [],
    note: 'No operational access granted until Edgetech confirms role, department, and employment status.',
  },
  // === Functional Departmental Demo Users (12) ===
  { code: 'EDG-FN-001', name: 'Demo Estimation Engineer', designation: 'Estimation Engineer', department: 'Estimation & Costing', email: 'est.eng.demo@edgetech-demo.local', mobile: '+91 90000 20001', office: 'Pune HQ', region: 'WEST', zone: 'WEST', territory: 'Central Estimation', bcCode: 'FN-EST01', manager: 'Kavita Rao', regionalHead: 'Nitin Karnik', role: 'costing_manager', category: 'functional_demo', lifecycle: 'active', authorities: ['costing_prepare'], note: 'Demo placeholder role — replace with named Edgetech user during rollout.' },
  { code: 'EDG-FN-002', name: 'Demo Technical Engineer', designation: 'Technical Engineer', department: 'Engineering', email: 'tech.eng.demo@edgetech-demo.local', mobile: '+91 90000 20002', office: 'Pune HQ', region: 'WEST', zone: 'WEST', territory: 'Central Engineering', bcCode: 'FN-TEC01', manager: 'Dr. Suresh Menon', regionalHead: 'Nitin Karnik', role: 'engineering_head', category: 'functional_demo', lifecycle: 'active', authorities: ['tech_eval'], note: 'Demo placeholder role for technical evaluation workflow.' },
  { code: 'EDG-FN-003', name: 'Demo Design Engineer', designation: 'Design Engineer', department: 'Design & GA Drawings', email: 'design.eng.demo@edgetech-demo.local', mobile: '+91 90000 20003', office: 'Pune HQ', region: 'WEST', zone: 'WEST', territory: 'Central Design', bcCode: 'FN-DES01', manager: 'Dr. Suresh Menon', regionalHead: 'Nitin Karnik', role: 'engineering_head', category: 'functional_demo', lifecycle: 'active', authorities: ['drawing_submit'], note: 'Demo placeholder role for GA drawings & consultant submittals.' },
  { code: 'EDG-FN-004', name: 'Demo Commercial Manager', designation: 'Commercial Manager', department: 'Commercial', email: 'comm.mgr.demo@edgetech-demo.local', mobile: '+91 90000 20004', office: 'Delhi NCR', region: 'NORTH', zone: 'NORTH', territory: 'Pan India Commercial', bcCode: 'FN-COM01', manager: 'Praveen Bhardwaj', regionalHead: 'Praveen Bhardwaj', role: 'costing_manager', category: 'functional_demo', lifecycle: 'active', authorities: ['costing_approve', 'quote_approval'], note: 'Demo placeholder role for margin & commercial review.' },
  { code: 'EDG-FN-005', name: 'Demo Accounts Executive', designation: 'Accounts Executive', department: 'Finance & Accounts', email: 'accounts.demo@edgetech-demo.local', mobile: '+91 90000 20005', office: 'Pune HQ', region: 'WEST', zone: 'WEST', territory: 'HO Accounts', bcCode: 'FN-ACC01', manager: 'Arvind Mehta', regionalHead: 'Nitin Karnik', role: 'finance_head', category: 'functional_demo', lifecycle: 'active', authorities: ['invoice_post', 'receipt_entry'], note: 'Demo placeholder role for invoicing & receipt entry.' },
  { code: 'EDG-FN-006', name: 'Demo Procurement Executive', designation: 'Procurement Executive', department: 'Procurement', email: 'procure.demo@edgetech-demo.local', mobile: '+91 90000 20006', office: 'Pune HQ', region: 'WEST', zone: 'WEST', territory: 'Chakan Plant Procurement', bcCode: 'FN-PRO01', manager: 'Arvind Mehta', regionalHead: 'Nitin Karnik', role: 'sales_executive', category: 'functional_demo', lifecycle: 'active', authorities: ['po_vendor'], note: 'Demo placeholder role for vendor POs & bought-out items.' },
  { code: 'EDG-FN-007', name: 'Demo Production Manager', designation: 'Production Manager', department: 'Manufacturing', email: 'prod.mgr.demo@edgetech-demo.local', mobile: '+91 90000 20007', office: 'Pune HQ', region: 'WEST', zone: 'WEST', territory: 'Chakan Plant', bcCode: 'FN-PRD01', manager: 'Rajesh Kulkarni', regionalHead: 'Nitin Karnik', role: 'service_manager', category: 'functional_demo', lifecycle: 'active', authorities: ['prod_release'], note: 'Demo placeholder role for AHU shop-floor execution.' },
  { code: 'EDG-FN-008', name: 'Demo Quality Engineer', designation: 'Quality Engineer', department: 'Quality Assurance', email: 'qa.eng.demo@edgetech-demo.local', mobile: '+91 90000 20008', office: 'Pune HQ', region: 'WEST', zone: 'WEST', territory: 'Chakan FAT Bay', bcCode: 'FN-QA01', manager: 'Dr. Suresh Menon', regionalHead: 'Nitin Karnik', role: 'engineering_head', category: 'functional_demo', lifecycle: 'active', authorities: ['qc_approve'], note: 'Demo placeholder role for FAT/QC inspections & NCR.' },
  { code: 'EDG-FN-009', name: 'Demo Dispatch Coordinator', designation: 'Dispatch Coordinator', department: 'Logistics & Dispatch', email: 'dispatch.demo@edgetech-demo.local', mobile: '+91 90000 20009', office: 'Pune HQ', region: 'WEST', zone: 'WEST', territory: 'All India Dispatch', bcCode: 'FN-DSP01', manager: 'Arvind Mehta', regionalHead: 'Nitin Karnik', role: 'finance_head', category: 'functional_demo', lifecycle: 'active', authorities: ['dispatch_release'], note: 'Demo placeholder role for e-way bills, LR & dispatch clearance.' },
  { code: 'EDG-FN-010', name: 'Demo Project Manager', designation: 'Project Manager', department: 'Project Execution', email: 'proj.mgr.demo@edgetech-demo.local', mobile: '+91 90000 20010', office: 'Delhi NCR', region: 'NORTH', zone: 'NORTH', territory: 'Pan India Sites', bcCode: 'FN-PM01', manager: 'Praveen Bhardwaj', regionalHead: 'Praveen Bhardwaj', role: 'service_manager', category: 'functional_demo', lifecycle: 'active', authorities: ['project_close'], note: 'Demo placeholder role for site execution & customer handover.' },
  { code: 'EDG-FN-011', name: 'Demo Installation Engineer', designation: 'Installation Engineer', department: 'Field Commissioning', email: 'inst.eng.demo@edgetech-demo.local', mobile: '+91 90000 20011', office: 'Hyderabad', region: 'SOUTH', zone: 'SOUTH', territory: 'South Field Ops', bcCode: 'FN-INS01', manager: 'Mahesh Patil', regionalHead: 'Santosh Dandin', role: 'service_manager', category: 'functional_demo', lifecycle: 'active', authorities: ['install_signoff'], note: 'Demo placeholder role for installation & commissioning.' },
  { code: 'EDG-FN-012', name: 'Demo AMC Coordinator', designation: 'AMC Coordinator', department: 'After-Sales & AMC', email: 'amc.coord.demo@edgetech-demo.local', mobile: '+91 90000 20012', office: 'Bengaluru', region: 'SOUTH', zone: 'SOUTH', territory: 'Pan India AMC', bcCode: 'FN-AMC01', manager: 'Mahesh Patil', regionalHead: 'Santosh Dandin', role: 'service_manager', category: 'functional_demo', lifecycle: 'active', authorities: ['amc_manage'], note: 'Demo placeholder role for PM visits & AMC renewals.' },
];

const ACTIVE_SALES_OWNERS = [
  { name: 'Ajay Sharma', zone: 'EAST', office: 'Delhi' },
  { name: 'Shubham Mishra', zone: 'WEST', office: 'Mumbai' },
  { name: 'Umesh Tarmude', zone: 'SOUTH', office: 'Hyderabad' },
  { name: 'Sachin Sharma', zone: 'NORTH', office: 'Delhi' },
  { name: 'Arpan Pandey', zone: 'NORTH', office: 'Delhi' },
  { name: 'Vineet Kumar', zone: 'NORTH', office: 'Delhi' },
  { name: 'Niketa Singh', zone: 'NORTH', office: 'Delhi' },
  { name: 'Hukam Chand', zone: 'NORTH', office: 'Delhi' },
  { name: 'Jitesh Sarang', zone: 'WEST', office: 'Mumbai' },
  { name: 'Gopal', zone: 'EXPORT', office: 'Delhi' },
  { name: 'Deepanshu Dayal', zone: 'NORTH', office: 'Delhi' },
  { name: 'Om Soni', zone: 'WEST', office: 'Ahmedabad' },
  { name: 'Santosh Dandin', zone: 'SOUTH', office: 'Bengaluru' },
  { name: 'Nitin Karnik', zone: 'WEST', office: 'Mumbai' },
  { name: 'Praveen Bhardwaj', zone: 'NORTH', office: 'Delhi NCR' },
];

const SAMPLE_CUSTOMERS = [
  { name: 'Sun Pharma Cleanroom Div', industry: 'Pharmaceuticals', city: 'Vadodara', zone: 'WEST', cat: 'end_customer' },
  { name: 'Dr. Reddy API Plant', industry: 'Pharmaceuticals', city: 'Hyderabad', zone: 'SOUTH', cat: 'end_customer' },
  { name: 'Tata Motors EV Paint Shop', industry: 'Automotive', city: 'Pune', zone: 'WEST', cat: 'end_customer' },
  { name: 'Maruti Suzuki Battery Facility', industry: 'Automotive', city: 'Manesar', zone: 'NORTH', cat: 'end_customer' },
  { name: 'Cipla Oral Solids Block C', industry: 'Pharmaceuticals', city: 'Indore', zone: 'CENTRAL', cat: 'end_customer' },
  { name: 'Apollo Hospitals Tower 4', industry: 'Healthcare', city: 'Chennai', zone: 'SOUTH', cat: 'end_customer' },
  { name: 'CtrlS Data Center Phase III', industry: 'Data Centers', city: 'Navi Mumbai', zone: 'WEST', cat: 'end_customer' },
  { name: 'Yotta Data Hub Noida', industry: 'Data Centers', city: 'Greater Noida', zone: 'NORTH', cat: 'end_customer' },
  { name: 'Biocon Biologics Wing B', industry: 'Pharmaceuticals', city: 'Bengaluru', zone: 'SOUTH', cat: 'end_customer' },
  { name: 'SAIL Rourkela Rolling Mill', industry: 'Steel & Metals', city: 'Rourkela', zone: 'EAST', cat: 'end_customer' },
  { name: 'Hindalco Aluminium Plant', industry: 'Steel & Metals', city: 'Sambalpur', zone: 'EAST', cat: 'end_customer' },
  { name: 'Haldiram Cold Chain Hub', industry: 'Food & Beverage', city: 'Nagpur', zone: 'CENTRAL', cat: 'end_customer' },
  { name: 'ITC Foods Packaging Line', industry: 'Food & Beverage', city: 'Kolkata', zone: 'EAST', cat: 'end_customer' },
  { name: 'AIIMS Trauma Expansion', industry: 'Healthcare', city: 'Bhopal', zone: 'CENTRAL', cat: 'end_customer' },
  { name: 'Al Jazeera Pharma LLC', industry: 'Pharmaceuticals', city: 'Dubai', zone: 'EXPORT', cat: 'end_customer' },
  { name: 'Gulf Cold Storage Co', industry: 'Food & Beverage', city: 'Abu Dhabi', zone: 'EXPORT', cat: 'end_customer' },
  { name: 'BlueStar MEP Consultants', industry: 'MEP Engineering', city: 'Mumbai', zone: 'WEST', cat: 'consultant' },
  { name: 'Spectral HVAC Advisory', industry: 'MEP Engineering', city: 'New Delhi', zone: 'NORTH', cat: 'consultant' },
  { name: 'Surya Cleanroom Consultants', industry: 'MEP Engineering', city: 'Hyderabad', zone: 'SOUTH', cat: 'consultant' },
  { name: 'Eastern Air Tech Advisors', industry: 'MEP Engineering', city: 'Kolkata', zone: 'EAST', cat: 'consultant' },
  { name: 'Voltas Industrial Projects', industry: 'Turnkey EPC', city: 'Mumbai', zone: 'WEST', cat: 'epc' },
  { name: 'Sterling & Wilson HVAC', industry: 'Turnkey EPC', city: 'Bengaluru', zone: 'SOUTH', cat: 'epc' },
  { name: 'L&T Smart Utilities EPC', industry: 'Turnkey EPC', city: 'Chennai', zone: 'SOUTH', cat: 'epc' },
  { name: 'KoolAir Systems Contractor', industry: 'Industrial Contracting', city: 'Ahmedabad', zone: 'WEST', cat: 'contractor' },
  { name: 'AirFlow Buildcon Pvt Ltd', industry: 'Industrial Contracting', city: 'Noida', zone: 'NORTH', cat: 'contractor' },
  { name: 'ZenAir Ducting & HVAC', industry: 'Industrial Contracting', city: 'Jamshedpur', zone: 'EAST', cat: 'contractor' },
  { name: 'Deccan Thermo Dealers', industry: 'HVAC Distribution', city: 'Pune', zone: 'WEST', cat: 'dealer' },
  { name: 'Capital Air Distributors', industry: 'HVAC Distribution', city: 'Delhi', zone: 'NORTH', cat: 'dealer' },
];

export async function ensureEdgetechConsolidatedUpgrade(db: DbRunner, tenantId: string): Promise<void> {
  await applyEdgetechConsolidatedSchema(db);

  // Guard: skip heavy seed loop if already seeded with full 26+ profiles and 25+ projects
  // Sequential on purpose: this runs on a single client inside the bootstrap transaction.
  const profCount = await db.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_user_profiles WHERE tenant_id = $1', [tenantId]);
  const prjCount = await db.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_projects WHERE tenant_id = $1', [tenantId]);
  const boqCount = await db.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_boq_documents WHERE tenant_id = $1', [tenantId]);
  const receiptCount = await db.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_payment_receipts WHERE tenant_id = $1', [tenantId]);

  if (
    (profCount.rows[0]?.c ?? 0) >= 28 &&
    (prjCount.rows[0]?.c ?? 0) >= 25 &&
    (boqCount.rows[0]?.c ?? 0) >= 40 &&
    (receiptCount.rows[0]?.c ?? 0) >= 35
  ) {
    return;
  }

  // 1. Update D365 BC CRONUS Sandbox environment label cleanly
  await db.query(
    `UPDATE edg_bc_connection
        SET environment_name = 'CRONUS-Sandbox-IN',
            company_name = 'CRONUS India Pvt. Ltd. · Edgetech Air Systems Sandbox'
      WHERE tenant_id = $1 AND environment_name IN ('Sandbox-IN', 'Sandbox')`,
    [tenantId],
  ).catch(() => undefined);

  // 2. Load existing roles for EDG
  const rolesRes = await db.query<{ id: string; code: string }>('SELECT id, code FROM roles WHERE tenant_id = $1', [tenantId]);
  const roleMap = new Map(rolesRes.rows.map((r) => [r.code, r.id]));
  const fallbackRoleId = roleMap.get('sales_executive') ?? rolesRes.rows[0]?.id;

  // 3. Seed 16 Edgetech profiles + 12 functional departmental demo users (28 total)
  const passwordHash = await bcrypt.hash(process.env.EDGETECH_SEED_PASSWORD || 'Edgetech@123', 10);
  const profileUserIds = new Map<string, string>();

  for (const p of EDGETECH_PROFILES) {
    const uid = sid('user', p.email);
    const isInactive = p.lifecycle !== 'active';
    await db.query(
      `INSERT INTO users (id, email, full_name, password_hash, avatar_initials, is_platform_admin, status)
       VALUES ($1,$2,$3,$4,$5,false,$6)
       ON CONFLICT (email) DO NOTHING`,
      [
        uid,
        p.email,
        p.name,
        passwordHash,
        p.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase(),
        isInactive ? 'disabled' : 'active',
      ],
    );
    const uRow = await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 1', [p.email]);
    const finalUid = uRow.rows[0]?.id ?? uid;
    profileUserIds.set(p.name, finalUid);

    const roleId = roleMap.get(p.role) ?? fallbackRoleId;
    if (roleId) {
      await db.query(
        `INSERT INTO tenant_users (id, tenant_id, user_id, role_id, title, department, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = EXCLUDED.status, title = EXCLUDED.title`,
        [sid('tu', `${tenantId}:${p.email}`), tenantId, finalUid, roleId, p.designation, p.department, isInactive ? 'disabled' : 'active'],
      );
    }

    await db.query(
      `INSERT INTO edg_user_profiles (
         id, tenant_id, user_id, employee_code, full_name, designation, department, email, mobile,
         office_location, sales_region, zone_code, territory, bc_salesperson_code,
         reporting_manager_name, regional_head_name, crm_role_code, profile_category,
         lifecycle_status, approval_authority, is_demo_placeholder, validation_note
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,true,$21)
       ON CONFLICT (tenant_id, employee_code) DO NOTHING`,
      [
        sid('prof', p.code), tenantId, finalUid, p.code, p.name, p.designation, p.department,
        p.email, p.mobile, p.office, p.region, p.zone, p.territory, p.bcCode,
        p.manager, p.regionalHead, p.role, p.category, p.lifecycle, p.authorities, p.note,
      ],
    );
  }

  // Ensure EXPORT zone exists (6th region: NORTH, WEST, SOUTH, EAST, CENTRAL, EXPORT)
  await db.query(
    `INSERT INTO edg_zones (id, tenant_id, code, name, regional_manager_id, regional_manager_name, states_covered, branch_office, product_responsibility, annual_target, achieved_value)
     VALUES ($1,$2,'EXPORT','Export / International',$3,'Praveen Bhardwaj',ARRAY['UAE','Saudi Arabia','Oman','Bangladesh','Sri Lanka','Kenya'],'Delhi Export Desk',ARRAY['Air Handling Units','Industrial air systems','Cleanroom HVAC'],42000000,19500000)
     ON CONFLICT (tenant_id, code) DO NOTHING`,
    [sid('zone', 'EXPORT'), tenantId, profileUserIds.get('Praveen Bhardwaj') ?? null],
  );
  // Update South & West zone regional heads to match consolidated scope cleanly
  await db.query(
    `UPDATE edg_zones SET regional_manager_id = COALESCE($1, regional_manager_id), regional_manager_name = 'Santosh Dandin' WHERE tenant_id = $2 AND code = 'SOUTH'`,
    [profileUserIds.get('Santosh Dandin') ?? null, tenantId],
  );
  await db.query(
    `UPDATE edg_zones SET regional_manager_id = COALESCE($1, regional_manager_id), regional_manager_name = 'Nitin Karnik' WHERE tenant_id = $2 AND code = 'WEST'`,
    [profileUserIds.get('Nitin Karnik') ?? null, tenantId],
  );
  await db.query(
    `UPDATE edg_zones SET regional_manager_id = COALESCE($1, regional_manager_id), regional_manager_name = 'Praveen Bhardwaj' WHERE tenant_id = $2 AND code IN ('NORTH','EAST','CENTRAL')`,
    [profileUserIds.get('Praveen Bhardwaj') ?? null, tenantId],
  );

  // Add export territories
  const exportZoneRow = await db.query<{ id: string }>('SELECT id FROM edg_zones WHERE tenant_id = $1 AND code = $2 LIMIT 1', [tenantId, 'EXPORT']);
  if (exportZoneRow.rows[0]?.id) {
    for (const t of [
      ['EXPORT-GCC', 'UAE', 'Middle East & GCC', 'Dubai'],
      ['EXPORT-SAARC', 'Bangladesh', 'SAARC & SE Asia', 'Dhaka'],
    ] as const) {
      await db.query(
        `INSERT INTO edg_territories (id, tenant_id, zone_id, country, state, city, assigned_user_id, assigned_user_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'Gopal')
         ON CONFLICT (id) DO NOTHING`,
        [sid('terr', t[0]), tenantId, exportZoneRow.rows[0].id, t[1], t[2], t[3], profileUserIds.get('Gopal') ?? null],
      );
    }
  }

  // 4. Configurable Approval Matrix
  const matrixRules = [
    ['MAT-DISC-L1', 'discount', 'Standard Discount (Up to 5%)', 0, 5000000, 5, 18, 'ALL', 'ALL', [{ level: 1, role: 'Regional Sales Head', sla_hours: 12 }], 12, 'VP – Sales Operations'],
    ['MAT-DISC-L2', 'discount', 'Elevated Discount (5% – 10%)', 0, 25000000, 10, 15, 'ALL', 'ALL', [{ level: 1, role: 'Regional Sales Head', sla_hours: 12 }, { level: 2, role: 'VP – Sales Operations', sla_hours: 24 }], 24, 'Managing Director'],
    ['MAT-DISC-L3', 'discount', 'Exceptional Discount (> 10% or High Value)', 0, null, 25, 10, 'ALL', 'ALL', [{ level: 1, role: 'Commercial Manager', sla_hours: 12 }, { level: 2, role: 'VP – Sales Operations', sla_hours: 24 }, { level: 3, role: 'Managing Director', sla_hours: 48 }], 48, 'Managing Director'],
    ['MAT-MARGIN-01', 'below_min_margin', 'Below Minimum Gross Margin (< 15%)', 0, null, null, 15, 'ALL', 'ALL', [{ level: 1, role: 'Costing & Estimation Manager', sla_hours: 12 }, { level: 2, role: 'VP – Sales Operations', sla_hours: 24 }], 24, 'Managing Director'],
    ['MAT-DUP-01', 'duplicate_confirmation', 'AI BOQ Cross-Zone Duplicate Verification (≥75%)', 0, null, null, null, 'ALL', 'ALL', [{ level: 1, role: 'Regional Sales Head', sla_hours: 8 }, { level: 2, role: 'VP – Sales Operations', sla_hours: 16 }], 16, 'Managing Director'],
    ['MAT-SEP-01', 'separate_contractor_quote', 'Separate Contractor / Cross-Zone Quotation', 0, null, null, null, 'ALL', 'ALL', [{ level: 1, role: 'VP – Sales Operations', sla_hours: 24 }], 24, 'Managing Director'],
    ['MAT-TECH-01', 'technical_deviation', 'Technical Spec / Coil Deviation Approval', 0, null, null, null, 'ALL', 'Air Handling Units', [{ level: 1, role: 'Head of Engineering', sla_hours: 24 }], 24, 'Managing Director'],
    ['MAT-PO-DEV', 'po_deviation', 'Customer PO Commercial / LD Deviation', 0, null, null, null, 'ALL', 'ALL', [{ level: 1, role: 'Commercial Manager', sla_hours: 12 }, { level: 2, role: 'Finance Head', sla_hours: 24 }], 24, 'Managing Director'],
    ['MAT-CREDIT-01', 'credit_approval', 'Extended Credit Terms (> 30 days)', 1000000, null, null, null, 'ALL', 'ALL', [{ level: 1, role: 'Finance Head', sla_hours: 24 }, { level: 2, role: 'Managing Director', sla_hours: 48 }], 48, 'Managing Director'],
    ['MAT-DISP-HOLD', 'dispatch_override', 'Dispatch Clearance Payment Hold Release', 0, null, null, null, 'ALL', 'ALL', [{ level: 1, role: 'Finance Head', sla_hours: 12 }, { level: 2, role: 'VP – Sales Operations', sla_hours: 24 }], 24, 'Managing Director'],
    ['MAT-AMC-01', 'amc_pricing', 'AMC Renewal Custom Pricing (< 18% Margin)', 0, null, 15, 18, 'ALL', 'AMC Services', [{ level: 1, role: 'Service Manager', sla_hours: 24 }, { level: 2, role: 'Commercial Manager', sla_hours: 24 }], 24, 'VP – Sales Operations'],
    ['MAT-EXPORT-01', 'quotation', 'Export / International Quotation Review', 0, null, null, null, 'EXPORT', 'ALL', [{ level: 1, role: 'VP – Sales Operations', sla_hours: 24 }, { level: 2, role: 'Finance Head', sla_hours: 24 }], 24, 'Managing Director'],
  ] as const;

  for (const r of matrixRules) {
    await db.query(
      `INSERT INTO edg_approval_matrix (
         id, tenant_id, rule_code, transaction_type, rule_name, min_value, max_value,
         max_discount_pct, min_margin_pct, region_code, product_category, routing_chain, sla_hours, escalation_role
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14)
       ON CONFLICT (tenant_id, rule_code) DO NOTHING`,
      [sid('mat', r[0]), tenantId, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], JSON.stringify(r[9]), r[10], r[11]],
    );
  }

  // 5. Seed 28 additional stakeholders/intermediaries (total 34 with existing 6)
  for (let i = 0; i < SAMPLE_CUSTOMERS.length; i++) {
    const c = SAMPLE_CUSTOMERS[i];
    const code = `INT-${String(10 + i).padStart(4, '0')}`;
    const owner = ACTIVE_SALES_OWNERS.find((o) => o.zone === c.zone) ?? ACTIVE_SALES_OWNERS[0];
    await db.query(
      `INSERT INTO edg_intermediaries (
         id, tenant_id, code, name, category, gstin, industry, city, state, zone_code,
         contact_person, email, mobile, owner_user_id, owner_name
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (tenant_id, code) DO NOTHING`,
      [
        sid('int', code), tenantId, code, c.name, c.cat,
        `27AA${String(1000 + i)}K1Z${i % 9}`, c.industry, c.city, c.zone === 'EXPORT' ? 'International' : 'India',
        c.zone, `Contact ${i + 1}`, `contact.${i + 1}@demo-client.local`, `+91 98000 ${String(30000 + i)}`,
        profileUserIds.get(owner.name) ?? null, owner.name,
      ],
    );
  }

  // 6. Seed 23 projects (total 27 with existing 4), led by Section 40 Ajay Sharma <-> Sachin Sharma E2E Acceptance project!
  const prjIds: string[] = [];
  const prjCodes: string[] = [];
  const e2ePrjId = sid('prj', 'PRJ-000201');
  const e2eSpecs = {
    code: 'PRJ-000201',
    name: 'Eastern Pharma Cleanroom AHU Expansion (E2E)',
    customer: 'Eastern Pharma BioLabs Pvt Ltd',
    location: 'Kolkata',
    industry: 'Pharmaceuticals',
    value: 9600000,
    owner: 'Ajay Sharma',
    zone: 'EAST',
    status: 'order_won',
    notes: 'Section 40 32-step acceptance project: Ajay Sharma (Office: Delhi, Region: EAST) primary owner; cross-zone duplicate BOQ detected against Sachin Sharma (NORTH).',
  };
  await db.query(
    `INSERT INTO edg_projects (
       id, tenant_id, project_code, project_name, end_customer_name, disclosure_status,
       location, industry, project_type, project_phase, estimated_value, primary_owner_id,
       primary_owner_name, zone_code, status, duplicate_verified, technical_approved, costing_approved, notes
     ) VALUES ($1,$2,$3,$4,$5,'disclosed',$6,$7,'Greenfield','Phase II',$8,$9,$10,$11,$12,true,true,true,$13)
     ON CONFLICT (tenant_id, project_code) DO NOTHING`,
    [e2ePrjId, tenantId, e2eSpecs.code, e2eSpecs.name, e2eSpecs.customer, e2eSpecs.location, e2eSpecs.industry, e2eSpecs.value, profileUserIds.get(e2eSpecs.owner) ?? null, e2eSpecs.owner, e2eSpecs.zone, e2eSpecs.status, e2eSpecs.notes],
  );
  prjIds.push(e2ePrjId);
  prjCodes.push(e2eSpecs.code);

  const stageCycle = ['order_won', 'quotation_submitted', 'technical_evaluation', 'costing', 'pending_verification', 'negotiation'];
  for (let i = 0; i < 22; i++) {
    const cust = SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    const owner = ACTIVE_SALES_OWNERS[i % ACTIVE_SALES_OWNERS.length];
    const code = `PRJ-${String(202 + i).padStart(6, '0')}`;
    const pid = sid('prj', code);
    const val = 3500000 + (i % 7) * 1450000;
    const status = stageCycle[i % stageCycle.length];
    const isVerified = status !== 'pending_verification';
    const isTech = !['pending_verification', 'technical_evaluation'].includes(status);
    const isCost = ['order_won', 'quotation_submitted', 'negotiation'].includes(status);
    await db.query(
      `INSERT INTO edg_projects (
         id, tenant_id, project_code, project_name, end_customer_name, disclosure_status,
         location, industry, project_type, project_phase, estimated_value, primary_owner_id,
         primary_owner_name, zone_code, status, duplicate_verified, technical_approved, costing_approved, notes
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT (tenant_id, project_code) DO NOTHING`,
      [
        pid, tenantId, code, `${cust.name} HVAC Package ${i + 1}`, cust.name, i % 6 === 0 ? 'not_disclosed' : 'disclosed',
        cust.city, cust.industry, i % 2 === 0 ? 'Greenfield' : 'Retrofit', `Phase ${(i % 3) + 1}`, val,
        profileUserIds.get(owner.name) ?? null, owner.name, owner.zone, status, isVerified, isTech, isCost,
        `Owned by ${owner.name} (Office: ${owner.office}, Region: ${owner.zone}). Demo interconnected project.`,
      ],
    );
    prjIds.push(pid);
    prjCodes.push(code);
  }

  // 7. Seed 40 Leads
  const leadSources = ['Consultant reference', 'IndiaMART', 'Direct enquiry', 'Dealer reference', 'EPC reference', 'Website enquiry', 'Exhibition', 'Cold calling'];
  for (let i = 0; i < 40; i++) {
    const cust = SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    const owner = ACTIVE_SALES_OWNERS[i % ACTIVE_SALES_OWNERS.length];
    const code = `LD-${String(1001 + i).padStart(5, '0')}`;
    const pid = prjIds[i % prjIds.length];
    await db.query(
      `INSERT INTO edg_leads (
         id, tenant_id, lead_code, lead_date, lead_name, company_name, contact_person, designation,
         mobile, email, industry, lead_source, zone_code, territory, owner_user_id, owner_name,
         product_interest, estimated_value, priority, status, linked_project_id, next_follow_up_date
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'Project Manager',$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT (tenant_id, lead_code) DO NOTHING`,
      [
        sid('lead', code), tenantId, code, daysAgo(45 - (i % 40)),
        `${cust.name} — AHU Req ${i + 1}`, cust.name, `Lead Contact ${i + 1}`,
        `+91 98111 ${String(20000 + i)}`, `lead${i + 1}@demo-client.local`, cust.industry,
        leadSources[i % leadSources.length], owner.zone, cust.city,
        profileUserIds.get(owner.name) ?? null, owner.name,
        ['Air Handling Units', i % 2 === 0 ? 'Ventilation Systems' : 'Cleanroom HVAC'],
        1800000 + (i % 8) * 950000, i % 3 === 0 ? 'hot' : i % 3 === 1 ? 'warm' : 'cold',
        i < 25 ? 'qualified' : i < 34 ? 'new' : 'disqualified', pid, daysAhead((i % 10) + 1),
      ],
    );
  }

  // 8. Seed 35 Opportunities
  const oppStages = [
    ['order_won', 100],
    ['finalization_loi', 90],
    ['commercial_negotiation', 75],
    ['quotation_submitted', 60],
    ['costing_estimation', 45],
    ['technical_evaluation', 35],
    ['requirement_analysis', 20],
    ['qualification', 10],
  ] as const;
  const oppIds: string[] = [];
  for (let i = 0; i < 35; i++) {
    const cust = SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    const owner = ACTIVE_SALES_OWNERS[i % ACTIVE_SALES_OWNERS.length];
    const code = `OPP-${String(2001 + i).padStart(5, '0')}`;
    const oid = sid('opp', code);
    const [stage, prob] = oppStages[i % oppStages.length];
    await db.query(
      `INSERT INTO edg_opportunities (
         id, tenant_id, opp_code, project_id, opportunity_name, customer_name, owner_user_id, owner_name,
         zone_code, product_category, estimated_value, expected_order_date, stage, probability_pct,
         technical_status, commercial_status, risk_level, next_follow_up_date
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (tenant_id, opp_code) DO NOTHING`,
      [
        oid, tenantId, code, prjIds[i % prjIds.length], `${cust.name} Opp ${i + 1}`, cust.name,
        profileUserIds.get(owner.name) ?? null, owner.name, owner.zone,
        i % 3 === 0 ? 'Air Handling Units' : i % 3 === 1 ? 'Cleanroom HVAC' : 'Industrial Air Systems',
        2800000 + (i % 9) * 1200000, daysAhead((i % 30) + 5), stage, prob,
        prob >= 45 ? 'approved' : 'pending', prob >= 60 ? 'approved' : 'pending',
        i % 4 === 0 ? 'high' : i % 2 === 0 ? 'medium' : 'low', daysAhead((i % 7) + 1),
      ],
    );
    oppIds.push(oid);
  }

  // 9. Seed 36 additional BOQs (total 42) + 320+ BOQ line items, starting with Ajay Sharma <-> Sachin Sharma E2E pair!
  const boqItemsAjay: ParsedBoqItem[] = [
    { equipment_type: 'AHU', normalized_type: 'Air Handling Unit', equipment_tag: 'AHU-E2E-01', description: 'Cleanroom Double Skin AHU 8500 CFM HEPA H14', quantity: 6, capacity: '8,500 CFM', airflow_cfm: 8500, static_pressure_mmwc: 95, motor_rating_hp: 20, moc: 'GI Powder Coated', efficiency: '88%', noise_level: '60 dB' },
    { equipment_type: 'AHU', normalized_type: 'Air Handling Unit', equipment_tag: 'AHU-E2E-02', description: 'Fresh Air Handling Unit 4500 CFM Heat Recovery', quantity: 4, capacity: '4,500 CFM', airflow_cfm: 4500, static_pressure_mmwc: 65, motor_rating_hp: 10, moc: 'SS 304 Inner', efficiency: '86%', noise_level: '58 dB' },
    { equipment_type: 'Damper', normalized_type: 'Fire/Volume Control Damper', equipment_tag: 'FCD-E2E-01', description: 'Motorized Fire Damper 8500 CFM', quantity: 12, capacity: '8,500 CFM', airflow_cfm: 8500, static_pressure_mmwc: 25, motor_rating_hp: 0.5, moc: 'GI' },
  ];
  const boqAjayId = sid('boq', 'BOQ-E2E-AJAY');
  const boqSachinId = sid('boq', 'BOQ-E2E-SACHIN');
  const fpAjay = generateBoqFingerprints('Eastern_Pharma_Cleanroom_BOQ_Ajay.xlsx', boqItemsAjay);
  const fpSachin = generateBoqFingerprints('Pharma_Tender_RFQ_Sachin_North.pdf', boqItemsAjay);

  await db.query(
    `INSERT INTO edg_boq_documents (
       id, tenant_id, boq_code, revision, is_latest, project_id, file_name, file_format,
       uploaded_by_id, uploaded_by_name, zone_code, processing_status,
       file_fingerprint, content_fingerprint, technical_fingerprint,
       project_name, end_customer, consultant_name, project_location, drawing_number, tender_number, document_date
     ) VALUES ($1,$2,'BOQ-E2E-AJAY','R00',true,$3,'Eastern_Pharma_Cleanroom_BOQ_Ajay.xlsx','xlsx',$4,'Ajay Sharma','EAST','verified_new',$5,$6,$7,'Eastern Pharma Cleanroom AHU Expansion (E2E)','Eastern Pharma BioLabs Pvt Ltd','Eastern Air Tech Advisors','Kolkata','DWG-EPH-201','TND-EPH-2026',$8)
     ON CONFLICT (tenant_id, boq_code) DO NOTHING`,
    [boqAjayId, tenantId, e2ePrjId, profileUserIds.get('Ajay Sharma') ?? null, fpAjay.fileFingerprint, fpAjay.contentFingerprint, fpAjay.technicalFingerprint, daysAgo(28)],
  );
  await db.query(
    `INSERT INTO edg_boq_documents (
       id, tenant_id, boq_code, revision, is_latest, project_id, file_name, file_format,
       uploaded_by_id, uploaded_by_name, zone_code, processing_status,
       file_fingerprint, content_fingerprint, technical_fingerprint,
       project_name, end_customer, contractor_name, project_location, drawing_number, tender_number, document_date
     ) VALUES ($1,$2,'BOQ-E2E-SACHIN','R00',true,$3,'Pharma_Tender_RFQ_Sachin_North.pdf','pdf',$4,'Sachin Sharma','NORTH','verified_duplicate',$5,$6,$7,'Confidential Pharma Expansion',NULL,'AirFlow Buildcon Pvt Ltd','Kolkata','DWG-EPH-201','TND-EPH-2026',$8)
     ON CONFLICT (tenant_id, boq_code) DO NOTHING`,
    [boqSachinId, tenantId, e2ePrjId, profileUserIds.get('Sachin Sharma') ?? null, fpSachin.fileFingerprint, fpSachin.contentFingerprint, fpSachin.technicalFingerprint, daysAgo(24)],
  );

  for (const [bid, list] of [[boqAjayId, boqItemsAjay], [boqSachinId, boqItemsAjay]] as const) {
    for (let li = 0; li < list.length; li++) {
      const it = list[li];
      await db.query(
        `INSERT INTO edg_boq_line_items (
           id, tenant_id, boq_id, line_no, equipment_type, normalized_type, equipment_tag, description,
           quantity, capacity, airflow_cfm, static_pressure_mmwc, motor_rating_hp, moc, efficiency, noise_level
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (id) DO NOTHING`,
        [sid('bli', `${bid}:${li}`), tenantId, bid, li + 1, it.equipment_type, it.normalized_type, it.equipment_tag ?? null, it.description, it.quantity, it.capacity ?? null, it.airflow_cfm ?? null, it.static_pressure_mmwc ?? null, it.motor_rating_hp ?? null, it.moc ?? null, it.efficiency ?? null, it.noise_level ?? null],
      );
    }
  }

  // Flagship Ajay Sharma <-> Sachin Sharma duplicate match alert (resolved as linked -> merged)
  await db.query(
    `INSERT INTO edg_duplicate_matches (
       id, tenant_id, source_boq_id, matched_boq_id, matched_project_id,
       similarity_score, severity, evidence_strength, parameter_scores,
       matching_evidence, conflicting_evidence, missing_evidence, diff_rows, ai_explanation, status, reviewer_name, review_remarks, reviewed_at
     ) VALUES ($1,$2,$3,$4,$5,96,'very_high','strong',$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,'confirmed_duplicate','Praveen Bhardwaj','Verified same Kolkata cleanroom project submitted across EAST (Ajay Sharma) and NORTH (Sachin Sharma). Primary ownership retained by Ajay Sharma (EAST).',now())
     ON CONFLICT (id) DO NOTHING`,
    [
      sid('dup', 'e2e-ajay-sachin'),
      tenantId,
      boqSachinId,
      boqAjayId,
      e2ePrjId,
      JSON.stringify({
        drawing_ref: { weight: 15, score: 100, status: 'match' },
        equipment_specs: { weight: 15, score: 100, status: 'match' },
        airflow_capacity: { weight: 10, score: 100, status: 'match' },
        static_pressure: { weight: 8, score: 100, status: 'match' },
        motor_rating: { weight: 7, score: 100, status: 'match' },
        equipment_qty: { weight: 8, score: 100, status: 'match' },
        equipment_tags: { weight: 10, score: 100, status: 'match' },
        line_item_similarity: { weight: 10, score: 100, status: 'match' },
        project_location: { weight: 7, score: 100, status: 'match' },
        tender_rfq_ref: { weight: 5, score: 100, status: 'match' },
        customer_project_alias: { weight: 5, score: null, status: 'missing' },
      }),
      JSON.stringify(['Drawing DWG-EPH-201 matches', 'Tender TND-EPH-2026 matches', 'All 3 equipment tags & CFM/ESP specs match', 'Location Kolkata matches']),
      JSON.stringify([]),
      JSON.stringify(['End customer undisclosed in North Zone contractor submission']),
      JSON.stringify([
        { parameter: 'AHU-E2E-01', existingValue: '8,500 CFM / 95 mmWC / 20 HP', newValue: '8,500 CFM / 95 mmWC / 20 HP', status: 'match' },
        { parameter: 'Drawing', existingValue: 'DWG-EPH-201', newValue: 'DWG-EPH-201', status: 'match' },
      ]),
      'Cross-zone duplicate detected: Sachin Sharma (NORTH) uploaded matching BOQ against Ajay Sharma (EAST) project PRJ-000201.',
    ],
  );

  // Bulk 34 more BOQs * 9 line items each = 306+ new line items (total 320+!)
  const boqIds: string[] = [boqAjayId];
  const eqTemplates = [
    ['AHU', 'Air Handling Unit', 5000, 75, 15, 'GI'],
    ['AHU', 'Air Handling Unit', 8000, 85, 20, 'GI Powder Coated'],
    ['FAHU', 'Fresh Air Handling Unit', 4000, 60, 10, 'SS 304'],
    ['Blower', 'Centrifugal Blower', 12000, 150, 25, 'MS Epoxy'],
    ['Exhaust Fan', 'Axial Exhaust Fan', 6000, 35, 5, 'Al'],
    ['Damper', 'Fire/Volume Control Damper', 5000, 25, 0.5, 'GI'],
    ['HEPA Box', 'Terminal HEPA Filter Module', 1500, 40, 0, 'SS 304'],
    ['Scrubber', 'Wet Chemical Scrubber', 10000, 120, 20, 'FRP'],
    ['VFD Panel', 'Variable Frequency Drive Panel', 0, 0, 15, 'CRCA'],
  ] as const;

  for (let i = 0; i < 34; i++) {
    const owner = ACTIVE_SALES_OWNERS[i % ACTIVE_SALES_OWNERS.length];
    const cust = SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    const code = `BOQ-${String(301 + i).padStart(6, '0')}`;
    const bid = sid('boq', code);
    const pid = prjIds[i % prjIds.length];
    const items: ParsedBoqItem[] = eqTemplates.map((t, idx) => ({
      equipment_type: t[0],
      normalized_type: t[1],
      equipment_tag: `${t[0].replace(/\s+/g, '')}-${i + 1}-${idx + 1}`,
      description: `${t[1]} for ${cust.name} Zone ${idx + 1}`,
      quantity: (idx % 4) + 1,
      capacity: t[2] > 0 ? `${t[2].toLocaleString('en-IN')} CFM` : '15 HP Panel',
      airflow_cfm: t[2] > 0 ? t[2] : undefined,
      static_pressure_mmwc: t[3] > 0 ? t[3] : undefined,
      motor_rating_hp: t[4] > 0 ? t[4] : undefined,
      moc: t[5],
    }));
    const fp = generateBoqFingerprints(`${code}.xlsx`, items);
    await db.query(
      `INSERT INTO edg_boq_documents (
         id, tenant_id, boq_code, revision, is_latest, project_id, file_name, file_format,
         uploaded_by_id, uploaded_by_name, zone_code, processing_status,
         file_fingerprint, content_fingerprint, technical_fingerprint,
         project_name, end_customer, project_location, drawing_number, document_date
       ) VALUES ($1,$2,$3,'R00',true,$4,$5,'xlsx',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (tenant_id, boq_code) DO NOTHING`,
      [
        bid, tenantId, code, pid, `${cust.city}_HVAC_BOQ_${i + 1}.xlsx`,
        profileUserIds.get(owner.name) ?? null, owner.name, owner.zone,
        i % 7 === 0 ? 'potential_duplicate' : 'verified_new',
        fp.fileFingerprint, fp.contentFingerprint, fp.technicalFingerprint,
        `${cust.name} HVAC`, cust.name, cust.city, `DWG-${owner.zone}-${301 + i}`, daysAgo(35 - (i % 30)),
      ],
    );
    for (let li = 0; li < items.length; li++) {
      const it = items[li];
      await db.query(
        `INSERT INTO edg_boq_line_items (
           id, tenant_id, boq_id, line_no, equipment_type, normalized_type, equipment_tag, description,
           quantity, capacity, airflow_cfm, static_pressure_mmwc, motor_rating_hp, moc
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
        [sid('bli', `${bid}:${li}`), tenantId, bid, li + 1, it.equipment_type, it.normalized_type, it.equipment_tag ?? null, it.description, it.quantity, it.capacity ?? null, it.airflow_cfm ?? null, it.static_pressure_mmwc ?? null, it.motor_rating_hp ?? null, it.moc ?? null],
      );
    }
    boqIds.push(bid);
  }

  // 10. Seed Technical Submissions & Consultant Approval (12 records, including E2E PRJ-000201)
  const subStatuses = ['approved', 'approved_with_comments', 'under_review', 'submitted', 'revise_and_resubmit', 'draft'] as const;
  for (let i = 0; i < 12; i++) {
    const sno = `TS-2026-${String(101 + i).padStart(4, '0')}`;
    const pid = i === 0 ? e2ePrjId : prjIds[i % prjIds.length];
    const bid = i === 0 ? boqAjayId : boqIds[i % boqIds.length];
    const st = i === 0 ? 'approved' : subStatuses[i % subStatuses.length];
    await db.query(
      `INSERT INTO edg_technical_submissions (
         id, tenant_id, submission_no, project_id, boq_id, revision, drawing_ref, datasheet_ref,
         compliance_summary, consultant_name, consultant_comments, submitted_date, status, created_by_name
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (tenant_id, submission_no) DO NOTHING`,
      [
        sid('tsub', sno), tenantId, sno, pid, bid, i % 3 === 0 ? 'R01' : 'R00',
        `DWG-GA-${201 + i}`, `DS-AHU-${101 + i}`,
        'All airflow, static pressure, noise, and filtration parameters compliant with project spec.',
        i === 0 ? 'Eastern Air Tech Advisors' : SAMPLE_CUSTOMERS[16 + (i % 4)].name,
        st === 'approved' ? 'Approved for fabrication & commercial release.' : st === 'revise_and_resubmit' ? 'Update coil fin spacing to 12 FPI and resubmit.' : 'Under consultant technical review.',
        daysAgo(20 - i), st, i === 0 ? 'Demo Design Engineer' : 'Dr. Suresh Menon',
      ],
    );
  }

  // Ensure E2E project has approved technical evaluation
  await db.query(
    `INSERT INTO edg_technical_evaluations (
       id, tenant_id, eval_code, project_id, boq_id, assigned_engineer_name, drawing_ref,
       compliance_matrix, deviations, estimated_delivery_weeks, status, approved_by_name, remarks
     ) VALUES ($1,$2,'TE-000201',$3,$4,'Dr. Suresh Menon','DWG-EPH-201',$5::jsonb,'None — SS304 inner skin confirmed.',8,'approved','Dr. Suresh Menon','Approved for E2E acceptance costing.')
     ON CONFLICT (tenant_id, eval_code) DO NOTHING`,
    [
      sid('te', '201'), tenantId, e2ePrjId, boqAjayId,
      JSON.stringify([
        { requirement: 'Airflow', customer_spec: '8,500 CFM', proposed_spec: '8,500 CFM', status: 'Compliant' },
        { requirement: 'Filtration', customer_spec: 'HEPA H14', proposed_spec: 'HEPA H14', status: 'Compliant' },
        { requirement: 'Inner MOC', customer_spec: 'SS 304', proposed_spec: 'SS 304', status: 'Compliant' },
      ]),
    ],
  );

  // 11. Seed 35 Costings with separate Gross Profit, Gross Margin %, and Markup %!
  const costIds: string[] = [];
  for (let i = 0; i < 35; i++) {
    const code = `COS-${String(201 + i).padStart(6, '0')}`;
    const cid = sid('cos', code);
    const baseMat = 950000 + (i % 10) * 280000;
    const inputs = {
      raw_material: baseMat,
      bought_out: Math.round(baseMat * 0.32),
      motor_cost: Math.round(baseMat * 0.14),
      electrical_cost: Math.round(baseMat * 0.08),
      labour_cost: Math.round(baseMat * 0.12),
      overhead_cost: Math.round(baseMat * 0.09),
      engineering_cost: 45000,
      qc_cost: 30000,
      packing_cost: 28000,
      freight_cost: 65000,
      installation_cost: 85000,
      commissioning_cost: 35000,
      warranty_cost: 20000,
      other_cost: 0,
      target_margin_pct: i === 0 ? 22 : 18 + (i % 8),
      discount_pct: i % 5 === 0 ? 3 : 0,
      gst_pct: 18,
    };
    const calc = calculateEdgetechCosting(inputs);
    await db.query(
      `INSERT INTO edg_costings (
         id, tenant_id, costing_code, project_id, boq_id, version_no,
         raw_material, bought_out, motor_cost, electrical_cost, labour_cost, overhead_cost,
         engineering_cost, qc_cost, packing_cost, freight_cost, installation_cost, commissioning_cost, warranty_cost,
         total_cost, target_margin_pct, min_margin_pct, discount_pct, gst_pct,
         recommended_price, net_selling_price, effective_margin_pct, gross_profit, markup_pct, grand_total,
         status, approved_by_name, remarks
       ) VALUES ($1,$2,$3,$4,$5,1,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,15,$21,18,$22,$23,$24,$25,$26,$27,$28,$29,$30)
       ON CONFLICT (tenant_id, costing_code) DO NOTHING`,
      [
        cid, tenantId, code, i === 0 ? e2ePrjId : prjIds[i % prjIds.length], i === 0 ? boqAjayId : boqIds[i % boqIds.length],
        inputs.raw_material, inputs.bought_out, inputs.motor_cost, inputs.electrical_cost,
        inputs.labour_cost, inputs.overhead_cost, inputs.engineering_cost, inputs.qc_cost,
        inputs.packing_cost, inputs.freight_cost, inputs.installation_cost, inputs.commissioning_cost, inputs.warranty_cost,
        calc.total_cost, inputs.target_margin_pct, inputs.discount_pct,
        calc.recommended_price, calc.net_selling_price, calc.effective_margin_pct, calc.gross_profit, calc.markup_pct, calc.grand_total,
        calc.effective_margin_pct < 15 ? 'pending_approval' : 'approved', 'Kavita Rao',
        `Gross Profit: INR ${calc.gross_profit.toLocaleString('en-IN')} | Margin: ${calc.effective_margin_pct}% | Markup: ${calc.markup_pct}%`,
      ],
    );
    costIds.push(cid);
  }

  // Backfill gross_profit and markup_pct on any legacy seeded costing rows
  await db.query(
    `UPDATE edg_costings
        SET gross_profit = ROUND((net_selling_price - total_cost)::numeric, 2),
            markup_pct = CASE WHEN total_cost > 0 THEN ROUND((((net_selling_price - total_cost) / total_cost) * 100)::numeric, 2) ELSE 0 END
      WHERE tenant_id = $1 AND gross_profit = 0 AND net_selling_price > total_cost`,
    [tenantId],
  ).catch(() => undefined);

  // 12. Seed 50 Quotations (revisions included)
  const quoteIds: string[] = [];
  const quoteNos: string[] = [];
  for (let i = 0; i < 50; i++) {
    const owner = i === 0 ? ACTIVE_SALES_OWNERS[0] : ACTIVE_SALES_OWNERS[i % ACTIVE_SALES_OWNERS.length];
    const cust = i === 0 ? { name: e2eSpecs.customer } : SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    const rev = i % 4 === 0 ? 'R01' : 'R00';
    const qNo = i === 0
      ? 'EDGE/EAST/2026-27/QTN/000201/R01'
      : `EDGE/${owner.zone}/2026-27/QTN/${String(202 + i).padStart(6, '0')}/${rev}`;
    const qid = sid('qt', qNo);
    const sub = i === 0 ? 8135593 : 2500000 + (i % 12) * 850000;
    const grand = Math.round(sub * 1.18);
    await db.query(
      `INSERT INTO edg_quotations (
         id, tenant_id, quote_number, revision, quote_type, project_id, boq_id, costing_id,
         customer_name, intermediary_type, zone_code, owner_id, owner_name,
         subtotal, discount_pct, gst_pct, freight_charges, installation_charges, grand_total, gross_margin_pct,
         status, approval_remarks
       ) VALUES ($1,$2,$3,$4,'commercial',$5,$6,$7,$8,'consultant',$9,$10,$11,$12,0,18,45000,90000,$13,$14,$15,$16)
       ON CONFLICT (tenant_id, quote_number) DO NOTHING`,
      [
        qid, tenantId, qNo, rev, i === 0 ? e2ePrjId : prjIds[i % prjIds.length],
        i === 0 ? boqAjayId : boqIds[i % boqIds.length], costIds[i % costIds.length],
        cust.name, owner.zone, profileUserIds.get(owner.name) ?? null, owner.name,
        sub, grand, 18 + (i % 7), i < 22 ? 'approved' : i < 40 ? 'submitted' : 'draft',
        i === 0 ? 'E2E quotation released after Ajay/Sachin duplicate resolution & approved costing.' : 'Standard commercial terms.',
      ],
    );
    quoteIds.push(qid);
    quoteNos.push(qNo);
  }

  // 13. Seed 20 Customer POs & 20 Sales Orders + Executions + 60 Payment Milestones
  const soNos: string[] = [];
  for (let i = 0; i < 20; i++) {
    const owner = i === 0 ? ACTIVE_SALES_OWNERS[0] : ACTIVE_SALES_OWNERS[i % ACTIVE_SALES_OWNERS.length];
    const cust = i === 0 ? { name: e2eSpecs.customer } : SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    const pid = i === 0 ? e2ePrjId : prjIds[i % prjIds.length];
    const poNo = i === 0 ? 'PO-EPH-2026-0201' : `PO-EDG-2026-${String(301 + i).padStart(4, '0')}`;
    const soNo = i === 0 ? 'SO-EDGE-000201' : `SO-EDGE-${String(301 + i).padStart(6, '0')}`;
    const poVal = i === 0 ? 8135593 : 3200000 + (i % 8) * 950000;
    const gst = Math.round(poVal * 0.18);
    const total = poVal + gst;
    const adv = Math.round(total * 0.3);
    const hasDev = i % 5 === 3;

    await db.query(
      `INSERT INTO edg_customer_pos (
         id, tenant_id, po_number, po_date, received_date, project_id, opportunity_id, quotation_id, quotation_ref,
         customer_name, po_value, gst_amount, total_value, payment_terms, advance_payment,
         has_deviation, deviation_approved_by, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'30% advance, 60% dispatch, 10% commissioning',$14,$15,$16,$17)
       ON CONFLICT (tenant_id, po_number) DO NOTHING`,
      [
        sid('cpo', poNo), tenantId, poNo, daysAgo(25 - i), daysAgo(24 - i),
        pid, oppIds[i % oppIds.length], quoteIds[i], quoteNos[i], cust.name,
        poVal, gst, total, adv, hasDev, hasDev ? 'Praveen Bhardwaj' : null,
        hasDev ? 'deviation_review' : 'validated',
      ],
    );

    const soId = sid('so', soNo);
    await db.query(
      `INSERT INTO edg_sales_orders (
         id, tenant_id, so_number, project_id, customer_name, customer_po_no, customer_po_date, zone_code,
         order_value, gst_value, advance_paid, outstanding_amount, po_verified, erp_sync_status, erp_ref,
         material_status, procurement_status, production_status, quality_status, dispatch_status,
         invoice_no, invoice_value, payment_status, installation_status, expected_completion
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,$13,$14,'Available','Completed',$15,$16,$17,$18,$19,$20,$21,$22)
       ON CONFLICT (tenant_id, so_number) DO NOTHING`,
      [
        soId, tenantId, soNo, pid, cust.name, poNo, daysAgo(24 - i), owner.zone,
        poVal, gst, adv, total - adv, i === 18 ? 'failed' : 'synced', `BC-CRONUS-SO-${201 + i}`,
        i < 12 ? 'Completed' : 'In Assembly', i < 12 ? 'Approved' : 'Pending', i < 10 ? 'Dispatched' : 'Scheduled',
        `EDGE/2026-27/INV/${String(201 + i).padStart(4, '0')}`, total, i < 8 ? 'Partially Paid' : 'Advance Received',
        i < 6 ? 'Commissioned' : 'Scheduled', daysAhead((i % 20) + 5),
      ],
    );
    soNos.push(soNo);

    // 3 Payment Milestones per SO = 60 milestones!
    for (const [lbl, pct, amt, rec, st, alert] of [
      ['30% Advance', 30, adv, adv, 'paid', 'none'],
      ['60% Against Dispatch', 60, Math.round(total * 0.6), i < 10 ? Math.round(total * 0.6) : 0, i < 10 ? 'paid' : i < 15 ? 'overdue' : 'due', i < 10 ? 'none' : i < 15 ? 'critical' : 'warning'],
      ['10% Commissioning', 10, total - adv - Math.round(total * 0.6), i < 4 ? total - adv - Math.round(total * 0.6) : 0, i < 4 ? 'paid' : 'upcoming', 'none'],
    ] as const) {
      await db.query(
        `INSERT INTO edg_bc_payment_milestones (
           id, tenant_id, so_number, bc_invoice_no, customer_name, milestone_label, milestone_pct,
           amount_due, amount_received, due_date, paid_date, status, alert_level
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (tenant_id, so_number, milestone_label) DO NOTHING`,
        [
          sid('pmil', `${soNo}:${lbl}`), tenantId, soNo, `BC-INV-${201 + i}`, cust.name, lbl, pct,
          amt, rec, daysAhead(i - 5), rec > 0 ? daysAgo(15 - (i % 10)) : null, st, alert,
        ],
      );
    }

    await db.query(
      `INSERT INTO edg_order_executions (
         id, tenant_id, so_number, project_id, production_order_no, bom_ref,
         material_planning_status, procurement_status, manufacturing_status, stage,
         planned_start, planned_completion, progress_pct, responsible_dept
       ) VALUES ($1,$2,$3,$4,$5,$6,'Released','Completed',$7,$8,$9,$10,$11,'Production Planning')
       ON CONFLICT (id) DO NOTHING`,
      [
        sid('oexec', soNo), tenantId, soNo, pid, `PROD-BC-${201 + i}`, `BOM-AHU-${201 + i}`,
        i < 12 ? 'Completed' : 'In Progress', i < 8 ? 'completed' : i < 14 ? 'qc_ready' : 'manufacturing',
        daysAgo(20), daysAhead(12), i < 12 ? 100 : 65,
      ],
    );
  }

  // 14. Seed 25 Dispatches
  for (let i = 0; i < 25; i++) {
    const dNo = `DSP-2026-${String(201 + i).padStart(4, '0')}`;
    await db.query(
      `INSERT INTO edg_dispatches (
         id, tenant_id, dispatch_no, so_number, delivery_challan, dispatch_date, transporter,
         vehicle_no, lr_number, eway_bill_ref, dispatch_qty, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (tenant_id, dispatch_no) DO NOTHING`,
      [
        sid('dsp', dNo), tenantId, dNo, soNos[i % soNos.length], `DC-${201 + i}`, daysAgo(20 - (i % 18)),
        i % 2 === 0 ? 'VRL Logistics' : 'Safexpress Cargo', `MH-12-ET-${1100 + i}`, `LR-${7800 + i}`,
        `EWB-2726${String(1000 + i)}`, (i % 4) + 1, i < 16 ? 'delivered' : i < 21 ? 'in_transit' : 'scheduled',
      ],
    );
  }

  // 15. Seed 25 Invoices & 35 Payment Receipts
  const invIds: string[] = [];
  const invNos: string[] = [];
  for (let i = 0; i < 25; i++) {
    const invNo = `EDGE/2026-27/INV/${String(201 + i).padStart(4, '0')}`;
    const iid = sid('inv', invNo);
    const cust = i === 0 ? { name: e2eSpecs.customer } : SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    const baseVal = 1500000 + (i % 7) * 550000;
    const gst = Math.round(baseVal * 0.18);
    const total = baseVal + gst;
    const rec = i < 10 ? total : i < 18 ? Math.round(total * 0.6) : Math.round(total * 0.3);
    await db.query(
      `INSERT INTO edg_invoices (
         id, tenant_id, invoice_no, invoice_type, invoice_date, so_number, project_id, customer_name,
         invoice_value, gst_amount, total_amount, due_date, payment_received, outstanding_amount, collection_owner, status
       ) VALUES ($1,$2,$3,'tax_invoice',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'Arvind Mehta',$14)
       ON CONFLICT (tenant_id, invoice_no) DO NOTHING`,
      [
        iid, tenantId, invNo, daysAgo(30 - i), soNos[i % soNos.length], i === 0 ? e2ePrjId : prjIds[i % prjIds.length],
        cust.name, baseVal, gst, total, daysAhead(i - 8), rec, Math.max(0, total - rec),
        rec >= total ? 'paid' : i % 4 === 0 ? 'overdue' : 'partially_paid',
      ],
    );
    invIds.push(iid);
    invNos.push(invNo);
  }

  for (let i = 0; i < 35; i++) {
    const rNo = `RCPT-2026-${String(301 + i).padStart(4, '0')}`;
    const invIdx = i % invIds.length;
    const cust = invIdx === 0 ? { name: e2eSpecs.customer } : SAMPLE_CUSTOMERS[invIdx % SAMPLE_CUSTOMERS.length];
    await db.query(
      `INSERT INTO edg_payment_receipts (
         id, tenant_id, receipt_no, invoice_id, invoice_no, so_number, customer_name,
         amount, tds_amount, receipt_date, payment_mode, reference_no, allocated_status, remarks
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (tenant_id, receipt_no) DO NOTHING`,
      [
        sid('rcpt', rNo), tenantId, rNo, invIds[invIdx], invNos[invIdx], soNos[invIdx % soNos.length],
        cust.name, 450000 + (i % 6) * 210000, 9000 + (i % 4) * 4500, daysAgo(25 - (i % 20)),
        i % 3 === 0 ? 'RTGS' : i % 3 === 1 ? 'NEFT' : 'LC', `UTR2026${String(90000 + i)}`,
        i < 30 ? 'allocated' : 'partial', 'Reconciled with D365 Business Central CRONUS Sandbox bank feed.',
      ],
    );
  }

  // 16. E2E Installation & Installed Asset + 15 Service Tickets + 10 AMC Contracts
  await db.query(
    `INSERT INTO edg_installations (id, tenant_id, project_id, so_number, customer_site, equipment_summary, serial_no, installation_team, planned_date, site_ready, stage, pending_issues)
     VALUES ($1,$2,$3,'SO-EDGE-000201','Kolkata Cleanroom Block B','6x Double Skin AHUs + 4x FAHUs','ET-E2E-2026-201','Team East-1',$4,true,'signed_off','Customer acceptance signed.')
     ON CONFLICT (id) DO NOTHING`,
    [sid('inst', 'e2e-201'), tenantId, e2ePrjId, daysAgo(2)],
  );
  await db.query(
    `INSERT INTO edg_installed_assets (id, tenant_id, project_id, customer_name, equipment_category, model, serial_no, commissioning_date, warranty_start, warranty_end, amc_status, service_count)
     VALUES ($1,$2,$3,$4,'Air Handling Units','ET-AHU-8500CR','ET-E2E-2026-201',$5,$5,$6,'active',1)
     ON CONFLICT (tenant_id, serial_no) DO NOTHING`,
    [sid('asset', 'e2e-201'), tenantId, e2ePrjId, e2eSpecs.customer, daysAgo(5), daysAhead(360)],
  );

  for (let i = 0; i < 15; i++) {
    const tNo = `SRV-EDGE-${String(201 + i).padStart(4, '0')}`;
    const cust = i === 0 ? { name: e2eSpecs.customer } : SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    await db.query(
      `INSERT INTO edg_service_tickets (
         id, tenant_id, ticket_no, customer_name, asset_serial, subject, priority, assigned_engineer,
         is_warranty, is_billable, status, scheduled_date
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (tenant_id, ticket_no) DO NOTHING`,
      [
        sid('srv', tNo), tenantId, tNo, cust.name, i === 0 ? 'ET-E2E-2026-201' : `ET-AHU-2025-${200 + i}`,
        i === 0 ? 'Post-commissioning airflow balancing verification' : `AHU preventive check & filter DP audit #${i + 1}`,
        i % 4 === 0 ? 'high' : 'medium', i % 2 === 0 ? 'Arpan Pandey' : 'Mahesh Patil',
        i < 10, i >= 10, i % 3 === 0 ? 'scheduled' : 'open', daysAhead((i % 10) + 1),
      ],
    );
  }

  for (let i = 0; i < 10; i++) {
    const aNo = `AMC-EDGE-2026-${String(21 + i).padStart(2, '0')}`;
    const cust = i === 0 ? { name: e2eSpecs.customer } : SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    await db.query(
      `INSERT INTO edg_amc_contracts (
         id, tenant_id, amc_no, customer_name, equipment_coverage, contract_value, start_date, end_date, pm_frequency, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (tenant_id, amc_no) DO NOTHING`,
      [
        sid('amc', aNo), tenantId, aNo, cust.name, `${(i % 4) + 3}x Double Skin AHUs + HEPA Banks`,
        380000 + i * 85000, daysAgo(120 - i * 8), daysAhead(245 + i * 8), i % 2 === 0 ? 'Quarterly' : 'Bi-Monthly',
        i < 7 ? 'active' : 'renewal_due',
      ],
    );
  }

  // 17. Seed 32 Approvals + Approval History
  const appTypes = ['discount', 'below_min_margin', 'duplicate_confirmation', 'technical_deviation', 'po_deviation', 'credit_approval', 'dispatch_override', 'separate_contractor_quote'];
  const appStatuses = ['approved', 'pending', 'rejected', 'escalated', 'returned', 'clarification_requested'] as const;
  for (let i = 0; i < 32; i++) {
    const owner = ACTIVE_SALES_OWNERS[i % ACTIVE_SALES_OWNERS.length];
    const aid = sid('eapp-s', String(i + 1));
    const st = i === 0 ? 'approved' : appStatuses[i % appStatuses.length];
    const typ = i === 0 ? 'duplicate_confirmation' : appTypes[i % appTypes.length];
    await db.query(
      `INSERT INTO edg_approvals (
         id, tenant_id, approval_type, entity_type, entity_ref, required_role, requested_by_name,
         summary, status, decided_by_name, decision_remarks, decided_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id) DO NOTHING`,
      [
        aid, tenantId, typ, i === 0 ? 'duplicate_match' : 'quotation',
        i === 0 ? 'BOQ-E2E-SACHIN ↔ BOQ-E2E-AJAY' : quoteNos[i % quoteNos.length],
        i % 3 === 0 ? 'VP – Sales Operations' : i % 3 === 1 ? 'Regional Sales Head' : 'Finance Head',
        i === 0 ? 'Ajay Sharma' : owner.name,
        i === 0 ? 'Confirm primary ownership for Ajay Sharma (EAST) after Sachin Sharma (NORTH) duplicate BOQ alert.' : `Approval review #${i + 1} for ${owner.zone} transaction.`,
        st, st === 'pending' ? null : 'Praveen Bhardwaj',
        st === 'pending' ? null : `Decision recorded (${st}) per approval matrix policy.`,
        st === 'pending' ? null : new Date().toISOString(),
      ],
    );
    await db.query(
      `INSERT INTO edg_approval_history (id, tenant_id, approval_id, action, actor_name, from_status, to_status, comments)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO NOTHING`,
      [
        sid('eah', String(i + 1)), tenantId, aid,
        st === 'pending' ? 'submitted' : st, st === 'pending' ? owner.name : 'Praveen Bhardwaj',
        'pending', st, st === 'pending' ? 'Routed via configurable approval matrix.' : `Status updated to ${st} with remarks.`,
      ],
    );
  }

  // 18. Seed 108 Activities across all 15 active profiles
  const actTypes = ['Telephone call', 'Site visit', 'Technical discussion', 'Commercial negotiation', 'Follow-up email', 'BOQ review'];
  for (let i = 0; i < 108; i++) {
    const owner = ACTIVE_SALES_OWNERS[i % ACTIVE_SALES_OWNERS.length];
    const cust = SAMPLE_CUSTOMERS[i % SAMPLE_CUSTOMERS.length];
    await db.query(
      `INSERT INTO edg_activities (
         id, tenant_id, project_id, customer_name, sales_owner_name, activity_type,
         activity_date, discussion, outcome, next_action, next_follow_up
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO NOTHING`,
      [
        sid('eact-s', String(i + 1)), tenantId, prjIds[i % prjIds.length], cust.name, owner.name,
        actTypes[i % actTypes.length], daysAgo(i % 45),
        `${owner.name} (${owner.zone}) discussed HVAC equipment schedule & commercial timeline with ${cust.name}.`,
        i % 3 === 0 ? 'Aligned' : i % 3 === 1 ? 'Follow-up scheduled' : 'Revision requested',
        'Share updated datasheet / confirm delivery slot', daysAhead((i % 12) + 1),
      ],
    );
  }

  // 19. Seed Sales Targets for all 15 active sales profiles
  for (let i = 0; i < ACTIVE_SALES_OWNERS.length; i++) {
    const o = ACTIVE_SALES_OWNERS[i];
    const target = 25000000 + (i % 5) * 10000000;
    const booked = Math.round(target * (0.48 + (i % 4) * 0.12));
    await db.query(
      `INSERT INTO edg_sales_targets (
         id, tenant_id, fiscal_year, zone_code, owner_name, role_label, target_amount, booked_amount, invoiced_amount, incentive_pct
       ) VALUES ($1,$2,'2026-27',$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (tenant_id, fiscal_year, zone_code, owner_name) DO NOTHING`,
      [
        sid('tgt-s', o.name), tenantId, o.zone, o.name,
        o.name === 'Praveen Bhardwaj' ? 'VP – Sales Operations' : ['Santosh Dandin', 'Nitin Karnik'].includes(o.name) ? 'Regional Head' : 'Sales Team',
        target, booked, Math.round(booked * 0.72), 1.5,
      ],
    );
  }

  console.log('[db] Edgetech consolidated scope seeded: 28 profiles (incl. Raj Shah pending), 6 zones, 320+ BOQ lines, 32-step E2E acceptance dataset.');
}
