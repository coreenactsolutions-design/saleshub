// Security hardening + customer portal authentication regression tests.
process.env.DEMO_MODE = 'true';
process.env.D365_BC_WEBHOOK_SECRET = 'test-webhook-secret';

import http from 'node:http';
import crypto from 'node:crypto';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, pool } from '../src/db';
import { resetRateLimitStore } from '../src/core/rateLimit';
import { config } from '../src/config';

let server: http.Server;
let baseUrl = '';

async function rawReq(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; rawBody?: string; headers?: Record<string, string> } = {},
) {
  const payload = opts.rawBody !== undefined ? opts.rawBody : opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers ?? {}),
    },
    ...(payload !== undefined ? { body: payload } : {}),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, text, headers: res.headers };
}

async function req(method: string, path: string, token?: string, body?: unknown) {
  return rawReq(method, path, { token, body });
}

async function login(email: string, password = 'Flo360@123'): Promise<string> {
  const step1 = await req('POST', '/auth/login', undefined, { email, password });
  expect(step1.status).toBe(200);
  expect(step1.body.data.mfa_required).toBe(true);
  const step2 = await req('POST', '/auth/login/mfa', undefined, {
    challengeToken: step1.body.data.challenge_token,
    code: step1.body.data.demo_mfa_code,
  });
  expect(step2.status).toBe(200);
  return step2.body.data.token as string;
}

let adminToken = '';
let accountId = '';
const portalEmail = `portal.qa.${Date.now()}@example.in`;
const portalPassword = 'PortalQa@12345';
let portalToken = '';

describe('Security hardening and customer portal authentication', () => {
  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    // Coreenact (internal workspace) has the portal module enabled and starts with no accounts.
    adminToken = await login('shalv@coreenact.com');
    // Customer accounts can only be created once a quotation has been submitted.
    const quote = await req('POST', '/quotations', adminToken, {
      title: 'Portal QA Quotation',
      items: [{ description: 'QA Suite', quantity: 1, unit_price: 10000, gst_rate: 18 }],
    });
    expect(quote.status).toBe(201);
    const sent = await req('POST', `/quotations/${quote.body.data.id}/send`, adminToken, {});
    expect(sent.status).toBe(200);
    const account = await req('POST', '/accounts', adminToken, {
      legal_name: 'Portal QA Account',
      source_quotation_id: quote.body.data.id,
    });
    expect(account.status, JSON.stringify(account.body)).toBe(201);
    accountId = account.body.data.id;
    expect(accountId).toBeTruthy();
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

  it('sends baseline security headers and hides the Express signature', async () => {
    const res = await fetch(`${baseUrl.replace('/api/v1', '')}/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('x-powered-by')).toBeNull();
  });

  it('creates a portal user, signs in through the customer portal and scopes data to their account', async () => {
    const created = await req('POST', `/portal/accounts/${accountId}/users`, adminToken, {
      name: 'Portal QA Contact',
      email: portalEmail,
      password: portalPassword,
    });
    expect(created.status).toBe(201);
    expect(created.body.data.id).toBeTruthy();

    const wrong = await req('POST', '/portal-auth/login', undefined, { email: portalEmail, password: 'wrong-password' });
    expect(wrong.status).toBe(401);

    const signIn = await req('POST', '/portal-auth/login', undefined, { email: portalEmail, password: portalPassword });
    expect(signIn.status).toBe(200);
    portalToken = signIn.body.data.token;
    expect(portalToken).toBeTruthy();
    expect(signIn.body.data.user.accountId).toBe(accountId);

    const me = await req('GET', '/portal-auth/me', portalToken);
    expect(me.status).toBe(200);
    expect(me.body.data.account.id).toBe(accountId);
    expect(me.body.data.user.email).toBe(portalEmail);

    const account = await req('GET', '/portal-auth/me/account', portalToken);
    expect(account.status).toBe(200);
    expect(account.body.data.account.id).toBe(accountId);
    expect(Array.isArray(account.body.data.invoices)).toBe(true);

    const ticket = await req('POST', '/portal-auth/me/tickets', portalToken, {
      subject: 'Portal QA ticket',
      description: 'Raised from the portal login test',
    });
    expect(ticket.status).toBe(201);
    expect(ticket.body.data.account_id).toBe(accountId);
  }, 30000);

  it('never lets a portal session reach staff APIs, or a staff session reach portal APIs', async () => {
    const staffApi = await req('GET', '/leads', portalToken);
    expect(staffApi.status).toBe(401);

    const portalApi = await req('GET', '/portal-auth/me', adminToken);
    expect(portalApi.status).toBe(401);

    const portalPreview = await req('GET', '/portal/accounts', portalToken);
    expect(portalPreview.status).toBe(401);
  });

  it('revokes every portal token on logout', async () => {
    const out = await req('POST', '/portal-auth/logout', portalToken);
    expect(out.status).toBe(200);
    const after = await req('GET', '/portal-auth/me', portalToken);
    expect(after.status).toBe(401);

    // A fresh sign-in works again (new token version).
    const again = await req('POST', '/portal-auth/login', undefined, { email: portalEmail, password: portalPassword });
    expect(again.status).toBe(200);
    portalToken = again.body.data.token;
  });

  it('neutralises spreadsheet formula injection in CSV exports', async () => {
    const evil = '=HYPERLINK("http://evil.example","click")';
    const lead = await req('POST', '/leads', adminToken, { subject: evil, contact_name: 'QA Contact', company_name: 'QA Co' });
    expect(lead.status).toBe(201);

    const csv = await req('GET', '/leads/export', adminToken);
    expect(csv.status).toBe(200);
    expect(csv.text).not.toContain('"=HYPERLINK');
    expect(csv.text).toContain(`"'=HYPERLINK`);
  });

  it('verifies D365 BC webhook signatures over the exact raw request bytes', async () => {
    // Deliberately padded JSON: JSON.stringify(req.body) would not reproduce these spaces.
    const rawBody = '{   "tenant_code": "COR",   "entity_type": "sales_order",   "source_ref": "QA-WEBHOOK",   "bc_document_no": "BC-1"   }';
    const signature = crypto.createHmac('sha256', 'test-webhook-secret').update(rawBody).digest('hex');

    const accepted = await rawReq('POST', '/webhooks/d365-bc', {
      rawBody,
      headers: { 'x-bc-signature': signature },
    });
    expect(accepted.status).toBe(202);
    expect(accepted.body.data.accepted).toBe(true);

    const rejected = await rawReq('POST', '/webhooks/d365-bc', {
      rawBody,
      headers: { 'x-bc-signature': 'deadbeef' },
    });
    expect(rejected.status).toBe(401);
  });

  it('falls back to password-only sign-in when SMTP is not configured and DEMO_MODE is off', async () => {
    const previous = config.demoMode;
    config.demoMode = false;
    try {
      const res = await req('POST', '/auth/login', undefined, {
        email: 'shalv@coreenact.com',
        password: 'Flo360@123',
      });
      expect(res.status).toBe(200);
      // No mail transport -> no OTP challenge: the session is issued straight away.
      expect(res.body.data.mfa_required).toBeUndefined();
      expect(res.body.data.token).toBeTruthy();
      const me = await req('GET', '/auth/me', res.body.data.token);
      expect(me.status).toBe(200);
      expect(me.body.data.user.is_platform_admin).toBe(true);
    } finally {
      config.demoMode = previous;
    }
  });

  it('rate-limits repeated failed sign-in attempts', async () => {
    process.env.RATE_LIMIT_TEST = '1';
    resetRateLimitStore();
    try {
      const email = `ratelimit.${Date.now()}@example.in`;
      let lastStatus = 0;
      for (let i = 0; i < 32; i += 1) {
        const res = await req('POST', '/auth/login', undefined, { email, password: 'nope-nope-nope' });
        lastStatus = res.status;
        if (res.status === 429) break;
      }
      expect(lastStatus).toBe(429);
    } finally {
      delete process.env.RATE_LIMIT_TEST;
      resetRateLimitStore();
    }
  });
});
