import { describe, expect, it } from 'vitest';
import { can, DEFAULT_ROLES, MODULES, ALL_PERMISSIONS } from '../src/core/permissions';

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

  it('keeps finance roles out of sales administration', () => {
    const finance = DEFAULT_ROLES.find((r) => r.code === 'finance_manager')!;
    expect(can(finance.permissions, 'invoices:issue')).toBe(true);
    expect(can(finance.permissions, 'leads:write')).toBe(false);
    expect(can(finance.permissions, 'users:write')).toBe(false);
  });

  it('keeps support agents out of billing', () => {
    const agent = DEFAULT_ROLES.find((r) => r.code === 'support_agent')!;
    expect(can(agent.permissions, 'tickets:write')).toBe(true);
    expect(can(agent.permissions, 'invoices:write')).toBe(false);
    expect(can(agent.permissions, 'payments:write')).toBe(false);
  });

  it('builds the permission catalogue from the module list', () => {
    const expected = MODULES.reduce((sum, m) => sum + m.actions.length, 0);
    expect(ALL_PERMISSIONS.length).toBe(expected);
    expect(ALL_PERMISSIONS).toContain('tenants:delete');
  });

  it('restricts tenant deletion to administrator roles', () => {
    const platformAdmin = DEFAULT_ROLES.find((r) => r.code === 'platform_admin')!;
    const salesDirector = DEFAULT_ROLES.find((r) => r.code === 'sales_director')!;
    expect(can(platformAdmin.permissions, 'tenants:delete')).toBe(true);
    expect(can(salesDirector.permissions, 'tenants:delete')).toBe(false);
  });

  it('scopes flo AI approvals to managers and administrators', () => {
    const salesRep = DEFAULT_ROLES.find((r) => r.code === 'sales_rep')!;
    const salesManager = DEFAULT_ROLES.find((r) => r.code === 'sales_manager')!;
    const finance = DEFAULT_ROLES.find((r) => r.code === 'finance_manager')!;
    expect(ALL_PERMISSIONS).toContain('ai:approve');
    expect(can(salesRep.permissions, 'ai:use')).toBe(true);
    expect(can(salesRep.permissions, 'ai:approve')).toBe(false);
    expect(can(salesManager.permissions, 'ai:approve')).toBe(true);
    expect(can(finance.permissions, 'ai:approve')).toBe(true);
  });

  it('enforces Section 10 RBAC boundaries for tasks and lead allocation/transfer', () => {
    const salesRep = DEFAULT_ROLES.find((r) => r.code === 'sales_rep')!;
    const salesManager = DEFAULT_ROLES.find((r) => r.code === 'sales_manager')!;
    const analyst = DEFAULT_ROLES.find((r) => r.code === 'analyst')!;

    expect(can(salesRep.permissions, 'tasks:write')).toBe(true);
    expect(can(salesRep.permissions, 'tasks:view_all')).toBe(false);
    expect(can(salesRep.permissions, 'leads:assign')).toBe(true);
    expect(can(salesRep.permissions, 'leads:bulk_assign')).toBe(false);
    expect(can(salesRep.permissions, 'leads:transfer')).toBe(false);
    expect(can(salesRep.permissions, 'leads:bulk_transfer')).toBe(false);
    expect(can(salesRep.permissions, 'leads:rules')).toBe(false);

    expect(can(salesManager.permissions, 'tasks:view_all')).toBe(true);
    expect(can(salesManager.permissions, 'leads:bulk_assign')).toBe(true);
    expect(can(salesManager.permissions, 'leads:transfer')).toBe(true);
    expect(can(salesManager.permissions, 'leads:bulk_transfer')).toBe(true);
    expect(can(salesManager.permissions, 'leads:rules')).toBe(true);

    expect(can(analyst.permissions, 'tasks:read')).toBe(true);
    expect(can(analyst.permissions, 'tasks:write')).toBe(false);
    expect(can(analyst.permissions, 'leads:transfer')).toBe(false);
  });

  it('enforces quotation and invoice edit, reverse, approve, and delete rights', () => {
    const salesRep = DEFAULT_ROLES.find((r) => r.code === 'sales_rep')!;
    const salesManager = DEFAULT_ROLES.find((r) => r.code === 'sales_manager')!;
    const finance = DEFAULT_ROLES.find((r) => r.code === 'finance_manager')!;

    expect(ALL_PERMISSIONS).toContain('quotations:reverse');
    expect(ALL_PERMISSIONS).toContain('invoices:approve');
    expect(ALL_PERMISSIONS).toContain('invoices:reverse');

    expect(can(salesRep.permissions, 'quotations:write')).toBe(true);
    expect(can(salesRep.permissions, 'quotations:approve')).toBe(false);
    expect(can(salesRep.permissions, 'quotations:reverse')).toBe(false);
    expect(can(salesRep.permissions, 'quotations:delete')).toBe(false);
    expect(can(salesRep.permissions, 'invoices:approve')).toBe(false);
    expect(can(salesRep.permissions, 'invoices:reverse')).toBe(false);
    expect(can(salesRep.permissions, 'invoices:delete')).toBe(false);

    expect(can(salesManager.permissions, 'quotations:approve')).toBe(true);
    expect(can(salesManager.permissions, 'quotations:reverse')).toBe(true);
    expect(can(salesManager.permissions, 'quotations:delete')).toBe(true);
    expect(can(salesManager.permissions, 'invoices:approve')).toBe(false);
    expect(can(salesManager.permissions, 'invoices:reverse')).toBe(false);
    expect(can(salesManager.permissions, 'invoices:delete')).toBe(false);

    expect(can(finance.permissions, 'invoices:approve')).toBe(true);
    expect(can(finance.permissions, 'invoices:reverse')).toBe(true);
    expect(can(finance.permissions, 'invoices:delete')).toBe(true);

    expect(can(salesRep.permissions, 'opportunities:write')).toBe(true);
    expect(can(salesRep.permissions, 'opportunities:reopen')).toBe(false);
    expect(can(salesRep.permissions, 'opportunities:delete')).toBe(false);
    expect(can(salesManager.permissions, 'opportunities:reopen')).toBe(true);
    expect(can(salesManager.permissions, 'opportunities:delete')).toBe(true);
  });
});
