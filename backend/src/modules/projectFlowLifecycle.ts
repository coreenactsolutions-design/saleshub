import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, notFound } from '../core/http';
import { one, query } from '../db';
import { recordAudit } from '../core/audit';
import { PROJECT_FLOW_OPPORTUNITY_STAGES } from '../db/projectFlowSchema';

const router = Router();

const STAGE_PROB: Record<string, number> = Object.fromEntries(
  PROJECT_FLOW_OPPORTUNITY_STAGES.map((s) => [s.code, s.probability]),
);

async function nextCode(tenantId: string, table: string, col: string, prefix: string, pad = 6): Promise<string> {
  const row = await one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM ${table} WHERE tenant_id = $1`, [tenantId]);
  let seq = (row?.c ?? 0) + 1;
  for (let i = 0; i < 20; i++) {
    const candidate = `${prefix}${String(seq).padStart(pad, '0')}`;
    const exists = await one(`SELECT 1 FROM ${table} WHERE tenant_id = $1 AND ${col} = $2`, [tenantId, candidate]);
    if (!exists) return candidate;
    seq += 1;
  }
  return `${prefix}${Date.now().toString().slice(-6)}`;
}

/* =====================================================================
 * STAGE 1 & 2: LEAD GENERATION & QUALIFICATION
 * ===================================================================== */
router.get('/leads', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM edg_leads WHERE tenant_id = $1 ORDER BY created_at DESC', [req.ctx.tenantId]);
  res.json({ data: rows });
}));

router.post('/leads', asyncHandler(async (req, res) => {
  const body = z.object({
    lead_name: z.string().trim().min(2).max(160),
    company_name: z.string().trim().min(2).max(160),
    contact_person: z.string().trim().min(2).max(120),
    designation: z.string().trim().max(100).optional().nullable(),
    mobile: z.string().trim().min(6).max(24),
    email: z.string().trim().email().optional().or(z.literal('')).nullable(),
    industry: z.string().trim().min(2).max(80),
    lead_source: z.string().trim().min(2).max(80),
    zone_code: z.string().trim().default('NORTH'),
    territory: z.string().trim().max(100).optional().nullable(),
    product_interest: z.array(z.string()).default([]),
    estimated_value: z.number().min(0).default(0),
    expected_req_date: z.string().optional().nullable(),
    next_follow_up_date: z.string().optional().nullable(),
    priority: z.enum(['hot', 'warm', 'cold']).default('warm'),
    remarks: z.string().max(2000).optional().nullable(),
    supporting_doc_name: z.string().max(200).optional().nullable(),
  }).parse(req.body);

  const code = await nextCode(req.ctx.tenantId, 'edg_leads', 'lead_code', 'LD-');
  const row = await one(
    `INSERT INTO edg_leads (
       tenant_id, lead_code, lead_name, company_name, contact_person, designation, mobile, email,
       industry, lead_source, zone_code, territory, owner_user_id, owner_name, product_interest,
       estimated_value, expected_req_date, next_follow_up_date, priority, status, remarks, supporting_doc_name
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'new',$20,$21) RETURNING *`,
    [
      req.ctx.tenantId, code, body.lead_name, body.company_name, body.contact_person,
      body.designation ?? null, body.mobile, body.email || null, body.industry, body.lead_source,
      body.zone_code.toUpperCase(), body.territory ?? null, req.ctx.userId, req.ctx.userName,
      body.product_interest, body.estimated_value, body.expected_req_date || null,
      body.next_follow_up_date || null, body.priority, body.remarks ?? null, body.supporting_doc_name ?? null,
    ],
  );
  await recordAudit({ tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'edg_lead', entityId: row?.id, action: 'lead.create', summary: `Created lead ${code}` });
  res.status(201).json({ data: row });
}));

router.post('/leads/:id/qualify', asyncHandler(async (req, res) => {
  const body = z.object({
    business_requirement: z.string().trim().min(2),
    product_requirement: z.string().trim().min(2),
    project_availability: z.string().trim().min(1),
    customer_type: z.string().trim().min(2),
    budget_availability: z.string().optional().nullable(),
    qualified_order_value: z.number().min(0),
    purchase_authority: z.string().optional().nullable(),
    expected_purchase_timeline: z.string().trim().min(2),
    decision_making_process: z.string().optional().nullable(),
    competitor_involvement: z.string().optional().nullable(),
    technical_requirement: z.string().trim().min(2),
    qualification_remarks: z.string().trim().min(2),
    qualification_status: z.enum(['Qualified', 'Unqualified', 'Hot lead', 'Warm lead', 'Cold lead', 'Nurturing', 'Budget pending', 'Requirement pending', 'Future opportunity']),
    disqualify_reason: z.string().optional().nullable(),
  }).parse(req.body);

  const nextStatus = body.qualification_status === 'Unqualified'
    ? 'disqualified'
    : body.qualification_status === 'Nurturing' || body.qualification_status === 'Future opportunity'
      ? 'nurturing'
      : 'qualified';

  const row = await one(
    `UPDATE edg_leads SET
       business_requirement=$1, product_requirement=$2, project_availability=$3, customer_type=$4,
       budget_availability=$5, qualified_order_value=$6, purchase_authority=$7, expected_purchase_timeline=$8,
       decision_making_process=$9, competitor_involvement=$10, technical_requirement=$11,
       qualification_remarks=$12, qualification_status=$13, disqualify_reason=$14, status=$15, updated_at=now()
     WHERE id=$16 AND tenant_id=$17 RETURNING *`,
    [
      body.business_requirement, body.product_requirement, body.project_availability, body.customer_type,
      body.budget_availability ?? null, body.qualified_order_value, body.purchase_authority ?? null,
      body.expected_purchase_timeline, body.decision_making_process ?? null, body.competitor_involvement ?? null,
      body.technical_requirement, body.qualification_remarks, body.qualification_status,
      body.disqualify_reason ?? null, nextStatus, req.params.id, req.ctx.tenantId,
    ],
  );
  if (!row) throw notFound('Lead not found');
  res.json({ data: row });
}));

router.post('/leads/:id/convert', asyncHandler(async (req, res) => {
  const lead = await one<any>('SELECT * FROM edg_leads WHERE id=$1 AND tenant_id=$2', [req.params.id, req.ctx.tenantId]);
  if (!lead) throw notFound('Lead not found');
  if (lead.converted_enquiry_id) {
    return res.json({ data: { lead, message: 'Lead already converted to enquiry.' } });
  }
  const enqNo = await nextCode(req.ctx.tenantId, 'edg_enquiries', 'enquiry_no', 'ENQ-');
  const enq = await one<any>(
    `INSERT INTO edg_enquiries (
       tenant_id, enquiry_no, enquiry_date, source, sales_owner_id, sales_owner_name,
       zone_code, enquiring_company, contact_person, contact_email, contact_mobile,
       project_name, end_customer_name, disclosure_status, project_location,
       product_category, estimated_value, expected_closure, next_follow_up,
       requirement_summary, pipeline_stage, probability, remarks
     ) VALUES ($1,$2,CURRENT_DATE,$3,$4,$5,$6,$7,$8,$9,$10,$11,$7,'partially_disclosed',$12,$13,$14,
       COALESCE($15::date, CURRENT_DATE + INTERVAL '60 days'),
       COALESCE($16::date, CURRENT_DATE + INTERVAL '7 days'),
       $17,'new_enquiry',10,$18)
     RETURNING *`,
    [
      req.ctx.tenantId,
      enqNo,
      (lead.lead_source || 'website').toLowerCase(),
      lead.owner_user_id || req.ctx.userId,
      lead.owner_name || req.ctx.userName,
      lead.zone_code || 'NORTH',
      lead.company_name,
      lead.contact_person,
      lead.email || null,
      lead.mobile || null,
      lead.lead_name,
      lead.territory || null,
      (lead.product_interest?.[0]) || 'Air Handling Units',
      Number(lead.qualified_order_value || lead.estimated_value || 0),
      lead.expected_req_date || null,
      lead.next_follow_up_date || null,
      lead.product_requirement || lead.business_requirement || lead.technical_requirement || lead.lead_name,
      `Converted from ${lead.lead_code}. ${lead.qualification_remarks || lead.remarks || ''}`.trim(),
    ],
  );
  const updLead = await one(
    `UPDATE edg_leads SET status='converted', converted_enquiry_id=$1, updated_at=now() WHERE id=$2 AND tenant_id=$3 RETURNING *`,
    [enq!.id, lead.id, req.ctx.tenantId],
  );
  await recordAudit({ tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'edg_lead', entityId: lead.id, action: 'lead.convert', summary: `Converted ${lead.lead_code} to ${enqNo}` });
  res.status(201).json({ data: { lead: updLead, enquiry: enq } });
}));

/* =====================================================================
 * STAGE 7: OPPORTUNITY MANAGEMENT & WIN/LOSS (Section 8 & 27)
 * ===================================================================== */
router.get('/opportunities', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM edg_opportunities WHERE tenant_id = $1 ORDER BY created_at DESC', [req.ctx.tenantId]);
  res.json({ data: { opportunities: rows, stages: PROJECT_FLOW_OPPORTUNITY_STAGES } });
}));

router.post('/opportunities', asyncHandler(async (req, res) => {
  const body = z.object({
    project_id: z.string().uuid().optional().nullable(),
    enquiry_id: z.string().uuid().optional().nullable(),
    opportunity_name: z.string().trim().min(2).max(160),
    customer_name: z.string().trim().min(2).max(160),
    zone_code: z.string().trim().default('NORTH'),
    product_category: z.string().trim().default('Air Handling Units'),
    estimated_value: z.number().min(0),
    expected_order_date: z.string().optional().nullable(),
    stage: z.string().default('qualification'),
    competitor_details: z.string().optional().nullable(),
    customer_budget: z.number().optional().nullable(),
    decision_maker: z.string().optional().nullable(),
    purchase_process: z.string().optional().nullable(),
    risk_level: z.enum(['low', 'medium', 'high']).default('medium'),
    next_action: z.string().optional().nullable(),
    next_follow_up_date: z.string().optional().nullable(),
  }).parse(req.body);

  const code = await nextCode(req.ctx.tenantId, 'edg_opportunities', 'opp_code', 'OPP-');
  const prob = STAGE_PROB[body.stage] ?? 10;
  const row = await one(
    `INSERT INTO edg_opportunities (
       tenant_id, opp_code, project_id, enquiry_id, opportunity_name, customer_name, owner_user_id, owner_name,
       zone_code, product_category, estimated_value, expected_order_date, stage, probability_pct,
       competitor_details, customer_budget, decision_maker, purchase_process, risk_level, next_action, next_follow_up_date
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
    [
      req.ctx.tenantId, code, body.project_id ?? null, body.enquiry_id ?? null,
      body.opportunity_name, body.customer_name, req.ctx.userId, req.ctx.userName,
      body.zone_code.toUpperCase(), body.product_category, body.estimated_value,
      body.expected_order_date || null, body.stage, prob, body.competitor_details ?? null,
      body.customer_budget ?? null, body.decision_maker ?? null, body.purchase_process ?? null,
      body.risk_level, body.next_action ?? null, body.next_follow_up_date || null,
    ],
  );
  res.status(201).json({ data: row });
}));

router.patch('/opportunities/:id', asyncHandler(async (req, res) => {
  const body = z.object({
    stage: z.string().optional(),
    probability_pct: z.number().min(0).max(100).optional(),
    risk_level: z.enum(['low', 'medium', 'high']).optional(),
    technical_status: z.string().optional(),
    commercial_status: z.string().optional(),
    next_action: z.string().optional().nullable(),
    next_follow_up_date: z.string().optional().nullable(),
  }).parse(req.body);
  const prob = body.probability_pct ?? (body.stage ? STAGE_PROB[body.stage] : undefined);
  const row = await one(
    `UPDATE edg_opportunities SET
       stage = COALESCE($1, stage),
       probability_pct = COALESCE($2, probability_pct),
       risk_level = COALESCE($3, risk_level),
       technical_status = COALESCE($4, technical_status),
       commercial_status = COALESCE($5, commercial_status),
       next_action = COALESCE($6, next_action),
       next_follow_up_date = COALESCE($7, next_follow_up_date),
       updated_at = now()
     WHERE id=$8 AND tenant_id=$9 RETURNING *`,
    [body.stage ?? null, prob ?? null, body.risk_level ?? null, body.technical_status ?? null, body.commercial_status ?? null, body.next_action ?? null, body.next_follow_up_date ?? null, req.params.id, req.ctx.tenantId],
  );
  if (!row) throw notFound('Opportunity not found');
  res.json({ data: row });
}));

router.post('/opportunities/:id/close', asyncHandler(async (req, res) => {
  const body = z.object({
    closure_status: z.enum(['won', 'lost', 'on_hold', 'cancelled', 'deferred', 'dropped', 'no_decision']),
    final_value: z.number().min(0),
    winning_competitor: z.string().optional().nullable(),
    competitor_price: z.number().min(0).optional().nullable(),
    win_loss_reason: z.string().trim().min(2),
    management_remarks: z.string().trim().min(2),
    future_opportunity: z.boolean().default(false),
    next_follow_up_date: z.string().optional().nullable(),
  }).parse(req.body);

  const stage = body.closure_status === 'won' ? 'order_won' : undefined;
  const prob = body.closure_status === 'won' ? 100 : 0;
  const row = await one(
    `UPDATE edg_opportunities SET
       closure_status=$1, closure_date=CURRENT_DATE, final_value=$2, winning_competitor=$3,
       competitor_price=$4, win_loss_reason=$5, management_remarks=$6, future_opportunity=$7,
       next_follow_up_date=$8, stage=COALESCE($9, stage), probability_pct=$10, updated_at=now()
     WHERE id=$11 AND tenant_id=$12 RETURNING *`,
    [
      body.closure_status, body.final_value, body.winning_competitor ?? null, body.competitor_price ?? null,
      body.win_loss_reason, body.management_remarks, body.future_opportunity, body.next_follow_up_date || null,
      stage ?? null, prob, req.params.id, req.ctx.tenantId,
    ],
  );
  if (!row) throw notFound('Opportunity not found');
  res.json({ data: row });
}));

/* =====================================================================
 * STAGE 13: CUSTOMER PO RECEIPT & QUOTATION DEVIATION MATRIX
 * ===================================================================== */
router.get('/purchase-orders', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM edg_customer_pos WHERE tenant_id=$1 ORDER BY created_at DESC', [req.ctx.tenantId]);
  res.json({ data: rows });
}));

router.post('/purchase-orders', asyncHandler(async (req, res) => {
  const body = z.object({
    po_number: z.string().trim().min(2).max(80),
    po_date: z.string().optional(),
    project_id: z.string().uuid().optional().nullable(),
    quotation_id: z.string().uuid().optional().nullable(),
    quotation_ref: z.string().optional().nullable(),
    customer_name: z.string().trim().min(2).max(160),
    po_value: z.number().positive(),
    gst_amount: z.number().min(0).default(0),
    payment_terms: z.string().default('30 days credit'),
    delivery_schedule: z.string().default('8 weeks'),
    warranty_terms: z.string().default('12 months from commissioning'),
    ld_clause: z.string().optional().nullable(),
    retention_amount: z.number().min(0).default(0),
    installation_required: z.boolean().default(true),
    special_conditions: z.string().optional().nullable(),
  }).parse(req.body);

  let matrix: Array<{ parameter: string; quotation: string; po: string; result: string }> = [];
  let hasDeviation = false;
  let quoteRef = body.quotation_ref ?? null;
  if (body.quotation_id) {
    const q = await one<any>('SELECT * FROM edg_quotations WHERE id=$1 AND tenant_id=$2', [body.quotation_id, req.ctx.tenantId]);
    if (q) {
      quoteRef = q.quote_number;
      const qVal = Number(q.subtotal || 0);
      const valMatch = Math.abs(body.po_value - qVal) < 1;
      const payMatch = String(q.payment_terms || '').toLowerCase().includes(body.payment_terms.toLowerCase()) ||
        body.payment_terms.toLowerCase() === String(q.payment_terms || '').toLowerCase();
      const delMatch = String(q.delivery_terms || '').toLowerCase().includes(body.delivery_schedule.toLowerCase());
      const warMatch = String(q.warranty_terms || '').toLowerCase().includes(body.warranty_terms.toLowerCase());
      matrix = [
        { parameter: 'Order value', quotation: `₹${qVal.toLocaleString('en-IN')}`, po: `₹${body.po_value.toLocaleString('en-IN')}`, result: valMatch ? 'Match' : 'Deviation' },
        { parameter: 'Payment terms', quotation: q.payment_terms || 'Standard', po: body.payment_terms, result: payMatch ? 'Match' : 'Deviation' },
        { parameter: 'Delivery', quotation: q.delivery_terms || '8 weeks', po: body.delivery_schedule, result: delMatch ? 'Match' : 'Deviation' },
        { parameter: 'Warranty', quotation: q.warranty_terms || '12 months', po: body.warranty_terms, result: warMatch ? 'Match' : 'Deviation' },
      ];
      hasDeviation = matrix.some((r) => r.result === 'Deviation');
    }
  }
  const gst = body.gst_amount || Math.round(body.po_value * 0.18);
  const row = await one(
    `INSERT INTO edg_customer_pos (
       tenant_id, po_number, po_date, project_id, quotation_id, quotation_ref, customer_name,
       po_value, gst_amount, total_value, payment_terms, delivery_schedule, warranty_terms,
       ld_clause, retention_amount, installation_required, special_conditions, comparison_matrix, has_deviation, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20) RETURNING *`,
    [
      req.ctx.tenantId, body.po_number, body.po_date || new Date().toISOString().slice(0, 10),
      body.project_id ?? null, body.quotation_id ?? null, quoteRef, body.customer_name,
      body.po_value, gst, body.po_value + gst, body.payment_terms, body.delivery_schedule,
      body.warranty_terms, body.ld_clause ?? null, body.retention_amount, body.installation_required,
      body.special_conditions ?? null, JSON.stringify(matrix), hasDeviation,
      hasDeviation ? 'deviation_identified' : 'under_verification',
    ],
  );
  res.status(201).json({ data: row });
}));

router.post('/purchase-orders/:id/verify', asyncHandler(async (req, res) => {
  const body = z.object({ status: z.enum(['approved', 'order_booked', 'deviation_identified']) }).parse(req.body);
  const row = await one(
    `UPDATE edg_customer_pos SET status=$1, deviation_approved_by=$2, updated_at=now() WHERE id=$3 AND tenant_id=$4 RETURNING *`,
    [body.status, req.ctx.userName, req.params.id, req.ctx.tenantId],
  );
  if (!row) throw notFound('Customer PO not found');
  res.json({ data: row });
}));

/* =====================================================================
 * STAGE 15, 16, 18, 20: EXECUTION, QC/DISPATCH, INVOICES, CLOSURES
 * ===================================================================== */
router.get('/execution', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM edg_order_executions WHERE tenant_id=$1 ORDER BY created_at DESC', [req.ctx.tenantId]);
  res.json({ data: rows });
}));

router.patch('/execution/:id', asyncHandler(async (req, res) => {
  const body = z.object({
    stage: z.string().optional(),
    progress_pct: z.number().min(0).max(100).optional(),
    material_planning_status: z.string().optional(),
    procurement_status: z.string().optional(),
    manufacturing_status: z.string().optional(),
    delay_reason: z.string().optional().nullable(),
    revised_delivery_date: z.string().optional().nullable(),
  }).parse(req.body);
  const row = await one(
    `UPDATE edg_order_executions SET
       stage=COALESCE($1, stage), progress_pct=COALESCE($2, progress_pct),
       material_planning_status=COALESCE($3, material_planning_status),
       procurement_status=COALESCE($4, procurement_status),
       manufacturing_status=COALESCE($5, manufacturing_status),
       delay_reason=COALESCE($6, delay_reason),
       revised_delivery_date=COALESCE($7, revised_delivery_date), updated_at=now()
     WHERE id=$8 AND tenant_id=$9 RETURNING *`,
    [body.stage ?? null, body.progress_pct ?? null, body.material_planning_status ?? null, body.procurement_status ?? null, body.manufacturing_status ?? null, body.delay_reason ?? null, body.revised_delivery_date ?? null, req.params.id, req.ctx.tenantId],
  );
  if (!row) throw notFound('Execution record not found');
  res.json({ data: row });
}));

router.get('/quality-dispatch', asyncHandler(async (req, res) => {
  const [qc, dispatches] = await Promise.all([
    query('SELECT * FROM edg_qc_inspections WHERE tenant_id=$1 ORDER BY created_at DESC', [req.ctx.tenantId]),
    query('SELECT * FROM edg_dispatches WHERE tenant_id=$1 ORDER BY created_at DESC', [req.ctx.tenantId]),
  ]);
  res.json({ data: { qc_inspections: qc, dispatches } });
}));

router.post('/qc-inspections', asyncHandler(async (req, res) => {
  const body = z.object({
    so_number: z.string().trim().min(2),
    equipment_tag: z.string().optional().nullable(),
    inspection_type: z.enum(['QC', 'QA', 'FAT', 'ITP', 'MTC']).default('FAT'),
    result: z.enum(['pending', 'passed', 'failed', 'conditional']).default('pending'),
    quality_remarks: z.string().optional().nullable(),
    ncr_ref: z.string().optional().nullable(),
    corrective_action: z.string().optional().nullable(),
    certificate_ref: z.string().optional().nullable(),
  }).parse(req.body);
  const ref = await nextCode(req.ctx.tenantId, 'edg_qc_inspections', 'inspection_ref', 'QC-');
  const row = await one(
    `INSERT INTO edg_qc_inspections (tenant_id, inspection_ref, so_number, equipment_tag, inspection_type, result, quality_remarks, ncr_ref, corrective_action, approved_by, certificate_ref)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [req.ctx.tenantId, ref, body.so_number, body.equipment_tag ?? null, body.inspection_type, body.result, body.quality_remarks ?? null, body.ncr_ref ?? null, body.corrective_action ?? null, body.result === 'passed' ? req.ctx.userName : null, body.certificate_ref ?? null],
  );
  res.status(201).json({ data: row });
}));

router.post('/dispatches', asyncHandler(async (req, res) => {
  const body = z.object({
    so_number: z.string().trim().min(2),
    delivery_challan: z.string().optional().nullable(),
    transporter: z.string().optional().nullable(),
    vehicle_no: z.string().optional().nullable(),
    lr_number: z.string().optional().nullable(),
    eway_bill_ref: z.string().optional().nullable(),
    dispatch_qty: z.number().positive().default(1),
    delivery_address: z.string().optional().nullable(),
    expected_delivery: z.string().optional().nullable(),
    status: z.enum(['scheduled', 'in_transit', 'delivered']).default('scheduled'),
  }).parse(req.body);
  const no = await nextCode(req.ctx.tenantId, 'edg_dispatches', 'dispatch_no', 'DSP-');
  const row = await one(
    `INSERT INTO edg_dispatches (tenant_id, dispatch_no, so_number, delivery_challan, transporter, vehicle_no, lr_number, eway_bill_ref, dispatch_qty, delivery_address, expected_delivery, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [req.ctx.tenantId, no, body.so_number, body.delivery_challan ?? null, body.transporter ?? null, body.vehicle_no ?? null, body.lr_number ?? null, body.eway_bill_ref ?? null, body.dispatch_qty, body.delivery_address ?? null, body.expected_delivery || null, body.status],
  );
  res.status(201).json({ data: row });
}));

router.get('/invoices', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM edg_invoices WHERE tenant_id=$1 ORDER BY created_at DESC', [req.ctx.tenantId]);
  res.json({ data: rows });
}));

router.post('/invoices', asyncHandler(async (req, res) => {
  const body = z.object({
    invoice_type: z.enum(['proforma_invoice', 'tax_invoice', 'milestone_billing', 'progressive_billing']).default('tax_invoice'),
    so_number: z.string().optional().nullable(),
    project_id: z.string().uuid().optional().nullable(),
    customer_name: z.string().trim().min(2),
    invoice_value: z.number().positive(),
    gst_pct: z.number().min(0).max(28).default(18),
    retention_amount: z.number().min(0).default(0),
    tds_amount: z.number().min(0).default(0),
    due_date: z.string().optional().nullable(),
    remarks: z.string().optional().nullable(),
  }).parse(req.body);
  const invNo = await nextCode(req.ctx.tenantId, 'edg_invoices', 'invoice_no', 'INV-');
  const gst = Math.round(body.invoice_value * (body.gst_pct / 100));
  const total = body.invoice_value + gst;
  const outstanding = Math.max(0, total - body.retention_amount - body.tds_amount);
  const row = await one(
    `INSERT INTO edg_invoices (tenant_id, invoice_no, invoice_type, so_number, project_id, customer_name, invoice_value, gst_amount, total_amount, due_date, retention_amount, tds_amount, outstanding_amount, collection_owner, status, remarks)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'pending',$15) RETURNING *`,
    [req.ctx.tenantId, invNo, body.invoice_type, body.so_number ?? null, body.project_id ?? null, body.customer_name, body.invoice_value, gst, total, body.due_date || null, body.retention_amount, body.tds_amount, outstanding, req.ctx.userName, body.remarks ?? null],
  );
  res.status(201).json({ data: row });
}));

router.post('/invoices/:id/record-payment', asyncHandler(async (req, res) => {
  const body = z.object({ amount: z.number().positive(), receipt_date: z.string().optional() }).parse(req.body);
  const inv = await one<any>('SELECT * FROM edg_invoices WHERE id=$1 AND tenant_id=$2', [req.params.id, req.ctx.tenantId]);
  if (!inv) throw notFound('Invoice not found');
  const paid = Number(inv.payment_received || 0) + body.amount;
  const outstanding = Math.max(0, Number(inv.total_amount || 0) - paid - Number(inv.tds_amount || 0) - Number(inv.credit_note_amount || 0));
  const status = outstanding <= 0 ? 'fully_paid' : 'partially_paid';
  const row = await one(
    `UPDATE edg_invoices SET payment_received=$1, outstanding_amount=$2, receipt_date=$3, status=$4, updated_at=now() WHERE id=$5 AND tenant_id=$6 RETURNING *`,
    [paid, outstanding, body.receipt_date || new Date().toISOString().slice(0, 10), status, req.params.id, req.ctx.tenantId],
  );
  res.json({ data: row });
}));

router.get('/closures', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT c.*, p.project_code, p.project_name, p.zone_code, p.primary_owner_name
       FROM edg_project_closures c
       LEFT JOIN edg_projects p ON p.id = c.project_id
      WHERE c.tenant_id = $1 ORDER BY c.updated_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.patch('/closures/:id', asyncHandler(async (req, res) => {
  const body = z.object({
    operational_status: z.string().optional(),
    commercial_status: z.string().optional(),
    closure_status: z.enum(['successfully_completed', 'commercially_closed', 'operationally_closed', 'warranty_active', 'lost', 'cancelled', 'abandoned', 'on_hold']).optional(),
    installation_completed: z.boolean().optional(),
    customer_accepted: z.boolean().optional(),
    warranty_active: z.boolean().optional(),
    amc_opportunity: z.boolean().optional(),
    closure_remarks: z.string().optional().nullable(),
  }).parse(req.body);
  const row = await one(
    `UPDATE edg_project_closures SET
       operational_status=COALESCE($1, operational_status),
       commercial_status=COALESCE($2, commercial_status),
       closure_status=COALESCE($3, closure_status),
       installation_completed=COALESCE($4, installation_completed),
       customer_accepted=COALESCE($5, customer_accepted),
       warranty_active=COALESCE($6, warranty_active),
       amc_opportunity=COALESCE($7, amc_opportunity),
       closure_remarks=COALESCE($8, closure_remarks),
       approved_by=$9, closed_by=$9, closure_date=CURRENT_DATE, updated_at=now()
     WHERE id=$10 AND tenant_id=$11 RETURNING *`,
    [
      body.operational_status ?? null, body.commercial_status ?? null, body.closure_status ?? null,
      body.installation_completed ?? null, body.customer_accepted ?? null, body.warranty_active ?? null,
      body.amc_opportunity ?? null, body.closure_remarks ?? null, req.ctx.userName, req.params.id, req.ctx.tenantId,
    ],
  );
  if (!row) throw notFound('Closure record not found');
  res.json({ data: row });
}));

/* =====================================================================
 * SALES TARGETS, MASTER DATA & LIFECYCLE REPORTS (Section 24 & 26)
 * ===================================================================== */
router.get('/targets', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM edg_sales_targets WHERE tenant_id=$1 ORDER BY zone_code, owner_name', [req.ctx.tenantId]);
  res.json({ data: rows });
}));

router.post('/targets', asyncHandler(async (req, res) => {
  const body = z.object({
    fiscal_year: z.string().default('2026-27'),
    zone_code: z.string().trim().min(2),
    owner_name: z.string().trim().min(2),
    role_label: z.string().default('Sales Executive'),
    target_amount: z.number().min(0),
    booked_amount: z.number().min(0).default(0),
    invoiced_amount: z.number().min(0).default(0),
    incentive_pct: z.number().min(0).max(20).default(1.5),
  }).parse(req.body);
  const row = await one(
    `INSERT INTO edg_sales_targets (tenant_id, fiscal_year, zone_code, owner_name, role_label, target_amount, booked_amount, invoiced_amount, incentive_pct)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (tenant_id, fiscal_year, zone_code, owner_name)
     DO UPDATE SET target_amount=EXCLUDED.target_amount, booked_amount=EXCLUDED.booked_amount, invoiced_amount=EXCLUDED.invoiced_amount, incentive_pct=EXCLUDED.incentive_pct
     RETURNING *`,
    [req.ctx.tenantId, body.fiscal_year, body.zone_code.toUpperCase(), body.owner_name, body.role_label, body.target_amount, body.booked_amount, body.invoiced_amount, body.incentive_pct],
  );
  res.status(201).json({ data: row });
}));

router.get('/masters', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM edg_master_items WHERE tenant_id=$1 ORDER BY category, sort_order, label', [req.ctx.tenantId]);
  res.json({ data: rows });
}));

router.post('/masters', asyncHandler(async (req, res) => {
  const body = z.object({
    category: z.string().trim().min(2).max(60),
    label: z.string().trim().min(1).max(120),
    code: z.string().trim().max(60).optional(),
    meta: z.record(z.unknown()).optional(),
  }).parse(req.body);
  const code = body.code || body.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48);
  const row = await one(
    `INSERT INTO edg_master_items (tenant_id, category, code, label, meta)
     VALUES ($1,$2,$3,$4,$5::jsonb)
     ON CONFLICT (tenant_id, category, code) DO UPDATE SET label=EXCLUDED.label, meta=EXCLUDED.meta, is_active=true
     RETURNING *`,
    [req.ctx.tenantId, body.category, code, body.label, JSON.stringify(body.meta ?? {})],
  );
  res.status(201).json({ data: row });
}));

router.delete('/masters/:id', asyncHandler(async (req, res) => {
  const del = await one('DELETE FROM edg_master_items WHERE id=$1 AND tenant_id=$2 RETURNING id', [req.params.id, req.ctx.tenantId]);
  if (!del) throw notFound('Master item not found');
  res.json({ data: { deleted: true } });
}));

router.get('/reports', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const [zones, leads, opps, invs, closures, targets] = await Promise.all([
    query<any>('SELECT code, name, annual_target, achieved_value FROM edg_zones WHERE tenant_id=$1 ORDER BY name', [tid]),
    query<any>('SELECT status, lead_source, estimated_value FROM edg_leads WHERE tenant_id=$1', [tid]),
    query<any>('SELECT stage, closure_status, win_loss_reason, product_category, estimated_value, probability_pct FROM edg_opportunities WHERE tenant_id=$1', [tid]),
    query<any>('SELECT status, total_amount, payment_received, outstanding_amount, retention_amount FROM edg_invoices WHERE tenant_id=$1', [tid]),
    query<any>('SELECT closure_status, operational_status, commercial_status, final_order_value FROM edg_project_closures WHERE tenant_id=$1', [tid]),
    query<any>('SELECT zone_code, target_amount, booked_amount, invoiced_amount FROM edg_sales_targets WHERE tenant_id=$1', [tid]),
  ]);
  const weightedPipeline = opps
    .filter((o) => !o.closure_status)
    .reduce((sum, o) => sum + Number(o.estimated_value || 0) * (Number(o.probability_pct || 0) / 100), 0);
  const winReasons: Record<string, number> = {};
  const lossReasons: Record<string, number> = {};
  for (const o of opps) {
    if (o.closure_status === 'won' && o.win_loss_reason) winReasons[o.win_loss_reason] = (winReasons[o.win_loss_reason] ?? 0) + 1;
    if (o.closure_status === 'lost' && o.win_loss_reason) lossReasons[o.win_loss_reason] = (lossReasons[o.win_loss_reason] ?? 0) + 1;
  }
  const byCategory: Record<string, number> = {};
  for (const o of opps) {
    byCategory[o.product_category] = (byCategory[o.product_category] ?? 0) + Number(o.estimated_value || 0);
  }
  res.json({
    data: {
      zone_performance: zones.map((z) => ({
        zone: z.name,
        code: z.code,
        target: Number(z.annual_target || 0),
        achieved: Number(z.achieved_value || 0),
      })),
      lead_funnel: {
        total: leads.length,
        qualified: leads.filter((l) => l.status === 'qualified' || l.status === 'converted').length,
        converted: leads.filter((l) => l.status === 'converted').length,
      },
      weighted_pipeline: Math.round(weightedPipeline),
      total_pipeline: opps.filter((o) => !o.closure_status).reduce((s, o) => s + Number(o.estimated_value || 0), 0),
      won_value: opps.filter((o) => o.closure_status === 'won').reduce((s, o) => s + Number(o.estimated_value || 0), 0),
      receivables: {
        total_invoiced: invs.reduce((s, i) => s + Number(i.total_amount || 0), 0),
        total_received: invs.reduce((s, i) => s + Number(i.payment_received || 0), 0),
        total_outstanding: invs.reduce((s, i) => s + Number(i.outstanding_amount || 0), 0),
        total_retention: invs.reduce((s, i) => s + Number(i.retention_amount || 0), 0),
      },
      win_reasons: Object.entries(winReasons).map(([reason, count]) => ({ reason, count })),
      loss_reasons: Object.entries(lossReasons).map(([reason, count]) => ({ reason, count })),
      by_category: Object.entries(byCategory).map(([category, value]) => ({ category, value })),
      closures_summary: closures,
      targets_summary: targets,
    },
  });
}));

export default router;
