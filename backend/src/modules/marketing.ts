import { Router } from 'express';
import { asyncHandler, notFound } from '../core/http';
import { one, query } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';

const router = Router();
router.use(authenticate);
router.use(['/campaigns'], requireModule('marketing'));

router.use(
  '/campaigns',
  createResourceRouter({
    name: 'campaigns',
    table: 'campaigns',
    permission: 'campaigns',
    fields: {
      name: 'text', type: 'text', status: 'text', channel: 'text', audience: 'text',
      start_on: 'date', end_on: 'date', budget: 'money', spend: 'money', sent: 'number',
      opened: 'number', clicked: 'number', leads_created: 'number', revenue: 'money',
      owner_id: 'uuid',
    },
    searchColumns: ['name', 'channel', 'audience'],
    filterColumns: ['status', 'type', 'channel'],
    sortable: ['created_at', 'start_on', 'budget', 'revenue'],
    defaultSort: 'created_at desc',
    select: `t.*, u.full_name AS owner_name,
             CASE WHEN t.budget > 0 THEN ROUND(((t.revenue - t.spend) / t.budget * 100)::numeric, 1)::float ELSE 0 END AS roi_pct,
             CASE WHEN t.sent > 0 THEN ROUND((t.opened::numeric / t.sent * 100), 1)::float ELSE 0 END AS open_rate`,
    joins: 'LEFT JOIN users u ON u.id = t.owner_id',
    skipDetail: true,
  }),
);

router.get(
  '/campaigns/:id',
  requirePermission('campaigns:read'),
  asyncHandler(async (req, res) => {
    const campaign = await one('SELECT * FROM campaigns WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!campaign) throw notFound();
    const [members, leads] = await Promise.all([
      query(
        `SELECT m.*, c.first_name || ' ' || COALESCE(c.last_name,'') AS contact_name, c.email
           FROM campaign_members m LEFT JOIN contacts c ON c.id = m.contact_id
          WHERE m.tenant_id = $1 AND m.campaign_id = $2 ORDER BY m.added_at DESC LIMIT 100`,
        [req.ctx.tenantId, req.params.id],
      ),
      query(`SELECT * FROM leads WHERE tenant_id = $1 AND campaign_id = $2 ORDER BY created_at DESC`, [
        req.ctx.tenantId, req.params.id,
      ]),
    ]);
    res.json({ data: { ...campaign, members, leads } });
  }),
);

router.post(
  '/campaigns/:id/members',
  requirePermission('campaigns:write'),
  asyncHandler(async (req, res) => {
    const { contactIds } = req.body ?? {};
    if (!Array.isArray(contactIds) || !contactIds.length) return res.json({ data: { added: 0 } });
    let added = 0;
    for (const contactId of contactIds) {
      await query(
        `INSERT INTO campaign_members (tenant_id, campaign_id, contact_id, status)
         VALUES ($1,$2,$3,'queued')`,
        [req.ctx.tenantId, req.params.id, contactId],
      );
      added++;
    }
    await query('UPDATE campaigns SET sent = sent + $3 WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id, added,
    ]);
    res.status(201).json({ data: { added } });
  }),
);

export default router;
