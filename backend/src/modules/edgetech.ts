import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { asyncHandler, badRequest, forbidden, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { recordAudit, notify } from '../core/audit';
import {
  calculateEdgetechCosting,
  compareBoqWithCandidate,
  DEFAULT_BOQ_THRESHOLDS,
  DEFAULT_BOQ_WEIGHTS,
  DEFAULT_TERMINOLOGY_MAP,
  EDGETECH_PRODUCT_CATEGORIES,
  generateBoqFingerprints,
  normalizeEquipmentType,
  parseBoqFromSpreadsheet,
  parseBoqFromText,
  type BoqHeaderMeta,
  type BoqThresholds,
  type BoqWeights,
  type ParsedBoqItem,
} from '../core/edgetechBoqEngine';

import projectFlowLifecycle from './projectFlowLifecycle';
import d365BcRoutes from './d365Bc';
import pfWorkspaceRoutes from './pfWorkspace';
import edgetechScopeRoutes from './edgetechScope';

const router = Router();
router.use(authenticate);

/**
 * Strict tenant isolation gate: Project Flow / Edgetech suite is enabled ONLY
 * for tenants with the "project_flow" module selected, tenant code 'EDG',
 * or settings.features.project_flow / edgetech_suite = true.
 */
const requireEdgetechTenant = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  if (req.ctx.tenantCode === 'EDG' || (req.ctx.entitlements ?? []).includes('project_flow')) {
    return next();
  }
  const t = await one<{ settings: Record<string, any> }>('SELECT settings FROM tenants WHERE id = $1', [req.ctx.tenantId]);
  if (t?.settings?.features?.project_flow === true || t?.settings?.features?.edgetech_suite === true) {
    return next();
  }
  throw forbidden('Project Flow module is not enabled for this workspace.');
});

router.use(requireEdgetechTenant);
router.use('/', projectFlowLifecycle);
router.use('/', edgetechScopeRoutes);
router.use('/d365-bc', d365BcRoutes);
router.use('/workspace', pfWorkspaceRoutes);

const MANAGER_ROLES = new Set([
  'tenant_admin',
  'platform_admin',
  'national_sales_head',
  'regional_sales_manager',
]);

const COMMERCIAL_ROLES = new Set([
  'tenant_admin',
  'platform_admin',
  'national_sales_head',
  'regional_sales_manager',
  'costing_manager',
  'finance_head',
]);

function isManagerRole(roleCode: string, isPlatformAdmin: boolean): boolean {
  return isPlatformAdmin || MANAGER_ROLES.has(roleCode);
}

function canViewCommercial(roleCode: string, isPlatformAdmin: boolean): boolean {
  return isPlatformAdmin || COMMERCIAL_ROLES.has(roleCode);
}

async function getTenantAiConfig(tenantId: string) {
  const row = await one<{
    algorithm_version: string;
    weights: BoqWeights;
    thresholds: BoqThresholds;
    terminology_map: Record<string, string>;
    require_manager_verification_above: number;
    hold_quotation_above: number;
    updated_by_name: string | null;
    updated_at: string;
  }>('SELECT * FROM edg_ai_config WHERE tenant_id = $1', [tenantId]);
  return {
    algorithm_version: row?.algorithm_version ?? 'v2.4-weighted-semantic',
    weights: { ...DEFAULT_BOQ_WEIGHTS, ...(row?.weights ?? {}) },
    thresholds: { ...DEFAULT_BOQ_THRESHOLDS, ...(row?.thresholds ?? {}) },
    terminology_map: { ...DEFAULT_TERMINOLOGY_MAP, ...(row?.terminology_map ?? {}) },
    require_manager_verification_above: row?.require_manager_verification_above ?? 75,
    hold_quotation_above: row?.hold_quotation_above ?? 90,
    updated_by_name: row?.updated_by_name ?? null,
    updated_at: row?.updated_at ?? null,
  };
}

async function nextEdgCode(tenantId: string, table: string, col: string, prefix: string, pad = 6): Promise<string> {
  const res = await one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM ${table} WHERE tenant_id = $1`, [tenantId]);
  let n = (res?.c ?? 0) + 1;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = `${prefix}${String(n).padStart(pad, '0')}`;
    const exists = await one<{ ok: number }>(
      `SELECT 1 AS ok FROM ${table} WHERE tenant_id = $1 AND ${col} = $2 LIMIT 1`,
      [tenantId, candidate],
    );
    if (!exists) return candidate;
    n += 1;
  }
  return `${prefix}${Date.now().toString().slice(-pad)}`;
}

/* =====================================================================
 * 1. DASHBOARDS (Sales Executive, National Sales Head, AI Intelligence)
 * ===================================================================== */
router.get('/dashboards', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const [zones, projects, enquiries, boqs, matches, quotes, orders, approvals, tickets, amcs, activities, contribs] = await Promise.all([
    query('SELECT * FROM edg_zones WHERE tenant_id = $1 ORDER BY annual_target DESC', [tid]),
    query('SELECT id, project_code, zone_code, status, estimated_value, primary_owner_id, duplicate_verified, technical_approved, costing_approved FROM edg_projects WHERE tenant_id = $1', [tid]),
    query('SELECT id, pipeline_stage, probability, estimated_value, next_follow_up, verification_status FROM edg_enquiries WHERE tenant_id = $1', [tid]),
    query('SELECT id, processing_status, revision, extraction_accuracy_pct, zone_code FROM edg_boq_documents WHERE tenant_id = $1', [tid]),
    query('SELECT id, severity, status, similarity_score, source_boq_id, matched_boq_id FROM edg_duplicate_matches WHERE tenant_id = $1', [tid]),
    query('SELECT id, status, grand_total, gross_margin_pct, zone_code FROM edg_quotations WHERE tenant_id = $1', [tid]),
    query('SELECT id, order_value, gst_value, advance_paid, outstanding_amount, erp_sync_status, zone_code FROM edg_sales_orders WHERE tenant_id = $1', [tid]),
    query('SELECT id, status, approval_type FROM edg_approvals WHERE tenant_id = $1', [tid]),
    query('SELECT id, status, priority FROM edg_service_tickets WHERE tenant_id = $1', [tid]),
    query('SELECT id, status, contract_value FROM edg_amc_contracts WHERE tenant_id = $1', [tid]),
    query('SELECT id, next_follow_up FROM edg_activities WHERE tenant_id = $1', [tid]),
    query('SELECT id, credit_value, zone_code FROM edg_sales_contributions WHERE tenant_id = $1', [tid]),
  ]);

  const totalTarget = zones.reduce((s, z: any) => s + Number(z.annual_target || 0), 0);
  const totalAchieved = zones.reduce((s, z: any) => s + Number(z.achieved_value || 0), 0);
  const pipelineValue = enquiries
    .filter((e: any) => !['order_won', 'lost', 'cancelled'].includes(e.pipeline_stage))
    .reduce((s, e: any) => s + Number(e.estimated_value || 0), 0);
  const weightedPipeline = enquiries
    .filter((e: any) => !['order_won', 'lost', 'cancelled'].includes(e.pipeline_stage))
    .reduce((s, e: any) => s + Number(e.estimated_value || 0) * (Number(e.probability || 0) / 100), 0);

  const avgMargin = quotes.length
    ? Number((quotes.reduce((s, q: any) => s + Number(q.gross_margin_pct || 0), 0) / quotes.length).toFixed(1))
    : 0;
  const avgAccuracy = boqs.length
    ? Number((boqs.reduce((s, b: any) => s + Number(b.extraction_accuracy_pct || 94), 0) / boqs.length).toFixed(1))
    : 94.0;

  const boqById = new Map<string, any>();
  for (const b of boqs as any[]) boqById.set(b.id, b);
  const crossZonePairs: Record<string, number> = {};
  for (const m of matches as any[]) {
    const src = boqById.get(m.source_boq_id);
    const tgt = boqById.get(m.matched_boq_id);
    if (src && tgt && src.zone_code !== tgt.zone_code) {
      const pair = [src.zone_code, tgt.zone_code].sort().join(' ↔ ');
      crossZonePairs[pair] = (crossZonePairs[pair] ?? 0) + 1;
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const todaysFollowUps = activities.filter((a: any) => String(a.next_follow_up ?? '').slice(0, 10) <= today).length;

  res.json({
    data: {
      sales_executive: {
        active_opportunities: enquiries.filter((e: any) => !['order_won', 'lost', 'cancelled'].includes(e.pipeline_stage)).length,
        pipeline_value: pipelineValue,
        todays_follow_ups: Math.max(todaysFollowUps, enquiries.filter((e: any) => String(e.next_follow_up ?? '').slice(0, 10) <= today).length),
        pending_quotations: quotes.filter((q: any) => ['draft', 'pending_approval'].includes(q.status)).length,
        duplicate_alerts: matches.filter((m: any) => m.status === 'pending').length,
        orders_won: enquiries.filter((e: any) => e.pipeline_stage === 'order_won').length,
        sales_target: totalTarget,
        sales_achieved: totalAchieved,
        achievement_pct: totalTarget > 0 ? Math.round((totalAchieved / totalTarget) * 100) : 0,
      },
      national_sales_head: {
        total_target: totalTarget,
        total_achieved: totalAchieved,
        achievement_pct: totalTarget > 0 ? Math.round((totalAchieved / totalTarget) * 100) : 0,
        order_booking_value: orders.reduce((s, o: any) => s + Number(o.order_value || 0), 0),
        outstanding_payments: orders.reduce((s, o: any) => s + Number(o.outstanding_amount || 0), 0),
        pipeline_value: pipelineValue,
        weighted_pipeline: Math.round(weightedPipeline),
        gross_margin_pct: avgMargin,
        pending_approvals: approvals.filter((a: any) => a.status === 'pending').length,
        open_service_tickets: tickets.filter((t: any) => !['resolved', 'closed'].includes(t.status)).length,
        amc_renewal_due: amcs.filter((a: any) => a.status === 'renewal_due').length,
        duplicate_alerts: matches.filter((m: any) => m.status === 'pending').length,
        total_projects: projects.length,
        zone_performance: zones.map((z: any) => ({
          code: z.code,
          name: z.name,
          regional_manager_name: z.regional_manager_name,
          branch_office: z.branch_office,
          annual_target: Number(z.annual_target || 0),
          achieved_value: Number(z.achieved_value || 0),
          achievement_pct: Number(z.annual_target || 0) > 0 ? Math.round((Number(z.achieved_value || 0) / Number(z.annual_target)) * 100) : 0,
        })),
        contributions_count: contribs.length,
      },
      ai_intelligence: {
        boqs_uploaded: boqs.length,
        boqs_processed: boqs.filter((b: any) => !['uploaded', 'queued', 'processing', 'processing_failed'].includes(b.processing_status)).length,
        boqs_awaiting: boqs.filter((b: any) => ['uploaded', 'queued', 'processing'].includes(b.processing_status)).length,
        boqs_failed: boqs.filter((b: any) => b.processing_status === 'processing_failed').length,
        potential_duplicates: matches.length,
        pending_verification: matches.filter((m: any) => m.status === 'pending').length,
        confirmed_duplicates: matches.filter((m: any) => ['confirmed_duplicate', 'linked', 'merged'].includes(m.status)).length,
        rejected_matches: matches.filter((m: any) => m.status === 'rejected').length,
        revisions_tracked: boqs.filter((b: any) => b.revision !== 'R00').length,
        avg_extraction_accuracy: avgAccuracy,
        false_positive_rate: matches.length
          ? Math.round((matches.filter((m: any) => m.status === 'rejected').length / matches.length) * 100)
          : 0,
        cross_zone_alerts: Object.entries(crossZonePairs).map(([pair, count]) => ({ pair, count })),
      },
      product_categories: EDGETECH_PRODUCT_CATEGORIES,
    },
  });
}));

/* =====================================================================
 * 2. ZONES, TERRITORIES & INTERMEDIARIES
 * ===================================================================== */
router.get('/zones', asyncHandler(async (req, res) => {
  const [zones, territories] = await Promise.all([
    query('SELECT * FROM edg_zones WHERE tenant_id = $1 ORDER BY name ASC', [req.ctx.tenantId]),
    query('SELECT t.*, z.code AS zone_code, z.name AS zone_name FROM edg_territories t JOIN edg_zones z ON z.id = t.zone_id WHERE t.tenant_id = $1 ORDER BY z.code, t.state, t.city', [req.ctx.tenantId]),
  ]);
  res.json({ data: { zones, territories } });
}));

router.post('/zones', asyncHandler(async (req, res) => {
  if (!isManagerRole(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only administrators or sales leadership can manage zones.');
  }
  const schema = z.object({
    code: z.string().trim().min(2).max(20).transform((s) => s.toUpperCase().replace(/[^A-Z0-9_]/g, '')),
    name: z.string().trim().min(2).max(100),
    regional_manager_name: z.string().trim().max(120).optional().nullable(),
    states_covered: z.array(z.string().trim()).optional().default([]),
    branch_office: z.string().trim().max(120).optional().nullable(),
    product_responsibility: z.array(z.string().trim()).optional().default([]),
    annual_target: z.number().min(0).optional().default(0),
    is_active: z.boolean().optional().default(true),
  });
  const body = schema.parse(req.body);
  const row = await one(
    `INSERT INTO edg_zones (tenant_id, code, name, regional_manager_name, states_covered, branch_office, product_responsibility, annual_target, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (tenant_id, code) DO UPDATE SET
       name = EXCLUDED.name,
       regional_manager_name = EXCLUDED.regional_manager_name,
       states_covered = EXCLUDED.states_covered,
       branch_office = EXCLUDED.branch_office,
       product_responsibility = EXCLUDED.product_responsibility,
       annual_target = EXCLUDED.annual_target,
       is_active = EXCLUDED.is_active,
       updated_at = now()
     RETURNING *`,
    [req.ctx.tenantId, body.code, body.name, body.regional_manager_name ?? null, body.states_covered, body.branch_office ?? null, body.product_responsibility, body.annual_target, body.is_active],
  );
  await recordAudit({ tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'edg_zone', entityId: row?.id, action: 'zone.save', changes: row });
  res.status(201).json({ data: row });
}));

router.post('/territories', asyncHandler(async (req, res) => {
  if (!isManagerRole(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only administrators or sales leadership can manage territories.');
  }
  const schema = z.object({
    zone_id: z.string().uuid(),
    country: z.string().trim().default('India'),
    state: z.string().trim().min(2),
    city: z.string().trim().min(2),
    district: z.string().trim().optional().nullable(),
    industrial_area: z.string().trim().optional().nullable(),
    assigned_user_name: z.string().trim().optional().nullable(),
  });
  const body = schema.parse(req.body);
  const zone = await one('SELECT id FROM edg_zones WHERE id = $1 AND tenant_id = $2', [body.zone_id, req.ctx.tenantId]);
  if (!zone) throw badRequest('Zone not found in this workspace.');
  const row = await one(
    `INSERT INTO edg_territories (tenant_id, zone_id, country, state, city, district, industrial_area, assigned_user_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [req.ctx.tenantId, body.zone_id, body.country, body.state, body.city, body.district ?? null, body.industrial_area ?? null, body.assigned_user_name ?? null],
  );
  res.status(201).json({ data: row });
}));

router.get('/intermediaries', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM edg_intermediaries WHERE tenant_id = $1 ORDER BY created_at DESC', [req.ctx.tenantId]);
  res.json({ data: rows });
}));

router.post('/intermediaries', asyncHandler(async (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(160),
    category: z.enum(['direct_customer', 'end_customer', 'dealer', 'distributor', 'consultant', 'contractor', 'epc', 'channel_partner', 'oem', 'government']),
    gstin: z.string().trim().max(20).optional().nullable(),
    industry: z.string().trim().max(100).optional().nullable(),
    city: z.string().trim().max(80).optional().nullable(),
    state: z.string().trim().max(80).optional().nullable(),
    zone_code: z.string().trim().default('NORTH'),
    contact_person: z.string().trim().max(120).optional().nullable(),
    email: z.string().trim().email().optional().or(z.literal('')).nullable(),
    mobile: z.string().trim().max(30).optional().nullable(),
    credit_terms: z.string().trim().max(80).optional().default('30 days net'),
    classification: z.string().trim().max(10).optional().default('B'),
  });
  const body = schema.parse(req.body);
  const code = await nextEdgCode(req.ctx.tenantId, 'edg_intermediaries', 'code', 'INT-', 4);
  const row = await one(
    `INSERT INTO edg_intermediaries (tenant_id, code, name, category, gstin, industry, city, state, zone_code, contact_person, email, mobile, credit_terms, classification, owner_user_id, owner_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
    [req.ctx.tenantId, code, body.name, body.category, body.gstin ?? null, body.industry ?? null, body.city ?? null, body.state ?? null, body.zone_code, body.contact_person ?? null, body.email || null, body.mobile ?? null, body.credit_terms, body.classification, req.ctx.userId, req.ctx.userName],
  );
  res.status(201).json({ data: row });
}));

/* =====================================================================
 * 3. CENTRALIZED PROJECT MASTER (with cross-zone confidentiality)
 * ===================================================================== */
router.get('/projects', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const allowCommercial = canViewCommercial(req.ctx.roleCode, req.ctx.isPlatformAdmin);
  const [projects, aliases, links, team, history, requests] = await Promise.all([
    query('SELECT * FROM edg_projects WHERE tenant_id = $1 ORDER BY created_at DESC', [tid]),
    query('SELECT * FROM edg_project_aliases WHERE tenant_id = $1 ORDER BY created_at ASC', [tid]),
    query('SELECT * FROM edg_project_intermediaries WHERE tenant_id = $1 ORDER BY created_at ASC', [tid]),
    query('SELECT * FROM edg_project_team WHERE tenant_id = $1 ORDER BY created_at ASC', [tid]),
    query('SELECT * FROM edg_project_assignments WHERE tenant_id = $1 ORDER BY created_at DESC', [tid]),
    query('SELECT * FROM edg_ownership_requests WHERE tenant_id = $1 ORDER BY created_at DESC', [tid]),
  ]);

  const enriched = projects.map((p: any) => {
    const pTeam = team.filter((t: any) => t.project_id === p.id);
    const isOwnerOrMember =
      p.primary_owner_id === req.ctx.userId ||
      pTeam.some((t: any) => t.user_id === req.ctx.userId);
    const restricted = !allowCommercial && !isOwnerOrMember;
    return {
      ...p,
      estimated_value: restricted ? null : Number(p.estimated_value || 0),
      end_customer_name: restricted && p.disclosure_status !== 'disclosed' ? 'Confidential' : p.end_customer_name,
      commercial_restricted: restricted,
      aliases: aliases.filter((a: any) => a.project_id === p.id),
      intermediaries: links.filter((l: any) => l.project_id === p.id),
      team: pTeam,
      history: history.filter((h: any) => h.project_id === p.id),
    };
  });

  res.json({ data: { projects: enriched, ownership_requests: requests } });
}));

router.post('/projects', asyncHandler(async (req, res) => {
  const schema = z.object({
    project_name: z.string().trim().min(2).max(160),
    end_customer_name: z.string().trim().max(160).optional().nullable(),
    disclosure_status: z.enum(['disclosed', 'not_disclosed', 'confidential', 'awaiting_confirmation', 'not_known']).default('disclosed'),
    location: z.string().trim().max(140).optional().nullable(),
    industry: z.string().trim().max(100).optional().nullable(),
    project_type: z.string().trim().max(60).default('Greenfield'),
    project_phase: z.string().trim().max(60).default('Phase I'),
    estimated_value: z.number().min(0).default(0),
    zone_code: z.string().trim().default('NORTH'),
    primary_owner_name: z.string().trim().max(120).optional(),
    notes: z.string().max(2000).optional().nullable(),
  });
  const body = schema.parse(req.body);
  const projectCode = await nextEdgCode(req.ctx.tenantId, 'edg_projects', 'project_code', 'PRJ-', 6);
  const row = await one(
    `INSERT INTO edg_projects (
       tenant_id, project_code, project_name, end_customer_name, disclosure_status,
       location, industry, project_type, project_phase, estimated_value,
       primary_owner_id, primary_owner_name, zone_code, status, notes
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'registered',$14) RETURNING *`,
    [
      req.ctx.tenantId, projectCode, body.project_name,
      body.disclosure_status === 'disclosed' ? (body.end_customer_name ?? null) : null,
      body.disclosure_status, body.location ?? null, body.industry ?? null,
      body.project_type, body.project_phase, body.estimated_value,
      req.ctx.userId, body.primary_owner_name || req.ctx.userName, body.zone_code, body.notes ?? null,
    ],
  );
  await query(
    `INSERT INTO edg_project_assignments (tenant_id, project_id, to_owner_id, to_owner_name, to_zone_code, action, reason, decided_by_name)
     VALUES ($1,$2,$3,$4,$5,'initial_registration','New project registered in Central Project Master.',$6)`,
    [req.ctx.tenantId, row!.id, req.ctx.userId, body.primary_owner_name || req.ctx.userName, body.zone_code, req.ctx.userName],
  );
  await recordAudit({ tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'edg_project', entityId: row?.id, action: 'project.create', changes: row });
  res.status(201).json({ data: row });
}));

router.post('/projects/:id/aliases', asyncHandler(async (req, res) => {
  const { alias_name } = z.object({ alias_name: z.string().trim().min(2).max(140) }).parse(req.body);
  const prj = await one('SELECT id FROM edg_projects WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!prj) throw notFound('Project not found.');
  const row = await one(
    `INSERT INTO edg_project_aliases (tenant_id, project_id, alias_name, added_by_name)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [req.ctx.tenantId, prj.id, alias_name, req.ctx.userName],
  );
  res.status(201).json({ data: row });
}));

router.post('/projects/:id/intermediaries', asyncHandler(async (req, res) => {
  const body = z.object({
    intermediary_id: z.string().uuid().optional().nullable(),
    intermediary_name: z.string().trim().min(2).max(160),
    role_type: z.string().trim().min(2).max(60),
  }).parse(req.body);
  const prj = await one('SELECT id FROM edg_projects WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!prj) throw notFound('Project not found.');
  const row = await one(
    `INSERT INTO edg_project_intermediaries (tenant_id, project_id, intermediary_id, intermediary_name, role_type, linked_by_name)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.ctx.tenantId, prj.id, body.intermediary_id ?? null, body.intermediary_name, body.role_type, req.ctx.userName],
  );
  res.status(201).json({ data: row });
}));

router.post('/projects/:id/ownership-request', asyncHandler(async (req, res) => {
  const body = z.object({
    request_type: z.enum(['reassignment', 'collaboration', 'separate_quotation', 'dispute_escalation']),
    requested_zone: z.string().trim().min(2).max(30),
    target_owner_name: z.string().trim().max(120).optional().nullable(),
    reason: z.string().trim().min(5).max(1000),
  }).parse(req.body);
  const prj = await one<any>('SELECT * FROM edg_projects WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!prj) throw notFound('Project not found.');
  const reqRow = await one(
    `INSERT INTO edg_ownership_requests (tenant_id, project_id, request_type, requested_by_id, requested_by_name, requested_zone, target_owner_name, reason, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [
      req.ctx.tenantId, prj.id, body.request_type, req.ctx.userId, req.ctx.userName,
      body.requested_zone, body.target_owner_name ?? null, body.reason,
      body.request_type === 'dispute_escalation' ? 'escalated' : 'pending',
    ],
  );
  await query(
    `INSERT INTO edg_approvals (tenant_id, approval_type, entity_type, entity_ref, entity_id, required_role, requested_by_name, summary, status)
     VALUES ($1,$2,'ownership_request',$3,$4,$5,$6,$7,'pending')`,
    [
      req.ctx.tenantId, body.request_type, prj.project_code, reqRow?.id,
      body.request_type === 'reassignment' || body.request_type === 'dispute_escalation' ? 'National Sales Head' : 'Sales Manager',
      req.ctx.userName, `${body.request_type.replace(/_/g, ' ')} for ${prj.project_code}: ${body.reason}`,
    ],
  );
  res.status(201).json({ data: reqRow });
}));

router.post('/ownership-requests/:id/decide', asyncHandler(async (req, res) => {
  if (!isManagerRole(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only Sales Managers or National Sales Head can approve ownership decisions.');
  }
  const body = z.object({
    decision: z.enum(['approved', 'rejected', 'escalated']),
    remarks: z.string().trim().min(3, 'Mandatory remarks are required for every ownership decision.'),
  }).parse(req.body);

  const result = await withTransaction(async (tx) => {
    const reqRes = await tx.query('SELECT * FROM edg_ownership_requests WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [req.params.id, req.ctx.tenantId]);
    const row = reqRes.rows[0] as any;
    if (!row) throw notFound('Ownership request not found.');
    const upd = await tx.query(
      `UPDATE edg_ownership_requests SET status = $1, approver_name = $2, decision_remarks = $3, decided_at = now()
       WHERE id = $4 AND tenant_id = $5 RETURNING *`,
      [body.decision, req.ctx.userName, body.remarks, row.id, req.ctx.tenantId],
    );
    if (body.decision === 'approved' && row.request_type === 'reassignment' && row.target_owner_name) {
      const prjRes = await tx.query('SELECT * FROM edg_projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [row.project_id, req.ctx.tenantId]);
      const prj = prjRes.rows[0] as any;
      if (prj) {
        await tx.query(
          `UPDATE edg_projects SET primary_owner_name = $1, zone_code = $2, updated_at = now() WHERE id = $3 AND tenant_id = $4`,
          [row.target_owner_name, row.requested_zone, prj.id, req.ctx.tenantId],
        );
        await tx.query(
          `INSERT INTO edg_project_assignments (tenant_id, project_id, from_owner_id, from_owner_name, to_owner_name, to_zone_code, action, reason, decided_by_name)
           VALUES ($1,$2,$3,$4,$5,$6,'reassigned',$7,$8)`,
          [req.ctx.tenantId, prj.id, prj.primary_owner_id, prj.primary_owner_name, row.target_owner_name, row.requested_zone, body.remarks, req.ctx.userName],
        );
      }
    }
    return upd.rows[0];
  });
  res.json({ data: result });
}));

/* =====================================================================
 * 4. LEAD & ENQUIRY MANAGEMENT
 * ===================================================================== */
router.get('/enquiries', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT e.*, p.project_code, p.primary_owner_name AS project_owner_name, p.zone_code AS project_zone_code
       FROM edg_enquiries e
       LEFT JOIN edg_projects p ON p.id = e.linked_project_id
      WHERE e.tenant_id = $1
      ORDER BY e.created_at DESC`,
    [req.ctx.tenantId],
  );
  res.json({ data: rows });
}));

router.post('/enquiries', asyncHandler(async (req, res) => {
  const schema = z.object({
    source: z.string().trim().min(2).max(60).default('website'),
    zone_code: z.string().trim().min(2).max(30).default('NORTH'),
    enquiring_company: z.string().trim().min(2).max(160),
    contact_person: z.string().trim().min(2).max(120),
    contact_email: z.string().trim().email().optional().or(z.literal('')).nullable(),
    contact_mobile: z.string().trim().max(30).optional().nullable(),
    project_name: z.string().trim().max(160).optional().nullable(),
    end_customer_name: z.string().trim().max(160).optional().nullable(),
    disclosure_status: z.enum(['disclosed', 'not_disclosed', 'confidential', 'awaiting_confirmation', 'not_known']).default('not_disclosed'),
    project_location: z.string().trim().max(120).optional().nullable(),
    product_category: z.string().trim().min(2).max(100),
    estimated_value: z.number().min(0).optional().default(0),
    expected_closure: z.string().min(8),
    next_follow_up: z.string().min(8),
    requirement_summary: z.string().trim().min(3).max(2000),
    competitor: z.string().trim().max(120).optional().nullable(),
  });
  const body = schema.parse(req.body);
  const enqNo = await nextEdgCode(req.ctx.tenantId, 'edg_enquiries', 'enquiry_no', 'ENQ-2026-', 4);
  const row = await one(
    `INSERT INTO edg_enquiries (
       tenant_id, enquiry_no, source, sales_owner_id, sales_owner_name, zone_code,
       enquiring_company, contact_person, contact_email, contact_mobile,
       project_name, end_customer_name, disclosure_status, project_location,
       product_category, estimated_value, expected_closure, next_follow_up,
       requirement_summary, competitor, verification_status, pipeline_stage, probability
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'boq_pending','new_enquiry',10)
     RETURNING *`,
    [
      req.ctx.tenantId, enqNo, body.source, req.ctx.userId, req.ctx.userName, body.zone_code,
      body.enquiring_company, body.contact_person, body.contact_email || null, body.contact_mobile ?? null,
      body.project_name ?? null, body.disclosure_status === 'disclosed' ? (body.end_customer_name ?? null) : null,
      body.disclosure_status, body.project_location ?? null, body.product_category,
      body.estimated_value, body.expected_closure, body.next_follow_up, body.requirement_summary,
      body.competitor ?? null,
    ],
  );
  await recordAudit({ tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'edg_enquiry', entityId: row?.id, action: 'enquiry.create', changes: row });
  res.status(201).json({ data: row });
}));

const STAGE_PROB: Record<string, number> = {
  new_enquiry: 10,
  qualified: 20,
  technical_evaluation: 35,
  costing: 45,
  quotation_submitted: 60,
  negotiation: 75,
  final_approval: 90,
  order_won: 100,
};

router.patch('/enquiries/:id/stage', asyncHandler(async (req, res) => {
  const { pipeline_stage, remarks } = z.object({
    pipeline_stage: z.enum(['new_enquiry', 'qualified', 'technical_evaluation', 'costing', 'quotation_submitted', 'negotiation', 'final_approval', 'order_won', 'on_hold', 'lost', 'cancelled', 'budget_pending', 'customer_decision_pending', 'future_requirement', 'dormant']),
    remarks: z.string().max(1000).optional(),
  }).parse(req.body);
  const prob = STAGE_PROB[pipeline_stage];
  const row = await one(
    `UPDATE edg_enquiries
        SET pipeline_stage = $1,
            probability = COALESCE($2, probability),
            remarks = COALESCE($3, remarks)
      WHERE id = $4 AND tenant_id = $5
      RETURNING *`,
    [pipeline_stage, prob ?? null, remarks ?? null, req.params.id, req.ctx.tenantId],
  );
  if (!row) throw notFound('Enquiry not found.');
  res.json({ data: row });
}));

/* =====================================================================
 * 5. AI BOQ INTELLIGENCE (Upload, Parse, Fingerprint, Duplicate Detect)
 * ===================================================================== */
router.get('/boqs', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const [boqs, items, matches, projects] = await Promise.all([
    query(
      `SELECT b.*, p.project_code, p.primary_owner_name, p.zone_code AS project_zone_code, p.status AS project_status
         FROM edg_boq_documents b
         LEFT JOIN edg_projects p ON p.id = b.project_id
        WHERE b.tenant_id = $1
        ORDER BY b.created_at DESC`,
      [tid],
    ),
    query('SELECT * FROM edg_boq_line_items WHERE tenant_id = $1 ORDER BY line_no ASC', [tid]),
    query(
      `SELECT m.*,
              sb.boq_code AS source_boq_code, sb.file_name AS source_file_name, sb.zone_code AS source_zone, sb.uploaded_by_name AS source_uploader,
              mb.boq_code AS matched_boq_code, mb.file_name AS matched_file_name, mb.zone_code AS matched_zone, mb.uploaded_by_name AS matched_uploader,
              p.project_code, p.project_name, p.primary_owner_name, p.zone_code AS project_zone, p.status AS project_status, p.disclosure_status
         FROM edg_duplicate_matches m
         JOIN edg_boq_documents sb ON sb.id = m.source_boq_id
         JOIN edg_boq_documents mb ON mb.id = m.matched_boq_id
         LEFT JOIN edg_projects p ON p.id = m.matched_project_id
        WHERE m.tenant_id = $1
        ORDER BY m.similarity_score DESC, m.created_at DESC`,
      [tid],
    ),
    query('SELECT id, project_code, project_name, zone_code, primary_owner_name FROM edg_projects WHERE tenant_id = $1 ORDER BY project_code ASC', [tid]),
  ]);

  const enrichedBoqs = boqs.map((b: any) => ({
    ...b,
    line_items: items.filter((i: any) => i.boq_id === b.id),
  }));

  const canSeeConfidentialOwner = isManagerRole(req.ctx.roleCode, req.ctx.isPlatformAdmin);
  const maskedMatches = matches.map((m: any) => {
    const isOwnMatch = m.source_uploader === req.ctx.userName || m.matched_uploader === req.ctx.userName || m.primary_owner_name === req.ctx.userName;
    if (canSeeConfidentialOwner || isOwnMatch) return m;
    return {
      ...m,
      primary_owner_name: 'Confidential Owner (Manager View)',
      matched_uploader: 'Masked User',
      project_name: m.disclosure_status === 'not_disclosed' ? 'Confidential Project' : m.project_name,
    };
  });

  res.json({ data: { boqs: enrichedBoqs, matches: maskedMatches, projects } });
}));

router.post('/boqs/upload', asyncHandler(async (req, res) => {
  const schema = z.object({
    file_name: z.string().trim().min(2).max(200),
    file_format: z.string().trim().max(20).default('xlsx'),
    file_base64: z.string().max(8_000_000).optional(),
    raw_text: z.string().max(50_000).optional(),
    enquiry_id: z.string().uuid().optional().nullable(),
    project_id: z.string().uuid().optional().nullable(),
    parent_boq_id: z.string().uuid().optional().nullable(),
    revision: z.string().trim().max(12).optional().default('R00'),
    zone_code: z.string().trim().max(30).default('WEST'),
    project_name: z.string().trim().max(160).optional().nullable(),
    end_customer: z.string().trim().max(160).optional().nullable(),
    project_location: z.string().trim().max(120).optional().nullable(),
    drawing_number: z.string().trim().max(80).optional().nullable(),
    tender_number: z.string().trim().max(80).optional().nullable(),
    rfq_number: z.string().trim().max(80).optional().nullable(),
    manual_items: z.array(z.object({
      equipment_type: z.string().min(1),
      equipment_tag: z.string().optional().nullable(),
      description: z.string().min(1),
      quantity: z.number().positive(),
      airflow_cfm: z.number().positive().optional().nullable(),
      static_pressure_mmwc: z.number().positive().optional().nullable(),
      motor_rating_hp: z.number().positive().optional().nullable(),
      moc: z.string().optional().nullable(),
    })).optional(),
  });
  const body = schema.parse(req.body);
  const tid = req.ctx.tenantId;
  const aiConfig = await getTenantAiConfig(tid);

  let parsedItems: ParsedBoqItem[] = [];
  let meta: BoqHeaderMeta = {};
  let rawExcerpt = body.raw_text ?? '';
  let fileBytes: Buffer | string = body.raw_text ?? body.file_name;

  try {
    if (body.manual_items?.length) {
      parsedItems = body.manual_items.map((m) => ({
        ...m,
        normalized_type: normalizeEquipmentType(m.equipment_type, aiConfig.terminology_map),
        capacity: m.airflow_cfm ? `${m.airflow_cfm.toLocaleString('en-IN')} CFM` : null,
      }));
      rawExcerpt = body.manual_items.map((i) => `${i.quantity}x ${i.equipment_type} ${i.airflow_cfm ?? ''} CFM ${i.static_pressure_mmwc ?? ''} mmWC ${i.motor_rating_hp ?? ''} HP`).join('\n');
      fileBytes = body.file_base64 ? Buffer.from(body.file_base64, 'base64') : rawExcerpt;
    } else if (body.file_base64 && ['xlsx', 'xls', 'csv'].includes(body.file_format.toLowerCase())) {
      const buf = Buffer.from(body.file_base64, 'base64');
      fileBytes = buf;
      const result = parseBoqFromSpreadsheet(buf, aiConfig.terminology_map);
      parsedItems = result.items;
      meta = result.meta;
      rawExcerpt = result.rawText;
    } else if (body.file_base64) {
      const buf = Buffer.from(body.file_base64, 'base64');
      fileBytes = buf;
      // Extract readable ASCII text from PDF/DOC/text uploads as deterministic baseline parser
      const decodedText = buf.toString('utf8').replace(/[^\x20-\x7E\r\n]/g, ' ');
      const merged = [body.raw_text ?? '', decodedText].join('\n').trim();
      const result = parseBoqFromText(merged, aiConfig.terminology_map);
      parsedItems = result.items;
      meta = result.meta;
      rawExcerpt = (body.raw_text || merged).slice(0, 4000);
    } else if (body.raw_text) {
      const result = parseBoqFromText(body.raw_text, aiConfig.terminology_map);
      parsedItems = result.items;
      meta = result.meta;
      rawExcerpt = body.raw_text.slice(0, 4000);
    }
  } catch (err: any) {
    // Per Section 39: If AI/parsing fails, NEVER silently mark BOQ as a new project!
    const boqCode = await nextEdgCode(tid, 'edg_boq_documents', 'boq_code', 'BOQ-', 6);
    const failed = await one(
      `INSERT INTO edg_boq_documents (
         tenant_id, boq_code, file_name, file_format, uploaded_by_id, uploaded_by_name, zone_code,
         processing_status, file_fingerprint, content_fingerprint, technical_fingerprint, error_message
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'processing_failed','failed','failed','failed',$8) RETURNING *`,
      [tid, boqCode, body.file_name, body.file_format, req.ctx.userId, req.ctx.userName, body.zone_code, err?.message ?? 'Extraction failed — manual review required.'],
    );
    return res.status(201).json({ data: { boq: failed, items: [], matches: [], status: 'processing_failed' } });
  }

  const fps = generateBoqFingerprints(fileBytes, parsedItems, rawExcerpt, aiConfig.terminology_map);
  const boqCode = body.parent_boq_id
    ? `${(await one<any>('SELECT boq_code FROM edg_boq_documents WHERE id = $1 AND tenant_id = $2', [body.parent_boq_id, tid]))?.boq_code ?? 'BOQ-REV'}-${body.revision}`
    : await nextEdgCode(tid, 'edg_boq_documents', 'boq_code', 'BOQ-', 6);

  // If this is a revision, mark prior revisions as not latest
  if (body.parent_boq_id) {
    await query('UPDATE edg_boq_documents SET is_latest = false WHERE tenant_id = $1 AND (id = $2 OR parent_boq_id = $2)', [tid, body.parent_boq_id]);
  }

  const initialStatus = parsedItems.length === 0 ? 'review_required' : 'extraction_completed';
  const boqRow = await one<any>(
    `INSERT INTO edg_boq_documents (
       tenant_id, parent_boq_id, boq_code, revision, is_latest, enquiry_id, project_id,
       file_name, file_format, uploaded_by_id, uploaded_by_name, zone_code, processing_status,
       file_fingerprint, content_fingerprint, technical_fingerprint,
       project_name, end_customer, consultant_name, contractor_name, project_location,
       drawing_number, tender_number, rfq_number, document_date, raw_text_excerpt, extraction_accuracy_pct
     ) VALUES ($1,$2,$3,$4,true,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,CURRENT_DATE,$24,$25)
     RETURNING *`,
    [
      tid, body.parent_boq_id ?? null, boqCode, body.revision, body.enquiry_id ?? null, body.project_id ?? null,
      body.file_name, body.file_format, req.ctx.userId, req.ctx.userName, body.zone_code, initialStatus,
      fps.fileFingerprint, fps.contentFingerprint, fps.technicalFingerprint,
      body.project_name || meta.project_name || null,
      body.end_customer || meta.end_customer || null,
      meta.consultant_name || null,
      meta.contractor_name || null,
      body.project_location || meta.project_location || null,
      body.drawing_number || meta.drawing_number || null,
      body.tender_number || meta.tender_number || null,
      body.rfq_number || meta.rfq_number || null,
      rawExcerpt.slice(0, 4000),
      parsedItems.length > 0 ? 95.5 : 42.0,
    ],
  );

  for (let i = 0; i < parsedItems.length; i++) {
    const it = parsedItems[i];
    await query(
      `INSERT INTO edg_boq_line_items (
         tenant_id, boq_id, line_no, equipment_type, normalized_type, equipment_model, equipment_tag,
         description, quantity, capacity, airflow_cfm, static_pressure_mmwc, motor_rating_hp,
         moc, efficiency, dimensions, noise_level, accessories
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        tid, boqRow.id, i + 1, it.equipment_type, it.normalized_type, it.equipment_model ?? null,
        it.equipment_tag ?? null, it.description, it.quantity, it.capacity ?? null,
        it.airflow_cfm ?? null, it.static_pressure_mmwc ?? null, it.motor_rating_hp ?? null,
        it.moc ?? null, it.efficiency ?? null, it.dimensions ?? null, it.noise_level ?? null, it.accessories ?? null,
      ],
    );
  }

  // Run real weighted duplicate detection against EVERY historical BOQ across ALL sales zones
  const [historicalBoqs, historicalItems, aliases, projects] = await Promise.all([
    query<any>('SELECT * FROM edg_boq_documents WHERE tenant_id = $1 AND id <> $2', [tid, boqRow.id]),
    query<any>('SELECT * FROM edg_boq_line_items WHERE tenant_id = $1', [tid]),
    query<any>('SELECT project_id, alias_name FROM edg_project_aliases WHERE tenant_id = $1', [tid]),
    query<any>('SELECT id, project_code, project_name, primary_owner_id, primary_owner_name, zone_code FROM edg_projects WHERE tenant_id = $1', [tid]),
  ]);

  const projectMap = new Map(projects.map((p: any) => [p.id, p]));
  const aliasMap = new Map<string, string[]>();
  for (const a of aliases) {
    const arr = aliasMap.get(a.project_id) ?? [];
    arr.push(a.alias_name);
    aliasMap.set(a.project_id, arr);
  }

  const createdMatches: any[] = [];
  let maxScore = 0;

  for (const hist of historicalBoqs) {
    // Skip comparing against own parent revision chain
    if (body.parent_boq_id && (hist.id === body.parent_boq_id || hist.parent_boq_id === body.parent_boq_id)) {
      continue;
    }
    const prj = hist.project_id ? projectMap.get(hist.project_id) : null;
    const comparison = compareBoqWithCandidate(
      {
        id: boqRow.id,
        code: boqRow.boq_code,
        project_id: boqRow.project_id,
        project_code: null,
        project_name: boqRow.project_name,
        project_aliases: [],
        end_customer: boqRow.end_customer,
        file_fingerprint: boqRow.file_fingerprint,
        content_fingerprint: boqRow.content_fingerprint,
        technical_fingerprint: boqRow.technical_fingerprint,
        drawing_number: boqRow.drawing_number,
        tender_number: boqRow.tender_number,
        rfq_number: boqRow.rfq_number,
        project_location: boqRow.project_location,
        items: parsedItems,
      },
      {
        id: hist.id,
        code: hist.boq_code,
        project_id: hist.project_id,
        project_code: prj?.project_code ?? null,
        project_name: hist.project_name ?? prj?.project_name ?? null,
        project_aliases: hist.project_id ? (aliasMap.get(hist.project_id) ?? []) : [],
        end_customer: hist.end_customer,
        file_fingerprint: hist.file_fingerprint,
        content_fingerprint: hist.content_fingerprint,
        technical_fingerprint: hist.technical_fingerprint,
        drawing_number: hist.drawing_number,
        tender_number: hist.tender_number,
        rfq_number: hist.rfq_number,
        project_location: hist.project_location,
        items: historicalItems.filter((i: any) => i.boq_id === hist.id),
      },
      aiConfig.weights,
      aiConfig.thresholds,
    );

    if (comparison.score >= aiConfig.thresholds.possible) {
      maxScore = Math.max(maxScore, comparison.score);
      const matchRow = await one(
        `INSERT INTO edg_duplicate_matches (
           tenant_id, source_boq_id, matched_boq_id, matched_project_id,
           similarity_score, severity, evidence_strength, parameter_scores,
           matching_evidence, conflicting_evidence, missing_evidence, diff_rows, ai_explanation, status
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13,'pending')
         RETURNING *`,
        [
          tid, boqRow.id, hist.id, hist.project_id ?? null,
          comparison.score, comparison.severity, comparison.evidenceStrength,
          JSON.stringify(comparison.parameterScores),
          JSON.stringify(comparison.matchingEvidence),
          JSON.stringify(comparison.conflictingEvidence),
          JSON.stringify(comparison.missingEvidence),
          JSON.stringify(comparison.diffRows),
          comparison.explanation,
        ],
      );
      createdMatches.push({ ...matchRow, matched_boq_code: hist.boq_code, matched_zone: hist.zone_code, project_code: prj?.project_code, primary_owner_name: prj?.primary_owner_name });

      // Notify existing owner if high similarity
      if (comparison.score >= aiConfig.thresholds.high && prj?.primary_owner_id) {
        await notify(
          tid,
          prj.primary_owner_id,
          `Potential duplicate BOQ (${comparison.score}%)`,
          `${boqRow.boq_code} uploaded by ${req.ctx.userName} (${body.zone_code}) matched ${hist.boq_code} on ${prj.project_code}.`,
          '/edgetech/boq-intelligence',
          'warning',
        ).catch(() => undefined);
      }
    }
  }

  let finalStatus = initialStatus;
  if (maxScore >= aiConfig.thresholds.high) {
    finalStatus = 'potential_duplicate';
    await query(
      `INSERT INTO edg_approvals (tenant_id, approval_type, entity_type, entity_ref, entity_id, required_role, requested_by_name, summary, status)
       VALUES ($1,'duplicate_confirmation','boq_document',$2,$3,'Sales Manager',$4,$5,'pending')`,
      [tid, boqRow.boq_code, boqRow.id, req.ctx.userName, `AI detected ${maxScore}% similarity for ${boqRow.boq_code} (${body.file_name}). Manager verification required.`],
    );
  } else if (parsedItems.length > 0 && createdMatches.length === 0) {
    finalStatus = 'verified_new';
  }
  await query('UPDATE edg_boq_documents SET processing_status = $1 WHERE id = $2 AND tenant_id = $3', [finalStatus, boqRow.id, tid]);
  if (body.enquiry_id) {
    await query(
      'UPDATE edg_enquiries SET verification_status = $1 WHERE id = $2 AND tenant_id = $3',
      [finalStatus === 'potential_duplicate' ? 'pending_verification' : 'verified_new', body.enquiry_id, tid],
    );
  }

  await recordAudit({ tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'edg_boq_document', entityId: boqRow.id, action: 'boq.upload_and_scan', changes: { boqCode, finalStatus, maxScore, matchCount: createdMatches.length } });

  res.status(201).json({
    data: {
      boq: { ...boqRow, processing_status: finalStatus },
      items: parsedItems,
      matches: createdMatches,
      max_score: maxScore,
      fingerprints: fps,
    },
  });
}));

router.patch('/boqs/line-items/:id', asyncHandler(async (req, res) => {
  const schema = z.object({
    equipment_type: z.string().min(1).optional(),
    equipment_tag: z.string().optional().nullable(),
    quantity: z.number().positive().optional(),
    airflow_cfm: z.number().min(0).optional().nullable(),
    static_pressure_mmwc: z.number().min(0).optional().nullable(),
    motor_rating_hp: z.number().min(0).optional().nullable(),
    moc: z.string().optional().nullable(),
    description: z.string().optional(),
  });
  const body = schema.parse(req.body);
  const existing = await one<any>('SELECT * FROM edg_boq_line_items WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!existing) throw notFound('BOQ line item not found.');
  const eqType = body.equipment_type ?? existing.equipment_type;
  const row = await one(
    `UPDATE edg_boq_line_items
        SET equipment_type = $1,
            normalized_type = $2,
            equipment_tag = $3,
            quantity = $4,
            airflow_cfm = $5,
            static_pressure_mmwc = $6,
            motor_rating_hp = $7,
            moc = $8,
            description = $9
      WHERE id = $10 AND tenant_id = $11
      RETURNING *`,
    [
      eqType, normalizeEquipmentType(eqType),
      body.equipment_tag !== undefined ? body.equipment_tag : existing.equipment_tag,
      body.quantity ?? existing.quantity,
      body.airflow_cfm !== undefined ? body.airflow_cfm : existing.airflow_cfm,
      body.static_pressure_mmwc !== undefined ? body.static_pressure_mmwc : existing.static_pressure_mmwc,
      body.motor_rating_hp !== undefined ? body.motor_rating_hp : existing.motor_rating_hp,
      body.moc !== undefined ? body.moc : existing.moc,
      body.description ?? existing.description,
      existing.id, req.ctx.tenantId,
    ],
  );
  res.json({ data: row });
}));

router.post('/duplicate-matches/:id/review', asyncHandler(async (req, res) => {
  if (!isManagerRole(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only Sales Managers or National Sales Head can verify duplicate matches.');
  }
  const body = z.object({
    decision: z.enum(['confirmed_duplicate', 'rejected', 'linked', 'new_approved', 'escalated', 'info_requested', 'merged', 'register_separate']),
    remarks: z.string().trim().min(3, 'Mandatory remarks are required for every verification decision.'),
  }).parse(req.body);

  const match = await one<any>('SELECT * FROM edg_duplicate_matches WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!match) throw notFound('Duplicate match not found.');

  const upd = await one(
    `UPDATE edg_duplicate_matches
        SET status = $1, reviewer_id = $2, reviewer_name = $3, review_remarks = $4, reviewed_at = now()
      WHERE id = $5 AND tenant_id = $6
      RETURNING *`,
    [body.decision, req.ctx.userId, req.ctx.userName, body.remarks, match.id, req.ctx.tenantId],
  );

  if (body.decision === 'confirmed_duplicate' || body.decision === 'linked' || body.decision === 'merged') {
    await query(
      `UPDATE edg_boq_documents SET processing_status = 'verified_duplicate', project_id = COALESCE($1, project_id) WHERE id = $2 AND tenant_id = $3`,
      [match.matched_project_id, match.source_boq_id, req.ctx.tenantId],
    );
    if (match.matched_project_id) {
      await query('UPDATE edg_projects SET duplicate_verified = true WHERE id = $1 AND tenant_id = $2', [match.matched_project_id, req.ctx.tenantId]);
    }
  } else if (body.decision === 'rejected' || body.decision === 'new_approved' || body.decision === 'register_separate') {
    await query(
      `UPDATE edg_boq_documents SET processing_status = 'verified_new' WHERE id = $1 AND tenant_id = $2`,
      [match.source_boq_id, req.ctx.tenantId],
    );
  }

  await recordAudit({ tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'edg_duplicate_match', entityId: match.id, action: 'duplicate.review', changes: { decision: body.decision, remarks: body.remarks } });
  res.json({ data: upd });
}));

router.get('/ai-config', asyncHandler(async (req, res) => {
  res.json({ data: await getTenantAiConfig(req.ctx.tenantId) });
}));

router.put('/ai-config', asyncHandler(async (req, res) => {
  if (!isManagerRole(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Only administrators or sales heads can update AI matching weights.');
  }
  const schema = z.object({
    weights: z.record(z.string(), z.number().min(0).max(100)),
    thresholds: z.object({
      very_high: z.number().min(50).max(100),
      high: z.number().min(40).max(99),
      possible: z.number().min(20).max(90),
    }),
    terminology_map: z.record(z.string(), z.string()).optional(),
  });
  const body = schema.parse(req.body);
  const weightSum = Object.values(body.weights).reduce((s, v) => s + Number(v || 0), 0);
  if (Math.round(weightSum) !== 100) {
    throw badRequest(`Matching parameter weights must total 100% (currently ${weightSum}%).`);
  }
  const current = await getTenantAiConfig(req.ctx.tenantId);
  const upd = await one(
    `INSERT INTO edg_ai_config (tenant_id, algorithm_version, weights, thresholds, terminology_map, require_manager_verification_above, hold_quotation_above, updated_by_name, updated_at)
     VALUES ($1,'v2.5-custom',$2::jsonb,$3::jsonb,$4::jsonb,$5,$6,$7,now())
     ON CONFLICT (tenant_id) DO UPDATE SET
       weights = EXCLUDED.weights,
       thresholds = EXCLUDED.thresholds,
       terminology_map = EXCLUDED.terminology_map,
       require_manager_verification_above = EXCLUDED.require_manager_verification_above,
       hold_quotation_above = EXCLUDED.hold_quotation_above,
       updated_by_name = EXCLUDED.updated_by_name,
       updated_at = now()
     RETURNING *`,
    [
      req.ctx.tenantId, JSON.stringify(body.weights), JSON.stringify(body.thresholds),
      JSON.stringify(body.terminology_map ?? current.terminology_map),
      body.thresholds.high, body.thresholds.very_high, req.ctx.userName,
    ],
  );
  res.json({ data: upd });
}));

/* =====================================================================
 * 6. TECHNICAL EVALUATION, COSTING & QUOTATION (Backend-Enforced Rules!)
 * ===================================================================== */
router.get('/commercial', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const allowCommercial = canViewCommercial(req.ctx.roleCode, req.ctx.isPlatformAdmin);
  const [techEvals, techSubs, costings, quotations, approvals, approvalMatrix, projects] = await Promise.all([
    query(
      `SELECT te.*, p.project_code, p.project_name FROM edg_technical_evaluations te
         JOIN edg_projects p ON p.id = te.project_id WHERE te.tenant_id = $1 ORDER BY te.created_at DESC`, [tid],
    ),
    query(
      `SELECT ts.*, p.project_code, p.project_name FROM edg_technical_submissions ts
         JOIN edg_projects p ON p.id = ts.project_id WHERE ts.tenant_id = $1 ORDER BY ts.updated_at DESC`, [tid],
    ),
    query(
      `SELECT c.*, p.project_code, p.project_name FROM edg_costings c
         JOIN edg_projects p ON p.id = c.project_id WHERE c.tenant_id = $1 ORDER BY c.created_at DESC`, [tid],
    ),
    query(
      `SELECT q.*, p.project_code, p.project_name, p.primary_owner_id, p.primary_owner_name, p.zone_code AS project_zone_code
         FROM edg_quotations q
         JOIN edg_projects p ON p.id = q.project_id WHERE q.tenant_id = $1 ORDER BY q.created_at DESC`, [tid],
    ),
    query('SELECT * FROM edg_approvals WHERE tenant_id = $1 ORDER BY created_at DESC', [tid]),
    query('SELECT * FROM edg_approval_matrix WHERE tenant_id = $1 ORDER BY transaction_type ASC, min_value ASC', [tid]),
    query('SELECT id, project_code, project_name, zone_code, primary_owner_name, duplicate_verified, technical_approved, costing_approved, status FROM edg_projects WHERE tenant_id = $1 ORDER BY project_code ASC', [tid]),
  ]);

  res.json({
    data: {
      commercial_access: allowCommercial,
      technical_evaluations: techEvals,
      technical_submissions: techSubs,
      costings: allowCommercial ? costings : costings.map((c: any) => ({ id: c.id, costing_code: c.costing_code, project_id: c.project_id, project_code: c.project_code, project_name: c.project_name, status: c.status, restricted: true })),
      quotations: quotations.map((q: any) => {
        const restricted = !allowCommercial && q.owner_id !== req.ctx.userId;
        return restricted
          ? { id: q.id, quote_number: q.quote_number, project_id: q.project_id, project_code: q.project_code, project_name: q.project_name, zone_code: q.zone_code, owner_name: q.owner_name, status: q.status, restricted: true }
          : q;
      }),
      approvals,
      approval_matrix: approvalMatrix,
      projects,
    },
  });
}));

router.post('/technical-evaluations', asyncHandler(async (req, res) => {
  const body = z.object({
    project_id: z.string().uuid(),
    assigned_engineer_name: z.string().trim().min(2),
    drawing_ref: z.string().trim().optional().nullable(),
    deviations: z.string().optional().nullable(),
    estimated_delivery_weeks: z.number().int().min(1).max(104).default(8),
    compliance_matrix: z.array(z.object({
      requirement: z.string(),
      customer_spec: z.string(),
      proposed_spec: z.string(),
      status: z.string(),
    })).default([]),
  }).parse(req.body);
  const code = await nextEdgCode(req.ctx.tenantId, 'edg_technical_evaluations', 'eval_code', 'TE-', 6);
  const row = await one(
    `INSERT INTO edg_technical_evaluations (tenant_id, eval_code, project_id, assigned_engineer_name, drawing_ref, deviations, estimated_delivery_weeks, compliance_matrix, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,'in_review') RETURNING *`,
    [req.ctx.tenantId, code, body.project_id, body.assigned_engineer_name, body.drawing_ref ?? null, body.deviations ?? null, body.estimated_delivery_weeks, JSON.stringify(body.compliance_matrix)],
  );
  res.status(201).json({ data: row });
}));

router.post('/technical-evaluations/:id/approve', asyncHandler(async (req, res) => {
  const { remarks } = z.object({ remarks: z.string().optional() }).parse(req.body ?? {});
  const te = await one<any>('SELECT * FROM edg_technical_evaluations WHERE id = $1 AND tenant_id = $2', [req.params.id, req.ctx.tenantId]);
  if (!te) throw notFound('Technical evaluation not found.');
  const upd = await one(
    `UPDATE edg_technical_evaluations SET status = 'approved', approved_by_name = $1, remarks = $2, updated_at = now() WHERE id = $3 AND tenant_id = $4 RETURNING *`,
    [req.ctx.userName, remarks ?? 'Approved for costing.', te.id, req.ctx.tenantId],
  );
  await query('UPDATE edg_projects SET technical_approved = true WHERE id = $1 AND tenant_id = $2', [te.project_id, req.ctx.tenantId]);
  res.json({ data: upd });
}));

router.post('/costings', asyncHandler(async (req, res) => {
  if (!canViewCommercial(req.ctx.roleCode, req.ctx.isPlatformAdmin)) {
    throw forbidden('Costing access is restricted to authorized commercial roles.');
  }
  const body = z.object({
    project_id: z.string().uuid(),
    raw_material: z.number().min(0).default(0),
    bought_out: z.number().min(0).default(0),
    motor_cost: z.number().min(0).default(0),
    electrical_cost: z.number().min(0).default(0),
    labour_cost: z.number().min(0).default(0),
    overhead_cost: z.number().min(0).default(0),
    engineering_cost: z.number().min(0).default(0),
    qc_cost: z.number().min(0).default(0),
    packing_cost: z.number().min(0).default(0),
    freight_cost: z.number().min(0).default(0),
    installation_cost: z.number().min(0).default(0),
    commissioning_cost: z.number().min(0).default(0),
    warranty_cost: z.number().min(0).default(0),
    other_cost: z.number().min(0).default(0),
    target_margin_pct: z.number().min(0).max(80).default(20),
    min_margin_pct: z.number().min(0).max(60).default(15),
    discount_pct: z.number().min(0).max(50).default(0),
    gst_pct: z.number().min(0).max(28).default(18),
    remarks: z.string().optional().nullable(),
  }).parse(req.body);

  const calc = calculateEdgetechCosting(body);
  const code = await nextEdgCode(req.ctx.tenantId, 'edg_costings', 'costing_code', 'COS-', 6);
  const needsMgmtApproval = calc.effective_margin_pct < body.min_margin_pct;
  const row = await one(
    `INSERT INTO edg_costings (
       tenant_id, costing_code, project_id, raw_material, bought_out, motor_cost, electrical_cost,
       labour_cost, overhead_cost, engineering_cost, qc_cost, packing_cost, freight_cost,
       installation_cost, commissioning_cost, warranty_cost, other_cost,
       total_cost, target_margin_pct, min_margin_pct, discount_pct, gst_pct,
       recommended_price, net_selling_price, effective_margin_pct, gross_profit, markup_pct, grand_total, status, remarks
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30) RETURNING *`,
    [
      req.ctx.tenantId, code, body.project_id, body.raw_material, body.bought_out, body.motor_cost, body.electrical_cost,
      body.labour_cost, body.overhead_cost, body.engineering_cost, body.qc_cost, body.packing_cost, body.freight_cost,
      body.installation_cost, body.commissioning_cost, body.warranty_cost, body.other_cost,
      calc.total_cost, body.target_margin_pct, body.min_margin_pct, body.discount_pct, body.gst_pct,
      calc.recommended_price, calc.net_selling_price, calc.effective_margin_pct, calc.gross_profit, calc.markup_pct, calc.grand_total,
      needsMgmtApproval ? 'pending_approval' : 'approved',
      body.remarks ?? null,
    ],
  );
  if (!needsMgmtApproval) {
    await query('UPDATE edg_projects SET costing_approved = true WHERE id = $1 AND tenant_id = $2', [body.project_id, req.ctx.tenantId]);
  } else {
    await query(
      `INSERT INTO edg_approvals (tenant_id, approval_type, entity_type, entity_ref, entity_id, required_role, requested_by_name, summary, status)
       VALUES ($1,'below_min_margin','costing',$2,$3,'Management',$4,$5,'pending')`,
      [req.ctx.tenantId, code, row?.id, req.ctx.userName, `Effective margin ${calc.effective_margin_pct}% is below minimum limit ${body.min_margin_pct}%.`],
    );
  }
  res.status(201).json({ data: row });
}));

/**
 * Mandatory Backend-Enforced Quotation Guardrails (Section 20 & 40):
 * - Project must be registered
 * - Duplicate verification must be completed (blocks unverified high-similarity BOQs)
 * - Technical evaluation must be approved
 * - Costing must be approved
 * - Cross-zone quote blocked unless separate-contractor approval exists or caller is primary owner/manager
 */
router.post('/quotations', asyncHandler(async (req, res) => {
  const body = z.object({
    project_id: z.string().uuid(),
    customer_name: z.string().trim().min(2).max(160),
    intermediary_type: z.string().default('direct_customer'),
    zone_code: z.string().trim().default('NORTH'),
    quote_type: z.enum(['budgetary', 'technical', 'commercial', 'final', 'revised', 'spare_parts', 'service', 'amc']).default('commercial'),
    subtotal: z.number().positive(),
    discount_pct: z.number().min(0).max(50).default(0),
    gst_pct: z.number().min(0).max(28).default(18),
    freight_charges: z.number().min(0).default(0),
    installation_charges: z.number().min(0).default(0),
    gross_margin_pct: z.number().min(0).max(80).default(20),
    is_separate_contractor_quote: z.boolean().default(false),
    payment_terms: z.string().optional(),
    delivery_terms: z.string().optional(),
    warranty_terms: z.string().optional(),
  }).parse(req.body);

  const tid = req.ctx.tenantId;
  const prj = await one<any>('SELECT * FROM edg_projects WHERE id = $1 AND tenant_id = $2', [body.project_id, tid]);
  if (!prj) throw badRequest('Project must be registered in Central Project Master before generating a quotation.');

  const errors: string[] = [];
  if (!prj.duplicate_verified) {
    errors.push('Duplicate project verification is not yet completed for this project.');
  }
  const pendingHighMatch = await one<{ c: number }>(
    `SELECT COUNT(*)::int AS c FROM edg_duplicate_matches WHERE tenant_id = $1 AND matched_project_id = $2 AND status = 'pending' AND similarity_score >= 90`,
    [tid, prj.id],
  );
  if ((pendingHighMatch?.c ?? 0) > 0 && !body.is_separate_contractor_quote) {
    errors.push('An unresolved very-high-similarity (≥90%) duplicate BOQ alert holds independent quotation release.');
  }
  if (!prj.technical_approved) {
    errors.push('Technical evaluation approval is mandatory before releasing a quotation.');
  }
  if (!prj.costing_approved) {
    errors.push('Costing approval is mandatory before releasing a quotation.');
  }
  if (prj.primary_owner_id && prj.primary_owner_id !== req.ctx.userId && !isManagerRole(req.ctx.roleCode, req.ctx.isPlatformAdmin) && !body.is_separate_contractor_quote) {
    errors.push(`Cross-zone quote blocked: primary owner is ${prj.primary_owner_name} (${prj.zone_code}). Request separate contractor approval.`);
  }
  if (errors.length > 0) {
    throw badRequest(`Quotation blocked by Edgetech backend controls: ${errors.join(' ')}`, { reasons: errors });
  }

  const seqRow = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_quotations WHERE tenant_id = $1', [tid]);
  let n = (seqRow?.c ?? 0) + 125;
  let quoteNo = `EDGE/${body.zone_code.toUpperCase()}/2026-27/QTN/${String(n).padStart(6, '0')}/R00`;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const exists = await one<{ ok: number }>(
      'SELECT 1 AS ok FROM edg_quotations WHERE tenant_id = $1 AND quote_number = $2 LIMIT 1',
      [tid, quoteNo],
    );
    if (!exists) break;
    n += 1;
    quoteNo = `EDGE/${body.zone_code.toUpperCase()}/2026-27/QTN/${String(n).padStart(6, '0')}/R00`;
  }
  const discounted = body.subtotal * (1 - body.discount_pct / 100);
  const taxable = discounted + body.freight_charges + body.installation_charges;
  const grandTotal = Math.round(taxable * (1 + body.gst_pct / 100));

  const row = await one(
    `INSERT INTO edg_quotations (
       tenant_id, quote_number, revision, quote_type, project_id, customer_name, intermediary_type,
       zone_code, owner_id, owner_name, subtotal, discount_pct, gst_pct, freight_charges,
       installation_charges, grand_total, gross_margin_pct, is_separate_contractor_quote,
       payment_terms, delivery_terms, warranty_terms, status
     ) VALUES ($1,$2,'R00',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'approved') RETURNING *`,
    [
      tid, quoteNo, body.quote_type, prj.id, body.customer_name, body.intermediary_type,
      body.zone_code.toUpperCase(), req.ctx.userId, req.ctx.userName,
      body.subtotal, body.discount_pct, body.gst_pct, body.freight_charges,
      body.installation_charges, grandTotal, body.gross_margin_pct, body.is_separate_contractor_quote,
      body.payment_terms ?? '30% advance, 60% against dispatch, 10% commissioning',
      body.delivery_terms ?? '8-10 weeks Ex-Works Pune',
      body.warranty_terms ?? '12 months from commissioning / 18 months from dispatch',
    ],
  );
  await recordAudit({ tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'edg_quotation', entityId: row?.id, action: 'quotation.create', changes: row });
  res.status(201).json({ data: row });
}));

router.post('/approvals/:id/decide', asyncHandler(async (req, res) => {
  if (!isManagerRole(req.ctx.roleCode, req.ctx.isPlatformAdmin) && !['engineering_head', 'costing_manager', 'finance_head'].includes(req.ctx.roleCode)) {
    throw forbidden('You do not have approval authority.');
  }
  const body = z.object({
    decision: z.enum(['approved', 'rejected', 'escalated']),
    remarks: z.string().trim().min(3, 'Mandatory remarks are required for every approval decision.'),
  }).parse(req.body);
  const upd = await one(
    `UPDATE edg_approvals SET status = $1, decided_by_name = $2, decision_remarks = $3, decided_at = now()
     WHERE id = $4 AND tenant_id = $5 RETURNING *`,
    [body.decision, req.ctx.userName, body.remarks, req.params.id, req.ctx.tenantId],
  );
  if (!upd) throw notFound('Approval request not found.');
  res.json({ data: upd });
}));

/* =====================================================================
 * 7. SALES ORDERS, ERP SYNC, INSTALLATION, WARRANTY/AMC & CONTRIBUTIONS
 * ===================================================================== */
router.get('/operations', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const [salesOrders, erpLogs, installations, assets, tickets, amcs, contributions, activities] = await Promise.all([
    query('SELECT s.*, p.project_code, p.project_name FROM edg_sales_orders s JOIN edg_projects p ON p.id = s.project_id WHERE s.tenant_id = $1 ORDER BY s.created_at DESC', [tid]),
    query('SELECT * FROM edg_erp_sync_logs WHERE tenant_id = $1 ORDER BY synced_at DESC', [tid]),
    query('SELECT i.*, p.project_code, p.project_name FROM edg_installations i JOIN edg_projects p ON p.id = i.project_id WHERE i.tenant_id = $1 ORDER BY i.created_at DESC', [tid]),
    query('SELECT * FROM edg_installed_assets WHERE tenant_id = $1 ORDER BY warranty_end ASC', [tid]),
    query('SELECT * FROM edg_service_tickets WHERE tenant_id = $1 ORDER BY created_at DESC', [tid]),
    query('SELECT * FROM edg_amc_contracts WHERE tenant_id = $1 ORDER BY end_date ASC', [tid]),
    query('SELECT c.*, p.project_code, p.project_name FROM edg_sales_contributions c JOIN edg_projects p ON p.id = c.project_id WHERE c.tenant_id = $1 ORDER BY p.project_code, c.credit_pct DESC', [tid]),
    query('SELECT a.*, p.project_code FROM edg_activities a LEFT JOIN edg_projects p ON p.id = a.project_id WHERE a.tenant_id = $1 ORDER BY a.activity_date DESC, a.created_at DESC', [tid]),
  ]);
  res.json({ data: { sales_orders: salesOrders, erp_logs: erpLogs, installations, assets, service_tickets: tickets, amc_contracts: amcs, contributions, activities } });
}));

router.post('/erp-sync/:logId/retry', asyncHandler(async (req, res) => {
  const log = await one<any>('SELECT * FROM edg_erp_sync_logs WHERE id = $1 AND tenant_id = $2', [req.params.logId, req.ctx.tenantId]);
  if (!log) throw notFound('ERP sync log not found.');
  const upd = await one(
    `UPDATE edg_erp_sync_logs SET status = 'synced', retry_count = retry_count + 1, error_message = NULL, synced_at = now()
     WHERE id = $1 AND tenant_id = $2 RETURNING *`,
    [log.id, req.ctx.tenantId],
  );
  if (log.sales_order_id) {
    await query(`UPDATE edg_sales_orders SET erp_sync_status = 'synced' WHERE id = $1 AND tenant_id = $2`, [log.sales_order_id, req.ctx.tenantId]);
  }
  res.json({ data: upd });
}));

router.post('/contributions', asyncHandler(async (req, res) => {
  const body = z.object({
    project_id: z.string().uuid(),
    order_value: z.number().positive(),
    user_name: z.string().trim().min(2),
    zone_code: z.string().trim().min(2),
    contribution_role: z.enum(['primary_owner', 'lead_generation', 'supporting_zone']),
    credit_pct: z.number().min(1).max(100),
  }).parse(req.body);

  const existing = await one<{ total: number }>(
    'SELECT COALESCE(SUM(credit_pct), 0)::float AS total FROM edg_sales_contributions WHERE tenant_id = $1 AND project_id = $2',
    [req.ctx.tenantId, body.project_id],
  );
  if ((existing?.total ?? 0) + body.credit_pct > 100) {
    throw badRequest(`Total sales credit allocation cannot exceed 100% (currently ${existing?.total ?? 0}%).`);
  }
  const row = await one(
    `INSERT INTO edg_sales_contributions (tenant_id, project_id, order_value, user_name, zone_code, contribution_role, credit_pct, credit_value, approval_status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending') RETURNING *`,
    [req.ctx.tenantId, body.project_id, body.order_value, body.user_name, body.zone_code, body.contribution_role, body.credit_pct, Number((body.order_value * (body.credit_pct / 100)).toFixed(2))],
  );
  res.status(201).json({ data: row });
}));

router.post('/service-tickets', asyncHandler(async (req, res) => {
  const body = z.object({
    customer_name: z.string().trim().min(2),
    asset_serial: z.string().trim().optional().nullable(),
    subject: z.string().trim().min(3),
    priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
    assigned_engineer: z.string().trim().default('Mahesh Patil'),
    is_warranty: z.boolean().default(true),
    is_billable: z.boolean().default(false),
    spare_parts: z.string().trim().optional().nullable(),
  }).parse(req.body);
  const ticketNo = await nextEdgCode(req.ctx.tenantId, 'edg_service_tickets', 'ticket_no', 'SRV-EDGE-', 4);
  const row = await one(
    `INSERT INTO edg_service_tickets (tenant_id, ticket_no, customer_name, asset_serial, subject, priority, assigned_engineer, is_warranty, is_billable, spare_parts, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'open') RETURNING *`,
    [req.ctx.tenantId, ticketNo, body.customer_name, body.asset_serial ?? null, body.subject, body.priority, body.assigned_engineer, body.is_warranty, body.is_billable, body.spare_parts ?? null],
  );
  res.status(201).json({ data: row });
}));

router.post('/activities', asyncHandler(async (req, res) => {
  const body = z.object({
    project_id: z.string().uuid().optional().nullable(),
    customer_name: z.string().trim().min(2),
    activity_type: z.string().trim().min(2),
    discussion: z.string().trim().min(3),
    outcome: z.string().trim().optional().nullable(),
    next_action: z.string().trim().optional().nullable(),
    next_follow_up: z.string().optional().nullable(),
  }).parse(req.body);
  const row = await one(
    `INSERT INTO edg_activities (tenant_id, project_id, customer_name, sales_owner_name, activity_type, discussion, outcome, next_action, next_follow_up)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [req.ctx.tenantId, body.project_id ?? null, body.customer_name, req.ctx.userName, body.activity_type, body.discussion, body.outcome ?? null, body.next_action ?? null, body.next_follow_up || null],
  );
  res.status(201).json({ data: row });
}));

export default router;
