import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission } from '../middleware/auth';
import { requirePlanFeature } from '../core/plans';
import { asyncHandler, badRequest, notFound, paginate } from '../core/http';
import { one, query, withTransaction } from '../db';
import { recordAudit } from '../core/audit';
import { listEntitySpecs, MappingInput } from '../integrations/googleEntityRegistry';
import {
  addWorksheetToSpreadsheet,
  approveSyncRequest,
  computeNextRunAt,
  configureGoogleSyncEmail,
  connectGoogleAccount,
  createOrRegisterSpreadsheet,
  disconnectGoogleAccount,
  exchangeAndConnectGoogleCode,
  executeExportToSheets,
  executeImportFromSheets,
  executeTwoWaySync,
  getGoogleIntegrationStatus,
  getTenantGoogleSettings,
  listAndCacheSpreadsheets,
  listAndCacheWorksheets,
  previewExportToSheets,
  previewImportFromSheets,
  previewTwoWaySync,
  rejectSyncRequest,
  resolveSyncConflict,
  retryFailedSyncJob,
  rollbackSyncJob,
  saveFieldMappingsForConfig,
  setPrimaryGoogleConnection,
  updateTenantGoogleSettings,
} from '../integrations/googleSyncEngine';

const router = Router();
router.use(authenticate);

function getGoogleHeaderToken(req: any): string | null {
  const raw = req.headers['x-google-access-token'];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

const mappingSchema = z.object({
  sheet_column: z.string().min(1).max(200),
  flo360_field: z.string().min(1).max(120),
  field_label: z.string().max(160).nullable().optional(),
  data_type: z.string().max(40).optional(),
  is_required: z.boolean().optional(),
  is_sensitive: z.boolean().optional(),
  is_key_field: z.boolean().optional(),
  sync_direction: z.enum(['import', 'export', 'two_way']).optional(),
  source_of_truth: z.enum(['flo360', 'sheets', 'configurable']).optional(),
  default_value: z.string().max(400).nullable().optional(),
  transform_rule: z.string().max(80).nullable().optional(),
  column_order: z.number().int().min(0).max(200).optional(),
});

/* --------------------------- Status & Entities ------------------------- */
router.get(
  '/status',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const status = await getGoogleIntegrationStatus(req.ctx.tenantId);
    res.json({ data: status });
  }),
);

router.get(
  '/entities',
  requirePermission('integrations:read'),
  asyncHandler(async (_req, res) => {
    res.json({ data: listEntitySpecs() });
  }),
);

/* ----------------------- Google Account OAuth -------------------------- */
router.post(
  '/connect',
  requirePermission('integrations:write'),
  requirePlanFeature('google_sheets_sync'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      access_token: z.string().min(16).optional(),
      google_email: z.string().email().optional(),
      google_name: z.string().max(200).optional(),
      avatar_url: z.string().max(500).optional(),
      scopes: z.array(z.string()).optional(),
      expires_in: z.number().int().positive().optional(),
      reassign_configurations: z.boolean().optional(),
      replace_previous: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('Invalid connection payload.', parsed.error.flatten());
    const token = getGoogleHeaderToken(req) ?? parsed.data.access_token;
    if (!token) throw badRequest('Google OAuth access token is required.');

    const conn = await connectGoogleAccount(
      req.ctx,
      {
        accessToken: token,
        googleEmail: parsed.data.google_email,
        googleName: parsed.data.google_name,
        avatarUrl: parsed.data.avatar_url,
        scopes: parsed.data.scopes,
        expiresInSec: parsed.data.expires_in,
        reassignConfigurations: parsed.data.reassign_configurations,
        replacePrevious: parsed.data.replace_previous,
      },
      req.ip,
    );
    res.json({ data: conn });
  }),
);

router.post(
  '/exchange-code',
  requirePermission('integrations:write'),
  requirePlanFeature('google_sheets_sync'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      code: z.string().min(8),
      redirect_uri: z.string().max(300).optional(),
      reassign_configurations: z.boolean().optional(),
      replace_previous: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('A valid Google OAuth authorization code is required.', parsed.error.flatten());
    const conn = await exchangeAndConnectGoogleCode(
      req.ctx,
      {
        code: parsed.data.code,
        redirectUri: parsed.data.redirect_uri,
        reassignConfigurations: parsed.data.reassign_configurations,
        replacePrevious: parsed.data.replace_previous,
      },
      req.ip,
    );
    res.json({ data: conn });
  }),
);

router.post(
  '/connections/configure',
  requirePermission('integrations:write'),
  requirePlanFeature('google_sheets_sync'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      google_email: z.string().email(),
      google_name: z.string().max(200).optional(),
      set_primary: z.boolean().optional(),
      reassign_configurations: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('A valid Google email address is required.', parsed.error.flatten());
    const conn = await configureGoogleSyncEmail(
      req.ctx,
      {
        googleEmail: parsed.data.google_email,
        googleName: parsed.data.google_name,
        setPrimary: parsed.data.set_primary,
        reassignConfigurations: parsed.data.reassign_configurations,
      },
      req.ip,
    );
    res.json({ data: conn });
  }),
);

router.post(
  '/connections/:id/set-primary',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      reassign_configurations: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('Invalid payload.', parsed.error.flatten());
    const updated = await setPrimaryGoogleConnection(
      req.ctx,
      req.params.id,
      { reassignConfigurations: parsed.data.reassign_configurations },
      req.ip,
    );
    res.json({ data: updated });
  }),
);

router.post(
  '/disconnect',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const connectionId = typeof req.body?.connection_id === 'string' ? req.body.connection_id : undefined;
    const result = await disconnectGoogleAccount(req.ctx, connectionId, req.ip);
    res.json({ data: result });
  }),
);

/* -------------------- Spreadsheets & Worksheets ------------------------ */
router.get(
  '/spreadsheets',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const search = typeof req.query.q === 'string' ? req.query.q : undefined;
    const live = req.query.live !== 'false';
    const result = await listAndCacheSpreadsheets(req.ctx, {
      headerToken: getGoogleHeaderToken(req),
      search,
      live,
    });
    res.json(result);
  }),
);

router.post(
  '/spreadsheets',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      title: z.string().min(1).max(200),
      worksheet_title: z.string().min(1).max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Spreadsheet title is required.', parsed.error.flatten());
    const created = await createOrRegisterSpreadsheet(
      req.ctx,
      {
        title: parsed.data.title,
        worksheetTitle: parsed.data.worksheet_title,
        headerToken: getGoogleHeaderToken(req),
      },
      req.ip,
    );
    res.status(201).json({ data: created });
  }),
);

router.get(
  '/spreadsheets/:id/worksheets',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const previewWorksheet = typeof req.query.preview === 'string' ? req.query.preview : undefined;
    const result = await listAndCacheWorksheets(req.ctx, req.params.id, {
      headerToken: getGoogleHeaderToken(req),
      previewWorksheet,
    });
    res.json(result);
  }),
);

router.post(
  '/spreadsheets/:id/worksheets',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({ title: z.string().min(1).max(120) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Worksheet title is required.');
    const created = await addWorksheetToSpreadsheet(
      req.ctx,
      req.params.id,
      parsed.data.title,
      getGoogleHeaderToken(req),
    );
    res.status(201).json({ data: created });
  }),
);

/* ---------------- Configurations & Field Mappings ---------------------- */
router.get(
  '/configurations',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const rows = await query<any>(
      `SELECT c.*,
              (SELECT COUNT(*)::int FROM google_field_mappings m WHERE m.configuration_id = c.id) AS mapping_count,
              (SELECT COUNT(*)::int FROM google_sync_schedules s WHERE s.configuration_id = c.id AND s.status = 'active') AS active_schedule_count
         FROM google_sync_configurations c
        WHERE c.tenant_id = $1
        ORDER BY c.updated_at DESC`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/configurations',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(180),
      spreadsheet_id: z.string().min(6).max(160),
      spreadsheet_title: z.string().min(1).max(200),
      worksheet_title: z.string().min(1).max(160),
      entity_type: z.string().min(2).max(60),
      direction: z.enum(['import', 'export', 'two_way']).default('two_way'),
      execution_mode: z.enum(['manual', 'scheduled']).default('manual'),
      approval_policy: z.enum(['always_require', 'updates_and_sensitive', 'sensitive_only', 'auto_low_risk']).default('updates_and_sensitive'),
      conflict_policy: z.enum(['flo360_wins', 'sheets_wins', 'field_level', 'manual']).default('field_level'),
      match_keys: z.array(z.string()).default(['code', 'email']),
      allow_deletions: z.boolean().default(false),
      include_restricted_fields: z.boolean().default(false),
      mappings: z.array(mappingSchema).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid sync configuration.', parsed.error.flatten());
    const d = parsed.data;

    const activeConn = await one<{ id: string }>(
      `SELECT id FROM google_connections WHERE tenant_id = $1 AND status = 'connected' ORDER BY is_primary DESC LIMIT 1`,
      [req.ctx.tenantId],
    );

    const created = await withTransaction(async (client) => {
      const cfgRes = await client.query<any>(
        `INSERT INTO google_sync_configurations (
           tenant_id, name, connection_id, spreadsheet_id, spreadsheet_title, worksheet_title,
           entity_type, direction, execution_mode, approval_policy, conflict_policy,
           match_keys, allow_deletions, include_restricted_fields, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING *`,
        [
          req.ctx.tenantId,
          d.name.trim(),
          activeConn?.id ?? null,
          d.spreadsheet_id.trim(),
          d.spreadsheet_title.trim(),
          d.worksheet_title.trim(),
          d.entity_type,
          d.direction,
          d.execution_mode,
          d.approval_policy,
          d.conflict_policy,
          d.match_keys,
          false, // Hard safeguard: deletions never auto-enabled without explicit override
          d.include_restricted_fields,
          req.ctx.userId,
        ],
      );
      const cfg = cfgRes.rows[0];
      let mappings: any[] = [];
      if (d.mappings?.length) {
        mappings = await saveFieldMappingsForConfig(req.ctx.tenantId, cfg.id, d.entity_type, d.mappings as MappingInput[], client);
      }
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'google_sync_configurations',
          entityId: cfg.id,
          action: 'create',
          summary: `Created Google Sheets sync configuration "${cfg.name}" (${cfg.entity_type})`,
          ip: req.ip,
        },
        client,
      );
      return { ...cfg, mappings };
    });

    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/configurations/:id',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(180).optional(),
      connection_id: z.string().uuid().optional(),
      direction: z.enum(['import', 'export', 'two_way']).optional(),
      execution_mode: z.enum(['manual', 'scheduled']).optional(),
      approval_policy: z.enum(['always_require', 'updates_and_sensitive', 'sensitive_only', 'auto_low_risk']).optional(),
      conflict_policy: z.enum(['flo360_wins', 'sheets_wins', 'field_level', 'manual']).optional(),
      match_keys: z.array(z.string()).optional(),
      status: z.enum(['active', 'paused', 'disabled']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid configuration update.', parsed.error.flatten());
    const d = parsed.data;

    if (d.connection_id) {
      const conn = await one<{ id: string; status: string }>(
        `SELECT id, status FROM google_connections WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, d.connection_id],
      );
      if (!conn) throw badRequest('Selected Google account connection not found in this workspace.');
      if (conn.status !== 'connected') throw badRequest('Selected Google account is not currently connected.');
    }

    const updated = await one<any>(
      `UPDATE google_sync_configurations
          SET name = COALESCE($3, name),
              connection_id = COALESCE($4, connection_id),
              direction = COALESCE($5, direction),
              execution_mode = COALESCE($6, execution_mode),
              approval_policy = COALESCE($7, approval_policy),
              conflict_policy = COALESCE($8, conflict_policy),
              match_keys = COALESCE($9, match_keys),
              status = COALESCE($10, status),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING *`,
      [
        req.ctx.tenantId,
        req.params.id,
        d.name ?? null,
        d.connection_id ?? null,
        d.direction ?? null,
        d.execution_mode ?? null,
        d.approval_policy ?? null,
        d.conflict_policy ?? null,
        d.match_keys ?? null,
        d.status ?? null,
      ],
    );
    if (!updated) throw notFound('Sync configuration not found.');
    res.json({ data: updated });
  }),
);

router.delete(
  '/configurations/:id',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const del = await one<{ id: string }>(
      `DELETE FROM google_sync_configurations WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!del) throw notFound('Sync configuration not found.');
    res.json({ data: { ok: true, id: del.id } });
  }),
);

router.get(
  '/configurations/:id/mappings',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const cfg = await one<any>(
      `SELECT * FROM google_sync_configurations WHERE tenant_id = $1 AND id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!cfg) throw notFound('Sync configuration not found.');
    const rows = await query<any>(
      `SELECT * FROM google_field_mappings WHERE tenant_id = $1 AND configuration_id = $2 ORDER BY column_order ASC`,
      [req.ctx.tenantId, cfg.id],
    );
    res.json({ configuration: cfg, data: rows });
  }),
);

router.put(
  '/configurations/:id/mappings',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const cfg = await one<any>(
      `SELECT * FROM google_sync_configurations WHERE tenant_id = $1 AND id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!cfg) throw notFound('Sync configuration not found.');

    const schema = z.object({ mappings: z.array(mappingSchema) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid field mappings.', parsed.error.flatten());

    const saved = await saveFieldMappingsForConfig(
      req.ctx.tenantId,
      cfg.id,
      cfg.entity_type,
      parsed.data.mappings as MappingInput[],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'google_field_mappings',
      entityId: cfg.id,
      action: 'update',
      summary: `Updated ${saved.length} field mappings for "${cfg.name}"`,
      ip: req.ip,
    });
    res.json({ data: saved });
  }),
);

/* ------------------------- Schedules CRUD ------------------------------ */
router.get(
  '/schedules',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const rows = await query<any>(
      `SELECT s.*, c.name AS config_name, c.entity_type, c.spreadsheet_title, c.worksheet_title, c.approval_policy
         FROM google_sync_schedules s
         JOIN google_sync_configurations c ON c.id = s.configuration_id
        WHERE s.tenant_id = $1
        ORDER BY s.updated_at DESC`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/schedules',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      configuration_id: z.string().uuid(),
      direction: z.enum(['import', 'export', 'two_way']).default('two_way'),
      frequency: z.enum(['manual', 'hourly', 'daily', 'weekly', 'custom']).default('daily'),
      cron_expression: z.string().max(80).nullable().optional(),
      interval_minutes: z.number().int().min(15).max(43200).default(1440),
      timezone: z.string().min(2).max(80).default('Asia/Kolkata'),
      notify_on_failure: z.boolean().default(true),
      notify_emails: z.array(z.string().email()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid schedule payload.', parsed.error.flatten());
    const d = parsed.data;

    const cfg = await one<any>(
      `SELECT id, name FROM google_sync_configurations WHERE tenant_id = $1 AND id = $2`,
      [req.ctx.tenantId, d.configuration_id],
    );
    if (!cfg) throw notFound('Sync configuration not found.');

    const nextRun = computeNextRunAt(d.frequency, d.interval_minutes);
    const created = await one<any>(
      `INSERT INTO google_sync_schedules (
         tenant_id, configuration_id, direction, frequency, cron_expression, interval_minutes,
         timezone, status, notify_on_failure, notify_emails, next_run_at, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'active',$8,$9,$10,$11)
       RETURNING *`,
      [
        req.ctx.tenantId,
        d.configuration_id,
        d.direction,
        d.frequency,
        d.cron_expression ?? null,
        d.interval_minutes,
        d.timezone,
        d.notify_on_failure,
        d.notify_emails,
        nextRun,
        req.ctx.userId,
      ],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'google_sync_schedules',
      entityId: created.id,
      action: 'create',
      summary: `Created ${d.frequency} ${d.direction} sync schedule for "${cfg.name}"`,
      ip: req.ip,
    });
    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/schedules/:id',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      direction: z.enum(['import', 'export', 'two_way']).optional(),
      frequency: z.enum(['manual', 'hourly', 'daily', 'weekly', 'custom']).optional(),
      cron_expression: z.string().max(80).nullable().optional(),
      interval_minutes: z.number().int().min(15).max(43200).optional(),
      timezone: z.string().min(2).max(80).optional(),
      status: z.enum(['active', 'paused', 'disabled']).optional(),
      notify_on_failure: z.boolean().optional(),
      notify_emails: z.array(z.string().email()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid schedule update.', parsed.error.flatten());
    const d = parsed.data;

    const existing = await one<any>(
      `SELECT * FROM google_sync_schedules WHERE tenant_id = $1 AND id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!existing) throw notFound('Schedule not found.');

    const freq = d.frequency ?? existing.frequency;
    const mins = d.interval_minutes ?? existing.interval_minutes;
    const status = d.status ?? existing.status;
    const nextRun = status === 'active' ? computeNextRunAt(freq, mins) : null;

    const updated = await one<any>(
      `UPDATE google_sync_schedules
          SET direction = COALESCE($3, direction),
              frequency = $4,
              cron_expression = COALESCE($5, cron_expression),
              interval_minutes = $6,
              timezone = COALESCE($7, timezone),
              status = $8,
              notify_on_failure = COALESCE($9, notify_on_failure),
              notify_emails = COALESCE($10, notify_emails),
              next_run_at = $11,
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING *`,
      [
        req.ctx.tenantId,
        req.params.id,
        d.direction ?? null,
        freq,
        d.cron_expression ?? null,
        mins,
        d.timezone ?? null,
        status,
        d.notify_on_failure ?? null,
        d.notify_emails ?? null,
        nextRun,
      ],
    );
    res.json({ data: updated });
  }),
);

router.delete(
  '/schedules/:id',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const del = await one<{ id: string }>(
      `DELETE FROM google_sync_schedules WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!del) throw notFound('Schedule not found.');
    res.json({ data: { ok: true, id: del.id } });
  }),
);

/* ----------------------- Import Preview / Execute ---------------------- */
const importBodySchema = z.object({
  configuration_id: z.string().uuid().optional(),
  spreadsheet_id: z.string().min(6).max(160),
  spreadsheet_title: z.string().max(200).optional(),
  worksheet_title: z.string().min(1).max(160),
  entity_type: z.string().min(2).max(60),
  mappings: z.array(mappingSchema).optional(),
  match_keys: z.array(z.string()).optional(),
  approval_policy: z.enum(['always_require', 'updates_and_sensitive', 'sensitive_only', 'auto_low_risk']).optional(),
  idempotency_key: z.string().max(120).optional(),
});

router.post(
  '/import/preview',
  requirePermission('integrations:sync'),
  asyncHandler(async (req, res) => {
    const parsed = importBodySchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid import preview request.', parsed.error.flatten());
    const d = parsed.data;
    const data = await previewImportFromSheets(req.ctx, {
      configurationId: d.configuration_id,
      spreadsheetId: d.spreadsheet_id,
      spreadsheetTitle: d.spreadsheet_title,
      worksheetTitle: d.worksheet_title,
      entityType: d.entity_type,
      mappings: d.mappings as MappingInput[] | undefined,
      matchKeys: d.match_keys,
      approvalPolicy: d.approval_policy,
      headerToken: getGoogleHeaderToken(req),
    });
    res.json({ data });
  }),
);

router.post(
  '/import/execute',
  requirePermission('integrations:sync'),
  requirePlanFeature('google_sheets_sync'),
  asyncHandler(async (req, res) => {
    const parsed = importBodySchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid import execute request.', parsed.error.flatten());
    const d = parsed.data;
    const data = await executeImportFromSheets(
      req.ctx,
      {
        configurationId: d.configuration_id,
        spreadsheetId: d.spreadsheet_id,
        spreadsheetTitle: d.spreadsheet_title,
        worksheetTitle: d.worksheet_title,
        entityType: d.entity_type,
        mappings: d.mappings as MappingInput[] | undefined,
        matchKeys: d.match_keys,
        approvalPolicy: d.approval_policy,
        idempotencyKey: d.idempotency_key,
        headerToken: getGoogleHeaderToken(req),
      },
      req.ip,
    );
    res.json({ data });
  }),
);

/* ----------------------- Export Preview / Execute ---------------------- */
const exportBodySchema = z.object({
  configuration_id: z.string().uuid().optional(),
  spreadsheet_id: z.string().min(6).max(160),
  spreadsheet_title: z.string().max(200).optional(),
  worksheet_title: z.string().min(1).max(160),
  create_new_worksheet: z.boolean().optional(),
  entity_type: z.string().min(2).max(60),
  columns: z.array(z.string()).optional(),
  include_restricted_fields: z.boolean().optional(),
  filter_status: z.string().max(60).optional(),
  search: z.string().max(120).optional(),
  write_mode: z.enum(['replace', 'append']).optional(),
  idempotency_key: z.string().max(120).optional(),
});

router.post(
  '/export/preview',
  requirePermission('integrations:sync'),
  asyncHandler(async (req, res) => {
    const parsed = exportBodySchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid export preview request.', parsed.error.flatten());
    const d = parsed.data;
    const preview = await previewExportToSheets(req.ctx, {
      configurationId: d.configuration_id,
      spreadsheetId: d.spreadsheet_id,
      spreadsheetTitle: d.spreadsheet_title,
      worksheetTitle: d.worksheet_title,
      createNewWorksheet: d.create_new_worksheet,
      entityType: d.entity_type,
      columns: d.columns,
      includeRestrictedFields: d.include_restricted_fields,
      filterStatus: d.filter_status,
      search: d.search,
      writeMode: d.write_mode,
    });
    res.json({
      data: {
        entity_type: preview.entity_type,
        entity_label: preview.entity_label,
        spreadsheet_id: preview.spreadsheet_id,
        worksheet_title: preview.worksheet_title,
        headers: preview.headers,
        selected_fields: preview.selected_fields,
        restricted_fields_stripped: preview.restricted_fields_stripped,
        total_records: preview.total_records,
        sample_rows: preview.sample_rows,
      },
    });
  }),
);

router.post(
  '/export/execute',
  requirePermission('integrations:sync'),
  requirePlanFeature('google_sheets_sync'),
  asyncHandler(async (req, res) => {
    const parsed = exportBodySchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid export execute request.', parsed.error.flatten());
    const d = parsed.data;
    const data = await executeExportToSheets(
      req.ctx,
      {
        configurationId: d.configuration_id,
        spreadsheetId: d.spreadsheet_id,
        spreadsheetTitle: d.spreadsheet_title,
        worksheetTitle: d.worksheet_title,
        createNewWorksheet: d.create_new_worksheet,
        entityType: d.entity_type,
        columns: d.columns,
        includeRestrictedFields: d.include_restricted_fields,
        filterStatus: d.filter_status,
        search: d.search,
        writeMode: d.write_mode,
        idempotencyKey: d.idempotency_key,
        headerToken: getGoogleHeaderToken(req),
      },
      req.ip,
    );
    res.json({ data });
  }),
);

/* ----------------------- Two-Way Sync Preview / Execute ---------------- */
const twoWayBodySchema = z.object({
  configuration_id: z.string().uuid().optional(),
  spreadsheet_id: z.string().min(6).max(160),
  spreadsheet_title: z.string().max(200).optional(),
  worksheet_title: z.string().min(1).max(160),
  entity_type: z.string().min(2).max(60),
  mappings: z.array(mappingSchema).optional(),
  match_keys: z.array(z.string()).optional(),
  conflict_policy: z.enum(['flo360_wins', 'sheets_wins', 'field_level', 'manual']).optional(),
  approval_policy: z.enum(['always_require', 'updates_and_sensitive', 'sensitive_only', 'auto_low_risk']).optional(),
  idempotency_key: z.string().max(120).optional(),
});

router.post(
  '/sync/preview',
  requirePermission('integrations:sync'),
  requirePlanFeature('google_sheets_sync'),
  asyncHandler(async (req, res) => {
    const parsed = twoWayBodySchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid two-way sync preview request.', parsed.error.flatten());
    const d = parsed.data;
    const data = await previewTwoWaySync(req.ctx, {
      configurationId: d.configuration_id,
      spreadsheetId: d.spreadsheet_id,
      spreadsheetTitle: d.spreadsheet_title,
      worksheetTitle: d.worksheet_title,
      entityType: d.entity_type,
      mappings: d.mappings as MappingInput[] | undefined,
      matchKeys: d.match_keys,
      conflictPolicy: d.conflict_policy,
      approvalPolicy: d.approval_policy,
      headerToken: getGoogleHeaderToken(req),
    });
    res.json({ data });
  }),
);

router.post(
  '/sync/execute',
  requirePermission('integrations:sync'),
  requirePlanFeature('google_sheets_sync'),
  asyncHandler(async (req, res) => {
    const parsed = twoWayBodySchema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid two-way sync execute request.', parsed.error.flatten());
    const d = parsed.data;
    const data = await executeTwoWaySync(
      req.ctx,
      {
        configurationId: d.configuration_id,
        spreadsheetId: d.spreadsheet_id,
        spreadsheetTitle: d.spreadsheet_title,
        worksheetTitle: d.worksheet_title,
        entityType: d.entity_type,
        mappings: d.mappings as MappingInput[] | undefined,
        matchKeys: d.match_keys,
        conflictPolicy: d.conflict_policy,
        approvalPolicy: d.approval_policy,
        idempotencyKey: d.idempotency_key,
        headerToken: getGoogleHeaderToken(req),
      },
      req.ip,
    );
    res.json({ data });
  }),
);

/* ----------------------- History, Job Details, Retry, Rollback --------- */
router.get(
  '/sync/history',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const { page, pageSize, offset } = paginate(req.query as Record<string, unknown>);
    const direction = typeof req.query.direction === 'string' && req.query.direction !== 'all' ? req.query.direction : null;
    const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
    const entityType = typeof req.query.entity_type === 'string' && req.query.entity_type !== 'all' ? req.query.entity_type : null;

    const [rows, totalRow] = await Promise.all([
      query<any>(
        `SELECT * FROM google_sync_jobs
          WHERE tenant_id = $1
            AND ($2::text IS NULL OR direction = $2)
            AND ($3::text IS NULL OR status = $3)
            AND ($4::text IS NULL OR entity_type = $4)
          ORDER BY created_at DESC
          LIMIT $5 OFFSET $6`,
        [req.ctx.tenantId, direction, status, entityType, pageSize, offset],
      ),
      one<{ c: number }>(
        `SELECT COUNT(*)::int AS c FROM google_sync_jobs
          WHERE tenant_id = $1
            AND ($2::text IS NULL OR direction = $2)
            AND ($3::text IS NULL OR status = $3)
            AND ($4::text IS NULL OR entity_type = $4)`,
        [req.ctx.tenantId, direction, status, entityType],
      ),
    ]);
    res.json({ data: rows, meta: { page, pageSize, total: totalRow?.c ?? 0 } });
  }),
);

router.get(
  '/sync/jobs/:id',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const job = await one<any>(
      `SELECT * FROM google_sync_jobs WHERE tenant_id = $1 AND id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!job) throw notFound('Sync job not found.');
    const [records, logs, errors] = await Promise.all([
      query<any>(`SELECT * FROM google_sync_records WHERE tenant_id = $1 AND job_id = $2 ORDER BY row_number ASC NULLS LAST, created_at ASC LIMIT 200`, [req.ctx.tenantId, job.id]),
      query<any>(`SELECT * FROM google_sync_logs WHERE tenant_id = $1 AND job_id = $2 ORDER BY created_at DESC LIMIT 100`, [req.ctx.tenantId, job.id]),
      query<any>(`SELECT * FROM google_sync_errors WHERE tenant_id = $1 AND job_id = $2 ORDER BY created_at DESC LIMIT 100`, [req.ctx.tenantId, job.id]),
    ]);
    res.json({ data: { job, records, logs, errors } });
  }),
);

router.post(
  '/sync/jobs/:id/retry',
  requirePermission('integrations:sync'),
  asyncHandler(async (req, res) => {
    const result = await retryFailedSyncJob(req.ctx, req.params.id, req.ip);
    res.json({ data: result });
  }),
);

router.post(
  '/sync/jobs/:id/rollback',
  requirePermission('integrations:approve'),
  asyncHandler(async (req, res) => {
    const result = await rollbackSyncJob(req.ctx, req.params.id, req.ip);
    res.json({ data: result });
  }),
);

/* --------------------------- Conflicts --------------------------------- */
router.get(
  '/sync/conflicts',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
    const entityType = typeof req.query.entity_type === 'string' && req.query.entity_type !== 'all' ? req.query.entity_type : null;
    const rows = await query<any>(
      `SELECT c.*, j.code AS job_code, j.spreadsheet_title, j.worksheet_title
         FROM google_sync_conflicts c
         LEFT JOIN google_sync_jobs j ON j.id = c.job_id
        WHERE c.tenant_id = $1
          AND ($2::text IS NULL OR c.status = $2)
          AND ($3::text IS NULL OR c.entity_type = $3)
        ORDER BY CASE WHEN c.status = 'open' THEN 0 ELSE 1 END, c.created_at DESC
        LIMIT 200`,
      [req.ctx.tenantId, status, entityType],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/sync/conflicts/:id/resolve',
  requirePermission('integrations:approve'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      resolution: z.enum(['keep_flo360', 'use_sheets', 'custom', 'ignore']),
      custom_value: z.string().max(4000).optional(),
      notes: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid conflict resolution payload.', parsed.error.flatten());
    const resolved = await resolveSyncConflict(
      req.ctx,
      req.params.id,
      {
        resolution: parsed.data.resolution,
        customValue: parsed.data.custom_value,
        notes: parsed.data.notes,
        headerToken: getGoogleHeaderToken(req),
      },
      req.ip,
    );
    res.json({ data: resolved });
  }),
);

/* --------------------------- Approvals --------------------------------- */
router.get(
  '/approvals',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
    const rows = await query<any>(
      `SELECT a.*, j.code AS job_code, j.spreadsheet_title, j.worksheet_title
         FROM google_sync_approvals a
         LEFT JOIN google_sync_jobs j ON j.id = a.job_id
        WHERE a.tenant_id = $1
          AND ($2::text IS NULL OR a.status = $2)
        ORDER BY CASE WHEN a.status = 'pending' THEN 0 ELSE 1 END, a.created_at DESC
        LIMIT 100`,
      [req.ctx.tenantId, status],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/approvals/:id/approve',
  requirePermission('integrations:approve'),
  asyncHandler(async (req, res) => {
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 500) : undefined;
    const result = await approveSyncRequest(req.ctx, req.params.id, notes, req.ip);
    res.json({ data: result });
  }),
);

router.post(
  '/approvals/:id/reject',
  requirePermission('integrations:approve'),
  asyncHandler(async (req, res) => {
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 500) : undefined;
    const result = await rejectSyncRequest(req.ctx, req.params.id, notes, req.ip);
    res.json({ data: result });
  }),
);

/* --------------------------- Errors & Logs ----------------------------- */
router.get(
  '/errors',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const category = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : null;
    const onlyOpen = req.query.resolved === 'false';
    const rows = await query<any>(
      `SELECT e.*, j.code AS job_code, j.entity_type, j.worksheet_title
         FROM google_sync_errors e
         LEFT JOIN google_sync_jobs j ON j.id = e.job_id
        WHERE e.tenant_id = $1
          AND ($2::text IS NULL OR e.error_category = $2)
          AND ($3::boolean = false OR e.resolved_at IS NULL)
        ORDER BY e.created_at DESC
        LIMIT 200`,
      [req.ctx.tenantId, category, onlyOpen],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/errors/:id/resolve',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const updated = await one<any>(
      `UPDATE google_sync_errors SET resolved_at = now(), resolved_by = $3 WHERE tenant_id = $1 AND id = $2 RETURNING *`,
      [req.ctx.tenantId, req.params.id, req.ctx.userId],
    );
    if (!updated) throw notFound('Error log entry not found.');
    res.json({ data: updated });
  }),
);

/* --------------------------- Settings ---------------------------------- */
router.get(
  '/settings',
  requirePermission('integrations:read'),
  asyncHandler(async (req, res) => {
    const settings = await getTenantGoogleSettings(req.ctx.tenantId);
    res.json({ data: settings });
  }),
);

router.patch(
  '/settings',
  requirePermission('integrations:write'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      default_approval_policy: z.enum(['always_require', 'updates_and_sensitive', 'sensitive_only', 'auto_low_risk']).optional(),
      default_conflict_policy: z.enum(['flo360_wins', 'sheets_wins', 'field_level', 'manual']).optional(),
      first_time_import_requires_confirmation: z.boolean().optional(),
      strip_restricted_fields_by_default: z.boolean().optional(),
      max_rows_per_batch: z.number().int().min(25).max(2000).optional(),
      rate_limit_max_retries: z.number().int().min(1).max(6).optional(),
      default_timezone: z.string().min(2).max(80).optional(),
      oauth_client_id: z.string().max(240).nullable().optional(),
      failure_notification_emails: z.array(z.string().email()).optional(),
      scheduler_enabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw badRequest('Invalid integration settings.', parsed.error.flatten());
    const next = await updateTenantGoogleSettings(req.ctx, parsed.data, req.ip);
    res.json({ data: next });
  }),
);

export default router;
