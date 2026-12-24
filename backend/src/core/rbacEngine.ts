import crypto from 'crypto';
import type { PoolClient, QueryResultRow } from 'pg';
import { query, one } from '../db';
import {
  DATA_SCOPES,
  FIELD_ACCESS_LEVELS,
  MASTER_ACTIONS,
  RBAC_ACTIONS,
  RBAC_MODULES,
  type DataScope,
  type FieldAccessLevel,
  type MasterAction,
  type RbacAction,
} from '../db/rbacSchema';

const SCOPE_RANK: Record<DataScope, number> = {
  own: 1,
  team: 2,
  hierarchy: 3,
  department: 4,
  branch: 5,
  territory: 6,
  custom: 7,
  company: 8,
  all_companies: 9,
};

const FIELD_RANK: Record<FieldAccessLevel, number> = {
  hidden: 1,
  read_only: 2,
  visible: 3,
  approval_required: 4,
  editable: 5,
  mandatory: 6,
};

export function generateSecureTempPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const chars = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  while (chars.length < Math.max(12, length)) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export async function nextRbacCode(
  client: PoolClient,
  tenantId: string,
  seqKey: 'user_code' | 'emp_code' | 'role_code',
  prefix: 'USR' | 'EMP' | 'ROL',
  pad = 5,
): Promise<string> {
  const res = await client.query<{ next_val: number }>(
    `INSERT INTO rbac_sequences (tenant_id, seq_key, next_val)
     VALUES ($1, $2, 2)
     ON CONFLICT (tenant_id, seq_key)
     DO UPDATE SET next_val = rbac_sequences.next_val + 1
     RETURNING next_val - 1 AS next_val`,
    [tenantId, seqKey],
  );
  const val = Number(res.rows[0]?.next_val ?? 1);
  return `${prefix}-${String(val).padStart(pad, '0')}`;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createActivationToken(
  client: PoolClient,
  tenantId: string,
  userId: string,
  purpose: 'activation' | 'password_reset',
  createdBy?: string | null,
): Promise<{ token: string; expiresAt: string }> {
  const token = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashToken(token);
  const hours = purpose === 'activation' ? 72 : 2;
  const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();

  await client.query(
    `UPDATE rbac_account_activations
        SET used_at = now()
      WHERE tenant_id = $1 AND user_id = $2 AND purpose = $3 AND used_at IS NULL`,
    [tenantId, userId, purpose],
  );
  await client.query(
    `INSERT INTO rbac_account_activations (tenant_id, user_id, token_hash, purpose, expires_at, created_by)
     VALUES ($1, $2, $3, $4, $5::timestamptz, $6)`,
    [tenantId, userId, tokenHash, purpose, expiresAt, createdBy ?? null],
  );
  return { token, expiresAt };
}

export function isSafeProfileImage(raw: unknown): { ok: boolean; value: string | null; error?: string } {
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, value: null, error: 'Profile image must be a string' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };

  if (/^data:/i.test(trimmed)) {
    const m = trimmed.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i);
    if (!m) return { ok: false, value: null, error: 'Only JPG, JPEG, PNG, and WebP images are supported' };
    const estimatedBytes = Math.floor((m[2].length * 3) / 4);
    if (estimatedBytes > 5 * 1024 * 1024) {
      return { ok: false, value: null, error: 'Profile image must not exceed 5 MB' };
    }
    return { ok: true, value: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, value: null, error: 'Image URL must use http or https' };
    }
    if (/\.svg(\?|$)/i.test(parsed.pathname)) {
      return { ok: false, value: null, error: 'SVG images are not allowed for security reasons' };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, value: null, error: 'Invalid profile image format or URL' };
  }
}

export interface EffectiveRbac {
  userId: string;
  tenantId: string;
  isPlatformAdmin: boolean;
  isCompanyAdmin: boolean;
  roles: Array<{
    id: string;
    code: string;
    name: string;
    is_primary: boolean;
    inherited_from?: string[];
    effective_from: string | null;
    effective_to: string | null;
  }>;
  modules: Record<
    string,
    {
      actions: Record<string, boolean>;
      data_scope: DataScope;
      card_flags: Record<string, boolean>;
    }
  >;
  masters: Record<
    string,
    {
      actions: Record<string, boolean>;
      data_scope: DataScope;
    }
  >;
  fields: Record<string, Record<string, FieldAccessLevel>>;
  overrides: Array<{
    id: string;
    module_key: string;
    action_key: string;
    effect: 'grant' | 'deny';
    data_scope: DataScope | null;
    reason: string | null;
    expires_at: string | null;
  }>;
  master_overrides: Array<{
    id: string;
    master_key: string;
    action_key: string;
    effect: 'grant' | 'deny';
    data_scope: DataScope | null;
    reason: string;
    expires_at: string | null;
  }>;
}

/**
 * Expands active role IDs with optional parent_role_id inheritance chain (cycle-safe).
 * Inactive or date-expired roles are excluded.
 */
async function expandInheritedRoleIds(
  tenantId: string,
  directRoleIds: string[],
): Promise<{ allRoleIds: string[]; inheritedMap: Record<string, string[]> }> {
  if (directRoleIds.length === 0) return { allRoleIds: [], inheritedMap: {} };
  const metaRows = await query<{
    role_id: string;
    parent_role_id: string | null;
    status: string;
    effective_from: string | null;
    effective_until: string | null;
  }>(
    `SELECT role_id, parent_role_id, status,
            effective_from::text AS effective_from,
            effective_until::text AS effective_until
       FROM rbac_role_meta
      WHERE tenant_id = $1`,
    [tenantId],
  );

  const metaById = new Map(metaRows.map((m) => [m.role_id, m]));
  const today = new Date().toISOString().slice(0, 10);
  const isRoleActive = (rid: string): boolean => {
    const m = metaById.get(rid);
    if (!m) return true;
    if (m.status !== 'active') return false;
    if (m.effective_from && m.effective_from > today) return false;
    if (m.effective_until && m.effective_until < today) return false;
    return true;
  };

  const allSet = new Set<string>();
  const inheritedMap: Record<string, string[]> = {};

  for (const startId of directRoleIds) {
    if (!isRoleActive(startId)) continue;
    allSet.add(startId);
    const chain: string[] = [];
    const seen = new Set<string>([startId]);
    let cur = metaById.get(startId)?.parent_role_id ?? null;
    let depth = 0;
    while (cur && !seen.has(cur) && depth < 8) {
      seen.add(cur);
      if (isRoleActive(cur)) {
        allSet.add(cur);
        chain.push(cur);
      }
      cur = metaById.get(cur)?.parent_role_id ?? null;
      depth += 1;
    }
    if (chain.length > 0) inheritedMap[startId] = chain;
  }

  return { allRoleIds: Array.from(allSet), inheritedMap };
}

/**
 * Resolves effective permissions using strict Company-Admin-controlled rules:
 * 1. Default-deny for every unassigned permission
 * 2. Multiple active roles + optional parent_role_id inheritance
 * 3. User-specific overrides (grant/deny)
 * 4. Explicit DENY always takes precedence over all GRANTs (even from admin/parent roles)
 * 5. Platform admin retains platform-level privileges
 */
export async function resolveUserRbac(userId: string, tenantId: string): Promise<EffectiveRbac> {
  const userRow = await one<{ is_platform_admin: boolean }>(
    `SELECT is_platform_admin FROM users WHERE id = $1`,
    [userId],
  );
  const isPlatformAdmin = Boolean(userRow?.is_platform_admin);

  const directRolesRows = await query<{
    id: string;
    code: string;
    name: string;
    permissions: string[];
    is_primary: boolean;
    effective_from: string | null;
    effective_to: string | null;
  }>(
    `SELECT r.id, r.code, r.name, r.permissions, ur.is_primary,
            ur.effective_from::text AS effective_from,
            ur.effective_to::text AS effective_to
       FROM rbac_user_roles ur
       JOIN roles r ON r.id = ur.role_id
      WHERE ur.tenant_id = $1 AND ur.user_id = $2
        AND (ur.effective_from IS NULL OR ur.effective_from <= CURRENT_DATE)
        AND (ur.effective_to IS NULL OR ur.effective_to >= CURRENT_DATE)
      ORDER BY ur.is_primary DESC, r.name ASC`,
    [tenantId, userId],
  );

  let effectiveDirectRoles = directRolesRows;
  if (effectiveDirectRoles.length === 0) {
    const tuRole = await query<{ id: string; code: string; name: string; permissions: string[] }>(
      `SELECT r.id, r.code, r.name, r.permissions
         FROM tenant_users tu
         JOIN roles r ON r.id = tu.role_id
        WHERE tu.tenant_id = $1 AND tu.user_id = $2`,
      [tenantId, userId],
    );
    effectiveDirectRoles = tuRole.map((r) => ({
      ...r,
      is_primary: true,
      effective_from: null,
      effective_to: null,
    }));
  }

  const isCompanyAdmin =
    isPlatformAdmin ||
    effectiveDirectRoles.some(
      (r) =>
        (r.permissions ?? []).includes('*') ||
        r.code === 'company_admin' ||
        r.code === 'tenant_admin' ||
        r.code === 'platform_admin',
    );

  const { allRoleIds, inheritedMap } = await expandInheritedRoleIds(
    tenantId,
    effectiveDirectRoles.map((r) => r.id),
  );

  const registryRows = await query<{ master_key: string; available_actions: string[] }>(
    `SELECT master_key, available_actions FROM rbac_master_registry WHERE is_active = true ORDER BY sort_order ASC`,
  );

  // Initialize EVERYTHING to false (Default-Deny!) unless platform/company bootstrap admin
  const grantDefault = isPlatformAdmin || isCompanyAdmin;

  const modules: EffectiveRbac['modules'] = {};
  const fields: EffectiveRbac['fields'] = {};
  for (const mod of RBAC_MODULES) {
    modules[mod.module_key] = {
      actions: Object.fromEntries(mod.available_actions.map((a) => [a, grantDefault])),
      data_scope: isPlatformAdmin ? 'all_companies' : grantDefault ? 'company' : 'own',
      card_flags: Object.fromEntries(mod.cards.map((c) => [c.key, grantDefault])),
    };
    fields[mod.module_key] = Object.fromEntries(
      mod.fields.map((f) => [f.key, grantDefault ? 'editable' : (f.sensitive ? 'hidden' : 'read_only')]),
    );
  }

  const masters: EffectiveRbac['masters'] = {};
  for (const reg of registryRows) {
    const actions = Array.isArray(reg.available_actions) && reg.available_actions.length
      ? reg.available_actions
      : [...MASTER_ACTIONS];
    masters[reg.master_key] = {
      actions: Object.fromEntries(actions.map((a) => [a, grantDefault])),
      data_scope: isPlatformAdmin ? 'all_companies' : grantDefault ? 'company' : 'own',
    };
  }

  if (!grantDefault && allRoleIds.length > 0) {
    // Module permissions union across active + inherited roles
    const rpRows = await query<{
      module_key: string;
      action_key: string;
      allowed: boolean;
      data_scope: DataScope;
      card_flags: Record<string, boolean> | null;
    }>(
      `SELECT module_key, action_key, allowed, data_scope, card_flags
         FROM rbac_role_permissions
        WHERE tenant_id = $1 AND role_id = ANY($2::uuid[])`,
      [tenantId, allRoleIds],
    );

    for (const row of rpRows) {
      const m = modules[row.module_key];
      if (!m) continue;
      if (row.allowed) {
        m.actions[row.action_key] = true;
        if ((SCOPE_RANK[row.data_scope] ?? 0) > (SCOPE_RANK[m.data_scope] ?? 0)) {
          m.data_scope = row.data_scope;
        }
      }
      if (row.card_flags && typeof row.card_flags === 'object') {
        for (const [ck, cv] of Object.entries(row.card_flags)) {
          if (cv) m.card_flags[ck] = true;
        }
      }
    }

    // Master permissions union across active + inherited roles
    const mpRows = await query<{
      master_key: string;
      action_key: string;
      allowed: boolean;
      data_scope: DataScope;
    }>(
      `SELECT master_key, action_key, allowed, data_scope
         FROM rbac_master_permissions
        WHERE tenant_id = $1 AND role_id = ANY($2::uuid[])`,
      [tenantId, allRoleIds],
    );

    for (const row of mpRows) {
      const mr = masters[row.master_key];
      if (!mr) continue;
      if (row.allowed) {
        mr.actions[row.action_key] = true;
        if ((SCOPE_RANK[row.data_scope] ?? 0) > (SCOPE_RANK[mr.data_scope] ?? 0)) {
          mr.data_scope = row.data_scope;
        }
      }
    }

    // Field permissions
    const fpRows = await query<{
      module_key: string;
      field_key: string;
      access_level: FieldAccessLevel;
    }>(
      `SELECT module_key, field_key, access_level
         FROM rbac_field_permissions
        WHERE tenant_id = $1 AND role_id = ANY($2::uuid[])`,
      [tenantId, allRoleIds],
    );
    const seenFields = new Set<string>();
    for (const row of fpRows) {
      const tgt = fields[row.module_key];
      if (!tgt) continue;
      const k = `${row.module_key}:${row.field_key}`;
      if (!seenFields.has(k)) {
        tgt[row.field_key] = row.access_level;
        seenFields.add(k);
      } else if ((FIELD_RANK[row.access_level] ?? 0) > (FIELD_RANK[tgt[row.field_key]] ?? 0)) {
        tgt[row.field_key] = row.access_level;
      }
    }
  }

  // User-specific module overrides (grant first, then explicit DENY wins!)
  const overrideRows = await query<{
    id: string;
    module_key: string;
    action_key: string;
    effect: 'grant' | 'deny';
    data_scope: DataScope | null;
    reason: string | null;
    expires_at: string | null;
  }>(
    `SELECT id, module_key, action_key, effect, data_scope, reason, expires_at::text AS expires_at
       FROM rbac_user_permissions
      WHERE tenant_id = $1 AND user_id = $2
        AND (expires_at IS NULL OR expires_at > now())
      ORDER BY created_at ASC`,
    [tenantId, userId],
  );
  for (const ov of overrideRows.filter((o) => o.effect === 'grant')) {
    const m = modules[ov.module_key];
    if (!m) continue;
    m.actions[ov.action_key] = true;
    if (ov.data_scope && (SCOPE_RANK[ov.data_scope] ?? 0) > (SCOPE_RANK[m.data_scope] ?? 0)) {
      m.data_scope = ov.data_scope;
    }
  }
  for (const ov of overrideRows.filter((o) => o.effect === 'deny')) {
    if (isPlatformAdmin) continue;
    const m = modules[ov.module_key];
    if (!m) continue;
    m.actions[ov.action_key] = false;
  }

  // User-specific MASTER overrides (grant first, then explicit DENY wins!)
  const masterOverrides = await query<{
    id: string;
    master_key: string;
    action_key: string;
    effect: 'grant' | 'deny';
    data_scope: DataScope | null;
    reason: string;
    expires_at: string | null;
  }>(
    `SELECT id, master_key, action_key, effect, data_scope, reason, expires_at::text AS expires_at
       FROM rbac_user_master_overrides
      WHERE tenant_id = $1 AND user_id = $2
        AND (expires_at IS NULL OR expires_at > now())
      ORDER BY created_at ASC`,
    [tenantId, userId],
  );
  for (const ov of masterOverrides.filter((o) => o.effect === 'grant')) {
    const mr = masters[ov.master_key];
    if (!mr) continue;
    mr.actions[ov.action_key] = true;
    if (ov.data_scope && (SCOPE_RANK[ov.data_scope] ?? 0) > (SCOPE_RANK[mr.data_scope] ?? 0)) {
      mr.data_scope = ov.data_scope;
    }
  }
  for (const ov of masterOverrides.filter((o) => o.effect === 'deny')) {
    if (isPlatformAdmin) continue;
    const mr = masters[ov.master_key];
    if (!mr) continue;
    mr.actions[ov.action_key] = false;
  }

  return {
    userId,
    tenantId,
    isPlatformAdmin,
    isCompanyAdmin,
    roles: effectiveDirectRoles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      is_primary: r.is_primary,
      inherited_from: inheritedMap[r.id] ?? [],
      effective_from: r.effective_from,
      effective_to: r.effective_to,
    })),
    modules,
    masters,
    fields,
    overrides: overrideRows,
    master_overrides: masterOverrides,
  };
}

export async function recordMasterAudit(
  runner: { query: (sql: string, params?: any[]) => Promise<any> },
  entry: {
    tenantId: string;
    masterKey: string;
    masterName: string;
    recordId?: string | null;
    actionKey: string;
    previousValue?: unknown;
    updatedValue?: unknown;
    reason: string;
    modifiedBy?: string | null;
    modifiedByName?: string | null;
    userRole?: string | null;
    approvedBy?: string | null;
    approvedByName?: string | null;
    approvalStatus?: 'not_required' | 'pending' | 'approved' | 'rejected';
    source?: string;
  },
): Promise<void> {
  await runner.query(
    `INSERT INTO rbac_master_audit
       (tenant_id, master_key, master_name, record_id, action_key, previous_value, updated_value,
        reason, modified_by, modified_by_name, user_role, approved_by, approved_by_name, approval_status, source)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      entry.tenantId,
      entry.masterKey,
      entry.masterName,
      entry.recordId ?? null,
      entry.actionKey,
      entry.previousValue !== undefined ? JSON.stringify(entry.previousValue) : null,
      entry.updatedValue !== undefined ? JSON.stringify(entry.updatedValue) : null,
      entry.reason.trim(),
      entry.modifiedBy ?? null,
      entry.modifiedByName ?? null,
      entry.userRole ?? null,
      entry.approvedBy ?? null,
      entry.approvedByName ?? null,
      entry.approvalStatus ?? 'not_required',
      entry.source ?? 'web_ui',
    ],
  );
}

/**
 * Mirrors rbac_role_permissions onto legacy `roles.permissions` array so existing API routes
 * and sidebar checks stay synchronized with Company Admin matrix edits.
 */
export async function syncLegacyRolePermissions(
  client: PoolClient,
  tenantId: string,
  roleId: string,
): Promise<string[]> {
  const roleRow = await client.query<{ code: string }>(
    `SELECT code FROM roles WHERE id = $1`,
    [roleId],
  );
  if (roleRow.rows[0]?.code === 'platform_admin') {
    await client.query(`UPDATE roles SET permissions = ARRAY['*'] WHERE id = $1`, [roleId]);
    return ['*'];
  }

  const rows = await client.query<{ module_key: string; action_key: string; allowed: boolean }>(
    `SELECT module_key, action_key, allowed FROM rbac_role_permissions
      WHERE tenant_id = $1 AND role_id = $2 AND allowed = true`,
    [tenantId, roleId],
  );
  const masterRows = await client.query<{ master_key: string; action_key: string; allowed: boolean }>(
    `SELECT master_key, action_key, allowed FROM rbac_master_permissions
      WHERE tenant_id = $1 AND role_id = $2 AND allowed = true`,
    [tenantId, roleId],
  );

  const perms = new Set<string>();
  const prefixMap = new Map(RBAC_MODULES.map((m) => [m.module_key, m.legacy_prefix]));

  for (const r of rows.rows) {
    const prefix = prefixMap.get(r.module_key) ?? r.module_key;
    if (r.action_key === 'view') perms.add(`${prefix}:read`);
    else if (['create', 'edit', 'upload', 'reopen', 'cancel', 'manage_settings'].includes(r.action_key)) perms.add(`${prefix}:write`);
    else if (r.action_key === 'delete') perms.add(`${prefix}:delete`);
    else if (r.action_key === 'approve' || r.action_key === 'reject') perms.add(`${prefix}:approve`);
    else if (r.action_key === 'assign' || r.action_key === 'reassign') perms.add(`${prefix}:assign`);
    else if (['export', 'download', 'print'].includes(r.action_key)) perms.add(`${prefix}:export`);
    else if (r.action_key === 'import') perms.add(`${prefix}:import`);
    else if (r.action_key === 'post_erp') perms.add(`${prefix}:sync`);
  }

  for (const mr of masterRows.rows) {
    if (mr.master_key === 'user_master') {
      if (mr.action_key === 'view') perms.add('users:read');
      if (['create', 'edit', 'activate', 'deactivate', 'restore', 'manage_permissions'].includes(mr.action_key)) perms.add('users:write');
    }
    if (mr.master_key === 'role_master' || mr.master_key === 'approval_matrix') {
      if (mr.action_key === 'view') perms.add('roles:read');
      if (['create', 'edit', 'activate', 'deactivate', 'manage_permissions'].includes(mr.action_key)) perms.add('roles:write');
    }
  }

  if (perms.has('tenants:write') || perms.has('roles:write')) {
    perms.add('audit:read');
    perms.add('dashboard:read');
  }

  const arr = Array.from(perms).sort();
  await client.query(`UPDATE roles SET permissions = $1::text[] WHERE id = $2`, [arr, roleId]);
  return arr;
}

export async function getSubordinateUserIds(tenantId: string, rootUserId: string): Promise<string[]> {
  const rows = await query<{ user_id: string; manager_id: string | null }>(
    `SELECT user_id, reporting_manager_id AS manager_id FROM user_organization WHERE tenant_id = $1`,
    [tenantId],
  );
  const children = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.manager_id) continue;
    const list = children.get(r.manager_id) ?? [];
    list.push(r.user_id);
    children.set(r.manager_id, list);
  }
  const visited = new Set<string>();
  const queue = [...(children.get(rootUserId) ?? [])];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur) || cur === rootUserId) continue;
    visited.add(cur);
    for (const n of children.get(cur) ?? []) queue.push(n);
  }
  return Array.from(visited);
}

export async function recomputeHierarchyDepths(client: PoolClient, tenantId: string): Promise<void> {
  const rows = await client.query<{
    user_id: string;
    reporting_manager_id: string | null;
    functional_manager_id: string | null;
  }>(
    `SELECT user_id, reporting_manager_id, functional_manager_id FROM user_organization WHERE tenant_id = $1`,
    [tenantId],
  );
  const mgrMap = new Map(rows.rows.map((r) => [r.user_id, r.reporting_manager_id]));

  for (const r of rows.rows) {
    let depth = 0;
    let cur = r.reporting_manager_id;
    const seen = new Set<string>([r.user_id]);
    while (cur && !seen.has(cur) && depth < 12) {
      seen.add(cur);
      depth += 1;
      cur = mgrMap.get(cur) ?? null;
    }
    await client.query(
      `INSERT INTO rbac_reporting_hierarchy (tenant_id, user_id, manager_id, functional_manager_id, level_depth, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET
         manager_id = EXCLUDED.manager_id,
         functional_manager_id = EXCLUDED.functional_manager_id,
         level_depth = EXCLUDED.level_depth,
         updated_at = now()`,
      [tenantId, r.user_id, r.reporting_manager_id, r.functional_manager_id, depth],
    );
  }
}

export async function ensureHasRbacPermission(
  userId: string,
  tenantId: string,
  isPlatformAdmin: boolean,
  moduleKey: string,
  actionKey: RbacAction,
): Promise<boolean> {
  if (isPlatformAdmin) return true;
  const rbac = await resolveUserRbac(userId, tenantId);
  return Boolean(rbac.modules[moduleKey]?.actions?.[actionKey]);
}

export async function ensureHasMasterPermission(
  userId: string,
  tenantId: string,
  isPlatformAdmin: boolean,
  masterKey: string,
  actionKey: MasterAction,
): Promise<boolean> {
  if (isPlatformAdmin) return true;
  const rbac = await resolveUserRbac(userId, tenantId);
  return Boolean(rbac.masters[masterKey]?.actions?.[actionKey]);
}

export function isValidScope(val: unknown): val is DataScope {
  return typeof val === 'string' && (DATA_SCOPES as readonly string[]).includes(val);
}

export function isValidAction(val: unknown): val is RbacAction {
  return typeof val === 'string' && (RBAC_ACTIONS as readonly string[]).includes(val);
}

export function isValidMasterAction(val: unknown): val is MasterAction {
  return typeof val === 'string' && (MASTER_ACTIONS as readonly string[]).includes(val);
}

export function isValidFieldLevel(val: unknown): val is FieldAccessLevel {
  return typeof val === 'string' && (FIELD_ACCESS_LEVELS as readonly string[]).includes(val);
}

export function requireReason(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (s.length < 3) {
    throw Object.assign(new Error('A mandatory reason (at least 3 characters) is required for this change'), {
      status: 400,
      code: 'reason_required',
    });
  }
  return s.slice(0, 500);
}

export function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatRoleCode(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'custom_role';
}

export type _Row = QueryResultRow;
