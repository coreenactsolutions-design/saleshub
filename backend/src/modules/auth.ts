import { Request, Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { asyncHandler, badRequest, conflict, unauthorized } from '../core/http';
import { getDbMode, one, query, withTransaction } from '../db';
import { authenticate, loadContext, signToken, TokenPayload } from '../middleware/auth';
import { config } from '../config';
import { MODULES } from '../core/permissions';
import { getDbPlanSpec } from '../core/plans';
import { isSmtpConfigured, sendAdminApprovalRequestEmail, sendMfaCodeEmail, sendPasswordResetEmail } from '../core/mailer';
import { recordAudit } from '../core/audit';
import { consumeBackupCode, verifyTotpCode } from '../core/mfa';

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

async function createUserSession(userId: string, tenantId: string, req: Request): Promise<string> {
  const ua = parseUserAgent(req.headers['user-agent']);
  const ip = clientIp(req);
  const sess = await one<{ id: string }>(
    `INSERT INTO user_sessions (user_id, tenant_id, device_name, browser, os, user_agent, ip_address)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id`,
    [userId, tenantId, ua.deviceName, ua.browser, ua.os, ua.userAgent, ip],
  );
  return sess!.id;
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

function resolveLoginVerificationMethod(user: {
  mfa_enabled: boolean;
  mfa_method: string | null;
  mfa_secret: string | null;
}): 'email' | 'totp' | 'authenticator' {
  if (
    user.mfa_enabled &&
    (user.mfa_method === 'totp' || user.mfa_method === 'authenticator') &&
    user.mfa_secret
  ) {
    return user.mfa_method;
  }
  return 'email';
}

async function buildMfaChallengeResponse<T extends { id: string }>(
  user: {
    id: string;
    full_name: string;
    email: string;
    token_version: number;
    mfa_method: string | null;
  },
  chosen: T,
  tenants: T[],
) {
  const method = user.mfa_method || 'email';
  const emailIssued = method === 'email' ? await issueEmailMfaCode(user) : null;
  const nonce = crypto.randomBytes(12).toString('hex');
  const challengeToken = jwt.sign(
    {
      sub: user.id,
      tenantId: chosen.id,
      tv: user.token_version,
      purpose: 'mfa_challenge',
      jti: nonce,
      ...(emailIssued ? { otpDigest: computeOtpChallengeDigest(user.id, emailIssued.code, nonce) } : {}),
    },
    config.jwtSecret,
    { expiresIn: '10m' },
  );
  return {
    mfa_required: true as const,
    mfa_method: method,
    challenge_token: challengeToken,
    user: { id: user.id, name: user.full_name, email: user.email },
    tenant: chosen,
    tenants,
    ...(emailIssued?.publicMeta ?? {}),
  };
}

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password, tenantId } = req.body ?? {};
    if (!email || !password) throw badRequest('Email and password are required');
    const user = await one<{
      id: string; password_hash: string; status: string; full_name: string; email: string;
      is_platform_admin: boolean; token_version: number;
      mfa_enabled: boolean; mfa_method: string | null; mfa_secret: string | null;
    }>(
      `SELECT id, password_hash, status, full_name, email, is_platform_admin,
              COALESCE(token_version, 1) AS token_version,
              COALESCE(mfa_enabled, false) AS mfa_enabled,
              mfa_method, mfa_secret
         FROM users WHERE lower(email) = lower($1)`,
      [email],
    );
    let passwordOk = user ? await bcrypt.compare(String(password), user.password_hash) : false;
    if (user && !passwordOk && config.demoMode) {
      const submitted = String(password);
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
        'SELECT status FROM demo_registrations WHERE lower(email) = lower($1) ORDER BY created_at DESC LIMIT 1',
        [email],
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
      throw unauthorized('That email and password combination does not match our records.');
    }
    if (user.status !== 'active') throw unauthorized('This account has been disabled.');
    const tenants = await accessibleTenants(user.id, user.is_platform_admin);
    if (tenants.length === 0) throw unauthorized('You are not a member of any workspace.');
    const chosen = tenantId ? tenants.find((t) => t.id === tenantId) ?? tenants[0] : tenants[0];

    const effectiveMethod = resolveLoginVerificationMethod(user);
    const challengePayload = await buildMfaChallengeResponse(
      { ...user, mfa_method: effectiveMethod },
      chosen,
      tenants,
    );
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
      decoded = jwt.verify(String(challengeToken), config.jwtSecret) as TokenPayload;
    } catch {
      throw unauthorized('Your MFA challenge expired. Please sign in again.');
    }
    if (decoded.purpose !== 'mfa_challenge' || !decoded.sub) {
      throw unauthorized('Invalid MFA challenge token.');
    }

    const user = await one<{
      id: string; full_name: string; email: string; status: string;
      token_version: number; mfa_enabled: boolean; mfa_method: string | null; mfa_secret: string | null;
    }>(
      `SELECT id, full_name, email, status,
              COALESCE(token_version, 1) AS token_version,
              COALESCE(mfa_enabled, false) AS mfa_enabled,
              mfa_method, mfa_secret
         FROM users WHERE id = $1`,
      [decoded.sub],
    );
    if (!user || user.status !== 'active') throw unauthorized('This account is disabled or unavailable.');
    if (Number(user.token_version) !== Number(decoded.tv ?? 1)) {
      throw unauthorized('Session invalidated. Please sign in again.');
    }
    if (resolveLoginVerificationMethod(user) !== 'email') {
      throw badRequest('Resend is only available for email OTP verification.');
    }

    const emailIssued = await issueEmailMfaCode(user);
    const nonce = crypto.randomBytes(12).toString('hex');
    const nextChallengeToken = jwt.sign(
      {
        sub: user.id,
        tenantId: decoded.tenantId,
        tv: user.token_version,
        purpose: 'mfa_challenge',
        jti: nonce,
        otpDigest: computeOtpChallengeDigest(user.id, emailIssued.code, nonce),
      },
      config.jwtSecret,
      { expiresIn: '10m' },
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
      decoded = jwt.verify(String(challengeToken), config.jwtSecret) as TokenPayload;
    } catch {
      throw unauthorized('Your MFA challenge expired. Please sign in again.');
    }
    if (decoded.purpose !== 'mfa_challenge' || !decoded.sub) {
      throw unauthorized('Invalid MFA challenge token.');
    }

    const user = await one<{
      id: string; full_name: string; email: string; status: string; is_platform_admin: boolean;
      token_version: number; mfa_enabled: boolean; mfa_method: string | null;
      mfa_secret: string | null; mfa_backup_codes_hash: unknown;
    }>(
      `SELECT id, full_name, email, status, is_platform_admin,
              COALESCE(token_version, 1) AS token_version,
              COALESCE(mfa_enabled, false) AS mfa_enabled,
              mfa_method, mfa_secret, mfa_backup_codes_hash
         FROM users WHERE id = $1`,
      [decoded.sub],
    );
    if (!user || user.status !== 'active') throw unauthorized('This account is disabled or unavailable.');
    if (Number(user.token_version) !== Number(decoded.tv ?? 1)) {
      throw unauthorized('Session invalidated. Please sign in again.');
    }

    const codeStr = String(code).trim();
    const method = resolveLoginVerificationMethod(user);
    let verifiedMode: 'totp' | 'email' | 'backup' | null = null;
    let lockedOut = false;

    if (method === 'email') {
      const cleanEmailDigits = codeStr.replace(/\s+/g, '');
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
        if (checkResult.matched) verifiedMode = 'email';
        else lockedOut = checkResult.locked;
      }
    } else if (verifyTotpCode(user.mfa_secret, codeStr, 1)) {
      verifiedMode = 'totp';
    }

    if (!verifiedMode) {
      if (user.mfa_enabled) {
        const backup = consumeBackupCode(user.mfa_backup_codes_hash, codeStr);
        if (backup.matched) {
          verifiedMode = 'backup';
          await query(
            'UPDATE users SET mfa_backup_codes_hash = $2::jsonb WHERE id = $1',
            [user.id, JSON.stringify(backup.remaining)],
          );
        }
      }
      if (!verifiedMode) {
        if (lockedOut) {
          throw unauthorized('Too many incorrect OTP attempts. Please request a new email OTP code.');
        }
        throw unauthorized(
          method === 'email'
            ? 'Invalid or expired email verification OTP.'
            : 'Invalid authenticator or backup verification code.',
        );
      }
    }

    const tenants = await accessibleTenants(user.id, user.is_platform_admin);
    if (tenants.length === 0) throw unauthorized('You are not a member of any workspace.');
    const preferredTenantId = tenantId ?? decoded.tenantId;
    const chosen = preferredTenantId ? tenants.find((t) => t.id === preferredTenantId) ?? tenants[0] : tenants[0];

    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    const sid = await createUserSession(user.id, chosen.id, req);
    const modeLabel =
      verifiedMode === 'backup' ? 'backup recovery code' : verifiedMode === 'email' ? 'Email OTP MFA' : 'TOTP MFA';
    await recordAudit({
      tenantId: chosen.id,
      userId: user.id,
      userName: user.full_name,
      entity: 'auth',
      entityId: sid,
      action: 'mfa_verified',
      summary: `Signed in to ${chosen.name} with ${modeLabel} (${parseUserAgent(req.headers['user-agent']).deviceName})`,
      ip: clientIp(req),
    });

    const token = signToken({ sub: user.id, tenantId: chosen.id, sid, tv: user.token_version });
    res.json({
      data: {
        token,
        user: { id: user.id, name: user.full_name, email: user.email },
        tenant: chosen,
        tenants,
      },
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
         JOIN tenant_users tu ON tu.user_id = u.id
        WHERE u.is_platform_admin = true AND u.status = 'active'`,
    );
    for (const adm of admins.rows) {
      await client.query(
        `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
         VALUES ($1,$2,$3,$4,'info','/admin/registrations')`,
        [
          adm.tenant_id,
          adm.user_id,
          `New ${planSpec.name} trial request`,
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
          summary: `${cleanName} (${cleanCompany}) applied for ${planSpec.name} trial (pending approval)`,
          changes: { email: cleanEmail, requested_plan: planSpec.code },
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

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const ctx = req.ctx;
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
      one<{ count: string }>(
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
      }>(
        `SELECT avatar_url, avatar_initials, phone, mobile, mfa_enabled, mfa_method, preferences
           FROM users WHERE id = $1`,
        [ctx.userId],
      ),
      one<{ title: string | null; department: string | null; employee_code: string | null }>(
        `SELECT title, department, employee_code
           FROM tenant_users WHERE tenant_id = $1 AND user_id = $2`,
        [ctx.tenantId, ctx.userId],
      ),
    ]);

    res.json({
      data: {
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
          mfa_enabled: Boolean(profileRow?.mfa_enabled),
          mfa_method: profileRow?.mfa_method ?? 'totp',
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
      },
    });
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
    let sid = req.ctx.sessionId;
    if (sid) {
      await query('UPDATE user_sessions SET tenant_id = $1, last_seen_at = now() WHERE id = $2 AND user_id = $3', [
        ctx.tenantId, sid, ctx.userId,
      ]);
    } else {
      sid = await createUserSession(ctx.userId, ctx.tenantId, req);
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
    res.json({
      data: {
        token: signToken({ sub: ctx.userId, tenantId: ctx.tenantId, sid, tv: userVer?.token_version ?? 1 }),
        tenant: { id: ctx.tenantId, name: ctx.tenantName, code: ctx.tenantCode },
      },
    });
  }),
);

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    if (req.ctx.sessionId) {
      await query(
        'UPDATE user_sessions SET is_revoked = true, revoked_at = now() WHERE id = $1 AND user_id = $2',
        [req.ctx.sessionId, req.ctx.userId],
      );
    }
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'auth',
      entityId: req.ctx.sessionId ?? req.ctx.userId,
      action: 'logout',
      summary: 'Signed out of active session',
      ip: clientIp(req),
    });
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
              token_version = COALESCE(token_version, 1) + 1
        WHERE id = $2
        RETURNING token_version`,
      [hash, req.ctx.userId],
    );
    let sid = req.ctx.sessionId;
    if (revokeOtherSessions !== false) {
      if (sid) {
        await query(
          'UPDATE user_sessions SET is_revoked = true, revoked_at = now() WHERE user_id = $1 AND id <> $2 AND is_revoked = false',
          [req.ctx.userId, sid],
        );
      } else {
        await query(
          'UPDATE user_sessions SET is_revoked = true, revoked_at = now() WHERE user_id = $1 AND is_revoked = false',
          [req.ctx.userId],
        );
        sid = await createUserSession(req.ctx.userId, req.ctx.tenantId, req);
      }
    } else if (!sid) {
      sid = await createUserSession(req.ctx.userId, req.ctx.tenantId, req);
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
      tv: updated?.token_version ?? (user.token_version + 1),
    });

    res.json({ data: { ok: true, token: freshToken } });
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
        'UPDATE user_sessions SET is_revoked = true, revoked_at = now() WHERE user_id = $1 AND is_revoked = false',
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

export default router;
