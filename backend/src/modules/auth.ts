import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { asyncHandler, badRequest, conflict, unauthorized } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, loadContext, signToken } from '../middleware/auth';
import { config } from '../config';
import { MODULES } from '../core/permissions';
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
      ORDER BY t.mode DESC, t.name`,
    [userId],
  );
}

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password, tenantId } = req.body ?? {};
    if (!email || !password) throw badRequest('Email and password are required');
    const user = await one<{ id: string; password_hash: string; status: string; full_name: string }>(
      'SELECT id, password_hash, status, full_name FROM users WHERE lower(email) = lower($1)',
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
    const tenants = await memberships(user.id);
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

router.post(
  '/register-demo',
  asyncHandler(async (req, res) => {
    const {
      fullName, email, phone, companyName, teamSize, focusArea, notes, password,
    } = req.body ?? {};
    const cleanName = String(fullName ?? '').trim();
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const cleanCompany = String(companyName ?? '').trim();
    const cleanPass = String(password ?? '');

    if (!cleanName) throw badRequest('Full name is required');
    if (!cleanCompany) throw badRequest('Company name is required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw badRequest('Please enter a valid work email address');
    }
    if (cleanPass.length < 6) {
      throw badRequest('Please choose a password with at least 6 characters');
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
      throw conflict('Your registration is already submitted and awaiting Super Admin approval.');
    }

    const hash = await bcrypt.hash(cleanPass, 10);
    const created = await withTransaction(async (client) => {
      const regRes = await client.query(
        `INSERT INTO demo_registrations
           (full_name, email, phone, company_name, team_size, focus_area, notes, password_hash, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending')
         RETURNING id, full_name, email, phone, company_name, team_size, focus_area, notes, status, created_at`,
        [
          cleanName,
          cleanEmail,
          phone ? String(phone).trim() : null,
          cleanCompany,
          String(teamSize ?? '25-100'),
          focusArea ? String(focusArea).trim() : 'Pipeline & CRM',
          notes ? String(notes).trim() : null,
          hash,
        ],
      );
      const reg = regRes.rows[0];

      const admins = await client.query<{ user_id: string; tenant_id: string }>(
        `SELECT DISTINCT ON (u.id) u.id AS user_id, tu.tenant_id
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
            'New live demo registration',
            `${cleanName} (${cleanCompany}) requested access for ${String(teamSize ?? '25-100')} seats.`,
          ],
        );
      }

      if (admins.rows[0]) {
        await recordAudit(
          {
            tenantId: admins.rows[0].tenant_id,
            entity: 'registrations',
            entityId: reg.id,
            action: 'submit',
            summary: `${cleanName} (${cleanCompany}) submitted a live demo registration`,
            changes: { email: cleanEmail, team_size: teamSize ?? '25-100', focus_area: focusArea ?? null },
          },
          client,
        );
      }
      return reg;
    });

    res.status(201).json({ data: created });
  }),
);

/** Demo mode only: sign in to a seeded persona without a password. */
router.post(
  '/demo-login',
  asyncHandler(async (req, res) => {
    if (!config.demoMode) throw unauthorized('Demo sign-in is disabled');
    const { email } = req.body ?? {};
    const user = await one<{ id: string; full_name: string; email: string }>(
      'SELECT id, full_name, email FROM users WHERE lower(email) = lower($1)',
      [email],
    );
    if (!user) throw unauthorized('Unknown demo account');
    const tenants = await memberships(user.id);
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
              logo_initials, brand_color, settings, status, currency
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
    const tenants = await memberships(ctx.userId);
    const pendingReg = ctx.isPlatformAdmin
      ? await one<{ count: string }>(`SELECT COUNT(*)::text AS count FROM demo_registrations WHERE status = 'pending'`)
      : null;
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
