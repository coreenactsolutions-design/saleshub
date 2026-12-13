import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, conflict, forbidden, notFound, paginate } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requirePermission } from '../middleware/auth';
import { recordAudit, notify } from '../core/audit';
import { nextCode } from '../core/numbering';
import { can, canAny } from '../core/permissions';
import { emitIntelligenceEvent } from '../ai/recommendationEngine';

const router = Router();
router.use(authenticate);

const CATEGORIES = ['sales', 'customer', 'project', 'support', 'finance', 'marketing', 'internal'] as const;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
const STATUSES = ['open', 'in_progress', 'waiting', 'blocked', 'completed', 'cancelled'] as const;

const createTaskSchema = z.object({
  title: z.string().trim().min(2, 'Task title must be at least 2 characters').max(240),
  description: z.string().max(4000).optional().nullable(),
  category: z.enum(CATEGORIES).default('sales'),
  task_type: z.string().trim().max(80).optional().default('general'),
  priority: z.enum(PRIORITIES).default('normal'),
  status: z.enum(STATUSES).default('open'),
  start_date: z.string().optional().nullable(),
  due_date: z.string().optional().nullable(),
  owner_id: z.string().uuid().optional().nullable(),
  reviewer_id: z.string().uuid().optional().nullable(),
  assignee_ids: z.array(z.string().uuid()).optional().default([]),
  estimated_hours: z.coerce.number().min(0).max(5000).optional().default(0),
  actual_hours: z.coerce.number().min(0).max(5000).optional().default(0),
  progress_pct: z.coerce.number().int().min(0).max(100).optional().default(0),
  is_template: z.boolean().optional().default(false),
  lead_id: z.string().uuid().optional().nullable(),
  account_id: z.string().uuid().optional().nullable(),
  contact_id: z.string().uuid().optional().nullable(),
  opportunity_id: z.string().uuid().optional().nullable(),
  project_id: z.string().uuid().optional().nullable(),
  ticket_id: z.string().uuid().optional().nullable(),
  checklists: z.array(z.string().trim().min(1).max(240)).optional().default([]),
  remind_at: z.string().optional().nullable(),
  reminder_channel: z.enum(['in_app', 'email', 'whatsapp']).optional().default('in_app'),
});

const updateTaskSchema = createTaskSchema.partial().extend({
  completion_notes: z.string().max(2000).optional().nullable(),
  outcome: z.string().max(500).optional().nullable(),
  status_note: z.string().max(500).optional().nullable(),
});

const recurrenceSchema = z.object({
  title: z.string().trim().min(2).max(240),
  description: z.string().max(3000).optional().nullable(),
  category: z.enum(CATEGORIES).default('sales'),
  task_type: z.string().trim().max(80).optional().default('follow_up'),
  priority: z.enum(PRIORITIES).default('normal'),
  frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly', 'quarterly']).default('weekly'),
  interval_count: z.coerce.number().int().min(1).max(12).default(1),
  day_of_week: z.coerce.number().int().min(0).max(6).optional().nullable(),
  day_of_month: z.coerce.number().int().min(1).max(28).optional().nullable(),
  timezone: z.string().trim().min(2).max(64).default('Asia/Kolkata'),
  owner_id: z.string().uuid().optional().nullable(),
  reviewer_id: z.string().uuid().optional().nullable(),
  estimated_hours: z.coerce.number().min(0).max(1000).default(1),
  checklist_template: z.array(z.string().trim().min(1).max(240)).optional().default([]),
  next_run_at: z.string().optional().nullable(),
  is_active: z.boolean().optional().default(true),
  lead_id: z.string().uuid().optional().nullable(),
  account_id: z.string().uuid().optional().nullable(),
  opportunity_id: z.string().uuid().optional().nullable(),
  project_id: z.string().uuid().optional().nullable(),
  ticket_id: z.string().uuid().optional().nullable(),
});

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function assertActiveTenantUsers(tenantId: string, userIds: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const rows = await query<{ id: string; full_name: string }>(
    `SELECT u.id, u.full_name
       FROM tenant_users tu
       JOIN users u ON u.id = tu.user_id
      WHERE tu.tenant_id = $1
        AND tu.user_id = ANY($2::uuid[])
        AND tu.status = 'active'
        AND u.status = 'active'`,
    [tenantId, unique],
  );
  for (const r of rows) map.set(r.id, r.full_name);
  for (const uid of unique) {
    if (!map.has(uid)) {
      throw badRequest('Selected assignee is not an active employee in this workspace');
    }
  }
  return map;
}

async function assertValidEntityLinks(
  tenantId: string,
  links: {
    lead_id?: string | null;
    account_id?: string | null;
    contact_id?: string | null;
    opportunity_id?: string | null;
    project_id?: string | null;
    ticket_id?: string | null;
  },
) {
  const checks: Array<[string, string | null | undefined, string]> = [
    ['leads', links.lead_id, 'Lead'],
    ['accounts', links.account_id, 'Account'],
    ['contacts', links.contact_id, 'Contact'],
    ['opportunities', links.opportunity_id, 'Opportunity'],
    ['projects', links.project_id, 'Project'],
    ['tickets', links.ticket_id, 'Ticket'],
  ];
  for (const [table, id, label] of checks) {
    if (!id) continue;
    const found = await one(`SELECT id FROM ${table} WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
    if (!found) throw badRequest(`Linked ${label} was not found in this workspace`);
  }
}

function canViewTask(ctx: { userId: string; permissions: string[] }, task: any, assigneeIds: string[]): boolean {
  if (can(ctx.permissions, 'tasks:view_all') || can(ctx.permissions, 'tasks:view_team')) return true;
  return (
    task.owner_id === ctx.userId ||
    task.created_by === ctx.userId ||
    task.reviewer_id === ctx.userId ||
    assigneeIds.includes(ctx.userId)
  );
}

function computeNextRunDate(current: Date, frequency: string, intervalCount: number): Date {
  const d = new Date(current.getTime());
  const step = Math.max(1, intervalCount || 1);
  if (frequency === 'daily') d.setDate(d.getDate() + step);
  else if (frequency === 'weekly') d.setDate(d.getDate() + 7 * step);
  else if (frequency === 'biweekly') d.setDate(d.getDate() + 14 * step);
  else if (frequency === 'monthly') d.setMonth(d.getMonth() + step);
  else if (frequency === 'quarterly') d.setMonth(d.getMonth() + 3 * step);
  return d;
}

/* =========================== RECURRENCE RULES =========================== */
router.get(
  '/tasks/recurrence',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT r.*, u.full_name AS owner_name, rev.full_name AS reviewer_name,
              (SELECT COUNT(*)::int FROM tasks t WHERE t.recurrence_rule_id = r.id) AS generated_count
         FROM task_recurrence_rules r
         LEFT JOIN users u ON u.id = r.owner_id
         LEFT JOIN users rev ON rev.id = r.reviewer_id
        WHERE r.tenant_id = $1
        ORDER BY r.is_active DESC, r.next_run_at ASC`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/tasks/recurrence',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const parsed = recurrenceSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid recurrence rule');
    const data = parsed.data;
    const ownerId = data.owner_id ?? req.ctx.userId;
    await assertActiveTenantUsers(req.ctx.tenantId, [ownerId, ...(data.reviewer_id ? [data.reviewer_id] : [])]);
    await assertValidEntityLinks(req.ctx.tenantId, data);

    const created = await one(
      `INSERT INTO task_recurrence_rules
         (tenant_id, title, description, category, task_type, priority, frequency, interval_count,
          day_of_week, day_of_month, timezone, owner_id, reviewer_id, estimated_hours, checklist_template,
          lead_id, account_id, opportunity_id, project_id, ticket_id, next_run_at, is_active, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19,$20,$21,$22,$23)
       RETURNING *`,
      [
        req.ctx.tenantId, data.title, data.description ?? null, data.category, data.task_type,
        data.priority, data.frequency, data.interval_count, data.day_of_week ?? null,
        data.day_of_month ?? null, data.timezone, ownerId, data.reviewer_id ?? null,
        data.estimated_hours, JSON.stringify(data.checklist_template ?? []),
        data.lead_id ?? null, data.account_id ?? null, data.opportunity_id ?? null,
        data.project_id ?? null, data.ticket_id ?? null,
        data.next_run_at ? new Date(data.next_run_at).toISOString() : new Date().toISOString(),
        data.is_active, req.ctx.userId,
      ],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'task_recurrence_rules', entityId: created?.id, action: 'create',
      summary: `Created recurring task rule "${data.title}" (${data.frequency})`,
    });
    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/tasks/recurrence/:id',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const existing = await one<any>(
      'SELECT * FROM task_recurrence_rules WHERE tenant_id = $1 AND id = $2',
      [req.ctx.tenantId, req.params.id],
    );
    if (!existing) throw notFound('Recurrence rule not found');
    const parsed = recurrenceSchema.partial().safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid update');
    const d = parsed.data;
    if (d.owner_id) await assertActiveTenantUsers(req.ctx.tenantId, [d.owner_id]);

    const updated = await one(
      `UPDATE task_recurrence_rules
          SET title = COALESCE($3, title),
              description = COALESCE($4, description),
              category = COALESCE($5, category),
              priority = COALESCE($6, priority),
              frequency = COALESCE($7, frequency),
              interval_count = COALESCE($8, interval_count),
              owner_id = COALESCE($9, owner_id),
              estimated_hours = COALESCE($10, estimated_hours),
              is_active = COALESCE($11, is_active),
              next_run_at = COALESCE($12, next_run_at),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING *`,
      [
        req.ctx.tenantId, req.params.id, d.title ?? null, d.description ?? null,
        d.category ?? null, d.priority ?? null, d.frequency ?? null, d.interval_count ?? null,
        d.owner_id ?? null, d.estimated_hours ?? null,
        d.is_active !== undefined ? d.is_active : null,
        d.next_run_at ? new Date(d.next_run_at).toISOString() : null,
      ],
    );
    res.json({ data: updated });
  }),
);

router.delete(
  '/tasks/recurrence/:id',
  requirePermission('tasks:delete'),
  asyncHandler(async (req, res) => {
    const deleted = await one(
      'DELETE FROM task_recurrence_rules WHERE tenant_id = $1 AND id = $2 RETURNING id, title',
      [req.ctx.tenantId, req.params.id],
    );
    if (!deleted) throw notFound('Recurrence rule not found');
    res.json({ data: { ok: true, id: deleted.id } });
  }),
);

router.post(
  '/tasks/recurrence/:id/run',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const result = await withTransaction(async (client) => {
      const ruleRes = await client.query<any>(
        'SELECT * FROM task_recurrence_rules WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const rule = ruleRes.rows[0];
      if (!rule) throw notFound('Recurrence rule not found');
      const taskCode = await nextCode(req.ctx.tenantId, 'task', client);
      const due = new Date(rule.next_run_at || Date.now());
      if (due.getTime() < Date.now()) {
        due.setDate(new Date().getDate() + 1);
      }
      const taskRes = await client.query<any>(
        `INSERT INTO tasks
           (tenant_id, code, title, description, category, task_type, priority, status,
            start_date, due_date, created_by, owner_id, reviewer_id, estimated_hours,
            recurrence_rule_id, source_origin, lead_id, account_id, opportunity_id, project_id, ticket_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'open',now(),$8,$9,$10,$11,$12,$13,'system',$14,$15,$16,$17,$18)
         RETURNING *`,
        [
          req.ctx.tenantId, taskCode, rule.title, rule.description, rule.category,
          rule.task_type, rule.priority, due.toISOString(), req.ctx.userId,
          rule.owner_id ?? req.ctx.userId, rule.reviewer_id, rule.estimated_hours ?? 1,
          rule.id, rule.lead_id, rule.account_id, rule.opportunity_id, rule.project_id, rule.ticket_id,
        ],
      );
      const task = taskRes.rows[0];
      const ownerId = task.owner_id;
      if (ownerId) {
        await client.query(
          `INSERT INTO task_assignees (tenant_id, task_id, user_id, role, assigned_by)
           VALUES ($1,$2,$3,'owner',$4) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, task.id, ownerId, req.ctx.userId],
        );
      }
      const items: string[] = Array.isArray(rule.checklist_template) ? rule.checklist_template : [];
      for (let i = 0; i < items.length; i++) {
        await client.query(
          `INSERT INTO task_checklists (tenant_id, task_id, title, assignee_id, sort_order)
           VALUES ($1,$2,$3,$4,$5)`,
          [req.ctx.tenantId, task.id, String(items[i]), ownerId, i + 1],
        );
      }
      await client.query(
        `INSERT INTO task_status_history (tenant_id, task_id, from_status, to_status, changed_by, changed_by_name, note)
         VALUES ($1,$2,NULL,'open',$3,$4,$5)`,
        [req.ctx.tenantId, task.id, req.ctx.userId, req.ctx.userName, `Generated from recurring rule (${rule.frequency})`],
      );
      const nextRun = computeNextRunDate(new Date(), rule.frequency, rule.interval_count);
      await client.query(
        `UPDATE task_recurrence_rules SET last_run_at = now(), next_run_at = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, rule.id, nextRun.toISOString()],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tasks', entityId: task.id, action: 'recurrence_generate',
          summary: `Generated recurring task ${task.code}: ${task.title}`,
        },
        client,
      );
      if (ownerId) {
        await notify(
          req.ctx.tenantId, ownerId, `Recurring task created: ${task.code}`,
          task.title, '/tasks', 'info', client,
        );
      }
      return task;
    });
    res.status(201).json({ data: result });
  }),
);

/* =========================== WORKLOAD VIEW =========================== */
router.get(
  '/tasks/workload',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    const canSeeAll = can(req.ctx.permissions, 'tasks:view_all') || can(req.ctx.permissions, 'tasks:view_team');
    const params: unknown[] = [req.ctx.tenantId];
    let userScope = '';
    if (!canSeeAll) {
      params.push(req.ctx.userId);
      userScope = `AND u.id = $${params.length}`;
    }

    const rows = await query(
      `SELECT u.id, u.full_name, u.email, u.avatar_initials, u.avatar_url, tu.title, tu.department, tu.employee_code,
              r.name AS role_name, r.code AS role_code,
              COALESCE(law.max_active_leads, 30) AS max_active_leads,
              (COALESCE(law.is_available, true) AND COALESCE(u.preferences->'availability'->>'ooo_enabled', 'false') <> 'true') AS is_available,
              (COALESCE(u.preferences->'availability'->>'ooo_enabled', 'false') = 'true') AS ooo_enabled,
              COALESCE(law.team, tu.department, 'General') AS team,
              (SELECT COUNT(*)::int FROM tasks t WHERE t.tenant_id = $1 AND t.owner_id = u.id AND t.status IN ('open','in_progress','waiting','blocked') AND t.is_template = false) AS open_tasks,
              (SELECT COUNT(*)::int FROM tasks t WHERE t.tenant_id = $1 AND t.owner_id = u.id AND t.status = 'in_progress' AND t.is_template = false) AS in_progress_tasks,
              (SELECT COUNT(*)::int FROM tasks t WHERE t.tenant_id = $1 AND t.owner_id = u.id AND t.status IN ('open','in_progress','waiting','blocked') AND t.due_date < now() AND t.is_template = false) AS overdue_tasks,
              (SELECT COUNT(*)::int FROM tasks t WHERE t.tenant_id = $1 AND t.owner_id = u.id AND t.status = 'completed' AND t.is_template = false) AS completed_tasks,
              (SELECT COALESCE(SUM(t.estimated_hours),0)::float FROM tasks t WHERE t.tenant_id = $1 AND t.owner_id = u.id AND t.status IN ('open','in_progress','waiting','blocked') AND t.is_template = false) AS open_estimated_hours,
              (SELECT COALESCE(SUM(t.actual_hours),0)::float FROM tasks t WHERE t.tenant_id = $1 AND t.owner_id = u.id AND t.is_template = false) AS total_actual_hours,
              (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = $1 AND l.owner_id = u.id AND l.status NOT IN ('converted','disqualified')) AS active_leads
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
         LEFT JOIN lead_allocation_weights law ON law.tenant_id = tu.tenant_id AND law.user_id = u.id
        WHERE tu.tenant_id = $1 AND tu.status = 'active' AND u.status = 'active'
          ${userScope}
        ORDER BY open_tasks DESC, active_leads DESC, u.full_name ASC`,
      params,
    );
    res.json({ data: rows });
  }),
);

/* =========================== UNIFIED CALENDAR =========================== */
router.get(
  '/tasks/calendar',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const from = String(req.query.from ?? new Date(Date.now() - 14 * 86400_000).toISOString());
    const to = String(req.query.to ?? new Date(Date.now() + 45 * 86400_000).toISOString());
    const scope = String(req.query.scope ?? 'team'); // personal | team | tasks | activities
    const ownerFilter = req.query.owner_id ? String(req.query.owner_id) : null;
    const canSeeTeam = can(req.ctx.permissions, 'tasks:view_all') || can(req.ctx.permissions, 'tasks:view_team');
    const effectiveOwner = scope === 'personal' || !canSeeTeam ? req.ctx.userId : ownerFilter;

    const [settings, userLocale] = await Promise.all([
      one<{ timezone: string }>('SELECT timezone FROM productivity_settings WHERE tenant_id = $1', [t]),
      one<{ timezone: string | null }>(`SELECT preferences->'locale'->>'timezone' AS timezone FROM users WHERE id = $1`, [req.ctx.userId]),
    ]);
    const effectiveTimezone = userLocale?.timezone || settings?.timezone || 'Asia/Kolkata';

    const events: any[] = [];
    if (scope !== 'activities') {
      const taskParams: unknown[] = [t, from, to];
      let ownerSql = '';
      if (effectiveOwner) {
        taskParams.push(effectiveOwner);
        ownerSql = `AND (tk.owner_id = $${taskParams.length} OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = tk.id AND ta.user_id = $${taskParams.length}))`;
      }
      const taskRows = await query<any>(
        `SELECT tk.id, tk.code, tk.title, tk.category, tk.priority, tk.status,
                tk.start_date, tk.due_date, tk.owner_id, u.full_name AS owner_name, u.avatar_url AS owner_avatar_url,
                a.legal_name AS account_name, l.subject AS lead_subject
           FROM tasks tk
           LEFT JOIN users u ON u.id = tk.owner_id
           LEFT JOIN accounts a ON a.id = tk.account_id
           LEFT JOIN leads l ON l.id = tk.lead_id
          WHERE tk.tenant_id = $1 AND tk.is_template = false
            AND tk.due_date IS NOT NULL
            AND tk.due_date >= $2::timestamptz AND tk.due_date <= $3::timestamptz
            ${ownerSql}
          ORDER BY tk.due_date ASC`,
        taskParams,
      );
      for (const r of taskRows) {
        events.push({
          id: r.id,
          source: 'task',
          code: r.code,
          title: r.title,
          category: r.category,
          priority: r.priority,
          status: r.status,
          start_at: r.start_date ?? r.due_date,
          end_at: r.due_date,
          owner_id: r.owner_id,
          owner_name: r.owner_name,
          owner_avatar_url: r.owner_avatar_url,
          account_name: r.account_name,
          lead_subject: r.lead_subject,
        });
      }
    }

    if (scope !== 'tasks' && can(req.ctx.permissions, 'activities:read')) {
      const actParams: unknown[] = [t, from, to, req.ctx.userId];
      let ownerSql = '';
      if (effectiveOwner) {
        actParams.push(effectiveOwner);
        ownerSql = `AND act.owner_id = $${actParams.length}`;
      }
      const actRows = await query<any>(
        `SELECT act.id, act.code, act.type, act.channel, act.subject, act.priority, act.status,
                act.due_at, act.duration_mins, act.location, act.meeting_url, act.owner_id,
                u.full_name AS owner_name, u.avatar_url AS owner_avatar_url, a.legal_name AS account_name, l.subject AS lead_subject
           FROM activities act
           LEFT JOIN users u ON u.id = act.owner_id
           LEFT JOIN accounts a ON a.id = act.account_id
           LEFT JOIN leads l ON l.id = act.lead_id
          WHERE act.tenant_id = $1
            AND act.due_at IS NOT NULL
            AND act.due_at >= $2::timestamptz AND act.due_at <= $3::timestamptz
            AND (act.visibility <> 'private' OR act.owner_id = $4 OR act.created_by = $4)
            ${ownerSql}
          ORDER BY act.due_at ASC`,
        actParams,
      );
      for (const r of actRows) {
        const start = new Date(r.due_at);
        const end = new Date(start.getTime() + (Number(r.duration_mins) || 30) * 60_000);
        events.push({
          id: r.id,
          source: 'activity',
          code: r.code,
          title: r.subject,
          category: r.type,
          channel: r.channel,
          priority: r.priority,
          status: r.status,
          start_at: start.toISOString(),
          end_at: end.toISOString(),
          duration_mins: Number(r.duration_mins) || 30,
          location: r.location,
          meeting_url: r.meeting_url,
          owner_id: r.owner_id,
          owner_name: r.owner_name,
          owner_avatar_url: r.owner_avatar_url,
          account_name: r.account_name,
          lead_subject: r.lead_subject,
        });
      }
    }

    events.sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
    res.json({
      data: {
        timezone: effectiveTimezone,
        from,
        to,
        events,
      },
    });
  }),
);

router.post(
  '/tasks/calendar/check-conflicts',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      start_at: z.string(),
      duration_mins: z.coerce.number().int().min(5).max(480).default(30),
      user_ids: z.array(z.string().uuid()).min(1),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('start_at and user_ids are required');
    const start = new Date(parsed.data.start_at);
    if (Number.isNaN(start.getTime())) throw badRequest('Invalid start_at date');
    const end = new Date(start.getTime() + parsed.data.duration_mins * 60_000);

    const conflicts = await query(
      `SELECT act.id, act.subject, act.type, act.due_at, act.duration_mins, act.owner_id, u.full_name AS owner_name
         FROM activities act
         JOIN users u ON u.id = act.owner_id
        WHERE act.tenant_id = $1
          AND act.status = 'open'
          AND act.owner_id = ANY($2::uuid[])
          AND act.due_at IS NOT NULL
          AND act.due_at < $4::timestamptz
          AND (act.due_at + (GREATEST(COALESCE(act.duration_mins, 30), 15) || ' minutes')::interval) > $3::timestamptz
        ORDER BY act.due_at ASC`,
      [req.ctx.tenantId, parsed.data.user_ids, start.toISOString(), end.toISOString()],
    );
    res.json({ data: { hasConflicts: conflicts.length > 0, conflicts } });
  }),
);

function formatIcsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

router.get(
  '/tasks/calendar.ics',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const [tasks, acts, userLocale, prodSettings] = await Promise.all([
      query<any>(
        `SELECT id, code, title, description, due_date, priority, status
           FROM tasks
          WHERE tenant_id = $1 AND is_template = false AND status NOT IN ('cancelled')
            AND due_date IS NOT NULL
            AND (owner_id = $2 OR $3 = true)
          ORDER BY due_date ASC LIMIT 100`,
        [t, req.ctx.userId, can(req.ctx.permissions, 'tasks:view_all')],
      ),
      query<any>(
        `SELECT id, code, type, subject, notes, due_at, duration_mins, location, meeting_url
           FROM activities
          WHERE tenant_id = $1 AND status <> 'cancelled' AND due_at IS NOT NULL
            AND (owner_id = $2 OR $3 = true)
          ORDER BY due_at ASC LIMIT 100`,
        [t, req.ctx.userId, can(req.ctx.permissions, 'tasks:view_all')],
      ),
      one<{ timezone: string | null }>(`SELECT preferences->'locale'->>'timezone' AS timezone FROM users WHERE id = $1`, [req.ctx.userId]),
      one<{ timezone: string }>('SELECT timezone FROM productivity_settings WHERE tenant_id = $1', [t]),
    ]);
    const icsTimezone = userLocale?.timezone || prodSettings?.timezone || 'Asia/Kolkata';
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//FLO360//Coreenact Productivity Calendar//EN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:FLO360 CRM Schedule',
      `X-WR-TIMEZONE:${icsTimezone}`,
    ];
    for (const tk of tasks) {
      const dt = new Date(tk.due_date);
      const end = new Date(dt.getTime() + 30 * 60_000);
      lines.push(
        'BEGIN:VEVENT',
        `UID:task-${tk.id}@flo360.local`,
        `DTSTAMP:${formatIcsDate(new Date())}`,
        `DTSTART:${formatIcsDate(dt)}`,
        `DTEND:${formatIcsDate(end)}`,
        `SUMMARY:${escapeIcsText(`[Task ${tk.code}] ${tk.title}`)}`,
        `DESCRIPTION:${escapeIcsText(tk.description ?? `Priority: ${tk.priority} | Status: ${tk.status}`)}`,
        'END:VEVENT',
      );
    }
    for (const a of acts) {
      const dt = new Date(a.due_at);
      const end = new Date(dt.getTime() + (Number(a.duration_mins) || 30) * 60_000);
      lines.push(
        'BEGIN:VEVENT',
        `UID:activity-${a.id}@flo360.local`,
        `DTSTAMP:${formatIcsDate(new Date())}`,
        `DTSTART:${formatIcsDate(dt)}`,
        `DTEND:${formatIcsDate(end)}`,
        `SUMMARY:${escapeIcsText(`[${String(a.type).toUpperCase()}] ${a.subject}`)}`,
        `DESCRIPTION:${escapeIcsText([a.notes, a.meeting_url ? `Meeting link: ${a.meeting_url}` : ''].filter(Boolean).join('\n'))}`,
        ...(a.location ? [`LOCATION:${escapeIcsText(a.location)}`] : []),
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="flo360-schedule.ics"');
    res.send(lines.join('\r\n'));
  }),
);

/* =========================== TASK LIST & CRUD =========================== */
router.get(
  '/tasks',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const { page, pageSize, offset } = paginate(req.query as Record<string, unknown>);
    const view = String(req.query.view ?? 'all');
    const canSeeAll = can(req.ctx.permissions, 'tasks:view_all') || can(req.ctx.permissions, 'tasks:view_team');

    const params: unknown[] = [t];
    const where: string[] = ['tk.tenant_id = $1'];

    if (view === 'templates') {
      where.push('tk.is_template = true');
    } else {
      where.push('tk.is_template = false');
    }

    // RBAC scope enforcement
    if (view === 'assigned_by_me') {
      params.push(req.ctx.userId);
      where.push(`tk.created_by = $${params.length}`);
    } else if (!canSeeAll || view === 'my') {
      params.push(req.ctx.userId);
      const p = `$${params.length}`;
      where.push(`(tk.owner_id = ${p} OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = tk.id AND ta.user_id = ${p}))`);
    }

    if (view === 'today') {
      where.push(`tk.status NOT IN ('completed','cancelled') AND tk.due_date::date = CURRENT_DATE`);
    } else if (view === 'upcoming') {
      where.push(`tk.status NOT IN ('completed','cancelled') AND tk.due_date::date > CURRENT_DATE`);
    } else if (view === 'overdue') {
      where.push(`tk.status NOT IN ('completed','cancelled') AND tk.due_date < now()`);
    } else if (view === 'completed') {
      where.push(`tk.status = 'completed'`);
    }

    const filterEq: Array<[string, string]> = [
      ['status', 'tk.status'],
      ['priority', 'tk.priority'],
      ['category', 'tk.category'],
      ['owner_id', 'tk.owner_id'],
      ['lead_id', 'tk.lead_id'],
      ['account_id', 'tk.account_id'],
      ['opportunity_id', 'tk.opportunity_id'],
      ['project_id', 'tk.project_id'],
      ['ticket_id', 'tk.ticket_id'],
    ];
    for (const [qKey, col] of filterEq) {
      const val = req.query[qKey];
      if (val && String(val).trim()) {
        params.push(String(val).trim());
        where.push(`${col} = $${params.length}`);
      }
    }

    if (req.query.assignee_id && String(req.query.assignee_id).trim()) {
      params.push(String(req.query.assignee_id).trim());
      where.push(`EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = tk.id AND ta.user_id = $${params.length})`);
    }

    const q = String(req.query.q ?? '').trim();
    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      where.push(`(tk.title ILIKE ${p} OR tk.code ILIKE ${p} OR COALESCE(tk.description,'') ILIKE ${p})`);
    }

    const whereSql = where.join(' AND ');
    const countRes = await one<{ total: number }>(`SELECT COUNT(*)::int AS total FROM tasks tk WHERE ${whereSql}`, params);

    const sortMap: Record<string, string> = {
      due_date: 'tk.due_date ASC NULLS LAST',
      priority: `CASE tk.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END ASC, tk.due_date ASC NULLS LAST`,
      created_at: 'tk.created_at DESC',
      status: 'tk.status ASC',
      updated_at: 'tk.updated_at DESC',
    };
    const orderBy = sortMap[String(req.query.sort ?? 'due_date')] ?? sortMap.due_date;

    const listParams = [...params, pageSize, offset];
    const rows = await query(
      `SELECT tk.*,
              COALESCE(tk.source_origin, 'user') AS source_origin,
              u.full_name AS owner_name, u.avatar_initials AS owner_initials, u.avatar_url AS owner_avatar_url,
              cr.full_name AS creator_name, cr.avatar_url AS creator_avatar_url,
              rev.full_name AS reviewer_name,
              a.legal_name AS account_name,
              l.code AS lead_code, l.subject AS lead_subject,
              o.code AS opportunity_code, o.name AS opportunity_name,
              p.code AS project_code, p.name AS project_name,
              tkt.code AS ticket_code, tkt.subject AS ticket_subject,
              (SELECT COUNT(*)::int FROM task_checklists tc WHERE tc.task_id = tk.id) AS checklist_total,
              (SELECT COUNT(*)::int FROM task_checklists tc WHERE tc.task_id = tk.id AND tc.is_done = true) AS checklist_done,
              (SELECT COUNT(*)::int FROM task_comments tm WHERE tm.task_id = tk.id) AS comment_count,
              (SELECT COALESCE(json_agg(json_build_object('user_id', ta.user_id, 'full_name', au.full_name, 'avatar_url', au.avatar_url, 'role', ta.role)), '[]'::json)
                 FROM task_assignees ta JOIN users au ON au.id = ta.user_id WHERE ta.task_id = tk.id) AS assignees
         FROM tasks tk
         LEFT JOIN users u ON u.id = tk.owner_id
         LEFT JOIN users cr ON cr.id = tk.created_by
         LEFT JOIN users rev ON rev.id = tk.reviewer_id
         LEFT JOIN accounts a ON a.id = tk.account_id
         LEFT JOIN leads l ON l.id = tk.lead_id
         LEFT JOIN opportunities o ON o.id = tk.opportunity_id
         LEFT JOIN projects p ON p.id = tk.project_id
         LEFT JOIN tickets tkt ON tkt.id = tk.ticket_id
        WHERE ${whereSql}
        ORDER BY ${orderBy}
        LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    // Quick summary counts scoped to the caller's visibility
    const kpiParams: unknown[] = [t, req.ctx.userId];
    const scopeClause = canSeeAll
      ? ''
      : `AND (owner_id = $2 OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = tasks.id AND ta.user_id = $2))`;
    const summary = await one<any>(
      `SELECT
         COUNT(*) FILTER (WHERE is_template = false)::int AS total,
         COUNT(*) FILTER (WHERE is_template = false AND status IN ('open','in_progress','waiting','blocked'))::int AS active,
         COUNT(*) FILTER (WHERE is_template = false AND status IN ('open','in_progress','waiting','blocked') AND due_date < now())::int AS overdue,
         COUNT(*) FILTER (WHERE is_template = false AND status IN ('open','in_progress','waiting','blocked') AND due_date::date = CURRENT_DATE)::int AS due_today,
         COUNT(*) FILTER (WHERE is_template = false AND status = 'completed')::int AS completed,
         COUNT(*) FILTER (WHERE is_template = false AND owner_id = $2 AND status IN ('open','in_progress','waiting','blocked'))::int AS my_open
       FROM tasks
       WHERE tenant_id = $1 ${scopeClause}`,
      kpiParams,
    );

    res.json({
      data: rows,
      meta: { total: countRes?.total ?? 0, page, pageSize, summary },
    });
  }),
);

router.post(
  '/tasks',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const parsed = createTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid task payload');
    const data = parsed.data;
    if (data.is_template && !canAny(req.ctx.permissions, ['tasks:view_all', 'workflows:write', 'tenants:write'])) {
      throw forbidden('Manager or Administrator permission is required to create task templates');
    }
    const ownerId = data.owner_id ?? req.ctx.userId;
    const assigneeList = Array.from(new Set([ownerId, ...(data.assignee_ids ?? [])]));
    const userNames = await assertActiveTenantUsers(req.ctx.tenantId, [
      ...assigneeList,
      ...(data.reviewer_id ? [data.reviewer_id] : []),
    ]);
    await assertValidEntityLinks(req.ctx.tenantId, data);

    const created = await withTransaction(async (client) => {
      const code = await nextCode(req.ctx.tenantId, 'task', client);
      const resTask = await client.query<any>(
        `INSERT INTO tasks
           (tenant_id, code, title, description, category, task_type, priority, status,
            start_date, due_date, created_by, owner_id, reviewer_id, estimated_hours, actual_hours,
            progress_pct, is_template, lead_id, account_id, contact_id, opportunity_id, project_id, ticket_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
         RETURNING *`,
        [
          req.ctx.tenantId, code, data.title, data.description ?? null, data.category, data.task_type,
          data.priority, data.status,
          data.start_date ? new Date(data.start_date).toISOString() : new Date().toISOString(),
          data.due_date ? new Date(data.due_date).toISOString() : null,
          req.ctx.userId, ownerId, data.reviewer_id ?? null,
          data.estimated_hours ?? 0, data.actual_hours ?? 0, data.progress_pct ?? 0,
          data.is_template ?? false, data.lead_id ?? null, data.account_id ?? null,
          data.contact_id ?? null, data.opportunity_id ?? null, data.project_id ?? null, data.ticket_id ?? null,
        ],
      );
      const task = resTask.rows[0];

      for (const uid of assigneeList) {
        await client.query(
          `INSERT INTO task_assignees (tenant_id, task_id, user_id, role, assigned_by)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, task.id, uid, uid === ownerId ? 'owner' : 'assignee', req.ctx.userId],
        );
      }
      if (data.reviewer_id) {
        await client.query(
          `INSERT INTO task_assignees (tenant_id, task_id, user_id, role, assigned_by)
           VALUES ($1,$2,$3,'reviewer',$4) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, task.id, data.reviewer_id, req.ctx.userId],
        );
      }

      for (let i = 0; i < (data.checklists?.length ?? 0); i++) {
        await client.query(
          `INSERT INTO task_checklists (tenant_id, task_id, title, assignee_id, sort_order)
           VALUES ($1,$2,$3,$4,$5)`,
          [req.ctx.tenantId, task.id, data.checklists[i], ownerId, i + 1],
        );
      }

      await client.query(
        `INSERT INTO task_status_history (tenant_id, task_id, from_status, to_status, changed_by, changed_by_name, note)
         VALUES ($1,$2,NULL,$3,$4,$5,'Task created')`,
        [req.ctx.tenantId, task.id, task.status, req.ctx.userId, req.ctx.userName],
      );

      if (data.remind_at || data.due_date) {
        await client.query(
          `INSERT INTO task_reminders (tenant_id, task_id, user_id, remind_at, channel)
           VALUES ($1,$2,$3,$4,$5)`,
          [
            req.ctx.tenantId, task.id, ownerId,
            new Date(data.remind_at ?? data.due_date!).toISOString(),
            data.reminder_channel ?? 'in_app',
          ],
        );
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tasks', entityId: task.id, action: 'create',
          summary: `Created task ${task.code}: ${task.title} (assigned to ${userNames.get(ownerId) ?? 'owner'})`,
          changes: { owner_id: ownerId, priority: task.priority, category: task.category },
        },
        client,
      );

      for (const uid of assigneeList) {
        if (uid !== req.ctx.userId) {
          await notify(
            req.ctx.tenantId, uid, `New task assigned: ${task.code}`,
            `${task.title} (${task.priority} priority)`, '/tasks', 'info', client,
          );
        }
      }
      return task;
    });

    res.status(201).json({ data: created });
  }),
);

router.get(
  '/tasks/:id',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const task = await one<any>(
      `SELECT tk.*,
              COALESCE(tk.source_origin, 'user') AS source_origin,
              u.full_name AS owner_name, u.avatar_url AS owner_avatar_url, cr.full_name AS creator_name, rev.full_name AS reviewer_name,
              a.legal_name AS account_name, l.code AS lead_code, l.subject AS lead_subject,
              o.code AS opportunity_code, o.name AS opportunity_name,
              p.code AS project_code, p.name AS project_name,
              tkt.code AS ticket_code, tkt.subject AS ticket_subject
         FROM tasks tk
         LEFT JOIN users u ON u.id = tk.owner_id
         LEFT JOIN users cr ON cr.id = tk.created_by
         LEFT JOIN users rev ON rev.id = tk.reviewer_id
         LEFT JOIN accounts a ON a.id = tk.account_id
         LEFT JOIN leads l ON l.id = tk.lead_id
         LEFT JOIN opportunities o ON o.id = tk.opportunity_id
         LEFT JOIN projects p ON p.id = tk.project_id
         LEFT JOIN tickets tkt ON tkt.id = tk.ticket_id
        WHERE tk.tenant_id = $1 AND tk.id = $2`,
      [t, req.params.id],
    );
    if (!task) throw notFound('Task not found');

    const [assignees, checklists, comments, attachments, dependencies, history, reminders] = await Promise.all([
      query<any>(
        `SELECT ta.*, u.full_name, u.email, u.avatar_initials, u.avatar_url
           FROM task_assignees ta JOIN users u ON u.id = ta.user_id
          WHERE ta.tenant_id = $1 AND ta.task_id = $2 ORDER BY ta.assigned_at ASC`,
        [t, task.id],
      ),
      query<any>(
        `SELECT tc.*, u.full_name AS assignee_name
           FROM task_checklists tc LEFT JOIN users u ON u.id = tc.assignee_id
          WHERE tc.tenant_id = $1 AND tc.task_id = $2 ORDER BY tc.sort_order ASC, tc.created_at ASC`,
        [t, task.id],
      ),
      query<any>(
        'SELECT * FROM task_comments WHERE tenant_id = $1 AND task_id = $2 ORDER BY created_at ASC',
        [t, task.id],
      ),
      query<any>(
        `SELECT att.*, u.full_name AS uploaded_by_name
           FROM task_attachments att LEFT JOIN users u ON u.id = att.uploaded_by
          WHERE att.tenant_id = $1 AND att.task_id = $2 ORDER BY att.created_at DESC`,
        [t, task.id],
      ),
      query<any>(
        `SELECT td.*, pt.code AS predecessor_code, pt.title AS predecessor_title, pt.status AS predecessor_status
           FROM task_dependencies td JOIN tasks pt ON pt.id = td.predecessor_task_id
          WHERE td.tenant_id = $1 AND td.task_id = $2`,
        [t, task.id],
      ),
      query<any>(
        'SELECT * FROM task_status_history WHERE tenant_id = $1 AND task_id = $2 ORDER BY created_at DESC',
        [t, task.id],
      ),
      query<any>(
        'SELECT * FROM task_reminders WHERE tenant_id = $1 AND task_id = $2 ORDER BY remind_at ASC',
        [t, task.id],
      ),
    ]);

    if (!canViewTask(req.ctx, task, assignees.map((a) => a.user_id))) {
      throw forbidden('You do not have permission to view this task');
    }

    res.json({
      data: { ...task, assignees, checklists, comments, attachments, dependencies, history, reminders },
    });
  }),
);

router.patch(
  '/tasks/:id',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const parsed = updateTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid task update');
    const d = parsed.data;

    const existing = await one<any>('SELECT * FROM tasks WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!existing) throw notFound('Task not found');
    if ((existing.is_template || d.is_template) && !canAny(req.ctx.permissions, ['tasks:view_all', 'workflows:write', 'tenants:write'])) {
      throw forbidden('Manager or Administrator permission is required to modify task templates');
    }

    if (d.owner_id) await assertActiveTenantUsers(req.ctx.tenantId, [d.owner_id]);
    if (d.reviewer_id) await assertActiveTenantUsers(req.ctx.tenantId, [d.reviewer_id]);
    await assertValidEntityLinks(req.ctx.tenantId, d);

    // Block completion if unfinished predecessor dependencies exist
    if (d.status === 'completed' && existing.status !== 'completed') {
      const openPreds = await query<any>(
        `SELECT pt.code, pt.title
           FROM task_dependencies td JOIN tasks pt ON pt.id = td.predecessor_task_id
          WHERE td.tenant_id = $1 AND td.task_id = $2 AND pt.status <> 'completed'`,
        [req.ctx.tenantId, existing.id],
      );
      if (openPreds.length > 0) {
        throw conflict(`Cannot complete task while predecessor ${openPreds[0].code} (${openPreds[0].title}) is still open`);
      }
    }

    const updated = await withTransaction(async (client) => {
      const nextStatus = d.status ?? existing.status;
      const completedAt =
        nextStatus === 'completed'
          ? existing.completed_at ?? new Date().toISOString()
          : nextStatus === 'open' || nextStatus === 'in_progress'
          ? null
          : existing.completed_at;
      const cancelledAt = nextStatus === 'cancelled' ? existing.cancelled_at ?? new Date().toISOString() : null;
      const progressPct = nextStatus === 'completed' ? 100 : d.progress_pct ?? existing.progress_pct;

      const resUp = await client.query<any>(
        `UPDATE tasks
            SET title = COALESCE($3, title),
                description = COALESCE($4, description),
                category = COALESCE($5, category),
                task_type = COALESCE($6, task_type),
                priority = COALESCE($7, priority),
                status = $8,
                start_date = COALESCE($9, start_date),
                due_date = COALESCE($10, due_date),
                owner_id = COALESCE($11, owner_id),
                reviewer_id = COALESCE($12, reviewer_id),
                estimated_hours = COALESCE($13, estimated_hours),
                actual_hours = COALESCE($14, actual_hours),
                progress_pct = $15,
                completion_notes = COALESCE($16, completion_notes),
                outcome = COALESCE($17, outcome),
                completed_at = $18,
                cancelled_at = $19,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING *`,
        [
          req.ctx.tenantId, existing.id, d.title ?? null, d.description ?? null,
          d.category ?? null, d.task_type ?? null, d.priority ?? null, nextStatus,
          d.start_date ? new Date(d.start_date).toISOString() : null,
          d.due_date ? new Date(d.due_date).toISOString() : null,
          d.owner_id ?? null, d.reviewer_id ?? null,
          d.estimated_hours ?? null, d.actual_hours ?? null, progressPct,
          d.completion_notes ?? null, d.outcome ?? null, completedAt, cancelledAt,
        ],
      );

      if (nextStatus !== existing.status) {
        await client.query(
          `INSERT INTO task_status_history (tenant_id, task_id, from_status, to_status, changed_by, changed_by_name, note)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [req.ctx.tenantId, existing.id, existing.status, nextStatus, req.ctx.userId, req.ctx.userName, d.status_note ?? `Status changed to ${nextStatus}`],
        );
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tasks', entityId: existing.id, action: 'update',
          summary: `Updated task ${existing.code}${nextStatus !== existing.status ? ` (${existing.status} -> ${nextStatus})` : ''}`,
          changes: d,
        },
        client,
      );
      return resUp.rows[0];
    });

    if (updated.status !== existing.status) {
      emitIntelligenceEvent({
        tenantId: req.ctx.tenantId,
        event: `task_status_${updated.status}`,
        entityType: updated.opportunity_id ? 'opportunity' : updated.lead_id ? 'lead' : 'task',
        entityId: updated.opportunity_id ?? updated.lead_id ?? updated.id,
        actorId: req.ctx.userId,
      });
    }

    res.json({ data: updated });
  }),
);

router.delete(
  '/tasks/:id',
  requirePermission('tasks:delete'),
  asyncHandler(async (req, res) => {
    const deleted = await one<any>('DELETE FROM tasks WHERE tenant_id = $1 AND id = $2 RETURNING id, code, title', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!deleted) throw notFound('Task not found');
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'tasks', entityId: deleted.id, action: 'delete',
      summary: `Deleted task ${deleted.code}: ${deleted.title}`,
    });
    res.json({ data: { ok: true, id: deleted.id } });
  }),
);

router.post(
  '/tasks/:id/complete',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      completion_notes: z.string().max(2000).optional().nullable(),
      outcome: z.string().max(500).optional().nullable(),
      actual_hours: z.coerce.number().min(0).max(5000).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('Invalid completion payload');

    const result = await withTransaction(async (client) => {
      const existingRes = await client.query<any>(
        'SELECT * FROM tasks WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const task = existingRes.rows[0];
      if (!task) throw notFound('Task not found');

      const openPreds = await client.query<any>(
        `SELECT pt.code, pt.title
           FROM task_dependencies td JOIN tasks pt ON pt.id = td.predecessor_task_id
          WHERE td.tenant_id = $1 AND td.task_id = $2 AND pt.status <> 'completed'`,
        [req.ctx.tenantId, task.id],
      );
      if (openPreds.rows.length > 0) {
        throw conflict(`Predecessor task ${openPreds.rows[0].code} must be completed first`);
      }

      const upRes = await client.query<any>(
        `UPDATE tasks
            SET status = 'completed',
                completed_at = now(),
                progress_pct = 100,
                completion_notes = COALESCE($3, completion_notes),
                outcome = COALESCE($4, outcome),
                actual_hours = COALESCE($5, actual_hours),
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING *`,
        [
          req.ctx.tenantId, task.id,
          parsed.data.completion_notes ?? null,
          parsed.data.outcome ?? 'Completed',
          parsed.data.actual_hours ?? null,
        ],
      );

      await client.query(
        `INSERT INTO task_status_history (tenant_id, task_id, from_status, to_status, changed_by, changed_by_name, note)
         VALUES ($1,$2,$3,'completed',$4,$5,$6)`,
        [req.ctx.tenantId, task.id, task.status, req.ctx.userId, req.ctx.userName, parsed.data.completion_notes ?? 'Task completed'],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tasks', entityId: task.id, action: 'complete',
          summary: `Completed task ${task.code}: ${task.title}`,
        },
        client,
      );

      if (task.created_by && task.created_by !== req.ctx.userId) {
        await notify(
          req.ctx.tenantId, task.created_by, `Task completed: ${task.code}`,
          `${req.ctx.userName} completed "${task.title}"`, '/tasks', 'success', client,
        );
      }
      return upRes.rows[0];
    });

    res.json({ data: result });
  }),
);

router.post(
  '/tasks/:id/reopen',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const reason = String(req.body?.reason ?? 'Reopened for follow-up').trim();
    const result = await withTransaction(async (client) => {
      const existingRes = await client.query<any>(
        'SELECT * FROM tasks WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const task = existingRes.rows[0];
      if (!task) throw notFound('Task not found');
      const allowed =
        can(req.ctx.permissions, 'tasks:view_all') ||
        can(req.ctx.permissions, 'tasks:assign') ||
        task.created_by === req.ctx.userId ||
        task.owner_id === req.ctx.userId;
      if (!allowed) throw forbidden('Not authorized to reopen this task');

      const upRes = await client.query<any>(
        `UPDATE tasks
            SET status = 'open', completed_at = NULL, cancelled_at = NULL,
                progress_pct = CASE WHEN progress_pct = 100 THEN 50 ELSE progress_pct END,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING *`,
        [req.ctx.tenantId, task.id],
      );
      await client.query(
        `INSERT INTO task_status_history (tenant_id, task_id, from_status, to_status, changed_by, changed_by_name, note)
         VALUES ($1,$2,$3,'open',$4,$5,$6)`,
        [req.ctx.tenantId, task.id, task.status, req.ctx.userId, req.ctx.userName, reason],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tasks', entityId: task.id, action: 'reopen',
          summary: `Reopened task ${task.code}: ${reason}`,
        },
        client,
      );
      return upRes.rows[0];
    });
    res.json({ data: result });
  }),
);

router.post(
  '/tasks/:id/cancel',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const reason = String(req.body?.reason ?? '').trim();
    if (reason.length < 3) throw badRequest('A cancellation reason is required');
    const result = await withTransaction(async (client) => {
      const existingRes = await client.query<any>(
        'SELECT * FROM tasks WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const task = existingRes.rows[0];
      if (!task) throw notFound('Task not found');
      const allowed =
        can(req.ctx.permissions, 'tasks:view_all') ||
        can(req.ctx.permissions, 'tasks:assign') ||
        task.created_by === req.ctx.userId ||
        task.owner_id === req.ctx.userId;
      if (!allowed) throw forbidden('Not authorized to cancel this task');

      const upRes = await client.query<any>(
        `UPDATE tasks SET status = 'cancelled', cancelled_at = now(), updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, task.id],
      );
      await client.query(
        `INSERT INTO task_status_history (tenant_id, task_id, from_status, to_status, changed_by, changed_by_name, note)
         VALUES ($1,$2,$3,'cancelled',$4,$5,$6)`,
        [req.ctx.tenantId, task.id, task.status, req.ctx.userId, req.ctx.userName, reason],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tasks', entityId: task.id, action: 'cancel',
          summary: `Cancelled task ${task.code}: ${reason}`,
        },
        client,
      );
      return upRes.rows[0];
    });
    res.json({ data: result });
  }),
);

router.post(
  '/tasks/:id/assign',
  requirePermission('tasks:assign'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      owner_id: z.string().uuid(),
      assignee_ids: z.array(z.string().uuid()).optional().default([]),
      reviewer_id: z.string().uuid().optional().nullable(),
      note: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('Valid owner_id is required');
    const { owner_id, assignee_ids, reviewer_id, note } = parsed.data;
    const allIds = Array.from(new Set([owner_id, ...assignee_ids, ...(reviewer_id ? [reviewer_id] : [])]));
    const names = await assertActiveTenantUsers(req.ctx.tenantId, allIds);

    const updated = await withTransaction(async (client) => {
      const existingRes = await client.query<any>(
        'SELECT * FROM tasks WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const task = existingRes.rows[0];
      if (!task) throw notFound('Task not found');

      const upRes = await client.query<any>(
        `UPDATE tasks SET owner_id = $3, reviewer_id = COALESCE($4, reviewer_id), updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, task.id, owner_id, reviewer_id ?? null],
      );

      await client.query('DELETE FROM task_assignees WHERE tenant_id = $1 AND task_id = $2', [
        req.ctx.tenantId, task.id,
      ]);
      for (const uid of Array.from(new Set([owner_id, ...assignee_ids]))) {
        await client.query(
          `INSERT INTO task_assignees (tenant_id, task_id, user_id, role, assigned_by)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, task.id, uid, uid === owner_id ? 'owner' : 'assignee', req.ctx.userId],
        );
      }
      if (reviewer_id) {
        await client.query(
          `INSERT INTO task_assignees (tenant_id, task_id, user_id, role, assigned_by)
           VALUES ($1,$2,$3,'reviewer',$4) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, task.id, reviewer_id, req.ctx.userId],
        );
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tasks', entityId: task.id, action: 'assign',
          summary: `Assigned task ${task.code} to ${names.get(owner_id)}${note ? ` — ${note}` : ''}`,
          changes: { from_owner_id: task.owner_id, to_owner_id: owner_id, assignee_ids },
        },
        client,
      );
      await notify(
        req.ctx.tenantId, owner_id, `Task assigned: ${task.code}`,
        `${task.title}${note ? ` (${note})` : ''}`, '/tasks', 'info', client,
      );
      return upRes.rows[0];
    });
    res.json({ data: updated });
  }),
);

/* =========================== CHECKLISTS / COMMENTS / ATTACHMENTS / DEPS =========================== */
async function syncChecklistProgress(tenantId: string, taskId: string) {
  const stats = await one<{ total: number; done: number }>(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE is_done = true)::int AS done
       FROM task_checklists WHERE tenant_id = $1 AND task_id = $2`,
    [tenantId, taskId],
  );
  if (stats && stats.total > 0) {
    const pct = Math.round((stats.done / stats.total) * 100);
    await query('UPDATE tasks SET progress_pct = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2 AND status <> \'completed\'', [
      tenantId, taskId, pct,
    ]);
  }
}

router.post(
  '/tasks/:id/checklists',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) throw badRequest('Checklist item title is required');
    const task = await one('SELECT id FROM tasks WHERE tenant_id = $1 AND id = $2', [req.ctx.tenantId, req.params.id]);
    if (!task) throw notFound('Task not found');
    const item = await one(
      `INSERT INTO task_checklists (tenant_id, task_id, title, assignee_id, sort_order)
       VALUES ($1,$2,$3,$4,(SELECT COALESCE(MAX(sort_order),0)+1 FROM task_checklists WHERE tenant_id = $1 AND task_id = $2))
       RETURNING *`,
      [req.ctx.tenantId, req.params.id, title.slice(0, 240), req.body?.assignee_id ?? null],
    );
    await syncChecklistProgress(req.ctx.tenantId, req.params.id);
    res.status(201).json({ data: item });
  }),
);

router.patch(
  '/tasks/:id/checklists/:itemId',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const isDone = req.body?.is_done;
    const title = req.body?.title ? String(req.body.title).trim().slice(0, 240) : null;
    const item = await one(
      `UPDATE task_checklists
          SET is_done = COALESCE($4, is_done),
              title = COALESCE($5, title),
              completed_at = CASE WHEN $4 = true THEN now() WHEN $4 = false THEN NULL ELSE completed_at END
        WHERE tenant_id = $1 AND task_id = $2 AND id = $3
        RETURNING *`,
      [req.ctx.tenantId, req.params.id, req.params.itemId, typeof isDone === 'boolean' ? isDone : null, title],
    );
    if (!item) throw notFound('Checklist item not found');
    await syncChecklistProgress(req.ctx.tenantId, req.params.id);
    res.json({ data: item });
  }),
);

router.delete(
  '/tasks/:id/checklists/:itemId',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const item = await one(
      'DELETE FROM task_checklists WHERE tenant_id = $1 AND task_id = $2 AND id = $3 RETURNING id',
      [req.ctx.tenantId, req.params.id, req.params.itemId],
    );
    if (!item) throw notFound('Checklist item not found');
    await syncChecklistProgress(req.ctx.tenantId, req.params.id);
    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/tasks/:id/comments',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const body = String(req.body?.body ?? '').trim();
    if (!body) throw badRequest('Comment text is required');
    const task = await one<any>('SELECT id, code, owner_id FROM tasks WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!task) throw notFound('Task not found');
    const comment = await one(
      `INSERT INTO task_comments (tenant_id, task_id, author_id, author_name, body, is_internal)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.ctx.tenantId, task.id, req.ctx.userId, req.ctx.userName, body.slice(0, 2000), Boolean(req.body?.is_internal)],
    );
    if (task.owner_id && task.owner_id !== req.ctx.userId) {
      await notify(req.ctx.tenantId, task.owner_id, `New comment on ${task.code}`, `${req.ctx.userName}: ${body.slice(0, 120)}`, '/tasks');
    }
    res.status(201).json({ data: comment });
  }),
);

router.post(
  '/tasks/:id/attachments',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const fileName = String(req.body?.file_name ?? '').trim();
    const fileUrl = String(req.body?.file_url ?? '').trim();
    if (!fileName || !fileUrl) throw badRequest('file_name and file_url are required');
    if (!isSafeHttpUrl(fileUrl)) throw badRequest('Attachment URL must use http:// or https://');
    const task = await one('SELECT id FROM tasks WHERE tenant_id = $1 AND id = $2', [req.ctx.tenantId, req.params.id]);
    if (!task) throw notFound('Task not found');
    const att = await one(
      `INSERT INTO task_attachments (tenant_id, task_id, file_name, file_url, mime_type, size_kb, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.ctx.tenantId, req.params.id, fileName.slice(0, 200), fileUrl, req.body?.mime_type ?? null, Number(req.body?.size_kb) || 0, req.ctx.userId],
    );
    res.status(201).json({ data: att });
  }),
);

router.post(
  '/tasks/:id/dependencies',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    const predId = String(req.body?.predecessor_task_id ?? '').trim();
    if (!predId || predId === req.params.id) throw badRequest('A valid different predecessor task is required');
    const [task, pred] = await Promise.all([
      one('SELECT id FROM tasks WHERE tenant_id = $1 AND id = $2', [req.ctx.tenantId, req.params.id]),
      one('SELECT id FROM tasks WHERE tenant_id = $1 AND id = $2', [req.ctx.tenantId, predId]),
    ]);
    if (!task || !pred) throw notFound('Task or predecessor task not found');
    const reverse = await one(
      'SELECT id FROM task_dependencies WHERE tenant_id = $1 AND task_id = $2 AND predecessor_task_id = $3',
      [req.ctx.tenantId, predId, req.params.id],
    );
    if (reverse) throw conflict('Circular task dependency is not allowed');
    const dep = await one(
      `INSERT INTO task_dependencies (tenant_id, task_id, predecessor_task_id, dependency_type)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (task_id, predecessor_task_id) DO UPDATE SET dependency_type = EXCLUDED.dependency_type
       RETURNING *`,
      [req.ctx.tenantId, req.params.id, predId, req.body?.dependency_type ?? 'finish_to_start'],
    );
    res.status(201).json({ data: dep });
  }),
);

router.delete(
  '/tasks/:id/dependencies/:depId',
  requirePermission('tasks:write'),
  asyncHandler(async (req, res) => {
    await query('DELETE FROM task_dependencies WHERE tenant_id = $1 AND task_id = $2 AND id = $3', [
      req.ctx.tenantId, req.params.id, req.params.depId,
    ]);
    res.json({ data: { ok: true } });
  }),
);

export default router;
