import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  bootstrapRolesForWorkspace,
  can,
  DEFAULT_ROLES,
  isValidPermission,
  MODULES,
} from '../src/core/permissions';

describe('permission engine', () => {
  it('grants everything to a wildcard role', () => {
    expect(can(['*'], 'invoices:write')).toBe(true);
  });

  it('supports module wildcards', () => {
    expect(can(['leads:*'], 'leads:assign')).toBe(true);
    expect(can(['leads:*'], 'invoices:write')).toBe(false);
  });

  it('denies by default', () => {
    expect(can([], 'leads:read')).toBe(false);
    expect(can(['accounts:read'], 'accounts:write')).toBe(false);
  });

  it('bootstraps only administrator roles with no predefined operational roles', () => {
    expect(DEFAULT_ROLES.map((r) => r.code)).toEqual(['platform_admin', 'tenant_admin']);
    expect(bootstrapRolesForWorkspace('internal').map((r) => r.code)).toEqual(['platform_admin']);
    expect(bootstrapRolesForWorkspace('saas').map((r) => r.code)).toEqual(['tenant_admin']);
  });

  it('validates permission strings against the module catalogue', () => {
    expect(isValidPermission('*')).toBe(true);
    expect(isValidPermission('leads:*')).toBe(true);
    expect(isValidPermission('invoices:issue')).toBe(true);
    expect(isValidPermission('unknown:write')).toBe(false);
    expect(isValidPermission('leads:made_up')).toBe(false);
  });

  it('keeps custom finance roles out of sales administration', () => {
    const financePerms = ['dashboard:read', 'invoices:*', 'payments:*', 'reports:*'];
    expect(can(financePerms, 'invoices:issue')).toBe(true);
    expect(can(financePerms, 'leads:write')).toBe(false);
    expect(can(financePerms, 'users:write')).toBe(false);
  });

  it('keeps custom support roles out of billing', () => {
    const supportPerms = ['dashboard:read', 'accounts:read', 'tickets:*', 'portal:read'];
    expect(can(supportPerms, 'tickets:write')).toBe(true);
    expect(can(supportPerms, 'invoices:write')).toBe(false);
    expect(can(supportPerms, 'payments:write')).toBe(false);
  });

  it('builds the permission catalogue from the module list', () => {
    const expected = MODULES.reduce((sum, m) => sum + m.actions.length, 0);
    expect(ALL_PERMISSIONS.length).toBe(expected);
    expect(ALL_PERMISSIONS).toContain('tenants:delete');
  });

  it('restricts tenant deletion to administrator roles unless explicitly granted', () => {
    const platformAdmin = DEFAULT_ROLES.find((r) => r.code === 'platform_admin')!;
    const customDirectorPerms = ['dashboard:read', 'leads:*', 'opportunities:*', 'quotations:*', 'users:read'];
    expect(can(platformAdmin.permissions, 'tenants:delete')).toBe(true);
    expect(can(customDirectorPerms, 'tenants:delete')).toBe(false);
  });

  it('enforces granular RBAC boundaries for custom admin-created roles', () => {
    const repPerms = [
      'dashboard:read', 'leads:read', 'leads:write', 'leads:assign',
      'opportunities:read', 'opportunities:write', 'tasks:read', 'tasks:write',
      'quotations:read', 'quotations:write', 'ai:read', 'ai:use',
    ];
    const managerPerms = [
      ...repPerms, 'leads:*', 'tasks:*', 'opportunities:reopen', 'opportunities:delete',
      'quotations:approve', 'quotations:reverse', 'quotations:delete', 'ai:approve',
    ];
    const financePerms = ['invoices:*', 'payments:*', 'ai:approve'];

    expect(ALL_PERMISSIONS).toContain('ai:approve');
    expect(ALL_PERMISSIONS).toContain('quotations:reverse');
    expect(ALL_PERMISSIONS).toContain('invoices:approve');
    expect(ALL_PERMISSIONS).toContain('invoices:reverse');

    expect(can(repPerms, 'tasks:write')).toBe(true);
    expect(can(repPerms, 'tasks:view_all')).toBe(false);
    expect(can(repPerms, 'leads:assign')).toBe(true);
    expect(can(repPerms, 'leads:bulk_assign')).toBe(false);
    expect(can(repPerms, 'leads:transfer')).toBe(false);
    expect(can(repPerms, 'leads:rules')).toBe(false);
    expect(can(repPerms, 'ai:use')).toBe(true);
    expect(can(repPerms, 'ai:approve')).toBe(false);
    expect(can(repPerms, 'quotations:approve')).toBe(false);
    expect(can(repPerms, 'opportunities:reopen')).toBe(false);

    expect(can(managerPerms, 'tasks:view_all')).toBe(true);
    expect(can(managerPerms, 'leads:bulk_transfer')).toBe(true);
    expect(can(managerPerms, 'quotations:approve')).toBe(true);
    expect(can(managerPerms, 'quotations:reverse')).toBe(true);
    expect(can(managerPerms, 'opportunities:reopen')).toBe(true);
    expect(can(managerPerms, 'ai:approve')).toBe(true);
    expect(can(managerPerms, 'invoices:approve')).toBe(false);

    expect(can(financePerms, 'invoices:approve')).toBe(true);
    expect(can(financePerms, 'invoices:reverse')).toBe(true);
    expect(can(financePerms, 'invoices:delete')).toBe(true);
  });
});
