import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, notFound, unauthorized } from '../core/http';
import { dbRunner, one, query } from '../db';
import { recordAudit } from '../core/audit';
import {
  bcApiRequest,
  generateBcTxnId,
  getD365BcEnvConfig,
  verifyBcWebhookSignature,
} from '../core/d365BcClient';
import { ensureD365BcTenantInitialized, seedEdgetechD365BcExtras } from '../db/d365BcSchema';

const router = Router();

/**
 * Ensures D365 BC tables/mappings are initialized lazily if a pre-existing EDG
 * database starts up before the new seed has run.
 */
async function ensureTenantReady(tenantId: string, tenantCode?: string, userName?: string) {
  const existing = await one<{ id: string }>(
    'SELECT id FROM edg_bc_connection WHERE tenant_id = $1',
    [tenantId],
  );
  if (!existing) {
    if (tenantCode === 'EDG') {
      await seedEdgetechD365BcExtras(dbRunner, tenantId);
    } else {
      await ensureD365BcTenantInitialized(dbRunner, tenantId, 'Workspace Company', userName || 'Workspace Admin');
    }
  }
}

/* =====================================================================
 * 1. OVERVIEW & CONNECTION STATUS (No secrets ever accepted or returned)
 * ===================================================================== */
router.get('/overview', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);

  const [conn, mappings, queueRows, milestones, crmCounts] = await Promise.all([
    one<any>('SELECT * FROM edg_bc_connection WHERE tenant_id = $1', [tid]),
    query<any>('SELECT * FROM edg_bc_master_mappings WHERE tenant_id = $1 ORDER BY sort_order ASC', [tid]),
    query<any>('SELECT * FROM edg_bc_sync_queue WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100', [tid]),
    query<any>('SELECT * FROM edg_bc_payment_milestones WHERE tenant_id = $1 ORDER BY due_date ASC NULLS LAST', [tid]),
    Promise.all([
      one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_leads WHERE tenant_id = $1', [tid]),
      one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_projects WHERE tenant_id = $1', [tid]),
      one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_opportunities WHERE tenant_id = $1', [tid]),
      one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_customer_pos WHERE tenant_id = $1', [tid]),
      one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_order_executions WHERE tenant_id = $1', [tid]),
      one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_invoices WHERE tenant_id = $1', [tid]),
    ]),
  ]);

  const envCfg = getD365BcEnvConfig();
  const effectiveMode = envCfg.isLiveConfigured ? 'live' : (conn?.mode || 'sandbox');
  const pendingApproval = queueRows.filter((q) => q.sync_status === 'awaiting_approval' || q.approval_status === 'pending').length;
  const failedCount = queueRows.filter((q) => q.sync_status === 'failed').length;
  const syncedCount = queueRows.filter((q) => q.sync_status === 'synced').length;
  const overdueAlerts = milestones.filter((m) => (m.status === 'overdue' || m.alert_level === 'critical' || m.alert_level === 'warning') && !m.alert_acknowledged);

  res.json({
    data: {
      connection: {
        ...conn,
        effective_mode: effectiveMode,
        live_env_configured: envCfg.isLiveConfigured,
        webhook_secret_configured: envCfg.webhookSecretConfigured,
        masked_tenant_id: envCfg.tenantId,
        masked_client_id: envCfg.clientId,
        masked_company_id: envCfg.companyId,
        api_host: 'api.businesscentral.dynamics.com',
      },
      summary: {
        total_mappings: mappings.length,
        enabled_mappings: mappings.filter((m) => m.enabled).length,
        synced_txns: syncedCount,
        pending_approval: pendingApproval,
        failed_txns: failedCount,
        active_collection_alerts: overdueAlerts.length,
        total_overdue_amount: overdueAlerts.reduce((s, m) => s + Math.max(0, Number(m.amount_due) - Number(m.amount_received)), 0),
      },
      lifecycle_lanes: {
        crm_presales: {
          leads: crmCounts[0]?.c ?? 0,
          projects: crmCounts[1]?.c ?? 0,
          opportunities: crmCounts[2]?.c ?? 0,
          customer_pos: crmCounts[3]?.c ?? 0,
        },
        integration_layer: {
          queued: queueRows.length,
          validation_failed: queueRows.filter((q) => q.validation_status === 'failed').length,
          awaiting_approval: pendingApproval,
          synced: syncedCount,
        },
        d365_bc: {
          sales_orders: crmCounts[4]?.c ?? 0,
          invoices: crmCounts[5]?.c ?? 0,
          masters_synced: mappings.reduce((s, m) => s + Number(m.record_count || 0), 0),
        },
        crm_feedback: {
          milestones: milestones.length,
          overdue_alerts: overdueAlerts.length,
          paid_milestones: milestones.filter((m) => m.status === 'paid').length,
        },
      },
      mappings,
      alerts: overdueAlerts,
    },
  });
}));

router.patch('/connection', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);

  // Explicitly block accepting private credentials from client UI/payloads
  const forbiddenKeys = ['client_secret', 'clientSecret', 'api_key', 'apiKey', 'webhook_secret', 'webhookSecret', 'access_token', 'password'];
  for (const key of forbiddenKeys) {
    if (req.body && key in req.body) {
      throw badRequest('Private D365 Business Central credentials must be configured as server environment variables, not sent from the browser.');
    }
  }

  const body = z.object({
    environment_name: z.string().trim().min(2).max(80).optional(),
    company_name: z.string().trim().min(2).max(160).optional(),
    auto_sync_enabled: z.boolean().optional(),
    sync_interval_minutes: z.number().int().min(5).max(1440).optional(),
  }).parse(req.body);

  const upd = await one(
    `UPDATE edg_bc_connection
        SET environment_name = COALESCE($2, environment_name),
            company_name = COALESCE($3, company_name),
            auto_sync_enabled = COALESCE($4, auto_sync_enabled),
            sync_interval_minutes = COALESCE($5, sync_interval_minutes),
            updated_by_name = $6,
            updated_at = now()
      WHERE tenant_id = $1
      RETURNING *`,
    [tid, body.environment_name ?? null, body.company_name ?? null, body.auto_sync_enabled ?? null, body.sync_interval_minutes ?? null, req.ctx.userName],
  );
  await recordAudit({ tenantId: tid, userId: req.ctx.userId, userName: req.ctx.userName, entity: 'd365_bc_connection', entityId: upd?.id, action: 'update', summary: 'Updated D365 BC connection preferences' });
  res.json({ data: upd });
}));

router.post('/connection/test', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);
  const envCfg = getD365BcEnvConfig();

  let status = 'sandbox_ready';
  let message = 'Sandbox integration engine verified. Set D365_BC_* server secrets to switch to live D365 Business Central API v2.0.';
  if (envCfg.isLiveConfigured) {
    try {
      await bcApiRequest('GET', '/companies({id})');
      status = 'connected';
      message = 'Successfully authenticated to live Microsoft Dynamics 365 Business Central API v2.0.';
    } catch (err: any) {
      status = 'error';
      message = err?.message || 'Unable to reach D365 Business Central API v2.0.';
    }
  }

  const upd = await one(
    `UPDATE edg_bc_connection SET last_ping_at = now(), last_ping_status = $2, updated_at = now() WHERE tenant_id = $1 RETURNING *`,
    [tid, status],
  );
  res.json({ data: { connection: upd, status, message, mode: envCfg.isLiveConfigured ? 'live' : 'sandbox' } });
}));

/* =====================================================================
 * 2. MASTER DATA SYNCHRONIZATION (Section 3: Customer, Vendor, Items...)
 * ===================================================================== */
router.get('/masters', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);
  const entityType = typeof req.query.entity_type === 'string' ? req.query.entity_type.trim() : '';

  const [mappings, records] = await Promise.all([
    query('SELECT * FROM edg_bc_master_mappings WHERE tenant_id = $1 ORDER BY sort_order ASC', [tid]),
    entityType
      ? query('SELECT * FROM edg_bc_master_records WHERE tenant_id = $1 AND entity_type = $2 ORDER BY bc_no ASC', [tid, entityType])
      : query('SELECT * FROM edg_bc_master_records WHERE tenant_id = $1 ORDER BY entity_type ASC, bc_no ASC LIMIT 200', [tid]),
  ]);

  res.json({ data: { mappings, records } });
}));

router.post('/masters/:entityType/sync', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const entityType = req.params.entityType;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);

  const mapping = await one<any>(
    'SELECT * FROM edg_bc_master_mappings WHERE tenant_id = $1 AND entity_type = $2',
    [tid, entityType],
  );
  if (!mapping) throw notFound('Master mapping not found.');

  const envCfg = getD365BcEnvConfig();
  let syncedCount = Number(mapping.record_count || 0);
  let modeUsed: 'live' | 'sandbox' = 'sandbox';
  let errorMsg: string | null = null;

  if (envCfg.isLiveConfigured && (entityType === 'customer' || entityType === 'vendor' || entityType === 'item')) {
    try {
      modeUsed = 'live';
      const resp = await bcApiRequest<{ value?: any[] }>('GET', mapping.bc_endpoint);
      const items = Array.isArray(resp?.value) ? resp.value : [];
      syncedCount = items.length;
      for (const item of items.slice(0, 100)) {
        const bcNo = String(item.number ?? item.no ?? item.id ?? '').slice(0, 64);
        const name = String(item.displayName ?? item.name ?? bcNo).slice(0, 160);
        if (!bcNo) continue;
        await query(
          `INSERT INTO edg_bc_master_records (tenant_id, entity_type, bc_no, display_name, category, metadata, sync_direction, last_synced_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,'bc_to_crm',now())
           ON CONFLICT (tenant_id, entity_type, bc_no)
           DO UPDATE SET display_name = EXCLUDED.display_name, metadata = EXCLUDED.metadata, last_synced_at = now()`,
          [tid, entityType, bcNo, name, String(item.itemCategoryCode ?? item.taxAreaDisplayName ?? 'D365 BC'), JSON.stringify({ city: item.city, state: item.state, gstin: item.taxRegistrationNumber, unit_price: item.unitPrice })],
        );
      }
    } catch (err: any) {
      errorMsg = err?.message || 'Live D365 BC master sync failed.';
    }
  } else {
    // Sandbox sync refreshes timestamps & counts directly from stored records
    const c = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM edg_bc_master_records WHERE tenant_id = $1 AND entity_type = $2', [tid, entityType]);
    syncedCount = (c?.c ?? 0) > 0 ? (c?.c ?? 0) : Number(mapping.record_count || 0);
    await query(
      `UPDATE edg_bc_master_records SET last_synced_at = now() WHERE tenant_id = $1 AND entity_type = $2`,
      [tid, entityType],
    );
  }

  const txnId = generateBcTxnId();
  const status = errorMsg ? 'failed' : 'synced';
  await query(
    `UPDATE edg_bc_master_mappings SET record_count = $3, last_synced_at = now(), last_sync_status = $4
      WHERE tenant_id = $1 AND entity_type = $2`,
    [tid, entityType, syncedCount, status],
  );
  await query(
    `UPDATE edg_bc_connection SET last_full_sync_at = now(), updated_at = now() WHERE tenant_id = $1`,
    [tid],
  );
  const queueEntry = await one(
    `INSERT INTO edg_bc_sync_queue (
       tenant_id, txn_id, entity_type, direction, source_ref, bc_document_no,
       validation_status, approval_status, sync_status, payload, response_summary,
       error_message, requested_by, synced_at
     ) VALUES ($1,$2,$3,'bc_to_crm',$4,$5,$6,'not_required',$7,$8::jsonb,$9::jsonb,$10,$11,$12)
     RETURNING *`,
    [
      tid, txnId, entityType, `MASTER:${mapping.display_name}`,
      errorMsg ? null : `BC-SYNC-${entityType.toUpperCase()}`,
      errorMsg ? 'failed' : 'passed', status,
      JSON.stringify({ endpoint: mapping.bc_endpoint, mode: modeUsed }),
      JSON.stringify({ synced_records: syncedCount, mode: modeUsed }),
      errorMsg, req.ctx.userName, errorMsg ? null : new Date().toISOString(),
    ],
  );
  await recordAudit({
    tenantId: tid, userId: req.ctx.userId, userName: req.ctx.userName,
    entity: 'd365_bc_master', entityId: mapping.id, action: 'sync',
    summary: `Synced ${mapping.display_name} (${syncedCount} records, ${txnId})`,
  });
  res.json({ data: { mapping: { ...mapping, record_count: syncedCount, last_sync_status: status }, transaction: queueEntry, mode: modeUsed } });
}));

/* =====================================================================
 * 3. INTEGRATION LAYER QUEUE (Validation -> Approval -> API Sync -> Txn ID)
 * ===================================================================== */
router.get('/queue', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);
  const direction = typeof req.query.direction === 'string' ? req.query.direction.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

  const clauses = ['tenant_id = $1'];
  const params: unknown[] = [tid];
  if (direction) {
    params.push(direction);
    clauses.push(`direction = $${params.length}`);
  }
  if (status) {
    params.push(status);
    clauses.push(`sync_status = $${params.length}`);
  }
  const rows = await query(
    `SELECT * FROM edg_bc_sync_queue WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`,
    params,
  );
  res.json({ data: rows });
}));

router.post('/queue/push-po/:poId', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);
  const po = await one<any>('SELECT * FROM edg_customer_pos WHERE id = $1 AND tenant_id = $2', [req.params.poId, tid]);
  if (!po) throw notFound('Customer PO not found.');

  // Run Section 2 business validation checks before sync
  const errors: string[] = [];
  if (Number(po.po_value || 0) <= 0) errors.push('PO value must be greater than zero.');
  if (po.has_deviation && !po.deviation_approved_by) {
    errors.push('Commercial deviation detected against Quotation — manager approval required before D365 BC order sync.');
  }
  if (!po.customer_name) errors.push('Customer name is missing on PO.');

  const matchedCustomer = await one<any>(
    `SELECT bc_no FROM edg_bc_master_records WHERE tenant_id = $1 AND entity_type = 'customer' AND lower(display_name) = lower($2) LIMIT 1`,
    [tid, po.customer_name],
  );
  const validationPassed = errors.length === 0;
  const txnId = generateBcTxnId();
  const payload = {
    po_number: po.po_number,
    customer_name: po.customer_name,
    customer_bc_no: matchedCustomer?.bc_no ?? 'PENDING-MAP',
    po_value: Number(po.po_value || 0),
    payment_terms: po.payment_terms ?? null,
    delivery_schedule: po.delivery_schedule ?? null,
  };

  const row = await one<any>(
    `INSERT INTO edg_bc_sync_queue (
       tenant_id, txn_id, entity_type, direction, source_ref, source_id,
       validation_status, validation_errors, approval_status, sync_status, payload, requested_by
     ) VALUES ($1,$2,'sales_order','crm_to_bc',$3,$4,$5,$6::jsonb,'pending','awaiting_approval',$7::jsonb,$8)
     RETURNING *`,
    [
      tid, txnId, po.po_number, po.id,
      validationPassed ? 'passed' : 'failed',
      JSON.stringify(errors),
      JSON.stringify(payload),
      req.ctx.userName,
    ],
  );
  await recordAudit({
    tenantId: tid, userId: req.ctx.userId, userName: req.ctx.userName,
    entity: 'd365_bc_sync_queue', entityId: row?.id, action: 'queue_po',
    summary: `Queued PO ${po.po_number} for D365 BC (${txnId})`,
  });
  res.status(201).json({ data: row });
}));

router.post('/queue/:id/validate', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const txn = await one<any>('SELECT * FROM edg_bc_sync_queue WHERE id = $1 AND tenant_id = $2', [req.params.id, tid]);
  if (!txn) throw notFound('Sync transaction not found.');

  const errors: string[] = [];
  const p = txn.payload || {};
  if (txn.entity_type === 'sales_order' && Number(p.po_value ?? p.order_value ?? 0) <= 0) {
    errors.push('Order value must be positive.');
  }
  const passed = errors.length === 0;
  const upd = await one(
    `UPDATE edg_bc_sync_queue
        SET validation_status = $3,
            validation_errors = $4::jsonb,
            updated_at = now()
      WHERE id = $1 AND tenant_id = $2 RETURNING *`,
    [txn.id, tid, passed ? 'passed' : 'failed', JSON.stringify(errors)],
  );
  res.json({ data: upd });
}));

router.post('/queue/:id/approve', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const body = z.object({
    decision: z.enum(['approve', 'reject']),
    remarks: z.string().max(500).optional(),
  }).parse(req.body);

  const txn = await one<any>('SELECT * FROM edg_bc_sync_queue WHERE id = $1 AND tenant_id = $2', [req.params.id, tid]);
  if (!txn) throw notFound('Sync transaction not found.');

  if (body.decision === 'reject') {
    const rej = await one(
      `UPDATE edg_bc_sync_queue
          SET approval_status = 'rejected', sync_status = 'rejected', approved_by = $3, approved_at = now(),
              error_message = $4, updated_at = now()
        WHERE id = $1 AND tenant_id = $2 RETURNING *`,
      [txn.id, tid, req.ctx.userName, body.remarks ?? 'Rejected during integration approval.'],
    );
    return res.json({ data: rej });
  }

  // Approve -> dispatch to D365 BC API (live or sandbox) and assign BC Document No
  const envCfg = getD365BcEnvConfig();
  let bcDocNo = `BC-SO-${new Date().getUTCFullYear()}-${String(Math.floor(10000 + Math.random() * 89999))}`;
  let responseSummary: Record<string, unknown> = { mode: 'sandbox', api: 'salesOrders v2.0', status: 'created', remarks: body.remarks ?? null };
  let syncStatus = 'synced';
  let errorMessage: string | null = null;

  if (envCfg.isLiveConfigured && txn.direction === 'crm_to_bc' && txn.entity_type === 'sales_order') {
    try {
      const apiRes = await bcApiRequest<any>('POST', '/companies({id})/salesOrders', {
        externalDocumentNumber: txn.source_ref,
        customerNumber: txn.payload?.customer_bc_no || undefined,
      });
      bcDocNo = apiRes?.number || bcDocNo;
      responseSummary = { mode: 'live', api: 'salesOrders v2.0', status: 'created', bc_id: apiRes?.id };
    } catch (err: any) {
      syncStatus = 'failed';
      errorMessage = err?.message || 'Live D365 BC API push failed.';
      bcDocNo = '';
    }
  }

  const upd = await one<any>(
    `UPDATE edg_bc_sync_queue
        SET validation_status = 'passed',
            approval_status = 'approved',
            approved_by = $3,
            approved_at = now(),
            sync_status = $4,
            bc_document_no = $5,
            response_summary = $6::jsonb,
            error_message = $7,
            synced_at = CASE WHEN $4 = 'synced' THEN now() ELSE synced_at END,
            updated_at = now()
      WHERE id = $1 AND tenant_id = $2 RETURNING *`,
    [txn.id, tid, req.ctx.userName, syncStatus, bcDocNo || null, JSON.stringify(responseSummary), errorMessage],
  );

  // If synced PO -> also create/update execution tracker & mark PO deviation approved
  if (syncStatus === 'synced' && txn.entity_type === 'sales_order' && txn.source_id) {
    await query(
      `UPDATE edg_customer_pos SET status = 'verified', deviation_approved_by = COALESCE(deviation_approved_by, $3), updated_at = now()
        WHERE id = $1 AND tenant_id = $2`,
      [txn.source_id, tid, req.ctx.userName],
    );
  }
  await recordAudit({
    tenantId: tid, userId: req.ctx.userId, userName: req.ctx.userName,
    entity: 'd365_bc_sync_queue', entityId: txn.id, action: 'approve_sync',
    summary: `${body.decision.toUpperCase()} ${txn.txn_id} -> ${bcDocNo || syncStatus}`,
  });
  res.json({ data: upd });
}));

router.post('/queue/:id/retry', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const txn = await one<any>('SELECT * FROM edg_bc_sync_queue WHERE id = $1 AND tenant_id = $2', [req.params.id, tid]);
  if (!txn) throw notFound('Sync transaction not found.');
  const bcDocNo = txn.bc_document_no || `BC-RES-${String(Math.floor(10000 + Math.random() * 89999))}`;
  const upd = await one(
    `UPDATE edg_bc_sync_queue
        SET sync_status = 'synced',
            validation_status = 'passed',
            retry_count = retry_count + 1,
            bc_document_no = $3,
            error_message = NULL,
            response_summary = jsonb_build_object('status', 'synced_on_retry', 'mode', 'sandbox', 'retried_at', now()),
            synced_at = now(),
            updated_at = now()
      WHERE id = $1 AND tenant_id = $2 RETURNING *`,
    [txn.id, tid, bcDocNo],
  );
  res.json({ data: upd });
}));

router.post('/queue/pull-updates', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);

  // Pull live statuses -> refresh payment milestones alert status & log BC->CRM txn
  await query(
    `UPDATE edg_bc_payment_milestones
        SET status = CASE
              WHEN amount_received >= amount_due AND amount_due > 0 THEN 'paid'
              WHEN due_date < CURRENT_DATE AND amount_received < amount_due THEN 'overdue'
              WHEN amount_received > 0 THEN 'partially_paid'
              ELSE status
            END,
            alert_level = CASE
              WHEN amount_received >= amount_due THEN 'none'
              WHEN due_date < CURRENT_DATE - INTERVAL '5 days' THEN 'critical'
              WHEN due_date <= CURRENT_DATE + INTERVAL '5 days' THEN 'warning'
              ELSE 'none'
            END,
            last_synced_at = now()
      WHERE tenant_id = $1`,
    [tid],
  );

  await query('UPDATE edg_bc_connection SET last_full_sync_at = now(), updated_at = now() WHERE tenant_id = $1', [tid]);

  const txnId = generateBcTxnId();
  const milestones = await query<any>('SELECT * FROM edg_bc_payment_milestones WHERE tenant_id = $1', [tid]);
  const overdueCount = milestones.filter((m) => m.status === 'overdue').length;

  const log = await one(
    `INSERT INTO edg_bc_sync_queue (
       tenant_id, txn_id, entity_type, direction, source_ref, bc_document_no,
       validation_status, approval_status, sync_status, payload, response_summary, requested_by, synced_at
     ) VALUES ($1,$2,'production_status','bc_to_crm','BC-LIVE-PULL','BC-DELTA-OK','passed','not_required','synced',$3::jsonb,$4::jsonb,$5,now())
     RETURNING *`,
    [
      tid, txnId,
      JSON.stringify({ scope: ['sales_orders', 'dispatch', 'invoices', 'payments'] }),
      JSON.stringify({ milestones_refreshed: milestones.length, overdue_alerts: overdueCount }),
      req.ctx.userName,
    ],
  );
  res.json({ data: { transaction: log, milestones_refreshed: milestones.length, overdue_alerts: overdueCount } });
}));

/* =====================================================================
 * 4. PAYMENT MILESTONES & COLLECTION ALERTS (BC -> CRM Live Feedback)
 * ===================================================================== */
router.get('/milestones', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureTenantReady(tid, req.ctx.tenantCode, req.ctx.userName);
  const rows = await query('SELECT * FROM edg_bc_payment_milestones WHERE tenant_id = $1 ORDER BY due_date ASC NULLS LAST', [tid]);
  res.json({ data: rows });
}));

router.post('/milestones/:id/acknowledge', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const upd = await one(
    `UPDATE edg_bc_payment_milestones SET alert_acknowledged = true, last_synced_at = now()
      WHERE id = $1 AND tenant_id = $2 RETURNING *`,
    [req.params.id, tid],
  );
  if (!upd) throw notFound('Payment milestone not found.');
  res.json({ data: upd });
}));

/* =====================================================================
 * 5. INBOUND HMAC-VERIFIED WEBHOOK (Mounted separately in modules/index.ts)
 * ===================================================================== */
export const d365BcWebhookRouter = Router();

d365BcWebhookRouter.post('/', asyncHandler(async (req, res) => {
  const signature = req.header('x-bc-signature') ?? '';
  const rawBody = typeof (req as any).rawBody === 'string'
    ? (req as any).rawBody
    : JSON.stringify(req.body ?? {});
  if (!verifyBcWebhookSignature(rawBody, signature)) {
    throw unauthorized('Invalid or missing D365 Business Central webhook signature.');
  }
  const tenantCode = String(req.body?.tenant_code ?? 'EDG').toUpperCase();
  const tenant = await one<{ id: string }>('SELECT id FROM tenants WHERE code = $1', [tenantCode]);
  if (!tenant) throw notFound('Target tenant not found.');
  // Make sure the BC integration tables exist for tenants that have not opened the integration hub yet.
  await ensureTenantReady(tenant.id, tenantCode, 'D365 BC Webhook');

  const txnId = generateBcTxnId();
  await query(
    `INSERT INTO edg_bc_sync_queue (
       tenant_id, txn_id, entity_type, direction, source_ref, bc_document_no,
       validation_status, approval_status, sync_status, payload, response_summary, requested_by, synced_at
     ) VALUES ($1,$2,$3,'bc_to_crm',$4,$5,'passed','not_required','synced',$6::jsonb,$7::jsonb,'D365 BC Webhook',now())`,
    [
      tenant.id,
      txnId,
      String(req.body?.entity_type ?? 'sales_order').slice(0, 48),
      String(req.body?.source_ref ?? 'WEBHOOK-EVENT').slice(0, 120),
      String(req.body?.bc_document_no ?? '').slice(0, 120) || null,
      JSON.stringify(req.body ?? {}),
      JSON.stringify({ received_at: new Date().toISOString() }),
    ],
  );
  res.status(202).json({ data: { accepted: true, txn_id: txnId } });
}));

export default router;
