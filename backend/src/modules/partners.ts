import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { recordAudit } from '../core/audit';

const router = Router();
router.use(authenticate);
router.use(['/partners', '/deal-registrations'], requireModule('partners'));

router.use(
  '/partners',
  createResourceRouter({
    name: 'partners',
    table: 'partners',
    permission: 'partners',
    codeSeq: 'partner',
    fields: {
      name: 'text', type: 'text', tier: 'text', contact_name: 'text', email: 'text',
      phone: 'text', region: 'text', commission_pct: 'number', status: 'text',
    },
    searchColumns: ['code', 'name', 'email', 'region'],
    filterColumns: ['type', 'tier', 'status', 'region'],
    sortable: ['created_at', 'name', 'commission_pct'],
    defaultSort: 'name asc',
    select: `t.*,
             (SELECT COUNT(*)::int FROM deal_registrations d WHERE d.partner_id = t.id) AS deal_count,
             (SELECT COALESCE(SUM(d.deal_value),0)::float FROM deal_registrations d WHERE d.partner_id = t.id AND d.status = 'won') AS won_value,
             (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = t.tenant_id AND l.partner_id = t.id) AS shared_lead_count,
             (SELECT COUNT(*)::int FROM projects pr WHERE pr.tenant_id = t.tenant_id AND pr.partner_id = t.id) AS project_count,
             (SELECT COALESCE(SUM(pr.budget),0)::float FROM projects pr WHERE pr.tenant_id = t.tenant_id AND pr.partner_id = t.id) AS implementation_value,
             (SELECT COALESCE(SUM(m.partner_share_amount),0)::float
                FROM project_milestones m
                JOIN projects pr ON pr.id = m.project_id
               WHERE pr.tenant_id = t.tenant_id AND pr.partner_id = t.id) AS partner_share_allocated,
             (SELECT COALESCE(SUM(m.partner_share_amount),0)::float
                FROM project_milestones m
                JOIN projects pr ON pr.id = m.project_id
               WHERE pr.tenant_id = t.tenant_id AND pr.partner_id = t.id
                 AND m.partner_payout_status IN ('due','approved')) AS partner_share_due,
             (SELECT COALESCE(SUM(m.partner_share_amount),0)::float
                FROM project_milestones m
                JOIN projects pr ON pr.id = m.project_id
               WHERE pr.tenant_id = t.tenant_id AND pr.partner_id = t.id
                 AND m.partner_payout_status = 'paid') AS partner_share_paid`,
  }),
);

router.get(
  '/partners/:id/implementation-summary',
  requirePermission('partners:read'),
  asyncHandler(async (req, res) => {
    const partner = await one<any>(
      'SELECT * FROM partners WHERE tenant_id = $1 AND id = $2',
      [req.ctx.tenantId, req.params.id],
    );
    if (!partner) throw notFound('Partner not found');

    const [leads, opportunities, projects, milestones] = await Promise.all([
      query<any>(
        `SELECT id, code, subject, company_name, contact_name, status, estimated_value, partner_share_pct, partner_share_notes, created_at
           FROM leads
          WHERE tenant_id = $1 AND partner_id = $2
          ORDER BY created_at DESC LIMIT 50`,
        [req.ctx.tenantId, partner.id],
      ),
      query<any>(
        `SELECT o.id, o.code, o.name, o.stage, o.amount, o.partner_share_pct, o.partner_share_notes,
                COALESCE(a.legal_name, l.company_name) AS account_name
           FROM opportunities o
           LEFT JOIN accounts a ON a.id = o.account_id
           LEFT JOIN leads l ON l.id = o.lead_id
          WHERE o.tenant_id = $1 AND o.partner_id = $2
          ORDER BY o.created_at DESC LIMIT 50`,
        [req.ctx.tenantId, partner.id],
      ),
      query<any>(
        `SELECT pr.id, pr.code, pr.name, pr.status, pr.budget, pr.partner_share_pct, pr.partner_share_notes, pr.progress,
                a.legal_name AS account_name, so.code AS sales_order_code,
                (SELECT COUNT(*)::int FROM project_milestones m WHERE m.project_id = pr.id) AS milestone_count,
                (SELECT COALESCE(SUM(m.partner_share_amount),0)::float FROM project_milestones m WHERE m.project_id = pr.id) AS milestone_partner_total,
                (SELECT COALESCE(SUM(m.partner_share_amount),0)::float FROM project_milestones m WHERE m.project_id = pr.id AND m.partner_payout_status IN ('due','approved')) AS partner_due,
                (SELECT COALESCE(SUM(m.partner_share_amount),0)::float FROM project_milestones m WHERE m.project_id = pr.id AND m.partner_payout_status = 'paid') AS partner_paid
           FROM projects pr
           LEFT JOIN accounts a ON a.id = pr.account_id
           LEFT JOIN sales_orders so ON so.id = pr.sales_order_id
          WHERE pr.tenant_id = $1 AND pr.partner_id = $2
          ORDER BY pr.created_at DESC LIMIT 50`,
        [req.ctx.tenantId, partner.id],
      ),
      query<any>(
        `SELECT m.*, pr.code AS project_code, pr.name AS project_name, a.legal_name AS account_name
           FROM project_milestones m
           JOIN projects pr ON pr.id = m.project_id
           LEFT JOIN accounts a ON a.id = pr.account_id
          WHERE pr.tenant_id = $1 AND pr.partner_id = $2
          ORDER BY
            CASE m.partner_payout_status
              WHEN 'due' THEN 0
              WHEN 'approved' THEN 1
              WHEN 'pending' THEN 2
              ELSE 3
            END,
            m.due_on ASC NULLS LAST`,
        [req.ctx.tenantId, partner.id],
      ),
    ]);

    const totalProjectValue = projects.reduce((s, p) => s + Number(p.budget ?? 0), 0);
    const partnerAllocated = milestones.reduce((s, m) => s + Number(m.partner_share_amount ?? 0), 0);
    const companyRetained = milestones.reduce((s, m) => s + Number(m.company_share_amount ?? 0), 0);
    const partnerDue = milestones
      .filter((m) => m.partner_payout_status === 'due' || m.partner_payout_status === 'approved')
      .reduce((s, m) => s + Number(m.partner_share_amount ?? 0), 0);
    const partnerPaid = milestones
      .filter((m) => m.partner_payout_status === 'paid')
      .reduce((s, m) => s + Number(m.partner_share_amount ?? 0), 0);
    const partnerPending = milestones
      .filter((m) => m.partner_payout_status === 'pending')
      .reduce((s, m) => s + Number(m.partner_share_amount ?? 0), 0);

    res.json({
      data: {
        partner,
        leads,
        opportunities,
        projects,
        milestones,
        totals: {
          shared_leads: leads.length,
          active_projects: projects.length,
          total_project_value: Math.round(totalProjectValue * 100) / 100,
          partner_allocated: Math.round(partnerAllocated * 100) / 100,
          company_retained: Math.round(companyRetained * 100) / 100,
          partner_due: Math.round(partnerDue * 100) / 100,
          partner_paid: Math.round(partnerPaid * 100) / 100,
          partner_pending: Math.round(partnerPending * 100) / 100,
        },
      },
    });
  }),
);

router.use(
  '/deal-registrations',
  createResourceRouter({
    name: 'deal-registrations',
    table: 'deal_registrations',
    permission: 'partners',
    codeSeq: 'deal_registration',
    fields: {
      partner_id: 'uuid', account_name: 'text', opportunity_id: 'uuid', deal_value: 'money',
      status: 'text', commission_pct: 'number', registered_on: 'date', notes: 'text',
    },
    searchColumns: ['code', 'account_name'],
    filterColumns: ['status', 'partner_id'],
    sortable: ['registered_on', 'deal_value', 'created_at'],
    defaultSort: 'created_at desc',
    select: `t.*, p.name AS partner_name`,
    joins: 'LEFT JOIN partners p ON p.id = t.partner_id',
    beforeCreate: async (data, ctx, client) => {
      if (data.partner_id) {
        const pRes = await client.query<{ commission_pct: string }>(
          'SELECT commission_pct FROM partners WHERE id = $1 AND tenant_id = $2',
          [data.partner_id, ctx.tenantId],
        );
        const p = pRes.rows[0];
        if (!p) throw badRequest('Partner not found in this workspace');
        if (!data.commission_pct) data.commission_pct = Number(p.commission_pct ?? 10);
      }
      data.commission_amount = (Number(data.deal_value ?? 0) * Number(data.commission_pct ?? 0)) / 100;
      return data;
    },
  }),
);

router.post(
  '/deal-registrations/:id/decide',
  requirePermission('partners:approve'),
  asyncHandler(async (req, res) => {
    const { decision, comments } = req.body ?? {};
    if (!['approved', 'rejected', 'won', 'lost'].includes(decision)) throw badRequest('Invalid decision');
    const deal = await one<any>('SELECT * FROM deal_registrations WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!deal) throw notFound();
    const updated = await withTransaction(async (client) => {
      const row = await client.query(
        `UPDATE deal_registrations SET status = $3,
                commission_amount = ROUND(deal_value * commission_pct / 100, 2)
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, req.params.id, decision],
      );
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'deal_registrations', entityId: deal.id, action: decision,
          summary: `Deal registration ${deal.code} ${decision}${comments ? `: ${comments}` : ''}` },
        client,
      );
      return row.rows[0];
    });
    res.json({ data: updated });
  }),
);

router.get(
  '/partners/commissions/summary',
  requirePermission('partners:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT p.id, p.name, p.tier,
              COUNT(d.id)::int AS deals,
              COALESCE(SUM(d.deal_value),0)::float AS pipeline,
              COALESCE(SUM(CASE WHEN d.status = 'won' THEN d.deal_value ELSE 0 END),0)::float AS won_value,
              COALESCE(SUM(CASE WHEN d.status = 'won' THEN d.commission_amount ELSE 0 END),0)::float AS commission_due
         FROM partners p LEFT JOIN deal_registrations d ON d.partner_id = p.id
        WHERE p.tenant_id = $1 GROUP BY p.id, p.name, p.tier ORDER BY won_value DESC`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

export default router;
