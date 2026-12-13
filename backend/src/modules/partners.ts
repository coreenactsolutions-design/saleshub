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
             (SELECT COALESCE(SUM(d.deal_value),0)::float FROM deal_registrations d WHERE d.partner_id = t.id AND d.status = 'won') AS won_value`,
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
