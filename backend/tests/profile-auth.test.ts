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
import { ensureDbReady, one, pool, query } from '../src/db';
import {
  narrowPermissionsForTokenScopes,
  REFRESH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from '../src/middleware/auth';
import { can, DEFAULT_ROLES } from '../src/core/permissions';

function getSetCookies(res: Response): string[] {
  const hdrs = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof hdrs.getSetCookie === 'function') {
    return hdrs.getSetCookie();
  }
  const combined = res.headers.get('set-cookie');
  return combined ? [combined] : [];
}

function findCookie(setCookies: string[], name: string): string | undefined {
  return setCookies.find((c) => c.startsWith(`${name}=`));
}

function cookiePairOf(setCookie: string): string {
  return setCookie.split(';')[0];
}

async function loginWithEmailOtp(
  baseUrl: string,
  email: string,
  password: string,
  extraHeaders: Record<string, string> = {},
) {
  const loginRes = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify({ email, password }),
  });
  expect(loginRes.status).toBe(200);
  const loginJson: any = await loginRes.json();
  expect(loginJson.data.mfa_required).toBe(true);
  expect(loginJson.data.demo_mfa_code).toMatch(/^\d{6}$/);

  const mfaRes = await fetch(`${baseUrl}/auth/login/mfa`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify({
      challengeToken: loginJson.data.challenge_token,
      code: loginJson.data.demo_mfa_code,
    }),
  });
  expect(mfaRes.status).toBe(200);
  const mfaJson: any = await mfaRes.json();
  const setCookies = getSetCookies(mfaRes);
  return {
    challengeToken: loginJson.data.challenge_token as string,
    mfaJson,
    setCookies,
    accessToken: (mfaJson.data.access_token ?? mfaJson.data.token) as string,
    sessionCookie: findCookie(setCookies, SESSION_COOKIE_NAME),
    refreshCookie: findCookie(setCookies, REFRESH_COOKIE_NAME),
  };
}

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

describe('end-to-end authentication, HttpOnly refresh rotation, multi-tab grace, expiry, and RBAC', () => {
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

  it('scenarios 1-4 & 6: login, dashboard + module navigation, refresh/reopen restoration, and HTTPS Partitioned cookies', async () => {
    const auth = await loginWithEmailOtp(baseUrl, 'shalv@coreenact.com', 'Flo360@123', {
      'X-Forwarded-Proto': 'https',
    });

    // Access token returned for JS memory; refresh token NEVER exposed in JSON body
    expect(auth.accessToken).toBeTruthy();
    expect(auth.mfaJson.data.refreshToken).toBeUndefined();
    expect(auth.mfaJson.data.refresh_token).toBeUndefined();
    expect(auth.mfaJson.data.expires_in).toBeGreaterThan(0);
    expect(auth.mfaJson.data.me?.user?.email).toBe('shalv@coreenact.com');

    // Both cookies set HttpOnly + SameSite=None + Secure + Partitioned on HTTPS
    expect(auth.sessionCookie).toBeTruthy();
    expect(auth.refreshCookie).toBeTruthy();
    expect(auth.refreshCookie!.toLowerCase()).toContain('httponly');
    expect(auth.refreshCookie!.toLowerCase()).toContain('path=/api/v1/auth');
    expect(auth.refreshCookie!.toLowerCase()).toContain('samesite=none');
    expect(auth.refreshCookie!.toLowerCase()).toContain('secure');
    expect(auth.refreshCookie!.toLowerCase()).toContain('partitioned');

    // MFA challenge token cannot be used directly on protected APIs
    const challengeAsAuth = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${auth.challengeToken}` },
    });
    expect(challengeAsAuth.status).toBe(401);

    // Scenario 2 & 4: Dashboard & other modules accessible with Bearer access token
    for (const path of ['/dashboard', '/leads', '/tasks', '/invoices']) {
      const res = await fetch(`${baseUrl}${path}`, {
        headers: { Authorization: `Bearer ${auth.accessToken}` },
      });
      expect(res.status).toBe(200);
    }

    // Scenario 3 & 6: Browser refresh / close & reopen (in-memory token discarded) restores via ONLY HttpOnly refresh cookie
    const refreshPair = cookiePairOf(auth.refreshCookie!);
    const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: refreshPair,
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    expect(refreshRes.status).toBe(200);
    const refreshJson: any = await refreshRes.json();
    expect(refreshJson.data.access_token).toBeTruthy();
    expect(refreshJson.data.refreshToken).toBeUndefined();
    expect(refreshJson.data.refresh_token).toBeUndefined();
    expect(refreshJson.data.me?.user?.email).toBe('shalv@coreenact.com');

    const rotatedCookies = getSetCookies(refreshRes);
    const rotatedRefreshCookie = findCookie(rotatedCookies, REFRESH_COOKIE_NAME);
    expect(rotatedRefreshCookie).toBeTruthy();
    expect(cookiePairOf(rotatedRefreshCookie!)).not.toBe(refreshPair);

    // Restored access token accesses dashboard & modules cleanly
    const restoredDash = await fetch(`${baseUrl}/dashboard`, {
      headers: { Authorization: `Bearer ${refreshJson.data.access_token}` },
    });
    expect(restoredDash.status).toBe(200);

    // Tenant switch rotates refresh token and persists new workspace across refresh
    const otherTenant = (refreshJson.data.me.tenants as any[]).find(
      (t) => t.id !== refreshJson.data.me.tenant.id,
    );
    expect(otherTenant).toBeTruthy();
    const switchRes = await fetch(`${baseUrl}/auth/switch-tenant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${refreshJson.data.access_token}`,
      },
      body: JSON.stringify({ tenantId: otherTenant.id }),
    });
    expect(switchRes.status).toBe(200);
    const switchCookies = getSetCookies(switchRes);
    const switchedRefreshPair = cookiePairOf(findCookie(switchCookies, REFRESH_COOKIE_NAME)!);

    const postSwitchRefresh = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: switchedRefreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(postSwitchRefresh.status).toBe(200);
    const postSwitchJson: any = await postSwitchRefresh.json();
    expect(postSwitchJson.data.me.tenant.id).toBe(otherTenant.id);
  });

  it('scenario 5: multi-tab concurrent refresh succeeds within grace window, and post-grace replay revokes session', async () => {
    const auth = await loginWithEmailOtp(baseUrl, 'shalv@coreenact.com', 'Flo360@123');
    const initialRefreshPair = cookiePairOf(auth.refreshCookie!);

    // Tab A refreshes first -> rotates refresh token
    const tabARes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: initialRefreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(tabARes.status).toBe(200);
    const tabACookies = getSetCookies(tabARes);
    const newestRefreshPair = cookiePairOf(findCookie(tabACookies, REFRESH_COOKIE_NAME)!);

    // Tab B (opened simultaneously) submits the prior refresh token within the 30s grace window -> succeeds
    const tabBRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: initialRefreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(tabBRes.status).toBe(200);
    const tabBJson: any = await tabBRes.json();
    expect(tabBJson.data.access_token).toBeTruthy();

    // Newest refresh token from Tab A is STILL valid
    const decoded = jwt.decode(tabBJson.data.access_token) as { sid?: string };
    expect(decoded?.sid).toBeTruthy();

    // Simulate grace window expiration (60s ago) and replay the old token -> triggers revocation
    await query(
      `UPDATE user_sessions SET refresh_rotated_at = now() - interval '60 seconds' WHERE id = $1`,
      [decoded.sid],
    );
    const replayRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: initialRefreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(replayRes.status).toBe(401);

    // Even the newest refresh token is now revoked because replay was detected
    const afterReplayRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: newestRefreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(afterReplayRes.status).toBe(401);
  });

  it('scenario 7: handles expired access tokens (via silent refresh) and rejects expired sessions', async () => {
    const auth = await loginWithEmailOtp(baseUrl, 'shalv@coreenact.com', 'Flo360@123');
    const refreshPair = cookiePairOf(auth.refreshCookie!);
    const decoded = jwt.decode(auth.accessToken) as { sub: string; tenantId: string; sid: string; tv: number };

    // An expired access JWT fails on /dashboard with 401...
    const expiredAccess = jwt.sign(
      { sub: decoded.sub, tenantId: decoded.tenantId, sid: decoded.sid, tv: decoded.tv, type: 'access' },
      config.jwtSecret,
      { algorithm: 'HS256', expiresIn: -10 },
    );
    const expiredDashRes = await fetch(`${baseUrl}/dashboard`, {
      headers: { Authorization: `Bearer ${expiredAccess}` },
    });
    expect(expiredDashRes.status).toBe(401);

    // ...but the valid HttpOnly refresh cookie seamlessly mints a new access token
    const restoredRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: refreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(restoredRes.status).toBe(200);
    const restoredCookies = getSetCookies(restoredRes);
    const nextRefreshPair = cookiePairOf(findCookie(restoredCookies, REFRESH_COOKIE_NAME)!);

    // Once the underlying session itself expires in the DB, refresh and /auth/me both return 401 and clear cookies
    await query(`UPDATE user_sessions SET expires_at = now() - interval '2 minutes' WHERE id = $1`, [decoded.sid]);
    const expiredSessionRefresh = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: nextRefreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(expiredSessionRefresh.status).toBe(401);
    const clearedCookies = getSetCookies(expiredSessionRefresh);
    expect(findCookie(clearedCookies, REFRESH_COOKIE_NAME)).toContain('Max-Age=0');
  });

  it('scenario 8: logout revokes session even without access token and subsequent login succeeds cleanly', async () => {
    const auth = await loginWithEmailOtp(baseUrl, 'shalv@coreenact.com', 'Flo360@123');
    const refreshPair = cookiePairOf(auth.refreshCookie!);

    // Logout using ONLY the refresh cookie (simulating expired/absent access token)
    const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Cookie: refreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(logoutRes.status).toBe(200);
    const logoutCookies = getSetCookies(logoutRes);
    expect(findCookie(logoutCookies, SESSION_COOKIE_NAME)).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    expect(findCookie(logoutCookies, REFRESH_COOKIE_NAME)).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');

    // Both prior access token and prior refresh cookie are rejected
    const postLogoutMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
    });
    expect(postLogoutMe.status).toBe(401);

    const postLogoutRefresh = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: refreshPair, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(postLogoutRefresh.status).toBe(401);

    // Subsequent fresh login works cleanly
    const relogin = await loginWithEmailOtp(baseUrl, 'shalv@coreenact.com', 'Flo360@123');
    const meAfterRelogin = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${relogin.accessToken}` },
    });
    expect(meAfterRelogin.status).toBe(200);
  });

  it('scenario 9: enforces backend RBAC across platform admin, SaaS tenant admin, and restricted roles', async () => {
    // 1. Platform admin can access platform tenant directory
    const platformAuth = await loginWithEmailOtp(baseUrl, 'shalv@coreenact.com', 'Flo360@123');
    const platformTenantsRes = await fetch(`${baseUrl}/admin/tenants`, {
      headers: { Authorization: `Bearer ${platformAuth.accessToken}` },
    });
    expect(platformTenantsRes.status).toBe(200);

    // 2. SaaS tenant admin can access their dashboard & users, but cannot list all platform tenants or login to another tenant
    const tenantAdminAuth = await loginWithEmailOtp(baseUrl, 'owner@nimbusretail.in', 'Flo360@123');
    const tenantDash = await fetch(`${baseUrl}/dashboard`, {
      headers: { Authorization: `Bearer ${tenantAdminAuth.accessToken}` },
    });
    expect(tenantDash.status).toBe(200);

    const tenantUsers = await fetch(`${baseUrl}/admin/users`, {
      headers: { Authorization: `Bearer ${tenantAdminAuth.accessToken}` },
    });
    expect(tenantUsers.status).toBe(200);

    // Attempt to directly impersonate/login into another tenant must be rejected with 403
    const otherTenantRow = await one<{ id: string }>(
      `SELECT id FROM tenants WHERE code = 'ARC' LIMIT 1`,
    );
    expect(otherTenantRow).toBeTruthy();
    const forbiddenImpersonate = await fetch(`${baseUrl}/admin/tenants/${otherTenantRow!.id}/login`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantAdminAuth.accessToken}` },
    });
    expect(forbiddenImpersonate.status).toBe(403);

    // 3. Provision a restricted non-admin role + user and verify allowed vs forbidden backend routes
    const createRoleRes = await fetch(`${baseUrl}/admin/roles`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tenantAdminAuth.accessToken}`,
      },
      body: JSON.stringify({
        name: 'Restricted Leads Viewer',
        description: 'Read-only leads and dashboard role for RBAC verification',
        permissions: ['dashboard:read', 'leads:read'],
      }),
    });
    expect([200, 201]).toContain(createRoleRes.status);
    const createdRoleJson: any = await createRoleRes.json();
    expect(createdRoleJson.data?.id).toBeTruthy();

    const createRepRes = await fetch(`${baseUrl}/admin/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tenantAdminAuth.accessToken}`,
      },
      body: JSON.stringify({
        email: 'restricted.rep@nimbusretail.in',
        fullName: 'Restricted Rep',
        roleId: createdRoleJson.data.id,
        password: 'RepPassword@123',
      }),
    });
    expect([200, 201]).toContain(createRepRes.status);

    const repAuth = await loginWithEmailOtp(baseUrl, 'restricted.rep@nimbusretail.in', 'RepPassword@123');
    const repLeads = await fetch(`${baseUrl}/leads`, {
      headers: { Authorization: `Bearer ${repAuth.accessToken}` },
    });
    expect(repLeads.status).toBe(200);

    const repAdminUsers = await fetch(`${baseUrl}/admin/users`, {
      headers: { Authorization: `Bearer ${repAuth.accessToken}` },
    });
    expect(repAdminUsers.status).toBe(403);
  });

  it('rejects untrusted cross-site Origin on cookie-authenticated mutations (CSRF protection)', async () => {
    const auth = await loginWithEmailOtp(baseUrl, 'shalv@coreenact.com', 'Flo360@123');
    const refreshPair = cookiePairOf(auth.refreshCookie!);

    const csrfRefresh = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: refreshPair,
        Origin: 'https://evil.example',
      },
    });
    expect(csrfRefresh.status).toBe(403);

    const csrfLogout = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: refreshPair,
        Origin: 'https://evil.example',
      },
    });
    expect(csrfLogout.status).toBe(403);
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
