import { NextFunction, Request, Response, Router } from 'express';
import { authenticate } from '../middleware/auth';
import { asyncHandler, badRequest, forbidden, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import {
  DEFAULT_BOQ_THRESHOLDS,
  DEFAULT_BOQ_WEIGHTS,
  DEFAULT_TERMINOLOGY_RULES,
  EDGETECH_PRODUCT_CATEGORIES,
  computeBoqFingerprints,
  evaluateDuplicateMatch,
  parseSpreadsheetBuffer,
  parseStructuredItemsFromText,
  type BoqExtractedItem,
  type BoqThresholds,
  type BoqWeights,
} from '../core/edgetechBoqEngine';
import { EDGETECH_TENANT_CODE } from '../db/edgetechSeed';

const router = Router();
router.use(authenticate);

/**
 * Strictly restricts all Edgetech workflow APIs to the Edgetech Air Systems tenant only.
 */
async function requireEdgetechTenant(req: Request, _res: Response, next: NextFunction) {
  if (req.ctx.tenantCode === EDGETECH_TENANT_CODE) return next();
  const row = await one<{ settings: Record<string, any> | null }>(
    'SELECT settings FROM tenants WHERE id = $1',
    [req.ctx.tenantId],
  );
  if (row?.settings?.process_profile === 'edgetech_air_systems') return next();
  return next(forbidden('This process module is enabled exclusively for Edgetech Air Systems.'));
}

router.use(requireEdgetechTenant);

const LEADERSHIP_ROLES = new Set([
  'edg_super_admin',
  'edg_national_sales_head',
  'edg_management',
  'edg_costing_manager',
  'edg_finance_head',
  'platform_admin',
  'tenant_admin',
]);

function canSeeCommercials(ctx: Request['ctx'], ownerId?: string | null): boolean {
  if (ctx.isPlatformAdmin) return true;
  if (LEADERSHIP_ROLES.has(ctx.roleCode)) return true;
  if (ctx.roleCode === 'edg_regional_sales_manager') return true;
  if (ownerId && ownerId === ctx.userId) return true;
  return false;
}

function isManagerOrAbove(ctx: Request['ctx']): boolean {
  if (ctx.isPlatformAdmin) return true;
  return [
    'edg_super_admin',
    'edg_national_sales_head',
    'edg_regional_sales_manager',
    'edg_management',
    'platform_admin',
    'tenant_admin',
  ].includes(ctx.roleCode);
}

async function logEdgAudit(
  ctx: Request['ctx'],
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, any> = {},
) {
  await query(
    `INSERT INTO edg_audit_logs (tenant_id, actor_id, actor_name, action, entity_type, entity_id, details)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [ctx.tenantId, ctx.userId, ctx.userName, action, entityType, entityId, JSON.stringify(details)],
  ).catch(() => undefined);
}

async function notifyUser(tenantId: string, userId: string | null | undefined, title: string, body: string, kind = 'info', link = '/edgetech/boq-intelligence') {
  if (!userId) return;
  await query(
    `INSERT INTO notifications (tenant_id, user_id, title, body, kind, link) VALUES ($1,$2,$3,$4,$5,$6)`,
    [tenantId, userId, title, body, kind, link],
  ).catch(() => undefined);
}

async function nextEdgCode(tenantId: string, table: string, col: string, prefix: string, pad = 4): Promise<string> {
  const row = await one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM ${table} WHERE tenant_id = $1`, [tenantId]);
  const n = (row?.c ?? 0) + 1;
  return `${prefix}-${String(n).padStart(pad, '0')}`;
}

async function getDupConfig(tenantId: string): Promise<{ weights: BoqWeights; thresholds: BoqThresholds; terminology: any[]; algorithm_version: string }> {
  const row = await one<any>('SELECT weights, thresholds, terminology, algorithm_version FROM edg_duplicate_config WHERE tenant_id = $1', [tenantId]);
  if (!row) {
    return {
      weights: DEFAULT_BOQ_WEIGHTS,
      thresholds: DEFAULT_BOQ_THRESHOLDS,
      terminology: DEFAULT_TERMINOLOGY_RULES,
      algorithm_version: 'v1.0',
    };
  }
  return {
    weights: { ...DEFAULT_BOQ_WEIGHTS, ...(row.weights ?? {}) },
    thresholds: { ...DEFAULT_BOQ_THRESHOLDS, ...(row.thresholds ?? {}) },
    terminology: Array.isArray(row.terminology) ? row.terminology : DEFAULT_TERMINOLOGY_RULES,
    algorithm_version: row.algorithm_version ?? 'v1.0',
  };
}

/* =========================== DASHBOARD & META =========================== */
router.get('/meta', asyncHandler(async (req, res) => {
  const [zones, users, customers] = await Promise.all([
    query('SELECT id, code, name, branch_office, annual_target FROM edg_zones WHERE tenant_id = $1 AND is_active = true ORDER BY name', [req.ctx.tenantId]),
    query(
      `SELECT u.id, u.full_name, u.email, r.code AS role_code, r.name AS role_name, tu.title, tu.department
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
        WHERE tu.tenant_id = $1 AND tu.status = 'active'
        ORDER BY u.full_name`,
      [req.ctx.tenantId],
    ),
    query('SELECT id, code, company_name, category, city, state FROM edg_customers WHERE tenant_id = $1 ORDER BY company_name', [req.ctx.tenantId]),
  ]);
  res.json({
    data: {
      zones,
      users,
      customers,
      product_categories: EDGETECH_PRODUCT_CATEGORIES,
      role_code: req.ctx.roleCode,
      can_verify_duplicates: isManagerOrAbove(req.ctx),
      can_see_commercials: LEADERSHIP_ROLES.has(req.ctx.roleCode) || req.ctx.roleCode === 'edg_regional_sales_manager' || req.ctx.isPlatformAdmin,
    },
  });
}));

router.get('/dashboard', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const [
    opps, boqs, dups, projects, orders, approvals, targets, tickets, amcs, erpFailed, zones,
  ] = await Promise.all([
    query<any>('SELECT stage, estimated_value, probability, owner_id, zone_id FROM edg_opportunities WHERE tenant_id = $1', [tid]),
    query<any>('SELECT status, zone_id FROM edg_boqs WHERE tenant_id = $1', [tid]),
    query<any>('SELECT status, cross_zone, similarity_score, source_boq_id, candidate_project_id FROM edg_duplicate_matches WHERE tenant_id = $1', [tid]),
    query<any>('SELECT status, primary_owner_id, estimated_value FROM edg_projects WHERE tenant_id = $1', [tid]),
    query<any>('SELECT order_value, status FROM edg_sales_orders WHERE tenant_id = $1', [tid]),
    query<any>('SELECT status FROM edg_approvals WHERE tenant_id = $1', [tid]),
    query<any>(
      `SELECT st.target_amount, st.achieved_amount, z.code AS zone_code, z.name AS zone_name
         FROM edg_sales_targets st
         LEFT JOIN edg_zones z ON z.id = st.zone_id
        WHERE st.tenant_id = $1
        ORDER BY (CASE WHEN st.target_amount > 0 THEN st.achieved_amount / st.target_amount ELSE 0 END) DESC`,
      [tid],
    ),
    query<any>('SELECT status FROM edg_service_tickets WHERE tenant_id = $1', [tid]),
    query<any>('SELECT renewal_status, value FROM edg_amc_contracts WHERE tenant_id = $1', [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_erp_sync_logs WHERE tenant_id = $1 AND erp_status = 'failed'`, [tid]),
    query<any>('SELECT id, code, name FROM edg_zones WHERE tenant_id = $1', [tid]),
  ]);

  const activeOpps = opps.filter((o) => !['order_won', 'lost', 'cancelled'].includes(o.stage));
  const pipelineValue = activeOpps.reduce((s, o) => s + Number(o.estimated_value || 0), 0);
  const weightedPipeline = activeOpps.reduce((s, o) => s + Number(o.estimated_value || 0) * (Number(o.probability || 0) / 100), 0);
  const wonValue = orders.reduce((s, o) => s + Number(o.order_value || 0), 0);
  const totalTarget = targets.reduce((s, t) => s + Number(t.target_amount || 0), 0);
  const totalAchieved = targets.reduce((s, t) => s + Number(t.achieved_amount || 0), 0);

  const zonePerformance = targets.map((t) => ({
    zone_code: t.zone_code,
    zone_name: t.zone_name,
    target_amount: Number(t.target_amount),
    achieved_amount: Number(t.achieved_amount),
    pct: Number(t.target_amount) > 0 ? Math.round((Number(t.achieved_amount) / Number(t.target_amount)) * 100) : 0,
  }));

  const crossZoneAlerts = dups.filter((d) => d.cross_zone);
  const zoneById = new Map(zones.map((z) => [z.id, z.name]));

  res.json({
    data: {
      kpis: {
        active_opportunities: activeOpps.length,
        pipeline_value: pipelineValue,
        weighted_pipeline: Math.round(weightedPipeline),
        order_booking: wonValue,
        total_target: totalTarget,
        total_achieved: totalAchieved,
        target_achievement_pct: totalTarget > 0 ? Math.round((totalAchieved / totalTarget) * 100) : 0,
        projects_total: projects.length,
        pending_approvals: approvals.filter((a) => a.status === 'pending').length,
        open_service_tickets: tickets.filter((t) => !['resolved', 'closed'].includes(t.status)).length,
        amc_renewals_due: amcs.filter((a) => a.renewal_status === 'renewal_due').length,
        erp_failed_logs: erpFailed?.c ?? 0,
      },
      ai_intelligence: {
        boqs_uploaded: boqs.length,
        boqs_processed: boqs.filter((b) => !['uploaded', 'queued', 'processing', 'processing_failed'].includes(b.status)).length,
        boqs_failed: boqs.filter((b) => b.status === 'processing_failed').length,
        potential_duplicates: dups.length,
        pending_verification: dups.filter((d) => d.status === 'pending').length,
        confirmed_duplicates: dups.filter((d) => ['confirmed_duplicate', 'merged', 'separate_approved'].includes(d.status)).length,
        rejected_matches: dups.filter((d) => d.status === 'rejected').length,
        cross_zone_alerts: crossZoneAlerts.length,
        unassigned_projects: projects.filter((p) => !p.primary_owner_id).length,
      },
      zone_performance: zonePerformance,
      zones_count: zoneById.size,
      mandatory_process_flow: [
        'Enquiry', 'BOQ Upload', 'AI Analysis', 'Duplicate Verification',
        'Project Ownership', 'Technical Evaluation', 'Costing', 'Quotation',
        'Sales Order', 'ERP', 'After-sales',
      ],
    },
  });
}));

/* =========================== ZONES & TERRITORIES =========================== */
router.get('/zones', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT z.*, u.full_name AS regional_manager_name
       FROM edg_zones z
       LEFT JOIN users u ON u.id = z.regional_manager_id
      WHERE z.tenant_id = $1
      ORDER BY z.name`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/zones', asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.ctx)) throw forbidden('Only management/admin can configure sales zones.');
  const { code, name, regional_manager_id, states_covered, branch_office, product_responsibility, annual_target } = req.body ?? {};
  if (!code || !name) throw badRequest('Zone code and name are required.');
  const row = await one(
    `INSERT INTO edg_zones (tenant_id, code, name, regional_manager_id, states_covered, branch_office, product_responsibility, annual_target)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [
      req.ctx.tenantId,
      String(code).trim().toUpperCase(),
      String(name).trim(),
      regional_manager_id || null,
      Array.isArray(states_covered) ? states_covered : String(states_covered || '').split(',').map((s) => s.trim()).filter(Boolean),
      branch_office || null,
      Array.isArray(product_responsibility) ? product_responsibility : String(product_responsibility || '').split(',').map((s) => s.trim()).filter(Boolean),
      Number(annual_target || 0),
    ],
  );
  await logEdgAudit(req.ctx, 'zone_created', 'zone', row!.id, { code: row!.code, name: row!.name });
  res.status(201).json({ data: row });
}));

router.get('/territories', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT t.*, z.name AS zone_name, u.full_name AS assigned_user_name
       FROM edg_territories t
       LEFT JOIN edg_zones z ON z.id = t.zone_id
       LEFT JOIN users u ON u.id = t.assigned_user_id
      WHERE t.tenant_id = $1
      ORDER BY t.state, t.city`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/territories', asyncHandler(async (req, res) => {
  const { country = 'India', state, city, district, industrial_area, zone_id, assigned_user_id } = req.body ?? {};
  if (!state || !city) throw badRequest('State and city are required.');
  const row = await one(
    `INSERT INTO edg_territories (tenant_id, country, state, city, district, industrial_area, zone_id, assigned_user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [req.ctx.tenantId, country, state, city, district || null, industrial_area || null, zone_id || null, assigned_user_id || null],
  );
  res.status(201).json({ data: row });
}));

/* =========================== CUSTOMERS & INTERMEDIARIES =========================== */
router.get('/customers', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT c.*, z.name AS zone_name, u.full_name AS owner_name
       FROM edg_customers c
       LEFT JOIN edg_zones z ON z.id = c.zone_id
       LEFT JOIN users u ON u.id = c.assigned_user_id
      WHERE c.tenant_id = $1
      ORDER BY c.company_name`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/customers', asyncHandler(async (req, res) => {
  const { company_name, category = 'direct_customer', gstin, pan, industry, city, state, contact_person, contact_email, contact_mobile, zone_id, credit_terms = '30 Days', classification = 'B' } = req.body ?? {};
  if (!company_name) throw badRequest('Company name is required.');
  const code = await nextEdgCode(req.ctx.tenantId, 'edg_customers', 'code', 'CUST');
  const row = await one(
    `INSERT INTO edg_customers (
       tenant_id, code, company_name, category, gstin, pan, industry, city, state,
       contact_person, contact_email, contact_mobile, zone_id, assigned_user_id, credit_terms, classification
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
    [req.ctx.tenantId, code, company_name, category, gstin || null, pan || null, industry || null, city || null, state || null, contact_person || null, contact_email || null, contact_mobile || null, zone_id || null, req.ctx.userId, credit_terms, classification],
  );
  await logEdgAudit(req.ctx, 'customer_created', 'customer', row!.id, { code, category });
  res.status(201).json({ data: row });
}));

/* =========================== CENTRAL PROJECT MASTER =========================== */
router.get('/projects', asyncHandler(async (req, res) => {
  const rows = await query<any>(
    `SELECT p.*, z.name AS zone_name, z.code AS zone_code,
            u.full_name AS owner_name, u.email AS owner_email,
            (SELECT json_agg(a.alias_name) FROM edg_project_aliases a WHERE a.project_id = p.id) AS aliases,
            (SELECT json_agg(json_build_object('id', pi.id, 'customer_id', pi.customer_id, 'company_name', c.company_name, 'role', pi.role, 'notes', pi.notes))
               FROM edg_project_intermediaries pi JOIN edg_customers c ON c.id = pi.customer_id
              WHERE pi.project_id = p.id) AS intermediaries,
            (SELECT COUNT(*)::int FROM edg_boqs b WHERE b.project_id = p.id) AS boq_count,
            (SELECT COUNT(*)::int FROM edg_enquiries e WHERE e.linked_project_id = p.id) AS enquiry_count,
            (SELECT COUNT(*)::int FROM edg_quotations q WHERE q.project_id = p.id) AS quotation_count
       FROM edg_projects p
       LEFT JOIN edg_zones z ON z.id = p.zone_id
       LEFT JOIN users u ON u.id = p.primary_owner_id
      WHERE p.tenant_id = $1
      ORDER BY p.created_at DESC`,
    [req.ctx.tenantId],
  );

  // Enforce cross-zone commercial confidentiality: other sales execs see ownership, NEVER value/pricing
  const sanitized = rows.map((p) => {
    const allowed = canSeeCommercials(req.ctx, p.primary_owner_id);
    return {
      ...p,
      estimated_value: allowed ? Number(p.estimated_value) : null,
      commercial_restricted: !allowed,
      aliases: p.aliases ?? [],
      intermediaries: p.intermediaries ?? [],
    };
  });
  res.json({ data: sanitized });
}));

router.post('/projects', asyncHandler(async (req, res) => {
  const { project_name, end_customer_id, end_customer_name, disclosure_status = 'disclosed', location, city, state, industry, project_type = 'Greenfield', estimated_value = 0, primary_owner_id, zone_id, alias_names } = req.body ?? {};
  if (!project_name) throw badRequest('Project name is required.');
  const code = await nextEdgCode(req.ctx.tenantId, 'edg_projects', 'project_code', 'PRJ', 6);
  const row = await one(
    `INSERT INTO edg_projects (
       tenant_id, project_code, project_name, end_customer_id, end_customer_name, disclosure_status,
       location, city, state, industry, project_type, estimated_value, primary_owner_id, zone_id,
       status, duplicate_verified, ownership_confirmed, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'pending_verification',false,$15,$16) RETURNING *`,
    [
      req.ctx.tenantId, code, project_name, end_customer_id || null, end_customer_name || null, disclosure_status,
      location || city || null, city || null, state || null, industry || null, project_type, Number(estimated_value || 0),
      primary_owner_id || req.ctx.userId, zone_id || null, Boolean(primary_owner_id && isManagerOrAbove(req.ctx)), req.ctx.userId,
    ],
  );
  if (Array.isArray(alias_names)) {
    for (const a of alias_names) {
      if (String(a).trim()) {
        await query('INSERT INTO edg_project_aliases (tenant_id, project_id, alias_name) VALUES ($1,$2,$3)', [req.ctx.tenantId, row!.id, String(a).trim()]);
      }
    }
  }
  await logEdgAudit(req.ctx, 'project_created', 'project', row!.id, { project_code: code });
  res.status(201).json({ data: row });
}));

router.post('/projects/:id/aliases', asyncHandler(async (req, res) => {
  const { alias_name } = req.body ?? {};
  if (!alias_name) throw badRequest('Alias name is required.');
  const row = await one(
    'INSERT INTO edg_project_aliases (tenant_id, project_id, alias_name) VALUES ($1,$2,$3) RETURNING *',
    [req.ctx.tenantId, req.params.id, String(alias_name).trim()],
  );
  res.status(201).json({ data: row });
}));

router.post('/projects/:id/intermediaries', asyncHandler(async (req, res) => {
  const { customer_id, role = 'dealer', notes } = req.body ?? {};
  if (!customer_id) throw badRequest('Customer/intermediary ID is required.');
  const row = await one(
    `INSERT INTO edg_project_intermediaries (tenant_id, project_id, customer_id, role, notes)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (project_id, customer_id, role) DO UPDATE SET notes = EXCLUDED.notes
     RETURNING *`,
    [req.ctx.tenantId, req.params.id, customer_id, role, notes || null],
  );
  await logEdgAudit(req.ctx, 'intermediary_linked', 'project', req.params.id, { customer_id, role });
  res.status(201).json({ data: row });
}));

router.post('/projects/:id/ownership-request', asyncHandler(async (req, res) => {
  const { request_type = 'reassignment', to_owner_id, reason } = req.body ?? {};
  if (!reason?.trim()) throw badRequest('Reason is mandatory for ownership requests.');
  const prj = await one<any>('SELECT * FROM edg_projects WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!prj) throw notFound('Project not found');
  const reqNo = await nextEdgCode(req.ctx.tenantId, 'edg_ownership_requests', 'request_no', 'OWN');
  const row = await one(
    `INSERT INTO edg_ownership_requests (
       tenant_id, request_no, project_id, request_type, from_owner_id, to_owner_id, zone_id, requested_by, reason, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending') RETURNING *`,
    [req.ctx.tenantId, reqNo, prj.id, request_type, prj.primary_owner_id, to_owner_id || req.ctx.userId, prj.zone_id, req.ctx.userId, reason.trim()],
  );
  const aprNo = await nextEdgCode(req.ctx.tenantId, 'edg_approvals', 'approval_no', 'APR');
  await query(
    `INSERT INTO edg_approvals (tenant_id, approval_no, approval_type, entity_type, entity_id, title, description, approver_role, requested_by, status)
     VALUES ($1,$2,'project_reassignment','ownership_request',$3,$4,$5,'National Sales Head',$6,'pending')`,
    [req.ctx.tenantId, aprNo, row!.id, `${request_type.replace('_', ' ')} – ${prj.project_code}`, reason.trim(), req.ctx.userId],
  );
  await logEdgAudit(req.ctx, 'ownership_requested', 'project', prj.id, { request_no: reqNo, request_type });
  res.status(201).json({ data: row });
}));

/* =========================== ENQUIRIES =========================== */
router.get('/enquiries', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT e.*, z.name AS zone_name, u.full_name AS owner_name,
            p.project_code, p.project_name AS linked_project_name,
            b.boq_no, b.status AS boq_status
       FROM edg_enquiries e
       LEFT JOIN edg_zones z ON z.id = e.zone_id
       LEFT JOIN users u ON u.id = e.sales_owner_id
       LEFT JOIN edg_projects p ON p.id = e.linked_project_id
       LEFT JOIN edg_boqs b ON b.id = e.boq_id
      WHERE e.tenant_id = $1
      ORDER BY e.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/enquiries', asyncHandler(async (req, res) => {
  const {
    enquiring_customer_id, enquiring_company_name, intermediary_type = 'direct_customer',
    contact_person, contact_email, contact_mobile, project_name, end_customer_name,
    disclosure_status = 'disclosed', project_location, product_category = 'Air Handling Units',
    source = 'direct_calling', estimated_value = 0, expected_closure_date, next_follow_up_at,
    requirement, zone_id,
  } = req.body ?? {};
  if (!enquiring_company_name || !contact_person || !requirement) {
    throw badRequest('Enquiring company, contact person, and customer requirement are mandatory.');
  }
  const enquiryNo = await nextEdgCode(req.ctx.tenantId, 'edg_enquiries', 'enquiry_no', 'ENQ-2026');
  const row = await one(
    `INSERT INTO edg_enquiries (
       tenant_id, enquiry_no, sales_owner_id, zone_id, enquiring_customer_id, enquiring_company_name,
       intermediary_type, contact_person, contact_email, contact_mobile, project_name, end_customer_name,
       disclosure_status, project_location, product_category, source, estimated_value,
       expected_closure_date, next_follow_up_at, requirement, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'new') RETURNING *`,
    [
      req.ctx.tenantId, enquiryNo, req.ctx.userId, zone_id || null, enquiring_customer_id || null,
      enquiring_company_name, intermediary_type, contact_person, contact_email || null, contact_mobile || null,
      project_name || null, disclosure_status === 'disclosed' ? (end_customer_name || null) : null,
      disclosure_status, project_location || null, product_category, source, Number(estimated_value || 0),
      expected_closure_date || null, next_follow_up_at || null, requirement,
    ],
  );
  await logEdgAudit(req.ctx, 'enquiry_created', 'enquiry', row!.id, { enquiry_no: enquiryNo, disclosure_status });
  res.status(201).json({ data: row });
}));

/* =========================== AI BOQ INTELLIGENCE =========================== */
router.get('/boqs/config', asyncHandler(async (req, res) => {
  const cfg = await getDupConfig(req.ctx.tenantId);
  res.json({ data: cfg });
}));

router.put('/boqs/config', asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.ctx)) throw forbidden('Only management/admin can update AI matching weights.');
  const { weights, thresholds, terminology } = req.body ?? {};
  const mergedWeights = { ...DEFAULT_BOQ_WEIGHTS, ...(weights ?? {}) };
  const mergedThresholds = { ...DEFAULT_BOQ_THRESHOLDS, ...(thresholds ?? {}) };
  const sum = Object.values(mergedWeights).reduce<number>((s, v) => s + Number(v || 0), 0);
  if (Math.abs(sum - 100) > 1) {
    throw badRequest(`Matching weights must total 100% (currently ${sum}%).`);
  }
  const row = await one(
    `INSERT INTO edg_duplicate_config (tenant_id, weights, thresholds, terminology, algorithm_version, updated_by, updated_at)
     VALUES ($1,$2::jsonb,$3::jsonb,$4::jsonb,'v1.1',$5,now())
     ON CONFLICT (tenant_id) DO UPDATE
       SET weights = EXCLUDED.weights, thresholds = EXCLUDED.thresholds,
           terminology = COALESCE(EXCLUDED.terminology, edg_duplicate_config.terminology),
           updated_by = EXCLUDED.updated_by, updated_at = now()
     RETURNING *`,
    [req.ctx.tenantId, JSON.stringify(mergedWeights), JSON.stringify(mergedThresholds), JSON.stringify(terminology ?? DEFAULT_TERMINOLOGY_RULES), req.ctx.userId],
  );
  await logEdgAudit(req.ctx, 'ai_weights_updated', 'duplicate_config', row!.id, { sum, weights: mergedWeights });
  res.json({ data: row });
}));

router.get('/boqs', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT b.*, z.name AS zone_name, u.full_name AS uploaded_by_name,
            p.project_code, p.project_name,
            (SELECT json_agg(bi ORDER BY bi.line_no) FROM edg_boq_items bi WHERE bi.boq_id = b.id) AS items,
            (SELECT COUNT(*)::int FROM edg_duplicate_matches dm WHERE dm.source_boq_id = b.id) AS match_count
       FROM edg_boqs b
       LEFT JOIN edg_zones z ON z.id = b.zone_id
       LEFT JOIN users u ON u.id = b.uploaded_by
       LEFT JOIN edg_projects p ON p.id = b.project_id
      WHERE b.tenant_id = $1
      ORDER BY b.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/boqs/upload', asyncHandler(async (req, res) => {
  const {
    file_name = 'Uploaded_BOQ.xlsx',
    file_type = 'xlsx',
    file_base64,
    raw_text = '',
    drawing_no,
    tender_no,
    rfq_no,
    project_name,
    end_customer,
    location,
    zone_id,
    enquiry_id,
    project_id,
    parent_boq_id,
    items: providedItems,
  } = req.body ?? {};

  const boqNo = await nextEdgCode(req.ctx.tenantId, 'edg_boqs', 'boq_no', 'BOQ', 6);
  let rawBuffer: Buffer | undefined;
  let parsedText = String(raw_text || '');
  let extractedItems: BoqExtractedItem[] = [];
  let extractedMeta: any = {};
  let failed = false;
  let procError: string | null = null;

  try {
    if (file_base64) {
      const cleanB64 = String(file_base64).includes(',') ? String(file_base64).split(',')[1] : String(file_base64);
      rawBuffer = Buffer.from(cleanB64, 'base64');
      if (/\.(xlsx|xls|csv)$/i.test(file_name) || ['xlsx', 'xls', 'csv'].includes(String(file_type).toLowerCase())) {
        const resParse = parseSpreadsheetBuffer(rawBuffer);
        parsedText = [resParse.rawText, parsedText].filter(Boolean).join('\n');
        extractedItems = resParse.items;
        extractedMeta = resParse.metadata;
      } else {
        const textDecode = rawBuffer.toString('utf8');
        const printable = /[\x20-\x7E\n\r\t]{8,}/.test(textDecode) ? textDecode : '';
        parsedText = [parsedText, printable].filter(Boolean).join('\n');
      }
    }
    if (Array.isArray(providedItems) && providedItems.length > 0) {
      extractedItems = providedItems.map((it: any, idx: number) => ({
        line_no: idx + 1,
        equipment_type: it.equipment_type || 'AHU',
        standardized_type: it.standardized_type || it.equipment_type || 'Air Handling Unit',
        model: it.model || null,
        tag_no: it.tag_no || null,
        description: it.description || `${it.equipment_type || 'AHU'} ${it.capacity || ''}`,
        quantity: Math.max(1, Number(it.quantity || 1)),
        capacity: it.capacity || null,
        capacity_cfm: it.capacity_cfm ? Number(it.capacity_cfm) : null,
        static_pressure: it.static_pressure || null,
        static_pressure_mmwc: it.static_pressure_mmwc ? Number(it.static_pressure_mmwc) : null,
        motor_rating: it.motor_rating || null,
        motor_hp: it.motor_hp ? Number(it.motor_hp) : null,
        moc: it.moc || null,
      }));
    } else if (extractedItems.length === 0 && parsedText.trim()) {
      const resParse = parseStructuredItemsFromText(parsedText);
      extractedItems = resParse.items;
      extractedMeta = resParse.metadata;
    }
  } catch (err: any) {
    failed = true;
    procError = err?.message ?? 'Document parsing failed — manual extraction review required.';
  }

  const fps = computeBoqFingerprints({ rawBuffer, rawText: parsedText, items: extractedItems });
  const finalDrawing = drawing_no || extractedMeta.drawing_no || null;
  const finalTender = tender_no || extractedMeta.tender_no || null;
  const finalRfq = rfq_no || extractedMeta.rfq_no || null;
  const finalProject = project_name || extractedMeta.project_name_extracted || null;
  const finalCustomer = end_customer || extractedMeta.end_customer_extracted || null;
  const finalLocation = location || extractedMeta.location_extracted || null;

  // Determine revision number if uploading against an existing BOQ or project
  let revision = 'R00';
  if (parent_boq_id || project_id) {
    const revRow = await one<{ c: number }>(
      'SELECT COUNT(*)::int AS c FROM edg_boqs WHERE tenant_id = $1 AND (parent_boq_id = $2 OR project_id = $3)',
      [req.ctx.tenantId, parent_boq_id || null, project_id || null],
    );
    revision = `R${String(revRow?.c ?? 0).padStart(2, '0')}`;
    if (project_id) {
      await query('UPDATE edg_boqs SET is_current = false WHERE tenant_id = $1 AND project_id = $2', [req.ctx.tenantId, project_id]);
    }
  }

  // Never silently mark failed extraction as a verified new project (Business Rule #39)
  let status = failed
    ? 'processing_failed'
    : extractedItems.length === 0
      ? 'review_required'
      : 'extraction_completed';

  const boq = await one<any>(
    `INSERT INTO edg_boqs (
       tenant_id, boq_no, project_id, enquiry_id, parent_boq_id, revision, is_current,
       file_name, file_type, file_size, file_hash, content_hash, technical_hash,
       drawing_no, tender_no, rfq_no, project_name_extracted, end_customer_extracted,
       location_extracted, raw_text, extracted_summary, status, processing_error,
       confidence_score, uploaded_by, zone_id
     ) VALUES ($1,$2,$3,$4,$5,$6,true,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22,$23,$24,$25)
     RETURNING *`,
    [
      req.ctx.tenantId, boqNo, project_id || null, enquiry_id || null, parent_boq_id || null, revision,
      file_name, String(file_type).toLowerCase(), rawBuffer?.length ?? parsedText.length,
      fps.file_hash, fps.content_hash, fps.technical_hash,
      finalDrawing, finalTender, finalRfq, finalProject, finalCustomer, finalLocation,
      parsedText.slice(0, 12000),
      JSON.stringify({
        total_lines: extractedItems.length,
        total_qty: extractedItems.reduce((s, i) => s + Number(i.quantity || 0), 0),
        primary_equipment: extractedItems[0]?.standardized_type ?? null,
        total_cfm: extractedItems.reduce((s, i) => s + Number(i.capacity_cfm || 0), 0),
      }),
      status, procError, failed ? 0 : extractedItems.length > 0 ? 92 : 45,
      req.ctx.userId, zone_id || null,
    ],
  );

  for (const it of extractedItems) {
    await query(
      `INSERT INTO edg_boq_items (
         tenant_id, boq_id, line_no, equipment_type, standardized_type, model, tag_no, description,
         quantity, capacity, capacity_cfm, static_pressure, static_pressure_mmwc, motor_rating, motor_hp, moc
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        req.ctx.tenantId, boq!.id, it.line_no, it.equipment_type, it.standardized_type, it.model ?? null,
        it.tag_no ?? null, it.description, it.quantity, it.capacity ?? null, it.capacity_cfm ?? null,
        it.static_pressure ?? null, it.static_pressure_mmwc ?? null, it.motor_rating ?? null, it.motor_hp ?? null, it.moc ?? null,
      ],
    );
  }

  // Run duplicate detection against ALL historical BOQs across ALL sales zones!
  const matchesCreated: any[] = [];
  if (!failed && extractedItems.length > 0) {
    const cfg = await getDupConfig(req.ctx.tenantId);
    const candidates = await query<any>(
      `SELECT b.*, p.project_code, p.project_name, p.primary_owner_id,
              (SELECT json_agg(bi ORDER BY bi.line_no) FROM edg_boq_items bi WHERE bi.boq_id = b.id) AS items,
              (SELECT json_agg(a.alias_name) FROM edg_project_aliases a WHERE a.project_id = b.project_id) AS aliases
         FROM edg_boqs b
         LEFT JOIN edg_projects p ON p.id = b.project_id
        WHERE b.tenant_id = $1 AND b.id <> $2`,
      [req.ctx.tenantId, boq!.id],
    );

    let highestScore = 0;
    for (const c of candidates) {
      if (project_id && c.project_id === project_id) continue; // skip same project revision
      const evaluation = evaluateDuplicateMatch(
        {
          file_hash: fps.file_hash,
          content_hash: fps.content_hash,
          technical_hash: fps.technical_hash,
          drawing_no: finalDrawing,
          tender_no: finalTender,
          rfq_no: finalRfq,
          project_name_extracted: finalProject,
          end_customer_extracted: finalCustomer,
          location_extracted: finalLocation,
          zone_id: zone_id || null,
          items: extractedItems,
        },
        {
          id: c.id,
          boq_no: c.boq_no,
          project_id: c.project_id,
          project_code: c.project_code,
          project_name: c.project_name,
          zone_id: c.zone_id,
          file_hash: c.file_hash,
          content_hash: c.content_hash,
          technical_hash: c.technical_hash,
          drawing_no: c.drawing_no,
          tender_no: c.tender_no,
          rfq_no: c.rfq_no,
          project_name_extracted: c.project_name_extracted,
          end_customer_extracted: c.end_customer_extracted,
          location_extracted: c.location_extracted,
          aliases: c.aliases ?? [],
          items: c.items ?? [],
        },
        cfg.weights,
        cfg.thresholds,
      );

      if (evaluation.similarity_score >= cfg.thresholds.possible) {
        highestScore = Math.max(highestScore, evaluation.similarity_score);
        const crossZone = Boolean(zone_id && c.zone_id && zone_id !== c.zone_id);
        const matchRow = await one(
          `INSERT INTO edg_duplicate_matches (
             tenant_id, source_boq_id, source_enquiry_id, candidate_boq_id, candidate_project_id,
             similarity_score, band, evidence_strength, cross_zone, parameter_scores,
             matching_evidence, conflicting_evidence, missing_info, line_item_diff, ai_explanation, status
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,$14::jsonb,$15,'pending')
           RETURNING *`,
          [
            req.ctx.tenantId, boq!.id, enquiry_id || null, c.id, c.project_id,
            evaluation.similarity_score, evaluation.band, evaluation.evidence_strength, crossZone,
            JSON.stringify(evaluation.parameter_scores), JSON.stringify(evaluation.matching_evidence),
            JSON.stringify(evaluation.conflicting_evidence), JSON.stringify(evaluation.missing_info),
            JSON.stringify(evaluation.line_item_diff), evaluation.ai_explanation,
          ],
        );
        matchesCreated.push(matchRow);
        if (c.primary_owner_id && evaluation.similarity_score >= cfg.thresholds.high) {
          await notifyUser(
            req.ctx.tenantId,
            c.primary_owner_id,
            `Potential Duplicate BOQ (${evaluation.similarity_score}%)`,
            `${boqNo} (${crossZone ? 'Cross-zone' : 'Same zone'}) matches your project ${c.project_code ?? c.boq_no}. Manager verification triggered.`,
            'warning',
          );
        }
      }
    }

    if (matchesCreated.length > 0) {
      status = highestScore >= cfg.thresholds.high ? 'potential_duplicate' : 'pending_approval';
      await query('UPDATE edg_boqs SET status = $1 WHERE id = $2', [status, boq!.id]);
      if (enquiry_id) {
        await query(`UPDATE edg_enquiries SET boq_id = $1, status = 'pending_verification' WHERE id = $2`, [boq!.id, enquiry_id]);
      }
    } else if (enquiry_id) {
      await query(`UPDATE edg_enquiries SET boq_id = $1 WHERE id = $2`, [boq!.id, enquiry_id]);
    }
  }

  await logEdgAudit(req.ctx, 'boq_uploaded', 'boq', boq!.id, {
    boq_no: boqNo,
    items_extracted: extractedItems.length,
    duplicates_found: matchesCreated.length,
    status,
  });

  res.status(201).json({
    data: {
      boq: { ...boq, status },
      items: extractedItems,
      matches: matchesCreated,
    },
  });
}));

/* =========================== DUPLICATE VERIFICATION =========================== */
router.get('/duplicates', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT dm.*,
            sb.boq_no AS source_boq_no, sb.file_name AS source_file_name, sb.revision AS source_revision,
            sz.name AS source_zone_name, su.full_name AS source_uploaded_by_name,
            cb.boq_no AS candidate_boq_no, cb.file_name AS candidate_file_name,
            cp.project_code AS candidate_project_code, cp.project_name AS candidate_project_name,
            cp.status AS candidate_project_status, cp.disclosure_status AS candidate_disclosure_status,
            cz.name AS candidate_zone_name, cu.full_name AS candidate_owner_name,
            ru.full_name AS reviewed_by_name
       FROM edg_duplicate_matches dm
       JOIN edg_boqs sb ON sb.id = dm.source_boq_id
       LEFT JOIN edg_zones sz ON sz.id = sb.zone_id
       LEFT JOIN users su ON su.id = sb.uploaded_by
       JOIN edg_boqs cb ON cb.id = dm.candidate_boq_id
       LEFT JOIN edg_projects cp ON cp.id = dm.candidate_project_id
       LEFT JOIN edg_zones cz ON cz.id = cp.zone_id
       LEFT JOIN users cu ON cu.id = cp.primary_owner_id
       LEFT JOIN users ru ON ru.id = dm.reviewed_by
      WHERE dm.tenant_id = $1
      ORDER BY dm.similarity_score DESC, dm.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/duplicates/:id/review', asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.ctx)) {
    throw forbidden('Only Sales Managers / National Sales Head / Admin can verify duplicate project matches.');
  }
  const { decision, remarks } = req.body ?? {};
  const allowedDecisions = ['confirmed_duplicate', 'rejected', 'separate_approved', 'info_requested', 'escalated', 'merged'];
  if (!allowedDecisions.includes(decision)) {
    throw badRequest('Invalid verification decision.');
  }
  if (!remarks || !String(remarks).trim()) {
    throw badRequest('Mandatory remarks are required for every verification decision.');
  }

  const updated = await withTransaction(async (client) => {
    const mRes = await client.query('SELECT * FROM edg_duplicate_matches WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
    const match = mRes.rows[0];
    if (!match) throw notFound('Duplicate match not found.');

    const uRes = await client.query(
      `UPDATE edg_duplicate_matches
          SET status = $1, reviewed_by = $2, review_remarks = $3, reviewed_at = now()
        WHERE id = $4 RETURNING *`,
      [decision, req.ctx.userId, String(remarks).trim(), match.id],
    );

    if (['confirmed_duplicate', 'merged', 'separate_approved'].includes(decision)) {
      await client.query(`UPDATE edg_boqs SET status = 'verified_duplicate', project_id = $1 WHERE id = $2`, [match.candidate_project_id, match.source_boq_id]);
      if (match.source_enquiry_id) {
        await client.query(`UPDATE edg_enquiries SET linked_project_id = $1, status = 'linked' WHERE id = $2`, [match.candidate_project_id, match.source_enquiry_id]);
      }
      if (match.candidate_project_id) {
        await client.query(`UPDATE edg_projects SET duplicate_verified = true WHERE id = $1`, [match.candidate_project_id]);
      }
    } else if (decision === 'rejected') {
      await client.query(`UPDATE edg_boqs SET status = 'verified_new' WHERE id = $1`, [match.source_boq_id]);
      if (match.source_enquiry_id) {
        await client.query(`UPDATE edg_enquiries SET status = 'approved_new' WHERE id = $1`, [match.source_enquiry_id]);
      }
    } else if (decision === 'escalated') {
      const aprNo = await nextEdgCode(req.ctx.tenantId, 'edg_approvals', 'approval_no', 'APR');
      await client.query(
        `INSERT INTO edg_approvals (tenant_id, approval_no, approval_type, entity_type, entity_id, title, description, approver_role, requested_by, status)
         VALUES ($1,$2,'cross_zone_ownership','duplicate_match',$3,'Escalated Ownership Dispute',$4,'National Sales Head',$5,'pending')`,
        [req.ctx.tenantId, aprNo, match.id, String(remarks).trim(), req.ctx.userId],
      );
    }

    return uRes.rows[0];
  });

  await logEdgAudit(req.ctx, `duplicate_${decision}`, 'duplicate_match', req.params.id, { remarks });
  res.json({ data: updated });
}));

/* =========================== OPPORTUNITIES =========================== */
const STAGE_PROB: Record<string, number> = {
  new_enquiry: 10,
  qualified: 20,
  technical_evaluation: 35,
  costing: 45,
  quotation_submitted: 60,
  negotiation: 75,
  final_approval: 90,
  order_won: 100,
  lost: 0,
  on_hold: 25,
  cancelled: 0,
};

router.get('/opportunities', asyncHandler(async (req, res) => {
  const rows = await query<any>(
    `SELECT o.*, p.project_code, p.project_name, c.company_name AS customer_name,
            z.name AS zone_name, u.full_name AS owner_name
       FROM edg_opportunities o
       LEFT JOIN edg_projects p ON p.id = o.project_id
       LEFT JOIN edg_customers c ON c.id = o.customer_id
       LEFT JOIN edg_zones z ON z.id = o.zone_id
       LEFT JOIN users u ON u.id = o.owner_id
      WHERE o.tenant_id = $1
      ORDER BY o.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({
    data: rows.map((o) => {
      const allowed = canSeeCommercials(req.ctx, o.owner_id);
      return { ...o, estimated_value: allowed ? Number(o.estimated_value) : null, commercial_restricted: !allowed };
    }),
  });
}));

router.patch('/opportunities/:id/stage', asyncHandler(async (req, res) => {
  const { stage, win_loss_reason } = req.body ?? {};
  if (!(stage in STAGE_PROB)) throw badRequest('Invalid opportunity stage.');
  const row = await one(
    `UPDATE edg_opportunities SET stage = $1, probability = $2, win_loss_reason = COALESCE($3, win_loss_reason), updated_at = now()
      WHERE id = $4 AND tenant_id = $5 RETURNING *`,
    [stage, STAGE_PROB[stage], win_loss_reason || null, req.params.id, req.ctx.tenantId],
  );
  if (!row) throw notFound('Opportunity not found.');
  res.json({ data: row });
}));

/* =========================== TECHNICAL EVALUATIONS =========================== */
router.get('/technical-evaluations', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT te.*, p.project_code, p.project_name, b.boq_no, u.full_name AS assigned_to_name, au.full_name AS approved_by_name
       FROM edg_technical_evaluations te
       JOIN edg_projects p ON p.id = te.project_id
       LEFT JOIN edg_boqs b ON b.id = te.boq_id
       LEFT JOIN users u ON u.id = te.assigned_to
       LEFT JOIN users au ON au.id = te.approved_by
      WHERE te.tenant_id = $1
      ORDER BY te.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/technical-evaluations/:id/decide', asyncHandler(async (req, res) => {
  const { status, remarks } = req.body ?? {};
  if (!['approved', 'revision_required', 'rejected'].includes(status)) throw badRequest('Invalid status.');
  const row = await one(
    `UPDATE edg_technical_evaluations
        SET status = $1, remarks = COALESCE($2, remarks),
            approved_by = CASE WHEN $1 = 'approved' THEN $3 ELSE approved_by END,
            approved_at = CASE WHEN $1 = 'approved' THEN now() ELSE approved_at END,
            updated_at = now()
      WHERE id = $4 AND tenant_id = $5 RETURNING *`,
    [status, remarks || null, req.ctx.userId, req.params.id, req.ctx.tenantId],
  );
  if (!row) throw notFound('Technical evaluation not found.');
  res.json({ data: row });
}));

/* =========================== COSTING & ESTIMATION =========================== */
router.get('/costings', asyncHandler(async (req, res) => {
  if (!canSeeCommercials(req.ctx, null) && req.ctx.roleCode === 'edg_sales_executive') {
    return res.json({ data: [], restricted: true });
  }
  const rows = await query(
    `SELECT cst.*, p.project_code, p.project_name, u.full_name AS created_by_name, au.full_name AS approved_by_name
       FROM edg_costings cst
       JOIN edg_projects p ON p.id = cst.project_id
       LEFT JOIN users u ON u.id = cst.created_by
       LEFT JOIN users au ON au.id = cst.approved_by
      WHERE cst.tenant_id = $1
      ORDER BY cst.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/costings', asyncHandler(async (req, res) => {
  const b = req.body ?? {};
  if (!b.project_id) throw badRequest('Project ID is required.');
  const raw_material = Number(b.raw_material || 0);
  const bought_out = Number(b.bought_out || 0);
  const motor_cost = Number(b.motor_cost || 0);
  const electrical_cost = Number(b.electrical_cost || 0);
  const labour = Number(b.labour || 0);
  const overhead = Number(b.overhead || 0);
  const engineering_cost = Number(b.engineering_cost || 0);
  const quality_cost = Number(b.quality_cost || 0);
  const packing = Number(b.packing || 0);
  const freight = Number(b.freight || 0);
  const installation = Number(b.installation || 0);
  const commissioning = Number(b.commissioning || 0);
  const warranty_provision = Number(b.warranty_provision || 0);
  const other_expenses = Number(b.other_expenses || 0);
  const total_cost = raw_material + bought_out + motor_cost + electrical_cost + labour + overhead + engineering_cost + quality_cost + packing + freight + installation + commissioning + warranty_provision + other_expenses;
  const target_margin_pct = Math.max(0, Math.min(80, Number(b.target_margin_pct ?? 20)));
  const min_margin_pct = Number(b.min_margin_pct ?? 15);
  const recommended_price = target_margin_pct < 100 ? Math.round(total_cost / (1 - target_margin_pct / 100)) : total_cost;
  const discount_pct = Math.max(0, Math.min(50, Number(b.discount_pct ?? 0)));
  const final_price_before_gst = Math.round(recommended_price * (1 - discount_pct / 100));
  const gst_pct = Number(b.gst_pct ?? 18);
  const final_price_with_gst = Math.round(final_price_before_gst * (1 + gst_pct / 100));
  const effective_margin_pct = final_price_before_gst > 0 ? Math.round(((final_price_before_gst - total_cost) / final_price_before_gst) * 1000) / 10 : 0;

  const costingNo = await nextEdgCode(req.ctx.tenantId, 'edg_costings', 'costing_no', 'CST-2026');
  const status = effective_margin_pct < min_margin_pct ? 'pending_approval' : 'draft';

  const row = await one(
    `INSERT INTO edg_costings (
       tenant_id, costing_no, project_id, opportunity_id, boq_id,
       raw_material, bought_out, motor_cost, electrical_cost, labour, overhead,
       engineering_cost, quality_cost, packing, freight, installation, commissioning,
       warranty_provision, other_expenses, total_cost, target_margin_pct, min_margin_pct,
       recommended_price, discount_pct, final_price_before_gst, gst_pct, final_price_with_gst,
       effective_margin_pct, status, created_by, remarks
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)
     RETURNING *`,
    [
      req.ctx.tenantId, costingNo, b.project_id, b.opportunity_id || null, b.boq_id || null,
      raw_material, bought_out, motor_cost, electrical_cost, labour, overhead,
      engineering_cost, quality_cost, packing, freight, installation, commissioning,
      warranty_provision, other_expenses, total_cost, target_margin_pct, min_margin_pct,
      recommended_price, discount_pct, final_price_before_gst, gst_pct, final_price_with_gst,
      effective_margin_pct, status, req.ctx.userId, b.remarks || null,
    ],
  );
  res.status(201).json({ data: row });
}));

router.post('/costings/:id/approve', asyncHandler(async (req, res) => {
  const row = await one(
    `UPDATE edg_costings SET status = 'approved', approved_by = $1, approved_at = now(), updated_at = now()
      WHERE id = $2 AND tenant_id = $3 RETURNING *`,
    [req.ctx.userId, req.params.id, req.ctx.tenantId],
  );
  if (!row) throw notFound('Costing not found.');
  res.json({ data: row });
}));

/* =========================== QUOTATIONS + MANDATORY BACKEND GATE =========================== */
async function evaluateQuotationGate(tenantId: string, projectId: string, costingId?: string | null) {
  const [prj, pendingDup, techOk, costing, pendingApr] = await Promise.all([
    one<any>('SELECT * FROM edg_projects WHERE id = $1 AND tenant_id = $2', [projectId, tenantId]),
    one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM edg_duplicate_matches dm
        WHERE dm.tenant_id = $1 AND dm.candidate_project_id = $2 AND dm.status = 'pending' AND dm.similarity_score >= 75`,
      [tenantId, projectId],
    ),
    one<any>(
      `SELECT id, status FROM edg_technical_evaluations WHERE tenant_id = $1 AND project_id = $2 AND status = 'approved' LIMIT 1`,
      [tenantId, projectId],
    ),
    costingId
      ? one<any>('SELECT * FROM edg_costings WHERE id = $1 AND tenant_id = $2', [costingId, tenantId])
      : one<any>(`SELECT * FROM edg_costings WHERE tenant_id = $1 AND project_id = $2 AND status = 'approved' ORDER BY created_at DESC LIMIT 1`, [tenantId, projectId]),
    one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM edg_approvals WHERE tenant_id = $1 AND entity_id = $2 AND status = 'pending'`,
      [tenantId, projectId],
    ),
  ]);

  const checks = {
    project_registered: Boolean(prj),
    duplicate_verified: Boolean(prj?.duplicate_verified) && (pendingDup?.c ?? 0) === 0,
    ownership_confirmed: Boolean(prj?.ownership_confirmed && prj?.primary_owner_id),
    tech_eval_approved: Boolean(techOk),
    costing_approved: Boolean(costing && costing.status === 'approved'),
    margin_within_limit: Boolean(costing && Number(costing.effective_margin_pct) >= Number(costing.min_margin_pct ?? 15)),
    approvals_completed: (pendingApr?.c ?? 0) === 0,
  };
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  return { checks, passed: failed.length === 0, failed, prj, costing };
}

router.get('/quotations', asyncHandler(async (req, res) => {
  const rows = await query<any>(
    `SELECT q.*, p.project_code, p.project_name, c.company_name AS customer_name,
            im.company_name AS intermediary_name, z.name AS zone_name, u.full_name AS owner_name
       FROM edg_quotations q
       JOIN edg_projects p ON p.id = q.project_id
       LEFT JOIN edg_customers c ON c.id = q.customer_id
       LEFT JOIN edg_customers im ON im.id = q.intermediary_id
       LEFT JOIN edg_zones z ON z.id = q.zone_id
       LEFT JOIN users u ON u.id = q.owner_id
      WHERE q.tenant_id = $1
      ORDER BY q.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({
    data: rows.map((q) => {
      const allowed = canSeeCommercials(req.ctx, q.owner_id);
      return {
        ...q,
        subtotal: allowed ? Number(q.subtotal) : null,
        total_amount: allowed ? Number(q.total_amount) : null,
        gross_margin_pct: allowed ? Number(q.gross_margin_pct) : null,
        commercial_restricted: !allowed,
      };
    }),
  });
}));

router.post('/quotations/validate-gate', asyncHandler(async (req, res) => {
  const { project_id, costing_id } = req.body ?? {};
  if (!project_id) throw badRequest('project_id is required.');
  const gate = await evaluateQuotationGate(req.ctx.tenantId, project_id, costing_id);
  res.json({ data: { checks: gate.checks, passed: gate.passed, failed: gate.failed } });
}));

router.post('/quotations', asyncHandler(async (req, res) => {
  const { project_id, customer_id, intermediary_id, costing_id, quotation_type = 'commercial', freight_charges = 0, installation_charges = 0, line_items = [], release_immediately = false } = req.body ?? {};
  if (!project_id) throw badRequest('Project is required.');

  const gate = await evaluateQuotationGate(req.ctx.tenantId, project_id, costing_id);
  if (release_immediately && !gate.passed) {
    throw badRequest(`Quotation release blocked by backend governance rules. Failed checks: ${gate.failed.join(', ').replace(/_/g, ' ')}`);
  }

  const zone = gate.prj?.zone_id ? await one<any>('SELECT code FROM edg_zones WHERE id = $1', [gate.prj.zone_id]) : null;
  const zoneCode = zone?.code ?? 'NORTH';
  const countRow = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_quotations WHERE tenant_id = $1', [req.ctx.tenantId]);
  const seq = String((countRow?.c ?? 0) + 125).padStart(6, '0');
  const quotationNo = `EDGE/${zoneCode}/2026-27/QTN/${seq}/R01`;

  const subtotal = Number(gate.costing?.final_price_before_gst ?? 0) || (Array.isArray(line_items) ? line_items.reduce((s: number, l: any) => s + Number(l.amount || 0), 0) : 0);
  const gstAmount = Math.round((subtotal + Number(freight_charges) + Number(installation_charges)) * 0.18);
  const totalAmount = subtotal + Number(freight_charges) + Number(installation_charges) + gstAmount;

  const row = await one(
    `INSERT INTO edg_quotations (
       tenant_id, quotation_no, revision, project_id, costing_id, customer_id, intermediary_id,
       owner_id, zone_id, quotation_type, subtotal, freight_charges, installation_charges,
       gst_amount, total_amount, gross_margin_pct, line_items, gate_checks, status, created_by, submitted_at
     ) VALUES ($1,$2,'R01',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,$18,$19,CASE WHEN $18 = 'submitted' THEN now() ELSE NULL END)
     RETURNING *`,
    [
      req.ctx.tenantId, quotationNo, project_id, gate.costing?.id ?? null, customer_id || null, intermediary_id || null,
      gate.prj?.primary_owner_id ?? req.ctx.userId, gate.prj?.zone_id ?? null, quotation_type,
      subtotal, Number(freight_charges), Number(installation_charges), gstAmount, totalAmount,
      Number(gate.costing?.effective_margin_pct ?? 0), JSON.stringify(line_items), JSON.stringify(gate.checks),
      release_immediately && gate.passed ? 'submitted' : 'draft', req.ctx.userId,
    ],
  );
  await logEdgAudit(req.ctx, 'quotation_created', 'quotation', row!.id, { quotation_no: quotationNo, gate_passed: gate.passed });
  res.status(201).json({ data: row });
}));

/* =========================== APPROVALS =========================== */
router.get('/approvals', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT a.*, ru.full_name AS requested_by_name, du.full_name AS decided_by_name
       FROM edg_approvals a
       LEFT JOIN users ru ON ru.id = a.requested_by
       LEFT JOIN users du ON du.id = a.decided_by
      WHERE a.tenant_id = $1
      ORDER BY CASE WHEN a.status = 'pending' THEN 0 ELSE 1 END, a.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/approvals/:id/decide', asyncHandler(async (req, res) => {
  const { decision, remarks } = req.body ?? {};
  if (!['approved', 'rejected', 'escalated'].includes(decision)) throw badRequest('Invalid decision.');
  if (decision === 'rejected' && !String(remarks || '').trim()) {
    throw badRequest('Rejection reason is mandatory.');
  }
  const row = await one(
    `UPDATE edg_approvals
        SET status = $1,
            remarks = $2,
            rejection_reason = CASE WHEN $1 = 'rejected' THEN $2 ELSE rejection_reason END,
            decided_by = $3,
            decided_at = now()
      WHERE id = $4 AND tenant_id = $5 RETURNING *`,
    [decision, remarks || null, req.ctx.userId, req.params.id, req.ctx.tenantId],
  );
  if (!row) throw notFound('Approval not found.');
  await logEdgAudit(req.ctx, `approval_${decision}`, 'approval', row.id, { remarks });
  res.json({ data: row });
}));

/* =========================== SALES ORDERS & ERP INTEGRATION =========================== */
router.get('/sales-orders', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT so.*, p.project_code, p.project_name, c.company_name AS customer_name, z.name AS zone_name, u.full_name AS owner_name
       FROM edg_sales_orders so
       JOIN edg_projects p ON p.id = so.project_id
       LEFT JOIN edg_customers c ON c.id = so.customer_id
       LEFT JOIN edg_zones z ON z.id = so.zone_id
       LEFT JOIN users u ON u.id = so.owner_id
      WHERE so.tenant_id = $1
      ORDER BY so.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.get('/erp-sync', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT l.*, so.so_no, so.erp_order_ref, so.order_value, p.project_code
       FROM edg_erp_sync_logs l
       LEFT JOIN edg_sales_orders so ON so.id = l.sales_order_id
       LEFT JOIN edg_projects p ON p.id = so.project_id
      WHERE l.tenant_id = $1
      ORDER BY l.last_attempt_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/erp-sync/:id/retry', asyncHandler(async (req, res) => {
  const log = await one<any>('SELECT * FROM edg_erp_sync_logs WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!log) throw notFound('ERP sync log not found.');
  const updated = await one(
    `UPDATE edg_erp_sync_logs
        SET erp_status = 'synced',
            error_message = NULL,
            retry_count = retry_count + 1,
            last_attempt_at = now(),
            erp_snapshot = erp_snapshot || '{"dispatch_status":"Dispatched","qc_status":"Passed","last_retried":"ok"}'::jsonb
      WHERE id = $1 RETURNING *`,
    [log.id],
  );
  await logEdgAudit(req.ctx, 'erp_sync_retried', 'erp_sync', log.id, { tx_ref: log.tx_ref });
  res.json({ data: updated });
}));

/* =========================== INSTALLATION, ASSETS, SERVICE & AMC =========================== */
router.get('/after-sales', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const [installations, assets, tickets, amcs] = await Promise.all([
    query(
      `SELECT i.*, p.project_code, p.project_name, c.company_name AS customer_name, so.so_no
         FROM edg_installations i JOIN edg_projects p ON p.id = i.project_id
         LEFT JOIN edg_customers c ON c.id = i.customer_id LEFT JOIN edg_sales_orders so ON so.id = i.sales_order_id
        WHERE i.tenant_id = $1 ORDER BY i.created_at DESC`,
      [tid],
    ),
    query(
      `SELECT a.*, p.project_code, c.company_name AS customer_name
         FROM edg_installed_assets a LEFT JOIN edg_projects p ON p.id = a.project_id
         LEFT JOIN edg_customers c ON c.id = a.customer_id
        WHERE a.tenant_id = $1 ORDER BY a.created_at DESC`,
      [tid],
    ),
    query(
      `SELECT t.*, p.project_code, c.company_name AS customer_name, a.serial_no, u.full_name AS assigned_to_name
         FROM edg_service_tickets t LEFT JOIN edg_projects p ON p.id = t.project_id
         LEFT JOIN edg_customers c ON c.id = t.customer_id LEFT JOIN edg_installed_assets a ON a.id = t.asset_id
         LEFT JOIN users u ON u.id = t.assigned_to
        WHERE t.tenant_id = $1 ORDER BY t.created_at DESC`,
      [tid],
    ),
    query(
      `SELECT m.*, p.project_code, c.company_name AS customer_name
         FROM edg_amc_contracts m LEFT JOIN edg_projects p ON p.id = m.project_id
         LEFT JOIN edg_customers c ON c.id = m.customer_id
        WHERE m.tenant_id = $1 ORDER BY m.end_date ASC`,
      [tid],
    ),
  ]);
  res.json({ data: { installations, assets, tickets, amcs } });
}));

/* =========================== SALES TARGETS & CREDIT ALLOCATION (<=100% CAP) =========================== */
router.get('/targets-contributions', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const [targets, contributions] = await Promise.all([
    query(
      `SELECT st.*, z.code AS zone_code, z.name AS zone_name, u.full_name AS user_name
         FROM edg_sales_targets st
         LEFT JOIN edg_zones z ON z.id = st.zone_id
         LEFT JOIN users u ON u.id = st.user_id
        WHERE st.tenant_id = $1 ORDER BY z.name`,
      [tid],
    ),
    query(
      `SELECT sc.*, p.project_code, p.project_name, so.so_no, so.order_value,
              u.full_name AS user_name, z.name AS zone_name
         FROM edg_sales_contributions sc
         JOIN edg_projects p ON p.id = sc.project_id
         LEFT JOIN edg_sales_orders so ON so.id = sc.sales_order_id
         LEFT JOIN users u ON u.id = sc.user_id
         LEFT JOIN edg_zones z ON z.id = sc.zone_id
        WHERE sc.tenant_id = $1 ORDER BY p.project_code, sc.share_pct DESC`,
      [tid],
    ),
  ]);
  res.json({ data: { targets, contributions } });
}));

router.post('/contributions', asyncHandler(async (req, res) => {
  const { project_id, sales_order_id, user_id, zone_id, contribution_role = 'supporting_zone', share_pct, order_value = 5000000 } = req.body ?? {};
  const pct = Number(share_pct || 0);
  if (!project_id || pct <= 0 || pct > 100) throw badRequest('Valid project and share_pct (1–100) are required.');
  const existingSum = await one<{ total: number }>(
    'SELECT COALESCE(SUM(share_pct), 0)::float AS total FROM edg_sales_contributions WHERE tenant_id = $1 AND project_id = $2',
    [req.ctx.tenantId, project_id],
  );
  if ((existingSum?.total ?? 0) + pct > 100) {
    throw badRequest(`Total sales credit allocation cannot exceed 100% (currently ${existingSum?.total ?? 0}%, attempted +${pct}%).`);
  }
  const creditAmount = Math.round((Number(order_value) * pct) / 100);
  const row = await one(
    `INSERT INTO edg_sales_contributions (tenant_id, project_id, sales_order_id, user_id, zone_id, contribution_role, share_pct, credit_amount, approved, approved_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [req.ctx.tenantId, project_id, sales_order_id || null, user_id || req.ctx.userId, zone_id || null, contribution_role, pct, creditAmount, isManagerOrAbove(req.ctx), isManagerOrAbove(req.ctx) ? req.ctx.userId : null],
  );
  res.status(201).json({ data: row });
}));

/* =========================== AUDIT LOGS =========================== */
router.get('/audit-logs', asyncHandler(async (req, res) => {
  const rows = await query(
    'SELECT * FROM edg_audit_logs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100',
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

export default router;
