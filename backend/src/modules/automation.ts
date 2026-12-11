import { Router } from 'express';
import { asyncHandler, badRequest, conflict, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { recordAudit, notify } from '../core/audit';

const router = Router();
router.use(authenticate);
router.use(['/workflows', '/approvals'], requireModule('automation'));

router.use(
  '/workflows',
  createResourceRouter({
    name: 'workflows',
    table: 'workflows',
    permission: 'workflows',
    fields: {
      name: 'text', entity: 'text', trigger: 'text', condition: 'text', action: 'text', is_active: 'bool',
    },
    searchColumns: ['name', 'entity', 'action'],
    filterColumns: ['entity', 'trigger', 'is_active'],
    sortable: ['created_at', 'name', 'runs'],
    defaultSort: 'created_at desc',
  }),
);

router.post(
  '/workflows/:id/toggle',
  requirePermission('workflows:write'),
  asyncHandler(async (req, res) => {
    const row = await one(
      `UPDATE workflows SET is_active = NOT is_active WHERE tenant_id = $1 AND id = $2 RETURNING *`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!row) throw notFound();
    res.json({ data: row });
  }),
);

router.get(
  '/approvals',
  requirePermission('approvals:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT ap.*, u.full_name AS requested_by_name, a.full_name AS approver_name
         FROM approvals ap
         LEFT JOIN users u ON u.id = ap.requested_by
         LEFT JOIN users a ON a.id = ap.approver_id
        WHERE ap.tenant_id = $1
        ORDER BY CASE WHEN ap.status = 'pending' THEN 0 ELSE 1 END, ap.created_at DESC LIMIT 100`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/approvals/:id/decide',
  requirePermission('approvals:approve'),
  asyncHandler(async (req, res) => {
    const { decision, comments } = req.body ?? {};
    if (!['approved', 'rejected'].includes(decision)) throw badRequest('Decision must be approved or rejected');
    const row = await withTransaction(async (client) => {
      const res1 = await client.query('SELECT * FROM approvals WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const approval = res1.rows[0];
      if (!approval) throw notFound();
      if (approval.status !== 'pending') throw conflict('This request has already been decided');
      const updated = await client.query(
        `UPDATE approvals SET status = $3, comments = $4, decided_at = now(), approver_id = $5
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, req.params.id, decision, comments ?? null, req.ctx.userId],
      );
      if (approval.entity === 'quotations') {
        await client.query(
          `UPDATE quotations SET status = $3,
                  approved_by = CASE WHEN $3 = 'approved' THEN $4 ELSE approved_by END,
                  approved_at = CASE WHEN $3 = 'approved' THEN now() ELSE approved_at END,
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, approval.entity_id, decision === 'approved' ? 'approved' : 'rejected', req.ctx.userId],
        );
      }
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'approvals', entityId: approval.id, action: decision,
          summary: `${decision} ${approval.title}` },
        client,
      );
      await notify(req.ctx.tenantId, approval.requested_by, `Approval ${decision}`,
        approval.title, undefined, decision === 'approved' ? 'success' : 'warning', client);
      return updated.rows[0];
    });
    res.json({ data: row });
  }),
);

export default router;
