import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requirePermission } from '../middleware/auth';
import { recordAudit, notify } from '../core/audit';
import { nextCode } from '../core/numbering';
import { can } from '../core/permissions';
import { Type, type Schema } from '../ai/schema';
import { generateAiJson, isAiConfigured } from '../ai/gateway';

const router = Router();
router.use(authenticate);

/**
 * The 13 core Task & Activity automation triggers from FLO360 Scope Section 5.
 */
export const AUTOMATION_CATALOG = [
  { key: 'lead_created', name: 'New lead created -> Allocate & create follow-up task', entity: 'leads', trigger: 'on_create', condition: "status = 'new'", action: 'Allocate lead per active rules and create 24h follow-up task' },
  { key: 'lead_assigned', name: 'Lead assigned -> Notify employee & set SLA follow-up', entity: 'leads', trigger: 'on_status_change', condition: "status = 'assigned'", action: 'Notify owner and schedule initial qualification follow-up task' },
  { key: 'lead_contacted', name: 'Lead contacted -> Log call & schedule next touchpoint', entity: 'leads', trigger: 'on_status_change', condition: "status = 'contacted'", action: 'Create follow-up task in 3 days if no meeting booked' },
  { key: 'lead_qualified', name: 'Lead qualified -> Create discovery & BANT task', entity: 'leads', trigger: 'on_status_change', condition: "status = 'qualified'", action: 'Create discovery call and technical requirement task' },
  { key: 'demo_scheduled', name: 'Demo scheduled -> Create demo prep task', entity: 'activities', trigger: 'on_create', condition: "type = 'demo'", action: 'Create sandbox & deck preparation task 24h before demo' },
  { key: 'proposal_submitted', name: 'Proposal submitted -> Log document & 5-day follow-up', entity: 'quotations', trigger: 'on_status_change', condition: "status = 'sent'", action: 'Log document shared activity and create follow-up task' },
  { key: 'opp_negotiation', name: 'Opportunity in negotiation -> Executive check-in task', entity: 'opportunities', trigger: 'on_status_change', condition: "stage = 'negotiation'", action: 'Create commercial negotiation & discount review task' },
  { key: 'opp_won', name: 'Opportunity won -> Create project kickoff task', entity: 'opportunities', trigger: 'on_status_change', condition: "stage = 'won'", action: 'Create delivery onboarding & kickoff task for project team' },
  { key: 'invoice_overdue', name: 'Invoice overdue -> Create finance collection task', entity: 'invoices', trigger: 'scheduled', condition: "status = 'overdue' AND balance > 0", action: 'Create GST receivables collection follow-up task' },
  { key: 'ticket_created', name: 'Support ticket created -> Create resolution task', entity: 'tickets', trigger: 'on_create', condition: "status = 'open'", action: 'Create SLA-tracked support resolution task for agent' },
  { key: 'sla_nearing_breach', name: 'SLA nearing breach -> Create L2 escalation task', entity: 'tickets', trigger: 'scheduled', condition: "sla_breached = true AND status NOT IN ('resolved','closed')", action: 'Create urgent L2 escalation task and notify manager' },
  { key: 'amc_nearing_expiry', name: 'AMC nearing expiry -> Create renewal task', entity: 'contracts', trigger: 'scheduled', condition: "status = 'active' AND end_on <= CURRENT_DATE + 30", action: 'Create AMC renewal outreach task 30 days ahead' },
  { key: 'milestone_delayed', name: 'Project milestone delayed -> Create escalation task', entity: 'projects', trigger: 'scheduled', condition: "status = 'in_progress' AND due_on < CURRENT_DATE", action: 'Create delivery milestone recovery escalation task' },
];

/* =========================== REPORTS & ANALYTICS (SQL-RECONCILED) =========================== */
router.get(
  '/productivity/reports',
  requirePermission('reports:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const canSeeAll = can(req.ctx.permissions, 'tasks:view_all') || can(req.ctx.permissions, 'tasks:view_team');
    const taskScope = canSeeAll ? '' : 'AND tk.owner_id = $2';
    const taskParams = canSeeAll ? [t] : [t, req.ctx.userId];

    const [
      taskTotals,
      tasksByPriority,
      tasksByCategory,
      tasksByEmployee,
      recurringStats,
      activityTotals,
      activitiesByEmployee,
      activitiesByType,
      leadAllocSummary,
      leadsByOwner,
      leadsBySource,
      leadsByMethod,
      transferReasons,
      avgTiming,
    ] = await Promise.all([
      one<any>(
        `SELECT
           COUNT(*)::int AS total_created,
           COUNT(*) FILTER (WHERE tk.status = 'completed')::int AS completed,
           COUNT(*) FILTER (WHERE tk.status IN ('open','in_progress','waiting','blocked'))::int AS pending,
           COUNT(*) FILTER (WHERE tk.status IN ('open','in_progress','waiting','blocked') AND tk.due_date < now())::int AS overdue,
           COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (tk.completed_at - tk.created_at)) / 3600.0) FILTER (WHERE tk.completed_at IS NOT NULL)::numeric, 1), 0)::float AS avg_completion_hours,
           COALESCE(SUM(tk.estimated_hours), 0)::float AS total_estimated_hours,
           COALESCE(SUM(tk.actual_hours), 0)::float AS total_actual_hours
         FROM tasks tk
        WHERE tk.tenant_id = $1 AND tk.is_template = false ${taskScope}`,
        taskParams,
      ),
      query<any>(
        `SELECT tk.priority, COUNT(*)::int AS count,
                COUNT(*) FILTER (WHERE tk.status = 'completed')::int AS completed,
                COUNT(*) FILTER (WHERE tk.status NOT IN ('completed','cancelled') AND tk.due_date < now())::int AS overdue
           FROM tasks tk
          WHERE tk.tenant_id = $1 AND tk.is_template = false ${taskScope}
          GROUP BY tk.priority ORDER BY count DESC`,
        taskParams,
      ),
      query<any>(
        `SELECT tk.category, COUNT(*)::int AS count,
                COUNT(*) FILTER (WHERE tk.status = 'completed')::int AS completed
           FROM tasks tk
          WHERE tk.tenant_id = $1 AND tk.is_template = false ${taskScope}
          GROUP BY tk.category ORDER BY count DESC`,
        taskParams,
      ),
      query<any>(
        `SELECT u.id AS user_id, u.full_name,
                COUNT(tk.id)::int AS total_tasks,
                COUNT(tk.id) FILTER (WHERE tk.status = 'completed')::int AS completed_tasks,
                COUNT(tk.id) FILTER (WHERE tk.status IN ('open','in_progress','waiting','blocked'))::int AS pending_tasks,
                COUNT(tk.id) FILTER (WHERE tk.status IN ('open','in_progress','waiting','blocked') AND tk.due_date < now())::int AS overdue_tasks,
                COALESCE(SUM(tk.actual_hours), 0)::float AS logged_hours
           FROM tenant_users tu
           JOIN users u ON u.id = tu.user_id
           LEFT JOIN tasks tk ON tk.tenant_id = tu.tenant_id AND tk.owner_id = u.id AND tk.is_template = false
          WHERE tu.tenant_id = $1 AND tu.status = 'active' ${canSeeAll ? '' : 'AND u.id = $2'}
          GROUP BY u.id, u.full_name
          ORDER BY total_tasks DESC, u.full_name ASC`,
        taskParams,
      ),
      one<any>(
        `SELECT COUNT(*)::int AS total_rules,
                COUNT(*) FILTER (WHERE is_active = true)::int AS active_rules,
                (SELECT COUNT(*)::int FROM tasks WHERE tenant_id = $1 AND recurrence_rule_id IS NOT NULL) AS generated_tasks
           FROM task_recurrence_rules WHERE tenant_id = $1`,
        [t],
      ),
      one<any>(
        `SELECT
           COUNT(*)::int AS total_activities,
           COUNT(*) FILTER (WHERE type = 'call')::int AS calls,
           COUNT(*) FILTER (WHERE type = 'meeting')::int AS meetings,
           COUNT(*) FILTER (WHERE type IN ('email','whatsapp'))::int AS email_whatsapp,
           COUNT(*) FILTER (WHERE type IN ('demo','site_visit'))::int AS demos_visits,
           COUNT(*) FILTER (WHERE status = 'done')::int AS completed,
           COUNT(*) FILTER (WHERE next_follow_up_at IS NOT NULL)::int AS with_followup,
           COALESCE(SUM(duration_mins), 0)::int AS total_duration_mins
         FROM activities WHERE tenant_id = $1`,
        [t],
      ),
      query<any>(
        `SELECT u.id AS user_id, u.full_name,
                COUNT(a.id)::int AS total,
                COUNT(a.id) FILTER (WHERE a.type = 'call')::int AS calls,
                COUNT(a.id) FILTER (WHERE a.type IN ('meeting','demo'))::int AS meetings_demos,
                COUNT(a.id) FILTER (WHERE a.type IN ('email','whatsapp'))::int AS email_whatsapp,
                COUNT(a.id) FILTER (WHERE a.status = 'done')::int AS completed
           FROM tenant_users tu
           JOIN users u ON u.id = tu.user_id
           LEFT JOIN activities a ON a.tenant_id = tu.tenant_id AND a.owner_id = u.id
          WHERE tu.tenant_id = $1 AND tu.status = 'active'
          GROUP BY u.id, u.full_name
          ORDER BY total DESC, u.full_name ASC`,
        [t],
      ),
      query<any>(
        `SELECT type, COUNT(*)::int AS count, COUNT(*) FILTER (WHERE status = 'done')::int AS completed
           FROM activities WHERE tenant_id = $1
          GROUP BY type ORDER BY count DESC`,
        [t],
      ),
      one<any>(
        `SELECT
           COUNT(*)::int AS total_leads,
           COUNT(*) FILTER (WHERE owner_id IS NOT NULL)::int AS allocated_leads,
           COUNT(*) FILTER (WHERE owner_id IS NULL AND status NOT IN ('converted','disqualified'))::int AS unallocated_leads,
           COUNT(*) FILTER (WHERE status = 'converted')::int AS converted_leads,
           (SELECT COUNT(*)::int FROM lead_transfer_requests WHERE tenant_id = $1 AND status IN ('executed','rolled_back')) AS total_transfers,
           (SELECT COUNT(*)::int FROM lead_allocation_batches WHERE tenant_id = $1) AS total_batches
         FROM leads WHERE tenant_id = $1`,
        [t],
      ),
      query<any>(
        `SELECT u.id AS user_id, u.full_name,
                COALESCE(w.max_active_leads, 30) AS max_active_leads,
                COALESCE(w.weight, 10) AS weight,
                COUNT(l.id) FILTER (WHERE l.status NOT IN ('converted','disqualified'))::int AS active_leads,
                COUNT(l.id) FILTER (WHERE l.status = 'converted')::int AS converted_leads,
                (SELECT COUNT(*)::int FROM lead_ownership_history h WHERE h.tenant_id = $1 AND h.to_owner_id = u.id AND h.action IN ('transfer','bulk_transfer')) AS transfers_in,
                (SELECT COUNT(*)::int FROM lead_ownership_history h WHERE h.tenant_id = $1 AND h.from_owner_id = u.id AND h.action IN ('transfer','bulk_transfer')) AS transfers_out
           FROM tenant_users tu
           JOIN users u ON u.id = tu.user_id
           LEFT JOIN lead_allocation_weights w ON w.tenant_id = tu.tenant_id AND w.user_id = u.id
           LEFT JOIN leads l ON l.tenant_id = tu.tenant_id AND l.owner_id = u.id
          WHERE tu.tenant_id = $1 AND tu.status = 'active'
          GROUP BY u.id, u.full_name, w.max_active_leads, w.weight
          ORDER BY active_leads DESC, u.full_name ASC`,
        [t],
      ),
      query<any>(
        `SELECT COALESCE(source, 'unknown') AS source,
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE owner_id IS NOT NULL)::int AS allocated,
                COUNT(*) FILTER (WHERE status = 'converted')::int AS converted
           FROM leads WHERE tenant_id = $1
          GROUP BY source ORDER BY total DESC`,
        [t],
      ),
      query<any>(
        `SELECT la.assignment_type AS method,
                COUNT(DISTINCT la.lead_id)::int AS leads_count,
                COUNT(DISTINCT la.lead_id) FILTER (WHERE l.status = 'converted')::int AS converted_count
           FROM lead_assignments la
           JOIN leads l ON l.id = la.lead_id
          WHERE la.tenant_id = $1 AND la.is_current = true
          GROUP BY la.assignment_type ORDER BY leads_count DESC`,
        [t],
      ),
      query<any>(
        `SELECT reason, COUNT(*)::int AS count
           FROM lead_transfer_requests
          WHERE tenant_id = $1
          GROUP BY reason ORDER BY count DESC LIMIT 10`,
        [t],
      ),
      one<any>(
        `SELECT
           COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (la.assigned_at - l.created_at)) / 3600.0) FILTER (WHERE la.assigned_at >= l.created_at)::numeric, 1), 0)::float AS avg_hours_to_assign,
           COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (fa.first_contact - la.assigned_at)) / 3600.0) FILTER (WHERE fa.first_contact >= la.assigned_at)::numeric, 1), 0)::float AS avg_hours_to_first_contact
         FROM leads l
         LEFT JOIN LATERAL (
           SELECT assigned_at FROM lead_assignments WHERE tenant_id = $1 AND lead_id = l.id ORDER BY assigned_at ASC LIMIT 1
         ) la ON true
         LEFT JOIN LATERAL (
           SELECT MIN(created_at) AS first_contact FROM activities WHERE tenant_id = $1 AND lead_id = l.id AND type IN ('call','email','whatsapp','meeting','demo')
         ) fa ON true
        WHERE l.tenant_id = $1`,
        [t],
      ),
    ]);

    res.json({
      data: {
        tasks: {
          totals: taskTotals,
          byPriority: tasksByPriority,
          byCategory: tasksByCategory,
          byEmployee: tasksByEmployee,
          recurring: recurringStats,
        },
        activities: {
          totals: activityTotals,
          byEmployee: activitiesByEmployee,
          byType: activitiesByType,
        },
        leadAllocation: {
          summary: leadAllocSummary,
          byOwner: leadsByOwner.map((r: any) => ({
            ...r,
            utilization_pct: Math.min(100, Math.round((Number(r.active_leads) / Math.max(1, Number(r.max_active_leads))) * 100)),
          })),
          bySource: leadsBySource,
          byMethod: leadsByMethod,
          transferReasons,
          timing: avgTiming,
        },
      },
    });
  }),
);

/* =========================== MODULE SETTINGS =========================== */
router.get(
  '/productivity/settings',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    let settings = await one<any>('SELECT * FROM productivity_settings WHERE tenant_id = $1', [req.ctx.tenantId]);
    if (!settings) {
      settings = await one<any>(
        `INSERT INTO productivity_settings (tenant_id, timezone) VALUES ($1, 'Asia/Kolkata') RETURNING *`,
        [req.ctx.tenantId],
      );
    }
    res.json({ data: settings });
  }),
);

router.patch(
  '/productivity/settings',
  requirePermission('workflows:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      timezone: z.string().trim().min(2).max(64).optional(),
      reassign_open_tasks_policy: z.enum(['always', 'optional', 'never']).optional(),
      require_transfer_approval: z.boolean().optional(),
      allow_rep_single_assign: z.boolean().optional(),
      neglected_lead_days: z.coerce.number().int().min(1).max(60).optional(),
      overdue_escalation_hours: z.coerce.number().int().min(1).max(720).optional(),
      outlook_sync_config: z.record(z.string(), z.unknown()).optional(),
      notification_prefs: z.record(z.string(), z.unknown()).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid settings payload');
    const d = parsed.data;

    await query(
      `INSERT INTO productivity_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
      [req.ctx.tenantId],
    );

    const updated = await one(
      `UPDATE productivity_settings
          SET timezone = COALESCE($2, timezone),
              reassign_open_tasks_policy = COALESCE($3, reassign_open_tasks_policy),
              require_transfer_approval = COALESCE($4, require_transfer_approval),
              allow_rep_single_assign = COALESCE($5, allow_rep_single_assign),
              neglected_lead_days = COALESCE($6, neglected_lead_days),
              overdue_escalation_hours = COALESCE($7, overdue_escalation_hours),
              outlook_sync_config = COALESCE($8::jsonb, outlook_sync_config),
              notification_prefs = COALESCE($9::jsonb, notification_prefs),
              updated_by = $10,
              updated_at = now()
        WHERE tenant_id = $1
        RETURNING *`,
      [
        req.ctx.tenantId,
        d.timezone ?? null,
        d.reassign_open_tasks_policy ?? null,
        d.require_transfer_approval !== undefined ? d.require_transfer_approval : null,
        d.allow_rep_single_assign !== undefined ? d.allow_rep_single_assign : null,
        d.neglected_lead_days ?? null,
        d.overdue_escalation_hours ?? null,
        d.outlook_sync_config ? JSON.stringify(d.outlook_sync_config) : null,
        d.notification_prefs ? JSON.stringify(d.notification_prefs) : null,
        req.ctx.userId,
      ],
    );

    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'productivity_settings', entityId: updated?.id, action: 'update',
      summary: 'Updated Tasks, Activities & Lead Allocation module settings',
      changes: d,
    });
    res.json({ data: updated });
  }),
);

/* =========================== AUTOMATION ENGINE & ESCALATIONS =========================== */
router.get(
  '/productivity/automation',
  requirePermission('workflows:read'),
  asyncHandler(async (req, res) => {
    const [workflows, runs] = await Promise.all([
      query('SELECT * FROM workflows WHERE tenant_id = $1 ORDER BY created_at DESC', [req.ctx.tenantId]),
      query('SELECT * FROM productivity_automation_runs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 40', [req.ctx.tenantId]),
    ]);
    res.json({ data: { workflows, runs, catalog: AUTOMATION_CATALOG } });
  }),
);

router.post(
  '/productivity/automation/seed-defaults',
  requirePermission('workflows:write'),
  asyncHandler(async (req, res) => {
    const existing = await query<{ name: string }>('SELECT name FROM workflows WHERE tenant_id = $1', [req.ctx.tenantId]);
    const existingNames = new Set(existing.map((e) => e.name.toLowerCase()));
    let created = 0;
    for (const item of AUTOMATION_CATALOG) {
      if (existingNames.has(item.name.toLowerCase())) continue;
      await query(
        `INSERT INTO workflows (tenant_id, name, entity, trigger, condition, action, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,true)`,
        [req.ctx.tenantId, item.name, item.entity, item.trigger, item.condition, item.action],
      );
      created++;
    }
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'workflows', action: 'seed_defaults',
      summary: `Activated ${created} standard FLO360 productivity automation rule(s)`,
    });
    res.status(201).json({ data: { created } });
  }),
);

router.post(
  '/productivity/automation/:id/run',
  requirePermission('workflows:write'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const wf = await one<any>('SELECT * FROM workflows WHERE tenant_id = $1 AND id = $2', [t, req.params.id]);
    if (!wf) throw notFound('Automation workflow not found');

    const result = await withTransaction(async (client) => {
      let createdTasks = 0;
      const entity = String(wf.entity).toLowerCase();
      const todayKey = new Date().toISOString().slice(0, 10);

      if (entity === 'invoices') {
        const overdueInvs = await client.query<any>(
          `SELECT i.id, i.code, i.account_id, i.balance, a.legal_name, a.owner_id
             FROM invoices i LEFT JOIN accounts a ON a.id = i.account_id
            WHERE i.tenant_id = $1 AND i.status = 'overdue' AND i.balance > 0 LIMIT 10`,
          [t],
        );
        for (const inv of overdueInvs.rows) {
          const idem = `wf:${wf.id}:inv:${inv.id}:${todayKey}`;
          const exists = await client.query('SELECT id FROM productivity_automation_runs WHERE tenant_id = $1 AND idempotency_key = $2', [t, idem]);
          if (exists.rows[0]) continue;
          const code = await nextCode(t, 'task', client);
          await client.query(
            `INSERT INTO tasks (tenant_id, code, title, description, category, task_type, priority, status, start_date, due_date, created_by, owner_id, account_id, source_origin)
             VALUES ($1,$2,$3,$4,'finance','collection','high','open',now(),now() + interval '2 days',$5,$6,$7,'system')`,
            [t, code, `Collect overdue invoice ${inv.code} — ${inv.legal_name ?? 'Account'}`, `Automated by workflow "${wf.name}". Balance ₹${Number(inv.balance).toLocaleString('en-IN')}.`, req.ctx.userId, inv.owner_id ?? req.ctx.userId, inv.account_id],
          );
          await client.query(
            `INSERT INTO productivity_automation_runs (tenant_id, workflow_id, trigger_key, idempotency_key, entity_type, entity_id, status, result_summary)
             VALUES ($1,$2,'invoice_overdue',$3,'invoice',$4,'executed',$5)`,
            [t, wf.id, idem, inv.id, `Created collection task ${code}`],
          );
          createdTasks++;
        }
      } else if (entity === 'contracts') {
        const expiring = await client.query<any>(
          `SELECT c.id, c.code, c.account_id, c.end_on, a.legal_name, a.owner_id
             FROM contracts c LEFT JOIN accounts a ON a.id = c.account_id
            WHERE c.tenant_id = $1 AND c.status = 'active' AND c.end_on <= CURRENT_DATE + 45 LIMIT 10`,
          [t],
        );
        for (const c of expiring.rows) {
          const idem = `wf:${wf.id}:amc:${c.id}:${todayKey}`;
          const exists = await client.query('SELECT id FROM productivity_automation_runs WHERE tenant_id = $1 AND idempotency_key = $2', [t, idem]);
          if (exists.rows[0]) continue;
          const code = await nextCode(t, 'task', client);
          await client.query(
            `INSERT INTO tasks (tenant_id, code, title, description, category, task_type, priority, status, start_date, due_date, created_by, owner_id, account_id, source_origin)
             VALUES ($1,$2,$3,$4,'customer','renewal','high','open',now(),now() + interval '5 days',$5,$6,$7,'system')`,
            [t, code, `AMC renewal outreach ${c.code} — ${c.legal_name ?? 'Account'}`, `Automated by workflow "${wf.name}". Expires on ${c.end_on}.`, req.ctx.userId, c.owner_id ?? req.ctx.userId, c.account_id],
          );
          await client.query(
            `INSERT INTO productivity_automation_runs (tenant_id, workflow_id, trigger_key, idempotency_key, entity_type, entity_id, status, result_summary)
             VALUES ($1,$2,'amc_nearing_expiry',$3,'contract',$4,'executed',$5)`,
            [t, wf.id, idem, c.id, `Created renewal task ${code}`],
          );
          createdTasks++;
        }
      } else if (entity === 'tickets') {
        const urgentTickets = await client.query<any>(
          `SELECT id, code, subject, owner_id, account_id FROM tickets
            WHERE tenant_id = $1 AND status NOT IN ('resolved','closed') AND (sla_breached = true OR priority = 'critical') LIMIT 10`,
          [t],
        );
        for (const tk of urgentTickets.rows) {
          const idem = `wf:${wf.id}:tkt:${tk.id}:${todayKey}`;
          const exists = await client.query('SELECT id FROM productivity_automation_runs WHERE tenant_id = $1 AND idempotency_key = $2', [t, idem]);
          if (exists.rows[0]) continue;
          const code = await nextCode(t, 'task', client);
          await client.query(
            `INSERT INTO tasks (tenant_id, code, title, description, category, task_type, priority, status, start_date, due_date, created_by, owner_id, account_id, ticket_id, source_origin)
             VALUES ($1,$2,$3,$4,'support','escalation','urgent','open',now(),now() + interval '4 hours',$5,$6,$7,$8,'system')`,
            [t, code, `SLA escalation: ${tk.code} — ${tk.subject}`, `Automated by workflow "${wf.name}".`, req.ctx.userId, tk.owner_id ?? req.ctx.userId, tk.account_id, tk.id],
          );
          await client.query(
            `INSERT INTO productivity_automation_runs (tenant_id, workflow_id, trigger_key, idempotency_key, entity_type, entity_id, status, result_summary)
             VALUES ($1,$2,'sla_nearing_breach',$3,'ticket',$4,'executed',$5)`,
            [t, wf.id, idem, tk.id, `Created escalation task ${code}`],
          );
          createdTasks++;
        }
      } else {
        // Leads / opportunities / generic sweep: create follow-up tasks for active unfollowed records
        const openLeads = await client.query<any>(
          `SELECT id, code, subject, owner_id FROM leads
            WHERE tenant_id = $1 AND status IN ('new','assigned','qualified')
              AND NOT EXISTS (SELECT 1 FROM tasks tk WHERE tk.tenant_id = $1 AND tk.lead_id = leads.id AND tk.status IN ('open','in_progress'))
            LIMIT 5`,
          [t],
        );
        for (const ld of openLeads.rows) {
          const idem = `wf:${wf.id}:lead:${ld.id}:${todayKey}`;
          const exists = await client.query('SELECT id FROM productivity_automation_runs WHERE tenant_id = $1 AND idempotency_key = $2', [t, idem]);
          if (exists.rows[0]) continue;
          const code = await nextCode(t, 'task', client);
          await client.query(
            `INSERT INTO tasks (tenant_id, code, title, description, category, task_type, priority, status, start_date, due_date, created_by, owner_id, lead_id, source_origin)
             VALUES ($1,$2,$3,$4,'sales','lead_followup','high','open',now(),now() + interval '1 day',$5,$6,$7,'system')`,
            [t, code, `Follow-up lead ${ld.code}: ${ld.subject}`, `Automated by workflow "${wf.name}".`, req.ctx.userId, ld.owner_id ?? req.ctx.userId, ld.id],
          );
          await client.query(
            `INSERT INTO productivity_automation_runs (tenant_id, workflow_id, trigger_key, idempotency_key, entity_type, entity_id, status, result_summary)
             VALUES ($1,$2,'lead_followup',$3,'lead',$4,'executed',$5)`,
            [t, wf.id, idem, ld.id, `Created follow-up task ${code}`],
          );
          createdTasks++;
        }
      }

      await client.query(
        'UPDATE workflows SET runs = runs + 1, last_run_at = now() WHERE tenant_id = $1 AND id = $2',
        [t, wf.id],
      );
      if (createdTasks === 0) {
        await client.query(
          `INSERT INTO productivity_automation_runs (tenant_id, workflow_id, trigger_key, status, result_summary)
           VALUES ($1,$2,$3,'skipped','No eligible unexecuted records found today (idempotent check)')`,
          [t, wf.id, wf.entity],
        );
      }
      return { workflowId: wf.id, createdTasks };
    });

    res.json({ data: result });
  }),
);

router.post(
  '/productivity/escalations/run',
  requirePermission('workflows:write'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const overdueTasks = await query<any>(
      `SELECT tk.id, tk.code, tk.title, tk.owner_id, tk.reviewer_id, tk.due_date, u.full_name AS owner_name
         FROM tasks tk
         LEFT JOIN users u ON u.id = tk.owner_id
        WHERE tk.tenant_id = $1
          AND tk.is_template = false
          AND tk.status IN ('open','in_progress','waiting','blocked')
          AND tk.due_date < now()
          AND (tk.escalated_at IS NULL OR tk.escalated_at < now() - interval '24 hours')
        LIMIT 25`,
      [t],
    );

    let escalated = 0;
    for (const tk of overdueTasks) {
      await query('UPDATE tasks SET escalated_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2', [t, tk.id]);
      const targetUser = tk.reviewer_id ?? req.ctx.userId;
      await notify(
        t, targetUser, `Overdue task escalation: ${tk.code}`,
        `"${tk.title}" assigned to ${tk.owner_name ?? 'Unassigned'} is past due.`,
        '/tasks', 'danger',
      );
      escalated++;
    }
    res.json({ data: { escalated } });
  }),
);

/* =========================== AI PRODUCTIVITY ASSISTANT =========================== */
router.get(
  '/productivity/ai/briefing',
  requirePermission('tasks:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const settings = await one<{ neglected_lead_days: number }>('SELECT neglected_lead_days FROM productivity_settings WHERE tenant_id = $1', [t]);
    const neglectedDays = Number(settings?.neglected_lead_days) || 5;

    const [myTodayTasks, overdueTasks, neglectedLeads, workload] = await Promise.all([
      query<any>(
        `SELECT id, code, title, priority, status, due_date, category
           FROM tasks
          WHERE tenant_id = $1 AND is_template = false
            AND owner_id = $2
            AND status IN ('open','in_progress','waiting','blocked')
          ORDER BY CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END, due_date ASC NULLS LAST
          LIMIT 8`,
        [t, req.ctx.userId],
      ),
      query<any>(
        `SELECT tk.id, tk.code, tk.title, tk.priority, tk.due_date, u.full_name AS owner_name
           FROM tasks tk LEFT JOIN users u ON u.id = tk.owner_id
          WHERE tk.tenant_id = $1 AND tk.is_template = false
            AND tk.status IN ('open','in_progress','waiting','blocked')
            AND tk.due_date < now()
          ORDER BY tk.due_date ASC LIMIT 8`,
        [t],
      ),
      query<any>(
        `SELECT l.id, l.code, l.subject, l.company_name, l.status, l.score, u.full_name AS owner_name,
                COALESCE(MAX(a.created_at), l.created_at) AS last_touch_at
           FROM leads l
           LEFT JOIN users u ON u.id = l.owner_id
           LEFT JOIN activities a ON a.tenant_id = l.tenant_id AND a.lead_id = l.id
          WHERE l.tenant_id = $1 AND l.status NOT IN ('converted','disqualified')
          GROUP BY l.id, u.full_name
          HAVING COALESCE(MAX(a.created_at), l.created_at) < now() - ($2 || ' days')::interval
          ORDER BY l.score DESC, last_touch_at ASC
          LIMIT 8`,
        [t, String(neglectedDays)],
      ),
      query<any>(
        `SELECT u.id AS user_id, u.full_name,
                COALESCE(w.max_active_leads, 30) AS max_active_leads,
                (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = $1 AND l.owner_id = u.id AND l.status NOT IN ('converted','disqualified')) AS active_leads,
                (SELECT COUNT(*)::int FROM tasks tk WHERE tk.tenant_id = $1 AND tk.owner_id = u.id AND tk.status IN ('open','in_progress','waiting','blocked') AND tk.is_template = false) AS open_tasks
           FROM tenant_users tu
           JOIN users u ON u.id = tu.user_id
           LEFT JOIN lead_allocation_weights w ON w.tenant_id = tu.tenant_id AND w.user_id = u.id
          WHERE tu.tenant_id = $1 AND tu.status = 'active' AND u.status = 'active'`,
        [t],
      ),
    ]);

    const sortedByLoad = [...workload].sort((a, b) => (b.active_leads + b.open_tasks) - (a.active_leads + a.open_tasks));
    const overloaded = sortedByLoad.filter((w) => w.active_leads >= Math.round(w.max_active_leads * 0.75) || w.open_tasks >= 6);
    const underloaded = [...workload].sort((a, b) => (a.active_leads + a.open_tasks) - (b.active_leads + b.open_tasks)).slice(0, 2);

    const balancingRecommendations: string[] = [];
    if (overloaded.length > 0 && underloaded.length > 0 && overloaded[0].user_id !== underloaded[0].user_id) {
      balancingRecommendations.push(
        `Consider rebalancing leads/tasks from ${overloaded[0].full_name} (${overloaded[0].active_leads} active leads, ${overloaded[0].open_tasks} open tasks) to ${underloaded[0].full_name} (${underloaded[0].active_leads} active leads, ${underloaded[0].open_tasks} open tasks).`,
      );
    } else if (workload.length > 1) {
      balancingRecommendations.push('Team workload is balanced across active employees within configured lead capacity thresholds.');
    }

    res.json({
      data: {
        geminiConfigured: isAiConfigured(),
        myTodayTasks,
        overdueTasks,
        neglectedLeads,
        neglectedThresholdDays: neglectedDays,
        balancingRecommendations,
      },
    });
  }),
);

router.post(
  '/productivity/ai/meeting-to-tasks',
  requirePermission('ai:use'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      notes: z.string().trim().min(15, 'Enter at least 15 characters of meeting or call notes').max(6000),
      lead_id: z.string().uuid().optional().nullable(),
      account_id: z.string().uuid().optional().nullable(),
      opportunity_id: z.string().uuid().optional().nullable(),
      autoCreateTasks: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid meeting notes');
    const d = parsed.data;

    const responseSchema: Schema = {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        recommendedFollowUpDays: { type: Type.INTEGER },
        recommendedNextAction: { type: Type.STRING },
        tasks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              category: { type: Type.STRING },
              priority: { type: Type.STRING },
              dueInDays: { type: Type.INTEGER },
            },
            required: ['title', 'category', 'priority', 'dueInDays'],
          },
        },
      },
      required: ['summary', 'recommendedFollowUpDays', 'recommendedNextAction', 'tasks'],
    };

    const aiResult = await generateAiJson<{
      summary: string;
      recommendedFollowUpDays: number;
      recommendedNextAction: string;
      tasks: Array<{ title: string; description?: string; category: string; priority: string; dueInDays: number }>;
    }>({
      ctx: req.ctx,
      feature: 'productivity_meeting_to_tasks',
      agentKey: 'copilot',
      systemInstruction:
        'You are flo, the FLO360 CRM Productivity AI. Summarize the provided meeting/call notes into a crisp executive summary, recommend a follow-up cadence in days, and extract 2 to 5 concrete actionable CRM tasks. Use category from [sales, customer, project, support, finance, marketing, internal] and priority from [low, normal, high, urgent].',
      userPrompt: `Meeting / Call Notes:\n${d.notes}`,
      responseSchema,
    });

    const createdTasks: any[] = [];
    if (d.autoCreateTasks && can(req.ctx.permissions, 'tasks:write')) {
      const validCats = new Set(['sales', 'customer', 'project', 'support', 'finance', 'marketing', 'internal']);
      const validPrios = new Set(['low', 'normal', 'high', 'urgent']);
      for (const item of (aiResult.data.tasks ?? []).slice(0, 5)) {
        const code = await nextCode(req.ctx.tenantId, 'task');
        const due = new Date(Date.now() + Math.max(1, Number(item.dueInDays) || 2) * 86400_000).toISOString();
        const tk = await one(
          `INSERT INTO tasks
             (tenant_id, code, title, description, category, task_type, priority, status,
              start_date, due_date, created_by, owner_id, lead_id, account_id, opportunity_id, source_origin)
           VALUES ($1,$2,$3,$4,$5,'ai_extracted',$6,'open',now(),$7,$8,$8,$9,$10,$11,'ai')
           RETURNING *`,
          [
            req.ctx.tenantId, code, String(item.title).slice(0, 220),
            item.description ?? aiResult.data.summary,
            validCats.has(item.category) ? item.category : 'sales',
            validPrios.has(item.priority) ? item.priority : 'normal',
            due, req.ctx.userId, d.lead_id ?? null, d.account_id ?? null, d.opportunity_id ?? null,
          ],
        );
        if (tk) createdTasks.push(tk);
      }
    }

    res.json({
      data: {
        ...aiResult.data,
        createdTasks,
        usage: aiResult.usage,
      },
    });
  }),
);

export default router;
