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

const VALID_MODULE_KEYS = new Set(MODULES.map((m) => m.key));
const VALID_EXACT_PERMISSIONS = new Set(ALL_PERMISSIONS);

export function isValidPermission(perm: string): boolean {
  if (perm === '*') return true;
  if (VALID_EXACT_PERMISSIONS.has(perm)) return true;
  if (perm.endsWith(':*')) {
    const mod = perm.slice(0, -2);
    return VALID_MODULE_KEYS.has(mod);
  }
  return false;
}

export interface RoleSeed {
  code: string;
  name: string;
  description: string;
  permissions: string[];
  is_system: boolean;
}

export const PLATFORM_ADMIN_ROLE: RoleSeed = {
  code: 'platform_admin',
  name: 'Platform Administrator',
  description: 'Full control across every tenant, module and configuration.',
  permissions: ['*'],
  is_system: true,
};

export const TENANT_ADMIN_ROLE: RoleSeed = {
  code: 'tenant_admin',
  name: 'Workspace Administrator',
  description: 'Full control inside one tenant: users, roles, settings and all modules.',
  permissions: ['*'],
  is_system: true,
};

/**
 * Only the single workspace administrator bootstrap role is provisioned
 * automatically. All other roles are created by the workspace admin.
 */
export const DEFAULT_ROLES: RoleSeed[] = [
  PLATFORM_ADMIN_ROLE,
  TENANT_ADMIN_ROLE,
];

export function bootstrapRolesForWorkspace(mode: 'internal' | 'saas'): RoleSeed[] {
  return mode === 'internal' ? [PLATFORM_ADMIN_ROLE] : [TENANT_ADMIN_ROLE];
}

export const PROJECT_FLOW_MODULE = 'project_flow';

export const MODULE_ENTITLEMENTS = [
  'sales', 'commercial', 'finance', 'delivery', 'support', 'marketing',
  'partners', 'automation', 'analytics', 'portal', 'project_flow',
];

export const MODULE_CATALOGUE = [
  { key: 'project_flow', label: 'Project Flow', description: 'Dedicated 20-stage project-based sales lifecycle with AI BOQ Intelligence, Central Project Master, Costing, Quotation Controls, ERP Execution & After-Sales.' },
  { key: 'sales', label: 'Sales & CRM', description: 'Standard leads, accounts, contacts, and opportunity pipeline.' },
  { key: 'commercial', label: 'Commercial', description: 'Products, quotations, sales orders, and contracts.' },
  { key: 'finance', label: 'Finance & GST', description: 'Invoices, GST compliance, and payment tracking.' },
  { key: 'delivery', label: 'Delivery', description: 'Project delivery and milestone tracking.' },
  { key: 'support', label: 'Support', description: 'Customer helpdesk and SLA tickets.' },
  { key: 'marketing', label: 'Marketing', description: 'Campaigns and demand generation.' },
  { key: 'partners', label: 'Partners', description: 'Channel partners and deal registrations.' },
  { key: 'automation', label: 'Automation', description: 'Approvals and workflow rules.' },
  { key: 'analytics', label: 'Analytics', description: 'Reports, BI dashboards, and exports.' },
  { key: 'portal', label: 'Customer Portal', description: 'External customer self-service portal.' },
];

