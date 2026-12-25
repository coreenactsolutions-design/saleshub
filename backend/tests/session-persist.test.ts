// Session persistence across ephemeral (serverless PGlite) instances.
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, pool, query } from '../src/db';
import { recoverPgliteSession } from '../src/modules/auth';

let server: http.Server;
let baseUrl = '';

async function req(method: string, path: string, opts: { token?: string; body?: unknown; cookie?: string } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, setCookie: res.headers.getSetCookie?.() ?? [] };
}

async function loginMfa(email: string, password = 'Flo360@123') {
  const step1 = await req('POST', '/auth/login', { body: { email, password } });
  expect(step1.status).toBe(200);
  const step2 = await req('POST', '/auth/login/mfa', {
    body: { challengeToken: step1.body.data.challenge_token, code: step1.body.data.demo_mfa_code },
  });
  expect(step2.status).toBe(200);
  const cookies = step2.setCookie.map((c: string) => c.split(';')[0]).join('; ');
  return { token: step2.body.data.token as string, cookies };
}

describe('Session persistence when the refresh-token row is missing on this instance', () => {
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

  it('postgres mode still rejects a refresh cookie whose session row is gone', async () => {
    const { cookies } = await loginMfa('shalv@coreenact.com');
    // Simulate a revoked/deleted session: the row backing this refresh token disappears.
    await query('UPDATE user_sessions SET refresh_token_hash = NULL, prev_refresh_token_hash = NULL');
    const refreshed = await req('POST', '/auth/refresh', { cookie: cookies });
    expect(refreshed.status).toBe(401);
  });

  it('recovers the session from the signed access-token cookie when the row is missing (ephemeral PGlite)', async () => {
    const { token, cookies } = await loginMfa('shalv@coreenact.com');
    const me = await req('GET', '/auth/me', { token });
    expect(me.status).toBe(200);
    const userId = me.body.data.user.id;

    // A fresh serverless instance has a seeded database but no row for this session.
    await query('DELETE FROM user_sessions WHERE user_id = $1', [userId]);

    const headers: Record<string, string> = {};
    let statusCode = 200;
    let payload: any = null;
    const fakeReq = {
      headers: { cookie: cookies, 'user-agent': 'vitest' },
      method: 'POST',
    } as any;
    const fakeRes = {
      append: (name: string, value: string) => {
        if (name.toLowerCase() === 'set-cookie') headers[name] = value;
      },
      status: (code: number) => {
        statusCode = code;
        return fakeRes;
      },
      json: (body: any) => {
        payload = body;
        return fakeRes;
      },
      setHeader: () => undefined,
      getHeader: () => undefined,
    } as any;

    const recovered = await recoverPgliteSession(fakeReq, fakeRes);
    expect(recovered).toBe(true);
    expect(statusCode).toBe(200);
    expect(payload?.data?.token).toBeTruthy();

    // The session row is re-created in this instance's database with a fresh refresh hash.
    const rows = await query<{ refresh_token_hash: string | null }>(
      'SELECT refresh_token_hash FROM user_sessions WHERE user_id = $1',
      [userId],
    );
    expect(rows.length).toBe(1);
    expect(rows[0].refresh_token_hash).toBeTruthy();

    // The re-issued access token works.
    const meAgain = await req('GET', '/auth/me', { token: payload.data.token });
    expect(meAgain.status).toBe(200);
  });

  it('does not recover when the access-token cookie is missing or invalid', async () => {
    const fakeReq = { headers: { cookie: 'flo360_session=not-a-jwt' }, method: 'POST' } as any;
    const fakeRes = { append: () => undefined, status: () => fakeRes, json: () => fakeRes } as any;
    const recovered = await recoverPgliteSession(fakeReq, fakeRes);
    expect(recovered).toBe(false);
  });
});
