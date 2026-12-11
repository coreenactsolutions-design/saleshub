import { Router } from 'express';
import { asyncHandler, badRequest, conflict, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { computeTotals, isInterstate, GST_STATES } from '../core/gst';
import { nextCode } from '../core/numbering';
import { recordAudit, notify } from '../core/audit';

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
    const row = await one(
      `INSERT INTO price_list_items (tenant_id, price_list_id, product_id, price, discount_pct)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.ctx.tenantId, req.params.id, productId, price, discountPct ?? 0],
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
interface ItemInput {
  product_id?: string | null;
  description: string;
  hsn_sac?: string | null;
  quantity: number;
  unit_price: number;
  discount_pct?: number;
  gst_rate?: number;
}

async function recalcQuotation(tenantId: string, quotationId: string, client: any) {
  const items = await client.query(
    `SELECT quantity, unit_price, discount_pct, gst_rate FROM quotation_items
      WHERE tenant_id = $1 AND quotation_id = $2 ORDER BY sort_order`,
    [tenantId, quotationId],
  );
  const head = await client.query(
    `SELECT q.place_of_supply, t.state_code FROM quotations q JOIN tenants t ON t.id = q.tenant_id
      WHERE q.tenant_id = $1 AND q.id = $2`,
    [tenantId, quotationId],
  );
  const interstate = isInterstate(head.rows[0]?.state_code, head.rows[0]?.place_of_supply);
  const totals = computeTotals(
    items.rows.map((i: any) => ({
      quantity: Number(i.quantity), unit_price: Number(i.unit_price),
      discount_pct: Number(i.discount_pct), gst_rate: Number(i.gst_rate),
    })),
    interstate,
  );
  await client.query(
    `UPDATE quotations SET subtotal = $3, discount_total = $4, taxable_value = $5,
            cgst = $6, sgst = $7, igst = $8, total = $9, updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, quotationId, totals.subtotal, totals.discount_total, totals.taxable_value,
     totals.cgst, totals.sgst, totals.igst, totals.total],
  );
  await client.query(
    `UPDATE quotation_items SET line_total = sub.total
       FROM (SELECT id, ROUND(quantity * unit_price * (1 - discount_pct/100) * (1 + gst_rate/100), 2) AS total
               FROM quotation_items WHERE tenant_id = $1 AND quotation_id = $2) sub
      WHERE quotation_items.id = sub.id`,
    [tenantId, quotationId],
  );
  return totals;
}

async function writeItems(tenantId: string, quotationId: string, items: ItemInput[], client: any) {
  await client.query('DELETE FROM quotation_items WHERE tenant_id = $1 AND quotation_id = $2', [
    tenantId, quotationId,
  ]);
  let order = 0;
  for (const item of items) {
    if (!item.description) throw badRequest('Every line needs a description');
    await client.query(
      `INSERT INTO quotation_items (tenant_id, quotation_id, product_id, description, hsn_sac,
             quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10)`,
      [
        tenantId, quotationId, item.product_id ?? null, item.description, item.hsn_sac ?? null,
        item.quantity ?? 1, item.unit_price ?? 0, item.discount_pct ?? 0, item.gst_rate ?? 18, order++,
      ],
    );
  }
}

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
      `SELECT q.*, a.legal_name AS account_name, u.full_name AS owner_name
         FROM quotations q
         LEFT JOIN accounts a ON a.id = q.account_id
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
    const items = await query(
      'SELECT * FROM quotation_items WHERE tenant_id = $1 AND quotation_id = $2 ORDER BY sort_order',
      [req.ctx.tenantId, req.params.id],
    );
    const tenant = await one('SELECT name, gstin, state_code, address_line1, city, state FROM tenants WHERE id = $1', [req.ctx.tenantId]);
    res.json({ data: { ...head, items, supplier: tenant } });
  }),
);

router.post(
  '/quotations',
  requirePermission('quotations:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    if (!b.title) throw badRequest('A quotation title is required');
    const created = await withTransaction(async (client) => {
      const code = await nextCode(req.ctx.tenantId, 'quotation', client);
      const res2 = await client.query(
        `INSERT INTO quotations (tenant_id, code, title, account_id, contact_id, opportunity_id,
              owner_id, status, valid_until, place_of_supply, advance_pct, terms, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'draft',$8,$9,$10,$11,$12) RETURNING *`,
        [
          req.ctx.tenantId, code, b.title, b.account_id ?? null, b.contact_id ?? null,
          b.opportunity_id ?? null, b.owner_id ?? req.ctx.userId, b.valid_until ?? null,
          b.place_of_supply ?? req.ctx.tenantStateCode, b.advance_pct ?? 100, b.terms ?? null, b.notes ?? null,
        ],
      );
      await writeItems(req.ctx.tenantId, res2.rows[0].id, b.items ?? [], client);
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
    const updated = await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      if (!existing.rows[0]) throw notFound();
      if (existing.rows[0].status === 'approved' && !req.body.force) {
        throw conflict('Approved quotations are locked. Create a revision instead.');
      }
      const fields = ['title', 'account_id', 'contact_id', 'opportunity_id', 'valid_until',
        'place_of_supply', 'advance_pct', 'terms', 'notes', 'status'];
      const sets: string[] = [];
      const values: unknown[] = [req.ctx.tenantId, req.params.id];
      for (const f of fields) {
        if (b[f] !== undefined) {
          values.push(b[f]);
          sets.push(`${f} = $${values.length}`);
        }
      }
      if (sets.length) {
        await client.query(
          `UPDATE quotations SET ${sets.join(', ')}, updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          values,
        );
      }
      if (Array.isArray(b.items)) {
        await writeItems(req.ctx.tenantId, req.params.id, b.items, client);
      }
      await recalcQuotation(req.ctx.tenantId, req.params.id, client);
      const row = await client.query('SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2', [
        req.ctx.tenantId, req.params.id,
      ]);
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'quotations', entityId: req.params.id, action: 'update',
          summary: `Updated quotation ${row.rows[0].code}`, changes: { fields: Object.keys(b) } },
        client,
      );
      return row.rows[0];
    });
    res.json({ data: updated });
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
    await query(`UPDATE quotations SET status = 'sent', updated_at = now() WHERE tenant_id = $1 AND id = $2`, [
      req.ctx.tenantId, req.params.id,
    ]);
    const approver = await one<{ user_id: string }>(
      `SELECT tu.user_id FROM tenant_users tu JOIN roles r ON r.id = tu.role_id
        WHERE tu.tenant_id = $1 AND ('*' = ANY(r.permissions) OR 'quotations:approve' = ANY(r.permissions))
        LIMIT 1`,
      [req.ctx.tenantId],
    );
    if (approver) {
      await query(
        `INSERT INTO approvals (tenant_id, entity, entity_id, entity_code, title, amount, requested_by, approver_id, stage)
         VALUES ($1,'quotations',$2,$3,$4,$5,$6,$7,'manager')`,
        [req.ctx.tenantId, q.id, q.code, `Approve quotation ${q.code} - ${q.title}`, q.total, req.ctx.userId, approver.user_id],
      );
      await notify(req.ctx.tenantId, approver.user_id, 'Quotation awaiting approval',
        `${q.code} for ${Number(q.total).toLocaleString('en-IN')}`, `/quotations/${q.id}`, 'warning');
    }
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'quotations', entityId: q.id, action: 'send', summary: `Sent quotation ${q.code}`,
    });
    res.json({ data: { ok: true } });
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
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE quotations SET status = 'approved', approved_by = $3, approved_at = now(), updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, req.params.id, req.ctx.userId],
      );
      await client.query(
        `UPDATE approvals SET status = 'approved', decided_at = now(), comments = $3
          WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2 AND status = 'pending'`,
        [req.ctx.tenantId, req.params.id, req.body?.comments ?? null],
      );
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'quotations', entityId: req.params.id, action: 'approve',
          summary: `Approved quotation ${q.code}` },
        client,
      );
      await notify(req.ctx.tenantId, q.owner_id, 'Quotation approved', `${q.code} is approved and ready to send`, `/quotations/${q.id}`, 'success', client);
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
             (SELECT COUNT(*)::int FROM invoices i WHERE i.sales_order_id = t.id) AS invoice_count`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.owner_id',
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
