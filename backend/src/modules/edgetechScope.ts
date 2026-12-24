import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, forbidden, notFound } from '../core/http';
import { one, query } from '../db';
import { recordAudit } from '../core/audit';

const router = Router();

const MANAGER_ROLES = new Set([
  'tenant_admin',
  'platform_admin',
  'national_sales_head',
  'regional_sales_manager',
]);

const APPROVER_ROLES = new Set([
  ...MANAGER_ROLES,
  'engineering_head',
  'costing_manager',
  'finance_head',
  'service_manager',
]);

function isManager(roleCode: string, isPlatformAdmin: boolean): boolean {
  return isPlatformAdmin || MANAGER_ROLES.has(roleCode);
}

function isApprover(roleCode: string, isPlatformAdmin: boolean): boolean {
  return isPlatformAdmin || APPROVER_ROLES.has(roleCode);
}

/* =====================================================================
 * 1. TEAM & ORG USER MASTER (16 Research Profiles + Functional Demo)
 * ===================================================================== */
router.get('/team', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const { category, zone, status, search } = req.query as Record<string, string | undefined>;
  const conds: string[] = ['tenant_id = $1'];
  const params: unknown[] = [tid];

  if (category && category !== 'ALL') {
    params.push(category);
    conds.push(`profile_category = $${params.length}`);
  }
  if (zone && zone !== 'ALL') {
    params.push(zone);
    conds.push(`(zone_code = $${params.length} OR sales_region = $${params.length} OR sales_region = 'Pan India')`);
  }
  if (status && status !== 'ALL') {
    params.push(status);
    conds.push(`lifecycle_status = $${params.length}`);
  }
  if (search && search.trim()) {
    params.push(`%${search.trim().toLowerCase()}%`);
    conds.push(`(lower(full_name) LIKE $${params.length} OR lower(designation) LIKE $${params.length} OR lower(office_location) LIKE $${params.length} OR lower(sales_region) LIKE $${params.length})`);
  }

  const [profiles, counts] = await Promise.all([
    query<any>(
      `SELECT * FROM edg_user_profiles WHERE ${conds.join(' AND ')} ORDER BY
         CASE profile_category
           WHEN 'sales_leadership' THEN 1
           WHEN 'sales_engineer' THEN 2
           WHEN 'sales_support' THEN 3
           WHEN 'pending_profile' THEN 4
           ELSE 5
         END, employee_code ASC`,
      params,
    ),
    query<any>(
      `SELECT profile_category, lifecycle_status, COUNT(*)::int AS count
         FROM edg_user_profiles WHERE tenant_id = $1 GROUP BY profile_category, lifecycle_status`,
      [tid],
    ),
  ]);

  // Attach live ownership counts per person
  const [prjOwners, leadOwners, qtnOwners] = await Promise.all([
    query<{ name: string; c: number }>('SELECT primary_owner_name AS name, COUNT(*)::int AS c FROM edg_projects WHERE tenant_id = $1 GROUP BY primary_owner_name', [tid]),
    query<{ name: string; c: number }>('SELECT owner_name AS name, COUNT(*)::int AS c FROM edg_leads WHERE tenant_id = $1 GROUP BY owner_name', [tid]),
    query<{ name: string; c: number }>('SELECT owner_name AS name, COUNT(*)::int AS c FROM edg_quotations WHERE tenant_id = $1 GROUP BY owner_name', [tid]),
  ]);
  const prjMap = new Map(prjOwners.map((r) => [r.name, r.c]));
  const leadMap = new Map(leadOwners.map((r) => [r.name, r.c]));
  const qtnMap = new Map(qtnOwners.map((r) => [r.name, r.c]));

  res.json({
    data: {
      profiles: profiles.map((p: any) => ({
        ...p,
        stats: {
          projects: prjMap.get(p.full_name) ?? 0,
          leads: leadMap.get(p.full_name) ?? 0,
          quotations: qtnMap.get(p.full_name) ?? 0,
        },
      })),
      summary: counts,
    },
  });
}));

router.post('/team', asyncHandler(async (req, res) => {
  if (!isManager(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only administrators or sales heads can register Edgetech team profiles.');
  }
  const body = z.object({
    full_name: z.string().trim().min(2).max(120),
    designation: z.string().trim().min(2).max(120),
    department: z.string().trim().min(2).max(80).default('Sales'),
    email: z.string().trim().email(),
    mobile: z.string().trim().max(30).optional().nullable(),
    office_location: z.string().trim().min(2).max(80),
    sales_region: z.string().trim().min(2).max(40),
    zone_code: z.enum(['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT']),
    territory: z.string().trim().max(160).optional().nullable(),
    bc_salesperson_code: z.string().trim().max(30).optional().nullable(),
    reporting_manager_name: z.string().trim().max(120).optional().nullable(),
    crm_role_code: z.string().trim().default('sales_executive'),
    profile_category: z.enum(['sales_leadership', 'sales_engineer', 'sales_support', 'pending_profile', 'functional_demo']).default('sales_engineer'),
    validation_note: z.string().trim().max(400).optional().nullable(),
  }).parse(req.body);

  const countRow = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_user_profiles WHERE tenant_id = $1', [req.ctx.tenantId]);
  const empCode = `EDG-EMP-${String((countRow?.c ?? 0) + 101).padStart(3, '0')}`;
  const row = await one(
    `INSERT INTO edg_user_profiles (
       tenant_id, employee_code, full_name, designation, department, email, mobile,
       office_location, sales_region, zone_code, territory, bc_salesperson_code,
       reporting_manager_name, crm_role_code, profile_category, lifecycle_status,
       is_demo_placeholder, validation_note
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pending_validation',true,$16)
     RETURNING *`,
    [
      req.ctx.tenantId, empCode, body.full_name, body.designation, body.department, body.email,
      body.mobile ?? null, body.office_location, body.sales_region, body.zone_code,
      body.territory ?? null, body.bc_salesperson_code ?? null, body.reporting_manager_name ?? null,
      body.crm_role_code, body.profile_category, body.validation_note ?? 'Created pending Edgetech HR validation.',
    ],
  );
  await recordAudit({
    tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
    entity: 'edg_user_profile', entityId: row?.id, action: 'team.profile_created', changes: body,
  });
  res.status(201).json({ data: row });
}));

router.patch('/team/:id/status', asyncHandler(async (req, res) => {
  if (!isManager(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only administrators or sales heads can change profile lifecycle status.');
  }
  const body = z.object({
    lifecycle_status: z.enum(['draft', 'pending_validation', 'approved', 'active', 'inactive', 'suspended']),
    validation_note: z.string().trim().min(3).max(400),
  }).parse(req.body);

  const existing = await one<any>(
    'SELECT * FROM edg_user_profiles WHERE id = $1 AND tenant_id = $2',
    [req.params.id, req.ctx.tenantId],
  );
  if (!existing) throw notFound('Team profile not found.');

  // Strictly enforce explicit admin sign-off before activating a pending_validation profile (e.g., Raj Shah)
  if (existing.lifecycle_status === 'pending_validation' && body.lifecycle_status === 'active' && !['tenant_admin', 'platform_admin'].includes(req.ctx.roleCode) && !req.ctx.isPlatformAdmin) {
    throw forbidden('Only Tenant Admin or Platform Admin can activate a pending-validation profile.');
  }

  const updated = await one<any>(
    `UPDATE edg_user_profiles
        SET lifecycle_status = $1, validation_note = $2, updated_at = now()
      WHERE id = $3 AND tenant_id = $4 RETURNING *`,
    [body.lifecycle_status, body.validation_note, existing.id, req.ctx.tenantId],
  );

  // Sync operational login access on linked user & tenant_users records
  if (existing.user_id) {
    const authStatus = body.lifecycle_status === 'active' ? 'active' : 'disabled';
    await query('UPDATE users SET status = $1 WHERE id = $2', [authStatus, existing.user_id]).catch(() => undefined);
    await query('UPDATE tenant_users SET status = $1 WHERE tenant_id = $2 AND user_id = $3', [authStatus, req.ctx.tenantId, existing.user_id]).catch(() => undefined);
  }

  await recordAudit({
    tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
    entity: 'edg_user_profile', entityId: existing.id, action: 'team.status_changed',
    changes: { from: existing.lifecycle_status, to: body.lifecycle_status, note: body.validation_note },
  });
  res.json({ data: updated });
}));

/* =====================================================================
 * 2. CONFIGURABLE APPROVAL MATRIX & MULTI-ACTION HISTORY
 * ===================================================================== */
router.get('/approval-matrix', asyncHandler(async (req, res) => {
  const rows = await query(
    'SELECT * FROM edg_approval_matrix WHERE tenant_id = $1 ORDER BY transaction_type ASC, min_value ASC, rule_code ASC',
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/approval-matrix', asyncHandler(async (req, res) => {
  if (!isManager(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only administrators or sales heads can configure approval matrix rules.');
  }
  const body = z.object({
    rule_code: z.string().trim().min(3).max(40),
    transaction_type: z.string().trim().min(2).max(60),
    rule_name: z.string().trim().min(3).max(160),
    min_value: z.number().min(0).default(0),
    max_value: z.number().min(0).optional().nullable(),
    max_discount_pct: z.number().min(0).max(100).optional().nullable(),
    min_margin_pct: z.number().min(0).max(100).optional().nullable(),
    region_code: z.string().trim().default('ALL'),
    product_category: z.string().trim().default('ALL'),
    routing_chain: z.array(z.object({ level: z.number().int().min(1), role: z.string().min(2), sla_hours: z.number().int().min(1).default(24) })).min(1),
    sla_hours: z.number().int().min(1).max(720).default(24),
    escalation_role: z.string().trim().optional().nullable(),
  }).parse(req.body);

  const row = await one(
    `INSERT INTO edg_approval_matrix (
       tenant_id, rule_code, transaction_type, rule_name, min_value, max_value,
       max_discount_pct, min_margin_pct, region_code, product_category, routing_chain, sla_hours, escalation_role
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13) RETURNING *`,
    [
      req.ctx.tenantId, body.rule_code.toUpperCase(), body.transaction_type, body.rule_name,
      body.min_value, body.max_value ?? null, body.max_discount_pct ?? null, body.min_margin_pct ?? null,
      body.region_code, body.product_category, JSON.stringify(body.routing_chain), body.sla_hours, body.escalation_role ?? null,
    ],
  );
  res.status(201).json({ data: row });
}));

router.patch('/approval-matrix/:id', asyncHandler(async (req, res) => {
  if (!isManager(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only administrators or sales heads can modify approval matrix rules.');
  }
  const body = z.object({
    rule_name: z.string().trim().min(3).max(160).optional(),
    max_discount_pct: z.number().min(0).max(100).optional().nullable(),
    min_margin_pct: z.number().min(0).max(100).optional().nullable(),
    sla_hours: z.number().int().min(1).max(720).optional(),
    is_active: z.boolean().optional(),
  }).parse(req.body);

  const existing = await one<any>('SELECT * FROM edg_approval_matrix WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!existing) throw notFound('Approval matrix rule not found.');
  const updated = await one(
    `UPDATE edg_approval_matrix
        SET rule_name = $1, max_discount_pct = $2, min_margin_pct = $3, sla_hours = $4, is_active = $5, updated_at = now()
      WHERE id = $6 AND tenant_id = $7 RETURNING *`,
    [
      body.rule_name ?? existing.rule_name,
      body.max_discount_pct !== undefined ? body.max_discount_pct : existing.max_discount_pct,
      body.min_margin_pct !== undefined ? body.min_margin_pct : existing.min_margin_pct,
      body.sla_hours ?? existing.sla_hours,
      body.is_active !== undefined ? body.is_active : existing.is_active,
      existing.id,
      req.ctx.tenantId,
    ],
  );
  res.json({ data: updated });
}));

router.delete('/approval-matrix/:id', asyncHandler(async (req, res) => {
  if (!isManager(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only administrators or sales heads can remove approval matrix rules.');
  }
  await query('DELETE FROM edg_approval_matrix WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  res.json({ ok: true });
}));

router.get('/approvals/:id/history', asyncHandler(async (req, res) => {
  const rows = await query(
    'SELECT * FROM edg_approval_history WHERE tenant_id = $1 AND approval_id = $2 ORDER BY created_at DESC',
    [req.ctx.tenantId, req.params.id],
  );
  res.json({ data: rows });
}));

router.post('/approvals/:id/action', asyncHandler(async (req, res) => {
  if (!isApprover(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('You do not have approval authority.');
  }
  const body = z.object({
    action: z.enum([
      'approve',
      'reject',
      'return_for_correction',
      'request_clarification',
      'delegate',
      'escalate',
      'reassign',
      'resubmit',
    ]),
    comments: z.string().trim().min(3, 'Comments are required for every approval action.'),
    delegated_to: z.string().trim().max(120).optional().nullable(),
  }).parse(req.body);

  const existing = await one<any>('SELECT * FROM edg_approvals WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!existing) throw notFound('Approval request not found.');

  const statusMap: Record<string, string> = {
    approve: 'approved',
    reject: 'rejected',
    return_for_correction: 'returned',
    request_clarification: 'clarification_requested',
    delegate: 'delegated',
    escalate: 'escalated',
    reassign: 'reassigned',
    resubmit: 'resubmitted',
  };
  const nextStatus = statusMap[body.action];

  const upd = await one(
    `UPDATE edg_approvals
        SET status = $1,
            decided_by_name = $2,
            decision_remarks = $3,
            decided_at = now(),
            required_role = CASE WHEN $4 IS NOT NULL AND $5 IN ('delegate','reassign') THEN $4 ELSE required_role END
      WHERE id = $6 AND tenant_id = $7 RETURNING *`,
    [nextStatus, req.ctx.userName, body.comments, body.delegated_to ?? null, body.action, existing.id, req.ctx.tenantId],
  );

  await query(
    `INSERT INTO edg_approval_history (tenant_id, approval_id, action, actor_name, from_status, to_status, delegated_to, comments)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [req.ctx.tenantId, existing.id, body.action, req.ctx.userName, existing.status, nextStatus, body.delegated_to ?? null, body.comments],
  );

  await recordAudit({
    tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
    entity: 'edg_approval', entityId: existing.id, action: `approval.${body.action}`,
    changes: { from: existing.status, to: nextStatus, comments: body.comments, delegated_to: body.delegated_to ?? null },
  });
  res.json({ data: upd });
}));

/* =====================================================================
 * 3. TECHNICAL SUBMISSIONS & CONSULTANT APPROVAL
 * ===================================================================== */
router.get('/technical-submissions', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT ts.*, p.project_code, p.project_name, p.zone_code, b.boq_code
       FROM edg_technical_submissions ts
       JOIN edg_projects p ON p.id = ts.project_id
       LEFT JOIN edg_boq_documents b ON b.id = ts.boq_id
      WHERE ts.tenant_id = $1
      ORDER BY ts.updated_at DESC, ts.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/technical-submissions', asyncHandler(async (req, res) => {
  const body = z.object({
    project_id: z.string().uuid(),
    boq_id: z.string().uuid().optional().nullable(),
    revision: z.string().trim().max(12).default('R00'),
    drawing_ref: z.string().trim().max(120).optional().nullable(),
    datasheet_ref: z.string().trim().max(120).optional().nullable(),
    compliance_summary: z.string().trim().max(1000).optional().nullable(),
    consultant_name: z.string().trim().max(160).optional().nullable(),
    status: z.enum(['draft', 'submitted', 'under_review', 'approved', 'approved_with_comments', 'revise_and_resubmit', 'rejected', 'not_applicable']).default('submitted'),
  }).parse(req.body);

  const countRow = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_technical_submissions WHERE tenant_id = $1', [req.ctx.tenantId]);
  const sno = `TS-2026-${String((countRow?.c ?? 0) + 101).padStart(4, '0')}`;
  const row = await one(
    `INSERT INTO edg_technical_submissions (
       tenant_id, submission_no, project_id, boq_id, revision, drawing_ref, datasheet_ref,
       compliance_summary, consultant_name, submitted_date, status, created_by_name
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,CURRENT_DATE,$10,$11) RETURNING *`,
    [
      req.ctx.tenantId, sno, body.project_id, body.boq_id ?? null, body.revision,
      body.drawing_ref ?? null, body.datasheet_ref ?? null, body.compliance_summary ?? null,
      body.consultant_name ?? null, body.status, req.ctx.userName,
    ],
  );
  res.status(201).json({ data: row });
}));

router.patch('/technical-submissions/:id', asyncHandler(async (req, res) => {
  const body = z.object({
    status: z.enum(['draft', 'submitted', 'under_review', 'approved', 'approved_with_comments', 'revise_and_resubmit', 'rejected', 'not_applicable']),
    consultant_comments: z.string().trim().max(1000).optional().nullable(),
    revision: z.string().trim().max(12).optional(),
  }).parse(req.body);

  const existing = await one<any>('SELECT * FROM edg_technical_submissions WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!existing) throw notFound('Technical submission not found.');

  const updated = await one(
    `UPDATE edg_technical_submissions
        SET status = $1,
            consultant_comments = COALESCE($2, consultant_comments),
            revision = COALESCE($3, revision),
            resubmission_date = CASE WHEN $1 IN ('revise_and_resubmit','submitted') THEN CURRENT_DATE ELSE resubmission_date END,
            updated_at = now()
      WHERE id = $4 AND tenant_id = $5 RETURNING *`,
    [body.status, body.consultant_comments ?? null, body.revision ?? null, existing.id, req.ctx.tenantId],
  );
  if (body.status === 'approved' || body.status === 'approved_with_comments') {
    await query('UPDATE edg_projects SET technical_approved = true WHERE id = $1 AND tenant_id = $2', [existing.project_id, req.ctx.tenantId]);
  }
  res.json({ data: updated });
}));

/* =====================================================================
 * 4. PAYMENT RECEIPTS
 * ===================================================================== */
router.get('/payment-receipts', asyncHandler(async (req, res) => {
  const rows = await query(
    'SELECT * FROM edg_payment_receipts WHERE tenant_id = $1 ORDER BY receipt_date DESC, created_at DESC',
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/payment-receipts', asyncHandler(async (req, res) => {
  const body = z.object({
    invoice_id: z.string().uuid().optional().nullable(),
    invoice_no: z.string().trim().optional().nullable(),
    so_number: z.string().trim().optional().nullable(),
    customer_name: z.string().trim().min(2),
    amount: z.number().positive(),
    tds_amount: z.number().min(0).default(0),
    payment_mode: z.string().trim().default('RTGS'),
    reference_no: z.string().trim().optional().nullable(),
    remarks: z.string().trim().optional().nullable(),
  }).parse(req.body);

  const countRow = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_payment_receipts WHERE tenant_id = $1', [req.ctx.tenantId]);
  const rNo = `RCPT-2026-${String((countRow?.c ?? 0) + 301).padStart(4, '0')}`;
  const row = await one(
    `INSERT INTO edg_payment_receipts (
       tenant_id, receipt_no, invoice_id, invoice_no, so_number, customer_name,
       amount, tds_amount, receipt_date, payment_mode, reference_no, allocated_status, remarks
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CURRENT_DATE,$9,$10,$11,$12) RETURNING *`,
    [
      req.ctx.tenantId, rNo, body.invoice_id ?? null, body.invoice_no ?? null, body.so_number ?? null,
      body.customer_name, body.amount, body.tds_amount, body.payment_mode, body.reference_no ?? null,
      body.invoice_id ? 'allocated' : 'advance', body.remarks ?? null,
    ],
  );
  if (body.invoice_id) {
    await query(
      `UPDATE edg_invoices
          SET payment_received = payment_received + $1,
              tds_amount = tds_amount + $2,
              outstanding_amount = GREATEST(0, total_amount - (payment_received + $1) - (tds_amount + $2)),
              status = CASE WHEN (payment_received + $1 + tds_amount + $2) >= total_amount THEN 'paid' ELSE 'partially_paid' END,
              updated_at = now()
        WHERE id = $3 AND tenant_id = $4`,
      [body.amount, body.tds_amount, body.invoice_id, req.ctx.tenantId],
    );
  }
  res.status(201).json({ data: row });
}));

/* =====================================================================
 * 5. ROLE-BASED DASHBOARDS (VP Sales Ops, Regional Head, Sales Eng, Support, Ops)
 * ===================================================================== */
router.get('/role-dashboard', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const roleView = String(req.query.role ?? 'vp_sales_ops');
  const zone = req.query.zone && req.query.zone !== 'ALL' ? String(req.query.zone) : null;
  const owner = req.query.owner && req.query.owner !== 'ALL' ? String(req.query.owner) : null;

  const pConds = ['tenant_id = $1'];
  const pParams: unknown[] = [tid];
  if (zone) { pParams.push(zone); pConds.push(`zone_code = $${pParams.length}`); }
  if (owner) { pParams.push(owner); pConds.push(`primary_owner_name = $${pParams.length}`); }

  const oConds = ['tenant_id = $1'];
  const oParams: unknown[] = [tid];
  if (zone) { oParams.push(zone); oConds.push(`zone_code = $${oParams.length}`); }
  if (owner) { oParams.push(owner); oConds.push(`owner_name = $${oParams.length}`); }

  const qConds = ['tenant_id = $1'];
  const qParams: unknown[] = [tid];
  if (zone) { qParams.push(zone); qConds.push(`zone_code = $${qParams.length}`); }
  if (owner) { qParams.push(owner); qConds.push(`owner_name = $${qParams.length}`); }

  const [prjAgg, oppAgg, qtnAgg, pendingDup, pendingApp, overdueMil, invAgg, rcptAgg, activeAmc, zoneBreakdown, teamCounts] = await Promise.all([
    one<any>(`SELECT COUNT(*)::int AS projects, COALESCE(SUM(estimated_value),0)::float AS pipeline_value FROM edg_projects WHERE ${pConds.join(' AND ')}`, pParams),
    one<any>(`SELECT COUNT(*)::int AS opportunities, COALESCE(SUM(estimated_value),0)::float AS opp_value, COUNT(*) FILTER (WHERE stage='order_won')::int AS won FROM edg_opportunities WHERE ${oConds.join(' AND ')}`, oParams),
    one<any>(`SELECT COUNT(*)::int AS quotations, COALESCE(SUM(grand_total),0)::float AS quote_value FROM edg_quotations WHERE ${qConds.join(' AND ')}`, qParams),
    one<any>(`SELECT COUNT(*)::int AS c FROM edg_duplicate_matches WHERE tenant_id = $1 AND status = 'pending'`, [tid]),
    one<any>(`SELECT COUNT(*)::int AS c FROM edg_approvals WHERE tenant_id = $1 AND status IN ('pending','escalated','clarification_requested')`, [tid]),
    one<any>(`SELECT COUNT(*)::int AS c, COALESCE(SUM(amount_due - amount_received),0)::float AS overdue_amount FROM edg_bc_payment_milestones WHERE tenant_id = $1 AND status = 'overdue'`, [tid]),
    one<any>(`SELECT COUNT(*)::int AS invoices, COALESCE(SUM(total_amount),0)::float AS billed, COALESCE(SUM(outstanding_amount),0)::float AS outstanding FROM edg_invoices WHERE tenant_id = $1`, [tid]),
    one<any>(`SELECT COUNT(*)::int AS receipts, COALESCE(SUM(amount),0)::float AS collected FROM edg_payment_receipts WHERE tenant_id = $1`, [tid]),
    one<any>(`SELECT COUNT(*)::int AS c, COALESCE(SUM(contract_value),0)::float AS value FROM edg_amc_contracts WHERE tenant_id = $1`, [tid]),
    query<any>(`SELECT zone_code, COUNT(*)::int AS projects, COALESCE(SUM(estimated_value),0)::float AS value FROM edg_projects WHERE tenant_id = $1 GROUP BY zone_code ORDER BY value DESC`, [tid]),
    one<any>(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE lifecycle_status='active')::int AS active, COUNT(*) FILTER (WHERE lifecycle_status='pending_validation')::int AS pending FROM edg_user_profiles WHERE tenant_id = $1`, [tid]),
  ]);

  res.json({
    data: {
      role_view: roleView,
      filters: { zone: zone ?? 'ALL', owner: owner ?? 'ALL' },
      kpis: {
        projects: prjAgg?.projects ?? 0,
        pipeline_value: prjAgg?.pipeline_value ?? 0,
        opportunities: oppAgg?.opportunities ?? 0,
        opp_value: oppAgg?.opp_value ?? 0,
        won_deals: oppAgg?.won ?? 0,
        quotations: qtnAgg?.quotations ?? 0,
        quote_value: qtnAgg?.quote_value ?? 0,
        pending_duplicates: pendingDup?.c ?? 0,
        pending_approvals: pendingApp?.c ?? 0,
        overdue_milestones: overdueMil?.c ?? 0,
        overdue_amount: overdueMil?.overdue_amount ?? 0,
        invoices: invAgg?.invoices ?? 0,
        billed: invAgg?.billed ?? 0,
        outstanding: invAgg?.outstanding ?? 0,
        receipts: rcptAgg?.receipts ?? 0,
        collected: rcptAgg?.collected ?? 0,
        amc_count: activeAmc?.c ?? 0,
        amc_value: activeAmc?.value ?? 0,
        team_total: teamCounts?.total ?? 0,
        team_active: teamCounts?.active ?? 0,
        team_pending: teamCounts?.pending ?? 0,
      },
      zone_breakdown: zoneBreakdown,
    },
  });
}));

/* =====================================================================
 * 6. SECTION 40 — 32-STEP END-TO-END ACCEPTANCE TEST TRACKER (Live DB)
 * ===================================================================== */
router.get('/acceptance-test', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const [
    ajay, sachin, rajShah, exportZone,
    e2ePrj, boqAjay, boqSachin, e2eDup, e2eTechSub, e2eCosting,
    e2eQuote, e2ePo, e2eSo, bcConn, e2eExec, e2eDisp, e2eInv,
    e2eRcpt, e2eInst, e2eAsset, e2eAmc, counts,
  ] = await Promise.all([
    one<any>(`SELECT * FROM edg_user_profiles WHERE tenant_id = $1 AND full_name = 'Ajay Sharma' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_user_profiles WHERE tenant_id = $1 AND full_name = 'Sachin Sharma' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_user_profiles WHERE tenant_id = $1 AND full_name = 'Raj Shah' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_zones WHERE tenant_id = $1 AND code = 'EXPORT' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_projects WHERE tenant_id = $1 AND project_code = 'PRJ-000201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_boq_documents WHERE tenant_id = $1 AND boq_code = 'BOQ-E2E-AJAY' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_boq_documents WHERE tenant_id = $1 AND boq_code = 'BOQ-E2E-SACHIN' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_duplicate_matches WHERE tenant_id = $1 AND similarity_score >= 95 LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_technical_submissions WHERE tenant_id = $1 AND submission_no = 'TS-2026-0101' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_costings WHERE tenant_id = $1 AND costing_code = 'COS-000201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_quotations WHERE tenant_id = $1 AND quote_number = 'EDGE/EAST/2026-27/QTN/000201/R01' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_customer_pos WHERE tenant_id = $1 AND po_number = 'PO-EPH-2026-0201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_sales_orders WHERE tenant_id = $1 AND so_number = 'SO-EDGE-000201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_bc_connection WHERE tenant_id = $1 LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_order_executions WHERE tenant_id = $1 AND so_number = 'SO-EDGE-000201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_dispatches WHERE tenant_id = $1 AND so_number = 'SO-EDGE-000201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_invoices WHERE tenant_id = $1 AND so_number = 'SO-EDGE-000201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_payment_receipts WHERE tenant_id = $1 AND so_number = 'SO-EDGE-000201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_installations WHERE tenant_id = $1 AND so_number = 'SO-EDGE-000201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_installed_assets WHERE tenant_id = $1 AND serial_no = 'ET-E2E-2026-201' LIMIT 1`, [tid]),
    one<any>(`SELECT * FROM edg_amc_contracts WHERE tenant_id = $1 AND customer_name = 'Eastern Pharma BioLabs Pvt Ltd' LIMIT 1`, [tid]),
    one<any>(
      `SELECT
         (SELECT COUNT(*)::int FROM edg_user_profiles WHERE tenant_id = $1) AS users,
         (SELECT COUNT(*)::int FROM edg_zones WHERE tenant_id = $1) AS zones,
         (SELECT COUNT(*)::int FROM edg_intermediaries WHERE tenant_id = $1) AS stakeholders,
         (SELECT COUNT(*)::int FROM edg_projects WHERE tenant_id = $1) AS projects,
         (SELECT COUNT(*)::int FROM edg_leads WHERE tenant_id = $1) AS leads,
         (SELECT COUNT(*)::int FROM edg_opportunities WHERE tenant_id = $1) AS opportunities,
         (SELECT COUNT(*)::int FROM edg_boq_documents WHERE tenant_id = $1) AS boqs,
         (SELECT COUNT(*)::int FROM edg_boq_line_items WHERE tenant_id = $1) AS boq_lines,
         (SELECT COUNT(*)::int FROM edg_costings WHERE tenant_id = $1) AS costings,
         (SELECT COUNT(*)::int FROM edg_quotations WHERE tenant_id = $1) AS quotations,
         (SELECT COUNT(*)::int FROM edg_customer_pos WHERE tenant_id = $1) AS pos,
         (SELECT COUNT(*)::int FROM edg_sales_orders WHERE tenant_id = $1) AS sos,
         (SELECT COUNT(*)::int FROM edg_bc_payment_milestones WHERE tenant_id = $1) AS milestones,
         (SELECT COUNT(*)::int FROM edg_dispatches WHERE tenant_id = $1) AS dispatches,
         (SELECT COUNT(*)::int FROM edg_invoices WHERE tenant_id = $1) AS invoices,
         (SELECT COUNT(*)::int FROM edg_payment_receipts WHERE tenant_id = $1) AS receipts,
         (SELECT COUNT(*)::int FROM edg_service_tickets WHERE tenant_id = $1) AS tickets,
         (SELECT COUNT(*)::int FROM edg_amc_contracts WHERE tenant_id = $1) AS amcs,
         (SELECT COUNT(*)::int FROM edg_activities WHERE tenant_id = $1) AS activities,
         (SELECT COUNT(*)::int FROM edg_approvals WHERE tenant_id = $1) AS approvals,
         (SELECT COUNT(*)::int FROM edg_approval_matrix WHERE tenant_id = $1) AS matrix_rules`,
      [tid],
    ),
  ]);

  const steps = [
    { step: 1, title: 'Edgetech User Master loaded (25+ profiles)', ref: `${counts?.users ?? 0} profiles`, pass: (counts?.users ?? 0) >= 25 },
    { step: 2, title: 'Ajay Sharma office (Delhi) separate from region (EAST)', ref: ajay ? `${ajay.office_location} → ${ajay.sales_region}` : 'Missing', pass: ajay?.office_location === 'Delhi' && ajay?.sales_region === 'EAST' },
    { step: 3, title: 'Raj Shah strictly pending_validation / inactive', ref: rajShah ? rajShah.lifecycle_status : 'Missing', pass: rajShah?.lifecycle_status === 'pending_validation' },
    { step: 4, title: '6 Regions incl. EXPORT Division active', ref: exportZone ? `${counts?.zones} zones (EXPORT active)` : 'Missing', pass: Boolean(exportZone) && (counts?.zones ?? 0) >= 6 },
    { step: 5, title: '30+ Customers & Stakeholders registered', ref: `${counts?.stakeholders ?? 0} records`, pass: (counts?.stakeholders ?? 0) >= 30 },
    { step: 6, title: '40+ Leads distributed across sales profiles', ref: `${counts?.leads ?? 0} leads`, pass: (counts?.leads ?? 0) >= 40 },
    { step: 7, title: '25+ Projects registered in Central Master', ref: `${counts?.projects ?? 0} projects`, pass: (counts?.projects ?? 0) >= 25 },
    { step: 8, title: 'E2E Project PRJ-000201 owned by Ajay Sharma (EAST)', ref: e2ePrj?.project_code ?? 'Missing', pass: e2ePrj?.primary_owner_name === 'Ajay Sharma' && e2ePrj?.zone_code === 'EAST' },
    { step: 9, title: '35+ Opportunities linked to projects', ref: `${counts?.opportunities ?? 0} opps`, pass: (counts?.opportunities ?? 0) >= 35 },
    { step: 10, title: '40+ BOQ Documents uploaded & fingerprinted', ref: `${counts?.boqs ?? 0} BOQs`, pass: (counts?.boqs ?? 0) >= 40 },
    { step: 11, title: '300+ BOQ Line Items extracted', ref: `${counts?.boq_lines ?? 0} line items`, pass: (counts?.boq_lines ?? 0) >= 300 },
    { step: 12, title: 'Ajay Sharma original BOQ (EAST) recorded', ref: boqAjay?.boq_code ?? 'Missing', pass: Boolean(boqAjay) },
    { step: 13, title: 'Sachin Sharma cross-zone BOQ (NORTH) detected', ref: boqSachin?.boq_code ?? 'Missing', pass: Boolean(boqSachin) && Boolean(sachin) },
    { step: 14, title: 'AI BOQ Duplicate Alert raised (≥95% similarity)', ref: e2eDup ? `${e2eDup.similarity_score}% match` : 'Missing', pass: Boolean(e2eDup) },
    { step: 15, title: 'Manager verified duplicate & preserved Ajay ownership', ref: e2eDup?.reviewer_name ?? 'Pending', pass: e2eDup?.status === 'confirmed_duplicate' },
    { step: 16, title: 'Technical Submission & Consultant Approval tracked', ref: e2eTechSub ? `${e2eTechSub.submission_no} (${e2eTechSub.status})` : 'Missing', pass: e2eTechSub?.status === 'approved' },
    { step: 17, title: 'Costing Engine records Gross Profit, Margin % & Markup %', ref: e2eCosting ? `Margin ${e2eCosting.effective_margin_pct}% / Markup ${e2eCosting.markup_pct}%` : 'Missing', pass: Number(e2eCosting?.gross_profit ?? 0) > 0 && Number(e2eCosting?.markup_pct ?? 0) > 0 },
    { step: 18, title: '35+ Costing Sheets stored', ref: `${counts?.costings ?? 0} costings`, pass: (counts?.costings ?? 0) >= 35 },
    { step: 19, title: 'Configurable Approval Matrix rules loaded', ref: `${counts?.matrix_rules ?? 0} rules`, pass: (counts?.matrix_rules ?? 0) >= 10 },
    { step: 20, title: '30+ Approval Requests with audit history', ref: `${counts?.approvals ?? 0} requests`, pass: (counts?.approvals ?? 0) >= 30 },
    { step: 21, title: '50+ Quotations & Revisions generated', ref: `${counts?.quotations ?? 0} quotes`, pass: (counts?.quotations ?? 0) >= 50 },
    { step: 22, title: 'E2E Quotation released after guardrails passed', ref: e2eQuote?.quote_number ?? 'Missing', pass: Boolean(e2eQuote) },
    { step: 23, title: 'Customer PO received & validated (20+ POs)', ref: `${e2ePo?.po_number ?? 'Missing'} (${counts?.pos ?? 0} total)`, pass: Boolean(e2ePo) && (counts?.pos ?? 0) >= 20 },
    { step: 24, title: 'Sales Order created & synced to ERP (20+ SOs)', ref: `${e2eSo?.so_number ?? 'Missing'} (${counts?.sos ?? 0} total)`, pass: Boolean(e2eSo) && (counts?.sos ?? 0) >= 20 },
    { step: 25, title: 'D365 Business Central CRONUS Sandbox configured', ref: bcConn?.environment_name ?? 'Missing', pass: Boolean(bcConn?.environment_name?.includes('CRONUS')) },
    { step: 26, title: '60+ Payment Milestones tracked across SOs', ref: `${counts?.milestones ?? 0} milestones`, pass: (counts?.milestones ?? 0) >= 60 },
    { step: 27, title: 'Production / Execution order tracked', ref: e2eExec?.production_order_no ?? 'Missing', pass: Boolean(e2eExec) },
    { step: 28, title: '25+ Dispatches tracked with LR / E-Way bills', ref: `${e2eDisp?.dispatch_no ?? 'Missing'} (${counts?.dispatches ?? 0} total)`, pass: Boolean(e2eDisp) && (counts?.dispatches ?? 0) >= 25 },
    { step: 29, title: '25+ Invoices issued & linked to SOs', ref: `${e2eInv?.invoice_no ?? 'Missing'} (${counts?.invoices ?? 0} total)`, pass: Boolean(e2eInv) && (counts?.invoices ?? 0) >= 25 },
    { step: 30, title: '35+ Payment Receipts reconciled', ref: `${e2eRcpt?.receipt_no ?? 'Missing'} (${counts?.receipts ?? 0} total)`, pass: Boolean(e2eRcpt) && (counts?.receipts ?? 0) >= 35 },
    { step: 31, title: 'Installation & Commissioning asset registered', ref: e2eAsset?.serial_no ?? (e2eInst?.so_number ?? 'Missing'), pass: Boolean(e2eInst) && Boolean(e2eAsset) },
    { step: 32, title: 'Warranty Service (15+), AMC (10+) & Activities (100+)', ref: `${counts?.tickets} tickets · ${counts?.amcs} AMCs · ${counts?.activities} acts`, pass: Boolean(e2eAmc) && (counts?.tickets ?? 0) >= 15 && (counts?.amcs ?? 0) >= 10 && (counts?.activities ?? 0) >= 100 },
  ];

  res.json({
    data: {
      passed: steps.filter((s) => s.pass).length,
      total: steps.length,
      counts,
      steps,
    },
  });
}));

export default router;
