import crypto from 'crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import {
  authenticate,
  generateRefreshToken,
  getAccessTokenTtlMs,
  getRefreshTokenTtlMs,
  hashRefreshToken,
  loadContext,
  requireAnyPermission,
  requirePermission,
  setAuthCookies,
  signToken,
} from '../middleware/auth';
import { buildMePayload } from './auth';
import { bootstrapRolesForWorkspace, can, isValidPermission, MODULES, MODULE_ENTITLEMENTS } from '../core/permissions';
import {
  getDbPlanSpec,
  getTenantEffectiveEntitlements,
  listDbAddons,
  listDbPlans,
  PRICING_ADDONS_NOTE,
  PRICING_FAQS,
  PRICING_GST_NOTE,
} from '../core/plans';
import {
  sendApprovalAcceptedEmail,
  sendApprovalRejectedEmail,
  sendPlanChangeDecisionEmail,
  sendPlanChangeRequestEmail,
} from '../core/mailer';
import { recordAudit } from '../core/audit';
import { clearTenantDataWithClient } from '../db/clear-tenant';

const router = Router();
router.use(authenticate);

/* -------------------------------- USERS ------------------------------- */
router.get(
  '/users',
  requirePermission('users:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.mobile, u.status AS user_status, u.last_login_at,
              u.avatar_initials, u.avatar_url, u.mfa_enabled,
              tu.id AS membership_id, tu.title, tu.status,
              tu.employee_code, tu.department, tu.reporting_manager_id,
              mgr.full_name AS manager_name,
              tu.joining_date::text AS joining_date, tu.employment_status,
              r.id AS role_id, r.name AS role_name, r.code AS role_code
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
         LEFT JOIN users mgr ON mgr.id = tu.reporting_manager_id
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
    const body = req.body ?? {};
    const { email, fullName, roleId, title, password, mobile } = body;
    const employeeCode = body.employeeCode ?? body.employee_code ?? null;
    const department = body.department ?? null;
    const reportingManagerId = body.reportingManagerId ?? body.reporting_manager_id ?? null;
    const joiningDate = body.joiningDate ?? body.joining_date ?? null;
    const employmentStatus = body.employmentStatus ?? body.employment_status ?? 'active';

    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const cleanFullName = fullName !== undefined && fullName !== null ? String(fullName).trim() : '';
    const trimmedPassword = password !== undefined && password !== null ? String(password).trim() : '';

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw badRequest('A valid email address is required');
    }
    if (!roleId) throw badRequest('Email and role are required');
    if (trimmedPassword && trimmedPassword.length < 8) {
      throw badRequest('Initial password must be at least 8 characters');
    }
    const role = await one<{ id: string; code: string }>(
      'SELECT id, code FROM roles WHERE id = $1 AND tenant_id = $2',
      [roleId, req.ctx.tenantId],
    );
    if (!role) throw badRequest('Role not found in this workspace');
    if (role.code === 'platform_admin' && !req.ctx.isPlatformAdmin) {
      throw forbidden('Only a platform administrator can assign the Platform Administrator role');
    }

    if (joiningDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(joiningDate))) {
      throw badRequest('joining_date must be YYYY-MM-DD');
    }
    const allowedEmpStatuses = new Set(['active', 'probation', 'on_leave', 'notice', 'inactive']);
    if (!allowedEmpStatuses.has(String(employmentStatus))) {
      throw badRequest('Invalid employment_status');
    }
    if (reportingManagerId) {
      const mgr = await one<{ id: string }>(
        `SELECT user_id AS id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2 AND status <> 'disabled'`,
        [req.ctx.tenantId, reportingManagerId],
      );
      if (!mgr) throw badRequest('Reporting manager must be an active member of this workspace');
    }

    const created = await withTransaction(async (client) => {
      let user = await client.query('SELECT * FROM users WHERE lower(email) = lower($1)', [cleanEmail]);
      let generatedInitialPassword: string | null = null;
      if (!user.rows[0]) {
        const tempPassword = trimmedPassword || `Flo!${crypto.randomBytes(6).toString('base64url')}`;
        if (!trimmedPassword) generatedInitialPassword = tempPassword;
        const hash = await bcrypt.hash(tempPassword, 10);
        const resolvedName = cleanFullName || cleanEmail.split('@')[0];
        user = await client.query(
          `INSERT INTO users (email, full_name, password_hash, mobile, avatar_initials)
           VALUES (lower($1), $2, $3, $4, $5) RETURNING *`,
          [cleanEmail, resolvedName, hash, mobile ?? null,
           resolvedName.split(/\s+/).map((s: string) => s[0]).join('').slice(0, 2).toUpperCase()],
        );
      }
      const existing = await client.query(
        'SELECT id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2',
        [req.ctx.tenantId, user.rows[0].id],
      );
      if (existing.rows[0]) throw conflict('This person is already a member of the workspace');
      const entitlements = await getTenantEffectiveEntitlements(req.ctx.tenantId, req.ctx.tenantMode, client);
      if (entitlements.trialExpired) {
        throw forbidden('Your 14-day Flo360 free trial has expired. Upgrade your plan in Settings → Billing to add team members.');
      }
      const sub = await client.query<{ seats: number; seats_used: number }>(
        'SELECT seats, seats_used FROM subscriptions WHERE tenant_id = $1 FOR UPDATE',
        [req.ctx.tenantId],
      );
      const effectiveLimit = sub.rows[0]
        ? (req.ctx.tenantMode === 'internal'
            ? sub.rows[0].seats
            : Math.min(sub.rows[0].seats, entitlements.seatLimit))
        : entitlements.seatLimit;
      if (sub.rows[0] && sub.rows[0].seats_used >= effectiveLimit) {
        throw conflict(`Seat limit reached (${sub.rows[0].seats_used}/${effectiveLimit}). Upgrade your plan or remove inactive members.`);
      }
      const membership = await client.query(
        `INSERT INTO tenant_users
           (tenant_id, user_id, role_id, title, status, employee_code, department, reporting_manager_id, joining_date, employment_status)
         VALUES ($1,$2,$3,$4,'active',$5,$6,$7,$8,$9) RETURNING *`,
        [
          req.ctx.tenantId, user.rows[0].id, roleId, title ?? null,
          employeeCode, department, reportingManagerId, joiningDate, employmentStatus,
        ],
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
      return {
        ...membership.rows[0],
        email: user.rows[0].email,
        full_name: user.rows[0].full_name,
        ...(generatedInitialPassword ? { initial_password: generatedInitialPassword } : {}),
      };
    });
    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/users/:userId',
  requirePermission('users:write'),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const { roleId, status, title } = body;
    const employeeCode = body.employeeCode !== undefined ? body.employeeCode : body.employee_code;
    const department = body.department;
    const reportingManagerId = body.reportingManagerId !== undefined ? body.reportingManagerId : body.reporting_manager_id;
    const joiningDate = body.joiningDate !== undefined ? body.joiningDate : body.joining_date;
    const employmentStatus = body.employmentStatus !== undefined ? body.employmentStatus : body.employment_status;

    if (roleId) {
      const role = await one<{ id: string; code: string }>(
        'SELECT id, code FROM roles WHERE id = $1 AND tenant_id = $2',
        [roleId, req.ctx.tenantId],
      );
      if (!role) throw badRequest('Role not found in this workspace');
      if (role.code === 'platform_admin' && !req.ctx.isPlatformAdmin) {
        throw forbidden('Only a platform administrator can assign the Platform Administrator role');
      }
    }
    if (joiningDate !== undefined && joiningDate !== null && joiningDate !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(joiningDate))) {
      throw badRequest('joining_date must be YYYY-MM-DD');
    }
    if (employmentStatus !== undefined) {
      const allowedEmpStatuses = new Set(['active', 'probation', 'on_leave', 'notice', 'inactive']);
      if (!allowedEmpStatuses.has(String(employmentStatus))) {
        throw badRequest('Invalid employment_status');
      }
    }
    if (reportingManagerId) {
      if (reportingManagerId === req.params.userId) {
        throw badRequest('An employee cannot be assigned as their own reporting manager');
      }
      const mgr = await one<{ id: string }>(
        `SELECT user_id AS id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2 AND status <> 'disabled'`,
        [req.ctx.tenantId, reportingManagerId],
      );
      if (!mgr) throw badRequest('Reporting manager must be an active member of this workspace');
    }

    const row = await withTransaction(async (client) => {
      const m = await client.query(
        'SELECT * FROM tenant_users WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.userId],
      );
      const current = m.rows[0];
      if (!current) throw notFound('Membership not found');
      if (req.params.userId === req.ctx.userId && status === 'disabled') {
        throw conflict('You cannot disable your own access');
      }
      if (status !== undefined && !['active', 'invited', 'disabled'].includes(String(status))) {
        throw badRequest('Invalid member status');
      }

      const prevOccupied = current.status !== 'disabled';
      const nextStatus = status ?? current.status;
      const nextOccupied = nextStatus !== 'disabled';

      if (!prevOccupied && nextOccupied) {
        const sub = await client.query<{ seats: number; seats_used: number }>(
          'SELECT seats, seats_used FROM subscriptions WHERE tenant_id = $1 FOR UPDATE',
          [req.ctx.tenantId],
        );
        if (sub.rows[0] && sub.rows[0].seats_used >= sub.rows[0].seats) {
          throw conflict(`Seat limit reached (${sub.rows[0].seats_used}/${sub.rows[0].seats}). Upgrade your plan or remove inactive members.`);
        }
        await client.query('UPDATE subscriptions SET seats_used = seats_used + 1 WHERE tenant_id = $1', [
          req.ctx.tenantId,
        ]);
      } else if (prevOccupied && !nextOccupied) {
        await client.query(
          'UPDATE subscriptions SET seats_used = GREATEST(0, seats_used - 1) WHERE tenant_id = $1',
          [req.ctx.tenantId],
        );
      }

      const updated = await client.query(
        `UPDATE tenant_users
            SET role_id = COALESCE($3, role_id),
                status = COALESCE($4, status),
                title = CASE WHEN $5::boolean THEN $6 ELSE title END,
                employee_code = CASE WHEN $7::boolean THEN $8 ELSE employee_code END,
                department = CASE WHEN $9::boolean THEN $10 ELSE department END,
                reporting_manager_id = CASE WHEN $11::boolean THEN $12::uuid ELSE reporting_manager_id END,
                joining_date = CASE WHEN $13::boolean THEN $14::date ELSE joining_date END,
                employment_status = COALESCE($15, employment_status)
          WHERE tenant_id = $1 AND user_id = $2
          RETURNING *`,
        [
          req.ctx.tenantId,
          req.params.userId,
          roleId ?? null,
          status ?? null,
          title !== undefined,
          title ? title : null,
          employeeCode !== undefined,
          employeeCode ? employeeCode : null,
          department !== undefined,
          department ? department : null,
          reportingManagerId !== undefined,
          reportingManagerId ? reportingManagerId : null,
          joiningDate !== undefined,
          joiningDate ? joiningDate : null,
          employmentStatus ?? null,
        ],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'users',
          entityId: req.params.userId,
          action: 'update',
          summary: 'Updated workspace member profile & HR attributes',
          changes: { roleId, status, title, employeeCode, department, reportingManagerId, joiningDate, employmentStatus },
        },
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
    await withTransaction(async (client) => {
      const deleted = await client.query<{ id: string; status: string }>(
        'DELETE FROM tenant_users WHERE tenant_id = $1 AND user_id = $2 RETURNING id, status',
        [req.ctx.tenantId, req.params.userId],
      );
      if (!deleted.rows.length) throw notFound();
      if (deleted.rows[0].status !== 'disabled') {
        await client.query(
          'UPDATE subscriptions SET seats_used = GREATEST(0, seats_used - 1) WHERE tenant_id = $1',
          [req.ctx.tenantId],
        );
      }
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'users',
          entityId: req.params.userId,
          action: 'remove',
          summary: 'Removed user from workspace',
        },
        client,
      );
    });
    res.status(204).send();
  }),
);

/* -------------------------------- ROLES ------------------------------- */
function validateRolePermissions(rawPermissions: unknown, actorPermissions: string[]): string[] {
  if (!Array.isArray(rawPermissions) || rawPermissions.length === 0) {
    throw badRequest('At least one permission is required');
  }
  const normalized = Array.from(
    new Set(rawPermissions.map((p) => String(p ?? '').trim()).filter(Boolean)),
  );
  if (normalized.length === 0) {
    throw badRequest('At least one permission is required');
  }
  for (const perm of normalized) {
    if (!isValidPermission(perm)) {
      throw badRequest(`Invalid permission: ${perm}`);
    }
    if (!can(actorPermissions, perm)) {
      throw forbidden(`You cannot grant permission "${perm}" that your own role does not hold`);
    }
  }
  return normalized;
}

router.get(
  '/roles',
  requirePermission('roles:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT r.*, (SELECT COUNT(*)::int FROM tenant_users tu WHERE tu.role_id = r.id) AS user_count
         FROM roles r WHERE r.tenant_id = $1 ORDER BY r.is_system DESC, r.name`,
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
    const cleanName = String(name ?? '').trim();
    if (!cleanName) throw badRequest('Role name is required');
    const cleanPermissions = validateRolePermissions(permissions, req.ctx.permissions);
    const cleanDescription = description !== undefined && description !== null ? String(description).trim() || null : null;
    const rawCode = code ? String(code).trim() : cleanName;
    const roleCode = rawCode.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `role_${Date.now()}`;

    const duplicate = await one<{ id: string }>(
      'SELECT id FROM roles WHERE tenant_id = $1 AND code = $2',
      [req.ctx.tenantId, roleCode],
    );
    if (duplicate) {
      throw conflict(`A role with code "${roleCode}" already exists in this workspace`);
    }

    const row = await one<{ id: string; name: string; code: string }>(
      `INSERT INTO roles (tenant_id, code, name, description, permissions, is_system)
       VALUES ($1,$2,$3,$4,$5,false) RETURNING *`,
      [req.ctx.tenantId, roleCode, cleanName, cleanDescription, cleanPermissions],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'roles',
      entityId: row!.id,
      action: 'create',
      summary: `Created role ${cleanName}`,
    });
    res.status(201).json({ data: row });
  }),
);

router.patch(
  '/roles/:id',
  requirePermission('roles:write'),
  asyncHandler(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw badRequest('Invalid role ID');
    const existing = await one<{ id: string; name: string; is_system: boolean }>(
      'SELECT id, name, is_system FROM roles WHERE id = $1 AND tenant_id = $2',
      [req.params.id, req.ctx.tenantId],
    );
    if (!existing) throw notFound('Role not found in this workspace');
    if (existing.is_system) {
      throw conflict('The workspace administrator role cannot be modified.');
    }

    const { name, description, permissions } = req.body ?? {};
    const cleanName = name !== undefined ? String(name).trim() : undefined;
    if (cleanName !== undefined && !cleanName) {
      throw badRequest('Role name cannot be empty');
    }
    const cleanDescription = description !== undefined ? (String(description ?? '').trim() || null) : undefined;
    const cleanPermissions = permissions !== undefined
      ? validateRolePermissions(permissions, req.ctx.permissions)
      : undefined;

    const row = await one(
      `UPDATE roles
          SET name = COALESCE($3, name),
              description = CASE WHEN $4::boolean THEN $5 ELSE description END,
              permissions = COALESCE($6, permissions)
        WHERE id = $1 AND tenant_id = $2 AND is_system = false
        RETURNING *`,
      [
        req.params.id,
        req.ctx.tenantId,
        cleanName ?? null,
        cleanDescription !== undefined,
        cleanDescription ?? null,
        cleanPermissions ?? null,
      ],
    );
    if (!row) throw notFound('Role not found in this workspace');
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'roles',
      entityId: req.params.id,
      action: 'update',
      summary: `Updated role ${cleanName ?? existing.name}`,
    });
    res.json({ data: row });
  }),
);

router.delete(
  '/roles/:id',
  requirePermission('roles:write'),
  asyncHandler(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw badRequest('Invalid role ID');
    await withTransaction(async (client) => {
      const roleRes = await client.query<{ id: string; name: string; is_system: boolean }>(
        'SELECT id, name, is_system FROM roles WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
        [req.params.id, req.ctx.tenantId],
      );
      const role = roleRes.rows[0];
      if (!role) throw notFound('Role not found in this workspace');
      if (role.is_system) {
        throw conflict('The workspace administrator role cannot be deleted.');
      }
      const usage = await client.query<{ cnt: number }>(
        'SELECT COUNT(*)::int AS cnt FROM tenant_users WHERE tenant_id = $1 AND role_id = $2',
        [req.ctx.tenantId, role.id],
      );
      const assignedCount = usage.rows[0]?.cnt ?? 0;
      if (assignedCount > 0) {
        throw conflict(
          `Cannot delete "${role.name}" while ${assignedCount} member${assignedCount === 1 ? ' is' : 's are'} assigned to it. Reassign those members first.`,
        );
      }
      await client.query('DELETE FROM roles WHERE id = $1 AND tenant_id = $2', [role.id, req.ctx.tenantId]);
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'roles',
          entityId: role.id,
          action: 'delete',
          summary: `Deleted role ${role.name}`,
        },
        client,
      );
    });
    res.status(204).send();
  }),
);

/* ------------------------- SUPER ADMIN DASHBOARD ----------------------- */
router.get(
  '/superadmin/overview',
  requirePermission('tenants:read'),
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const auditPage = Math.max(1, Number(req.query.auditPage ?? 1) || 1);
    const auditPageSize = Math.min(100, Math.max(5, Number(req.query.auditPageSize ?? 10) || 10));
    const auditOffset = (auditPage - 1) * auditPageSize;
    const usersPage = Math.max(1, Number(req.query.usersPage ?? 1) || 1);
    const usersPageSize = Math.min(100, Math.max(5, Number(req.query.usersPageSize ?? 10) || 10));
    const usersOffset = (usersPage - 1) * usersPageSize;

    const [
      adminUser,
      adminSessions,
      tenantRows,
      pendingRegistrations,
      pendingPlanRequests,
      platformUsers,
      recentAudit,
      auditCountRow,
      totalsRow,
      aiSummaryRow,
    ] = await Promise.all([
      one<{
        id: string;
        email: string;
        full_name: string;
        phone: string | null;
        mobile: string | null;
        status: string;
        is_platform_admin: boolean;
        mfa_enabled: boolean;
        last_login_at: string | null;
        created_at: string;
      }>(
        `SELECT id, email, full_name, phone, mobile, status, is_platform_admin,
                COALESCE(mfa_enabled, false) AS mfa_enabled, last_login_at, created_at
           FROM users WHERE id = $1`,
        [req.ctx.userId],
      ),
      query(
        `SELECT s.id, s.device_name, s.browser, s.os, s.ip_address, s.last_seen_at, s.created_at,
                t.name AS tenant_name, t.code AS tenant_code
           FROM user_sessions s
           LEFT JOIN tenants t ON t.id = s.tenant_id
          WHERE s.user_id = $1 AND s.is_revoked = false AND s.expires_at > now()
          ORDER BY s.last_seen_at DESC
          LIMIT 8`,
        [req.ctx.userId],
      ),
      query(
        `SELECT t.id, t.code, t.name, t.legal_name, t.mode, t.plan, t.status, t.gstin, t.state_code, t.created_at,
                s.plan AS subscription_plan, s.status AS subscription_status,
                COALESCE(s.mrr, 0)::float8 AS mrr,
                COALESCE(s.seats, 0)::int AS seats,
                COALESCE(s.seats_used, 0)::int AS seats_used,
                s.renews_on,
                COALESCE(s.modules, '{}'::text[]) AS modules,
                (SELECT COUNT(*)::int FROM tenant_users tu WHERE tu.tenant_id = t.id AND tu.status <> 'disabled') AS user_count,
                (SELECT COUNT(*)::int FROM accounts a WHERE a.tenant_id = t.id) AS account_count,
                (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = t.id) AS lead_count,
                (SELECT COUNT(*)::int FROM opportunities o WHERE o.tenant_id = t.id) AS opportunity_count,
                (SELECT COALESCE(SUM(o.amount), 0)::float8 FROM opportunities o WHERE o.tenant_id = t.id AND o.stage NOT IN ('won','lost')) AS pipeline_value,
                (SELECT COALESCE(SUM(i.total), 0)::float8 FROM invoices i WHERE i.tenant_id = t.id AND i.status <> 'draft') AS billed,
                (SELECT COALESCE(SUM(p.amount), 0)::float8 FROM payments p WHERE p.tenant_id = t.id) AS collected,
                (SELECT COUNT(*)::int FROM tickets tk WHERE tk.tenant_id = t.id AND tk.status IN ('open','in_progress','pending_customer','reopened')) AS open_tickets,
                (SELECT COUNT(*)::int FROM projects pr WHERE pr.tenant_id = t.id AND pr.status NOT IN ('completed','cancelled')) AS active_projects,
                (SELECT COALESCE(SUM(ai.total_tokens), 0)::bigint FROM ai_usage_logs ai WHERE ai.tenant_id = t.id AND ai.created_at >= now() - interval '30 days') AS ai_tokens_30d,
                (SELECT COALESCE(SUM(ai.estimated_cost_inr), 0)::float8 FROM ai_usage_logs ai WHERE ai.tenant_id = t.id AND ai.created_at >= now() - interval '30 days') AS ai_cost_inr_30d,
                (SELECT u.email FROM tenant_users tu JOIN users u ON u.id = tu.user_id JOIN roles r ON r.id = tu.role_id
                  WHERE tu.tenant_id = t.id AND r.code IN ('tenant_admin','platform_admin') ORDER BY tu.created_at LIMIT 1) AS admin_email,
                (SELECT u.full_name FROM tenant_users tu JOIN users u ON u.id = tu.user_id JOIN roles r ON r.id = tu.role_id
                  WHERE tu.tenant_id = t.id AND r.code IN ('tenant_admin','platform_admin') ORDER BY tu.created_at LIMIT 1) AS admin_name
           FROM tenants t
           LEFT JOIN subscriptions s ON s.tenant_id = t.id
          ORDER BY CASE WHEN t.mode = 'internal' THEN 0 ELSE 1 END, t.created_at ASC`,
      ),
      query(
        `SELECT id, full_name, email, phone, company_name, team_size, requested_plan, focus_area, notes, status, created_at
           FROM demo_registrations
          WHERE status = 'pending'
          ORDER BY created_at DESC`,
      ),
      query(
        `SELECT pcr.id, pcr.tenant_id, t.name AS tenant_name, t.code AS tenant_code,
                pcr.current_plan, pcr.requested_plan, pcr.requested_seats, pcr.notes, pcr.status, pcr.created_at,
                u.full_name AS requested_by_name, u.email AS requested_by_email
           FROM plan_change_requests pcr
           JOIN tenants t ON t.id = pcr.tenant_id
           LEFT JOIN users u ON u.id = pcr.requested_by
          WHERE pcr.status = 'pending'
          ORDER BY pcr.created_at DESC`,
      ),
      query(
        `SELECT u.id, u.email, u.full_name, u.status, u.is_platform_admin, u.last_login_at, u.created_at,
                COUNT(DISTINCT tu.tenant_id)::int AS workspace_count,
                COALESCE(STRING_AGG(DISTINCT t.name, ', '), '') AS workspace_names
           FROM users u
           LEFT JOIN tenant_users tu ON tu.user_id = u.id AND tu.status <> 'disabled'
           LEFT JOIN tenants t ON t.id = tu.tenant_id
          GROUP BY u.id
          ORDER BY u.is_platform_admin DESC, u.last_login_at DESC NULLS LAST, u.created_at DESC
          LIMIT $1 OFFSET $2`,
        [usersPageSize, usersOffset],
      ),
      query(
        `SELECT al.id, al.tenant_id, t.name AS tenant_name, t.code AS tenant_code,
                al.user_name, al.entity, al.action, al.summary, al.ip, al.created_at
           FROM audit_log al
           LEFT JOIN tenants t ON t.id = al.tenant_id
          ORDER BY al.created_at DESC
          LIMIT $1 OFFSET $2`,
        [auditPageSize, auditOffset],
      ),
      one<{ total: number }>(`SELECT COUNT(*)::int AS total FROM audit_log`),
      one<{
        total_users: number;
        active_users: number;
        total_leads: number;
        total_opportunities: number;
        total_pipeline_value: number;
        total_accounts: number;
        total_billed: number;
        total_collected: number;
        open_tickets: number;
        active_projects: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM users) AS total_users,
           (SELECT COUNT(*)::int FROM users WHERE status = 'active') AS active_users,
           (SELECT COUNT(*)::int FROM leads) AS total_leads,
           (SELECT COUNT(*)::int FROM opportunities) AS total_opportunities,
           (SELECT COALESCE(SUM(amount), 0)::float8 FROM opportunities WHERE stage NOT IN ('won','lost')) AS total_pipeline_value,
           (SELECT COUNT(*)::int FROM accounts) AS total_accounts,
           (SELECT COALESCE(SUM(total), 0)::float8 FROM invoices WHERE status <> 'draft') AS total_billed,
           (SELECT COALESCE(SUM(amount), 0)::float8 FROM payments) AS total_collected,
           (SELECT COUNT(*)::int FROM tickets WHERE status IN ('open','in_progress','pending_customer','reopened')) AS open_tickets,
           (SELECT COUNT(*)::int FROM projects WHERE status NOT IN ('completed','cancelled')) AS active_projects`,
      ),
      one<{ calls_30d: number; tokens_30d: number; cost_inr_30d: number }>(
        `SELECT COUNT(*)::int AS calls_30d,
                COALESCE(SUM(total_tokens), 0)::bigint AS tokens_30d,
                COALESCE(SUM(estimated_cost_inr), 0)::float8 AS cost_inr_30d
           FROM ai_usage_logs
          WHERE created_at >= now() - interval '30 days'`,
      ),
    ]);

    const tenantsList = tenantRows as Array<any>;
    const planMap = new Map<string, { plan: string; tenants: number; mrr: number; seats_used: number; seats: number }>();
    let totalMrr = 0;
    let totalSeats = 0;
    let seatsUsed = 0;
    let activeTenants = 0;
    let trialTenants = 0;
    let suspendedTenants = 0;
    let saasTenants = 0;
    let internalTenants = 0;

    for (const t of tenantsList) {
      if (t.status === 'active') activeTenants++;
      else if (t.status === 'trial') trialTenants++;
      else if (t.status === 'suspended') suspendedTenants++;

      if (t.mode === 'internal') internalTenants++;
      else saasTenants++;

      const mrr = t.status === 'suspended' ? 0 : Number(t.mrr ?? 0);
      totalMrr += mrr;
      totalSeats += Number(t.seats ?? 0);
      seatsUsed += Number(t.seats_used ?? 0);

      const pKey = String(t.subscription_plan || t.plan || 'starter').toLowerCase();
      const cur = planMap.get(pKey) ?? { plan: pKey, tenants: 0, mrr: 0, seats_used: 0, seats: 0 };
      cur.tenants += 1;
      cur.mrr += mrr;
      cur.seats_used += Number(t.seats_used ?? 0);
      cur.seats += Number(t.seats ?? 0);
      planMap.set(pKey, cur);
    }

    res.json({
      data: {
        profile: adminUser,
        activeSessions: adminSessions,
        summary: {
          totalTenants: tenantsList.length,
          activeTenants,
          trialTenants,
          suspendedTenants,
          saasTenants,
          internalTenants,
          totalMrr,
          arrProjected: totalMrr * 12,
          totalSeats,
          seatsUsed,
          pendingRegistrations: pendingRegistrations.length,
          pendingPlanRequests: pendingPlanRequests.length,
          totalUsers: Number(totalsRow?.total_users ?? 0),
          activeUsers: Number(totalsRow?.active_users ?? 0),
          totalLeads: Number(totalsRow?.total_leads ?? 0),
          totalOpportunities: Number(totalsRow?.total_opportunities ?? 0),
          totalPipelineValue: Number(totalsRow?.total_pipeline_value ?? 0),
          totalAccounts: Number(totalsRow?.total_accounts ?? 0),
          totalBilled: Number(totalsRow?.total_billed ?? 0),
          totalCollected: Number(totalsRow?.total_collected ?? 0),
          openTickets: Number(totalsRow?.open_tickets ?? 0),
          activeProjects: Number(totalsRow?.active_projects ?? 0),
          aiCalls30d: Number(aiSummaryRow?.calls_30d ?? 0),
          aiTokens30d: Number(aiSummaryRow?.tokens_30d ?? 0),
          aiCostInr30d: Number(aiSummaryRow?.cost_inr_30d ?? 0),
        },
        tenants: tenantsList.map((t) => ({
          ...t,
          ai_tokens_30d: Number(t.ai_tokens_30d ?? 0),
        })),
        planBreakdown: Array.from(planMap.values()),
        pendingRegistrations,
        pendingPlanRequests,
        platformUsers,
        usersPagination: {
          page: usersPage,
          pageSize: usersPageSize,
          total: Number(totalsRow?.total_users ?? 0),
          totalPages: Math.max(1, Math.ceil(Number(totalsRow?.total_users ?? 0) / usersPageSize)),
        },
        recentAudit,
        auditPagination: {
          page: auditPage,
          pageSize: auditPageSize,
          total: Number(auditCountRow?.total ?? 0),
          totalPages: Math.max(1, Math.ceil(Number(auditCountRow?.total ?? 0) / auditPageSize)),
        },
      },
    });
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
              (SELECT COALESCE(SUM(i.total),0)::float FROM invoices i WHERE i.tenant_id = t.id AND i.status <> 'draft') AS billed,
              (SELECT u.email FROM tenant_users tu JOIN users u ON u.id = tu.user_id JOIN roles r ON r.id = tu.role_id
                WHERE tu.tenant_id = t.id AND r.code IN ('tenant_admin','platform_admin') ORDER BY tu.created_at LIMIT 1) AS admin_email
         FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id
        ORDER BY CASE WHEN t.mode = 'internal' THEN 0 ELSE 1 END, t.name`,
    );
    res.json({ data: rows, meta: { modules: MODULE_ENTITLEMENTS } });
  }),
);

router.post(
  '/tenants',
  requirePermission('tenants:write'),
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const { name, code, legalName, mode, plan, gstin, stateCode, adminEmail, adminPassword, modules } = req.body ?? {};
    if (!name || !code) throw badRequest('Tenant name and code are required');
    const trimmedPassword = adminPassword !== undefined ? String(adminPassword).trim() : '';
    if (trimmedPassword && trimmedPassword.length < 6) {
      throw badRequest('Admin password must be at least 6 characters');
    }
    const chosenPassword = trimmedPassword || 'Welcome@123';
    const created = await withTransaction(async (client) => {
      const planSpec = await getDbPlanSpec(typeof plan === 'string' ? plan : 'growth', client);
      const defaultLogoUrl = typeof req.body?.logoUrl === 'string' && req.body.logoUrl.trim()
        ? req.body.logoUrl.trim()
        : '/assets/aistudio/coreenact-logo_bfc38e0e.png';
      const resolvedMode: 'internal' | 'saas' = mode === 'internal' ? 'internal' : 'saas';
      const tenant = await client.query(
        `INSERT INTO tenants (code, name, legal_name, mode, plan, gstin, state_code, logo_initials, status, settings)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active',$9::jsonb) RETURNING *`,
        [code, name, legalName ?? name, resolvedMode, planSpec.code, gstin ?? null,
         stateCode ?? '29', name.slice(0, 2).toUpperCase(),
         JSON.stringify({
           fiscal_year_start: '04-01',
           invoice_prefix: 'INV',
           logo_url: defaultLogoUrl,
           migrations: { remove_predefined_users_roles_2026_12_15: true },
         })],
      );
      const tenantId = tenant.rows[0].id;
      const bootstrapRoles = bootstrapRolesForWorkspace(resolvedMode);
      let adminRoleId: string | null = null;
      for (const role of bootstrapRoles) {
        const insertedRole = await client.query<{ id: string }>(
          `INSERT INTO roles (tenant_id, code, name, description, permissions, is_system)
           VALUES ($1,$2,$3,$4,$5,true) RETURNING id`,
          [tenantId, role.code, role.name, role.description, role.permissions],
        );
        adminRoleId = insertedRole.rows[0]?.id ?? adminRoleId;
      }
      await client.query(
        `INSERT INTO subscriptions (tenant_id, plan, modules, seats, seats_used, mrr, status, renews_on)
         VALUES ($1,$2,$3,$4,0,$5,'active', CURRENT_DATE + INTERVAL '1 year')`,
        [tenantId, planSpec.code, modules ?? planSpec.modules, planSpec.seats, planSpec.mrr],
      );
      let createdNewUser = false;
      if (adminEmail && adminRoleId) {
        let user = await client.query('SELECT id FROM users WHERE lower(email) = lower($1)', [adminEmail]);
        if (!user.rows[0]) {
          const hash = await bcrypt.hash(chosenPassword, 10);
          user = await client.query(
            `INSERT INTO users (email, full_name, password_hash, avatar_initials)
             VALUES (lower($1), $2, $3, $4) RETURNING id`,
            [adminEmail, adminEmail.split('@')[0], hash, adminEmail.slice(0, 2).toUpperCase()],
          );
          createdNewUser = true;
        }
        await client.query(
          `INSERT INTO tenant_users (tenant_id, user_id, role_id, title, status)
           VALUES ($1,$2,$3,'Workspace Owner','active')`,
          [tenantId, user.rows[0].id, adminRoleId],
        );
        await client.query('UPDATE subscriptions SET seats_used = 1 WHERE tenant_id = $1', [tenantId]);
      }
      const auditTenantId =
        req.ctx.tenantMode === 'internal'
          ? req.ctx.tenantId
          : (await client.query<{ id: string }>(`SELECT id FROM tenants WHERE mode = 'internal' ORDER BY created_at LIMIT 1`)).rows[0]?.id ?? req.ctx.tenantId;
      await recordAudit(
        { tenantId: auditTenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tenants', entityId: tenantId, action: 'provision',
          summary: `Provisioned tenant ${name}` },
        client,
      );
      return {
        ...tenant.rows[0],
        admin_email: adminEmail ? String(adminEmail).toLowerCase() : null,
        initial_password: createdNewUser ? chosenPassword : null,
      };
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.post(
  '/tenants/:id/login',
  requirePermission('tenants:read'),
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const tenantId = req.params.id;
    if (!UUID_RE.test(tenantId)) throw badRequest('Invalid tenant ID');

    const tenant = await one<{ id: string; code: string; name: string; mode: string; status: string }>(
      'SELECT id, code, name, mode, status FROM tenants WHERE id = $1',
      [tenantId],
    );
    if (!tenant) throw notFound('Tenant not found');
    if (tenant.status === 'suspended') {
      throw conflict('Suspended tenants cannot be accessed. Activate the tenant first.');
    }

    const ctx = await loadContext(req.ctx.userId, tenant.id);
    if (!ctx) throw forbidden('Unable to open this workspace.');

    const userVer = await one<{ token_version: number }>(
      'SELECT COALESCE(token_version, 1) AS token_version FROM users WHERE id = $1',
      [ctx.userId],
    );
    const tokenVersion = userVer?.token_version ?? 1;
    let sid = req.ctx.sessionId;
    const refreshToken = generateRefreshToken();
    const refreshHash = hashRefreshToken(refreshToken);
    const expiresAt = new Date(Date.now() + getRefreshTokenTtlMs()).toISOString();
    if (sid) {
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
      const inserted = await one<{ id: string }>(
        `INSERT INTO user_sessions
           (user_id, tenant_id, device_name, user_agent, expires_at, refresh_token_hash, token_version)
         VALUES ($1, $2, 'Web Browser', $3, $4, $5, $6)
         RETURNING id`,
        [ctx.userId, ctx.tenantId, String(req.headers['user-agent'] ?? '').slice(0, 300), expiresAt, refreshHash, tokenVersion],
      );
      sid = inserted?.id;
    }
    const token = signToken({
      sub: ctx.userId,
      tenantId: ctx.tenantId,
      sid,
      tv: tokenVersion,
    });

    setAuthCookies(req, res, token, refreshToken);
    const me = await buildMePayload(ctx);
    res.json({
      data: {
        token,
        access_token: token,
        expires_in: Math.floor(getAccessTokenTtlMs() / 1000),
        tenant: { id: tenant.id, code: tenant.code, name: tenant.name, mode: tenant.mode },
        me,
      },
    });
  }),
);

router.post(
  '/tenants/:id/clear-data',
  requirePermission('tenants:write'),
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const tenantId = req.params.id;
    if (!UUID_RE.test(tenantId)) throw badRequest('Invalid tenant ID');

    const result = await withTransaction(async (client) => {
      const tRes = await client.query<{ id: string; code: string; name: string; mode: string }>(
        'SELECT id, code, name, mode FROM tenants WHERE id = $1 FOR UPDATE',
        [tenantId],
      );
      const tenant = tRes.rows[0];
      if (!tenant) throw notFound('Tenant not found');

      const cleared = await clearTenantDataWithClient(client, tenant.id);

      const auditTenantId =
        req.ctx.tenantMode === 'internal'
          ? req.ctx.tenantId
          : (await client.query<{ id: string }>(`SELECT id FROM tenants WHERE mode = 'internal' ORDER BY created_at LIMIT 1`)).rows[0]?.id ?? req.ctx.tenantId;

      if (auditTenantId !== tenant.id) {
        await recordAudit(
          {
            tenantId: auditTenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity: 'tenants',
            entityId: tenant.id,
            action: 'clear_data',
            summary: `Cleared ${cleared.totalDeleted} business records from tenant ${tenant.name} (${tenant.code})`,
            changes: { id: tenant.id, code: tenant.code, name: tenant.name, totalDeleted: cleared.totalDeleted },
          },
          client,
        );
      }

      return { tenant, ...cleared };
    });

    res.json({ data: result });
  }),
);

router.delete(
  '/tenants/:id',
  requireAnyPermission('tenants:delete', 'tenants:write'),
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const tenantId = req.params.id;
    if (!UUID_RE.test(tenantId)) throw badRequest('Invalid tenant ID');

    await withTransaction(async (client) => {
      const tRes = await client.query<{ id: string; code: string; name: string; mode: string }>(
        'SELECT id, code, name, mode FROM tenants WHERE id = $1 FOR UPDATE',
        [tenantId],
      );
      const tenant = tRes.rows[0];
      if (!tenant) throw notFound('Tenant not found');
      if (tenant.mode === 'internal') {
        throw conflict('Internal workspaces cannot be deleted.');
      }
      if (tenant.id === req.ctx.tenantId) {
        throw conflict('You cannot delete the currently active workspace. Switch to another workspace first.');
      }

      const memberRes = await client.query<{ user_id: string }>(
        'SELECT user_id FROM tenant_users WHERE tenant_id = $1',
        [tenant.id],
      );
      const formerUserIds = memberRes.rows.map((r) => r.user_id);

      // Remove memberships first so cascading delete on roles does not hit tenant_users.role_id FK.
      await client.query('DELETE FROM tenant_users WHERE tenant_id = $1', [tenant.id]);
      await client.query('DELETE FROM notifications WHERE tenant_id = $1', [tenant.id]);
      await client.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenant.id]);
      await client.query('DELETE FROM tenants WHERE id = $1', [tenant.id]);

      // Clean up non-platform-admin users who no longer belong to any tenant so their emails can be reused.
      let removedUsers = 0;
      for (const uid of formerUserIds) {
        await client.query('SAVEPOINT cleanup_orphan_user');
        try {
          const delUser = await client.query(
            `DELETE FROM users
              WHERE id = $1
                AND is_platform_admin = false
                AND NOT EXISTS (SELECT 1 FROM tenant_users tu WHERE tu.user_id = users.id)
              RETURNING id`,
            [uid],
          );
          if (delUser.rows.length > 0) removedUsers += 1;
          await client.query('RELEASE SAVEPOINT cleanup_orphan_user');
        } catch (err: any) {
          await client.query('ROLLBACK TO SAVEPOINT cleanup_orphan_user');
          if (err?.code !== '23503') throw err;
        }
      }

      const auditTenantId =
        req.ctx.tenantMode === 'internal'
          ? req.ctx.tenantId
          : (await client.query<{ id: string }>(`SELECT id FROM tenants WHERE mode = 'internal' ORDER BY created_at LIMIT 1`)).rows[0]?.id ?? req.ctx.tenantId;
      await recordAudit(
        {
          tenantId: auditTenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'tenants',
          entityId: tenant.id,
          action: 'delete',
          summary: `Deleted tenant ${tenant.name} (${tenant.code})`,
          changes: { id: tenant.id, code: tenant.code, name: tenant.name, removed_users: removedUsers },
        },
        client,
      );
    });

    res.status(204).send();
  }),
);

/* ------------------------------ SETTINGS ------------------------------ */
router.get(
  '/settings',
  asyncHandler(async (req, res) => {
    const [tenant, subscription, pendingPlanRequest, plans, entitlements] = await Promise.all([
      one('SELECT * FROM tenants WHERE id = $1', [req.ctx.tenantId]),
      one('SELECT * FROM subscriptions WHERE tenant_id = $1', [req.ctx.tenantId]),
      one(
        `SELECT id, current_plan, requested_plan, requested_seats, status, created_at
           FROM plan_change_requests
          WHERE tenant_id = $1 AND status = 'pending'
          ORDER BY created_at DESC LIMIT 1`,
        [req.ctx.tenantId],
      ),
      listDbPlans(false),
      getTenantEffectiveEntitlements(req.ctx.tenantId, req.ctx.tenantMode),
    ]);
    res.json({
      data: {
        tenant,
        subscription,
        pendingPlanRequest,
        entitlements: MODULE_ENTITLEMENTS,
        effectiveEntitlements: entitlements,
        plans,
      },
    });
  }),
);

router.get(
  '/plans',
  asyncHandler(async (_req, res) => {
    const plans = await listDbPlans(false);
    res.json({ data: plans });
  }),
);

async function applyTenantPlanChange(
  client: any,
  tenantId: string,
  planCode: string,
  requestedSeats: number | undefined,
  actor: { userId: string; userName: string },
) {
  const planSpec = await getDbPlanSpec(planCode, client);
  const subRes = await client.query(
    'SELECT seats, seats_used FROM subscriptions WHERE tenant_id = $1 FOR UPDATE',
    [tenantId],
  ) as { rows: Array<{ seats: number; seats_used: number }> };
  const current = subRes.rows[0];
  const nextSeats = requestedSeats !== undefined ? Math.max(planSpec.seats, Number(requestedSeats)) : planSpec.seats;
  if (current && nextSeats < current.seats_used) {
    throw conflict(`Cannot reduce seats below active members (${current.seats_used}). Remove members first.`);
  }
  await client.query(
    `UPDATE tenants SET plan = $2, status = 'active', updated_at = now() WHERE id = $1`,
    [tenantId, planSpec.code],
  );
  const nextSub = await client.query(
    `UPDATE subscriptions
        SET plan = $2,
            modules = $3,
            seats = $4,
            mrr = $5,
            status = 'active',
            renews_on = COALESCE(renews_on, CURRENT_DATE + INTERVAL '1 year')
      WHERE tenant_id = $1
      RETURNING *`,
    [tenantId, planSpec.code, planSpec.modules, nextSeats, planSpec.mrr],
  );
  await recordAudit(
    {
      tenantId,
      userId: actor.userId,
      userName: actor.userName,
      entity: 'subscriptions',
      entityId: tenantId,
      action: 'upgrade',
      summary: `Updated plan to ${planSpec.name} (${nextSeats} seats)`,
      changes: { plan: planSpec.code, seats: nextSeats, mrr: planSpec.mrr },
    },
    client,
  );
  return nextSub.rows[0];
}

router.post(
  '/subscription',
  requirePermission('tenants:write'),
  asyncHandler(async (req, res) => {
    const { plan, seats, notes } = req.body ?? {};
    const planSpec = await getDbPlanSpec(typeof plan === 'string' ? plan : undefined);

    if (req.ctx.isPlatformAdmin) {
      const updated = await withTransaction((client) =>
        applyTenantPlanChange(client, req.ctx.tenantId, planSpec.code, seats, req.ctx),
      );
      return res.json({ data: updated });
    }

    const { requestRow, adminEmails } = await withTransaction(async (client) => {
      const subRes = await client.query<{ plan: string; seats_used: number }>(
        'SELECT plan, seats_used FROM subscriptions WHERE tenant_id = $1 FOR UPDATE',
        [req.ctx.tenantId],
      );
      const sub = subRes.rows[0];
      const currentPlan = sub?.plan ?? 'growth';
      const nextSeats = seats !== undefined ? Math.max(planSpec.seats, Number(seats)) : planSpec.seats;
      if (sub && nextSeats < sub.seats_used) {
        throw conflict(`Cannot request a plan with fewer seats than active members (${sub.seats_used}).`);
      }

      const existingPending = await client.query<{ id: string }>(
        `SELECT id FROM plan_change_requests WHERE tenant_id = $1 AND status = 'pending' LIMIT 1`,
        [req.ctx.tenantId],
      );
      if (existingPending.rows[0]) {
        throw conflict('A plan change request is already pending Super Admin approval.');
      }

      const reqRes = await client.query(
        `INSERT INTO plan_change_requests (tenant_id, requested_by, current_plan, requested_plan, requested_seats, notes, status)
         VALUES ($1,$2,$3,$4,$5,$6,'pending') RETURNING *`,
        [req.ctx.tenantId, req.ctx.userId, currentPlan, planSpec.code, nextSeats, notes ? String(notes).trim() : null],
      );
      const createdReq = reqRes.rows[0];

      const admins = await client.query<{ user_id: string; tenant_id: string; email: string }>(
        `SELECT DISTINCT ON (u.id) u.id AS user_id, tu.tenant_id, u.email
           FROM users u
           JOIN tenant_users tu ON tu.user_id = u.id
          WHERE u.is_platform_admin = true AND u.status = 'active'`,
      );
      for (const adm of admins.rows) {
        await client.query(
          `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
           VALUES ($1,$2,$3,$4,'info','/admin/tenants')`,
          [
            adm.tenant_id,
            adm.user_id,
            `Plan change request: ${req.ctx.tenantName}`,
            `${req.ctx.userName} requested switch from ${currentPlan.toUpperCase()} to ${planSpec.name}.`,
          ],
        );
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'plan_change_requests',
          entityId: createdReq.id,
          action: 'request',
          summary: `Requested plan change from ${currentPlan} to ${planSpec.code}`,
        },
        client,
      );

      return {
        requestRow: createdReq,
        adminEmails: admins.rows.map((a) => a.email).filter(Boolean),
      };
    });

    await sendPlanChangeRequestEmail({
      admins: adminEmails,
      tenantName: req.ctx.tenantName,
      tenantCode: req.ctx.tenantCode,
      requesterName: req.ctx.userName,
      requesterEmail: req.ctx.email,
      currentPlan: requestRow.current_plan,
      requestedPlan: requestRow.requested_plan,
      requestedSeats: requestRow.requested_seats,
    });

    res.status(202).json({ data: { request: requestRow, pendingApproval: true } });
  }),
);

router.get(
  '/plan-requests',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const rows = await query(
      `SELECT pcr.*, t.name AS tenant_name, t.code AS tenant_code,
              u.full_name AS requester_name, u.email AS requester_email,
              rev.full_name AS reviewed_by_name
         FROM plan_change_requests pcr
         JOIN tenants t ON t.id = pcr.tenant_id
         LEFT JOIN users u ON u.id = pcr.requested_by
         LEFT JOIN users rev ON rev.id = pcr.reviewed_by
        ORDER BY CASE WHEN pcr.status = 'pending' THEN 0 ELSE 1 END, pcr.created_at DESC`,
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/plan-requests/:id/approve',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const result = await withTransaction(async (client) => {
      const reqRes = await client.query(
        'SELECT * FROM plan_change_requests WHERE id = $1 FOR UPDATE',
        [req.params.id],
      );
      const pcr = reqRes.rows[0];
      if (!pcr) throw notFound('Plan change request not found');
      if (pcr.status !== 'pending') throw conflict(`This request has already been ${pcr.status}`);

      const sub = await applyTenantPlanChange(
        client,
        pcr.tenant_id,
        pcr.requested_plan,
        pcr.requested_seats,
        req.ctx,
      );

      const upd = await client.query(
        `UPDATE plan_change_requests
            SET status = 'approved', reviewed_by = $2, reviewed_at = now()
          WHERE id = $1 RETURNING *`,
        [pcr.id, req.ctx.userId],
      );

      if (pcr.requested_by) {
        await client.query(
          `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
           VALUES ($1,$2,$3,$4,'success','/admin/settings')`,
          [
            pcr.tenant_id,
            pcr.requested_by,
            'Plan change approved',
            `Your workspace is now on the ${String(pcr.requested_plan).toUpperCase()} plan.`,
          ],
        );
      }

      const tenantMeta = await client.query<{ name: string }>(
        'SELECT name FROM tenants WHERE id = $1',
        [pcr.tenant_id],
      );
      const requesterMeta = pcr.requested_by
        ? await client.query<{ email: string; full_name: string }>(
            'SELECT email, full_name FROM users WHERE id = $1',
            [pcr.requested_by],
          )
        : { rows: [] };

      return {
        request: upd.rows[0],
        subscription: sub,
        tenantName: tenantMeta.rows[0]?.name ?? 'Workspace',
        requesterEmail: requesterMeta.rows[0]?.email ?? null,
        requesterName: requesterMeta.rows[0]?.full_name ?? 'Workspace Admin',
      };
    });

    if (result.requesterEmail) {
      await sendPlanChangeDecisionEmail({
        to: result.requesterEmail,
        fullName: result.requesterName,
        tenantName: result.tenantName,
        requestedPlan: result.request.requested_plan,
        approved: true,
      });
    }

    res.json({ data: result.request });
  }),
);

router.post(
  '/plan-requests/:id/reject',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Platform administrator access required');
    const reason = req.body?.reason ? String(req.body.reason).trim() : null;
    const result = await withTransaction(async (client) => {
      const reqRes = await client.query(
        `UPDATE plan_change_requests
            SET status = 'rejected', rejection_reason = $2, reviewed_by = $3, reviewed_at = now()
          WHERE id = $1 AND status = 'pending'
          RETURNING *`,
        [req.params.id, reason, req.ctx.userId],
      );
      const pcr = reqRes.rows[0];
      if (!pcr) throw notFound('Pending plan change request not found');

      if (pcr.requested_by) {
        await client.query(
          `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
           VALUES ($1,$2,$3,$4,'warning','/admin/settings')`,
          [
            pcr.tenant_id,
            pcr.requested_by,
            'Plan change declined',
            reason ? `Plan request declined: ${reason}` : 'Your plan change request was declined.',
          ],
        );
      }

      const tenantMeta = await client.query<{ name: string }>(
        'SELECT name FROM tenants WHERE id = $1',
        [pcr.tenant_id],
      );
      const requesterMeta = pcr.requested_by
        ? await client.query<{ email: string; full_name: string }>(
            'SELECT email, full_name FROM users WHERE id = $1',
            [pcr.requested_by],
          )
        : { rows: [] };

      return {
        request: pcr,
        tenantName: tenantMeta.rows[0]?.name ?? 'Workspace',
        requesterEmail: requesterMeta.rows[0]?.email ?? null,
        requesterName: requesterMeta.rows[0]?.full_name ?? 'Workspace Admin',
      };
    });

    if (result.requesterEmail) {
      await sendPlanChangeDecisionEmail({
        to: result.requesterEmail,
        fullName: result.requesterName,
        tenantName: result.tenantName,
        requestedPlan: result.request.requested_plan,
        approved: false,
        reason,
      });
    }

    res.json({ data: result.request });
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
          settings = CASE WHEN $13::jsonb IS NULL THEN settings ELSE COALESCE(settings, '{}'::jsonb) || $13::jsonb END,
          updated_at = now()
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

/* ----------------------- DEMO REGISTRATIONS (SUPERADMIN) --------------- */
router.get(
  '/registrations',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Super Admin access required');
    const rows = await query(
      `SELECT dr.id, dr.full_name, dr.email, dr.phone, dr.company_name, dr.team_size,
              dr.requested_plan, dr.billing_cycle,
              dr.focus_area, dr.notes, dr.status, dr.assigned_tenant_id, dr.assigned_role_id,
              dr.reviewed_by, dr.reviewed_at, dr.rejection_reason, dr.created_user_id, dr.created_at,
              t.name AS assigned_tenant_name, r.name AS assigned_role_name,
              rev.full_name AS reviewed_by_name
         FROM demo_registrations dr
         LEFT JOIN tenants t ON t.id = dr.assigned_tenant_id
         LEFT JOIN roles r ON r.id = dr.assigned_role_id
         LEFT JOIN users rev ON rev.id = dr.reviewed_by
        ORDER BY CASE WHEN dr.status = 'pending' THEN 0 ELSE 1 END, dr.created_at DESC`,
    );
    const workspaces = await query(
      `SELECT id, name, code, mode, plan FROM tenants WHERE status IN ('active', 'trial') ORDER BY mode DESC, name`,
    );
    const roles = await query(
      `SELECT id, tenant_id, code, name FROM roles ORDER BY is_system DESC, name`,
    );
    const pendingCount = rows.filter((r: any) => r.status === 'pending').length;
    res.json({ data: rows, meta: { pendingCount, workspaces, roles } });
  }),
);

router.post(
  '/registrations/:id/approve',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Super Admin access required');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
      throw badRequest('Invalid registration identifier');
    }
    const { tenantId, roleId, provisionWorkspace, workspaceName } = req.body ?? {};

    const result = await withTransaction(async (client) => {
      const regRes = await client.query(
        'SELECT * FROM demo_registrations WHERE id = $1 FOR UPDATE',
        [req.params.id],
      );
      const reg = regRes.rows[0];
      if (!reg) throw notFound('Registration not found');
      if (reg.status !== 'pending') {
        throw conflict(`This registration has already been ${reg.status}`);
      }

      let targetTenantId: string = tenantId || req.ctx.tenantId;
      let targetRoleId: string | null = roleId || null;

      if (provisionWorkspace) {
        const wsName = String(workspaceName || reg.company_name).trim();
        const baseCode = wsName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'DEMO';
        const uniqueCode = `${baseCode}${Math.floor(100 + Math.random() * 899)}`;
        const planSpec = await getDbPlanSpec(reg.requested_plan, client);
        const billingCycle = reg.billing_cycle === 'monthly' ? 'monthly' : 'annual';
        const trialDays = Math.max(1, Number(planSpec.trialDays || 14));
        const tRes = await client.query(
          `INSERT INTO tenants (code, name, legal_name, mode, plan, state_code, logo_initials, status, trial_ends_on, settings)
           VALUES ($1,$2,$3,'saas',$4,'29',$5,'trial', CURRENT_DATE + ($6::int * INTERVAL '1 day'), $7::jsonb) RETURNING id`,
          [uniqueCode, wsName, wsName, planSpec.code, wsName.slice(0, 2).toUpperCase(), trialDays,
           JSON.stringify({
             fiscal_year_start: '04-01',
             invoice_prefix: 'INV',
             logo_url: '/assets/aistudio/coreenact-logo_bfc38e0e.png',
             migrations: { remove_predefined_users_roles_2026_12_15: true },
           })],
        );
        targetTenantId = tRes.rows[0].id;
        for (const role of bootstrapRolesForWorkspace('saas')) {
          const inserted = await client.query<{ id: string }>(
            `INSERT INTO roles (tenant_id, code, name, description, permissions, is_system)
             VALUES ($1,$2,$3,$4,$5,true) RETURNING id`,
            [targetTenantId, role.code, role.name, role.description, role.permissions],
          );
          targetRoleId = inserted.rows[0]?.id ?? targetRoleId;
        }
        await client.query(
          `INSERT INTO subscriptions (tenant_id, plan, modules, seats, seats_used, status, mrr, billing_cycle, renews_on)
           VALUES ($1,$2,$3,$4,0,'trialing',$5,$6, CURRENT_DATE + ($7::int * INTERVAL '1 day'))`,
          [targetTenantId, planSpec.code, planSpec.modules, planSpec.seats, planSpec.mrr, billingCycle, trialDays],
        );
      }

      if (targetRoleId) {
        const validRole = await client.query<{ id: string }>(
          'SELECT id FROM roles WHERE id = $1 AND tenant_id = $2',
          [targetRoleId, targetTenantId],
        );
        if (!validRole.rows[0]) {
          throw badRequest('Selected role does not belong to the target workspace');
        }
      } else {
        const fallbackRole = await client.query<{ id: string }>(
          `SELECT id FROM roles
            WHERE tenant_id = $1
            ORDER BY is_system ASC, created_at ASC
            LIMIT 1`,
          [targetTenantId],
        );
        if (!fallbackRole.rows[0]) throw badRequest('No role found for the selected workspace');
        targetRoleId = fallbackRole.rows[0].id;
      }

      let userRes = await client.query('SELECT * FROM users WHERE lower(email) = lower($1)', [reg.email]);
      if (!userRes.rows[0]) {
        const initials = String(reg.full_name)
          .split(' ')
          .map((s: string) => s[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();
        userRes = await client.query(
          `INSERT INTO users (email, full_name, password_hash, phone, avatar_initials, status)
           VALUES (lower($1), $2, $3, $4, $5, 'active') RETURNING *`,
          [reg.email, reg.full_name, reg.password_hash, reg.phone ?? null, initials || 'FL'],
        );
      }
      const user = userRes.rows[0];

      const existingMember = await client.query(
        'SELECT id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2',
        [targetTenantId, user.id],
      );
      if (!existingMember.rows[0]) {
        const sub = await client.query<{ seats: number; seats_used: number }>(
          'SELECT seats, seats_used FROM subscriptions WHERE tenant_id = $1 FOR UPDATE',
          [targetTenantId],
        );
        if (sub.rows[0] && sub.rows[0].seats_used >= sub.rows[0].seats) {
          throw conflict(`Seat limit reached (${sub.rows[0].seats_used}/${sub.rows[0].seats}) for the selected workspace.`);
        }
        await client.query(
          `INSERT INTO tenant_users (tenant_id, user_id, role_id, title, status)
           VALUES ($1,$2,$3,$4,'active')`,
          [targetTenantId, user.id, targetRoleId, reg.focus_area ?? 'Demo Access'],
        );
        await client.query(
          'UPDATE subscriptions SET seats_used = seats_used + 1 WHERE tenant_id = $1',
          [targetTenantId],
        );
      }

      const updated = await client.query(
        `UPDATE demo_registrations
            SET status = 'approved',
                assigned_tenant_id = $2,
                assigned_role_id = $3,
                reviewed_by = $4,
                reviewed_at = now(),
                created_user_id = $5
          WHERE id = $1
          RETURNING id, full_name, email, phone, company_name, team_size, focus_area, notes,
                    status, assigned_tenant_id, assigned_role_id, reviewed_by, reviewed_at, created_user_id, created_at`,
        [reg.id, targetTenantId, targetRoleId, req.ctx.userId, user.id],
      );

      await client.query(
        `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link)
         VALUES ($1,$2,'Welcome to Flo360','Your workspace registration has been approved.','success','/')`,
        [targetTenantId, user.id],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'registrations',
          entityId: reg.id,
          action: 'approve',
          summary: `Approved live demo registration for ${reg.full_name} (${reg.company_name})`,
          changes: { tenant_id: targetTenantId, role_id: targetRoleId, provisionWorkspace: Boolean(provisionWorkspace) },
        },
        client,
      );

      const tenantInfo = await client.query<{ name: string; plan: string }>(
        'SELECT name, plan FROM tenants WHERE id = $1',
        [targetTenantId],
      );

      return {
        ...updated.rows[0],
        workspace_name: tenantInfo.rows[0]?.name ?? reg.company_name,
        plan_name: tenantInfo.rows[0]?.plan ?? reg.requested_plan ?? 'growth',
      };
    });

    const emailSent = await sendApprovalAcceptedEmail({
      to: result.email,
      fullName: result.full_name,
      workspaceName: result.workspace_name,
      planName: result.plan_name,
    });

    res.json({ data: { ...result, emailSent } });
  }),
);

router.post(
  '/registrations/:id/reject',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Super Admin access required');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
      throw badRequest('Invalid registration identifier');
    }
    const { reason } = req.body ?? {};
    const existing = await one<{ id: string; status: string }>(
      'SELECT id, status FROM demo_registrations WHERE id = $1',
      [req.params.id],
    );
    if (!existing) throw notFound('Registration not found — please refresh the list and try again.');
    if (existing.status !== 'pending') {
      throw conflict(`This registration has already been ${existing.status}.`);
    }
    const row = await one(
      `UPDATE demo_registrations
          SET status = 'rejected',
              rejection_reason = $2,
              reviewed_by = $3,
              reviewed_at = now()
        WHERE id = $1 AND status = 'pending'
        RETURNING id, full_name, email, company_name, status, rejection_reason, reviewed_at`,
      [req.params.id, reason ? String(reason).trim() : null, req.ctx.userId],
    );
    if (!row) throw conflict('This registration has already been processed.');
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'registrations',
      entityId: req.params.id,
      action: 'reject',
      summary: `Declined live demo registration for ${row.full_name} (${row.company_name})`,
      changes: { reason: reason ?? null },
    });
    const emailSent = await sendApprovalRejectedEmail({
      to: row.email,
      fullName: row.full_name,
      companyName: row.company_name,
      reason: row.rejection_reason,
    });
    res.json({ data: { ...row, emailSent } });
  }),
);

/* ------------ SUPER ADMIN COMMERCIAL PRICING & PLAN MANAGEMENT ---------- */
const planUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  shortName: z.string().trim().min(2).max(60).optional(),
  tagline: z.string().trim().min(2).max(300).optional(),
  badgeText: z.string().trim().max(60).nullable().optional(),
  isPopular: z.boolean().optional(),
  isCustom: z.boolean().optional(),
  annualPricePerUser: z.number().int().min(0).max(500_000).optional(),
  monthlyPricePerUser: z.number().int().min(0).max(500_000).optional(),
  annualTotalPerUser: z.number().int().min(0).max(6_000_000).optional(),
  seats: z.number().int().min(1).max(100_000).optional(),
  maxUsers: z.number().int().min(1).max(100_000).optional(),
  trialDays: z.number().int().min(1).max(90).optional(),
  modules: z.array(z.string().trim().min(1).max(60)).optional(),
  features: z.array(z.string().trim().min(1).max(200)).optional(),
  featureFlags: z.record(z.string(), z.boolean()).optional(),
  aiTier: z.string().trim().min(1).max(80).optional(),
  aiMonthlyCredits: z.number().int().min(0).max(10_000_000).optional(),
  aiMonthlyTokenLimit: z.number().int().min(0).max(1_000_000_000).optional(),
  aiAgentsEnabled: z.boolean().optional(),
  ctaLabel: z.string().trim().min(2).max(60).optional(),
  isActive: z.boolean().optional(),
  syncExistingTenants: z.boolean().optional(),
});

const addonSchema = z.object({
  code: z.string().trim().min(2).max(60).regex(/^[a-z0-9_]+$/).optional(),
  name: z.string().trim().min(2).max(160),
  priceLabel: z.string().trim().min(1).max(80),
  billingType: z.enum(['monthly', 'one_time', 'usage', 'custom']).default('monthly'),
  description: z.string().trim().max(400).optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
});

router.get(
  '/pricing',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Super Admin access required');
    const [plans, addons] = await Promise.all([listDbPlans(true), listDbAddons(true)]);
    res.json({
      data: {
        plans,
        addons,
        faqs: PRICING_FAQS,
        gstNote: PRICING_GST_NOTE,
        addonsNote: PRICING_ADDONS_NOTE,
        allModules: MODULE_ENTITLEMENTS,
      },
    });
  }),
);

router.patch(
  '/pricing/plans/:code',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Super Admin access required');
    const code = String(req.params.code || '').trim().toLowerCase();
    const existing = await one<any>('SELECT * FROM saas_plans WHERE code = $1', [code]);
    if (!existing) throw notFound(`Plan '${code}' not found`);

    const parsed = planUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid plan configuration', parsed.error.flatten());
    }
    const d = parsed.data;

    const nextAnnual = d.annualPricePerUser ?? Number(existing.annual_price_per_user);
    const nextMonthly = d.monthlyPricePerUser ?? Number(existing.monthly_price_per_user);
    const nextAnnualTotal =
      d.annualTotalPerUser !== undefined
        ? d.annualTotalPerUser
        : d.annualPricePerUser !== undefined
          ? nextAnnual * 12
          : Number(existing.annual_total_per_user);
    const nextSeats = d.seats ?? Number(existing.default_seats);
    const nextMaxUsers = d.maxUsers ?? Math.max(nextSeats, Number(existing.max_users));
    const nextFeatureFlags = d.featureFlags
      ? { ...(existing.feature_flags ?? {}), ...d.featureFlags }
      : existing.feature_flags;

    const updatedPlan = await withTransaction(async (client) => {
      if (d.isPopular === true) {
        await client.query(`UPDATE saas_plans SET is_popular = false WHERE code <> $1`, [code]);
      }

      await client.query(
        `UPDATE saas_plans SET
            name = COALESCE($2, name),
            short_name = COALESCE($3, short_name),
            tagline = COALESCE($4, tagline),
            badge_text = CASE WHEN $5::boolean THEN $6 ELSE badge_text END,
            is_popular = COALESCE($7, is_popular),
            is_custom = COALESCE($8, is_custom),
            annual_price_per_user = $9,
            monthly_price_per_user = $10,
            annual_total_per_user = $11,
            default_seats = $12,
            max_users = $13,
            trial_days = COALESCE($14, trial_days),
            modules = COALESCE($15, modules),
            features = COALESCE($16, features),
            feature_flags = $17::jsonb,
            ai_tier = COALESCE($18, ai_tier),
            ai_monthly_credits = COALESCE($19, ai_monthly_credits),
            ai_monthly_token_limit = COALESCE($20, ai_monthly_token_limit),
            ai_agents_enabled = COALESCE($21, ai_agents_enabled),
            cta_label = COALESCE($22, cta_label),
            is_active = COALESCE($23, is_active),
            updated_at = now()
          WHERE code = $1`,
        [
          code,
          d.name ?? null,
          d.shortName ?? null,
          d.tagline ?? null,
          d.badgeText !== undefined,
          d.badgeText ?? null,
          d.isPopular ?? null,
          d.isCustom ?? null,
          nextAnnual,
          nextMonthly,
          nextAnnualTotal,
          nextSeats,
          nextMaxUsers,
          d.trialDays ?? null,
          d.modules ?? null,
          d.features ?? null,
          JSON.stringify(nextFeatureFlags ?? {}),
          d.aiTier ?? null,
          d.aiMonthlyCredits ?? null,
          d.aiMonthlyTokenLimit ?? null,
          d.aiAgentsEnabled ?? null,
          d.ctaLabel ?? null,
          d.isActive ?? null,
        ],
      );

      if (d.syncExistingTenants) {
        const syncedMrr = (d.isCustom ?? existing.is_custom) ? 0 : nextAnnual * nextSeats;
        await client.query(
          `UPDATE subscriptions s
              SET modules = COALESCE($2, s.modules),
                  seats = GREATEST(s.seats_used, $3),
                  mrr = $4
             FROM tenants t
            WHERE s.tenant_id = t.id
              AND t.mode = 'saas'
              AND s.plan = $1`,
          [code, d.modules ?? null, nextMaxUsers, syncedMrr],
        );
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'saas_plans',
          entityId: code,
          action: 'update',
          summary: `Updated commercial pricing plan '${code}' (₹${nextAnnual}/user/mo, max ${nextMaxUsers} users, ${d.aiMonthlyCredits ?? existing.ai_monthly_credits} AI credits)`,
          changes: d,
        },
        client,
      );

      return getDbPlanSpec(code, client);
    });

    res.json({ data: updatedPlan });
  }),
);

router.post(
  '/pricing/addons',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Super Admin access required');
    const parsed = addonSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid add-on payload');
    const d = parsed.data;
    const code =
      d.code ||
      d.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 50) ||
      `addon_${Date.now()}`;

    const row = await one(
      `INSERT INTO saas_addons (code, name, price_label, billing_type, description, sort_order, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [code, d.name, d.priceLabel, d.billingType, d.description ?? '', d.sortOrder ?? 99, d.isActive !== false],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'saas_addons',
      entityId: row?.id,
      action: 'create',
      summary: `Created pricing add-on '${d.name}' (${d.priceLabel})`,
    });
    const addons = await listDbAddons(true);
    res.status(201).json({ data: addons.find((a) => a.id === row?.id) ?? row });
  }),
);

router.patch(
  '/pricing/addons/:id',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Super Admin access required');
    const parsed = addonSchema.partial().safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid add-on update');
    const d = parsed.data;
    const row = await one(
      `UPDATE saas_addons SET
          name = COALESCE($2, name),
          price_label = COALESCE($3, price_label),
          billing_type = COALESCE($4, billing_type),
          description = COALESCE($5, description),
          sort_order = COALESCE($6, sort_order),
          is_active = COALESCE($7, is_active),
          updated_at = now()
        WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        d.name ?? null,
        d.priceLabel ?? null,
        d.billingType ?? null,
        d.description ?? null,
        d.sortOrder ?? null,
        d.isActive ?? null,
      ],
    );
    if (!row) throw notFound('Add-on service not found');
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'saas_addons',
      entityId: req.params.id,
      action: 'update',
      summary: `Updated pricing add-on '${row.name}' (${row.price_label})`,
      changes: d,
    });
    const addons = await listDbAddons(true);
    res.json({ data: addons.find((a) => a.id === req.params.id) ?? row });
  }),
);

router.delete(
  '/pricing/addons/:id',
  asyncHandler(async (req, res) => {
    if (!req.ctx.isPlatformAdmin) throw forbidden('Super Admin access required');
    const row = await one('DELETE FROM saas_addons WHERE id = $1 RETURNING id, name', [req.params.id]);
    if (!row) throw notFound('Add-on service not found');
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'saas_addons',
      entityId: req.params.id,
      action: 'delete',
      summary: `Removed pricing add-on '${row.name}'`,
    });
    res.status(204).send();
  }),
);

export default router;
