import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { asyncHandler, badRequest, conflict, unauthorized } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, loadContext, signToken } from '../middleware/auth';
import { config } from '../config';
import { MODULES } from '../core/permissions';
import { getPlanSpec } from '../core/plans';
import { sendAdminApprovalRequestEmail } from '../core/mailer';
import { recordAudit } from '../core/audit';

const router = Router();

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

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password, tenantId } = req.body ?? {};
    if (!email || !password) throw badRequest('Email and password are required');
    const user = await one<{ id: string; password_hash: string; status: string; full_name: string; is_platform_admin: boolean }>(
      'SELECT id, password_hash, status, full_name, is_platform_admin FROM users WHERE lower(email) = lower($1)',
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
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    const token = signToken({ sub: user.id, tenantId: chosen.id });
    res.json({
      data: {
        token,
        user: { id: user.id, name: user.full_name, email },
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
  phone?: string | null;
  teamSize?: string | null;
  focusArea?: string | null;
  notes?: string | null;
}) {
  const cleanName = opts.fullName.trim();
  const cleanEmail = opts.email.trim().toLowerCase();
  const cleanCompany = opts.companyName.trim();
  const cleanPass = opts.password;
  const planSpec = getPlanSpec(opts.requestedPlan);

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
         (full_name, email, phone, company_name, team_size, requested_plan, focus_area, notes, password_hash, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending')
       RETURNING id, full_name, email, phone, company_name, team_size, requested_plan, focus_area, notes, status, created_at`,
      [
        cleanName,
        cleanEmail,
        opts.phone ? opts.phone.trim() : null,
        cleanCompany,
        String(opts.teamSize ?? `${planSpec.seats} seats`),
        planSpec.code,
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
    const { workspaceName, fullName, email, password, plan } = req.body ?? {};
    const data = await submitPendingRegistration({
      fullName: String(fullName ?? ''),
      email: String(email ?? ''),
      companyName: String(workspaceName ?? ''),
      password: String(password ?? ''),
      minPasswordLength: 8,
      requestedPlan: typeof plan === 'string' ? plan : 'growth',
    });
    res.status(201).json({ data });
  }),
);

router.post(
  '/register-demo',
  asyncHandler(async (req, res) => {
    const {
      fullName, email, phone, companyName, teamSize, focusArea, notes, password, plan,
    } = req.body ?? {};
    const data = await submitPendingRegistration({
      fullName: String(fullName ?? ''),
      email: String(email ?? ''),
      companyName: String(companyName ?? ''),
      password: String(password ?? ''),
      minPasswordLength: 6,
      requestedPlan: typeof plan === 'string' ? plan : 'growth',
      phone: phone ? String(phone) : null,
      teamSize: teamSize ? String(teamSize) : '25-100',
      focusArea: focusArea ? String(focusArea) : 'Pipeline & CRM',
      notes: notes ? String(notes) : null,
    });
    res.status(201).json({ data });
  }),
);

/** Demo mode only: sign in to a seeded persona without a password. */
router.post(
  '/demo-login',
  asyncHandler(async (req, res) => {
    if (!config.demoMode) throw unauthorized('Demo sign-in is disabled');
    const { email } = req.body ?? {};
    const user = await one<{ id: string; full_name: string; email: string; is_platform_admin: boolean }>(
      'SELECT id, full_name, email, is_platform_admin FROM users WHERE lower(email) = lower($1)',
      [email],
    );
    if (!user) throw unauthorized('Unknown demo account');
    const tenants = await accessibleTenants(user.id, user.is_platform_admin);
    if (!tenants.length) throw unauthorized('No workspace for this demo account');
    const chosen = tenants[0];
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    res.json({
      data: {
        token: signToken({ sub: user.id, tenantId: chosen.id }),
        user: { id: user.id, name: user.full_name, email: user.email },
        tenant: chosen,
        tenants,
      },
    });
  }),
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const ctx = req.ctx;
    const tenant = await one(
      `SELECT id, code, name, legal_name, mode, plan, gstin, pan, state_code, city, state,
              logo_initials, brand_color, settings, status, currency, trial_ends_on
         FROM tenants WHERE id = $1`,
      [ctx.tenantId],
    );
    const subscription = await one(
      'SELECT plan, modules, seats, seats_used, status, renews_on, mrr FROM subscriptions WHERE tenant_id = $1',
      [ctx.tenantId],
    );
    const unread = await one<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM notifications
        WHERE tenant_id = $1 AND (user_id = $2 OR user_id IS NULL) AND read_at IS NULL`,
      [ctx.tenantId, ctx.userId],
    );
    const tenants = await accessibleTenants(ctx.userId, ctx.isPlatformAdmin);
    const pendingReg = ctx.isPlatformAdmin
      ? await one<{ count: string }>(`SELECT COUNT(*)::text AS count FROM demo_registrations WHERE status = 'pending'`)
      : null;
    const pendingAi = await one<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ai_actions WHERE tenant_id = $1 AND status = 'pending'`,
      [ctx.tenantId],
    );
    res.json({
      data: {
        user: {
          id: ctx.userId,
          name: ctx.userName,
          email: ctx.email,
          is_platform_admin: ctx.isPlatformAdmin,
          role_code: ctx.roleCode,
          role_name: ctx.roleName,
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
    res.json({ data: { token: signToken({ sub: ctx.userId, tenantId: ctx.tenantId }), tenant: { id: ctx.tenantId, name: ctx.tenantName, code: ctx.tenantCode } } });
  }),
);

router.post(
  '/change-password',
  authenticate,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (!currentPassword || !newPassword) throw badRequest('Current and new password are required');
    if (String(newPassword).length < 8) throw badRequest('New password must be at least 8 characters');
    const user = await one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [
      req.ctx.userId,
    ]);
    if (!user || !(await bcrypt.compare(String(currentPassword), user.password_hash))) {
      throw unauthorized('Current password is incorrect');
    }
    const hash = await bcrypt.hash(String(newPassword), 10);
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.ctx.userId]);
    res.json({ data: { ok: true } });
  }),
);

export default router;
