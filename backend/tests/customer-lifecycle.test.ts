// Force isolated embedded PGlite database so external databases are never touched.
process.env.DATABASE_URL = '';
process.env.PGPASSWORD = '';
process.env.SUPABASE_DB_PASSWORD = '';
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, pool, query } from '../src/db';
import { resolveCustomerNameFromDeal } from '../src/core/customerLifecycle';

let server: http.Server;
let baseUrl = '';

async function req(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${baseUrl}/api/v1${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, body: json };
}

async function loginWithOtp(email: string, password = 'Flo360@123'): Promise<string> {
  const step1 = await req('POST', '/auth/login', undefined, { email, password });
  expect(step1.status).toBe(200);
  expect(step1.body.data.mfa_required).toBe(true);
  expect(step1.body.data.token).toBeUndefined();
  const step2 = await req('POST', '/auth/login/mfa', undefined, {
    challengeToken: step1.body.data.challenge_token,
    code: step1.body.data.demo_mfa_code,
  });
  expect(step2.status).toBe(200);
  return step2.body.data.token as string;
}

describe('Customer creation lifecycle (only on quotation submission or deal won)', () => {
  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  }, 60000);

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end();
  });

  it('resolves customer name in priority order from deal context', () => {
    expect(
      resolveCustomerNameFromDeal({
        lead: { company_name: 'Acme Industrial Ltd', contact_name: 'Asha Rao' },
        opportunity: { name: 'Acme - ERP' },
        quotation: { title: 'ERP Proposal' },
      }),
    ).toBe('Acme Industrial Ltd');

    expect(
      resolveCustomerNameFromDeal({
        opportunity: { name: 'Vertex Logistics Rollout' },
        contact: { first_name: 'Kiran', last_name: 'Mehta' },
      }),
    ).toBe('Vertex Logistics Rollout');

    expect(
      resolveCustomerNameFromDeal({
        contact: { first_name: 'Kiran', last_name: 'Mehta' },
        quotation: { title: 'Fallback Quote' },
      }),
    ).toBe('Kiran Mehta');

    expect(
      resolveCustomerNameFromDeal({
        quotation: { title: 'Standalone Advisory Proposal' },
      }),
    ).toBe('Standalone Advisory Proposal');
  });

  it('blocks premature customer creation and auto-creates on quotation submission without duplicating on deal win', async () => {
    const token = await loginWithOtp('owner@nimbusretail.in');

    const uniqueCompany = `QuoteTrigger Corp ${Date.now()}`;

    // 1. Direct manual account creation without qualifying trigger is blocked
    const directCreate = await req('POST', '/accounts', token, {
      legal_name: uniqueCompany,
    });
    expect(directCreate.status).toBe(400);

    // 2. Create and convert a lead — should create contact + opportunity, NOT a customer account
    const leadRes = await req('POST', '/leads', token, {
      subject: `${uniqueCompany} Cloud Deployment`,
      contact_name: 'Priya Menon',
      company_name: uniqueCompany,
      email: 'priya@quotetrigger.example',
      phone: '+91 9876543210',
      estimated_value: 420000,
      product_interest: ['FLO360 Core'],
    });
    expect(leadRes.status).toBe(201);
    const leadId = leadRes.body.data.id as string;

    const convRes = await req('POST', `/leads/${leadId}/convert`, token, {});
    expect(convRes.status).toBe(201);
    expect(convRes.body.data.accountId).toBeNull();
    expect(convRes.body.data.contactId).toBeTruthy();
    const oppId = convRes.body.data.opportunity.id as string;
    const contactId = convRes.body.data.contactId as string;

    // Verify no account exists yet for this company
    const preAccounts = await query(
      'SELECT id FROM accounts WHERE legal_name = $1',
      [uniqueCompany],
    );
    expect(preAccounts.length).toBe(0);

    // Direct POST /accounts referencing an open (non-won) opportunity is blocked
    const openOppAcc = await req('POST', '/accounts', token, {
      legal_name: uniqueCompany,
      source_opportunity_id: oppId,
    });
    expect(openOppAcc.status).toBe(400);

    // 3. Create a draft quotation for the opportunity — still no customer created
    const quoteRes = await req('POST', '/quotations', token, {
      title: `${uniqueCompany} Proposal`,
      opportunity_id: oppId,
      items: [{ description: 'FLO360 Annual License', quantity: 1, unit_price: 420000, gst_rate: 18 }],
    });
    expect(quoteRes.status).toBe(201);
    expect(quoteRes.body.data.account_id).toBeNull();
    const quoteId = quoteRes.body.data.id as string;

    // Direct POST /accounts referencing a draft quotation is blocked
    const draftQuoteAcc = await req('POST', '/accounts', token, {
      legal_name: uniqueCompany,
      source_quotation_id: quoteId,
    });
    expect(draftQuoteAcc.status).toBe(400);

    // 4. Submit the quotation — customer account is automatically created and linked everywhere
    const sendRes = await req('POST', `/quotations/${quoteId}/send`, token, {});
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.customerCreated).toBe(true);
    const createdAccId = sendRes.body.data.account.id as string;
    expect(sendRes.body.data.account.legal_name).toBe(uniqueCompany);
    expect(sendRes.body.data.account.status).toBe('active');

    const quoteAfter = await req('GET', `/quotations/${quoteId}`, token);
    expect(quoteAfter.body.data.account_id).toBe(createdAccId);

    const oppAfter = await req('GET', `/opportunities/${oppId}`, token);
    expect(oppAfter.body.data.account_id).toBe(createdAccId);

    const contactAfter = await req('GET', `/contacts/${contactId}`, token);
    expect(contactAfter.body.data.account_id).toBe(createdAccId);

    // 5. Winning the opportunity afterward should reuse the same customer without duplicating
    const winRes = await req('PATCH', `/opportunities/${oppId}/stage`, token, {
      stage: 'won',
      closureDocType: 'purchase_order',
      poReference: 'PO-CL-2026-101',
    });
    expect(winRes.status).toBe(200);
    expect(winRes.body.data.account_id).toBe(createdAccId);
    expect(winRes.body.data.customer_created).toBe(false);

    const accountsAfterWin = await query(
      'SELECT id FROM accounts WHERE legal_name = $1',
      [uniqueCompany],
    );
    expect(accountsAfterWin.length).toBe(1);
  });

  it('auto-creates a customer account when a deal is marked Won without a prior quotation', async () => {
    const token = await loginWithOtp('owner@nimbusretail.in');

    const uniqueCompany = `WonDealTrigger Pvt Ltd ${Date.now()}`;

    const leadRes = await req('POST', '/leads', token, {
      subject: `${uniqueCompany} Direct Deal`,
      contact_name: 'Rohan Kulkarni',
      company_name: uniqueCompany,
      email: 'rohan@wondeal.example',
      estimated_value: 185000,
      product_interest: ['FLO360 Support'],
    });
    expect(leadRes.status).toBe(201);

    const convRes = await req('POST', `/leads/${leadRes.body.data.id}/convert`, token, {});
    expect(convRes.status).toBe(201);
    expect(convRes.body.data.accountId).toBeNull();
    const oppId = convRes.body.data.opportunity.id as string;
    const contactId = convRes.body.data.contactId as string;

    // Mark opportunity Won (requires PO or signed agreement) -> customer must be automatically created and linked
    const winRes = await req('PATCH', `/opportunities/${oppId}/stage`, token, {
      stage: 'won',
      closureDocType: 'signed_agreement',
      signedAgreementRef: 'MSA-2026-AUTO-01',
    });
    expect(winRes.status).toBe(200);
    expect(winRes.body.data.customer_created).toBe(true);
    expect(winRes.body.data.created_account.legal_name).toBe(uniqueCompany);
    expect(winRes.body.data.created_account.status).toBe('active');
    const createdAccId = winRes.body.data.account_id as string;
    expect(createdAccId).toBe(winRes.body.data.created_account.id);

    const contactAfter = await req('GET', `/contacts/${contactId}`, token);
    expect(contactAfter.body.data.account_id).toBe(createdAccId);
  });

  it('converts leads into any chosen pipeline stage and supports bulk lead/opportunity stage updates', async () => {
    const token = await loginWithOtp('owner@nimbusretail.in');
    const stamp = Date.now();

    // 1. Single lead without pre-captured product_interest can convert directly to Proposal stage
    const l1 = await req('POST', '/leads', token, {
      subject: `Quick Proposal Lead ${stamp}`,
      contact_name: 'Nikhil Verma',
      company_name: `QuickStage Systems ${stamp}`,
      estimated_value: 310000,
    });
    expect(l1.status).toBe(201);

    const convProposal = await req('POST', `/leads/${l1.body.data.id}/convert`, token, {
      stage: 'proposal',
      proposalDocRef: `PROP-${stamp}`,
      productInterest: ['Flo360 CRM'],
      opportunityName: `QuickStage Proposal ${stamp}`,
    });
    expect(convProposal.status).toBe(201);
    expect(convProposal.body.data.opportunity.stage).toBe('proposal');
    expect(convProposal.body.data.opportunity.probability).toBe(60);
    expect(convProposal.body.data.accountId).toBeNull();

    // 2. Single lead converted straight to Won automatically creates Customer Account
    const wonCompany = `DirectWon Corp ${stamp}`;
    const l2 = await req('POST', '/leads', token, {
      subject: `Direct Won Lead ${stamp}`,
      contact_name: 'Aarti Iyer',
      company_name: wonCompany,
      estimated_value: 520000,
    });
    expect(l2.status).toBe(201);

    const convWon = await req('POST', `/leads/${l2.body.data.id}/convert`, token, {
      stage: 'won',
      closureDocType: 'purchase_order',
      poReference: `PO-DIRECT-${stamp}`,
    });
    expect(convWon.status).toBe(201);
    expect(convWon.body.data.opportunity.stage).toBe('won');
    expect(convWon.body.data.opportunity.probability).toBe(100);
    expect(convWon.body.data.customerCreated).toBe(true);
    expect(convWon.body.data.accountId).toBeTruthy();

    // 3. Bulk lead status update + bulk convert to Negotiation stage
    const l3 = await req('POST', '/leads', token, {
      subject: `Batch Lead A ${stamp}`,
      contact_name: 'Dev Patel',
      company_name: `Batch Alpha ${stamp}`,
      estimated_value: 150000,
    });
    const l4 = await req('POST', '/leads', token, {
      subject: `Batch Lead B ${stamp}`,
      contact_name: 'Meera Joshi',
      company_name: `Batch Beta ${stamp}`,
      estimated_value: 220000,
    });
    expect(l3.status).toBe(201);
    expect(l4.status).toBe(201);

    const bulkStatusRes = await req('PATCH', '/leads/bulk-status', token, {
      leadIds: [l3.body.data.id, l4.body.data.id, l1.body.data.id],
      status: 'qualified',
    });
    expect(bulkStatusRes.status).toBe(200);
    expect(bulkStatusRes.body.data.updated).toBe(2);
    expect(bulkStatusRes.body.data.skipped).toBe(1); // l1 is already converted

    const bulkConvRes = await req('POST', '/leads/bulk-convert', token, {
      leadIds: [l3.body.data.id, l4.body.data.id],
      stage: 'negotiation',
      productInterest: 'Flo360 Enterprise',
    });
    expect(bulkConvRes.status).toBe(201);
    expect(bulkConvRes.body.data.converted).toBe(2);
    expect(bulkConvRes.body.data.opportunities).toHaveLength(2);
    expect(bulkConvRes.body.data.opportunities[0].stage).toBe('negotiation');
    expect(bulkConvRes.body.data.opportunities[0].probability).toBe(75);

    const oppIds = bulkConvRes.body.data.opportunities.map((o: any) => o.id as string);

    // 4. Bulk opportunity stage update (discovery -> won, while skipping already-won deal)
    const bulkOppDiscovery = await req('PATCH', '/opportunities/bulk-stage', token, {
      opportunityIds: [...oppIds, convWon.body.data.opportunity.id],
      stage: 'discovery',
    });
    expect(bulkOppDiscovery.status).toBe(200);
    expect(bulkOppDiscovery.body.data.updated).toBe(2);
    expect(bulkOppDiscovery.body.data.skipped).toBe(1); // convWon is closed & locked

    const bulkOppWin = await req('PATCH', '/opportunities/bulk-stage', token, {
      opportunityIds: oppIds,
      stage: 'won',
      closureDocType: 'purchase_order',
      poReference: `PO-BULK-${stamp}`,
    });
    expect(bulkOppWin.status).toBe(200);
    expect(bulkOppWin.body.data.updated).toBe(2);
    expect(bulkOppWin.body.data.customersCreated).toBe(2);
  });

  it('enforces ERP 10-stage controlled gates, preserves stage when On Hold, and persists ERP fields', async () => {
    const token = await loginWithOtp('owner@nimbusretail.in');
    const stamp = Date.now();

    const oppRes = await req('POST', '/opportunities', token, {
      name: `Epicor Rollout ${stamp}`,
      erp_product: 'Epicor',
      opportunity_type: 'new_implementation',
      industry: 'Manufacturing',
      existing_erp: 'Tally Prime',
      decision_maker: 'Vikram Patel (CFO)',
      competitors: 'SAP Business One',
      license_value: 800000,
      implementation_value: 450000,
      stage: 'requirement_analysis',
      next_follow_up: '2026-12-30',
    });
    expect(oppRes.status).toBe(201);
    const opp = oppRes.body.data;
    expect(opp.stage).toBe('requirement_analysis');
    expect(opp.probability).toBe(25);
    expect(Number(opp.amount)).toBe(1250000);
    expect(opp.opportunity_status).toBe('open');
    expect(opp.erp_product).toBe('Epicor');

    // Moving to On Hold + updating Activity Status preserves current pipeline stage
    const holdRes = await req('PATCH', `/opportunities/${opp.id}/status`, token, {
      opportunityStatus: 'on_hold',
      activityStatus: 'demo_scheduled',
      holdReason: 'Customer board deferred rollout by 30 days',
    });
    expect(holdRes.status).toBe(200);
    expect(holdRes.body.data.opportunity_status).toBe('on_hold');
    expect(holdRes.body.data.activity_status).toBe('demo_scheduled');
    expect(holdRes.body.data.stage).toBe('requirement_analysis');

    // Moving to Proposal WITHOUT proposal doc or quotation must fail 400
    const blockedProp = await req('PATCH', `/opportunities/${opp.id}/stage`, token, {
      stage: 'proposal',
    });
    expect(blockedProp.status).toBe(400);

    // Moving to Proposal WITH proposalDocRef succeeds and resumes open status
    const okProp = await req('PATCH', `/opportunities/${opp.id}/stage`, token, {
      stage: 'proposal',
      proposalDocRef: `PROP-ERP-${stamp}`,
    });
    expect(okProp.status).toBe(200);
    expect(okProp.body.data.stage).toBe('proposal');
    expect(okProp.body.data.probability).toBe(60);
    expect(okProp.body.data.opportunity_status).toBe('open');

    // Advance to 9. Final Approval (90%)
    const finalRes = await req('PATCH', `/opportunities/${opp.id}/stage`, token, {
      stage: 'final_approval',
    });
    expect(finalRes.status).toBe(200);
    expect(finalRes.body.data.probability).toBe(90);

    // Closing Won WITHOUT PO / Signed Agreement fails 400
    const blockedWon = await req('PATCH', `/opportunities/${opp.id}/stage`, token, {
      stage: 'won',
    });
    expect(blockedWon.status).toBe(400);

    // Closing Won WITH Signed Agreement succeeds
    const okWon = await req('PATCH', `/opportunities/${opp.id}/stage`, token, {
      stage: 'won',
      closureDocType: 'signed_agreement',
      signedAgreementRef: `MSA-ERP-${stamp}`,
    });
    expect(okWon.status).toBe(200);
    expect(okWon.body.data.stage).toBe('won');
    expect(okWon.body.data.probability).toBe(100);
    expect(okWon.body.data.opportunity_status).toBe('closed_won');
  });
});
