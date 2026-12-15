import { Router } from 'express';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { recordAudit, notify } from '../core/audit';
import { can, canAny } from '../core/permissions';
import { applyQuotationEdit, deleteQuotation, reverseQuotation } from '../core/commercialActions';
import { applyInvoiceEdit, deleteInvoice, reverseInvoice } from '../core/financeActions';
import { ensureCustomerAccountForDeal } from '../core/customerLifecycle';
import {
  assertNotSelfApproval,
  getQuotationApprovalPolicy,
  processApprovalEscalations,
  selectEligibleApprover,
} from '../core/approvalEngine';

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
      `SELECT ap.*, u.full_name AS requested_by_name, a.full_name AS approver_name,
              d.full_name AS delegated_from_name
         FROM approvals ap
         LEFT JOIN users u ON u.id = ap.requested_by
         LEFT JOIN users a ON a.id = ap.approver_id
         LEFT JOIN users d ON d.id = ap.delegated_from
        WHERE ap.tenant_id = $1
        ORDER BY CASE WHEN ap.status = 'pending' THEN 0 ELSE 1 END, ap.created_at DESC LIMIT 100`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/approvals/run-escalations',
  requirePermission('approvals:approve'),
  asyncHandler(async (req, res) => {
    const result = await processApprovalEscalations(req.ctx.tenantId);
    res.json({ data: result });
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

      let ownerId: string | null = null;
      if (approval.entity === 'quotations') {
        const qRow = await client.query<{ owner_id: string | null }>(
          'SELECT owner_id FROM quotations WHERE tenant_id = $1 AND id = $2',
          [req.ctx.tenantId, approval.entity_id],
        );
        ownerId = qRow.rows[0]?.owner_id ?? null;
      }
      assertNotSelfApproval(
        req.ctx.userId,
        approval.requested_by,
        ownerId,
        decision === 'approved' ? 'approve' : 'reject',
      );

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
            const curLevel = Number(approval.level ?? 1);
            const totalLevels = Number(approval.total_levels ?? 1);
            if (curLevel < totalLevels) {
              const policy = await getQuotationApprovalPolicy(req.ctx.tenantId, client);
              const l2 = await selectEligibleApprover({
                tenantId: req.ctx.tenantId,
                permission: 'quotations:approve',
                excludeUserIds: [req.ctx.userId, approval.requested_by, ownerId],
                preferredStage: 'director',
                client,
              });
              const escalateAfter = new Date(Date.now() + policy.escalateAfterHours * 3_600_000).toISOString();
              const nextRes = await client.query(
                `INSERT INTO approvals (
                   tenant_id, entity, entity_id, entity_code, action_type, title, amount,
                   requested_by, approver_id, stage, level, total_levels, escalate_after, delegated_from, rule_snapshot
                 )
                 VALUES ($1,'quotations',$2,$3,'approve',$4,$5,$6,$7,'director',$8,$9,$10,$11,$12::jsonb)
                 RETURNING *`,
                [
                  req.ctx.tenantId,
                  approval.entity_id,
                  approval.entity_code,
                  approval.title,
                  approval.amount,
                  approval.requested_by,
                  l2.approverId,
                  curLevel + 1,
                  totalLevels,
                  escalateAfter,
                  l2.delegatedFrom,
                  JSON.stringify(approval.rule_snapshot ?? {}),
                ],
              );
              if (l2.approverId) {
                await notify(
                  req.ctx.tenantId,
                  l2.approverId,
                  `Level ${curLevel + 1}/${totalLevels} quotation approval needed`,
                  `${approval.entity_code ?? approval.title} approved at Level ${curLevel}; director/finance review required`,
                  `/quotations/${approval.entity_id}`,
                  'warning',
                  client,
                );
              }
              execution = {
                awaiting_next_level: true,
                current_level: curLevel + 1,
                total_levels: totalLevels,
                next_approver: l2.approverName ?? null,
                next_approval: nextRes.rows[0],
              };
            } else {
              const qUp = await client.query(
                `UPDATE quotations SET status = 'approved', approved_by = $3, approved_at = now(), updated_at = now()
                  WHERE tenant_id = $1 AND id = $2 RETURNING *`,
                [req.ctx.tenantId, approval.entity_id, req.ctx.userId],
              );
              const qRow = qUp.rows[0] ?? null;
              let customerCreated = false;
              let account: any = null;
              if (qRow) {
                const cust = await ensureCustomerAccountForDeal(client, req.ctx, {
                  quotationId: qRow.id,
                  opportunityId: qRow.opportunity_id,
                  trigger: 'quotation_approved',
                });
                customerCreated = cust.created;
                account = cust.account;
                if (qRow.owner_id) {
                  await notify(
                    req.ctx.tenantId,
                    qRow.owner_id,
                    'Quotation approved',
                    `${qRow.code} is approved and ready to send`,
                    `/quotations/${qRow.id}`,
                    'success',
                    client,
                  );
                }
              }
              execution = qRow
                ? { ...qRow, customerCreated, account }
                : null;
            }
          }
        } else if (actionType === 'approve') {
          const qRej = await client.query(
            `UPDATE quotations SET status = 'rejected', updated_at = now()
              WHERE tenant_id = $1 AND id = $2 RETURNING id, code, owner_id`,
            [req.ctx.tenantId, approval.entity_id],
          );
          const qRejRow = qRej.rows[0];
          if (qRejRow?.owner_id) {
            await notify(
              req.ctx.tenantId,
              qRejRow.owner_id,
              'Quotation rejected',
              cleanComments ? `${qRejRow.code} was rejected: ${cleanComments}` : `${qRejRow.code} was rejected`,
              `/quotations/${qRejRow.id}`,
              'warning',
              client,
            );
          }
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
