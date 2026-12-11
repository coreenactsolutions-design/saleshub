import { describe, expect, it } from 'vitest';
import { narrowPermissionsForTokenScopes } from '../src/middleware/auth';
import { can, DEFAULT_ROLES } from '../src/core/permissions';

describe('personal API token scope narrowing', () => {
  const adminPerms = DEFAULT_ROLES.find((r) => r.code === 'tenant_admin')!.permissions;
  const managerPerms = DEFAULT_ROLES.find((r) => r.code === 'sales_manager')!.permissions;
  const repPerms = DEFAULT_ROLES.find((r) => r.code === 'sales_rep')!.permissions;

  it('grants read-only CRM scopes without escalating to write/delete', () => {
    const scoped = narrowPermissionsForTokenScopes(adminPerms, ['read:crm']);
    expect(can(scoped, 'leads:read')).toBe(true);
    expect(can(scoped, 'tasks:read')).toBe(true);
    expect(can(scoped, 'leads:write')).toBe(false);
    expect(can(scoped, 'users:write')).toBe(false);
    expect(can(scoped, 'tenants:delete')).toBe(false);
  });

  it('never grants permissions that the user role itself lacks', () => {
    const scoped = narrowPermissionsForTokenScopes(repPerms, ['admin:all']);
    expect(can(scoped, 'leads:write')).toBe(true);
    expect(can(scoped, 'users:write')).toBe(false);
    expect(can(scoped, 'leads:rules')).toBe(false);

    const directRequested = narrowPermissionsForTokenScopes(repPerms, ['tenants:delete', 'tasks:write']);
    expect(can(directRequested, 'tasks:write')).toBe(true);
    expect(can(directRequested, 'tenants:delete')).toBe(false);
  });

  it('combines multiple scopes safely for managers', () => {
    const scoped = narrowPermissionsForTokenScopes(managerPerms, ['read:crm', 'write:tasks']);
    expect(can(scoped, 'tasks:write')).toBe(true);
    expect(can(scoped, 'activities:write')).toBe(true);
    expect(can(scoped, 'leads:read')).toBe(true);
    expect(can(scoped, 'leads:bulk_transfer')).toBe(false);
  });

  it('denies everything when scopes are empty', () => {
    const scoped = narrowPermissionsForTokenScopes(adminPerms, []);
    expect(scoped).toEqual([]);
  });
});
