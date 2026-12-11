import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, conflict, forbidden, notFound, paginate } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requirePermission } from '../middleware/auth';
import { recordAudit, notify } from '../core/audit';
import { nextCode } from '../core/numbering';
import { can } from '../core/permissions';
import {
  planLeadAllocations,
  ruleMatchesLead,
  type AllocationMethod,
  type AllocationRuleRow,
  type AssigneeCandidate,
  type LeadCandidate,
} from '../core/allocation';
import { emitIntelligenceEvent } from '../ai/recommendationEngine';

const router = Router();
router.use(authenticate);

const METHODS = ['manual', 'equal', 'round_robin', 'weighted', 'capacity'] as const;

const filterSchema = z.object({
  status: z.string().optional(),
  source: z.string().optional(),
  owner_id: z.string().optional(),
  unassigned_only: z.boolean().optional(),
  territory: z.string().optional(),
  industry: z.string().optional(),
  team: z.string().optional(),
  product: z.string().optional(),
  q: z.string().optional(),
});

function isUserOutOfOffice(preferences: any, todayYmd = new Date().toISOString().slice(0, 10)): boolean {
  const avail = preferences && typeof preferences === 'object' ? preferences.availability : null;
  if (!avail || avail.ooo_enabled !== true) return false;
  const start = typeof avail.ooo_start === 'string' && avail.ooo_start ? avail.ooo_start : null;
  const end = typeof avail.ooo_end === 'string' && avail.ooo_end ? avail.ooo_end : null;
  if (start && todayYmd < start) return false;
  if (end && todayYmd > end) return false;
  return true;
}

async function loadAssigneeCandidates(tenantId: string, userIds?: string[]): Promise<AssigneeCandidate[]> {
  const params: unknown[] = [tenantId];
  let filterSql = '';
  if (userIds && userIds.length > 0) {
    params.push(userIds);
    filterSql = `AND u.id = ANY($${params.length}::uuid[])`;
  }
  const rows = await query<any>(
    `SELECT u.id, u.full_name, u.preferences, (u.status = 'active') AS user_active, tu.status AS membership_status,
            COALESCE(w.weight, 10) AS weight,
            COALESCE(w.max_active_leads, 30) AS max_active_leads,
            COALESCE(w.is_available, true) AS is_available,
            COALESCE(w.skills, '{}') AS skills,
            COALESCE(w.territories, '{}') AS territories,
            w.team,
            (SELECT COUNT(*)::int FROM leads l
              WHERE l.tenant_id = $1 AND l.owner_id = u.id
                AND l.status NOT IN ('converted','disqualified')) AS active_leads
       FROM tenant_users tu
       JOIN users u ON u.id = tu.user_id
       LEFT JOIN lead_allocation_weights w ON w.tenant_id = tu.tenant_id AND w.user_id = u.id
      WHERE tu.tenant_id = $1
        ${filterSql}
      ORDER BY u.full_name ASC`,
    params,
  );
  const todayYmd = new Date().toISOString().slice(0, 10);
  return rows.map((r) => ({
    userId: r.id,
    fullName: r.full_name,
    isActive: Boolean(r.user_active) && r.membership_status === 'active',
    isAvailable: Boolean(r.is_available) && !isUserOutOfOffice(r.preferences, todayYmd),
    weight: Number(r.weight) || 10,
    maxActiveLeads: Number(r.max_active_leads) || 30,
    currentActiveLeads: Number(r.active_leads) || 0,
    skills: Array.isArray(r.skills) ? r.skills : [],
    territories: Array.isArray(r.territories) ? r.territories : [],
    team: r.team ?? null,
  }));
}

async function resolveTargetLeads(
  tenantId: string,
  leadIds?: string[],
  filters?: z.infer<typeof filterSchema>,
): Promise<LeadCandidate[]> {
  const params: unknown[] = [tenantId];
  const where: string[] = ['l.tenant_id = $1'];

  if (leadIds && leadIds.length > 0) {
    params.push(leadIds);
    where.push(`l.id = ANY($${params.length}::uuid[])`);
  } else if (filters) {
    if (filters.unassigned_only) {
      where.push('l.owner_id IS NULL');
    } else if (filters.owner_id) {
      params.push(filters.owner_id);
      where.push(`l.owner_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      where.push(`l.status = $${params.length}`);
    }
    if (filters.source) {
      params.push(filters.source);
      where.push(`l.source = $${params.length}`);
    }
    if (filters.territory) {
      params.push(filters.territory);
      where.push(`l.territory = $${params.length}`);
    }
    if (filters.industry) {
      params.push(filters.industry);
      where.push(`l.industry = $${params.length}`);
    }
    if (filters.team) {
      params.push(filters.team);
      where.push(`l.team = $${params.length}`);
    }
    if (filters.product) {
      params.push(filters.product);
      where.push(`$${params.length} = ANY(l.product_interest)`);
    }
    if (filters.q && filters.q.trim()) {
      params.push(`%${filters.q.trim()}%`);
      const p = `$${params.length}`;
      where.push(`(l.subject ILIKE ${p} OR COALESCE(l.company_name,'') ILIKE ${p} OR l.contact_name ILIKE ${p} OR l.code ILIKE ${p})`);
    }
  } else {
    throw badRequest('Provide either leadIds or filters');
  }

  const rows = await query<any>(
    `SELECT l.id, l.code, l.subject, l.status, l.owner_id, u.full_name AS owner_name,
            l.source, l.territory, l.industry, l.team, l.product_interest
       FROM leads l
       LEFT JOIN users u ON u.id = l.owner_id
      WHERE ${where.join(' AND ')}
      ORDER BY l.created_at ASC
      LIMIT 500`,
    params,
  );

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    subject: r.subject,
    status: r.status,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    source: r.source,
    territory: r.territory,
    industry: r.industry,
    team: r.team,
    productInterest: Array.isArray(r.product_interest) ? r.product_interest : [],
  }));
}

async function getTenantPolicy(tenantId: string) {
  const s = await one<any>('SELECT * FROM productivity_settings WHERE tenant_id = $1', [tenantId]);
  return {
    reassign_open_tasks_policy: (s?.reassign_open_tasks_policy ?? 'optional') as 'always' | 'optional' | 'never',
    require_transfer_approval: Boolean(s?.require_transfer_approval ?? false),
    allow_rep_single_assign: s?.allow_rep_single_assign !== false,
  };
}

function resolveReassignOpenTasks(policy: 'always' | 'optional' | 'never', requested?: boolean): boolean {
  if (policy === 'always') return true;
  if (policy === 'never') return false;
  return Boolean(requested);
}

/* =========================== CAPACITY & WEIGHTS =========================== */
router.get(
  '/lead-allocation/capacity',
  requirePermission('leads:read'),
  asyncHandler(async (req, res) => {
    const rows = await query<any>(
      `SELECT u.id AS user_id, u.full_name, u.email, u.avatar_initials, u.avatar_url, u.preferences,
              tu.title, tu.department, tu.employee_code, tu.status AS membership_status, (u.status = 'active') AS user_active,
              r.name AS role_name, r.code AS role_code,
              COALESCE(w.weight, 10) AS weight,
              COALESCE(w.max_active_leads, 30) AS max_active_leads,
              COALESCE(w.is_available, true) AS is_available,
              COALESCE(w.skills, '{}') AS skills,
              COALESCE(w.territories, '{}') AS territories,
              COALESCE(w.team, tu.department, 'Sales') AS team,
              COALESCE(w.working_hours_start, '09:30') AS working_hours_start,
              COALESCE(w.working_hours_end, '18:30') AS working_hours_end,
              (SELECT COUNT(*)::int FROM leads l
                WHERE l.tenant_id = $1 AND l.owner_id = u.id
                  AND l.status NOT IN ('converted','disqualified')) AS active_leads,
              (SELECT COUNT(*)::int FROM tasks tk
                WHERE tk.tenant_id = $1 AND tk.owner_id = u.id
                  AND tk.status IN ('open','in_progress','waiting','blocked') AND tk.is_template = false) AS open_tasks
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
         LEFT JOIN lead_allocation_weights w ON w.tenant_id = tu.tenant_id AND w.user_id = u.id
        WHERE tu.tenant_id = $1
        ORDER BY (tu.status = 'active' AND u.status = 'active') DESC, u.full_name ASC`,
      [req.ctx.tenantId],
    );
    const todayYmd = new Date().toISOString().slice(0, 10);
    const enriched = rows.map((r) => {
      const maxCap = Math.max(1, Number(r.max_active_leads) || 30);
      const active = Number(r.active_leads) || 0;
      const oooActive = isUserOutOfOffice(r.preferences, todayYmd);
      const availObj = r.preferences && typeof r.preferences === 'object' ? r.preferences.availability : null;
      const effectiveAvailable = Boolean(r.is_available) && !oooActive;
      const { preferences: _prefs, ...rest } = r;
      return {
        ...rest,
        is_available: effectiveAvailable,
        ooo_enabled: oooActive,
        ooo_message: availObj?.ooo_message ?? null,
        ooo_start: availObj?.ooo_start ?? null,
        ooo_end: availObj?.ooo_end ?? null,
        is_eligible: r.membership_status === 'active' && Boolean(r.user_active) && effectiveAvailable,
        remaining_capacity: Math.max(0, maxCap - active),
        utilization_pct: Math.min(100, Math.round((active / maxCap) * 100)),
      };
    });
    res.json({ data: enriched });
  }),
);

router.put(
  '/lead-allocation/weights',
  requirePermission('leads:rules'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      items: z.array(z.object({
        user_id: z.string().uuid(),
        weight: z.coerce.number().int().min(1).max(100).default(10),
        max_active_leads: z.coerce.number().int().min(1).max(500).default(30),
        is_available: z.boolean().default(true),
        skills: z.array(z.string().trim().min(1)).optional().default([]),
        territories: z.array(z.string().trim().min(1)).optional().default([]),
        team: z.string().trim().max(80).optional().nullable(),
        working_hours_start: z.string().optional().default('09:30'),
        working_hours_end: z.string().optional().default('18:30'),
      })).min(1),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid weights payload');

    await withTransaction(async (client) => {
      for (const item of parsed.data.items) {
        const member = await client.query(
          'SELECT user_id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2',
          [req.ctx.tenantId, item.user_id],
        );
        if (!member.rows[0]) throw badRequest('Employee does not belong to this workspace');
        await client.query(
          `INSERT INTO lead_allocation_weights
             (tenant_id, user_id, weight, max_active_leads, is_available, skills, territories, team, working_hours_start, working_hours_end, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
           ON CONFLICT (tenant_id, user_id)
           DO UPDATE SET weight = EXCLUDED.weight,
                         max_active_leads = EXCLUDED.max_active_leads,
                         is_available = EXCLUDED.is_available,
                         skills = EXCLUDED.skills,
                         territories = EXCLUDED.territories,
                         team = EXCLUDED.team,
                         working_hours_start = EXCLUDED.working_hours_start,
                         working_hours_end = EXCLUDED.working_hours_end,
                         updated_at = now()`,
          [
            req.ctx.tenantId, item.user_id, item.weight, item.max_active_leads,
            item.is_available, item.skills, item.territories, item.team ?? null,
            item.working_hours_start, item.working_hours_end,
          ],
        );
      }
      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'lead_allocation_weights', action: 'update',
          summary: `Updated lead allocation weights & capacity for ${parsed.data.items.length} employee(s)`,
        },
        client,
      );
    });
    res.json({ data: { ok: true, updated: parsed.data.items.length } });
  }),
);

/* =========================== ALLOCATION RULES CRUD =========================== */
const ruleSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().max(1000).optional().nullable(),
  priority: z.coerce.number().int().min(1).max(999).default(50),
  is_active: z.boolean().default(true),
  allocation_method: z.enum(METHODS).default('round_robin'),
  match_sources: z.array(z.string().trim()).optional().default([]),
  match_products: z.array(z.string().trim()).optional().default([]),
  match_territories: z.array(z.string().trim()).optional().default([]),
  match_industries: z.array(z.string().trim()).optional().default([]),
  match_teams: z.array(z.string().trim()).optional().default([]),
  required_skills: z.array(z.string().trim()).optional().default([]),
  assignee_ids: z.array(z.string().uuid()).optional().default([]),
  working_hours_only: z.boolean().optional().default(false),
  respect_capacity: z.boolean().optional().default(true),
  create_followup_task: z.boolean().optional().default(true),
  followup_sla_hours: z.coerce.number().int().min(1).max(720).optional().default(24),
});

router.get(
  '/lead-allocation/rules',
  requirePermission('leads:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT r.*, u.full_name AS created_by_name
         FROM lead_allocation_rules r
         LEFT JOIN users u ON u.id = r.created_by
        WHERE r.tenant_id = $1
        ORDER BY r.priority ASC, r.created_at ASC`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/lead-allocation/rules',
  requirePermission('leads:rules'),
  asyncHandler(async (req, res) => {
    const parsed = ruleSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid rule payload');
    const d = parsed.data;
    const created = await one(
      `INSERT INTO lead_allocation_rules
         (tenant_id, name, description, priority, is_active, allocation_method,
          match_sources, match_products, match_territories, match_industries, match_teams,
          required_skills, assignee_ids, working_hours_only, respect_capacity,
          create_followup_task, followup_sla_hours, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING *`,
      [
        req.ctx.tenantId, d.name, d.description ?? null, d.priority, d.is_active, d.allocation_method,
        d.match_sources, d.match_products, d.match_territories, d.match_industries, d.match_teams,
        d.required_skills, d.assignee_ids, d.working_hours_only, d.respect_capacity,
        d.create_followup_task, d.followup_sla_hours, req.ctx.userId,
      ],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'lead_allocation_rules', entityId: created?.id, action: 'create',
      summary: `Created lead allocation rule "${d.name}" (${d.allocation_method})`,
    });
    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/lead-allocation/rules/:id',
  requirePermission('leads:rules'),
  asyncHandler(async (req, res) => {
    const parsed = ruleSchema.partial().safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid rule update');
    const d = parsed.data;
    const updated = await one(
      `UPDATE lead_allocation_rules
          SET name = COALESCE($3, name),
              description = COALESCE($4, description),
              priority = COALESCE($5, priority),
              is_active = COALESCE($6, is_active),
              allocation_method = COALESCE($7, allocation_method),
              match_sources = COALESCE($8, match_sources),
              match_products = COALESCE($9, match_products),
              match_territories = COALESCE($10, match_territories),
              match_industries = COALESCE($11, match_industries),
              assignee_ids = COALESCE($12, assignee_ids),
              respect_capacity = COALESCE($13, respect_capacity),
              create_followup_task = COALESCE($14, create_followup_task),
              followup_sla_hours = COALESCE($15, followup_sla_hours),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING *`,
      [
        req.ctx.tenantId, req.params.id, d.name ?? null, d.description ?? null,
        d.priority ?? null, d.is_active !== undefined ? d.is_active : null,
        d.allocation_method ?? null, d.match_sources ?? null, d.match_products ?? null,
        d.match_territories ?? null, d.match_industries ?? null, d.assignee_ids ?? null,
        d.respect_capacity !== undefined ? d.respect_capacity : null,
        d.create_followup_task !== undefined ? d.create_followup_task : null,
        d.followup_sla_hours ?? null,
      ],
    );
    if (!updated) throw notFound('Allocation rule not found');
    res.json({ data: updated });
  }),
);

router.delete(
  '/lead-allocation/rules/:id',
  requirePermission('leads:rules'),
  asyncHandler(async (req, res) => {
    const del = await one('DELETE FROM lead_allocation_rules WHERE tenant_id = $1 AND id = $2 RETURNING id, name', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!del) throw notFound('Allocation rule not found');
    res.json({ data: { ok: true, id: del.id } });
  }),
);

/* =========================== PREVIEW & BULK OPERATIONS (MOUNTED BEFORE /leads/:id) =========================== */
router.post(
  '/leads/allocation/preview',
  asyncHandler(async (req, res) => {
    const mode = req.body?.mode === 'transfer' ? 'transfer' : 'assign';
    const requiredPerm = mode === 'transfer' ? 'leads:bulk_transfer' : 'leads:bulk_assign';
    if (!can(req.ctx.permissions, requiredPerm) && !can(req.ctx.permissions, 'leads:transfer')) {
      throw forbidden(`Missing ${requiredPerm} permission`);
    }

    const schema = z.object({
      mode: z.enum(['assign', 'transfer']).default('assign'),
      method: z.enum(METHODS).default('equal'),
      leadIds: z.array(z.string().uuid()).optional(),
      filters: filterSchema.optional(),
      assigneeIds: z.array(z.string().uuid()).min(1, 'Select at least one target employee'),
      respectCapacity: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid preview request');
    const d = parsed.data;

    const [leads, assignees] = await Promise.all([
      resolveTargetLeads(req.ctx.tenantId, d.leadIds, d.filters),
      loadAssigneeCandidates(req.ctx.tenantId, d.assigneeIds),
    ]);

    const ineligibleEmployees = assignees.filter((a) => !a.isActive || !a.isAvailable);
    const plan = planLeadAllocations({
      leads,
      assignees,
      method: d.method,
      mode: d.mode,
      respectCapacity: d.respectCapacity,
    });

    const plannedCount = plan.items.filter((i) => i.status === 'planned').length;
    const skippedCount = plan.items.filter((i) => i.status === 'skipped').length;

    res.json({
      data: {
        mode: d.mode,
        method: d.method,
        totalMatched: leads.length,
        plannedCount,
        skippedCount,
        ineligibleEmployees: ineligibleEmployees.map((e) => ({
          userId: e.userId,
          fullName: e.fullName,
          reason: !e.isActive ? 'Employee is inactive' : 'Employee is marked unavailable',
        })),
        capacitySummary: plan.capacitySummary,
        items: plan.items,
      },
    });
  }),
);

async function executeBulkAllocationOrTransfer(req: any, operation: 'bulk_assign' | 'bulk_transfer') {
  const mode = operation === 'bulk_transfer' ? 'transfer' : 'assign';
  const schema = z.object({
    method: z.enum(METHODS).default('equal'),
    leadIds: z.array(z.string().uuid()).optional(),
    filters: filterSchema.optional(),
    assigneeIds: z.array(z.string().uuid()).min(1, 'Select at least one target employee'),
    respectCapacity: z.boolean().optional().default(true),
    reason: z.string().trim().max(500).optional(),
    notes: z.string().trim().max(1000).optional(),
    reassignOpenTasks: z.boolean().optional(),
    createFollowUpTask: z.boolean().optional().default(false),
    followUpDeadline: z.string().optional().nullable(),
    confirmCount: z.coerce.number().int().optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid bulk request');
  const d = parsed.data;
  if (operation === 'bulk_transfer' && (!d.reason || d.reason.length < 3)) {
    throw badRequest('A transfer reason is mandatory for bulk lead transfers');
  }

  const t = req.ctx.tenantId;
  // Idempotency check: return existing batch cleanly if already executed
  if (d.idempotencyKey) {
    const existingBatch = await one<any>(
      'SELECT * FROM lead_allocation_batches WHERE tenant_id = $1 AND idempotency_key = $2',
      [t, d.idempotencyKey],
    );
    if (existingBatch) {
      const items = await query(
        `SELECT bi.*, fu.full_name AS from_owner_name, tu.full_name AS to_owner_name
           FROM lead_allocation_batch_items bi
           LEFT JOIN users fu ON fu.id = bi.from_owner_id
           LEFT JOIN users tu ON tu.id = bi.to_owner_id
          WHERE bi.tenant_id = $1 AND bi.batch_id = $2 ORDER BY bi.created_at ASC`,
        [t, existingBatch.id],
      );
      return { batch: existingBatch, items, idempotentReplay: true };
    }
  }

  const [leads, assignees, policy] = await Promise.all([
    resolveTargetLeads(t, d.leadIds, d.filters),
    loadAssigneeCandidates(t, d.assigneeIds),
    getTenantPolicy(t),
  ]);

  if (leads.length === 0) throw badRequest('No matching leads found for this operation');
  if (!d.leadIds && d.confirmCount !== undefined && d.confirmCount !== leads.length) {
    throw conflict(`Matched lead count changed (expected ${d.confirmCount}, found ${leads.length}). Please preview again.`);
  }

  const eligibleEmployees = assignees.filter((a) => a.isActive && a.isAvailable);
  if (eligibleEmployees.length === 0) {
    throw badRequest('Cannot allocate or transfer to inactive or unavailable employees');
  }

  const plan = planLeadAllocations({
    leads,
    assignees,
    method: d.method,
    mode,
    respectCapacity: d.respectCapacity,
  });

  const shouldReassignTasks =
    operation === 'bulk_transfer'
      ? resolveReassignOpenTasks(policy.reassign_open_tasks_policy, d.reassignOpenTasks)
      : false;

  return withTransaction(async (client) => {
    const batchCode = await nextCode(t, 'allocation_batch', client);
    const batchRes = await client.query<any>(
      `INSERT INTO lead_allocation_batches
         (tenant_id, code, operation, method, idempotency_key, filter_snapshot, reason,
          reassign_open_tasks, total_count, status, created_by, created_by_name)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,'processing',$10,$11)
       RETURNING *`,
      [
        t, batchCode, operation, d.method, d.idempotencyKey ?? null,
        JSON.stringify(d.filters ?? { leadIdsCount: d.leadIds?.length ?? 0 }),
        d.reason ?? null, shouldReassignTasks, leads.length, req.ctx.userId, req.ctx.userName,
      ],
    );
    const batch = batchRes.rows[0];

    let successCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    const ownerAddedCounts = new Map<string, number>();
    const prevOwnerRemovedCounts = new Map<string, number>();
    const itemResults: any[] = [];

    for (const item of plan.items) {
      if (item.status === 'skipped' || !item.toOwnerId) {
        skippedCount++;
        const bi = await client.query(
          `INSERT INTO lead_allocation_batch_items
             (tenant_id, batch_id, lead_id, lead_code, lead_subject, from_owner_id, to_owner_id, status, reason)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'skipped',$8) RETURNING *`,
          [t, batch.id, item.leadId, item.leadCode, item.leadSubject, item.fromOwnerId, item.toOwnerId, item.reason ?? 'Skipped'],
        );
        itemResults.push({ ...bi.rows[0], from_owner_name: item.fromOwnerName, to_owner_name: item.toOwnerName });
        continue;
      }

      // Concurrency-safe row lock on the individual lead
      const lockRes = await client.query<any>(
        'SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [t, item.leadId],
      );
      const lockedLead = lockRes.rows[0];
      if (!lockedLead) {
        failedCount++;
        const bi = await client.query(
          `INSERT INTO lead_allocation_batch_items
             (tenant_id, batch_id, lead_id, lead_code, lead_subject, from_owner_id, to_owner_id, status, reason)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'failed','Lead no longer exists') RETURNING *`,
          [t, batch.id, item.leadId, item.leadCode, item.leadSubject, item.fromOwnerId, item.toOwnerId],
        );
        itemResults.push(bi.rows[0]);
        continue;
      }
      if (lockedLead.status === 'converted' || lockedLead.status === 'disqualified') {
        skippedCount++;
        const bi = await client.query(
          `INSERT INTO lead_allocation_batch_items
             (tenant_id, batch_id, lead_id, lead_code, lead_subject, from_owner_id, to_owner_id, status, reason)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'skipped',$8) RETURNING *`,
          [t, batch.id, lockedLead.id, lockedLead.code, lockedLead.subject, lockedLead.owner_id, item.toOwnerId, `Lead is ${lockedLead.status}`],
        );
        itemResults.push(bi.rows[0]);
        continue;
      }

      const prevOwnerId: string | null = lockedLead.owner_id ?? null;
      await client.query(
        `UPDATE leads
            SET owner_id = $3,
                status = CASE WHEN status = 'new' THEN 'assigned' ELSE status END,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [t, lockedLead.id, item.toOwnerId],
      );

      // Mark previous lead_assignments non-current (append-only preservation)
      await client.query(
        `UPDATE lead_assignments SET is_current = false WHERE tenant_id = $1 AND lead_id = $2 AND is_current = true`,
        [t, lockedLead.id],
      );
      await client.query(
        `INSERT INTO lead_assignments
           (tenant_id, lead_id, owner_id, previous_owner_id, assigned_by, assigned_by_name,
            assignment_type, batch_id, reason, notes, follow_up_deadline, is_current)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true)`,
        [
          t, lockedLead.id, item.toOwnerId, prevOwnerId, req.ctx.userId, req.ctx.userName,
          operation === 'bulk_transfer' ? 'transfer' : d.method, batch.id,
          d.reason ?? `${operation} (${d.method})`, d.notes ?? null,
          d.followUpDeadline ? new Date(d.followUpDeadline).toISOString() : null,
        ],
      );

      // Reassign ONLY open follow-up tasks if policy allows (NEVER touch completed tasks or historical activities!)
      let tasksReassigned = 0;
      if (shouldReassignTasks) {
        const taskUp = await client.query(
          `UPDATE tasks
              SET owner_id = $3, updated_at = now()
            WHERE tenant_id = $1 AND lead_id = $2
              AND status IN ('open','in_progress','waiting')
              AND is_template = false
            RETURNING id`,
          [t, lockedLead.id, item.toOwnerId],
        );
        tasksReassigned = taskUp.rowCount ?? taskUp.rows.length;
      }

      let transferId: string | null = null;
      if (operation === 'bulk_transfer') {
        const trfCode = await nextCode(t, 'transfer', client);
        const trfRes = await client.query<any>(
          `INSERT INTO lead_transfer_requests
             (tenant_id, code, lead_id, from_owner_id, to_owner_id, requested_by, requested_by_name,
              reason, notes, reassign_open_tasks, tasks_reassigned, status, approved_by, approved_at, executed_at, batch_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'executed',$6,now(),now(),$12)
           RETURNING id`,
          [
            t, trfCode, lockedLead.id, prevOwnerId, item.toOwnerId,
            req.ctx.userId, req.ctx.userName, d.reason ?? 'Bulk transfer',
            d.notes ?? null, shouldReassignTasks, tasksReassigned, batch.id,
          ],
        );
        transferId = trfRes.rows[0].id;
      }

      // Append-only ownership history
      await client.query(
        `INSERT INTO lead_ownership_history
           (tenant_id, lead_id, from_owner_id, from_owner_name, to_owner_id, to_owner_name,
            action, method, reason, notes, actor_id, actor_name, batch_id, transfer_id, tasks_reassigned)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          t, lockedLead.id, prevOwnerId, item.fromOwnerName, item.toOwnerId, item.toOwnerName,
          operation, d.method, d.reason ?? `${operation} via ${d.method}`, d.notes ?? null,
          req.ctx.userId, req.ctx.userName, batch.id, transferId, tasksReassigned,
        ],
      );

      // Optional follow-up task creation
      if (d.createFollowUpTask) {
        const taskCode = await nextCode(t, 'task', client);
        await client.query(
          `INSERT INTO tasks
             (tenant_id, code, title, description, category, task_type, priority, status,
              start_date, due_date, created_by, owner_id, lead_id, source_origin)
           VALUES ($1,$2,$3,$4,'sales','lead_followup','high','open',now(),$5,$6,$7,$8,'system')`,
          [
            t, taskCode, `Follow up with lead ${lockedLead.code}: ${lockedLead.subject}`,
            d.notes ?? `Assigned via batch ${batchCode}`,
            d.followUpDeadline ? new Date(d.followUpDeadline).toISOString() : new Date(Date.now() + 86400_000).toISOString(),
            req.ctx.userId, item.toOwnerId, lockedLead.id,
          ],
        );
      }

      await client.query(
        `INSERT INTO lead_allocation_logs (tenant_id, lead_id, batch_id, event_type, outcome, actor_id, details)
         VALUES ($1,$2,$3,$4,'ok',$5,$6::jsonb)`,
        [t, lockedLead.id, batch.id, operation, req.ctx.userId, JSON.stringify({ method: d.method, to_owner_id: item.toOwnerId, tasks_reassigned: tasksReassigned })],
      );

      const bi = await client.query(
        `INSERT INTO lead_allocation_batch_items
           (tenant_id, batch_id, lead_id, lead_code, lead_subject, from_owner_id, to_owner_id, status, tasks_reassigned)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'success',$8) RETURNING *`,
        [t, batch.id, lockedLead.id, lockedLead.code, lockedLead.subject, prevOwnerId, item.toOwnerId, tasksReassigned],
      );
      itemResults.push({ ...bi.rows[0], from_owner_name: item.fromOwnerName, to_owner_name: item.toOwnerName });

      successCount++;
      ownerAddedCounts.set(item.toOwnerId, (ownerAddedCounts.get(item.toOwnerId) ?? 0) + 1);
      if (prevOwnerId && prevOwnerId !== item.toOwnerId) {
        prevOwnerRemovedCounts.set(prevOwnerId, (prevOwnerRemovedCounts.get(prevOwnerId) ?? 0) + 1);
      }
    }

    const finalStatus =
      successCount === 0 && failedCount > 0 ? 'failed' : failedCount > 0 || skippedCount > 0 ? 'partial' : 'completed';

    const doneBatchRes = await client.query<any>(
      `UPDATE lead_allocation_batches
          SET success_count = $3, failed_count = $4, skipped_count = $5,
              status = $6, completed_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING *`,
      [t, batch.id, successCount, failedCount, skippedCount, finalStatus],
    );

    await recordAudit(
      {
        tenantId: t, userId: req.ctx.userId, userName: req.ctx.userName,
        entity: 'leads', entityId: batch.id, action: operation,
        summary: `${operation === 'bulk_transfer' ? 'Bulk transferred' : 'Bulk assigned'} ${successCount}/${leads.length} leads (${d.method}, batch ${batchCode})`,
        changes: { batchCode, method: d.method, successCount, failedCount, skippedCount },
      },
      client,
    );

    // Consolidated notifications (no notification spam per lead!)
    for (const [uid, cnt] of ownerAddedCounts.entries()) {
      await notify(
        t, uid,
        operation === 'bulk_transfer' ? `${cnt} lead(s) transferred to you` : `${cnt} lead(s) allocated to you`,
        `Batch ${batchCode} (${d.method})${d.reason ? ` — ${d.reason}` : ''}`,
        '/leads', 'info', client,
      );
    }
    for (const [uid, cnt] of prevOwnerRemovedCounts.entries()) {
      await notify(
        t, uid,
        `${cnt} lead(s) transferred out of your queue`,
        `Batch ${batchCode}${d.reason ? ` — ${d.reason}` : ''}`,
        '/leads/transfer', 'warning', client,
      );
    }

    return { batch: doneBatchRes.rows[0], items: itemResults, idempotentReplay: false };
  });
}

router.post(
  '/leads/bulk-assign',
  requirePermission('leads:bulk_assign'),
  asyncHandler(async (req, res) => {
    const result = await executeBulkAllocationOrTransfer(req, 'bulk_assign');
    emitIntelligenceEvent({ tenantId: req.ctx.tenantId, event: 'leads_bulk_assigned', entityType: 'lead', actorId: req.ctx.userId });
    res.status(result.idempotentReplay ? 200 : 201).json({ data: result });
  }),
);

router.post(
  '/leads/bulk-transfer',
  requirePermission('leads:bulk_transfer'),
  asyncHandler(async (req, res) => {
    const result = await executeBulkAllocationOrTransfer(req, 'bulk_transfer');
    emitIntelligenceEvent({ tenantId: req.ctx.tenantId, event: 'leads_bulk_transferred', entityType: 'lead', actorId: req.ctx.userId });
    res.status(result.idempotentReplay ? 200 : 201).json({ data: result });
  }),
);

/* =========================== AUTO-ALLOCATE BY RULES =========================== */
router.post(
  '/leads/auto-allocate',
  requirePermission('leads:assign'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const requestedIds: string[] | undefined = Array.isArray(req.body?.leadIds) ? req.body.leadIds : undefined;

    const [rules, assignees, targetLeads] = await Promise.all([
      query<AllocationRuleRow>(
        'SELECT * FROM lead_allocation_rules WHERE tenant_id = $1 AND is_active = true ORDER BY priority ASC, created_at ASC',
        [t],
      ),
      loadAssigneeCandidates(t),
      resolveTargetLeads(t, requestedIds, requestedIds ? undefined : { unassigned_only: true }),
    ]);

    if (!rules.length) throw badRequest('No active lead allocation rules are configured');
    if (!targetLeads.length) {
      return res.json({ data: { allocated: 0, skipped: 0, message: 'No unallocated leads to process', items: [] } });
    }

    const result = await withTransaction(async (client) => {
      const batchCode = await nextCode(t, 'allocation_batch', client);
      const batchRes = await client.query<any>(
        `INSERT INTO lead_allocation_batches
           (tenant_id, code, operation, method, reason, total_count, status, created_by, created_by_name)
         VALUES ($1,$2,'auto_allocate','rule','Automated rule-based allocation',$3,'processing',$4,$5)
         RETURNING *`,
        [t, batchCode, targetLeads.length, req.ctx.userId, req.ctx.userName],
      );
      const batch = batchRes.rows[0];

      // Maintain live load counts during this sweep
      const liveAssignees = assignees.map((a) => ({ ...a }));
      const ruleCursors = new Map<string, number>(rules.map((r) => [r.id, Number(r.rr_cursor) || 0]));

      let allocated = 0;
      let skipped = 0;
      const itemLogs: any[] = [];

      for (const lead of targetLeads) {
        const matchedRule = rules.find((r) => ruleMatchesLead(r, lead));
        if (!matchedRule) {
          skipped++;
          await client.query(
            `INSERT INTO lead_allocation_batch_items
               (tenant_id, batch_id, lead_id, lead_code, lead_subject, status, reason)
             VALUES ($1,$2,$3,$4,$5,'skipped','No matching active allocation rule')`,
            [t, batch.id, lead.id, lead.code, lead.subject],
          );
          continue;
        }

        let rulePool = liveAssignees.filter((a) => a.isActive && a.isAvailable);
        if (matchedRule.assignee_ids?.length) {
          rulePool = rulePool.filter((a) => matchedRule.assignee_ids.includes(a.userId));
        }
        if (matchedRule.required_skills?.length) {
          const reqSkills = matchedRule.required_skills.map((s) => s.toLowerCase());
          const skilled = rulePool.filter((a) => (a.skills ?? []).some((sk) => reqSkills.includes(sk.toLowerCase())));
          if (skilled.length) rulePool = skilled;
        }

        const plan = planLeadAllocations({
          leads: [lead],
          assignees: rulePool,
          method: matchedRule.allocation_method,
          mode: 'assign',
          respectCapacity: matchedRule.respect_capacity,
          startCursor: ruleCursors.get(matchedRule.id) ?? 0,
        });
        ruleCursors.set(matchedRule.id, plan.nextCursor);

        const chosen = plan.items[0];
        if (!chosen || chosen.status !== 'planned' || !chosen.toOwnerId) {
          skipped++;
          await client.query(
            `INSERT INTO lead_allocation_batch_items
               (tenant_id, batch_id, lead_id, lead_code, lead_subject, status, reason)
             VALUES ($1,$2,$3,$4,$5,'skipped',$6)`,
            [t, batch.id, lead.id, lead.code, lead.subject, chosen?.reason ?? 'No available capacity in rule pool'],
          );
          continue;
        }

        const lockRes = await client.query<any>('SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [t, lead.id]);
        const locked = lockRes.rows[0];
        if (!locked || locked.status === 'converted' || locked.status === 'disqualified') {
          skipped++;
          continue;
        }

        await client.query(
          `UPDATE leads SET owner_id = $3, status = CASE WHEN status = 'new' THEN 'assigned' ELSE status END, updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          [t, locked.id, chosen.toOwnerId],
        );
        await client.query(
          `UPDATE lead_assignments SET is_current = false WHERE tenant_id = $1 AND lead_id = $2 AND is_current = true`,
          [t, locked.id],
        );
        const deadline = new Date(Date.now() + (matchedRule.followup_sla_hours || 24) * 3600_000).toISOString();
        await client.query(
          `INSERT INTO lead_assignments
             (tenant_id, lead_id, owner_id, previous_owner_id, assigned_by, assigned_by_name,
              assignment_type, rule_id, batch_id, reason, follow_up_deadline, is_current)
           VALUES ($1,$2,$3,$4,$5,$6,'auto_rule',$7,$8,$9,$10,true)`,
          [t, locked.id, chosen.toOwnerId, locked.owner_id, req.ctx.userId, req.ctx.userName, matchedRule.id, batch.id, `Matched rule: ${matchedRule.name}`, deadline],
        );
        await client.query(
          `INSERT INTO lead_ownership_history
             (tenant_id, lead_id, from_owner_id, from_owner_name, to_owner_id, to_owner_name,
              action, method, reason, actor_id, actor_name, batch_id)
           VALUES ($1,$2,$3,$4,$5,$6,'auto_allocate',$7,$8,$9,$10,$11)`,
          [t, locked.id, locked.owner_id, lead.ownerName ?? null, chosen.toOwnerId, chosen.toOwnerName, matchedRule.allocation_method, `Rule: ${matchedRule.name}`, req.ctx.userId, req.ctx.userName, batch.id],
        );

        if (matchedRule.create_followup_task) {
          const taskCode = await nextCode(t, 'task', client);
          await client.query(
            `INSERT INTO tasks
               (tenant_id, code, title, description, category, task_type, priority, status, start_date, due_date, created_by, owner_id, lead_id, source_origin)
             VALUES ($1,$2,$3,$4,'sales','lead_followup','high','open',now(),$5,$6,$7,$8,'system')`,
            [t, taskCode, `First contact follow-up: ${locked.code} — ${locked.subject}`, `Auto-generated by rule "${matchedRule.name}"`, deadline, req.ctx.userId, chosen.toOwnerId, locked.id],
          );
        }

        await client.query(
          `INSERT INTO lead_allocation_batch_items
             (tenant_id, batch_id, lead_id, lead_code, lead_subject, from_owner_id, to_owner_id, status, reason)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'success',$8)`,
          [t, batch.id, locked.id, locked.code, locked.subject, locked.owner_id, chosen.toOwnerId, `Rule: ${matchedRule.name}`],
        );

        // Increment live load for next lead in same sweep
        const foundEmp = liveAssignees.find((a) => a.userId === chosen.toOwnerId);
        if (foundEmp) foundEmp.currentActiveLeads += 1;

        allocated++;
        itemLogs.push({ leadCode: locked.code, toOwnerName: chosen.toOwnerName, rule: matchedRule.name });
      }

      for (const [ruleId, cursorVal] of ruleCursors.entries()) {
        await client.query('UPDATE lead_allocation_rules SET rr_cursor = $3 WHERE tenant_id = $1 AND id = $2', [t, ruleId, cursorVal]);
      }

      await client.query(
        `UPDATE lead_allocation_batches SET success_count = $3, skipped_count = $4, status = 'completed', completed_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [t, batch.id, allocated, skipped],
      );
      await recordAudit(
        {
          tenantId: t, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'leads', entityId: batch.id, action: 'auto_allocate',
          summary: `Auto-allocated ${allocated} lead(s) using active allocation rules (batch ${batchCode})`,
        },
        client,
      );
      return { batchId: batch.id, batchCode, allocated, skipped, items: itemLogs };
    });

    if (result.allocated > 0) {
      emitIntelligenceEvent({ tenantId: req.ctx.tenantId, event: 'leads_auto_allocated', entityType: 'lead', actorId: req.ctx.userId });
    }
    res.json({ data: result });
  }),
);

/* =========================== BATCHES & CSV EXPORT =========================== */
router.get(
  '/leads/allocation-batches',
  requirePermission('leads:read'),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset } = paginate(req.query as Record<string, unknown>);
    const rows = await query(
      `SELECT * FROM lead_allocation_batches WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [req.ctx.tenantId, pageSize, offset],
    );
    const total = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM lead_allocation_batches WHERE tenant_id = $1', [req.ctx.tenantId]);
    res.json({ data: rows, meta: { total: total?.c ?? 0, page, pageSize } });
  }),
);

router.get(
  '/leads/allocation-batches/:batchId',
  requirePermission('leads:read'),
  asyncHandler(async (req, res) => {
    const batch = await one('SELECT * FROM lead_allocation_batches WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.batchId,
    ]);
    if (!batch) throw notFound('Allocation batch not found');
    const items = await query(
      `SELECT bi.*, fu.full_name AS from_owner_name, tu.full_name AS to_owner_name
         FROM lead_allocation_batch_items bi
         LEFT JOIN users fu ON fu.id = bi.from_owner_id
         LEFT JOIN users tu ON tu.id = bi.to_owner_id
        WHERE bi.tenant_id = $1 AND bi.batch_id = $2
        ORDER BY bi.created_at ASC`,
      [req.ctx.tenantId, req.params.batchId],
    );
    res.json({ data: { batch, items } });
  }),
);

router.get(
  '/leads/allocation-batches/:batchId/export.csv',
  requirePermission('leads:read'),
  asyncHandler(async (req, res) => {
    const batch = await one<any>('SELECT * FROM lead_allocation_batches WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.batchId,
    ]);
    if (!batch) throw notFound('Allocation batch not found');
    const items = await query<any>(
      `SELECT bi.lead_code, bi.lead_subject, fu.full_name AS from_owner, tu.full_name AS to_owner,
              bi.status, bi.reason, bi.tasks_reassigned, bi.created_at
         FROM lead_allocation_batch_items bi
         LEFT JOIN users fu ON fu.id = bi.from_owner_id
         LEFT JOIN users tu ON tu.id = bi.to_owner_id
        WHERE bi.tenant_id = $1 AND bi.batch_id = $2
        ORDER BY bi.created_at ASC`,
      [req.ctx.tenantId, req.params.batchId],
    );
    const csvCell = (v: unknown) => {
      const s = String(v ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = ['Lead Code', 'Lead Subject', 'Previous Owner', 'New Owner', 'Status', 'Reason', 'Tasks Reassigned', 'Timestamp'];
    const lines = [
      header.join(','),
      ...items.map((r) =>
        [r.lead_code, r.lead_subject, r.from_owner ?? 'Unassigned', r.to_owner ?? '-', r.status, r.reason ?? '', r.tasks_reassigned, r.created_at]
          .map(csvCell)
          .join(','),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${batch.code}-results.csv"`);
    res.send(lines.join('\r\n'));
  }),
);

/* =========================== TRANSFERS LIST, APPROVAL & ROLLBACK =========================== */
router.get(
  '/leads/transfers',
  requirePermission('leads:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT tr.*, l.code AS lead_code, l.subject AS lead_subject, l.company_name,
              fu.full_name AS from_owner_name, tu.full_name AS to_owner_name,
              ap.full_name AS approved_by_name
         FROM lead_transfer_requests tr
         JOIN leads l ON l.id = tr.lead_id
         LEFT JOIN users fu ON fu.id = tr.from_owner_id
         LEFT JOIN users tu ON tu.id = tr.to_owner_id
         LEFT JOIN users ap ON ap.id = tr.approved_by
        WHERE tr.tenant_id = $1
        ORDER BY tr.created_at DESC
        LIMIT 150`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/leads/transfers/:id/decide',
  requirePermission('leads:transfer'),
  asyncHandler(async (req, res) => {
    const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
    const note = String(req.body?.note ?? '').trim();
    const t = req.ctx.tenantId;

    const updated = await withTransaction(async (client) => {
      const trRes = await client.query<any>(
        'SELECT * FROM lead_transfer_requests WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [t, req.params.id],
      );
      const tr = trRes.rows[0];
      if (!tr) throw notFound('Transfer request not found');
      if (tr.status !== 'pending') throw conflict(`Transfer request is already ${tr.status}`);

      if (decision === 'reject') {
        const rej = await client.query(
          `UPDATE lead_transfer_requests SET status = 'rejected', approved_by = $3, approved_at = now(), notes = COALESCE($4, notes)
            WHERE tenant_id = $1 AND id = $2 RETURNING *`,
          [t, tr.id, req.ctx.userId, note || null],
        );
        await recordAudit(
          {
            tenantId: t, userId: req.ctx.userId, userName: req.ctx.userName,
            entity: 'leads', entityId: tr.lead_id, action: 'transfer_reject',
            summary: `Rejected transfer request ${tr.code}`,
          },
          client,
        );
        return rej.rows[0];
      }

      // Approve and execute transfer atomically
      const leadRes = await client.query<any>('SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [t, tr.lead_id]);
      const lead = leadRes.rows[0];
      if (!lead) throw notFound('Lead no longer exists');
      if (lead.status === 'converted' || lead.status === 'disqualified') {
        throw conflict(`Cannot transfer a ${lead.status} lead`);
      }

      const [fromUser, toUser] = await Promise.all([
        lead.owner_id ? client.query<any>('SELECT id, full_name FROM users WHERE id = $1', [lead.owner_id]) : Promise.resolve({ rows: [] }),
        client.query<any>(
          `SELECT u.id, u.full_name FROM tenant_users tu JOIN users u ON u.id = tu.user_id
            WHERE tu.tenant_id = $1 AND u.id = $2 AND tu.status = 'active' AND u.status = 'active'`,
          [t, tr.to_owner_id],
        ),
      ]);
      if (!toUser.rows[0]) throw badRequest('Target employee is inactive or unavailable');

      await client.query('UPDATE leads SET owner_id = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2', [t, lead.id, tr.to_owner_id]);
      await client.query('UPDATE lead_assignments SET is_current = false WHERE tenant_id = $1 AND lead_id = $2 AND is_current = true', [t, lead.id]);
      await client.query(
        `INSERT INTO lead_assignments (tenant_id, lead_id, owner_id, previous_owner_id, assigned_by, assigned_by_name, assignment_type, reason, is_current)
         VALUES ($1,$2,$3,$4,$5,$6,'transfer',$7,true)`,
        [t, lead.id, tr.to_owner_id, lead.owner_id, req.ctx.userId, req.ctx.userName, tr.reason],
      );

      let tasksReassigned = 0;
      if (tr.reassign_open_tasks) {
        const tk = await client.query(
          `UPDATE tasks SET owner_id = $3, updated_at = now()
            WHERE tenant_id = $1 AND lead_id = $2 AND status IN ('open','in_progress','waiting') AND is_template = false RETURNING id`,
          [t, lead.id, tr.to_owner_id],
        );
        tasksReassigned = tk.rowCount ?? tk.rows.length;
      }

      const done = await client.query(
        `UPDATE lead_transfer_requests
            SET status = 'executed', approved_by = $3, approved_at = now(), executed_at = now(), tasks_reassigned = $4
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [t, tr.id, req.ctx.userId, tasksReassigned],
      );
      await client.query(
        `INSERT INTO lead_ownership_history
           (tenant_id, lead_id, from_owner_id, from_owner_name, to_owner_id, to_owner_name,
            action, method, reason, actor_id, actor_name, transfer_id, tasks_reassigned)
         VALUES ($1,$2,$3,$4,$5,$6,'transfer','approved',$7,$8,$9,$10,$11)`,
        [t, lead.id, lead.owner_id, fromUser.rows[0]?.full_name ?? null, tr.to_owner_id, toUser.rows[0].full_name, tr.reason, req.ctx.userId, req.ctx.userName, tr.id, tasksReassigned],
      );
      return done.rows[0];
    });

    res.json({ data: updated });
  }),
);

/**
 * Mandatory Rule 10: Rollback creates a NEW authorized ownership transaction, NEVER deletes history!
 */
router.post(
  '/leads/transfers/:id/rollback',
  requirePermission('leads:transfer'),
  asyncHandler(async (req, res) => {
    const reason = String(req.body?.reason ?? 'Authorized ownership rollback').trim();
    const t = req.ctx.tenantId;

    const result = await withTransaction(async (client) => {
      const origRes = await client.query<any>(
        'SELECT * FROM lead_transfer_requests WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [t, req.params.id],
      );
      const orig = origRes.rows[0];
      if (!orig) throw notFound('Transfer record not found');
      if (orig.status !== 'executed') throw conflict('Only executed transfers can be rolled back');
      if (!orig.from_owner_id) throw badRequest('Cannot roll back a transfer that had no previous owner');

      const restoreUserRes = await client.query<any>(
        `SELECT u.id, u.full_name FROM tenant_users tu JOIN users u ON u.id = tu.user_id
          WHERE tu.tenant_id = $1 AND u.id = $2 AND tu.status = 'active' AND u.status = 'active'`,
        [t, orig.from_owner_id],
      );
      if (!restoreUserRes.rows[0]) {
        throw badRequest('Previous owner is no longer active; perform a standard transfer instead');
      }

      const leadRes = await client.query<any>('SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [t, orig.lead_id]);
      const lead = leadRes.rows[0];
      if (!lead) throw notFound('Lead not found');
      if (lead.status === 'converted' || lead.status === 'disqualified') {
        throw conflict(`Cannot roll back ownership on a ${lead.status} lead`);
      }

      const currentOwnerRes = lead.owner_id
        ? await client.query<any>('SELECT id, full_name FROM users WHERE id = $1', [lead.owner_id])
        : { rows: [] };

      await client.query('UPDATE leads SET owner_id = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2', [
        t, lead.id, orig.from_owner_id,
      ]);
      await client.query('UPDATE lead_assignments SET is_current = false WHERE tenant_id = $1 AND lead_id = $2 AND is_current = true', [
        t, lead.id,
      ]);

      const rbCode = await nextCode(t, 'transfer', client);
      const rbRes = await client.query<any>(
        `INSERT INTO lead_transfer_requests
           (tenant_id, code, lead_id, from_owner_id, to_owner_id, requested_by, requested_by_name,
            reason, reassign_open_tasks, status, approved_by, approved_at, executed_at, rollback_of_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'executed',$6,now(),now(),$10)
         RETURNING *`,
        [t, rbCode, lead.id, lead.owner_id, orig.from_owner_id, req.ctx.userId, req.ctx.userName, `Rollback of ${orig.code}: ${reason}`, orig.reassign_open_tasks, orig.id],
      );

      let tasksReassigned = 0;
      if (orig.reassign_open_tasks) {
        const tk = await client.query(
          `UPDATE tasks SET owner_id = $3, updated_at = now()
            WHERE tenant_id = $1 AND lead_id = $2 AND status IN ('open','in_progress','waiting') AND is_template = false RETURNING id`,
          [t, lead.id, orig.from_owner_id],
        );
        tasksReassigned = tk.rowCount ?? tk.rows.length;
        await client.query('UPDATE lead_transfer_requests SET tasks_reassigned = $3 WHERE tenant_id = $1 AND id = $2', [t, rbRes.rows[0].id, tasksReassigned]);
      }

      // Mark original transfer as rolled_back (preserving row!) and append NEW history record
      await client.query(`UPDATE lead_transfer_requests SET status = 'rolled_back' WHERE tenant_id = $1 AND id = $2`, [t, orig.id]);
      await client.query(
        `INSERT INTO lead_assignments (tenant_id, lead_id, owner_id, previous_owner_id, assigned_by, assigned_by_name, assignment_type, reason, is_current)
         VALUES ($1,$2,$3,$4,$5,$6,'rollback',$7,true)`,
        [t, lead.id, orig.from_owner_id, lead.owner_id, req.ctx.userId, req.ctx.userName, `Rollback of ${orig.code}: ${reason}`],
      );
      await client.query(
        `INSERT INTO lead_ownership_history
           (tenant_id, lead_id, from_owner_id, from_owner_name, to_owner_id, to_owner_name,
            action, method, reason, actor_id, actor_name, transfer_id, tasks_reassigned)
         VALUES ($1,$2,$3,$4,$5,$6,'rollback','rollback',$7,$8,$9,$10,$11)`,
        [
          t, lead.id, lead.owner_id, currentOwnerRes.rows[0]?.full_name ?? null,
          orig.from_owner_id, restoreUserRes.rows[0].full_name,
          `Rollback of ${orig.code}: ${reason}`, req.ctx.userId, req.ctx.userName, rbRes.rows[0].id, tasksReassigned,
        ],
      );

      await recordAudit(
        {
          tenantId: t, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'leads', entityId: lead.id, action: 'transfer_rollback',
          summary: `Rolled back ${orig.code} via new transaction ${rbCode} (restored ${restoreUserRes.rows[0].full_name})`,
        },
        client,
      );
      return rbRes.rows[0];
    });

    res.status(201).json({ data: result });
  }),
);

/* =========================== SINGLE LEAD ASSIGN, TRANSFER & HISTORY =========================== */
router.post(
  '/leads/:id/assign',
  requirePermission('leads:assign'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      ownerId: z.string().uuid('Valid ownerId is required'),
      reason: z.string().trim().max(400).optional(),
      notes: z.string().trim().max(1000).optional(),
      followUpDeadline: z.string().optional().nullable(),
      createFollowUpTask: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'ownerId is required');
    const d = parsed.data;
    const t = req.ctx.tenantId;

    const candidates = await loadAssigneeCandidates(t, [d.ownerId]);
    const target = candidates[0];
    if (!target || !target.isActive) {
      throw badRequest('Cannot assign lead to an inactive or non-workspace employee');
    }
    if (!target.isAvailable) {
      throw badRequest(`${target.fullName} is currently marked unavailable for lead allocation`);
    }

    const result = await withTransaction(async (client) => {
      const leadRes = await client.query<any>('SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [t, req.params.id]);
      const lead = leadRes.rows[0];
      if (!lead) throw notFound('Lead not found');
      if (lead.status === 'converted' || lead.status === 'disqualified') {
        throw conflict(`Cannot assign a ${lead.status} lead`);
      }

      const prevOwnerRes = lead.owner_id
        ? await client.query<any>('SELECT id, full_name FROM users WHERE id = $1', [lead.owner_id])
        : { rows: [] };

      await client.query(
        `UPDATE leads
            SET owner_id = $3,
                status = CASE WHEN status = 'new' THEN 'assigned' ELSE status END,
                next_follow_up = COALESCE($4::date, next_follow_up),
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [t, lead.id, target.userId, d.followUpDeadline ? d.followUpDeadline.slice(0, 10) : null],
      );

      await client.query('UPDATE lead_assignments SET is_current = false WHERE tenant_id = $1 AND lead_id = $2 AND is_current = true', [t, lead.id]);
      const assignRes = await client.query<any>(
        `INSERT INTO lead_assignments
           (tenant_id, lead_id, owner_id, previous_owner_id, assigned_by, assigned_by_name,
            assignment_type, reason, notes, follow_up_deadline, is_current)
         VALUES ($1,$2,$3,$4,$5,$6,'manual',$7,$8,$9,true)
         RETURNING *`,
        [
          t, lead.id, target.userId, lead.owner_id, req.ctx.userId, req.ctx.userName,
          d.reason ?? 'Single lead allocation', d.notes ?? null,
          d.followUpDeadline ? new Date(d.followUpDeadline).toISOString() : null,
        ],
      );

      await client.query(
        `INSERT INTO lead_ownership_history
           (tenant_id, lead_id, from_owner_id, from_owner_name, to_owner_id, to_owner_name,
            action, method, reason, notes, actor_id, actor_name)
         VALUES ($1,$2,$3,$4,$5,$6,'assign','manual',$7,$8,$9,$10)`,
        [
          t, lead.id, lead.owner_id, prevOwnerRes.rows[0]?.full_name ?? null,
          target.userId, target.fullName, d.reason ?? 'Single lead allocation', d.notes ?? null,
          req.ctx.userId, req.ctx.userName,
        ],
      );

      let createdTask: any = null;
      if (d.createFollowUpTask) {
        const taskCode = await nextCode(t, 'task', client);
        const tkRes = await client.query(
          `INSERT INTO tasks
             (tenant_id, code, title, description, category, task_type, priority, status, start_date, due_date, created_by, owner_id, lead_id)
           VALUES ($1,$2,$3,$4,'sales','lead_followup','high','open',now(),$5,$6,$7,$8) RETURNING *`,
          [
            t, taskCode, `Follow up on assigned lead ${lead.code}: ${lead.subject}`,
            d.notes ?? d.reason ?? 'Follow up with newly assigned lead',
            d.followUpDeadline ? new Date(d.followUpDeadline).toISOString() : new Date(Date.now() + 86400_000).toISOString(),
            req.ctx.userId, target.userId, lead.id,
          ],
        );
        createdTask = tkRes.rows[0];
      }

      await client.query(
        `INSERT INTO lead_allocation_logs (tenant_id, lead_id, event_type, outcome, actor_id, details)
         VALUES ($1,$2,'single_assign','ok',$3,$4::jsonb)`,
        [t, lead.id, req.ctx.userId, JSON.stringify({ to_owner_id: target.userId, reason: d.reason ?? null })],
      );

      await recordAudit(
        {
          tenantId: t, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'leads', entityId: lead.id, action: 'assign',
          summary: `Assigned lead ${lead.code} to ${target.fullName}${d.reason ? ` (${d.reason})` : ''}`,
          changes: { from_owner_id: lead.owner_id, to_owner_id: target.userId },
        },
        client,
      );
      await notify(
        t, target.userId, `Lead assigned: ${lead.code}`,
        `${lead.subject} (${lead.company_name ?? lead.contact_name})`,
        '/leads', 'info', client,
      );
      return { ok: true, assignment: assignRes.rows[0], followUpTask: createdTask };
    });

    res.json({ data: result });
  }),
);

router.post(
  '/leads/:id/transfer',
  requirePermission('leads:transfer'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      toOwnerId: z.string().uuid('Valid target employee is required'),
      reason: z.string().trim().min(3, 'A transfer reason is mandatory').max(500),
      notes: z.string().trim().max(1000).optional(),
      reassignOpenTasks: z.boolean().optional(),
      createFollowUpTask: z.boolean().optional().default(false),
      followUpDeadline: z.string().optional().nullable(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid transfer payload');
    const d = parsed.data;
    const t = req.ctx.tenantId;

    const [candidates, policy] = await Promise.all([
      loadAssigneeCandidates(t, [d.toOwnerId]),
      getTenantPolicy(t),
    ]);
    const target = candidates[0];
    if (!target || !target.isActive) {
      throw badRequest('Cannot transfer lead to an inactive employee');
    }
    if (!target.isAvailable) {
      throw badRequest(`${target.fullName} is currently marked unavailable`);
    }

    const shouldReassignTasks = resolveReassignOpenTasks(policy.reassign_open_tasks_policy, d.reassignOpenTasks);
    const needsApproval = policy.require_transfer_approval && !can(req.ctx.permissions, 'leads:rules');

    const result = await withTransaction(async (client) => {
      const leadRes = await client.query<any>('SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [t, req.params.id]);
      const lead = leadRes.rows[0];
      if (!lead) throw notFound('Lead not found');
      if (lead.status === 'converted' || lead.status === 'disqualified') {
        throw conflict(`Cannot transfer a ${lead.status} lead`);
      }
      if (lead.owner_id === target.userId) {
        throw conflict('Lead is already owned by this employee');
      }

      const prevOwnerRes = lead.owner_id
        ? await client.query<any>('SELECT id, full_name FROM users WHERE id = $1', [lead.owner_id])
        : { rows: [] };
      const trfCode = await nextCode(t, 'transfer', client);

      if (needsApproval) {
        const pendingRes = await client.query<any>(
          `INSERT INTO lead_transfer_requests
             (tenant_id, code, lead_id, from_owner_id, to_owner_id, requested_by, requested_by_name,
              reason, notes, reassign_open_tasks, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending')
           RETURNING *`,
          [t, trfCode, lead.id, lead.owner_id, target.userId, req.ctx.userId, req.ctx.userName, d.reason, d.notes ?? null, shouldReassignTasks],
        );
        await recordAudit(
          {
            tenantId: t, userId: req.ctx.userId, userName: req.ctx.userName,
            entity: 'leads', entityId: lead.id, action: 'transfer_request',
            summary: `Requested transfer ${trfCode} of lead ${lead.code} to ${target.fullName}`,
          },
          client,
        );
        return { status: 'pending', transfer: pendingRes.rows[0] };
      }

      // Immediate authorized transfer
      await client.query(
        `UPDATE leads
            SET owner_id = $3,
                status = CASE WHEN status = 'new' THEN 'assigned' ELSE status END,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [t, lead.id, target.userId],
      );
      await client.query('UPDATE lead_assignments SET is_current = false WHERE tenant_id = $1 AND lead_id = $2 AND is_current = true', [t, lead.id]);
      await client.query(
        `INSERT INTO lead_assignments
           (tenant_id, lead_id, owner_id, previous_owner_id, assigned_by, assigned_by_name,
            assignment_type, reason, notes, is_current)
         VALUES ($1,$2,$3,$4,$5,$6,'transfer',$7,$8,true)`,
        [t, lead.id, target.userId, lead.owner_id, req.ctx.userId, req.ctx.userName, d.reason, d.notes ?? null],
      );

      // Rule 2, 3, 4: NEVER touch historical activities or completed tasks; only reassign open follow-up tasks if enabled
      let tasksReassigned = 0;
      if (shouldReassignTasks) {
        const tkUp = await client.query(
          `UPDATE tasks
              SET owner_id = $3, updated_at = now()
            WHERE tenant_id = $1 AND lead_id = $2
              AND status IN ('open','in_progress','waiting')
              AND is_template = false
            RETURNING id`,
          [t, lead.id, target.userId],
        );
        tasksReassigned = tkUp.rowCount ?? tkUp.rows.length;
      }

      const trfRes = await client.query<any>(
        `INSERT INTO lead_transfer_requests
           (tenant_id, code, lead_id, from_owner_id, to_owner_id, requested_by, requested_by_name,
            reason, notes, reassign_open_tasks, tasks_reassigned, status, approved_by, approved_at, executed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'executed',$6,now(),now())
         RETURNING *`,
        [t, trfCode, lead.id, lead.owner_id, target.userId, req.ctx.userId, req.ctx.userName, d.reason, d.notes ?? null, shouldReassignTasks, tasksReassigned],
      );

      await client.query(
        `INSERT INTO lead_ownership_history
           (tenant_id, lead_id, from_owner_id, from_owner_name, to_owner_id, to_owner_name,
            action, method, reason, notes, actor_id, actor_name, transfer_id, tasks_reassigned)
         VALUES ($1,$2,$3,$4,$5,$6,'transfer','manual',$7,$8,$9,$10,$11,$12)`,
        [
          t, lead.id, lead.owner_id, prevOwnerRes.rows[0]?.full_name ?? null,
          target.userId, target.fullName, d.reason, d.notes ?? null,
          req.ctx.userId, req.ctx.userName, trfRes.rows[0].id, tasksReassigned,
        ],
      );

      if (d.createFollowUpTask) {
        const taskCode = await nextCode(t, 'task', client);
        await client.query(
          `INSERT INTO tasks
             (tenant_id, code, title, description, category, task_type, priority, status, start_date, due_date, created_by, owner_id, lead_id)
           VALUES ($1,$2,$3,$4,'sales','lead_followup','high','open',now(),$5,$6,$7,$8)`,
          [
            t, taskCode, `Handover follow-up: ${lead.code} — ${lead.subject}`,
            `Transferred from ${prevOwnerRes.rows[0]?.full_name ?? 'unassigned'}. Reason: ${d.reason}`,
            d.followUpDeadline ? new Date(d.followUpDeadline).toISOString() : new Date(Date.now() + 86400_000).toISOString(),
            req.ctx.userId, target.userId, lead.id,
          ],
        );
      }

      await recordAudit(
        {
          tenantId: t, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'leads', entityId: lead.id, action: 'transfer',
          summary: `Transferred lead ${lead.code} from ${prevOwnerRes.rows[0]?.full_name ?? 'Unassigned'} to ${target.fullName} (${trfCode})`,
          changes: { from_owner_id: lead.owner_id, to_owner_id: target.userId, reason: d.reason, tasksReassigned },
        },
        client,
      );

      await notify(
        t, target.userId, `Lead transferred to you: ${lead.code}`,
        `${lead.subject} — Reason: ${d.reason}`, '/leads', 'info', client,
      );
      if (lead.owner_id) {
        await notify(
          t, lead.owner_id, `Lead transferred out: ${lead.code}`,
          `Transferred to ${target.fullName} — Reason: ${d.reason}`, '/leads/transfer', 'warning', client,
        );
      }
      return { status: 'executed', transfer: trfRes.rows[0], tasksReassigned };
    });

    res.status(201).json({ data: result });
  }),
);

router.get(
  '/leads/:id/assignment-history',
  requirePermission('leads:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const lead = await one('SELECT id, code, subject, owner_id FROM leads WHERE tenant_id = $1 AND id = $2', [t, req.params.id]);
    if (!lead) throw notFound('Lead not found');

    const [history, assignments, transfers] = await Promise.all([
      query(
        'SELECT * FROM lead_ownership_history WHERE tenant_id = $1 AND lead_id = $2 ORDER BY created_at DESC',
        [t, lead.id],
      ),
      query(
        `SELECT la.*, u.full_name AS owner_name, pu.full_name AS previous_owner_name
           FROM lead_assignments la
           LEFT JOIN users u ON u.id = la.owner_id
           LEFT JOIN users pu ON pu.id = la.previous_owner_id
          WHERE la.tenant_id = $1 AND la.lead_id = $2
          ORDER BY la.assigned_at DESC`,
        [t, lead.id],
      ),
      query(
        `SELECT tr.*, fu.full_name AS from_owner_name, tu.full_name AS to_owner_name
           FROM lead_transfer_requests tr
           LEFT JOIN users fu ON fu.id = tr.from_owner_id
           LEFT JOIN users tu ON tu.id = tr.to_owner_id
          WHERE tr.tenant_id = $1 AND tr.lead_id = $2
          ORDER BY tr.created_at DESC`,
        [t, lead.id],
      ),
    ]);

    res.json({ data: { lead, history, assignments, transfers } });
  }),
);

export default router;
