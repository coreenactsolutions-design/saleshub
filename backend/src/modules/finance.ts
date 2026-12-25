import { Router } from 'express';
import { asyncHandler, badRequest, conflict, forbidden, notFound, paginate } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireAnyPermission, requireModule, requirePermission } from '../middleware/auth';
import { computeTotals, isInterstate } from '../core/gst';
import { can } from '../core/permissions';
import { nextCode, nextGstStatutoryCode } from '../core/numbering';
import { recordAudit, notify } from '../core/audit';
import {
  applyInvoiceEdit,
  deleteInvoice,
  issuePartialCreditNote,
  recalcInvoice,
  reverseInvoice,
} from '../core/financeActions';
import { getQuotationApprovalPolicy, selectEligibleApprover } from '../core/approvalEngine';

const router = Router();
router.use(authenticate);
router.use(['/invoices', '/payments', '/finance'], requireModule('finance'));

router.get(
  '/invoices',
  requirePermission('invoices:read'),
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Number(req.query.pageSize ?? 25));
    const params: unknown[] = [req.ctx.tenantId];
    const where = ['i.tenant_id = $1'];
    for (const f of ['status', 'doc_type', 'account_id']) {
      if (req.query[f] && req.query[f] !== 'all') {
        params.push(req.query[f]);
        where.push(`i.${f} = $${params.length}`);
      }
    }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`(i.code ILIKE $${params.length} OR a.legal_name ILIKE $${params.length})`);
    }
    if (req.query.overdue === 'true') {
      where.push(`i.status IN ('issued','partially_paid','overdue') AND i.due_date < CURRENT_DATE`);
    }
    const rows = await query(
      `SELECT i.*, a.legal_name AS account_name, a.gstin AS account_gstin
         FROM invoices i LEFT JOIN accounts a ON a.id = i.account_id
        WHERE ${where.join(' AND ')}
        ORDER BY i.invoice_date DESC, i.created_at DESC
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params,
    );
    const count = await one<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM invoices i LEFT JOIN accounts a ON a.id = i.account_id WHERE ${where.join(' AND ')}`,
      params,
    );
    const sums = await one<Record<string, string>>(
      `SELECT COALESCE(SUM(i.total),0)::text AS total, COALESCE(SUM(i.balance),0)::text AS balance
         FROM invoices i LEFT JOIN accounts a ON a.id = i.account_id WHERE ${where.join(' AND ')}`,
      params,
    );
    res.json({
      data: rows,
      meta: {
        page, pageSize, total: Number(count?.count ?? 0),
        sum_total: Number(sums?.total ?? 0), sum_balance: Number(sums?.balance ?? 0),
      },
    });
  }),
);

router.get(
  '/invoices/:id',
  requirePermission('invoices:read'),
  asyncHandler(async (req, res) => {
    const head = await one(
      `SELECT i.*, a.legal_name AS account_name, a.gstin AS account_gstin, a.pan AS account_pan,
              a.billing_address, a.city AS account_city, a.state AS account_state,
              a.state_code AS account_state_code, a.pincode AS account_pincode, a.credit_terms_days,
              so.code AS sales_order_code, q.code AS quotation_code, pr.code AS project_code,
              parent.code AS parent_invoice_code
         FROM invoices i
         LEFT JOIN accounts a ON a.id = i.account_id
         LEFT JOIN sales_orders so ON so.id = i.sales_order_id
         LEFT JOIN quotations q ON q.id = i.quotation_id
         LEFT JOIN projects pr ON pr.id = i.project_id
         LEFT JOIN invoices parent ON parent.id = i.parent_invoice_id
        WHERE i.tenant_id = $1 AND i.id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!head) throw notFound();
    const [items, payments, supplier, pendingApprovals, creditNotes] = await Promise.all([
      query('SELECT * FROM invoice_items WHERE tenant_id = $1 AND invoice_id = $2 ORDER BY sort_order', [req.ctx.tenantId, req.params.id]),
      query(
        `SELECT pa.id AS allocation_id, pa.payment_id, pa.amount, p.code, p.mode, p.reference, p.received_on, p.status AS payment_status
           FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
          WHERE pa.tenant_id = $1 AND pa.invoice_id = $2 ORDER BY p.received_on`,
        [req.ctx.tenantId, req.params.id],
      ),
      one(
        `SELECT name, legal_name, gstin, pan, address_line1, city, state, state_code, pincode,
                brand_color, logo_initials, currency, settings
           FROM tenants WHERE id = $1`,
        [req.ctx.tenantId],
      ),
      query(
        `SELECT ap.*, u.full_name AS requested_by_name, a.full_name AS approver_name
           FROM approvals ap
           LEFT JOIN users u ON u.id = ap.requested_by
           LEFT JOIN users a ON a.id = ap.approver_id
          WHERE ap.tenant_id = $1 AND ap.entity = 'invoices' AND ap.entity_id = $2 AND ap.status = 'pending'
          ORDER BY ap.created_at DESC`,
        [req.ctx.tenantId, req.params.id],
      ),
      query(
        `SELECT id, code, total, status, adjustment_type, notes, created_at
           FROM invoices
          WHERE tenant_id = $1 AND doc_type = 'credit_note'
            AND (parent_invoice_id = $2 OR (parent_invoice_id IS NULL AND notes ILIKE $3))
          ORDER BY created_at DESC`,
        [req.ctx.tenantId, req.params.id, `%${head.code}%`],
      ),
    ]);
    res.json({ data: { ...head, items, payments, supplier, pendingApprovals, creditNotes } });
  }),
);

router.post(
  '/invoices',
  requirePermission('invoices:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    if (!b.account_id) throw badRequest('An account is required');
    const created = await withTransaction(async (client) => {
      const acc = await client.query('SELECT state_code, credit_terms_days FROM accounts WHERE tenant_id = $1 AND id = $2', [
        req.ctx.tenantId, b.account_id,
      ]);
      if (!acc.rows[0]) throw badRequest('Account not found');
      const docType = b.doc_type ?? 'tax_invoice';
      const seqName = docType === 'proforma' ? 'proforma' : docType === 'credit_note' ? 'credit_note_draft' : 'tax_invoice_draft';
      const code = await nextCode(req.ctx.tenantId, seqName, client);
      const placeOfSupply = b.place_of_supply ?? acc.rows[0].state_code ?? req.ctx.tenantStateCode;
      const interstate = isInterstate(req.ctx.tenantStateCode, placeOfSupply);
      const terms = Number(acc.rows[0].credit_terms_days ?? 30);
      const inv = await client.query(
        `INSERT INTO invoices (tenant_id, code, doc_type, account_id, sales_order_id, quotation_id, project_id,
              invoice_date, due_date, place_of_supply, is_interstate, status, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8,CURRENT_DATE),
                 COALESCE($9, COALESCE($8,CURRENT_DATE)::date + $10::int), $11,$12,'draft',$13,$14) RETURNING *`,
        [
          req.ctx.tenantId, code, docType, b.account_id, b.sales_order_id ?? null,
          b.quotation_id ?? null, b.project_id ?? null, b.invoice_date ?? null,
          b.due_date ?? null, terms, placeOfSupply, interstate, b.notes ?? null, req.ctx.userId,
        ],
      );
      const invoiceId = inv.rows[0].id;
      let order = 0;
      for (const item of b.items ?? []) {
        await client.query(
          `INSERT INTO invoice_items (tenant_id, invoice_id, product_id, description, hsn_sac,
                quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10)`,
          [req.ctx.tenantId, invoiceId, item.product_id ?? null, item.description,
           item.hsn_sac ?? null, item.quantity ?? 1, item.unit_price ?? 0,
           item.discount_pct ?? 0, item.gst_rate ?? 18, order++],
        );
      }
      await recalcInvoice(req.ctx.tenantId, invoiceId, client);
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'invoices', entityId: invoiceId, action: 'create', summary: `Created ${docType} ${code}` },
        client,
      );
      const row = await client.query('SELECT * FROM invoices WHERE id = $1', [invoiceId]);
      return row.rows[0];
    });
    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/invoices/:id',
  requirePermission('invoices:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const canApprove = can(req.ctx.permissions, 'invoices:approve');
    const updated = await withTransaction((client) =>
      applyInvoiceEdit(client, req.ctx, req.params.id, b, {
        bypassLock: canApprove,
        reason: typeof b.reason === 'string' ? b.reason.trim() : undefined,
      }),
    );
    res.json({ data: updated });
  }),
);

router.post(
  '/invoices/:id/reverse',
  requirePermission('invoices:reverse'),
  asyncHandler(async (req, res) => {
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) throw badRequest('A reversal reason is required');
    const result = await withTransaction((client) =>
      reverseInvoice(client, req.ctx, req.params.id, reason),
    );
    res.json({ data: result });
  }),
);

router.post(
  '/invoices/:id/credit-note',
  requirePermission('invoices:reverse'),
  asyncHandler(async (req, res) => {
    const { adjustment_type, reason, items } = req.body ?? {};
    if (!['partial_return', 'price_adjustment', 'discount_adjustment'].includes(adjustment_type)) {
      throw badRequest('adjustment_type must be partial_return, price_adjustment, or discount_adjustment');
    }
    const cleanReason = String(reason ?? '').trim();
    if (cleanReason.length < 3) throw badRequest('A credit note reason is mandatory');
    if (!Array.isArray(items) || items.length === 0) {
      throw badRequest('At least one adjustment line item is required');
    }
    const result = await withTransaction((client) =>
      issuePartialCreditNote(client, req.ctx, req.params.id, {
        adjustmentType: adjustment_type,
        reason: cleanReason,
        items,
      }),
    );
    res.status(201).json({ data: result });
  }),
);

router.delete(
  '/invoices/:id',
  requirePermission('invoices:delete'),
  asyncHandler(async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined;
    await withTransaction(async (client) => {
      const existingRes = await client.query(
        'SELECT status FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      if (!existingRes.rows[0]) throw notFound('Invoice not found');
      if (
        existingRes.rows[0].status !== 'draft' &&
        !can(req.ctx.permissions, 'invoices:approve')
      ) {
        throw forbidden('Deleting an issued invoice requires finance approval rights or a delete approval request');
      }
      await deleteInvoice(client, req.ctx, req.params.id, reason);
    });
    res.status(204).send();
  }),
);

router.post(
  '/invoices/:id/request-action',
  requireAnyPermission('invoices:write', 'invoices:issue'),
  asyncHandler(async (req, res) => {
    const { actionType, reason, payload } = req.body ?? {};
    if (!['edit', 'reverse', 'delete'].includes(actionType)) {
      throw badRequest('actionType must be edit, reverse, or delete');
    }
    const cleanReason = String(reason ?? '').trim();
    if (!cleanReason) throw badRequest('Please provide a reason for this request');

    const created = await withTransaction(async (client) => {
      const invRes = await client.query(
        'SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const inv = invRes.rows[0];
      if (!inv) throw notFound('Invoice not found');

      if (actionType === 'reverse') {
        if (['void', 'cancelled'].includes(inv.status)) {
          throw conflict('This document is already voided or cancelled');
        }
      } else if (actionType === 'delete') {
        const allocCheck = await client.query<{ count: string }>(
          'SELECT COUNT(*)::text AS count FROM payment_allocations WHERE tenant_id = $1 AND invoice_id = $2',
          [req.ctx.tenantId, inv.id],
        );
        if (Number(allocCheck.rows[0]?.count ?? 0) > 0) {
          throw conflict('This invoice has allocated payments. Submit a reversal request instead of deletion.');
        }
      } else if (actionType === 'edit') {
        if (['void', 'cancelled'].includes(inv.status)) {
          throw conflict('Voided or cancelled documents cannot be edited');
        }
        if (!payload || typeof payload !== 'object' || Object.keys(payload).length === 0) {
          throw badRequest('Proposed changes are required for an edit request');
        }
        if (payload.account_id) {
          const acc = await client.query('SELECT id FROM accounts WHERE tenant_id = $1 AND id = $2', [
            req.ctx.tenantId,
            payload.account_id,
          ]);
          if (!acc.rows[0]) throw badRequest('Account not found in this workspace');
        }
        if (Array.isArray(payload.items)) {
          if (inv.status !== 'draft' && payload.items.length === 0) {
            throw badRequest('An issued document must retain at least one line item');
          }
          for (const item of payload.items) {
            if (!String(item?.description ?? '').trim()) {
              throw badRequest('Every invoice line item requires a description');
            }
          }
        }
      }

      const dup = await client.query(
        `SELECT id FROM approvals
          WHERE tenant_id = $1 AND entity = 'invoices' AND entity_id = $2
            AND action_type = $3 AND status = 'pending' LIMIT 1`,
        [req.ctx.tenantId, inv.id, actionType],
      );
      if (dup.rows[0]) {
        throw conflict(`A pending ${actionType} approval request already exists for ${inv.code}`);
      }

      let displayAmount = Number(inv.total ?? 0);
      if (actionType === 'edit' && Array.isArray(payload?.items)) {
        const nextPlace = payload.place_of_supply !== undefined ? payload.place_of_supply : inv.place_of_supply;
        const interstate = isInterstate(req.ctx.tenantStateCode, nextPlace);
        const calc = computeTotals(
          payload.items.map((i: any) => ({
            quantity: Number(i.quantity ?? 1),
            unit_price: Number(i.unit_price ?? 0),
            discount_pct: Number(i.discount_pct ?? 0),
            gst_rate: Number(i.gst_rate ?? 18),
          })),
          interstate,
        );
        if (Number(inv.amount_paid || 0) > calc.total + 0.01) {
          throw conflict(
            `Updated invoice total (${calc.total}) cannot be less than allocated payments (${inv.amount_paid}).`,
          );
        }
        displayAmount = calc.total;
      }

      const requiredRight =
        actionType === 'reverse'
          ? 'invoices:reverse'
          : actionType === 'delete'
            ? 'invoices:delete'
            : 'invoices:approve';

      const policy = await getQuotationApprovalPolicy(req.ctx.tenantId, client);
      const selected = await selectEligibleApprover({
        tenantId: req.ctx.tenantId,
        permission: requiredRight,
        excludeUserIds: [req.ctx.userId],
        preferredStage: 'finance',
        client,
      });
      const approverId = selected.approverId;
      const escalateAfter = new Date(Date.now() + policy.escalateAfterHours * 3_600_000).toISOString();

      const labelMap: Record<string, string> = {
        edit: 'Edit invoice',
        reverse: 'Reverse invoice',
        delete: 'Delete invoice',
      };
      const approvalTitle = `${labelMap[actionType]} ${inv.code}`;
      const approvalPayload = {
        reason: cleanReason,
        ...(actionType === 'edit' ? { changes: payload } : {}),
      };

      const apRes = await client.query(
        `INSERT INTO approvals (tenant_id, entity, entity_id, entity_code, action_type, title, amount, payload,
              requested_by, approver_id, stage, level, total_levels, escalate_after, delegated_from, rule_snapshot)
         VALUES ($1,'invoices',$2,$3,$4,$5,$6,$7::jsonb,$8,$9,'finance',1,1,$10,$11,$12::jsonb) RETURNING *`,
        [
          req.ctx.tenantId,
          inv.id,
          inv.code,
          actionType,
          approvalTitle,
          displayAmount,
          JSON.stringify(approvalPayload),
          req.ctx.userId,
          approverId,
          escalateAfter,
          selected.delegatedFrom,
          JSON.stringify({ triggers: [`Invoice ${actionType} action request`] }),
        ],
      );

      if (approverId) {
        await notify(
          req.ctx.tenantId,
          approverId,
          `${labelMap[actionType]} ${inv.code} awaiting approval`,
          cleanReason,
          `/approvals`,
          'warning',
          client,
        );
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'invoices',
          entityId: inv.id,
          action: `request_${actionType}`,
          summary: `Requested ${actionType} on ${inv.doc_type} ${inv.code}: ${cleanReason}`,
        },
        client,
      );

      return apRes.rows[0];
    });

    res.status(201).json({ data: created });
  }),
);

/** Issue a document: proforma stays non-statutory; tax invoices/credit notes receive atomic FY GST numbering on issue. */
router.post(
  '/invoices/:id/issue',
  requirePermission('invoices:issue'),
  asyncHandler(async (req, res) => {
    const row = await withTransaction(async (client) => {
      const invRes = await client.query<any>(
        'SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const inv = invRes.rows[0];
      if (!inv) throw notFound();
      if (inv.status !== 'draft') throw conflict('Only draft documents can be issued');

      const itemCount = await client.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM invoice_items WHERE tenant_id = $1 AND invoice_id = $2',
        [req.ctx.tenantId, req.params.id],
      );
      if (Number(itemCount.rows[0]?.count ?? 0) === 0) {
        throw badRequest('Add at least one line item before issuing this document');
      }

      let finalCode = inv.code;
      if (inv.doc_type !== 'proforma' && (String(inv.code).startsWith('DRF-') || !String(inv.code).includes('/'))) {
        const tenantSettings = await client.query<{ settings: any }>(
          'SELECT settings FROM tenants WHERE id = $1',
          [req.ctx.tenantId],
        );
        const settings = tenantSettings.rows[0]?.settings ?? {};
        const customPrefix =
          inv.doc_type === 'credit_note'
            ? (settings.credit_note_prefix as string | undefined)
            : (settings.invoice_prefix as string | undefined);
        const statutory = await nextGstStatutoryCode(
          req.ctx.tenantId,
          inv.doc_type === 'credit_note' ? 'credit_note' : 'tax_invoice',
          inv.invoice_date ?? new Date(),
          client,
          customPrefix,
        );
        finalCode = statutory.code;
      }

      const res2 = await client.query(
        `UPDATE invoices SET code = $3, status = 'issued', issued_at = now(),
                balance = GREATEST(0, total - amount_paid), updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, req.params.id, finalCode],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'invoices',
          entityId: inv.id,
          action: 'issue',
          summary: `Issued ${inv.doc_type} ${finalCode} for ${Number(inv.total).toLocaleString('en-IN')}`,
          changes: finalCode !== inv.code ? { draft_code: inv.code, statutory_code: finalCode } : undefined,
        },
        client,
      );
      await notify(
        req.ctx.tenantId,
        null,
        `${inv.doc_type === 'proforma' ? 'Proforma' : inv.doc_type === 'credit_note' ? 'Credit note' : 'Tax invoice'} ${finalCode} issued`,
        `Total ${Number(inv.total).toLocaleString('en-IN')}`,
        `/invoices/${inv.id}`,
        'info',
        client,
      );
      return res2.rows[0];
    });
    res.json({ data: row });
  }),
);

router.post(
  '/invoices/:id/convert-to-tax-invoice',
  requirePermission('invoices:issue'),
  asyncHandler(async (req, res) => {
    const created = await withTransaction(async (client) => {
      const src = await client.query('SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const inv = src.rows[0];
      if (!inv) throw notFound();
      if (inv.doc_type !== 'proforma') throw conflict('Only proforma invoices can be converted');
      if (inv.status === 'void') throw conflict('This proforma has been voided');
      const items = await client.query('SELECT * FROM invoice_items WHERE tenant_id = $1 AND invoice_id = $2 ORDER BY sort_order', [
        req.ctx.tenantId, inv.id,
      ]);
      const code = await nextCode(req.ctx.tenantId, 'tax_invoice_draft', client);
      const res2 = await client.query(
        `INSERT INTO invoices (tenant_id, code, doc_type, account_id, sales_order_id, quotation_id, project_id,
              invoice_date, due_date, place_of_supply, is_interstate, status, notes, created_by)
         VALUES ($1,$2,'tax_invoice',$3,$4,$5,$6,CURRENT_DATE,$7,$8,$9,'draft',$10,$11) RETURNING *`,
        [req.ctx.tenantId, code, inv.account_id, inv.sales_order_id, inv.quotation_id, inv.project_id,
         inv.due_date, inv.place_of_supply, inv.is_interstate, inv.notes, req.ctx.userId],
      );
      for (const item of items.rows) {
        await client.query(
          `INSERT INTO invoice_items (tenant_id, invoice_id, product_id, description, hsn_sac,
                quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10)`,
          [req.ctx.tenantId, res2.rows[0].id, item.product_id, item.description, item.hsn_sac,
           item.quantity, item.unit_price, item.discount_pct, item.gst_rate, item.sort_order],
        );
      }
      await recalcInvoice(req.ctx.tenantId, res2.rows[0].id, client);
      await client.query(`UPDATE invoices SET status = 'void', updated_at = now() WHERE id = $1`, [inv.id]);
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'invoices', entityId: res2.rows[0].id, action: 'convert',
          summary: `Tax invoice draft ${code} raised from proforma ${inv.code}` },
        client,
      );
      const row = await client.query('SELECT * FROM invoices WHERE id = $1', [res2.rows[0].id]);
      return row.rows[0];
    });
    res.status(201).json({ data: created });
  }),
);

router.post(
  '/invoices/from-quotation/:quotationId',
  requirePermission('invoices:write'),
  asyncHandler(async (req, res) => {
    const created = await withTransaction(async (client) => {
      const q = await client.query('SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2', [
        req.ctx.tenantId, req.params.quotationId,
      ]);
      if (!q.rows[0]) throw notFound();
      const quotation = q.rows[0];
      if (quotation.document_type === 'technical_proposal') {
        throw conflict('Technical proposals cannot be invoiced directly. Attach commercial pricing or invoice from a linked Commercial Quotation.');
      }
      if (!quotation.account_id) {
        throw badRequest('Attach a customer account to the quotation before invoicing it');
      }
      const items = await client.query('SELECT * FROM quotation_items WHERE tenant_id = $1 AND quotation_id = $2 ORDER BY sort_order', [
        req.ctx.tenantId, quotation.id,
      ]);
      const acc = await client.query(
        'SELECT state_code, credit_terms_days FROM accounts WHERE id = $1 AND tenant_id = $2',
        [quotation.account_id, req.ctx.tenantId],
      );
      const place = quotation.place_of_supply ?? acc.rows[0]?.state_code ?? req.ctx.tenantStateCode;
      const docType = req.body?.doc_type ?? 'tax_invoice';
      const seqName = docType === 'proforma' ? 'proforma' : docType === 'credit_note' ? 'credit_note_draft' : 'tax_invoice_draft';
      const code = await nextCode(req.ctx.tenantId, seqName, client);
      const inv = await client.query(
        `INSERT INTO invoices (tenant_id, code, doc_type, account_id, quotation_id, invoice_date, due_date,
              place_of_supply, is_interstate, status, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,CURRENT_DATE, CURRENT_DATE + $6::int, $7,$8,'draft',$9,$10) RETURNING *`,
        [req.ctx.tenantId, code, docType, quotation.account_id, quotation.id,
         Number(acc.rows[0]?.credit_terms_days ?? 30), place,
         isInterstate(req.ctx.tenantStateCode, place), `Raised from quotation ${quotation.code}`, req.ctx.userId],
      );
      for (const item of items.rows) {
        await client.query(
          `INSERT INTO invoice_items (tenant_id, invoice_id, product_id, description, hsn_sac,
                quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10)`,
          [req.ctx.tenantId, inv.rows[0].id, item.product_id, item.description, item.hsn_sac,
           item.quantity, item.unit_price, item.discount_pct, item.gst_rate, item.sort_order],
        );
      }
      await recalcInvoice(req.ctx.tenantId, inv.rows[0].id, client);
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'invoices', entityId: inv.rows[0].id, action: 'create',
          summary: `Invoice ${code} created from quotation ${quotation.code}` },
        client,
      );
      const row = await client.query('SELECT * FROM invoices WHERE id = $1', [inv.rows[0].id]);
      return row.rows[0];
    });
    res.status(201).json({ data: created });
  }),
);

/* ------------------------------ PAYMENTS ----------------------------- */
function buildPaymentFilters(req: any) {
  const params: unknown[] = [req.ctx.tenantId];
  const where = ['p.tenant_id = $1'];
  if (req.query.mode && req.query.mode !== 'all') {
    params.push(String(req.query.mode));
    where.push(`p.mode = $${params.length}`);
  }
  if (req.query.account_id) {
    params.push(String(req.query.account_id));
    where.push(`p.account_id = $${params.length}`);
  }
  const q = String(req.query.q ?? req.query.search ?? '').trim();
  if (q) {
    params.push(`%${q}%`);
    where.push(`(p.code ILIKE $${params.length} OR p.reference ILIKE $${params.length} OR a.legal_name ILIKE $${params.length})`);
  }
  return { where: where.join(' AND '), params };
}

router.get(
  '/payments',
  requirePermission('payments:read'),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset } = paginate(req.query as Record<string, unknown>);
    const { where, params } = buildPaymentFilters(req);
    const sortMap: Record<string, string> = {
      received_on: 'p.received_on',
      amount: 'p.amount',
      created_at: 'p.created_at',
      code: 'p.code',
    };
    const sortCol = sortMap[String(req.query.sort ?? '')] ?? 'p.received_on';
    const dir = String(req.query.dir ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const countRow = await one<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM payments p LEFT JOIN accounts a ON a.id = p.account_id WHERE ${where}`,
      params,
    );
    const rows = await query(
      `SELECT p.*, a.legal_name AS account_name,
              (SELECT COUNT(*)::int FROM payment_allocations pa WHERE pa.payment_id = p.id) AS allocation_count
         FROM payments p LEFT JOIN accounts a ON a.id = p.account_id
        WHERE ${where}
        ORDER BY ${sortCol} ${dir} NULLS LAST, p.created_at DESC
        LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    res.json({
      data: rows,
      meta: { page, pageSize, total: Number(countRow?.count ?? 0) },
    });
  }),
);

router.get(
  '/payments/export',
  requirePermission('payments:read'),
  asyncHandler(async (req, res) => {
    const { where, params } = buildPaymentFilters(req);
    const rows = await query(
      `SELECT p.*, a.legal_name AS account_name,
              (SELECT COUNT(*)::int FROM payment_allocations pa WHERE pa.payment_id = p.id) AS allocation_count
         FROM payments p LEFT JOIN accounts a ON a.id = p.account_id
        WHERE ${where}
        ORDER BY p.received_on DESC, p.created_at DESC LIMIT 5000`,
      params,
    );
    const cols = Object.keys(rows[0] ?? {});
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [cols.join(','), ...rows.map((r: any) => cols.map((c) => esc(r[c])).join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="payments-export.csv"');
    res.send(csv);
  }),
);

router.get(
  '/payments/:id',
  requirePermission('payments:read'),
  asyncHandler(async (req, res) => {
    const [row, allocations] = await Promise.all([
      one(
        `SELECT p.*, a.legal_name AS account_name,
                (SELECT COUNT(*)::int FROM payment_allocations pa WHERE pa.payment_id = p.id) AS allocation_count
           FROM payments p LEFT JOIN accounts a ON a.id = p.account_id
          WHERE p.tenant_id = $1 AND p.id = $2`,
        [req.ctx.tenantId, req.params.id],
      ),
      query(
        `SELECT pa.id, pa.invoice_id, pa.amount, pa.created_at,
                i.code AS invoice_code, i.invoice_date, i.total AS invoice_total, i.balance AS invoice_balance, i.status AS invoice_status
           FROM payment_allocations pa
           JOIN invoices i ON i.id = pa.invoice_id
          WHERE pa.tenant_id = $1 AND pa.payment_id = $2
          ORDER BY pa.created_at ASC`,
        [req.ctx.tenantId, req.params.id],
      ),
    ]);
    if (!row) throw notFound();
    res.json({ data: { ...row, allocations } });
  }),
);

router.get(
  '/payments/:id/allocations',
  requirePermission('payments:read'),
  asyncHandler(async (req, res) => {
    const pay = await one('SELECT id FROM payments WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!pay) throw notFound();
    const allocations = await query(
      `SELECT pa.id, pa.invoice_id, pa.amount, pa.created_at,
              i.code AS invoice_code, i.invoice_date, i.total AS invoice_total, i.balance AS invoice_balance, i.status AS invoice_status
         FROM payment_allocations pa
         JOIN invoices i ON i.id = pa.invoice_id
        WHERE pa.tenant_id = $1 AND pa.payment_id = $2
        ORDER BY pa.created_at ASC`,
      [req.ctx.tenantId, req.params.id],
    );
    res.json({ data: allocations });
  }),
);

router.patch(
  '/payments/:id',
  requirePermission('payments:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const updated = await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT * FROM payments WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const payment = existing.rows[0];
      if (!payment) throw notFound();

      const allocRes = await client.query<{ total: string }>(
        'SELECT COALESCE(SUM(amount),0)::text AS total FROM payment_allocations WHERE tenant_id = $1 AND payment_id = $2',
        [req.ctx.tenantId, payment.id],
      );
      const allocated = Number(allocRes.rows[0]?.total ?? 0);
      const nextAmount = b.amount !== undefined ? Number(b.amount) : Number(payment.amount);
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
        throw badRequest('Amount must be a positive number');
      }
      if (nextAmount + 0.01 < allocated) {
        throw conflict(`Amount cannot be less than already allocated total (${allocated.toLocaleString('en-IN')})`);
      }

      const rowRes = await client.query(
        `UPDATE payments SET
            account_id = COALESCE($3, account_id),
            amount = $4,
            unallocated = $5,
            mode = COALESCE($6, mode),
            reference = COALESCE($7, reference),
            received_on = COALESCE($8, received_on),
            notes = COALESCE($9, notes),
            status = COALESCE($10, status)
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [
          req.ctx.tenantId,
          payment.id,
          b.account_id ?? null,
          nextAmount,
          Math.max(0, nextAmount - allocated),
          b.mode ?? null,
          b.reference ?? null,
          b.received_on ?? null,
          b.notes ?? null,
          b.status ?? null,
        ],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'payments',
          entityId: payment.id,
          action: 'update',
          summary: `Updated receipt ${payment.code}`,
        },
        client,
      );
      return rowRes.rows[0];
    });
    res.json({ data: updated });
  }),
);

router.delete(
  '/payments/:id',
  requirePermission('payments:delete'),
  asyncHandler(async (req, res) => {
    await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT * FROM payments WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const payment = existing.rows[0];
      if (!payment) throw notFound();

      const allocRes = await client.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM payment_allocations WHERE tenant_id = $1 AND payment_id = $2',
        [req.ctx.tenantId, payment.id],
      );
      if (Number(allocRes.rows[0]?.count ?? 0) > 0) {
        throw conflict('This receipt is allocated to invoices and cannot be deleted.');
      }

      await client.query('DELETE FROM payments WHERE tenant_id = $1 AND id = $2', [
        req.ctx.tenantId,
        payment.id,
      ]);
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'payments',
          entityId: payment.id,
          action: 'delete',
          summary: `Deleted receipt ${payment.code}`,
        },
        client,
      );
    });
    res.status(204).send();
  }),
);

router.post(
  '/payments',
  requirePermission('payments:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const amount = Number(b.amount);
    if (!b.account_id || !Number.isFinite(amount) || amount <= 0) {
      throw badRequest('Account and a positive payment amount are required');
    }
    const created = await withTransaction(async (client) => {
      const acc = await client.query('SELECT id FROM accounts WHERE tenant_id = $1 AND id = $2', [
        req.ctx.tenantId, b.account_id,
      ]);
      if (!acc.rows[0]) throw badRequest('Account not found in this workspace');

      const code = await nextCode(req.ctx.tenantId, 'payment', client);
      const allocations: { invoiceId: string; amount: number }[] = Array.isArray(b.allocations) ? b.allocations : [];
      for (const alloc of allocations) {
        const aAmt = Number(alloc?.amount);
        if (!alloc?.invoiceId || !Number.isFinite(aAmt) || aAmt <= 0) {
          throw badRequest('Each allocation must have a valid invoiceId and positive amount');
        }
      }
      const allocated = allocations.reduce((s, a) => s + Number(a.amount), 0);
      if (allocated > amount + 0.01) throw badRequest('Allocations cannot exceed the payment amount');
      const pay = await client.query(
        `INSERT INTO payments (tenant_id, code, account_id, amount, unallocated, mode, reference, received_on, status, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8,CURRENT_DATE),$9,$10,$11) RETURNING *`,
        [req.ctx.tenantId, code, b.account_id, amount, Math.max(0, amount - allocated), b.mode ?? 'neft',
         b.reference ?? null, b.received_on ?? null, b.status ?? 'received', b.notes ?? null, req.ctx.userId],
      );
      for (const alloc of allocations) {
        const allocAmt = Number(alloc.amount);
        const inv = await client.query('SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
          req.ctx.tenantId, alloc.invoiceId,
        ]);
        const invoice = inv.rows[0];
        if (!invoice) throw badRequest('Invoice not found for allocation');
        if (invoice.account_id !== b.account_id) {
          throw badRequest(`Invoice ${invoice.code} belongs to a different account`);
        }
        if (['draft', 'void', 'cancelled', 'paid'].includes(invoice.status)) {
          throw conflict(`Invoice ${invoice.code} cannot accept payments in ${invoice.status} status`);
        }
        if (allocAmt > Number(invoice.balance) + 0.01) {
          throw badRequest(`Allocation exceeds the outstanding balance of ${invoice.code}`);
        }
        await client.query(
          `INSERT INTO payment_allocations (tenant_id, payment_id, invoice_id, amount) VALUES ($1,$2,$3,$4)`,
          [req.ctx.tenantId, pay.rows[0].id, alloc.invoiceId, allocAmt],
        );
        const newPaid = Math.round((Number(invoice.amount_paid) + allocAmt) * 100) / 100;
        const newBalance = Math.max(0, Math.round((Number(invoice.balance) - allocAmt) * 100) / 100);
        await client.query(
          `UPDATE invoices SET amount_paid = $3, balance = $4,
                  status = CASE WHEN $4 <= 0.01 THEN 'paid' ELSE 'partially_paid' END,
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, invoice.id, newPaid, newBalance],
        );
      }
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'payments', entityId: pay.rows[0].id, action: 'create',
          summary: `Receipt ${code} for ${amount.toLocaleString('en-IN')}` },
        client,
      );
      return pay.rows[0];
    });
    res.status(201).json({ data: created });
  }),
);

router.post(
  '/payments/:id/allocate',
  requirePermission('payments:write'),
  asyncHandler(async (req, res) => {
    const { invoiceId, amount } = req.body ?? {};
    const amt = Number(amount);
    if (!invoiceId || !Number.isFinite(amt) || amt <= 0) {
      throw badRequest('invoiceId and a positive allocation amount are required');
    }
    await withTransaction(async (client) => {
      const payRes = await client.query('SELECT * FROM payments WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const payment = payRes.rows[0];
      if (!payment) throw notFound();
      if (['reversed', 'bounced'].includes(String(payment.status))) {
        throw conflict(`Cannot allocate a ${payment.status} receipt`);
      }
      if (amt > Number(payment.unallocated) + 0.01) throw badRequest('Amount exceeds unallocated balance');
      const invRes = await client.query('SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, invoiceId,
      ]);
      const invoice = invRes.rows[0];
      if (!invoice) throw notFound('Invoice not found');
      if (invoice.account_id !== payment.account_id) {
        throw badRequest(`Invoice ${invoice.code} belongs to a different account`);
      }
      if (['draft', 'void', 'cancelled', 'paid'].includes(invoice.status)) {
        throw conflict(`Invoice ${invoice.code} cannot accept payments in ${invoice.status} status`);
      }
      if (amt > Number(invoice.balance) + 0.01) {
        throw badRequest(`Allocation exceeds the outstanding balance of ${invoice.code}`);
      }
      await client.query(
        'INSERT INTO payment_allocations (tenant_id, payment_id, invoice_id, amount) VALUES ($1,$2,$3,$4)',
        [req.ctx.tenantId, payment.id, invoiceId, amt],
      );
      await client.query(
        'UPDATE payments SET unallocated = GREATEST(0, unallocated - $3) WHERE tenant_id = $1 AND id = $2',
        [req.ctx.tenantId, payment.id, amt],
      );
      const newPaid = Math.round((Number(invoice.amount_paid) + amt) * 100) / 100;
      const newBalance = Math.max(0, Math.round((Number(invoice.balance) - amt) * 100) / 100);
      await client.query(
        `UPDATE invoices SET amount_paid = $3, balance = $4,
                status = CASE WHEN $4 <= 0.01 THEN 'paid' ELSE 'partially_paid' END, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, invoiceId, newPaid, newBalance],
      );
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'payments', entityId: payment.id, action: 'allocate',
          summary: `Allocated ${amt.toLocaleString('en-IN')} to ${invoice.code}` },
        client,
      );
    });
    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/payments/:id/unallocate',
  requirePermission('payments:write'),
  asyncHandler(async (req, res) => {
    const { allocationId, invoiceId, reason } = req.body ?? {};
    const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim() : null;

    const result = await withTransaction(async (client) => {
      const payRes = await client.query('SELECT * FROM payments WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const payment = payRes.rows[0];
      if (!payment) throw notFound('Receipt not found');
      if (['reversed', 'bounced'].includes(String(payment.status))) {
        throw conflict(`Receipt is already ${payment.status}`);
      }

      const allocQuery = allocationId
        ? 'SELECT * FROM payment_allocations WHERE tenant_id = $1 AND payment_id = $2 AND id = $3 FOR UPDATE'
        : invoiceId
          ? 'SELECT * FROM payment_allocations WHERE tenant_id = $1 AND payment_id = $2 AND invoice_id = $3 FOR UPDATE'
          : 'SELECT * FROM payment_allocations WHERE tenant_id = $1 AND payment_id = $2 FOR UPDATE';
      const allocParams = allocationId
        ? [req.ctx.tenantId, payment.id, allocationId]
        : invoiceId
          ? [req.ctx.tenantId, payment.id, invoiceId]
          : [req.ctx.tenantId, payment.id];

      const allocRows = (await client.query<{ id: string; invoice_id: string; amount: string }>(allocQuery, allocParams)).rows;
      if (allocRows.length === 0) {
        throw notFound('No matching invoice allocation found on this receipt');
      }

      let releasedTotal = 0;
      const affectedInvoiceCodes: string[] = [];

      for (const alloc of allocRows) {
        const amt = Number(alloc.amount);
        releasedTotal += amt;

        const invRes = await client.query<any>(
          'SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
          [req.ctx.tenantId, alloc.invoice_id],
        );
        const inv = invRes.rows[0];
        if (inv && !['void', 'cancelled'].includes(inv.status)) {
          const nextPaid = Math.max(0, Math.round((Number(inv.amount_paid) - amt) * 100) / 100);
          const nextBalance = Math.round((Number(inv.balance) + amt) * 100) / 100;
          const isOverdue = inv.due_date && new Date(inv.due_date) < new Date(new Date().toISOString().slice(0, 10));
          const nextStatus =
            nextBalance <= 0.01 ? 'paid' : nextPaid > 0 ? 'partially_paid' : isOverdue ? 'overdue' : 'issued';

          await client.query(
            `UPDATE invoices SET amount_paid = $3, balance = $4, status = $5, updated_at = now()
              WHERE tenant_id = $1 AND id = $2`,
            [req.ctx.tenantId, inv.id, nextPaid, nextBalance, nextStatus],
          );
          affectedInvoiceCodes.push(inv.code);
        }

        await client.query('DELETE FROM payment_allocations WHERE tenant_id = $1 AND id = $2', [
          req.ctx.tenantId, alloc.id,
        ]);
      }

      const updatedPay = await client.query(
        `UPDATE payments SET unallocated = LEAST(amount, unallocated + $3)
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, payment.id, releasedTotal],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'payments',
          entityId: payment.id,
          action: 'unallocate',
          summary: `Unallocated ₹${releasedTotal.toLocaleString('en-IN')} from receipt ${payment.code} (${affectedInvoiceCodes.join(', ') || 'invoice'})${cleanReason ? `: ${cleanReason}` : ''}`,
          changes: { released_total: releasedTotal, affected_invoices: affectedInvoiceCodes },
        },
        client,
      );

      return { payment: updatedPay.rows[0], releasedAmount: releasedTotal, affectedInvoices: affectedInvoiceCodes };
    });

    res.json({ data: result });
  }),
);

router.post(
  '/payments/:id/reverse',
  requirePermission('payments:write'),
  asyncHandler(async (req, res) => {
    const { reason, bounced } = req.body ?? {};
    const cleanReason = String(reason ?? '').trim();
    if (cleanReason.length < 3) {
      throw badRequest('A reversal or bounce reason (minimum 3 characters) is mandatory');
    }

    const result = await withTransaction(async (client) => {
      const payRes = await client.query('SELECT * FROM payments WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const payment = payRes.rows[0];
      if (!payment) throw notFound('Receipt not found');
      if (['reversed', 'bounced'].includes(String(payment.status))) {
        throw conflict(`Receipt ${payment.code} has already been ${payment.status}`);
      }

      const allocRows = (
        await client.query<{ id: string; invoice_id: string; amount: string }>(
          'SELECT id, invoice_id, amount FROM payment_allocations WHERE tenant_id = $1 AND payment_id = $2 FOR UPDATE',
          [req.ctx.tenantId, payment.id],
        )
      ).rows;

      let releasedTotal = 0;
      const affectedInvoices: string[] = [];

      for (const alloc of allocRows) {
        const amt = Number(alloc.amount);
        releasedTotal += amt;
        const invRes = await client.query<any>(
          'SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
          [req.ctx.tenantId, alloc.invoice_id],
        );
        const inv = invRes.rows[0];
        if (inv && !['void', 'cancelled'].includes(inv.status)) {
          const nextPaid = Math.max(0, Math.round((Number(inv.amount_paid) - amt) * 100) / 100);
          const nextBalance = Math.round((Number(inv.balance) + amt) * 100) / 100;
          const isOverdue = inv.due_date && new Date(inv.due_date) < new Date(new Date().toISOString().slice(0, 10));
          const nextStatus =
            nextBalance <= 0.01 ? 'paid' : nextPaid > 0 ? 'partially_paid' : isOverdue ? 'overdue' : 'issued';

          await client.query(
            `UPDATE invoices SET amount_paid = $3, balance = $4, status = $5, updated_at = now()
              WHERE tenant_id = $1 AND id = $2`,
            [req.ctx.tenantId, inv.id, nextPaid, nextBalance, nextStatus],
          );
          affectedInvoices.push(inv.code);
        }
      }

      if (allocRows.length > 0) {
        await client.query('DELETE FROM payment_allocations WHERE tenant_id = $1 AND payment_id = $2', [
          req.ctx.tenantId, payment.id,
        ]);
      }

      const nextStatus = bounced ? 'bounced' : 'reversed';
      const nextNotes = [
        payment.notes ? String(payment.notes).trim() : '',
        `[${bounced ? 'Bounced' : 'Reversed'}: ${cleanReason}]`,
      ]
        .filter(Boolean)
        .join('\n');

      const updatedPay = await client.query(
        `UPDATE payments SET status = $3, unallocated = 0, notes = $4
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, payment.id, nextStatus, nextNotes],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'payments',
          entityId: payment.id,
          action: bounced ? 'bounce' : 'reverse',
          summary: `${bounced ? 'Marked cheque/receipt bounced' : 'Reversed receipt'} ${payment.code} (₹${Number(payment.amount).toLocaleString('en-IN')}): ${cleanReason}`,
          changes: { status: nextStatus, released_total: releasedTotal, affected_invoices: affectedInvoices, reason: cleanReason },
        },
        client,
      );

      await notify(
        req.ctx.tenantId,
        payment.created_by ?? null,
        `Receipt ${payment.code} ${nextStatus}`,
        `${affectedInvoices.length ? `Restored balance on ${affectedInvoices.join(', ')} — ` : ''}${cleanReason}`,
        '/payments',
        'warning',
        client,
      );

      return { payment: updatedPay.rows[0], releasedAmount: releasedTotal, affectedInvoices };
    });

    res.json({ data: result });
  }),
);

/* --------------------------- FINANCE ANALYTICS ------------------------ */
router.get(
  '/finance/aging',
  requirePermission('invoices:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT a.legal_name AS account_name, a.id AS account_id,
              SUM(CASE WHEN CURRENT_DATE - i.due_date <= 0 THEN i.balance ELSE 0 END)::float AS current,
              SUM(CASE WHEN CURRENT_DATE - i.due_date BETWEEN 1 AND 30 THEN i.balance ELSE 0 END)::float AS d1_30,
              SUM(CASE WHEN CURRENT_DATE - i.due_date BETWEEN 31 AND 60 THEN i.balance ELSE 0 END)::float AS d31_60,
              SUM(CASE WHEN CURRENT_DATE - i.due_date BETWEEN 61 AND 90 THEN i.balance ELSE 0 END)::float AS d61_90,
              SUM(CASE WHEN CURRENT_DATE - i.due_date > 90 THEN i.balance ELSE 0 END)::float AS d90_plus,
              SUM(i.balance)::float AS total
         FROM invoices i JOIN accounts a ON a.id = i.account_id
        WHERE i.tenant_id = $1 AND i.status IN ('issued','partially_paid','overdue') AND i.balance > 0
        GROUP BY a.id, a.legal_name ORDER BY total DESC`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.get(
  '/finance/gst-summary',
  requirePermission('invoices:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT to_char(date_trunc('month', invoice_date),'Mon YYYY') AS period,
              date_trunc('month', invoice_date) AS bucket,
              SUM(taxable_value)::float AS taxable_value,
              SUM(cgst)::float AS cgst, SUM(sgst)::float AS sgst, SUM(igst)::float AS igst,
              SUM(total)::float AS total, COUNT(*)::int AS documents
         FROM invoices
        WHERE tenant_id = $1 AND doc_type = 'tax_invoice' AND status NOT IN ('draft','void','cancelled')
        GROUP BY 1,2 ORDER BY 2 DESC LIMIT 12`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.get(
  '/finance/collections',
  requirePermission('payments:read'),
  asyncHandler(async (req, res) => {
    const [recent, dueSoon] = await Promise.all([
      query(
        `SELECT p.*, a.legal_name AS account_name FROM payments p
           LEFT JOIN accounts a ON a.id = p.account_id
          WHERE p.tenant_id = $1 ORDER BY p.received_on DESC LIMIT 12`,
        [req.ctx.tenantId],
      ),
      query(
        `SELECT i.id, i.code, i.due_date, i.balance, i.total, a.legal_name AS account_name,
                (i.due_date - CURRENT_DATE) AS days_left
           FROM invoices i LEFT JOIN accounts a ON a.id = i.account_id
          WHERE i.tenant_id = $1 AND i.status IN ('issued','partially_paid') AND i.balance > 0
            AND i.due_date BETWEEN CURRENT_DATE - 30 AND CURRENT_DATE + 15
          ORDER BY i.due_date LIMIT 12`,
        [req.ctx.tenantId],
      ),
    ]);
    res.json({ data: { recent_payments: recent, due_soon: dueSoon } });
  }),
);

export default router;
