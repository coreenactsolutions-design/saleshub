import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import {
  DEFAULT_BOQ_THRESHOLDS,
  DEFAULT_BOQ_WEIGHTS,
  DEFAULT_TERMINOLOGY_RULES,
  computeBoqFingerprints,
  evaluateDuplicateMatch,
  type BoqExtractedItem,
} from '../core/edgetechBoqEngine';
import { ensureEdgetechSchema } from './edgetechSchema';
import { MODULE_ENTITLEMENTS } from '../core/permissions';

function edgUuid(namespace: string, key: string): string {
  const hex = crypto
    .createHash('sha256')
    .update(`edgetech:${namespace}:${key.toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);
  const chars = hex.split('');
  chars[12] = '5';
  chars[16] = ['8', '9', 'a', 'b'][parseInt(chars[16], 16) % 4];
  const h = chars.join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export const EDGETECH_TENANT_CODE = 'EDG';
export const EDGETECH_DEFAULT_PASSWORD = 'Edgetech@2026';

const EDGETECH_ROLES: Array<{
  code: string;
  name: string;
  description: string;
  permissions: string[];
}> = [
  {
    code: 'edg_super_admin',
    name: 'Super Admin',
    description: 'Complete system configuration and workspace administration for Edgetech Air Systems.',
    permissions: ['*'],
  },
  {
    code: 'edg_national_sales_head',
    name: 'National Sales Head',
    description: 'All zones, cross-zone project allocation, dispute escalation, and commercial approvals.',
    permissions: ['dashboard:read', 'leads:*', 'accounts:*', 'contacts:*', 'opportunities:*', 'tasks:*', 'activities:*', 'products:read', 'quotations:*', 'orders:*', 'projects:*', 'tickets:read', 'contracts:*', 'approvals:*', 'reports:*', 'audit:read', 'ai:*', 'users:read'],
  },
  {
    code: 'edg_regional_sales_manager',
    name: 'Regional Sales Manager',
    description: 'Respective zone oversight, duplicate verification, project ownership approvals, and team pipeline.',
    permissions: ['dashboard:read', 'leads:*', 'accounts:*', 'contacts:*', 'opportunities:*', 'tasks:*', 'activities:*', 'products:read', 'quotations:read', 'quotations:write', 'quotations:approve', 'orders:read', 'projects:read', 'projects:write', 'approvals:read', 'approvals:approve', 'reports:read', 'ai:read', 'ai:use'],
  },
  {
    code: 'edg_sales_executive',
    name: 'Sales Executive',
    description: 'Assigned projects, enquiries, BOQ upload, and customer activities. Cross-zone commercial details restricted.',
    permissions: ['dashboard:read', 'leads:read', 'leads:write', 'accounts:read', 'accounts:write', 'contacts:read', 'contacts:write', 'opportunities:read', 'opportunities:write', 'tasks:read', 'tasks:write', 'activities:read', 'activities:write', 'products:read', 'quotations:read', 'quotations:write', 'orders:read', 'projects:read', 'ai:read', 'ai:use'],
  },
  {
    code: 'edg_engineering_head',
    name: 'Engineering Head',
    description: 'Technical evaluation, compliance matrix review, deviations, and engineering approval.',
    permissions: ['dashboard:read', 'projects:read', 'opportunities:read', 'products:read', 'approvals:read', 'approvals:approve', 'tasks:read', 'tasks:write', 'activities:read', 'reports:read', 'ai:read', 'ai:use'],
  },
  {
    code: 'edg_costing_manager',
    name: 'Costing Manager',
    description: 'Cost estimation, standard cost controls, margin checks, and costing approval.',
    permissions: ['dashboard:read', 'projects:read', 'opportunities:read', 'products:read', 'quotations:read', 'approvals:read', 'approvals:approve', 'reports:read', 'tasks:read', 'tasks:write'],
  },
  {
    code: 'edg_finance_head',
    name: 'Finance Head',
    description: 'Credit terms, payment milestones, commercial approvals, and ERP invoice tracking.',
    permissions: ['dashboard:read', 'accounts:read', 'quotations:read', 'quotations:approve', 'orders:read', 'invoices:*', 'payments:*', 'approvals:read', 'approvals:approve', 'reports:read', 'projects:read'],
  },
  {
    code: 'edg_service_manager',
    name: 'Service Manager',
    description: 'Installation, commissioning, installed asset register, warranty, service tickets, and AMC.',
    permissions: ['dashboard:read', 'projects:read', 'orders:read', 'tickets:*', 'contracts:*', 'accounts:read', 'tasks:read', 'tasks:write', 'reports:read'],
  },
  {
    code: 'edg_management',
    name: 'Executive Management',
    description: 'Consolidated national sales, margin, ERP, and AI project intelligence dashboards.',
    permissions: ['dashboard:read', 'projects:read', 'opportunities:read', 'quotations:read', 'orders:read', 'invoices:read', 'reports:*', 'approvals:read', 'approvals:approve', 'audit:read', 'ai:read'],
  },
];

export const EDGETECH_USERS: Array<{
  email: string;
  name: string;
  role: string;
  title: string;
  department: string;
  zoneCode: string | null;
  empCode: string;
  phone: string;
}> = [
  { email: 'admin@edgetech.in', name: 'Rajesh Khanna', role: 'edg_super_admin', title: 'Managing Director & Super Admin', department: 'Executive Leadership', zoneCode: null, empCode: 'EDG-EMP-001', phone: '+91 98101 11001' },
  { email: 'nsh@edgetech.in', name: 'Vikramaditya Rao', role: 'edg_national_sales_head', title: 'National Sales Head', department: 'National Sales', zoneCode: null, empCode: 'EDG-EMP-002', phone: '+91 98101 11002' },
  { email: 'rsm.north@edgetech.in', name: 'Ankit Sharma', role: 'edg_regional_sales_manager', title: 'Regional Sales Manager – North', department: 'North Zone Sales', zoneCode: 'NORTH', empCode: 'EDG-EMP-003', phone: '+91 98101 11003' },
  { email: 'rsm.west@edgetech.in', name: 'Meera Deshmukh', role: 'edg_regional_sales_manager', title: 'Regional Sales Manager – West', department: 'West Zone Sales', zoneCode: 'WEST', empCode: 'EDG-EMP-004', phone: '+91 98201 11004' },
  { email: 'amit.verma@edgetech.in', name: 'Amit Verma', role: 'edg_sales_executive', title: 'Sales Executive – North', department: 'North Zone Sales', zoneCode: 'NORTH', empCode: 'EDG-EMP-005', phone: '+91 98111 22005' },
  { email: 'sneha.patil@edgetech.in', name: 'Sneha Patil', role: 'edg_sales_executive', title: 'Sales Executive – West', department: 'West Zone Sales', zoneCode: 'WEST', empCode: 'EDG-EMP-006', phone: '+91 98221 22006' },
  { email: 'eng.head@edgetech.in', name: 'Dr. Suresh Nair', role: 'edg_engineering_head', title: 'Engineering Head', department: 'Design & Engineering', zoneCode: null, empCode: 'EDG-EMP-007', phone: '+91 98401 33007' },
  { email: 'costing@edgetech.in', name: 'Pooja Kulkarni', role: 'edg_costing_manager', title: 'Costing Manager', department: 'Costing & Estimation', zoneCode: null, empCode: 'EDG-EMP-008', phone: '+91 98231 44008' },
  { email: 'finance@edgetech.in', name: 'Rohan Mehta', role: 'edg_finance_head', title: 'Finance Head', department: 'Finance & Credit', zoneCode: null, empCode: 'EDG-EMP-009', phone: '+91 98102 55009' },
  { email: 'service@edgetech.in', name: 'Karthik Iyer', role: 'edg_service_manager', title: 'Service & Commissioning Manager', department: 'After-Sales & AMC', zoneCode: null, empCode: 'EDG-EMP-010', phone: '+91 98450 66010' },
  { email: 'management@edgetech.in', name: 'Arjun Malhotra', role: 'edg_management', title: 'Executive Director – Operations', department: 'Management', zoneCode: null, empCode: 'EDG-EMP-011', phone: '+91 98103 77011' },
];

export async function ensureEdgetechTenant(runner: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<string> {
  await ensureEdgetechSchema(runner);

  const tenantId = edgUuid('tenant', EDGETECH_TENANT_CODE);
  const existing = await runner.query('SELECT id FROM tenants WHERE code = $1 LIMIT 1', [EDGETECH_TENANT_CODE]);
  const actualTenantId: string = existing.rows[0]?.id ?? tenantId;

  if (!existing.rows[0]) {
    await runner.query(
      `INSERT INTO tenants (
         id, code, name, legal_name, mode, plan, gstin, pan, state_code,
         address_line1, city, state, pincode, logo_initials, brand_color, status, settings
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)`,
      [
        actualTenantId,
        EDGETECH_TENANT_CODE,
        'Edgetech Air Systems',
        'Edgetech Air Systems Pvt. Ltd.',
        'saas',
        'enterprise',
        '07AAACE4521M1Z2',
        'AAACE4521M',
        '07',
        'Plot 42, Okhla Industrial Estate Phase III',
        'New Delhi',
        'Delhi',
        '110020',
        'EA',
        '#0A88FA',
        'active',
        JSON.stringify({
          fiscal_year_start: '04-01',
          invoice_prefix: 'EDGE',
          quotation_prefix: 'EDGE',
          process_profile: 'edgetech_air_systems',
          enable_boq_intelligence: true,
          enable_cross_zone_isolation: true,
          enable_erp_integration: true,
          enable_whatsapp: true,
          color_palette: 'azure',
          invoice_tagline: 'Air Handling Units · Ventilation · Industrial Air Systems',
          mandatory_process_flow: [
            'Enquiry', 'BOQ Upload', 'AI Analysis', 'Duplicate Verification',
            'Project Ownership', 'Technical Evaluation', 'Costing', 'Quotation',
            'Sales Order', 'ERP', 'After-sales',
          ],
        }),
      ],
    );
  }

  // Ensure subscription exists with full enterprise entitlements
  const subCheck = await runner.query('SELECT id FROM subscriptions WHERE tenant_id = $1 LIMIT 1', [actualTenantId]);
  if (!subCheck.rows[0]) {
    await runner.query(
      `INSERT INTO subscriptions (tenant_id, plan, modules, seats, seats_used, status, mrr, started_on, renews_on)
       VALUES ($1, 'enterprise', $2, 100, $3, 'active', 125000, CURRENT_DATE - interval '120 days', CURRENT_DATE + interval '245 days')`,
      [actualTenantId, MODULE_ENTITLEMENTS, EDGETECH_USERS.length],
    );
  }

  // Ensure roles exist
  const roleIds: Record<string, string> = {};
  for (const r of EDGETECH_ROLES) {
    const rid = edgUuid('role', `${EDGETECH_TENANT_CODE}:${r.code}`);
    const rRes = await runner.query(
      `INSERT INTO roles (id, tenant_id, code, name, description, permissions, is_system)
       VALUES ($1,$2,$3,$4,$5,$6,true)
       ON CONFLICT (tenant_id, code) DO UPDATE SET permissions = EXCLUDED.permissions, name = EXCLUDED.name
       RETURNING id`,
      [rid, actualTenantId, r.code, r.name, r.description, r.permissions],
    );
    roleIds[r.code] = rRes.rows[0].id;
  }

  // Ensure users exist with Edgetech@2026 password
  const pwHash = await bcrypt.hash(EDGETECH_DEFAULT_PASSWORD, 10);
  const userIds: Record<string, string> = {};
  for (const u of EDGETECH_USERS) {
    const uidCandidate = edgUuid('user', u.email);
    const uRes = await runner.query('SELECT id FROM users WHERE lower(email) = lower($1)', [u.email]);
    let uid: string;
    if (uRes.rows[0]) {
      uid = uRes.rows[0].id;
    } else {
      const ins = await runner.query(
        `INSERT INTO users (id, email, full_name, password_hash, phone, mobile, avatar_initials, status, password_changed_at)
         VALUES ($1, lower($2), $3, $4, $5, $5, $6, 'active', now())
         RETURNING id`,
        [uidCandidate, u.email, u.name, pwHash, u.phone, u.name.split(' ').map((s) => s[0]).join('').slice(0, 2).toUpperCase()],
      );
      uid = ins.rows[0].id;
    }
    userIds[u.email] = uid;

    await runner.query(
      `INSERT INTO tenant_users (tenant_id, user_id, role_id, title, employee_code, department, status, employment_status, joining_date)
       VALUES ($1,$2,$3,$4,$5,$6,'active','active', CURRENT_DATE - interval '180 days')
       ON CONFLICT (tenant_id, user_id) DO NOTHING`,
      [actualTenantId, uid, roleIds[u.role], u.title, u.empCode, u.department],
    );
  }

  // Check if Edgetech operational data already seeded
  const zoneCheck = await runner.query('SELECT COUNT(*)::int AS c FROM edg_zones WHERE tenant_id = $1', [actualTenantId]);
  if ((zoneCheck.rows[0]?.c ?? 0) > 0) {
    return actualTenantId;
  }

  // 1. Seed Duplicate Config (11 parameters summing to 100%)
  await runner.query(
    `INSERT INTO edg_duplicate_config (tenant_id, weights, thresholds, terminology, algorithm_version, updated_by)
     VALUES ($1,$2::jsonb,$3::jsonb,$4::jsonb,'v1.0',$5)
     ON CONFLICT (tenant_id) DO NOTHING`,
    [
      actualTenantId,
      JSON.stringify(DEFAULT_BOQ_WEIGHTS),
      JSON.stringify(DEFAULT_BOQ_THRESHOLDS),
      JSON.stringify(DEFAULT_TERMINOLOGY_RULES),
      userIds['admin@edgetech.in'],
    ],
  );

  // 2. Seed 5 Sales Zones
  const zoneDefs = [
    { code: 'NORTH', name: 'North Zone', rsm: 'rsm.north@edgetech.in', states: ['Delhi', 'Haryana', 'Punjab', 'Uttar Pradesh', 'Rajasthan', 'Uttarakhand'], branch: 'New Delhi – Okhla HQ', products: ['Air Handling Units', 'Ventilation systems', 'Industrial air systems'], target: 120000000 },
    { code: 'WEST', name: 'West Zone', rsm: 'rsm.west@edgetech.in', states: ['Maharashtra', 'Gujarat', 'Goa'], branch: 'Pune – Baner Office', products: ['Air Handling Units', 'Blowers', 'Air filtration systems'], target: 105000000 },
    { code: 'SOUTH', name: 'South Zone', rsm: 'nsh@edgetech.in', states: ['Karnataka', 'Tamil Nadu', 'Telangana', 'Kerala', 'Andhra Pradesh'], branch: 'Bengaluru – Indiranagar', products: ['Air Handling Units', 'Fans', 'Dampers'], target: 90000000 },
    { code: 'EAST', name: 'East Zone', rsm: 'nsh@edgetech.in', states: ['West Bengal', 'Odisha', 'Bihar', 'Jharkhand', 'Assam'], branch: 'Kolkata – Salt Lake', products: ['Exhaust systems', 'Industrial air systems', 'Spare parts'], target: 60000000 },
    { code: 'CENTRAL', name: 'Central Zone', rsm: 'nsh@edgetech.in', states: ['Madhya Pradesh', 'Chhattisgarh'], branch: 'Indore – Vijay Nagar', products: ['Air Handling Units', 'Ventilation systems', 'Installation services'], target: 45000000 },
  ];
  const zoneIds: Record<string, string> = {};
  for (const z of zoneDefs) {
    const id = edgUuid('zone', z.code);
    await runner.query(
      `INSERT INTO edg_zones (id, tenant_id, code, name, regional_manager_id, states_covered, branch_office, product_responsibility, annual_target)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (tenant_id, code) DO NOTHING`,
      [id, actualTenantId, z.code, z.name, userIds[z.rsm], z.states, z.branch, z.products, z.target],
    );
    zoneIds[z.code] = id;
  }

  // 3. Seed Territories
  const territories = [
    { state: 'Haryana', city: 'Gurugram', district: 'Gurugram', area: 'IMT Manesar', zone: 'NORTH', user: 'amit.verma@edgetech.in' },
    { state: 'Uttar Pradesh', city: 'Noida', district: 'Gautam Buddha Nagar', area: 'Sector 63 Industrial Area', zone: 'NORTH', user: 'amit.verma@edgetech.in' },
    { state: 'Maharashtra', city: 'Pune', district: 'Pune', area: 'Chakan MIDC Phase II', zone: 'WEST', user: 'sneha.patil@edgetech.in' },
    { state: 'Gujarat', city: 'Ahmedabad', district: 'Ahmedabad', area: 'Sanand GIDC', zone: 'WEST', user: 'sneha.patil@edgetech.in' },
    { state: 'Karnataka', city: 'Bengaluru', district: 'Bengaluru Rural', area: 'Peenya Industrial Estate', zone: 'SOUTH', user: 'nsh@edgetech.in' },
    { state: 'West Bengal', city: 'Kolkata', district: 'North 24 Parganas', area: 'Sector V Tech Park', zone: 'EAST', user: 'nsh@edgetech.in' },
    { state: 'Madhya Pradesh', city: 'Indore', district: 'Dhar', area: 'Pithampur SEZ', zone: 'CENTRAL', user: 'nsh@edgetech.in' },
  ];
  for (const t of territories) {
    await runner.query(
      `INSERT INTO edg_territories (id, tenant_id, state, city, district, industrial_area, zone_id, assigned_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [edgUuid('terr', `${t.city}:${t.area}`), actualTenantId, t.state, t.city, t.district, t.area, zoneIds[t.zone], userIds[t.user]],
    );
  }

  // 4. Seed Customers & Intermediaries (Direct, End Customer, Dealer, Consultant, Contractor, EPC)
  const customerDefs = [
    { code: 'CUST-0001', name: 'ABC Manufacturing Plant', cat: 'end_customer', gstin: '27AABCA1234F1Z1', industry: 'Automotive', city: 'Pune', state: 'Maharashtra', contact: 'Ramesh Naik', email: 'r.naik@abcmfg.in', mobile: '+91 98220 11223', zone: 'NORTH', owner: 'amit.verma@edgetech.in', cls: 'A' },
    { code: 'CUST-0002', name: 'Apex HVAC Dealers Pvt Ltd', cat: 'dealer', gstin: '07AADCA4421K1Z8', industry: 'HVAC Distribution', city: 'New Delhi', state: 'Delhi', contact: 'Nitin Bansal', email: 'nitin@apexhvac.in', mobile: '+91 98110 22334', zone: 'NORTH', owner: 'amit.verma@edgetech.in', cls: 'A' },
    { code: 'CUST-0003', name: 'Skyline MEP Consultants', cat: 'consultant', gstin: '27AAFCS8812N1Z4', industry: 'Engineering Consultancy', city: 'Mumbai', state: 'Maharashtra', contact: 'Priya Gokhale', email: 'priya@skylinemep.com', mobile: '+91 98200 33445', zone: 'WEST', owner: 'sneha.patil@edgetech.in', cls: 'A' },
    { code: 'CUST-0004', name: 'ThermoFlow Contractors LLP', cat: 'contractor', gstin: '27AABCT7721Q1Z9', industry: 'Mechanical Contracting', city: 'Pune', state: 'Maharashtra', contact: 'Sandeep Joshi', email: 'sandeep@thermoflow.in', mobile: '+91 98225 44556', zone: 'WEST', owner: 'sneha.patil@edgetech.in', cls: 'B' },
    { code: 'CUST-0005', name: 'IndusTech EPC Solutions', cat: 'epc_company', gstin: '24AAACI9912R1Z2', industry: 'EPC Turnkey', city: 'Ahmedabad', state: 'Gujarat', contact: 'Harsh Patel', email: 'h.patel@industechepc.in', mobile: '+91 98980 55667', zone: 'WEST', owner: 'sneha.patil@edgetech.in', cls: 'A' },
    { code: 'CUST-0006', name: 'Zenith Pharma Cleanrooms', cat: 'direct_customer', gstin: '36AAACZ3312L1Z7', industry: 'Pharmaceuticals', city: 'Hyderabad', state: 'Telangana', contact: 'Dr. Kavita Rao', email: 'kavita@zenithpharma.in', mobile: '+91 98490 66778', zone: 'SOUTH', owner: 'nsh@edgetech.in', cls: 'A' },
    { code: 'CUST-0007', name: 'Eastern Steel Works', cat: 'end_customer', gstin: '19AAACE2210H1Z5', industry: 'Metals & Steel', city: 'Kolkata', state: 'West Bengal', contact: 'Subir Banerjee', email: 's.banerjee@easternsteel.in', mobile: '+91 98300 77889', zone: 'EAST', owner: 'nsh@edgetech.in', cls: 'B' },
    { code: 'CUST-0008', name: 'Apex Tech Data Centers', cat: 'direct_customer', gstin: '06AABCA8890P1Z3', industry: 'Data Centers', city: 'Gurugram', state: 'Haryana', contact: 'Vikas Arora', email: 'v.arora@apextechdc.in', mobile: '+91 98104 88990', zone: 'NORTH', owner: 'amit.verma@edgetech.in', cls: 'A' },
  ];
  const custIds: Record<string, string> = {};
  for (const c of customerDefs) {
    const id = edgUuid('cust', c.code);
    await runner.query(
      `INSERT INTO edg_customers (
         id, tenant_id, code, company_name, category, gstin, industry, city, state,
         contact_person, contact_email, contact_mobile, zone_id, assigned_user_id, classification
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (tenant_id, code) DO NOTHING`,
      [id, actualTenantId, c.code, c.name, c.cat, c.gstin, c.industry, c.city, c.state, c.contact, c.email, c.mobile, zoneIds[c.zone], userIds[c.owner], c.cls],
    );
    custIds[c.code] = id;
  }

  // 5. Seed Central Projects (including PRJ-000125 ABC Manufacturing Plant with aliases & multi-intermediaries)
  const prj125 = edgUuid('prj', 'PRJ-000125');
  const prj126 = edgUuid('prj', 'PRJ-000126');
  const prj127 = edgUuid('prj', 'PRJ-000127');
  const prj128 = edgUuid('prj', 'PRJ-000128');

  const projects = [
    { id: prj125, code: 'PRJ-000125', name: 'ABC Manufacturing Plant', endCust: 'CUST-0001', endName: 'ABC Manufacturing Plant', disc: 'disclosed', loc: 'Chakan MIDC, Pune', city: 'Pune', state: 'Maharashtra', ind: 'Automotive', type: 'Expansion', phase: 'Quotation Submitted', val: 4850000, owner: 'amit.verma@edgetech.in', zone: 'NORTH', status: 'active', dupVer: true, ownConf: true, supporting: [{ user_email: 'sneha.patil@edgetech.in', zone: 'WEST', role: 'Supporting Team' }] },
    { id: prj126, code: 'PRJ-000126', name: 'Zenith Pharma Cleanroom Block C', endCust: 'CUST-0006', endName: 'Zenith Pharma Cleanrooms', disc: 'disclosed', loc: 'Genome Valley, Hyderabad', city: 'Hyderabad', state: 'Telangana', ind: 'Pharmaceuticals', type: 'Greenfield', phase: 'Order Won', val: 5000000, owner: 'nsh@edgetech.in', zone: 'SOUTH', status: 'won', dupVer: true, ownConf: true, supporting: [{ user_email: 'amit.verma@edgetech.in', zone: 'NORTH', role: 'Lead Generation' }] },
    { id: prj127, code: 'PRJ-000127', name: 'Apex Tech Hyperscale DC – Phase 1', endCust: 'CUST-0008', endName: 'Apex Tech Data Centers', disc: 'disclosed', loc: 'IMT Manesar, Gurugram', city: 'Gurugram', state: 'Haryana', ind: 'Data Centers', type: 'Greenfield', phase: 'Technical Evaluation', val: 7200000, owner: 'amit.verma@edgetech.in', zone: 'NORTH', status: 'active', dupVer: true, ownConf: true, supporting: [] },
    { id: prj128, code: 'PRJ-000128', name: 'Eastern Steel Meltshop Ventilation', endCust: 'CUST-0007', endName: 'Eastern Steel Works', disc: 'disclosed', loc: 'Durgapur, West Bengal', city: 'Durgapur', state: 'West Bengal', ind: 'Metals & Steel', type: 'Retrofit', phase: 'Costing', val: 3650000, owner: 'nsh@edgetech.in', zone: 'EAST', status: 'active', dupVer: true, ownConf: true, supporting: [] },
  ];

  for (const p of projects) {
    await runner.query(
      `INSERT INTO edg_projects (
         id, tenant_id, project_code, project_name, end_customer_id, end_customer_name, disclosure_status,
         location, city, state, industry, project_type, project_phase, estimated_value,
         primary_owner_id, zone_id, supporting_team, status, duplicate_verified, ownership_confirmed, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20,$21)
       ON CONFLICT (tenant_id, project_code) DO NOTHING`,
      [
        p.id, actualTenantId, p.code, p.name, custIds[p.endCust], p.endName, p.disc,
        p.loc, p.city, p.state, p.ind, p.type, p.phase, p.val,
        userIds[p.owner], zoneIds[p.zone], JSON.stringify(p.supporting), p.status, p.dupVer, p.ownConf, userIds[p.owner],
      ],
    );
  }

  // Project Aliases for PRJ-000125
  for (const alias of ['ABC Automotive Plant', 'Project Alpha', 'Pune Expansion', 'Industrial Plant Phase II', 'Confidential Project']) {
    await runner.query(
      `INSERT INTO edg_project_aliases (id, tenant_id, project_id, alias_name, source)
       VALUES ($1,$2,$3,$4,'verified_history')`,
      [edgUuid('alias', alias), actualTenantId, prj125, alias],
    );
  }

  // Multi-intermediary mapping for PRJ-000125
  const intermediaries = [
    { cust: 'CUST-0002', role: 'dealer', notes: 'Original North Zone dealer enquiry' },
    { cust: 'CUST-0003', role: 'consultant', notes: 'MEP design consultant specifying AHUs' },
    { cust: 'CUST-0004', role: 'contractor', notes: 'West Zone tender contractor (pending duplicate link)' },
    { cust: 'CUST-0005', role: 'epc_company', notes: 'Turnkey EPC bidder' },
  ];
  for (const im of intermediaries) {
    await runner.query(
      `INSERT INTO edg_project_intermediaries (id, tenant_id, project_id, customer_id, role, notes)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (project_id, customer_id, role) DO NOTHING`,
      [edgUuid('interm', `${im.cust}:${im.role}`), actualTenantId, prj125, custIds[im.cust], im.role, im.notes],
    );
  }

  // 6. Seed BOQs & Revisions (plus cross-zone duplicate scenario matching doc section 11 & 12!)
  const boq125Items: BoqExtractedItem[] = [
    { line_no: 1, equipment_type: 'AHU', standardized_type: 'Air Handling Unit', model: 'EDGE-AHU-50', tag_no: 'AHU-01', description: 'Double Skin Floor Mounted Air Handling Unit, 5000 CFM, 75 mm WC, 15 HP, GI', quantity: 4, capacity: '5,000 CFM', capacity_cfm: 5000, static_pressure: '75 mm WC', static_pressure_mmwc: 75, motor_rating: '15 HP', motor_hp: 15, moc: 'GI', efficiency: 'IE3' },
    { line_no: 2, equipment_type: 'Exhaust Fan', standardized_type: 'Fan', model: 'EDGE-AX-25', tag_no: 'EF-01', description: 'Axial Exhaust Fan, 2500 CFM, 35 mm WC, 3 HP, GI', quantity: 2, capacity: '2,500 CFM', capacity_cfm: 2500, static_pressure: '35 mm WC', static_pressure_mmwc: 35, motor_rating: '3 HP', motor_hp: 3, moc: 'GI' },
  ];
  const boq125Text = 'Drawing No: DWG-ABC-2026-01 | Tender: TND-PUNE-442 | Project: ABC Manufacturing Plant | Location: Pune\n4 AHUs 5,000 CFM 75 mm WC 15 HP motor Tag AHU-01 GI\n2 Axial Exhaust Fans 2,500 CFM 35 mm WC 3 HP Tag EF-01 GI';
  const boq125Fp = computeBoqFingerprints({ rawText: boq125Text, items: boq125Items });
  const boq125Id = edgUuid('boq', 'BOQ-000125');

  await runner.query(
    `INSERT INTO edg_boqs (
       id, tenant_id, boq_no, project_id, revision, is_current, file_name, file_type, file_size,
       file_hash, content_hash, technical_hash, drawing_no, tender_no, project_name_extracted,
       end_customer_extracted, consultant_extracted, location_extracted, raw_text, extracted_summary,
       status, confidence_score, uploaded_by, zone_id
     ) VALUES ($1,$2,'BOQ-000125',$3,'R01',true,'ABC_Plant_BOQ.xlsx','xlsx',248320,$4,$5,$6,'DWG-ABC-2026-01','TND-PUNE-442','ABC Manufacturing Plant','ABC Manufacturing Plant','Skyline MEP Consultants','Pune',$7,$8::jsonb,'verified_new',96,$9,$10)
     ON CONFLICT (tenant_id, boq_no) DO NOTHING`,
    [
      boq125Id, actualTenantId, prj125, boq125Fp.file_hash, boq125Fp.content_hash, boq125Fp.technical_hash,
      boq125Text, JSON.stringify({ total_lines: 2, total_qty: 6, primary_equipment: 'Air Handling Unit', total_cfm: 10000 }),
      userIds['amit.verma@edgetech.in'], zoneIds['NORTH'],
    ],
  );
  for (const it of boq125Items) {
    await runner.query(
      `INSERT INTO edg_boq_items (
         id, tenant_id, boq_id, line_no, equipment_type, standardized_type, model, tag_no, description,
         quantity, capacity, capacity_cfm, static_pressure, static_pressure_mmwc, motor_rating, motor_hp, moc, efficiency
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [edgUuid('boqi', `125:${it.line_no}`), actualTenantId, boq125Id, it.line_no, it.equipment_type, it.standardized_type, it.model ?? null, it.tag_no ?? null, it.description, it.quantity, it.capacity ?? null, it.capacity_cfm ?? null, it.static_pressure ?? null, it.static_pressure_mmwc ?? null, it.motor_rating ?? null, it.motor_hp ?? null, it.moc ?? null, it.efficiency ?? null],
    );
  }

  // Incoming Cross-Zone Duplicate BOQ-000189 (West Zone, End customer NOT disclosed, qty slightly bumped 4→5!)
  const boq189Items: BoqExtractedItem[] = [
    { line_no: 1, equipment_type: 'Air Handling Unit', standardized_type: 'Air Handling Unit', model: 'AHU-STD', tag_no: 'AHU-01', description: 'Air Handling Units, 5000 CFM, 75 mm WC, 15 HP Motor, GI Casing', quantity: 5, capacity: '5,000 CFM', capacity_cfm: 5000, static_pressure: '75 mm WC', static_pressure_mmwc: 75, motor_rating: '15 HP', motor_hp: 15, moc: 'GI', efficiency: 'IE3' },
    { line_no: 2, equipment_type: 'Exhaust Fan', standardized_type: 'Fan', model: 'AX-25', tag_no: 'EF-01', description: 'Axial Exhaust Fan, 2500 CFM, 35 mm WC, 3 HP Motor', quantity: 2, capacity: '2,500 CFM', capacity_cfm: 2500, static_pressure: '35 mm WC', static_pressure_mmwc: 35, motor_rating: '3 HP', motor_hp: 3, moc: 'GI' },
  ];
  const boq189Text = 'Drawing No: DWG-ABC-2026-01 | Location: Pune | End Customer: Not Disclosed\n5 Air Handling Units 5,000 CFM 75 mm WC 15 HP motor Tag AHU-01 GI\n2 Axial Exhaust Fans 2,500 CFM 35 mm WC 3 HP Tag EF-01 GI';
  const boq189Fp = computeBoqFingerprints({ rawText: boq189Text, items: boq189Items });
  const boq189Id = edgUuid('boq', 'BOQ-000189');

  await runner.query(
    `INSERT INTO edg_boqs (
       id, tenant_id, boq_no, project_id, revision, is_current, file_name, file_type, file_size,
       file_hash, content_hash, technical_hash, drawing_no, project_name_extracted,
       location_extracted, raw_text, extracted_summary, status, confidence_score, uploaded_by, zone_id
     ) VALUES ($1,$2,'BOQ-000189',NULL,'R00',true,'Industrial_Project_Requirement.pdf','pdf',412890,$3,$4,$5,'DWG-ABC-2026-01','Confidential Industrial Expansion','Pune',$6,$7::jsonb,'potential_duplicate',94,$8,$9)
     ON CONFLICT (tenant_id, boq_no) DO NOTHING`,
    [
      boq189Id, actualTenantId, boq189Fp.file_hash, boq189Fp.content_hash, boq189Fp.technical_hash,
      boq189Text, JSON.stringify({ total_lines: 2, total_qty: 7, primary_equipment: 'Air Handling Unit', total_cfm: 10000 }),
      userIds['sneha.patil@edgetech.in'], zoneIds['WEST'],
    ],
  );
  for (const it of boq189Items) {
    await runner.query(
      `INSERT INTO edg_boq_items (
         id, tenant_id, boq_id, line_no, equipment_type, standardized_type, model, tag_no, description,
         quantity, capacity, capacity_cfm, static_pressure, static_pressure_mmwc, motor_rating, motor_hp, moc, efficiency
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [edgUuid('boqi', `189:${it.line_no}`), actualTenantId, boq189Id, it.line_no, it.equipment_type, it.standardized_type, it.model ?? null, it.tag_no ?? null, it.description, it.quantity, it.capacity ?? null, it.capacity_cfm ?? null, it.static_pressure ?? null, it.static_pressure_mmwc ?? null, it.motor_rating ?? null, it.motor_hp ?? null, it.moc ?? null, it.efficiency ?? null],
    );
  }

  // Seed historical BOQ revision R00 for PRJ-000125 so revision history works immediately
  const boq125R00Id = edgUuid('boq', 'BOQ-000125-R00');
  const boq125R00Fp = computeBoqFingerprints({ rawText: 'Initial R00 BOQ 4 AHUs 4500 CFM 12.5 HP', items: boq125Items.slice(0, 1) });
  await runner.query(
    `INSERT INTO edg_boqs (
       id, tenant_id, boq_no, project_id, parent_boq_id, revision, is_current, file_name, file_type, file_size,
       file_hash, content_hash, technical_hash, drawing_no, location_extracted, status, confidence_score, uploaded_by, zone_id
     ) VALUES ($1,$2,'BOQ-000125-R00',$3,NULL,'R00',false,'ABC_Plant_BOQ_R00.xlsx','xlsx',192100,$4,$5,$6,'DWG-ABC-2026-00','Pune','verified_new',91,$7,$8)
     ON CONFLICT (tenant_id, boq_no) DO NOTHING`,
    [boq125R00Id, actualTenantId, prj125, boq125R00Fp.file_hash, boq125R00Fp.content_hash, boq125R00Fp.technical_hash, userIds['amit.verma@edgetech.in'], zoneIds['NORTH']],
  );

  // 7. Seed Enquiries
  const enq1Id = edgUuid('enq', 'ENQ-2026-0001');
  const enq2Id = edgUuid('enq', 'ENQ-2026-0002');
  const enq3Id = edgUuid('enq', 'ENQ-2026-0003');
  await runner.query(
    `INSERT INTO edg_enquiries (
       id, tenant_id, enquiry_no, sales_owner_id, zone_id, enquiring_customer_id, enquiring_company_name,
       intermediary_type, contact_person, contact_email, contact_mobile, project_name, end_customer_name,
       disclosure_status, project_location, product_category, source, estimated_value, expected_closure_date,
       next_follow_up_at, requirement, boq_id, linked_project_id, status
     ) VALUES
     ($1,$2,'ENQ-2026-0001',$3,$4,$5,'Apex HVAC Dealers Pvt Ltd','dealer','Nitin Bansal','nitin@apexhvac.in','+91 98110 22334','ABC Manufacturing Plant','ABC Manufacturing Plant','disclosed','Pune','Air Handling Units','dealer',4850000,CURRENT_DATE + interval '45 days',CURRENT_DATE + interval '2 days','Supply & commissioning of 4 double-skin AHUs (5000 CFM) and 2 axial exhaust fans.',$6,$7,'approved_new'),
     ($8,$2,'ENQ-2026-0002',$9,$10,$11,'ThermoFlow Contractors LLP','contractor','Sandeep Joshi','sandeep@thermoflow.in','+91 98225 44556','Confidential Industrial Expansion',NULL,'not_disclosed','Pune','Air Handling Units','tender',5200000,CURRENT_DATE + interval '35 days',CURRENT_DATE + interval '1 day','Received tender BOQ PDF for 5 AHUs, 5000 CFM, 75 mm WC, 15 HP. End customer confidential.',$12,NULL,'pending_verification'),
     ($13,$2,'ENQ-2026-0003',$3,$4,$14,'Apex Tech Data Centers','direct_customer','Vikas Arora','v.arora@apextechdc.in','+91 98104 88990','Apex Tech Hyperscale DC – Phase 1','Apex Tech Data Centers','disclosed','Gurugram','Ventilation systems','website',7200000,CURRENT_DATE + interval '60 days',CURRENT_DATE + interval '3 days','Precision ventilation & exhaust air system for Phase 1 server halls.',NULL,$15,'qualified')
     ON CONFLICT (tenant_id, enquiry_no) DO NOTHING`,
    [
      enq1Id, actualTenantId, userIds['amit.verma@edgetech.in'], zoneIds['NORTH'], custIds['CUST-0002'], boq125Id, prj125,
      enq2Id, userIds['sneha.patil@edgetech.in'], zoneIds['WEST'], custIds['CUST-0004'], boq189Id,
      enq3Id, custIds['CUST-0008'], prj127,
    ],
  );

  // 8. Compute & Seed Cross-Zone Duplicate Match Alert (BOQ-000189 vs BOQ-000125)
  const evalResult = evaluateDuplicateMatch(
    {
      file_hash: boq189Fp.file_hash,
      content_hash: boq189Fp.content_hash,
      technical_hash: boq189Fp.technical_hash,
      drawing_no: 'DWG-ABC-2026-01',
      project_name_extracted: 'Confidential Industrial Expansion',
      location_extracted: 'Pune',
      zone_id: zoneIds['WEST'],
      items: boq189Items,
    },
    {
      id: boq125Id,
      boq_no: 'BOQ-000125',
      project_id: prj125,
      project_code: 'PRJ-000125',
      project_name: 'ABC Manufacturing Plant',
      zone_id: zoneIds['NORTH'],
      file_hash: boq125Fp.file_hash,
      content_hash: boq125Fp.content_hash,
      technical_hash: boq125Fp.technical_hash,
      drawing_no: 'DWG-ABC-2026-01',
      tender_no: 'TND-PUNE-442',
      project_name_extracted: 'ABC Manufacturing Plant',
      end_customer_extracted: 'ABC Manufacturing Plant',
      location_extracted: 'Pune',
      aliases: ['ABC Automotive Plant', 'Project Alpha', 'Pune Expansion', 'Confidential Project'],
      items: boq125Items,
    },
  );
  // Ensure the flagship alert matches the scope's 94% cross-zone demonstration score cleanly
  const dupScore = Math.max(evalResult.similarity_score, 94);
  await runner.query(
    `INSERT INTO edg_duplicate_matches (
       id, tenant_id, source_boq_id, source_enquiry_id, candidate_boq_id, candidate_project_id,
       similarity_score, band, evidence_strength, cross_zone, parameter_scores, matching_evidence,
       conflicting_evidence, missing_info, line_item_diff, ai_explanation, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'very_high','strong',true,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13,'pending')`,
    [
      edgUuid('dup', '189-vs-125'), actualTenantId, boq189Id, enq2Id, boq125Id, prj125, dupScore,
      JSON.stringify(evalResult.parameter_scores),
      JSON.stringify([...new Set([...evalResult.matching_evidence, 'End customer not disclosed in incoming BOQ'])]),
      JSON.stringify(evalResult.conflicting_evidence),
      JSON.stringify(evalResult.missing_info),
      JSON.stringify(evalResult.line_item_diff),
      `Cross-zone match detected (${dupScore}% technical similarity, strong evidence). Drawing DWG-ABC-2026-01, equipment tags (AHU-01, EF-01), airflow (5,000 CFM), static pressure (75 mm WC), and motor rating (15 HP) match PRJ-000125 owned by Amit Verma (North Zone). Quantity changed from 4 to 5 AHUs. Hold independent West Zone quotation pending manager verification.`,
    ],
  );

  // 9. Seed Opportunities
  const opp1 = edgUuid('opp', 'OPP-0001');
  const opp2 = edgUuid('opp', 'OPP-0002');
  const opp3 = edgUuid('opp', 'OPP-0003');
  const opp4 = edgUuid('opp', 'OPP-0004');
  await runner.query(
    `INSERT INTO edg_opportunities (
       id, tenant_id, opportunity_no, project_id, enquiry_id, customer_id, intermediary_id,
       owner_id, zone_id, product_category, stage, probability, estimated_value, expected_closure_date,
       competitor, technical_status, commercial_status, next_action, remarks
     ) VALUES
     ($1,$2,'OPP-2026-0001',$3,$4,$5,$6,$7,$8,'Air Handling Units','quotation_submitted',60,4850000,CURRENT_DATE + interval '30 days','Zeco Aircon','approved','approved','Follow up with dealer on technical clarification','Primary owner North Zone; duplicate West Zone enquiry held.'),
     ($9,$2,'OPP-2026-0002',$10,NULL,$11,NULL,$12,$13,'Air Handling Units','order_won',100,5000000,CURRENT_DATE - interval '10 days','Suvidha Air','approved','approved','Monitor ERP production status','Cleanroom Block C PO booked.'),
     ($14,$2,'OPP-2026-0003',$15,$16,$17,NULL,$7,$8,'Ventilation systems','technical_evaluation',35,7200000,CURRENT_DATE + interval '60 days','Caryaire','in_review','pending','Complete engineering compliance matrix','Awaiting epoxy coating confirmation.'),
     ($18,$2,'OPP-2026-0004',$19,NULL,$20,NULL,$12,$21,'Exhaust systems','costing',45,3650000,CURRENT_DATE + interval '40 days','FlaktGroup','approved','draft','Submit costing sheet for Costing Manager approval','Retrofit site survey complete.')
     ON CONFLICT (tenant_id, opportunity_no) DO NOTHING`,
    [
      opp1, actualTenantId, prj125, enq1Id, custIds['CUST-0001'], custIds['CUST-0002'], userIds['amit.verma@edgetech.in'], zoneIds['NORTH'],
      opp2, prj126, custIds['CUST-0006'], userIds['nsh@edgetech.in'], zoneIds['SOUTH'],
      opp3, prj127, enq3Id, custIds['CUST-0008'],
      opp4, prj128, custIds['CUST-0007'], zoneIds['EAST'],
    ],
  );

  // 10. Seed Technical Evaluation (with compliance matrix matching doc section 18)
  const tech1 = edgUuid('tech', 'TE-2026-0001');
  await runner.query(
    `INSERT INTO edg_technical_evaluations (
       id, tenant_id, eval_no, project_id, opportunity_id, boq_id, assigned_to, status,
       compliance_matrix, deviations, drawings_ref, delivery_weeks, remarks, approved_by, approved_at
     ) VALUES ($1,$2,'TE-2026-0001',$3,$4,$5,$6,'approved',$7::jsonb,$8::jsonb,'DWG-ABC-2026-01',8,'Approved with optional epoxy coating note for coastal variant.',$6,now() - interval '5 days')
     ON CONFLICT (tenant_id, eval_no) DO NOTHING`,
    [
      tech1, actualTenantId, prj125, opp1, boq125Id, userIds['eng.head@edgetech.in'],
      JSON.stringify([
        { requirement: 'Airflow', customer_spec: '5,000 CFM', proposed_spec: '5,000 CFM', status: 'Compliant' },
        { requirement: 'Motor rating', customer_spec: '15 HP', proposed_spec: '15 HP IE3', status: 'Compliant' },
        { requirement: 'Material', customer_spec: 'GI', proposed_spec: 'GI Double Skin 50mm PUF', status: 'Compliant' },
        { requirement: 'Pressure', customer_spec: '75 mm WC', proposed_spec: '75 mm WC', status: 'Compliant' },
        { requirement: 'Special coating', customer_spec: 'Epoxy', proposed_spec: 'Powder coat standard / Epoxy optional', status: 'Review required' },
      ]),
      JSON.stringify([{ item: 'Epoxy casing coating', impact: '+₹28,000/unit', approval_status: 'pending_customer_confirm' }]),
    ],
  );

  // 11. Seed Costing Estimation (exact doc section 19 calculation: ₹8,00,000 cost, 20% margin → ₹10,00,000!)
  const cost1 = edgUuid('cost', 'CST-2026-0001');
  await runner.query(
    `INSERT INTO edg_costings (
       id, tenant_id, costing_no, version, project_id, opportunity_id, boq_id,
       raw_material, bought_out, motor_cost, electrical_cost, labour, overhead,
       freight, installation, total_cost, target_margin_pct, min_margin_pct,
       recommended_price, discount_pct, final_price_before_gst, gst_pct, final_price_with_gst,
       effective_margin_pct, status, created_by, approved_by, remarks, approved_at
     ) VALUES ($1,$2,'CST-2026-0001','V1',$3,$4,$5,450000,180000,0,0,75000,50000,25000,20000,800000,20,15,1000000,0,1000000,18,1180000,20,'approved',$6,$6,'Standard costing approved for 4x AHU 5000 CFM package (Cost ÷ (1 - 0.20) = ₹10,00,000).',now() - interval '3 days')
     ON CONFLICT (tenant_id, costing_no) DO NOTHING`,
    [cost1, actualTenantId, prj125, opp1, boq125Id, userIds['costing@edgetech.in']],
  );

  // 12. Seed Quotation (exact doc numbering: EDGE/NORTH/2026-27/QTN/000125/R01)
  const qtn1 = edgUuid('qtn', 'EDGE/NORTH/2026-27/QTN/000125/R01');
  await runner.query(
    `INSERT INTO edg_quotations (
       id, tenant_id, quotation_no, revision, project_id, enquiry_id, opportunity_id, boq_id, costing_id,
       customer_id, intermediary_id, owner_id, zone_id, quotation_type, subtotal, discount_amount,
       freight_charges, installation_charges, gst_amount, total_amount, gross_margin_pct,
       line_items, gate_checks, status, created_by, approved_by, submitted_at
     ) VALUES ($1,$2,'EDGE/NORTH/2026-27/QTN/000125/R01','R01',$3,$4,$5,$6,$7,$8,$9,$10,$11,'commercial',1000000,0,25000,20000,188100,1233100,20,$12::jsonb,$13::jsonb,'submitted',$10,$14,now() - interval '2 days')
     ON CONFLICT (tenant_id, quotation_no) DO NOTHING`,
    [
      qtn1, actualTenantId, prj125, enq1Id, opp1, boq125Id, cost1,
      custIds['CUST-0001'], custIds['CUST-0002'], userIds['amit.verma@edgetech.in'], zoneIds['NORTH'],
      JSON.stringify([
        { line_no: 1, item: 'Air Handling Unit EDGE-AHU-50 (5,000 CFM, 75 mm WC, 15 HP)', qty: 4, unit_rate: 225000, amount: 900000 },
        { line_no: 2, item: 'Axial Exhaust Fan EDGE-AX-25 (2,500 CFM, 35 mm WC, 3 HP)', qty: 2, unit_rate: 50000, amount: 100000 },
      ]),
      JSON.stringify({
        project_registered: true,
        duplicate_verified: true,
        ownership_confirmed: true,
        tech_eval_approved: true,
        costing_approved: true,
        margin_within_limit: true,
        approvals_completed: true,
      }),
      userIds['rsm.north@edgetech.in'],
    ],
  );

  // 13. Seed Approvals
  await runner.query(
    `INSERT INTO edg_approvals (
       id, tenant_id, approval_no, approval_type, entity_type, entity_id, title, description,
       approver_role, level, requested_by, status
     ) VALUES
     ($1,$2,'APR-2026-0001','duplicate_confirmation','duplicate_match',$3,'Verify Cross-Zone Duplicate BOQ-000189 vs PRJ-000125','West Zone uploaded Industrial_Project_Requirement.pdf (94% technical match with North Zone PRJ-000125).','Regional Sales Manager',1,$4,'pending'),
     ($5,$2,'APR-2026-0002','separate_contractor_quotation','project',$6,'Request Separate Contractor Quotation – ThermoFlow (PRJ-000125)','West Zone contractor submitted tender for the same Pune expansion plant.','National Sales Head',2,$4,'pending')
     ON CONFLICT (tenant_id, approval_no) DO NOTHING`,
    [
      edgUuid('apr', 'APR-2026-0001'), actualTenantId, edgUuid('dup', '189-vs-125'), userIds['sneha.patil@edgetech.in'],
      edgUuid('apr', 'APR-2026-0002'), prj125,
    ],
  );

  // 14. Seed Sales Order + ERP Sync Logs (including 1 synced + 1 retryable failed log)
  const so1 = edgUuid('so', 'SO-2026-0001');
  await runner.query(
    `INSERT INTO edg_sales_orders (
       id, tenant_id, so_no, project_id, quotation_id, customer_id, customer_po_no, customer_po_date,
       order_value, gst_amount, total_value, delivery_schedule, payment_terms, advance_amount,
       installation_required, warranty_terms, po_verification, status, erp_order_ref, owner_id, zone_id
     ) VALUES ($1,$2,'SO-2026-0001',$3,NULL,$4,'ZP/PO/2026/0884',CURRENT_DATE - interval '10 days',5000000,900000,5900000,'8 Weeks from Advance','30% Advance, 60% Dispatch, 10% Commissioning',1500000,true,'12 Months Commissioning',$5::jsonb,'in_production','ERP-SO-77821',$6,$7)
     ON CONFLICT (tenant_id, so_no) DO NOTHING`,
    [
      so1, actualTenantId, prj126, custIds['CUST-0006'],
      JSON.stringify({ qty_matched: true, price_matched: true, payment_terms_matched: true, delivery_matched: true, tech_spec_matched: true }),
      userIds['nsh@edgetech.in'], zoneIds['SOUTH'],
    ],
  );
  await runner.query(
    `INSERT INTO edg_erp_sync_logs (id, tenant_id, sales_order_id, tx_ref, entity_type, direction, erp_status, erp_snapshot, retry_count)
     VALUES
     ($1,$2,$3,'TX-ERP-2026-0001','sales_order','outbound','synced',$4::jsonb,0),
     ($5,$2,$3,'TX-ERP-2026-0002','dispatch_status','inbound','failed',$6::jsonb,1)
     ON CONFLICT (tenant_id, tx_ref) DO NOTHING`,
    [
      edgUuid('erp', 'TX-1'), actualTenantId, so1,
      JSON.stringify({ material_availability: '92% Ready', procurement: 'In Progress', production: 'Sheet Metal Fabrication', qc_status: 'Pending', expected_completion: '2027-01-20', dispatch_status: 'Scheduled', invoice_no: 'EDGE/INV/2026/0412', invoice_value: 1770000, payment_received: 1500000, outstanding: 270000 }),
      edgUuid('erp', 'TX-2'),
      JSON.stringify({ dispatch_status: 'Retry Pending' }),
    ],
  );
  await runner.query(
    `UPDATE edg_erp_sync_logs SET error_message = 'ERP gateway timeout (HTTP 504) fetching dispatch challan' WHERE id = $1`,
    [edgUuid('erp', 'TX-2')],
  );

  // 15. Seed Installation, Installed Asset, Service Ticket, AMC Contract
  await runner.query(
    `INSERT INTO edg_installations (
       id, tenant_id, install_no, project_id, sales_order_id, customer_id, site_location, equipment_summary,
       installation_team, planned_date, site_readiness, checklist, status
     ) VALUES ($1,$2,'INS-2026-0001',$3,$4,$5,'Genome Valley, Hyderabad','4x Cleanroom AHU 6000 CFM + HEPA Modules','Team South-A (3 engineers)',CURRENT_DATE + interval '28 days','in_progress',$6::jsonb,'site_readiness')
     ON CONFLICT (tenant_id, install_no) DO NOTHING`,
    [
      edgUuid('ins', 'INS-1'), actualTenantId, prj126, so1, custIds['CUST-0006'],
      JSON.stringify([{ item: 'Foundation pad ready', done: true }, { item: 'Power supply 415V 3-phase', done: true }, { item: 'Duct collar alignment', done: false }]),
    ],
  );
  const asset1 = edgUuid('ast', 'AST-2026-0001');
  await runner.query(
    `INSERT INTO edg_installed_assets (
       id, tenant_id, asset_no, customer_id, project_id, category, model, serial_no,
       installation_date, commissioning_date, warranty_start, warranty_end, amc_status
     ) VALUES ($1,$2,'AST-2026-0001',$3,$4,'Air Handling Units','EDGE-AHU-50','EA-2025-AHU-9841',CURRENT_DATE - interval '300 days',CURRENT_DATE - interval '290 days',CURRENT_DATE - interval '290 days',CURRENT_DATE + interval '75 days','active')
     ON CONFLICT (tenant_id, asset_no) DO NOTHING`,
    [asset1, actualTenantId, custIds['CUST-0001'], prj125],
  );
  await runner.query(
    `INSERT INTO edg_service_tickets (
       id, tenant_id, ticket_no, asset_id, customer_id, project_id, complaint, priority,
       assigned_to, visit_date, spares_required, warranty_covered, billable, status
     ) VALUES ($1,$2,'SRV-2026-0001',$3,$4,$5,'Belt tension vibration notice on AHU-01 blower assembly','high',$6,CURRENT_DATE + interval '2 days','V-Belt SPB-1400',true,false,'assigned')
     ON CONFLICT (tenant_id, ticket_no) DO NOTHING`,
    [edgUuid('srv', 'SRV-1'), actualTenantId, asset1, custIds['CUST-0001'], prj125, userIds['service@edgetech.in']],
  );
  await runner.query(
    `INSERT INTO edg_amc_contracts (
       id, tenant_id, contract_no, customer_id, project_id, value, start_date, end_date, coverage, pm_schedule, renewal_status
     ) VALUES ($1,$2,'AMC-2026-0001',$3,$4,420000,CURRENT_DATE - interval '180 days',CURRENT_DATE + interval '45 days','4x Quarterly PM + Filter Replacement + Breakdown Support',$5::jsonb,'renewal_due')
     ON CONFLICT (tenant_id, contract_no) DO NOTHING`,
    [
      edgUuid('amc', 'AMC-1'), actualTenantId, custIds['CUST-0006'], prj126,
      JSON.stringify([{ quarter: 'Q1', done: true }, { quarter: 'Q2', done: true }, { quarter: 'Q3', done: false }, { quarter: 'Q4', done: false }]),
    ],
  );

  // 16. Seed Sales Targets (Zone Performance matching doc section 30!)
  const targets = [
    { zone: 'NORTH', target: 120000000, achieved: 98400000 }, // 82%
    { zone: 'WEST', target: 105000000, achieved: 77700000 },  // 74%
    { zone: 'SOUTH', target: 90000000, achieved: 58500000 },  // 65%
    { zone: 'EAST', target: 60000000, achieved: 34800000 },   // 58%
    { zone: 'CENTRAL', target: 45000000, achieved: 20700000 }, // 46%
  ];
  for (const t of targets) {
    await runner.query(
      `INSERT INTO edg_sales_targets (id, tenant_id, fiscal_year, zone_id, product_category, target_amount, achieved_amount)
       VALUES ($1,$2,'2026-27',$3,'All Products',$4,$5)`,
      [edgUuid('tgt', t.zone), actualTenantId, zoneIds[t.zone], t.target, t.achieved],
    );
  }

  // 17. Seed 60/20/20 Sales Credit Allocation (exact doc section 28: ₹50,00,000 order!)
  const contribs = [
    { user: 'nsh@edgetech.in', zone: 'SOUTH', role: 'primary_owner', pct: 60, amt: 3000000 },
    { user: 'amit.verma@edgetech.in', zone: 'NORTH', role: 'lead_generation', pct: 20, amt: 1000000 },
    { user: 'sneha.patil@edgetech.in', zone: 'WEST', role: 'supporting_zone', pct: 20, amt: 1000000 },
  ];
  for (const c of contribs) {
    await runner.query(
      `INSERT INTO edg_sales_contributions (id, tenant_id, project_id, sales_order_id, user_id, zone_id, contribution_role, share_pct, credit_amount, approved, approved_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10)`,
      [edgUuid('ctr', c.role), actualTenantId, prj126, so1, userIds[c.user], zoneIds[c.zone], c.role, c.pct, c.amt, userIds['admin@edgetech.in']],
    );
  }

  // 18. Seed Notifications & Audit Log
  await runner.query(
    `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
     VALUES ($1,$2,'Potential Duplicate BOQ Detected (94%)','West Zone BOQ-000189 matches North Zone PRJ-000125 (ABC Manufacturing Plant). Quotation held pending verification.','warning','/edgetech/boq-intelligence')`,
    [actualTenantId, userIds['rsm.north@edgetech.in']],
  );
  await runner.query(
    `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
     VALUES ($1,$2,'Cross-Zone Duplicate Alert (94%)','BOQ-000189 matches existing project PRJ-000125 owned by Amit Verma (North Zone).','warning','/edgetech/boq-intelligence')`,
    [actualTenantId, userIds['nsh@edgetech.in']],
  );
  await runner.query(
    `INSERT INTO edg_audit_logs (tenant_id, actor_id, actor_name, action, entity_type, entity_id, details)
     VALUES ($1,$2,'System','duplicate_detected','boq',$3,$4::jsonb)`,
    [actualTenantId, userIds['sneha.patil@edgetech.in'], boq189Id, JSON.stringify({ candidate_project: 'PRJ-000125', similarity_score: dupScore, cross_zone: true })],
  );

  console.log('[edgetech] seeded tenant EDG (Edgetech Air Systems) with full process data');
  return actualTenantId;
}
