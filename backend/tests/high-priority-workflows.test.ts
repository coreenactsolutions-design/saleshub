// Force isolated embedded PGlite database for high-priority workflow tests.
process.env.DATABASE_URL = '';
process.env.PGPASSWORD = '';
process.env.SUPABASE_DB_PASSWORD = '';
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, pool, query } from '../src/db';
import { getIndianFiscalYearTag } from '../src/core/numbering';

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
  expect(step1.body.data.mfa_required).toBe(true);
  expect(step1.body.data.mfa_method).toBe('email');
  expect(step1.body.data.token).toBeUndefined();
  expect(step1.body.data.demo_mfa_code).toMatch(/^\d{6}$/);

  const step2 = await req('POST', '/auth/login/mfa', undefined, {
    challengeToken: step1.body.data.challenge_token,
    code: step1.body.data.demo_mfa_code,
  });
  expect(step2.status).toBe(200);
  expect(step2.body.data.token).toBeTruthy();
  return step2.body.data.token as string;
}

describe('High-priority workflow, GST compliance, and MFA upgrades', () => {
  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    const adminTok = await login('shalv@coreenact.com');

    // Verify no predefined non-admin roles or non-admin users are seeded on Coreenact
    const initialRoles = await req('GET', '/admin/roles', adminTok);
    expect(initialRoles.status).toBe(200);
    expect((initialRoles.body.data as any[]).map((r) => r.code)).toEqual(['platform_admin']);

    const initialUsers = await req('GET', '/admin/users', adminTok);
    expect(initialUsers.status).toBe(200);
    expect((initialUsers.body.data as any[]).map((u) => u.email)).toEqual(['shalv@coreenact.com']);

    // Admin creates custom roles & team members needed for multi-role workflow tests
    const repPerms = [
      'dashboard:read', 'leads:read', 'leads:write', 'leads:assign',
      'accounts:read', 'accounts:write', 'contacts:*',
      'opportunities:read', 'opportunities:write', 'tasks:read', 'tasks:write', 'tasks:assign',
      'activities:*', 'products:read', 'quotations:read', 'quotations:write',
      'orders:read', 'invoices:read', 'projects:read', 'tickets:read', 'tickets:write',
      'campaigns:read', 'reports:read', 'portal:read', 'ai:read', 'ai:use',
      'integrations:read', 'integrations:sync',
    ];
    const mgrPerms = [
      ...repPerms, 'leads:*', 'tasks:*', 'opportunities:reopen', 'opportunities:delete',
      'quotations:approve', 'quotations:reverse', 'quotations:delete',
      'orders:write', 'reports:export', 'approvals:*', 'partners:read', 'contracts:read',
      'workflows:read', 'workflows:write', 'ai:approve', 'integrations:write', 'integrations:approve',
    ];
    const dirPerms = [...mgrPerms, 'users:read', 'roles:read', 'partners:approve', 'audit:read'];
    const finPerms = [
      'dashboard:read', 'accounts:read', 'accounts:write', 'contacts:read', 'opportunities:read',
      'tasks:read', 'tasks:write', 'tasks:assign', 'tasks:view_team', 'activities:read', 'activities:write',
      'products:*', 'quotations:read', 'quotations:approve', 'orders:*', 'invoices:*', 'payments:*',
      'contracts:*', 'reports:*', 'approvals:*', 'projects:read', 'audit:read',
      'ai:read', 'ai:use', 'ai:approve', 'integrations:read', 'integrations:write', 'integrations:sync', 'integrations:approve',
    ];
    const supPerms = [
      'dashboard:read', 'accounts:read', 'contacts:read', 'tickets:*', 'contracts:read',
      'projects:read', 'tasks:read', 'tasks:write', 'tasks:assign', 'tasks:view_team',
      'activities:*', 'reports:read', 'portal:read', 'ai:read', 'ai:use', 'integrations:read', 'integrations:sync',
    ];

    const createRole = async (code: string, name: string, permissions: string[]) => {
      const r = await req('POST', '/admin/roles', adminTok, { code, name, permissions });
      expect(r.status).toBe(201);
      return r.body.data.id as string;
    };
    const [repRoleId, , dirRoleId, finRoleId, supRoleId] = await Promise.all([
      createRole('sales_rep', 'Sales Executive', repPerms),
      createRole('sales_manager', 'Sales Manager', mgrPerms),
      createRole('sales_director', 'Sales Director', dirPerms),
      createRole('finance_manager', 'Finance Controller', finPerms),
      createRole('support_agent', 'Support Lead', supPerms),
    ]);

    const createUser = async (email: string, fullName: string, roleId: string, title: string) => {
      const u = await req('POST', '/admin/users', adminTok, {
        email, fullName, roleId, title, password: 'Flo360@123',
      });
      expect(u.status).toBe(201);
    };
    await createUser('neha.kulkarni@coreenact.in', 'Neha Kulkarni', repRoleId, 'Account Executive');
    await createUser('priya.menon@coreenact.in', 'Priya Menon', dirRoleId, 'Sales Director');
    await createUser('kavita.iyer@coreenact.in', 'Kavita Iyer', finRoleId, 'Finance Controller');
    await createUser('ananya.das@coreenact.in', 'Ananya Das', supRoleId, 'Support Lead');

    // Verify admin role edit/delete protection, custom role edit/delete guard, and auto-generated password
    const tempRole = await req('POST', '/admin/roles', adminTok, {
      name: 'Temp QA Role',
      description: 'Initial desc',
      permissions: ['dashboard:read', 'leads:read'],
    });
    expect(tempRole.status).toBe(201);
    const tempRoleId = tempRole.body.data.id as string;

    const editTemp = await req('PATCH', `/admin/roles/${tempRoleId}`, adminTok, {
      name: 'QA Reviewer',
      permissions: ['dashboard:read', 'leads:read', 'tickets:read'],
    });
    expect(editTemp.status).toBe(200);
    expect(editTemp.body.data.name).toBe('QA Reviewer');

    const autoPwUser = await req('POST', '/admin/users', adminTok, {
      email: 'temp.qa@coreenact.in',
      fullName: 'Temp QA',
      roleId: tempRoleId,
    });
    expect(autoPwUser.status).toBe(201);
    expect(autoPwUser.body.data.initial_password).toBeTruthy();

    // Cannot delete a role while members are assigned
    const delInUse = await req('DELETE', `/admin/roles/${tempRoleId}`, adminTok);
    expect(delInUse.status).toBe(409);

    // Removing the user releases the role so it can be deleted
    const rmTempUser = await req('DELETE', `/admin/users/${autoPwUser.body.data.user_id}`, adminTok);
    expect(rmTempUser.status).toBe(204);
    const delAfter = await req('DELETE', `/admin/roles/${tempRoleId}`, adminTok);
    expect(delAfter.status).toBe(204);

    // Bootstrap admin role cannot be modified or deleted
    const adminRoleId = initialRoles.body.data[0].id as string;
    expect((await req('PATCH', `/admin/roles/${adminRoleId}`, adminTok, { name: 'Hacked' })).status).toBe(409);
    expect((await req('DELETE', `/admin/roles/${adminRoleId}`, adminTok)).status).toBe(409);

    // Coreenact boots as a clean workspace; bootstrap a customer account via the real quotation-send flow
    const existingCor = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'COR' LIMIT 1",
    );
    if (!existingCor.length) {
      const bootQ = await req('POST', '/quotations', adminTok, {
        title: 'Bootstrap Workspace Account',
        items: [{ description: 'Initial Suite', quantity: 1, unit_price: 10000, gst_rate: 18 }],
      });
      await req('POST', `/quotations/${bootQ.body.data.id}/send`, adminTok, {});
    }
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

  it('enforces multi-level quotation approval, self-approval block, OOO delegation, and SLA escalation', async () => {
    const adminToken = await login('shalv@coreenact.com');
    const repToken = await login('neha.kulkarni@coreenact.in');
    const dirToken = await login('priya.menon@coreenact.in');
    const finToken = await login('kavita.iyer@coreenact.in');

    // Update approval rules on tenant
    const policyPut = await req('PUT', '/quotations/approval-policy', adminToken, {
      level2MinDiscountPct: 12,
      level2MinTotal: 250000,
      reminderAfterHours: 1,
      escalateAfterHours: 2,
    });
    expect(policyPut.status).toBe(200);
    expect(policyPut.body.data.level2MinDiscountPct).toBe(12);

    // Create a Sales Manager who marks OOO and delegates to Finance Manager (who also holds approval rights via wildcard or test delegate)
    const corRoles = await req('GET', '/admin/roles', adminToken);
    const mgrRole = (corRoles.body.data as any[]).find((r) => r.code === 'sales_manager');
    expect(mgrRole).toBeTruthy();

    // Grant kavita.iyer delegate eligibility via custom role with quotations:approve if needed, or create a backup manager
    const backupUser = await req('POST', '/admin/users', adminToken, {
      email: 'backup.mgr@coreenact.in',
      fullName: 'Backup Sales Manager',
      roleId: mgrRole.id,
      password: 'Password@123',
    });
    expect(backupUser.status).toBe(201);
    const backupId = backupUser.body.data.user_id as string;
    const backupToken = await login('backup.mgr@coreenact.in', 'Password@123');

    const primaryMgr = await req('POST', '/admin/users', adminToken, {
      email: 'primary.mgr@coreenact.in',
      fullName: 'Primary Sales Manager',
      roleId: mgrRole.id,
      password: 'Password@123',
    });
    expect(primaryMgr.status).toBe(201);
    const primaryMgrId = primaryMgr.body.data.user_id as string;
    const primaryMgrToken = await login('primary.mgr@coreenact.in', 'Password@123');

    // Set existing sales managers in Coreenact OOO except primaryMgr? Wait: put primaryMgr OOO with backupId as delegate
    // And mark any other sales_manager OOO pointing to backupId so selection tests delegation deterministically
    await query(
      `UPDATE users SET preferences = '{"availability":{"ooo_enabled":true}}'::jsonb
        WHERE id IN (
          SELECT tu.user_id FROM tenant_users tu
          JOIN roles r ON r.id = tu.role_id
          WHERE r.code = 'sales_manager' AND tu.user_id NOT IN ($1, $2)
        )`,
      [primaryMgrId, backupId],
    );

    const oooRes = await req('PATCH', '/profile/preferences', primaryMgrToken, {
      availability: {
        ooo_enabled: true,
        ooo_message: 'Travelling this week',
        delegate_user_id: backupId,
      },
    });
    expect(oooRes.status).toBe(200);
    expect(oooRes.body.data.availability.delegate_user_id).toBe(backupId);

    const corAcc = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'COR' LIMIT 1",
    );

    // Rep creates quotation with 15% discount -> triggers 2-level approval
    const qRes = await req('POST', '/quotations', repToken, {
      title: 'Two-Level Policy Quote',
      account_id: corAcc[0].id,
      items: [
        { description: 'Annual Platform Subscription', quantity: 1, unit_price: 100000, discount_pct: 15, gst_rate: 18 },
      ],
    });
    expect(qRes.status).toBe(201);
    const qId = qRes.body.data.id as string;

    const sendRes = await req('POST', `/quotations/${qId}/send`, repToken, {});
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.total_levels).toBe(2);

    // Self-approval by rep must fail with 403
    const selfAp = await req('POST', `/quotations/${qId}/approve`, repToken, {});
    expect(selfAp.status).toBe(403);

    // Check approval record at level 1/2 (delegated when primary approver is OOO)
    const apRows = await query<any>(
      "SELECT * FROM approvals WHERE entity = 'quotations' AND entity_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
      [qId],
    );
    expect(apRows.length).toBe(1);
    expect(apRows[0].level).toBe(1);
    expect(apRows[0].total_levels).toBe(2);

    // Backup manager approves Level 1 -> stays sent while awaiting Level 2 executive sign-off
    const l1Res = await req('POST', `/quotations/${qId}/approve`, backupToken, {
      comments: 'Level 1 OK, forwarding to Director',
    });
    expect(l1Res.status).toBe(200);
    expect(l1Res.body.data.awaiting_next_level).toBe(true);
    expect(l1Res.body.data.current_level).toBe(2);
    expect(l1Res.body.data.total_levels).toBe(2);

    // Force SLA expiry on Level 2 approval and trigger /approvals/run-escalations
    await query(
      `UPDATE approvals
          SET reminded_at = NULL,
              escalate_after = now() - interval '1 hour'
        WHERE entity = 'quotations' AND entity_id = $1 AND status = 'pending'`,
      [qId],
    );
    const escRes = await req('POST', '/approvals/run-escalations', adminToken, {});
    expect(escRes.status).toBe(200);
    expect(Number(escRes.body.data.escalated)).toBeGreaterThanOrEqual(1);

    const l2AfterEsc = await query<any>(
      "SELECT escalated_at FROM approvals WHERE entity = 'quotations' AND entity_id = $1 AND status = 'pending' LIMIT 1",
      [qId],
    );
    expect(l2AfterEsc[0]?.escalated_at).toBeTruthy();

    // Director approves Level 2 -> quotation becomes fully approved
    const l2Res = await req('POST', `/quotations/${qId}/approve`, dirToken, {
      comments: 'Approved at Level 2',
    });
    expect(l2Res.status).toBe(200);
    expect(l2Res.body.data.awaiting_next_level).toBe(false);
    const qAfterL2 = await req('GET', `/quotations/${qId}`, dirToken);
    expect(qAfterL2.body.data.status).toBe('approved');

    expect(finToken).toBeTruthy();
  }, 20000);

  it('locks closed opportunities, enforces audited reopen guard, and creates sales orders from won deals', async () => {
    const dirToken = await login('priya.menon@coreenact.in');
    const repToken = await login('neha.kulkarni@coreenact.in');

    const corAcc = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'COR' LIMIT 1",
    );

    const oppRes = await req('POST', '/opportunities', dirToken, {
      name: 'Enterprise Cloud Renewal',
      account_id: corAcc[0].id,
      stage: 'negotiation',
      amount: 320000,
    });
    expect(oppRes.status).toBe(201);
    const oppId = oppRes.body.data.id as string;

    const winRes = await req('PATCH', `/opportunities/${oppId}/stage`, dirToken, {
      stage: 'won',
      closureDocType: 'purchase_order',
      poReference: 'PO-HP-2026-001',
    });
    expect(winRes.status).toBe(200);
    expect(winRes.body.data.stage).toBe('won');
    expect(winRes.body.data.opportunity_status).toBe('closed_won');

    // Generic PATCH or /stage changes on won opportunity must fail 409
    const lockedPatch = await req('PATCH', `/opportunities/${oppId}`, dirToken, { amount: 400000 });
    expect(lockedPatch.status).toBe(409);

    const lockedStage = await req('PATCH', `/opportunities/${oppId}/stage`, dirToken, { stage: 'negotiation' });
    expect(lockedStage.status).toBe(409);

    // Non-reopen-permitted rep cannot reopen won deal
    const repReopen = await req('POST', `/opportunities/${oppId}/reopen`, repToken, {
      stage: 'negotiation',
      reason: 'Customer wants revised SKU',
    });
    expect(repReopen.status).toBe(403);

    // Create sales order directly from won deal
    const soRes = await req('POST', `/opportunities/${oppId}/create-order`, dirToken, {
      billing_plan: '50_50',
    });
    expect(soRes.status).toBe(201);
    expect(soRes.body.data.opportunity_id).toBe(oppId);
    expect(Number(soRes.body.data.amount)).toBe(320000);

    // Reopen must be blocked while active SO exists
    const reopenBlocked = await req('POST', `/opportunities/${oppId}/reopen`, dirToken, {
      stage: 'negotiation',
      reason: 'Cancel won deal',
    });
    expect(reopenBlocked.status).toBe(409);

    // Separate lost deal can be reopened cleanly with mandatory reason
    const lostOppRes = await req('POST', '/opportunities', dirToken, {
      name: 'Deferred Analytics Deal',
      account_id: corAcc[0].id,
      stage: 'proposal',
      amount: 150000,
    });
    const lostOppId = lostOppRes.body.data.id as string;
    await req('PATCH', `/opportunities/${lostOppId}/stage`, dirToken, {
      stage: 'lost',
      lostReason: 'Budget frozen until Q2',
    });

    const reopenNoReason = await req('POST', `/opportunities/${lostOppId}/reopen`, dirToken, {
      stage: 'negotiation',
    });
    expect(reopenNoReason.status).toBe(400);

    const reopenOk = await req('POST', `/opportunities/${lostOppId}/reopen`, dirToken, {
      stage: 'negotiation',
      reason: 'Budget approved in Q2 board review',
    });
    expect(reopenOk.status).toBe(200);
    expect(reopenOk.body.data.stage).toBe('negotiation');
    expect(reopenOk.body.data.lost_reason).toBeNull();
    expect(reopenOk.body.data.closed_on).toBeNull();
  }, 20000);

  it('assigns GST FY statutory numbers at issue without draft-delete gaps, issues partial credit notes, and unallocates/reverses payments', async () => {
    const finToken = await login('kavita.iyer@coreenact.in');
    const corAcc = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'COR' LIMIT 1",
    );
    const fy = getIndianFiscalYearTag(new Date());

    // 1. Draft receives provisional DRF-INV-* number; deleting a draft creates no statutory gap
    const draftA = await req('POST', '/invoices', finToken, {
      account_id: corAcc[0].id,
      doc_type: 'tax_invoice',
      items: [{ description: 'Test Voidable Draft', quantity: 1, unit_price: 1000, gst_rate: 18 }],
    });
    expect(draftA.status).toBe(201);
    expect(String(draftA.body.data.code)).toMatch(/^DRF-INV-/);
    await req('DELETE', `/invoices/${draftA.body.data.id}`, finToken, {});

    const inv1Draft = await req('POST', '/invoices', finToken, {
      account_id: corAcc[0].id,
      doc_type: 'tax_invoice',
      items: [{ description: 'Enterprise License Pack', quantity: 2, unit_price: 50000, gst_rate: 18 }],
    });
    expect(inv1Draft.status).toBe(201);
    expect(String(inv1Draft.body.data.code)).toMatch(/^DRF-INV-/);
    const inv1Id = inv1Draft.body.data.id as string;

    const inv1Issue = await req('POST', `/invoices/${inv1Id}/issue`, finToken, {});
    expect(inv1Issue.status).toBe(200);
    const code1 = String(inv1Issue.body.data.code);
    expect(code1).toMatch(new RegExp(`^INV/${fy}/\\d{5}$`));
    expect(code1.length).toBeLessThanOrEqual(16);

    const inv2Draft = await req('POST', '/invoices', finToken, {
      account_id: corAcc[0].id,
      doc_type: 'tax_invoice',
      items: [{ description: 'Advisory Package', quantity: 1, unit_price: 50000, gst_rate: 18 }],
    });
    const inv2Id = inv2Draft.body.data.id as string;
    const inv2Issue = await req('POST', `/invoices/${inv2Id}/issue`, finToken, {});
    expect(inv2Issue.status).toBe(200);
    const code2 = String(inv2Issue.body.data.code);
    const seq1 = Number(code1.split('/').pop());
    const seq2 = Number(code2.split('/').pop());
    expect(seq2).toBe(seq1 + 1); // Zero gap despite deleted draftA!

    // 2. Pay inv1 in full (₹1,18,000), then issue partial credit note for ₹11,800 -> excessCredit ₹11,800
    const payFull = await req('POST', '/payments', finToken, {
      account_id: corAcc[0].id,
      amount: 118000,
      mode: 'neft',
      reference: 'UTR-PARTIAL-CN-01',
      allocations: [{ invoiceId: inv1Id, amount: 118000 }],
    });
    expect(payFull.status).toBe(201);

    const cnRes = await req('POST', `/invoices/${inv1Id}/credit-note`, finToken, {
      adjustment_type: 'partial_return',
      reason: 'Customer returned 1 seat within 7 days',
      items: [{ description: 'Returned seat', quantity: 1, unit_price: 10000, discount_pct: 0, gst_rate: 18 }],
    });
    expect(cnRes.status).toBe(201);
    const cnCode = String(cnRes.body.data.creditNote.code);
    expect(cnCode).toMatch(new RegExp(`^CN/${fy}/\\d{5}$`));
    expect(cnCode.length).toBeLessThanOrEqual(16);
    expect(Number(cnRes.body.data.excessCredit)).toBe(11800);
    expect(cnRes.body.data.creditNote.parent_invoice_id).toBe(inv1Id);
    expect(cnRes.body.data.creditNote.adjustment_type).toBe('partial_return');

    // 3. Receipt unallocation & bounced cheque reversal on inv2 (₹59,000)
    const chqPay = await req('POST', '/payments', finToken, {
      account_id: corAcc[0].id,
      amount: 29500,
      mode: 'cheque',
      reference: 'CHQ-778899',
      allocations: [{ invoiceId: inv2Id, amount: 29500 }],
    });
    expect(chqPay.status).toBe(201);
    const chqPayId = chqPay.body.data.id as string;

    // Cannot delete allocated payment
    const badDelPay = await req('DELETE', `/payments/${chqPayId}`, finToken, {});
    expect(badDelPay.status).toBe(409);

    // Unallocate payment -> restores inv2 balance to 59000 & status to issued
    const unalloc = await req('POST', `/payments/${chqPayId}/unallocate`, finToken, {
      invoiceId: inv2Id,
      reason: 'Re-allocating payment to older invoice',
    });
    expect(unalloc.status).toBe(200);
    expect(Number(unalloc.body.data.releasedAmount)).toBe(29500);

    const inv2AfterUnalloc = await req('GET', `/invoices/${inv2Id}`, finToken);
    expect(inv2AfterUnalloc.body.data.status).toBe('issued');
    expect(Number(inv2AfterUnalloc.body.data.balance)).toBe(59000);

    // Re-allocate and mark cheque bounced -> receipt becomes bounced, balance restored to 59000
    const realloc = await req('POST', `/payments/${chqPayId}/allocate`, finToken, {
      invoiceId: inv2Id,
      amount: 29500,
    });
    expect(realloc.status).toBe(200);

    const bounce = await req('POST', `/payments/${chqPayId}/reverse`, finToken, {
      reason: 'Cheque returned insufficient funds',
      bounced: true,
    });
    expect(bounce.status).toBe(200);
    expect(bounce.body.data.payment.status).toBe('bounced');
    expect(Number(bounce.body.data.payment.unallocated)).toBe(0);

    const inv2AfterBounce = await req('GET', `/invoices/${inv2Id}`, finToken);
    expect(inv2AfterBounce.body.data.status).toBe('issued');
    expect(Number(inv2AfterBounce.body.data.balance)).toBe(59000);

    const allocBounced = await req('POST', `/payments/${chqPayId}/allocate`, finToken, {
      invoiceId: inv2Id,
      amount: 1000,
    });
    expect(allocBounced.status).toBe(409);
  }, 20000);

  it('enforces Email-OTP-only verification at login and rejects other MFA options', async () => {
    const supportToken = await login('ananya.das@coreenact.in');

    // Non-email MFA options (totp / authenticator) and disabling Email OTP must be rejected
    const totpRejected = await req('POST', '/profile/security/mfa', supportToken, {
      action: 'enable',
      method: 'totp',
      currentPassword: 'Flo360@123',
    });
    expect(totpRejected.status).toBe(400);

    const authRejected = await req('POST', '/profile/security/mfa', supportToken, {
      action: 'enable',
      method: 'authenticator',
      currentPassword: 'Flo360@123',
    });
    expect(authRejected.status).toBe(400);

    const disableRejected = await req('POST', '/profile/security/mfa', supportToken, {
      action: 'disable',
      currentPassword: 'Flo360@123',
    });
    expect(disableRejected.status).toBe(400);

    // Quick demo login endpoint must be disabled
    const demoStep1 = await req('POST', '/auth/demo-login', undefined, {
      email: 'ananya.das@coreenact.in',
    });
    expect(demoStep1.status).toBe(404);

    // Profile and /auth/me always report Email OTP active
    const profileRes = await req('GET', '/profile', supportToken);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.security.mfa_enabled).toBe(true);
    expect(profileRes.body.data.security.mfa_method).toBe('email');

    const meRes = await req('GET', '/auth/me', supportToken);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.mfa_enabled).toBe(true);
    expect(meRes.body.data.user.mfa_method).toBe('email');

    // Email OTP login flow: challenge returns mfa_method='email' without issuing an API token
    const emailStep1 = await req('POST', '/auth/login', undefined, {
      email: 'ananya.das@coreenact.in',
      password: 'Flo360@123',
    });
    expect(emailStep1.status).toBe(200);
    expect(emailStep1.body.data.mfa_required).toBe(true);
    expect(emailStep1.body.data.mfa_method).toBe('email');
    expect(emailStep1.body.data.token).toBeUndefined();
    const challengeToken = emailStep1.body.data.challenge_token as string;
    expect(challengeToken).toBeTruthy();

    // Challenge token must NOT authenticate protected routes directly
    const meWithChallenge = await req('GET', '/auth/me', challengeToken);
    expect(meWithChallenge.status).toBe(401);

    const firstEmailCode = emailStep1.body.data.demo_mfa_code as string;
    expect(firstEmailCode).toMatch(/^\d{6}$/);

    // Resend invalidates previous email code and issues a new 6-digit code
    const resendRes = await req('POST', '/auth/login/mfa/resend', undefined, {
      challengeToken,
    });
    expect(resendRes.status).toBe(200);
    const secondEmailCode = resendRes.body.data.demo_mfa_code as string;
    expect(secondEmailCode).toMatch(/^\d{6}$/);
    const nextChallengeToken = (resendRes.body.data.challenge_token as string) || challengeToken;

    // Complete login with the latest email code
    const emailVerified = await req('POST', '/auth/login/mfa', undefined, {
      challengeToken: nextChallengeToken,
      code: secondEmailCode,
    });
    expect(emailVerified.status).toBe(200);
    expect(emailVerified.body.data.token).toBeTruthy();

    const meOk = await req('GET', '/auth/me', emailVerified.body.data.token);
    expect(meOk.status).toBe(200);

    // Email code cannot be reused
    const emailReplay = await req('POST', '/auth/login/mfa', undefined, {
      challengeToken: nextChallengeToken,
      code: secondEmailCode,
    });
    expect(emailReplay.status).toBe(401);

    // Enforce 5-attempt lockout on wrong OTPs
    const mandatoryStep1 = await req('POST', '/auth/login', undefined, {
      email: 'ananya.das@coreenact.in',
      password: 'Flo360@123',
    });
    expect(mandatoryStep1.status).toBe(200);
    expect(mandatoryStep1.body.data.mfa_required).toBe(true);
    expect(mandatoryStep1.body.data.mfa_method).toBe('email');
    expect(mandatoryStep1.body.data.token).toBeUndefined();
    const validOtp = mandatoryStep1.body.data.demo_mfa_code as string;
    const wrongOtp = validOtp === '111111' ? '222222' : '111111';

    for (let i = 0; i < 5; i++) {
      const wrongTry = await req('POST', '/auth/login/mfa', undefined, {
        challengeToken: mandatoryStep1.body.data.challenge_token,
        code: wrongOtp,
      });
      expect(wrongTry.status).toBe(401);
    }
    // After 5 wrong attempts, even the real OTP is invalidated
    const lockedTry = await req('POST', '/auth/login/mfa', undefined, {
      challengeToken: mandatoryStep1.body.data.challenge_token,
      code: validOtp,
    });
    expect(lockedTry.status).toBe(401);

    // Requesting a fresh login OTP succeeds
    const finalTok = await login('ananya.das@coreenact.in');
    expect(finalTok).toBeTruthy();
  }, 20000);

  it('routes multi-level quotation decisions via /approvals/:id/decide and raises draft invoices from won sales orders', async () => {
    const repToken = await login('neha.kulkarni@coreenact.in');
    const mgrToken = await login('backup.mgr@coreenact.in', 'Password@123');
    const dirToken = await login('priya.menon@coreenact.in');
    const finToken = await login('kavita.iyer@coreenact.in');

    const corAcc = await query<{ id: string }>(
      "SELECT a.id FROM accounts a JOIN tenants t ON t.id = a.tenant_id WHERE t.code = 'COR' LIMIT 1",
    );

    const qRes = await req('POST', '/quotations', repToken, {
      title: 'Approvals Inbox Routing Quote',
      account_id: corAcc[0].id,
      items: [{ description: 'Enterprise Rollout', quantity: 1, unit_price: 400000, discount_pct: 16, gst_rate: 18 }],
    });
    expect(qRes.status).toBe(201);
    const qId = qRes.body.data.id as string;

    const sendRes = await req('POST', `/quotations/${qId}/send`, repToken, {});
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.total_levels).toBe(2);

    const inboxL1 = await req('GET', '/approvals', mgrToken);
    const apL1 = (inboxL1.body.data as any[]).find((a) => a.entity_id === qId && a.status === 'pending');
    expect(apL1).toBeTruthy();

    const decideL1 = await req('POST', `/approvals/${apL1.id}/decide`, mgrToken, {
      decision: 'approved',
      comments: 'Manager approved Level 1 via inbox',
    });
    expect(decideL1.status).toBe(200);
    expect(decideL1.body.execution.awaiting_next_level).toBe(true);
    expect(decideL1.body.execution.current_level).toBe(2);
    expect(decideL1.body.execution.next_approval?.id).toBeTruthy();

    const apL2Id = decideL1.body.execution.next_approval.id as string;
    const decideL2 = await req('POST', `/approvals/${apL2Id}/decide`, dirToken, {
      decision: 'approved',
      comments: 'Director final approval via inbox',
    });
    expect(decideL2.status).toBe(200);
    expect(decideL2.body.execution.status).toBe('approved');
    expect(decideL2.body.execution.account).toBeTruthy();

    // Convert approved quote -> sales order -> draft invoice -> issue with statutory GST code
    const soRes = await req('POST', `/quotations/${qId}/convert-to-order`, dirToken, {});
    expect(soRes.status).toBe(201);
    const soId = soRes.body.data.id as string;

    const invFromSo = await req('POST', `/sales-orders/${soId}/create-invoice`, finToken, {});
    expect(invFromSo.status).toBe(201);
    expect(String(invFromSo.body.data.code)).toMatch(/^DRF-INV-/);

    const issuedFromSo = await req('POST', `/invoices/${invFromSo.body.data.id}/issue`, finToken, {});
    expect(issuedFromSo.status).toBe(200);
    expect(String(issuedFromSo.body.data.code)).toMatch(new RegExp(`^INV/${getIndianFiscalYearTag(new Date())}/\\d{5}$`));
  }, 20000);

  it('exposes offline OAuth readiness flags on Google Sheets status and validates code exchange', async () => {
    const adminToken = await login('shalv@coreenact.com');
    const statusRes = await req('GET', '/integrations/google/status', adminToken);
    expect(statusRes.status).toBe(200);
    expect(typeof statusRes.body.data.server_code_exchange_enabled).toBe('boolean');
    expect(typeof statusRes.body.data.offline_refresh_ready).toBe('boolean');
    expect(statusRes.body.data.offline_refresh_ready).toBe(false);

    // Missing/short code fails validation
    const badCode = await req('POST', '/integrations/google/exchange-code', adminToken, {
      code: 'short',
    });
    expect(badCode.status).toBe(400);
  }, 15000);
});
