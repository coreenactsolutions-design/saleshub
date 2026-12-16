import { PoolClient } from 'pg';
import { AuthContext } from '../middleware/auth';
import { notify, recordAudit } from './audit';
import { computeTotals, isInterstate } from './gst';
import { badRequest, conflict, notFound } from './http';

export interface QuotationItemInput {
  product_id?: string | null;
  description: string;
  hsn_sac?: string | null;
  quantity: number;
  unit_price: number;
  discount_pct?: number;
  gst_rate?: number;
}

export async function recalcQuotation(tenantId: string, quotationId: string, client: PoolClient) {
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
      quantity: Number(i.quantity),
      unit_price: Number(i.unit_price),
      discount_pct: Number(i.discount_pct),
      gst_rate: Number(i.gst_rate),
    })),
    interstate,
  );
  await client.query(
    `UPDATE quotations SET subtotal = $3, discount_total = $4, taxable_value = $5,
            cgst = $6, sgst = $7, igst = $8, total = $9, updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [
      tenantId,
      quotationId,
      totals.subtotal,
      totals.discount_total,
      totals.taxable_value,
      totals.cgst,
      totals.sgst,
      totals.igst,
      totals.total,
    ],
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

export async function writeQuotationItems(
  tenantId: string,
  quotationId: string,
  items: QuotationItemInput[],
  client: PoolClient,
) {
  await client.query('DELETE FROM quotation_items WHERE tenant_id = $1 AND quotation_id = $2', [
    tenantId,
    quotationId,
  ]);
  let order = 0;
  for (const item of items) {
    const desc = String(item?.description ?? '').trim();
    if (!desc) throw badRequest('Every line needs a description');
    const qty = Number(item.quantity ?? 1);
    const price = Number(item.unit_price ?? 0);
    const disc = Number(item.discount_pct ?? 0);
    const gst = Number(item.gst_rate ?? 18);
    if (!Number.isFinite(qty) || qty < 0) throw badRequest('Line quantity must be non-negative');
    if (!Number.isFinite(price) || price < 0) throw badRequest('Unit price must be non-negative');
    if (!Number.isFinite(disc) || disc < 0 || disc > 100) throw badRequest('Discount % must be between 0 and 100');
    if (!Number.isFinite(gst) || gst < 0 || gst > 100) throw badRequest('GST % must be between 0 and 100');
    await client.query(
      `INSERT INTO quotation_items (tenant_id, quotation_id, product_id, description, hsn_sac,
             quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10)`,
      [
        tenantId,
        quotationId,
        item.product_id || null,
        desc,
        item.hsn_sac ? String(item.hsn_sac).trim() : null,
        qty,
        price,
        disc,
        gst,
        order++,
      ],
    );
  }
}

export async function assertQuotationRelations(
  tenantId: string,
  b: Record<string, any>,
  client: PoolClient,
  currentQuotationId?: string,
) {
  if (b.account_id) {
    const acc = await client.query('SELECT id FROM accounts WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      b.account_id,
    ]);
    if (!acc.rows[0]) throw badRequest('Account not found in this workspace');
  }
  if (b.contact_id) {
    const c = await client.query('SELECT id FROM contacts WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      b.contact_id,
    ]);
    if (!c.rows[0]) throw badRequest('Contact not found in this workspace');
  }
  if (b.opportunity_id) {
    const o = await client.query('SELECT id FROM opportunities WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      b.opportunity_id,
    ]);
    if (!o.rows[0]) throw badRequest('Opportunity not found in this workspace');
  }
  if (b.linked_proposal_id) {
    if (currentQuotationId && b.linked_proposal_id === currentQuotationId) {
      throw badRequest('A quotation cannot link to itself');
    }
    const lp = await client.query('SELECT id FROM quotations WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      b.linked_proposal_id,
    ]);
    if (!lp.rows[0]) throw badRequest('Linked proposal not found in this workspace');
  }
}

export async function assertQuotationDownstreamClear(
  tenantId: string,
  quotationId: string,
  mode: 'edit' | 'reverse' | 'delete',
  client: PoolClient,
) {
  if (mode === 'delete') {
    const so = await client.query(
      `SELECT code FROM sales_orders WHERE tenant_id = $1 AND quotation_id = $2 LIMIT 1`,
      [tenantId, quotationId],
    );
    if (so.rows[0]) {
      throw conflict(`Cannot delete quotation linked to sales order ${so.rows[0].code}. Cancel/reverse downstream documents or reverse the quotation instead.`);
    }
    const inv = await client.query(
      `SELECT code FROM invoices WHERE tenant_id = $1 AND quotation_id = $2 LIMIT 1`,
      [tenantId, quotationId],
    );
    if (inv.rows[0]) {
      throw conflict(`Cannot delete quotation linked to invoice ${inv.rows[0].code}. Reverse the quotation instead.`);
    }
    return;
  }

  const activeSo = await client.query(
    `SELECT code FROM sales_orders WHERE tenant_id = $1 AND quotation_id = $2 AND status <> 'cancelled' LIMIT 1`,
    [tenantId, quotationId],
  );
  if (activeSo.rows[0]) {
    throw conflict(
      `Cannot ${mode} quotation while active sales order ${activeSo.rows[0].code} exists. Cancel the sales order first.`,
    );
  }
  const activeInv = await client.query(
    `SELECT code FROM invoices WHERE tenant_id = $1 AND quotation_id = $2 AND status NOT IN ('void','cancelled') LIMIT 1`,
    [tenantId, quotationId],
  );
  if (activeInv.rows[0]) {
    throw conflict(
      `Cannot ${mode} quotation while active invoice ${activeInv.rows[0].code} exists. Reverse or void the invoice first.`,
    );
  }
}

function appendNote(existing: string | null | undefined, entry: string) {
  const base = (existing ?? '').trim();
  return base ? `${base}\n${entry}` : entry;
}

export async function applyQuotationEdit(
  client: PoolClient,
  ctx: AuthContext,
  quotationId: string,
  payload: Record<string, any>,
  opts: { bypassLock: boolean; reason?: string },
) {
  const existing = await client.query(
    'SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
    [ctx.tenantId, quotationId],
  );
  const q = existing.rows[0];
  if (!q) throw notFound('Quotation not found');
  if (q.status === 'reversed') {
    throw conflict('Reversed quotations cannot be edited');
  }
  if (['approved', 'accepted'].includes(q.status)) {
    if (!opts.bypassLock) {
      throw conflict('Approved or accepted quotations require approval to edit');
    }
    await assertQuotationDownstreamClear(ctx.tenantId, quotationId, 'edit', client);
  }

  const normalized: Record<string, any> = { ...payload };
  for (const nullableUuid of ['account_id', 'contact_id', 'opportunity_id', 'linked_proposal_id']) {
    if (normalized[nullableUuid] === '') normalized[nullableUuid] = null;
  }
  if (normalized.valid_until === '') normalized.valid_until = null;
  if (normalized.title !== undefined) {
    const trimmed = String(normalized.title ?? '').trim();
    if (!trimmed) throw badRequest('Quotation title cannot be empty');
    normalized.title = trimmed;
  }
  if (normalized.document_type !== undefined) {
    if (!['commercial_quotation', 'technical_proposal', 'combined'].includes(normalized.document_type)) {
      throw badRequest('Invalid document_type');
    }
  }
  if (normalized.sections_config !== undefined && !Array.isArray(normalized.sections_config)) {
    throw badRequest('sections_config must be an array');
  }
  if (normalized.scope_items !== undefined && !Array.isArray(normalized.scope_items)) {
    throw badRequest('scope_items must be an array');
  }

  await assertQuotationRelations(ctx.tenantId, normalized, client, quotationId);

  const fields = [
    'title',
    'account_id',
    'contact_id',
    'opportunity_id',
    'valid_until',
    'place_of_supply',
    'advance_pct',
    'terms',
    'notes',
    'document_type',
    'proposal_category',
    'linked_proposal_id',
  ];
  const sets: string[] = [];
  const values: unknown[] = [ctx.tenantId, quotationId];
  for (const f of fields) {
    if (normalized[f] !== undefined) {
      values.push(normalized[f]);
      sets.push(`${f} = $${values.length}`);
    }
  }
  if (normalized.sections_config !== undefined) {
    values.push(JSON.stringify(normalized.sections_config));
    sets.push(`sections_config = $${values.length}::jsonb`);
  }
  if (normalized.scope_items !== undefined) {
    values.push(JSON.stringify(normalized.scope_items));
    sets.push(`scope_items = $${values.length}::jsonb`);
  }
  if (sets.length) {
    await client.query(
      `UPDATE quotations SET ${sets.join(', ')}, updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      values,
    );
  }
  if (Array.isArray(normalized.items)) {
    await writeQuotationItems(ctx.tenantId, quotationId, normalized.items, client);
  }
  await recalcQuotation(ctx.tenantId, quotationId, client);
  const row = await client.query('SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2', [
    ctx.tenantId,
    quotationId,
  ]);
  await recordAudit(
    {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'quotations',
      entityId: quotationId,
      action: 'update',
      summary: `Updated quotation ${row.rows[0].code}${opts.reason ? ` (${opts.reason})` : ''}`,
      changes: { fields: Object.keys(normalized), ...(opts.reason ? { reason: opts.reason } : {}) },
    },
    client,
  );
  return row.rows[0];
}

export async function reverseQuotation(
  client: PoolClient,
  ctx: AuthContext,
  quotationId: string,
  reason?: string,
  opts?: { excludeApprovalId?: string },
) {
  const existing = await client.query(
    'SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
    [ctx.tenantId, quotationId],
  );
  const q = existing.rows[0];
  if (!q) throw notFound('Quotation not found');
  if (q.status === 'reversed') {
    throw conflict('Quotation is already reversed');
  }
  await assertQuotationDownstreamClear(ctx.tenantId, quotationId, 'reverse', client);

  const cleanReason = String(reason ?? '').trim() || 'Reversed by authorised user';
  const nextNotes = appendNote(q.notes, `[Reversed: ${cleanReason}]`);

  const updated = await client.query(
    `UPDATE quotations SET status = 'reversed', notes = $3, updated_at = now()
      WHERE tenant_id = $1 AND id = $2 RETURNING *`,
    [ctx.tenantId, quotationId, nextNotes],
  );

  if (opts?.excludeApprovalId) {
    await client.query(
      `UPDATE approvals SET status = 'cancelled', decided_at = now()
        WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2 AND status = 'pending' AND id <> $3`,
      [ctx.tenantId, quotationId, opts.excludeApprovalId],
    );
  } else {
    await client.query(
      `UPDATE approvals SET status = 'cancelled', decided_at = now()
        WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2 AND status = 'pending'`,
      [ctx.tenantId, quotationId],
    );
  }

  await recordAudit(
    {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'quotations',
      entityId: quotationId,
      action: 'reverse',
      summary: `Reversed quotation ${q.code}: ${cleanReason}`,
      changes: { previous_status: q.status, reason: cleanReason },
    },
    client,
  );

  if (q.owner_id && q.owner_id !== ctx.userId) {
    await notify(
      ctx.tenantId,
      q.owner_id,
      `Quotation ${q.code} reversed`,
      cleanReason,
      `/quotations/${q.id}`,
      'warning',
      client,
    );
  }

  return updated.rows[0];
}

export async function deleteQuotation(
  client: PoolClient,
  ctx: AuthContext,
  quotationId: string,
  reason?: string,
  opts?: { excludeApprovalId?: string },
) {
  const existing = await client.query(
    'SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
    [ctx.tenantId, quotationId],
  );
  const q = existing.rows[0];
  if (!q) throw notFound('Quotation not found');

  await assertQuotationDownstreamClear(ctx.tenantId, quotationId, 'delete', client);

  if (opts?.excludeApprovalId) {
    await client.query(
      `UPDATE approvals SET status = 'cancelled', decided_at = now()
        WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2 AND status = 'pending' AND id <> $3`,
      [ctx.tenantId, quotationId, opts.excludeApprovalId],
    );
  } else {
    await client.query(
      `UPDATE approvals SET status = 'cancelled', decided_at = now()
        WHERE tenant_id = $1 AND entity = 'quotations' AND entity_id = $2 AND status = 'pending'`,
      [ctx.tenantId, quotationId],
    );
  }

  await client.query('DELETE FROM quotations WHERE tenant_id = $1 AND id = $2', [
    ctx.tenantId,
    quotationId,
  ]);

  const cleanReason = String(reason ?? '').trim();
  await recordAudit(
    {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'quotations',
      entityId: quotationId,
      action: 'delete',
      summary: `Deleted quotation ${q.code}${cleanReason ? `: ${cleanReason}` : ''}`,
      changes: { code: q.code, previous_status: q.status, ...(cleanReason ? { reason: cleanReason } : {}) },
    },
    client,
  );

  return { deleted: true, id: quotationId, code: q.code };
}
