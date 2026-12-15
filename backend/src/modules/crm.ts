import { Router } from 'express';
import * as XLSX from 'xlsx';
import { asyncHandler, badRequest, conflict, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { recordAudit, notify } from '../core/audit';
import { nextCode } from '../core/numbering';
import { can } from '../core/permissions';
import { emitIntelligenceEvent } from '../ai/recommendationEngine';
import { assertCustomerCreationAllowed, ensureCustomerAccountForDeal } from '../core/customerLifecycle';

const router = Router();
router.use(authenticate);
router.use(['/leads', '/accounts', '/contacts', '/opportunities', '/activities'], requireModule('sales'));

/* ------------------------------- LEADS ------------------------------- */
const EXCEL_FIELD_ALIASES: Record<string, string[]> = {
  subject: ['subject', 'lead subject', 'title', 'opportunity', 'deal', 'enquiry'],
  contact_name: ['contact_name', 'contact name', 'contact', 'full name', 'name', 'person'],
  company_name: ['company_name', 'company', 'company name', 'organization', 'account', 'firm'],
  email: ['email', 'email address', 'work email', 'e-mail'],
  phone: ['phone', 'mobile', 'phone number', 'contact number', 'tel'],
  designation: ['designation', 'role', 'job title', 'position'],
  website: ['website', 'url', 'site'],
  industry: ['industry', 'sector', 'vertical'],
  company_size: ['company_size', 'company size', 'employees', 'headcount'],
  source: ['source', 'lead source', 'channel', 'origin'],
  estimated_value: ['estimated_value', 'estimated value', 'value', 'amount', 'deal value', 'budget'],
  product_interest: ['product_interest', 'product interest', 'products', 'product', 'interest'],
  timeline: ['timeline', 'timeframe', 'expected timeline'],
  budget_confirmed: ['budget_confirmed', 'budget confirmed'],
  authority: ['authority'],
  territory: ['territory', 'region', 'state', 'location', 'city'],
  next_follow_up: ['next_follow_up', 'next follow up', 'next follow-up', 'follow up', 'followup', 'date'],
  owner_email: ['owner_email', 'owner email', 'owner', 'owner name', 'assigned to', 'assignee'],
  requirement: ['requirement', 'notes', 'description', 'comments', 'summary'],
  status: ['status'],
};

function normalizeExcelDate(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString().slice(0, 10);
  if (typeof val === 'number' && val > 25569 && val < 80000) {
    const d = new Date(Math.floor(val - 25569) * 86400 * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function parseExcelBase64ToRows(fileBase64: string): Record<string, unknown>[] {
  const clean = fileBase64.replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(clean, 'base64');
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: true });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' });
  return rawRows.map((raw) => {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(raw);
    for (const [field, aliases] of Object.entries(EXCEL_FIELD_ALIASES)) {
      const match = entries.find(([k]) => {
        const norm = k.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
        return aliases.includes(norm);
      });
      if (match) {
        out[field] = field === 'next_follow_up' ? normalizeExcelDate(match[1]) : match[1];
      }
    }
    return out;
  });
}

router.get(
  '/leads/template.xlsx',
  requirePermission('leads:read'),
  asyncHandler(async (_req, res) => {
    const sampleRows = [
      {
        Subject: 'CRM Suite Rollout - 120 Seats',
        'Contact Name': 'Rohan Kulkarni',
        Company: 'Veritas Precision Pvt Ltd',
        Email: 'rohan.k@veritasprecision.in',
        Phone: '+91 98201 44510',
        Designation: 'VP Operations',
        Industry: 'Manufacturing',
        Source: 'website',
        'Estimated Value': 850000,
        'Product Interest': 'Flo360 Enterprise, Field Service',
        Timeline: '30_days',
        Territory: 'Maharashtra',
        'Next Follow-up': new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10),
        Requirement: 'Multi-plant sales pipeline + GST billing integration',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Leads');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="flo360-leads-template.xlsx"');
    res.send(buf);
  }),
);

router.post(
  '/leads/bulk',
  requirePermission('leads:write'),
  asyncHandler(async (req, res) => {
    const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
    const rawRows = fileBase64 ? parseExcelBase64ToRows(fileBase64) : req.body?.rows;
    const defaultOwnerId: string | null = req.body?.defaultOwnerId || null;
    if (!Array.isArray(rawRows) || rawRows.length === 0) {
      throw badRequest('At least one lead row is required for bulk import');
    }
    if (rawRows.length > 500) {
      throw badRequest('Maximum 500 leads can be imported per batch');
    }

    const teamRows = await query<{ id: string; full_name: string; email: string }>(
      `SELECT u.id, u.full_name, u.email
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
        WHERE tu.tenant_id = $1 AND tu.status <> 'disabled'`,
      [req.ctx.tenantId],
    );
    const byEmail = new Map(teamRows.map((u) => [u.email.toLowerCase(), u.id]));
    const byName = new Map(teamRows.map((u) => [u.full_name.toLowerCase(), u.id]));

    const validStatuses = new Set(['new', 'assigned', 'contacted', 'qualified']);
    const errors: { row: number; message: string }[] = [];
    const createdIds: string[] = [];

    await withTransaction(async (client) => {
      for (let i = 0; i < rawRows.length; i++) {
        const r = rawRows[i] ?? {};
        const subject = String(r.subject ?? '').trim();
        const contactName = String(r.contact_name ?? '').trim();
        if (!subject || !contactName) {
          errors.push({ row: i + 1, message: 'Subject and Contact Name are required' });
          continue;
        }

        const ownerKey = String(r.owner_email ?? r.owner_name ?? r.owner ?? '').trim().toLowerCase();
        const resolvedOwner =
          (r.owner_id && teamRows.some((u) => u.id === r.owner_id) ? String(r.owner_id) : null) ??
          byEmail.get(ownerKey) ??
          byName.get(ownerKey) ??
          defaultOwnerId ??
          null;

        const rawStatus = String(r.status ?? '').trim().toLowerCase().replace(/\s+/g, '_');
        const status = validStatuses.has(rawStatus)
          ? rawStatus
          : resolvedOwner
            ? 'assigned'
            : 'new';

        const products: string[] = Array.isArray(r.product_interest)
          ? r.product_interest.map((p: unknown) => String(p).trim()).filter(Boolean)
          : String(r.product_interest ?? '')
              .split(/[,;|]/)
              .map((p) => p.trim())
              .filter(Boolean);

        const numericVal = Number(String(r.estimated_value ?? 0).replace(/[^0-9.-]/g, ''));
        const estimatedValue = Number.isFinite(numericVal) && numericVal >= 0 ? numericVal : 0;

        const budgetConfirmed =
          typeof r.budget_confirmed === 'boolean'
            ? r.budget_confirmed
            : ['true', 'yes', '1', 'y'].includes(String(r.budget_confirmed ?? '').trim().toLowerCase());

        const rawFollowUp = String(r.next_follow_up ?? '').trim();
        const nextFollowUp = /^\d{4}-\d{2}-\d{2}$/.test(rawFollowUp) ? rawFollowUp : null;

        const source = String(r.source ?? 'website').trim().toLowerCase().replace(/\s+/g, '_') || 'website';
        const timeline = r.timeline ? String(r.timeline).trim().toLowerCase().replace(/\s+/g, '_') : null;
        const authority = r.authority ? String(r.authority).trim().toLowerCase().replace(/\s+/g, '_') : null;

        const score = scoreLead({
          email: r.email,
          phone: r.phone,
          estimated_value: estimatedValue,
          budget_confirmed: budgetConfirmed,
          authority,
          timeline,
          product_interest: products,
        });

        const code = await nextCode(req.ctx.tenantId, 'lead', client);
        const ins = await client.query<{ id: string }>(
          `INSERT INTO leads (
             tenant_id, code, subject, contact_name, company_name, email, phone,
             designation, website, industry, company_size, source, product_interest,
             estimated_value, requirement, budget_confirmed, authority, timeline,
             score, owner_id, territory, status, next_follow_up
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
           RETURNING id`,
          [
            req.ctx.tenantId,
            code,
            subject,
            contactName,
            r.company_name ? String(r.company_name).trim() : null,
            r.email ? String(r.email).trim() : null,
            r.phone ? String(r.phone).trim() : null,
            r.designation ? String(r.designation).trim() : null,
            r.website ? String(r.website).trim() : null,
            r.industry ? String(r.industry).trim() : null,
            r.company_size ? String(r.company_size).trim() : null,
            source,
            products,
            estimatedValue,
            r.requirement ? String(r.requirement).trim() : null,
            budgetConfirmed,
            authority,
            timeline,
            score,
            resolvedOwner,
            r.territory ? String(r.territory).trim() : null,
            status,
            nextFollowUp,
          ],
        );
        const newLeadId = ins.rows[0].id;
        createdIds.push(newLeadId);

        if (resolvedOwner) {
          const ownerName = teamRows.find((u) => u.id === resolvedOwner)?.full_name ?? null;
          await client.query(
            `INSERT INTO lead_assignments
               (tenant_id, lead_id, owner_id, previous_owner_id, assigned_by, assigned_by_name,
                assignment_type, reason, is_current)
             VALUES ($1,$2,$3,NULL,$4,$5,'manual','Assigned during Excel bulk import',true)`,
            [req.ctx.tenantId, newLeadId, resolvedOwner, req.ctx.userId, req.ctx.userName],
          );
          await client.query(
            `INSERT INTO lead_ownership_history
               (tenant_id, lead_id, from_owner_id, from_owner_name, to_owner_id, to_owner_name,
                action, method, reason, actor_id, actor_name)
             VALUES ($1,$2,NULL,NULL,$3,$4,'assign','manual','Assigned during Excel bulk import',$5,$6)`,
            [req.ctx.tenantId, newLeadId, resolvedOwner, ownerName, req.ctx.userId, req.ctx.userName],
          );
        }
      }

      if (createdIds.length > 0) {
        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity: 'leads',
            entityId: createdIds[0],
            action: 'bulk_import',
            summary: `Bulk imported ${createdIds.length} leads from Excel`,
            changes: { count: createdIds.length, skipped: errors.length },
          },
          client,
        );
      }
    });

    if (createdIds.length > 0) {
      emitIntelligenceEvent({
        tenantId: req.ctx.tenantId,
        event: 'leads_bulk_imported',
        entityType: 'lead',
        entityId: createdIds[0],
        actorId: req.ctx.userId,
      });
    }

    res.status(201).json({
      data: {
        inserted: createdIds.length,
        skipped: errors.length,
        ids: createdIds,
        errors,
      },
    });
  }),
);

router.use(
  '/leads',
  createResourceRouter({
    name: 'leads',
    table: 'leads',
    permission: 'leads',
    codeSeq: 'lead',
    fields: {
      subject: 'text', contact_name: 'text', company_name: 'text', email: 'text', phone: 'text',
      designation: 'text', website: 'text', industry: 'text', company_size: 'text', source: 'text',
      channel: 'text', product_interest: 'array', estimated_value: 'money', requirement: 'text',
      budget_confirmed: 'bool', authority: 'text', timeline: 'text', score: 'number',
      owner_id: 'uuid', team: 'text', territory: 'text', status: 'text', disqualify_reason: 'text',
      next_follow_up: 'date', campaign_id: 'uuid', partner_id: 'uuid',
    },
    searchColumns: ['code', 'subject', 'contact_name', 'company_name', 'email', 'phone'],
    filterColumns: ['status', 'source', 'owner_id', 'industry', 'territory'],
    sortable: ['created_at', 'updated_at', 'estimated_value', 'score', 'next_follow_up', 'subject'],
    defaultSort: 'created_at desc',
    select: `t.*, u.full_name AS owner_name`,
    joins: 'LEFT JOIN users u ON u.id = t.owner_id',
    beforeCreate: async (data, ctx) => {
      if (!data.status) data.status = data.owner_id ? 'assigned' : 'new';
      if (!data.score) data.score = scoreLead(data);
      return data;
    },
    beforeUpdate: async (data) => {
      if (data.score === undefined) return data;
      return data;
    },
    afterWrite: async (row, ctx, action) => {
      emitIntelligenceEvent({
        tenantId: ctx.tenantId,
        event: action === 'create' ? 'lead_created' : 'lead_updated',
        entityType: 'lead',
        entityId: row.id,
        actorId: ctx.userId,
      });
    },
  }),
);

function scoreLead(l: Record<string, any>): number {
  let score = 20;
  if (l.email) score += 10;
  if (l.phone) score += 10;
  if (Number(l.estimated_value) > 500000) score += 20;
  else if (Number(l.estimated_value) > 100000) score += 10;
  if (l.budget_confirmed) score += 15;
  if (l.authority) score += 10;
  if (l.timeline && ['immediate', 'this_quarter', '30_days'].includes(String(l.timeline))) score += 15;
  if (Array.isArray(l.product_interest) && l.product_interest.length) score += 10;
  return Math.min(100, score);
}

/* Lead assignment & transfer routes are mounted via leadAllocation.ts */

router.post(
  '/leads/:id/disqualify',
  requirePermission('leads:write'),
  asyncHandler(async (req, res) => {
    const { reason } = req.body ?? {};
    if (!reason || String(reason).trim().length < 3) {
      throw badRequest('A disqualification reason is mandatory');
    }
    const lead = await one('SELECT * FROM leads WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!lead) throw notFound();
    await query(
      `UPDATE leads SET status = 'disqualified', disqualify_reason = $3, updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [req.ctx.tenantId, req.params.id, String(reason)],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'leads', entityId: req.params.id, action: 'disqualify',
      summary: `Disqualified lead ${lead.code}: ${reason}`,
    });
    res.json({ data: { ok: true } });
  }),
);

/**
 * Lead conversion. Business rule: product interest must be captured before a
 * lead can become a qualified opportunity.
 */
router.post(
  '/leads/:id/convert',
  requirePermission('leads:write'),
  asyncHandler(async (req, res) => {
    const result = await withTransaction(async (client) => {
      const leadRes = await client.query(
        'SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const lead = leadRes.rows[0];
      if (!lead) throw notFound();
      if (lead.status === 'converted') throw conflict('This lead has already been converted');
      if (lead.status === 'disqualified') throw conflict('A disqualified lead cannot be converted');
      const products: string[] = lead.product_interest ?? [];
      if (!products.length) {
        throw badRequest('Product interest must be captured before conversion. Edit the lead and add at least one product.');
      }

      const { accountId, amount, opportunityName } = req.body ?? {};

      // 1. Account: only reuse an explicitly supplied existing account.
      // A new customer account is NOT created until a quotation is submitted or the deal is won.
      let accId: string | null = accountId ?? null;
      if (accId) {
        const existingAcc = await client.query<{ id: string }>(
          'SELECT id FROM accounts WHERE tenant_id = $1 AND id = $2',
          [req.ctx.tenantId, accId],
        );
        if (!existingAcc.rows[0]) {
          throw badRequest('Selected account not found in this workspace');
        }
      }

      // 2. Contact
      const nameParts = String(lead.contact_name).trim().split(' ');
      const contact = await client.query(
        `INSERT INTO contacts (tenant_id, account_id, first_name, last_name, designation, email, phone,
                               mobile, decision_maker, owner_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9) RETURNING id`,
        [
          req.ctx.tenantId, accId, nameParts[0], nameParts.slice(1).join(' ') || null,
          lead.designation, lead.email, lead.phone, lead.phone, lead.owner_id,
        ],
      );

      // 3. Opportunity
      const oppCode = await nextCode(req.ctx.tenantId, 'opportunity', client);
      const opp = await client.query(
        `INSERT INTO opportunities (tenant_id, code, name, account_id, contact_id, lead_id, owner_id,
                                    stage, probability, amount, expected_close_on, source, product_interest, next_step)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'qualification',20,$8,$9,$10,$11,$12) RETURNING *`,
        [
          req.ctx.tenantId, oppCode,
          opportunityName ?? `${lead.company_name ?? lead.contact_name} - ${products[0]}`,
          accId, contact.rows[0].id, lead.id, lead.owner_id,
          amount ?? lead.estimated_value ?? 0,
          lead.next_follow_up ?? null, lead.source, products,
          'Qualify budget, authority and timeline',
        ],
      );

      await client.query(
        `UPDATE leads SET status = 'converted', converted_account_id = $3,
                converted_contact_id = $4, converted_opportunity_id = $5, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, lead.id, accId, contact.rows[0].id, opp.rows[0].id],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'leads', entityId: lead.id, action: 'convert',
          summary: `Converted lead ${lead.code} to opportunity ${opp.rows[0].code} (customer pending quotation submission or deal win)`,
          changes: { accountId: accId, opportunityId: opp.rows[0].id },
        },
        client,
      );
      await notify(req.ctx.tenantId, lead.owner_id, 'Lead converted',
        `${lead.subject} is now opportunity ${opp.rows[0].code}. Customer account will be created on quotation submission or deal win.`, `/opportunities/${opp.rows[0].id}`, 'success', client);
      return { accountId: accId, contactId: contact.rows[0].id, opportunity: opp.rows[0] };
    });
    emitIntelligenceEvent({
      tenantId: req.ctx.tenantId,
      event: 'lead_converted',
      entityType: 'opportunity',
      entityId: result.opportunity?.id,
      actorId: req.ctx.userId,
    });
    res.status(201).json({ data: result });
  }),
);

/* ------------------------------ ACCOUNTS ----------------------------- */
router.post(
  '/accounts',
  requirePermission('accounts:write'),
  asyncHandler(async (req, _res, next) => {
    await assertCustomerCreationAllowed(req.ctx.tenantId, req.body);
    next();
  }),
);

router.use(
  '/accounts',
  createResourceRouter({
    name: 'accounts',
    table: 'accounts',
    permission: 'accounts',
    codeSeq: 'account',
    fields: {
      legal_name: 'text', trading_name: 'text', industry: 'text', sub_industry: 'text',
      website: 'text', gstin: 'text', pan: 'text', phone: 'text', email: 'text',
      registered_office: 'text', billing_address: 'text', shipping_address: 'text',
      state_code: 'text', city: 'text', state: 'text', pincode: 'text',
      turnover_band: 'text', employee_count: 'number', owner_id: 'uuid',
      parent_account_id: 'uuid', credit_terms_days: 'number', credit_limit: 'money',
      classification: 'text', status: 'text', health_score: 'number', notes: 'text',
    },
    searchColumns: ['code', 'legal_name', 'trading_name', 'gstin', 'city', 'email'],
    filterColumns: ['status', 'industry', 'classification', 'owner_id', 'state_code'],
    sortable: ['created_at', 'legal_name', 'credit_limit', 'health_score'],
    defaultSort: 'legal_name asc',
    select: `t.*, u.full_name AS owner_name,
             (SELECT COUNT(*)::int FROM contacts c WHERE c.account_id = t.id) AS contact_count,
             (SELECT COUNT(*)::int FROM opportunities o WHERE o.account_id = t.id) AS opportunity_count,
             (SELECT COALESCE(SUM(i.balance),0)::float FROM invoices i WHERE i.account_id = t.id AND i.status IN ('issued','partially_paid','overdue')) AS outstanding`,
    joins: 'LEFT JOIN users u ON u.id = t.owner_id',
  }),
);

router.get(
  '/accounts/:id/360',
  requirePermission('accounts:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const id = req.params.id;
    const account = await one('SELECT * FROM accounts WHERE tenant_id = $1 AND id = $2', [t, id]);
    if (!account) throw notFound();
    const [contacts, opportunities, invoices, projects, tickets, contracts, activities, tasks] = await Promise.all([
      query('SELECT * FROM contacts WHERE tenant_id = $1 AND account_id = $2 ORDER BY decision_maker DESC', [t, id]),
      query('SELECT * FROM opportunities WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC', [t, id]),
      query('SELECT * FROM invoices WHERE tenant_id = $1 AND account_id = $2 ORDER BY invoice_date DESC LIMIT 20', [t, id]),
      query('SELECT * FROM projects WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC', [t, id]),
      query('SELECT * FROM tickets WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC LIMIT 20', [t, id]),
      query('SELECT * FROM contracts WHERE tenant_id = $1 AND account_id = $2 ORDER BY end_on DESC', [t, id]),
      query('SELECT * FROM activities WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC LIMIT 15', [t, id]),
      query(
        `SELECT tk.*, u.full_name AS owner_name
           FROM tasks tk LEFT JOIN users u ON u.id = tk.owner_id
          WHERE tk.tenant_id = $1 AND tk.account_id = $2
          ORDER BY tk.due_date ASC NULLS LAST LIMIT 20`,
        [t, id],
      ),
    ]);
    const revenue = invoices
      .filter((i: any) => i.status !== 'draft' && i.doc_type === 'tax_invoice')
      .reduce((s: number, i: any) => s + Number(i.total), 0);
    res.json({ data: { account, contacts, opportunities, invoices, projects, tickets, contracts, activities, tasks, lifetime_revenue: revenue } });
  }),
);

/* ------------------------------ CONTACTS ----------------------------- */
router.use(
  '/contacts',
  createResourceRouter({
    name: 'contacts',
    table: 'contacts',
    permission: 'contacts',
    fields: {
      account_id: 'uuid', first_name: 'text', middle_name: 'text', last_name: 'text',
      designation: 'text', department: 'text', email: 'text', phone: 'text', mobile: 'text',
      decision_maker: 'bool', reports_to_id: 'uuid', preferred_channel: 'text',
      owner_id: 'uuid', consent_email: 'bool', consent_whatsapp: 'bool', status: 'text',
    },
    searchColumns: ['first_name', 'last_name', 'email', 'phone', 'designation'],
    filterColumns: ['account_id', 'owner_id', 'decision_maker', 'status', 'department'],
    sortable: ['created_at', 'first_name', 'last_name'],
    defaultSort: 'created_at desc',
    select: `t.*, a.legal_name AS account_name, u.full_name AS owner_name,
             (t.first_name || ' ' || COALESCE(t.last_name,'')) AS full_name`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.owner_id',
  }),
);

router.get(
  '/opportunities/board',
  requirePermission('opportunities:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT o.*, a.legal_name AS account_name, COALESCE(a.legal_name, l.company_name) AS prospect_name, u.full_name AS owner_name
         FROM opportunities o
         LEFT JOIN accounts a ON a.id = o.account_id
         LEFT JOIN leads l ON l.id = o.lead_id
         LEFT JOIN users u ON u.id = o.owner_id
        WHERE o.tenant_id = $1 AND o.stage NOT IN ('won','lost')
        ORDER BY o.amount DESC`,
      [req.ctx.tenantId],
    );
    const stages = ['qualification', 'discovery', 'proposal', 'negotiation'];
    res.json({
      data: {
        stages: stages.map((stage) => ({
          stage,
          items: rows.filter((r: any) => r.stage === stage),
          value: rows.filter((r: any) => r.stage === stage).reduce((s: number, r: any) => s + Number(r.amount), 0),
        })),
      },
    });
  }),
);

/* --------------------------- OPPORTUNITIES --------------------------- */
router.use(
  '/opportunities',
  createResourceRouter({
    name: 'opportunities',
    table: 'opportunities',
    permission: 'opportunities',
    codeSeq: 'opportunity',
    fields: {
      name: 'text', account_id: 'uuid', contact_id: 'uuid', owner_id: 'uuid', stage: 'text',
      probability: 'number', amount: 'money', expected_close_on: 'date', closed_on: 'date',
      lost_reason: 'text', source: 'text', product_interest: 'array', competitors: 'text',
      next_step: 'text', currency: 'text',
    },
    searchColumns: ['code', 'name', 'competitors'],
    filterColumns: ['stage', 'owner_id', 'account_id', 'source'],
    sortable: ['created_at', 'amount', 'expected_close_on', 'closed_on', 'stage'],
    defaultSort: 'created_at desc',
    select: `t.*, a.legal_name AS account_name, COALESCE(a.legal_name, l.company_name) AS prospect_name, u.full_name AS owner_name,
             (SELECT c.first_name || ' ' || COALESCE(c.last_name,'') FROM contacts c WHERE c.id = t.contact_id) AS contact_name`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN leads l ON l.id = t.lead_id LEFT JOIN users u ON u.id = t.owner_id',
    beforeUpdate: async (data, existing) => {
      if (existing.stage === 'won' || existing.stage === 'lost') {
        const lockedFields = ['stage', 'amount', 'probability', 'expected_close_on', 'closed_on', 'account_id'];
        const attemptingLocked = Object.keys(data).some((k) => lockedFields.includes(k));
        if (attemptingLocked) {
          throw conflict(`Closed (${existing.stage}) opportunities are locked. Use the Reopen Deal workflow first.`);
        }
      }
      if (data.stage !== undefined) {
        const nextStage = String(data.stage);
        if (!(nextStage in STAGE_PROBABILITY)) {
          throw badRequest('Unknown stage');
        }
        if (nextStage === 'lost' && !String(data.lost_reason ?? existing.lost_reason ?? '').trim()) {
          throw badRequest('A lost reason is mandatory');
        }
        if (data.probability === undefined) {
          data.probability = STAGE_PROBABILITY[nextStage];
        }
        if (['won', 'lost'].includes(nextStage) && !data.closed_on) {
          data.closed_on = new Date().toISOString().slice(0, 10);
        }
      }
      return data;
    },
    afterWrite: async (row, ctx, _action, client) => {
      if (row.stage === 'won') {
        const cust = await ensureCustomerAccountForDeal(client, ctx, {
          opportunityId: row.id,
          trigger: 'deal_won',
        });
        row.account_id = cust.accountId;
      }
    },
  }),
);

const STAGE_PROBABILITY: Record<string, number> = {
  qualification: 20, discovery: 35, proposal: 55, negotiation: 75, won: 100, lost: 0,
};

router.patch(
  '/opportunities/:id/stage',
  requirePermission('opportunities:write'),
  asyncHandler(async (req, res) => {
    const { stage, lostReason, amount, expectedCloseOn } = req.body ?? {};
    if (!stage || !(stage in STAGE_PROBABILITY)) throw badRequest('Unknown stage');
    if (stage === 'lost' && !lostReason) throw badRequest('A lost reason is mandatory');
    const opp = await one<any>('SELECT * FROM opportunities WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!opp) throw notFound();
    if (opp.stage === 'won' || opp.stage === 'lost') {
      throw conflict(`Closed (${opp.stage}) opportunities are locked. Use Reopen Deal to return this deal to the pipeline.`);
    }
    const updated = await withTransaction(async (client) => {
      const res2 = await client.query(
        `UPDATE opportunities SET stage = $3, probability = $4,
                lost_reason = COALESCE($5, lost_reason),
                amount = COALESCE($6, amount),
                expected_close_on = COALESCE($7, expected_close_on),
                closed_on = CASE WHEN $3 IN ('won','lost') THEN CURRENT_DATE ELSE NULL END,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, req.params.id, stage, STAGE_PROBABILITY[stage],
         lostReason ?? null, amount ?? null, expectedCloseOn ?? null],
      );
      let row = res2.rows[0];
      let customerCreated = false;
      let createdAccount: any = null;

      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'opportunities', entityId: req.params.id,
          action: stage === 'won' ? 'win' : stage === 'lost' ? 'lose' : 'stage_change',
          summary: `${opp.code} moved ${opp.stage} -> ${stage}`,
          changes: { from: opp.stage, to: stage },
        },
        client,
      );
      if (stage === 'won') {
        const cust = await ensureCustomerAccountForDeal(client, req.ctx, {
          opportunityId: opp.id,
          trigger: 'deal_won',
        });
        row = {
          ...row,
          account_id: cust.accountId,
          account_name: cust.account?.legal_name ?? row.account_name,
        };
        customerCreated = cust.created;
        createdAccount = cust.account;

        await notify(req.ctx.tenantId, opp.owner_id, 'Deal won',
          `${opp.name} closed at ${Number(opp.amount).toLocaleString('en-IN')}`, `/opportunities/${opp.id}`, 'success', client);
      }
      return {
        ...row,
        customer_created: customerCreated,
        created_account: createdAccount,
      };
    });
    emitIntelligenceEvent({
      tenantId: req.ctx.tenantId,
      event: `opportunity_stage_${stage}`,
      entityType: 'opportunity',
      entityId: updated.id,
      actorId: req.ctx.userId,
    });
    res.json({ data: updated });
  }),
);

router.post(
  '/opportunities/:id/reopen',
  requirePermission('opportunities:reopen'),
  asyncHandler(async (req, res) => {
    const cleanReason = String(req.body?.reason ?? '').trim();
    if (cleanReason.length < 5) {
      throw badRequest('A detailed reopen reason (minimum 5 characters) is mandatory');
    }
    const targetStage = String(req.body?.stage ?? 'negotiation');
    if (!['qualification', 'discovery', 'proposal', 'negotiation'].includes(targetStage)) {
      throw badRequest('Reopen stage must be qualification, discovery, proposal, or negotiation');
    }

    const updated = await withTransaction(async (client) => {
      const oppRes = await client.query<any>(
        'SELECT * FROM opportunities WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const opp = oppRes.rows[0];
      if (!opp) throw notFound('Opportunity not found');
      if (!['won', 'lost'].includes(opp.stage)) {
        throw conflict('Only won or lost opportunities can be reopened');
      }

      const activeSo = await client.query<{ code: string }>(
        `SELECT code FROM sales_orders
          WHERE tenant_id = $1 AND opportunity_id = $2 AND status <> 'cancelled' LIMIT 1`,
        [req.ctx.tenantId, opp.id],
      );
      if (activeSo.rows[0]) {
        throw conflict(`Cannot reopen while active sales order ${activeSo.rows[0].code} exists. Cancel downstream orders first.`);
      }

      const activeInv = await client.query<{ code: string }>(
        `SELECT i.code
           FROM invoices i
          WHERE i.tenant_id = $1
            AND i.status NOT IN ('void', 'cancelled')
            AND (
              i.sales_order_id IN (SELECT id FROM sales_orders WHERE tenant_id = $1 AND opportunity_id = $2)
              OR i.quotation_id IN (SELECT id FROM quotations WHERE tenant_id = $1 AND opportunity_id = $2)
            )
          LIMIT 1`,
        [req.ctx.tenantId, opp.id],
      );
      if (activeInv.rows[0]) {
        throw conflict(`Cannot reopen while active invoice ${activeInv.rows[0].code} exists. Reverse or void downstream invoices first.`);
      }

      const res2 = await client.query(
        `UPDATE opportunities
            SET stage = $3,
                probability = $4,
                closed_on = NULL,
                lost_reason = NULL,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [req.ctx.tenantId, opp.id, targetStage, STAGE_PROBABILITY[targetStage]],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'opportunities',
          entityId: opp.id,
          action: 'reopen',
          summary: `Reopened ${opp.stage} opportunity ${opp.code} -> ${targetStage}: ${cleanReason}`,
          changes: { from: opp.stage, to: targetStage, reason: cleanReason },
        },
        client,
      );

      if (opp.owner_id) {
        await notify(
          req.ctx.tenantId,
          opp.owner_id,
          `Opportunity ${opp.code} reopened`,
          `Moved from ${opp.stage} back to ${targetStage}: ${cleanReason}`,
          `/opportunities/${opp.id}`,
          'warning',
          client,
        );
      }

      return res2.rows[0];
    });

    emitIntelligenceEvent({
      tenantId: req.ctx.tenantId,
      event: `opportunity_reopened`,
      entityType: 'opportunity',
      entityId: updated.id,
      actorId: req.ctx.userId,
    });
    res.json({ data: updated });
  }),
);

router.post(
  '/opportunities/:id/create-order',
  requirePermission('orders:write'),
  asyncHandler(async (req, res) => {
    const created = await withTransaction(async (client) => {
      const oppRes = await client.query<any>(
        'SELECT * FROM opportunities WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const opp = oppRes.rows[0];
      if (!opp) throw notFound('Opportunity not found');
      if (opp.stage !== 'won') {
        throw conflict('Only won opportunities can be converted directly into a sales order');
      }

      const quoteRes = await client.query<any>(
        `SELECT * FROM quotations
          WHERE tenant_id = $1 AND opportunity_id = $2 AND status IN ('approved', 'accepted')
          ORDER BY CASE WHEN status = 'approved' THEN 0 ELSE 1 END, created_at DESC LIMIT 1`,
        [req.ctx.tenantId, opp.id],
      );
      const quote = quoteRes.rows[0] ?? null;

      const cust = await ensureCustomerAccountForDeal(client, req.ctx, {
        opportunityId: opp.id,
        quotationId: quote?.id ?? null,
        trigger: 'deal_won',
      });
      const accountId = cust.accountId ?? quote?.account_id ?? opp.account_id;

      const code = await nextCode(req.ctx.tenantId, 'sales_order', client);
      const orderAmount = quote ? Number(quote.total ?? 0) : Number(opp.amount ?? 0);
      const orderNotes = req.body?.notes
        ? String(req.body.notes).trim()
        : quote
          ? `Converted from won opportunity ${opp.code} & quotation ${quote.code}`
          : `Converted directly from won opportunity ${opp.code}`;

      const soRes = await client.query(
        `INSERT INTO sales_orders (tenant_id, code, account_id, opportunity_id, quotation_id, owner_id,
              status, order_date, expected_delivery, amount, billing_plan, notes)
         VALUES ($1,$2,$3,$4,$5,$6,'confirmed',CURRENT_DATE,$7,$8,$9,$10) RETURNING *`,
        [
          req.ctx.tenantId,
          code,
          accountId,
          opp.id,
          quote?.id ?? null,
          opp.owner_id ?? req.ctx.userId,
          req.body?.expected_delivery ?? null,
          orderAmount,
          req.body?.billing_plan ?? '100_advance',
          orderNotes,
        ],
      );

      if (quote && quote.status === 'approved') {
        await client.query(`UPDATE quotations SET status = 'accepted', updated_at = now() WHERE tenant_id = $1 AND id = $2`, [
          req.ctx.tenantId, quote.id,
        ]);
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'sales_orders',
          entityId: soRes.rows[0].id,
          action: 'create',
          summary: `Sales order ${code} created from won deal ${opp.code}${quote ? ` (via ${quote.code})` : ''}`,
        },
        client,
      );

      if (opp.owner_id) {
        await notify(
          req.ctx.tenantId,
          opp.owner_id,
          `Sales Order ${code} created`,
          `Created from won opportunity ${opp.code}`,
          `/sales-orders`,
          'success',
          client,
        );
      }

      return soRes.rows[0];
    });

    res.status(201).json({ data: created });
  }),
);

/* Rich activity management & universal timelines are mounted via activities.ts */

/* ----------------------------- TEAM ---------------------------- */
router.get(
  '/team',
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT u.id, u.full_name, u.email, u.avatar_initials, u.avatar_url,
              tu.title, tu.department, tu.employee_code, r.name AS role_name,
              (COALESCE(u.preferences->'availability'->>'ooo_enabled', 'false') = 'true') AS ooo_enabled
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
        WHERE tu.tenant_id = $1 AND tu.status <> 'disabled'
        ORDER BY u.full_name`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) return res.json({ data: [] });
    const like = `%${q}%`;
    const t = req.ctx.tenantId;
    const perms = req.ctx.permissions;
    const results: any[] = [];
    const push = (type: string, rows: any[], labelCol: string, subCol: string, path: string) => {
      rows.forEach((r) =>
        results.push({
          type, id: r.id, title: r[labelCol], subtitle: r[subCol] ?? r.code ?? null,
          code: r.code ?? null, href: `${path}/${r.id}`,
        }),
      );
    };
    if (can(perms, 'leads:read'))
      push('Lead', await query(`SELECT id, code, subject AS title, company_name FROM leads WHERE tenant_id=$1 AND (subject ILIKE $2 OR company_name ILIKE $2 OR code ILIKE $2) LIMIT 5`, [t, like]), 'title', 'company_name', '/leads');
    if (can(perms, 'accounts:read'))
      push('Account', await query(`SELECT id, code, legal_name AS title, city FROM accounts WHERE tenant_id=$1 AND (legal_name ILIKE $2 OR code ILIKE $2 OR gstin ILIKE $2) LIMIT 5`, [t, like]), 'title', 'city', '/accounts');
    if (can(perms, 'opportunities:read'))
      push('Opportunity', await query(`SELECT id, code, name AS title, stage FROM opportunities WHERE tenant_id=$1 AND (name ILIKE $2 OR code ILIKE $2) LIMIT 5`, [t, like]), 'title', 'stage', '/opportunities');
    if (can(perms, 'invoices:read'))
      push('Invoice', await query(`SELECT id, code, code AS title, status FROM invoices WHERE tenant_id=$1 AND code ILIKE $2 LIMIT 5`, [t, like]), 'title', 'status', '/invoices');
    if (can(perms, 'tickets:read'))
      push('Ticket', await query(`SELECT id, code, subject AS title, status FROM tickets WHERE tenant_id=$1 AND (subject ILIKE $2 OR code ILIKE $2) LIMIT 5`, [t, like]), 'title', 'status', '/tickets');
    if (can(perms, 'projects:read'))
      push('Project', await query(`SELECT id, code, name AS title, status FROM projects WHERE tenant_id=$1 AND (name ILIKE $2 OR code ILIKE $2) LIMIT 5`, [t, like]), 'title', 'status', '/projects');
    if (can(perms, 'tasks:read')) {
      const taskRows = await query(`SELECT id, code, title, category FROM tasks WHERE tenant_id=$1 AND (title ILIKE $2 OR code ILIKE $2) LIMIT 5`, [t, like]);
      taskRows.forEach((r: any) =>
        results.push({ type: 'Task', id: r.id, title: r.title, subtitle: r.category ?? r.code ?? null, code: r.code ?? null, href: '/tasks' }),
      );
    }
    res.json({ data: results });
  }),
);

export default router;
