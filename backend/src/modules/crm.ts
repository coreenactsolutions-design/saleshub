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
import { resolveTenantPartner, validatePct } from '../core/partnerSplit';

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

const OPEN_OPPORTUNITY_STAGES = [
  'new_opportunity',
  'qualification',
  'discovery',
  'requirement_analysis',
  'solution_mapping',
  'demo_presentation',
  'proposal',
  'negotiation',
  'final_approval',
] as const;

const STAGE_PROBABILITY: Record<string, number> = {
  new_opportunity: 5,
  qualification: 10,
  discovery: 15,
  requirement_analysis: 25,
  solution_mapping: 35,
  demo_presentation: 45,
  proposal: 60,
  negotiation: 75,
  final_approval: 90,
  won: 100,
  lost: 0,
};

const STAGE_DEFAULT_NEXT_STEP: Record<string, string> = {
  new_opportunity: 'Verify company profile and schedule qualification call',
  qualification: 'Assess industry, existing ERP, budget, authority & timeline',
  discovery: 'Conduct initial discussion on business processes & pain points',
  requirement_analysis: 'Document department-wise functional/technical BRD & integrations',
  solution_mapping: 'Map requirements to ERP modules & solution architecture',
  demo_presentation: 'Deliver tailored ERP demo / POC & capture feedback',
  proposal: 'Share commercial proposal, SOW, licensing & implementation quote',
  negotiation: 'Align pricing, payment terms, discounts & contract scope',
  final_approval: 'Complete executive sign-off, legal & procurement formalities',
  won: 'Confirm PO / signed agreement and handover to implementation',
  lost: 'Closed lost',
};

function normalizeProductList(raw: unknown, fallback: string[] = []): string[] {
  if (Array.isArray(raw)) {
    const cleaned = raw.map((p) => String(p).trim()).filter(Boolean);
    return cleaned.length ? Array.from(new Set([...fallback, ...cleaned])) : fallback;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const cleaned = raw.split(/[,;|]/).map((p) => p.trim()).filter(Boolean);
    return cleaned.length ? Array.from(new Set([...fallback, ...cleaned])) : fallback;
  }
  return fallback;
}

async function assertOpportunityStageGate(
  runner: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> },
  tenantId: string,
  targetStage: string,
  oppId: string | null,
  existing: Record<string, any> | null,
  payload: Record<string, any>,
) {
  if (targetStage === 'lost') {
    const lr = String(payload.lostReason ?? payload.lost_reason ?? existing?.lost_reason ?? '').trim();
    if (!lr) throw badRequest('A lost reason is mandatory');
  }

  if (targetStage === 'proposal') {
    const docRef = String(
      payload.proposalDocRef ?? payload.proposal_doc_ref ?? existing?.proposal_doc_ref ?? '',
    ).trim();
    const docName = String(
      payload.proposalDocName ?? payload.proposal_doc_name ?? existing?.proposal_doc_name ?? '',
    ).trim();
    let hasQuotation = false;
    if (oppId && !docRef && !docName) {
      const qRes = await runner.query(
        'SELECT id FROM quotations WHERE tenant_id = $1 AND opportunity_id = $2 LIMIT 1',
        [tenantId, oppId],
      );
      hasQuotation = Boolean(qRes.rows[0]);
    }
    if (!docRef && !docName && !hasQuotation) {
      throw badRequest(
        'Proposal document (file, reference, or linked quotation) is required before moving to Proposal / Quotation Submitted.',
      );
    }
  }

  if (targetStage === 'won') {
    const poRef = String(payload.poReference ?? payload.po_reference ?? existing?.po_reference ?? '').trim();
    const agrRef = String(
      payload.signedAgreementRef ?? payload.signed_agreement_ref ?? existing?.signed_agreement_ref ?? '',
    ).trim();
    const closureDoc = String(
      payload.closureDocName ?? payload.closure_doc_name ?? existing?.closure_doc_name ?? '',
    ).trim();
    let hasAcceptedQuote = false;
    if (oppId && !poRef && !agrRef && !closureDoc) {
      const qRes = await runner.query(
        `SELECT id FROM quotations WHERE tenant_id = $1 AND opportunity_id = $2 AND status = 'accepted' LIMIT 1`,
        [tenantId, oppId],
      );
      hasAcceptedQuote = Boolean(qRes.rows[0]);
    }
    if (!poRef && !agrRef && !closureDoc && !hasAcceptedQuote) {
      throw badRequest(
        'Purchase Order (PO) reference or signed agreement is required before closing an opportunity as Won.',
      );
    }
  }
}

async function convertSingleLeadTx(
  client: any,
  ctx: any,
  lead: any,
  opts: Record<string, any>,
) {
  if (lead.status === 'converted') throw conflict('This lead has already been converted');
  if (lead.status === 'disqualified') throw conflict('A disqualified lead cannot be converted');

  const stage = String(opts.stage || 'new_opportunity').trim().toLowerCase();
  if (!(stage in STAGE_PROBABILITY)) {
    throw badRequest('Invalid opportunity pipeline stage');
  }
  await assertOpportunityStageGate(client, ctx.tenantId, stage, null, null, opts);

  const existingProducts: string[] = Array.isArray(lead.product_interest) ? lead.product_interest : [];
  const products = normalizeProductList(opts.productInterest, existingProducts);

  let accId: string | null = opts.accountId ?? null;
  if (accId) {
    const existingAcc = await client.query(
      'SELECT id FROM accounts WHERE tenant_id = $1 AND id = $2',
      [ctx.tenantId, accId],
    );
    if (!existingAcc.rows[0]) {
      throw badRequest('Selected account not found in this workspace');
    }
  }

  // Contact
  const nameParts = String(lead.contact_name).trim().split(/\s+/);
  const contact = await client.query(
    `INSERT INTO contacts (tenant_id, account_id, first_name, last_name, designation, email, phone,
                           mobile, decision_maker, owner_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9) RETURNING id`,
    [
      ctx.tenantId, accId, nameParts[0] || lead.contact_name, nameParts.slice(1).join(' ') || null,
      lead.designation, lead.email, lead.phone, lead.phone, lead.owner_id,
    ],
  );

  const oppCode = await nextCode(ctx.tenantId, 'opportunity', client);
  const defaultOppName = products.length
    ? `${lead.company_name ?? lead.contact_name} - ${products[0]}`
    : lead.company_name
      ? `${lead.company_name} - ${lead.subject}`
      : lead.subject || lead.contact_name;
  const oppName = String(opts.opportunityName ?? '').trim() || defaultOppName;

  const hasLic =
    (opts.licenseValue !== undefined && opts.licenseValue !== null && opts.licenseValue !== '') ||
    (opts.license_value !== undefined && opts.license_value !== null && opts.license_value !== '');
  const hasImpl =
    (opts.implementationValue !== undefined && opts.implementationValue !== null && opts.implementationValue !== '') ||
    (opts.implementation_value !== undefined && opts.implementation_value !== null && opts.implementation_value !== '');
  const licenseValue = Number(opts.licenseValue ?? opts.license_value ?? 0) || 0;
  const implValue = Number(opts.implementationValue ?? opts.implementation_value ?? 0) || 0;
  const explicitAmt =
    opts.amount !== undefined && opts.amount !== null && !Number.isNaN(Number(opts.amount))
      ? Number(opts.amount)
      : null;
  const oppAmount =
    hasLic || hasImpl
      ? Math.round((licenseValue + implValue) * 100) / 100
      : explicitAmt !== null
        ? explicitAmt
        : Number(lead.estimated_value ?? 0);

  const rawProb =
    opts.probability !== undefined && opts.probability !== null && !Number.isNaN(Number(opts.probability))
      ? Math.max(0, Math.min(100, Math.round(Number(opts.probability))))
      : STAGE_PROBABILITY[stage];
  const expectedClose = opts.expectedCloseOn ? String(opts.expectedCloseOn).slice(0, 10) : (lead.next_follow_up ?? null);
  const nextFollowUp = opts.nextFollowUp ? String(opts.nextFollowUp).slice(0, 10) : (lead.next_follow_up ?? null);
  const closedOn = ['won', 'lost'].includes(stage) ? new Date().toISOString().slice(0, 10) : null;
  const oppStatus = stage === 'won' ? 'closed_won' : stage === 'lost' ? 'closed_lost' : 'open';
  const nextStep = String(opts.nextStep ?? '').trim() || STAGE_DEFAULT_NEXT_STEP[stage] || 'Verify company profile and schedule qualification call';
  const lostReason = stage === 'lost' ? String(opts.lostReason ?? '').trim() : null;

  // Carry forward partner implementation sharing (with optional conversion override)
  const effectivePartnerInput = opts.partnerId !== undefined ? opts.partnerId : opts.partner_id !== undefined ? opts.partner_id : lead.partner_id;
  const effectiveShareInput = opts.partnerSharePct !== undefined ? opts.partnerSharePct : opts.partner_share_pct !== undefined ? opts.partner_share_pct : lead.partner_share_pct;
  const resolvedPartner = await resolveTenantPartner(client, ctx.tenantId, effectivePartnerInput, effectiveShareInput);
  const partnerNotes =
    opts.partnerShareNotes !== undefined
      ? (opts.partnerShareNotes ? String(opts.partnerShareNotes).trim() : null)
      : opts.partner_share_notes !== undefined
        ? (opts.partner_share_notes ? String(opts.partner_share_notes).trim() : null)
        : (lead.partner_share_notes ?? null);

  const oppRes = await client.query(
    `INSERT INTO opportunities (
       tenant_id, code, name, account_id, contact_id, lead_id, owner_id,
       stage, opportunity_status, activity_status, probability, amount,
       license_value, implementation_value, erp_product, opportunity_type,
       industry, existing_erp, decision_maker, next_follow_up,
       expected_close_on, closed_on, lost_reason,
       proposal_doc_ref, proposal_doc_name, proposal_doc_url,
       closure_doc_type, po_reference, signed_agreement_ref, closure_doc_name, closure_doc_url,
       source, partner_id, partner_share_pct, partner_share_notes, product_interest, next_step
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37)
     RETURNING *`,
    [
      ctx.tenantId,
      oppCode,
      oppName,
      accId,
      contact.rows[0].id,
      lead.id,
      lead.owner_id,
      stage,
      oppStatus,
      String(opts.activityStatus ?? opts.activity_status ?? (['won', 'lost'].includes(stage) ? 'completed' : 'follow_up_pending')),
      rawProb,
      oppAmount,
      licenseValue,
      implValue,
      opts.erpProduct ?? opts.erp_product ?? products[0] ?? null,
      opts.opportunityType ?? opts.opportunity_type ?? 'new_implementation',
      opts.industry ?? lead.industry ?? null,
      opts.existingErp ?? opts.existing_erp ?? null,
      opts.decisionMaker ?? opts.decision_maker ?? lead.contact_name ?? null,
      nextFollowUp,
      expectedClose,
      closedOn,
      lostReason,
      opts.proposalDocRef ?? opts.proposal_doc_ref ?? null,
      opts.proposalDocName ?? opts.proposal_doc_name ?? null,
      opts.proposalDocUrl ?? opts.proposal_doc_url ?? null,
      opts.closureDocType ?? opts.closure_doc_type ?? null,
      opts.poReference ?? opts.po_reference ?? null,
      opts.signedAgreementRef ?? opts.signed_agreement_ref ?? null,
      opts.closureDocName ?? opts.closure_doc_name ?? null,
      opts.closureDocUrl ?? opts.closure_doc_url ?? null,
      lead.source,
      resolvedPartner.partnerId,
      resolvedPartner.partnerSharePct,
      partnerNotes,
      products,
      nextStep,
    ],
  );
  let oppRow = oppRes.rows[0];

  await client.query(
    `UPDATE leads SET status = 'converted',
            product_interest = $3,
            converted_account_id = $4,
            converted_contact_id = $5,
            converted_opportunity_id = $6,
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, lead.id, products, accId, contact.rows[0].id, oppRow.id],
  );

  let customerCreated = false;
  let createdAccount: any = null;
  if (stage === 'won') {
    const cust = await ensureCustomerAccountForDeal(client, ctx, {
      opportunityId: oppRow.id,
      trigger: 'deal_won',
    });
    accId = cust.accountId;
    customerCreated = cust.created;
    createdAccount = cust.account;
    oppRow = {
      ...oppRow,
      account_id: cust.accountId,
      account_name: cust.account?.legal_name ?? oppRow.account_name,
    };
  }

  await recordAudit(
    {
      tenantId: ctx.tenantId, userId: ctx.userId, userName: ctx.userName,
      entity: 'leads', entityId: lead.id, action: 'convert',
      summary: `Converted lead ${lead.code} to opportunity ${oppRow.code} at stage ${stage}`,
      changes: { accountId: accId, opportunityId: oppRow.id, stage },
    },
    client,
  );
  await notify(
    ctx.tenantId,
    lead.owner_id,
    'Lead converted',
    `${lead.subject} is now opportunity ${oppRow.code} (${stage}).${stage === 'won' ? '' : ' Customer account will be created on quotation submission or deal win.'}`,
    `/opportunities/${oppRow.id}`,
    'success',
    client,
  );

  return {
    accountId: accId,
    contactId: contact.rows[0].id,
    opportunity: oppRow,
    customerCreated,
    createdAccount,
  };
}

router.post(
  '/leads/bulk-convert',
  requirePermission('leads:write'),
  asyncHandler(async (req, res) => {
    const leadIds: string[] = Array.isArray(req.body?.leadIds)
      ? Array.from(new Set<string>(req.body.leadIds.map((id: unknown) => String(id).trim()).filter(Boolean)))
      : [];
    if (!leadIds.length) throw badRequest('Select at least one lead to convert');
    if (leadIds.length > 100) throw badRequest('Maximum 100 leads can be converted at once');

    const stage = String(req.body?.stage || 'new_opportunity').trim().toLowerCase();
    if (!(stage in STAGE_PROBABILITY)) {
      throw badRequest('Invalid opportunity pipeline stage');
    }

    const bodyOpts = req.body ?? {};
    if (stage === 'lost' && !String(bodyOpts.lostReason ?? '').trim()) {
      throw badRequest('A lost reason is mandatory when converting directly to Lost');
    }
    const converted: any[] = [];
    const errors: { id: string; message: string }[] = [];

    await withTransaction(async (client) => {
      await assertOpportunityStageGate(client, req.ctx.tenantId, stage, null, null, bodyOpts);
      for (const leadId of leadIds) {
        const leadRes = await client.query(
          'SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
          [req.ctx.tenantId, leadId],
        );
        const lead = leadRes.rows[0];
        if (!lead) {
          errors.push({ id: leadId, message: 'Lead not found' });
          continue;
        }
        if (lead.status === 'converted') {
          errors.push({ id: leadId, message: `${lead.code} is already converted` });
          continue;
        }
        if (lead.status === 'disqualified') {
          errors.push({ id: leadId, message: `${lead.code} is disqualified` });
          continue;
        }
        const conv = await convertSingleLeadTx(client, req.ctx, lead, {
          ...bodyOpts,
          stage,
        });
        converted.push({ leadId, ...conv });
      }
    });

    for (const item of converted) {
      emitIntelligenceEvent({
        tenantId: req.ctx.tenantId,
        event: 'lead_converted',
        entityType: 'opportunity',
        entityId: item.opportunity?.id,
        actorId: req.ctx.userId,
      });
    }

    res.status(201).json({
      data: {
        converted: converted.length,
        skipped: errors.length,
        stage,
        opportunities: converted.map((c) => c.opportunity),
        errors,
      },
    });
  }),
);

router.patch(
  '/leads/bulk-status',
  requirePermission('leads:write'),
  asyncHandler(async (req, res) => {
    const leadIds: string[] = Array.isArray(req.body?.leadIds)
      ? Array.from(new Set<string>(req.body.leadIds.map((id: unknown) => String(id).trim()).filter(Boolean)))
      : [];
    if (!leadIds.length) throw badRequest('Select at least one lead to update');
    if (leadIds.length > 200) throw badRequest('Maximum 200 leads can be updated at once');

    const status = String(req.body?.status ?? '').trim().toLowerCase();
    const allowed = new Set(['new', 'assigned', 'contacted', 'qualified', 'disqualified']);
    if (!allowed.has(status)) {
      throw badRequest('Invalid lead stage. Use Convert to Opportunity to move leads to Converted.');
    }
    const reason = req.body?.reason ? String(req.body.reason).trim() : '';
    if (status === 'disqualified' && reason.length < 3) {
      throw badRequest('A disqualification reason (minimum 3 characters) is mandatory');
    }

    const updatedIds: string[] = [];
    const errors: { id: string; message: string }[] = [];

    await withTransaction(async (client) => {
      for (const id of leadIds) {
        const leadRes = await client.query(
          'SELECT id, code, status FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
          [req.ctx.tenantId, id],
        );
        const lead = leadRes.rows[0];
        if (!lead) {
          errors.push({ id, message: 'Lead not found' });
          continue;
        }
        if (lead.status === 'converted') {
          errors.push({ id, message: `${lead.code} is already converted` });
          continue;
        }
        await client.query(
          `UPDATE leads
              SET status = $3,
                  disqualify_reason = CASE WHEN $3 = 'disqualified' THEN $4 ELSE disqualify_reason END,
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, id, status, reason || null],
        );
        updatedIds.push(id);
      }

      if (updatedIds.length > 0) {
        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity: 'leads',
            entityId: updatedIds[0],
            action: 'bulk_status_update',
            summary: `Bulk updated ${updatedIds.length} lead(s) to stage ${status}`,
            changes: { status, count: updatedIds.length },
          },
          client,
        );
      }
    });

    res.json({
      data: {
        updated: updatedIds.length,
        skipped: errors.length,
        status,
        ids: updatedIds,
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
      partner_share_pct: 'number', partner_share_notes: 'text',
    },
    searchColumns: ['code', 'subject', 'contact_name', 'company_name', 'email', 'phone'],
    filterColumns: ['status', 'source', 'owner_id', 'industry', 'territory', 'partner_id'],
    sortable: ['created_at', 'updated_at', 'estimated_value', 'score', 'next_follow_up', 'subject', 'partner_share_pct'],
    defaultSort: 'created_at desc',
    select: `t.*, u.full_name AS owner_name, p.name AS partner_name`,
    joins: 'LEFT JOIN users u ON u.id = t.owner_id LEFT JOIN partners p ON p.id = t.partner_id',
    beforeCreate: async (data, ctx, client) => {
      if (!data.status) data.status = data.owner_id ? 'assigned' : 'new';
      if (!data.score) data.score = scoreLead(data);
      if (data.partner_id) {
        const resolved = await resolveTenantPartner(client, ctx.tenantId, data.partner_id, data.partner_share_pct);
        data.partner_id = resolved.partnerId;
        data.partner_share_pct = resolved.partnerSharePct;
      } else {
        data.partner_share_pct = data.partner_share_pct !== undefined ? validatePct(data.partner_share_pct, 'Partner share %') : 0;
      }
      return data;
    },
    beforeUpdate: async (data, existing, ctx, client) => {
      if (data.partner_id !== undefined) {
        if (data.partner_id) {
          const shareInput = data.partner_share_pct !== undefined ? data.partner_share_pct : existing.partner_share_pct || undefined;
          const resolved = await resolveTenantPartner(client, ctx.tenantId, data.partner_id, shareInput);
          data.partner_id = resolved.partnerId;
          data.partner_share_pct = resolved.partnerSharePct;
        } else {
          data.partner_id = null;
          data.partner_share_pct = 0;
        }
      } else if (data.partner_share_pct !== undefined) {
        data.partner_share_pct = validatePct(data.partner_share_pct, 'Partner share %');
      }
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

router.post(
  '/leads/:id/share-partner',
  requirePermission('leads:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const updated = await withTransaction(async (client) => {
      const leadRes = await client.query<any>(
        'SELECT * FROM leads WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const lead = leadRes.rows[0];
      if (!lead) throw notFound('Lead not found');

      const resolved = await resolveTenantPartner(
        client,
        req.ctx.tenantId,
        b.partner_id ?? b.partnerId ?? null,
        b.partner_share_pct ?? b.partnerSharePct,
      );
      const notes =
        b.partner_share_notes !== undefined || b.partnerShareNotes !== undefined
          ? String(b.partner_share_notes ?? b.partnerShareNotes ?? '').trim() || null
          : lead.partner_share_notes;

      const row = await client.query(
        `UPDATE leads
            SET partner_id = $3,
                partner_share_pct = $4,
                partner_share_notes = $5,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING *`,
        [req.ctx.tenantId, lead.id, resolved.partnerId, resolved.partnerSharePct, notes],
      );

      // If already converted, also sync partner share to the linked opportunity when requested
      if (lead.converted_opportunity_id && b.sync_opportunity !== false) {
        await client.query(
          `UPDATE opportunities
              SET partner_id = $3,
                  partner_share_pct = $4,
                  partner_share_notes = COALESCE($5, partner_share_notes),
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, lead.converted_opportunity_id, resolved.partnerId, resolved.partnerSharePct, notes],
        );
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'leads',
          entityId: lead.id,
          action: resolved.partnerId ? 'share_partner' : 'unshare_partner',
          summary: resolved.partnerId
            ? `Shared lead ${lead.code} with partner ${resolved.partnerName} (${resolved.partnerSharePct}% implementation share)`
            : `Removed partner share from lead ${lead.code}`,
          changes: {
            partner_id: resolved.partnerId,
            partner_name: resolved.partnerName,
            partner_share_pct: resolved.partnerSharePct,
          },
        },
        client,
      );

      return { ...row.rows[0], partner_name: resolved.partnerName };
    });
    res.json({ data: updated });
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
 * Lead conversion. Accepts optional target opportunity stage (default: qualification),
 * custom opportunity name/amount/close date/next step, and optional product interest additions.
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

      return convertSingleLeadTx(client, req.ctx, lead, req.body ?? {});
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
      `SELECT o.*, a.legal_name AS account_name, COALESCE(a.legal_name, l.company_name) AS prospect_name,
              u.full_name AS owner_name, p.name AS partner_name,
              COALESCE(
                NULLIF(TRIM(o.remarks), ''),
                (SELECT NULLIF(TRIM(COALESCE(act.notes, '')), '')
                   FROM activities act
                  WHERE act.tenant_id = o.tenant_id AND act.opportunity_id = o.id
                    AND NULLIF(TRIM(COALESCE(act.notes, '')), '') IS NOT NULL
                  ORDER BY act.created_at DESC
                  LIMIT 1)
              ) AS latest_remark,
              COALESCE(
                o.remarks_updated_at,
                (SELECT act.created_at
                   FROM activities act
                  WHERE act.tenant_id = o.tenant_id AND act.opportunity_id = o.id
                    AND NULLIF(TRIM(COALESCE(act.notes, '')), '') IS NOT NULL
                  ORDER BY act.created_at DESC
                  LIMIT 1)
              ) AS latest_remark_at
         FROM opportunities o
         LEFT JOIN accounts a ON a.id = o.account_id
         LEFT JOIN leads l ON l.id = o.lead_id
         LEFT JOIN users u ON u.id = o.owner_id
         LEFT JOIN partners p ON p.id = o.partner_id
        WHERE o.tenant_id = $1 AND o.stage NOT IN ('won','lost')
        ORDER BY o.amount DESC`,
      [req.ctx.tenantId],
    );
    res.json({
      data: {
        stages: OPEN_OPPORTUNITY_STAGES.map((stage) => ({
          stage,
          items: rows.filter((r: any) => r.stage === stage),
          value: rows.filter((r: any) => r.stage === stage).reduce((s: number, r: any) => s + Number(r.amount), 0),
        })),
      },
    });
  }),
);

router.patch(
  '/opportunities/bulk-stage',
  requirePermission('opportunities:write'),
  asyncHandler(async (req, res) => {
    const opportunityIds: string[] = Array.isArray(req.body?.opportunityIds)
      ? Array.from(new Set<string>(req.body.opportunityIds.map((id: unknown) => String(id).trim()).filter(Boolean)))
      : [];
    if (!opportunityIds.length) throw badRequest('Select at least one opportunity to update');
    if (opportunityIds.length > 200) throw badRequest('Maximum 200 opportunities can be updated at once');

    const stage = String(req.body?.stage ?? '').trim().toLowerCase();
    if (!stage || !(stage in STAGE_PROBABILITY)) throw badRequest('Unknown pipeline stage');
    const body = req.body ?? {};
    const lostReason = body.lostReason ? String(body.lostReason).trim() : '';
    if (stage === 'lost' && !lostReason) {
      throw badRequest('A lost reason is mandatory');
    }

    const updatedRows: any[] = [];
    const errors: { id: string; message: string }[] = [];
    let customersCreated = 0;

    await withTransaction(async (client) => {
      for (const id of opportunityIds) {
        const oppRes = await client.query<any>(
          'SELECT * FROM opportunities WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
          [req.ctx.tenantId, id],
        );
        const opp = oppRes.rows[0];
        if (!opp) {
          errors.push({ id, message: 'Opportunity not found' });
          continue;
        }
        if (opp.stage === 'won' || opp.stage === 'lost') {
          errors.push({ id, message: `${opp.code} is already closed (${opp.stage}) and locked` });
          continue;
        }
        if (opp.stage === stage) {
          updatedRows.push(opp);
          continue;
        }

        await assertOpportunityStageGate(client, req.ctx.tenantId, stage, id, opp, body);

        const nextOppStatus = stage === 'won' ? 'closed_won' : stage === 'lost' ? 'closed_lost' : 'open';
        const nextActStatus = ['won', 'lost'].includes(stage) ? 'completed' : opp.activity_status;

        const res2 = await client.query(
          `UPDATE opportunities
              SET stage = $3,
                  probability = $4,
                  opportunity_status = $5,
                  activity_status = $6,
                  lost_reason = COALESCE($7, lost_reason),
                  proposal_doc_ref = COALESCE($8, proposal_doc_ref),
                  proposal_doc_name = COALESCE($9, proposal_doc_name),
                  proposal_doc_url = COALESCE($10, proposal_doc_url),
                  closure_doc_type = COALESCE($11, closure_doc_type),
                  po_reference = COALESCE($12, po_reference),
                  signed_agreement_ref = COALESCE($13, signed_agreement_ref),
                  closure_doc_name = COALESCE($14, closure_doc_name),
                  closure_doc_url = COALESCE($15, closure_doc_url),
                  closed_on = CASE WHEN $3 IN ('won','lost') THEN CURRENT_DATE ELSE NULL END,
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2 RETURNING *`,
          [
            req.ctx.tenantId,
            id,
            stage,
            STAGE_PROBABILITY[stage],
            nextOppStatus,
            nextActStatus,
            lostReason || null,
            body.proposalDocRef ?? null,
            body.proposalDocName ?? null,
            body.proposalDocUrl ?? null,
            body.closureDocType ?? null,
            body.poReference ?? null,
            body.signedAgreementRef ?? null,
            body.closureDocName ?? null,
            body.closureDocUrl ?? null,
          ],
        );
        let row = res2.rows[0];

        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity: 'opportunities',
            entityId: id,
            action: stage === 'won' ? 'win' : stage === 'lost' ? 'lose' : 'stage_change',
            summary: `${opp.code} bulk moved ${opp.stage} -> ${stage}`,
            changes: { from: opp.stage, to: stage, bulk: true },
          },
          client,
        );

        if (stage === 'won') {
          const cust = await ensureCustomerAccountForDeal(client, req.ctx, {
            opportunityId: opp.id,
            trigger: 'deal_won',
          });
          if (cust.created) customersCreated += 1;
          row = {
            ...row,
            account_id: cust.accountId,
            account_name: cust.account?.legal_name ?? row.account_name,
          };
          await notify(
            req.ctx.tenantId,
            opp.owner_id,
            'Deal won',
            `${opp.name} closed at ${Number(opp.amount).toLocaleString('en-IN')}`,
            `/opportunities/${opp.id}`,
            'success',
            client,
          );
        }

        updatedRows.push(row);
      }
    });

    for (const row of updatedRows) {
      emitIntelligenceEvent({
        tenantId: req.ctx.tenantId,
        event: `opportunity_stage_${stage}`,
        entityType: 'opportunity',
        entityId: row.id,
        actorId: req.ctx.userId,
      });
    }

    res.json({
      data: {
        updated: updatedRows.length,
        skipped: errors.length,
        stage,
        customersCreated,
        opportunities: updatedRows,
        errors,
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
      opportunity_status: 'text', activity_status: 'text',
      probability: 'number', amount: 'money', license_value: 'money', implementation_value: 'money',
      erp_product: 'text', opportunity_type: 'text', industry: 'text', existing_erp: 'text',
      decision_maker: 'text', next_follow_up: 'date',
      expected_close_on: 'date', closed_on: 'date', lost_reason: 'text', hold_reason: 'text',
      proposal_doc_ref: 'text', proposal_doc_name: 'text', proposal_doc_url: 'text',
      closure_doc_type: 'text', po_reference: 'text', signed_agreement_ref: 'text',
      closure_doc_name: 'text', closure_doc_url: 'text',
      source: 'text', partner_id: 'uuid', partner_share_pct: 'number', partner_share_notes: 'text',
      product_interest: 'array', competitors: 'text',
      next_step: 'text', remarks: 'text', currency: 'text',
    },
    searchColumns: ['code', 'name', 'competitors', 'erp_product', 'industry', 'decision_maker', 'remarks'],
    filterColumns: ['stage', 'opportunity_status', 'activity_status', 'erp_product', 'opportunity_type', 'industry', 'owner_id', 'account_id', 'source', 'partner_id'],
    sortable: ['created_at', 'amount', 'expected_close_on', 'next_follow_up', 'closed_on', 'stage', 'opportunity_status'],
    defaultSort: 'created_at desc',
    select: `t.*, a.legal_name AS account_name, COALESCE(a.legal_name, l.company_name) AS prospect_name, u.full_name AS owner_name,
             p.name AS partner_name,
             (SELECT c.first_name || ' ' || COALESCE(c.last_name,'') FROM contacts c WHERE c.id = t.contact_id) AS contact_name,
             COALESCE(
               NULLIF(TRIM(t.remarks), ''),
               (SELECT NULLIF(TRIM(COALESCE(act.notes, '')), '')
                  FROM activities act
                 WHERE act.tenant_id = t.tenant_id AND act.opportunity_id = t.id
                   AND NULLIF(TRIM(COALESCE(act.notes, '')), '') IS NOT NULL
                 ORDER BY act.created_at DESC
                 LIMIT 1)
             ) AS latest_remark,
             COALESCE(
               t.remarks_updated_at,
               (SELECT act.created_at
                  FROM activities act
                 WHERE act.tenant_id = t.tenant_id AND act.opportunity_id = t.id
                   AND NULLIF(TRIM(COALESCE(act.notes, '')), '') IS NOT NULL
                 ORDER BY act.created_at DESC
                 LIMIT 1)
             ) AS latest_remark_at`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN leads l ON l.id = t.lead_id LEFT JOIN users u ON u.id = t.owner_id LEFT JOIN partners p ON p.id = t.partner_id',
    beforeCreate: async (data, ctx, client) => {
      const stage = String(data.stage || 'new_opportunity');
      if (!(stage in STAGE_PROBABILITY)) {
        throw badRequest('Unknown stage');
      }
      data.stage = stage;
      if (data.probability === undefined) {
        data.probability = STAGE_PROBABILITY[stage];
      }
      if (!data.opportunity_status) {
        data.opportunity_status = stage === 'won' ? 'closed_won' : stage === 'lost' ? 'closed_lost' : 'open';
      }
      if (!data.activity_status) {
        data.activity_status = 'follow_up_pending';
      }
      const lic = Number(data.license_value ?? 0) || 0;
      const impl = Number(data.implementation_value ?? 0) || 0;
      if (data.license_value !== undefined || data.implementation_value !== undefined) {
        data.amount = Math.round((lic + impl) * 100) / 100;
      }
      if (data.partner_id) {
        const resolved = await resolveTenantPartner(client, ctx.tenantId, data.partner_id, data.partner_share_pct);
        data.partner_id = resolved.partnerId;
        data.partner_share_pct = resolved.partnerSharePct;
      } else {
        data.partner_share_pct = data.partner_share_pct !== undefined ? validatePct(data.partner_share_pct, 'Partner share %') : 0;
      }
      return data;
    },
    beforeUpdate: async (data, existing, ctx, client) => {
      if (existing.stage === 'won' || existing.stage === 'lost') {
        const lockedFields = ['stage', 'opportunity_status', 'amount', 'license_value', 'implementation_value', 'probability', 'expected_close_on', 'closed_on', 'account_id'];
        const attemptingLocked = Object.keys(data).some((k) => lockedFields.includes(k));
        if (attemptingLocked) {
          throw conflict(`Closed (${existing.stage}) opportunities are locked. Use the Reopen Deal workflow first.`);
        }
      }
      if (data.partner_id !== undefined) {
        if (data.partner_id) {
          const shareInput = data.partner_share_pct !== undefined ? data.partner_share_pct : existing.partner_share_pct || undefined;
          const resolved = await resolveTenantPartner(client, ctx.tenantId, data.partner_id, shareInput);
          data.partner_id = resolved.partnerId;
          data.partner_share_pct = resolved.partnerSharePct;
        } else {
          data.partner_id = null;
          data.partner_share_pct = 0;
        }
      } else if (data.partner_share_pct !== undefined) {
        data.partner_share_pct = validatePct(data.partner_share_pct, 'Partner share %');
      }
      if (data.stage !== undefined) {
        const nextStage = String(data.stage);
        if (!(nextStage in STAGE_PROBABILITY)) {
          throw badRequest('Unknown stage');
        }
        if (nextStage !== existing.stage) {
          await assertOpportunityStageGate(
            { query: async (sql, params) => ({ rows: await query(sql, params) }) },
            ctx.tenantId,
            nextStage,
            existing.id,
            existing,
            data,
          );
        }
        if (data.probability === undefined) {
          data.probability = STAGE_PROBABILITY[nextStage];
        }
        if (['won', 'lost'].includes(nextStage)) {
          if (!data.closed_on) data.closed_on = new Date().toISOString().slice(0, 10);
          data.opportunity_status = nextStage === 'won' ? 'closed_won' : 'closed_lost';
        } else if (data.opportunity_status === undefined) {
          data.opportunity_status = existing.opportunity_status === 'on_hold' ? 'on_hold' : 'open';
        }
      }
      if (data.opportunity_status !== undefined) {
        const st = String(data.opportunity_status);
        if (!['open', 'on_hold', 'closed_won', 'closed_lost'].includes(st)) {
          throw badRequest('Invalid opportunity status');
        }
      }
      const nextLic = data.license_value !== undefined ? Number(data.license_value || 0) : Number(existing.license_value || 0);
      const nextImpl = data.implementation_value !== undefined ? Number(data.implementation_value || 0) : Number(existing.implementation_value || 0);
      const licChanged = data.license_value !== undefined && nextLic !== Number(existing.license_value || 0);
      const implChanged = data.implementation_value !== undefined && nextImpl !== Number(existing.implementation_value || 0);
      if (licChanged || implChanged || nextLic + nextImpl > 0) {
        data.amount = Math.round((nextLic + nextImpl) * 100) / 100;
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

router.patch(
  '/opportunities/:id/stage',
  requirePermission('opportunities:write'),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const {
      stage, lostReason, amount, expectedCloseOn,
      proposalDocRef, proposalDocName, proposalDocUrl,
      closureDocType, poReference, signedAgreementRef, closureDocName, closureDocUrl,
      nextStep, activityStatus,
    } = body;
    if (!stage || !(stage in STAGE_PROBABILITY)) throw badRequest('Unknown stage');
    const opp = await one<any>('SELECT * FROM opportunities WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!opp) throw notFound();
    if (opp.stage === 'won' || opp.stage === 'lost') {
      throw conflict(`Closed (${opp.stage}) opportunities are locked. Use Reopen Deal to return this deal to the pipeline.`);
    }

    const updated = await withTransaction(async (client) => {
      await assertOpportunityStageGate(client, req.ctx.tenantId, stage, opp.id, opp, body);

      const nextOppStatus = stage === 'won' ? 'closed_won' : stage === 'lost' ? 'closed_lost' : 'open';
      const nextActStatus = activityStatus ?? (['won', 'lost'].includes(stage) ? 'completed' : opp.activity_status);
      const res2 = await client.query(
        `UPDATE opportunities SET stage = $3, probability = $4,
                opportunity_status = $5,
                activity_status = COALESCE($6, activity_status),
                lost_reason = COALESCE($7, lost_reason),
                amount = COALESCE($8, amount),
                expected_close_on = COALESCE($9, expected_close_on),
                next_step = COALESCE($10, next_step),
                proposal_doc_ref = COALESCE($11, proposal_doc_ref),
                proposal_doc_name = COALESCE($12, proposal_doc_name),
                proposal_doc_url = COALESCE($13, proposal_doc_url),
                closure_doc_type = COALESCE($14, closure_doc_type),
                po_reference = COALESCE($15, po_reference),
                signed_agreement_ref = COALESCE($16, signed_agreement_ref),
                closure_doc_name = COALESCE($17, closure_doc_name),
                closure_doc_url = COALESCE($18, closure_doc_url),
                closed_on = CASE WHEN $3 IN ('won','lost') THEN CURRENT_DATE ELSE NULL END,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [
          req.ctx.tenantId, req.params.id, stage, STAGE_PROBABILITY[stage],
          nextOppStatus, nextActStatus ?? null, lostReason ?? null, amount ?? null, expectedCloseOn ?? null,
          nextStep ?? null, proposalDocRef ?? null, proposalDocName ?? null, proposalDocUrl ?? null,
          closureDocType ?? null, poReference ?? null, signedAgreementRef ?? null,
          closureDocName ?? null, closureDocUrl ?? null,
        ],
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
          changes: {
            from: opp.stage,
            to: stage,
            proposalDocRef: proposalDocRef ?? opp.proposal_doc_ref ?? null,
            poReference: poReference ?? opp.po_reference ?? null,
            signedAgreementRef: signedAgreementRef ?? opp.signed_agreement_ref ?? null,
          },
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

router.patch(
  '/opportunities/:id/status',
  requirePermission('opportunities:write'),
  asyncHandler(async (req, res) => {
    const opp = await one<any>('SELECT * FROM opportunities WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!opp) throw notFound();
    if (opp.stage === 'won' || opp.stage === 'lost') {
      throw conflict(`Closed (${opp.stage}) opportunities are locked. Use Reopen Deal first.`);
    }

    const oppStatus = req.body?.opportunityStatus ?? req.body?.opportunity_status;
    const activityStatus = req.body?.activityStatus ?? req.body?.activity_status;
    const holdReason = req.body?.holdReason ?? req.body?.hold_reason;
    const nextFollowUp = req.body?.nextFollowUp ?? req.body?.next_follow_up;

    if (oppStatus !== undefined && !['open', 'on_hold'].includes(String(oppStatus))) {
      throw badRequest('Active opportunities can only be set to open or on_hold via status toggle.');
    }

    const res2 = await query(
      `UPDATE opportunities
          SET opportunity_status = COALESCE($3, opportunity_status),
              activity_status = COALESCE($4, activity_status),
              hold_reason = CASE
                WHEN $3 = 'on_hold' THEN COALESCE($5, hold_reason)
                WHEN $3 = 'open' THEN NULL
                ELSE hold_reason
              END,
              next_follow_up = COALESCE($6, next_follow_up),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING *`,
      [
        req.ctx.tenantId,
        req.params.id,
        oppStatus ?? null,
        activityStatus ?? null,
        holdReason ?? null,
        nextFollowUp ?? null,
      ],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'opportunities',
      entityId: req.params.id,
      action: 'status_change',
      summary: `${opp.code} updated status=${oppStatus ?? opp.opportunity_status}, activity=${activityStatus ?? opp.activity_status}`,
      changes: { opportunityStatus: oppStatus, activityStatus, holdReason },
    });
    res.json({ data: res2[0] });
  }),
);

router.patch(
  '/opportunities/:id/remark',
  requirePermission('opportunities:write'),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const remark = String(body.remark ?? body.remarks ?? '').trim();
    if (!remark) {
      throw badRequest('Remark text is required');
    }
    if (remark.length > 4000) {
      throw badRequest('Remark must be 4000 characters or less');
    }

    const rawType = String(body.type ?? 'note').trim().toLowerCase();
    const allowedTypes = new Set(['note', 'call', 'meeting', 'email', 'whatsapp', 'demo', 'follow_up']);
    const actType = allowedTypes.has(rawType) ? rawType : 'note';
    const channelMap: Record<string, string> = {
      note: 'note',
      call: 'phone',
      meeting: 'meeting',
      email: 'email',
      whatsapp: 'whatsapp',
      demo: 'teams',
      follow_up: 'phone',
    };
    const channel = channelMap[actType] ?? 'note';

    const activityStatus = body.activityStatus ?? body.activity_status;
    const rawFollowUp = body.nextFollowUp ?? body.next_follow_up;
    const nextFollowUp =
      rawFollowUp === undefined
        ? undefined
        : rawFollowUp === null || String(rawFollowUp).trim() === ''
          ? null
          : String(rawFollowUp).trim().slice(0, 10);
    if (nextFollowUp && !/^\d{4}-\d{2}-\d{2}$/.test(nextFollowUp)) {
      throw badRequest('Next follow-up date must be in YYYY-MM-DD format');
    }
    const nextStep =
      body.nextStep !== undefined || body.next_step !== undefined
        ? String(body.nextStep ?? body.next_step ?? '').trim() || null
        : undefined;

    const result = await withTransaction(async (client) => {
      const oppRes = await client.query<any>(
        'SELECT * FROM opportunities WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const opp = oppRes.rows[0];
      if (!opp) throw notFound('Opportunity not found');

      const isClosed = opp.stage === 'won' || opp.stage === 'lost';
      const nextActStatus = !isClosed && activityStatus ? String(activityStatus) : null;
      const shouldUpdateFollowUp = !isClosed && nextFollowUp !== undefined;
      const shouldUpdateNextStep = !isClosed && nextStep !== undefined;

      const updatedRes = await client.query<any>(
        `UPDATE opportunities
            SET remarks = $3,
                remarks_updated_at = now(),
                activity_status = COALESCE($4, activity_status),
                next_follow_up = CASE WHEN $5::boolean THEN $6::date ELSE next_follow_up END,
                next_step = CASE WHEN $7::boolean THEN $8 ELSE next_step END,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING *`,
        [
          req.ctx.tenantId,
          opp.id,
          remark,
          nextActStatus,
          shouldUpdateFollowUp,
          nextFollowUp ?? null,
          shouldUpdateNextStep,
          nextStep ?? null,
        ],
      );
      const updatedOpp = updatedRes.rows[0];

      // Log into timeline activities so Timeline, AI Intelligence, and AI Follow-up Email stay in sync
      const actCode = await nextCode(req.ctx.tenantId, 'activity', client);
      const subjectLabelMap: Record<string, string> = {
        note: 'Remark updated',
        call: 'Call remark',
        meeting: 'Meeting remark',
        email: 'Email remark',
        whatsapp: 'WhatsApp remark',
        demo: 'Demo remark',
        follow_up: 'Follow-up remark',
      };
      const subjectBase = subjectLabelMap[actType] ?? 'Remark updated';
      const shortSnippet = remark.length > 90 ? `${remark.slice(0, 87)}…` : remark;
      const actSubject = `${subjectBase}: ${shortSnippet}`;

      const actRes = await client.query<any>(
        `INSERT INTO activities
           (tenant_id, code, type, channel, direction, subject, notes, due_at, completed_at,
            duration_mins, priority, status, next_action, next_follow_up_at,
            visibility, owner_id, created_by, account_id, contact_id, opportunity_id)
         VALUES ($1,$2,$3,$4,'outgoing',$5,$6,now(),now(),0,'medium','done',$7,$8,'tenant',$9,$10,$11,$12,$13)
         RETURNING *`,
        [
          req.ctx.tenantId,
          actCode,
          actType,
          channel,
          actSubject.slice(0, 240),
          remark,
          shouldUpdateNextStep ? nextStep : null,
          shouldUpdateFollowUp && nextFollowUp ? new Date(`${nextFollowUp}T09:00:00Z`).toISOString() : null,
          req.ctx.userId,
          req.ctx.userId,
          opp.account_id ?? null,
          opp.contact_id ?? null,
          opp.id,
        ],
      );
      const activity = actRes.rows[0];

      await client.query(
        `INSERT INTO activity_links (tenant_id, activity_id, entity_type, entity_id)
         VALUES ($1,$2,'opportunity',$3) ON CONFLICT DO NOTHING`,
        [req.ctx.tenantId, activity.id, opp.id],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'opportunities',
          entityId: opp.id,
          action: 'remark_update',
          summary: `${opp.code} remark updated: ${shortSnippet}`,
          changes: {
            type: actType,
            remark: shortSnippet,
            activityStatus: nextActStatus ?? undefined,
            nextFollowUp: shouldUpdateFollowUp ? nextFollowUp : undefined,
          },
        },
        client,
      );

      return {
        ...updatedOpp,
        latest_remark: updatedOpp.remarks,
        latest_remark_at: updatedOpp.remarks_updated_at,
        activity,
      };
    });

    emitIntelligenceEvent({
      tenantId: req.ctx.tenantId,
      event: 'opportunity_remark_updated',
      entityType: 'opportunity',
      entityId: result.id,
      actorId: req.ctx.userId,
    });

    res.json({ data: result });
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
    if (!(OPEN_OPPORTUNITY_STAGES as readonly string[]).includes(targetStage)) {
      throw badRequest('Reopen stage must be an active open pipeline stage');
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
                opportunity_status = 'open',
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

      const resolvedPartner = await resolveTenantPartner(
        client,
        req.ctx.tenantId,
        req.body?.partner_id !== undefined ? req.body.partner_id : opp.partner_id,
        req.body?.partner_share_pct !== undefined ? req.body.partner_share_pct : opp.partner_share_pct,
      );
      const partnerNotes =
        req.body?.partner_share_notes !== undefined
          ? (String(req.body.partner_share_notes).trim() || null)
          : (opp.partner_share_notes ?? null);
      const defaultBillingPlan = resolvedPartner.partnerId ? 'milestone' : '100_advance';

      const soRes = await client.query(
        `INSERT INTO sales_orders (tenant_id, code, account_id, opportunity_id, quotation_id, owner_id,
              status, order_date, expected_delivery, amount, billing_plan,
              partner_id, partner_share_pct, partner_share_notes, notes)
         VALUES ($1,$2,$3,$4,$5,$6,'confirmed',CURRENT_DATE,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [
          req.ctx.tenantId,
          code,
          accountId,
          opp.id,
          quote?.id ?? null,
          opp.owner_id ?? req.ctx.userId,
          req.body?.expected_delivery ?? null,
          orderAmount,
          req.body?.billing_plan ?? defaultBillingPlan,
          resolvedPartner.partnerId,
          resolvedPartner.partnerSharePct,
          partnerNotes,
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
