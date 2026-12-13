import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { recordAudit } from '../core/audit';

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
    if (!Array.isArray(contactIds) || !contactIds.length) {
      return res.json({ data: { added: 0, skipped_no_consent: 0, skipped_duplicate: 0 } });
    }
    const result = await withTransaction(async (client) => {
      const campRes = await client.query<{ id: string; type: string; status: string }>(
        'SELECT id, type, status FROM campaigns WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const campaign = campRes.rows[0];
      if (!campaign) throw notFound('Campaign not found');

      const uniqueIds = Array.from(new Set(contactIds.map((v: unknown) => String(v))));
      const contactsRes = await client.query<{
        id: string; consent_email: boolean; consent_whatsapp: boolean;
      }>(
        'SELECT id, consent_email, consent_whatsapp FROM contacts WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
        [req.ctx.tenantId, uniqueIds],
      );
      const contactMap = new Map(contactsRes.rows.map((c) => [c.id, c]));
      if (contactMap.size !== uniqueIds.length) {
        throw badRequest('One or more selected contacts were not found in this workspace');
      }

      const existingRes = await client.query<{ contact_id: string }>(
        'SELECT contact_id FROM campaign_members WHERE tenant_id = $1 AND campaign_id = $2',
        [req.ctx.tenantId, campaign.id],
      );
      const existingSet = new Set(existingRes.rows.map((r) => r.contact_id));

      let added = 0;
      let skipped_no_consent = 0;
      let skipped_duplicate = 0;

      for (const contactId of uniqueIds) {
        if (existingSet.has(contactId)) {
          skipped_duplicate++;
          continue;
        }
        const contact = contactMap.get(contactId)!;
        if (campaign.type === 'email' && !contact.consent_email) {
          skipped_no_consent++;
          continue;
        }
        if (campaign.type === 'whatsapp' && !contact.consent_whatsapp) {
          skipped_no_consent++;
          continue;
        }
        await client.query(
          `INSERT INTO campaign_members (tenant_id, campaign_id, contact_id, status)
           VALUES ($1,$2,$3,'queued')`,
          [req.ctx.tenantId, campaign.id, contactId],
        );
        added++;
      }

      return { added, skipped_no_consent, skipped_duplicate };
    });
    res.status(201).json({ data: result });
  }),
);

router.post(
  '/campaigns/:id/dispatch',
  requirePermission('campaigns:write'),
  asyncHandler(async (req, res) => {
    const result = await withTransaction(async (client) => {
      const campRes = await client.query<{ id: string; name: string; status: string }>(
        'SELECT id, name, status FROM campaigns WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const campaign = campRes.rows[0];
      if (!campaign) throw notFound('Campaign not found');

      const sentRes = await client.query(
        `UPDATE campaign_members SET status = 'sent'
          WHERE tenant_id = $1 AND campaign_id = $2 AND status = 'queued'
          RETURNING id`,
        [req.ctx.tenantId, campaign.id],
      );
      const dispatched = sentRes.rows.length;
      if (dispatched > 0) {
        await client.query(
          `UPDATE campaigns
              SET sent = sent + $3,
                  status = CASE WHEN status IN ('draft','scheduled') THEN 'running' ELSE status END
            WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, campaign.id, dispatched],
        );
        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity: 'campaigns',
            entityId: campaign.id,
            action: 'dispatch',
            summary: `Dispatched ${dispatched} queued members for ${campaign.name}`,
          },
          client,
        );
      }
      return { dispatched };
    });
    res.json({ data: result });
  }),
);

export default router;
