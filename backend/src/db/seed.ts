/**
 * Flo360 demo seed.
 * Creates three workspaces (one internal, two SaaS tenants) with a full
 * year-to-date slice of business data so every screen has something real.
 *
 *   npm run db:seed
 *
 * Every account uses the password  Flo360@123
 */
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { pool, type DbRunner } from './index';
import { bootstrapRolesForWorkspace, MODULE_ENTITLEMENTS } from '../core/permissions';
import { computeTotals, isInterstate } from '../core/gst';
import {
  buildDefaultScopeItems,
  buildDefaultSections,
  ensureTenantContentMasters,
  type DocumentType,
  type ProposalCategory,
} from '../core/proposalDefaults';

function stableUuid(namespace: string, key: string): string {
  const hex = crypto
    .createHash('sha256')
    .update(`flo360-seed:${namespace}:${key.toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);
  const chars = hex.split('');
  chars[12] = '5';
  chars[16] = ['8', '9', 'a', 'b'][parseInt(chars[16], 16) % 4];
  const h = chars.join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/* ----------------------------- utilities ----------------------------- */
let seedState = 20261210;
function rnd(): number {
  seedState |= 0;
  seedState = (seedState + 0x6d2b79f5) | 0;
  let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
const pickMany = <T>(arr: T[], n: number): T[] => {
  const copy = [...arr];
  const out: T[] = [];
  for (let i = 0; i < n && copy.length; i++) out.push(copy.splice(Math.floor(rnd() * copy.length), 1)[0]);
  return out;
};
const int = (min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min;
const money = (min: number, max: number) => Math.round((rnd() * (max - min) + min) / 500) * 500;
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};
const daysAhead = (n: number) => daysAgo(-n);
const tsAgo = (n: number, hour = 10) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, int(0, 59), 0, 0);
  return d.toISOString();
};

const counters = new Map<string, number>();
function code(tenantCode: string, prefix: string, padding = 5): string {
  const key = `${tenantCode}:${prefix}`;
  const next = (counters.get(key) ?? 0) + 1;
  counters.set(key, next);
  return `${prefix}-${String(next).padStart(padding, '0')}`;
}

let activeDb: DbRunner = pool;

type Row = Record<string, unknown>;
async function insert(table: string, data: Row): Promise<any> {
  const cols = Object.keys(data);
  const values = cols.map((c) => (typeof data[c] === 'object' && data[c] !== null && !Array.isArray(data[c]) ? JSON.stringify(data[c]) : data[c]));
  const placeholders = cols.map((_, i) => `$${i + 1}`);
  const res = await activeDb.query(
    `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${placeholders.join(',')}) RETURNING *`,
    values as never[],
  );
  return res.rows[0];
}

/* ------------------------------- content ------------------------------ */
const INDUSTRIES = ['Manufacturing', 'Retail', 'Logistics', 'Pharmaceuticals', 'Financial Services', 'IT Services', 'Healthcare', 'Education'];
const CITIES: { city: string; state: string; code: string }[] = [
  { city: 'Bengaluru', state: 'Karnataka', code: '29' },
  { city: 'Mumbai', state: 'Maharashtra', code: '27' },
  { city: 'Pune', state: 'Maharashtra', code: '27' },
  { city: 'Chennai', state: 'Tamil Nadu', code: '33' },
  { city: 'Hyderabad', state: 'Telangana', code: '36' },
  { city: 'Gurugram', state: 'Haryana', code: '06' },
  { city: 'New Delhi', state: 'Delhi', code: '07' },
  { city: 'Ahmedabad', state: 'Gujarat', code: '24' },
  { city: 'Kolkata', state: 'West Bengal', code: '19' },
  { city: 'Kochi', state: 'Kerala', code: '32' },
];
const COMPANY_NAMES = [
  'Aarav Industries', 'Nimbus Retail', 'Vertex Manufacturing', 'Sunrise Pharma', 'Bluewave Logistics',
  'Kaveri Textiles', 'Meridian Financial', 'Orchid Healthcare', 'Zenith Auto Components', 'Sahyadri Foods',
  'Indus Software', 'Pragati Agro', 'Trident Packaging', 'Lumina Energy', 'Northstar Retail',
  'Silverline Chemicals', 'Aurora Electronics', 'Ganga Cements', 'Peakline Hospitality', 'Stellar EduTech',
  'Vayu Aerospace', 'Coastal Seafoods', 'Rajdhani Motors', 'Everest Polymers', 'Nirvana Wellness',
];
const FIRST = ['Priya', 'Arjun', 'Neha', 'Rohit', 'Kavita', 'Sameer', 'Ananya', 'Vikram', 'Meera', 'Aditya', 'Sneha', 'Rahul', 'Divya', 'Karthik', 'Ishita', 'Manish', 'Pooja', 'Nikhil', 'Tanvi', 'Varun'];
const LAST = ['Menon', 'Nair', 'Kulkarni', 'Verma', 'Iyer', 'Khan', 'Das', 'Shah', 'Pillai', 'Rao', 'Joshi', 'Bhat', 'Reddy', 'Gupta', 'Sinha', 'Patel', 'Chopra', 'Malhotra', 'Shetty', 'Banerjee'];
const DESIGNATIONS = ['CIO', 'CTO', 'Head of IT', 'Finance Controller', 'VP Operations', 'IT Manager', 'Procurement Head', 'CEO', 'CFO', 'Plant Head'];
const SOURCES = ['website', 'campaign', 'referral', 'partner', 'outbound', 'event', 'inbound_call'];
const LEAD_SUBJECTS = [
  'ERP rollout for 4 plants', 'Looking for GST-ready billing', 'Wants CRM for field sales',
  'Replacing legacy ERP', 'Needs inventory + finance integration', 'Enquiry from website form',
  'Wants AMC renewal quote', 'Evaluating vendors for WMS', 'Needs WhatsApp notifications for customers',
  'Multi-company consolidation requirement', 'Asked for implementation timeline', 'Wants pricing for 60 users',
];
const TICKET_SUBJECTS = [
  'Invoice print shows wrong GST split', 'Unable to approve purchase order', 'Report export times out',
  'Login fails for plant supervisor', 'GSTIN validation error on customer master',
  'Stock valuation mismatch in month close', 'E-way bill generation failing', 'Need access for new joiner',
  'Payment reconciliation mismatch', 'Dashboard not loading for finance team',
];

async function seedTenant(opts: {
  code: string; name: string; legalName: string; mode: 'internal' | 'saas'; plan: string;
  gstin: string; stateCode: string; city: string; state: string; brand: string;
  logoUrl?: string; invoiceTagline?: string;
  modules: string[]; mrr: number; users: { email: string; name: string; role: string; title: string }[];
  scale: number; productSet: 'erp' | 'retail' | 'logistics'; empty?: boolean;
}) {
  const tenant = await insert('tenants', {
    id: stableUuid('tenant', opts.code),
    code: opts.code, name: opts.name, legal_name: opts.legalName, mode: opts.mode, plan: opts.plan,
    gstin: opts.gstin, pan: 'AABCC' + int(1000, 9999) + 'D', state_code: opts.stateCode,
    address_line1: `${int(1, 120)} ${pick(['MG Road', 'Industrial Layout', 'Tech Park', 'Ring Road', 'Sector 18'])}, ${pick(['Phase 2', 'Block C', 'Tower B'])}`,
    city: opts.city, state: opts.state, pincode: String(int(560001, 700099)),
    logo_initials: opts.name.slice(0, 2).toUpperCase(), brand_color: opts.brand,
    status: 'active', trial_ends_on: null,
    settings: {
      fiscal_year_start: '04-01',
      invoice_prefix: 'INV',
      enable_whatsapp: true,
      logo_url: opts.logoUrl ?? '/assets/aistudio/coreenact-logo_bfc38e0e.png',
      ...(opts.invoiceTagline ? { invoice_tagline: opts.invoiceTagline } : {}),
      migrations: {
        ...(opts.empty ? { cor_data_cleared_2026_12_14: true } : {}),
        remove_predefined_users_roles_2026_12_15: true,
      },
    },
  });
  const tenantId = tenant.id as string;

  // Provision only the workspace administrator bootstrap role; admins create all other roles.
  const roleIds: Record<string, string> = {};
  for (const role of bootstrapRolesForWorkspace(opts.mode)) {
    const r = await insert('roles', {
      id: stableUuid('role', `${opts.code}:${role.code}`),
      tenant_id: tenantId, code: role.code, name: role.name, description: role.description,
      permissions: role.permissions, is_system: true,
    });
    roleIds[role.code] = r.id;
  }

  // users
  const userMap: Record<string, string> = {};
  const passwordHash = sharedPasswordHash ?? (await bcrypt.hash('Flo360@123', 10));
  const deptByRole: Record<string, string> = {
    platform_admin: 'Executive Leadership',
    tenant_admin: 'Executive Leadership',
    sales_director: 'Enterprise Sales',
    sales_manager: 'Regional Sales',
    sales_rep: 'Field Sales',
    finance_manager: 'Finance & Compliance',
    project_manager: 'Delivery & Implementation',
    support_agent: 'Customer Support',
    marketing_manager: 'Growth Marketing',
    partner_manager: 'Alliances & Channels',
    analyst: 'Business Operations',
  };
  let empIdx = 101;
  let topLeaderId: string | null = null;
  let salesDirectorId: string | null = null;
  let salesManagerId: string | null = null;
  for (const u of opts.users) {
    let user = await activeDb.query('SELECT id FROM users WHERE lower(email) = lower($1)', [u.email]);
    const genPhone = `+91 9${int(100000000, 899999999)}`;
    if (!user.rows[0]) {
      user = await activeDb.query(
        `INSERT INTO users (id, email, full_name, password_hash, phone, mobile, avatar_initials, address, password_changed_at)
         VALUES ($1, lower($2), $3, $4, $5, $5, $6, $7, now() - interval '14 days') RETURNING id`,
        [
          stableUuid('user', u.email),
          u.email,
          u.name,
          passwordHash,
          genPhone,
          u.name.split(' ').map((s) => s[0]).join('').slice(0, 2).toUpperCase(),
          `${opts.city}, ${opts.state}, India`,
        ],
      );
    }
    const uid = user.rows[0].id as string;
    let managerId: string | null = null;
    if (u.role === 'platform_admin' || u.role === 'tenant_admin') {
      topLeaderId = uid;
    } else if (u.role === 'sales_director') {
      salesDirectorId = uid;
      managerId = topLeaderId;
    } else if (u.role === 'sales_manager') {
      salesManagerId = uid;
      managerId = salesDirectorId ?? topLeaderId;
    } else if (u.role === 'sales_rep') {
      managerId = salesManagerId ?? salesDirectorId ?? topLeaderId;
    } else {
      managerId = topLeaderId;
    }
    await insert('tenant_users', {
      tenant_id: tenantId,
      user_id: uid,
      role_id: roleIds[u.role],
      title: u.title,
      employee_code: `${opts.code}-EMP-${empIdx++}`,
      department: deptByRole[u.role] ?? 'Operations',
      reporting_manager_id: managerId !== uid ? managerId : null,
      joining_date: daysAgo(int(120, 900)),
      employment_status: 'active',
      status: 'active',
    });
    userMap[u.email] = uid;
    userMap[u.role] = uid;
  }
  await insert('subscriptions', {
    tenant_id: tenantId, plan: opts.plan, modules: opts.modules, seats: 25,
    seats_used: opts.users.length, status: 'active', mrr: opts.mrr,
    started_on: daysAgo(int(200, 700)), renews_on: daysAhead(int(30, 300)),
  });

  if (opts.empty) {
    console.log(`[seed] ${opts.name}: clean workspace (0 entries)`);
    return;
  }

  await ensureTenantContentMasters(tenantId, activeDb);

  const allUsers = Object.entries(userMap);
  const repEmails = opts.users.filter((u) => ['sales_rep', 'sales_manager', 'sales_director'].includes(u.role)).map((u) => u.email);
  const reps = repEmails.length ? repEmails : opts.users.map((u) => u.email);

  // ---------------- products ----------------
  const productCatalogue =
    opts.productSet === 'erp'
      ? [
          { name: 'Coreenact ERP — Professional (per user)', type: 'subscription', category: 'ERP Suite', price: 18000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Coreenact ERP — Enterprise (per user)', type: 'subscription', category: 'ERP Suite', price: 45000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Implementation — Standard (12 weeks)', type: 'service', category: 'Services', price: 350000, gst: 18, hsn: '998313', model: 'milestone' },
          { name: 'Implementation — Complex (24 weeks)', type: 'service', category: 'Services', price: 850000, gst: 18, hsn: '998313', model: 'milestone' },
          { name: 'Annual Maintenance Contract (18% of licence)', type: 'service', category: 'Support', price: 240000, gst: 18, hsn: '998313', model: 'annual' },
          { name: 'Data Migration Package', type: 'service', category: 'Services', price: 120000, gst: 18, hsn: '998313', model: 'one_time' },
          { name: 'Custom Development (per day)', type: 'service', category: 'Services', price: 12000, gst: 18, hsn: '998313', model: 'one_time' },
          { name: 'Onsite Training (per batch of 15)', type: 'service', category: 'Training', price: 45000, gst: 18, hsn: '998313', model: 'one_time' },
          { name: 'Managed Support — Gold (24x7)', type: 'service', category: 'Support', price: 480000, gst: 18, hsn: '998313', model: 'annual' },
          { name: 'WhatsApp Business Integration', type: 'software', category: 'Add-ons', price: 60000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'BI & Analytics Add-on', type: 'software', category: 'Add-ons', price: 150000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Third-party Licence — Resale', type: 'hardware', category: 'Resale', price: 25000, gst: 18, hsn: '84715000', model: 'one_time' },
        ]
      : opts.productSet === 'retail'
      ? [
          { name: 'Retail POS — Store Licence', type: 'subscription', category: 'POS', price: 36000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Retail POS — Head Office', type: 'subscription', category: 'POS', price: 180000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Loyalty Engine', type: 'software', category: 'Add-ons', price: 96000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Store Rollout Services', type: 'service', category: 'Services', price: 65000, gst: 18, hsn: '998313', model: 'one_time' },
          { name: 'Barcode Hardware Bundle', type: 'hardware', category: 'Hardware', price: 42000, gst: 18, hsn: '84715000', model: 'one_time' },
          { name: 'Support — Standard', type: 'service', category: 'Support', price: 120000, gst: 18, hsn: '998313', model: 'annual' },
        ]
      : [
          { name: 'Fleet Tracking — per vehicle', type: 'subscription', category: 'Telematics', price: 9600, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Warehouse Management Suite', type: 'subscription', category: 'WMS', price: 420000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Route Optimisation Engine', type: 'software', category: 'Add-ons', price: 180000, gst: 18, hsn: '998314', model: 'annual' },
          { name: 'Implementation Services', type: 'service', category: 'Services', price: 320000, gst: 18, hsn: '998313', model: 'milestone' },
          { name: 'GPS Device (per unit)', type: 'hardware', category: 'Hardware', price: 4500, gst: 18, hsn: '85269110', model: 'one_time' },
          { name: 'Managed Support', type: 'service', category: 'Support', price: 200000, gst: 18, hsn: '998313', model: 'annual' },
        ];

  const products: any[] = [];
  let pIdx = 0;
  for (const p of productCatalogue) {
    products.push(
      await insert('products', {
        tenant_id: tenantId, code: code(opts.code, 'PRD', 3), name: p.name, type: p.type,
        category: p.category, hsn_sac: p.hsn, uom: p.type === 'hardware' ? 'NOS' : 'NOS',
        list_price: p.price, cost_price: Math.round(p.price * 0.55), gst_rate: p.gst,
        billing_model: p.model, is_active: true,
        description: `${p.name} — standard commercial offering.`,
      }),
    );
    pIdx++;
  }

  const priceList = await insert('price_lists', {
    tenant_id: tenantId, name: 'FY 2026-27 Standard Price List', currency: 'INR',
    valid_from: daysAgo(120), valid_to: daysAhead(240), is_default: true, status: 'active',
  });
  for (const p of products.slice(0, 6)) {
    await insert('price_list_items', {
      tenant_id: tenantId, price_list_id: priceList.id, product_id: p.id,
      price: p.list_price, discount_pct: pick([0, 0, 5, 10]),
    });
  }

  // ---------------- accounts & contacts ----------------
  const companyPool = pickMany(COMPANY_NAMES, Math.min(opts.scale, COMPANY_NAMES.length));
  const accounts: any[] = [];
  for (let i = 0; i < companyPool.length; i++) {
    const c = CITIES[i % CITIES.length];
    const name = companyPool[i];
    const acc = await insert('accounts', {
      tenant_id: tenantId, code: code(opts.code, 'AC'), legal_name: `${name}${name.includes('Pvt') ? '' : ' Pvt Ltd'}`,
      trading_name: name, industry: INDUSTRIES[i % INDUSTRIES.length],
      sub_industry: pick(['Mid-market', 'Enterprise', 'SMB', 'Group']),
      website: `www.${name.toLowerCase().replace(/[^a-z]/g, '')}.in`,
      gstin: `${c.code}AAB${pick(['C', 'S', 'F'])}${int(1000, 9999)}${pick(['A', 'B', 'C'])}1Z${int(1, 9)}`,
      pan: `AAB${pick(['C', 'S', 'F'])}${int(1000, 9999)}${pick(['A', 'B', 'C'])}`,
      phone: `+91 ${int(20, 80)} ${int(20000000, 49999999)}`,
      email: `info@${name.toLowerCase().replace(/[^a-z]/g, '')}.in`,
      registered_office: `${int(1, 200)} ${pick(['MG Road', 'Industrial Area', 'Tech Park'])}`,
      billing_address: `${int(1, 200)}, ${pick(['MG Road', 'Industrial Area', 'Tech Park'])}, ${c.city}`,
      shipping_address: `${int(1, 200)}, ${pick(['Plot 12', 'Unit 4', 'Godown 7'])}, ${c.city}`,
      state_code: c.code, city: c.city, state: c.state, pincode: String(int(110001, 700099)),
      turnover_band: pick(['₹10-50 Cr', '₹50-250 Cr', '₹250-1000 Cr', '₹1000 Cr+']),
      employee_count: int(120, 6500), owner_id: userMap[pick(reps)],
      credit_terms_days: pick([15, 30, 45, 60]), credit_limit: money(500000, 5000000),
      classification: pick(['strategic', 'enterprise', 'standard', 'smb']),
      status: i < 2 ? 'prospect' : 'active', health_score: int(45, 95),
      notes: null,
    });
    accounts.push(acc);
  }
  // parent-child
  if (accounts.length > 3) {
    await activeDb.query('UPDATE accounts SET parent_account_id = $1 WHERE id = $2 AND tenant_id = $3', [
      accounts[0].id, accounts[3].id, tenantId,
    ]);
  }

  const contacts: any[] = [];
  for (const acc of accounts) {
    const n = int(2, 4);
    for (let j = 0; j < n; j++) {
      contacts.push(
        await insert('contacts', {
          tenant_id: tenantId, account_id: acc.id,
          first_name: pick(FIRST), last_name: pick(LAST), designation: pick(DESIGNATIONS),
          department: pick(['IT', 'Finance', 'Operations', 'Procurement', 'Executive']),
          email: `contact${contacts.length + 1}@${String(acc.trading_name).toLowerCase().replace(/[^a-z]/g, '')}.in`,
          phone: `+91 ${int(20, 80)} ${int(20000000, 49999999)}`,
          mobile: `+91 9${int(100000000, 899999999)}`,
          decision_maker: j === 0, preferred_channel: pick(['email', 'whatsapp', 'phone']),
          owner_id: acc.owner_id, consent_email: true, consent_whatsapp: rnd() > 0.2, status: 'active',
        }),
      );
    }
  }

  // ---------------- leads ----------------
  const leads: any[] = [];
  const leadCount = Math.round(opts.scale * 2.6);
  for (let i = 0; i < leadCount; i++) {
    const c = pick(CITIES);
    const status = pick(['new', 'assigned', 'contacted', 'qualified', 'qualified', 'disqualified', 'converted', 'contacted', 'assigned']);
    const products2 = pickMany(products, int(1, 3)).map((p) => p.name);
    const lead = await insert('leads', {
      tenant_id: tenantId, code: code(opts.code, 'LD'),
      subject: pick(LEAD_SUBJECTS), contact_name: `${pick(FIRST)} ${pick(LAST)}`,
      company_name: pick(COMPANY_NAMES), email: `lead${i + 1}@example.in`,
      phone: `+91 9${int(100000000, 899999999)}`, designation: pick(DESIGNATIONS),
      website: null, industry: pick(INDUSTRIES), company_size: pick(['50-200', '200-500', '500-2000', '2000+']),
      source: pick(SOURCES), channel: pick(['google_ads', 'linkedin', 'email', 'whatsapp', 'direct']),
      product_interest: products2, estimated_value: money(150000, 4500000),
      requirement: pick(['Needs a single system for finance and plant operations.', 'Wants better visibility for the sales team.', 'Replacing spreadsheets before the audit season.', 'Expanding to three new locations next quarter.']),
      budget_confirmed: rnd() > 0.45, authority: pick(['decision_maker', 'influencer', 'evaluator']),
      timeline: pick(['immediate', '30_days', 'this_quarter', 'next_quarter', 'exploratory']),
      score: int(25, 95), owner_id: status === 'new' ? null : userMap[pick(reps)],
      team: pick(['North', 'South', 'West', 'Enterprise']),
      territory: c.state, status: status === 'converted' ? 'converted' : status,
      disqualify_reason: status === 'disqualified' ? pick(['No budget this year', 'Chose a competitor', 'Requirement withdrawn', 'Not the decision maker']) : null,
      next_follow_up: daysAhead(int(1, 21)),
      last_activity_at: tsAgo(int(0, 20)),
    });
    leads.push(lead);
  }

  // ---------------- opportunities ----------------
  const stages = [
    'new_opportunity',
    'qualification',
    'discovery',
    'requirement_analysis',
    'solution_mapping',
    'demo_presentation',
    'proposal',
    'negotiation',
    'final_approval',
    'won',
    'won',
    'lost',
  ];
  const stageProbMap: Record<string, number> = {
    new_opportunity: 5,
    qualification: 10,
    discovery: 15,
    requirement_analysis: 25,
    solution_mapping: 35,
    demo_presentation: 45,
    proposal: 60,
    negotiation: 75,
    final_approval: 90,
    won: 100,
    lost: 0,
  };
  const erpProducts = ['Epicor Kinetic', 'SAP S/4HANA Cloud', 'Microsoft Dynamics BC', 'Flo360 Core ERP'];
  const oppTypes = ['new_implementation', 'upgrade', 'migration', 'support'];
  const existingErps = ['Tally Prime', 'Legacy Excel', 'SAP B1', 'Zoho Books', 'Oracle NetSuite'];
  const activityStatuses = ['follow_up_pending', 'demo_scheduled', 'call_completed', 'meeting_scheduled', 'awaiting_customer'];

  const opportunities: any[] = [];
  for (let i = 0; i < Math.round(opts.scale * 1.8); i++) {
    const acc = pick(accounts);
    const accContacts = contacts.filter((c) => c.account_id === acc.id);
    const stage = pick(stages);
    const licenseValue = money(150000, 3500000);
    const implValue = money(100000, 2800000);
    const amount = licenseValue + implValue;
    const createdAgo = int(20, 300);
    const isOnHold = !['won', 'lost'].includes(stage) && i % 9 === 8;
    const oppStatus = stage === 'won' ? 'closed_won' : stage === 'lost' ? 'closed_lost' : isOnHold ? 'on_hold' : 'open';
    const hasProposal = ['proposal', 'negotiation', 'final_approval', 'won'].includes(stage);
    const opp = await insert('opportunities', {
      tenant_id: tenantId,
      code: code(opts.code, 'OP'),
      name: `${acc.trading_name} — ${pick(['ERP implementation', 'Multi-plant ERP migration', 'Cloud ERP upgrade', 'Finance & WMS rollout', 'Enterprise ERP suite'])}`,
      account_id: acc.id,
      contact_id: accContacts[0]?.id ?? null,
      owner_id: userMap[pick(reps)],
      stage,
      opportunity_status: oppStatus,
      activity_status: stage === 'won' || stage === 'lost' ? 'completed' : pick(activityStatuses),
      probability: stageProbMap[stage] ?? 10,
      amount,
      license_value: licenseValue,
      implementation_value: implValue,
      erp_product: pick(erpProducts),
      opportunity_type: pick(oppTypes),
      industry: acc.industry ?? pick(INDUSTRIES),
      existing_erp: pick(existingErps),
      decision_maker: accContacts[0] ? `${accContacts[0].first_name} ${accContacts[0].last_name ?? ''}`.trim() : 'CFO / CIO',
      next_follow_up: stage === 'won' || stage === 'lost' ? null : daysAhead(int(1, 14)),
      expected_close_on: stage === 'won' || stage === 'lost' ? null : daysAhead(int(5, 120)),
      closed_on: stage === 'won' || stage === 'lost' ? daysAgo(int(1, 90)) : null,
      lost_reason: stage === 'lost' ? pick(['Priced out', 'Budget freeze', 'Lost to competitor', 'Project deferred']) : null,
      hold_reason: isOnHold ? 'Customer paused ERP rollout until next fiscal quarter' : null,
      proposal_doc_ref: hasProposal ? `PROP-${opts.code}-${100 + i}` : null,
      proposal_doc_name: hasProposal ? `${acc.trading_name}-ERP-Proposal.pdf` : null,
      closure_doc_type: stage === 'won' ? 'purchase_order' : null,
      po_reference: stage === 'won' ? `PO-${opts.code}-${2026}-${10 + i}` : null,
      closure_doc_name: stage === 'won' ? `${acc.trading_name}-PO-Signed.pdf` : null,
      source: pick(SOURCES),
      product_interest: pickMany(products, int(1, 3)).map((p) => p.name),
      competitors: pick(['SAP B1', 'Microsoft BC', 'Epicor', 'Oracle NetSuite', 'Zoho', 'None']),
      next_step: pick(['Capture BRD sign-off', 'Run ERP module workshop', 'Conduct executive demo', 'Review commercial terms', 'Collect signed PO']),
    });
    await activeDb.query('UPDATE opportunities SET created_at = $2 WHERE id = $1', [opp.id, tsAgo(createdAgo)]);
    opportunities.push(opp);
  }

  // ---------------- quotations ----------------
  const quotations: any[] = [];
  const qStatuses = ['draft', 'sent', 'approved', 'approved', 'accepted', 'rejected'];
  const docTypes: DocumentType[] = ['combined', 'commercial_quotation', 'technical_proposal', 'combined'];
  const qCategories: ProposalCategory[] = ['erp_implementation', 'standard', 'amc_renewal', 'consulting'];
  for (let i = 0; i < Math.round(opts.scale * 0.8); i++) {
    const acc = pick(accounts);
    const opp = opportunities.find((o) => o.account_id === acc.id);
    const status = pick(qStatuses);
    const docType = docTypes[i % docTypes.length];
    const proposalCategory = docType === 'technical_proposal' ? 'erp_implementation' : qCategories[i % qCategories.length];
    const isTechOnly = docType === 'technical_proposal';
    const items = isTechOnly
      ? []
      : pickMany(products, int(1, 3)).map((p) => ({
          product_id: p.id, description: p.name, hsn_sac: p.hsn_sac,
          quantity: p.type === 'subscription' ? int(10, 120) : int(1, 3),
          unit_price: Number(p.list_price), discount_pct: pick([0, 0, 5, 10]), gst_rate: Number(p.gst_rate),
        }));
    const interstate = isInterstate(opts.stateCode, acc.state_code);
    const totals = computeTotals(items as any, interstate);
    const advancePct = pick([30, 50, 100]);
    const termsText = 'Payment within 30 days of invoice. Prices exclusive of travel.';
    const sectionsConfig = buildDefaultSections({
      documentType: docType,
      proposalCategory,
      supplierName: opts.legalName,
      customerRequirementsText: opp?.next_step ? `Customer objective: ${opp.next_step}` : undefined,
      termsText,
      advancePct,
    });
    const scopeItems =
      docType !== 'commercial_quotation' || proposalCategory !== 'standard'
        ? buildDefaultScopeItems(proposalCategory)
        : [];
    const q = await insert('quotations', {
      tenant_id: tenantId, code: code(opts.code, 'QT'),
      title: `${acc.trading_name} — ${
        docType === 'technical_proposal'
          ? 'ERP Technical Architecture & SOW'
          : pick(['ERP proposal', 'Licence + implementation', 'AMC renewal quote', 'Expansion proposal'])
      }`,
      account_id: acc.id, contact_id: contacts.find((c) => c.account_id === acc.id)?.id ?? null,
      opportunity_id: opp?.id ?? null, owner_id: acc.owner_id,
      status, valid_until: daysAhead(int(5, 45)), place_of_supply: acc.state_code,
      subtotal: totals.subtotal, discount_total: totals.discount_total, taxable_value: totals.taxable_value,
      cgst: totals.cgst, sgst: totals.sgst, igst: totals.igst, total: totals.total,
      advance_pct: advancePct, terms: termsText,
      notes: null, approved_by: ['approved', 'accepted'].includes(status) ? userMap['sales_director'] ?? userMap['tenant_admin'] : null,
      approved_at: ['approved', 'accepted'].includes(status) ? tsAgo(int(1, 20)) : null,
      document_type: docType,
      proposal_category: proposalCategory,
      sections_config: JSON.stringify(sectionsConfig),
      scope_items: JSON.stringify(scopeItems),
    });
    let order = 0;
    for (const item of items) {
      const gross = item.quantity * item.unit_price;
      const taxable = gross * (1 - item.discount_pct / 100);
      await insert('quotation_items', {
        tenant_id: tenantId, quotation_id: q.id, product_id: item.product_id,
        description: item.description, hsn_sac: item.hsn_sac, quantity: item.quantity,
        unit_price: item.unit_price, discount_pct: item.discount_pct, gst_rate: item.gst_rate,
        line_total: Math.round(taxable * (1 + item.gst_rate / 100) * 100) / 100, sort_order: order++,
      });
    }
    quotations.push(q);
  }

  // ---------------- sales orders ----------------
  const orders: any[] = [];
  for (const q of quotations.filter((x) => x.status === 'accepted' && x.document_type !== 'technical_proposal').slice(0, 6)) {
    orders.push(
      await insert('sales_orders', {
        tenant_id: tenantId, code: code(opts.code, 'SO'), account_id: q.account_id,
        opportunity_id: q.opportunity_id, quotation_id: q.id, owner_id: q.owner_id,
        status: pick(['confirmed', 'in_progress', 'delivered']), order_date: daysAgo(int(5, 60)),
        expected_delivery: daysAhead(int(5, 45)), amount: q.total,
        billing_plan: pick(['100_advance', 'milestone', 'net_30']),
        notes: `Generated from ${q.code}`,
      }),
    );
  }

  // ---------------- invoices & payments ----------------
  const invoices: any[] = [];
  const invStatuses = ['paid', 'paid', 'partially_paid', 'issued', 'overdue', 'issued'];
  for (let i = 0; i < Math.round(opts.scale * 1.1); i++) {
    const acc = pick(accounts);
    const docType = rnd() > 0.88 ? 'proforma' : 'tax_invoice';
    const status = docType === 'proforma' ? 'draft' : pick(invStatuses);
    const items = pickMany(products, int(1, 3)).map((p) => ({
      product_id: p.id, description: p.name, hsn_sac: p.hsn_sac,
      quantity: p.type === 'subscription' ? int(10, 80) : int(1, 2),
      unit_price: Number(p.list_price), discount_pct: pick([0, 5]), gst_rate: Number(p.gst_rate),
    }));
    const interstate = isInterstate(opts.stateCode, acc.state_code);
    const totals = computeTotals(items as any, interstate);
    const invoiceAge = int(1, 300);
    const invoiceDate = daysAgo(invoiceAge);
    const terms = pick([15, 30, 45, 60]);
    const dueDate = daysAgo(invoiceAge - terms);
    const paid = status === 'paid' ? totals.total : status === 'partially_paid' ? Math.round(totals.total * 0.4) : 0;
    const inv = await insert('invoices', {
      tenant_id: tenantId, code: code(opts.code, docType === 'proforma' ? 'PI' : 'INV'),
      doc_type: docType, account_id: acc.id,
      sales_order_id: orders.find((o) => o.account_id === acc.id)?.id ?? null,
      invoice_date: invoiceDate, due_date: dueDate, place_of_supply: acc.state_code,
      is_interstate: interstate, status: docType === 'proforma' ? 'draft' : status,
      subtotal: totals.subtotal, discount_total: totals.discount_total, taxable_value: totals.taxable_value,
      cgst: totals.cgst, sgst: totals.sgst, igst: totals.igst, round_off: totals.round_off,
      total: totals.total, amount_paid: paid, balance: totals.total - paid,
      notes: null, created_by: userMap['finance_manager'] ?? userMap['tenant_admin'],
      issued_at: docType === 'proforma' ? null : tsAgo(int(1, 300)),
    });
    let order = 0;
    for (const item of items) {
      const gross = item.quantity * item.unit_price;
      const taxable = gross * (1 - item.discount_pct / 100);
      await insert('invoice_items', {
        tenant_id: tenantId, invoice_id: inv.id, product_id: item.product_id,
        description: item.description, hsn_sac: item.hsn_sac, quantity: item.quantity,
        unit_price: item.unit_price, discount_pct: item.discount_pct, gst_rate: item.gst_rate,
        line_total: Math.round(taxable * (1 + item.gst_rate / 100) * 100) / 100, sort_order: order++,
      });
    }
    invoices.push(inv);
  }

  for (const inv of invoices.filter((i) => ['paid', 'partially_paid'].includes(i.status)).slice(0, 14)) {
    const amount = Number(inv.amount_paid);
    if (amount <= 0) continue;
    const pay = await insert('payments', {
      tenant_id: tenantId, code: code(opts.code, 'RCPT'), account_id: inv.account_id,
      amount, unallocated: 0, mode: pick(['upi', 'neft', 'rtgs', 'cheque', 'razorpay']),
      reference: `UTR${int(100000000, 999999999)}`, received_on: daysAgo(int(1, 90)),
      status: 'cleared', created_by: userMap['finance_manager'] ?? userMap['tenant_admin'],
    });
    await insert('payment_allocations', {
      tenant_id: tenantId, payment_id: pay.id, invoice_id: inv.id, amount,
    });
  }

  // ---------------- projects ----------------
  const projects: any[] = [];
  const phases = [
    { name: 'Advance / Kick-off', phase: 'advance', pct: 30 },
    { name: 'FRD sign-off', phase: 'frd', pct: 20 },
    { name: 'Development complete', phase: 'development', pct: 25 },
    { name: 'UAT sign-off', phase: 'uat', pct: 15 },
    { name: 'Go-live', phase: 'go_live', pct: 10 },
  ];
  for (let i = 0; i < Math.round(opts.scale * 0.55); i++) {
    const acc = pick(accounts);
    const status = pick(['planning', 'in_progress', 'in_progress', 'uat', 'completed', 'on_hold']);
    const budget = money(800000, 6500000);
    const project = await insert('projects', {
      tenant_id: tenantId, code: code(opts.code, 'PRJ'),
      name: `${acc.trading_name} — ${pick(['ERP implementation', 'POS rollout', 'WMS go-live', 'Finance module rollout'])}`,
      account_id: acc.id, sales_order_id: orders.find((o) => o.account_id === acc.id)?.id ?? null,
      manager_id: userMap['project_manager'] ?? userMap['tenant_admin'],
      type: pick(['implementation', 'implementation', 'support', 'license']),
      status, start_on: daysAgo(int(60, 240)), due_on: daysAhead(int(-30, 150)),
      completed_on: status === 'completed' ? daysAgo(int(1, 40)) : null,
      budget, spent: Math.round(budget * (0.2 + rnd() * 0.8)),
      progress: status === 'completed' ? 100 : status === 'planning' ? int(0, 15) : int(20, 90),
      health: pick(['green', 'green', 'amber', 'red']),
    });
    let order = 0;
    for (const ph of phases) {
      const done = status === 'completed' ? true : order < Math.floor((project.progress as number) / 22);
      await insert('project_milestones', {
        tenant_id: tenantId, project_id: project.id, name: ph.name, phase: ph.phase,
        due_on: daysAhead(order * 21 - 40), completed_on: done ? daysAgo(int(1, 50)) : null,
        amount: Math.round(budget * (ph.pct / 100)), invoice_pct: ph.pct,
        status: done ? 'done' : order === Math.floor((project.progress as number) / 22) ? 'in_progress' : 'pending',
        sort_order: ++order,
      });
    }
    for (let k = 0; k < int(3, 7); k++) {
      await insert('project_tasks', {
        tenant_id: tenantId, project_id: project.id,
        title: pick(['Configure chart of accounts', 'Map item master', 'UAT script review', 'Train key users', 'Data migration dry run', 'Go-live checklist', 'Resolve open defects', 'Sign-off documentation']),
        assignee_id: userMap[pick(opts.users.map((u) => u.email))],
        status: pick(['todo', 'in_progress', 'review', 'done', 'done']),
        priority: pick(['low', 'medium', 'high']),
        due_on: daysAhead(int(-20, 40)), estimate_hrs: int(4, 40), logged_hrs: int(0, 30),
      });
    }
    projects.push(project);
  }

  // ---------------- contracts ----------------
  for (let i = 0; i < Math.round(opts.scale * 0.5); i++) {
    const acc = pick(accounts);
    const start = daysAgo(int(200, 340));
    await insert('contracts', {
      tenant_id: tenantId, code: code(opts.code, 'AMC'), account_id: acc.id,
      type: pick(['amc', 'amc', 'warranty', 'support', 'license']),
      start_on: start, end_on: daysAhead(int(-10, 120)), value: money(150000, 1800000),
      billing_frequency: pick(['annual', 'quarterly']), status: 'active',
      renewal_notice_days: 30, notes: null,
    });
  }

  // ---------------- tickets ----------------
  const tickets: any[] = [];
  const sla = { critical: [30, 240], high: [120, 480], medium: [240, 2880], low: [480, 5760] } as const;
  for (let i = 0; i < Math.round(opts.scale * 1.2); i++) {
    const acc = pick(accounts);
    const priority = pick(['low', 'medium', 'medium', 'high', 'critical']) as keyof typeof sla;
    const status = pick(['open', 'in_progress', 'in_progress', 'pending_customer', 'resolved', 'resolved', 'closed']);
    const createdAgo = int(1, 90);
    const resolved = ['resolved', 'closed'].includes(status);
    const t = await insert('tickets', {
      tenant_id: tenantId, code: code(opts.code, 'TKT'),
      subject: pick(TICKET_SUBJECTS),
      description: 'Reported by the customer team during daily operations. Details captured from the portal.',
      account_id: acc.id, contact_id: contacts.find((c) => c.account_id === acc.id)?.id ?? null,
      project_id: projects.find((p) => p.account_id === acc.id)?.id ?? null,
      owner_id: userMap['support_agent'] ?? userMap['tenant_admin'],
      priority, severity: priority === 'critical' ? 'sev1' : priority === 'high' ? 'sev2' : 'sev3',
      category: pick(['incident', 'request', 'bug', 'question', 'change_request']),
      billing_type: pick(['amc', 'amc', 'warranty', 'chargeable', 'internal']),
      status, sla_response_mins: sla[priority][0], sla_resolve_mins: sla[priority][1],
      first_response_at: tsAgo(createdAgo) as any, resolved_at: resolved ? tsAgo(int(0, createdAgo)) : null,
      sla_breached: resolved ? rnd() > 0.75 : rnd() > 0.8,
      csat: resolved ? int(3, 5) : null,
    });
    await activeDb.query('UPDATE tickets SET created_at = $2 WHERE id = $1', [t.id, tsAgo(createdAgo)]);
    if (rnd() > 0.5) {
      await insert('ticket_comments', {
        tenant_id: tenantId, ticket_id: t.id, author_id: userMap['support_agent'] ?? userMap['tenant_admin'],
        author_name: opts.users.find((u) => u.role === 'support_agent')?.name ?? 'Support',
        body: pick(['Checked the configuration — the tax split was mapped to the wrong state.', 'Reproduced on staging, fix is in QA.', 'Asked the customer for a screen recording.', 'Deployed the patch to production, awaiting confirmation.']),
        is_internal: rnd() > 0.6,
      });
    }
    tickets.push(t);
  }

  // ---------------- campaigns ----------------
  for (let i = 0; i < 5; i++) {
    const budget = money(50000, 600000);
    const sent = int(400, 8000);
    await insert('campaigns', {
      tenant_id: tenantId, name: pick(['GST readiness webinar', 'Manufacturing summit 2026', 'ERP migration email series', 'LinkedIn ABM — enterprise', 'WhatsApp re-engagement', 'Year-end AMC campaign']),
      type: pick(['email', 'whatsapp', 'webinar', 'event', 'content', 'ads']),
      status: pick(['draft', 'scheduled', 'running', 'completed', 'completed']),
      channel: pick(['email', 'whatsapp', 'linkedin', 'google', 'events']),
      audience: pick(['Manufacturing CFOs', 'Retail IT heads', 'Existing customers', 'Dormant leads', 'Partner referrals']),
      start_on: daysAgo(int(20, 120)), end_on: daysAhead(int(-10, 40)),
      budget, spend: Math.round(budget * (0.4 + rnd() * 0.6)),
      sent, opened: Math.round(sent * (0.2 + rnd() * 0.35)), clicked: Math.round(sent * (0.03 + rnd() * 0.1)),
      leads_created: int(5, 90), revenue: money(0, 3500000),
      owner_id: userMap['marketing_manager'] ?? userMap['tenant_admin'],
    });
  }

  // ---------------- partners ----------------
  const partners: any[] = [];
  for (let i = 0; i < 4; i++) {
    const p = await insert('partners', {
      tenant_id: tenantId, code: code(opts.code, 'PT'),
      name: pick(['TechBridge Solutions', 'Sahyadri Systems', 'Nexus Consulting', 'BlueOcean Advisory', 'DataCore Partners']),
      type: pick(['reseller', 'referral', 'si', 'distributor', 'technology']),
      tier: pick(['platinum', 'gold', 'silver']), contact_name: `${pick(FIRST)} ${pick(LAST)}`,
      email: `partner${i + 1}@example.in`, phone: `+91 9${int(100000000, 899999999)}`,
      region: pick(['South', 'West', 'North', 'East']), commission_pct: pick([8, 10, 12, 15]), status: 'active',
    });
    partners.push(p);
  }
  for (let i = 0; i < 6; i++) {
    const p = pick(partners);
    const value = money(300000, 4000000);
    const status = pick(['submitted', 'approved', 'won', 'won', 'rejected', 'approved']);
    await insert('deal_registrations', {
      tenant_id: tenantId, code: code(opts.code, 'DR'), partner_id: p.id,
      account_name: pick(COMPANY_NAMES), opportunity_id: pick(opportunities).id,
      deal_value: value, status, commission_pct: p.commission_pct,
      commission_amount: Math.round((value * Number(p.commission_pct)) / 100),
      registered_on: daysAgo(int(5, 120)),
      notes: 'Registered by partner before quoting to the customer.',
    });
  }

  // ---------------- workflows & approvals ----------------
  const workflowDefs = [
    { name: 'Assign new website leads round-robin', entity: 'leads', trigger: 'on_create', condition: "source = 'website'", action: 'Assign to next rep in the territory queue' },
    { name: 'Escalate critical tickets', entity: 'tickets', trigger: 'on_create', condition: "priority = 'critical'", action: 'Notify delivery manager and set 4h SLA' },
    { name: 'Quotation above ₹10L needs director approval', entity: 'quotations', trigger: 'on_status_change', condition: 'total > 1000000', action: 'Create approval request for sales director' },
    { name: 'Invoice overdue reminder', entity: 'invoices', trigger: 'scheduled', condition: "status = 'issued' AND due_date < now()", action: 'Send reminder email and notify owner' },
    { name: 'Won opportunity kick-off', entity: 'opportunities', trigger: 'on_status_change', condition: "stage = 'won'", action: 'Create project, sales order and payment milestone' },
  ];
  for (const w of workflowDefs) {
    await insert('workflows', {
      tenant_id: tenantId, name: w.name, entity: w.entity, trigger: w.trigger,
      condition: w.condition, action: w.action, is_active: rnd() > 0.2,
      runs: int(3, 180), last_run_at: tsAgo(int(0, 10)),
    });
  }
  for (const q of quotations.slice(0, 4)) {
    await insert('approvals', {
      tenant_id: tenantId, entity: 'quotations', entity_id: q.id, entity_code: q.code,
      title: `Approve quotation ${q.code} — ${q.title}`,
      amount: q.total, requested_by: q.owner_id,
      approver_id: userMap['sales_director'] ?? userMap['tenant_admin'],
      status: q.status === 'approved' ? 'approved' : 'pending', stage: 'director',
      comments: null, decided_at: q.status === 'approved' ? tsAgo(int(1, 10)) : null,
    });
  }

  // ---------------- activities (rich CRM interactions) ----------------
  const activityTypes = ['call', 'meeting', 'email', 'whatsapp', 'demo', 'site_visit', 'follow_up', 'note', 'document_shared'];
  const activityChannels: Record<string, string> = {
    call: 'phone', meeting: 'teams', email: 'email', whatsapp: 'whatsapp',
    demo: 'zoom', site_visit: 'in_person', follow_up: 'phone', note: 'internal', document_shared: 'email',
  };
  for (let i = 0; i < Math.round(opts.scale * 2.2); i++) {
    const acc = pick(accounts);
    const opp = opportunities.find((o) => o.account_id === acc.id);
    const linkedLead = leads[i % leads.length];
    const done = rnd() > 0.45;
    const actType = pick(activityTypes);
    const act = await insert('activities', {
      tenant_id: tenantId,
      code: code(opts.code, 'ACT'),
      type: actType,
      channel: activityChannels[actType] ?? 'phone',
      direction: actType === 'note' ? 'internal' : pick(['outgoing', 'outgoing', 'incoming']),
      subject: pick(['Follow up on proposal', 'Technical demo with IT team', 'Discovery call to confirm budget', 'WhatsApp quotation check-in', 'Quarterly business review', 'Customer plant site visit', 'Shared signed commercial proposal']),
      notes: pick(['Customer asked for a phased rollout plan across 3 branches.', 'Budget approved, waiting for board sign-off.', 'Need to include AMC in the quote.', 'Demo went well, next step is a technical POC.']),
      due_at: done ? tsAgo(int(1, 20)) : tsAgo(int(-12, 0)),
      completed_at: done ? tsAgo(int(0, 15)) : null,
      duration_mins: ['call', 'meeting', 'demo', 'site_visit'].includes(actType) ? pick([15, 30, 45, 60]) : 10,
      priority: pick(['low', 'medium', 'high']),
      status: done ? 'done' : 'open',
      outcome: done ? pick(['Interested — moving to next step', 'Requested revised pricing', 'Scheduled technical demo', 'Follow-up required next week']) : null,
      disposition: done ? pick(['connected', 'qualified', 'callback_scheduled', 'proposal_sent']) : null,
      next_action: pick(['Share revised GST quote', 'Schedule UAT walkthrough', 'Confirm PO dispatch date', 'Send WhatsApp case study']),
      next_follow_up_at: tsAgo(int(-7, -1)),
      visibility: pick(['tenant', 'tenant', 'team', 'customer']),
      location: actType === 'site_visit' ? `${acc.city} Plant` : null,
      meeting_url: ['meeting', 'demo'].includes(actType) ? 'https://teams.microsoft.com/l/meetup-join/flo360-demo' : null,
      owner_id: acc.owner_id,
      created_by: acc.owner_id,
      account_id: acc.id,
      contact_id: contacts.find((c) => c.account_id === acc.id)?.id ?? null,
      lead_id: i % 2 === 0 && linkedLead ? linkedLead.id : null,
      opportunity_id: opp?.id ?? null,
    });
    const matchedContact = contacts.find((c) => c.account_id === acc.id);
    if (matchedContact && ['meeting', 'demo', 'call'].includes(actType)) {
      await insert('activity_participants', {
        tenant_id: tenantId,
        activity_id: act.id,
        contact_id: matchedContact.id,
        name: `${matchedContact.first_name} ${matchedContact.last_name ?? ''}`.trim(),
        email: matchedContact.email,
        role: 'customer',
        rsvp_status: 'accepted',
      });
    }
    if (done && act.outcome) {
      await insert('activity_outcomes', {
        tenant_id: tenantId,
        activity_id: act.id,
        outcome: act.outcome,
        disposition: act.disposition,
        sentiment: pick(['positive', 'positive', 'neutral']),
        next_action: act.next_action,
        follow_up_date: act.next_follow_up_at,
        recorded_by: acc.owner_id,
      });
    }
  }

  // ---------------- tasks, checklists, recurrence & productivity settings ----------------
  await insert('productivity_settings', {
    tenant_id: tenantId,
    timezone: 'Asia/Kolkata',
    reassign_open_tasks_policy: 'optional',
    require_transfer_approval: false,
    allow_rep_single_assign: true,
    neglected_lead_days: 5,
    overdue_escalation_hours: 24,
    updated_by: userMap['tenant_admin'] ?? userMap[opts.users[0]?.email],
  });

  const allUserIds = opts.users.map((u) => ({ ...u, id: userMap[u.email] }));
  const territories = ['South', 'West', 'North', 'East'];
  const skillPool = ['ERP', 'GST Billing', 'POS Retail', 'WMS', 'Enterprise', 'AMC Renewals'];
  for (let i = 0; i < allUserIds.length; i++) {
    const u = allUserIds[i];
    await insert('lead_allocation_weights', {
      tenant_id: tenantId,
      user_id: u.id,
      weight: u.role === 'sales_manager' ? 30 : u.role === 'sales_rep' ? 25 : 15,
      max_active_leads: u.role === 'sales_manager' ? 35 : 25,
      is_available: true,
      skills: [skillPool[i % skillPool.length], skillPool[(i + 2) % skillPool.length]],
      territories: [territories[i % territories.length]],
      team: ['sales_manager', 'sales_rep', 'sales_director'].includes(u.role) ? 'Sales' : 'Operations',
      working_hours_start: '09:30',
      working_hours_end: '18:30',
    });
  }

  const salesUserIds = allUserIds.filter((u) => ['sales_manager', 'sales_rep', 'sales_director', 'tenant_admin'].includes(u.role)).map((u) => u.id);
  await insert('lead_allocation_rules', {
    tenant_id: tenantId,
    name: 'Website & Inbound Round-Robin',
    description: 'Automatically assign incoming website and inbound call enquiries in round-robin sequence.',
    priority: 10,
    is_active: true,
    allocation_method: 'round_robin',
    match_sources: ['website', 'inbound_call'],
    assignee_ids: salesUserIds,
    respect_capacity: true,
    create_followup_task: true,
    followup_sla_hours: 12,
    created_by: userMap['tenant_admin'] ?? allUserIds[0].id,
  });
  await insert('lead_allocation_rules', {
    tenant_id: tenantId,
    name: 'Campaign & Partner Capacity Balancer',
    description: 'Route campaign and partner leads to the rep with the highest remaining lead capacity.',
    priority: 20,
    is_active: true,
    allocation_method: 'capacity',
    match_sources: ['campaign', 'partner'],
    assignee_ids: salesUserIds,
    respect_capacity: true,
    create_followup_task: true,
    followup_sla_hours: 24,
    created_by: userMap['tenant_admin'] ?? allUserIds[0].id,
  });
  await insert('lead_allocation_rules', {
    tenant_id: tenantId,
    name: 'Default Weighted Distribution',
    description: 'Fallback rule allocating remaining leads by configured employee weights.',
    priority: 99,
    is_active: true,
    allocation_method: 'weighted',
    assignee_ids: salesUserIds,
    respect_capacity: true,
    create_followup_task: true,
    followup_sla_hours: 24,
    created_by: userMap['tenant_admin'] ?? allUserIds[0].id,
  });

  // Record initial assignment & ownership history for seeded assigned leads
  const actorAdmin = opts.users.find((u) => u.role === 'tenant_admin') ?? opts.users[0];
  const actorAdminId = userMap[actorAdmin.email];
  for (const ld of leads) {
    if (!ld.owner_id) continue;
    const ownerObj = opts.users.find((u) => userMap[u.email] === ld.owner_id);
    await insert('lead_assignments', {
      tenant_id: tenantId,
      lead_id: ld.id,
      owner_id: ld.owner_id,
      assigned_by: actorAdminId,
      assigned_by_name: actorAdmin.name,
      assignment_type: 'round_robin',
      reason: 'Initial territory routing',
      follow_up_deadline: tsAgo(-2),
      is_current: true,
      assigned_at: ld.created_at ?? tsAgo(int(2, 30)),
    });
    await insert('lead_ownership_history', {
      tenant_id: tenantId,
      lead_id: ld.id,
      from_owner_id: null,
      from_owner_name: null,
      to_owner_id: ld.owner_id,
      to_owner_name: ownerObj?.name ?? 'Sales Owner',
      action: 'assign',
      method: 'round_robin',
      reason: 'Initial territory routing',
      actor_id: actorAdminId,
      actor_name: actorAdmin.name,
      created_at: ld.created_at ?? tsAgo(int(2, 30)),
    });
  }

  // Seed recurring task rules
  const recRule1 = await insert('task_recurrence_rules', {
    tenant_id: tenantId,
    title: 'Weekly Overdue Receivables & GST Follow-up',
    description: 'Review overdue invoices >15 days and coordinate collection follow-ups with account owners.',
    category: 'finance',
    task_type: 'collection',
    priority: 'high',
    frequency: 'weekly',
    interval_count: 1,
    day_of_week: 1,
    timezone: 'Asia/Kolkata',
    owner_id: userMap['finance_manager'] ?? actorAdminId,
    reviewer_id: actorAdminId,
    estimated_hours: 2,
    checklist_template: JSON.stringify(['Export overdue invoice ageing sheet', 'Send GST payment reminders', 'Escalate >45d accounts to leadership']),
    next_run_at: tsAgo(-3),
    is_active: true,
    created_by: actorAdminId,
  });
  await insert('task_recurrence_rules', {
    tenant_id: tenantId,
    title: 'Weekly Pipeline Hygiene & Lead SLA Audit',
    description: 'Verify every assigned lead has a logged follow-up and next action date.',
    category: 'sales',
    task_type: 'pipeline_review',
    priority: 'normal',
    frequency: 'weekly',
    interval_count: 1,
    day_of_week: 5,
    timezone: 'Asia/Kolkata',
    owner_id: userMap['sales_manager'] ?? userMap['sales_rep'] ?? actorAdminId,
    reviewer_id: actorAdminId,
    estimated_hours: 1.5,
    checklist_template: JSON.stringify(['Check uncontacted leads >24h', 'Update opportunity close dates', 'Review stalled proposals']),
    next_run_at: tsAgo(-4),
    is_active: true,
    created_by: actorAdminId,
  });

  // Seed 14 rich standalone Tasks across all 7 categories
  const taskBlueprints = [
    { title: 'Conduct discovery call & BANT qualification', category: 'sales', type: 'lead_followup', priority: 'urgent', status: 'open', dueOffset: -2, est: 1.5, checklist: ['Verify budget authority', 'Confirm target go-live quarter', 'Capture product interest'] },
    { title: 'Prepare GST-compliant commercial proposal', category: 'sales', type: 'proposal', priority: 'high', status: 'in_progress', dueOffset: 0, est: 3, checklist: ['Confirm HSN/SAC tax codes', 'Attach implementation milestones', 'Get manager discount sign-off'] },
    { title: 'Run executive product demo for procurement team', category: 'sales', type: 'demo', priority: 'high', status: 'open', dueOffset: 1, est: 2, checklist: ['Prepare tenant sandbox data', 'Confirm attendees & meeting link', 'Share recap deck after demo'] },
    { title: 'Quarterly business review & AMC renewal prep', category: 'customer', type: 'account_review', priority: 'normal', status: 'open', dueOffset: 4, est: 2.5, checklist: ['Compile SLA adherence report', 'Review open support tickets', 'Prepare renewal commercial terms'] },
    { title: 'Complete UAT sign-off documentation', category: 'project', type: 'uat', priority: 'high', status: 'in_progress', dueOffset: -1, est: 6, checklist: ['Validate master data import', 'Verify GST tax split printouts', 'Collect customer project lead sign-off'] },
    { title: 'Resolve escalated Sev-2 billing calculation ticket', category: 'support', type: 'ticket_resolution', priority: 'urgent', status: 'waiting', dueOffset: 0, est: 3, checklist: ['Reproduce in staging environment', 'Verify hotfix patch', 'Confirm resolution with customer'] },
    { title: 'Follow up on overdue Tax Invoice balance', category: 'finance', type: 'collection', priority: 'high', status: 'open', dueOffset: -3, est: 1, checklist: ['Send invoice ledger statement', 'Confirm NEFT/RTGS UTR date'] },
    { title: 'Launch manufacturing ERP webinar email & WhatsApp sequence', category: 'marketing', type: 'campaign', priority: 'normal', status: 'in_progress', dueOffset: 3, est: 4, checklist: ['Segment high-intent leads', 'Approve WhatsApp template', 'Schedule send window'] },
    { title: 'Approve Q3 discount threshold & territory matrix', category: 'internal', type: 'approval', priority: 'normal', status: 'blocked', dueOffset: 2, est: 1.5, checklist: ['Review margin impact', 'Align regional sales managers'] },
    { title: 'Post-demo technical architecture follow-up', category: 'sales', type: 'lead_followup', priority: 'high', status: 'completed', dueOffset: -5, est: 2, checklist: ['Send API security brief', 'Answer hosting compliance queries'] },
    { title: 'Verify customer onboarding kickoff checklist', category: 'customer', type: 'onboarding', priority: 'normal', status: 'completed', dueOffset: -7, est: 2, checklist: ['Provision portal logins', 'Assign delivery manager'] },
    { title: 'Reconcile monthly bank receipts against invoices', category: 'finance', type: 'reconciliation', priority: 'normal', status: 'completed', dueOffset: -4, est: 3, checklist: ['Match UTR numbers', 'Close settled invoices'] },
  ];

  for (let i = 0; i < taskBlueprints.length; i++) {
    const bp = taskBlueprints[i];
    const ownerObj = allUserIds[i % allUserIds.length];
    const acc = accounts[i % accounts.length];
    const ld = leads[i % leads.length];
    const opp = opportunities[i % opportunities.length];
    const prj = projects.length ? projects[i % projects.length] : null;
    const tkt = tickets.length ? tickets[i % tickets.length] : null;
    const isDone = bp.status === 'completed';
    const tsk = await insert('tasks', {
      tenant_id: tenantId,
      code: code(opts.code, 'TSK'),
      title: `${bp.title}${acc ? ` — ${acc.trading_name}` : ''}`,
      description: `Structured execution task for ${bp.category} operations. Tracked with checklist milestones and SLA visibility.`,
      category: bp.category,
      task_type: bp.type,
      priority: bp.priority,
      status: bp.status,
      start_date: tsAgo(Math.max(1, -bp.dueOffset + 3)),
      due_date: tsAgo(-bp.dueOffset),
      completed_at: isDone ? tsAgo(Math.max(1, -bp.dueOffset - 1)) : null,
      created_by: actorAdminId,
      owner_id: ownerObj.id,
      reviewer_id: actorAdminId,
      estimated_hours: bp.est,
      actual_hours: isDone ? bp.est : bp.status === 'in_progress' ? Number((bp.est * 0.5).toFixed(1)) : 0,
      progress_pct: isDone ? 100 : bp.status === 'in_progress' ? 50 : 0,
      completion_notes: isDone ? 'Completed on schedule and documented on the CRM timeline.' : null,
      outcome: isDone ? 'Completed successfully' : null,
      recurrence_rule_id: i === 6 ? recRule1.id : null,
      lead_id: bp.category === 'sales' && ld ? ld.id : null,
      account_id: acc?.id ?? null,
      opportunity_id: bp.category === 'sales' && opp ? opp.id : null,
      project_id: bp.category === 'project' && prj ? prj.id : null,
      ticket_id: bp.category === 'support' && tkt ? tkt.id : null,
    });
    await insert('task_assignees', {
      tenant_id: tenantId,
      task_id: tsk.id,
      user_id: ownerObj.id,
      role: 'owner',
      assigned_by: actorAdminId,
    });
    if (ownerObj.id !== actorAdminId) {
      await insert('task_assignees', {
        tenant_id: tenantId,
        task_id: tsk.id,
        user_id: actorAdminId,
        role: 'reviewer',
        assigned_by: actorAdminId,
      });
    }
    for (let cIdx = 0; cIdx < bp.checklist.length; cIdx++) {
      const doneItem = isDone || (bp.status === 'in_progress' && cIdx === 0);
      await insert('task_checklists', {
        tenant_id: tenantId,
        task_id: tsk.id,
        title: bp.checklist[cIdx],
        is_done: doneItem,
        assignee_id: ownerObj.id,
        sort_order: cIdx + 1,
        completed_at: doneItem ? tsAgo(1) : null,
      });
    }
    await insert('task_status_history', {
      tenant_id: tenantId,
      task_id: tsk.id,
      from_status: null,
      to_status: 'open',
      changed_by: actorAdminId,
      changed_by_name: actorAdmin.name,
      note: 'Task created',
    });
    if (bp.status !== 'open') {
      await insert('task_status_history', {
        tenant_id: tenantId,
        task_id: tsk.id,
        from_status: 'open',
        to_status: bp.status,
        changed_by: ownerObj.id,
        changed_by_name: ownerObj.name,
        note: isDone ? 'Marked completed' : `Moved to ${bp.status}`,
      });
    }
    if (!isDone) {
      await insert('task_reminders', {
        tenant_id: tenantId,
        task_id: tsk.id,
        user_id: ownerObj.id,
        remind_at: tsAgo(-bp.dueOffset, 9),
        channel: 'in_app',
      });
    }
  }

  // ---------------- notifications ----------------
  const notes = [
    { title: 'Quarterly pipeline review tomorrow', body: 'Your forecast is due before the 10 AM review.', kind: 'warning', link: '/reports' },
    { title: 'SLA breach risk', body: 'Two critical tickets are close to breaching SLA.', kind: 'danger', link: '/tickets' },
    { title: 'Invoice overdue', body: 'Three invoices crossed 30 days past due.', kind: 'warning', link: '/invoices' },
    { title: 'New lead from website', body: 'A new enquiry arrived from the pricing page.', kind: 'info', link: '/leads' },
    { title: 'AMC renewal window', body: 'Four contracts expire within 30 days.', kind: 'info', link: '/contracts' },
    { title: 'Deal won', body: 'A large opportunity moved to Won this week.', kind: 'success', link: '/opportunities' },
  ];
  for (const n of notes) {
    await insert('notifications', {
      tenant_id: tenantId, user_id: null, title: n.title, body: n.body, kind: n.kind,
      link: n.link, read_at: rnd() > 0.6 ? tsAgo(int(0, 3)) : null,
    });
  }

  // ---------------- portal users & documents ----------------
  for (const acc of accounts.slice(0, 3)) {
    const c = contacts.find((x) => x.account_id === acc.id);
    await insert('portal_users', {
      tenant_id: tenantId, account_id: acc.id, contact_id: c?.id ?? null,
      email: `portal.${String(acc.trading_name).toLowerCase().replace(/[^a-z]/g, '')}@example.in`,
      name: c ? `${c.first_name} ${c.last_name}` : 'Portal User', status: 'active',
      last_seen_at: tsAgo(int(0, 12)),
    });
    await insert('documents', {
      tenant_id: tenantId, entity: 'accounts', entity_id: acc.id, name: 'Signed MSA.pdf',
      kind: 'contract', size_kb: int(120, 900), url: null,
      uploaded_by: userMap['tenant_admin'],
    });
  }

  // ---------------- audit trail ----------------
  for (let i = 0; i < 25; i++) {
    const u = pick(opts.users);
    await insert('audit_log', {
      tenant_id: tenantId, user_id: userMap[u.email], user_name: u.name,
      entity: pick(['leads', 'opportunities', 'invoices', 'quotations', 'tickets', 'projects']),
      entity_id: null, action: pick(['create', 'update', 'stage_change', 'issue', 'approve']),
      summary: pick(['Updated record', 'Created record', 'Issued document', 'Changed stage', 'Approved quotation']),
      changes: null, ip: '103.21.58.' + int(2, 240),
    });
  }

  // ---------------- flo AI knowledge base & pending approval samples ----------------
  const ownerUid = userMap['tenant_admin'] ?? userMap[opts.users[0]?.email];
  await insert('ai_knowledge_docs', {
    tenant_id: tenantId,
    title: `${opts.name} — GST Invoicing & Credit Policy`,
    category: 'policy',
    content: `Standard credit terms for ${opts.name} are Net 30 days from invoice issue date. Intra-state supplies carry CGST + SGST; inter-state supplies carry IGST based on customer state code. Overdue invoices beyond 15 days trigger polite finance follow-ups.`,
    created_by: ownerUid,
  });
  await insert('ai_knowledge_docs', {
    tenant_id: tenantId,
    title: `${opts.name} — Support SLA & L2 Escalation Playbook`,
    category: 'support',
    content: 'Critical (Sev1) incidents require first response within 30 minutes and immediate L2 escalation if an account reports the same issue twice within 60 days. Always confirm customer impact and mitigation ETA in responses.',
    created_by: ownerUid,
  });

  const sampleLead = leads.find((l) => l.status !== 'converted' && l.status !== 'disqualified');
  if (sampleLead) {
    await insert('ai_actions', {
      tenant_id: tenantId,
      agent_key: 'lead',
      action_type: 'create_task',
      title: `Prioritise outreach to ${sampleLead.contact_name} (${sampleLead.company_name ?? sampleLead.code})`,
      rationale: 'High-intent lead with strong budget and timeline signals detected by flo Lead Intelligence.',
      confidence: 87,
      source_ref: `Lead ${sampleLead.code}`,
      entity_type: 'lead',
      entity_id: sampleLead.id,
      payload: JSON.stringify({ priority: 'high', dueInDays: 1, notes: `Follow up with ${sampleLead.contact_name} to schedule discovery call.` }),
      status: 'pending',
      proposed_by: ownerUid,
    });
  }

  const sampleOverdue = invoices.find((inv) => inv.status === 'overdue' && Number(inv.balance) > 0);
  if (sampleOverdue) {
    await insert('ai_actions', {
      tenant_id: tenantId,
      agent_key: 'finance',
      action_type: 'flag_collection_followup',
      title: `Send GST payment follow-up for ${sampleOverdue.code}`,
      rationale: 'Invoice is past due date with outstanding receivable balance; early collection nudge protects monthly cashflow.',
      confidence: 93,
      source_ref: `Invoice ${sampleOverdue.code}`,
      entity_type: 'invoice',
      entity_id: sampleOverdue.id,
      payload: JSON.stringify({ priority: 'high', dueInDays: 1, notes: `Follow up on overdue balance for invoice ${sampleOverdue.code}.` }),
      status: 'pending',
      proposed_by: ownerUid,
    });
  }

  // Keep the live numbering counters in step with the seeded documents so the
  // first record created through the UI never collides with a seeded code.
  const prefixToName: Record<string, string> = {
    LD: 'lead', AC: 'account', CT: 'contact', OP: 'opportunity', QT: 'quotation',
    SO: 'sales_order', INV: 'invoice', PI: 'proforma', RCPT: 'payment', PRJ: 'project',
    TKT: 'ticket', AMC: 'contract', PT: 'partner', DR: 'deal_registration',
    PRD: 'product', CMP: 'campaign', TSK: 'task', ACT: 'activity', ALB: 'allocation_batch', TRF: 'transfer',
  };
  for (const [key, value] of counters.entries()) {
    const [tenantCode, prefix] = key.split(':');
    if (tenantCode !== opts.code) continue;
    const name = prefixToName[prefix];
    if (!name) continue;
    await activeDb.query(
      `INSERT INTO sequences (tenant_id, name, prefix, next_value, padding)
       VALUES ($1,$2,$3,$4,5)
       ON CONFLICT (tenant_id, name) DO UPDATE SET next_value = GREATEST(sequences.next_value, $4)`,
      [tenantId, name, prefix, value + 1],
    );
  }

  console.log(`[seed] ${opts.name}: ${accounts.length} accounts, ${leads.length} leads, ${opportunities.length} opportunities, ${invoices.length} invoices, ${projects.length} projects, ${tickets.length} tickets`);
}

let sharedPasswordHash: string | null = null;

export async function seedAll(
  db: DbRunner = pool,
  options: { truncate?: boolean } = { truncate: true },
) {
  activeDb = db;
  seedState = 20261210;
  counters.clear();
  sharedPasswordHash = await bcrypt.hash('Flo360@123', 10);

  if (options.truncate !== false) {
    console.log('[seed] clearing existing data');
    await activeDb.query(`TRUNCATE TABLE
      google_sync_errors, google_sync_logs, google_sync_conflicts, google_sync_approvals,
      google_external_record_mappings, google_sync_records, google_sync_jobs, google_sync_schedules,
      google_field_mappings, google_sync_configurations, google_worksheets, google_spreadsheets, google_connections,
      user_support_requests, user_connected_apps, user_api_tokens, user_sessions,
      productivity_automation_runs, productivity_settings,
      lead_allocation_logs, lead_ownership_history, lead_transfer_requests, lead_assignments,
      lead_allocation_batch_items, lead_allocation_batches, lead_allocation_weights, lead_allocation_rules,
      activity_outcomes, activity_comments, activity_links, activity_attachments, activity_participants,
      task_reminders, task_status_history, task_dependencies, task_attachments, task_comments,
      task_checklists, task_assignees, tasks, task_recurrence_rules,
      ai_messages, ai_conversations, ai_actions, ai_usage_logs, ai_knowledge_docs,
      demo_registrations, portal_users, documents, approvals, workflows, deal_registrations, partners,
      campaign_members, campaigns, ticket_comments, tickets, project_tasks, project_milestones, projects,
      payment_allocations, payments, invoice_items, invoices, contracts, sales_orders,
      quotation_items, quotations, quotation_content_masters,
      price_list_items, price_lists, products, activities, opportunities, leads, contacts, accounts,
      notifications, audit_log, sequences, subscriptions, tenant_users, roles, users, tenants
      RESTART IDENTITY CASCADE`);
  }

  await seedTenant({
    code: 'COR', name: 'Coreenact Solutions', legalName: 'Coreenact Solutions Pvt Ltd',
    mode: 'internal', plan: 'enterprise', gstin: '29AABCC4821D1Z5', stateCode: '29',
    city: 'Bengaluru', state: 'Karnataka', brand: '#2563eb',
    logoUrl: '/assets/aistudio/coreenact-logo_bfc38e0e.png',
    invoiceTagline: 'Enterprise Commercial & Technology Solutions',
    modules: MODULE_ENTITLEMENTS,
    mrr: 0, scale: 14, empty: true,
    users: [
      { email: 'shalv@coreenact.com', name: 'Shalv Sharma', role: 'platform_admin', title: 'Founder & Platform Owner' },
    ],
    productSet: 'erp',
  });

  await seedTenant({
    code: 'NIM', name: 'Nimbus Retail', legalName: 'Nimbus Retail Pvt Ltd',
    mode: 'saas', plan: 'growth', gstin: '27AACCN7812K1Z3', stateCode: '27',
    city: 'Mumbai', state: 'Maharashtra', brand: '#0ea5e9', modules: ['sales', 'commercial', 'finance', 'support', 'analytics'],
    mrr: 48000, scale: 8,
    users: [
      { email: 'owner@nimbusretail.in', name: 'Karan Shetty', role: 'tenant_admin', title: 'Workspace Owner' },
    ],
    productSet: 'retail',
  });

  await seedTenant({
    code: 'ARC', name: 'Arclight Logistics', legalName: 'Arclight Logistics Pvt Ltd',
    mode: 'saas', plan: 'starter', gstin: '07AAGCA9931M1Z8', stateCode: '07',
    city: 'New Delhi', state: 'Delhi', brand: '#16a34a', modules: ['sales', 'commercial', 'finance'],
    mrr: 22000, scale: 6,
    users: [
      { email: 'owner@arclight.in', name: 'Aditya Malhotra', role: 'tenant_admin', title: 'Workspace Owner' },
    ],
    productSet: 'logistics',
  });

  // The internal workspace owner is also the platform administrator.
  await activeDb.query("UPDATE users SET is_platform_admin = true WHERE email = 'shalv@coreenact.com'");

  // Provision Coreenact Solutions Google Sheets connectivity with shalv.kumar@byteeit.com
  const corRes = await activeDb.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'COR' LIMIT 1");
  const shalvRes = await activeDb.query<{ id: string }>("SELECT id FROM users WHERE lower(email) = 'shalv@coreenact.com' LIMIT 1");
  if (corRes.rows[0]?.id) {
    const corId = corRes.rows[0].id;
    await activeDb.query(
      `INSERT INTO google_connections (
         tenant_id, user_id, google_email, google_name, scopes, status, is_primary, metadata
       ) VALUES (
         $1, $2, 'shalv.kumar@byteeit.com', 'Shalv Kumar (Coreenact Solutions)',
         ARRAY[
           'https://www.googleapis.com/auth/spreadsheets',
           'https://www.googleapis.com/auth/drive.metadata.readonly'
         ],
         'pending_auth', true, $3::jsonb
       )
       ON CONFLICT (tenant_id, google_email) DO NOTHING`,
      [
        corId,
        shalvRes.rows[0]?.id ?? null,
        JSON.stringify({
          provider: 'google_workspace',
          workspace: 'Coreenact Solutions',
          configured_sync_email: 'shalv.kumar@byteeit.com',
          awaiting_oauth_consent: true,
        }),
      ],
    );
    await activeDb.query(
      `UPDATE tenants
          SET settings = jsonb_set(
                COALESCE(settings, '{}'::jsonb),
                '{google_sheets}',
                $2::jsonb,
                true
              ),
              updated_at = now()
        WHERE id = $1`,
      [
        corId,
        JSON.stringify({
          configured_sync_email: 'shalv.kumar@byteeit.com',
          failure_notification_emails: ['shalv.kumar@byteeit.com'],
        }),
      ],
    );
  }

  const existingRegs = await activeDb.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM demo_registrations');
  if ((existingRegs.rows[0]?.c ?? 0) === 0) {
    await activeDb.query(
      `INSERT INTO demo_registrations
         (id, full_name, email, phone, company_name, team_size, focus_area, notes, password_hash, status)
       VALUES
         ('11111111-1111-4111-8111-111111111101', $1, $2, $3, $4, $5, $6, $7, $8, 'pending'),
         ('11111111-1111-4111-8111-111111111102', $9, $10, $11, $12, $13, $14, $15, $8, 'pending')
       ON CONFLICT (id) DO NOTHING`,
      [
        'Rohan Deshmukh',
        'rohan.deshmukh@horizonpack.in',
        '+91 98204 51209',
        'Horizon Packaging Pvt Ltd',
        '25-100',
        'Pipeline & Excel Import',
        'Migrating 4 regional Excel prospect sheets and quarterly Kanban forecasting.',
        sharedPasswordHash,
        'Meenakshi Sundaram',
        'meenakshi@kaverimedical.in',
        '+91 98401 77312',
        'Kaveri MedTech Systems',
        '100-500',
        'GST Quotes & Invoices',
        'Looking to streamline IGST/CGST invoicing across 3 warehouse branches.',
      ],
    );
  }

  const { ensureEdgetechTenant, EDGETECH_DEFAULT_PASSWORD } = await import('./edgetechSeed');
  await ensureEdgetechTenant(activeDb);

  console.log('[seed] complete');
  console.log('[seed] workspace administrator sign-ins (password Flo360@123):');
  console.log('  shalv@coreenact.com       platform admin / internal workspace');
  console.log('  owner@nimbusretail.in     SaaS tenant admin (Nimbus Retail)');
  console.log('  owner@arclight.in         SaaS tenant admin (Arclight Logistics)');
  console.log(`[seed] Edgetech Air Systems sign-ins (password ${EDGETECH_DEFAULT_PASSWORD}):`);
  console.log('  admin@edgetech.in         Super Admin (Edgetech Air Systems)');
  console.log('  nsh@edgetech.in           National Sales Head');
  console.log('  rsm.north@edgetech.in     Regional Sales Manager – North');
  console.log('  rsm.west@edgetech.in      Regional Sales Manager – West');
  console.log('  amit.verma@edgetech.in    Sales Executive – North');
  console.log('  sneha.patil@edgetech.in   Sales Executive – West');
  console.log('  eng.head@edgetech.in      Engineering Head');
  console.log('  costing@edgetech.in       Costing Manager');
  console.log('  finance@edgetech.in       Finance Head');
  console.log('  service@edgetech.in       Service Manager');
  console.log('  management@edgetech.in    Executive Management');
}

if (require.main === module) {
  seedAll(pool, { truncate: true })
    .then(() => pool.end())
    .catch((err) => {
      console.error('[seed] failed', err);
      process.exit(1);
    });
}
