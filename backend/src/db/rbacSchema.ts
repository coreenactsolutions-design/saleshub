import type { QueryResultRow } from 'pg';
import type { DbRunner } from '../db';

export const RBAC_ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'reject',
  'assign',
  'reassign',
  'upload',
  'download',
  'import',
  'export',
  'print',
  'share',
  'cancel',
  'reopen',
  'post_erp',
  'manage_settings',
] as const;

export type RbacAction = (typeof RBAC_ACTIONS)[number];

/** 13 independently configurable permissions for every master */
export const MASTER_ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'activate',
  'deactivate',
  'import',
  'export',
  'approve',
  'reject',
  'restore',
  'view_history',
  'manage_permissions',
] as const;

export type MasterAction = (typeof MASTER_ACTIONS)[number];

export const DATA_SCOPES = [
  'own',
  'team',
  'hierarchy',
  'department',
  'branch',
  'territory',
  'company',
  'all_companies',
  'custom',
] as const;

export type DataScope = (typeof DATA_SCOPES)[number];

export const FIELD_ACCESS_LEVELS = [
  'visible',
  'hidden',
  'read_only',
  'editable',
  'mandatory',
  'approval_required',
] as const;

export type FieldAccessLevel = (typeof FIELD_ACCESS_LEVELS)[number];

export interface MasterRegistryDef {
  master_key: string;
  label: string;
  group_name: string;
  master_type?: string;
  description: string;
  sort_order: number;
}

/**
 * Dynamic master registry catalogue.
 * New masters added at runtime via POST /rbac/master-registry are stored in `rbac_master_registry`
 * and automatically appear in the Master Authorization Matrix, Approval Rules, and Audit Trail.
 */
export const DEFAULT_MASTER_REGISTRY: MasterRegistryDef[] = [
  { master_key: 'user_master', label: 'User Master', group_name: 'Identity & Access', description: 'Users, profiles, credentials, and account lifecycle', sort_order: 1 },
  { master_key: 'role_master', label: 'Role Master', group_name: 'Identity & Access', description: 'Custom roles, inheritance, and effective dates', sort_order: 2 },
  { master_key: 'approval_matrix', label: 'Approval Matrix', group_name: 'Governance', description: 'Maker-checker approval workflows and escalation rules', sort_order: 3 },
  { master_key: 'customer_master', label: 'Customer Master', group_name: 'Commercial', description: 'Customers, accounts, GSTIN, and credit limits', sort_order: 4 },
  { master_key: 'vendor_master', label: 'Vendor Master', group_name: 'Commercial', description: 'Suppliers, sub-contractors, and vendor profiles', sort_order: 5 },
  { master_key: 'item_master', label: 'Item / Product Master', group_name: 'Commercial', description: 'Products, SKUs, HSN/SAC, and base pricing', sort_order: 6 },
  { master_key: 'business_unit_master', label: 'Business Unit Master', group_name: 'Organization', master_type: 'business_unit', description: 'Operating divisions and business units', sort_order: 7 },
  { master_key: 'branch_master', label: 'Branch / Location Master', group_name: 'Organization', master_type: 'branch', description: 'Offices, plants, and regional branches', sort_order: 8 },
  { master_key: 'department_master', label: 'Department Master', group_name: 'Organization', master_type: 'department', description: 'Functional departments', sort_order: 9 },
  { master_key: 'sub_department_master', label: 'Sub-Department Master', group_name: 'Organization', master_type: 'sub_department', description: 'Teams and sub-departments', sort_order: 10 },
  { master_key: 'designation_master', label: 'Designation Master', group_name: 'Organization', master_type: 'designation', description: 'Job titles and hierarchy designations', sort_order: 11 },
  { master_key: 'cost_centre_master', label: 'Cost Centre Master', group_name: 'Finance', master_type: 'cost_centre', description: 'Accounting cost centres', sort_order: 12 },
  { master_key: 'territory_master', label: 'Territory / Region Master', group_name: 'Sales & Ops', master_type: 'territory', description: 'Sales territories and geographic zones', sort_order: 13 },
  { master_key: 'payment_terms_master', label: 'Payment Terms Master', group_name: 'Finance', master_type: 'payment_terms', description: 'Standard credit & payment terms (e.g., Net 30)', sort_order: 14 },
  { master_key: 'tax_master', label: 'Tax / GST Master', group_name: 'Finance', master_type: 'tax', description: 'GST slabs, CGST/SGST/IGST & HSN tax rules', sort_order: 15 },
  { master_key: 'warehouse_master', label: 'Warehouse Master', group_name: 'Operations', master_type: 'warehouse', description: 'Stock locations and dispatch depots', sort_order: 16 },
  { master_key: 'currency_master', label: 'Currency Master', group_name: 'Finance', master_type: 'currency', description: 'Transaction currencies and exchange rates', sort_order: 17 },
  { master_key: 'uom_master', label: 'Unit of Measure (UOM)', group_name: 'Operations', master_type: 'uom', description: 'Measurement units (Nos, Kg, SqM, Set)', sort_order: 18 },
];

export interface RbacModuleDef {
  module_key: string;
  label: string;
  group_name: string;
  legacy_prefix: string;
  available_actions: RbacAction[];
  cards: Array<{ key: string; label: string }>;
  fields: Array<{ key: string; label: string; sensitive?: boolean }>;
  sort_order: number;
}

export const RBAC_MODULES: RbacModuleDef[] = [
  {
    module_key: 'dashboard',
    label: 'Dashboard & KPIs',
    group_name: 'Core',
    legacy_prefix: 'dashboard',
    available_actions: ['view', 'export', 'print', 'share', 'manage_settings'],
    cards: [
      { key: 'kpi_revenue', label: 'Revenue & Billing KPI' },
      { key: 'kpi_pipeline', label: 'Pipeline Value Card' },
      { key: 'kpi_margin', label: 'Gross Margin Card' },
      { key: 'team_leaderboard', label: 'Team Leaderboard' },
    ],
    fields: [
      { key: 'revenue_target', label: 'Revenue Target', sensitive: true },
      { key: 'margin_pct', label: 'Margin %', sensitive: true },
    ],
    sort_order: 1,
  },
  {
    module_key: 'user_master',
    label: 'User Master',
    group_name: 'Administration',
    legacy_prefix: 'users',
    available_actions: ['view', 'create', 'edit', 'delete', 'assign', 'reassign', 'upload', 'download', 'import', 'export', 'print', 'manage_settings'],
    cards: [
      { key: 'user_summary', label: 'User Summary Strip' },
      { key: 'credential_card', label: 'Credential & Security Card' },
      { key: 'login_activity', label: 'Login Activity Log' },
    ],
    fields: [
      { key: 'official_email', label: 'Official Email' },
      { key: 'mobile', label: 'Mobile Number' },
      { key: 'dob', label: 'Date of Birth', sensitive: true },
      { key: 'salary_ctc', label: 'Compensation / CTC', sensitive: true },
      { key: 'bank_details', label: 'Bank Details', sensitive: true },
    ],
    sort_order: 2,
  },
  {
    module_key: 'roles_rbac',
    label: 'Roles & Authorization',
    group_name: 'Administration',
    legacy_prefix: 'roles',
    available_actions: ['view', 'create', 'edit', 'delete', 'assign', 'export', 'manage_settings'],
    cards: [
      { key: 'override_alerts', label: 'Override Exceptions Card' },
      { key: 'approval_queue', label: 'Pending Master Approvals' },
    ],
    fields: [
      { key: 'data_scope', label: 'Data Visibility Scope' },
      { key: 'permission_matrix', label: 'Permission Matrix' },
    ],
    sort_order: 3,
  },
  {
    module_key: 'leads',
    label: 'Leads & Enquiries',
    group_name: 'Sales & CRM',
    legacy_prefix: 'leads',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'assign', 'reassign', 'upload', 'download', 'import', 'export', 'print', 'share', 'cancel', 'reopen'],
    cards: [
      { key: 'lead_funnel', label: 'Lead Funnel Card' },
      { key: 'allocation_queue', label: 'Allocation Queue' },
      { key: 'source_analytics', label: 'Lead Source Breakdown' },
    ],
    fields: [
      { key: 'estimated_value', label: 'Estimated Value' },
      { key: 'contact_phone', label: 'Direct Phone' },
      { key: 'lead_score', label: 'Lead Score' },
      { key: 'source_cost', label: 'Acquisition Cost', sensitive: true },
    ],
    sort_order: 4,
  },
  {
    module_key: 'accounts',
    label: 'Accounts & Customers',
    group_name: 'Sales & CRM',
    legacy_prefix: 'accounts',
    available_actions: ['view', 'create', 'edit', 'delete', 'assign', 'reassign', 'upload', 'download', 'import', 'export', 'print', 'share'],
    cards: [
      { key: 'account_health', label: 'Account Health Score' },
      { key: 'credit_exposure', label: 'Credit Exposure Card' },
    ],
    fields: [
      { key: 'gstin', label: 'GSTIN / Tax ID' },
      { key: 'credit_limit', label: 'Credit Limit', sensitive: true },
      { key: 'payment_terms', label: 'Payment Terms', sensitive: true },
      { key: 'pan_number', label: 'PAN Number', sensitive: true },
    ],
    sort_order: 5,
  },
  {
    module_key: 'contacts',
    label: 'Contacts',
    group_name: 'Sales & CRM',
    legacy_prefix: 'contacts',
    available_actions: ['view', 'create', 'edit', 'delete', 'import', 'export', 'share'],
    cards: [{ key: 'stakeholder_map', label: 'Stakeholder Map' }],
    fields: [
      { key: 'email', label: 'Email Address' },
      { key: 'mobile', label: 'Mobile Number' },
    ],
    sort_order: 6,
  },
  {
    module_key: 'opportunities',
    label: 'Opportunities & Pipeline',
    group_name: 'Sales & CRM',
    legacy_prefix: 'opportunities',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'assign', 'reassign', 'upload', 'download', 'import', 'export', 'print', 'share', 'cancel', 'reopen'],
    cards: [
      { key: 'pipeline_board', label: 'Pipeline Stage Board' },
      { key: 'win_probability', label: 'Weighted Forecast Card' },
    ],
    fields: [
      { key: 'deal_value', label: 'Deal Value' },
      { key: 'expected_margin', label: 'Expected Margin %', sensitive: true },
      { key: 'discount_limit', label: 'Discount Limit %', sensitive: true },
      { key: 'competitor_notes', label: 'Competitor Notes' },
    ],
    sort_order: 7,
  },
  {
    module_key: 'boq',
    label: 'BOQ & Technical Design',
    group_name: 'Commercial',
    legacy_prefix: 'products',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'assign', 'upload', 'download', 'import', 'export', 'print', 'share', 'reopen'],
    cards: [
      { key: 'boq_duplicates', label: 'Duplicate BOQ Alerts' },
      { key: 'costing_summary', label: 'Costing Rollup Card' },
    ],
    fields: [
      { key: 'purchase_price', label: 'Purchase / Base Cost', sensitive: true },
      { key: 'costing_sheet', label: 'Internal Costing Sheet', sensitive: true },
      { key: 'vendor_quote', label: 'Vendor Quote Rate', sensitive: true },
      { key: 'profit_margin', label: 'Profit Margin %', sensitive: true },
    ],
    sort_order: 8,
  },
  {
    module_key: 'quotations',
    label: 'Quotations & Proposals',
    group_name: 'Commercial',
    legacy_prefix: 'quotations',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'assign', 'upload', 'download', 'export', 'print', 'share', 'cancel', 'reopen'],
    cards: [
      { key: 'quote_margin_card', label: 'Quote Margin Summary' },
      { key: 'approval_chain', label: 'Discount Approval Chain' },
    ],
    fields: [
      { key: 'unit_price', label: 'Unit Selling Price' },
      { key: 'purchase_price', label: 'Purchase Cost Price', sensitive: true },
      { key: 'profit_margin', label: 'Profit Margin %', sensitive: true },
      { key: 'discount_limit', label: 'Discount % / Limit', sensitive: true },
      { key: 'tax_amount', label: 'GST / Tax Breakup' },
    ],
    sort_order: 9,
  },
  {
    module_key: 'sales_orders',
    label: 'Sales Orders',
    group_name: 'Commercial',
    legacy_prefix: 'orders',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'assign', 'upload', 'download', 'export', 'print', 'share', 'cancel', 'reopen', 'post_erp'],
    cards: [
      { key: 'order_fulfillment', label: 'Order Fulfillment Card' },
      { key: 'erp_sync_status', label: 'ERP Posting Status' },
    ],
    fields: [
      { key: 'order_value', label: 'Order Value' },
      { key: 'po_number', label: 'Customer PO Number' },
      { key: 'profit_margin', label: 'Order Margin %', sensitive: true },
      { key: 'erp_doc_no', label: 'ERP Document Number' },
    ],
    sort_order: 10,
  },
  {
    module_key: 'invoices',
    label: 'Invoices & GST',
    group_name: 'Finance',
    legacy_prefix: 'invoices',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'upload', 'download', 'export', 'print', 'share', 'cancel', 'reopen', 'post_erp'],
    cards: [
      { key: 'ageing_buckets', label: 'AR Ageing Buckets' },
      { key: 'gst_summary', label: 'GST Liability Summary' },
    ],
    fields: [
      { key: 'invoice_amount', label: 'Invoice Total' },
      { key: 'gst_breakup', label: 'CGST/SGST/IGST' },
      { key: 'financial_data', label: 'GL / Ledger Mapping', sensitive: true },
      { key: 'cost_centre', label: 'Cost Centre' },
    ],
    sort_order: 11,
  },
  {
    module_key: 'payments',
    label: 'Payments & Receipts',
    group_name: 'Finance',
    legacy_prefix: 'payments',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'upload', 'download', 'export', 'print', 'cancel', 'post_erp'],
    cards: [
      { key: 'collection_card', label: 'Collections Overview' },
      { key: 'bank_recon', label: 'Bank Reconciliation' },
    ],
    fields: [
      { key: 'amount_received', label: 'Amount Received' },
      { key: 'bank_details', label: 'Bank Account / UTR', sensitive: true },
      { key: 'tds_deduction', label: 'TDS Deduction', sensitive: true },
    ],
    sort_order: 12,
  },
  {
    module_key: 'projects',
    label: 'Projects & Delivery',
    group_name: 'Operations',
    legacy_prefix: 'projects',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'assign', 'reassign', 'upload', 'download', 'export', 'print', 'share', 'cancel', 'reopen'],
    cards: [
      { key: 'project_milestones', label: 'Milestones & Timeline' },
      { key: 'site_budget', label: 'Site Cost vs Budget' },
    ],
    fields: [
      { key: 'project_budget', label: 'Project Budget', sensitive: true },
      { key: 'actual_cost', label: 'Actual Execution Cost', sensitive: true },
      { key: 'dispatch_date', label: 'Dispatch Date' },
    ],
    sort_order: 13,
  },
  {
    module_key: 'support',
    label: 'Support & AMC',
    group_name: 'Operations',
    legacy_prefix: 'tickets',
    available_actions: ['view', 'create', 'edit', 'delete', 'assign', 'reassign', 'upload', 'download', 'export', 'print', 'share', 'cancel', 'reopen'],
    cards: [
      { key: 'sla_tracker', label: 'SLA Breach Tracker' },
      { key: 'amc_renewals', label: 'AMC Renewals Card' },
    ],
    fields: [
      { key: 'sla_priority', label: 'SLA Priority' },
      { key: 'service_cost', label: 'Service Charge / Cost', sensitive: true },
    ],
    sort_order: 14,
  },
  {
    module_key: 'hr',
    label: 'HR & Team Master',
    group_name: 'People',
    legacy_prefix: 'users',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'assign', 'upload', 'download', 'import', 'export', 'print', 'manage_settings'],
    cards: [
      { key: 'headcount_summary', label: 'Headcount Summary' },
      { key: 'org_hierarchy', label: 'Reporting Org Chart' },
    ],
    fields: [
      { key: 'employee_code', label: 'Employee Code' },
      { key: 'salary_ctc', label: 'Salary / CTC', sensitive: true },
      { key: 'personal_address', label: 'Home Address', sensitive: true },
      { key: 'emergency_contact', label: 'Alternate Contact' },
    ],
    sort_order: 15,
  },
  {
    module_key: 'approvals',
    label: 'Approvals & Workflows',
    group_name: 'Governance',
    legacy_prefix: 'approvals',
    available_actions: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'assign', 'reassign', 'export', 'manage_settings'],
    cards: [
      { key: 'pending_approvals', label: 'Pending Approvals Queue' },
      { key: 'escalation_matrix', label: 'Escalation Rules' },
    ],
    fields: [
      { key: 'approval_limit', label: 'Approval Limit', sensitive: true },
      { key: 'decision_remarks', label: 'Decision Remarks' },
    ],
    sort_order: 16,
  },
  {
    module_key: 'erp',
    label: 'ERP Integration (D365 BC)',
    group_name: 'Integrations',
    legacy_prefix: 'integrations',
    available_actions: ['view', 'create', 'edit', 'approve', 'upload', 'download', 'import', 'export', 'post_erp', 'manage_settings'],
    cards: [
      { key: 'sync_health', label: 'ERP Sync Health Card' },
      { key: 'posting_queue', label: 'Posting Queue' },
    ],
    fields: [
      { key: 'erp_credentials', label: 'ERP API Settings', sensitive: true },
      { key: 'posting_payload', label: 'Posting Payload' },
    ],
    sort_order: 17,
  },
  {
    module_key: 'reports',
    label: 'Reports & Analytics',
    group_name: 'Governance',
    legacy_prefix: 'reports',
    available_actions: ['view', 'create', 'edit', 'delete', 'download', 'export', 'print', 'share', 'manage_settings'],
    cards: [
      { key: 'executive_bi', label: 'Executive BI Suite' },
      { key: 'financial_reports', label: 'Financial Statements' },
    ],
    fields: [
      { key: 'profit_margin', label: 'Margin Columns', sensitive: true },
      { key: 'financial_data', label: 'Financial Totals', sensitive: true },
    ],
    sort_order: 18,
  },
  {
    module_key: 'settings',
    label: 'Settings & Audit Log',
    group_name: 'Administration',
    legacy_prefix: 'tenants',
    available_actions: ['view', 'edit', 'export', 'print', 'manage_settings'],
    cards: [
      { key: 'tenant_config', label: 'Company Configuration' },
      { key: 'security_audit', label: 'Security & Audit Trail' },
    ],
    fields: [
      { key: 'security_policy', label: 'Lockout & Password Policy', sensitive: true },
      { key: 'audit_payload', label: 'Audit Change Diff' },
    ],
    sort_order: 19,
  },
];

export const DEFAULT_ORG_MASTERS: Array<{ master_type: string; code: string; name: string; parent_code?: string }> = [
  { master_type: 'business_unit', code: 'BU-HVAC', name: 'HVAC & Air Systems' },
  { master_type: 'business_unit', code: 'BU-PROJ', name: 'Turnkey Projects' },
  { master_type: 'business_unit', code: 'BU-SERV', name: 'Service & AMC' },
  { master_type: 'business_unit', code: 'BU-CORP', name: 'Corporate & Shared' },

  { master_type: 'branch', code: 'BR-DEL', name: 'New Delhi HQ' },
  { master_type: 'branch', code: 'BR-MUM', name: 'Mumbai West' },
  { master_type: 'branch', code: 'BR-BLR', name: 'Bengaluru South' },

  { master_type: 'department', code: 'DEPT-SALES', name: 'Sales' },
  { master_type: 'department', code: 'DEPT-ENG', name: 'Engineering & BOQ' },
  { master_type: 'department', code: 'DEPT-OPS', name: 'Projects & Operations' },
  { master_type: 'department', code: 'DEPT-FIN', name: 'Finance & Accounts' },
  { master_type: 'department', code: 'DEPT-HR', name: 'Human Resources' },
  { master_type: 'department', code: 'DEPT-SUP', name: 'Support & AMC' },

  { master_type: 'sub_department', code: 'SUB-PRESALES', name: 'Pre-Sales & Estimation', parent_code: 'DEPT-SALES' },
  { master_type: 'sub_department', code: 'SUB-KEYACC', name: 'Key Accounts', parent_code: 'DEPT-SALES' },
  { master_type: 'sub_department', code: 'SUB-AR', name: 'Accounts Receivable', parent_code: 'DEPT-FIN' },

  { master_type: 'designation', code: 'DES-BH', name: 'Business Head' },
  { master_type: 'designation', code: 'DES-MGR', name: 'Manager' },
  { master_type: 'designation', code: 'DES-EXEC', name: 'Executive' },
  { master_type: 'designation', code: 'DES-ADM', name: 'Administrator' },

  { master_type: 'cost_centre', code: 'CC-100', name: 'Corporate HQ' },
  { master_type: 'cost_centre', code: 'CC-200', name: 'Commercial Operations' },

  { master_type: 'territory', code: 'REG-NORTH', name: 'North Region' },
  { master_type: 'territory', code: 'REG-WEST', name: 'West Region' },
  { master_type: 'territory', code: 'REG-SOUTH', name: 'South Region' },
  { master_type: 'territory', code: 'REG-EAST', name: 'East Region' },
  { master_type: 'territory', code: 'REG-EXPORT', name: 'International / Export' },

  { master_type: 'payment_terms', code: 'PT-NET15', name: 'Net 15 Days' },
  { master_type: 'payment_terms', code: 'PT-NET30', name: 'Net 30 Days' },
  { master_type: 'payment_terms', code: 'PT-NET45', name: 'Net 45 Days' },
  { master_type: 'payment_terms', code: 'PT-ADV50', name: '50% Advance / 50% Dispatch' },

  { master_type: 'tax', code: 'TAX-GST5', name: 'GST 5%' },
  { master_type: 'tax', code: 'TAX-GST12', name: 'GST 12%' },
  { master_type: 'tax', code: 'TAX-GST18', name: 'GST 18%' },
  { master_type: 'tax', code: 'TAX-GST28', name: 'GST 28%' },

  { master_type: 'warehouse', code: 'WH-HQ', name: 'Main Central Warehouse' },
  { master_type: 'currency', code: 'CUR-INR', name: 'INR — Indian Rupee' },
  { master_type: 'currency', code: 'CUR-USD', name: 'USD — US Dollar' },
  { master_type: 'uom', code: 'UOM-NOS', name: 'Numbers (Nos)' },
  { master_type: 'uom', code: 'UOM-SET', name: 'Set' },
  { master_type: 'uom', code: 'UOM-SQM', name: 'Square Meter (SqM)' },
];

const RBAC_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS rbac_sequences (
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    seq_key   text NOT NULL,
    next_val  int NOT NULL DEFAULT 1,
    PRIMARY KEY (tenant_id, seq_key)
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_master_registry (
    master_key        text PRIMARY KEY,
    label             text NOT NULL,
    group_name        text NOT NULL,
    master_type       text,
    description       text,
    available_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
    is_system         boolean NOT NULL DEFAULT true,
    is_active         boolean NOT NULL DEFAULT true,
    sort_order        int NOT NULL DEFAULT 100,
    created_at        timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_masters (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    master_type   text NOT NULL,
    code          text NOT NULL,
    name          text NOT NULL,
    parent_code   text,
    metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_active     boolean NOT NULL DEFAULT true,
    is_deleted    boolean NOT NULL DEFAULT false,
    deleted_at    timestamptz,
    deleted_by    uuid REFERENCES users(id) ON DELETE SET NULL,
    delete_reason text,
    updated_by    uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, master_type, code)
  )`,
  // Relax old rigid CHECK constraint on master_type if it exists so new registered masters work dynamically
  `ALTER TABLE rbac_masters DROP CONSTRAINT IF EXISTS rbac_masters_master_type_check`,
  `ALTER TABLE rbac_masters ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb`,
  `ALTER TABLE rbac_masters ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false`,
  `ALTER TABLE rbac_masters ADD COLUMN IF NOT EXISTS deleted_at timestamptz`,
  `ALTER TABLE rbac_masters ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE rbac_masters ADD COLUMN IF NOT EXISTS delete_reason text`,
  `ALTER TABLE rbac_masters ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id) ON DELETE SET NULL`,
  `ALTER TABLE rbac_masters ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_masters_tenant_type ON rbac_masters(tenant_id, master_type)`,
  `CREATE TABLE IF NOT EXISTS rbac_role_meta (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role_id            uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    role_code          text NOT NULL,
    parent_role_id     uuid REFERENCES roles(id) ON DELETE SET NULL,
    data_scope         text NOT NULL DEFAULT 'own' CHECK (data_scope IN ('own','team','hierarchy','department','branch','territory','company','all_companies','custom')),
    approval_authority boolean NOT NULL DEFAULT false,
    approval_limit     numeric(14,2) NOT NULL DEFAULT 0,
    status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
    effective_from     date,
    effective_until    date,
    created_reason     text,
    updated_reason     text,
    updated_by         uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, role_id)
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_master_permissions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role_id    uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    master_key text NOT NULL,
    action_key text NOT NULL,
    allowed    boolean NOT NULL DEFAULT false,
    data_scope text NOT NULL DEFAULT 'own' CHECK (data_scope IN ('own','team','hierarchy','department','branch','territory','company','all_companies','custom')),
    updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, role_id, master_key, action_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_master_perms_role ON rbac_master_permissions(tenant_id, role_id)`,
  `CREATE TABLE IF NOT EXISTS rbac_user_master_overrides (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    master_key text NOT NULL,
    action_key text NOT NULL,
    effect     text NOT NULL CHECK (effect IN ('grant','deny')),
    data_scope text CHECK (data_scope IS NULL OR data_scope IN ('own','team','hierarchy','department','branch','territory','company','all_companies','custom')),
    reason     text NOT NULL,
    expires_at timestamptz,
    granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id, master_key, action_key)
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_master_approval_rules (
    id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    master_key                 text NOT NULL,
    action_key                 text NOT NULL,
    approval_required          boolean NOT NULL DEFAULT false,
    approval_level             int NOT NULL DEFAULT 1,
    approver_role_id           uuid REFERENCES roles(id) ON DELETE SET NULL,
    approver_user_id           uuid REFERENCES users(id) ON DELETE SET NULL,
    reporting_manager_approval boolean NOT NULL DEFAULT false,
    escalation_hours           int NOT NULL DEFAULT 24,
    escalation_role_id         uuid REFERENCES roles(id) ON DELETE SET NULL,
    mandatory_reason           boolean NOT NULL DEFAULT true,
    updated_by                 uuid REFERENCES users(id) ON DELETE SET NULL,
    updated_at                 timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, master_key, action_key)
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_master_change_requests (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    master_key       text NOT NULL,
    master_name      text NOT NULL,
    record_id        text,
    action_key       text NOT NULL,
    previous_value   jsonb,
    updated_value    jsonb,
    reason           text NOT NULL,
    requested_by     uuid REFERENCES users(id) ON DELETE SET NULL,
    requested_name   text,
    requester_role   text,
    status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
    required_level   int NOT NULL DEFAULT 1,
    current_level    int NOT NULL DEFAULT 1,
    approver_role_id uuid REFERENCES roles(id) ON DELETE SET NULL,
    approver_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_by      uuid REFERENCES users(id) ON DELETE SET NULL,
    approved_name    text,
    decision_reason  text,
    decided_at       timestamptz,
    source           text NOT NULL DEFAULT 'web_ui',
    created_at       timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_chg_req_status ON rbac_master_change_requests(tenant_id, status, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS rbac_master_audit (
    id               bigserial PRIMARY KEY,
    tenant_id        uuid NOT NULL,
    master_key       text NOT NULL,
    master_name      text NOT NULL,
    record_id        text,
    action_key       text NOT NULL,
    previous_value   jsonb,
    updated_value    jsonb,
    reason           text NOT NULL,
    modified_by      uuid,
    modified_by_name text,
    user_role        text,
    approved_by      uuid,
    approved_by_name text,
    approval_status  text NOT NULL DEFAULT 'not_required',
    source           text NOT NULL DEFAULT 'web_ui',
    created_at       timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_master_audit_tenant ON rbac_master_audit(tenant_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS user_profiles (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id                 uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_code               text NOT NULL,
    employee_code           text NOT NULL,
    first_name              text NOT NULL,
    middle_name             text,
    last_name               text NOT NULL DEFAULT '',
    full_name               text NOT NULL,
    official_email          text NOT NULL,
    alternate_email         text,
    mobile                  text,
    alternate_mobile        text,
    dob                     date,
    gender                  text,
    address                 text,
    city                    text,
    state                   text,
    country                 text DEFAULT 'India',
    pin_code                text,
    avatar_url              text,
    account_status          text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','pending_activation','locked','suspended','inactive')),
    must_change_password    boolean NOT NULL DEFAULT false,
    failed_login_attempts   int NOT NULL DEFAULT 0,
    locked_until            timestamptz,
    last_password_change_at timestamptz,
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id),
    UNIQUE (tenant_id, user_code)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_profiles_tenant_emp ON user_profiles(tenant_id, employee_code)`,
  `CREATE INDEX IF NOT EXISTS idx_user_profiles_user ON user_profiles(user_id)`,
  `CREATE TABLE IF NOT EXISTS user_organization (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id               uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    business_unit         text,
    branch_location       text,
    department            text,
    sub_department        text,
    designation           text,
    employee_type         text NOT NULL DEFAULT 'Permanent' CHECK (employee_type IN ('Permanent','Contract','Consultant')),
    reporting_manager_id  uuid REFERENCES users(id) ON DELETE SET NULL,
    functional_manager_id uuid REFERENCES users(id) ON DELETE SET NULL,
    joining_date          date,
    primary_role_id       uuid REFERENCES roles(id) ON DELETE SET NULL,
    cost_centre           text,
    employment_status     text NOT NULL DEFAULT 'Active' CHECK (employment_status IN ('Active','Inactive','Resigned')),
    updated_at            timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_modules (
    module_key        text PRIMARY KEY,
    label             text NOT NULL,
    group_name        text NOT NULL,
    legacy_prefix     text NOT NULL,
    available_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
    cards             jsonb NOT NULL DEFAULT '[]'::jsonb,
    fields            jsonb NOT NULL DEFAULT '[]'::jsonb,
    sort_order        int NOT NULL DEFAULT 100
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_role_permissions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role_id    uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    module_key text NOT NULL,
    action_key text NOT NULL,
    allowed    boolean NOT NULL DEFAULT false,
    data_scope text NOT NULL DEFAULT 'own' CHECK (data_scope IN ('own','team','hierarchy','department','branch','territory','company','all_companies','custom')),
    card_flags jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, role_id, module_key, action_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_role_perms_role ON rbac_role_permissions(tenant_id, role_id)`,
  `CREATE TABLE IF NOT EXISTS rbac_user_roles (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id          uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    is_primary       boolean NOT NULL DEFAULT false,
    effective_from   date,
    effective_to     date,
    delegated_by     uuid REFERENCES users(id) ON DELETE SET NULL,
    department_scope text,
    company_scope    text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id, role_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_user_roles_user ON rbac_user_roles(tenant_id, user_id)`,
  `CREATE TABLE IF NOT EXISTS rbac_user_permissions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    module_key text NOT NULL,
    action_key text NOT NULL,
    effect     text NOT NULL CHECK (effect IN ('grant','deny')),
    data_scope text CHECK (data_scope IS NULL OR data_scope IN ('own','team','hierarchy','department','branch','territory','company','all_companies','custom')),
    reason     text,
    expires_at timestamptz,
    granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id, module_key, action_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_user_perms_user ON rbac_user_permissions(tenant_id, user_id)`,
  `CREATE TABLE IF NOT EXISTS rbac_field_permissions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role_id      uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    module_key   text NOT NULL,
    field_key    text NOT NULL,
    access_level text NOT NULL DEFAULT 'visible' CHECK (access_level IN ('visible','hidden','read_only','editable','mandatory','approval_required')),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, role_id, module_key, field_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_field_perms_role ON rbac_field_permissions(tenant_id, role_id)`,
  `CREATE TABLE IF NOT EXISTS rbac_user_territories (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    territory_code text NOT NULL,
    region_name    text NOT NULL,
    is_primary     boolean NOT NULL DEFAULT false,
    created_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id, territory_code)
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_reporting_hierarchy (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id               uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    manager_id            uuid REFERENCES users(id) ON DELETE SET NULL,
    functional_manager_id uuid REFERENCES users(id) ON DELETE SET NULL,
    level_depth           int NOT NULL DEFAULT 0,
    approval_limit        numeric(14,2) NOT NULL DEFAULT 0,
    updated_at            timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS rbac_account_activations (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL,
    purpose    text NOT NULL CHECK (purpose IN ('activation','password_reset')),
    expires_at timestamptz NOT NULL,
    used_at    timestamptz,
    created_by uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rbac_activations_token ON rbac_account_activations(token_hash)`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts int NOT NULL DEFAULT 0`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until timestamptz`,
];

function splitFullName(fullName: string): { first: string; middle: string | null; last: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: 'User', middle: null, last: '' };
  if (parts.length === 1) return { first: parts[0], middle: null, last: '' };
  if (parts.length === 2) return { first: parts[0], middle: null, last: parts[1] };
  return { first: parts[0], middle: parts.slice(1, -1).join(' '), last: parts[parts.length - 1] };
}

/**
 * Helper to execute a batched multi-row INSERT with explicit placeholders.
 */
async function batchInsert(
  db: DbRunner,
  prefix: string,
  rowValues: unknown[][],
  columnCasts: string[] = [],
  suffix = '',
  chunkSize = 150,
): Promise<void> {
  if (!rowValues.length) return;
  const colCount = rowValues[0].length;
  for (let i = 0; i < rowValues.length; i += chunkSize) {
    const chunk = rowValues.slice(i, i + chunkSize);
    const params: unknown[] = [];
    const tuples: string[] = [];
    for (const row of chunk) {
      const placeholders: string[] = [];
      for (let c = 0; c < colCount; c++) {
        params.push(row[c]);
        placeholders.push(`$${params.length}${columnCasts[c] ?? ''}`);
      }
      tuples.push(`(${placeholders.join(',')})`);
    }
    await db.query(`${prefix} VALUES ${tuples.join(',')} ${suffix}`, params);
  }
}

/**
 * Default-deny initializer for new custom roles:
 * Every module action and every master action starts FALSE until Company Admin explicitly grants it.
 * Only system wildcard (`*`) admin bootstrap roles receive full permissions.
 */
export async function initializeBlankRoleMatrix(
  db: DbRunner,
  tenantId: string,
  roleId: string,
  defaultScope: DataScope = 'own',
  grantAll = false,
): Promise<void> {
  const masters = await db.query<{ master_key: string; available_actions: string[] } & QueryResultRow>(
    `SELECT master_key, available_actions FROM rbac_master_registry WHERE is_active = true`,
  );
  const scope = grantAll ? 'company' : defaultScope;

  const masterRows: unknown[][] = [];
  for (const m of masters.rows) {
    const actions = Array.isArray(m.available_actions) && m.available_actions.length
      ? m.available_actions
      : MASTER_ACTIONS;
    for (const action of actions) {
      masterRows.push([tenantId, roleId, m.master_key, action, grantAll, scope]);
    }
  }
  await batchInsert(
    db,
    `INSERT INTO rbac_master_permissions (tenant_id, role_id, master_key, action_key, allowed, data_scope)`,
    masterRows,
    ['', '', '', '', '', ''],
    `ON CONFLICT (tenant_id, role_id, master_key, action_key) DO NOTHING`,
  );

  const moduleRows: unknown[][] = [];
  const fieldRows: unknown[][] = [];
  for (const mod of RBAC_MODULES) {
    const cardFlags = JSON.stringify(
      Object.fromEntries(mod.cards.map((c) => [c.key, grantAll])),
    );
    for (const action of mod.available_actions) {
      moduleRows.push([tenantId, roleId, mod.module_key, action, grantAll, scope, cardFlags]);
    }
    for (const fld of mod.fields) {
      const level: FieldAccessLevel = grantAll ? 'editable' : fld.sensitive ? 'hidden' : 'read_only';
      fieldRows.push([tenantId, roleId, mod.module_key, fld.key, level]);
    }
  }
  await batchInsert(
    db,
    `INSERT INTO rbac_role_permissions (tenant_id, role_id, module_key, action_key, allowed, data_scope, card_flags)`,
    moduleRows,
    ['', '', '', '', '', '', '::jsonb'],
    `ON CONFLICT (tenant_id, role_id, module_key, action_key) DO NOTHING`,
  );
  await batchInsert(
    db,
    `INSERT INTO rbac_field_permissions (tenant_id, role_id, module_key, field_key, access_level)`,
    fieldRows,
    ['', '', '', '', ''],
    `ON CONFLICT (tenant_id, role_id, module_key, field_key) DO NOTHING`,
  );
}

export async function ensureRbacSchemaAndSeed(db: DbRunner): Promise<void> {
  for (const stmt of RBAC_DDL) {
    await db.query(stmt);
  }

  // Batch upsert default masters dynamically into rbac_master_registry
  const actionsJson = JSON.stringify(MASTER_ACTIONS);
  await batchInsert(
    db,
    `INSERT INTO rbac_master_registry (master_key, label, group_name, master_type, description, available_actions, is_system, is_active, sort_order)`,
    DEFAULT_MASTER_REGISTRY.map((m) => [
      m.master_key,
      m.label,
      m.group_name,
      m.master_type ?? null,
      m.description,
      actionsJson,
      true,
      true,
      m.sort_order,
    ]),
    ['', '', '', '', '', '::jsonb', '', '', ''],
    `ON CONFLICT (master_key) DO UPDATE SET
       label = EXCLUDED.label,
       group_name = EXCLUDED.group_name,
       master_type = EXCLUDED.master_type,
       description = EXCLUDED.description,
       available_actions = EXCLUDED.available_actions,
       sort_order = EXCLUDED.sort_order`,
  );

  // Batch upsert module catalogue (idempotent)
  await batchInsert(
    db,
    `INSERT INTO rbac_modules (module_key, label, group_name, legacy_prefix, available_actions, cards, fields, sort_order)`,
    RBAC_MODULES.map((mod) => [
      mod.module_key,
      mod.label,
      mod.group_name,
      mod.legacy_prefix,
      JSON.stringify(mod.available_actions),
      JSON.stringify(mod.cards),
      JSON.stringify(mod.fields),
      mod.sort_order,
    ]),
    ['', '', '', '', '::jsonb', '::jsonb', '::jsonb', ''],
    `ON CONFLICT (module_key) DO UPDATE SET
       label = EXCLUDED.label,
       group_name = EXCLUDED.group_name,
       legacy_prefix = EXCLUDED.legacy_prefix,
       available_actions = EXCLUDED.available_actions,
       cards = EXCLUDED.cards,
       fields = EXCLUDED.fields,
       sort_order = EXCLUDED.sort_order`,
  );

  const tenants = await db.query<{ id: string } & QueryResultRow>('SELECT id FROM tenants');
  for (const t of tenants.rows) {
    const tenantId = t.id;

    // Batch seed base master reference records (only if missing)
    await batchInsert(
      db,
      `INSERT INTO rbac_masters (tenant_id, master_type, code, name, parent_code)`,
      DEFAULT_ORG_MASTERS.map((m) => [tenantId, m.master_type, m.code, m.name, m.parent_code ?? null]),
      ['', '', '', '', ''],
      `ON CONFLICT (tenant_id, master_type, code) DO NOTHING`,
    );

    // Backfill rbac_role_meta and blank/default-deny permission matrices in bulk
    const rolesRes = await db.query<{ id: string; code: string; permissions: string[] } & QueryResultRow>(
      `SELECT id, code, permissions FROM roles WHERE tenant_id = $1 OR tenant_id IS NULL ORDER BY created_at ASC`,
      [tenantId],
    );
    const existingCountsRes = await db.query<{ role_id: string; c: number } & QueryResultRow>(
      `SELECT role_id, COUNT(*)::int AS c FROM rbac_master_permissions WHERE tenant_id = $1 GROUP BY role_id`,
      [tenantId],
    );
    const matrixCountByRole = new Map(existingCountsRes.rows.map((r) => [r.role_id, Number(r.c)]));

    let roleSeq = 1;
    const roleMetaRows: unknown[][] = [];
    const rolesNeedingMatrix: Array<{ id: string; grantAll: boolean }> = [];
    for (const r of rolesRes.rows) {
      const isCompanyBootstrapAdmin =
        (r.permissions ?? []).includes('*') ||
        r.code === 'platform_admin' ||
        r.code === 'tenant_admin' ||
        r.code === 'company_admin';

      const roleCode = `ROL-${String(roleSeq++).padStart(5, '0')}`;
      roleMetaRows.push([tenantId, r.id, roleCode, isCompanyBootstrapAdmin ? 'company' : 'own', isCompanyBootstrapAdmin, 'active']);
      if ((matrixCountByRole.get(r.id) ?? 0) === 0) {
        rolesNeedingMatrix.push({ id: r.id, grantAll: isCompanyBootstrapAdmin });
      }
    }
    await batchInsert(
      db,
      `INSERT INTO rbac_role_meta (tenant_id, role_id, role_code, data_scope, approval_authority, status)`,
      roleMetaRows,
      ['', '', '', '', '', ''],
      `ON CONFLICT (tenant_id, role_id) DO NOTHING`,
    );
    for (const item of rolesNeedingMatrix) {
      await initializeBlankRoleMatrix(db, tenantId, item.id, 'own', item.grantAll);
    }

    await db.query(
      `INSERT INTO rbac_sequences (tenant_id, seq_key, next_val)
       VALUES ($1, 'role_code', $2)
       ON CONFLICT (tenant_id, seq_key) DO UPDATE SET next_val = GREATEST(rbac_sequences.next_val, EXCLUDED.next_val)`,
      [tenantId, roleSeq],
    );

    // Backfill user_profiles, user_organization, rbac_user_roles, rbac_reporting_hierarchy in bulk
    const membersRes = await db.query<{
      user_id: string;
      email: string;
      full_name: string;
      phone: string | null;
      mobile: string | null;
      address: string | null;
      date_of_birth: string | null;
      avatar_url: string | null;
      user_status: string;
      role_id: string;
      title: string | null;
      employee_code: string | null;
      department: string | null;
      reporting_manager_id: string | null;
      joining_date: string | null;
      tu_status: string;
    } & QueryResultRow>(
      `SELECT u.id AS user_id, u.email, u.full_name, u.phone, u.mobile, u.address,
              u.date_of_birth::text AS date_of_birth, u.avatar_url, u.status AS user_status,
              tu.role_id, tu.title, tu.employee_code, tu.department,
              tu.reporting_manager_id, tu.joining_date::text AS joining_date, tu.status AS tu_status
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
        WHERE tu.tenant_id = $1
        ORDER BY tu.created_at ASC`,
      [tenantId],
    );

    const existingProfilesRes = await db.query<{ user_id: string } & QueryResultRow>(
      `SELECT user_id FROM user_profiles WHERE tenant_id = $1`,
      [tenantId],
    );
    const existingProfileIds = new Set(existingProfilesRes.rows.map((p) => p.user_id));

    const existingSeq = await db.query<{ seq_key: string; next_val: number } & QueryResultRow>(
      `SELECT seq_key, next_val FROM rbac_sequences WHERE tenant_id = $1`,
      [tenantId],
    );
    let userSeq = existingSeq.rows.find((s) => s.seq_key === 'user_code')?.next_val ?? 1;
    let empSeq = existingSeq.rows.find((s) => s.seq_key === 'emp_code')?.next_val ?? 1;

    const newProfileRows: unknown[][] = [];
    const orgRows: unknown[][] = [];
    const userRoleRows: unknown[][] = [];
    const hierarchyRows: unknown[][] = [];

    for (const m of membersRes.rows) {
      if (!existingProfileIds.has(m.user_id)) {
        const parts = splitFullName(m.full_name);
        const userCode = `USR-${String(userSeq++).padStart(5, '0')}`;
        const empCode = m.employee_code && m.employee_code.trim()
          ? m.employee_code.trim()
          : `EMP-${String(empSeq++).padStart(5, '0')}`;
        const accStatus = m.user_status === 'disabled' || m.tu_status === 'disabled'
          ? 'inactive'
          : m.tu_status === 'invited'
            ? 'pending_activation'
            : 'active';

        newProfileRows.push([
          tenantId,
          m.user_id,
          userCode,
          empCode,
          parts.first,
          parts.middle,
          parts.last,
          m.full_name,
          m.email,
          m.mobile ?? m.phone ?? null,
          m.date_of_birth ?? null,
          m.address ?? null,
          m.avatar_url ?? null,
          accStatus,
        ]);
      }

      orgRows.push([
        tenantId,
        m.user_id,
        m.department ?? null,
        m.title ?? null,
        m.reporting_manager_id ?? null,
        m.joining_date ?? null,
        m.role_id,
        m.tu_status === 'disabled' ? 'Inactive' : 'Active',
      ]);
      userRoleRows.push([tenantId, m.user_id, m.role_id, true]);
      hierarchyRows.push([tenantId, m.user_id, m.reporting_manager_id ?? null, 0]);
    }

    await batchInsert(
      db,
      `INSERT INTO user_profiles
         (tenant_id, user_id, user_code, employee_code, first_name, middle_name, last_name, full_name,
          official_email, mobile, dob, address, avatar_url, account_status)`,
      newProfileRows,
      ['', '', '', '', '', '', '', '', '', '', '::date', '', '', ''],
      `ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    );
    await batchInsert(
      db,
      `INSERT INTO user_organization
         (tenant_id, user_id, department, designation, reporting_manager_id, joining_date, primary_role_id, employment_status)`,
      orgRows,
      ['', '', '', '', '', '::date', '', ''],
      `ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    );
    await batchInsert(
      db,
      `INSERT INTO rbac_user_roles (tenant_id, user_id, role_id, is_primary)`,
      userRoleRows,
      ['', '', '', ''],
      `ON CONFLICT (tenant_id, user_id, role_id) DO NOTHING`,
    );
    await batchInsert(
      db,
      `INSERT INTO rbac_reporting_hierarchy (tenant_id, user_id, manager_id, level_depth)`,
      hierarchyRows,
      ['', '', '', ''],
      `ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    );

    await db.query(
      `INSERT INTO rbac_sequences (tenant_id, seq_key, next_val)
       VALUES ($1, 'user_code', $2)
       ON CONFLICT (tenant_id, seq_key) DO UPDATE SET next_val = GREATEST(rbac_sequences.next_val, EXCLUDED.next_val)`,
      [tenantId, userSeq],
    );
    await db.query(
      `INSERT INTO rbac_sequences (tenant_id, seq_key, next_val)
       VALUES ($1, 'emp_code', $2)
       ON CONFLICT (tenant_id, seq_key) DO UPDATE SET next_val = GREATEST(rbac_sequences.next_val, EXCLUDED.next_val)`,
      [tenantId, empSeq],
    );
  }
}
