import { Request, Response, Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { asyncHandler, badRequest, conflict, unauthorized } from '../core/http';
import { getDbMode, one, query, withTransaction } from '../db';
import {
  assertCsrfForCookieRequest,
  AuthContext,
  authenticate,
  clearSessionCookie,
  extractRefreshTokenFromRequest,
  extractTokenFromRequest,
  generateRefreshToken,
  getAccessTokenTtlMs,
  getRefreshTokenTtlMs,
  hashRefreshToken,
  loadContext,
  setAuthCookies,
  setSessionCookie,
  signToken,
  TokenPayload,
  verifyAccessToken,
} from '../middleware/auth';
import { config } from '../config';
import { MODULES } from '../core/permissions';
import { getDbPlanSpec } from '../core/plans';
import { isSmtpConfigured, sendAdminApprovalRequestEmail, sendMfaCodeEmail, sendPasswordResetEmail } from '../core/mailer';
import { recordAudit } from '../core/audit';

const router = Router();

router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  next();
});

function parseUserAgent(uaRaw?: string | string[]) {
  const ua = Array.isArray(uaRaw) ? uaRaw[0] ?? '' : uaRaw ?? '';
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Apple Safari';
  else if (/curl\//i.test(ua)) browser = 'CLI / API Client';

  let os = 'Desktop';
  if (/iPhone|iPad/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const deviceName = `${browser} on ${os}`;
  return { deviceName, browser, os, userAgent: ua.slice(0, 300) };
}

function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd?.split(',')[0];
  return (raw ?? req.ip ?? '127.0.0.1').trim().slice(0, 64);
}

async function createUserSession(
  userId: string,
  tenantId: string,
  tokenVersion: number,
  req: Request,
): Promise<{ sid: string; refreshToken: string }> {
  const ua = parseUserAgent(req.headers['user-agent']);
  const ip = clientIp(req);
  const refreshToken = generateRefreshToken();
  const refreshHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + getRefreshTokenTtlMs()).toISOString();
  const sess = await one<{ id: string }>(
    `INSERT INTO user_sessions
       (user_id, tenant_id, device_name, browser, os, user_agent, ip_address, expires_at, refresh_token_hash, token_version)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING id`,
    [userId, tenantId, ua.deviceName, ua.browser, ua.os, ua.userAgent, ip, expiresAt, refreshHash, tokenVersion],
  );
  return { sid: sess!.id, refreshToken };
}

async function memberships(userId: string) {
  return query<{
    id: string; code: string; name: string; mode: string; plan: string;
    role_name: string; role_code: string; logo_initials: string | null; brand_color: string | null;
  }>(
    `SELECT t.id, t.code, t.name, t.mode, t.plan, r.name AS role_name, r.code AS role_code,
            t.logo_initials, t.brand_color
       FROM tenant_users tu
       JOIN tenants t ON t.id = tu.tenant_id
       JOIN roles r ON r.id = tu.role_id
      WHERE tu.user_id = $1 AND tu.status <> 'disabled' AND t.status <> 'suspended'
      ORDER BY CASE WHEN t.mode = 'internal' THEN 0 ELSE 1 END, t.name`,
    [userId],
  );
}

async function accessibleTenants(userId: string, isPlatformAdmin: boolean) {
  if (!isPlatformAdmin) return memberships(userId);
  return query<{
    id: string; code: string; name: string; mode: string; plan: string;
    role_name: string; role_code: string; logo_initials: string | null; brand_color: string | null;
  }>(
    `SELECT t.id, t.code, t.name, t.mode, t.plan,
            COALESCE(r.name, 'Platform Administrator') AS role_name,
            COALESCE(r.code, 'platform_admin') AS role_code,
            t.logo_initials, t.brand_color
       FROM tenants t
       LEFT JOIN tenant_users tu ON tu.tenant_id = t.id AND tu.user_id = $1 AND tu.status <> 'disabled'
       LEFT JOIN roles r ON r.id = tu.role_id
      WHERE t.status <> 'suspended'
      ORDER BY CASE WHEN t.mode = 'internal' THEN 0 ELSE 1 END, t.name`,
    [userId],
  );
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  const shown = local.slice(0, Math.min(2, local.length));
  return `${shown}${'*'.repeat(Math.max(2, local.length - shown.length))}@${domain}`;
}

function computeOtpChallengeDigest(userId: string, code: string, nonce: string): string {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`mfa-email:${userId}:${nonce}:${code}`)
    .digest('hex');
}

async function issueEmailMfaCode(user: { id: string; email: string; full_name: string }) {
  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');

  await withTransaction(async (client) => {
    await client.query(
      'UPDATE mfa_email_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
      [user.id],
    );
    await client.query(
      `INSERT INTO mfa_email_codes (user_id, code_hash, expires_at)
       VALUES ($1, $2, now() + interval '10 minutes')`,
      [user.id, codeHash],
    );
  });

  const emailSent = await sendMfaCodeEmail({
    to: user.email,
    fullName: user.full_name,
    code,
  });

  return {
    code,
    publicMeta: {
      delivery_email_masked: maskEmail(user.email),
      ...(config.demoMode && !isSmtpConfigured() ? { demo_mfa_code: code, emailSent } : {}),
    },
  };
}

async function buildMfaChallengeResponse<T extends { id: string }>(
  user: {
    id: string;
    full_name: string;
    email: string;
    token_version: number;
  },
  chosen: T,
  tenants: T[],
) {
  const emailIssued = await issueEmailMfaCode(user);
  const nonce = crypto.randomBytes(12).toString('hex');
  const challengeToken = jwt.sign(
    {
      sub: user.id,
      tenantId: chosen.id,
      tv: user.token_version,
      type: 'mfa_challenge',
      purpose: 'mfa_challenge',
      jti: nonce,
      otpDigest: computeOtpChallengeDigest(user.id, emailIssued.code, nonce),
    },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: '10m' },
  );
  return {
    mfa_required: true as const,
    mfa_method: 'email' as const,
    challenge_token: challengeToken,
    user: { id: user.id, name: user.full_name, email: user.email },
    tenant: chosen,
    tenants,
    ...emailIssued.publicMeta,
  };
}

/**
 * Finishes a sign-in: creates the server-side session, sets the auth cookies and returns the
 * token payload. Shared by the Email-OTP path and the password-only fallback used when no mail
 * transport is configured.
 */
async function issueSessionResponse(
  req: Request,
  res: Response,
  user: { id: string; full_name: string; email: string; token_version: number },
  chosen: any,
  tenants: any[],
  opts: { action: string; summary: string },
) {
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  const { sid, refreshToken } = await createUserSession(user.id, chosen.id, user.token_version, req);
  await recordAudit({
    tenantId: chosen.id,
    userId: user.id,
    userName: user.full_name,
    entity: 'auth',
    entityId: sid,
    action: opts.action,
    summary: opts.summary,
    ip: clientIp(req),
  });

  const token = signToken({ sub: user.id, tenantId: chosen.id, sid, tv: user.token_version });
  setAuthCookies(req, res, token, refreshToken);
  const ctx = await loadContext(user.id, chosen.id);
  const me = ctx ? await buildMePayload(ctx) : null;
  return res.json({
    data: {
      token,
      access_token: token,
      expires_in: Math.floor(getAccessTokenTtlMs() / 1000),
      user: { id: user.id, name: user.full_name, email: user.email },
      tenant: chosen,
      tenants,
      me,
    },
  });
}

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password, tenantId } = req.body ?? {};
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const rawPassword = String(password ?? '');
    if (!cleanEmail || !rawPassword) throw badRequest('Email and password are required');
    const user = await one<{
      id: string; password_hash: string; status: string; full_name: string; email: string;
      is_platform_admin: boolean; token_version: number;
      mfa_enabled: boolean; mfa_method: string | null; mfa_secret: string | null;
      failed_login_attempts: number; locked_until: string | null; must_change_password: boolean;
    }>(
      `SELECT id, password_hash, status, full_name, email, is_platform_admin,
              COALESCE(token_version, 1) AS token_version,
              COALESCE(mfa_enabled, false) AS mfa_enabled,
              mfa_method, mfa_secret,
              COALESCE(failed_login_attempts, 0) AS failed_login_attempts,
              locked_until::text AS locked_until,
              COALESCE(must_change_password, false) AS must_change_password
         FROM users WHERE lower(trim(email)) = $1`,
      [cleanEmail],
    );

    if (user?.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      throw unauthorized('This account is temporarily locked due to repeated failed sign-in attempts. Please contact your administrator or wait 30 minutes.');
    }

    const trimmedPassword = rawPassword.trim();
    let passwordOk = user ? await bcrypt.compare(rawPassword, user.password_hash) : false;
    if (user && !passwordOk && trimmedPassword && trimmedPassword !== rawPassword) {
      passwordOk = await bcrypt.compare(trimmedPassword, user.password_hash);
    }
    if (user && !passwordOk && config.demoMode) {
      const submitted = trimmedPassword || rawPassword;
      if (submitted === 'Flo360@123' && (await bcrypt.compare('Peoplehub@123', user.password_hash))) {
        const upgraded = await bcrypt.hash('Flo360@123', 10);
        await query('UPDATE users SET password_hash = $1 WHERE id = $2', [upgraded, user.id]);
        passwordOk = true;
      } else if (submitted === 'Peoplehub@123' && (await bcrypt.compare('Flo360@123', user.password_hash))) {
        passwordOk = true;
      }
    }
    if (!user) {
      const reg = await one<{ status: string }>(
        'SELECT status FROM demo_registrations WHERE lower(trim(email)) = $1 ORDER BY created_at DESC LIMIT 1',
        [cleanEmail],
      );
      if (reg?.status === 'pending') {
        throw unauthorized('Your live demo registration is currently awaiting Super Admin approval.');
      }
      if (reg?.status === 'rejected') {
        throw unauthorized('Your live demo registration was declined. Please contact an administrator.');
      }
      throw unauthorized('That email and password combination does not match our records.');
    }
    if (!passwordOk) {
      const nextAttempts = Number(user.failed_login_attempts ?? 0) + 1;
      const shouldLock = nextAttempts >= 5;
      await query(
        `UPDATE users
            SET failed_login_attempts = $2,
                locked_until = CASE WHEN $3::boolean THEN now() + interval '30 minutes' ELSE locked_until END
          WHERE id = $1`,
        [user.id, nextAttempts, shouldLock],
      ).catch(() => undefined);
      await query(
        `UPDATE user_profiles
            SET failed_login_attempts = $2,
                locked_until = CASE WHEN $3::boolean THEN now() + interval '30 minutes' ELSE locked_until END,
                account_status = CASE WHEN $3::boolean THEN 'locked' ELSE account_status END,
                updated_at = now()
          WHERE user_id = $1`,
        [user.id, nextAttempts, shouldLock],
      ).catch(() => undefined);
      if (shouldLock) {
        throw unauthorized('Account locked after 5 failed sign-in attempts. Contact your administrator to unlock.');
      }
      throw unauthorized('That email and password combination does not match our records.');
    }
    if (user.status !== 'active') throw unauthorized('This account has been disabled.');
    if ((user.failed_login_attempts ?? 0) > 0 || user.locked_until) {
      await query(`UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1`, [user.id]).catch(() => undefined);
      await query(
        `UPDATE user_profiles
            SET failed_login_attempts = 0, locked_until = NULL,
                account_status = CASE WHEN account_status = 'locked' THEN 'active' ELSE account_status END
          WHERE user_id = $1`,
        [user.id],
      ).catch(() => undefined);
    }
    const tenants = await accessibleTenants(user.id, user.is_platform_admin);
    if (tenants.length === 0) throw unauthorized('You are not a member of any workspace.');
    const chosen = tenantId ? tenants.find((t) => t.id === tenantId) ?? tenants[0] : tenants[0];

    // Email OTP needs a mail transport. Without SMTP (and without DEMO_MODE) the code can never
    // reach the user, so fall back to password-only sign-in instead of locking everybody out.
    if (!isSmtpConfigured() && !config.demoMode) {
      console.warn('[auth] SMTP is not configured — skipping email OTP, signing in with password only.');
      return issueSessionResponse(req, res, user, chosen, tenants, {
        action: 'login',
        summary: `Signed in to ${chosen.name} with password (email OTP unavailable: SMTP not configured)`,
      });
    }

    const challengePayload = await buildMfaChallengeResponse(user, chosen, tenants);
    return res.json({ data: challengePayload });
  }),
);

router.post(
  '/login/mfa/resend',
  asyncHandler(async (req, res) => {
    const { challengeToken } = req.body ?? {};
    if (!challengeToken) throw badRequest('MFA challenge token is required');

    let decoded: TokenPayload;
    try {
      decoded = jwt.verify(String(challengeToken), config.jwtSecret, { algorithms: ['HS256'] }) as TokenPayload;
    } catch {
      throw unauthorized('Your MFA challenge expired. Please sign in again.');
    }
    if (decoded.purpose !== 'mfa_challenge' || !decoded.sub) {
      throw unauthorized('Invalid MFA challenge token.');
    }

    const user = await one<{
      id: string; full_name: string; email: string; status: string;
      token_version: number;
    }>(
      `SELECT id, full_name, email, status,
              COALESCE(token_version, 1) AS token_version
         FROM users WHERE id = $1`,
      [decoded.sub],
    );
    if (!user || user.status !== 'active') throw unauthorized('This account is disabled or unavailable.');
    if (Number(user.token_version) !== Number(decoded.tv ?? 1)) {
      throw unauthorized('Session invalidated. Please sign in again.');
    }

    const emailIssued = await issueEmailMfaCode(user);
    const nonce = crypto.randomBytes(12).toString('hex');
    const nextChallengeToken = jwt.sign(
      {
        sub: user.id,
        tenantId: decoded.tenantId,
        tv: user.token_version,
        type: 'mfa_challenge',
        purpose: 'mfa_challenge',
        jti: nonce,
        otpDigest: computeOtpChallengeDigest(user.id, emailIssued.code, nonce),
      },
      config.jwtSecret,
      { algorithm: 'HS256', expiresIn: '10m' },
    );
    res.json({
      data: {
        ok: true,
        mfa_method: 'email',
        challenge_token: nextChallengeToken,
        ...emailIssued.publicMeta,
      },
    });
  }),
);

router.post(
  '/login/mfa',
  asyncHandler(async (req, res) => {
    const { challengeToken, code, tenantId } = req.body ?? {};
    if (!challengeToken || !code) {
      throw badRequest('MFA challenge token and verification code are required');
    }

    let decoded: TokenPayload;
    try {
      decoded = jwt.verify(String(challengeToken), config.jwtSecret, { algorithms: ['HS256'] }) as TokenPayload;
    } catch {
      throw unauthorized('Your MFA challenge expired. Please sign in again.');
    }
    if (decoded.purpose !== 'mfa_challenge' || !decoded.sub) {
      throw unauthorized('Invalid MFA challenge token.');
    }

    const user = await one<{
      id: string; full_name: string; email: string; status: string; is_platform_admin: boolean;
      token_version: number;
    }>(
      `SELECT id, full_name, email, status, is_platform_admin,
              COALESCE(token_version, 1) AS token_version
         FROM users WHERE id = $1`,
      [decoded.sub],
    );
    if (!user || user.status !== 'active') throw unauthorized('This account is disabled or unavailable.');
    if (Number(user.token_version) !== Number(decoded.tv ?? 1)) {
      throw unauthorized('Session invalidated. Please sign in again.');
    }

    const cleanEmailDigits = String(code).trim().replace(/\s+/g, '');
    let verified = false;
    let lockedOut = false;

    if (/^\d{6}$/.test(cleanEmailDigits)) {
      const codeHash = crypto.createHash('sha256').update(cleanEmailDigits).digest('hex');
      const checkResult = await withTransaction(async (client) => {
        const codeRes = await client.query<{ id: string; code_hash: string; attempts: number }>(
          `SELECT id, code_hash, COALESCE(attempts, 0) AS attempts
             FROM mfa_email_codes
            WHERE user_id = $1 AND used_at IS NULL AND expires_at > now()
            ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
          [user.id],
        );
        const row = codeRes.rows[0];
        if (!row) {
          // In ephemeral serverless PGlite mode, /login may have run on a different instance.
          // Verify against the server-keyed HMAC digest inside the signed short-lived challengeToken.
          if (getDbMode() === 'pglite' && decoded.otpDigest && decoded.jti) {
            const alreadyUsed = await client.query<{ id: string }>(
              `SELECT id FROM mfa_email_codes
                WHERE user_id = $1 AND code_hash = $2 AND used_at IS NOT NULL
                LIMIT 1`,
              [user.id, codeHash],
            );
            if (alreadyUsed.rows[0]) return { matched: false, locked: false };
            const expectedBuf = Buffer.from(decoded.otpDigest, 'hex');
            const actualBuf = Buffer.from(
              computeOtpChallengeDigest(user.id, cleanEmailDigits, decoded.jti),
              'hex',
            );
            if (
              expectedBuf.length === actualBuf.length &&
              crypto.timingSafeEqual(expectedBuf, actualBuf)
            ) {
              await client.query(
                `INSERT INTO mfa_email_codes (user_id, code_hash, expires_at, used_at)
                 VALUES ($1, $2, now() + interval '10 minutes', now())`,
                [user.id, codeHash],
              );
              return { matched: true, locked: false };
            }
          }
          return { matched: false, locked: false };
        }
        const expectedBuf = Buffer.from(row.code_hash, 'hex');
        const actualBuf = Buffer.from(codeHash, 'hex');
        const isEqual =
          expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
        if (isEqual) {
          await client.query(
            'UPDATE mfa_email_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
            [user.id],
          );
          return { matched: true, locked: false };
        }
        const nextAttempts = Number(row.attempts ?? 0) + 1;
        const invalidate = nextAttempts >= 5;
        await client.query(
          `UPDATE mfa_email_codes
              SET attempts = $2,
                  used_at = CASE WHEN $3 THEN now() ELSE used_at END
            WHERE id = $1`,
          [row.id, nextAttempts, invalidate],
        );
        return { matched: false, locked: invalidate };
      });
      verified = checkResult.matched;
      lockedOut = checkResult.locked;
    }

    if (!verified) {
      if (lockedOut) {
        throw unauthorized('Too many incorrect OTP attempts. Please request a new email OTP code.');
      }
      throw unauthorized('Invalid or expired email verification OTP.');
    }

    const tenants = await accessibleTenants(user.id, user.is_platform_admin);
    if (tenants.length === 0) throw unauthorized('You are not a member of any workspace.');
    const preferredTenantId = tenantId ?? decoded.tenantId;
    const chosen = preferredTenantId ? tenants.find((t) => t.id === preferredTenantId) ?? tenants[0] : tenants[0];

    return issueSessionResponse(req, res, user, chosen, tenants, {
      action: 'mfa_verified',
      summary: `Signed in to ${chosen.name} with Email OTP (${parseUserAgent(req.headers['user-agent']).deviceName})`,
    });
  }),
);

async function submitPendingRegistration(opts: {
  fullName: string;
  email: string;
  companyName: string;
  password: string;
  minPasswordLength: number;
  requestedPlan?: string;
  billingCycle?: string;
  phone?: string | null;
  teamSize?: string | null;
  focusArea?: string | null;
  notes?: string | null;
}) {
  const cleanName = opts.fullName.trim();
  const cleanEmail = opts.email.trim().toLowerCase();
  const cleanCompany = opts.companyName.trim();
  const cleanPass = opts.password;
  const planSpec = await getDbPlanSpec(opts.requestedPlan);
  const billingCycle = opts.billingCycle === 'monthly' ? 'monthly' : 'annual';

  if (!cleanName) throw badRequest('Full name is required');
  if (!cleanCompany) throw badRequest('Workspace / company name is required');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw badRequest('Please enter a valid work email address');
  }
  if (cleanPass.length < opts.minPasswordLength) {
    throw badRequest(`Password must be at least ${opts.minPasswordLength} characters`);
  }

  const existingUser = await one<{ id: string }>(
    'SELECT id FROM users WHERE lower(email) = lower($1)',
    [cleanEmail],
  );
  if (existingUser) {
    throw conflict('An account with this work email already exists. Please sign in.');
  }

  const existingPending = await one<{ id: string }>(
    `SELECT id FROM demo_registrations WHERE lower(email) = lower($1) AND status = 'pending'`,
    [cleanEmail],
  );
  if (existingPending) {
    throw conflict('Your request is already submitted and awaiting Super Admin approval.');
  }

  const hash = await bcrypt.hash(cleanPass, 10);
  const { reg, adminEmails } = await withTransaction(async (client) => {
    const regRes = await client.query(
      `INSERT INTO demo_registrations
         (full_name, email, phone, company_name, team_size, requested_plan, billing_cycle, focus_area, notes, password_hash, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending')
       RETURNING id, full_name, email, phone, company_name, team_size, requested_plan, billing_cycle, focus_area, notes, status, created_at`,
      [
        cleanName,
        cleanEmail,
        opts.phone ? opts.phone.trim() : null,
        cleanCompany,
        String(opts.teamSize ?? `${planSpec.seats} seats`),
        planSpec.code,
        billingCycle,
        opts.focusArea ? opts.focusArea.trim() : `${planSpec.name} Trial`,
        opts.notes ? opts.notes.trim() : null,
        hash,
      ],
    );
    const createdReg = regRes.rows[0];

    const admins = await client.query<{ user_id: string; tenant_id: string; email: string }>(
      `SELECT DISTINCT ON (u.id) u.id AS user_id, tu.tenant_id, u.email
         FROM users u
         JOIN tenant_users tu ON tu.user_id = u.id AND tu.status <> 'disabled'
         JOIN tenants t ON t.id = tu.tenant_id
        WHERE u.is_platform_admin = true AND u.status = 'active'
        ORDER BY u.id, CASE WHEN t.mode = 'internal' THEN 0 ELSE 1 END, tu.created_at ASC`,
    );
    for (const adm of admins.rows) {
      await client.query(
        `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
         VALUES ($1,$2,$3,$4,'info','/admin/registrations')`,
        [
          adm.tenant_id,
          adm.user_id,
          `New ${planSpec.name} trial / demo request`,
          `${cleanName} (${cleanCompany}) requested approval.`,
        ],
      );
    }

    if (admins.rows[0]) {
      await recordAudit(
        {
          tenantId: admins.rows[0].tenant_id,
          entity: 'registrations',
          entityId: createdReg.id,
          action: 'submit',
          summary: `${cleanName} (${cleanCompany}) applied for ${planSpec.name} trial / demo (pending approval)`,
          changes: { email: cleanEmail, requested_plan: planSpec.code, billing_cycle: billingCycle },
        },
        client,
      );
    }

    return {
      reg: createdReg,
      adminEmails: admins.rows.map((a) => a.email).filter(Boolean),
    };
  });

  // Await SMTP notification so serverless runtimes (Vercel) do not freeze before delivery
  await sendAdminApprovalRequestEmail({
    admins: adminEmails,
    fullName: cleanName,
    email: cleanEmail,
    companyName: cleanCompany,
    requestedPlan: planSpec.code,
    teamSize: reg.team_size,
    phone: reg.phone,
    notes: reg.notes,
  });

  return { ...reg, requiresApproval: true };
}

router.post(
  '/signup',
  asyncHandler(async (req, res) => {
    const { workspaceName, fullName, email, password, plan, billingCycle } = req.body ?? {};
    const data = await submitPendingRegistration({
      fullName: String(fullName ?? ''),
      email: String(email ?? ''),
      companyName: String(workspaceName ?? ''),
      password: String(password ?? ''),
      minPasswordLength: 8,
      requestedPlan: typeof plan === 'string' ? plan : 'growth',
      billingCycle: typeof billingCycle === 'string' ? billingCycle : 'annual',
    });
    res.status(201).json({ data });
  }),
);

router.post(
  '/register-demo',
  asyncHandler(async (req, res) => {
    const {
      fullName, email, phone, companyName, teamSize, focusArea, notes, password, plan, billingCycle,
    } = req.body ?? {};
    const data = await submitPendingRegistration({
      fullName: String(fullName ?? ''),
      email: String(email ?? ''),
      companyName: String(companyName ?? ''),
      password: String(password ?? ''),
      minPasswordLength: 6,
      requestedPlan: typeof plan === 'string' ? plan : 'growth',
      billingCycle: typeof billingCycle === 'string' ? billingCycle : 'annual',
      phone: phone ? String(phone) : null,
      teamSize: teamSize ? String(teamSize) : '25-100',
      focusArea: focusArea ? String(focusArea) : 'Pipeline & CRM',
      notes: notes ? String(notes) : null,
    });
    res.status(201).json({ data });
  }),
);

router.all('/demo-login', (_req, res) => {
  res.status(404).json({
    error: {
      code: 'not_found',
      message: 'Quick demo sign-in is disabled. Please sign in with email, password, and OTP.',
    },
  });
});

export async function buildMePayload(ctx: AuthContext) {
  const [tenant, subscription, unread, tenants, pendingReg, pendingAi, profileRow, workRow] = await Promise.all([
    one(
      `SELECT id, code, name, legal_name, mode, plan, gstin, pan, state_code, address_line1, city, state, pincode,
              logo_initials, brand_color, settings, status, currency, trial_ends_on
         FROM tenants WHERE id = $1`,
      [ctx.tenantId],
    ),
    one(
      'SELECT plan, modules, seats, seats_used, status, renews_on, mrr FROM subscriptions WHERE tenant_id = $1',
      [ctx.tenantId],
    ),
    ctx.isPlatformAdmin
      ? one<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM notifications
            WHERE ((tenant_id = $1 AND (user_id = $2 OR user_id IS NULL))
                   OR (user_id = $2 AND link = '/admin/registrations'))
              AND read_at IS NULL`,
          [ctx.tenantId, ctx.userId],
        )
      : one<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM notifications
            WHERE tenant_id = $1 AND (user_id = $2 OR user_id IS NULL) AND read_at IS NULL`,
          [ctx.tenantId, ctx.userId],
        ),
    accessibleTenants(ctx.userId, ctx.isPlatformAdmin),
    ctx.isPlatformAdmin
      ? one<{ count: string }>(`SELECT COUNT(*)::text AS count FROM demo_registrations WHERE status = 'pending'`)
      : Promise.resolve(null),
    one<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ai_actions WHERE tenant_id = $1 AND status = 'pending'`,
      [ctx.tenantId],
    ),
    one<{
      avatar_url: string | null; avatar_initials: string | null; phone: string | null; mobile: string | null;
      mfa_enabled: boolean; mfa_method: string | null; preferences: Record<string, unknown> | null;
      must_change_password: boolean;
    }>(
      `SELECT avatar_url, avatar_initials, phone, mobile, mfa_enabled, mfa_method, preferences,
              COALESCE(must_change_password, false) AS must_change_password
         FROM users WHERE id = $1`,
      [ctx.userId],
    ),
    one<{ title: string | null; department: string | null; employee_code: string | null }>(
      `SELECT title, department, employee_code
         FROM tenant_users WHERE tenant_id = $1 AND user_id = $2`,
      [ctx.tenantId, ctx.userId],
    ),
  ]);

  const rbacProfile = await one<{ user_code: string | null; account_status: string | null; must_change_password: boolean | null }>(
    `SELECT user_code, account_status, must_change_password FROM user_profiles WHERE tenant_id = $1 AND user_id = $2`,
    [ctx.tenantId, ctx.userId],
  ).catch(() => null);

  return {
    user: {
      id: ctx.userId,
      name: ctx.userName,
      email: ctx.email,
      is_platform_admin: ctx.isPlatformAdmin,
      role_code: ctx.roleCode,
      role_name: ctx.roleName,
      avatar_url: profileRow?.avatar_url ?? null,
      avatar_initials: profileRow?.avatar_initials ?? null,
      phone: profileRow?.phone ?? null,
      mobile: profileRow?.mobile ?? null,
      title: workRow?.title ?? ctx.roleName,
      department: workRow?.department ?? null,
      employee_code: workRow?.employee_code ?? null,
      user_code: rbacProfile?.user_code ?? null,
      account_status: rbacProfile?.account_status ?? 'active',
      must_change_password: Boolean(profileRow?.must_change_password || rbacProfile?.must_change_password),
      mfa_enabled: true,
      mfa_method: 'email',
      preferences: profileRow?.preferences ?? {},
    },
    tenant,
    subscription,
    permissions: ctx.permissions,
    entitlements: ctx.entitlements,
    module_catalogue: MODULES,
    unread_notifications: Number(unread?.count ?? 0),
    pending_registrations: Number(pendingReg?.count ?? 0),
    pending_ai_actions: Number(pendingAi?.count ?? 0),
    tenants,
  };
}

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const data = await buildMePayload(req.ctx);
    res.json({ data });
  }),
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    assertCsrfForCookieRequest(req);
    const rawRefresh = extractRefreshTokenFromRequest(req);

    if (rawRefresh) {
      const refreshHash = hashRefreshToken(rawRefresh);
      const sess = await one<{
        id: string;
        user_id: string;
        tenant_id: string;
        is_revoked: boolean;
        expired: boolean;
        refresh_token_hash: string | null;
        prev_refresh_token_hash: string | null;
        within_grace: boolean;
        session_token_version: number | null;
        user_status: string;
        user_token_version: number;
      }>(
        `SELECT s.id, s.user_id, s.tenant_id, s.is_revoked,
                (s.expires_at <= now()) AS expired,
                s.refresh_token_hash, s.prev_refresh_token_hash,
                (s.refresh_rotated_at IS NOT NULL AND s.refresh_rotated_at > now() - interval '30 seconds') AS within_grace,
                s.token_version AS session_token_version,
                u.status AS user_status,
                COALESCE(u.token_version, 1) AS user_token_version
           FROM user_sessions s
           JOIN users u ON u.id = s.user_id
          WHERE s.refresh_token_hash = $1 OR s.prev_refresh_token_hash = $1
          LIMIT 1`,
        [refreshHash],
      );

      if (
        !sess ||
        sess.is_revoked ||
        sess.expired ||
        sess.user_status !== 'active' ||
        (sess.session_token_version !== null && Number(sess.session_token_version) !== Number(sess.user_token_version))
      ) {
        clearSessionCookie(req, res);
        throw unauthorized('Your session has expired. Please sign in again.');
      }

      const matchedCurrent = sess.refresh_token_hash === refreshHash;
      if (!matchedCurrent && !sess.within_grace) {
        // Refresh token reused outside the concurrent multi-tab grace window: revoke the entire session.
        await query(
          `UPDATE user_sessions
              SET is_revoked = true,
                  revoked_at = now(),
                  refresh_token_hash = NULL,
                  prev_refresh_token_hash = NULL
            WHERE id = $1`,
          [sess.id],
        );
        clearSessionCookie(req, res);
        throw unauthorized('Your session was signed out for security. Please sign in again.');
      }

      const ctx = await loadContext(sess.user_id, sess.tenant_id);
      if (!ctx) {
        await query(
          `UPDATE user_sessions
              SET is_revoked = true,
                  revoked_at = now(),
                  refresh_token_hash = NULL,
                  prev_refresh_token_hash = NULL
            WHERE id = $1`,
          [sess.id],
        );
        clearSessionCookie(req, res);
        throw unauthorized('Your access to this workspace has been removed.');
      }

      const accessToken = signToken({
        sub: ctx.userId,
        tenantId: ctx.tenantId,
        sid: sess.id,
        tv: sess.user_token_version,
      });

      if (matchedCurrent) {
        const nextRefreshToken = generateRefreshToken();
        const nextRefreshHash = hashRefreshToken(nextRefreshToken);
        await query(
          `UPDATE user_sessions
              SET prev_refresh_token_hash = refresh_token_hash,
                  refresh_token_hash = $2,
                  refresh_rotated_at = now(),
                  last_seen_at = now(),
                  token_version = $3
            WHERE id = $1`,
          [sess.id, nextRefreshHash, sess.user_token_version],
        );
        setAuthCookies(req, res, accessToken, nextRefreshToken);
      } else {
        // Within 30-second concurrent multi-tab grace window: issue a fresh access token without
        // overwriting the newly rotated refresh hash or cookie.
        await query('UPDATE user_sessions SET last_seen_at = now() WHERE id = $1', [sess.id]).catch(() => undefined);
        setSessionCookie(req, res, accessToken);
      }

      const me = await buildMePayload(ctx);
      return res.json({
        data: {
          token: accessToken,
          access_token: accessToken,
          expires_in: Math.floor(getAccessTokenTtlMs() / 1000),
          me,
        },
      });
    }

    // Graceful one-time upgrade for pre-existing session cookies minted before refresh cookies existed.
    const legacyToken = extractTokenFromRequest(req);
    if (legacyToken && !legacyToken.startsWith('flo_pat_')) {
      try {
        const decoded = verifyAccessToken(legacyToken);
        if (decoded.purpose !== 'mfa_challenge' && decoded.type !== 'mfa_challenge' && decoded.sub && decoded.tenantId) {
          const userRow = await one<{ status: string; token_version: number }>(
            `SELECT status, COALESCE(token_version, 1) AS token_version FROM users WHERE id = $1`,
            [decoded.sub],
          );
          if (userRow && userRow.status === 'active' && (decoded.tv === undefined || Number(decoded.tv) === Number(userRow.token_version))) {
            let sid = decoded.sid;
            let sessionAllowed = true;
            if (sid) {
              const sess = await one<{ is_revoked: boolean; expired: boolean; refresh_token_hash: string | null }>(
                `SELECT is_revoked, (expires_at <= now()) AS expired, refresh_token_hash
                   FROM user_sessions
                  WHERE id = $1 AND user_id = $2`,
                [sid, decoded.sub],
              );
              if (!sess || sess.is_revoked || sess.expired || sess.refresh_token_hash) {
                sessionAllowed = false;
              }
            }
            const ctx = sessionAllowed ? await loadContext(decoded.sub, decoded.tenantId) : null;
            if (ctx) {
              let nextRefreshToken: string;
              if (sid) {
                nextRefreshToken = generateRefreshToken();
                const nextRefreshHash = hashRefreshToken(nextRefreshToken);
                const expiresAt = new Date(Date.now() + getRefreshTokenTtlMs()).toISOString();
                await query(
                  `UPDATE user_sessions
                      SET refresh_token_hash = $2,
                          token_version = $3,
                          expires_at = $4,
                          last_seen_at = now()
                    WHERE id = $1`,
                  [sid, nextRefreshHash, userRow.token_version, expiresAt],
                );
              } else {
                const created = await createUserSession(ctx.userId, ctx.tenantId, userRow.token_version, req);
                sid = created.sid;
                nextRefreshToken = created.refreshToken;
              }
              const nextAccessToken = signToken({
                sub: ctx.userId,
                tenantId: ctx.tenantId,
                sid,
                tv: userRow.token_version,
              });
              setAuthCookies(req, res, nextAccessToken, nextRefreshToken);
              const me = await buildMePayload(ctx);
              return res.json({
                data: {
                  token: nextAccessToken,
                  access_token: nextAccessToken,
                  expires_in: Math.floor(getAccessTokenTtlMs() / 1000),
                  me,
                },
              });
            }
          }
        }
      } catch {
        // Fall through to unauthorized below
      }
    }

    clearSessionCookie(req, res);
    throw unauthorized('Your session has expired. Please sign in again.');
  }),
);

router.post(
  '/switch-tenant',
  authenticate,
  asyncHandler(async (req, res) => {
    const { tenantId } = req.body ?? {};
    if (!tenantId) throw badRequest('tenantId is required');
    const ctx = await loadContext(req.ctx.userId, tenantId);
    if (!ctx) throw unauthorized('You do not have access to that workspace.');
    const userVer = await one<{ token_version: number }>(
      'SELECT COALESCE(token_version, 1) AS token_version FROM users WHERE id = $1',
      [ctx.userId],
    );
    const tokenVersion = userVer?.token_version ?? 1;
    let sid = req.ctx.sessionId;
    let refreshToken: string;
    if (sid) {
      refreshToken = generateRefreshToken();
      const refreshHash = hashRefreshToken(refreshToken);
      const expiresAt = new Date(Date.now() + getRefreshTokenTtlMs()).toISOString();
      await query(
        `UPDATE user_sessions
            SET tenant_id = $1,
                refresh_token_hash = $2,
                prev_refresh_token_hash = NULL,
                refresh_rotated_at = NULL,
                token_version = $3,
                expires_at = $4,
                last_seen_at = now()
          WHERE id = $5 AND user_id = $6`,
        [ctx.tenantId, refreshHash, tokenVersion, expiresAt, sid, ctx.userId],
      );
    } else {
      const created = await createUserSession(ctx.userId, ctx.tenantId, tokenVersion, req);
      sid = created.sid;
      refreshToken = created.refreshToken;
    }
    await recordAudit({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'auth',
      entityId: ctx.tenantId,
      action: 'switch_workspace',
      summary: `Switched workspace to ${ctx.tenantName}`,
      ip: clientIp(req),
    });
    const nextToken = signToken({ sub: ctx.userId, tenantId: ctx.tenantId, sid, tv: tokenVersion });
    setAuthCookies(req, res, nextToken, refreshToken);
    const me = await buildMePayload(ctx);
    res.json({
      data: {
        token: nextToken,
        access_token: nextToken,
        expires_in: Math.floor(getAccessTokenTtlMs() / 1000),
        tenant: { id: ctx.tenantId, name: ctx.tenantName, code: ctx.tenantCode },
        me,
      },
    });
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    assertCsrfForCookieRequest(req);
    let revokedUserId: string | null = null;
    let revokedTenantId: string | null = null;
    let revokedSid: string | null = null;

    const rawRefresh = extractRefreshTokenFromRequest(req);
    if (rawRefresh) {
      const refreshHash = hashRefreshToken(rawRefresh);
      const revoked = await one<{ id: string; user_id: string; tenant_id: string }>(
        `UPDATE user_sessions
            SET is_revoked = true,
                revoked_at = now(),
                refresh_token_hash = NULL,
                prev_refresh_token_hash = NULL
          WHERE refresh_token_hash = $1 OR prev_refresh_token_hash = $1
          RETURNING id, user_id, tenant_id`,
        [refreshHash],
      );
      if (revoked) {
        revokedSid = revoked.id;
        revokedUserId = revoked.user_id;
        revokedTenantId = revoked.tenant_id;
      }
    }

    const token = extractTokenFromRequest(req);
    if (token && !token.startsWith('flo_pat_')) {
      try {
        const decoded = jwt.verify(token, config.jwtSecret, {
          algorithms: ['HS256'],
          ignoreExpiration: true,
        }) as TokenPayload;
        if (decoded?.sub) {
          if (!revokedUserId) revokedUserId = decoded.sub;
          if (!revokedTenantId && decoded.tenantId) revokedTenantId = decoded.tenantId;
          if (!revokedSid && decoded.sid) revokedSid = decoded.sid;
          if (decoded.sid) {
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded.sid);
            if (isUuid && decoded.tenantId) {
              await query(
                `INSERT INTO user_sessions (id, user_id, tenant_id, is_revoked, revoked_at, refresh_token_hash, prev_refresh_token_hash)
                 VALUES ($1, $2, $3, true, now(), NULL, NULL)
                 ON CONFLICT (id) DO UPDATE
                   SET is_revoked = true,
                       revoked_at = now(),
                       refresh_token_hash = NULL,
                       prev_refresh_token_hash = NULL`,
                [decoded.sid, decoded.sub, decoded.tenantId],
              ).catch(async () => {
                await query(
                  `UPDATE user_sessions
                      SET is_revoked = true,
                          revoked_at = now(),
                          refresh_token_hash = NULL,
                          prev_refresh_token_hash = NULL
                    WHERE id = $1 AND user_id = $2`,
                  [decoded.sid, decoded.sub],
                );
              });
            } else {
              await query(
                `UPDATE user_sessions
                    SET is_revoked = true,
                        revoked_at = now(),
                        refresh_token_hash = NULL,
                        prev_refresh_token_hash = NULL
                  WHERE id = $1 AND user_id = $2`,
                [decoded.sid, decoded.sub],
              );
            }
          }
        }
      } catch {
        // Invalid token — still clear cookies cleanly
      }
    }

    if (revokedUserId && revokedTenantId) {
      const ctx = await loadContext(revokedUserId, revokedTenantId).catch(() => null);
      if (ctx) {
        await recordAudit({
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          userName: ctx.userName,
          entity: 'auth',
          entityId: revokedSid ?? ctx.userId,
          action: 'logout',
          summary: 'Signed out of active session',
          ip: clientIp(req),
        });
      }
    }

    clearSessionCookie(req, res);
    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/change-password',
  authenticate,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword, revokeOtherSessions } = req.body ?? {};
    if (!currentPassword || !newPassword) throw badRequest('Current and new password are required');
    if (String(newPassword).length < 8) throw badRequest('New password must be at least 8 characters');
    const user = await one<{ password_hash: string; token_version: number }>(
      'SELECT password_hash, COALESCE(token_version, 1) AS token_version FROM users WHERE id = $1',
      [req.ctx.userId],
    );
    if (!user || !(await bcrypt.compare(String(currentPassword), user.password_hash))) {
      throw badRequest('Current password is incorrect');
    }
    const hash = await bcrypt.hash(String(newPassword), 10);
    const updated = await one<{ token_version: number }>(
      `UPDATE users
          SET password_hash = $1,
              password_changed_at = now(),
              must_change_password = false,
              failed_login_attempts = 0,
              locked_until = NULL,
              token_version = COALESCE(token_version, 1) + 1
        WHERE id = $2
        RETURNING token_version`,
      [hash, req.ctx.userId],
    );
    await query(
      `UPDATE user_profiles
          SET must_change_password = false,
              account_status = 'active',
              failed_login_attempts = 0,
              locked_until = NULL,
              last_password_change_at = now(),
              updated_at = now()
        WHERE user_id = $1`,
      [req.ctx.userId],
    ).catch(() => undefined);
    const nextTokenVersion = updated?.token_version ?? (user.token_version + 1);
    let sid = req.ctx.sessionId;
    let refreshToken: string;

    if (revokeOtherSessions !== false) {
      if (sid) {
        await query(
          `UPDATE user_sessions
              SET is_revoked = true,
                  revoked_at = now(),
                  refresh_token_hash = NULL,
                  prev_refresh_token_hash = NULL
            WHERE user_id = $1 AND id <> $2 AND is_revoked = false`,
          [req.ctx.userId, sid],
        );
      } else {
        await query(
          `UPDATE user_sessions
              SET is_revoked = true,
                  revoked_at = now(),
                  refresh_token_hash = NULL,
                  prev_refresh_token_hash = NULL
            WHERE user_id = $1 AND is_revoked = false`,
          [req.ctx.userId],
        );
      }
    }

    if (sid) {
      refreshToken = generateRefreshToken();
      const refreshHash = hashRefreshToken(refreshToken);
      const expiresAt = new Date(Date.now() + getRefreshTokenTtlMs()).toISOString();
      await query(
        `UPDATE user_sessions
            SET refresh_token_hash = $2,
                prev_refresh_token_hash = NULL,
                refresh_rotated_at = NULL,
                token_version = $3,
                expires_at = $4,
                last_seen_at = now()
          WHERE id = $1 AND user_id = $5`,
        [sid, refreshHash, nextTokenVersion, expiresAt, req.ctx.userId],
      );
    } else {
      const created = await createUserSession(req.ctx.userId, req.ctx.tenantId, nextTokenVersion, req);
      sid = created.sid;
      refreshToken = created.refreshToken;
    }

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_security',
      entityId: req.ctx.userId,
      action: 'password_changed',
      summary: 'Updated account password and rotated session version',
      ip: clientIp(req),
    });

    const freshToken = signToken({
      sub: req.ctx.userId,
      tenantId: req.ctx.tenantId,
      sid,
      tv: nextTokenVersion,
    });
    setAuthCookies(req, res, freshToken, refreshToken);

    res.json({
      data: {
        ok: true,
        token: freshToken,
        access_token: freshToken,
        expires_in: Math.floor(getAccessTokenTtlMs() / 1000),
      },
    });
  }),
);

router.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const cleanEmail = String(req.body?.email ?? '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw badRequest('Please enter a valid work email address');
    }

    const user = await one<{
      id: string; full_name: string; email: string; recovery_email: string | null; status: string;
    }>(
      'SELECT id, full_name, email, recovery_email, status FROM users WHERE lower(email) = lower($1)',
      [cleanEmail],
    );

    const genericMessage = 'If an active account matches that email, a 6-digit verification code has been sent.';
    if (!user || user.status !== 'active') {
      return res.json({ data: { ok: true, message: genericMessage } });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const tokenHash = crypto.createHash('sha256').update(code).digest('hex');

    await withTransaction(async (client) => {
      await client.query(
        'UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
        [user.id],
      );
      await client.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, now() + interval '15 minutes')`,
        [user.id, tokenHash],
      );
    });

    const destination = (user.recovery_email && user.recovery_email.trim()) || user.email;
    const emailSent = await sendPasswordResetEmail({
      to: destination,
      fullName: user.full_name,
      code,
    });

    res.json({
      data: {
        ok: true,
        message: genericMessage,
        ...(config.demoMode && !isSmtpConfigured() ? { demo_reset_code: code, emailSent } : {}),
      },
    });
  }),
);

router.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const cleanEmail = String(req.body?.email ?? '').trim().toLowerCase();
    const code = String(req.body?.code ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');

    if (!cleanEmail || !code || !newPassword) {
      throw badRequest('Email, verification code, and new password are required');
    }
    if (newPassword.length < 8) {
      throw badRequest('New password must be at least 8 characters');
    }

    const user = await one<{ id: string; full_name: string; status: string }>(
      'SELECT id, full_name, status FROM users WHERE lower(email) = lower($1)',
      [cleanEmail],
    );
    if (!user || user.status !== 'active') {
      throw badRequest('Invalid or expired reset code');
    }

    const tokenHash = crypto.createHash('sha256').update(code).digest('hex');
    const hash = await bcrypt.hash(newPassword, 10);

    await withTransaction(async (client) => {
      const tokRes = await client.query<{ id: string }>(
        `SELECT id FROM password_reset_tokens
          WHERE user_id = $1 AND token_hash = $2 AND used_at IS NULL AND expires_at > now()
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [user.id, tokenHash],
      );
      if (!tokRes.rows[0]) {
        throw badRequest('Invalid or expired reset code');
      }

      await client.query(
        'UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
        [user.id],
      );
      await client.query(
        `UPDATE users
            SET password_hash = $2,
                password_changed_at = now(),
                token_version = COALESCE(token_version, 1) + 1
          WHERE id = $1`,
        [user.id, hash],
      );
      await client.query(
        `UPDATE user_sessions
            SET is_revoked = true,
                revoked_at = now(),
                refresh_token_hash = NULL,
                prev_refresh_token_hash = NULL
          WHERE user_id = $1 AND is_revoked = false`,
        [user.id],
      );

      const firstMembership = await client.query<{ tenant_id: string }>(
        'SELECT tenant_id FROM tenant_users WHERE user_id = $1 LIMIT 1',
        [user.id],
      );
      if (firstMembership.rows[0]) {
        await recordAudit(
          {
            tenantId: firstMembership.rows[0].tenant_id,
            userId: user.id,
            userName: user.full_name,
            entity: 'auth',
            entityId: user.id,
            action: 'password_reset',
            summary: 'Completed password reset and revoked active sessions',
            ip: clientIp(req),
          },
          client,
        );
      }
    });

    res.json({ data: { ok: true, message: 'Password updated. Please sign in with your new password.' } });
  }),
);

router.post(
  '/activate',
  asyncHandler(async (req, res) => {
    const token = String(req.body?.token ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');
    if (!token || !newPassword) throw badRequest('Activation token and new password are required');
    if (newPassword.length < 8) throw badRequest('Password must be at least 8 characters');

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const hash = await bcrypt.hash(newPassword, 10);

    await withTransaction(async (client) => {
      const rec = await client.query<{ id: string; user_id: string; tenant_id: string; purpose: string }>(
        `SELECT id, user_id, tenant_id, purpose
           FROM rbac_account_activations
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
          LIMIT 1 FOR UPDATE`,
        [tokenHash],
      );
      if (!rec.rows[0]) throw badRequest('Invalid or expired activation link');

      const { id, user_id: userId, tenant_id: tenantId, purpose } = rec.rows[0];
      await client.query(`UPDATE rbac_account_activations SET used_at = now() WHERE id = $1`, [id]);
      await client.query(
        `UPDATE users
            SET password_hash = $2,
                password_changed_at = now(),
                must_change_password = false,
                failed_login_attempts = 0,
                locked_until = NULL,
                status = 'active',
                token_version = COALESCE(token_version, 1) + 1
          WHERE id = $1`,
        [userId, hash],
      );
      await client.query(
        `UPDATE user_profiles
            SET must_change_password = false,
                account_status = 'active',
                failed_login_attempts = 0,
                locked_until = NULL,
                last_password_change_at = now(),
                updated_at = now()
          WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, userId],
      );
      await client.query(
        `UPDATE tenant_users SET status = 'active' WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, userId],
      );
      await recordAudit(
        {
          tenantId,
          userId,
          entity: 'user_credentials',
          entityId: userId,
          action: purpose === 'activation' ? 'account_activated' : 'reset_link_completed',
          summary: `Account ${purpose === 'activation' ? 'activated' : 'password reset'} via one-time link`,
          ip: clientIp(req),
        },
        client,
      );
    });

    res.json({ data: { ok: true, message: 'Your account is active and password is set. You can sign in now.' } });
  }),
);

export default router;
