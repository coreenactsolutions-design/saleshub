export type FieldType =
  | 'text' | 'textarea' | 'number' | 'money' | 'date' | 'select' | 'bool' | 'tags' | 'ref';

export interface Option { value: string; label: string }

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  options?: Option[];
  ref?: string;
  required?: boolean;
  full?: boolean;
  hint?: string;
  placeholder?: string;
  readOnly?: boolean;
  computed?: (values: Record<string, any>) => any;
}

export type ColumnType =
  | 'text' | 'money' | 'date' | 'datetime' | 'badge' | 'num' | 'tags' | 'sub' | 'owner' | 'progress';

export interface Column {
  key: string;
  label: string;
  type?: ColumnType;
  subKey?: string;
  align?: 'left' | 'right';
  width?: string;
  render?: (row: any) => any;
}

export interface Filter {
  key: string;
  label: string;
  options: Option[];
}

export interface ResourceConfig {
  key: string;
  title: string;
  subtitle: string;
  endpoint: string;
  permission: string;
  singular: string;
  columns: Column[];
  fields: Field[];
  filters?: Filter[];
  dateField?: string;
  createLabel?: string;
  detailPath?: string;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  searchPlaceholder?: string;
  exportable?: boolean;
}

const opts = (values: string[], labels?: Record<string, string>): Option[] =>
  values.map((v) => ({ value: v, label: labels?.[v] ?? v.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) }));

export const OWNER_REF: Field = { name: 'owner_id', label: 'Owner', type: 'ref', ref: 'team' };
export const ACCOUNT_REF = (name = 'account_id', label = 'Account', full = true): Field => ({
  name, label, type: 'ref', ref: 'accounts', full,
});

export const RESOURCES: Record<string, ResourceConfig> = {
  leads: {
    key: 'leads',
    title: 'Leads',
    subtitle: 'Every enquiry, its source, score and next follow-up.',
    endpoint: '/leads',
    permission: 'leads',
    singular: 'Lead',
    createLabel: 'New lead',
    detailPath: '/leads',
    filters: [
      { key: 'status', label: 'Status', options: opts(['new', 'assigned', 'contacted', 'qualified', 'converted', 'disqualified']) },
      { key: 'source', label: 'Source', options: opts(['website', 'campaign', 'referral', 'partner', 'outbound', 'event', 'inbound_call']) },
      { key: 'territory', label: 'Territory', options: opts(['Karnataka', 'Maharashtra', 'Delhi', 'Tamil Nadu', 'Telangana', 'Gujarat', 'Haryana']) },
    ],
    columns: [
      { key: 'subject', label: 'Lead', type: 'sub', subKey: 'company_name' },
      { key: 'contact_name', label: 'Contact', type: 'sub', subKey: 'designation' },
      { key: 'source', label: 'Source', type: 'badge' },
      { key: 'partner_name', label: 'Partner', type: 'text' },
      { key: 'estimated_value', label: 'Value', type: 'money', align: 'right' },
      { key: 'score', label: 'Score', type: 'num', align: 'right' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'owner_name', label: 'Owner', type: 'text' },
      { key: 'next_follow_up', label: 'Follow-up', type: 'date' },
    ],
    fields: [
      { name: 'subject', label: 'Subject', type: 'text', required: true, full: true },
      { name: 'contact_name', label: 'Contact name', type: 'text', required: true },
      { name: 'designation', label: 'Designation', type: 'text' },
      { name: 'company_name', label: 'Company', type: 'text' },
      { name: 'industry', label: 'Industry', type: 'text' },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'website', label: 'Website', type: 'text' },
      { name: 'company_size', label: 'Company size', type: 'select', options: opts(['50-200', '200-500', '500-2000', '2000+']) },
      { name: 'source', label: 'Source', type: 'select', options: opts(['website', 'campaign', 'referral', 'partner', 'outbound', 'event', 'inbound_call']) },
      { name: 'product_interest', label: 'Product interest', type: 'tags', full: true, hint: 'Optional — carried forward into the converted opportunity and AI recommendations.' },
      { name: 'estimated_value', label: 'Estimated value (₹)', type: 'money' },
      { name: 'timeline', label: 'Timeline', type: 'select', options: opts(['immediate', '30_days', 'this_quarter', 'next_quarter', 'exploratory']) },
      { name: 'budget_confirmed', label: 'Budget confirmed', type: 'bool' },
      { name: 'authority', label: 'Authority', type: 'select', options: opts(['decision_maker', 'influencer', 'evaluator']) },
      { name: 'territory', label: 'Territory', type: 'text' },
      { name: 'next_follow_up', label: 'Next follow-up', type: 'date' },
      OWNER_REF,
      { name: 'partner_id', label: 'Implementation partner', type: 'ref', ref: 'partners', hint: 'Optional — share this lead for implementation on a percentage basis.' },
      { name: 'partner_share_pct', label: 'Partner share (%)', type: 'number', hint: '0–100%. Carried forward to Opportunity, Won Order, and Project milestones.' },
      { name: 'partner_share_notes', label: 'Partner implementation scope', type: 'text', full: true },
      { name: 'requirement', label: 'Requirement', type: 'textarea', full: true },
    ],
  },

  accounts: {
    key: 'accounts',
    title: 'Accounts',
    subtitle: 'Customers created automatically on quotation submission or deal win.',
    endpoint: '/accounts',
    permission: 'accounts',
    singular: 'Account',
    createLabel: 'New account',
    detailPath: '/accounts',
    filters: [
      { key: 'status', label: 'Status', options: opts(['active', 'prospect', 'inactive', 'churned']) },
      { key: 'classification', label: 'Class', options: opts(['strategic', 'enterprise', 'standard', 'smb']) },
      { key: 'industry', label: 'Industry', options: opts(['Manufacturing', 'Retail', 'Logistics', 'Pharmaceuticals', 'Financial Services', 'IT Services', 'Healthcare', 'Education']) },
    ],
    columns: [
      { key: 'legal_name', label: 'Account', type: 'sub', subKey: 'city' },
      { key: 'industry', label: 'Industry', type: 'text' },
      { key: 'gstin', label: 'GSTIN', type: 'text' },
      { key: 'classification', label: 'Class', type: 'badge' },
      { key: 'contact_count', label: 'Contacts', type: 'num', align: 'right' },
      { key: 'outstanding', label: 'Outstanding', type: 'money', align: 'right' },
      { key: 'health_score', label: 'Health', type: 'progress' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'owner_name', label: 'Owner', type: 'text' },
    ],
    fields: [
      { name: 'legal_name', label: 'Legal name', type: 'text', required: true, full: true },
      { name: 'trading_name', label: 'Trading name', type: 'text' },
      { name: 'industry', label: 'Industry', type: 'text' },
      { name: 'sub_industry', label: 'Sub-industry', type: 'text' },
      { name: 'website', label: 'Website', type: 'text' },
      { name: 'gstin', label: 'GSTIN', type: 'text' },
      { name: 'pan', label: 'PAN', type: 'text' },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'billing_address', label: 'Billing address', type: 'textarea', full: true },
      { name: 'city', label: 'City', type: 'text' },
      { name: 'state', label: 'State', type: 'text' },
      { name: 'pincode', label: 'PIN code', type: 'text' },
      { name: 'state_code', label: 'GST state code', type: 'text' },
      { name: 'turnover_band', label: 'Turnover band', type: 'text' },
      { name: 'employee_count', label: 'Employees', type: 'number' },
      { name: 'classification', label: 'Classification', type: 'select', options: opts(['strategic', 'enterprise', 'standard', 'smb']) },
      { name: 'credit_terms_days', label: 'Credit terms (days)', type: 'number' },
      { name: 'credit_limit', label: 'Credit limit (₹)', type: 'money' },
      { name: 'health_score', label: 'Health score', type: 'number' },
      { name: 'status', label: 'Status', type: 'select', options: opts(['active', 'prospect', 'inactive', 'churned']) },
      OWNER_REF,
      { name: 'notes', label: 'Notes', type: 'textarea', full: true },
    ],
  },

  contacts: {
    key: 'contacts',
    title: 'Contacts',
    subtitle: 'People, decision authority and communication consent.',
    endpoint: '/contacts',
    permission: 'contacts',
    singular: 'Contact',
    createLabel: 'New contact',
    filters: [
      { key: 'decision_maker', label: 'Decision maker', options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] },
      { key: 'status', label: 'Status', options: opts(['active', 'inactive']) },
    ],
    columns: [
      { key: 'full_name', label: 'Name', type: 'sub', subKey: 'designation' },
      { key: 'account_name', label: 'Account', type: 'text' },
      { key: 'email', label: 'Email', type: 'text' },
      { key: 'mobile', label: 'Mobile', type: 'text' },
      { key: 'department', label: 'Department', type: 'text' },
      { key: 'decision_maker', label: 'Decision maker', type: 'badge' },
      { key: 'preferred_channel', label: 'Prefers', type: 'badge' },
      { key: 'owner_name', label: 'Owner', type: 'text' },
    ],
    fields: [
      ACCOUNT_REF(),
      { name: 'first_name', label: 'First name', type: 'text', required: true },
      { name: 'last_name', label: 'Last name', type: 'text' },
      { name: 'designation', label: 'Designation', type: 'text' },
      { name: 'department', label: 'Department', type: 'text' },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'mobile', label: 'Mobile', type: 'text' },
      { name: 'phone', label: 'Work phone', type: 'text' },
      { name: 'decision_maker', label: 'Decision maker', type: 'bool' },
      { name: 'preferred_channel', label: 'Preferred channel', type: 'select', options: opts(['email', 'whatsapp', 'phone']) },
      { name: 'consent_email', label: 'Email consent', type: 'bool' },
      { name: 'consent_whatsapp', label: 'WhatsApp consent', type: 'bool' },
      { name: 'status', label: 'Status', type: 'select', options: opts(['active', 'inactive']) },
      OWNER_REF,
    ],
  },

  opportunities: {
    key: 'opportunities',
    title: 'Opportunities',
    subtitle: 'Full 10-stage ERP sales cycle with separate pipeline stage, activity status, and opportunity status.',
    endpoint: '/opportunities',
    permission: 'opportunities',
    singular: 'Opportunity',
    createLabel: 'New opportunity',
    detailPath: '/opportunities',
    filters: [
      {
        key: 'stage',
        label: 'Stage',
        options: [
          { value: 'new_opportunity', label: '1. New Opportunity' },
          { value: 'qualification', label: '2. Qualification' },
          { value: 'discovery', label: '3. Initial Discussion / Discovery' },
          { value: 'requirement_analysis', label: '4. Requirement Analysis' },
          { value: 'solution_mapping', label: '5. Solution Mapping' },
          { value: 'demo_presentation', label: '6. Demo / Presentation' },
          { value: 'proposal', label: '7. Proposal / Quotation Submitted' },
          { value: 'negotiation', label: '8. Negotiation' },
          { value: 'final_approval', label: '9. Final Approval' },
          { value: 'won', label: '10. Closed Won' },
          { value: 'lost', label: 'Closed Lost' },
        ],
      },
      {
        key: 'opportunity_status',
        label: 'Opp. Status',
        options: [
          { value: 'open', label: 'Open' },
          { value: 'on_hold', label: 'On Hold' },
          { value: 'closed_won', label: 'Closed Won' },
          { value: 'closed_lost', label: 'Closed Lost' },
        ],
      },
      {
        key: 'opportunity_type',
        label: 'Type',
        options: [
          { value: 'new_implementation', label: 'New Implementation' },
          { value: 'upgrade', label: 'Upgrade' },
          { value: 'migration', label: 'Migration' },
          { value: 'support', label: 'Support' },
        ],
      },
      {
        key: 'erp_product',
        label: 'ERP Product',
        options: [
          { value: 'Epicor', label: 'Epicor' },
          { value: 'SAP', label: 'SAP' },
          { value: 'Microsoft BC', label: 'Microsoft BC' },
          { value: 'Core ERP', label: 'Core ERP' },
          { value: 'Flo360 ERP', label: 'Flo360 ERP' },
        ],
      },
    ],
    columns: [
      { key: 'name', label: 'Opportunity', type: 'sub', subKey: 'prospect_name' },
      { key: 'erp_product', label: 'ERP Product', type: 'sub', subKey: 'opportunity_type' },
      { key: 'amount', label: 'Deal Value', type: 'money', align: 'right' },
      { key: 'stage', label: 'Opp. Stage', type: 'badge' },
      { key: 'probability', label: 'Prob. %', type: 'num', align: 'right' },
      { key: 'opportunity_status', label: 'Opp. Status', type: 'badge' },
      { key: 'activity_status', label: 'Activity Status', type: 'badge' },
      { key: 'next_follow_up', label: 'Next Follow-up', type: 'date' },
      { key: 'expected_close_on', label: 'Close Date', type: 'date' },
      { key: 'owner_name', label: 'Sales Owner', type: 'text' },
    ],
    fields: [
      { name: 'name', label: 'Opportunity name', type: 'text', required: true, full: true },
      { ...ACCOUNT_REF(), hint: 'Optional — auto-created when a quotation is submitted or the deal is marked Won.' },
      { name: 'contact_id', label: 'Primary contact', type: 'ref', ref: 'contacts' },
      {
        name: 'erp_product',
        label: 'ERP Product',
        type: 'select',
        options: [
          { value: 'Epicor', label: 'Epicor' },
          { value: 'SAP', label: 'SAP' },
          { value: 'Microsoft BC', label: 'Microsoft BC' },
          { value: 'Core ERP', label: 'Core ERP' },
          { value: 'Flo360 ERP', label: 'Flo360 ERP' },
          { value: 'Odoo', label: 'Odoo' },
          { value: 'NetSuite', label: 'NetSuite' },
        ],
      },
      {
        name: 'opportunity_type',
        label: 'Opportunity Type',
        type: 'select',
        options: [
          { value: 'new_implementation', label: 'New Implementation' },
          { value: 'upgrade', label: 'Upgrade' },
          { value: 'migration', label: 'Migration' },
          { value: 'support', label: 'Support' },
        ],
      },
      { name: 'industry', label: 'Industry', type: 'text', placeholder: 'Manufacturing, Distribution, Retail…' },
      { name: 'existing_erp', label: 'Existing ERP', type: 'text', placeholder: 'Current software / legacy ERP' },
      { name: 'decision_maker', label: 'Decision Maker', type: 'text', placeholder: 'Final decision authority' },
      { name: 'competitors', label: 'Competitor', type: 'text', placeholder: 'Other vendors involved' },
      { name: 'license_value', label: 'License Value (₹)', type: 'money' },
      { name: 'implementation_value', label: 'Implementation Value (₹)', type: 'money' },
      {
        name: 'amount',
        label: 'Estimated Deal Value (₹)',
        type: 'money',
        readOnly: true,
        hint: 'Auto-calculated as License Value + Implementation Value.',
        computed: (v) => {
          const lic = Number(v.license_value ?? 0) || 0;
          const impl = Number(v.implementation_value ?? 0) || 0;
          return Math.round((lic + impl) * 100) / 100;
        },
      },
      {
        name: 'stage',
        label: 'Opportunity Stage',
        type: 'select',
        options: [
          { value: 'new_opportunity', label: '1. New Opportunity (5%)' },
          { value: 'qualification', label: '2. Qualification (10%)' },
          { value: 'discovery', label: '3. Initial Discussion / Discovery (15%)' },
          { value: 'requirement_analysis', label: '4. Requirement Analysis (25%)' },
          { value: 'solution_mapping', label: '5. Solution Mapping (35%)' },
          { value: 'demo_presentation', label: '6. Demo / Presentation (45%)' },
          { value: 'proposal', label: '7. Proposal / Quotation Submitted (60%)' },
          { value: 'negotiation', label: '8. Negotiation (75%)' },
          { value: 'final_approval', label: '9. Final Approval (90%)' },
        ],
      },
      { name: 'probability', label: 'Probability (%)', type: 'number' },
      {
        name: 'opportunity_status',
        label: 'Opportunity Status',
        type: 'select',
        options: [
          { value: 'open', label: 'Open' },
          { value: 'on_hold', label: 'On Hold' },
        ],
      },
      {
        name: 'activity_status',
        label: 'Activity Status',
        type: 'select',
        options: [
          { value: 'not_started', label: 'Not Started' },
          { value: 'follow_up_pending', label: 'Follow-up Pending' },
          { value: 'call_completed', label: 'Call Completed' },
          { value: 'meeting_scheduled', label: 'Meeting Scheduled' },
          { value: 'demo_scheduled', label: 'Demo Scheduled' },
          { value: 'awaiting_customer', label: 'Awaiting Customer' },
          { value: 'completed', label: 'Completed' },
        ],
      },
      { name: 'expected_close_on', label: 'Expected Closing Date', type: 'date' },
      { name: 'next_follow_up', label: 'Next Follow-up Date', type: 'date' },
      OWNER_REF,
      { name: 'source', label: 'Source', type: 'select', options: opts(['website', 'campaign', 'referral', 'partner', 'outbound', 'event']) },
      { name: 'partner_id', label: 'Implementation partner', type: 'ref', ref: 'partners' },
      { name: 'partner_share_pct', label: 'Partner share (%)', type: 'number', hint: '0–100% of implementation / final project value.' },
      { name: 'partner_share_notes', label: 'Partner implementation scope', type: 'text', full: true },
      { name: 'product_interest', label: 'Modules / Products', type: 'tags', full: true },
      { name: 'next_step', label: 'Next step', type: 'text', full: true },
      { name: 'remarks', label: 'Latest remark', type: 'textarea', full: true, placeholder: 'Latest discussion summary, customer update, or remark…' },
    ],
  },

  activities: {
    key: 'activities',
    title: 'Activities',
    subtitle: 'Tasks, calls, meetings and demos across the team.',
    endpoint: '/activities',
    permission: 'activities',
    singular: 'Activity',
    createLabel: 'Log activity',
    filters: [
      { key: 'type', label: 'Type', options: opts(['task', 'call', 'meeting', 'email', 'note', 'demo', 'follow_up']) },
      { key: 'status', label: 'Status', options: opts(['open', 'done', 'cancelled']) },
      { key: 'priority', label: 'Priority', options: opts(['low', 'medium', 'high']) },
    ],
    columns: [
      { key: 'subject', label: 'Activity', type: 'sub', subKey: 'account_name' },
      { key: 'type', label: 'Type', type: 'badge' },
      { key: 'due_at', label: 'Due', type: 'datetime' },
      { key: 'priority', label: 'Priority', type: 'badge' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'owner_name', label: 'Owner', type: 'text' },
    ],
    fields: [
      { name: 'subject', label: 'Subject', type: 'text', required: true, full: true },
      { name: 'type', label: 'Type', type: 'select', options: opts(['task', 'call', 'meeting', 'email', 'note', 'demo', 'follow_up']) },
      { name: 'due_at', label: 'Due', type: 'date' },
      { name: 'priority', label: 'Priority', type: 'select', options: opts(['low', 'medium', 'high']) },
      ACCOUNT_REF(),
      { name: 'opportunity_id', label: 'Opportunity', type: 'ref', ref: 'opportunities' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true },
    ],
  },

  products: {
    key: 'products',
    title: 'Products & pricing',
    subtitle: 'Catalogue, HSN/SAC codes, GST rate and billing model.',
    endpoint: '/products',
    permission: 'products',
    singular: 'Product',
    createLabel: 'New product',
    filters: [
      { key: 'type', label: 'Type', options: opts(['software', 'service', 'bundle', 'hardware', 'subscription']) },
      { key: 'billing_model', label: 'Billing', options: opts(['one_time', 'annual', 'monthly', 'milestone', 'per_user']) },
    ],
    columns: [
      { key: 'name', label: 'Product', type: 'sub', subKey: 'category' },
      { key: 'code', label: 'Code', type: 'text' },
      { key: 'type', label: 'Type', type: 'badge' },
      { key: 'hsn_sac', label: 'HSN/SAC', type: 'text' },
      { key: 'list_price', label: 'List price', type: 'money', align: 'right' },
      { key: 'gst_rate', label: 'GST %', type: 'num', align: 'right' },
      { key: 'billing_model', label: 'Billing', type: 'badge' },
    ],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, full: true },
      { name: 'type', label: 'Type', type: 'select', options: opts(['software', 'service', 'bundle', 'hardware', 'subscription']) },
      { name: 'category', label: 'Category', type: 'text' },
      { name: 'hsn_sac', label: 'HSN / SAC', type: 'text' },
      { name: 'list_price', label: 'List price (₹)', type: 'money' },
      { name: 'cost_price', label: 'Cost price (₹)', type: 'money' },
      { name: 'gst_rate', label: 'GST rate %', type: 'number' },
      { name: 'billing_model', label: 'Billing model', type: 'select', options: opts(['one_time', 'annual', 'monthly', 'milestone', 'per_user']) },
      { name: 'uom', label: 'Unit', type: 'text' },
      { name: 'is_active', label: 'Active', type: 'bool' },
      { name: 'description', label: 'Description', type: 'textarea', full: true },
    ],
  },

  'sales-orders': {
    key: 'sales-orders',
    title: 'Sales orders',
    subtitle: 'Confirmed commercial commitments and their billing plan.',
    endpoint: '/sales-orders',
    permission: 'orders',
    singular: 'Sales order',
    createLabel: 'New order',
    filters: [
      { key: 'status', label: 'Status', options: opts(['draft', 'confirmed', 'in_progress', 'delivered', 'cancelled']) },
      { key: 'billing_plan', label: 'Billing plan', options: opts(['100_advance', 'milestone', 'net_30']) },
    ],
    columns: [
      { key: 'code', label: 'Order', type: 'sub', subKey: 'account_name' },
      { key: 'amount', label: 'Value', type: 'money', align: 'right' },
      { key: 'partner_name', label: 'Impl. Partner', type: 'text' },
      { key: 'order_date', label: 'Order date', type: 'date' },
      { key: 'expected_delivery', label: 'Delivery', type: 'date' },
      { key: 'billing_plan', label: 'Billing', type: 'badge' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'invoice_count', label: 'Invoices', type: 'num', align: 'right' },
    ],
    fields: [
      ACCOUNT_REF(),
      { name: 'amount', label: 'Order value (₹)', type: 'money' },
      { name: 'order_date', label: 'Order date', type: 'date' },
      { name: 'expected_delivery', label: 'Expected delivery', type: 'date' },
      { name: 'billing_plan', label: 'Billing plan', type: 'select', options: opts(['100_advance', 'milestone', 'net_30']) },
      { name: 'status', label: 'Status', type: 'select', options: opts(['draft', 'confirmed', 'in_progress', 'delivered', 'cancelled']) },
      { name: 'partner_id', label: 'Implementation partner', type: 'ref', ref: 'partners' },
      { name: 'partner_share_pct', label: 'Partner share (%)', type: 'number', hint: '0–100%. Used to divide project milestones once delivery starts.' },
      { name: 'partner_share_notes', label: 'Partner implementation scope', type: 'text', full: true },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true },
    ],
  },

  contracts: {
    key: 'contracts',
    title: 'Contracts & AMC',
    subtitle: 'Support cover, warranty and renewal windows.',
    endpoint: '/contracts',
    permission: 'contracts',
    singular: 'Contract',
    createLabel: 'New contract',
    filters: [
      { key: 'type', label: 'Type', options: opts(['amc', 'warranty', 'support', 'license', 'msa']) },
      { key: 'status', label: 'Status', options: opts(['draft', 'active', 'expired', 'renewed', 'cancelled']) },
    ],
    columns: [
      { key: 'code', label: 'Contract', type: 'sub', subKey: 'account_name' },
      { key: 'type', label: 'Type', type: 'badge' },
      { key: 'start_on', label: 'Start', type: 'date' },
      { key: 'end_on', label: 'End', type: 'date' },
      { key: 'days_to_expiry', label: 'Days left', type: 'num', align: 'right' },
      { key: 'value', label: 'Value', type: 'money', align: 'right' },
      { key: 'status', label: 'Status', type: 'badge' },
    ],
    fields: [
      ACCOUNT_REF(),
      { name: 'type', label: 'Type', type: 'select', options: opts(['amc', 'warranty', 'support', 'license', 'msa']) },
      { name: 'start_on', label: 'Start date', type: 'date' },
      { name: 'end_on', label: 'End date', type: 'date' },
      { name: 'value', label: 'Contract value (₹)', type: 'money' },
      { name: 'billing_frequency', label: 'Billing frequency', type: 'select', options: opts(['annual', 'quarterly', 'monthly']) },
      { name: 'renewal_notice_days', label: 'Renewal notice (days)', type: 'number' },
      { name: 'status', label: 'Status', type: 'select', options: opts(['draft', 'active', 'expired', 'renewed', 'cancelled']) },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true },
    ],
  },

  payments: {
    key: 'payments',
    title: 'Payments',
    subtitle: 'Receipts, allocation and unapplied cash.',
    endpoint: '/payments',
    permission: 'payments',
    singular: 'Payment',
    createLabel: 'Record payment',
    filters: [{ key: 'mode', label: 'Mode', options: opts(['upi', 'neft', 'rtgs', 'cheque', 'cash', 'card', 'razorpay']) }],
    columns: [
      { key: 'code', label: 'Receipt', type: 'sub', subKey: 'account_name' },
      { key: 'amount', label: 'Amount', type: 'money', align: 'right' },
      { key: 'mode', label: 'Mode', type: 'badge' },
      { key: 'reference', label: 'Reference', type: 'text' },
      { key: 'received_on', label: 'Received', type: 'date' },
      { key: 'allocation_count', label: 'Allocations', type: 'num', align: 'right' },
      { key: 'status', label: 'Status', type: 'badge' },
    ],
    fields: [
      ACCOUNT_REF(),
      { name: 'amount', label: 'Amount (₹)', type: 'money', required: true },
      { name: 'mode', label: 'Mode', type: 'select', options: opts(['upi', 'neft', 'rtgs', 'cheque', 'cash', 'card', 'razorpay']) },
      { name: 'reference', label: 'Reference', type: 'text' },
      { name: 'received_on', label: 'Received on', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true },
    ],
  },

  projects: {
    key: 'projects',
    title: 'Projects',
    subtitle: 'Implementation delivery, milestones and profitability.',
    endpoint: '/projects',
    permission: 'projects',
    singular: 'Project',
    createLabel: 'New project',
    detailPath: '/projects',
    filters: [
      { key: 'status', label: 'Status', options: opts(['planning', 'in_progress', 'on_hold', 'uat', 'completed', 'cancelled']) },
      { key: 'health', label: 'Health', options: opts(['green', 'amber', 'red']) },
      { key: 'type', label: 'Type', options: opts(['implementation', 'license', 'support', 'internal']) },
    ],
    columns: [
      { key: 'name', label: 'Project', type: 'sub', subKey: 'account_name' },
      { key: 'partner_name', label: 'Impl. Partner', type: 'text' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'progress', label: 'Progress', type: 'progress' },
      { key: 'budget', label: 'Final Value', type: 'money', align: 'right' },
      { key: 'partner_share_total', label: 'Partner Share', type: 'money', align: 'right' },
      { key: 'due_on', label: 'Due', type: 'date' },
      { key: 'health', label: 'Health', type: 'badge' },
      { key: 'manager_name', label: 'Manager', type: 'text' },
    ],
    fields: [
      { name: 'name', label: 'Project name', type: 'text', required: true, full: true },
      ACCOUNT_REF(),
      { name: 'manager_id', label: 'Delivery manager', type: 'ref', ref: 'team' },
      { name: 'type', label: 'Type', type: 'select', options: opts(['implementation', 'license', 'support', 'internal']) },
      { name: 'status', label: 'Status', type: 'select', options: opts(['planning', 'in_progress', 'on_hold', 'uat', 'completed', 'cancelled']) },
      { name: 'start_on', label: 'Start date', type: 'date' },
      { name: 'due_on', label: 'Due date', type: 'date' },
      { name: 'budget', label: 'Final Value / Budget (₹)', type: 'money' },
      { name: 'spent', label: 'Spent (₹)', type: 'money' },
      { name: 'partner_id', label: 'Implementation partner', type: 'ref', ref: 'partners' },
      { name: 'partner_share_pct', label: 'Partner share (%)', type: 'number', hint: '0–100%. Applied across milestone divisions.' },
      { name: 'partner_share_notes', label: 'Partner implementation scope', type: 'text', full: true },
      { name: 'progress', label: 'Progress %', type: 'number' },
      { name: 'health', label: 'Health', type: 'select', options: opts(['green', 'amber', 'red']) },
    ],
  },

  tickets: {
    key: 'tickets',
    title: 'Support tickets',
    subtitle: 'Incidents, requests and changes with SLA tracking.',
    endpoint: '/tickets',
    permission: 'tickets',
    singular: 'Ticket',
    createLabel: 'New ticket',
    detailPath: '/tickets',
    filters: [
      { key: 'status', label: 'Status', options: opts(['open', 'in_progress', 'pending_customer', 'resolved', 'closed', 'reopened']) },
      { key: 'priority', label: 'Priority', options: opts(['low', 'medium', 'high', 'critical']) },
      { key: 'billing_type', label: 'Billing', options: opts(['amc', 'warranty', 'chargeable', 'internal']) },
      { key: 'category', label: 'Category', options: opts(['incident', 'request', 'change_request', 'bug', 'question']) },
    ],
    columns: [
      { key: 'subject', label: 'Ticket', type: 'sub', subKey: 'account_name' },
      { key: 'priority', label: 'Priority', type: 'badge' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'billing_type', label: 'Billing', type: 'badge' },
      { key: 'sla_state', label: 'SLA', type: 'badge' },
      { key: 'owner_name', label: 'Owner', type: 'text' },
      { key: 'created_at', label: 'Raised', type: 'datetime' },
    ],
    fields: [
      { name: 'subject', label: 'Subject', type: 'text', required: true, full: true },
      ACCOUNT_REF(),
      { name: 'priority', label: 'Priority', type: 'select', options: opts(['low', 'medium', 'high', 'critical']) },
      { name: 'category', label: 'Category', type: 'select', options: opts(['incident', 'request', 'change_request', 'bug', 'question']) },
      { name: 'billing_type', label: 'Billing type', type: 'select', options: opts(['amc', 'warranty', 'chargeable', 'internal']) },
      { name: 'project_id', label: 'Project', type: 'ref', ref: 'projects' },
      { name: 'owner_id', label: 'Assigned to', type: 'ref', ref: 'team' },
      { name: 'description', label: 'Description', type: 'textarea', full: true },
    ],
  },

  campaigns: {
    key: 'campaigns',
    title: 'Campaigns',
    subtitle: 'Marketing spend, engagement and attributed revenue.',
    endpoint: '/campaigns',
    permission: 'campaigns',
    singular: 'Campaign',
    createLabel: 'New campaign',
    filters: [
      { key: 'status', label: 'Status', options: opts(['draft', 'scheduled', 'running', 'completed', 'paused']) },
      { key: 'type', label: 'Type', options: opts(['email', 'whatsapp', 'webinar', 'event', 'content', 'ads']) },
    ],
    columns: [
      { key: 'name', label: 'Campaign', type: 'sub', subKey: 'audience' },
      { key: 'type', label: 'Type', type: 'badge' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'spend', label: 'Spend', type: 'money', align: 'right' },
      { key: 'leads_created', label: 'Leads', type: 'num', align: 'right' },
      { key: 'open_rate', label: 'Open %', type: 'num', align: 'right' },
      { key: 'revenue', label: 'Revenue', type: 'money', align: 'right' },
      { key: 'roi_pct', label: 'ROI %', type: 'num', align: 'right' },
    ],
    fields: [
      { name: 'name', label: 'Campaign name', type: 'text', required: true, full: true },
      { name: 'type', label: 'Type', type: 'select', options: opts(['email', 'whatsapp', 'webinar', 'event', 'content', 'ads']) },
      { name: 'channel', label: 'Channel', type: 'text' },
      { name: 'audience', label: 'Audience', type: 'text' },
      { name: 'status', label: 'Status', type: 'select', options: opts(['draft', 'scheduled', 'running', 'completed', 'paused']) },
      { name: 'start_on', label: 'Start', type: 'date' },
      { name: 'end_on', label: 'End', type: 'date' },
      { name: 'budget', label: 'Budget (₹)', type: 'money' },
      { name: 'spend', label: 'Spend (₹)', type: 'money' },
      { name: 'revenue', label: 'Attributed revenue (₹)', type: 'money' },
      OWNER_REF,
    ],
  },

  partners: {
    key: 'partners',
    title: 'Partners',
    subtitle: 'Channel network, tiers and commission agreements.',
    endpoint: '/partners',
    permission: 'partners',
    singular: 'Partner',
    createLabel: 'New partner',
    filters: [
      { key: 'type', label: 'Type', options: opts(['reseller', 'referral', 'si', 'distributor', 'technology']) },
      { key: 'tier', label: 'Tier', options: opts(['platinum', 'gold', 'silver']) },
      { key: 'status', label: 'Status', options: opts(['active', 'inactive']) },
    ],
    columns: [
      { key: 'name', label: 'Partner', type: 'sub', subKey: 'region' },
      { key: 'type', label: 'Type', type: 'badge' },
      { key: 'tier', label: 'Tier', type: 'badge' },
      { key: 'commission_pct', label: 'Default %', type: 'num', align: 'right' },
      { key: 'shared_lead_count', label: 'Shared Leads', type: 'num', align: 'right' },
      { key: 'project_count', label: 'Projects', type: 'num', align: 'right' },
      { key: 'partner_share_due', label: 'Share Due', type: 'money', align: 'right' },
      { key: 'partner_share_paid', label: 'Share Paid', type: 'money', align: 'right' },
    ],
    fields: [
      { name: 'name', label: 'Partner name', type: 'text', required: true, full: true },
      { name: 'type', label: 'Type', type: 'select', options: opts(['reseller', 'referral', 'si', 'distributor', 'technology']) },
      { name: 'tier', label: 'Tier', type: 'select', options: opts(['platinum', 'gold', 'silver']) },
      { name: 'contact_name', label: 'Primary contact', type: 'text' },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'region', label: 'Region', type: 'text' },
      { name: 'commission_pct', label: 'Commission %', type: 'number' },
      { name: 'status', label: 'Status', type: 'select', options: opts(['active', 'inactive']) },
    ],
  },

  'deal-registrations': {
    key: 'deal-registrations',
    title: 'Deal registrations',
    subtitle: 'Partner-sourced deals, approval and commission.',
    endpoint: '/deal-registrations',
    permission: 'partners',
    singular: 'Deal registration',
    createLabel: 'Register deal',
    filters: [
      { key: 'status', label: 'Status', options: opts(['submitted', 'approved', 'rejected', 'won', 'lost']) },
    ],
    columns: [
      { key: 'code', label: 'Registration', type: 'sub', subKey: 'account_name' },
      { key: 'partner_name', label: 'Partner', type: 'text' },
      { key: 'deal_value', label: 'Deal value', type: 'money', align: 'right' },
      { key: 'commission_pct', label: 'Comm. %', type: 'num', align: 'right' },
      { key: 'commission_amount', label: 'Commission', type: 'money', align: 'right' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'registered_on', label: 'Registered', type: 'date' },
    ],
    fields: [
      { name: 'partner_id', label: 'Partner', type: 'ref', ref: 'partners', required: true },
      { name: 'account_name', label: 'Customer name', type: 'text', required: true },
      { name: 'deal_value', label: 'Deal value (₹)', type: 'money' },
      { name: 'commission_pct', label: 'Commission %', type: 'number' },
      { name: 'registered_on', label: 'Registered on', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true },
    ],
  },

  workflows: {
    key: 'workflows',
    title: 'Automation',
    subtitle: 'Triggers, conditions and actions that run the business.',
    endpoint: '/workflows',
    permission: 'workflows',
    singular: 'Workflow',
    createLabel: 'New workflow',
    filters: [
      { key: 'entity', label: 'Entity', options: opts(['leads', 'opportunities', 'quotations', 'invoices', 'tickets', 'projects']) },
      { key: 'trigger', label: 'Trigger', options: opts(['on_create', 'on_update', 'on_status_change', 'scheduled', 'manual']) },
    ],
    columns: [
      { key: 'name', label: 'Workflow', type: 'sub', subKey: 'condition' },
      { key: 'entity', label: 'Entity', type: 'badge' },
      { key: 'trigger', label: 'Trigger', type: 'badge' },
      { key: 'action', label: 'Action', type: 'text' },
      { key: 'runs', label: 'Runs', type: 'num', align: 'right' },
      { key: 'is_active', label: 'Active', type: 'badge' },
    ],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, full: true },
      { name: 'entity', label: 'Entity', type: 'select', options: opts(['leads', 'opportunities', 'quotations', 'invoices', 'tickets', 'projects']) },
      { name: 'trigger', label: 'Trigger', type: 'select', options: opts(['on_create', 'on_update', 'on_status_change', 'scheduled', 'manual']) },
      { name: 'condition', label: 'Condition', type: 'text', full: true, placeholder: "status = 'new' AND amount > 1000000" },
      { name: 'action', label: 'Action', type: 'text', full: true },
      { name: 'is_active', label: 'Active', type: 'bool' },
    ],
  },
};

export const refSources: Record<string, { endpoint: string; label: (r: any) => string; extra?: Record<string, string> }> = {
  team: { endpoint: '/team', label: (r) => r.full_name },
  accounts: { endpoint: '/accounts?pageSize=200', label: (r) => r.legal_name },
  contacts: { endpoint: '/contacts?pageSize=200', label: (r) => r.full_name ?? `${r.first_name} ${r.last_name ?? ''}` },
  opportunities: { endpoint: '/opportunities?pageSize=200', label: (r) => r.name },
  products: { endpoint: '/products?pageSize=200', label: (r) => r.name },
  projects: { endpoint: '/projects?pageSize=200', label: (r) => r.name },
  partners: { endpoint: '/partners?pageSize=200', label: (r) => r.name },
  quotations: { endpoint: '/quotations?pageSize=200', label: (r) => `${r.code} · ${r.title}` },
};
