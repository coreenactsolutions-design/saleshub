import crypto from 'crypto';

export type FieldDataType = 'string' | 'number' | 'boolean' | 'date' | 'enum' | 'email' | 'array';
export type SourceOfTruth = 'flo360' | 'sheets' | 'configurable';
export type SyncDirection = 'import' | 'export' | 'two_way';

export interface EntityFieldSpec {
  field: string;
  label: string;
  type: FieldDataType;
  required?: boolean;
  sensitive?: boolean;
  restricted?: boolean;
  readonly?: boolean;
  matchable?: boolean;
  enumValues?: string[];
  defaultSourceOfTruth: SourceOfTruth;
  aliases: string[];
  description?: string;
}

export interface EntitySpec {
  key: string;
  label: string;
  table: string;
  codeSequence?: string;
  readPermission: string;
  writePermission: string;
  exportOnly?: boolean;
  defaultMatchKeys: string[];
  defaultConflictNote: string;
  fields: EntityFieldSpec[];
}

export const FORBIDDEN_SHEET_FIELDS = new Set([
  'tenant_id',
  'password_hash',
  'mfa_secret',
  'mfa_backup_codes_hash',
  'is_platform_admin',
  'role_id',
  'permissions',
  'token_version',
  'encrypted_access_token',
  'encrypted_refresh_token',
]);

export const ENTITY_REGISTRY: Record<string, EntitySpec> = {
  leads: {
    key: 'leads',
    label: 'Leads & Lead Sources',
    table: 'leads',
    codeSequence: 'lead',
    readPermission: 'leads:read',
    writePermission: 'leads:write',
    defaultMatchKeys: ['code', 'email'],
    defaultConflictNote: 'Lead ownership & lifecycle status default to FLO360 authority.',
    fields: [
      { field: 'code', label: 'Lead Code', type: 'string', readonly: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['lead code', 'code', 'lead_id', 'ref'] },
      { field: 'subject', label: 'Lead Subject', type: 'string', required: true, defaultSourceOfTruth: 'configurable', aliases: ['subject', 'lead', 'title', 'inquiry', 'enquiry', 'opportunity'] },
      { field: 'contact_name', label: 'Contact Name', type: 'string', required: true, defaultSourceOfTruth: 'configurable', aliases: ['contact', 'contact name', 'name', 'full name', 'person'] },
      { field: 'company_name', label: 'Company Name', type: 'string', matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['company', 'company name', 'organization', 'account', 'firm'] },
      { field: 'email', label: 'Email', type: 'email', matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['email', 'email address', 'work email', 'mail'] },
      { field: 'phone', label: 'Phone', type: 'string', matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['phone', 'mobile', 'phone number', 'contact number', 'tel'] },
      { field: 'designation', label: 'Designation', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['designation', 'role', 'job title'] },
      { field: 'source', label: 'Lead Source', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['source', 'lead source', 'origin'] },
      { field: 'channel', label: 'Channel', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['channel', 'medium'] },
      { field: 'industry', label: 'Industry', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['industry', 'sector', 'vertical'] },
      { field: 'territory', label: 'Territory', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['territory', 'region', 'city', 'location'] },
      { field: 'estimated_value', label: 'Estimated Value (INR)', type: 'number', sensitive: true, defaultSourceOfTruth: 'configurable', aliases: ['estimated value', 'value', 'deal value', 'budget', 'amount'] },
      { field: 'requirement', label: 'Requirement', type: 'string', defaultSourceOfTruth: 'sheets', aliases: ['requirement', 'requirements', 'notes', 'description'] },
      { field: 'score', label: 'Lead Score', type: 'number', defaultSourceOfTruth: 'flo360', aliases: ['score', 'lead score'] },
      {
        field: 'status',
        label: 'Lead Status',
        type: 'enum',
        sensitive: true,
        enumValues: ['new', 'assigned', 'contacted', 'qualified', 'disqualified', 'converted'],
        defaultSourceOfTruth: 'flo360',
        aliases: ['status', 'lead status', 'stage'],
      },
      { field: 'owner_email', label: 'Owner Email', type: 'email', sensitive: true, defaultSourceOfTruth: 'flo360', aliases: ['owner', 'owner email', 'assigned to', 'rep'] },
      { field: 'next_follow_up', label: 'Next Follow-Up', type: 'date', defaultSourceOfTruth: 'configurable', aliases: ['next follow up', 'follow up', 'follow_up_date'] },
    ],
  },
  accounts: {
    key: 'accounts',
    label: 'Accounts & Customers',
    table: 'accounts',
    codeSequence: 'account',
    readPermission: 'accounts:read',
    writePermission: 'accounts:write',
    defaultMatchKeys: ['code', 'legal_name'],
    defaultConflictNote: 'Customer master fields are configurable; credit limit & ownership default to FLO360.',
    fields: [
      { field: 'code', label: 'Account Code', type: 'string', readonly: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['account code', 'code', 'customer code'] },
      { field: 'legal_name', label: 'Legal Name', type: 'string', required: true, matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['legal name', 'account name', 'company', 'customer name', 'name'] },
      { field: 'trading_name', label: 'Trading Name', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['trading name', 'brand', 'dba'] },
      { field: 'industry', label: 'Industry', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['industry', 'sector'] },
      { field: 'website', label: 'Website', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['website', 'url', 'domain'] },
      { field: 'gstin', label: 'GSTIN', type: 'string', sensitive: true, restricted: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['gstin', 'gst', 'tax id'] },
      { field: 'pan', label: 'PAN', type: 'string', sensitive: true, restricted: true, defaultSourceOfTruth: 'flo360', aliases: ['pan', 'pan number'] },
      { field: 'email', label: 'Email', type: 'email', matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['email', 'billing email'] },
      { field: 'phone', label: 'Phone', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['phone', 'telephone'] },
      { field: 'city', label: 'City', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['city'] },
      { field: 'state', label: 'State', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['state'] },
      { field: 'pincode', label: 'Pincode', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['pincode', 'zip', 'postal code'] },
      {
        field: 'classification',
        label: 'Classification',
        type: 'enum',
        enumValues: ['strategic', 'enterprise', 'standard', 'smb'],
        defaultSourceOfTruth: 'configurable',
        aliases: ['classification', 'tier', 'segment'],
      },
      {
        field: 'status',
        label: 'Status',
        type: 'enum',
        sensitive: true,
        enumValues: ['active', 'prospect', 'inactive', 'churned'],
        defaultSourceOfTruth: 'flo360',
        aliases: ['status', 'account status'],
      },
      { field: 'credit_limit', label: 'Credit Limit (INR)', type: 'number', sensitive: true, restricted: true, defaultSourceOfTruth: 'flo360', aliases: ['credit limit', 'credit'] },
      { field: 'credit_terms_days', label: 'Credit Terms (Days)', type: 'number', sensitive: true, defaultSourceOfTruth: 'flo360', aliases: ['credit terms', 'payment terms'] },
      { field: 'notes', label: 'Notes', type: 'string', defaultSourceOfTruth: 'sheets', aliases: ['notes', 'remarks'] },
    ],
  },
  contacts: {
    key: 'contacts',
    label: 'Contacts',
    table: 'contacts',
    readPermission: 'contacts:read',
    writePermission: 'contacts:write',
    defaultMatchKeys: ['email', 'phone'],
    defaultConflictNote: 'Contact master attributes are configurable with email deduplication.',
    fields: [
      { field: 'first_name', label: 'First Name', type: 'string', required: true, defaultSourceOfTruth: 'configurable', aliases: ['first name', 'fname', 'name'] },
      { field: 'last_name', label: 'Last Name', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['last name', 'lname', 'surname'] },
      { field: 'designation', label: 'Designation', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['designation', 'title', 'role'] },
      { field: 'department', label: 'Department', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['department', 'dept'] },
      { field: 'email', label: 'Email', type: 'email', matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['email', 'email address'] },
      { field: 'phone', label: 'Phone', type: 'string', matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['phone', 'office phone'] },
      { field: 'mobile', label: 'Mobile', type: 'string', matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['mobile', 'cell', 'whatsapp'] },
      { field: 'decision_maker', label: 'Decision Maker', type: 'boolean', defaultSourceOfTruth: 'configurable', aliases: ['decision maker', 'is decision maker'] },
      { field: 'account_code', label: 'Account Code', type: 'string', defaultSourceOfTruth: 'flo360', aliases: ['account code', 'customer code', 'account'] },
      { field: 'status', label: 'Status', type: 'enum', enumValues: ['active', 'inactive'], defaultSourceOfTruth: 'flo360', aliases: ['status'] },
    ],
  },
  opportunities: {
    key: 'opportunities',
    label: 'Opportunities & Pipeline',
    table: 'opportunities',
    codeSequence: 'opportunity',
    readPermission: 'opportunities:read',
    writePermission: 'opportunities:write',
    defaultMatchKeys: ['code', 'name'],
    defaultConflictNote: 'Opportunity stage & ownership default to FLO360 authority.',
    fields: [
      { field: 'code', label: 'Opportunity Code', type: 'string', readonly: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['code', 'opp code', 'deal code'] },
      { field: 'name', label: 'Opportunity Name', type: 'string', required: true, matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['name', 'opportunity', 'deal name', 'title'] },
      {
        field: 'stage',
        label: 'Pipeline Stage',
        type: 'enum',
        sensitive: true,
        enumValues: [
          'new_opportunity', 'qualification', 'discovery', 'requirement_analysis',
          'solution_mapping', 'demo_presentation', 'proposal', 'negotiation',
          'final_approval', 'won', 'lost',
        ],
        defaultSourceOfTruth: 'flo360',
        aliases: ['stage', 'pipeline stage', 'status'],
      },
      { field: 'probability', label: 'Probability (%)', type: 'number', defaultSourceOfTruth: 'flo360', aliases: ['probability', 'prob', 'win probability'] },
      { field: 'amount', label: 'Deal Amount (INR)', type: 'number', sensitive: true, defaultSourceOfTruth: 'configurable', aliases: ['amount', 'value', 'deal value', 'revenue'] },
      { field: 'expected_close_on', label: 'Expected Close Date', type: 'date', defaultSourceOfTruth: 'configurable', aliases: ['expected close', 'close date', 'expected_close_on'] },
      { field: 'source', label: 'Source', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['source', 'lead source'] },
      { field: 'competitors', label: 'Competitors', type: 'string', defaultSourceOfTruth: 'sheets', aliases: ['competitors', 'competition'] },
      { field: 'next_step', label: 'Next Step', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['next step', 'next action'] },
      { field: 'owner_email', label: 'Owner Email', type: 'email', sensitive: true, defaultSourceOfTruth: 'flo360', aliases: ['owner', 'owner email', 'sales rep'] },
      { field: 'account_code', label: 'Account Code', type: 'string', defaultSourceOfTruth: 'flo360', aliases: ['account code', 'customer code'] },
    ],
  },
  products: {
    key: 'products',
    label: 'Products & Services',
    table: 'products',
    codeSequence: 'product',
    readPermission: 'products:read',
    writePermission: 'products:write',
    defaultMatchKeys: ['code', 'name'],
    defaultConflictNote: 'Pricing & cost fields are sensitive and require approval before updating.',
    fields: [
      { field: 'code', label: 'Product Code / SKU', type: 'string', required: true, matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['code', 'sku', 'product code'] },
      { field: 'name', label: 'Product Name', type: 'string', required: true, matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['name', 'product', 'product name', 'item'] },
      {
        field: 'type',
        label: 'Type',
        type: 'enum',
        enumValues: ['software', 'service', 'bundle', 'hardware', 'subscription'],
        defaultSourceOfTruth: 'configurable',
        aliases: ['type', 'product type'],
      },
      { field: 'category', label: 'Category', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['category', 'group'] },
      { field: 'description', label: 'Description', type: 'string', defaultSourceOfTruth: 'sheets', aliases: ['description', 'details'] },
      { field: 'hsn_sac', label: 'HSN / SAC', type: 'string', defaultSourceOfTruth: 'flo360', aliases: ['hsn', 'sac', 'hsn_sac', 'hsn/sac'] },
      { field: 'uom', label: 'UOM', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['uom', 'unit'] },
      { field: 'list_price', label: 'List Price (INR)', type: 'number', sensitive: true, defaultSourceOfTruth: 'configurable', aliases: ['list price', 'price', 'mrp', 'rate'] },
      { field: 'cost_price', label: 'Cost Price (INR)', type: 'number', sensitive: true, restricted: true, defaultSourceOfTruth: 'flo360', aliases: ['cost price', 'cost'] },
      { field: 'gst_rate', label: 'GST Rate (%)', type: 'number', sensitive: true, defaultSourceOfTruth: 'flo360', aliases: ['gst', 'gst rate', 'tax rate'] },
      {
        field: 'billing_model',
        label: 'Billing Model',
        type: 'enum',
        enumValues: ['one_time', 'annual', 'monthly', 'milestone', 'per_user'],
        defaultSourceOfTruth: 'configurable',
        aliases: ['billing model', 'billing', 'recurrence'],
      },
      { field: 'is_active', label: 'Active', type: 'boolean', defaultSourceOfTruth: 'flo360', aliases: ['active', 'is active', 'enabled'] },
    ],
  },
  sales_targets: {
    key: 'sales_targets',
    label: 'Employees & Sales Targets',
    table: 'tenant_users',
    readPermission: 'users:read',
    writePermission: 'users:write',
    defaultMatchKeys: ['email', 'employee_code'],
    defaultConflictNote: 'Sales targets and capacity caps are configurable; user identity stays in FLO360.',
    fields: [
      { field: 'email', label: 'Employee Email', type: 'email', required: true, matchable: true, readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['email', 'employee email', 'user email'] },
      { field: 'full_name', label: 'Employee Name', type: 'string', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['name', 'full name', 'employee name', 'rep'] },
      { field: 'employee_code', label: 'Employee Code', type: 'string', matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['employee code', 'emp code', 'emp id'] },
      { field: 'department', label: 'Department', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['department', 'dept'] },
      { field: 'team', label: 'Sales Team', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['team', 'sales team', 'pod'] },
      { field: 'monthly_target_inr', label: 'Monthly Target (INR)', type: 'number', sensitive: true, defaultSourceOfTruth: 'configurable', aliases: ['monthly target', 'target', 'quota', 'sales target'] },
      { field: 'quarterly_target_inr', label: 'Quarterly Target (INR)', type: 'number', sensitive: true, defaultSourceOfTruth: 'configurable', aliases: ['quarterly target', 'q target', 'quarterly quota'] },
      { field: 'max_active_leads', label: 'Max Active Leads', type: 'number', defaultSourceOfTruth: 'configurable', aliases: ['max leads', 'max active leads', 'capacity'] },
      { field: 'weight', label: 'Allocation Weight', type: 'number', defaultSourceOfTruth: 'configurable', aliases: ['weight', 'allocation weight'] },
    ],
  },
  tasks: {
    key: 'tasks',
    label: 'Tasks',
    table: 'tasks',
    codeSequence: 'task',
    readPermission: 'tasks:read',
    writePermission: 'tasks:write',
    defaultMatchKeys: ['code', 'title'],
    defaultConflictNote: 'Task status defaults to FLO360 authority.',
    fields: [
      { field: 'code', label: 'Task Code', type: 'string', readonly: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['code', 'task code', 'task id'] },
      { field: 'title', label: 'Title', type: 'string', required: true, matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['title', 'task', 'task name', 'subject'] },
      { field: 'description', label: 'Description', type: 'string', defaultSourceOfTruth: 'sheets', aliases: ['description', 'notes', 'details'] },
      {
        field: 'category',
        label: 'Category',
        type: 'enum',
        enumValues: ['sales', 'customer', 'project', 'support', 'finance', 'marketing', 'internal'],
        defaultSourceOfTruth: 'configurable',
        aliases: ['category', 'module'],
      },
      {
        field: 'priority',
        label: 'Priority',
        type: 'enum',
        enumValues: ['low', 'normal', 'high', 'urgent'],
        defaultSourceOfTruth: 'configurable',
        aliases: ['priority'],
      },
      {
        field: 'status',
        label: 'Task Status',
        type: 'enum',
        sensitive: true,
        enumValues: ['open', 'in_progress', 'waiting', 'blocked', 'completed', 'cancelled'],
        defaultSourceOfTruth: 'flo360',
        aliases: ['status', 'task status'],
      },
      { field: 'due_date', label: 'Due Date', type: 'date', defaultSourceOfTruth: 'configurable', aliases: ['due date', 'due', 'deadline'] },
      { field: 'estimated_hours', label: 'Estimated Hours', type: 'number', defaultSourceOfTruth: 'configurable', aliases: ['estimated hours', 'est hours', 'hours'] },
      { field: 'progress_pct', label: 'Progress (%)', type: 'number', defaultSourceOfTruth: 'flo360', aliases: ['progress', 'progress %', 'completion'] },
      { field: 'owner_email', label: 'Owner Email', type: 'email', sensitive: true, defaultSourceOfTruth: 'flo360', aliases: ['owner', 'assignee', 'assigned to'] },
    ],
  },
  activities: {
    key: 'activities',
    label: 'Activities',
    table: 'activities',
    codeSequence: 'activity',
    readPermission: 'activities:read',
    writePermission: 'activities:write',
    defaultMatchKeys: ['code', 'subject'],
    defaultConflictNote: 'Activity completion status defaults to FLO360 authority.',
    fields: [
      { field: 'code', label: 'Activity Code', type: 'string', readonly: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['code', 'activity code'] },
      {
        field: 'type',
        label: 'Activity Type',
        type: 'enum',
        enumValues: ['task', 'call', 'meeting', 'email', 'whatsapp', 'demo', 'site_visit', 'follow_up', 'note'],
        defaultSourceOfTruth: 'configurable',
        aliases: ['type', 'activity type'],
      },
      { field: 'subject', label: 'Subject', type: 'string', required: true, matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['subject', 'title', 'summary'] },
      { field: 'notes', label: 'Notes', type: 'string', defaultSourceOfTruth: 'sheets', aliases: ['notes', 'description', 'remarks'] },
      { field: 'due_at', label: 'Scheduled / Due At', type: 'date', defaultSourceOfTruth: 'configurable', aliases: ['due', 'due_at', 'date', 'scheduled at'] },
      { field: 'duration_mins', label: 'Duration (Mins)', type: 'number', defaultSourceOfTruth: 'configurable', aliases: ['duration', 'duration mins', 'minutes'] },
      {
        field: 'priority',
        label: 'Priority',
        type: 'enum',
        enumValues: ['low', 'medium', 'high', 'urgent'],
        defaultSourceOfTruth: 'configurable',
        aliases: ['priority'],
      },
      {
        field: 'status',
        label: 'Status',
        type: 'enum',
        enumValues: ['open', 'done', 'cancelled'],
        defaultSourceOfTruth: 'flo360',
        aliases: ['status'],
      },
      { field: 'outcome', label: 'Outcome', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['outcome', 'result'] },
      { field: 'next_action', label: 'Next Action', type: 'string', defaultSourceOfTruth: 'configurable', aliases: ['next action', 'follow up'] },
    ],
  },
  projects: {
    key: 'projects',
    label: 'Projects',
    table: 'projects',
    codeSequence: 'project',
    readPermission: 'projects:read',
    writePermission: 'projects:write',
    defaultMatchKeys: ['code', 'name'],
    defaultConflictNote: 'Project status & spent totals default to FLO360; budget changes require approval.',
    fields: [
      { field: 'code', label: 'Project Code', type: 'string', readonly: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['code', 'project code'] },
      { field: 'name', label: 'Project Name', type: 'string', required: true, matchable: true, defaultSourceOfTruth: 'configurable', aliases: ['name', 'project', 'project name'] },
      {
        field: 'type',
        label: 'Project Type',
        type: 'enum',
        enumValues: ['implementation', 'license', 'support', 'internal'],
        defaultSourceOfTruth: 'configurable',
        aliases: ['type', 'project type'],
      },
      {
        field: 'status',
        label: 'Status',
        type: 'enum',
        sensitive: true,
        enumValues: ['planning', 'in_progress', 'on_hold', 'uat', 'completed', 'cancelled'],
        defaultSourceOfTruth: 'flo360',
        aliases: ['status', 'project status'],
      },
      { field: 'start_on', label: 'Start Date', type: 'date', defaultSourceOfTruth: 'configurable', aliases: ['start', 'start date', 'start_on'] },
      { field: 'due_on', label: 'Due Date', type: 'date', defaultSourceOfTruth: 'configurable', aliases: ['due', 'due date', 'due_on', 'target date'] },
      { field: 'budget', label: 'Budget (INR)', type: 'number', sensitive: true, defaultSourceOfTruth: 'flo360', aliases: ['budget', 'planned budget'] },
      { field: 'spent', label: 'Spent (INR)', type: 'number', sensitive: true, readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['spent', 'actual spent'] },
      { field: 'progress', label: 'Progress (%)', type: 'number', defaultSourceOfTruth: 'configurable', aliases: ['progress', 'progress %'] },
      { field: 'health', label: 'Health', type: 'enum', enumValues: ['green', 'amber', 'red'], defaultSourceOfTruth: 'configurable', aliases: ['health', 'rag'] },
    ],
  },
  invoices: {
    key: 'invoices',
    label: 'Posted Invoices (Export-Only)',
    table: 'invoices',
    readPermission: 'invoices:read',
    writePermission: 'invoices:write',
    exportOnly: true,
    defaultMatchKeys: ['code'],
    defaultConflictNote: 'Posted invoices are strictly FLO360-authoritative and cannot be modified from Sheets.',
    fields: [
      { field: 'code', label: 'Invoice Number', type: 'string', readonly: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['invoice', 'code', 'invoice number'] },
      { field: 'kind', label: 'Type', type: 'string', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['kind', 'type'] },
      { field: 'status', label: 'Status', type: 'string', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['status'] },
      { field: 'issue_date', label: 'Issue Date', type: 'date', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['issue date', 'date'] },
      { field: 'due_date', label: 'Due Date', type: 'date', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['due date'] },
      { field: 'subtotal', label: 'Subtotal (INR)', type: 'number', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['subtotal'] },
      { field: 'tax_total', label: 'GST Total (INR)', type: 'number', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['tax', 'gst'] },
      { field: 'total', label: 'Grand Total (INR)', type: 'number', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['total', 'amount'] },
      { field: 'balance_due', label: 'Balance Due (INR)', type: 'number', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['balance', 'balance due'] },
    ],
  },
  payments: {
    key: 'payments',
    label: 'Posted Payments (Export-Only)',
    table: 'payments',
    readPermission: 'payments:read',
    writePermission: 'payments:write',
    exportOnly: true,
    defaultMatchKeys: ['code'],
    defaultConflictNote: 'Posted payments are strictly FLO360-authoritative and cannot be modified from Sheets.',
    fields: [
      { field: 'code', label: 'Receipt Code', type: 'string', readonly: true, matchable: true, defaultSourceOfTruth: 'flo360', aliases: ['code', 'receipt'] },
      { field: 'received_on', label: 'Received Date', type: 'date', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['received_on', 'date'] },
      { field: 'amount', label: 'Amount (INR)', type: 'number', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['amount'] },
      { field: 'mode', label: 'Payment Mode', type: 'string', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['mode'] },
      { field: 'reference', label: 'UTR / Reference', type: 'string', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['reference', 'utr'] },
      { field: 'status', label: 'Status', type: 'string', readonly: true, defaultSourceOfTruth: 'flo360', aliases: ['status'] },
    ],
  },
};

export function getEntitySpec(entityType: string): EntitySpec | null {
  return ENTITY_REGISTRY[entityType] ?? null;
}

export function listEntitySpecs(): EntitySpec[] {
  return Object.values(ENTITY_REGISTRY);
}

export interface MappingInput {
  sheet_column: string;
  flo360_field: string;
  field_label?: string | null;
  data_type?: string;
  is_required?: boolean;
  is_sensitive?: boolean;
  is_key_field?: boolean;
  sync_direction?: SyncDirection;
  source_of_truth?: SourceOfTruth;
  default_value?: string | null;
  transform_rule?: string | null;
  column_order?: number;
}

function normalizeHeader(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function suggestFieldMappings(entityType: string, sheetHeaders: string[]): MappingInput[] {
  const spec = getEntitySpec(entityType);
  if (!spec) return [];

  const normalizedHeaders = sheetHeaders.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  const usedHeaders = new Set<string>();
  const mappings: MappingInput[] = [];

  spec.fields.forEach((f, idx) => {
    const candidates = [f.field, f.label, ...f.aliases].map(normalizeHeader);
    let matched = normalizedHeaders.find(
      (h) => !usedHeaders.has(h.raw) && candidates.includes(h.norm),
    );
    if (!matched) {
      matched = normalizedHeaders.find(
        (h) =>
          !usedHeaders.has(h.raw) &&
          candidates.some((c) => c.length > 3 && (h.norm.includes(c) || c.includes(h.norm))),
      );
    }

    if (matched) {
      usedHeaders.add(matched.raw);
      mappings.push({
        sheet_column: matched.raw,
        flo360_field: f.field,
        field_label: f.label,
        data_type: f.type,
        is_required: Boolean(f.required),
        is_sensitive: Boolean(f.sensitive),
        is_key_field: Boolean(f.matchable && spec.defaultMatchKeys.includes(f.field)),
        sync_direction: f.readonly || spec.exportOnly ? 'export' : 'two_way',
        source_of_truth: f.defaultSourceOfTruth,
        column_order: idx,
      });
    }
  });

  return mappings;
}

export function defaultExportMappings(entityType: string, includeRestricted = false): MappingInput[] {
  const spec = getEntitySpec(entityType);
  if (!spec) return [];
  return spec.fields
    .filter((f) => includeRestricted || !f.restricted)
    .map((f, idx) => ({
      sheet_column: f.label,
      flo360_field: f.field,
      field_label: f.label,
      data_type: f.type,
      is_required: Boolean(f.required),
      is_sensitive: Boolean(f.sensitive),
      is_key_field: Boolean(f.matchable && spec.defaultMatchKeys.includes(f.field)),
      sync_direction: f.readonly || spec.exportOnly ? 'export' : 'two_way',
      source_of_truth: f.defaultSourceOfTruth,
      column_order: idx,
    }));
}

export interface RowValidationResult {
  valid: boolean;
  values: Record<string, unknown>;
  errors: Array<{ field: string; message: string }>;
  touchedSensitiveFields: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function coerceAndValidateRow(
  entityType: string,
  sheetRow: Record<string, string>,
  mappings: MappingInput[],
  mode: 'create' | 'update',
): RowValidationResult {
  const spec = getEntitySpec(entityType);
  if (!spec) {
    return {
      valid: false,
      values: {},
      errors: [{ field: '_entity', message: `Unsupported entity type: ${entityType}` }],
      touchedSensitiveFields: [],
    };
  }
  if (spec.exportOnly) {
    return {
      valid: false,
      values: {},
      errors: [{ field: '_entity', message: `${spec.label} cannot be imported or modified from Google Sheets.` }],
      touchedSensitiveFields: [],
    };
  }

  const fieldMap = new Map(spec.fields.map((f) => [f.field, f]));
  const values: Record<string, unknown> = {};
  const errors: Array<{ field: string; message: string }> = [];
  const touchedSensitiveFields: string[] = [];

  for (const m of mappings) {
    if (m.sync_direction === 'export') continue;
    if (FORBIDDEN_SHEET_FIELDS.has(m.flo360_field)) {
      errors.push({ field: m.flo360_field, message: `Field "${m.flo360_field}" is protected and cannot be set from spreadsheets.` });
      continue;
    }
    const fSpec = fieldMap.get(m.flo360_field);
    if (!fSpec) continue;
    if (fSpec.readonly && mode === 'update') continue;

    let rawVal = (sheetRow[m.sheet_column] ?? '').trim();
    if (!rawVal && m.default_value) rawVal = m.default_value.trim();

    if (!rawVal) {
      if (fSpec.required && mode === 'create') {
        errors.push({ field: fSpec.field, message: `${fSpec.label} is required.` });
      }
      continue;
    }

    if (m.transform_rule === 'uppercase') rawVal = rawVal.toUpperCase();
    else if (m.transform_rule === 'lowercase') rawVal = rawVal.toLowerCase();
    else if (m.transform_rule === 'trim') rawVal = rawVal.trim();

    if (fSpec.type === 'email') {
      const normalized = rawVal.toLowerCase();
      if (!EMAIL_RE.test(normalized)) {
        errors.push({ field: fSpec.field, message: `Invalid email address "${rawVal}".` });
        continue;
      }
      values[fSpec.field] = normalized;
    } else if (fSpec.type === 'number') {
      const cleaned = rawVal.replace(/[₹$,\s]/g, '');
      const parsed = Number(cleaned);
      if (!Number.isFinite(parsed)) {
        errors.push({ field: fSpec.field, message: `${fSpec.label} must be a valid number (got "${rawVal}").` });
        continue;
      }
      if (fSpec.field === 'progress' || fSpec.field === 'progress_pct' || fSpec.field === 'probability') {
        if (parsed < 0 || parsed > 100) {
          errors.push({ field: fSpec.field, message: `${fSpec.label} must be between 0 and 100.` });
          continue;
        }
      }
      values[fSpec.field] = parsed;
    } else if (fSpec.type === 'boolean') {
      const lc = rawVal.toLowerCase();
      if (['true', 'yes', '1', 'y', 'active'].includes(lc)) values[fSpec.field] = true;
      else if (['false', 'no', '0', 'n', 'inactive'].includes(lc)) values[fSpec.field] = false;
      else {
        errors.push({ field: fSpec.field, message: `${fSpec.label} must be Yes/No or true/false.` });
        continue;
      }
    } else if (fSpec.type === 'date') {
      const d = new Date(rawVal);
      if (Number.isNaN(d.getTime())) {
        errors.push({ field: fSpec.field, message: `${fSpec.label} has an invalid date "${rawVal}". Use YYYY-MM-DD.` });
        continue;
      }
      values[fSpec.field] = d.toISOString().slice(0, 10);
    } else if (fSpec.type === 'enum') {
      const norm = rawVal.toLowerCase().replace(/[\s-]+/g, '_');
      if (fSpec.enumValues && !fSpec.enumValues.includes(norm)) {
        errors.push({
          field: fSpec.field,
          message: `${fSpec.label} must be one of: ${fSpec.enumValues.join(', ')} (got "${rawVal}").`,
        });
        continue;
      }
      values[fSpec.field] = norm;
    } else {
      if (rawVal.length > 4000) {
        errors.push({ field: fSpec.field, message: `${fSpec.label} exceeds 4000 characters.` });
        continue;
      }
      values[fSpec.field] = rawVal;
    }

    if (fSpec.sensitive || m.is_sensitive) {
      touchedSensitiveFields.push(fSpec.field);
    }
  }

  // Ensure all entity-level mandatory fields are present on create
  if (mode === 'create') {
    for (const f of spec.fields) {
      if (f.required && (values[f.field] === undefined || values[f.field] === '')) {
        if (!errors.some((e) => e.field === f.field)) {
          errors.push({ field: f.field, message: `${f.label} is mandatory for creating ${spec.label}.` });
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    values,
    errors,
    touchedSensitiveFields,
  };
}

export function hashRecordFields(fields: Record<string, unknown>): string {
  const ordered: Record<string, string> = {};
  Object.keys(fields)
    .sort()
    .forEach((k) => {
      const v = fields[k];
      ordered[k] = v === null || v === undefined ? '' : String(v).trim();
    });
  return crypto.createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
}
