// Force isolated embedded PGlite database for auth & session persistence tests.
process.env.DATABASE_URL = '';
process.env.PGPASSWORD = '';
process.env.SUPABASE_DB_PASSWORD = '';
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { config } from '../src/config';
import { ensureDbReady, pool } from '../src/db';
import { narrowPermissionsForTokenScopes, SESSION_COOKIE_NAME } from '../src/middleware/auth';
import { can, DEFAULT_ROLES } from '../src/core/permissions';

describe('personal API token scope narrowing', () => {
  const adminPerms = DEFAULT_ROLES.find((r) => r.code === 'tenant_admin')!.permissions;
  const repPerms = [
    'dashboard:read', 'leads:read', 'leads:write', 'leads:assign',
    'accounts:read', 'accounts:write', 'contacts:*',
    'opportunities:read', 'opportunities:write', 'tasks:read', 'tasks:write', 'tasks:assign',
    'activities:*', 'quotations:read', 'quotations:write',
  ];
  const managerPerms = [
    ...repPerms, 'leads:*', 'tasks:*', 'quotations:approve', 'reports:export', 'approvals:*',
  ];

  it('grants read-only CRM scopes without escalating to write/delete', () => {
    const scoped = narrowPermissionsForTokenScopes(adminPerms, ['read:crm']);
    expect(can(scoped, 'leads:read')).toBe(true);
    expect(can(scoped, 'tasks:read')).toBe(true);
    expect(can(scoped, 'leads:write')).toBe(false);
    expect(can(scoped, 'users:write')).toBe(false);
    expect(can(scoped, 'tenants:delete')).toBe(false);
  });

  it('never grants permissions that the user role itself lacks', () => {
    const scoped = narrowPermissionsForTokenScopes(repPerms, ['admin:all']);
    expect(can(scoped, 'leads:write')).toBe(true);
    expect(can(scoped, 'users:write')).toBe(false);
    expect(can(scoped, 'leads:rules')).toBe(false);

    const directRequested = narrowPermissionsForTokenScopes(repPerms, ['tenants:delete', 'tasks:write']);
    expect(can(directRequested, 'tasks:write')).toBe(true);
    expect(can(directRequested, 'tenants:delete')).toBe(false);
  });

  it('combines multiple scopes safely for custom manager roles', () => {
    const scoped = narrowPermissionsForTokenScopes(managerPerms, ['read:crm', 'write:tasks']);
    expect(can(scoped, 'tasks:write')).toBe(true);
    expect(can(scoped, 'activities:write')).toBe(true);
    expect(can(scoped, 'leads:read')).toBe(true);
    expect(can(scoped, 'leads:bulk_transfer')).toBe(false);
  });

  it('denies everything when scopes are empty', () => {
    const scoped = narrowPermissionsForTokenScopes(adminPerms, []);
    expect(scoped).toEqual([]);
  });
});

describe('session persistence, HttpOnly cookie auth, and logout lifecycle', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end().catch(() => undefined);
  });

  it('persists sessions via HttpOnly cookie across refreshes and revokes cleanly on logout', async () => {
    // 1. Step 1 login -> MFA challenge
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'shalv@coreenact.com', password: 'Flo360@123' }),
    });
    expect(loginRes.status).toBe(200);
    const loginJson: any = await loginRes.json();
    expect(loginJson.data.mfa_required).toBe(true);
    expect(loginJson.data.demo_mfa_code).toMatch(/^\d{6}$/);

    // 2. Step 2 MFA verification -> issues Bearer token AND HttpOnly session cookie
    const mfaRes = await fetch(`${baseUrl}/auth/login/mfa`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeToken: loginJson.data.challenge_token,
        code: loginJson.data.demo_mfa_code,
      }),
    });
    expect(mfaRes.status).toBe(200);
    const mfaJson: any = await mfaRes.json();
    expect(mfaJson.data.token).toBeTruthy();

    const setCookieHeader = mfaRes.headers.get('set-cookie') ?? '';
    expect(setCookieHeader).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookieHeader.toLowerCase()).toContain('httponly');

    const cookiePair = setCookieHeader.split(';')[0];

    // 3. Simulate page reload without localStorage: authenticate using ONLY Cookie header
    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    expect(meRes.status).toBe(200);
    const meJson: any = await meRes.json();
    expect(meJson.data.user.email).toBe('shalv@coreenact.com');

    // 4. Navigating to dashboard & other modules works with ONLY Cookie header
    const dashRes = await fetch(`${baseUrl}/dashboard`, {
      headers: { Cookie: cookiePair },
    });
    expect(dashRes.status).toBe(200);

    // 5. Switch tenant updates the HttpOnly cookie
    const otherTenant = (meJson.data.tenants as any[]).find((t) => t.id !== meJson.data.tenant.id);
    expect(otherTenant).toBeTruthy();
    const switchRes = await fetch(`${baseUrl}/auth/switch-tenant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ tenantId: otherTenant.id }),
    });
    expect(switchRes.status).toBe(200);
    const switchCookieHeader = switchRes.headers.get('set-cookie') ?? '';
    expect(switchCookieHeader).toContain(`${SESSION_COOKIE_NAME}=`);
    const switchedCookiePair = switchCookieHeader.split(';')[0];

    const meAfterSwitch = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: switchedCookiePair },
    });
    expect(meAfterSwitch.status).toBe(200);
    const meAfterSwitchJson: any = await meAfterSwitch.json();
    expect(meAfterSwitchJson.data.tenant.id).toBe(otherTenant.id);

    // 6. Explicit logout revokes session in DB and clears the HttpOnly cookie
    const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Cookie: switchedCookiePair },
    });
    expect(logoutRes.status).toBe(200);
    const logoutSetCookie = logoutRes.headers.get('set-cookie') ?? '';
    expect(logoutSetCookie).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(logoutSetCookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');

    // 7. Previously valid cookie and token must now fail with 401
    const postLogoutMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: switchedCookiePair },
    });
    expect(postLogoutMe.status).toBe(401);

    // 8. Logout called with an already-expired token still returns 200 and clears cookie
    const expiredJwt = jwt.sign(
      { sub: '00000000-0000-0000-0000-000000000001', tenantId: '00000000-0000-0000-0000-000000000001' },
      config.jwtSecret,
      { expiresIn: -10 },
    );
    const expiredMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${expiredJwt}` },
    });
    expect(expiredMe.status).toBe(401);

    const expiredLogout = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${expiredJwt}` },
    });
    expect(expiredLogout.status).toBe(200);
    const expiredLogoutCookie = expiredLogout.headers.get('set-cookie') ?? '';
    expect(expiredLogoutCookie).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(expiredLogoutCookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  });

  it('allows multi-label Cloud Run preview origins in CORS even in production mode', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodApp = createApp();
      const prodServer = await new Promise<http.Server>((resolve) => {
        const s = prodApp.listen(0, '127.0.0.1', () => resolve(s));
      });
      const addr = prodServer.address() as AddressInfo;
      const previewOrigin = 'https://ais-dev-wpfvsszu3gsqle6dr7k2qq-20446101878.asia-southeast1.run.app';
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/v1/health`, {
        headers: { Origin: previewOrigin },
      });
      expect(res.headers.get('access-control-allow-origin')).toBe(previewOrigin);
      expect(res.headers.get('access-control-allow-credentials')).toBe('true');
      await new Promise<void>((resolve) => prodServer.close(() => resolve()));
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});

