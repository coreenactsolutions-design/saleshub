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

describe('FLO360 end-to-end audit workflows', () => {
  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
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

  it('supports forgot-password, reset-password, session revocation, and blocks disabled demo-login', async () => {
    const login = await req('POST', '/auth/login', undefined, {
      email: 'sales@nimbusretail.in',
      password: 'Flo360@123',
    });
    expect(login.status).toBe(200);
    const oldToken = login.body.data.token as string;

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

    const newPwLogin = await req('POST', '/auth/login', undefined, {
      email: 'sales@nimbusretail.in',
      password: 'NewPassword@2026',
    });
    expect(newPwLogin.status).toBe(200);

    // Disable support@nimbusretail.in and confirm /auth/demo-login rejects disabled user
    const ownerLogin = await req('POST', '/auth/login', undefined, {
      email: 'owner@nimbusretail.in',
      password: 'Flo360@123',
    });
    const ownerToken = ownerLogin.body.data.token as string;
    const supportUsers = await query<{ id: string }>(
      "SELECT id FROM users WHERE email = 'support@nimbusretail.in'",
    );
    const supportId = supportUsers[0].id;
    const disableRes = await req('PATCH', `/admin/users/${supportId}`, ownerToken, { status: 'disabled' });
    expect(disableRes.status).toBe(200);

    const demoAttempt = await req('POST', '/auth/demo-login', undefined, {
      email: 'support@nimbusretail.in',
    });
    expect(demoAttempt.status).toBe(401);

    // Re-enable to restore seat count
    const enableRes = await req('PATCH', `/admin/users/${supportId}`, ownerToken, { status: 'active' });
    expect(enableRes.status).toBe(200);
  });

  it('enforces tenant plan seats, role scoping on registrations, and syncs seats_used on disable/delete', async () => {
    const platLogin = await req('POST', '/auth/login', undefined, {
      email: 'shalv@coreenact.in',
      password: 'Flo360@123',
    });
    expect(platLogin.status).toBe(200);
    const platToken = platLogin.body.data.token as string;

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
    const atwLogin = await req('POST', '/auth/login', undefined, {
      email: 'admin@audittest.in',
      password: provision.body.data.initial_password,
    });
    expect(atwLogin.status).toBe(200);
    const atwToken = atwLogin.body.data.token as string;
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
    const nimLogin = await req('POST', '/auth/login', undefined, {
      email: 'owner@nimbusretail.in',
      password: 'Flo360@123',
    });
    const nimToken = nimLogin.body.data.token as string;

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
    const tlLogin = await req('POST', '/auth/login', undefined, {
      email: 'teamlead.audit@nimbusretail.in',
      password: 'TeamLead@2026',
    });
    expect(tlLogin.status).toBe(200);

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

    const transferRes = await req('POST', `/leads/${lead2.body.data.id}/transfer`, tlLogin.body.data.token, {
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
    const nimLogin = await req('POST', '/auth/login', undefined, {
      email: 'owner@nimbusretail.in',
      password: 'Flo360@123',
    });
    const nimToken = nimLogin.body.data.token as string;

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

    // Send -> Reject
    const sendRes = await req('POST', `/quotations/${qId}/send`, nimToken, {});
    expect(sendRes.status).toBe(200);
    const rejectRes = await req('POST', `/quotations/${qId}/reject`, nimToken, { comments: 'Need 5% discount' });
    expect(rejectRes.status).toBe(200);
    const qAfterReject = await req('GET', `/quotations/${qId}`, nimToken);
    expect(qAfterReject.body.data.status).toBe('rejected');

    const quote2 = await req('POST', '/quotations', nimToken, {
      title: 'Approved Commercial Quote',
      account_id: nimAcc[0].id,
      items: [{ description: 'License Pack', quantity: 1, unit_price: 50000, gst_rate: 18 }],
    });
    const q2Id = quote2.body.data.id as string;
    await req('POST', `/quotations/${q2Id}/approve`, nimToken, {});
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
    const corLogin = await req('POST', '/auth/login', undefined, {
      email: 'shalv@coreenact.in',
      password: 'Flo360@123',
    });
    const corToken = corLogin.body.data.token as string;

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

    const corAccCreate = await req('POST', '/accounts', corToken, {
      legal_name: 'Coreenact Audit Customer Pvt Ltd',
      city: 'Bengaluru',
      state: 'Karnataka',
      state_code: '29',
    });
    expect(corAccCreate.status).toBe(201);
    const corAccId = corAccCreate.body.data.id as string;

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
});
