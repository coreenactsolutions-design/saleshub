// Force isolated embedded PGlite database for end-to-end tests so external databases are never touched.
process.env.DATABASE_URL = '';
process.env.PGPASSWORD = '';
process.env.SUPABASE_DB_PASSWORD = '';
process.env.DEMO_MODE = 'true';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app';
import { ensureDbReady, pool, query } from '../src/db';

let server: http.Server;
let baseUrl = '';

async function req(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${baseUrl}/api/v1${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

async function loginWithOtp(email: string, password = 'Flo360@123') {
  const step1 = await req('POST', '/auth/login', undefined, { email, password });
  expect(step1.status).toBe(200);
  expect(step1.body.data.mfa_required).toBe(true);
  expect(step1.body.data.token).toBeUndefined();
  const step2 = await req('POST', '/auth/login/mfa', undefined, {
    challengeToken: step1.body.data.challenge_token,
    code: step1.body.data.demo_mfa_code,
  });
  expect(step2.status).toBe(200);
  return step2.body.data as { token: string; tenant: { id: string } };
}

beforeAll(async () => {
  await ensureDbReady();
  const app = createApp();
  server = app.listen(0);
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
}, 30_000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await pool.end();
});

describe('Flo360 Commercial Pricing, Super Admin Live Edits & Backend Enforcement', () => {
  it('serves the 4-tier Flo360 pricing catalog starting at ₹399, 7 add-ons, and 7 FAQs on /public/pricing', async () => {
    const res = await req('GET', '/public/pricing');
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.startingPrice).toBe(399);
    expect(data.trialDays).toBe(14);
    expect(data.gstNote).toContain('Prices exclude applicable GST');

    const codes = data.plans.map((p: any) => p.code);
    expect(codes).toEqual(['starter', 'growth', 'professional', 'enterprise']);

    const starter = data.plans.find((p: any) => p.code === 'starter');
    const growth = data.plans.find((p: any) => p.code === 'growth');
    const professional = data.plans.find((p: any) => p.code === 'professional');
    const enterprise = data.plans.find((p: any) => p.code === 'enterprise');

    expect(starter.annualPricePerUser).toBe(399);
    expect(starter.annualTotalPerUser).toBe(4788);
    expect(growth.annualPricePerUser).toBe(799);
    expect(growth.isPopular).toBe(true);
    expect(professional.annualPricePerUser).toBe(1299);
    expect(enterprise.isCustom).toBe(true);

    expect(data.addons.length).toBe(7);
    expect(data.faqs.length).toBe(7);
  });

  it('allows Super Admin to live-update pricing, user limits, features, and AI credits without redeploying and blocks non-admins', async () => {
    const platToken = (await loginWithOtp('shalv@coreenact.com')).token;

    // Provision a Starter SaaS tenant with a non-super-admin workspace owner
    const provision = await req('POST', '/admin/tenants', platToken, {
      name: 'Starter Test Co',
      code: 'STC',
      mode: 'saas',
      plan: 'starter',
      adminEmail: 'owner@startertest.in',
    });
    expect(provision.status).toBe(201);

    const starterToken = (await loginWithOtp('owner@startertest.in', provision.body.data.initial_password)).token;

    // Non-Super-Admin must be forbidden from editing commercial pricing
    const forbiddenEdit = await req('PATCH', '/admin/pricing/plans/starter', starterToken, {
      annualPricePerUser: 199,
    });
    expect(forbiddenEdit.status).toBe(403);

    // Super Admin updates Starter plan price, maxUsers, and AI credits live
    const liveUpdate = await req('PATCH', '/admin/pricing/plans/starter', platToken, {
      annualPricePerUser: 449,
      maxUsers: 8,
      aiMonthlyCredits: 100,
    });
    expect(liveUpdate.status).toBe(200);
    expect(liveUpdate.body.data.annualPricePerUser).toBe(449);
    expect(liveUpdate.body.data.maxUsers).toBe(8);
    expect(liveUpdate.body.data.aiMonthlyCredits).toBe(100);

    // Public pricing endpoint immediately reflects the new ₹449 starting price
    const pubAfter = await req('GET', '/public/pricing');
    expect(pubAfter.status).toBe(200);
    expect(pubAfter.body.data.startingPrice).toBe(449);

    // Restore original ₹399 Starter defaults
    const restore = await req('PATCH', '/admin/pricing/plans/starter', platToken, {
      annualPricePerUser: 399,
      maxUsers: 5,
      aiMonthlyCredits: 0,
    });
    expect(restore.status).toBe(200);
  });

  it('enforces backend feature gates (Google Sheets & AI) for Starter vs Growth vs 14-day Trial workspaces', async () => {
    const platToken = (await loginWithOtp('shalv@coreenact.com')).token;

    const starterToken = (await loginWithOtp('owner@startertest.in', 'Welcome@123')).token;

    // Starter workspace must be blocked from Google Sheets sync configuration & AI assistant & AI recommendations
    const gsBlocked = await req('POST', '/integrations/google/connections/configure', starterToken, {
      google_email: 'ops@startertest.in',
    });
    expect(gsBlocked.status).toBe(403);
    expect(gsBlocked.body.error.code).toBe('plan_feature_locked');

    const aiAskBlocked = await req('POST', '/ai/ask', starterToken, {
      message: 'Show my top leads',
    });
    expect(aiAskBlocked.status).toBe(403);
    expect(aiAskBlocked.body.error.code).toBe('plan_feature_locked');

    const aiRecBlocked = await req('POST', '/ai/recommendations/refresh', starterToken, {});
    expect(aiRecBlocked.status).toBe(403);
    expect(aiRecBlocked.body.error.code).toBe('plan_feature_locked');

    // Register a new user for Starter with 14-day free trial and approve with workspace provisioning
    const trialReg = await req('POST', '/auth/register-demo', undefined, {
      fullName: 'Asha Rao',
      email: 'asha@trialcompany.in',
      companyName: 'Trial Company Pvt Ltd',
      password: 'Password@123',
      plan: 'starter',
      billingCycle: 'annual',
    });
    expect(trialReg.status).toBe(201);
    expect(trialReg.body.data.requested_plan).toBe('starter');
    expect(trialReg.body.data.billing_cycle).toBe('annual');

    const approve = await req('POST', `/admin/registrations/${trialReg.body.data.id}/approve`, platToken, {
      provisionWorkspace: true,
    });
    expect(approve.status).toBe(200);

    const trialLoginData = await loginWithOtp('asha@trialcompany.in', 'Password@123');
    const trialToken = trialLoginData.token;

    // During active 14-day trial, workspace unlocks Professional features (Google Sheets sync works!)
    const gsTrialAllowed = await req('POST', '/integrations/google/connections/configure', trialToken, {
      google_email: 'asha@trialcompany.in',
    });
    expect(gsTrialAllowed.status).toBe(200);

    // Expire the trial in DB and verify backend immediately enforces trial_expired
    const trialTenantId = trialLoginData.tenant.id;
    await query(
      `UPDATE tenants SET trial_ends_on = CURRENT_DATE - INTERVAL '1 day' WHERE id = $1`,
      [trialTenantId],
    );
    const gsAfterExpiry = await req('POST', '/integrations/google/connections/configure', trialToken, {
      google_email: 'asha2@trialcompany.in',
    });
    expect(gsAfterExpiry.status).toBe(403);
    expect(gsAfterExpiry.body.error.code).toBe('trial_expired');
  });

  it('surfaces both Start Free Trial (/auth/signup) and Request Demo (/auth/register-demo) in approvals and notifications across workspaces', async () => {
    const platLogin = await loginWithOtp('shalv@coreenact.com', 'Flo360@123');
    const platToken = platLogin.token;

    // Non-platform admin must be blocked from viewing platform registration queue
    const nonPlatLogin = await loginWithOtp('owner@arclight.in', 'Flo360@123');
    const forbiddenRegs = await req('GET', '/admin/registrations', nonPlatLogin.token);
    expect(forbiddenRegs.status).toBe(403);

    // Submit a "Start free trial" request via /auth/signup
    const signupRes = await req('POST', '/auth/signup', undefined, {
      workspaceName: 'Vertex Components India',
      fullName: 'Nikhil Verma',
      email: 'nikhil@vertexcomponents.in',
      password: 'Password@123',
      plan: 'professional',
      billingCycle: 'monthly',
    });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.data.requiresApproval).toBe(true);

    // Submit a "Request demo" via /auth/register-demo
    const demoRes = await req('POST', '/auth/register-demo', undefined, {
      fullName: 'Kavita Nair',
      email: 'kavita@solarisgrid.in',
      companyName: 'Solaris Grid Energy',
      password: 'Password@123',
      plan: 'growth',
      billingCycle: 'annual',
      teamSize: '25-100',
      focusArea: 'GST Quotes & Invoices',
    });
    expect(demoRes.status).toBe(201);
    expect(demoRes.body.data.requiresApproval).toBe(true);

    // Both requests must appear immediately in GET /admin/registrations with plan & billing metadata
    const listRes = await req('GET', '/admin/registrations', platToken);
    expect(listRes.status).toBe(200);
    const rows: any[] = listRes.body.data;
    const signupRow = rows.find((r) => r.email === 'nikhil@vertexcomponents.in');
    const demoRow = rows.find((r) => r.email === 'kavita@solarisgrid.in');
    expect(signupRow).toBeTruthy();
    expect(signupRow.status).toBe('pending');
    expect(signupRow.requested_plan).toBe('professional');
    expect(signupRow.billing_cycle).toBe('monthly');
    expect(demoRow).toBeTruthy();
    expect(demoRow.status).toBe('pending');
    expect(demoRow.requested_plan).toBe('growth');
    expect(demoRow.billing_cycle).toBe('annual');
    expect(listRes.body.meta.pendingCount).toBeGreaterThanOrEqual(2);

    // Even when Platform Admin switches to a SaaS tenant workspace, /auth/me and /dashboard/notifications still surface the pending requests
    const saasTenant = (platLogin.tenants ?? []).find((t: any) => t.mode === 'saas');
    expect(saasTenant?.id).toBeTruthy();
    const switchRes = await req('POST', '/auth/switch-tenant', platToken, { tenantId: saasTenant.id });
    expect(switchRes.status).toBe(200);
    const switchedToken = switchRes.body.data.token;

    const meRes = await req('GET', '/auth/me', switchedToken);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.pending_registrations).toBeGreaterThanOrEqual(2);
    expect(meRes.body.data.unread_notifications).toBeGreaterThanOrEqual(2);

    const notifRes = await req('GET', '/dashboard/notifications', switchedToken);
    expect(notifRes.status).toBe(200);
    const regNotifs = (notifRes.body.data as any[]).filter((n) => n.link === '/admin/registrations');
    expect(regNotifs.some((n) => String(n.body).includes('Nikhil Verma'))).toBe(true);
    expect(regNotifs.some((n) => String(n.body).includes('Kavita Nair'))).toBe(true);
  });
});
