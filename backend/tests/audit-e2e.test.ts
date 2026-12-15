// Force isolated embedded PGlite database for end-to-end tests so external databases are never touched.
process.env.DATABASE_URL = '';
process.env.PGPASSWORD = '';
process.env.SUPABASE_DB_PASSWORD = '';
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, pool, query } from '../src/db';
import { getPlanSpec } from '../src/core/plans';

interface ApiResult<T = any> {
  status: number;
  body: T;
}

let server: http.Server;
let baseUrl = '';

async function req<T = any>(
  method: string,
  path: string,
  token?: string,
  body?: unknown,
): Promise<ApiResult<T>> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

async function loginWithOtp(email: string, password = 'Flo360@123'): Promise<string> {
  const challenge = await req('POST', '/auth/login', undefined, { email, password });
  expect(challenge.status).toBe(200);
  expect(challenge.body.data.mfa_required).toBe(true);
  expect(challenge.body.data.mfa_method).toBe('email');
  expect(challenge.body.data.token).toBeUndefined();
  expect(challenge.body.data.demo_mfa_code).toMatch(/^\d{6}$/);

  const verify = await req('POST', '/auth/login/mfa', undefined, {
    challengeToken: challenge.body.data.challenge_token,
    code: challenge.body.data.demo_mfa_code,
  });
  expect(verify.status).toBe(200);
  expect(typeof verify.body.data.token).toBe('string');
  return verify.body.data.token as string;
}

describe('FLO360 end-to-end audit workflows', () => {
  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    // Verify both COR and NIM boot with only their single administrator role and user
    const corAdminTok = await loginWithOtp('shalv@coreenact.com', 'Flo360@123');
    const corRoles0 = await req('GET', '/admin/roles', corAdminTok);
    expect((corRoles0.body.data as any[]).map((r) => r.code)).toEqual(['platform_admin']);
    const corUsers0 = await req('GET', '/admin/users', corAdminTok);
    expect((corUsers0.body.data as any[]).map((u) => u.email)).toEqual(['shalv@coreenact.com']);

    const nimAdminTok = await loginWithOtp('owner@nimbusretail.in', 'Flo360@123');
    const nimRoles0 = await req('GET', '/admin/roles', nimAdminTok);
    expect((nimRoles0.body.data as any[]).map((r) => r.code)).toEqual(['tenant_admin']);
    const nimUsers0 = await req('GET', '/admin/users', nimAdminTok);
    expect((nimUsers0.body.data as any[]).map((u) => u.email)).toEqual(['owner@nimbusretail.in']);

    // Create custom roles & users via Admin API for multi-role e2e tests
    const repPerms = [
      'dashboard:read', 'leads:read', 'leads:write', 'leads:assign',
      'accounts:read', 'accounts:write', 'contacts:*',
      'opportunities:read', 'opportunities:write', 'tasks:read', 'tasks:write', 'tasks:assign',
      'activities:*', 'products:read', 'quotations:read', 'quotations:write',
      'orders:read', 'invoices:read', 'projects:read', 'tickets:read', 'tickets:write',
      'campaigns:read', 'reports:read', 'portal:read',
    ];
    const mgrPerms = [
      ...repPerms, 'leads:*', 'tasks:*', 'opportunities:reopen', 'opportunities:delete',
      'quotations:approve', 'quotations:reverse', 'quotations:delete',
      'orders:write', 'reports:export', 'approvals:*', 'partners:read', 'contracts:read',
      'workflows:read', 'workflows:write',
    ];
    const finPerms = [
      'dashboard:read', 'accounts:read', 'accounts:write', 'contacts:read', 'opportunities:read',
      'tasks:read', 'tasks:write', 'tasks:assign', 'tasks:view_team', 'activities:read', 'activities:write',
      'products:*', 'quotations:read', 'quotations:approve', 'orders:*', 'invoices:*', 'payments:*',
      'contracts:*', 'reports:*', 'approvals:*', 'projects:read', 'audit:read',
    ];
    const supPerms = [
      'dashboard:read', 'accounts:read', 'contacts:read', 'tickets:*', 'contracts:read',
      'projects:read', 'tasks:read', 'tasks:write', 'activities:*', 'reports:read', 'portal:read',
    ];

    const addRole = async (tok: string, code: string, name: string, permissions: string[]) => {
      const r = await req('POST', '/admin/roles', tok, { code, name, permissions });
      expect(r.status).toBe(201);
      return r.body.data.id as string;
    };
    const addUser = async (tok: string, email: string, fullName: string, roleId: string, title: string) => {
      const u = await req('POST', '/admin/users', tok, {
        email, fullName, roleId, title, password: 'Flo360@123',
      });
      expect(u.status).toBe(201);
    };

    const nimSalesRole = await addRole(nimAdminTok, 'sales_manager', 'Sales Manager', mgrPerms);
    const nimFinRole = await addRole(nimAdminTok, 'finance_manager', 'Finance Manager', finPerms);
    const nimSupRole = await addRole(nimAdminTok, 'support_agent', 'Support Executive', supPerms);
    await addUser(nimAdminTok, 'sales@nimbusretail.in', 'Ishita Joshi', nimSalesRole, 'Head of Sales');
    await addUser(nimAdminTok, 'finance@nimbusretail.in', 'Manish Patel', nimFinRole, 'Finance Manager');
    await addUser(nimAdminTok, 'support@nimbusretail.in', 'Tanvi Sinha', nimSupRole, 'Support Executive');

    const corRepRole = await addRole(corAdminTok, 'sales_rep', 'Sales Executive', repPerms);
    const corDirRole = await addRole(corAdminTok, 'sales_director', 'Sales Director', [...mgrPerms, 'users:read', 'roles:read', 'partners:approve', 'audit:read']);
    const corFinRole = await addRole(corAdminTok, 'finance_manager', 'Finance Controller', finPerms);
    await addUser(corAdminTok, 'neha.kulkarni@coreenact.in', 'Neha Kulkarni', corRepRole, 'Account Executive');
    await addUser(corAdminTok, 'priya.menon@coreenact.in', 'Priya Menon', corDirRole, 'Sales Director');
    await addUser(corAdminTok, 'kavita.iyer@coreenact.in', 'Kavita Iyer', corFinRole, 'Finance Controller');
  }, 30000);

  afterAll(async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await pool.end();
  }, 15000);

  it('supports forgot-password, reset-password, session revocation, and blocks disabled user login while disabling demo-login', async () => {
    const oldToken = await loginWithOtp('sales@nimbusretail.in', 'Flo360@123');

    const forgot = await req('POST', '/auth/forgot-password', undefined, {
      email: 'sales@nimbusretail.in',
    });
    expect(forgot.status).toBe(200);
    const code = forgot.body.data.demo_reset_code as string;
    expect(code).toMatch(/^\d{6}$/);

    const reset = await req('POST', '/auth/reset-password', undefined, {
      email: 'sales@nimbusretail.in',
      code,
      newPassword: 'NewPassword@2026',
    });
    expect(reset.status).toBe(200);

    // Old session token must be revoked after password reset
    const meWithOld = await req('GET', '/auth/me', oldToken);
    expect(meWithOld.status).toBe(401);

    const oldPwLogin = await req('POST', '/auth/login', undefined, {
      email: 'sales@nimbusretail.in',
      password: 'Flo360@123',
    });
    expect(oldPwLogin.status).toBe(401);

    const newPwToken = await loginWithOtp('sales@nimbusretail.in', 'NewPassword@2026');
    expect(newPwToken).toBeTruthy();

    // Disable support@nimbusretail.in and confirm /auth/login rejects disabled user & /auth/demo-login is removed
    const ownerToken = await loginWithOtp('owner@nimbusretail.in', 'Flo360@123');
    const supportUsers = await query<{ id: string }>(
      "SELECT id FROM users WHERE email = 'support@nimbusretail.in'",
    );
    const supportId = supportUsers[0].id;
    const disableRes = await req('PATCH', `/admin/users/${supportId}`, ownerToken, { status: 'disabled' });
    expect(disableRes.status).toBe(200);

    const disabledLoginAttempt = await req('POST', '/auth/login', undefined, {
      email: 'support@nimbusretail.in',
      password: 'Flo360@123',
    });
    expect(disabledLoginAttempt.status).toBe(401);

    const demoAttempt = await req('POST', '/auth/demo-login', undefined, {
      email: 'support@nimbusretail.in',
    });
    expect(demoAttempt.status).toBe(404);

    // Re-enable to restore seat count
    const enableRes = await req('PATCH', `/admin/users/${supportId}`, ownerToken, { status: 'active' });
    expect(enableRes.status).toBe(200);
  });

  it('enforces tenant plan seats, role scoping on registrations, and syncs seats_used on disable/delete', async () => {
    const platToken = await loginWithOtp('shalv@coreenact.com', 'Flo360@123');

    const provision = await req('POST', '/admin/tenants', platToken, {
      name: 'Audit Test Workspace',
      code: 'ATW',
      mode: 'saas',
      plan: 'starter',
      adminEmail: 'admin@audittest.in',
    });
    expect(provision.status).toBe(201);
    const starterSpec = getPlanSpec('starter');
    const newTenantId = provision.body.data.id as string;

    // Confirm provisioned seats match starter plan specification
    const subs = await query<{ seats: number; seats_used: number }>(
      'SELECT seats, seats_used FROM subscriptions WHERE tenant_id = $1',
      [newTenantId],
    );
    expect(subs[0].seats).toBe(starterSpec.seats);
    expect(subs[0].seats_used).toBe(1);

    // Confirm registration approval rejects a roleId belonging to a different tenant
    const regSubmit = await req('POST', '/auth/register-demo', undefined, {
      fullName: 'Test Applicant',
      email: 'applicant@audittest.in',
      companyName: 'Applicant Co',
      password: 'Password@123',
    });
    expect(regSubmit.status).toBe(201);
    const regId = regSubmit.body.data.id as string;

    const nimRoles = await query<{ id: string }>(
      "SELECT r.id FROM roles r JOIN tenants t ON t.id = r.tenant_id WHERE t.code = 'NIM' LIMIT 1",
    );
    const badApprove = await req('POST', `/admin/registrations/${regId}/approve`, platToken, {
      mode: 'existing',
      tenantId: newTenantId,
      roleId: nimRoles[0].id,
    });
    expect(badApprove.status).toBe(400);

    // Log into provisioned tenant, add a user, disable (decrements seat), delete disabled (does not double-decrement)
    const atwToken = await loginWithOtp('admin@audittest.in', provision.body.data.initial_password);
    const atwMe = await req('GET', '/auth/me', atwToken);
    expect(atwMe.status).toBe(200);
    expect(atwMe.body.data.tenant?.settings?.logo_url).toBe('/assets/aistudio/coreenact-logo_bfc38e0e.png');

    const atwRoles = await query<{ id: string }>(
      'SELECT id FROM roles WHERE tenant_id = $1 LIMIT 1',
      [newTenantId],
    );
    const addUser = await req('POST', '/admin/users', atwToken, {
      email: 'rep1@audittest.in',
      fullName: 'Rep One',
      roleId: atwRoles[0].id,
    });
    expect(addUser.status).toBe(201);
    const repId = addUser.body.data.user_id as string;

    let subAfterAdd = await query<{ seats_used: number }>('SELECT seats_used FROM subscriptions WHERE tenant_id = $1', [newTenantId]);
    expect(subAfterAdd[0].seats_used).toBe(2);

    const disableRep = await req('PATCH', `/admin/users/${repId}`, atwToken, { status: 'disabled' });
    expect(disableRep.status).toBe(200);
    let subAfterDisable = await query<{ seats_used: number }>('SELECT seats_used FROM subscriptions WHERE tenant_id = $1', [newTenantId]);
    expect(subAfterDisable[0].seats_used).toBe(1);

    const deleteDisabled = await req('DELETE', `/admin/users/${repId}`, atwToken);
    expect(deleteDisabled.status).toBe(204);
    let subAfterDelete = await query<{ seats_used: number }>('SELECT seats_used FROM subscriptions WHERE tenant_id = $1', [newTenantId]);
    expect(subAfterDelete[0].seats_used).toBe(1);
  });

  it('handles CRM contacts creation, lead conversion tenant checks, transfer approval count, and lost opportunity reasons', async () => {
    const nimToken = await loginWithOtp('owner@nimbusretail.in', 'Flo360@123');

    const arcAccounts = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'ARC' LIMIT 1",
    );

    // Contact creation (previously failed on missing contacts.code column)
    const createContact = await req('POST', '/contacts', nimToken, {
      first_name: 'Kiran',
      last_name: 'Deshpande',
      email: 'kiran@example.in',
      phone: '+91 9876543210',
    });
    expect(createContact.status).toBe(201);

    // Lead creation + foreign accountId guard + valid conversion
    const createLead = await req('POST', '/leads', nimToken, {
      subject: 'POS expansion audit',
      contact_name: 'Deepak Nair',
      company_name: 'Audit Retail Co',
      estimated_value: 250000,
      product_interest: ['FLO360 POS'],
    });
    expect(createLead.status).toBe(201);
    const leadId = createLead.body.data.id as string;

    const foreignConvert = await req('POST', `/leads/${leadId}/convert`, nimToken, {
      accountId: arcAccounts[0].id,
    });
    expect(foreignConvert.status).toBe(400);

    const validConvert = await req('POST', `/leads/${leadId}/convert`, nimToken, {});
    expect(validConvert.status).toBe(201);
    expect(validConvert.body.data.accountId).toBeNull();
    const oppId = validConvert.body.data.opportunity.id as string;

    // Opportunity lost reason mandatory
    const lostNoReason = await req('PATCH', `/opportunities/${oppId}/stage`, nimToken, {
      stage: 'lost',
    });
    expect(lostNoReason.status).toBe(400);

    const lostWithReason = await req('PATCH', `/opportunities/${oppId}/stage`, nimToken, {
      stage: 'lost',
      lostReason: 'Selected local vendor',
    });
    expect(lostWithReason.status).toBe(200);
    expect(lostWithReason.body.data.lost_reason).toBe('Selected local vendor');

    // Lead transfer approval requires manager review for a role with leads:transfer but without leads:rules
    const nimRoles = await req('GET', '/admin/roles', nimToken);
    const tlRoleRes = await req('POST', '/admin/roles', nimToken, {
      code: 'audit_team_lead',
      name: 'Audit Team Lead',
      permissions: ['dashboard:read', 'leads:read', 'leads:write', 'leads:transfer'],
    });
    expect([200, 201]).toContain(tlRoleRes.status);
    const tlRoleId = tlRoleRes.body?.data?.id ?? nimRoles.body.data.find((r: any) => r.code === 'audit_team_lead')?.id;

    const tlUserRes = await req('POST', '/admin/users', nimToken, {
      email: 'teamlead.audit@nimbusretail.in',
      fullName: 'Audit Team Lead',
      roleId: tlRoleId,
      password: 'TeamLead@2026',
    });
    expect(tlUserRes.status).toBe(201);
    const tlToken = await loginWithOtp('teamlead.audit@nimbusretail.in', 'TeamLead@2026');

    const nimTargetUsers = await query<{ id: string }>(
      "SELECT id FROM users WHERE email = 'finance@nimbusretail.in'",
    );
    const settingsRes = await req('PATCH', '/productivity/settings', nimToken, { require_transfer_approval: true });
    expect(settingsRes.status).toBe(200);
    const lead2 = await req('POST', '/leads', nimToken, {
      subject: 'Transfer approval test lead',
      contact_name: 'Suresh Rao',
      owner_id: tlUserRes.body.data.user_id,
    });
    expect(lead2.status).toBe(201);

    const transferRes = await req('POST', `/leads/${lead2.body.data.id}/transfer`, tlToken, {
      toOwnerId: nimTargetUsers[0].id,
      reason: 'Territory handoff',
    });
    expect(transferRes.status).toBe(201);
    expect(transferRes.body.data.status).toBe('pending');

    const dash = await req('GET', '/dashboard', nimToken);
    expect(dash.status).toBe(200);
    expect(Number(dash.body.data.headline.pending_transfers)).toBeGreaterThanOrEqual(1);
  }, 15000);

  it('enforces commercial quotation locking, SO->Invoice/Project conversion, draft invoice edit/delete, and payment allocation', async () => {
    const nimToken = await loginWithOtp('owner@nimbusretail.in', 'Flo360@123');

    const nimAcc = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'NIM' LIMIT 1",
    );
    const nimProd = await query<{ id: string; name: string }>(
      "SELECT p.id, p.name FROM products p JOIN tenants t ON t.id = p.tenant_id WHERE t.code = 'NIM' LIMIT 1",
    );
    const arcProd = await query<{ id: string }>(
      "SELECT p.id FROM products p JOIN tenants t ON t.id = p.tenant_id WHERE t.code = 'ARC' LIMIT 1",
    );

    // Price list tenant validation & negative price check
    const plCreate = await req('POST', '/price-lists', nimToken, { name: 'Corporate Q4 Book' });
    expect(plCreate.status).toBe(201);
    const badPlItem = await req('POST', `/price-lists/${plCreate.body.data.id}/items`, nimToken, {
      productId: arcProd[0].id,
      price: 1000,
    });
    expect(badPlItem.status).toBe(400);

    const goodPlItem = await req('POST', `/price-lists/${plCreate.body.data.id}/items`, nimToken, {
      productId: nimProd[0].id,
      price: 9500,
      discountPct: 5,
    });
    expect(goodPlItem.status).toBe(201);

    // Quotation creation & status bypass prevention
    const quoteRes = await req('POST', '/quotations', nimToken, {
      title: 'Audit Commercial Quote',
      account_id: nimAcc[0].id,
      items: [{ product_id: nimProd[0].id, description: nimProd[0].name, quantity: 2, unit_price: 10000, gst_rate: 18 }],
    });
    expect(quoteRes.status).toBe(201);
    const qId = quoteRes.body.data.id as string;

    // PATCH cannot set status='approved'
    await req('PATCH', `/quotations/${qId}`, nimToken, { status: 'approved', title: 'Audit Commercial Quote v2' });
    const qCheck = await req('GET', `/quotations/${qId}`, nimToken);
    expect(qCheck.body.data.status).toBe('draft');

    // Send -> Reject (self-approval/rejection blocked, peer sales_manager succeeds)
    const sendRes = await req('POST', `/quotations/${qId}/send`, nimToken, {});
    expect(sendRes.status).toBe(200);
    const selfRejectRes = await req('POST', `/quotations/${qId}/reject`, nimToken, { comments: 'Self reject should fail' });
    expect(selfRejectRes.status).toBe(403);

    const nimSalesToken = await loginWithOtp('sales@nimbusretail.in', 'NewPassword@2026');

    const rejectRes = await req('POST', `/quotations/${qId}/reject`, nimSalesToken, { comments: 'Need 5% discount' });
    expect(rejectRes.status).toBe(200);
    const qAfterReject = await req('GET', `/quotations/${qId}`, nimToken);
    expect(qAfterReject.body.data.status).toBe('rejected');

    const quote2 = await req('POST', '/quotations', nimToken, {
      title: 'Approved Commercial Quote',
      account_id: nimAcc[0].id,
      items: [{ description: 'License Pack', quantity: 1, unit_price: 50000, gst_rate: 18 }],
    });
    const q2Id = quote2.body.data.id as string;
    const selfApproveRes = await req('POST', `/quotations/${q2Id}/approve`, nimToken, {});
    expect(selfApproveRes.status).toBe(403);
    const peerApproveRes = await req('POST', `/quotations/${q2Id}/approve`, nimSalesToken, {});
    expect(peerApproveRes.status).toBe(200);
    const soRes = await req('POST', `/quotations/${q2Id}/convert-to-order`, nimToken, {});
    expect(soRes.status).toBe(201);
    const soId = soRes.body.data.id as string;

    // Sales Order -> Draft Invoice + Delivery Project
    const soInv = await req('POST', `/sales-orders/${soId}/create-invoice`, nimToken, {});
    expect(soInv.status).toBe(201);
    const invId = soInv.body.data.id as string;

    const soProj = await req('POST', `/sales-orders/${soId}/create-project`, nimToken, {});
    expect(soProj.status).toBe(201);
    expect(soProj.body.data.sales_order_id).toBe(soId);

    // Edit draft invoice items & block issuing empty draft
    const emptyDraft = await req('POST', '/invoices', nimToken, { account_id: nimAcc[0].id, items: [] });
    expect(emptyDraft.status).toBe(201);
    const emptyIssue = await req('POST', `/invoices/${emptyDraft.body.data.id}/issue`, nimToken, {});
    expect(emptyIssue.status).toBe(400);
    const delEmptyDraft = await req('DELETE', `/invoices/${emptyDraft.body.data.id}`, nimToken);
    expect(delEmptyDraft.status).toBe(204);

    const patchInv = await req('PATCH', `/invoices/${invId}`, nimToken, {
      items: [{ description: 'Updated License Pack', quantity: 1, unit_price: 60000, discount_pct: 0, gst_rate: 18 }],
    });
    expect(patchInv.status).toBe(200);
    expect(Number(patchInv.body.data.total)).toBe(70800);

    // Cannot allocate payment to a draft invoice
    const payCreate = await req('POST', '/payments', nimToken, {
      account_id: nimAcc[0].id,
      amount: 70800,
      mode: 'neft',
      reference: 'UTR-AUDIT-001',
    });
    expect(payCreate.status).toBe(201);
    const payId = payCreate.body.data.id as string;

    const allocDraft = await req('POST', `/payments/${payId}/allocate`, nimToken, {
      invoiceId: invId,
      amount: 70800,
    });
    expect(allocDraft.status).toBe(409);

    // Issue invoice then allocate payment
    const issueRes = await req('POST', `/invoices/${invId}/issue`, nimToken, {});
    expect(issueRes.status).toBe(200);

    const allocIssued = await req('POST', `/payments/${payId}/allocate`, nimToken, {
      invoiceId: invId,
      amount: 70800,
    });
    expect(allocIssued.status).toBe(200);

    const settingsPatch = await req('PATCH', '/admin/settings', nimToken, {
      settings: { bank_name: 'HDFC Bank', invoice_tagline: 'Retail Commerce Division' },
    });
    expect(settingsPatch.status).toBe(200);
    expect(settingsPatch.body.data.settings.fiscal_year_start).toBe('04-01');
    expect(settingsPatch.body.data.settings.bank_name).toBe('HDFC Bank');

    const invAfter = await req('GET', `/invoices/${invId}`, nimToken);
    expect(invAfter.body.data.status).toBe('paid');
    expect(Number(invAfter.body.data.balance)).toBe(0);
    expect(invAfter.body.data.sales_order_code).toBeTruthy();
    expect(invAfter.body.data.supplier?.brand_color).toBeTruthy();
    expect(invAfter.body.data.supplier?.logo_initials).toBeTruthy();
    expect(invAfter.body.data.supplier?.settings?.bank_name).toBe('HDFC Bank');
    expect(invAfter.body.data.supplier?.settings?.logo_url).toBe('/assets/aistudio/coreenact-logo_bfc38e0e.png');
  });

  it('validates project milestones, support SLA preservation, marketing consent + dispatch, partner deals, and portal', async () => {
    const corToken = await loginWithOtp('shalv@coreenact.com', 'Flo360@123');

    const corMe = await req('GET', '/auth/me', corToken);
    expect(corMe.status).toBe(200);
    expect(corMe.body.data.tenant?.settings?.logo_url).toBe('/assets/aistudio/coreenact-logo_bfc38e0e.png');

    const corQuote = await req('POST', '/quotations', corToken, {
      title: 'Coreenact Branded Proposal',
      items: [{ description: 'Advisory Package', quantity: 1, unit_price: 25000, gst_rate: 18 }],
    });
    expect(corQuote.status).toBe(201);
    const corQuoteDetail = await req('GET', `/quotations/${corQuote.body.data.id}`, corToken);
    expect(corQuoteDetail.status).toBe(200);
    expect(corQuoteDetail.body.data.supplier?.settings?.logo_url).toBe('/assets/aistudio/coreenact-logo_bfc38e0e.png');

    // Direct customer creation is blocked until a quotation is submitted or a deal is won
    const blockedAccCreate = await req('POST', '/accounts', corToken, {
      legal_name: 'Coreenact Audit Customer Pvt Ltd',
      city: 'Bengaluru',
      state: 'Karnataka',
      state_code: '29',
    });
    expect(blockedAccCreate.status).toBe(400);

    // Submitting the quotation automatically creates the customer account
    const corQuoteSend = await req('POST', `/quotations/${corQuote.body.data.id}/send`, corToken, {});
    expect(corQuoteSend.status).toBe(200);
    expect(corQuoteSend.body.data.customerCreated).toBe(true);
    const corAccId = corQuoteSend.body.data.account.id as string;

    const arcAcc = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'ARC' LIMIT 1",
    );

    // Project milestones complete + reopen progress recalculation
    const projCreate = await req('POST', '/projects', corToken, {
      name: 'Audit Delivery Rollout',
      account_id: corAccId,
      budget: 500000,
    });
    expect(projCreate.status).toBe(201);
    const projId = projCreate.body.data.id as string;

    const m1 = await req('POST', `/projects/${projId}/milestones`, corToken, { name: 'Phase 1' });
    const m2 = await req('POST', `/projects/${projId}/milestones`, corToken, { name: 'Phase 2' });
    await req('PATCH', `/projects/${projId}/milestones/${m1.body.data.id}`, corToken, { status: 'done' });
    let projGet = await req('GET', `/projects/${projId}`, corToken);
    expect(projGet.body.data.progress).toBe(50);

    await req('PATCH', `/projects/${projId}/milestones/${m1.body.data.id}`, corToken, { status: 'pending' });
    projGet = await req('GET', `/projects/${projId}`, corToken);
    expect(projGet.body.data.progress).toBe(0);
    expect(projGet.body.data.milestones.find((m: any) => m.id === m1.body.data.id).completed_on).toBeNull();
    expect(m2.status).toBe(201);

    // Support ticket SLA first-response breach preservation + CSAT + close/reopen
    const ticketRes = await req('POST', '/tickets', corToken, {
      subject: 'Audit SLA Breach Ticket',
      account_id: corAccId,
      priority: 'critical',
    });
    expect(ticketRes.status).toBe(201);
    const tId = ticketRes.body.data.id as string;
    await query('UPDATE tickets SET sla_breached = true WHERE id = $1', [tId]);

    const badCsat = await req('POST', `/tickets/${tId}/resolve`, corToken, { resolution: 'Fixed', csat: 9 });
    expect(badCsat.status).toBe(400);

    const resolveRes = await req('POST', `/tickets/${tId}/resolve`, corToken, { resolution: 'Patched config', csat: 5 });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.sla_breached).toBe(true);

    const closeRes = await req('POST', `/tickets/${tId}/close`, corToken, {});
    expect(closeRes.status).toBe(200);
    const reopenRes = await req('POST', `/tickets/${tId}/reopen`, corToken, { reason: 'Customer saw recurrence' });
    expect(reopenRes.status).toBe(200);
    const tAfter = await req('GET', `/tickets/${tId}`, corToken);
    expect(tAfter.body.data.status).toBe('in_progress');
    expect(tAfter.body.data.resolved_at).toBeNull();

    // Marketing consent enforcement + duplicate skip + dispatch
    const cConsented = await req('POST', '/contacts', corToken, {
      first_name: 'Consented',
      last_name: 'Contact',
      email: 'consented@cor.in',
      consent_email: true,
    });
    const cUnconsented = await req('POST', '/contacts', corToken, {
      first_name: 'Opted Out',
      last_name: 'Contact',
      email: 'optout@cor.in',
      consent_email: false,
    });
    const campRes = await req('POST', '/campaigns', corToken, {
      name: 'Audit Email Blast',
      type: 'email',
      status: 'draft',
    });
    const campId = campRes.body.data.id as string;

    const enrollRes = await req('POST', `/campaigns/${campId}/members`, corToken, {
      contactIds: [cConsented.body.data.id, cUnconsented.body.data.id],
    });
    expect(enrollRes.status).toBe(201);
    expect(enrollRes.body.data).toEqual({ added: 1, skipped_no_consent: 1, skipped_duplicate: 0 });

    const campBeforeDispatch = await req('GET', `/campaigns/${campId}`, corToken);
    expect(Number(campBeforeDispatch.body.data.sent)).toBe(0);

    const dispatchRes = await req('POST', `/campaigns/${campId}/dispatch`, corToken, {});
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.data.dispatched).toBe(1);

    const campAfterDispatch = await req('GET', `/campaigns/${campId}`, corToken);
    expect(Number(campAfterDispatch.body.data.sent)).toBe(1);
    expect(campAfterDispatch.body.data.status).toBe('running');

    // Partner deal foreign partner rejection + valid decision
    const foreignPartner = await query<{ id: string }>(
      "SELECT p.id FROM partners p JOIN tenants t ON t.id = p.tenant_id WHERE t.code <> 'COR' LIMIT 1",
    );
    if (foreignPartner.length) {
      const badDeal = await req('POST', '/deal-registrations', corToken, {
        partner_id: foreignPartner[0].id,
        account_name: 'Bad Deal',
        deal_value: 100000,
      });
      expect(badDeal.status).toBe(400);
    }

    // Portal invalid UUID & foreign account protection
    const portalBadUuid = await req('POST', '/portal/not-a-uuid/tickets', corToken, { subject: 'Help' });
    expect(portalBadUuid.status).toBe(400);

    const portalForeign = await req('POST', `/portal/${arcAcc[0].id}/tickets`, corToken, { subject: 'Help' });
    expect(portalForeign.status).toBe(404);
  }, 15000);

  it('enforces edit, reverse, and delete for quotations and invoices on rights and approval basis', async () => {
    // 1. Coreenact: Sales Rep vs Sales Director on Quotations + Cross-role approval boundary
    const repToken = await loginWithOtp('neha.kulkarni@coreenact.in', 'Flo360@123');
    const dirToken = await loginWithOtp('priya.menon@coreenact.in', 'Flo360@123');
    const finCorToken = await loginWithOtp('kavita.iyer@coreenact.in', 'Flo360@123');

    const corAcc = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'COR' LIMIT 1",
    );

    const qCreate = await req('POST', '/quotations', repToken, {
      title: 'Approval Flow Quote',
      account_id: corAcc[0].id,
      items: [{ description: 'Onboarding Suite', quantity: 1, unit_price: 40000, gst_rate: 18 }],
    });
    expect(qCreate.status).toBe(201);
    const qId = qCreate.body.data.id as string;

    // Approve quotation via director
    const qApprove = await req('POST', `/quotations/${qId}/approve`, dirToken, {});
    expect(qApprove.status).toBe(200);

    // Rep cannot directly edit locked quote, reverse, or delete
    const repDirectPatch = await req('PATCH', `/quotations/${qId}`, repToken, { title: 'Hacked Title' });
    expect(repDirectPatch.status).toBe(409);
    const repDirectReverse = await req('POST', `/quotations/${qId}/reverse`, repToken, { reason: 'Try direct' });
    expect(repDirectReverse.status).toBe(403);
    const repDirectDelete = await req('DELETE', `/quotations/${qId}`, repToken, {});
    expect(repDirectDelete.status).toBe(403);

    // Rep requests edit -> Director approves -> edit applied
    const reqEditQ = await req('POST', `/quotations/${qId}/request-action`, repToken, {
      actionType: 'edit',
      reason: 'Client added 1 extra license',
      payload: {
        title: 'Approval Flow Quote v2',
        items: [{ description: 'Onboarding Suite', quantity: 2, unit_price: 40000, gst_rate: 18 }],
      },
    });
    expect(reqEditQ.status).toBe(201);
    const editApId = reqEditQ.body.data.id as string;

    const decideEditQ = await req('POST', `/approvals/${editApId}/decide`, dirToken, { decision: 'approved' });
    expect(decideEditQ.status).toBe(200);

    const qAfterEdit = await req('GET', `/quotations/${qId}`, repToken);
    expect(qAfterEdit.body.data.title).toBe('Approval Flow Quote v2');
    expect(Number(qAfterEdit.body.data.total)).toBe(94400);

    // Rep requests reverse -> Director approves -> status becomes 'reversed'
    const reqRevQ = await req('POST', `/quotations/${qId}/request-action`, repToken, {
      actionType: 'reverse',
      reason: 'Customer postponed project to next quarter',
    });
    expect(reqRevQ.status).toBe(201);
    const decideRevQ = await req('POST', `/approvals/${reqRevQ.body.data.id}/decide`, dirToken, {
      decision: 'approved',
    });
    expect(decideRevQ.status).toBe(200);

    const qAfterRev = await req('GET', `/quotations/${qId}`, repToken);
    expect(qAfterRev.body.data.status).toBe('reversed');

    // Rep creates draft quote -> requests delete -> Director approves -> quote deleted
    const qDraft = await req('POST', '/quotations', repToken, {
      title: 'Duplicate Quote To Delete',
      account_id: corAcc[0].id,
      items: [{ description: 'Misc', quantity: 1, unit_price: 1000, gst_rate: 18 }],
    });
    expect(qDraft.status).toBe(201);
    const qDraftId = qDraft.body.data.id as string;

    const reqDelQ = await req('POST', `/quotations/${qDraftId}/request-action`, repToken, {
      actionType: 'delete',
      reason: 'Duplicate entry',
    });
    expect(reqDelQ.status).toBe(201);
    const decideDelQ = await req('POST', `/approvals/${reqDelQ.body.data.id}/decide`, dirToken, {
      decision: 'approved',
    });
    expect(decideDelQ.status).toBe(200);

    const qDeletedGet = await req('GET', `/quotations/${qDraftId}`, dirToken);
    expect(qDeletedGet.status).toBe(404);

    // 2. Invoice rights & approval basis + Credit Note reversal + Payment unallocation
    const corAdminToken = await loginWithOtp('shalv@coreenact.com', 'Flo360@123');

    const clerkRoleRes = await req('POST', '/admin/roles', corAdminToken, {
      code: 'billing_clerk_audit',
      name: 'Billing Clerk',
      permissions: ['dashboard:read', 'accounts:read', 'invoices:read', 'invoices:write', 'invoices:issue'],
    });
    expect([200, 201]).toContain(clerkRoleRes.status);
    const clerkUserRes = await req('POST', '/admin/users', corAdminToken, {
      email: 'billing.clerk@coreenact.in',
      fullName: 'Billing Clerk',
      roleId: clerkRoleRes.body.data.id,
      password: 'Clerk@2026',
    });
    expect(clerkUserRes.status).toBe(201);
    const clerkToken = await loginWithOtp('billing.clerk@coreenact.in', 'Clerk@2026');

    const invCreate = await req('POST', '/invoices', clerkToken, {
      account_id: corAcc[0].id,
      doc_type: 'tax_invoice',
      items: [{ description: 'Enterprise Retainer', quantity: 1, unit_price: 50000, gst_rate: 18 }],
    });
    expect(invCreate.status).toBe(201);
    const invId = invCreate.body.data.id as string;

    const invIssue = await req('POST', `/invoices/${invId}/issue`, clerkToken, {});
    expect(invIssue.status).toBe(200);

    // Allocate partial payment (₹20,000 of ₹59,000)
    const payCreate = await req('POST', '/payments', finCorToken, {
      account_id: corAcc[0].id,
      amount: 20000,
      mode: 'neft',
      reference: 'UTR-REV-TEST',
      allocations: [{ invoiceId: invId, amount: 20000 }],
    });
    expect(payCreate.status).toBe(201);
    const payId = payCreate.body.data.id as string;

    // Clerk cannot directly edit issued invoice, reverse, or delete
    const clerkPatch = await req('PATCH', `/invoices/${invId}`, clerkToken, { notes: 'Direct try' });
    expect(clerkPatch.status).toBe(409);
    const clerkRev = await req('POST', `/invoices/${invId}/reverse`, clerkToken, { reason: 'Try' });
    expect(clerkRev.status).toBe(403);
    const clerkDel = await req('DELETE', `/invoices/${invId}`, clerkToken, {});
    expect(clerkDel.status).toBe(403);

    // Clerk cannot request edit below paid amount
    const badEditReq = await req('POST', `/invoices/${invId}/request-action`, clerkToken, {
      actionType: 'edit',
      reason: 'Drop amount below paid',
      payload: { items: [{ description: 'Small', quantity: 1, unit_price: 1000, gst_rate: 18 }] },
    });
    expect(badEditReq.status).toBe(409);

    // Clerk submits valid edit request -> Sales Director (no invoices:approve) is blocked (403) -> Finance Manager approves!
    const goodEditReq = await req('POST', `/invoices/${invId}/request-action`, clerkToken, {
      actionType: 'edit',
      reason: 'Add implementation fee',
      payload: {
        notes: 'Revised per PO amendment',
        items: [{ description: 'Enterprise Retainer + Setup', quantity: 1, unit_price: 60000, gst_rate: 18 }],
      },
    });
    expect(goodEditReq.status).toBe(201);
    const invEditApId = goodEditReq.body.data.id as string;

    const dirBlocked = await req('POST', `/approvals/${invEditApId}/decide`, dirToken, { decision: 'approved' });
    expect(dirBlocked.status).toBe(403);

    const finApproveEdit = await req('POST', `/approvals/${invEditApId}/decide`, finCorToken, { decision: 'approved' });
    expect(finApproveEdit.status).toBe(200);

    const invAfterEdit = await req('GET', `/invoices/${invId}`, finCorToken);
    expect(Number(invAfterEdit.body.data.total)).toBe(70800);
    expect(Number(invAfterEdit.body.data.balance)).toBe(50800);
    expect(invAfterEdit.body.data.status).toBe('partially_paid');

    // Finance Manager cannot delete an invoice with allocated payments
    const finDelWithPay = await req('DELETE', `/invoices/${invId}`, finCorToken, {});
    expect(finDelWithPay.status).toBe(409);

    // Clerk requests reversal -> Finance Manager approves -> Credit Note created, original cancelled, payment unallocated!
    const reqRevInv = await req('POST', `/invoices/${invId}/request-action`, clerkToken, {
      actionType: 'reverse',
      reason: 'Contract rescinded by mutual consent',
    });
    expect(reqRevInv.status).toBe(201);
    const decideRevInv = await req('POST', `/approvals/${reqRevInv.body.data.id}/decide`, finCorToken, {
      decision: 'approved',
    });
    expect(decideRevInv.status).toBe(200);
    expect(decideRevInv.body.execution?.creditNote?.doc_type).toBe('credit_note');
    expect(decideRevInv.body.execution?.releasedPayments).toBe(1);

    const invAfterRev = await req('GET', `/invoices/${invId}`, finCorToken);
    expect(invAfterRev.body.data.status).toBe('cancelled');
    expect(Number(invAfterRev.body.data.amount_paid)).toBe(0);
    expect(Number(invAfterRev.body.data.balance)).toBe(0);
    expect(invAfterRev.body.data.creditNotes.length).toBe(1);

    const payCheck = await query<{ unallocated: string }>(
      'SELECT unallocated FROM payments WHERE id = $1',
      [payId],
    );
    expect(Number(payCheck[0].unallocated)).toBe(20000);
  }, 20000);
});
