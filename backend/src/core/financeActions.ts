import { PoolClient } from 'pg';
import { AuthContext } from '../middleware/auth';
import { notify, recordAudit } from './audit';
import { computeTotals, isInterstate } from './gst';
import { badRequest, conflict, notFound } from './http';
import { nextCode, nextGstStatutoryCode } from './numbering';

export interface InvoiceItemInput {
  product_id?: string | null;
  description: string;
  hsn_sac?: string | null;
  quantity: number;
  unit_price: number;
  discount_pct?: number;
  gst_rate?: number;
}

export async function recalcInvoice(tenantId: string, invoiceId: string, client: PoolClient) {
  const items = await client.query(
    'SELECT quantity, unit_price, discount_pct, gst_rate FROM invoice_items WHERE tenant_id = $1 AND invoice_id = $2',
    [tenantId, invoiceId],
  );
  const head = await client.query(
    'SELECT is_interstate FROM invoices WHERE tenant_id = $1 AND id = $2',
    [tenantId, invoiceId],
  );
  const totals = computeTotals(
    items.rows.map((i: any) => ({
      quantity: Number(i.quantity),
      unit_price: Number(i.unit_price),
      discount_pct: Number(i.discount_pct),
      gst_rate: Number(i.gst_rate),
    })),
    Boolean(head.rows[0]?.is_interstate),
  );
  await client.query(
    `UPDATE invoices SET subtotal=$3, discount_total=$4, taxable_value=$5, cgst=$6, sgst=$7,
            igst=$8, round_off=$9, total=$10, balance = GREATEST(0, $10 - amount_paid), updated_at = now()
      WHERE tenant_id=$1 AND id=$2`,
    [
      tenantId,
      invoiceId,
      totals.subtotal,
      totals.discount_total,
      totals.taxable_value,
      totals.cgst,
      totals.sgst,
      totals.igst,
      totals.round_off,
      totals.total,
    ],
  );
  await client.query(
    `UPDATE invoice_items SET line_total = sub.total
       FROM (SELECT id, ROUND(quantity*unit_price*(1-discount_pct/100)*(1+gst_rate/100),2) AS total
               FROM invoice_items WHERE tenant_id=$1 AND invoice_id=$2) sub
      WHERE invoice_items.id = sub.id`,
    [tenantId, invoiceId],
  );
  return totals;
}

export async function writeInvoiceItems(
  tenantId: string,
  invoiceId: string,
  items: InvoiceItemInput[],
  client: PoolClient,
) {
  await client.query('DELETE FROM invoice_items WHERE tenant_id = $1 AND invoice_id = $2', [
    tenantId,
    invoiceId,
  ]);
  let order = 0;
  for (const item of items) {
    const desc = String(item?.description ?? '').trim();
    if (!desc) throw badRequest('Every invoice line item requires a description');
    const qty = Number(item.quantity ?? 1);
    const price = Number(item.unit_price ?? 0);
    const disc = Number(item.discount_pct ?? 0);
    const gst = Number(item.gst_rate ?? 18);
    if (!Number.isFinite(qty) || qty < 0) throw badRequest('Line quantity must be non-negative');
    if (!Number.isFinite(price) || price < 0) throw badRequest('Unit price must be non-negative');
    if (!Number.isFinite(disc) || disc < 0 || disc > 100) throw badRequest('Discount % must be between 0 and 100');
    if (!Number.isFinite(gst) || gst < 0 || gst > 100) throw badRequest('GST % must be between 0 and 100');

    await client.query(
      `INSERT INTO invoice_items (tenant_id, invoice_id, product_id, description, hsn_sac,
            quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10)`,
      [
        tenantId,
        invoiceId,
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

function appendNote(existing: string | null | undefined, entry: string) {
  const base = (existing ?? '').trim();
  return base ? `${base}\n${entry}` : entry;
}

export async function applyInvoiceEdit(
  client: PoolClient,
  ctx: AuthContext,
  invoiceId: string,
  payload: Record<string, any>,
  opts: { bypassLock: boolean; reason?: string },
) {
  const existingRes = await client.query(
    'SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
    [ctx.tenantId, invoiceId],
  );
  const inv = existingRes.rows[0];
  if (!inv) throw notFound('Invoice not found');
  if (['void', 'cancelled'].includes(inv.status)) {
    throw conflict('Voided or cancelled documents cannot be edited');
  }
  if (inv.status !== 'draft' && !opts.bypassLock) {
    throw conflict('Issued invoices require approval to edit');
  }

  if (payload.account_id !== undefined && payload.account_id !== null && payload.account_id !== '') {
    const acc = await client.query('SELECT id FROM accounts WHERE tenant_id = $1 AND id = $2', [
      ctx.tenantId,
      payload.account_id,
    ]);
    if (!acc.rows[0]) throw badRequest('Account not found in this workspace');
  }

  const nextAccountId =
    payload.account_id === undefined || payload.account_id === '' ? null : payload.account_id;
  const nextInvoiceDate =
    payload.invoice_date === undefined || payload.invoice_date === '' ? null : payload.invoice_date;
  const nextDueDateProvided = payload.due_date !== undefined;
  const nextDueDate = payload.due_date === '' ? null : payload.due_date ?? null;
  const nextPlace = payload.place_of_supply !== undefined ? payload.place_of_supply : inv.place_of_supply;
  const nextInterstate = isInterstate(ctx.tenantStateCode, nextPlace);

  await client.query(
    `UPDATE invoices SET
        account_id = COALESCE($3, account_id),
        invoice_date = COALESCE($4, invoice_date),
        due_date = CASE WHEN $5::boolean THEN $6 ELSE due_date END,
        place_of_supply = COALESCE($7, place_of_supply),
        is_interstate = $8,
        notes = CASE WHEN $9::boolean THEN $10 ELSE notes END,
        updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [
      ctx.tenantId,
      inv.id,
      nextAccountId,
      nextInvoiceDate,
      nextDueDateProvided,
      nextDueDate,
      payload.place_of_supply === undefined || payload.place_of_supply === '' ? null : payload.place_of_supply,
      nextInterstate,
      payload.notes !== undefined,
      payload.notes ?? null,
    ],
  );

  if (Array.isArray(payload.items)) {
    if (inv.status !== 'draft' && payload.items.length === 0) {
      throw badRequest('An issued document must retain at least one line item');
    }
    await writeInvoiceItems(ctx.tenantId, inv.id, payload.items, client);
  }

  const totals = await recalcInvoice(ctx.tenantId, inv.id, client);
  const amountPaid = Number(inv.amount_paid || 0);
  if (amountPaid > totals.total + 0.01) {
    throw conflict(
      `Updated invoice total (${totals.total}) cannot be less than allocated payments (${amountPaid}). Reverse the invoice first if you need to reduce it below paid amount.`,
    );
  }

  const nextBalance = Math.max(0, Math.round((totals.total - amountPaid) * 100) / 100);
  let nextStatus = inv.status;
  if (inv.status !== 'draft') {
    if (amountPaid >= totals.total && totals.total > 0) nextStatus = 'paid';
    else if (amountPaid > 0) nextStatus = 'partially_paid';
    else if (inv.status === 'paid' || inv.status === 'partially_paid') nextStatus = 'issued';
  }

  await client.query(
    `UPDATE invoices SET balance = $3, status = $4, updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, inv.id, nextBalance, nextStatus],
  );

  await recordAudit(
    {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'invoices',
      entityId: inv.id,
      action: 'update',
      summary: `Updated ${inv.status === 'draft' ? 'draft ' : ''}${inv.doc_type} ${inv.code}${opts.reason ? ` (${opts.reason})` : ''}`,
      changes: {
        fields: Object.keys(payload),
        ...(opts.reason ? { reason: opts.reason } : {}),
      },
    },
    client,
  );

  const row = await client.query('SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2', [
    ctx.tenantId,
    inv.id,
  ]);
  return row.rows[0];
}

export async function reverseInvoice(
  client: PoolClient,
  ctx: AuthContext,
  invoiceId: string,
  reason?: string,
  opts?: { excludeApprovalId?: string },
) {
  const existingRes = await client.query(
    'SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
    [ctx.tenantId, invoiceId],
  );
  const inv = existingRes.rows[0];
  if (!inv) throw notFound('Invoice not found');
  if (['void', 'cancelled'].includes(inv.status)) {
    throw conflict('This invoice is already voided or cancelled');
  }

  const cleanReason = String(reason ?? '').trim() || 'Reversed by authorised user';

  // Release any allocated payments back to unallocated customer credit
  const allocRes = await client.query<{ id: string; payment_id: string; amount: string }>(
    `SELECT id, payment_id, amount FROM payment_allocations
      WHERE tenant_id = $1 AND invoice_id = $2`,
    [ctx.tenantId, inv.id],
  );
  for (const alloc of allocRes.rows) {
    await client.query(
      `UPDATE payments SET unallocated = unallocated + $3
        WHERE tenant_id = $1 AND id = $2`,
      [ctx.tenantId, alloc.payment_id, Number(alloc.amount)],
    );
  }
  if (allocRes.rows.length > 0) {
    await client.query(
      `DELETE FROM payment_allocations WHERE tenant_id = $1 AND invoice_id = $2`,
      [ctx.tenantId, inv.id],
    );
  }

  if (opts?.excludeApprovalId) {
    await client.query(
      `UPDATE approvals SET status = 'cancelled', decided_at = now()
        WHERE tenant_id = $1 AND entity = 'invoices' AND entity_id = $2 AND status = 'pending' AND id <> $3`,
      [ctx.tenantId, inv.id, opts.excludeApprovalId],
    );
  } else {
    await client.query(
      `UPDATE approvals SET status = 'cancelled', decided_at = now()
        WHERE tenant_id = $1 AND entity = 'invoices' AND entity_id = $2 AND status = 'pending'`,
      [ctx.tenantId, inv.id],
    );
  }

  let creditNote: any = null;

  if (inv.doc_type === 'tax_invoice' && inv.status !== 'draft') {
    const { code: cnCode } = await nextGstStatutoryCode(ctx.tenantId, 'credit_note', new Date(), client);
    const cnNotes = `Credit note issued against ${inv.code}: ${cleanReason}`;
    const cnRes = await client.query(
      `INSERT INTO invoices (tenant_id, code, doc_type, account_id, sales_order_id, quotation_id, project_id,
            invoice_date, due_date, place_of_supply, is_interstate, status, subtotal, discount_total,
            taxable_value, cgst, sgst, igst, round_off, total, amount_paid, balance, notes,
            parent_invoice_id, adjustment_type, created_by, issued_at)
       VALUES ($1,$2,'credit_note',$3,$4,$5,$6,CURRENT_DATE,CURRENT_DATE,$7,$8,'issued',
               $9,$10,$11,$12,$13,$14,$15,$16,0,0,$17,$18,'full_reversal',$19,now())
       RETURNING *`,
      [
        ctx.tenantId,
        cnCode,
        inv.account_id,
        inv.sales_order_id,
        inv.quotation_id,
        inv.project_id,
        inv.place_of_supply,
        inv.is_interstate,
        inv.subtotal,
        inv.discount_total,
        inv.taxable_value,
        inv.cgst,
        inv.sgst,
        inv.igst,
        inv.round_off,
        inv.total,
        cnNotes,
        inv.id,
        ctx.userId,
      ],
    );
    creditNote = cnRes.rows[0];

    const origItems = await client.query(
      'SELECT * FROM invoice_items WHERE tenant_id = $1 AND invoice_id = $2 ORDER BY sort_order',
      [ctx.tenantId, inv.id],
    );
    for (const item of origItems.rows) {
      await client.query(
        `INSERT INTO invoice_items (tenant_id, invoice_id, product_id, description, hsn_sac,
              quantity, unit_price, discount_pct, gst_rate, line_total, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          ctx.tenantId,
          creditNote.id,
          item.product_id,
          item.description,
          item.hsn_sac,
          item.quantity,
          item.unit_price,
          item.discount_pct,
          item.gst_rate,
          item.line_total,
          item.sort_order,
        ],
      );
    }

    const updatedOrig = await client.query(
      `UPDATE invoices SET status = 'cancelled', amount_paid = 0, balance = 0, notes = $3, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 RETURNING *`,
      [ctx.tenantId, inv.id, appendNote(inv.notes, `[Reversed via ${cnCode}: ${cleanReason}]`)],
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'invoices',
        entityId: creditNote.id,
        action: 'create',
        summary: `Issued credit note ${cnCode} reversing tax invoice ${inv.code}`,
      },
      client,
    );
    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'invoices',
        entityId: inv.id,
        action: 'reverse',
        summary: `Reversed tax invoice ${inv.code} via ${cnCode}: ${cleanReason}`,
        changes: {
          credit_note_id: creditNote.id,
          credit_note_code: cnCode,
          released_allocations: allocRes.rows.length,
          reason: cleanReason,
        },
      },
      client,
    );
    await notify(
      ctx.tenantId,
      inv.created_by ?? null,
      `Invoice ${inv.code} reversed`,
      `Credit note ${cnCode} issued (${cleanReason})`,
      `/invoices/${inv.id}`,
      'warning',
      client,
    );

    return {
      invoice: updatedOrig.rows[0],
      creditNote,
      releasedPayments: allocRes.rows.length,
    };
  }

  const updatedOrig = await client.query(
    `UPDATE invoices SET status = 'void', amount_paid = 0, balance = 0, notes = $3, updated_at = now()
      WHERE tenant_id = $1 AND id = $2 RETURNING *`,
    [ctx.tenantId, inv.id, appendNote(inv.notes, `[Reversed: ${cleanReason}]`)],
  );

  await recordAudit(
    {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'invoices',
      entityId: inv.id,
      action: 'reverse',
      summary: `Reversed ${inv.doc_type} ${inv.code}: ${cleanReason}`,
      changes: {
        previous_status: inv.status,
        released_allocations: allocRes.rows.length,
        reason: cleanReason,
      },
    },
    client,
  );
  await notify(
    ctx.tenantId,
    inv.created_by ?? null,
    `Document ${inv.code} voided`,
    cleanReason,
    `/invoices/${inv.id}`,
    'warning',
    client,
  );

  return {
    invoice: updatedOrig.rows[0],
    creditNote: null,
    releasedPayments: allocRes.rows.length,
  };
}

export async function deleteInvoice(
  client: PoolClient,
  ctx: AuthContext,
  invoiceId: string,
  reason?: string,
  opts?: { excludeApprovalId?: string },
) {
  const existingRes = await client.query(
    'SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
    [ctx.tenantId, invoiceId],
  );
  const inv = existingRes.rows[0];
  if (!inv) throw notFound('Invoice not found');

  const allocCheck = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM payment_allocations WHERE tenant_id = $1 AND invoice_id = $2`,
    [ctx.tenantId, inv.id],
  );
  if (Number(allocCheck.rows[0]?.count ?? 0) > 0) {
    throw conflict('This invoice has allocated payments. Reverse the invoice instead of deleting.');
  }

  if (opts?.excludeApprovalId) {
    await client.query(
      `UPDATE approvals SET status = 'cancelled', decided_at = now()
        WHERE tenant_id = $1 AND entity = 'invoices' AND entity_id = $2 AND status = 'pending' AND id <> $3`,
      [ctx.tenantId, inv.id, opts.excludeApprovalId],
    );
  } else {
    await client.query(
      `UPDATE approvals SET status = 'cancelled', decided_at = now()
        WHERE tenant_id = $1 AND entity = 'invoices' AND entity_id = $2 AND status = 'pending'`,
      [ctx.tenantId, inv.id],
    );
  }

  await client.query('DELETE FROM invoices WHERE tenant_id = $1 AND id = $2', [
    ctx.tenantId,
    inv.id,
  ]);

  const cleanReason = String(reason ?? '').trim();
  await recordAudit(
    {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'invoices',
      entityId: inv.id,
      action: 'delete',
      summary: `Deleted ${inv.doc_type} ${inv.code}${cleanReason ? `: ${cleanReason}` : ''}`,
      changes: { code: inv.code, previous_status: inv.status, ...(cleanReason ? { reason: cleanReason } : {}) },
    },
    client,
  );

  return { deleted: true, id: invoiceId, code: inv.code };
}

export async function issuePartialCreditNote(
  client: PoolClient,
  ctx: AuthContext,
  invoiceId: string,
  input: {
    adjustmentType: 'partial_return' | 'price_adjustment' | 'discount_adjustment';
    reason: string;
    items: InvoiceItemInput[];
  },
) {
  const existingRes = await client.query(
    'SELECT * FROM invoices WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
    [ctx.tenantId, invoiceId],
  );
  const inv = existingRes.rows[0];
  if (!inv) throw notFound('Invoice not found');
  if (inv.doc_type !== 'tax_invoice') {
    throw badRequest('Partial credit notes can only be issued against a statutory tax invoice');
  }
  if (!['issued', 'partially_paid', 'paid', 'overdue'].includes(inv.status)) {
    throw conflict(`Cannot issue a credit note while invoice is in "${inv.status}" status`);
  }

  const cleanReason = String(input.reason ?? '').trim();
  if (cleanReason.length < 3) throw badRequest('A credit note reason (minimum 3 characters) is required');
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw badRequest('At least one adjustment line item is required');
  }

  const creditedRes = await client.query<{ credited: string }>(
    `SELECT COALESCE(SUM(total), 0)::text AS credited
       FROM invoices
      WHERE tenant_id = $1
        AND doc_type = 'credit_note'
        AND status NOT IN ('void', 'cancelled')
        AND (parent_invoice_id = $2 OR (parent_invoice_id IS NULL AND notes ILIKE $3))`,
    [ctx.tenantId, inv.id, `%${inv.code}%`],
  );
  const alreadyCredited = Number(creditedRes.rows[0]?.credited ?? 0);

  const totals = computeTotals(
    input.items.map((i) => ({
      quantity: Number(i.quantity ?? 1),
      unit_price: Number(i.unit_price ?? 0),
      discount_pct: Number(i.discount_pct ?? 0),
      gst_rate: Number(i.gst_rate ?? 18),
    })),
    Boolean(inv.is_interstate),
  );
  if (totals.total <= 0) {
    throw badRequest('Credit note total must be greater than zero');
  }

  const remainingCreditable = Math.max(0, Number(inv.total) - alreadyCredited);
  if (totals.total > remainingCreditable + 0.01) {
    throw conflict(
      `Credit note total (${totals.total.toLocaleString('en-IN')}) exceeds remaining creditable invoice amount (${remainingCreditable.toLocaleString('en-IN')})`,
    );
  }

  const { code: cnCode } = await nextGstStatutoryCode(ctx.tenantId, 'credit_note', new Date(), client);
  const label = input.adjustmentType.replace(/_/g, ' ');
  const cnNotes = `Credit note (${label}) against ${inv.code}: ${cleanReason}`;

  const cnRes = await client.query(
    `INSERT INTO invoices (tenant_id, code, doc_type, account_id, sales_order_id, quotation_id, project_id,
          invoice_date, due_date, place_of_supply, is_interstate, status, subtotal, discount_total,
          taxable_value, cgst, sgst, igst, round_off, total, amount_paid, balance, notes,
          parent_invoice_id, adjustment_type, created_by, issued_at)
     VALUES ($1,$2,'credit_note',$3,$4,$5,$6,CURRENT_DATE,CURRENT_DATE,$7,$8,'issued',
             $9,$10,$11,$12,$13,$14,$15,$16,0,0,$17,$18,$19,$20,now())
     RETURNING *`,
    [
      ctx.tenantId,
      cnCode,
      inv.account_id,
      inv.sales_order_id,
      inv.quotation_id,
      inv.project_id,
      inv.place_of_supply,
      inv.is_interstate,
      totals.subtotal,
      totals.discount_total,
      totals.taxable_value,
      totals.cgst,
      totals.sgst,
      totals.igst,
      totals.round_off,
      totals.total,
      cnNotes,
      inv.id,
      input.adjustmentType,
      ctx.userId,
    ],
  );
  const creditNote = cnRes.rows[0];
  await writeInvoiceItems(ctx.tenantId, creditNote.id, input.items, client);
  await client.query(
    `UPDATE invoice_items SET line_total = sub.total
       FROM (SELECT id, ROUND(quantity*unit_price*(1-discount_pct/100)*(1+gst_rate/100),2) AS total
               FROM invoice_items WHERE tenant_id=$1 AND invoice_id=$2) sub
      WHERE invoice_items.id = sub.id`,
    [ctx.tenantId, creditNote.id],
  );

  // Compute remaining balance after cumulative credit notes + payments
  const totalCredited = alreadyCredited + totals.total;
  const effectiveCollectible = Math.max(0, Math.round((Number(inv.total) - totalCredited) * 100) / 100);
  const amountPaid = Number(inv.amount_paid || 0);
  const nextBalance = Math.max(0, Math.round((effectiveCollectible - amountPaid) * 100) / 100);
  const excessCredit = Math.max(0, Math.round((amountPaid - effectiveCollectible) * 100) / 100);

  let nextStatus = inv.status;
  if (effectiveCollectible <= 0.01 && amountPaid <= 0.01) {
    nextStatus = 'cancelled';
  } else if (nextBalance <= 0.01) {
    nextStatus = 'paid';
  } else if (amountPaid > 0) {
    nextStatus = 'partially_paid';
  } else {
    nextStatus = inv.due_date && new Date(inv.due_date) < new Date(new Date().toISOString().slice(0, 10))
      ? 'overdue'
      : 'issued';
  }

  const updatedOrig = await client.query(
    `UPDATE invoices SET balance = $3, status = $4, notes = $5, updated_at = now()
      WHERE tenant_id = $1 AND id = $2 RETURNING *`,
    [
      ctx.tenantId,
      inv.id,
      nextBalance,
      nextStatus,
      appendNote(
        inv.notes,
        `[Credit Note ${cnCode} (${label}): ₹${totals.total.toLocaleString('en-IN')}${excessCredit > 0 ? `; excess credit ₹${excessCredit.toLocaleString('en-IN')}` : ''} — ${cleanReason}]`,
      ),
    ],
  );

  await recordAudit(
    {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'invoices',
      entityId: creditNote.id,
      action: 'create',
      summary: `Issued partial credit note ${cnCode} (${label}) against ${inv.code} for ₹${totals.total.toLocaleString('en-IN')}`,
      changes: { parent_invoice_id: inv.id, adjustment_type: input.adjustmentType, total: totals.total },
    },
    client,
  );
  await recordAudit(
    {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'invoices',
      entityId: inv.id,
      action: 'credit_adjustment',
      summary: `Adjusted ${inv.code} via credit note ${cnCode} (new balance ₹${nextBalance.toLocaleString('en-IN')})`,
      changes: { credit_note_id: creditNote.id, credit_note_code: cnCode, next_balance: nextBalance, excess_credit: excessCredit },
    },
    client,
  );
  await notify(
    ctx.tenantId,
    inv.created_by ?? null,
    `Credit note ${cnCode} issued`,
    `Partial adjustment against ${inv.code} for ₹${totals.total.toLocaleString('en-IN')} (${cleanReason})`,
    `/invoices/${inv.id}`,
    'info',
    client,
  );

  return { creditNote, invoice: updatedOrig.rows[0], excessCredit };
}
