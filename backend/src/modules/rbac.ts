import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '../core/http';
import { authenticate } from '../middleware/auth';
import { one, query, withTransaction } from '../db';
import { recordAudit } from '../core/audit';
import {
  DATA_SCOPES,
  FIELD_ACCESS_LEVELS,
  initializeBlankRoleMatrix,
  MASTER_ACTIONS,
  RBAC_ACTIONS,
  RBAC_MODULES,
  type DataScope,
  type FieldAccessLevel,
  type MasterAction,
  type RbacAction,
} from '../db/rbacSchema';
import {
  createActivationToken,
  csvCell,
  ensureHasMasterPermission,
  ensureHasRbacPermission,
  formatRoleCode,
  generateSecureTempPassword,
  getSubordinateUserIds,
  isSafeProfileImage,
  isValidAction,
  isValidFieldLevel,
  isValidMasterAction,
  isValidScope,
  nextRbacCode,
  recomputeHierarchyDepths,
  recordMasterAudit,
  requireReason,
  resolveUserRbac,
  syncLegacyRolePermissions,
} from '../core/rbacEngine';

const router = Router();
router.use(authenticate);

function isCompanyBootstrapAdmin(req: any): boolean {
  if (req.ctx.isPlatformAdmin) return true;
  const perms: string[] = req.ctx.permissions ?? [];
  return (
    perms.includes('*') ||
    req.ctx.roleCode === 'company_admin' ||
    req.ctx.roleCode === 'tenant_admin' ||
    req.ctx.roleCode === 'platform_admin'
  );
}

async function assertRbac(req: any, moduleKey: string, action: RbacAction, legacyFallback?: string) {
  if (isCompanyBootstrapAdmin(req)) return;
  const perms: string[] = req.ctx.permissions ?? [];
  if (legacyFallback) {
    const [mod] = legacyFallback.split(':');
    if (perms.includes(legacyFallback) || perms.includes(`${mod}:*`)) return;
  }
  const ok = await ensureHasRbacPermission(req.ctx.userId, req.ctx.tenantId, req.ctx.isPlatformAdmin, moduleKey, action);
  if (!ok) throw forbidden(`Missing permission: ${moduleKey}.${action}`);
}

async function assertMaster(req: any, masterKey: string, action: MasterAction) {
  if (isCompanyBootstrapAdmin(req)) return;
  const ok = await ensureHasMasterPermission(req.ctx.userId, req.ctx.tenantId, req.ctx.isPlatformAdmin, masterKey, action);
  if (!ok) throw forbidden(`Missing master permission: ${masterKey}.${action}`);
}

async function getMasterApprovalRule(tenantId: string, masterKey: string, actionKey: string) {
  return one<{
    approval_required: boolean;
    approval_level: number;
    approver_role_id: string | null;
    approver_user_id: string | null;
    reporting_manager_approval: boolean;
    escalation_hours: number;
  }>(
    `SELECT approval_required, approval_level, approver_role_id, approver_user_id,
            reporting_manager_approval, escalation_hours
       FROM rbac_master_approval_rules
      WHERE tenant_id = $1 AND master_key = $2 AND action_key = $3`,
    [tenantId, masterKey, actionKey],
  );
}

async function checkMasterDependencies(tenantId: string, masterType: string, code: string, name: string) {
  const deps: Array<{ entity: string; count: number }> = [];
  if (masterType === 'department') {
    const c = await one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM user_organization WHERE tenant_id = $1 AND department = $2`,
      [tenantId, name],
    );
    if ((c?.c ?? 0) > 0) deps.push({ entity: 'Users (Department)', count: c!.c });
  } else if (masterType === 'branch') {
    const c = await one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM user_organization WHERE tenant_id = $1 AND branch_location = $2`,
      [tenantId, name],
    );
    if ((c?.c ?? 0) > 0) deps.push({ entity: 'Users (Branch)', count: c!.c });
  } else if (masterType === 'designation') {
    const c = await one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM user_organization WHERE tenant_id = $1 AND designation = $2`,
      [tenantId, name],
    );
    if ((c?.c ?? 0) > 0) deps.push({ entity: 'Users (Designation)', count: c!.c });
  } else if (masterType === 'business_unit') {
    const c = await one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM user_organization WHERE tenant_id = $1 AND business_unit = $2`,
      [tenantId, name],
    );
    if ((c?.c ?? 0) > 0) deps.push({ entity: 'Users (Business Unit)', count: c!.c });
  } else if (masterType === 'territory') {
    const c = await one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM rbac_user_territories WHERE tenant_id = $1 AND territory_code = $2`,
      [tenantId, code],
    );
    if ((c?.c ?? 0) > 0) deps.push({ entity: 'Assigned User Territories', count: c!.c });
  } else if (masterType === 'cost_centre') {
    const c = await one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM user_organization WHERE tenant_id = $1 AND cost_centre = $2`,
      [tenantId, name],
    );
    if ((c?.c ?? 0) > 0) deps.push({ entity: 'Users (Cost Centre)', count: c!.c });
  }

  const children = await one<{ c: number }>(
    `SELECT COUNT(*)::int AS c FROM rbac_masters WHERE tenant_id = $1 AND parent_code = $2 AND is_deleted = false`,
    [tenantId, code],
  );
  if ((children?.c ?? 0) > 0) deps.push({ entity: 'Child Master Records', count: children!.c });
  return deps;
}

function masterTypeToKey(masterType: string): string {
  return masterType.endsWith('_master') ? masterType : `${masterType}_master`;
}

/* -------------------------------------------------------------------------- */
/* Bootstrap & My Effective Access                                             */
/* -------------------------------------------------------------------------- */

router.get(
  '/my-access',
  asyncHandler(async (req, res) => {
    const rbac = await resolveUserRbac(req.ctx.userId, req.ctx.tenantId);
    res.json({ data: rbac });
  }),
);

router.get(
  '/bootstrap',
  asyncHandler(async (req, res) => {
    const [masters, masterRegistry, roles, usersBrief, territories, tenants, pendingCount] = await Promise.all([
      query(
        `SELECT id, master_type, code, name, parent_code, is_active, is_deleted, delete_reason, updated_at::text AS updated_at
           FROM rbac_masters
          WHERE tenant_id = $1
          ORDER BY master_type, name ASC`,
        [req.ctx.tenantId],
      ),
      query(
        `SELECT master_key, label, group_name, master_type, description, available_actions, is_system, is_active, sort_order
           FROM rbac_master_registry
          WHERE is_active = true
          ORDER BY sort_order ASC, label ASC`,
      ),
      query(
        `SELECT r.id, r.code, r.name, r.description, r.is_system, r.tenant_id,
                COALESCE(rm.role_code, r.code) AS role_code,
                rm.parent_role_id,
                pr.name AS parent_role_name,
                COALESCE(rm.data_scope, 'own') AS data_scope,
                COALESCE(rm.approval_authority, false) AS approval_authority,
                COALESCE(rm.approval_limit, 0)::numeric AS approval_limit,
                COALESCE(rm.status, 'active') AS status,
                rm.effective_from::text AS effective_from,
                rm.effective_until::text AS effective_until,
                rm.created_reason, rm.updated_reason,
                (SELECT COUNT(*)::int FROM rbac_user_roles ur WHERE ur.tenant_id = $1 AND ur.role_id = r.id) AS user_count,
                (SELECT COUNT(*)::int FROM rbac_master_permissions mp WHERE mp.tenant_id = $1 AND mp.role_id = r.id AND mp.allowed = true) AS master_allowed_count
           FROM roles r
           LEFT JOIN rbac_role_meta rm ON rm.tenant_id = $1 AND rm.role_id = r.id
           LEFT JOIN roles pr ON pr.id = rm.parent_role_id
          WHERE r.tenant_id = $1 OR r.tenant_id IS NULL
          ORDER BY r.is_system DESC, r.name ASC`,
        [req.ctx.tenantId],
      ),
      query(
        `SELECT u.id, u.full_name, u.email, COALESCE(up.avatar_url, u.avatar_url) AS avatar_url,
                up.employee_code, uo.designation, uo.department
           FROM tenant_users tu
           JOIN users u ON u.id = tu.user_id
           LEFT JOIN user_profiles up ON up.tenant_id = tu.tenant_id AND up.user_id = u.id
           LEFT JOIN user_organization uo ON uo.tenant_id = tu.tenant_id AND uo.user_id = u.id
          WHERE tu.tenant_id = $1
          ORDER BY u.full_name ASC`,
        [req.ctx.tenantId],
      ),
      query(
        `SELECT code, name FROM rbac_masters
          WHERE tenant_id = $1 AND master_type = 'territory' AND is_active = true AND is_deleted = false
          ORDER BY name ASC`,
        [req.ctx.tenantId],
      ),
      req.ctx.isPlatformAdmin
        ? query(`SELECT id, code, name FROM tenants ORDER BY name ASC`)
        : query(`SELECT id, code, name FROM tenants WHERE id = $1`, [req.ctx.tenantId]),
      one<{ c: number }>(
        `SELECT COUNT(*)::int AS c FROM rbac_master_change_requests WHERE tenant_id = $1 AND status = 'pending'`,
        [req.ctx.tenantId],
      ),
    ]);

    res.json({
      data: {
        actions: RBAC_ACTIONS,
        master_actions: MASTER_ACTIONS,
        data_scopes: DATA_SCOPES,
        field_levels: FIELD_ACCESS_LEVELS,
        modules: RBAC_MODULES,
        master_registry: masterRegistry,
        masters,
        roles,
        managers: usersBrief,
        territories,
        companies: tenants,
        pending_change_requests: pendingCount?.c ?? 0,
      },
    });
  }),
);

/* -------------------------------------------------------------------------- */
/* Dynamic Master Registry (Auto-registers new masters into Matrix!)           */
/* -------------------------------------------------------------------------- */

router.get(
  '/master-registry',
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT master_key, label, group_name, master_type, description, available_actions, is_system, is_active, sort_order
         FROM rbac_master_registry
        ORDER BY sort_order ASC, label ASC`,
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/master-registry',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'manage_permissions');
    const label = String(req.body?.label ?? '').trim();
    const groupName = String(req.body?.group_name ?? 'Custom Masters').trim();
    const description = String(req.body?.description ?? '').trim();
    const reason = requireReason(req.body?.reason);
    if (!label) throw badRequest('Master name is required');

    const slug = formatRoleCode(req.body?.master_key ? String(req.body.master_key) : label);
    const masterKey = slug.endsWith('_master') ? slug : `${slug}_master`;
    const masterType = masterKey.replace(/_master$/, '');

    const row = await one(
      `INSERT INTO rbac_master_registry (master_key, label, group_name, master_type, description, available_actions, is_system, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, false, true, 100)
       ON CONFLICT (master_key) DO UPDATE SET label = EXCLUDED.label, group_name = EXCLUDED.group_name, description = EXCLUDED.description, is_active = true
       RETURNING master_key, label, group_name, master_type, description, available_actions, is_system, is_active`,
      [masterKey, label, groupName, masterType, description, JSON.stringify(MASTER_ACTIONS)],
    );

    await recordMasterAudit(
      { query },
      {
        tenantId: req.ctx.tenantId,
        masterKey: 'role_master',
        masterName: 'Master Registry',
        recordId: masterKey,
        actionKey: 'create',
        updatedValue: row,
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      },
    );

    res.status(201).json({ data: row });
  }),
);

/* -------------------------------------------------------------------------- */
/* Master Data CRUD (Mandatory Reason, Approval Queue, Dependency, Soft Del)  */
/* -------------------------------------------------------------------------- */

router.get(
  '/masters',
  asyncHandler(async (req, res) => {
    const typeFilter = req.query.type ? String(req.query.type) : null;
    const includeDeleted = req.query.includeDeleted === 'true';
    const conds = ['tenant_id = $1'];
    const params: unknown[] = [req.ctx.tenantId];
    if (typeFilter) {
      params.push(typeFilter);
      conds.push(`master_type = $${params.length}`);
    }
    if (!includeDeleted) conds.push('is_deleted = false');
    const rows = await query(
      `SELECT id, master_type, code, name, parent_code, metadata, is_active, is_deleted,
              delete_reason, created_at::text AS created_at, updated_at::text AS updated_at
         FROM rbac_masters
        WHERE ${conds.join(' AND ')}
        ORDER BY master_type, name ASC`,
      params,
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/masters',
  asyncHandler(async (req, res) => {
    const masterType = String(req.body?.master_type ?? '').trim().toLowerCase();
    const code = String(req.body?.code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
    const name = String(req.body?.name ?? '').trim();
    const parentCode = req.body?.parent_code ? String(req.body.parent_code).trim() : null;
    const reason = requireReason(req.body?.reason);
    if (!masterType || !code || !name) throw badRequest('master_type, code, and name are required');

    const masterKey = masterTypeToKey(masterType);
    const existing = await one<{
      id: string; code: string; name: string; parent_code: string | null; is_active: boolean; is_deleted: boolean;
    }>(
      `SELECT id, code, name, parent_code, is_active, is_deleted FROM rbac_masters
        WHERE tenant_id = $1 AND master_type = $2 AND code = $3`,
      [req.ctx.tenantId, masterType, code],
    );

    const actionKey: MasterAction = existing ? 'edit' : 'create';
    await assertMaster(req, masterKey, actionKey);

    const rule = await getMasterApprovalRule(req.ctx.tenantId, masterKey, actionKey);
    const newValue = { master_type: masterType, code, name, parent_code: parentCode, is_active: existing?.is_active ?? true };

    if (rule?.approval_required) {
      const reqRow = await one<{ id: string }>(
        `INSERT INTO rbac_master_change_requests
           (tenant_id, master_key, master_name, record_id, action_key, previous_value, updated_value,
            reason, requested_by, requested_name, requester_role, required_level, approver_role_id, approver_user_id)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,$13,$14)
         RETURNING id`,
        [
          req.ctx.tenantId,
          masterKey,
          masterType.replace(/_/g, ' '),
          existing?.id ?? code,
          actionKey,
          existing ? JSON.stringify(existing) : null,
          JSON.stringify(newValue),
          reason,
          req.ctx.userId,
          req.ctx.userName,
          req.ctx.roleName,
          rule.approval_level ?? 1,
          rule.approver_role_id ?? null,
          rule.approver_user_id ?? null,
        ],
      );
      await recordMasterAudit(
        { query },
        {
          tenantId: req.ctx.tenantId,
          masterKey,
          masterName: masterType.replace(/_/g, ' '),
          recordId: existing?.id ?? code,
          actionKey,
          previousValue: existing ?? null,
          updatedValue: newValue,
          reason,
          modifiedBy: req.ctx.userId,
          modifiedByName: req.ctx.userName,
          userRole: req.ctx.roleName,
          approvalStatus: 'pending',
        },
      );
      return res.status(202).json({
        data: { pending_approval: true, request_id: reqRow!.id, message: 'Submitted for maker-checker approval' },
      });
    }

    const row = await one<{ id: string }>(
      `INSERT INTO rbac_masters (tenant_id, master_type, code, name, parent_code, is_active, is_deleted, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, true, false, $6, now())
       ON CONFLICT (tenant_id, master_type, code)
       DO UPDATE SET name = EXCLUDED.name, parent_code = EXCLUDED.parent_code, is_deleted = false, updated_by = EXCLUDED.updated_by, updated_at = now()
       RETURNING id, master_type, code, name, parent_code, is_active, is_deleted, updated_at::text AS updated_at`,
      [req.ctx.tenantId, masterType, code, name, parentCode, req.ctx.userId],
    );

    await recordMasterAudit(
      { query },
      {
        tenantId: req.ctx.tenantId,
        masterKey,
        masterName: masterType.replace(/_/g, ' '),
        recordId: row!.id,
        actionKey,
        previousValue: existing ?? null,
        updatedValue: newValue,
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
        approvalStatus: 'not_required',
      },
    );

    res.status(existing ? 200 : 201).json({ data: row });
  }),
);

router.post(
  '/masters/:id/action',
  asyncHandler(async (req, res) => {
    const action = String(req.body?.action ?? '') as MasterAction;
    if (!['activate', 'deactivate', 'delete', 'restore'].includes(action)) {
      throw badRequest('Invalid master action');
    }
    const reason = requireReason(req.body?.reason);
    const existing = await one<{
      id: string; master_type: string; code: string; name: string; parent_code: string | null; is_active: boolean; is_deleted: boolean;
    }>(
      `SELECT id, master_type, code, name, parent_code, is_active, is_deleted FROM rbac_masters
        WHERE tenant_id = $1 AND id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!existing) throw notFound('Master record not found');

    const masterKey = masterTypeToKey(existing.master_type);
    await assertMaster(req, masterKey, action);

    const deps = action === 'delete'
      ? await checkMasterDependencies(req.ctx.tenantId, existing.master_type, existing.code, existing.name)
      : [];

    const rule = await getMasterApprovalRule(req.ctx.tenantId, masterKey, action);
    const nextState =
      action === 'activate' ? { ...existing, is_active: true, is_deleted: false }
        : action === 'deactivate' ? { ...existing, is_active: false }
          : action === 'restore' ? { ...existing, is_deleted: false, is_active: true }
            : { ...existing, is_deleted: true, is_active: false };

    if (rule?.approval_required) {
      const reqRow = await one<{ id: string }>(
        `INSERT INTO rbac_master_change_requests
           (tenant_id, master_key, master_name, record_id, action_key, previous_value, updated_value,
            reason, requested_by, requested_name, requester_role, required_level, approver_role_id, approver_user_id)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,$13,$14)
         RETURNING id`,
        [
          req.ctx.tenantId,
          masterKey,
          existing.master_type.replace(/_/g, ' '),
          existing.id,
          action,
          JSON.stringify(existing),
          JSON.stringify({ ...nextState, dependencies: deps }),
          reason,
          req.ctx.userId,
          req.ctx.userName,
          req.ctx.roleName,
          rule.approval_level ?? 1,
          rule.approver_role_id ?? null,
          rule.approver_user_id ?? null,
        ],
      );
      await recordMasterAudit(
        { query },
        {
          tenantId: req.ctx.tenantId,
          masterKey,
          masterName: existing.master_type.replace(/_/g, ' '),
          recordId: existing.id,
          actionKey: action,
          previousValue: existing,
          updatedValue: nextState,
          reason,
          modifiedBy: req.ctx.userId,
          modifiedByName: req.ctx.userName,
          userRole: req.ctx.roleName,
          approvalStatus: 'pending',
        },
      );
      return res.status(202).json({
        data: { pending_approval: true, request_id: reqRow!.id, dependencies: deps },
      });
    }

    // Soft-delete always preserves historical records (and safely protects referenced rows)
    if (action === 'delete') {
      await query(
        `UPDATE rbac_masters
            SET is_deleted = true, is_active = false, deleted_at = now(), deleted_by = $3, delete_reason = $4, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, existing.id, req.ctx.userId, reason],
      );
    } else if (action === 'restore') {
      await query(
        `UPDATE rbac_masters
            SET is_deleted = false, is_active = true, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_by = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, existing.id, req.ctx.userId],
      );
    } else {
      await query(
        `UPDATE rbac_masters SET is_active = $3, updated_by = $4, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, existing.id, action === 'activate', req.ctx.userId],
      );
    }

    await recordMasterAudit(
      { query },
      {
        tenantId: req.ctx.tenantId,
        masterKey,
        masterName: existing.master_type.replace(/_/g, ' '),
        recordId: existing.id,
        actionKey: action,
        previousValue: existing,
        updatedValue: { ...nextState, soft_deleted: action === 'delete', dependencies: deps },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
        approvalStatus: 'not_required',
      },
    );

    res.json({
      data: {
        ok: true,
        soft_deleted: action === 'delete',
        dependencies: deps,
        message: action === 'delete' && deps.length > 0
          ? `Soft-deleted safely (${deps.map((d) => `${d.count} ${d.entity}`).join(', ')} retained)`
          : `Master ${action} completed`,
      },
    });
  }),
);

/* -------------------------------------------------------------------------- */
/* Approval Workflow Rules & Maker-Checker Change Requests                     */
/* -------------------------------------------------------------------------- */

router.get(
  '/approval-rules',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'approval_matrix', 'view');
    const rows = await query(
      `SELECT ar.*, r.name AS approver_role_name, u.full_name AS approver_user_name, er.name AS escalation_role_name
         FROM rbac_master_approval_rules ar
         LEFT JOIN roles r ON r.id = ar.approver_role_id
         LEFT JOIN users u ON u.id = ar.approver_user_id
         LEFT JOIN roles er ON er.id = ar.escalation_role_id
        WHERE ar.tenant_id = $1`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.put(
  '/approval-rules',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'approval_matrix', 'edit');
    const reason = requireReason(req.body?.reason);
    const rules: any[] = Array.isArray(req.body?.rules) ? req.body.rules : [];
    if (rules.length === 0) throw badRequest('No approval rules provided');

    await withTransaction(async (client) => {
      for (const r of rules) {
        if (!r.master_key || !r.action_key) continue;
        await client.query(
          `INSERT INTO rbac_master_approval_rules
             (tenant_id, master_key, action_key, approval_required, approval_level, approver_role_id,
              approver_user_id, reporting_manager_approval, escalation_hours, escalation_role_id,
              mandatory_reason, updated_by, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6::uuid,$7::uuid,$8,$9,$10::uuid,true,$11,now())
           ON CONFLICT (tenant_id, master_key, action_key)
           DO UPDATE SET
             approval_required = EXCLUDED.approval_required,
             approval_level = EXCLUDED.approval_level,
             approver_role_id = EXCLUDED.approver_role_id,
             approver_user_id = EXCLUDED.approver_user_id,
             reporting_manager_approval = EXCLUDED.reporting_manager_approval,
             escalation_hours = EXCLUDED.escalation_hours,
             escalation_role_id = EXCLUDED.escalation_role_id,
             mandatory_reason = true,
             updated_by = EXCLUDED.updated_by,
             updated_at = now()`,
          [
            req.ctx.tenantId,
            String(r.master_key),
            String(r.action_key),
            Boolean(r.approval_required),
            Math.max(1, Math.min(5, Number(r.approval_level) || 1)),
            r.approver_role_id || null,
            r.approver_user_id || null,
            Boolean(r.reporting_manager_approval),
            Math.max(1, Number(r.escalation_hours) || 24),
            r.escalation_role_id || null,
            req.ctx.userId,
          ],
        );
      }

      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'approval_matrix',
        masterName: 'Approval Matrix',
        recordId: req.ctx.tenantId,
        actionKey: 'edit',
        updatedValue: { rules_updated: rules.length },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });
    });

    res.json({ data: { ok: true } });
  }),
);

router.get(
  '/change-requests',
  asyncHandler(async (req, res) => {
    const status = String(req.query.status ?? 'pending');
    const conds = ['cr.tenant_id = $1'];
    const params: unknown[] = [req.ctx.tenantId];
    if (status !== 'all') {
      params.push(status);
      conds.push(`cr.status = $${params.length}`);
    }
    const rows = await query(
      `SELECT cr.*, r.name AS approver_role_name, u.full_name AS approver_user_name
         FROM rbac_master_change_requests cr
         LEFT JOIN roles r ON r.id = cr.approver_role_id
         LEFT JOIN users u ON u.id = cr.approver_user_id
        WHERE ${conds.join(' AND ')}
        ORDER BY cr.created_at DESC LIMIT 100`,
      params,
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/change-requests/:id/decide',
  asyncHandler(async (req, res) => {
    const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
    if (!decision) throw badRequest('decision must be approve or reject');
    const reason = requireReason(req.body?.reason);

    await withTransaction(async (client) => {
      const crRes = await client.query<any>(
        `SELECT * FROM rbac_master_change_requests WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [req.ctx.tenantId, req.params.id],
      );
      const cr = crRes.rows[0];
      if (!cr) throw notFound('Change request not found');
      if (cr.status !== 'pending') throw badRequest('This request has already been decided');

      // Maker-checker enforcement: requester cannot approve their own request
      if (cr.requested_by === req.ctx.userId) {
        throw forbidden('Maker-checker violation: you cannot approve or reject your own change request');
      }

      if (!isCompanyBootstrapAdmin(req)) {
        const canAct = await ensureHasMasterPermission(
          req.ctx.userId,
          req.ctx.tenantId,
          req.ctx.isPlatformAdmin,
          cr.master_key,
          decision === 'approve' ? 'approve' : 'reject',
        );
        if (!canAct) throw forbidden(`Missing ${decision} permission for ${cr.master_name}`);
      }

      if (decision === 'approve') {
        const uv = cr.updated_value ?? {};
        if (cr.action_key === 'create' || cr.action_key === 'edit') {
          await client.query(
            `INSERT INTO rbac_masters (tenant_id, master_type, code, name, parent_code, is_active, is_deleted, updated_by, updated_at)
             VALUES ($1,$2,$3,$4,$5,true,false,$6,now())
             ON CONFLICT (tenant_id, master_type, code)
             DO UPDATE SET name = EXCLUDED.name, parent_code = EXCLUDED.parent_code, updated_by = EXCLUDED.updated_by, updated_at = now()`,
            [req.ctx.tenantId, uv.master_type, uv.code, uv.name, uv.parent_code ?? null, req.ctx.userId],
          );
        } else if (cr.action_key === 'delete') {
          await client.query(
            `UPDATE rbac_masters SET is_deleted = true, is_active = false, deleted_at = now(), deleted_by = $3, delete_reason = $4, updated_at = now()
              WHERE tenant_id = $1 AND id = $2`,
            [req.ctx.tenantId, cr.record_id, req.ctx.userId, cr.reason],
          );
        } else if (cr.action_key === 'restore') {
          await client.query(
            `UPDATE rbac_masters SET is_deleted = false, is_active = true, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now()
              WHERE tenant_id = $1 AND id = $2`,
            [req.ctx.tenantId, cr.record_id],
          );
        } else if (cr.action_key === 'activate' || cr.action_key === 'deactivate') {
          await client.query(
            `UPDATE rbac_masters SET is_active = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
            [req.ctx.tenantId, cr.record_id, cr.action_key === 'activate'],
          );
        }
      }

      await client.query(
        `UPDATE rbac_master_change_requests
            SET status = $3, approved_by = $4, approved_name = $5, decision_reason = $6, decided_at = now()
          WHERE id = $1 AND tenant_id = $2`,
        [cr.id, req.ctx.tenantId, decision === 'approve' ? 'approved' : 'rejected', req.ctx.userId, req.ctx.userName, reason],
      );

      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: cr.master_key,
        masterName: cr.master_name,
        recordId: cr.record_id,
        actionKey: cr.action_key,
        previousValue: cr.previous_value,
        updatedValue: cr.updated_value,
        reason: `${cr.reason} | Decision: ${reason}`,
        modifiedBy: cr.requested_by,
        modifiedByName: cr.requested_name,
        userRole: cr.requester_role,
        approvedBy: req.ctx.userId,
        approvedByName: req.ctx.userName,
        approvalStatus: decision === 'approve' ? 'approved' : 'rejected',
        source: 'approval_workflow',
      });
    });

    res.json({ data: { ok: true, status: decision === 'approve' ? 'approved' : 'rejected' } });
  }),
);

/* -------------------------------------------------------------------------- */
/* Immutable Master Audit Trail (Append-Only — Read Only API!)                 */
/* -------------------------------------------------------------------------- */

router.get(
  '/master-audit',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'view_history');
    const masterKey = req.query.masterKey ? String(req.query.masterKey) : null;
    const actionKey = req.query.actionKey ? String(req.query.actionKey) : null;
    const status = req.query.approvalStatus ? String(req.query.approvalStatus) : null;
    const conds = ['tenant_id = $1'];
    const params: unknown[] = [req.ctx.tenantId];
    if (masterKey && masterKey !== 'all') {
      params.push(masterKey);
      conds.push(`master_key = $${params.length}`);
    }
    if (actionKey && actionKey !== 'all') {
      params.push(actionKey);
      conds.push(`action_key = $${params.length}`);
    }
    if (status && status !== 'all') {
      params.push(status);
      conds.push(`approval_status = $${params.length}`);
    }
    const rows = await query(
      `SELECT id, tenant_id, master_key, master_name, record_id, action_key, previous_value, updated_value,
              reason, modified_by, modified_by_name, user_role, approved_by, approved_by_name,
              approval_status, source, created_at::text AS created_at
         FROM rbac_master_audit
        WHERE ${conds.join(' AND ')}
        ORDER BY created_at DESC LIMIT 200`,
      params,
    );
    res.json({ data: rows });
  }),
);

/* -------------------------------------------------------------------------- */
/* Custom Role Management (Zero Hardcoded Business Roles, Default-Deny!)       */
/* -------------------------------------------------------------------------- */

router.get(
  '/roles',
  asyncHandler(async (req, res) => {
    await assertRbac(req, 'roles_rbac', 'view', 'roles:read');
    const rows = await query(
      `SELECT r.id, r.code, r.name, r.description, r.is_system, r.tenant_id, r.permissions,
              COALESCE(rm.role_code, r.code) AS role_code,
              rm.parent_role_id, pr.name AS parent_role_name,
              COALESCE(rm.data_scope, 'own') AS data_scope,
              COALESCE(rm.approval_authority, false) AS approval_authority,
              COALESCE(rm.approval_limit, 0)::numeric AS approval_limit,
              COALESCE(rm.status, 'active') AS status,
              rm.effective_from::text AS effective_from,
              rm.effective_until::text AS effective_until,
              rm.created_reason, rm.updated_reason,
              (SELECT COUNT(*)::int FROM rbac_user_roles ur WHERE ur.tenant_id = $1 AND ur.role_id = r.id) AS user_count,
              (SELECT COUNT(*)::int FROM rbac_role_permissions rp WHERE rp.tenant_id = $1 AND rp.role_id = r.id AND rp.allowed = true) AS allowed_count,
              (SELECT COUNT(*)::int FROM rbac_master_permissions mp WHERE mp.tenant_id = $1 AND mp.role_id = r.id AND mp.allowed = true) AS master_allowed_count
         FROM roles r
         LEFT JOIN rbac_role_meta rm ON rm.tenant_id = $1 AND rm.role_id = r.id
         LEFT JOIN roles pr ON pr.id = rm.parent_role_id
        WHERE r.tenant_id = $1 OR r.tenant_id IS NULL
        ORDER BY r.is_system DESC, r.name ASC`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/roles',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'create');
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim();
    const description = String(b.description ?? '').trim();
    const reason = requireReason(b.reason);
    if (!name) throw badRequest('Role name is required');
    const slug = formatRoleCode(name);

    const created = await withTransaction(async (client) => {
      const dup = await client.query<{ id: string }>(
        `SELECT id FROM roles WHERE tenant_id = $1 AND lower(code) = lower($2)`,
        [req.ctx.tenantId, slug],
      );
      if (dup.rows[0]) throw conflict(`A role with code "${slug}" already exists`);

      const roleCode = await nextRbacCode(client, req.ctx.tenantId, 'role_code', 'ROL');
      const dataScope: DataScope = isValidScope(b.data_scope) ? b.data_scope : 'own';
      const parentRoleId = b.parent_role_id ? String(b.parent_role_id) : null;

      // Custom roles start strictly BLANK / DEFAULT-DENY!
      const ins = await client.query<{ id: string; code: string; name: string }>(
        `INSERT INTO roles (tenant_id, code, name, description, permissions, is_system)
         VALUES ($1, $2, $3, $4, ARRAY[]::text[], false)
         RETURNING id, code, name`,
        [req.ctx.tenantId, slug, name, description],
      );
      const role = ins.rows[0];

      await client.query(
        `INSERT INTO rbac_role_meta
           (tenant_id, role_id, role_code, parent_role_id, data_scope, approval_authority, approval_limit,
            status, effective_from, effective_until, created_reason, updated_reason, updated_by)
         VALUES ($1,$2,$3,$4::uuid,$5,$6,$7,'active',
                 CASE WHEN $8::text IS NULL OR $8::text = '' THEN CURRENT_DATE ELSE $8::date END,
                 CASE WHEN $9::text IS NULL OR $9::text = '' THEN NULL ELSE $9::date END,
                 $10,$10,$11)`,
        [
          req.ctx.tenantId,
          role.id,
          roleCode,
          parentRoleId,
          dataScope,
          Boolean(b.approval_authority),
          Number(b.approval_limit) || 0,
          b.effective_from ?? null,
          b.effective_until ?? null,
          reason,
          req.ctx.userId,
        ],
      );

      await initializeBlankRoleMatrix(client, req.ctx.tenantId, role.id, dataScope, false);

      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'role_master',
        masterName: 'Role Master',
        recordId: role.id,
        actionKey: 'create',
        updatedValue: { role_code: roleCode, name, description, parent_role_id: parentRoleId, data_scope: dataScope },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });

      return { ...role, role_code: roleCode };
    });

    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/roles/:roleId',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'edit');
    const roleId = req.params.roleId;
    const b = req.body ?? {};
    const reason = requireReason(b.reason);

    await withTransaction(async (client) => {
      const prev = await client.query<any>(
        `SELECT r.id, r.name, r.description, r.code, rm.parent_role_id, rm.data_scope, rm.approval_authority, rm.approval_limit, rm.status, rm.effective_from::text, rm.effective_until::text
           FROM roles r LEFT JOIN rbac_role_meta rm ON rm.tenant_id = $1 AND rm.role_id = r.id
          WHERE r.id = $2 AND (r.tenant_id = $1 OR r.tenant_id IS NULL)`,
        [req.ctx.tenantId, roleId],
      );
      if (!prev.rows[0]) throw notFound('Role not found');
      if (prev.rows[0].code === 'platform_admin' && !req.ctx.isPlatformAdmin) {
        throw forbidden('Company Admin cannot modify platform-level role');
      }
      if (b.parent_role_id && b.parent_role_id === roleId) {
        throw badRequest('A role cannot inherit from itself');
      }

      if (b.name || b.description !== undefined) {
        await client.query(
          `UPDATE roles SET name = COALESCE($2, name), description = COALESCE($3, description) WHERE id = $1`,
          [roleId, b.name ? String(b.name).trim() : null, b.description !== undefined ? String(b.description).trim() : null],
        );
      }

      await client.query(
        `UPDATE rbac_role_meta
            SET parent_role_id = CASE WHEN $3::boolean THEN $4::uuid ELSE parent_role_id END,
                data_scope = COALESCE($5, data_scope),
                approval_authority = COALESCE($6, approval_authority),
                approval_limit = COALESCE($7, approval_limit),
                status = COALESCE($8, status),
                effective_from = CASE WHEN $9::text IS NULL OR $9::text = '' THEN effective_from ELSE $9::date END,
                effective_until = CASE WHEN $10::boolean THEN NULLIF($11::text, '')::date ELSE effective_until END,
                updated_reason = $12,
                updated_by = $13,
                updated_at = now()
          WHERE tenant_id = $1 AND role_id = $2`,
        [
          req.ctx.tenantId,
          roleId,
          b.parent_role_id !== undefined, b.parent_role_id || null,
          isValidScope(b.data_scope) ? b.data_scope : null,
          b.approval_authority !== undefined ? Boolean(b.approval_authority) : null,
          b.approval_limit !== undefined ? Number(b.approval_limit) || 0 : null,
          b.status === 'active' || b.status === 'inactive' ? b.status : null,
          b.effective_from ?? null,
          b.effective_until !== undefined, b.effective_until ?? '',
          reason,
          req.ctx.userId,
        ],
      );

      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'role_master',
        masterName: 'Role Master',
        recordId: roleId,
        actionKey: b.status === 'inactive' ? 'deactivate' : b.status === 'active' ? 'activate' : 'edit',
        previousValue: prev.rows[0],
        updatedValue: { ...b, reason: undefined },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });
    });

    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/roles/:roleId/clone',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'create');
    const sourceId = req.params.roleId;
    const newName = String(req.body?.name ?? '').trim();
    const reason = requireReason(req.body?.reason);
    if (!newName) throw badRequest('New role name is required');
    const newCode = formatRoleCode(newName);

    const cloned = await withTransaction(async (client) => {
      const src = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
        [sourceId, req.ctx.tenantId],
      );
      if (!src.rows[0]) throw notFound('Source role not found');
      const dup = await client.query<{ id: string }>(
        `SELECT id FROM roles WHERE tenant_id = $1 AND lower(code) = lower($2)`,
        [req.ctx.tenantId, newCode],
      );
      if (dup.rows[0]) throw conflict(`Role code "${newCode}" already exists`);

      const roleCode = await nextRbacCode(client, req.ctx.tenantId, 'role_code', 'ROL');
      const ins = await client.query<{ id: string; code: string; name: string }>(
        `INSERT INTO roles (tenant_id, code, name, description, permissions, is_system)
         VALUES ($1, $2, $3, $4, ARRAY[]::text[], false)
         RETURNING id, code, name`,
        [req.ctx.tenantId, newCode, newName, `Cloned from ${src.rows[0].name}`],
      );
      const targetId = ins.rows[0].id;

      await client.query(
        `INSERT INTO rbac_role_meta (tenant_id, role_id, role_code, parent_role_id, data_scope, approval_authority, approval_limit, status, created_reason, updated_by)
         SELECT tenant_id, $3::uuid, $4, parent_role_id, data_scope, approval_authority, approval_limit, 'active', $5, $6
           FROM rbac_role_meta WHERE tenant_id = $1 AND role_id = $2`,
        [req.ctx.tenantId, sourceId, targetId, roleCode, reason, req.ctx.userId],
      );
      await client.query(
        `INSERT INTO rbac_master_permissions (tenant_id, role_id, master_key, action_key, allowed, data_scope, updated_by)
         SELECT tenant_id, $3::uuid, master_key, action_key, allowed, data_scope, $4
           FROM rbac_master_permissions WHERE tenant_id = $1 AND role_id = $2`,
        [req.ctx.tenantId, sourceId, targetId, req.ctx.userId],
      );
      await client.query(
        `INSERT INTO rbac_role_permissions (tenant_id, role_id, module_key, action_key, allowed, data_scope, card_flags)
         SELECT tenant_id, $3::uuid, module_key, action_key, allowed, data_scope, card_flags
           FROM rbac_role_permissions WHERE tenant_id = $1 AND role_id = $2`,
        [req.ctx.tenantId, sourceId, targetId],
      );
      await client.query(
        `INSERT INTO rbac_field_permissions (tenant_id, role_id, module_key, field_key, access_level)
         SELECT tenant_id, $3::uuid, module_key, field_key, access_level
           FROM rbac_field_permissions WHERE tenant_id = $1 AND role_id = $2`,
        [req.ctx.tenantId, sourceId, targetId],
      );
      await syncLegacyRolePermissions(client, req.ctx.tenantId, targetId);

      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'role_master',
        masterName: 'Role Master',
        recordId: targetId,
        actionKey: 'create',
        previousValue: { cloned_from: src.rows[0].name },
        updatedValue: { role_code: roleCode, name: newName },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });

      return { ...ins.rows[0], role_code: roleCode };
    });

    res.status(201).json({ data: cloned });
  }),
);

/* -------------------------------------------------------------------------- */
/* Dynamic Master Authorization Matrix (Role × All Registered Masters × 13)   */
/* -------------------------------------------------------------------------- */

router.get(
  '/roles/:roleId/master-matrix',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'view');
    const roleId = req.params.roleId;
    const [role, registry, rows] = await Promise.all([
      one<any>(
        `SELECT r.id, r.code, r.name, r.description, rm.role_code, rm.parent_role_id, pr.name AS parent_role_name,
                COALESCE(rm.data_scope, 'own') AS data_scope, COALESCE(rm.status, 'active') AS status
           FROM roles r
           LEFT JOIN rbac_role_meta rm ON rm.tenant_id = $1 AND rm.role_id = r.id
           LEFT JOIN roles pr ON pr.id = rm.parent_role_id
          WHERE r.id = $2 AND (r.tenant_id = $1 OR r.tenant_id IS NULL)`,
        [req.ctx.tenantId, roleId],
      ),
      query<{ master_key: string; label: string; group_name: string; available_actions: string[] }>(
        `SELECT master_key, label, group_name, available_actions FROM rbac_master_registry WHERE is_active = true ORDER BY sort_order ASC, label ASC`,
      ),
      query<{ master_key: string; action_key: string; allowed: boolean; data_scope: DataScope }>(
        `SELECT master_key, action_key, allowed, data_scope FROM rbac_master_permissions WHERE tenant_id = $1 AND role_id = $2`,
        [req.ctx.tenantId, roleId],
      ),
    ]);
    if (!role) throw notFound('Role not found');

    const matrix: Record<string, { actions: Record<string, boolean>; data_scope: DataScope }> = {};
    for (const reg of registry) {
      const actions = Array.isArray(reg.available_actions) && reg.available_actions.length
        ? reg.available_actions
        : [...MASTER_ACTIONS];
      matrix[reg.master_key] = {
        actions: Object.fromEntries(actions.map((a) => [a, false])),
        data_scope: 'own',
      };
    }
    for (const r of rows) {
      if (!matrix[r.master_key]) continue;
      matrix[r.master_key].actions[r.action_key] = r.allowed;
      matrix[r.master_key].data_scope = r.data_scope;
    }

    res.json({ data: { role, masters: registry, matrix } });
  }),
);

router.put(
  '/roles/:roleId/master-matrix',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'manage_permissions');
    const roleId = req.params.roleId;
    const reason = requireReason(req.body?.reason);
    const matrixInput = req.body?.matrix ?? {};

    // Prevent non-platform admins from self-elevating their own primary role
    const myRoleRow = await one<{ role_id: string }>(
      `SELECT role_id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2`,
      [req.ctx.tenantId, req.ctx.userId],
    );
    if (!req.ctx.isPlatformAdmin && myRoleRow?.role_id === roleId) {
      throw forbidden('You cannot modify permissions of your own active role to prevent self-elevation');
    }

    await withTransaction(async (client) => {
      const role = await client.query<{ id: string; code: string; name: string }>(
        `SELECT id, code, name FROM roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
        [roleId, req.ctx.tenantId],
      );
      if (!role.rows[0]) throw notFound('Role not found');
      if (role.rows[0].code === 'platform_admin' && !req.ctx.isPlatformAdmin) {
        throw forbidden('Company Admin cannot modify platform-level role permissions');
      }

      const registry = await client.query<{ master_key: string }>(
        `SELECT master_key FROM rbac_master_registry WHERE is_active = true`,
      );
      for (const reg of registry.rows) {
        const entry = matrixInput[reg.master_key];
        if (!entry) continue;
        const scope: DataScope = isValidScope(entry.data_scope) ? entry.data_scope : 'own';
        for (const action of MASTER_ACTIONS) {
          const allowed = Boolean(entry.actions?.[action]);
          await client.query(
            `INSERT INTO rbac_master_permissions (tenant_id, role_id, master_key, action_key, allowed, data_scope, updated_by, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,now())
             ON CONFLICT (tenant_id, role_id, master_key, action_key)
             DO UPDATE SET allowed = EXCLUDED.allowed, data_scope = EXCLUDED.data_scope, updated_by = EXCLUDED.updated_by, updated_at = now()`,
            [req.ctx.tenantId, roleId, reg.master_key, action, allowed, scope, req.ctx.userId],
          );
        }
      }

      await syncLegacyRolePermissions(client, req.ctx.tenantId, roleId);

      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'role_master',
        masterName: 'Master Authorization Matrix',
        recordId: roleId,
        actionKey: 'manage_permissions',
        updatedValue: { role_name: role.rows[0].name, masters_updated: Object.keys(matrixInput).length },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });
    });

    res.json({ data: { ok: true } });
  }),
);

/* -------------------------------------------------------------------------- */
/* Module & Field Matrix (Preserved for existing 18-action & field controls)  */
/* -------------------------------------------------------------------------- */

router.get(
  '/roles/:roleId/matrix',
  asyncHandler(async (req, res) => {
    await assertRbac(req, 'roles_rbac', 'view', 'roles:read');
    const roleId = req.params.roleId;
    const role = await one<any>(
      `SELECT id, code, name, description, is_system FROM roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
      [roleId, req.ctx.tenantId],
    );
    if (!role) throw notFound('Role not found');

    const [rows, fieldRows] = await Promise.all([
      query<{ module_key: string; action_key: string; allowed: boolean; data_scope: DataScope; card_flags: Record<string, boolean> | null }>(
        `SELECT module_key, action_key, allowed, data_scope, card_flags FROM rbac_role_permissions WHERE tenant_id = $1 AND role_id = $2`,
        [req.ctx.tenantId, roleId],
      ),
      query<{ module_key: string; field_key: string; access_level: FieldAccessLevel }>(
        `SELECT module_key, field_key, access_level FROM rbac_field_permissions WHERE tenant_id = $1 AND role_id = $2`,
        [req.ctx.tenantId, roleId],
      ),
    ]);

    const matrix: Record<string, { actions: Record<string, boolean>; data_scope: DataScope; card_flags: Record<string, boolean> }> = {};
    const fields: Record<string, Record<string, FieldAccessLevel>> = {};
    for (const mod of RBAC_MODULES) {
      matrix[mod.module_key] = {
        actions: Object.fromEntries(mod.available_actions.map((a) => [a, false])),
        data_scope: 'own',
        card_flags: Object.fromEntries(mod.cards.map((c) => [c.key, false])),
      };
      fields[mod.module_key] = Object.fromEntries(mod.fields.map((f) => [f.key, 'hidden' as FieldAccessLevel]));
    }
    for (const r of rows) {
      if (!matrix[r.module_key]) continue;
      matrix[r.module_key].actions[r.action_key] = r.allowed;
      matrix[r.module_key].data_scope = r.data_scope;
      if (r.card_flags && typeof r.card_flags === 'object') {
        matrix[r.module_key].card_flags = { ...matrix[r.module_key].card_flags, ...r.card_flags };
      }
    }
    for (const f of fieldRows) {
      if (fields[f.module_key]) fields[f.module_key][f.field_key] = f.access_level;
    }

    res.json({ data: { role, matrix, fields } });
  }),
);

router.put(
  '/roles/:roleId/matrix',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'manage_permissions');
    const roleId = req.params.roleId;
    const reason = requireReason(req.body?.reason ?? 'Module & field permission matrix updated');
    const matrixInput = req.body?.matrix ?? {};
    const fieldsInput = req.body?.fields ?? null;

    const myRoleRow = await one<{ role_id: string }>(
      `SELECT role_id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2`,
      [req.ctx.tenantId, req.ctx.userId],
    );
    if (!req.ctx.isPlatformAdmin && myRoleRow?.role_id === roleId) {
      throw forbidden('You cannot modify permissions of your own active role');
    }

    await withTransaction(async (client) => {
      const role = await client.query<{ id: string; code: string; name: string }>(
        `SELECT id, code, name FROM roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
        [roleId, req.ctx.tenantId],
      );
      if (!role.rows[0]) throw notFound('Role not found');
      if (role.rows[0].code === 'platform_admin' && !req.ctx.isPlatformAdmin) {
        throw forbidden('Company Admin cannot modify platform-level role permissions');
      }

      for (const mod of RBAC_MODULES) {
        const entry = matrixInput[mod.module_key];
        if (!entry) continue;
        const scope: DataScope = isValidScope(entry.data_scope) ? entry.data_scope : 'own';
        const cardFlagsJson = JSON.stringify(entry.card_flags ?? {});
        for (const action of mod.available_actions) {
          const allowed = Boolean(entry.actions?.[action]);
          await client.query(
            `INSERT INTO rbac_role_permissions (tenant_id, role_id, module_key, action_key, allowed, data_scope, card_flags, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,now())
             ON CONFLICT (tenant_id, role_id, module_key, action_key)
             DO UPDATE SET allowed = EXCLUDED.allowed, data_scope = EXCLUDED.data_scope, card_flags = EXCLUDED.card_flags, updated_at = now()`,
            [req.ctx.tenantId, roleId, mod.module_key, action, allowed, scope, cardFlagsJson],
          );
        }
      }

      if (fieldsInput && typeof fieldsInput === 'object') {
        for (const mod of RBAC_MODULES) {
          const mf = fieldsInput[mod.module_key];
          if (!mf || typeof mf !== 'object') continue;
          for (const fld of mod.fields) {
            const level = mf[fld.key];
            if (!isValidFieldLevel(level)) continue;
            await client.query(
              `INSERT INTO rbac_field_permissions (tenant_id, role_id, module_key, field_key, access_level, updated_at)
               VALUES ($1,$2,$3,$4,$5,now())
               ON CONFLICT (tenant_id, role_id, module_key, field_key)
               DO UPDATE SET access_level = EXCLUDED.access_level, updated_at = now()`,
              [req.ctx.tenantId, roleId, mod.module_key, fld.key, level],
            );
          }
        }
      }

      await syncLegacyRolePermissions(client, req.ctx.tenantId, roleId);
      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'role_master',
        masterName: 'Module & Field Matrix',
        recordId: roleId,
        actionKey: 'manage_permissions',
        updatedValue: { role_name: role.rows[0].name },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });
    });

    res.json({ data: { ok: true } });
  }),
);

/* -------------------------------------------------------------------------- */
/* User Master List, Export, Create, Update, Overrides & Account Actions       */
/* -------------------------------------------------------------------------- */

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    await assertRbac(req, 'user_master', 'view', 'users:read');
    const search = String(req.query.q ?? '').trim().toLowerCase();
    const status = String(req.query.status ?? '').trim();
    const roleId = String(req.query.roleId ?? '').trim();
    const department = String(req.query.department ?? '').trim();
    const branch = String(req.query.branch ?? '').trim();
    const territory = String(req.query.territory ?? '').trim();
    const sortBy = String(req.query.sortBy ?? 'name');
    const sortDir = String(req.query.sortDir ?? 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 25));

    const where: string[] = ['tu.tenant_id = $1'];
    const params: unknown[] = [req.ctx.tenantId];

    if (search) {
      params.push(`%${search}%`);
      const p = `$${params.length}`;
      where.push(
        `(lower(COALESCE(up.full_name, u.full_name)) LIKE ${p}
          OR lower(u.email) LIKE ${p}
          OR lower(COALESCE(up.employee_code, tu.employee_code, '')) LIKE ${p}
          OR lower(COALESCE(up.user_code, '')) LIKE ${p}
          OR lower(COALESCE(uo.designation, tu.title, '')) LIKE ${p})`,
      );
    }
    if (status && status !== 'all') {
      params.push(status);
      where.push(`COALESCE(up.account_status, CASE WHEN u.status = 'disabled' THEN 'inactive' ELSE 'active' END) = $${params.length}`);
    }
    if (roleId && roleId !== 'all') {
      params.push(roleId);
      where.push(
        `(tu.role_id = $${params.length}::uuid OR EXISTS (
           SELECT 1 FROM rbac_user_roles ur2 WHERE ur2.tenant_id = tu.tenant_id AND ur2.user_id = u.id AND ur2.role_id = $${params.length}::uuid
         ))`,
      );
    }
    if (department && department !== 'all') {
      params.push(department);
      where.push(`COALESCE(uo.department, tu.department, '') = $${params.length}`);
    }
    if (branch && branch !== 'all') {
      params.push(branch);
      where.push(`COALESCE(uo.branch_location, '') = $${params.length}`);
    }
    if (territory && territory !== 'all') {
      params.push(territory);
      where.push(`EXISTS (SELECT 1 FROM rbac_user_territories ut WHERE ut.tenant_id = tu.tenant_id AND ut.user_id = u.id AND ut.territory_code = $${params.length})`);
    }

    const orderMap: Record<string, string> = {
      name: 'COALESCE(up.full_name, u.full_name)',
      emp_code: "COALESCE(up.employee_code, tu.employee_code, '')",
      email: 'u.email',
      department: "COALESCE(uo.department, tu.department, '')",
      status: "COALESCE(up.account_status, 'active')",
      last_login: "COALESCE(u.last_login_at, '1970-01-01'::timestamptz)",
      created_at: 'tu.created_at',
    };
    const orderExpr = orderMap[sortBy] ?? orderMap.name;
    const whereSql = where.join(' AND ');

    const countRow = await one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM tenant_users tu JOIN users u ON u.id = tu.user_id
         LEFT JOIN user_profiles up ON up.tenant_id = tu.tenant_id AND up.user_id = u.id
         LEFT JOIN user_organization uo ON uo.tenant_id = tu.tenant_id AND uo.user_id = u.id
        WHERE ${whereSql}`,
      params,
    );

    const listParams = [...params, pageSize, (page - 1) * pageSize];
    const rows = await query<any>(
      `SELECT u.id AS user_id, up.user_code, COALESCE(up.employee_code, tu.employee_code) AS employee_code,
              COALESCE(up.full_name, u.full_name) AS full_name, up.first_name, up.last_name, u.email,
              COALESCE(up.mobile, u.mobile, u.phone) AS mobile,
              COALESCE(up.avatar_url, u.avatar_url) AS avatar_url,
              COALESCE(up.account_status, CASE WHEN u.status = 'disabled' THEN 'inactive' ELSE 'active' END) AS account_status,
              COALESCE(uo.employment_status, 'Active') AS employment_status,
              COALESCE(up.must_change_password, u.must_change_password, false) AS must_change_password,
              COALESCE(up.failed_login_attempts, u.failed_login_attempts, 0) AS failed_login_attempts,
              COALESCE(uo.department, tu.department) AS department, uo.sub_department,
              COALESCE(uo.designation, tu.title) AS designation, uo.business_unit, uo.branch_location,
              COALESCE(uo.employee_type, 'Permanent') AS employee_type, uo.cost_centre,
              tu.role_id AS primary_role_id, r.name AS primary_role_name, r.code AS primary_role_code,
              COALESCE(uo.reporting_manager_id, tu.reporting_manager_id) AS reporting_manager_id,
              mgr.full_name AS reporting_manager_name,
              COALESCE(mup.avatar_url, mgr.avatar_url) AS reporting_manager_avatar,
              COALESCE(uo.joining_date, tu.joining_date)::text AS joining_date,
              u.last_login_at::text AS last_login_at, t.name AS company_name, u.is_platform_admin
         FROM tenant_users tu
         JOIN tenants t ON t.id = tu.tenant_id
         JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
         LEFT JOIN user_profiles up ON up.tenant_id = tu.tenant_id AND up.user_id = u.id
         LEFT JOIN user_organization uo ON uo.tenant_id = tu.tenant_id AND uo.user_id = u.id
         LEFT JOIN users mgr ON mgr.id = COALESCE(uo.reporting_manager_id, tu.reporting_manager_id)
         LEFT JOIN user_profiles mup ON mup.tenant_id = tu.tenant_id AND mup.user_id = mgr.id
        WHERE ${whereSql}
        ORDER BY ${orderExpr} ${sortDir}
        LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    const userIds = rows.map((r: any) => r.user_id);
    const [extraRoles, territories, overridesCount] = userIds.length
      ? await Promise.all([
          query<{ user_id: string; role_id: string; role_name: string; role_code: string; is_primary: boolean }>(
            `SELECT ur.user_id, ur.role_id, r.name AS role_name, r.code AS role_code, ur.is_primary
               FROM rbac_user_roles ur JOIN roles r ON r.id = ur.role_id
              WHERE ur.tenant_id = $1 AND ur.user_id = ANY($2::uuid[])
              ORDER BY ur.is_primary DESC, r.name ASC`,
            [req.ctx.tenantId, userIds],
          ),
          query<{ user_id: string; territory_code: string; region_name: string }>(
            `SELECT user_id, territory_code, region_name FROM rbac_user_territories WHERE tenant_id = $1 AND user_id = ANY($2::uuid[])`,
            [req.ctx.tenantId, userIds],
          ),
          query<{ user_id: string; c: number }>(
            `SELECT user_id, COUNT(*)::int AS c FROM (
               SELECT user_id FROM rbac_user_permissions WHERE tenant_id = $1 AND user_id = ANY($2::uuid[]) AND (expires_at IS NULL OR expires_at > now())
               UNION ALL
               SELECT user_id FROM rbac_user_master_overrides WHERE tenant_id = $1 AND user_id = ANY($2::uuid[]) AND (expires_at IS NULL OR expires_at > now())
             ) x GROUP BY user_id`,
            [req.ctx.tenantId, userIds],
          ),
        ])
      : [[], [], []];

    const rolesMap = new Map<string, typeof extraRoles>();
    for (const er of extraRoles) {
      const list = rolesMap.get(er.user_id) ?? [];
      list.push(er);
      rolesMap.set(er.user_id, list);
    }
    const terrMap = new Map<string, typeof territories>();
    for (const tr of territories) {
      const list = terrMap.get(tr.user_id) ?? [];
      list.push(tr);
      terrMap.set(tr.user_id, list);
    }
    const ovMap = new Map(overridesCount.map((o) => [o.user_id, o.c]));

    const kpiRow = await one<any>(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE COALESCE(up.account_status, CASE WHEN u.status = 'disabled' THEN 'inactive' ELSE 'active' END) = 'active')::int AS active,
              COUNT(*) FILTER (WHERE COALESCE(up.account_status, 'active') = 'pending_activation')::int AS pending,
              COUNT(*) FILTER (WHERE COALESCE(up.account_status, 'active') = 'locked')::int AS locked,
              COUNT(*) FILTER (WHERE COALESCE(up.account_status, CASE WHEN u.status = 'disabled' THEN 'inactive' ELSE 'active' END) IN ('inactive','suspended'))::int AS inactive,
              COUNT(*) FILTER (WHERE COALESCE(up.must_change_password, false) = true)::int AS must_change
         FROM tenant_users tu JOIN users u ON u.id = tu.user_id
         LEFT JOIN user_profiles up ON up.tenant_id = tu.tenant_id AND up.user_id = u.id
        WHERE tu.tenant_id = $1`,
      [req.ctx.tenantId],
    );

    res.json({
      data: {
        items: rows.map((r: any) => ({
          ...r,
          roles: rolesMap.get(r.user_id) ?? [{ user_id: r.user_id, role_id: r.primary_role_id, role_name: r.primary_role_name, role_code: r.primary_role_code, is_primary: true }],
          territories: terrMap.get(r.user_id) ?? [],
          override_count: ovMap.get(r.user_id) ?? 0,
        })),
        total: countRow?.c ?? 0,
        page,
        pageSize,
        kpis: kpiRow ?? { total: 0, active: 0, pending: 0, locked: 0, inactive: 0, must_change: 0 },
      },
    });
  }),
);

router.get(
  '/users/export',
  asyncHandler(async (req, res) => {
    await assertRbac(req, 'user_master', 'export', 'users:read');
    const rows = await query<any>(
      `SELECT up.user_code, COALESCE(up.employee_code, tu.employee_code) AS employee_code,
              COALESCE(up.full_name, u.full_name) AS full_name, u.email,
              COALESCE(up.mobile, u.mobile, u.phone) AS mobile, t.name AS company_name,
              uo.business_unit, uo.branch_location, COALESCE(uo.department, tu.department) AS department,
              uo.designation, r.name AS primary_role, mgr.full_name AS manager_name,
              uo.employment_status, up.account_status, u.last_login_at::text AS last_login_at
         FROM tenant_users tu JOIN tenants t ON t.id = tu.tenant_id JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
         LEFT JOIN user_profiles up ON up.tenant_id = tu.tenant_id AND up.user_id = u.id
         LEFT JOIN user_organization uo ON uo.tenant_id = tu.tenant_id AND uo.user_id = u.id
         LEFT JOIN users mgr ON mgr.id = COALESCE(uo.reporting_manager_id, tu.reporting_manager_id)
        WHERE tu.tenant_id = $1 ORDER BY COALESCE(up.full_name, u.full_name) ASC`,
      [req.ctx.tenantId],
    );
    const headers = ['User ID', 'Employee Code', 'Full Name', 'Official Email', 'Mobile', 'Company', 'Business Unit', 'Branch', 'Department', 'Designation', 'Primary Role', 'Reporting Manager', 'Employment Status', 'Account Status', 'Last Login'];
    const lines = [
      headers.map(csvCell).join(','),
      ...rows.map((r: any) =>
        [r.user_code, r.employee_code, r.full_name, r.email, r.mobile, r.company_name, r.business_unit, r.branch_location, r.department, r.designation, r.primary_role, r.manager_name, r.employment_status, r.account_status, r.last_login_at]
          .map(csvCell).join(','),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="user-master-export.csv"');
    res.send(lines.join('\n'));
  }),
);

router.post(
  '/users',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'user_master', 'create');
    const b = req.body ?? {};
    const firstName = String(b.first_name ?? '').trim();
    const middleName = b.middle_name ? String(b.middle_name).trim() : null;
    const lastName = String(b.last_name ?? '').trim();
    const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ').trim() || String(b.full_name ?? '').trim();
    const officialEmail = String(b.official_email ?? b.email ?? '').trim().toLowerCase();
    const primaryRoleId = String(b.primary_role_id ?? b.role_id ?? '').trim();
    const additionalRoleIds: string[] = Array.isArray(b.additional_role_ids)
      ? b.additional_role_ids.map(String).filter((id: string) => id && id !== primaryRoleId)
      : [];
    const territories: Array<{ code: string; name: string }> = Array.isArray(b.territories) ? b.territories : [];
    const reason = b.reason ? String(b.reason).trim() : 'New user onboarding via User Master';

    if (!firstName && !fullName) throw badRequest('First name is required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(officialEmail)) throw badRequest('Valid official email is required');
    if (!primaryRoleId) throw badRequest('Primary role is required');

    const imgCheck = isSafeProfileImage(b.avatar_url);
    if (!imgCheck.ok) throw badRequest(imgCheck.error ?? 'Invalid profile image');

    const roleCheck = await one<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
      [primaryRoleId, req.ctx.tenantId],
    );
    if (!roleCheck) throw badRequest('Selected primary role not found');
    if (roleCheck.code === 'platform_admin' && !req.ctx.isPlatformAdmin) {
      throw forbidden('Company Admin cannot assign platform-level roles');
    }

    const tempPassword = generateSecureTempPassword(14);
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    const created = await withTransaction(async (client) => {
      const dupEmail = await client.query<{ id: string }>(
        `SELECT u.id FROM users u JOIN tenant_users tu ON tu.user_id = u.id WHERE tu.tenant_id = $1 AND lower(u.email) = $2`,
        [req.ctx.tenantId, officialEmail],
      );
      if (dupEmail.rows[0]) throw conflict('A user with this official email already exists in this company');

      const manualEmpCode = b.employee_code ? String(b.employee_code).trim() : '';
      if (manualEmpCode) {
        const dupEmp = await client.query<{ id: string }>(
          `SELECT id FROM user_profiles WHERE tenant_id = $1 AND lower(employee_code) = lower($2)`,
          [req.ctx.tenantId, manualEmpCode],
        );
        if (dupEmp.rows[0]) throw conflict(`Employee code ${manualEmpCode} is already assigned`);
      }

      const userCode = await nextRbacCode(client, req.ctx.tenantId, 'user_code', 'USR');
      const empCode = manualEmpCode || (await nextRbacCode(client, req.ctx.tenantId, 'emp_code', 'EMP'));

      const existingUser = await client.query<{ id: string }>(`SELECT id FROM users WHERE lower(email) = $1`, [officialEmail]);
      let userId: string;
      if (existingUser.rows[0]) {
        userId = existingUser.rows[0].id;
      } else {
        const ins = await client.query<{ id: string }>(
          `INSERT INTO users (email, full_name, password_hash, mobile, phone, avatar_url, status, must_change_password)
           VALUES ($1,$2,$3,$4,$4,$5,'active',true) RETURNING id`,
          [officialEmail, fullName, passwordHash, b.mobile ? String(b.mobile).trim() : null, imgCheck.value],
        );
        userId = ins.rows[0].id;
      }

      const reportingMgr = b.reporting_manager_id ? String(b.reporting_manager_id) : null;
      const functionalMgr = b.functional_manager_id ? String(b.functional_manager_id) : null;

      await client.query(
        `INSERT INTO tenant_users (tenant_id, user_id, role_id, title, employee_code, department, reporting_manager_id, joining_date, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,'active')`,
        [req.ctx.tenantId, userId, primaryRoleId, b.designation ?? roleCheck.name, empCode, b.department ?? null, reportingMgr, b.joining_date || null],
      );

      const parts = fullName.split(/\s+/);
      await client.query(
        `INSERT INTO user_profiles
           (tenant_id, user_id, user_code, employee_code, first_name, middle_name, last_name, full_name,
            official_email, alternate_email, mobile, alternate_mobile, dob, gender, address, city, state,
            country, pin_code, avatar_url, account_status, must_change_password)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::date,$14,$15,$16,$17,$18,$19,$20,'pending_activation',true)`,
        [
          req.ctx.tenantId, userId, userCode, empCode, firstName || parts[0], middleName, lastName || parts.slice(1).join(' '),
          fullName, officialEmail, b.alternate_email || null, b.mobile || null, b.alternate_mobile || null,
          b.dob || null, b.gender || null, b.address || null, b.city || null, b.state || null,
          b.country || 'India', b.pin_code || null, imgCheck.value,
        ],
      );

      await client.query(
        `INSERT INTO user_organization
           (tenant_id, user_id, business_unit, branch_location, department, sub_department, designation,
            employee_type, reporting_manager_id, functional_manager_id, joining_date, primary_role_id, cost_centre, employment_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12,$13,$14)`,
        [
          req.ctx.tenantId, userId, b.business_unit || null, b.branch_location || null, b.department || null,
          b.sub_department || null, b.designation || null,
          ['Permanent', 'Contract', 'Consultant'].includes(b.employee_type) ? b.employee_type : 'Permanent',
          reportingMgr, functionalMgr, b.joining_date || null, primaryRoleId, b.cost_centre || null,
          ['Active', 'Inactive', 'Resigned'].includes(b.employment_status) ? b.employment_status : 'Active',
        ],
      );

      await client.query(
        `INSERT INTO rbac_user_roles (tenant_id, user_id, role_id, is_primary, delegated_by) VALUES ($1,$2,$3,true,$4)`,
        [req.ctx.tenantId, userId, primaryRoleId, req.ctx.userId],
      );
      for (const extraId of additionalRoleIds) {
        const er = await client.query<{ id: string; code: string }>(
          `SELECT id, code FROM roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
          [extraId, req.ctx.tenantId],
        );
        if (!er.rows[0] || (er.rows[0].code === 'platform_admin' && !req.ctx.isPlatformAdmin)) continue;
        await client.query(
          `INSERT INTO rbac_user_roles (tenant_id, user_id, role_id, is_primary, delegated_by) VALUES ($1,$2,$3,false,$4) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, userId, extraId, req.ctx.userId],
        );
      }
      for (let i = 0; i < territories.length; i++) {
        if (!territories[i]?.code) continue;
        await client.query(
          `INSERT INTO rbac_user_territories (tenant_id, user_id, territory_code, region_name, is_primary) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, userId, String(territories[i].code), String(territories[i].name || territories[i].code), i === 0],
        );
      }

      await recomputeHierarchyDepths(client, req.ctx.tenantId);
      const activation = await createActivationToken(client, req.ctx.tenantId, userId, 'activation', req.ctx.userId);

      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'user_master',
        masterName: 'User Master',
        recordId: userId,
        actionKey: 'create',
        updatedValue: { user_code: userCode, employee_code: empCode, full_name: fullName, email: officialEmail, role: roleCheck.name },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });

      return {
        user_id: userId,
        user_code: userCode,
        employee_code: empCode,
        username: officialEmail,
        full_name: fullName,
        account_status: 'pending_activation',
        first_login_password_change: true,
        temporary_password: existingUser.rows[0] ? null : tempPassword,
        activation_token: activation.token,
        activation_expires_at: activation.expiresAt,
      };
    });

    res.status(201).json({ data: created });
  }),
);

router.post(
  '/users/bulk-import',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'user_master', 'import');
    const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const reason = requireReason(req.body?.reason ?? 'Bulk user import');
    if (rows.length === 0) throw badRequest('No rows supplied for import');
    if (rows.length > 200) throw badRequest('Bulk import supports up to 200 users per batch');

    const rolesList = await query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM roles WHERE tenant_id = $1 OR tenant_id IS NULL`,
      [req.ctx.tenantId],
    );
    const results: Array<{ row: number; email: string; status: 'created' | 'skipped' | 'error'; message: string; user_code?: string; employee_code?: string; temporary_password?: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const item = rows[i] ?? {};
      const email = String(item.official_email ?? item.email ?? '').trim().toLowerCase();
      const firstName = String(item.first_name ?? '').trim();
      const lastName = String(item.last_name ?? '').trim();
      const fullName = [firstName, lastName].filter(Boolean).join(' ') || String(item.full_name ?? '').trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        results.push({ row: i + 1, email, status: 'error', message: 'Invalid email address' });
        continue;
      }
      if (!fullName) {
        results.push({ row: i + 1, email, status: 'error', message: 'Name is required' });
        continue;
      }
      const chosenRole = item.role
        ? rolesList.find((r) => r.name.toLowerCase() === String(item.role).toLowerCase() || r.code.toLowerCase() === String(item.role).toLowerCase())
        : rolesList.find((r) => r.code !== 'platform_admin') ?? rolesList[0];
      if (!chosenRole || (chosenRole.code === 'platform_admin' && !req.ctx.isPlatformAdmin)) {
        results.push({ row: i + 1, email, status: 'error', message: 'Role not found or not permitted' });
        continue;
      }
      try {
        const tempPassword = generateSecureTempPassword(14);
        const hash = await bcrypt.hash(tempPassword, 10);
        const out = await withTransaction(async (client) => {
          const dup = await client.query<{ id: string }>(
            `SELECT u.id FROM users u JOIN tenant_users tu ON tu.user_id = u.id WHERE tu.tenant_id = $1 AND lower(u.email) = $2`,
            [req.ctx.tenantId, email],
          );
          if (dup.rows[0]) return { skipped: true as const };
          const userCode = await nextRbacCode(client, req.ctx.tenantId, 'user_code', 'USR');
          const empCode = item.employee_code ? String(item.employee_code).trim() : await nextRbacCode(client, req.ctx.tenantId, 'emp_code', 'EMP');
          const existing = await client.query<{ id: string }>(`SELECT id FROM users WHERE lower(email) = $1`, [email]);
          const userId = existing.rows[0]?.id ?? (await client.query<{ id: string }>(
            `INSERT INTO users (email, full_name, password_hash, mobile, status, must_change_password) VALUES ($1,$2,$3,$4,'active',true) RETURNING id`,
            [email, fullName, hash, item.mobile || null],
          )).rows[0].id;
          await client.query(
            `INSERT INTO tenant_users (tenant_id, user_id, role_id, title, employee_code, department, status) VALUES ($1,$2,$3,$4,$5,$6,'active')`,
            [req.ctx.tenantId, userId, chosenRole.id, item.designation ?? chosenRole.name, empCode, item.department ?? null],
          );
          const parts = fullName.split(/\s+/);
          await client.query(
            `INSERT INTO user_profiles (tenant_id, user_id, user_code, employee_code, first_name, last_name, full_name, official_email, mobile, account_status, must_change_password)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending_activation',true)`,
            [req.ctx.tenantId, userId, userCode, empCode, firstName || parts[0], lastName || parts.slice(1).join(' '), fullName, email, item.mobile || null],
          );
          await client.query(
            `INSERT INTO user_organization (tenant_id, user_id, business_unit, branch_location, department, designation, primary_role_id, employment_status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'Active')`,
            [req.ctx.tenantId, userId, item.business_unit ?? null, item.branch_location ?? null, item.department ?? null, item.designation ?? null, chosenRole.id],
          );
          await client.query(
            `INSERT INTO rbac_user_roles (tenant_id, user_id, role_id, is_primary, delegated_by) VALUES ($1,$2,$3,true,$4)`,
            [req.ctx.tenantId, userId, chosenRole.id, req.ctx.userId],
          );
          return { skipped: false as const, user_code: userCode, employee_code: empCode, temporary_password: existing.rows[0] ? undefined : tempPassword };
        });
        results.push(out.skipped
          ? { row: i + 1, email, status: 'skipped', message: 'Already exists' }
          : { row: i + 1, email, status: 'created', message: 'Created', ...out });
      } catch (err: any) {
        results.push({ row: i + 1, email, status: 'error', message: err?.message ?? 'Import error' });
      }
    }

    await recordMasterAudit(
      { query },
      {
        tenantId: req.ctx.tenantId,
        masterKey: 'user_master',
        masterName: 'User Master',
        recordId: req.ctx.tenantId,
        actionKey: 'import',
        updatedValue: { total: rows.length, created: results.filter((r) => r.status === 'created').length },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
        source: 'bulk_import',
      },
    );

    res.json({ data: { results } });
  }),
);

router.get(
  '/users/:userId',
  asyncHandler(async (req, res) => {
    const targetId = req.params.userId;
    if (targetId !== req.ctx.userId) await assertRbac(req, 'user_master', 'view', 'users:read');

    const userRow = await one<any>(
      `SELECT u.id AS user_id, u.email, u.full_name, u.status AS core_status, u.is_platform_admin,
              u.last_login_at::text AS last_login_at, u.created_at::text AS created_at,
              up.user_code, COALESCE(up.employee_code, tu.employee_code) AS employee_code,
              up.first_name, up.middle_name, up.last_name, up.official_email, up.alternate_email,
              COALESCE(up.mobile, u.mobile, u.phone) AS mobile, up.alternate_mobile,
              COALESCE(up.dob, u.date_of_birth)::text AS dob, up.gender,
              COALESCE(up.address, u.address) AS address, up.city, up.state, up.country, up.pin_code,
              COALESCE(up.avatar_url, u.avatar_url) AS avatar_url,
              COALESCE(up.account_status, CASE WHEN u.status = 'disabled' THEN 'inactive' ELSE 'active' END) AS account_status,
              COALESCE(up.must_change_password, u.must_change_password, false) AS must_change_password,
              COALESCE(up.failed_login_attempts, u.failed_login_attempts, 0) AS failed_login_attempts,
              up.last_password_change_at::text AS last_password_change_at,
              uo.business_unit, uo.branch_location, COALESCE(uo.department, tu.department) AS department,
              uo.sub_department, COALESCE(uo.designation, tu.title) AS designation,
              COALESCE(uo.employee_type, 'Permanent') AS employee_type,
              COALESCE(uo.reporting_manager_id, tu.reporting_manager_id) AS reporting_manager_id,
              uo.functional_manager_id, COALESCE(uo.joining_date, tu.joining_date)::text AS joining_date,
              tu.role_id AS primary_role_id, r.name AS primary_role_name, r.code AS primary_role_code,
              uo.cost_centre, COALESCE(uo.employment_status, 'Active') AS employment_status,
              t.id AS company_id, t.name AS company_name, t.code AS company_code,
              mgr.full_name AS reporting_manager_name, COALESCE(mup.avatar_url, mgr.avatar_url) AS reporting_manager_avatar,
              morg.designation AS reporting_manager_designation,
              fmgr.full_name AS functional_manager_name
         FROM tenant_users tu JOIN tenants t ON t.id = tu.tenant_id JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
         LEFT JOIN user_profiles up ON up.tenant_id = tu.tenant_id AND up.user_id = u.id
         LEFT JOIN user_organization uo ON uo.tenant_id = tu.tenant_id AND uo.user_id = u.id
         LEFT JOIN users mgr ON mgr.id = COALESCE(uo.reporting_manager_id, tu.reporting_manager_id)
         LEFT JOIN user_profiles mup ON mup.tenant_id = tu.tenant_id AND mup.user_id = mgr.id
         LEFT JOIN user_organization morg ON morg.tenant_id = tu.tenant_id AND morg.user_id = mgr.id
         LEFT JOIN users fmgr ON fmgr.id = uo.functional_manager_id
        WHERE tu.tenant_id = $1 AND u.id = $2`,
      [req.ctx.tenantId, targetId],
    );
    if (!userRow) throw notFound('User not found in this company');

    const [effectiveRbac, territories, directReports, sessions, audits, rolesAssigned] = await Promise.all([
      resolveUserRbac(targetId, req.ctx.tenantId),
      query(`SELECT id, territory_code, region_name, is_primary FROM rbac_user_territories WHERE tenant_id = $1 AND user_id = $2 ORDER BY is_primary DESC, region_name ASC`, [req.ctx.tenantId, targetId]),
      query(
        `SELECT u.id AS user_id, u.full_name, COALESCE(up.avatar_url, u.avatar_url) AS avatar_url, uo.designation, uo.department, r.name AS role_name, up.account_status
           FROM user_organization uo JOIN users u ON u.id = uo.user_id JOIN tenant_users tu ON tu.tenant_id = uo.tenant_id AND tu.user_id = u.id
           JOIN roles r ON r.id = tu.role_id LEFT JOIN user_profiles up ON up.tenant_id = uo.tenant_id AND up.user_id = u.id
          WHERE uo.tenant_id = $1 AND uo.reporting_manager_id = $2 ORDER BY u.full_name ASC`,
        [req.ctx.tenantId, targetId],
      ),
      query(`SELECT id, device_name, browser, os, ip_address, is_revoked, created_at::text AS created_at, last_seen_at::text AS last_seen_at FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`, [targetId]),
      query(`SELECT id, master_name, action_key, reason, modified_by_name, user_role, approval_status, created_at::text AS created_at FROM rbac_master_audit WHERE tenant_id = $1 AND record_id = $2 ORDER BY created_at DESC LIMIT 30`, [req.ctx.tenantId, targetId]),
      query(
        `SELECT ur.id, ur.role_id, r.name AS role_name, r.code AS role_code, ur.is_primary,
                ur.effective_from::text AS effective_from, ur.effective_to::text AS effective_to
           FROM rbac_user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.tenant_id = $1 AND ur.user_id = $2 ORDER BY ur.is_primary DESC, r.name ASC`,
        [req.ctx.tenantId, targetId],
      ),
    ]);

    res.json({
      data: {
        profile: userRow,
        roles: rolesAssigned,
        effective_rbac: effectiveRbac,
        territories,
        direct_reports: directReports,
        login_activity: sessions,
        audit_history: audits,
      },
    });
  }),
);

router.patch(
  '/users/:userId',
  asyncHandler(async (req, res) => {
    const targetId = req.params.userId;
    await assertMaster(req, 'user_master', 'edit');
    const b = req.body ?? {};
    const reason = b.reason ? String(b.reason).trim() : 'Updated User Master profile';
    if (b.avatar_url !== undefined) {
      const check = isSafeProfileImage(b.avatar_url);
      if (!check.ok) throw badRequest(check.error ?? 'Invalid image');
    }

    await withTransaction(async (client) => {
      const existing = await client.query<{ user_id: string; full_name: string; role_id: string }>(
        `SELECT tu.user_id, u.full_name, tu.role_id FROM tenant_users tu JOIN users u ON u.id = tu.user_id WHERE tu.tenant_id = $1 AND tu.user_id = $2`,
        [req.ctx.tenantId, targetId],
      );
      if (!existing.rows[0]) throw notFound('User not found');

      // Block self role elevation
      if (targetId === req.ctx.userId && (b.primary_role_id || Array.isArray(b.additional_role_ids))) {
        if (b.primary_role_id && b.primary_role_id !== existing.rows[0].role_id && !req.ctx.isPlatformAdmin) {
          throw forbidden('You cannot change your own role');
        }
      }

      const firstName = b.first_name !== undefined ? String(b.first_name).trim() : null;
      const middleName = b.middle_name !== undefined ? (b.middle_name ? String(b.middle_name).trim() : '') : null;
      const lastName = b.last_name !== undefined ? String(b.last_name).trim() : null;
      let computedFullName: string | null = null;
      if (firstName !== null || lastName !== null || middleName !== null) {
        const cur = await client.query<{ first_name: string; middle_name: string | null; last_name: string }>(
          `SELECT first_name, middle_name, last_name FROM user_profiles WHERE tenant_id = $1 AND user_id = $2`,
          [req.ctx.tenantId, targetId],
        );
        computedFullName = [
          firstName ?? cur.rows[0]?.first_name ?? '',
          middleName !== null ? middleName : (cur.rows[0]?.middle_name ?? ''),
          lastName ?? cur.rows[0]?.last_name ?? '',
        ].filter(Boolean).join(' ').trim();
      }
      const imgResult = b.avatar_url !== undefined ? isSafeProfileImage(b.avatar_url) : null;

      await client.query(
        `UPDATE user_profiles
            SET employee_code = COALESCE($3, employee_code), first_name = COALESCE($4, first_name),
                middle_name = CASE WHEN $5::text IS NULL THEN middle_name ELSE NULLIF($5::text, '') END,
                last_name = COALESCE($6, last_name), full_name = COALESCE($7, full_name),
                alternate_email = COALESCE($8, alternate_email), mobile = COALESCE($9, mobile),
                alternate_mobile = COALESCE($10, alternate_mobile),
                dob = CASE WHEN $11::text IS NULL OR $11::text = '' THEN dob ELSE $11::date END,
                gender = COALESCE($12, gender), address = COALESCE($13, address),
                city = COALESCE($14, city), state = COALESCE($15, state),
                country = COALESCE($16, country), pin_code = COALESCE($17, pin_code),
                avatar_url = CASE WHEN $18::boolean THEN $19 ELSE avatar_url END, updated_at = now()
          WHERE tenant_id = $1 AND user_id = $2`,
        [
          req.ctx.tenantId, targetId, b.employee_code ? String(b.employee_code).trim() : null,
          firstName, middleName, lastName, computedFullName,
          b.alternate_email ?? null, b.mobile ?? null, b.alternate_mobile ?? null,
          b.dob ?? null, b.gender ?? null, b.address ?? null, b.city ?? null, b.state ?? null,
          b.country ?? null, b.pin_code ?? null, imgResult !== null, imgResult?.value ?? null,
        ],
      );
      if (computedFullName || imgResult !== null || b.mobile !== undefined) {
        await client.query(
          `UPDATE users SET full_name = COALESCE($2, full_name), mobile = COALESCE($3, mobile),
                  avatar_url = CASE WHEN $4::boolean THEN $5 ELSE avatar_url END WHERE id = $1`,
          [targetId, computedFullName, b.mobile ?? null, imgResult !== null, imgResult?.value ?? null],
        );
      }

      const primaryRoleId = b.primary_role_id ? String(b.primary_role_id) : null;
      await client.query(
        `UPDATE user_organization
            SET business_unit = CASE WHEN $3::boolean THEN $4 ELSE business_unit END,
                branch_location = CASE WHEN $5::boolean THEN $6 ELSE branch_location END,
                department = CASE WHEN $7::boolean THEN $8 ELSE department END,
                sub_department = CASE WHEN $9::boolean THEN $10 ELSE sub_department END,
                designation = CASE WHEN $11::boolean THEN $12 ELSE designation END,
                employee_type = COALESCE($13, employee_type),
                reporting_manager_id = CASE WHEN $14::boolean THEN $15::uuid ELSE reporting_manager_id END,
                functional_manager_id = CASE WHEN $16::boolean THEN $17::uuid ELSE functional_manager_id END,
                joining_date = CASE WHEN $18::text IS NULL OR $18::text = '' THEN joining_date ELSE $18::date END,
                primary_role_id = COALESCE($19::uuid, primary_role_id),
                cost_centre = CASE WHEN $20::boolean THEN $21 ELSE cost_centre END,
                employment_status = COALESCE($22, employment_status), updated_at = now()
          WHERE tenant_id = $1 AND user_id = $2`,
        [
          req.ctx.tenantId, targetId,
          b.business_unit !== undefined, b.business_unit || null,
          b.branch_location !== undefined, b.branch_location || null,
          b.department !== undefined, b.department || null,
          b.sub_department !== undefined, b.sub_department || null,
          b.designation !== undefined, b.designation || null,
          ['Permanent', 'Contract', 'Consultant'].includes(b.employee_type) ? b.employee_type : null,
          b.reporting_manager_id !== undefined, (b.reporting_manager_id && b.reporting_manager_id !== targetId) ? b.reporting_manager_id : null,
          b.functional_manager_id !== undefined, (b.functional_manager_id && b.functional_manager_id !== targetId) ? b.functional_manager_id : null,
          b.joining_date ?? null, primaryRoleId,
          b.cost_centre !== undefined, b.cost_centre || null,
          ['Active', 'Inactive', 'Resigned'].includes(b.employment_status) ? b.employment_status : null,
        ],
      );
      await client.query(
        `UPDATE tenant_users SET role_id = COALESCE($3::uuid, role_id),
                title = CASE WHEN $4::boolean THEN $5 ELSE title END,
                department = CASE WHEN $6::boolean THEN $7 ELSE department END,
                employee_code = COALESCE($8, employee_code),
                reporting_manager_id = CASE WHEN $9::boolean THEN $10::uuid ELSE reporting_manager_id END
          WHERE tenant_id = $1 AND user_id = $2`,
        [
          req.ctx.tenantId, targetId, primaryRoleId,
          b.designation !== undefined, b.designation || null,
          b.department !== undefined, b.department || null,
          b.employee_code ? String(b.employee_code).trim() : null,
          b.reporting_manager_id !== undefined, (b.reporting_manager_id && b.reporting_manager_id !== targetId) ? b.reporting_manager_id : null,
        ],
      );

      if (primaryRoleId || Array.isArray(b.additional_role_ids)) {
        const effPrimary = primaryRoleId ?? existing.rows[0].role_id;
        await client.query(`DELETE FROM rbac_user_roles WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId]);
        await client.query(
          `INSERT INTO rbac_user_roles (tenant_id, user_id, role_id, is_primary, delegated_by) VALUES ($1,$2,$3,true,$4)`,
          [req.ctx.tenantId, targetId, effPrimary, req.ctx.userId],
        );
        if (Array.isArray(b.additional_role_ids)) {
          for (const er of b.additional_role_ids) {
            const roleIdStr = typeof er === 'string' ? er : String(er?.role_id ?? '');
            if (!roleIdStr || roleIdStr === effPrimary) continue;
            const roleRow = await client.query<{ id: string; code: string }>(
              `SELECT id, code FROM roles WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)`,
              [roleIdStr, req.ctx.tenantId],
            );
            if (!roleRow.rows[0] || (roleRow.rows[0].code === 'platform_admin' && !req.ctx.isPlatformAdmin)) continue;
            await client.query(
              `INSERT INTO rbac_user_roles (tenant_id, user_id, role_id, is_primary, delegated_by) VALUES ($1,$2,$3,false,$4) ON CONFLICT DO NOTHING`,
              [req.ctx.tenantId, targetId, roleIdStr, req.ctx.userId],
            );
          }
        }
      }

      if (Array.isArray(b.territories)) {
        await client.query(`DELETE FROM rbac_user_territories WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId]);
        for (let i = 0; i < b.territories.length; i++) {
          if (!b.territories[i]?.code) continue;
          await client.query(
            `INSERT INTO rbac_user_territories (tenant_id, user_id, territory_code, region_name, is_primary) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
            [req.ctx.tenantId, targetId, String(b.territories[i].code), String(b.territories[i].name || b.territories[i].code), i === 0],
          );
        }
      }

      await recomputeHierarchyDepths(client, req.ctx.tenantId);

      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'user_master',
        masterName: 'User Master',
        recordId: targetId,
        actionKey: 'edit',
        previousValue: { full_name: existing.rows[0].full_name, role_id: existing.rows[0].role_id },
        updatedValue: { updated_fields: Object.keys(b).filter((k) => k !== 'avatar_url' && k !== 'reason') },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });
    });

    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/users/:userId/avatar',
  asyncHandler(async (req, res) => {
    const targetId = req.params.userId;
    if (targetId !== req.ctx.userId) await assertRbac(req, 'user_master', 'upload', 'users:write');
    const check = isSafeProfileImage(req.body?.avatar_url);
    if (!check.ok || !check.value) throw badRequest(check.error ?? 'Valid image required');
    await query(`UPDATE user_profiles SET avatar_url = $3, updated_at = now() WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId, check.value]);
    await query(`UPDATE users SET avatar_url = $2 WHERE id = $1`, [targetId, check.value]);
    res.json({ data: { ok: true, avatar_url: check.value } });
  }),
);

router.delete(
  '/users/:userId/avatar',
  asyncHandler(async (req, res) => {
    const targetId = req.params.userId;
    if (targetId !== req.ctx.userId) await assertRbac(req, 'user_master', 'edit', 'users:write');
    await query(`UPDATE user_profiles SET avatar_url = NULL, updated_at = now() WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId]);
    await query(`UPDATE users SET avatar_url = NULL WHERE id = $1`, [targetId]);
    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/users/:userId/reset-password',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'user_master', 'edit');
    const targetId = req.params.userId;
    const tempPassword = generateSecureTempPassword(14);
    const hash = await bcrypt.hash(tempPassword, 10);

    const out = await withTransaction(async (client) => {
      const u = await client.query<{ id: string; full_name: string; email: string }>(
        `SELECT u.id, u.full_name, u.email FROM tenant_users tu JOIN users u ON u.id = tu.user_id WHERE tu.tenant_id = $1 AND tu.user_id = $2`,
        [req.ctx.tenantId, targetId],
      );
      if (!u.rows[0]) throw notFound('User not found');
      await client.query(`UPDATE users SET password_hash = $2, must_change_password = true, failed_login_attempts = 0, locked_until = NULL, token_version = COALESCE(token_version, 1) + 1 WHERE id = $1`, [targetId, hash]);
      await client.query(`UPDATE user_profiles SET must_change_password = true, failed_login_attempts = 0, locked_until = NULL, account_status = CASE WHEN account_status = 'locked' THEN 'active' ELSE account_status END, updated_at = now() WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId]);
      await client.query(`UPDATE user_sessions SET is_revoked = true, revoked_at = now() WHERE user_id = $1 AND is_revoked = false`, [targetId]);
      const activation = await createActivationToken(client, req.ctx.tenantId, targetId, 'password_reset', req.ctx.userId);
      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'user_master',
        masterName: 'User Master',
        recordId: targetId,
        actionKey: 'edit',
        updatedValue: { action: 'admin_password_reset' },
        reason: String(req.body?.reason ?? 'Admin initiated password reset'),
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });
      return { ...u.rows[0], activation };
    });

    res.json({
      data: {
        user_id: out.id, full_name: out.full_name, email: out.email,
        temporary_password: tempPassword, reset_token: out.activation.token, expires_at: out.activation.expiresAt,
      },
    });
  }),
);

router.post(
  '/users/:userId/resend-activation',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'user_master', 'edit');
    const targetId = req.params.userId;
    const out = await withTransaction(async (client) => {
      const u = await client.query<{ id: string; full_name: string; email: string }>(
        `SELECT u.id, u.full_name, u.email FROM tenant_users tu JOIN users u ON u.id = tu.user_id WHERE tu.tenant_id = $1 AND tu.user_id = $2`,
        [req.ctx.tenantId, targetId],
      );
      if (!u.rows[0]) throw notFound('User not found');
      const activation = await createActivationToken(client, req.ctx.tenantId, targetId, 'activation', req.ctx.userId);
      return { ...u.rows[0], ...activation };
    });
    res.json({ data: out });
  }),
);

router.post(
  '/users/:userId/account-action',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'user_master', 'edit');
    const targetId = req.params.userId;
    const action = String(req.body?.action ?? '');
    if (!['activate', 'deactivate', 'lock', 'unlock', 'suspend'].includes(action)) throw badRequest('Invalid action');
    if (targetId === req.ctx.userId && ['deactivate', 'lock', 'suspend'].includes(action)) {
      throw badRequest('You cannot deactivate, lock, or suspend your own account');
    }
    const reason = String(req.body?.reason ?? `Account action: ${action}`);
    const statusMap: Record<string, { acc: string; core: 'active' | 'disabled'; emp?: string }> = {
      activate: { acc: 'active', core: 'active', emp: 'Active' },
      unlock: { acc: 'active', core: 'active' },
      deactivate: { acc: 'inactive', core: 'disabled', emp: 'Inactive' },
      lock: { acc: 'locked', core: 'active' },
      suspend: { acc: 'suspended', core: 'disabled' },
    };
    const next = statusMap[action];
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE user_profiles SET account_status = $3, failed_login_attempts = CASE WHEN $4 IN ('activate','unlock') THEN 0 ELSE failed_login_attempts END,
                locked_until = CASE WHEN $4 IN ('activate','unlock') THEN NULL WHEN $4 = 'lock' THEN now() + interval '24 hours' ELSE locked_until END, updated_at = now()
          WHERE tenant_id = $1 AND user_id = $2`,
        [req.ctx.tenantId, targetId, next.acc, action],
      );
      await client.query(`UPDATE tenant_users SET status = $3 WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId, next.core]);
      await client.query(`UPDATE users SET status = $2, failed_login_attempts = CASE WHEN $3 IN ('activate','unlock') THEN 0 ELSE failed_login_attempts END, locked_until = CASE WHEN $3 IN ('activate','unlock') THEN NULL ELSE locked_until END WHERE id = $1`, [targetId, next.core, action]);
      if (next.emp) await client.query(`UPDATE user_organization SET employment_status = $3, updated_at = now() WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId, next.emp]);
      if (['deactivate', 'lock', 'suspend'].includes(action)) {
        await client.query(`UPDATE user_sessions SET is_revoked = true, revoked_at = now() WHERE user_id = $1 AND is_revoked = false`, [targetId]);
      }
      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'user_master',
        masterName: 'User Master',
        recordId: targetId,
        actionKey: action === 'activate' || action === 'unlock' ? 'activate' : 'deactivate',
        updatedValue: { account_status: next.acc },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });
    });
    res.json({ data: { ok: true, account_status: next.acc } });
  }),
);

router.post(
  '/users/:userId/clone-permissions',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'manage_permissions');
    const targetId = req.params.userId;
    const sourceUserId = String(req.body?.source_user_id ?? '').trim();
    const reason = requireReason(req.body?.reason ?? 'Cloned user permissions');
    if (!sourceUserId || sourceUserId === targetId) throw badRequest('Choose a different source user');
    if (targetId === req.ctx.userId && !req.ctx.isPlatformAdmin) {
      throw forbidden('You cannot clone elevated permissions onto yourself');
    }

    await withTransaction(async (client) => {
      const srcRoles = await client.query<{ role_id: string; is_primary: boolean }>(
        `SELECT role_id, is_primary FROM rbac_user_roles WHERE tenant_id = $1 AND user_id = $2`,
        [req.ctx.tenantId, sourceUserId],
      );
      if (srcRoles.rows.length === 0) throw notFound('Source user has no roles');
      await client.query(`DELETE FROM rbac_user_roles WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId]);
      for (const r of srcRoles.rows) {
        await client.query(`INSERT INTO rbac_user_roles (tenant_id, user_id, role_id, is_primary, delegated_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [req.ctx.tenantId, targetId, r.role_id, r.is_primary, req.ctx.userId]);
        if (r.is_primary) {
          await client.query(`UPDATE tenant_users SET role_id = $3 WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId, r.role_id]);
          await client.query(`UPDATE user_organization SET primary_role_id = $3 WHERE tenant_id = $1 AND user_id = $2`, [req.ctx.tenantId, targetId, r.role_id]);
        }
      }
      await recordMasterAudit(client, {
        tenantId: req.ctx.tenantId,
        masterKey: 'role_master',
        masterName: 'User Master',
        recordId: targetId,
        actionKey: 'manage_permissions',
        updatedValue: { cloned_from: sourceUserId },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      });
    });
    res.json({ data: { ok: true } });
  }),
);

/* User-specific Master & Module Overrides (explicit deny wins; self-grant blocked!) */
router.post(
  '/users/:userId/master-overrides',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'manage_permissions');
    const targetId = req.params.userId;
    const { master_key, action_key, effect, data_scope, expires_at } = req.body ?? {};
    const reason = requireReason(req.body?.reason);
    if (!isValidMasterAction(action_key)) throw badRequest('Invalid master action');
    if (effect !== 'grant' && effect !== 'deny') throw badRequest('effect must be grant or deny');
    if (targetId === req.ctx.userId && effect === 'grant' && !req.ctx.isPlatformAdmin) {
      throw forbidden('You cannot grant yourself additional permissions');
    }

    const row = await one(
      `INSERT INTO rbac_user_master_overrides
         (tenant_id, user_id, master_key, action_key, effect, data_scope, reason, expires_at, granted_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,CASE WHEN $8::text IS NULL OR $8::text = '' THEN NULL ELSE $8::timestamptz END,$9)
       ON CONFLICT (tenant_id, user_id, master_key, action_key)
       DO UPDATE SET effect = EXCLUDED.effect, data_scope = EXCLUDED.data_scope, reason = EXCLUDED.reason, expires_at = EXCLUDED.expires_at, granted_by = EXCLUDED.granted_by, created_at = now()
       RETURNING id, master_key, action_key, effect, data_scope, reason, expires_at::text AS expires_at`,
      [req.ctx.tenantId, targetId, String(master_key), action_key, effect, isValidScope(data_scope) ? data_scope : null, reason, expires_at ?? null, req.ctx.userId],
    );

    await recordMasterAudit(
      { query },
      {
        tenantId: req.ctx.tenantId,
        masterKey: String(master_key),
        masterName: String(master_key).replace(/_/g, ' '),
        recordId: targetId,
        actionKey: 'manage_permissions',
        updatedValue: { override_effect: effect, action_key, data_scope },
        reason,
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      },
    );

    res.status(201).json({ data: row });
  }),
);

router.delete(
  '/users/:userId/master-overrides/:overrideId',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'manage_permissions');
    const deleted = await one<{ id: string; master_key: string; action_key: string }>(
      `DELETE FROM rbac_user_master_overrides WHERE tenant_id = $1 AND user_id = $2 AND id = $3 RETURNING id, master_key, action_key`,
      [req.ctx.tenantId, req.params.userId, req.params.overrideId],
    );
    if (!deleted) throw notFound('Override not found');
    await recordMasterAudit(
      { query },
      {
        tenantId: req.ctx.tenantId,
        masterKey: deleted.master_key,
        masterName: deleted.master_key.replace(/_/g, ' '),
        recordId: req.params.userId,
        actionKey: 'manage_permissions',
        previousValue: deleted,
        reason: 'Removed user-specific master override',
        modifiedBy: req.ctx.userId,
        modifiedByName: req.ctx.userName,
        userRole: req.ctx.roleName,
      },
    );
    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/users/:userId/overrides',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'manage_permissions');
    const targetId = req.params.userId;
    const { module_key, action_key, effect, data_scope, expires_at } = req.body ?? {};
    const reason = requireReason(req.body?.reason);
    if (!RBAC_MODULES.some((m) => m.module_key === module_key)) throw badRequest('Invalid module_key');
    if (!isValidAction(action_key)) throw badRequest('Invalid action_key');
    if (effect !== 'grant' && effect !== 'deny') throw badRequest('effect must be grant or deny');
    if (targetId === req.ctx.userId && effect === 'grant' && !req.ctx.isPlatformAdmin) {
      throw forbidden('You cannot grant yourself additional permissions');
    }

    const row = await one(
      `INSERT INTO rbac_user_permissions (tenant_id, user_id, module_key, action_key, effect, data_scope, reason, expires_at, granted_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,CASE WHEN $8::text IS NULL OR $8::text = '' THEN NULL ELSE $8::timestamptz END,$9)
       ON CONFLICT (tenant_id, user_id, module_key, action_key)
       DO UPDATE SET effect = EXCLUDED.effect, data_scope = EXCLUDED.data_scope, reason = EXCLUDED.reason, expires_at = EXCLUDED.expires_at, granted_by = EXCLUDED.granted_by, created_at = now()
       RETURNING id, module_key, action_key, effect, data_scope, reason, expires_at::text AS expires_at`,
      [req.ctx.tenantId, targetId, module_key, action_key, effect, isValidScope(data_scope) ? data_scope : null, reason, expires_at ?? null, req.ctx.userId],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'rbac_user_permissions',
      entityId: targetId,
      action: `override_${effect}`,
      summary: `${effect.toUpperCase()} override for ${module_key}.${action_key}`,
    });
    res.status(201).json({ data: row });
  }),
);

router.delete(
  '/users/:userId/overrides/:overrideId',
  asyncHandler(async (req, res) => {
    await assertMaster(req, 'role_master', 'manage_permissions');
    const deleted = await one<{ id: string }>(
      `DELETE FROM rbac_user_permissions WHERE tenant_id = $1 AND user_id = $2 AND id = $3 RETURNING id`,
      [req.ctx.tenantId, req.params.userId, req.params.overrideId],
    );
    if (!deleted) throw notFound('Override not found');
    res.json({ data: { ok: true } });
  }),
);

router.get(
  '/hierarchy',
  asyncHandler(async (req, res) => {
    await assertRbac(req, 'user_master', 'view', 'users:read');
    const nodes = await query<any>(
      `SELECT u.id AS user_id, COALESCE(up.full_name, u.full_name) AS full_name, u.email,
              COALESCE(up.avatar_url, u.avatar_url) AS avatar_url,
              COALESCE(up.employee_code, tu.employee_code) AS employee_code,
              COALESCE(uo.designation, tu.title) AS designation,
              COALESCE(uo.department, tu.department) AS department,
              uo.branch_location, r.name AS role_name, COALESCE(up.account_status, 'active') AS account_status,
              COALESCE(uo.reporting_manager_id, tu.reporting_manager_id) AS manager_id,
              uo.functional_manager_id, COALESCE(rh.level_depth, 0) AS level_depth,
              COALESCE(rh.approval_limit, 0)::text AS approval_limit
         FROM tenant_users tu JOIN users u ON u.id = tu.user_id JOIN roles r ON r.id = tu.role_id
         LEFT JOIN user_profiles up ON up.tenant_id = tu.tenant_id AND up.user_id = u.id
         LEFT JOIN user_organization uo ON uo.tenant_id = tu.tenant_id AND uo.user_id = u.id
         LEFT JOIN rbac_reporting_hierarchy rh ON rh.tenant_id = tu.tenant_id AND rh.user_id = u.id
        WHERE tu.tenant_id = $1 ORDER BY COALESCE(rh.level_depth, 0) ASC, u.full_name ASC`,
      [req.ctx.tenantId],
    );
    const myTeam = await getSubordinateUserIds(req.ctx.tenantId, req.ctx.userId);
    res.json({ data: { nodes, my_subordinate_ids: myTeam } });
  }),
);

export default router;
