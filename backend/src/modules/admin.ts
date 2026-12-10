import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requirePermission } from '../middleware/auth';
import { DEFAULT_ROLES, MODULES, MODULE_ENTITLEMENTS } from '../core/permissions';
import { recordAudit } from '../core/audit';

const router = Router();
router.use(authenticate);

/* -------------------------------- USERS ------------------------------- */
router.get(
  '/users',
  requirePermission('users:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.status AS user_status, u.last_login_at,
              u.avatar_initials, tu.id AS membership_id, tu.title, tu.status,
              r.id AS role_id, r.name AS role_name, r.code AS role_code
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
        WHERE tu.tenant_id = $1 ORDER BY u.full_name`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/users',
  requirePermission('users:write'),
  asyncHandler(async (req, res) => {
    const { email, fullName, roleId, title, password } = req.body ?? {};
    if (!email || !roleId) throw badRequest('Email and role are required');
    const role = await one<{ id: string }>(
      'SELECT id FROM roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)',
      [roleId, req.ctx.tenantId],
    );
    if (!role) throw badRequest('Role not found in this workspace');

    const created = await withTransaction(async (client) => {
      let user = await client.query('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
      if (!user.rows[0]) {
        const tempPassword = password ?? `Welcome@${Math.random().toString(36).slice(2, 8)}`;
        const hash = await bcrypt.hash(tempPassword, 10);
        user = await client.query(
          `INSERT INTO users (email, full_name, password_hash, avatar_initials)
           VALUES (lower($1), $2, $3, $4) RETURNING *`,
          [email, fullName ?? email.split('@')[0], hash,
           (fullName ?? email).split(' ').map((s: string) => s[0]).join('').slice(0, 2).toUpperCase()],
        );
      }
      const existing = await client.query(
        'SELECT id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2',
        [req.ctx.tenantId, user.rows[0].id],
      );
      if (existing.rows[0]) throw conflict('This person is already a member of the workspace');
      const membership = await client.query(
        `INSERT INTO tenant_users (tenant_id, user_id, role_id, title, status)
         VALUES ($1,$2,$3,$4,'active') RETURNING *`,
        [req.ctx.tenantId, user.rows[0].id, roleId, title ?? null],
      );
      await client.query(
        'UPDATE subscriptions SET seats_used = seats_used + 1 WHERE tenant_id = $1',
        [req.ctx.tenantId],
      );
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'users', entityId: user.rows[0].id, action: 'invite',
          summary: `Added ${user.rows[0].full_name} to the workspace` },
        client,
      );
      return { ...membership.rows[0], email: user.rows[0].email, full_name: user.rows[0].full_name };
    });
    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/users/:userId',
  requirePermission('users:write'),
  asyncHandler(async (req, res) => {
    const { roleId, status, title } = req.body ?? {};
    const row = await withTransaction(async (client) => {
      const m = await client.query(
        'SELECT * FROM tenant_users WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.userId],
      );
      if (!m.rows[0]) throw notFound('Membership not found');
      if (req.params.userId === req.ctx.userId && status === 'disabled') {
        throw conflict('You cannot disable your own access');
      }
      const updated = await client.query(
        `UPDATE tenant_users SET role_id = COALESCE($3, role_id), status = COALESCE($4, status),
                title = COALESCE($5, title)
          WHERE tenant_id = $1 AND user_id = $2 RETURNING *`,
        [req.ctx.tenantId, req.params.userId, roleId ?? null, status ?? null, title ?? null],
      );
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'users', entityId: req.params.userId, action: 'update',
          summary: `Updated workspace member`, changes: { roleId, status, title } },
        client,
      );
      return updated.rows[0];
    });
    res.json({ data: row });
  }),
);

router.delete(
  '/users/:userId',
  requirePermission('users:write'),
  asyncHandler(async (req, res) => {
    if (req.params.userId === req.ctx.userId) throw conflict('You cannot remove your own access');
    const deleted = await query(
      'DELETE FROM tenant_users WHERE tenant_id = $1 AND user_id = $2 RETURNING id',
      [req.ctx.tenantId, req.params.userId],
    );
    if (!deleted.length) throw notFound();
    await query('UPDATE subscriptions SET seats_used = GREATEST(0, seats_used - 1) WHERE tenant_id = $1', [
      req.ctx.tenantId,
    ]);
    res.status(204).send();
  }),
);

/* -------------------------------- ROLES ------------------------------- */
router.get(
  '/roles',
  requirePermission('roles:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT r.*, (SELECT COUNT(*)::int FROM tenant_users tu WHERE tu.role_id = r.id) AS user_count
         FROM roles r WHERE r.tenant_id = $1 OR r.tenant_id IS NULL ORDER BY r.is_system DESC, r.name`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows, meta: { modules: MODULES } });
  }),
);

router.post(
  '/roles',
  requirePermission('roles:write'),
  asyncHandler(async (req, res) => {
    const { name, description, permissions, code } = req.body ?? {};
    if (!name || !Array.isArray(permissions)) throw badRequest('Name and permissions are required');
    const roleCode = code ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const row = await one(
      `INSERT INTO roles (tenant_id, code, name, description, permissions)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.ctx.tenantId, roleCode, name, description ?? null, permissions],
    );
    res.status(201).json({ data: row });
  }),
);

router.patch(
  '/roles/:id',
  requirePermission('roles:write'),
  asyncHandler(async (req, res) => {
    const { name, description, permissions } = req.body ?? {};
    const row = await one(
      `UPDATE roles SET name = COALESCE($3, name), description = COALESCE($4, description),
              permissions = COALESCE($5, permissions)
        WHERE id = $1 AND tenant_id = $2 RETURNING *`,
      [req.params.id, req.ctx.tenantId, name ?? null, description ?? null, permissions ?? null],
    );
    if (!row) throw notFound('Role not found. Built-in roles can be copied, not edited.');
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'roles', entityId: req.params.id, action: 'update', summary: `Updated role ${name ?? ''}`,
    });
    res.json({ data: row });
  }),
);

/* ------------------------------- TENANTS ------------------------------ */
router.get(
  '/tenants',
  requirePermission('tenants:read'),
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const rows = await query(
      `SELECT t.*, s.plan AS subscription_plan, s.modules, s.seats, s.seats_used, s.mrr, s.renews_on,
              (SELECT COUNT(*)::int FROM tenant_users tu WHERE tu.tenant_id = t.id) AS user_count,
              (SELECT COUNT(*)::int FROM accounts a WHERE a.tenant_id = t.id) AS account_count,
              (SELECT COALESCE(SUM(i.total),0)::float FROM invoices i WHERE i.tenant_id = t.id AND i.status <> 'draft') AS billed
         FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id
        ORDER BY t.mode DESC, t.name`,
    );
    res.json({ data: rows, meta: { modules: MODULE_ENTITLEMENTS } });
  }),
);

router.post(
  '/tenants',
  requirePermission('tenants:write'),
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const { name, code, legalName, mode, plan, gstin, stateCode, adminEmail, modules } = req.body ?? {};
    if (!name || !code) throw badRequest('Tenant name and code are required');
    const created = await withTransaction(async (client) => {
      const tenant = await client.query(
        `INSERT INTO tenants (code, name, legal_name, mode, plan, gstin, state_code, logo_initials, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active') RETURNING *`,
        [code, name, legalName ?? name, mode ?? 'saas', plan ?? 'growth', gstin ?? null,
         stateCode ?? '29', name.slice(0, 2).toUpperCase()],
      );
      const tenantId = tenant.rows[0].id;
      for (const role of DEFAULT_ROLES) {
        await client.query(
          `INSERT INTO roles (tenant_id, code, name, description, permissions, is_system)
           VALUES ($1,$2,$3,$4,$5,true)`,
          [tenantId, role.code, role.name, role.description, role.permissions],
        );
      }
      await client.query(
        `INSERT INTO subscriptions (tenant_id, plan, modules, seats, seats_used, status, renews_on)
         VALUES ($1,$2,$3,$4,0,'active', CURRENT_DATE + INTERVAL '1 year')`,
        [tenantId, plan ?? 'growth', modules ?? MODULE_ENTITLEMENTS, 10],
      );
      if (adminEmail) {
        const adminRole = await client.query(
          `SELECT id FROM roles WHERE tenant_id = $1 AND code = 'tenant_admin'`, [tenantId],
        );
        let user = await client.query('SELECT id FROM users WHERE lower(email) = lower($1)', [adminEmail]);
        if (!user.rows[0]) {
          const hash = await bcrypt.hash('Welcome@123', 10);
          user = await client.query(
            `INSERT INTO users (email, full_name, password_hash, avatar_initials)
             VALUES (lower($1), $2, $3, $4) RETURNING id`,
            [adminEmail, adminEmail.split('@')[0], hash, adminEmail.slice(0, 2).toUpperCase()],
          );
        }
        await client.query(
          `INSERT INTO tenant_users (tenant_id, user_id, role_id, title, status)
           VALUES ($1,$2,$3,'Workspace Owner','active')`,
          [tenantId, user.rows[0].id, adminRole.rows[0].id],
        );
        await client.query('UPDATE subscriptions SET seats_used = 1 WHERE tenant_id = $1', [tenantId]);
      }
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tenants', entityId: tenantId, action: 'provision',
          summary: `Provisioned tenant ${name}` },
        client,
      );
      return tenant.rows[0];
    });
    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/tenants/:id',
  requirePermission('tenants:write'),
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const { status, plan, modules } = req.body ?? {};
    const row = await one(
      `UPDATE tenants SET status = COALESCE($2, status), plan = COALESCE($3, plan), updated_at = now()
        WHERE id = $1 RETURNING *`,
      [req.params.id, status ?? null, plan ?? null],
    );
    if (!row) throw notFound();
    if (Array.isArray(modules)) {
      await query('UPDATE subscriptions SET modules = $2, plan = COALESCE($3, plan) WHERE tenant_id = $1', [
        req.params.id, modules, plan ?? null,
      ]);
    }
    res.json({ data: row });
  }),
);

/* ------------------------------ SETTINGS ------------------------------ */
router.get(
  '/settings',
  asyncHandler(async (req, res) => {
    const tenant = await one('SELECT * FROM tenants WHERE id = $1', [req.ctx.tenantId]);
    const subscription = await one('SELECT * FROM subscriptions WHERE tenant_id = $1', [req.ctx.tenantId]);
    res.json({ data: { tenant, subscription, entitlements: MODULE_ENTITLEMENTS } });
  }),
);

router.patch(
  '/settings',
  requirePermission('tenants:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const row = await one(
      `UPDATE tenants SET
          name = COALESCE($2, name), legal_name = COALESCE($3, legal_name),
          gstin = COALESCE($4, gstin), pan = COALESCE($5, pan),
          state_code = COALESCE($6, state_code), address_line1 = COALESCE($7, address_line1),
          city = COALESCE($8, city), state = COALESCE($9, state), pincode = COALESCE($10, pincode),
          brand_color = COALESCE($11, brand_color), logo_initials = COALESCE($12, logo_initials),
          settings = COALESCE($13, settings), updated_at = now()
        WHERE id = $1 RETURNING *`,
      [req.ctx.tenantId, b.name ?? null, b.legal_name ?? null, b.gstin ?? null, b.pan ?? null,
       b.state_code ?? null, b.address_line1 ?? null, b.city ?? null, b.state ?? null,
       b.pincode ?? null, b.brand_color ?? null, b.logo_initials ?? null,
       b.settings ? JSON.stringify(b.settings) : null],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'tenants', entityId: req.ctx.tenantId, action: 'update_settings',
      summary: 'Updated workspace settings', changes: b,
    });
    res.json({ data: row });
  }),
);

/* ------------------------------- AUDIT -------------------------------- */
router.get(
  '/audit',
  requirePermission('audit:read'),
  asyncHandler(async (req, res) => {
    const params: unknown[] = [req.ctx.tenantId];
    const where = ['tenant_id = $1'];
    if (req.query.entity) {
      params.push(req.query.entity);
      where.push(`entity = $${params.length}`);
    }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`(summary ILIKE $${params.length} OR user_name ILIKE $${params.length})`);
    }
    const rows = await query(
      `SELECT * FROM audit_log WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 200`,
      params,
    );
    res.json({ data: rows });
  }),
);

export default router;
