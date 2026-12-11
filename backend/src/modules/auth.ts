import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { asyncHandler, badRequest, conflict, unauthorized } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, loadContext, signToken } from '../middleware/auth';
import { config } from '../config';
import { DEFAULT_ROLES, MODULES } from '../core/permissions';
import { getPlanSpec } from '../core/plans';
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

router.post(
  '/signup',
  asyncHandler(async (req, res) => {
    const { workspaceName, fullName, email, password, plan, gstin, stateCode } = req.body ?? {};
    const cleanWorkspace = String(workspaceName ?? '').trim();
    const cleanName = String(fullName ?? '').trim();
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const cleanPass = String(password ?? '');

    if (!cleanWorkspace) throw badRequest('Workspace / company name is required');
    if (!cleanName) throw badRequest('Full name is required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw badRequest('Please enter a valid work email address');
    }
    if (cleanPass.length < 8) {
      throw badRequest('Password must be at least 8 characters');
    }

    const existingUser = await one<{ id: string }>(
      'SELECT id FROM users WHERE lower(email) = lower($1)',
      [cleanEmail],
    );
    if (existingUser) {
      throw conflict('An account with this work email already exists. Please sign in.');
    }

    const planSpec = getPlanSpec(typeof plan === 'string' ? plan : 'growth');
    const baseCode = cleanWorkspace.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'WS';
    const tenantCode = `${baseCode}${Math.floor(100 + Math.random() * 899)}`;
    const initials = cleanWorkspace.split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase() || 'WS';
    const hash = await bcrypt.hash(cleanPass, 10);

    const created = await withTransaction(async (client) => {
      const tenantRes = await client.query<{
        id: string; code: string; name: string; mode: string; plan: string;
        logo_initials: string | null; brand_color: string | null;
      }>(
        `INSERT INTO tenants (code, name, legal_name, mode, status, plan, gstin, state_code, logo_initials, trial_ends_on)
         VALUES ($1,$2,$3,'saas','trial',$4,$5,$6,$7, CURRENT_DATE + INTERVAL '14 days')
         RETURNING id, code, name, mode, plan, logo_initials, brand_color`,
        [
          tenantCode,
          cleanWorkspace,
          cleanWorkspace,
          planSpec.code,
          gstin ? String(gstin).trim().toUpperCase() : null,
          stateCode ? String(stateCode).trim() : '29',
          initials,
        ],
      );
      const tenant = tenantRes.rows[0];

      for (const role of DEFAULT_ROLES) {
        await client.query(
          `INSERT INTO roles (tenant_id, code, name, description, permissions, is_system)
           VALUES ($1,$2,$3,$4,$5,true)`,
          [tenant.id, role.code, role.name, role.description, role.permissions],
        );
      }

      await client.query(
        `INSERT INTO subscriptions (tenant_id, plan, modules, seats, seats_used, status, mrr, renews_on)
         VALUES ($1,$2,$3,$4,1,'trialing',$5, CURRENT_DATE + INTERVAL '14 days')`,
        [tenant.id, planSpec.code, planSpec.modules, planSpec.seats, planSpec.mrr],
      );

      const userInitials = cleanName.split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase() || 'AD';
      const userRes = await client.query<{ id: string; full_name: string; email: string }>(
        `INSERT INTO users (email, full_name, password_hash, avatar_initials, last_login_at)
         VALUES ($1,$2,$3,$4,now()) RETURNING id, full_name, email`,
        [cleanEmail, cleanName, hash, userInitials],
      );
      const user = userRes.rows[0];

      const adminRole = await client.query<{ id: string; name: string; code: string }>(
        `SELECT id, name, code FROM roles WHERE tenant_id = $1 AND code = 'tenant_admin' LIMIT 1`,
        [tenant.id],
      );
      await client.query(
        `INSERT INTO tenant_users (tenant_id, user_id, role_id, title, status)
         VALUES ($1,$2,$3,'Workspace Owner','active')`,
        [tenant.id, user.id, adminRole.rows[0].id],
      );

      await client.query(
        `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
         VALUES ($1,$2,$3,$4,'success','/admin/settings')`,
        [
          tenant.id,
          user.id,
          `Welcome to Flo360 (${planSpec.name} trial)`,
          'Your 14-day free trial is active. Invite your team or customize workspace settings.',
        ],
      );

      await recordAudit(
        {
          tenantId: tenant.id,
          userId: user.id,
          userName: user.full_name,
          entity: 'tenants',
          entityId: tenant.id,
          action: 'signup',
          summary: `Self-serve SaaS workspace ${cleanWorkspace} created on ${planSpec.name} trial`,
        },
        client,
      );

      return {
        user: { id: user.id, name: user.full_name, email: user.email },
        tenant: { ...tenant, role_name: adminRole.rows[0].name, role_code: adminRole.rows[0].code },
      };
    });

    const token = signToken({ sub: created.user.id, tenantId: created.tenant.id });
    res.status(201).json({
      data: {
        token,
        user: created.user,
        tenant: created.tenant,
        tenants: [created.tenant],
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
