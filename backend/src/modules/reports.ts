import { Router } from 'express';
import { asyncHandler } from '../core/http';
import { query } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';

const router = Router();
router.use(authenticate);
router.use(requireModule('analytics'));

router.get(
  '/sales',
  requirePermission('reports:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const [byRep, bySource, winLoss, cycle] = await Promise.all([
      query(
        `SELECT COALESCE(u.full_name,'Unassigned') AS rep,
                COUNT(*)::int AS deals,
                COALESCE(SUM(o.amount),0)::float AS pipeline,
                COALESCE(SUM(CASE WHEN o.stage = 'won' THEN o.amount ELSE 0 END),0)::float AS won,
                COUNT(*) FILTER (WHERE o.stage = 'won')::int AS won_count,
                COUNT(*) FILTER (WHERE o.stage = 'lost')::int AS lost_count
           FROM opportunities o LEFT JOIN users u ON u.id = o.owner_id
          WHERE o.tenant_id = $1 GROUP BY 1 ORDER BY won DESC`,
        [t],
      ),
      query(
        `SELECT COALESCE(NULLIF(source,''),'unknown') AS source, COUNT(*)::int AS leads,
                COUNT(*) FILTER (WHERE status = 'converted')::int AS converted,
                COALESCE(SUM(estimated_value),0)::float AS value
           FROM leads WHERE tenant_id = $1 GROUP BY 1 ORDER BY leads DESC`,
        [t],
      ),
      query(
        `SELECT stage, COUNT(*)::int AS count, COALESCE(SUM(amount),0)::float AS value
           FROM opportunities WHERE tenant_id = $1 GROUP BY stage`,
        [t],
      ),
      query(
        `SELECT ROUND(AVG(closed_on - created_on)::numeric, 0)::float AS avg_days,
                COUNT(*)::int AS deals
           FROM (SELECT closed_on, created_at::date AS created_on FROM opportunities
                  WHERE tenant_id = $1 AND stage = 'won') x`,
        [t],
      ),
    ]);
    res.json({ data: { by_rep: byRep, by_source: bySource, funnel: winLoss, cycle } });
  }),
);

router.get(
  '/forecast',
  requirePermission('reports:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT to_char(date_trunc('month', expected_close_on),'Mon YY') AS month,
              date_trunc('month', expected_close_on) AS bucket,
              COALESCE(SUM(amount),0)::float AS gross,
              COALESCE(SUM(amount * probability / 100.0),0)::float AS weighted,
              COUNT(*)::int AS deals
         FROM opportunities
        WHERE tenant_id = $1 AND stage NOT IN ('won','lost') AND expected_close_on IS NOT NULL
        GROUP BY 1,2 ORDER BY 2`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.get(
  '/revenue',
  requirePermission('reports:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const [monthly, byProduct, byAccount] = await Promise.all([
      query(
        `SELECT to_char(date_trunc('month', invoice_date),'Mon YY') AS month,
                date_trunc('month', invoice_date) AS bucket,
                COALESCE(SUM(total),0)::float AS billed,
                COALESCE(SUM(amount_paid),0)::float AS collected,
                COALESCE(SUM(balance),0)::float AS outstanding
           FROM invoices WHERE tenant_id = $1 AND status <> 'draft'
           GROUP BY 1,2 ORDER BY 2`,
        [t],
      ),
      query(
        `SELECT p.category, COALESCE(SUM(ii.line_total),0)::float AS revenue, COUNT(DISTINCT i.id)::int AS invoices
           FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
           LEFT JOIN products p ON p.id = ii.product_id
          WHERE ii.tenant_id = $1 AND i.status <> 'draft'
          GROUP BY 1 ORDER BY revenue DESC`,
        [t],
      ),
      query(
        `SELECT a.legal_name AS account, COALESCE(SUM(i.total),0)::float AS billed,
                COALESCE(SUM(i.balance),0)::float AS outstanding
           FROM invoices i JOIN accounts a ON a.id = i.account_id
          WHERE i.tenant_id = $1 AND i.status <> 'draft'
          GROUP BY 1 ORDER BY billed DESC LIMIT 10`,
        [t],
      ),
    ]);
    res.json({ data: { monthly, by_product: byProduct, top_accounts: byAccount } });
  }),
);

router.get(
  '/projects',
  requirePermission('reports:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const [portfolio, milestoneAging] = await Promise.all([
      query(
        `SELECT p.code, p.name, a.legal_name AS account, p.status, p.progress,
                p.budget::float, p.spent::float,
                CASE WHEN p.budget > 0 THEN ROUND(((p.budget - p.spent)/p.budget*100)::numeric,1)::float ELSE 0 END AS margin_pct,
                p.due_on, (p.due_on - CURRENT_DATE) AS days_left, p.health
           FROM projects p LEFT JOIN accounts a ON a.id = p.account_id
          WHERE p.tenant_id = $1 ORDER BY p.budget DESC`,
        [t],
      ),
      query(
        `SELECT m.phase, COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE m.status = 'done')::int AS done,
                COUNT(*) FILTER (WHERE m.status <> 'done' AND m.due_on < CURRENT_DATE)::int AS overdue
           FROM project_milestones m WHERE m.tenant_id = $1 GROUP BY m.phase`,
        [t],
      ),
    ]);
    res.json({ data: { portfolio, milestone_aging: milestoneAging } });
  }),
);

router.get(
  '/support',
  requirePermission('reports:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const [volume, sla, csat] = await Promise.all([
      query(
        `SELECT to_char(date_trunc('month', created_at),'Mon YY') AS month,
                date_trunc('month', created_at) AS bucket, COUNT(*)::int AS tickets,
                COUNT(*) FILTER (WHERE status IN ('resolved','closed'))::int AS resolved
           FROM tickets WHERE tenant_id = $1 GROUP BY 1,2 ORDER BY 2`,
        [t],
      ),
      query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE sla_breached)::int AS breached,
                ROUND(AVG(EXTRACT(EPOCH FROM (resolved_at - created_at))/3600)::numeric,1)::float AS avg_resolve_hours
           FROM tickets WHERE tenant_id = $1`,
        [t],
      ),
      query(
        `SELECT category, COUNT(*)::int AS count,
                ROUND(AVG(csat)::numeric,2)::float AS avg_csat
           FROM tickets WHERE tenant_id = $1 GROUP BY category`,
        [t],
      ),
    ]);
    res.json({ data: { volume, sla: sla[0], by_category: csat } });
  }),
);

router.get(
  '/marketing',
  requirePermission('reports:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT name, type, status, budget::float, spend::float, revenue::float,
              leads_created, sent, opened, clicked,
              CASE WHEN spend > 0 THEN ROUND(((revenue - spend)/spend*100)::numeric,1)::float ELSE 0 END AS roi_pct
         FROM campaigns WHERE tenant_id = $1 ORDER BY revenue DESC`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.get(
  '/executive',
  requirePermission('reports:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const [summary, topDeals, riskAccounts] = await Promise.all([
      query(
        `SELECT
           (SELECT COALESCE(SUM(total),0)::float FROM invoices WHERE tenant_id = $1 AND status <> 'draft' AND invoice_date >= date_trunc('year', CURRENT_DATE)) AS revenue_ytd,
           (SELECT COALESCE(SUM(balance),0)::float FROM invoices WHERE tenant_id = $1 AND status IN ('issued','partially_paid','overdue')) AS receivables,
           (SELECT COALESCE(SUM(amount),0)::float FROM opportunities WHERE tenant_id = $1 AND stage NOT IN ('won','lost')) AS pipeline,
           (SELECT COUNT(*)::int FROM tickets WHERE tenant_id = $1 AND status NOT IN ('resolved','closed')) AS open_tickets,
           (SELECT COUNT(*)::int FROM projects WHERE tenant_id = $1 AND health = 'red') AS red_projects`,
        [t],
      ),
      query(
        `SELECT o.name, o.amount::float, o.stage, a.legal_name AS account, o.expected_close_on
           FROM opportunities o LEFT JOIN accounts a ON a.id = o.account_id
          WHERE o.tenant_id = $1 AND o.stage NOT IN ('won','lost') ORDER BY o.amount DESC LIMIT 8`,
        [t],
      ),
      query(
        `SELECT a.legal_name AS account, COALESCE(SUM(i.balance),0)::float AS overdue,
                COUNT(t.id)::int AS tickets
           FROM accounts a
           LEFT JOIN invoices i ON i.account_id = a.id AND i.status IN ('issued','partially_paid','overdue')
           LEFT JOIN tickets t ON t.account_id = a.id AND t.status NOT IN ('resolved','closed')
          WHERE a.tenant_id = $1 GROUP BY a.id, a.legal_name
          HAVING COALESCE(SUM(i.balance),0) > 0 OR COUNT(t.id) > 0
          ORDER BY overdue DESC LIMIT 8`,
        [t],
      ),
    ]);
    res.json({ data: { summary: summary[0], top_deals: topDeals, at_risk: riskAccounts } });
  }),
);

export default router;
