/**
 * Permission catalogue and default role definitions.
 * A permission is "<module>:<action>". Wildcards are supported:
 *   "*"          -> everything
 *   "leads:*"    -> every action on leads
 * The backend is the authority: the frontend only mirrors these for UX.
 */
export const MODULES = [
  { key: 'dashboard', label: 'Dashboard', actions: ['read'] },
  { key: 'leads', label: 'Leads', actions: ['read', 'write', 'delete', 'assign', 'bulk_assign', 'transfer', 'bulk_transfer', 'rules'] },
  { key: 'accounts', label: 'Accounts', actions: ['read', 'write', 'delete'] },
  { key: 'contacts', label: 'Contacts', actions: ['read', 'write', 'delete'] },
  { key: 'opportunities', label: 'Opportunities', actions: ['read', 'write', 'reopen', 'delete'] },
  { key: 'tasks', label: 'Tasks & Scheduling', actions: ['read', 'write', 'assign', 'delete', 'view_team', 'view_all'] },
  { key: 'activities', label: 'Activities', actions: ['read', 'write', 'delete'] },
  { key: 'products', label: 'Products & Pricing', actions: ['read', 'write', 'delete'] },
  { key: 'quotations', label: 'Quotations', actions: ['read', 'write', 'approve', 'reverse', 'delete'] },
  { key: 'orders', label: 'Sales Orders', actions: ['read', 'write', 'delete'] },
  { key: 'invoices', label: 'Invoices & GST', actions: ['read', 'write', 'issue', 'approve', 'reverse', 'delete'] },
  { key: 'payments', label: 'Payments', actions: ['read', 'write', 'delete'] },
  { key: 'projects', label: 'Projects', actions: ['read', 'write', 'delete'] },
  { key: 'tickets', label: 'Support', actions: ['read', 'write', 'delete'] },
  { key: 'contracts', label: 'Contracts & AMC', actions: ['read', 'write', 'delete'] },
  { key: 'campaigns', label: 'Marketing', actions: ['read', 'write', 'delete'] },
  { key: 'partners', label: 'Partners', actions: ['read', 'write', 'approve', 'delete'] },
  { key: 'approvals', label: 'Approvals', actions: ['read', 'write', 'approve'] },
  { key: 'workflows', label: 'Automation', actions: ['read', 'write'] },
  { key: 'reports', label: 'Reports & BI', actions: ['read', 'export'] },
  { key: 'users', label: 'Users', actions: ['read', 'write'] },
  { key: 'roles', label: 'Roles', actions: ['read', 'write'] },
  { key: 'tenants', label: 'Tenants', actions: ['read', 'write', 'delete'] },
  { key: 'audit', label: 'Audit Log', actions: ['read'] },
  { key: 'portal', label: 'Customer Portal', actions: ['read', 'write'] },
  { key: 'ai', label: 'flo AI Intelligence', actions: ['read', 'use', 'approve', 'admin'] },
  { key: 'integrations', label: 'Integration Hub', actions: ['read', 'write', 'sync', 'approve', 'admin'] },
];

export const ALL_PERMISSIONS: string[] = MODULES.flatMap((m) =>
  m.actions.map((a) => `${m.key}:${a}`),
);

export function can(permissions: string[], required: string): boolean {
  if (!required) return true;
  if (permissions.includes('*')) return true;
  if (permissions.includes(required)) return true;
  const [mod] = required.split(':');
  if (permissions.includes(`${mod}:*`)) return true;
  return false;
}

export function canAny(permissions: string[], required: string[]): boolean {
  return required.some((r) => can(permissions, r));
}

const salesRep = [
  'dashboard:read', 'leads:read', 'leads:write', 'leads:assign',
  'accounts:read', 'accounts:write', 'contacts:*',
  'opportunities:read', 'opportunities:write', 'tasks:read', 'tasks:write', 'tasks:assign',
  'activities:*', 'products:read', 'quotations:read',
  'quotations:write', 'orders:read', 'invoices:read', 'projects:read',
  'tickets:read', 'tickets:write', 'campaigns:read', 'reports:read', 'portal:read',
  'ai:read', 'ai:use', 'integrations:read', 'integrations:sync',
];

const salesManager = [
  ...salesRep, 'leads:*', 'tasks:*', 'opportunities:reopen', 'opportunities:delete', 'quotations:approve', 'quotations:reverse', 'quotations:delete',
  'orders:write', 'reports:export', 'approvals:*',
  'partners:read', 'contracts:read', 'workflows:read', 'workflows:write', 'ai:approve',
  'integrations:write', 'integrations:approve',
];

const finance = [
  'dashboard:read', 'accounts:read', 'accounts:write', 'contacts:read',
  'opportunities:read', 'tasks:read', 'tasks:write', 'tasks:assign', 'tasks:view_team',
  'activities:read', 'activities:write', 'products:*', 'quotations:read', 'quotations:approve',
  'orders:*', 'invoices:*', 'payments:*', 'contracts:*', 'reports:*',
  'approvals:*', 'projects:read', 'audit:read', 'ai:read', 'ai:use', 'ai:approve',
  'integrations:read', 'integrations:write', 'integrations:sync', 'integrations:approve',
];

const projectManager = [
  'dashboard:read', 'accounts:read', 'contacts:read', 'opportunities:read',
  'tasks:read', 'tasks:write', 'tasks:assign', 'tasks:view_team',
  'products:read', 'orders:read', 'invoices:read', 'projects:*', 'tickets:*',
  'contracts:read', 'activities:*', 'reports:read', 'ai:read', 'ai:use', 'ai:approve',
  'integrations:read', 'integrations:write', 'integrations:sync', 'integrations:approve',
];

const supportAgent = [
  'dashboard:read', 'accounts:read', 'contacts:read', 'tickets:*', 'contracts:read',
  'projects:read', 'tasks:read', 'tasks:write', 'tasks:assign', 'tasks:view_team',
  'activities:*', 'reports:read', 'portal:read', 'ai:read', 'ai:use',
  'integrations:read', 'integrations:sync',
];

const marketing = [
  'dashboard:read', 'leads:read', 'leads:write', 'leads:assign', 'leads:bulk_assign',
  'contacts:read', 'accounts:read', 'campaigns:*',
  'tasks:read', 'tasks:write', 'tasks:assign', 'tasks:view_team', 'activities:*',
  'products:read', 'reports:read', 'reports:export', 'opportunities:read',
  'ai:read', 'ai:use', 'ai:approve',
  'integrations:read', 'integrations:write', 'integrations:sync', 'integrations:approve',
];

const partnerManager = [
  'dashboard:read', 'partners:*', 'leads:read', 'leads:assign', 'opportunities:read',
  'tasks:read', 'tasks:write', 'tasks:assign', 'tasks:view_team', 'activities:read', 'activities:write',
  'accounts:read', 'reports:read', 'approvals:read', 'ai:read', 'ai:use',
  'integrations:read', 'integrations:sync',
];

const analyst = [
  'dashboard:read', 'leads:read', 'accounts:read', 'contacts:read', 'opportunities:read',
  'tasks:read', 'tasks:view_all', 'activities:read',
  'quotations:read', 'orders:read', 'invoices:read', 'payments:read', 'projects:read',
  'tickets:read', 'contracts:read', 'campaigns:read', 'partners:read', 'reports:read',
  'reports:export', 'ai:read', 'ai:use', 'integrations:read',
];

export interface RoleSeed {
  code: string;
  name: string;
  description: string;
  permissions: string[];
  is_system: boolean;
}

export const DEFAULT_ROLES: RoleSeed[] = [
  {
    code: 'platform_admin',
    name: 'Platform Administrator',
    description: 'Full control across every tenant, module and configuration.',
    permissions: ['*'],
    is_system: true,
  },
  {
    code: 'tenant_admin',
    name: 'Workspace Administrator',
    description: 'Full control inside one tenant: users, roles, settings and all modules.',
    permissions: ['*'],
    is_system: true,
  },
  {
    code: 'sales_director',
    name: 'Sales Director',
    description: 'Owns the revenue number, forecasts, pricing approvals and partner network.',
    permissions: [...salesManager, 'users:read', 'roles:read', 'partners:approve', 'audit:read'],
    is_system: true,
  },
  {
    code: 'sales_manager',
    name: 'Sales Manager',
    description: 'Runs a team of reps: pipelines, approvals, targets and coaching.',
    permissions: salesManager,
    is_system: true,
  },
  {
    code: 'sales_rep',
    name: 'Sales Representative',
    description: 'Works leads, accounts and opportunities; builds quotations.',
    permissions: salesRep,
    is_system: true,
  },
  {
    code: 'finance_manager',
    name: 'Finance Manager',
    description: 'Billing, GST invoices, receipts, collections and revenue reporting.',
    permissions: finance,
    is_system: true,
  },
  {
    code: 'project_manager',
    name: 'Delivery Manager',
    description: 'Implementation projects, milestones, resourcing and escalations.',
    permissions: projectManager,
    is_system: true,
  },
  {
    code: 'support_agent',
    name: 'Support Agent',
    description: 'Tickets, SLA, AMC cover and customer communication.',
    permissions: supportAgent,
    is_system: true,
  },
  {
    code: 'marketing_manager',
    name: 'Marketing Manager',
    description: 'Campaigns, segmentation, lead generation and attribution.',
    permissions: marketing,
    is_system: true,
  },
  {
    code: 'partner_manager',
    name: 'Partner Manager',
    description: 'Partner onboarding, deal registration and commissions.',
    permissions: partnerManager,
    is_system: true,
  },
  {
    code: 'analyst',
    name: 'Business Analyst',
    description: 'Read-only across the business with export rights.',
    permissions: analyst,
    is_system: true,
  },
];

export const MODULE_ENTITLEMENTS = [
  'sales', 'commercial', 'finance', 'delivery', 'support', 'marketing',
  'partners', 'automation', 'analytics', 'portal',
];
