// Force isolated embedded PGlite database for partner implementation & milestone split tests.
process.env.DATABASE_URL = '';
process.env.PGPASSWORD = '';
process.env.SUPABASE_DB_PASSWORD = '';
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, one, pool, query } from '../src/db';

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

async function login(email: string, password = 'Flo360@123'): Promise<string> {
  const step1 = await req('POST', '/auth/login', undefined, { email, password });
  expect(step1.status).toBe(200);
  if (step1.body.data?.token) return step1.body.data.token as string;
  const step2 = await req('POST', '/auth/login/mfa', undefined, {
    challengeToken: step1.body.data.challenge_token,
    code: step1.body.data.demo_mfa_code,
  });
  expect(step2.status).toBe(200);
  return step2.body.data.token as string;
}

describe('Partner implementation sharing & post-win milestone division', () => {
  let token = '';
  let partnerId = '';
  let otherTenantPartnerId = '';
  let leadId = '';
  let opportunityId = '';
  let salesOrderId = '';
  let projectId = '';
  let milestoneIds: string[] = [];

  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    token = await login('shalv@coreenact.com');

    // Create an implementation partner in the active enterprise tenant
    const p1 = await req('POST', '/partners', token, {
      name: 'Apex SI Implementations',
      type: 'si',
      tier: 'gold',
      contact_name: 'Rohan Deshmukh',
      email: 'rohan@apexsi.in',
      region: 'West India',
      commission_pct: 35,
      status: 'active',
    });
    expect(p1.status).toBe(201);
    partnerId = p1.body.data.id;

    // Fetch a partner belonging to another tenant (Nimbus Retail) to test strict tenant isolation
    const nimTenant = await one<{ id: string }>("SELECT id FROM tenants WHERE code = 'NIM' LIMIT 1");
    expect(nimTenant?.id).toBeTruthy();
    const otherPartnerRows = await query<{ id: string }>(
      `INSERT INTO partners (tenant_id, code, name, type, tier, commission_pct, status)
       VALUES ($1, 'PTN-OTHER-01', 'Nimbus External SI', 'si', 'silver', 25, 'active')
       RETURNING id`,
      [nimTenant!.id],
    );
    otherTenantPartnerId = otherPartnerRows[0].id;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end();
  });

  it('shares a lead with an implementation partner on a percentage basis and blocks cross-tenant or out-of-range splits', async () => {
    const createdLead = await req('POST', '/leads', token, {
      subject: 'ERP Rollout - Sahyadri Foods',
      contact_name: 'Meera Kulkarni',
      company_name: 'Sahyadri Foods Pvt Ltd',
      email: 'meera@sahyadrifoods.in',
      estimated_value: 1000000,
      source: 'referral',
    });
    expect(createdLead.status).toBe(201);
    leadId = createdLead.body.data.id;

    // Cross-tenant partner must be rejected
    const crossTenant = await req('POST', `/leads/${leadId}/share-partner`, token, {
      partner_id: otherTenantPartnerId,
      partner_share_pct: 40,
    });
    expect(crossTenant.status).toBe(400);

    // Out-of-bounds percentage must be rejected
    const badPct = await req('POST', `/leads/${leadId}/share-partner`, token, {
      partner_id: partnerId,
      partner_share_pct: 120,
    });
    expect(badPct.status).toBe(400);

    // Valid percentage share succeeds
    const shared = await req('POST', `/leads/${leadId}/share-partner`, token, {
      partner_id: partnerId,
      partner_share_pct: 40,
      partner_share_notes: 'Core ERP implementation & UAT training',
    });
    expect(shared.status).toBe(200);
    expect(shared.body.data.partner_id).toBe(partnerId);
    expect(Number(shared.body.data.partner_share_pct)).toBe(40);
    expect(shared.body.data.partner_name).toBe('Apex SI Implementations');
  });

  it('carries partner & percentage split from Lead -> Opportunity -> Won Order -> Delivery Project with exact milestone division', async () => {
    // 1. Convert lead to opportunity
    const converted = await req('POST', `/leads/${leadId}/convert`, token, {
      stage: 'negotiation',
      amount: 1200000,
    });
    expect(converted.status).toBe(201);
    opportunityId = converted.body.data.opportunity.id;
    expect(converted.body.data.opportunity.partner_id).toBe(partnerId);
    expect(Number(converted.body.data.opportunity.partner_share_pct)).toBe(40);

    // 2. Win the opportunity with PO closure document
    const won = await req('PATCH', `/opportunities/${opportunityId}/stage`, token, {
      stage: 'won',
      closureDocType: 'purchase_order',
      poReference: 'PO-SAHYADRI-2026-01',
    });
    expect(won.status).toBe(200);

    // 3. Create Sales Order from won opportunity -> inherits partner, split %, and milestone billing plan
    const so = await req('POST', `/opportunities/${opportunityId}/create-order`, token, {});
    expect(so.status).toBe(201);
    salesOrderId = so.body.data.id;
    expect(so.body.data.partner_id).toBe(partnerId);
    expect(Number(so.body.data.partner_share_pct)).toBe(40);
    expect(so.body.data.billing_plan).toBe('milestone');

    // 4. Launch delivery project with a custom final value (₹10,00,000) divided into 3 milestones (33.33 / 33.33 / 33.34 = 100%)
    const proj = await req('POST', `/sales-orders/${salesOrderId}/create-project`, token, {
      name: 'Sahyadri ERP Implementation',
      final_value: 1000000,
      partner_id: partnerId,
      partner_share_pct: 40,
      milestones: [
        { name: 'Kick-off & Blueprint', phase: 'advance', invoice_pct: 33.33 },
        { name: 'Build & Integration', phase: 'development', invoice_pct: 33.33 },
        { name: 'UAT & Go-live', phase: 'go_live', invoice_pct: 33.34 },
      ],
    });
    expect(proj.status).toBe(201);
    projectId = proj.body.data.id;
    expect(Number(proj.body.data.budget)).toBe(1000000);
    expect(proj.body.data.partner_id).toBe(partnerId);
    expect(Number(proj.body.data.partner_share_pct)).toBe(40);

    const ms: any[] = proj.body.data.milestones;
    expect(ms).toHaveLength(3);
    milestoneIds = ms.map((m) => m.id);

    // Sum of milestone amounts must equal exact final project value with zero rounding drift
    const totalAmt = Math.round(ms.reduce((s, m) => s + Number(m.amount), 0) * 100) / 100;
    const totalPartner = Math.round(ms.reduce((s, m) => s + Number(m.partner_share_amount), 0) * 100) / 100;
    const totalCompany = Math.round(ms.reduce((s, m) => s + Number(m.company_share_amount), 0) * 100) / 100;
    expect(totalAmt).toBe(1000000);
    expect(totalPartner).toBe(400000);
    expect(totalCompany).toBe(600000);
    expect(ms[0].partner_payout_status).toBe('pending');
  });

  it('tracks partner payout lifecycle (pending -> due -> approved -> paid) and protects paid milestones on split recalculation', async () => {
    const firstMs = milestoneIds[0];
    const secondMs = milestoneIds[1];

    // Marking milestone 1 done auto-promotes partner payout to 'due'
    const doneRes = await req('PATCH', `/projects/${projectId}/milestones/${firstMs}`, token, {
      status: 'done',
    });
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.data.partner_payout_status).toBe('due');

    // Mark milestone 1 paid with UTR reference
    const paidRes = await req('PATCH', `/projects/${projectId}/milestones/${firstMs}`, token, {
      partner_payout_status: 'paid',
      partner_payout_ref: 'UTR2026000123',
    });
    expect(paidRes.status).toBe(200);
    expect(paidRes.body.data.partner_payout_status).toBe('paid');
    expect(paidRes.body.data.partner_payout_ref).toBe('UTR2026000123');
    const paidPartnerAmt = Number(paidRes.body.data.partner_share_amount);

    // Attempting to delete a paid milestone must be refused
    const delPaid = await req('DELETE', `/projects/${projectId}/milestones/${firstMs}`, token);
    expect(delPaid.status).toBe(409);

    // Mark milestone 2 done (payout becomes due)
    const done2 = await req('PATCH', `/projects/${projectId}/milestones/${secondMs}`, token, {
      status: 'done',
    });
    expect(done2.status).toBe(200);
    expect(done2.body.data.partner_payout_status).toBe('due');

    // Update project partner split from 40% to 50% -> unpaid milestones recalculate, paid milestone stays intact
    const updatedSplit = await req('PATCH', `/projects/${projectId}/partner-split`, token, {
      partner_share_pct: 50,
    });
    expect(updatedSplit.status).toBe(200);

    const detail = await req('GET', `/projects/${projectId}`, token);
    expect(detail.status).toBe(200);
    const rows: any[] = detail.body.data.milestones;
    const ms1After = rows.find((m) => m.id === firstMs);
    const ms2After = rows.find((m) => m.id === secondMs);
    expect(Number(ms1After.partner_share_amount)).toBe(paidPartnerAmt); // untouched!
    expect(Number(ms2After.partner_share_pct)).toBe(50); // recalculated!
    expect(Number(ms2After.partner_share_amount)).toBe(Math.round((Number(ms2After.amount) * 0.5) * 100) / 100);

    // Partner implementation summary reflects accurate totals across leads, projects, paid & due
    const summary = await req('GET', `/partners/${partnerId}/implementation-summary`, token);
    expect(summary.status).toBe(200);
    expect(summary.body.data.totals.shared_leads).toBe(1);
    expect(summary.body.data.totals.active_projects).toBe(1);
    expect(summary.body.data.totals.partner_paid).toBe(paidPartnerAmt);
    expect(summary.body.data.totals.partner_due).toBe(Number(ms2After.partner_share_amount));
  });
});
