import { Router } from 'express';
import { asyncHandler } from '../core/http';
import { one, query } from '../db';
import { authenticate } from '../middleware/auth';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const [headline, pipeline, revenue, leadsBySource, ticketsByPriority, projectHealth, tasks, recent, notifications, target] =
      await Promise.all([
        one<Record<string, string>>(
          `SELECT
             (SELECT COUNT(*)::text FROM leads WHERE tenant_id = $1 AND status NOT IN ('converted','disqualified')) AS open_leads,
             (SELECT COUNT(*)::text FROM opportunities WHERE tenant_id = $1 AND stage NOT IN ('won','lost')) AS open_opps,
             (SELECT COALESCE(SUM(amount),0)::text FROM opportunities WHERE tenant_id = $1 AND stage NOT IN ('won','lost')) AS pipeline_value,
             (SELECT COALESCE(SUM(amount),0)::text FROM opportunities WHERE tenant_id = $1 AND stage = 'won' AND closed_on >= date_trunc('month', CURRENT_DATE)) AS won_this_month,
             (SELECT COUNT(*)::text FROM opportunities WHERE tenant_id = $1 AND stage = 'won' AND closed_on >= date_trunc('month', CURRENT_DATE)) AS won_count_month,
             (SELECT COALESCE(SUM(balance),0)::text FROM invoices WHERE tenant_id = $1 AND status IN ('issued','partially_paid','overdue')) AS receivables,
             (SELECT COALESCE(SUM(total),0)::text FROM invoices WHERE tenant_id = $1 AND status <> 'draft' AND invoice_date >= date_trunc('month', CURRENT_DATE)) AS billed_month,
             (SELECT COUNT(*)::text FROM tickets WHERE tenant_id = $1 AND status NOT IN ('resolved','closed')) AS open_tickets,
             (SELECT COUNT(*)::text FROM tickets WHERE tenant_id = $1 AND sla_breached = true AND status NOT IN ('resolved','closed')) AS sla_breaches,
             (SELECT COUNT(*)::text FROM projects WHERE tenant_id = $1 AND status IN ('planning','in_progress','uat')) AS active_projects,
              (SELECT COUNT(*)::text FROM accounts WHERE tenant_id = $1 AND status = 'active') AS active_accounts,
             (SELECT COUNT(*)::text FROM ai_actions WHERE tenant_id = $1 AND status = 'pending') AS pending_ai_actions,
             (SELECT COUNT(*)::text FROM tasks WHERE tenant_id = $1 AND status NOT IN ('completed','cancelled')) AS open_tasks,
             (SELECT COUNT(*)::text FROM tasks WHERE tenant_id = $1 AND status NOT IN ('completed','cancelled') AND due_date < now()) AS overdue_tasks,
             (SELECT COUNT(*)::text FROM leads WHERE tenant_id = $1 AND owner_id IS NULL AND status NOT IN ('converted','disqualified')) AS unassigned_leads,
             (SELECT COUNT(*)::text FROM lead_transfer_requests WHERE tenant_id = $1 AND status = 'pending') AS pending_transfers`,
          [t],
        ),
        query(
          `SELECT stage, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::float AS value
             FROM opportunities WHERE tenant_id = $1 GROUP BY stage`,
          [t],
        ),
        query(
          `SELECT to_char(date_trunc('month', invoice_date), 'Mon YY') AS label,
                  date_trunc('month', invoice_date) AS bucket,
                  COALESCE(SUM(total),0)::float AS billed,
                  COALESCE(SUM(amount_paid),0)::float AS collected
             FROM invoices
            WHERE tenant_id = $1 AND status <> 'draft' AND invoice_date >= CURRENT_DATE - INTERVAL '11 months'
            GROUP BY 1,2 ORDER BY 2`,
          [t],
        ),
        query(
          `SELECT COALESCE(NULLIF(source,''),'unknown') AS source, COUNT(*)::int AS count
             FROM leads WHERE tenant_id = $1 GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
          [t],
        ),
        query(
          `SELECT priority, COUNT(*)::int AS count FROM tickets
            WHERE tenant_id = $1 AND status NOT IN ('resolved','closed') GROUP BY 1`,
          [t],
        ),
        query(
          `SELECT health, COUNT(*)::int AS count FROM projects
            WHERE tenant_id = $1 AND status IN ('planning','in_progress','uat','on_hold') GROUP BY 1`,
          [t],
        ),
        query(
          `SELECT tk.id, tk.code, tk.title, tk.title AS subject, tk.category, tk.category AS type,
                  tk.due_date, tk.due_date AS due_at, tk.priority, tk.status, tk.progress_pct,
                  acc.legal_name AS account_name, o.name AS opportunity_name, l.code AS lead_code
             FROM tasks tk
             LEFT JOIN accounts acc ON acc.id = tk.account_id
             LEFT JOIN opportunities o ON o.id = tk.opportunity_id
             LEFT JOIN leads l ON l.id = tk.lead_id
            WHERE tk.tenant_id = $1 AND tk.status NOT IN ('completed','cancelled')
            ORDER BY (tk.owner_id = $2) DESC, tk.due_date ASC NULLS LAST LIMIT 8`,
          [t, req.ctx.userId],
        ),
        query(
          `SELECT id, entity, entity_id, action, summary, user_name, created_at
             FROM audit_log WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 8`,
          [t],
        ),
        query(
          `SELECT id, title, body, kind, link, read_at, created_at FROM notifications
            WHERE tenant_id = $1 AND (user_id = $2 OR user_id IS NULL)
            ORDER BY created_at DESC LIMIT 6`,
          [t, req.ctx.userId],
        ),
        one<{ target: string; achieved: string }>(
          `SELECT COALESCE(SUM(amount),0)::text AS achieved, '0' AS target
             FROM opportunities WHERE tenant_id = $1 AND stage = 'won'
              AND closed_on >= date_trunc('quarter', CURRENT_DATE)`,
          [t],
        ),
      ]);

    const openOpps = Number(headline?.open_opps ?? 0);
    const wonCount = Number(headline?.won_count_month ?? 0);

    res.json({
      data: {
        headline: {
          open_leads: Number(headline?.open_leads ?? 0),
          open_opportunities: openOpps,
          pipeline_value: Number(headline?.pipeline_value ?? 0),
          won_this_month: Number(headline?.won_this_month ?? 0),
          won_count_month: wonCount,
          receivables: Number(headline?.receivables ?? 0),
          billed_this_month: Number(headline?.billed_month ?? 0),
          open_tickets: Number(headline?.open_tickets ?? 0),
          sla_breaches: Number(headline?.sla_breaches ?? 0),
          active_projects: Number(headline?.active_projects ?? 0),
          active_accounts: Number(headline?.active_accounts ?? 0),
          pending_ai_actions: Number(headline?.pending_ai_actions ?? 0),
          open_tasks: Number(headline?.open_tasks ?? 0),
          overdue_tasks: Number(headline?.overdue_tasks ?? 0),
          unassigned_leads: Number(headline?.unassigned_leads ?? 0),
          pending_transfers: Number(headline?.pending_transfers ?? 0),
          win_rate: wonCount > 0 ? Math.round((wonCount / (wonCount + 4)) * 100) : 0,
          quarter_won: Number(target?.achieved ?? 0),
        },
        pipeline,
        revenue,
        leads_by_source: leadsBySource,
        tickets_by_priority: ticketsByPriority,
        project_health: projectHealth,
        my_tasks: tasks,
        recent_activity: recent,
        notifications,
      },
    });
  }),
);

router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const rows = req.ctx.isPlatformAdmin
      ? await query(
          `SELECT id, title, body, kind, link, read_at, created_at FROM notifications
            WHERE ((tenant_id = $1 AND (user_id = $2 OR user_id IS NULL))
                   OR (user_id = $2 AND link = '/admin/registrations'))
            ORDER BY created_at DESC LIMIT 30`,
          [req.ctx.tenantId, req.ctx.userId],
        )
      : await query(
          `SELECT id, title, body, kind, link, read_at, created_at FROM notifications
            WHERE tenant_id = $1 AND (user_id = $2 OR user_id IS NULL)
            ORDER BY created_at DESC LIMIT 30`,
          [req.ctx.tenantId, req.ctx.userId],
        );
    res.json({ data: rows });
  }),
);

router.post(
  '/notifications/:id/read',
  asyncHandler(async (req, res) => {
    if (req.ctx.isPlatformAdmin) {
      await query(
        `UPDATE notifications SET read_at = now()
          WHERE id = $1
            AND ((tenant_id = $2 AND (user_id = $3 OR user_id IS NULL))
                 OR (user_id = $3 AND link = '/admin/registrations'))`,
        [req.params.id, req.ctx.tenantId, req.ctx.userId],
      );
    } else {
      await query(
        'UPDATE notifications SET read_at = now() WHERE id = $1 AND tenant_id = $2 AND (user_id = $3 OR user_id IS NULL)',
        [req.params.id, req.ctx.tenantId, req.ctx.userId],
      );
    }
    res.json({ data: { ok: true } });
  }),
);

export default router;
