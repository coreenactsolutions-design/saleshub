process.env.DATABASE_URL = '';
process.env.PGPASSWORD = '';
process.env.SUPABASE_DB_PASSWORD = '';
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, pool } from '../src/db';

interface ApiResult<T = any> {
  status: number;
  body: T;
}

let server: http.Server;
let baseUrl = '';
let adminToken = '';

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
  const step2 = await req('POST', '/auth/login/mfa', undefined, {
    challengeToken: step1.body.data.challenge_token,
    code: step1.body.data.demo_mfa_code,
  });
  expect(step2.status).toBe(200);
  return step2.body.data.token as string;
}

describe('Section-based Proposals, Scope of Work & Content Masters', () => {
  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
    adminToken = await login('shalv@coreenact.com');
  }, 30000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });

  it('auto-seeds all 9 Content Masters and supports full CRUD', async () => {
    const presets = await req('GET', '/quotation-presets', adminToken);
    expect(presets.status).toBe(200);
    expect(presets.body.data.sections.length).toBeGreaterThanOrEqual(17);
    expect(presets.body.data.masterTypes.length).toBe(9);

    const listRes = await req('GET', '/quotation-masters', adminToken);
    expect(listRes.status).toBe(200);
    const masters = listRes.body.data as any[];
    const types = new Set(masters.map((m) => m.master_type));
    expect(types.has('scope_of_work')).toBe(true);
    expect(types.has('deliverables')).toBe(true);
    expect(types.has('implementation_methodology')).toBe(true);
    expect(types.has('assumptions')).toBe(true);
    expect(types.has('exclusions')).toBe(true);
    expect(types.has('payment_terms')).toBe(true);
    expect(types.has('support_sla')).toBe(true);
    expect(types.has('terms_conditions')).toBe(true);
    expect(types.has('customer_responsibilities')).toBe(true);

    const created = await req('POST', '/quotation-masters', adminToken, {
      master_type: 'exclusions',
      title: 'Custom SaaS Exclusions',
      category: 'erp_implementation',
      summary: 'Excludes bespoke hardware & legacy cleansing',
      content: '• Client hardware procurement\n• Custom legacy EDI connectors',
      is_default: false,
    });
    expect(created.status).toBe(201);
    const masterId = created.body.data.id;

    const updated = await req('PATCH', `/quotation-masters/${masterId}`, adminToken, {
      title: 'Updated SaaS Exclusions',
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.title).toBe('Updated SaaS Exclusions');

    const del = await req('DELETE', `/quotation-masters/${masterId}`, adminToken);
    expect(del.status).toBe(204);
  });

  it('supports technical-first proposals, section customization, detailed SOW editing, and attaching commercial quotations', async () => {
    // 1. Create Technical Proposal with ERP preset
    const tpRes = await req('POST', '/quotations', adminToken, {
      title: 'Acme Manufacturing ERP Technical Proposal',
      document_type: 'technical_proposal',
      proposal_category: 'erp_implementation',
      place_of_supply: '29',
      advance_pct: 40,
    });
    expect(tpRes.status).toBe(201);
    const tpId = tpRes.body.data.id as string;
    expect(tpRes.body.data.document_type).toBe('technical_proposal');
    expect(Array.isArray(tpRes.body.data.sections_config)).toBe(true);
    expect(tpRes.body.data.sections_config.length).toBeGreaterThanOrEqual(17);
    expect(Array.isArray(tpRes.body.data.scope_items)).toBe(true);
    expect(tpRes.body.data.scope_items.length).toBe(6);

    // 2. Customize sections & update detailed Scope of Work activity fields in Draft status
    const updatedSections = tpRes.body.data.sections_config.map((s: any) =>
      s.key === 'customer_requirements'
        ? { ...s, content: 'Multi-plant inventory, GST invoicing, and automated approvals.' }
        : s,
    );
    const updatedScope = tpRes.body.data.scope_items.map((row: any, idx: number) =>
      idx === 0
        ? {
            ...row,
            sub_description: 'Covers 3 manufacturing units and 2 warehouses',
            dependencies: 'Plant managers available in Week 1',
            remarks: 'Includes executive blueprint workshop',
          }
        : row,
    );

    const patchRes = await req('PATCH', `/quotations/${tpId}`, adminToken, {
      sections_config: updatedSections,
      scope_items: updatedScope,
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.scope_items[0].sub_description).toBe('Covers 3 manufacturing units and 2 warehouses');

    // 3. Create a linked Commercial Quotation referencing the Technical Proposal
    const linkedRes = await req('POST', `/quotations/${tpId}/attach-commercial`, adminToken, {
      mode: 'create_linked',
      title: 'Acme ERP — Commercial License & Implementation Quote',
      advance_pct: 40,
      items: [
        { description: 'ERP Annual Enterprise Subscription', hsn_sac: '998314', quantity: 1, unit_price: 240000, discount_pct: 0, gst_rate: 18 },
        { description: '6-Phase Implementation Services', hsn_sac: '998313', quantity: 1, unit_price: 160000, discount_pct: 10, gst_rate: 18 },
      ],
    });
    expect(linkedRes.status).toBe(200);
    const linkedQuote = linkedRes.body.data.quotation;
    expect(linkedQuote.document_type).toBe('commercial_quotation');
    expect(linkedQuote.linked_proposal_id).toBe(tpId);
    expect(Number(linkedQuote.taxable_value)).toBe(384000);
    expect(Number(linkedQuote.total)).toBe(453120);

    // Verify Technical Proposal detail includes linkedCommercialQuotations
    const tpDetail = await req('GET', `/quotations/${tpId}`, adminToken);
    expect(tpDetail.status).toBe(200);
    expect(tpDetail.body.data.linkedCommercialQuotations.length).toBe(1);
    expect(tpDetail.body.data.linkedCommercialQuotations[0].id).toBe(linkedQuote.id);

    // 4. Create Lead -> Opportunity -> standalone Technical Proposal, submit it (auto-creates Customer Account), and verify direct order/invoice guards
    const leadRes = await req('POST', '/leads', adminToken, {
      subject: 'Acme Manufacturing ERP Rollout',
      contact_name: 'Vikram Rao',
      company_name: 'Acme Manufacturing Pvt Ltd',
      email: 'vikram@acmemfg.in',
      phone: '+91 98111 22334',
      requirement: 'Need multi-plant ERP implementation with GST billing and inventory control.',
      estimated_value: 450000,
      product_interest: ['ERP Suite'],
    });
    expect(leadRes.status).toBe(201);
    const convRes = await req('POST', `/leads/${leadRes.body.data.id}/convert`, adminToken, {});
    expect(convRes.status).toBe(201);
    const oppId = convRes.body.data.opportunity.id as string;

    const tp2Res = await req('POST', '/quotations', adminToken, {
      title: 'Acme Standalone Technical Proposal',
      opportunity_id: oppId,
      document_type: 'technical_proposal',
      proposal_category: 'erp_implementation',
    });
    expect(tp2Res.status).toBe(201);
    const tp2Id = tp2Res.body.data.id as string;
    const reqSec = (tp2Res.body.data.sections_config as any[]).find((s: any) => s.key === 'customer_requirements');
    expect(reqSec?.content).toContain('multi-plant ERP implementation');

    // Create peer approver role & user so we can test submit -> peer approve -> guards -> request-action
    const roleRes = await req('POST', '/admin/roles', adminToken, {
      code: 'proposal_director',
      name: 'Proposal Director',
      permissions: [
        'dashboard:read', 'accounts:read', 'quotations:read', 'quotations:write', 'quotations:approve',
        'orders:read', 'orders:write', 'invoices:read', 'invoices:write', 'projects:read', 'projects:write',
        'approvals:read', 'approvals:approve', 'portal:read',
      ],
    });
    expect(roleRes.status).toBe(201);
    const peerUserRes = await req('POST', '/admin/users', adminToken, {
      email: 'director.proposal@coreenact.com',
      fullName: 'Director Approver',
      roleId: roleRes.body.data.id,
      password: 'Flo360@123',
    });
    expect(peerUserRes.status).toBe(201);
    const peerToken = await login('director.proposal@coreenact.com');

    const tpSend = await req('POST', `/quotations/${tp2Id}/send`, adminToken, {});
    expect(tpSend.status).toBe(200);
    expect(tpSend.body.data.customerCreated).toBe(true);
    const accId = tpSend.body.data.account.id as string;

    const tpApprove = await req('POST', `/quotations/${tp2Id}/approve`, peerToken, { comments: 'Technical scope approved' });
    expect(tpApprove.status).toBe(200);

    const blockedOrder = await req('POST', `/quotations/${tp2Id}/convert-to-order`, peerToken, {});
    expect(blockedOrder.status).toBe(409);

    const blockedInvoice = await req('POST', `/invoices/from-quotation/${tp2Id}`, peerToken, {});
    expect(blockedInvoice.status).toBe(409);

    // 5. Merge original Technical Proposal into Combined Proposal & Quotation, approve, convert to order, and launch SOW project
    const mergeRes = await req('POST', `/quotations/${tpId}/attach-commercial`, adminToken, {
      mode: 'merge',
      items: [
        { description: 'Turnkey ERP Bundle', hsn_sac: '998314', quantity: 1, unit_price: 350000, discount_pct: 0, gst_rate: 18 },
      ],
    });
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.data.quotation.document_type).toBe('combined');
    expect(Number(mergeRes.body.data.quotation.total)).toBe(413000);

    await req('PATCH', `/quotations/${tpId}`, adminToken, { account_id: accId });
    const combSend = await req('POST', `/quotations/${tpId}/send`, adminToken, {});
    expect(combSend.status).toBe(200);
    const combApprove = await req('POST', `/quotations/${tpId}/approve`, peerToken, { comments: 'Combined proposal approved' });
    expect(combApprove.status).toBe(200);

    // Request an edit to scope_items on the approved combined quotation and approve via peer
    const nextScope = [...updatedScope, {
      id: 'sow-custom-7',
      phase: '7. Hypercare',
      activity: 'Post go-live hypercare',
      description: 'Dedicated L2 transition support',
      sub_description: 'Daily check-ins for 30 days',
      responsible_party: 'Vendor Support Desk',
      duration: '4 Weeks',
      deliverable: 'Hypercare closure report',
      dependencies: 'Go-live sign-off',
      remarks: 'Included in turnkey bundle',
      sort_order: 6,
    }];
    const reqEdit = await req('POST', `/quotations/${tpId}/request-action`, adminToken, {
      actionType: 'edit',
      reason: 'Add Phase 7 Hypercare to Scope of Work',
      payload: { scope_items: nextScope },
    });
    expect(reqEdit.status).toBe(201);
    const decideEdit = await req('POST', `/approvals/${reqEdit.body.data.id}/decide`, peerToken, {
      decision: 'approved',
      comments: 'SOW amendment approved',
    });
    expect(decideEdit.status).toBe(200);
    expect(decideEdit.body.execution.scope_items.length).toBe(7);

    // Convert Combined Proposal -> Sales Order -> Delivery Project (verify SOW milestones & tasks imported)
    const soRes = await req('POST', `/quotations/${tpId}/convert-to-order`, peerToken, {});
    expect(soRes.status).toBe(201);
    const soId = soRes.body.data.id as string;

    const projRes = await req('POST', `/sales-orders/${soId}/create-project`, peerToken, {
      name: 'Acme ERP Delivery Project',
    });
    expect(projRes.status).toBe(201);
    expect(projRes.body.data.milestones_imported).toBe(7);

    const projDetail = await req('GET', `/projects/${projRes.body.data.id}`, peerToken);
    expect(projDetail.status).toBe(200);
    expect(projDetail.body.data.milestones.length).toBe(7);
    expect(projDetail.body.data.tasks.length).toBe(7);
    expect(projDetail.body.data.milestones[6].phase).toBe('support');

    // 6. Customer Portal includes approved/accepted proposals & quotations
    const portalRes = await req('GET', `/portal/${accId}`, adminToken);
    expect(portalRes.status).toBe(200);
    expect(Array.isArray(portalRes.body.data.quotations)).toBe(true);
    expect(portalRes.body.data.quotations.some((q: any) => q.id === tpId && q.document_type === 'combined')).toBe(true);
    expect(portalRes.body.data.quotations.some((q: any) => q.id === tp2Id && q.document_type === 'technical_proposal')).toBe(true);
  });
});
