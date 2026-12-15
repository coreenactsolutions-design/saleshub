import { Router } from 'express';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { computeTotals, isInterstate, GST_STATES } from '../core/gst';
import { can } from '../core/permissions';
import { nextCode } from '../core/numbering';
import { recordAudit, notify } from '../core/audit';
import {
  applyQuotationEdit,
  assertQuotationDownstreamClear,
  assertQuotationRelations,
  deleteQuotation,
  recalcQuotation,
  reverseQuotation,
  writeQuotationItems,
} from '../core/commercialActions';
import { ensureCustomerAccountForDeal } from '../core/customerLifecycle';
import {
  assertNotSelfApproval,
  evaluateQuotationApprovalRules,
  getQuotationApprovalPolicy,
  selectEligibleApprover,
} from '../core/approvalEngine';

const router = Router();
router.use(authenticate);
router.use(['/products', '/price-lists', '/quotations', '/sales-orders', '/contracts'], requireModule('commercial'));

/* ------------------------------ PRODUCTS ----------------------------- */
router.use(
  '/products',
  createResourceRouter({
    name: 'products',
    table: 'products',
    permission: 'products',
    codeSeq: 'product',
    fields: {
      name: 'text', type: 'text', category: 'text', description: 'text', hsn_sac: 'text',
      uom: 'text', list_price: 'money', cost_price: 'money', gst_rate: 'number',
      billing_model: 'text', is_active: 'bool',
    },
    searchColumns: ['code', 'name', 'category', 'hsn_sac'],
    filterColumns: ['type', 'category', 'is_active', 'billing_model'],
    sortable: ['created_at', 'name', 'list_price'],
    defaultSort: 'name asc',
  }),
);

router.use(
  '/price-lists',
  createResourceRouter({
    name: 'price-lists',
    table: 'price_lists',
    permission: 'products',
    fields: {
      name: 'text', currency: 'text', valid_from: 'date', valid_to: 'date',
      is_default: 'bool', status: 'text',
    },
    searchColumns: ['name'],
    filterColumns: ['status', 'is_default'],
    sortable: ['created_at', 'name'],
    defaultSort: 'created_at desc',
    select: `t.*, (SELECT COUNT(*)::int FROM price_list_items i WHERE i.price_list_id = t.id) AS item_count`,
  }),
);

router.get(
  '/price-lists/:id/items',
  requirePermission('products:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT i.*, p.name AS product_name, p.code AS product_code, p.gst_rate
         FROM price_list_items i JOIN products p ON p.id = i.product_id
        WHERE i.tenant_id = $1 AND i.price_list_id = $2 ORDER BY p.name`,
      [req.ctx.tenantId, req.params.id],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/price-lists/:id/items',
  requirePermission('products:write'),
  asyncHandler(async (req, res) => {
    const { productId, price, discountPct } = req.body ?? {};
    if (!productId || price === undefined) throw badRequest('productId and price are required');
    const numericPrice = Number(price);
    const numericDisc = discountPct !== undefined ? Number(discountPct) : 0;
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      throw badRequest('Price must be a non-negative number');
    }
    if (!Number.isFinite(numericDisc) || numericDisc < 0 || numericDisc > 100) {
      throw badRequest('Discount percentage must be between 0 and 100');
    }
    const [pl, prod] = await Promise.all([
      one('SELECT id FROM price_lists WHERE tenant_id = $1 AND id = $2', [req.ctx.tenantId, req.params.id]),
      one('SELECT id FROM products WHERE tenant_id = $1 AND id = $2', [req.ctx.tenantId, productId]),
    ]);
    if (!pl) throw notFound('Price list not found');
    if (!prod) throw badRequest('Product not found in this workspace');
    const row = await one(
      `INSERT INTO price_list_items (tenant_id, price_list_id, product_id, price, discount_pct)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.ctx.tenantId, req.params.id, productId, numericPrice, numericDisc],
    );
    res.status(201).json({ data: row });
  }),
);

router.patch(
  '/price-lists/:id/items/:itemId',
  requirePermission('products:write'),
  asyncHandler(async (req, res) => {
    const { price, discountPct } = req.body ?? {};
    if (price === undefined && discountPct === undefined) {
      throw badRequest('price or discountPct is required');
    }
    const row = await one(
      `UPDATE price_list_items
          SET price = COALESCE($4, price),
              discount_pct = COALESCE($5, discount_pct)
        WHERE tenant_id = $1 AND price_list_id = $2 AND id = $3
        RETURNING *`,
      [req.ctx.tenantId, req.params.id, req.params.itemId, price ?? null, discountPct ?? null],
    );
    if (!row) throw notFound();
    res.json({ data: row });
  }),
);

router.delete(
  '/price-lists/:id/items/:itemId',
  requirePermission('products:delete'),
  asyncHandler(async (req, res) => {
    const deleted = await query(
      'DELETE FROM price_list_items WHERE tenant_id = $1 AND price_list_id = $2 AND id = $3 RETURNING id',
      [req.ctx.tenantId, req.params.id, req.params.itemId],
    );
    if (!deleted.length) throw notFound();
    res.status(204).send();
  }),
);

/* ----------------------------- QUOTATIONS ---------------------------- */

router.get(
  '/quotations',
  requirePermission('quotations:read'),
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Number(req.query.pageSize ?? 25));
    const params: unknown[] = [req.ctx.tenantId];
    const where = ['q.tenant_id = $1'];
    if (req.query.status && req.query.status !== 'all') {
      params.push(req.query.status);
      where.push(`q.status = $${params.length}`);
    }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`(q.code ILIKE $${params.length} OR q.title ILIKE $${params.length})`);
    }
    const rows = await query(
      `SELECT q.*, a.legal_name AS account_name, o.name AS opportunity_name,
              COALESCE(a.legal_name, o.name) AS display_account_name,
              u.full_name AS owner_name
         FROM quotations q
         LEFT JOIN accounts a ON a.id = q.account_id
         LEFT JOIN opportunities o ON o.id = q.opportunity_id
         LEFT JOIN users u ON u.id = q.owner_id
        WHERE ${where.join(' AND ')}
        ORDER BY q.created_at DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params,
    );
    const count = await one<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM quotations q WHERE ${where.join(' AND ')}`, params,
    );
    res.json({ data: rows, meta: { page, pageSize, total: Number(count?.count ?? 0) } });
  }),
);

router.get(
  '/quotations/approval-policy',
  requirePermission('quotations:read'),
  asyncHandler(async (req, res) => {
    const policy = await getQuotationApprovalPolicy(req.ctx.tenantId);
    res.json({ data: policy });
  }),
);

router.put(
  '/quotations/approval-policy',
  requirePermission('quotations:approve'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const current = await getQuotationApprovalPolicy(req.ctx.tenantId);
    const level2MinDiscountPct = Math.max(0, Math.min(100, Number(b.level2MinDiscountPct ?? current.level2MinDiscountPct)));
    const level2MinTotal = Math.max(0, Number(b.level2MinTotal ?? current.level2MinTotal));
    const reminderAfterHours = Math.max(1, Math.min(168, Number(b.reminderAfterHours ?? current.reminderAfterHours)));
    const escalateAfterHours = Math.max(1, Math.min(336, Number(b.escalateAfterHours ?? current.escalateAfterHours)));
    const nextPolicy = {
      level2MinDiscountPct,
      level2MinTotal,
      reminderAfterHours,
      escalateAfterHours,
    };
    await query(
      `UPDATE tenants
          SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{quotation_approval}', $2::jsonb, true),
              updated_at = now()
        WHERE id = $1`,
      [req.ctx.tenantId, JSON.stringify(nextPolicy)],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'quotations',
      action: 'update_approval_policy',
      summary: `Updated quotation approval rules (Level 2 >= ${level2MinDiscountPct}% discount or ₹${level2MinTotal.toLocaleString('en-IN')}, SLA ${escalateAfterHours}h)`,
      changes: nextPolicy,
    });
    res.json({ data: nextPolicy });
  }),
);

router.get(
  '/quotations/:id',
  requirePermission('quotations:read'),
  asyncHandler(async (req, res) => {
    const head = await one(
      `SELECT q.*, a.legal_name AS account_name, a.gstin AS account_gstin, a.billing_address,
              a.city AS account_city, a.state AS account_state, a.state_code AS account_state_code,
              u.full_name AS owner_name, o.name AS opportunity_name
         FROM quotations q
         LEFT JOIN accounts a ON a.id = q.account_id
         LEFT JOIN users u ON u.id = q.owner_id
         LEFT JOIN opportunities o ON o.id = q.opportunity_id
        WHERE q.tenant_id = $1 AND q.id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!head) throw notFound();
    const [items, tenant, pendingApprovals, linkedOrders, linkedInvoices] = await Promise.all([
      query(
        'SELECT * FROM quotation_items WHERE tenant_id = $1 AND quotation_id = $2 ORDER BY sort_order',
        [req.ctx.tenantId, req.params.id],
      ),
      one(
        `SELECT name, legal_name, gstin, pan, state_code, address_line1, city, state, pincode,
                brand_color, logo_initials, settings
           FROM tenants WHERE id = $1`,
        [req.ctx.tenantId],
      ),
      query(
        `SELECT ap.*, u.full_name AS requested_by_name, a.full_name AS approver_name, d.full_name AS delegated_from_name
           FROM approvals ap
           LEFT JOIN users u ON u.id = ap.requested_by
           LEFT JOIN users a ON a.id = ap.approver_id
           LEFT JOIN users d ON d.id = ap.delegated_from
          WHERE ap.tenant_id = $1 AND ap.entity = 'quotations' AND ap.entity_id = $2 AND ap.status = 'pending'
          ORDER BY ap.created_at DESC`,
        [req.ctx.tenantId, req.params.id],
      ),
      query(
        `SELECT id, code, status FROM sales_orders WHERE tenant_id = $1 AND quotation_id = $2`,
        [req.ctx.tenantId, req.params.id],
      ),
      query(
        `SELECT id, code, status FROM invoices WHERE tenant_id = $1 AND quotation_id = $2`,
        [req.ctx.tenantId, req.params.id],
      ),
    ]);
    res.json({
      data: {
        ...head,
        items,
        supplier: tenant,
        pendingApprovals,
        linkedOrders,
        linkedInvoices,
      },
    });
  }),
);

router.post(
  '/quotations',
  requirePermission('quotations:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    if (!b.title) throw badRequest('A quotation title is required');
    const created = await withTransaction(async (client) => {
      await assertQuotationRelations(req.ctx.tenantId, b, client);
      let accountId: string | null = b.account_id || null;
      let contactId: string | null = b.contact_id || null;
      if (b.opportunity_id && (!accountId || !contactId)) {
        const oppRow = await client.query(
          'SELECT account_id, contact_id FROM opportunities WHERE tenant_id = $1 AND id = $2',
          [req.ctx.tenantId, b.opportunity_id],
        );
        if (oppRow.rows[0]) {
          accountId = accountId ?? oppRow.rows[0].account_id ?? null;
          contactId = contactId ?? oppRow.rows[0].contact_id ?? null;
        }
      }
      const code = await nextCode(req.ctx.tenantId, 'quotation', client);
      const res2 = await client.query(
        `INSERT INTO quotations (tenant_id, code, title, account_id, contact_id, opportunity_id,
              owner_id, status, valid_until, place_of_supply, advance_pct, terms, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'draft',$8,$9,$10,$11,$12) RETURNING *`,
        [
          req.ctx.tenantId, code, b.title, accountId, contactId,
          b.opportunity_id || null, b.owner_id ?? req.ctx.userId, b.valid_until || null,
          b.place_of_supply ?? req.ctx.tenantStateCode, b.advance_pct ?? 100, b.terms ?? null, b.notes ?? null,
        ],
      );
      await writeQuotationItems(req.ctx.tenantId, res2.rows[0].id, b.items ?? [], client);
      const totals = await recalcQuotation(req.ctx.tenantId, res2.rows[0].id, client);
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'quotations', entityId: res2.rows[0].id, action: 'create',
          summary: `Created quotation ${code}` },
        client,
      );
      return { ...res2.rows[0], ...totals };
    });
    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/quotations/:id',
  requirePermission('quotations:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const canApprove = can(req.ctx.permissions, 'quotations:approve');
    const updated = await withTransaction((client) =>
      applyQuotationEdit(client, req.ctx, req.params.id, b, {
        bypassLock: canApprove,
        reason: typeof b.reason === 'string' ? b.reason.trim() : undefined,
      }),
    );
    res.json({ data: updated });
  }),
);

router.post(
  '/quotations/:id/reverse',
  requirePermission('quotations:reverse'),
  asyncHandler(async (req, res) => {
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) throw badRequest('A reversal reason is required');
    const updated = await withTransaction((client) =>
      reverseQuotation(client, req.ctx, req.params.id, reason),
    );
    res.json({ data: updated });
  }),
);

router.delete(
  '/quotations/:id',
  requirePermission('quotations:delete'),
  asyncHandler(async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined;
    await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT status FROM quotations WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      if (!existing.rows[0]) throw notFound('Quotation not found');
      if (
        ['approved', 'accepted'].includes(existing.rows[0].status) &&
        !can(req.ctx.permissions, 'quotations:approve')
      ) {
        throw forbidden('Deleting an approved quotation requires approval rights or an approval request');
      }
      await deleteQuotation(client, req.ctx, req.params.id, reason);
    });
    res.status(204).send();
  }),
);

router.post(
  '/quotations/:id/request-action',
  requirePermission('quotations:write'),
  asyncHandler(async (req, res) => {
    const { actionType, reason, payload } = req.body ?? {};
    if (!['edit', 'reverse', 'delete'].includes(actionType)) {
      throw badRequest('actionType must be edit, reverse, or delete');
    }
    const cleanReason = String(reason ?? '').trim();
    if (!cleanReason) throw badRequest('Please provide a reason for this request');

    const created = await withTransaction(async (client) => {
      const qRes = await client.query(
        'SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const q = qRes.rows[0];
      if (!q) throw notFound('Quotation not found');

      if (actionType === 'reverse') {
        if (q.status === 'reversed') throw conflict('Quotation is already reversed');
        await assertQuotationDownstreamClear(req.ctx.tenantId, q.id, 'reverse', client);
      } else if (actionType === 'delete') {
        await assertQuotationDownstreamClear(req.ctx.tenantId, q.id, 'delete', client);
      } else if (actionType === 'edit') {
        if (q.status === 'reversed') throw conflict('Reversed quotations cannot be edited');
        if (['approved', 'accepted'].includes(q.status)) {
          await assertQuotationDownstreamClear(req.ctx.tenantId, q.id, 'edit', client);
        }
        if (!payload || typeof payload !== 'object' || Object.keys(payload).length === 0) {
          throw badRequest('Proposed changes are required for an edit request');
        }
        if (payload.title !== undefined && !String(payload.title ?? '').trim()) {
          throw badRequest('Quotation title cannot be empty');
        }
        await assertQuotationRelations(req.ctx.tenantId, payload, client);
        if (Array.isArray(payload.items)) {
          for (const item of payload.items) {
            if (!String(item?.description ?? '').trim()) {
              throw badRequest('Every line needs a description');
            }
          }
        }
      }

      const dup = await client.query(
        `SELECT id FROM approvals
          WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2
            AND action_type = $3 AND status = 'pending' LIMIT 1`,
        [req.ctx.tenantId, q.id, actionType],
      );
      if (dup.rows[0]) {
        throw conflict(`A pending ${actionType} approval request already exists for ${q.code}`);
      }

      const requiredRight =
        actionType === 'reverse'
          ? 'quotations:reverse'
          : actionType === 'delete'
            ? 'quotations:delete'
            : 'quotations:approve';

      const policy = await getQuotationApprovalPolicy(req.ctx.tenantId, client);
      const selected = await selectEligibleApprover({
        tenantId: req.ctx.tenantId,
        permission: requiredRight,
        excludeUserIds: [req.ctx.userId, q.owner_id],
        preferredStage: actionType === 'reverse' ? 'director' : 'manager',
        client,
      });
      const approverId = selected.approverId;
      const escalateAfter = new Date(Date.now() + policy.escalateAfterHours * 3_600_000).toISOString();

      let displayAmount = Number(q.total ?? 0);
      if (actionType === 'edit' && Array.isArray(payload?.items)) {
        const tenantRow = await client.query('SELECT state_code FROM tenants WHERE id = $1', [req.ctx.tenantId]);
        const place = payload.place_of_supply !== undefined ? payload.place_of_supply : q.place_of_supply;
        const interstate = isInterstate(tenantRow.rows[0]?.state_code, place);
        const calc = computeTotals(
          payload.items.map((i: any) => ({
            quantity: Number(i.quantity ?? 1),
            unit_price: Number(i.unit_price ?? 0),
            discount_pct: Number(i.discount_pct ?? 0),
            gst_rate: Number(i.gst_rate ?? 18),
          })),
          interstate,
        );
        displayAmount = calc.total;
      }

      const labelMap: Record<string, string> = {
        edit: 'Edit quotation',
        reverse: 'Reverse quotation',
        delete: 'Delete quotation',
      };
      const approvalTitle = `${labelMap[actionType]} ${q.code} - ${q.title}`;
      const approvalPayload = {
        reason: cleanReason,
        ...(actionType === 'edit' ? { changes: payload } : {}),
      };

      const apRes = await client.query(
        `INSERT INTO approvals (tenant_id, entity, entity_id, entity_code, action_type, title, amount, payload,
              requested_by, approver_id, stage, level, total_levels, escalate_after, delegated_from, rule_snapshot)
         VALUES ($1,'quotations',$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,1,1,$11,$12,$13::jsonb) RETURNING *`,
        [
          req.ctx.tenantId,
          q.id,
          q.code,
          actionType,
          approvalTitle,
          displayAmount,
          JSON.stringify(approvalPayload),
          req.ctx.userId,
          approverId,
          actionType === 'reverse' ? 'director' : 'manager',
          escalateAfter,
          selected.delegatedFrom,
          JSON.stringify({ triggers: [`Direct ${actionType} action request`] }),
        ],
      );

      if (approverId) {
        await notify(
          req.ctx.tenantId,
          approverId,
          `${labelMap[actionType]} ${q.code} awaiting approval`,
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
          entity: 'quotations',
          entityId: q.id,
          action: `request_${actionType}`,
          summary: `Requested ${actionType} on quotation ${q.code}: ${cleanReason}`,
        },
        client,
      );

      return apRes.rows[0];
    });

    res.status(201).json({ data: created });
  }),
);

router.post(
  '/quotations/:id/send',
  requirePermission('quotations:write'),
  asyncHandler(async (req, res) => {
    const q = await one<any>('SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!q) throw notFound();
    if (q.status !== 'draft') throw conflict('Only draft quotations can be sent');
    const result = await withTransaction(async (client) => {
      await client.query(
        `UPDATE quotations SET status = 'sent', updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, req.params.id],
      );
      const cust = await ensureCustomerAccountForDeal(client, req.ctx, {
        quotationId: q.id,
        opportunityId: q.opportunity_id,
        trigger: 'quotation_submitted',
      });

      const ruleEval = await evaluateQuotationApprovalRules(req.ctx.tenantId, q.id, Number(q.total), client);
      const selected = await selectEligibleApprover({
        tenantId: req.ctx.tenantId,
        permission: 'quotations:approve',
        excludeUserIds: [req.ctx.userId, q.owner_id],
        preferredStage: 'manager',
        client,
      });
      const escalateAfter = new Date(Date.now() + ruleEval.policy.escalateAfterHours * 3_600_000).toISOString();

      await client.query(
        `INSERT INTO approvals (
           tenant_id, entity, entity_id, entity_code, title, amount, requested_by, approver_id,
           stage, level, total_levels, escalate_after, delegated_from, rule_snapshot
         )
         VALUES ($1,'quotations',$2,$3,$4,$5,$6,$7,'manager',1,$8,$9,$10,$11::jsonb)`,
        [
          req.ctx.tenantId,
          q.id,
          q.code,
          `Approve quotation ${q.code} - ${q.title}`,
          q.total,
          req.ctx.userId,
          selected.approverId,
          ruleEval.totalLevels,
          escalateAfter,
          selected.delegatedFrom,
          JSON.stringify({
            maxDiscountPct: ruleEval.maxDiscountPct,
            total: ruleEval.total,
            triggers: ruleEval.triggers,
          }),
        ],
      );

      if (selected.approverId) {
        await notify(
          req.ctx.tenantId,
          selected.approverId,
          `Quotation awaiting approval (Level 1/${ruleEval.totalLevels})`,
          `${q.code} for ₹${Number(q.total).toLocaleString('en-IN')}${selected.delegatedFrom ? ' (delegated while primary approver is OOO)' : ''}`,
          `/quotations/${q.id}`,
          'warning',
          client,
        );
      }
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'quotations',
          entityId: q.id,
          action: 'send',
          summary: `Submitted quotation ${q.code} (${ruleEval.totalLevels}-level approval)`,
          changes: { total_levels: ruleEval.totalLevels, triggers: ruleEval.triggers, delegated_from: selected.delegatedFrom },
        },
        client,
      );
      return { cust, totalLevels: ruleEval.totalLevels, triggers: ruleEval.triggers };
    });
    res.json({
      data: {
        ok: true,
        customerCreated: result.cust.created,
        account: result.cust.account,
        total_levels: result.totalLevels,
        triggers: result.triggers,
      },
    });
  }),
);

router.post(
  '/quotations/:id/approve',
  requirePermission('quotations:approve'),
  asyncHandler(async (req, res) => {
    const q = await one<any>('SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!q) throw notFound();
    if (!['sent', 'draft'].includes(q.status)) throw conflict('This quotation cannot be approved in its current state');
    const comments = req.body?.comments ? String(req.body.comments).trim() : null;

    const outcome = await withTransaction(async (client) => {
      const pendingRes = await client.query<any>(
        `SELECT * FROM approvals
          WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2
            AND action_type = 'approve' AND status = 'pending'
          ORDER BY level DESC, created_at DESC LIMIT 1 FOR UPDATE`,
        [req.ctx.tenantId, req.params.id],
      );
      const pendingAp = pendingRes.rows[0];
      assertNotSelfApproval(req.ctx.userId, pendingAp?.requested_by, q.owner_id, 'approve');

      const curLevel = Number(pendingAp?.level ?? 1);
      const totalLevels = Number(pendingAp?.total_levels ?? 1);

      if (pendingAp && curLevel < totalLevels) {
        const policy = await getQuotationApprovalPolicy(req.ctx.tenantId, client);
        const l2 = await selectEligibleApprover({
          tenantId: req.ctx.tenantId,
          permission: 'quotations:approve',
          excludeUserIds: [req.ctx.userId, pendingAp.requested_by, q.owner_id],
          preferredStage: 'director',
          client,
        });
        const nextEscalateAfter = new Date(Date.now() + policy.escalateAfterHours * 3_600_000).toISOString();

        await client.query(
          `UPDATE approvals
              SET status = 'approved', decided_at = now(), approver_id = $2,
                  comments = COALESCE($3, 'Approved Level 1')
            WHERE id = $1`,
          [pendingAp.id, req.ctx.userId, comments],
        );

        await client.query(
          `INSERT INTO approvals (
             tenant_id, entity, entity_id, entity_code, action_type, title, amount,
             requested_by, approver_id, stage, level, total_levels, escalate_after, delegated_from, rule_snapshot
           )
           VALUES ($1,'quotations',$2,$3,'approve',$4,$5,$6,$7,'director',$8,$9,$10,$11,$12::jsonb)`,
          [
            req.ctx.tenantId,
            q.id,
            q.code,
            pendingAp.title,
            q.total,
            pendingAp.requested_by ?? q.owner_id,
            l2.approverId,
            curLevel + 1,
            totalLevels,
            nextEscalateAfter,
            l2.delegatedFrom,
            JSON.stringify(pendingAp.rule_snapshot ?? {}),
          ],
        );

        if (l2.approverId) {
          await notify(
            req.ctx.tenantId,
            l2.approverId,
            `Level ${curLevel + 1}/${totalLevels} quotation approval needed`,
            `${q.code} passed Level ${curLevel} and requires executive/director sign-off`,
            `/quotations/${q.id}`,
            'warning',
            client,
          );
        }
        if (q.owner_id && q.owner_id !== req.ctx.userId) {
          await notify(
            req.ctx.tenantId,
            q.owner_id,
            `${q.code} approved at Level ${curLevel}/${totalLevels}`,
            l2.approverName
              ? `Routed to ${l2.approverName} for final Level ${curLevel + 1} approval.`
              : `Awaiting Level ${curLevel + 1} executive approval.`,
            `/quotations/${q.id}`,
            'info',
            client,
          );
        }
        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity: 'quotations',
            entityId: req.params.id,
            action: `approve_level_${curLevel}`,
            summary: `Approved Level ${curLevel}/${totalLevels} for quotation ${q.code}; routed to Level ${curLevel + 1}`,
          },
          client,
        );

        return {
          awaitingNextLevel: true,
          currentLevel: curLevel + 1,
          totalLevels,
          nextApprover: l2.approverName,
          customerCreated: false,
          account: null,
        };
      }

      await client.query(
        `UPDATE quotations SET status = 'approved', approved_by = $3, approved_at = now(), updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, req.params.id, req.ctx.userId],
      );
      const cust = await ensureCustomerAccountForDeal(client, req.ctx, {
        quotationId: q.id,
        opportunityId: q.opportunity_id,
        trigger: 'quotation_approved',
      });
      await client.query(
        `UPDATE approvals SET status = 'approved', decided_at = now(), comments = $3, approver_id = $4
          WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2 AND status = 'pending'`,
        [req.ctx.tenantId, req.params.id, comments, req.ctx.userId],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'quotations',
          entityId: req.params.id,
          action: 'approve',
          summary: `Approved quotation ${q.code}${totalLevels > 1 ? ` (Level ${curLevel}/${totalLevels})` : ''}`,
        },
        client,
      );
      await notify(req.ctx.tenantId, q.owner_id, 'Quotation approved', `${q.code} is approved and ready to send`, `/quotations/${q.id}`, 'success', client);
      return {
        awaitingNextLevel: false,
        currentLevel: curLevel,
        totalLevels,
        customerCreated: cust.created,
        account: cust.account,
      };
    });

    res.json({
      data: {
        ok: true,
        customerCreated: outcome.customerCreated,
        account: outcome.account,
        awaiting_next_level: outcome.awaitingNextLevel,
        current_level: outcome.currentLevel,
        total_levels: outcome.totalLevels,
        next_approver: outcome.nextApprover ?? null,
      },
    });
  }),
);

router.post(
  '/quotations/:id/reject',
  requirePermission('quotations:approve'),
  asyncHandler(async (req, res) => {
    const comments = req.body?.comments ? String(req.body.comments).trim() : null;
    const q = await one<any>('SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!q) throw notFound();
    if (!['sent', 'draft'].includes(q.status)) {
      throw conflict('This quotation cannot be rejected in its current state');
    }
    await withTransaction(async (client) => {
      const pendingRes = await client.query<any>(
        `SELECT requested_by FROM approvals
          WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2 AND action_type = 'approve' AND status = 'pending'
          ORDER BY level DESC LIMIT 1 FOR UPDATE`,
        [req.ctx.tenantId, req.params.id],
      );
      assertNotSelfApproval(req.ctx.userId, pendingRes.rows[0]?.requested_by, q.owner_id, 'reject');

      await client.query(
        `UPDATE quotations SET status = 'rejected', updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, req.params.id],
      );
      await client.query(
        `UPDATE approvals SET status = 'rejected', decided_at = now(), comments = $3, approver_id = $4
          WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2 AND status = 'pending'`,
        [req.ctx.tenantId, req.params.id, comments, req.ctx.userId],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'quotations',
          entityId: req.params.id,
          action: 'reject',
          summary: `Rejected quotation ${q.code}${comments ? `: ${comments}` : ''}`,
        },
        client,
      );
      await notify(
        req.ctx.tenantId,
        q.owner_id,
        'Quotation rejected',
        comments ? `${q.code} was rejected: ${comments}` : `${q.code} was rejected`,
        `/quotations/${q.id}`,
        'warning',
        client,
      );
    });
    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/quotations/:id/convert-to-order',
  requirePermission('orders:write'),
  asyncHandler(async (req, res) => {
    const result = await withTransaction(async (client) => {
      const qRes = await client.query('SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const q = qRes.rows[0];
      if (!q) throw notFound();
      if (q.status !== 'approved') throw conflict('Only approved quotations can become sales orders');
      const code = await nextCode(req.ctx.tenantId, 'sales_order', client);
      const order = await client.query(
        `INSERT INTO sales_orders (tenant_id, code, account_id, opportunity_id, quotation_id, owner_id,
              status, order_date, expected_delivery, amount, billing_plan, notes)
         VALUES ($1,$2,$3,$4,$5,$6,'confirmed',CURRENT_DATE,$7,$8,$9,$10) RETURNING *`,
        [
          req.ctx.tenantId, code, q.account_id, q.opportunity_id, q.id, q.owner_id,
          req.body?.expected_delivery ?? null, q.total,
          req.body?.billing_plan ?? '100_advance', q.notes,
        ],
      );
      await client.query(`UPDATE quotations SET status = 'accepted', updated_at = now() WHERE tenant_id = $1 AND id = $2`, [
        req.ctx.tenantId, q.id,
      ]);
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'sales_orders', entityId: order.rows[0].id, action: 'create',
          summary: `Sales order ${code} created from quotation ${q.code}` },
        client,
      );
      return order.rows[0];
    });
    res.status(201).json({ data: result });
  }),
);

/* ---------------------------- SALES ORDERS --------------------------- */
router.use(
  '/sales-orders',
  createResourceRouter({
    name: 'sales-orders',
    table: 'sales_orders',
    permission: 'orders',
    codeSeq: 'sales_order',
    fields: {
      account_id: 'uuid', opportunity_id: 'uuid', quotation_id: 'uuid', owner_id: 'uuid',
      status: 'text', order_date: 'date', expected_delivery: 'date', amount: 'money',
      billing_plan: 'text', notes: 'text',
    },
    searchColumns: ['code', 'notes'],
    filterColumns: ['status', 'account_id', 'owner_id', 'billing_plan'],
    sortable: ['order_date', 'amount', 'created_at'],
    defaultSort: 'created_at desc',
    select: `t.*, a.legal_name AS account_name, u.full_name AS owner_name,
             (SELECT COUNT(*)::int FROM invoices i WHERE i.sales_order_id = t.id) AS invoice_count,
             (SELECT COUNT(*)::int FROM projects p WHERE p.sales_order_id = t.id) AS project_count`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.owner_id',
  }),
);

router.post(
  '/sales-orders/:id/create-invoice',
  requirePermission('invoices:write'),
  asyncHandler(async (req, res) => {
    const created = await withTransaction(async (client) => {
      const soRes = await client.query('SELECT * FROM sales_orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const so = soRes.rows[0];
      if (!so) throw notFound('Sales order not found');
      if (!so.account_id) throw badRequest('Attach an account to this sales order before invoicing');
      if (so.status === 'cancelled') throw conflict('Cancelled sales orders cannot be invoiced');

      const acc = await client.query<{ state_code: string | null; credit_terms_days: number | null }>(
        'SELECT state_code, credit_terms_days FROM accounts WHERE tenant_id = $1 AND id = $2',
        [req.ctx.tenantId, so.account_id],
      );
      const place = acc.rows[0]?.state_code ?? req.ctx.tenantStateCode;
      const docType = req.body?.doc_type === 'proforma' ? 'proforma' : 'tax_invoice';
      const code = await nextCode(req.ctx.tenantId, docType === 'proforma' ? 'proforma' : 'tax_invoice_draft', client);
      const interstate = isInterstate(req.ctx.tenantStateCode, place);
      const terms = Number(acc.rows[0]?.credit_terms_days ?? 30);

      const invRes = await client.query(
        `INSERT INTO invoices (tenant_id, code, doc_type, account_id, sales_order_id, quotation_id,
              invoice_date, due_date, place_of_supply, is_interstate, status, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,CURRENT_DATE, CURRENT_DATE + $7::int, $8,$9,'draft',$10,$11) RETURNING *`,
        [
          req.ctx.tenantId, code, docType, so.account_id, so.id, so.quotation_id ?? null,
          terms, place, interstate, `Generated from sales order ${so.code}`, req.ctx.userId,
        ],
      );
      const invoiceId = invRes.rows[0].id;

      if (so.quotation_id) {
        const qItems = await client.query(
          'SELECT * FROM quotation_items WHERE tenant_id = $1 AND quotation_id = $2 ORDER BY sort_order',
          [req.ctx.tenantId, so.quotation_id],
        );
        let order = 0;
        for (const item of qItems.rows) {
          await client.query(
            `INSERT INTO invoice_items (tenant_id, invoice_id, product_id, description, hsn_sac,
                  quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10)`,
            [
              req.ctx.tenantId, invoiceId, item.product_id, item.description, item.hsn_sac,
              item.quantity, item.unit_price, item.discount_pct, item.gst_rate, order++,
            ],
          );
        }
      } else {
        await client.query(
          `INSERT INTO invoice_items (tenant_id, invoice_id, description, quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
           VALUES ($1,$2,$3,1,$4,0,18,0,0)`,
          [req.ctx.tenantId, invoiceId, `Order ${so.code} billing`, Number(so.amount ?? 0)],
        );
      }

      const itemsRes = await client.query(
        'SELECT quantity, unit_price, discount_pct, gst_rate FROM invoice_items WHERE tenant_id = $1 AND invoice_id = $2',
        [req.ctx.tenantId, invoiceId],
      );
      const totals = computeTotals(
        itemsRes.rows.map((i: any) => ({
          quantity: Number(i.quantity),
          unit_price: Number(i.unit_price),
          discount_pct: Number(i.discount_pct),
          gst_rate: Number(i.gst_rate),
        })),
        interstate,
      );
      await client.query(
        `UPDATE invoices SET subtotal=$3, discount_total=$4, taxable_value=$5, cgst=$6, sgst=$7,
                igst=$8, round_off=$9, total=$10, balance=$10, updated_at=now()
          WHERE tenant_id=$1 AND id=$2`,
        [
          req.ctx.tenantId, invoiceId, totals.subtotal, totals.discount_total, totals.taxable_value,
          totals.cgst, totals.sgst, totals.igst, totals.round_off, totals.total,
        ],
      );
      await client.query(
        `UPDATE invoice_items SET line_total = sub.total
           FROM (SELECT id, ROUND(quantity*unit_price*(1-discount_pct/100)*(1+gst_rate/100),2) AS total
                   FROM invoice_items WHERE tenant_id=$1 AND invoice_id=$2) sub
          WHERE invoice_items.id = sub.id`,
        [req.ctx.tenantId, invoiceId],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'invoices',
          entityId: invoiceId,
          action: 'create',
          summary: `Invoice ${code} raised from sales order ${so.code}`,
        },
        client,
      );
      const fullInv = await client.query('SELECT * FROM invoices WHERE id = $1', [invoiceId]);
      return fullInv.rows[0];
    });
    res.status(201).json({ data: created });
  }),
);

router.post(
  '/sales-orders/:id/create-project',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const created = await withTransaction(async (client) => {
      const so = await client.query(
        `SELECT so.*, a.legal_name AS account_name
           FROM sales_orders so LEFT JOIN accounts a ON a.id = so.account_id
          WHERE so.tenant_id = $1 AND so.id = $2 FOR UPDATE OF so`,
        [req.ctx.tenantId, req.params.id],
      );
      const order = so.rows[0];
      if (!order) throw notFound('Sales order not found');
      if (order.status === 'cancelled') throw conflict('Cancelled sales orders cannot launch delivery projects');
      const code = await nextCode(req.ctx.tenantId, 'project', client);
      const name = String(req.body?.name ?? `${order.account_name ?? order.code} Implementation`).trim();
      const proj = await client.query(
        `INSERT INTO projects (tenant_id, code, name, account_id, sales_order_id, manager_id,
              type, status, start_on, due_on, budget, progress, health)
         VALUES ($1,$2,$3,$4,$5,$6,'implementation','planning',CURRENT_DATE,$7,$8,0,'green') RETURNING *`,
        [
          req.ctx.tenantId, code, name, order.account_id ?? null, order.id,
          req.body?.manager_id ?? order.owner_id ?? req.ctx.userId,
          order.expected_delivery ?? null, Number(order.amount ?? 0),
        ],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'projects',
          entityId: proj.rows[0].id,
          action: 'create',
          summary: `Created project ${code} from sales order ${order.code}`,
        },
        client,
      );
      return proj.rows[0];
    });
    res.status(201).json({ data: created });
  }),
);

/* ------------------------------ CONTRACTS ---------------------------- */
router.use(
  '/contracts',
  createResourceRouter({
    name: 'contracts',
    table: 'contracts',
    permission: 'contracts',
    codeSeq: 'contract',
    fields: {
      account_id: 'uuid', type: 'text', start_on: 'date', end_on: 'date', value: 'money',
      billing_frequency: 'text', status: 'text', renewal_notice_days: 'number', notes: 'text',
    },
    searchColumns: ['code', 'notes'],
    filterColumns: ['type', 'status', 'account_id'],
    sortable: ['end_on', 'start_on', 'value'],
    defaultSort: 'end_on asc',
    select: `t.*, a.legal_name AS account_name,
             (t.end_on - CURRENT_DATE) AS days_to_expiry`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id',
  }),
);

router.get(
  '/contracts/renewals/upcoming',
  requirePermission('contracts:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT c.*, a.legal_name AS account_name, (c.end_on - CURRENT_DATE) AS days_to_expiry
         FROM contracts c LEFT JOIN accounts a ON a.id = c.account_id
        WHERE c.tenant_id = $1 AND c.status = 'active'
          AND c.end_on <= CURRENT_DATE + (c.renewal_notice_days || ' days')::interval
        ORDER BY c.end_on`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.get('/gst-states', asyncHandler(async (_req, res) => {
  res.json({ data: GST_STATES });
}));

export default router;
