import { Router } from 'express';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { recordAudit, notify } from '../core/audit';
import { can, canAny } from '../core/permissions';
import { applyQuotationEdit, deleteQuotation, reverseQuotation } from '../core/commercialActions';
import { applyInvoiceEdit, deleteInvoice, reverseInvoice } from '../core/financeActions';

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

function assertEntityDecisionPermission(permissions: string[], entity: string, actionType: string) {
  if (entity === 'quotations') {
    if (actionType === 'reverse' && !canAny(permissions, ['quotations:reverse', 'quotations:approve'])) {
      throw forbidden('You need quotation reversal or approval rights to decide this request');
    }
    if (actionType === 'delete' && !canAny(permissions, ['quotations:delete', 'quotations:approve'])) {
      throw forbidden('You need quotation deletion or approval rights to decide this request');
    }
    if (['approve', 'edit'].includes(actionType) && !can(permissions, 'quotations:approve')) {
      throw forbidden('You need quotation approval rights (quotations:approve) to decide this request');
    }
    return;
  }
  if (entity === 'invoices') {
    if (actionType === 'reverse' && !canAny(permissions, ['invoices:reverse', 'invoices:approve'])) {
      throw forbidden('You need invoice reversal or finance approval rights to decide this request');
    }
    if (actionType === 'delete' && !canAny(permissions, ['invoices:delete', 'invoices:approve'])) {
      throw forbidden('You need invoice deletion or finance approval rights to decide this request');
    }
    if (['approve', 'edit'].includes(actionType) && !can(permissions, 'invoices:approve')) {
      throw forbidden('You need finance invoice approval rights (invoices:approve) to decide this request');
    }
  }
}

router.post(
  '/approvals/:id/decide',
  requirePermission('approvals:approve'),
  asyncHandler(async (req, res) => {
    const { decision, comments } = req.body ?? {};
    if (!['approved', 'rejected'].includes(decision)) throw badRequest('Decision must be approved or rejected');
    const cleanComments = typeof comments === 'string' && comments.trim() ? comments.trim() : null;

    const result = await withTransaction(async (client) => {
      const res1 = await client.query('SELECT * FROM approvals WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const approval = res1.rows[0];
      if (!approval) throw notFound();
      if (approval.status !== 'pending') throw conflict('This request has already been decided');

      const actionType = String(approval.action_type || 'approve');
      assertEntityDecisionPermission(req.ctx.permissions, approval.entity, actionType);

      const updated = await client.query(
        `UPDATE approvals SET status = $3, comments = $4, decided_at = now(), approver_id = $5
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, req.params.id, decision, cleanComments, req.ctx.userId],
      );

      let payload: Record<string, any> = {};
      if (approval.payload && typeof approval.payload === 'object') {
        payload = approval.payload;
      } else if (typeof approval.payload === 'string') {
        try {
          payload = JSON.parse(approval.payload);
        } catch {
          payload = {};
        }
      }

      let execution: any = null;
      const reason = String(payload.reason ?? cleanComments ?? '').trim() || `Approved via ${approval.id}`;

      if (approval.entity === 'quotations') {
        if (decision === 'approved') {
          if (actionType === 'edit') {
            execution = await applyQuotationEdit(
              client,
              req.ctx,
              approval.entity_id,
              payload.changes ?? {},
              { bypassLock: true, reason },
            );
          } else if (actionType === 'reverse') {
            execution = await reverseQuotation(client, req.ctx, approval.entity_id, reason, {
              excludeApprovalId: approval.id,
            });
          } else if (actionType === 'delete') {
            execution = await deleteQuotation(client, req.ctx, approval.entity_id, reason, {
              excludeApprovalId: approval.id,
            });
          } else {
            const qUp = await client.query(
              `UPDATE quotations SET status = 'approved', approved_by = $3, approved_at = now(), updated_at = now()
                WHERE tenant_id = $1 AND id = $2 RETURNING *`,
              [req.ctx.tenantId, approval.entity_id, req.ctx.userId],
            );
            execution = qUp.rows[0] ?? null;
          }
        } else if (actionType === 'approve') {
          await client.query(
            `UPDATE quotations SET status = 'rejected', updated_at = now()
              WHERE tenant_id = $1 AND id = $2`,
            [req.ctx.tenantId, approval.entity_id],
          );
        }
      } else if (approval.entity === 'invoices') {
        if (decision === 'approved') {
          if (actionType === 'edit') {
            execution = await applyInvoiceEdit(
              client,
              req.ctx,
              approval.entity_id,
              payload.changes ?? {},
              { bypassLock: true, reason },
            );
          } else if (actionType === 'reverse') {
            execution = await reverseInvoice(client, req.ctx, approval.entity_id, reason, {
              excludeApprovalId: approval.id,
            });
          } else if (actionType === 'delete') {
            execution = await deleteInvoice(client, req.ctx, approval.entity_id, reason, {
              excludeApprovalId: approval.id,
            });
          }
        }
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'approvals',
          entityId: approval.id,
          action: decision,
          summary: `${decision} ${approval.title}${cleanComments ? ` (${cleanComments})` : ''}`,
        },
        client,
      );

      const entityLink =
        decision === 'approved' && actionType === 'delete'
          ? undefined
          : approval.entity === 'quotations'
            ? `/quotations/${approval.entity_id}`
            : approval.entity === 'invoices'
              ? `/invoices/${approval.entity_id}`
              : undefined;

      if (approval.requested_by) {
        await notify(
          req.ctx.tenantId,
          approval.requested_by,
          `Request ${decision}`,
          approval.title,
          entityLink,
          decision === 'approved' ? 'success' : 'warning',
          client,
        );
      }

      return { approval: updated.rows[0], execution };
    });

    res.json({ data: result.approval, execution: result.execution });
  }),
);

export default router;
