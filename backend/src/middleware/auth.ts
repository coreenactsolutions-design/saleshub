import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { getDbMode, one, query } from '../db';
import { can } from '../core/permissions';
import { forbidden, unauthorized } from '../core/http';

export interface AuthContext {
  userId: string;
  userName: string;
  email: string;
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  tenantMode: 'internal' | 'saas';
  tenantStateCode: string;
  roleCode: string;
  roleName: string;
  permissions: string[];
  isPlatformAdmin: boolean;
  entitlements: string[];
  sessionId?: string;
  authMethod?: 'session' | 'api_token';
  tokenId?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ctx: AuthContext;
    }
  }
}

export const SESSION_COOKIE_NAME = 'flo360_session';
export const REFRESH_COOKIE_NAME = 'flo360_refresh';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export interface TokenPayload {
  sub: string;
  tenantId: string;
  sid?: string;
  tv?: number;
  type?: 'access' | 'mfa_challenge';
  purpose?: string;
  otpDigest?: string;
  jti?: string;
}

export function parseDurationMs(raw: string, fallbackMs: number): number {
  const m = /^(\d+)\s*([smhd])$/i.exec(raw.trim());
  if (!m) return fallbackMs;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
  return n * mult;
}

export function getAccessTokenTtlMs(): number {
  return parseDurationMs(config.jwtAccessExpiresIn, 15 * 60 * 1000);
}

export function getRefreshTokenTtlMs(): number {
  return parseDurationMs(config.jwtRefreshExpiresIn, 7 * 24 * 60 * 60 * 1000);
}

export function signToken(payload: TokenPayload) {
  return jwt.sign(
    {
      ...payload,
      type: payload.purpose === 'mfa_challenge' ? 'mfa_challenge' : 'access',
      jti: payload.jti ?? crypto.randomUUID(),
    },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: config.jwtAccessExpiresIn,
    } as jwt.SignOptions,
  );
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as TokenPayload;
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization ?? '';
  if (header.startsWith('Bearer ')) {
    const bearer = header.slice(7).trim();
    if (bearer) return bearer;
  }
  return null;
}

export function extractTokenFromRequest(req: Request): string | null {
  const bearer = extractBearerToken(req);
  if (bearer) return bearer;
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME] || null;
}

export function extractRefreshTokenFromRequest(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[REFRESH_COOKIE_NAME];
  return raw && raw.length >= 32 ? raw : null;
}

export function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const fwdProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  if (fwdProto === 'https') return true;
  const origin = String(req.headers.origin ?? '');
  if (origin.startsWith('https://')) return true;
  const referer = String(req.headers.referer ?? '');
  return referer.startsWith('https://');
}

function formatCookieHeader(
  name: string,
  value: string,
  opts: { path: string; maxAgeMs?: number; clear?: boolean; secure: boolean },
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${opts.path}`, 'HttpOnly'];
  if (opts.clear) {
    parts.push('Max-Age=0');
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  } else if (typeof opts.maxAgeMs === 'number') {
    const maxAgeSec = Math.max(0, Math.floor(opts.maxAgeMs / 1000));
    parts.push(`Max-Age=${maxAgeSec}`);
    parts.push(`Expires=${new Date(Date.now() + opts.maxAgeMs).toUTCString()}`);
  }
  if (opts.secure) {
    parts.push('SameSite=None');
    parts.push('Secure');
    parts.push('Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function setSessionCookie(req: Request, res: Response, token: string) {
  const secure = isSecureRequest(req);
  res.append(
    'Set-Cookie',
    formatCookieHeader(SESSION_COOKIE_NAME, token, {
      path: '/',
      maxAgeMs: getAccessTokenTtlMs(),
      secure,
    }),
  );
}

export function setRefreshCookie(req: Request, res: Response, refreshToken: string) {
  const secure = isSecureRequest(req);
  res.append(
    'Set-Cookie',
    formatCookieHeader(REFRESH_COOKIE_NAME, refreshToken, {
      path: REFRESH_COOKIE_PATH,
      maxAgeMs: getRefreshTokenTtlMs(),
      secure,
    }),
  );
}

export function setAuthCookies(req: Request, res: Response, accessToken: string, refreshToken?: string | null) {
  setSessionCookie(req, res, accessToken);
  if (refreshToken) {
    setRefreshCookie(req, res, refreshToken);
  }
}

export function clearSessionCookie(req: Request, res: Response) {
  const secure = isSecureRequest(req);
  res.append(
    'Set-Cookie',
    formatCookieHeader(SESSION_COOKIE_NAME, '', {
      path: '/',
      clear: true,
      secure,
    }),
  );
  res.append(
    'Set-Cookie',
    formatCookieHeader(REFRESH_COOKIE_NAME, '', {
      path: REFRESH_COOKIE_PATH,
      clear: true,
      secure,
    }),
  );
}

function isTrustedOrigin(req: Request, originHeader: string): boolean {
  const normalizedOrigin = originHeader.trim().replace(/\/$/, '');
  if (!normalizedOrigin) return true;
  try {
    const parsed = new URL(normalizedOrigin);
    const reqHost = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (reqHost && parsed.host.toLowerCase() === reqHost) return true;
    const configured = [
      config.webOrigin,
      config.appUrl,
      ...(process.env.CORS_ORIGINS ?? '').split(','),
    ]
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean);
    if (configured.includes(normalizedOrigin)) return true;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalizedOrigin)) return true;
    if (/^https:\/\/[a-z0-9.-]+\.(run|vercel)\.app$/i.test(normalizedOrigin)) return true;
    return false;
  } catch {
    return false;
  }
}

export function assertCsrfForCookieRequest(req: Request) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  // Bearer-authenticated API requests are immune to ambient cookie CSRF.
  if (extractBearerToken(req)) return;
  const origin = String(req.headers.origin ?? '').trim();
  const referer = String(req.headers.referer ?? '').trim();
  const hasCustomHeader = Boolean(req.headers['x-requested-with']);
  if (origin && !isTrustedOrigin(req, origin)) {
    throw forbidden('Cross-site request origin is not permitted.');
  }
  if (!origin && referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!isTrustedOrigin(req, refOrigin)) {
        throw forbidden('Cross-site request origin is not permitted.');
      }
    } catch (err) {
      if ((err as { status?: number })?.status === 403) throw err;
    }
  }
  const secFetchSite = String(req.headers['sec-fetch-site'] ?? '').toLowerCase();
  if (secFetchSite === 'cross-site' && !hasCustomHeader && (!origin || !isTrustedOrigin(req, origin))) {
    throw forbidden('Cross-site cookie mutation rejected.');
  }
}

const SCOPE_PERMISSION_MAP: Record<string, string[]> = {
  'read:crm': [
    'dashboard:read', 'leads:read', 'accounts:read', 'contacts:read', 'opportunities:read',
    'tasks:read', 'tasks:view_team', 'tasks:view_all', 'activities:read', 'products:read',
    'quotations:read', 'orders:read', 'invoices:read', 'payments:read', 'projects:read',
    'tickets:read', 'contracts:read', 'campaigns:read', 'partners:read', 'reports:read',
  ],
  'write:tasks': ['tasks:read', 'tasks:write', 'tasks:assign', 'activities:read', 'activities:write'],
  'write:leads': ['leads:read', 'leads:write', 'leads:assign', 'contacts:read', 'contacts:write', 'accounts:read', 'opportunities:read', 'opportunities:write'],
  'read:reports': ['dashboard:read', 'reports:read', 'reports:export'],
  'admin:all': ['*'],
};

export function narrowPermissionsForTokenScopes(rolePermissions: string[], tokenScopes: string[]): string[] {
  if (!Array.isArray(tokenScopes) || tokenScopes.length === 0) return [];
  if (tokenScopes.includes('*') || tokenScopes.includes('admin:all')) {
    return rolePermissions;
  }

  const allowedCandidates = new Set<string>();
  for (const scope of tokenScopes) {
    if (scope === 'read:*' || scope === 'read:all') {
      for (const p of rolePermissions) {
        if (p === '*') allowedCandidates.add('*:read');
        else if (p.endsWith(':read') || p.endsWith(':*')) {
          allowedCandidates.add(p.endsWith(':*') ? `${p.split(':')[0]}:read` : p);
        }
      }
      continue;
    }
    const mapped = SCOPE_PERMISSION_MAP[scope];
    if (mapped) {
      mapped.forEach((p) => allowedCandidates.add(p));
    } else if (scope.includes(':')) {
      allowedCandidates.add(scope);
    }
  }

  const effective: string[] = [];
  for (const cand of allowedCandidates) {
    if (can(rolePermissions, cand)) {
      effective.push(cand);
    }
  }
  return effective;
}

export async function loadContext(userId: string, tenantId: string): Promise<AuthContext | null> {
  const row = await one<{
    id: string; full_name: string; email: string; is_platform_admin: boolean;
    tenant_id: string; code: string; name: string; mode: 'internal' | 'saas'; state_code: string;
    role_code: string; role_name: string; permissions: string[]; modules: string[] | null;
  }>(
    `SELECT u.id, u.full_name, u.email, u.is_platform_admin,
            t.id AS tenant_id, t.code, t.name, t.mode, t.state_code,
            r.code AS role_code, r.name AS role_name, r.permissions,
            s.modules
       FROM users u
       JOIN tenant_users tu ON tu.user_id = u.id AND tu.status <> 'disabled'
       JOIN tenants t ON t.id = tu.tenant_id
       JOIN roles r ON r.id = tu.role_id
       LEFT JOIN subscriptions s ON s.tenant_id = t.id
      WHERE u.id = $1 AND t.id = $2 AND u.status = 'active' AND t.status <> 'suspended'`,
    [userId, tenantId],
  );
  if (row) {
    return {
      userId: row.id,
      userName: row.full_name,
      email: row.email,
      tenantId: row.tenant_id,
      tenantCode: row.code,
      tenantName: row.name,
      tenantMode: row.mode,
      tenantStateCode: row.state_code,
      roleCode: row.role_code,
      roleName: row.role_name,
      permissions: row.permissions ?? [],
      isPlatformAdmin: row.is_platform_admin,
      entitlements: row.modules ?? [],
    };
  }

  // Platform administrators can directly access any non-suspended tenant without a tenant_users row.
  const adminRow = await one<{
    id: string; full_name: string; email: string; is_platform_admin: boolean;
    tenant_id: string; code: string; name: string; mode: 'internal' | 'saas'; state_code: string;
    modules: string[] | null;
  }>(
    `SELECT u.id, u.full_name, u.email, u.is_platform_admin,
            t.id AS tenant_id, t.code, t.name, t.mode, t.state_code,
            s.modules
       FROM users u
       JOIN tenants t ON t.id = $2
       LEFT JOIN subscriptions s ON s.tenant_id = t.id
      WHERE u.id = $1 AND u.status = 'active' AND u.is_platform_admin = true AND t.status <> 'suspended'`,
    [userId, tenantId],
  );
  if (!adminRow) return null;
  return {
    userId: adminRow.id,
    userName: adminRow.full_name,
    email: adminRow.email,
    tenantId: adminRow.tenant_id,
    tenantCode: adminRow.code,
    tenantName: adminRow.name,
    tenantMode: adminRow.mode,
    tenantStateCode: adminRow.state_code,
    roleCode: 'platform_admin',
    roleName: 'Platform Administrator',
    permissions: ['*'],
    isPlatformAdmin: true,
    entitlements: adminRow.modules ?? [],
  };
}

const LAST_SEEN_TOUCH_INTERVAL_MS = 5 * 60 * 1000;
const lastSeenTouchMap = new Map<string, number>();

function shouldTouchLastSeen(key: string): boolean {
  const now = Date.now();
  const prev = lastSeenTouchMap.get(key);
  if (prev !== undefined && now - prev < LAST_SEEN_TOUCH_INTERVAL_MS) {
    return false;
  }
  if (lastSeenTouchMap.size > 2000) {
    lastSeenTouchMap.clear();
  }
  lastSeenTouchMap.set(key, now);
  return true;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    assertCsrfForCookieRequest(req);
    const token = extractTokenFromRequest(req);
    if (!token) throw unauthorized();

    if (token.startsWith('flo_pat_')) {
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const pat = await one<{
        id: string; user_id: string; tenant_id: string; scopes: string[];
        expires_at: string | null; revoked_at: string | null; user_status: string;
      }>(
        `SELECT t.id, t.user_id, t.tenant_id, t.scopes, t.expires_at, t.revoked_at, u.status AS user_status
           FROM user_api_tokens t
           JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = $1`,
        [tokenHash],
      );
      if (!pat || pat.revoked_at || pat.user_status !== 'active') {
        throw unauthorized('API token is invalid or has been revoked.');
      }
      if (pat.expires_at && new Date(pat.expires_at).getTime() <= Date.now()) {
        throw unauthorized('API token has expired.');
      }
      const ctx = await loadContext(pat.user_id, pat.tenant_id);
      if (!ctx) throw unauthorized('Your access to this workspace has been removed.');
      ctx.permissions = narrowPermissionsForTokenScopes(ctx.permissions, pat.scopes ?? []);
      ctx.authMethod = 'api_token';
      ctx.tokenId = pat.id;
      if (shouldTouchLastSeen(`pat:${pat.id}`)) {
        void query(
          `UPDATE user_api_tokens SET last_used_at = now()
            WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '60 seconds')`,
          [pat.id],
        ).catch(() => undefined);
      }
      req.ctx = ctx;
      return next();
    }

    let decoded: TokenPayload;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      throw unauthorized('Your session has expired. Please sign in again.');
    }

    if (decoded.purpose === 'mfa_challenge' || decoded.type === 'mfa_challenge') {
      throw unauthorized('Complete multi-factor authentication first.');
    }
    if ((decoded as any).type === 'portal') {
      // Customer-portal tokens must never unlock staff endpoints.
      throw unauthorized('Customer portal sessions cannot access staff APIs.');
    }

    const overrideHeader = req.headers['x-tenant-id'];
    const overrideTenantId = typeof overrideHeader === 'string' && overrideHeader ? overrideHeader : null;

    type VerifyRow = {
      token_version: number;
      is_platform_admin: boolean;
      sess_id?: string | null;
      sess_revoked?: boolean | null;
      sess_expired?: boolean | null;
    };

    const verifyPromise: Promise<VerifyRow | null> = decoded.sid
      ? one<VerifyRow>(
          `SELECT u.token_version, u.is_platform_admin,
                  s.id AS sess_id, s.is_revoked AS sess_revoked, (s.expires_at <= now()) AS sess_expired
             FROM users u
             LEFT JOIN user_sessions s ON s.id = $2 AND s.user_id = u.id
            WHERE u.id = $1 AND u.status = 'active'`,
          [decoded.sub, decoded.sid],
        )
      : decoded.tv !== undefined || overrideTenantId
        ? one<VerifyRow>(
            `SELECT token_version, is_platform_admin FROM users WHERE id = $1 AND status = 'active'`,
            [decoded.sub],
          )
        : Promise.resolve(null);

    // When no x-tenant-id override is present (99%+ of requests), load auth context in parallel
    const [checkRow, parallelCtx] = overrideTenantId
      ? [await verifyPromise, null]
      : await Promise.all([verifyPromise, loadContext(decoded.sub, decoded.tenantId)]);

    if (decoded.tv !== undefined) {
      if (!checkRow || Number(checkRow.token_version ?? 1) !== Number(decoded.tv)) {
        throw unauthorized('Your session is no longer valid. Please sign in again.');
      }
    }

    if (decoded.sid) {
      if (!checkRow) {
        throw unauthorized('Your session is no longer valid. Please sign in again.');
      }
      if (checkRow.sess_id) {
        if (checkRow.sess_revoked || checkRow.sess_expired) {
          throw unauthorized('Your session has been signed out or expired. Please sign in again.');
        }
        if (shouldTouchLastSeen(`sess:${decoded.sid}`)) {
          void query(
            `UPDATE user_sessions SET last_seen_at = now()
              WHERE id = $1 AND last_seen_at < now() - interval '60 seconds'`,
            [decoded.sid],
          ).catch(() => undefined);
        }
      } else {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded.sid);
        if (getDbMode() === 'pglite' && isUuid) {
          // On serverless platforms running ephemeral embedded PGlite, a concurrent request
          // can hit a fresh instance that does not yet have the session row created on another
          // instance. The JWT signature, expiry, and user token_version are already verified above.
          await query(
            `INSERT INTO user_sessions (id, user_id, tenant_id, device_name, user_agent)
             VALUES ($1, $2, $3, 'Web Browser', $4)
             ON CONFLICT (id) DO NOTHING`,
            [
              decoded.sid,
              decoded.sub,
              decoded.tenantId,
              String(req.headers['user-agent'] ?? '').slice(0, 300),
            ],
          ).catch(() => undefined);
        } else {
          throw unauthorized('Your session has been signed out or expired. Please sign in again.');
        }
      }
    }

    let ctx = parallelCtx;
    if (overrideTenantId) {
      const targetTenantId = checkRow?.is_platform_admin ? overrideTenantId : decoded.tenantId;
      ctx = await loadContext(decoded.sub, targetTenantId);
    }
    if (!ctx) throw unauthorized('Your access to this workspace has been removed.');
    ctx.sessionId = decoded.sid;
    ctx.authMethod = 'session';
    req.ctx = ctx;
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permission: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.ctx) return next(unauthorized());
    if (!can(req.ctx.permissions, permission)) {
      return next(forbidden(`Missing permission: ${permission}`));
    }
    next();
  };
}

export function requireAnyPermission(...permissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.ctx) return next(unauthorized());
    if (!permissions.some((p) => can(req.ctx.permissions, p))) {
      return next(forbidden(`Missing permission: ${permissions.join(' or ')}`));
    }
    next();
  };
}

export function requireModule(moduleKey: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.ctx) return next(unauthorized());
    if (req.ctx.tenantMode === 'internal') return next();
    if (req.ctx.entitlements.length > 0 && !req.ctx.entitlements.includes(moduleKey)) {
      return next(forbidden(`Your current plan does not include the "${moduleKey}" module.`));
    }
    next();
  };
}
