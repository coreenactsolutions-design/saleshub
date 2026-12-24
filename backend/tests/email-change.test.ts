// Login email change with 6-digit verification code (self-service + admin/HR).
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, pool, query } from '../src/db';

let server: http.Server;
let baseUrl = '';

async function req(method: string, path: string, token?: string, body?: unknown) {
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
  const step2 = await req('POST', '/auth/login/mfa', undefined, {
    challengeToken: step1.body.data.challenge_token,
    code: step1.body.data.demo_mfa_code,
  });
  expect(step2.status).toBe(200);
  return step2.body.data.token as string;
}

const NEW_EMAIL = 'shalv.new@coreenact.com';

describe('Login email change (6-digit code verification)', () => {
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

  it('self-service: sends a code to the new address, rejects a wrong code, applies it only after verification', async () => {
    const token = await login('shalv@coreenact.com');

    // An address already used by another account is refused up front.
    const taken = await req('POST', '/profile/email-change/request', token, { new_email: 'owner@nimbusretail.in' });
    expect(taken.status).toBe(409);

    const requested = await req('POST', '/profile/email-change/request', token, { new_email: NEW_EMAIL });
    expect(requested.status).toBe(200);
    expect(requested.body.data.new_email).toBe(NEW_EMAIL);
    const code = String(requested.body.data.demo_email_change_code);
    expect(code).toMatch(/^\d{6}$/);

    // Nothing changes until the code is confirmed.
    const stillOld = await query<{ email: string }>('SELECT email FROM users WHERE lower(email) = $1', ['shalv@coreenact.com']);
    expect(stillOld.length).toBe(1);

    const wrong = await req('POST', '/profile/email-change/confirm', token, { code: code === '000000' ? '111111' : '000000' });
    expect(wrong.status).toBe(400);

    const confirmed = await req('POST', '/profile/email-change/confirm', token, { code });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.email).toBe(NEW_EMAIL);

    // Old address no longer signs in; the new one does.
    const oldLogin = await req('POST', '/auth/login', undefined, { email: 'shalv@coreenact.com', password: 'Flo360@123' });
    expect(oldLogin.status).toBe(401);
    const newToken = await login(NEW_EMAIL);
    expect(newToken).toBeTruthy();

    // Profile copy stays in sync.
    const profile = await query<{ official_email: string }>(
      "SELECT official_email FROM user_profiles WHERE user_id = (SELECT id FROM users WHERE lower(email) = $1) LIMIT 1",
      [NEW_EMAIL],
    );
    expect(profile[0]?.official_email).toBe(NEW_EMAIL);
  }, 30000);

  it('admin/HR: can change a member’s login email after the code sent to the new address is confirmed', async () => {
    const adminToken = await login(NEW_EMAIL);
    const [userRow] = await query<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1', [NEW_EMAIL]);
    expect(userRow?.id).toBeTruthy();

    const requested = await req('POST', `/admin/users/${userRow.id}/email-change/request`, adminToken, {
      new_email: 'shalv@coreenact.com',
    });
    expect(requested.status).toBe(200);
    const code = String(requested.body.data.demo_email_change_code);
    expect(code).toMatch(/^\d{6}$/);

    const confirmed = await req('POST', `/admin/users/${userRow.id}/email-change/confirm`, adminToken, { code });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.email).toBe('shalv@coreenact.com');

    const token = await login('shalv@coreenact.com');
    expect(token).toBeTruthy();
  }, 30000);

  it('rejects unauthenticated and invalid payloads', async () => {
    const anon = await req('POST', '/profile/email-change/request', undefined, { new_email: 'x@y.in' });
    expect(anon.status).toBe(401);

    const token = await login('shalv@coreenact.com');
    const invalid = await req('POST', '/profile/email-change/request', token, { new_email: 'not-an-email' });
    expect(invalid.status).toBe(400);
    const same = await req('POST', '/profile/email-change/request', token, { new_email: 'shalv@coreenact.com' });
    expect(same.status).toBe(400);
    const noCode = await req('POST', '/profile/email-change/confirm', token, { code: '12' });
    expect(noCode.status).toBe(400);
  });
});
