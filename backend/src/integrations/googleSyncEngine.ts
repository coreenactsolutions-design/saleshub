import crypto from 'crypto';
import { PoolClient } from 'pg';
import { one, query, withTransaction } from '../db';
import { nextCode } from '../core/numbering';
import { notify, recordAudit } from '../core/audit';
import { badRequest, conflict as conflictErr, forbidden, notFound } from '../core/http';
import { can } from '../core/permissions';
import type { AuthContext } from '../middleware/auth';
import { config } from '../config';
import {
  createGoogleSpreadsheet,
  createGoogleWorksheet,
  decryptToken,
  encryptToken,
  exchangeGoogleAuthCode,
  getSpreadsheetMetadata,
  GOOGLE_REQUIRED_SCOPES,
  GoogleApiError,
  listDriveSpreadsheets,
  readWorksheetRows,
  refreshGoogleAccessToken,
  SheetReadResult,
  updateSheetRowValues,
  validateSpreadsheetId,
  verifyGoogleAccessToken,
  writeWorksheetRows,
} from './googleApiClient';
import {
  coerceAndValidateRow,
  defaultExportMappings,
  getEntitySpec,
  hashRecordFields,
  MappingInput,
  SourceOfTruth,
  suggestFieldMappings,
} from './googleEntityRegistry';
import {
  countTenantConnectionsAndStats,
  createEntityRecord,
  findMatchingRecord,
  Flo360Record,
  listEntityRecords,
  updateEntityRecord,
} from './googleEntityStore';

export type ApprovalPolicy = 'always_require' | 'updates_and_sensitive' | 'sensitive_only' | 'auto_low_risk';
export type ConflictPolicy = 'flo360_wins' | 'sheets_wins' | 'field_level' | 'manual';

export interface TenantGoogleSettings {
  default_approval_policy: ApprovalPolicy;
  default_conflict_policy: ConflictPolicy;
  first_time_import_requires_confirmation: boolean;
  allow_auto_deletions: boolean;
  strip_restricted_fields_by_default: boolean;
  max_rows_per_batch: number;
  rate_limit_max_retries: number;
  default_timezone: string;
  configured_sync_email?: string | null;
  oauth_client_id?: string | null;
  failure_notification_emails: string[];
  scheduler_enabled: boolean;
}

export const GOOGLE_OAUTH_CLIENT_ID_REGEX = /^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/;

export function normalizeGoogleOAuthClientId(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (!GOOGLE_OAUTH_CLIENT_ID_REGEX.test(trimmed)) {
    throw badRequest(
      'Invalid Google OAuth Web Client ID. It must end with .apps.googleusercontent.com (never enter a Client Secret).',
    );
  }
  return trimmed;
}

export const DEFAULT_TENANT_GOOGLE_SETTINGS: TenantGoogleSettings = {
  default_approval_policy: 'updates_and_sensitive',
  default_conflict_policy: 'field_level',
  first_time_import_requires_confirmation: true,
  allow_auto_deletions: false,
  strip_restricted_fields_by_default: true,
  max_rows_per_batch: 500,
  rate_limit_max_retries: 4,
  default_timezone: 'Asia/Kolkata',
  oauth_client_id: null,
  failure_notification_emails: [],
  scheduler_enabled: true,
};

export async function getTenantGoogleSettings(tenantId: string): Promise<TenantGoogleSettings> {
  const row = await one<{ settings: any }>('SELECT settings FROM tenants WHERE id = $1', [tenantId]);
  const stored = (row?.settings?.google_sheets ?? {}) as Partial<TenantGoogleSettings>;
  return { ...DEFAULT_TENANT_GOOGLE_SETTINGS, ...stored };
}

export async function updateTenantGoogleSettings(
  ctx: AuthContext,
  patch: Partial<TenantGoogleSettings>,
  ip?: string,
): Promise<TenantGoogleSettings> {
  const current = await getTenantGoogleSettings(ctx.tenantId);
  const nextClientId =
    patch.oauth_client_id !== undefined
      ? normalizeGoogleOAuthClientId(patch.oauth_client_id)
      : current.oauth_client_id ?? null;
  const next: TenantGoogleSettings = {
    ...current,
    ...patch,
    oauth_client_id: nextClientId,
    // Hard safeguard: never allow silent auto-deletions globally
    allow_auto_deletions: false,
    max_rows_per_batch: Math.min(2000, Math.max(25, Number(patch.max_rows_per_batch ?? current.max_rows_per_batch))),
    rate_limit_max_retries: Math.min(6, Math.max(1, Number(patch.rate_limit_max_retries ?? current.rate_limit_max_retries))),
  };
  await query(
    `UPDATE tenants
        SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{google_sheets}', $2::jsonb, true),
            updated_at = now()
      WHERE id = $1`,
    [ctx.tenantId, JSON.stringify(next)],
  );
  await recordAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    userName: ctx.userName,
    entity: 'google_integration_settings',
    action: 'update',
    summary: 'Updated Google Sheets integration settings',
    changes: next,
    ip,
  });
  return next;
}

async function writeSyncLog(
  tenantId: string,
  input: {
    jobId?: string | null;
    configurationId?: string | null;
    correlationId: string;
    level?: 'info' | 'warn' | 'error';
    eventType: string;
    message: string;
    actorId?: string | null;
    actorName?: string | null;
    details?: Record<string, unknown>;
  },
  client?: PoolClient,
) {
  const sql = `INSERT INTO google_sync_logs
    (tenant_id, job_id, configuration_id, correlation_id, level, event_type, message, actor_id, actor_name, details)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`;
  const params = [
    tenantId,
    input.jobId ?? null,
    input.configurationId ?? null,
    input.correlationId,
    input.level ?? 'info',
    input.eventType,
    input.message,
    input.actorId ?? null,
    input.actorName ?? null,
    JSON.stringify(input.details ?? {}),
  ];
  if (client) await client.query(sql, params);
  else await query(sql, params);
}

async function writeSyncError(
  tenantId: string,
  input: {
    jobId?: string | null;
    configurationId?: string | null;
    recordId?: string | null;
    correlationId: string;
    errorCode: string;
    errorCategory: string;
    message: string;
    rowNumber?: number | null;
    fieldName?: string | null;
    payload?: Record<string, unknown>;
    retryable?: boolean;
  },
  client?: PoolClient,
) {
  const sql = `INSERT INTO google_sync_errors
    (tenant_id, job_id, configuration_id, record_id, correlation_id, error_code, error_category,
     message, row_number, field_name, payload, retryable)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`;
  const params = [
    tenantId,
    input.jobId ?? null,
    input.configurationId ?? null,
    input.recordId ?? null,
    input.correlationId,
    input.errorCode,
    input.errorCategory,
    input.message,
    input.rowNumber ?? null,
    input.fieldName ?? null,
    JSON.stringify(input.payload ?? {}),
    input.retryable ?? true,
  ];
  if (client) await client.query(sql, params);
  else await query(sql, params);
}

/* --------------------- Connection Management -------------------------- */
export async function getGoogleIntegrationStatus(tenantId: string) {
  const [stats, settings] = await Promise.all([
    countTenantConnectionsAndStats(tenantId),
    getTenantGoogleSettings(tenantId),
  ]);
  const activeConnection =
    stats.connections.find((c: any) => c.status === 'connected' && c.is_primary) ??
    stats.connections.find((c: any) => c.status === 'connected') ??
    stats.connections.find((c: any) => c.status === 'pending_auth' && c.is_primary) ??
    stats.connections.find((c: any) => c.status === 'pending_auth') ??
    stats.connections[0] ??
    null;
  const tokenExpired = activeConnection?.token_expires_at
    ? new Date(activeConnection.token_expires_at).getTime() <= Date.now()
    : false;
  const pendingAuth = Boolean(activeConnection && activeConnection.status === 'pending_auth');

  const dbClientId = settings.oauth_client_id?.trim() || null;
  const envClientId = config.google.clientId || process.env.GOOGLE_CLIENT_ID?.trim() || null;
  const effectiveClientId = dbClientId || envClientId || null;
  const hasClientSecret = Boolean(config.google.clientSecret);
  const hasRefreshToken = Boolean(activeConnection?.has_refresh_token);
  const offlineRefreshReady = Boolean(hasClientSecret && hasRefreshToken);

  return {
    connected: Boolean(activeConnection && activeConnection.status === 'connected'),
    pending_authorization: pendingAuth,
    configured_email: activeConnection?.google_email ?? settings.configured_sync_email ?? null,
    needs_reauth: Boolean(
      activeConnection &&
        (activeConnection.status === 'pending_auth' ||
          activeConnection.status === 'expired' ||
          activeConnection.status === 'revoked' ||
          (tokenExpired && !offlineRefreshReady)),
    ),
    server_code_exchange_enabled: Boolean(effectiveClientId && hasClientSecret),
    offline_refresh_ready: offlineRefreshReady,
    active_connection: activeConnection,
    connections: stats.connections,
    required_scopes: GOOGLE_REQUIRED_SCOPES,
    oauth_client_id: effectiveClientId,
    oauth_client_id_source: dbClientId ? 'database' : envClientId ? 'env' : null,
    metrics: {
      connected_accounts: stats.connections.filter((c: any) => c.status === 'connected').length,
      spreadsheets: stats.spreadsheetCount,
      active_configurations: stats.activeConfigCount,
      active_schedules: stats.activeSchedulesCount,
      pending_approvals: stats.pendingApprovalsCount,
      open_conflicts: stats.openConflictsCount,
      open_errors: stats.openErrorsCount,
    },
    recent_jobs: stats.recentJobs,
    settings,
  };
}

function encryptRefreshTokenBundle(refreshToken?: string | null): string | null {
  if (!refreshToken || !refreshToken.trim()) return null;
  const enc = encryptToken(refreshToken.trim());
  return JSON.stringify({ v: 1, ...enc });
}

function decryptRefreshTokenBundle(stored?: string | null): string | null {
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored);
    if (parsed?.ciphertext && parsed?.iv && parsed?.tag) {
      return decryptToken(parsed.ciphertext, parsed.iv, parsed.tag);
    }
    return null;
  } catch {
    return null;
  }
}

export async function connectGoogleAccount(
  ctx: AuthContext,
  input: {
    accessToken: string;
    refreshToken?: string;
    googleEmail?: string;
    googleName?: string;
    avatarUrl?: string;
    scopes?: string[];
    expiresInSec?: number;
    reassignConfigurations?: boolean;
    replacePrevious?: boolean;
  },
  ip?: string,
) {
  const correlationId = crypto.randomUUID();
  if (!input.accessToken || input.accessToken.trim().length < 16) {
    throw badRequest('A valid Google OAuth access token is required to connect.');
  }

  let verified: { email: string; name?: string; sub?: string; picture?: string; expiresInSec?: number; grantedScopes?: string[] };
  try {
    verified = await verifyGoogleAccessToken(input.accessToken.trim());
  } catch (err: any) {
    await writeSyncError(ctx.tenantId, {
      correlationId,
      errorCode: err?.code ?? 'google_connect_failed',
      errorCategory: 'auth',
      message: err?.message ?? 'Failed to verify Google OAuth token.',
      retryable: false,
    });
    throw badRequest(err?.message ?? 'Google account verification failed. Please sign in with Google again.');
  }

  const encrypted = encryptToken(input.accessToken.trim());
  const encryptedRefresh = encryptRefreshTokenBundle(input.refreshToken);
  const expiresIn = Math.max(300, Number(verified.expiresInSec ?? input.expiresInSec ?? 3500));
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
  const scopes = verified.grantedScopes?.length ? verified.grantedScopes : input.scopes?.length ? input.scopes : GOOGLE_REQUIRED_SCOPES;
  const reassignConfigs = input.reassignConfigurations !== false;
  const replacePrevious = Boolean(input.replacePrevious);

  const conn = await withTransaction(async (client) => {
    const prevPrimaryRes = await client.query<{ id: string; google_email: string }>(
      `SELECT id, google_email FROM google_connections
        WHERE tenant_id = $1 AND status = 'connected' AND google_email <> $2`,
      [ctx.tenantId, verified.email],
    );

    if (replacePrevious) {
      await client.query(
        `UPDATE google_connections
            SET status = 'disconnected',
                is_primary = false,
                encrypted_access_token = NULL,
                encrypted_refresh_token = NULL,
                token_iv = NULL,
                token_tag = NULL,
                token_expires_at = NULL,
                updated_at = now()
          WHERE tenant_id = $1 AND google_email <> $2 AND status IN ('connected','pending_auth')`,
        [ctx.tenantId, verified.email],
      );
    } else {
      await client.query(
        `UPDATE google_connections SET is_primary = false, updated_at = now() WHERE tenant_id = $1 AND google_email <> $2`,
        [ctx.tenantId, verified.email],
      );
    }

    const res = await client.query<any>(
      `INSERT INTO google_connections (
         tenant_id, user_id, google_email, google_name, google_sub, avatar_url, scopes,
         encrypted_access_token, encrypted_refresh_token, token_iv, token_tag, token_expires_at,
         status, is_primary, last_verified_at, metadata
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'connected',true,now(),$13)
       ON CONFLICT (tenant_id, google_email)
       DO UPDATE SET
         user_id = EXCLUDED.user_id,
         google_name = COALESCE(EXCLUDED.google_name, google_connections.google_name),
         google_sub = COALESCE(EXCLUDED.google_sub, google_connections.google_sub),
         avatar_url = COALESCE(EXCLUDED.avatar_url, google_connections.avatar_url),
         scopes = EXCLUDED.scopes,
         encrypted_access_token = EXCLUDED.encrypted_access_token,
         encrypted_refresh_token = COALESCE(EXCLUDED.encrypted_refresh_token, google_connections.encrypted_refresh_token),
         token_iv = EXCLUDED.token_iv,
         token_tag = EXCLUDED.token_tag,
         token_expires_at = EXCLUDED.token_expires_at,
         status = 'connected',
         is_primary = true,
         last_verified_at = now(),
         updated_at = now()
       RETURNING id, google_email, google_name, avatar_url, scopes, status, is_primary, token_expires_at, last_synced_at, last_verified_at, created_at, updated_at,
                 (encrypted_refresh_token IS NOT NULL AND encrypted_refresh_token <> '') AS has_refresh_token`,
      [
        ctx.tenantId,
        ctx.userId,
        verified.email,
        verified.name ?? input.googleName ?? verified.email,
        verified.sub ?? null,
        verified.picture ?? input.avatarUrl ?? null,
        scopes,
        encrypted.ciphertext,
        encryptedRefresh,
        encrypted.iv,
        encrypted.tag,
        expiresAt,
        JSON.stringify({ connected_by: ctx.userName, provider: 'google_workspace' }),
      ],
    );
    const saved = res.rows[0];

    let reassignedCount = 0;
    if (reassignConfigs) {
      const upd = await client.query(
        `UPDATE google_sync_configurations
            SET connection_id = $2, updated_at = now()
          WHERE tenant_id = $1 AND (connection_id IS NULL OR connection_id <> $2)`,
        [ctx.tenantId, saved.id],
      );
      reassignedCount = upd.rowCount ?? 0;
    }

    const prevEmails = prevPrimaryRes.rows.map((r) => r.google_email);
    const summary = prevEmails.length
      ? `Switched Google Sheets sync email to ${verified.email}${replacePrevious ? ` (disconnected ${prevEmails.join(', ')})` : ''}${reassignedCount ? ` and updated ${reassignedCount} sync configuration(s)` : ''}`
      : `Connected Google account ${verified.email} for Google Sheets sync`;

    await writeSyncLog(
      ctx.tenantId,
      {
        correlationId,
        eventType: prevEmails.length ? 'google_account_switched' : 'google_account_connected',
        message: summary,
        actorId: ctx.userId,
        actorName: ctx.userName,
        details: {
          google_email: verified.email,
          previous_emails: prevEmails,
          replaced_previous: replacePrevious,
          reassigned_configurations: reassignedCount,
          scopes,
        },
      },
      client,
    );
    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_connections',
        entityId: saved.id,
        action: prevEmails.length ? 'switch_account' : 'connect',
        summary,
        ip,
      },
      client,
    );
    return { ...saved, reassigned_configurations: reassignedCount, replaced_previous: replacePrevious };
  });

  return conn;
}

export async function exchangeAndConnectGoogleCode(
  ctx: AuthContext,
  input: {
    code: string;
    redirectUri?: string;
    reassignConfigurations?: boolean;
    replacePrevious?: boolean;
  },
  ip?: string,
) {
  const settings = await getTenantGoogleSettings(ctx.tenantId);
  const clientId = settings.oauth_client_id?.trim() || config.google.clientId || process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = config.google.clientSecret;

  if (!clientId || !clientSecret) {
    throw badRequest(
      'Offline Google OAuth exchange requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server environment configuration.',
    );
  }

  const tokens = await exchangeGoogleAuthCode({
    code: input.code,
    clientId,
    clientSecret,
    redirectUri: input.redirectUri || 'postmessage',
  });

  return connectGoogleAccount(
    ctx,
    {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresInSec: tokens.expiresInSec,
      scopes: tokens.scope ? tokens.scope.split(/\s+/).filter(Boolean) : undefined,
      reassignConfigurations: input.reassignConfigurations,
      replacePrevious: input.replacePrevious,
    },
    ip,
  );
}

export async function configureGoogleSyncEmail(
  ctx: AuthContext,
  input: {
    googleEmail: string;
    googleName?: string;
    setPrimary?: boolean;
    reassignConfigurations?: boolean;
  },
  ip?: string,
) {
  const correlationId = crypto.randomUUID();
  const normalizedEmail = input.googleEmail.trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw badRequest('A valid Google email address is required.');
  }
  const makePrimary = input.setPrimary !== false;
  const reassignConfigs = input.reassignConfigurations !== false;

  const saved = await withTransaction(async (client) => {
    if (makePrimary) {
      await client.query(
        `UPDATE google_connections SET is_primary = false, updated_at = now() WHERE tenant_id = $1 AND lower(google_email) <> $2`,
        [ctx.tenantId, normalizedEmail],
      );
    }

    const res = await client.query<any>(
      `INSERT INTO google_connections (
         tenant_id, user_id, google_email, google_name, scopes, status, is_primary, metadata
       ) VALUES ($1,$2,$3,$4,$5,'pending_auth',$6,$7::jsonb)
       ON CONFLICT (tenant_id, google_email)
       DO UPDATE SET
         user_id = COALESCE(EXCLUDED.user_id, google_connections.user_id),
         google_name = COALESCE(EXCLUDED.google_name, google_connections.google_name),
         scopes = CASE WHEN array_length(google_connections.scopes, 1) > 0 THEN google_connections.scopes ELSE EXCLUDED.scopes END,
         status = CASE WHEN google_connections.status = 'connected' THEN 'connected' ELSE 'pending_auth' END,
         is_primary = CASE WHEN $6 THEN true ELSE google_connections.is_primary END,
         updated_at = now()
       RETURNING id, google_email, google_name, avatar_url, scopes, status, is_primary, token_expires_at, last_synced_at, last_verified_at, created_at, updated_at`,
      [
        ctx.tenantId,
        ctx.userId,
        normalizedEmail,
        input.googleName?.trim() || normalizedEmail,
        GOOGLE_REQUIRED_SCOPES,
        makePrimary,
        JSON.stringify({
          provider: 'google_workspace',
          configured_by: ctx.userName,
          configured_sync_email: normalizedEmail,
        }),
      ],
    );
    const conn = res.rows[0];

    let reassignedCount = 0;
    if (makePrimary && reassignConfigs) {
      const upd = await client.query(
        `UPDATE google_sync_configurations
            SET connection_id = $2, updated_at = now()
          WHERE tenant_id = $1 AND (connection_id IS NULL OR connection_id <> $2)`,
        [ctx.tenantId, conn.id],
      );
      reassignedCount = upd.rowCount ?? 0;
    }

    if (makePrimary) {
      await client.query(
        `UPDATE tenants
            SET settings = jsonb_set(
                  COALESCE(settings, '{}'::jsonb),
                  '{google_sheets,configured_sync_email}',
                  to_jsonb($2::text),
                  true
                ),
                updated_at = now()
          WHERE id = $1`,
        [ctx.tenantId, normalizedEmail],
      );
    }

    const summary = `Configured Google Sheets sync email ${normalizedEmail}${conn.status === 'pending_auth' ? ' (awaiting Google OAuth consent)' : ''}`;
    await writeSyncLog(
      ctx.tenantId,
      {
        correlationId,
        eventType: 'google_sync_email_configured',
        message: summary,
        actorId: ctx.userId,
        actorName: ctx.userName,
        details: { google_email: normalizedEmail, status: conn.status, reassigned_configurations: reassignedCount },
      },
      client,
    );
    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_connections',
        entityId: conn.id,
        action: 'configure_sync_email',
        summary,
        ip,
      },
      client,
    );
    return { ...conn, reassigned_configurations: reassignedCount };
  });

  return saved;
}

export async function setPrimaryGoogleConnection(
  ctx: AuthContext,
  connectionId: string,
  options: { reassignConfigurations?: boolean } = {},
  ip?: string,
) {
  const correlationId = crypto.randomUUID();
  const target = await one<any>(
    `SELECT id, google_email, google_name, avatar_url, scopes, status, is_primary, token_expires_at, last_synced_at, last_verified_at
       FROM google_connections
      WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, connectionId],
  );
  if (!target) throw notFound('Google connection not found.');
  if (target.status !== 'connected') {
    throw badRequest(`Cannot set ${target.google_email} as the active sync email while its status is "${target.status}". Please reconnect it first.`);
  }

  const reassignConfigs = options.reassignConfigurations !== false;

  const updated = await withTransaction(async (client) => {
    await client.query(
      `UPDATE google_connections SET is_primary = false, updated_at = now() WHERE tenant_id = $1 AND id <> $2`,
      [ctx.tenantId, target.id],
    );
    const res = await client.query<any>(
      `UPDATE google_connections
          SET is_primary = true, updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, google_email, google_name, avatar_url, scopes, status, is_primary, token_expires_at, last_synced_at, last_verified_at, created_at, updated_at`,
      [ctx.tenantId, target.id],
    );

    let reassignedCount = 0;
    if (reassignConfigs) {
      const upd = await client.query(
        `UPDATE google_sync_configurations
            SET connection_id = $2, updated_at = now()
          WHERE tenant_id = $1 AND (connection_id IS NULL OR connection_id <> $2)`,
        [ctx.tenantId, target.id],
      );
      reassignedCount = upd.rowCount ?? 0;
    }

    const summary = `Changed active Google Sheets sync email to ${target.google_email}${reassignedCount ? ` (${reassignedCount} sync configuration(s) reassigned)` : ''}`;
    await writeSyncLog(
      ctx.tenantId,
      {
        correlationId,
        eventType: 'google_primary_account_changed',
        message: summary,
        actorId: ctx.userId,
        actorName: ctx.userName,
        details: { connection_id: target.id, google_email: target.google_email, reassigned_configurations: reassignedCount },
      },
      client,
    );
    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_connections',
        entityId: target.id,
        action: 'set_primary',
        summary,
        ip,
      },
      client,
    );
    return { ...res.rows[0], reassigned_configurations: reassignedCount };
  });

  return updated;
}

export async function disconnectGoogleAccount(
  ctx: AuthContext,
  connectionId?: string,
  ip?: string,
) {
  const correlationId = crypto.randomUUID();
  const target = connectionId
    ? await one<any>(`SELECT id, google_email FROM google_connections WHERE tenant_id = $1 AND id = $2`, [
        ctx.tenantId,
        connectionId,
      ])
    : await one<any>(
        `SELECT id, google_email FROM google_connections WHERE tenant_id = $1 AND status = 'connected' ORDER BY is_primary DESC, updated_at DESC LIMIT 1`,
        [ctx.tenantId],
      );

  if (!target) throw notFound('Google connection not found.');

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE google_connections
          SET status = 'disconnected',
              is_primary = false,
              encrypted_access_token = NULL,
              encrypted_refresh_token = NULL,
              token_iv = NULL,
              token_tag = NULL,
              token_expires_at = NULL,
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [ctx.tenantId, target.id],
    );
    await client.query(
      `UPDATE google_sync_schedules
          SET status = 'paused', updated_at = now()
        WHERE tenant_id = $1 AND status = 'active'
          AND configuration_id IN (SELECT id FROM google_sync_configurations WHERE tenant_id = $1 AND connection_id = $2)`,
      [ctx.tenantId, target.id],
    );
    await writeSyncLog(
      ctx.tenantId,
      {
        correlationId,
        eventType: 'google_account_disconnected',
        message: `Disconnected Google account ${target.google_email} and paused associated schedules`,
        actorId: ctx.userId,
        actorName: ctx.userName,
      },
      client,
    );
    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_connections',
        entityId: target.id,
        action: 'disconnect',
        summary: `Disconnected Google account ${target.google_email}`,
        ip,
      },
      client,
    );
  });

  return { ok: true, id: target.id, google_email: target.google_email };
}

export async function resolveGoogleAccessToken(
  tenantId: string,
  headerToken?: string | null,
  connectionId?: string | null,
  headerEmail?: string | null,
): Promise<{ accessToken: string; connectionId: string | null }> {
  const freshHeader = headerToken?.trim();
  const normalizedHeaderEmail = headerEmail?.trim().toLowerCase() || null;
  const conn = connectionId
    ? await one<any>(
        `SELECT id, google_email, encrypted_access_token, encrypted_refresh_token, token_iv, token_tag, token_expires_at, status
           FROM google_connections WHERE tenant_id = $1 AND id = $2`,
        [tenantId, connectionId],
      )
    : await one<any>(
        `SELECT id, google_email, encrypted_access_token, encrypted_refresh_token, token_iv, token_tag, token_expires_at, status
           FROM google_connections WHERE tenant_id = $1 AND status = 'connected'
          ORDER BY is_primary DESC, updated_at DESC LIMIT 1`,
        [tenantId],
      );

  const headerMatchesConn =
    !conn || !normalizedHeaderEmail || String(conn.google_email ?? '').toLowerCase() === normalizedHeaderEmail;

  if (freshHeader && freshHeader.length >= 16 && headerMatchesConn) {
    // Refresh the encrypted server copy only when the browser token belongs to the active target connection
    if (conn) {
      const enc = encryptToken(freshHeader);
      await query(
        `UPDATE google_connections
            SET encrypted_access_token = $2, token_iv = $3, token_tag = $4,
                token_expires_at = now() + interval '55 minutes',
                status = 'connected', last_verified_at = now(), updated_at = now()
          WHERE id = $1`,
        [conn.id, enc.ciphertext, enc.iv, enc.tag],
      ).catch(() => undefined);
    }
    return { accessToken: freshHeader, connectionId: conn?.id ?? null };
  }

  if (conn && conn.status === 'connected') {
    const expiresAtMs = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : null;
    const isExpiredOrExpiring = expiresAtMs !== null && expiresAtMs <= Date.now() + 120_000;

    if (!isExpiredOrExpiring && conn.encrypted_access_token && conn.token_iv && conn.token_tag) {
      const decrypted = decryptToken(conn.encrypted_access_token, conn.token_iv, conn.token_tag);
      if (decrypted) {
        return { accessToken: decrypted, connectionId: conn.id };
      }
    }

    const refreshToken = decryptRefreshTokenBundle(conn.encrypted_refresh_token);
    const settings = await getTenantGoogleSettings(tenantId);
    const clientId = settings.oauth_client_id?.trim() || config.google.clientId || process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = config.google.clientSecret;

    if (refreshToken && clientId && clientSecret) {
      try {
        const refreshed = await refreshGoogleAccessToken({
          refreshToken,
          clientId,
          clientSecret,
        });
        const enc = encryptToken(refreshed.accessToken);
        const encRotatedRefresh = refreshed.refreshToken ? encryptRefreshTokenBundle(refreshed.refreshToken) : null;
        const nextExpiresAt = new Date(Date.now() + refreshed.expiresInSec * 1000).toISOString();
        await query(
          `UPDATE google_connections
              SET encrypted_access_token = $2,
                  encrypted_refresh_token = COALESCE($6, encrypted_refresh_token),
                  token_iv = $3,
                  token_tag = $4,
                  token_expires_at = $5,
                  status = 'connected',
                  last_verified_at = now(),
                  updated_at = now()
            WHERE id = $1`,
          [conn.id, enc.ciphertext, enc.iv, enc.tag, nextExpiresAt, encRotatedRefresh],
        );
        await writeSyncLog(tenantId, {
          correlationId: crypto.randomUUID(),
          eventType: 'google_token_refreshed',
          message: `Refreshed offline Google OAuth token for ${conn.google_email}`,
        }).catch(() => undefined);
        return { accessToken: refreshed.accessToken, connectionId: conn.id };
      } catch (err) {
        if (err instanceof GoogleApiError && err.category === 'auth') {
          await query(
            `UPDATE google_connections SET status = 'expired', updated_at = now() WHERE tenant_id = $1 AND id = $2`,
            [tenantId, conn.id],
          ).catch(() => undefined);
        }
        throw err;
      }
    }

    if (isExpiredOrExpiring) {
      await query(
        `UPDATE google_connections SET status = 'expired', updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        [tenantId, conn.id],
      ).catch(() => undefined);
      throw new GoogleApiError(
        'Google Workspace access token expired and no offline refresh token is stored. Reconnect your Google account in Integration Hub → Google Sheets.',
        { status: 401, category: 'auth', code: 'google_token_expired', retryable: false },
      );
    }
  }

  throw new GoogleApiError(
    'No active Google Workspace authorization token available. Please sign in with Google in Integration Hub → Google Sheets.',
    { status: 401, category: 'auth', code: 'google_not_connected', retryable: false },
  );
}

async function handleGoogleCallError(
  tenantId: string,
  err: unknown,
  meta: { correlationId: string; jobId?: string | null; configurationId?: string | null; connectionId?: string | null },
) {
  if (err instanceof GoogleApiError) {
    if (err.category === 'auth' && meta.connectionId) {
      await query(
        `UPDATE google_connections SET status = 'expired', updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        [tenantId, meta.connectionId],
      ).catch(() => undefined);
    }
    await writeSyncError(tenantId, {
      jobId: meta.jobId,
      configurationId: meta.configurationId,
      correlationId: meta.correlationId,
      errorCode: err.code,
      errorCategory: err.category,
      message: err.message,
      retryable: err.retryable,
    }).catch(() => undefined);
    throw badRequest(err.message, { code: err.code, category: err.category, retryable: err.retryable });
  }
  throw err;
}

/* --------------- Spreadsheet & Worksheet Discovery -------------------- */
export async function listAndCacheSpreadsheets(
  ctx: AuthContext,
  opts: { headerToken?: string | null; search?: string; live?: boolean },
) {
  const correlationId = crypto.randomUUID();
  let driveFiles: any[] = [];
  let liveError: string | null = null;

  if (opts.live !== false) {
    try {
      const { accessToken, connectionId } = await resolveGoogleAccessToken(ctx.tenantId, opts.headerToken);
      const files = await listDriveSpreadsheets(accessToken, opts.search);
      for (const f of files) {
        await query(
          `INSERT INTO google_spreadsheets (
             tenant_id, connection_id, spreadsheet_id, title, url, owner_email, drive_modified_at, status, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,'active',$8)
           ON CONFLICT (tenant_id, spreadsheet_id)
           DO UPDATE SET
             connection_id = COALESCE(EXCLUDED.connection_id, google_spreadsheets.connection_id),
             title = EXCLUDED.title,
             url = EXCLUDED.url,
             owner_email = COALESCE(EXCLUDED.owner_email, google_spreadsheets.owner_email),
             drive_modified_at = EXCLUDED.drive_modified_at,
             status = 'active',
             updated_at = now()`,
          [ctx.tenantId, connectionId, f.spreadsheet_id, f.title, f.url, f.owner_email, f.drive_modified_at, ctx.userId],
        );
      }
      driveFiles = files;
    } catch (err: any) {
      liveError = err?.message ?? 'Could not fetch live spreadsheets from Google Drive.';
      if (err instanceof GoogleApiError && err.category === 'auth') {
        await writeSyncError(ctx.tenantId, {
          correlationId,
          errorCode: err.code,
          errorCategory: 'auth',
          message: err.message,
          retryable: false,
        }).catch(() => undefined);
      }
    }
  }

  const cached = await query<any>(
    `SELECT s.*,
            (SELECT COUNT(*)::int FROM google_worksheets w WHERE w.tenant_id = s.tenant_id AND w.spreadsheet_id = s.spreadsheet_id) AS worksheet_count,
            (SELECT COUNT(*)::int FROM google_sync_configurations c WHERE c.tenant_id = s.tenant_id AND c.spreadsheet_id = s.spreadsheet_id AND c.status = 'active') AS config_count
       FROM google_spreadsheets s
      WHERE s.tenant_id = $1 AND s.status = 'active'
        AND ($2::text IS NULL OR LOWER(s.title) LIKE $2)
      ORDER BY s.is_pinned DESC, COALESCE(s.drive_modified_at, s.updated_at) DESC
      LIMIT 100`,
    [ctx.tenantId, opts.search?.trim() ? `%${opts.search.trim().toLowerCase()}%` : null],
  );

  return { data: cached, live_count: driveFiles.length, live_error: liveError };
}

export async function createOrRegisterSpreadsheet(
  ctx: AuthContext,
  input: { title: string; worksheetTitle?: string; headerToken?: string | null },
  ip?: string,
) {
  const correlationId = crypto.randomUUID();
  const { accessToken, connectionId } = await resolveGoogleAccessToken(ctx.tenantId, input.headerToken);
  try {
    const created = await createGoogleSpreadsheet(
      accessToken,
      input.title.trim(),
      input.worksheetTitle?.trim() || 'FLO360_Data',
    );
    const saved = await one<any>(
      `INSERT INTO google_spreadsheets (tenant_id, connection_id, spreadsheet_id, title, url, is_pinned, status, created_by)
       VALUES ($1,$2,$3,$4,$5,true,'active',$6)
       ON CONFLICT (tenant_id, spreadsheet_id)
       DO UPDATE SET title = EXCLUDED.title, url = EXCLUDED.url, is_pinned = true, updated_at = now()
       RETURNING *`,
      [ctx.tenantId, connectionId, created.spreadsheet_id, created.title, created.url, ctx.userId],
    );
    await query(
      `INSERT INTO google_worksheets (tenant_id, spreadsheet_ref_id, spreadsheet_id, sheet_id, title, row_count, column_count, last_fetched_at)
       VALUES ($1,$2,$3,$4,$5,1000,26,now())
       ON CONFLICT (tenant_id, spreadsheet_id, title) DO NOTHING`,
      [ctx.tenantId, saved.id, created.spreadsheet_id, created.sheet_id, created.worksheet_title],
    );
    await recordAudit({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.userName,
      entity: 'google_spreadsheets',
      entityId: saved.id,
      action: 'create',
      summary: `Created Google Spreadsheet "${created.title}"`,
      ip,
    });
    return { ...saved, worksheet_title: created.worksheet_title };
  } catch (err) {
    await handleGoogleCallError(ctx.tenantId, err, { correlationId, connectionId });
  }
}

export async function listAndCacheWorksheets(
  ctx: AuthContext,
  spreadsheetId: string,
  opts: { headerToken?: string | null; previewWorksheet?: string },
) {
  const safeId = validateSpreadsheetId(spreadsheetId);
  const correlationId = crypto.randomUUID();
  let liveError: string | null = null;
  let samplePreview: { headers: string[]; rows: Array<{ rowNumber: number; values: Record<string, string> }>; totalRows: number } | null = null;

  try {
    const { accessToken, connectionId } = await resolveGoogleAccessToken(ctx.tenantId, opts.headerToken);
    const meta = await getSpreadsheetMetadata(accessToken, safeId);
    const sheetRec = await one<{ id: string }>(
      `INSERT INTO google_spreadsheets (tenant_id, connection_id, spreadsheet_id, title, url, status, created_by)
       VALUES ($1,$2,$3,$4,$5,'active',$6)
       ON CONFLICT (tenant_id, spreadsheet_id)
       DO UPDATE SET title = EXCLUDED.title, url = EXCLUDED.url, updated_at = now()
       RETURNING id`,
      [ctx.tenantId, connectionId, meta.spreadsheet_id, meta.title, meta.url, ctx.userId],
    );

    for (const ws of meta.worksheets) {
      let headers: string[] = [];
      if (opts.previewWorksheet && ws.title === opts.previewWorksheet) {
        const read = await readWorksheetRows(accessToken, safeId, ws.title, 25);
        headers = read.headers;
        samplePreview = {
          headers: read.headers,
          rows: read.rows.slice(0, 15).map((r) => ({ rowNumber: r.rowNumber, values: r.values })),
          totalRows: read.totalRows,
        };
      }
      await query(
        `INSERT INTO google_worksheets (
           tenant_id, spreadsheet_ref_id, spreadsheet_id, sheet_id, title, row_count, column_count, headers, last_fetched_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
         ON CONFLICT (tenant_id, spreadsheet_id, title)
         DO UPDATE SET
           sheet_id = EXCLUDED.sheet_id,
           row_count = EXCLUDED.row_count,
           column_count = EXCLUDED.column_count,
           headers = CASE WHEN jsonb_array_length(EXCLUDED.headers) > 0 THEN EXCLUDED.headers ELSE google_worksheets.headers END,
           last_fetched_at = now(),
           updated_at = now()`,
        [ctx.tenantId, sheetRec?.id ?? null, safeId, ws.sheet_id, ws.title, ws.row_count, ws.column_count, JSON.stringify(headers)],
      );
    }
  } catch (err: any) {
    liveError = err?.message ?? 'Could not fetch worksheets from Google Sheets.';
    if (err instanceof GoogleApiError && err.category === 'auth') {
      await writeSyncError(ctx.tenantId, {
        correlationId,
        errorCode: err.code,
        errorCategory: 'auth',
        message: err.message,
        retryable: false,
      }).catch(() => undefined);
    }
  }

  const worksheets = await query<any>(
    `SELECT * FROM google_worksheets WHERE tenant_id = $1 AND spreadsheet_id = $2 ORDER BY sheet_id ASC, title ASC`,
    [ctx.tenantId, safeId],
  );
  const sheet = await one<any>(`SELECT * FROM google_spreadsheets WHERE tenant_id = $1 AND spreadsheet_id = $2`, [
    ctx.tenantId,
    safeId,
  ]);
  return { spreadsheet: sheet, data: worksheets, preview: samplePreview, live_error: liveError };
}

export async function addWorksheetToSpreadsheet(
  ctx: AuthContext,
  spreadsheetId: string,
  title: string,
  headerToken?: string | null,
) {
  const safeId = validateSpreadsheetId(spreadsheetId);
  const correlationId = crypto.randomUUID();
  const { accessToken, connectionId } = await resolveGoogleAccessToken(ctx.tenantId, headerToken);
  try {
    const ws = await createGoogleWorksheet(accessToken, safeId, title.trim());
    const parent = await one<{ id: string }>(
      `SELECT id FROM google_spreadsheets WHERE tenant_id = $1 AND spreadsheet_id = $2`,
      [ctx.tenantId, safeId],
    );
    const saved = await one<any>(
      `INSERT INTO google_worksheets (tenant_id, spreadsheet_ref_id, spreadsheet_id, sheet_id, title, row_count, column_count, last_fetched_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,now())
       ON CONFLICT (tenant_id, spreadsheet_id, title)
       DO UPDATE SET sheet_id = EXCLUDED.sheet_id, updated_at = now()
       RETURNING *`,
      [ctx.tenantId, parent?.id ?? null, safeId, ws.sheet_id, ws.title, ws.row_count, ws.column_count],
    );
    return saved;
  } catch (err) {
    await handleGoogleCallError(ctx.tenantId, err, { correlationId, connectionId });
  }
}

/* ----------- Sync Configurations & Field Mappings --------------------- */
export async function saveFieldMappingsForConfig(
  tenantId: string,
  configurationId: string,
  entityType: string,
  mappings: MappingInput[],
  client?: PoolClient,
) {
  const run = async (tx: PoolClient) => {
    await tx.query(`DELETE FROM google_field_mappings WHERE tenant_id = $1 AND configuration_id = $2`, [
      tenantId,
      configurationId,
    ]);
    const spec = getEntitySpec(entityType);
    const fieldMap = new Map((spec?.fields ?? []).map((f) => [f.field, f]));
    const saved: any[] = [];
    for (let i = 0; i < mappings.length; i++) {
      const m = mappings[i];
      const fSpec = fieldMap.get(m.flo360_field);
      if (!fSpec) continue;
      const res = await tx.query<any>(
        `INSERT INTO google_field_mappings (
           tenant_id, configuration_id, entity_type, sheet_column, flo360_field, field_label,
           data_type, is_required, is_sensitive, is_key_field, sync_direction, source_of_truth,
           default_value, transform_rule, column_order
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING *`,
        [
          tenantId,
          configurationId,
          entityType,
          m.sheet_column.trim(),
          m.flo360_field,
          m.field_label ?? fSpec.label,
          m.data_type ?? fSpec.type,
          Boolean(m.is_required ?? fSpec.required),
          Boolean(m.is_sensitive ?? fSpec.sensitive),
          Boolean(m.is_key_field),
          fSpec.readonly || spec?.exportOnly ? 'export' : (m.sync_direction ?? 'two_way'),
          fSpec.readonly || spec?.exportOnly ? 'flo360' : (m.source_of_truth ?? fSpec.defaultSourceOfTruth),
          m.default_value ?? null,
          m.transform_rule ?? null,
          m.column_order ?? i,
        ],
      );
      saved.push(res.rows[0]);
    }
    return saved;
  };

  if (client) return run(client);
  return withTransaction(run);
}

/* --------------------- Approval Policy Helper ------------------------- */
function evaluateApprovalRequirement(opts: {
  policy: ApprovalPolicy;
  isFirstTimeImport: boolean;
  createsCount: number;
  updatesCount: number;
  deletesCount: number;
  sensitiveFieldsTouched: string[];
  settings: TenantGoogleSettings;
}): { required: boolean; riskLevel: 'low' | 'medium' | 'high' | 'sensitive'; reason: string } {
  if (opts.deletesCount > 0) {
    return {
      required: true,
      riskLevel: 'high',
      reason: `Batch proposes ${opts.deletesCount} deletion(s), which always require explicit authorization.`,
    };
  }
  if (opts.sensitiveFieldsTouched.length > 0) {
    return {
      required: true,
      riskLevel: 'sensitive',
      reason: `Sensitive fields modified (${Array.from(new Set(opts.sensitiveFieldsTouched)).join(', ')}) require authorized approval.`,
    };
  }
  if (opts.policy === 'always_require') {
    return {
      required: true,
      riskLevel: opts.updatesCount > 0 ? 'medium' : 'low',
      reason: 'Configuration policy requires approval before applying any changes.',
    };
  }
  if (opts.policy === 'updates_and_sensitive' && opts.updatesCount > 0) {
    return {
      required: true,
      riskLevel: 'medium',
      reason: `Batch updates ${opts.updatesCount} existing FLO360 record(s) under "Updates & Sensitive" approval policy.`,
    };
  }
  if (opts.isFirstTimeImport && opts.settings.first_time_import_requires_confirmation && opts.policy !== 'auto_low_risk') {
    return {
      required: true,
      riskLevel: 'medium',
      reason: 'First-time import for this worksheet requires approval review before committing.',
    };
  }
  return {
    required: false,
    riskLevel: 'low',
    reason: 'Low-risk batch approved automatically per configuration policy.',
  };
}

function assertEntityPermission(ctx: AuthContext, entityType: string, mode: 'read' | 'write') {
  const spec = getEntitySpec(entityType);
  if (!spec) throw badRequest(`Unsupported entity type: ${entityType}`);
  const perm = mode === 'read' ? spec.readPermission : spec.writePermission;
  if (!can(ctx.permissions, perm)) {
    throw forbidden(`You lack "${perm}" permission required to ${mode === 'read' ? 'export' : 'import/sync'} ${spec.label}.`);
  }
  if (mode === 'write' && spec.exportOnly) {
    throw forbidden(`${spec.label} are FLO360-authoritative and cannot be modified from Google Sheets.`);
  }
  return spec;
}

/* --------------------- IMPORT PREVIEW & EXECUTE ----------------------- */
export interface ImportRequestInput {
  configurationId?: string;
  spreadsheetId: string;
  spreadsheetTitle?: string;
  worksheetTitle: string;
  entityType: string;
  mappings?: MappingInput[];
  matchKeys?: string[];
  approvalPolicy?: ApprovalPolicy;
  idempotencyKey?: string;
  headerToken?: string | null;
  /** Optional inline sheet data for deterministic testing without network calls */
  mockSheetData?: SheetReadResult;
}

export async function previewImportFromSheets(ctx: AuthContext, input: ImportRequestInput) {
  const spec = assertEntityPermission(ctx, input.entityType, 'write');
  const settings = await getTenantGoogleSettings(ctx.tenantId);
  const correlationId = crypto.randomUUID();

  let sheetData: SheetReadResult;
  if (input.mockSheetData) {
    sheetData = input.mockSheetData;
  } else {
    const { accessToken, connectionId } = await resolveGoogleAccessToken(ctx.tenantId, input.headerToken);
    try {
      sheetData = await readWorksheetRows(accessToken, input.spreadsheetId, input.worksheetTitle, settings.max_rows_per_batch);
    } catch (err) {
      await handleGoogleCallError(ctx.tenantId, err, { correlationId, connectionId, configurationId: input.configurationId });
      throw err;
    }
  }

  let mappings = input.mappings?.length ? input.mappings : [];
  if (!mappings.length && input.configurationId) {
    const saved = await query<any>(
      `SELECT * FROM google_field_mappings WHERE tenant_id = $1 AND configuration_id = $2 ORDER BY column_order ASC`,
      [ctx.tenantId, input.configurationId],
    );
    mappings = saved;
  }
  if (!mappings.length) {
    mappings = suggestFieldMappings(input.entityType, sheetData.headers);
  }

  const matchKeys = input.matchKeys?.length ? input.matchKeys : spec.defaultMatchKeys;
  const existingRecords = await listEntityRecords(ctx.tenantId, input.entityType, { limit: 1000 });
  const priorMappings = await query<any>(
    `SELECT * FROM google_external_record_mappings
      WHERE tenant_id = $1 AND spreadsheet_id = $2 AND worksheet_title = $3 AND entity_type = $4`,
    [ctx.tenantId, input.spreadsheetId, input.worksheetTitle, input.entityType],
  );
  const extByRowKey = new Map(priorMappings.map((m: any) => [String(m.external_row_key), m]));
  const isFirstTimeImport = priorMappings.length === 0;

  const previewRows: any[] = [];
  let createCount = 0;
  let updateCount = 0;
  let skipCount = 0;
  let rejectCount = 0;
  const allSensitive: string[] = [];

  for (const row of sheetData.rows) {
    const sheetFloId = row.values['flo360_id'] || row.values['FLO360 ID'] || row.values['FLO360_ID'] || '';
    const externalKey = sheetFloId || `row:${row.rowNumber}`;
    const priorExt = extByRowKey.get(externalKey);

    // Quick extraction for duplicate matching
    const probeValues: Record<string, unknown> = {};
    for (const m of mappings) {
      if (row.values[m.sheet_column]) probeValues[m.flo360_field] = row.values[m.sheet_column];
    }

    const matched = await findMatchingRecord(
      existingRecords,
      sheetFloId || priorExt?.flo360_record_id,
      probeValues,
      matchKeys,
    );

    const mode: 'create' | 'update' = matched ? 'update' : 'create';
    const validated = coerceAndValidateRow(input.entityType, row.values, mappings, mode);

    if (!validated.valid) {
      rejectCount++;
      previewRows.push({
        row_number: row.rowNumber,
        external_row_key: externalKey,
        action: 'reject',
        flo360_record_id: matched?.id ?? null,
        flo360_record_code: matched?.code ?? null,
        sheet_row: row.values,
        proposed_values: validated.values,
        before_values: matched?.fields ?? null,
        errors: validated.errors,
        sensitive_fields: validated.touchedSensitiveFields,
      });
      continue;
    }

    if (matched) {
      // Determine changed fields respecting source-of-truth
      const changedValues: Record<string, unknown> = {};
      const blockedByAuthority: string[] = [];
      const rowSensitive: string[] = [];

      for (const m of mappings) {
        if (m.sync_direction === 'export') continue;
        const incoming = validated.values[m.flo360_field];
        if (incoming === undefined) continue;
        const existingVal = matched.fields[m.flo360_field];
        const same = String(existingVal ?? '').trim() === String(incoming ?? '').trim();
        if (same) continue;
        if (m.source_of_truth === 'flo360') {
          blockedByAuthority.push(m.flo360_field);
          continue;
        }
        changedValues[m.flo360_field] = incoming;
        if (validated.touchedSensitiveFields.includes(m.flo360_field)) {
          rowSensitive.push(m.flo360_field);
          allSensitive.push(m.flo360_field);
        }
      }

      if (Object.keys(changedValues).length === 0) {
        skipCount++;
        previewRows.push({
          row_number: row.rowNumber,
          external_row_key: externalKey,
          action: 'skip',
          reason: blockedByAuthority.length
            ? `Unchanged (FLO360-authoritative fields protected: ${blockedByAuthority.join(', ')})`
            : 'No changes detected',
          flo360_record_id: matched.id,
          flo360_record_code: matched.code,
          sheet_row: row.values,
          proposed_values: {},
          before_values: matched.fields,
          errors: [],
          sensitive_fields: [],
        });
      } else {
        updateCount++;
        previewRows.push({
          row_number: row.rowNumber,
          external_row_key: externalKey,
          action: 'update',
          flo360_record_id: matched.id,
          flo360_record_code: matched.code,
          sheet_row: row.values,
          proposed_values: changedValues,
          before_values: matched.fields,
          errors: [],
          sensitive_fields: rowSensitive,
          protected_fields_skipped: blockedByAuthority,
        });
      }
    } else {
      createCount++;
      allSensitive.push(...validated.touchedSensitiveFields);
      previewRows.push({
        row_number: row.rowNumber,
        external_row_key: externalKey,
        action: 'create',
        flo360_record_id: null,
        flo360_record_code: null,
        sheet_row: row.values,
        proposed_values: validated.values,
        before_values: null,
        errors: [],
        sensitive_fields: validated.touchedSensitiveFields,
      });
    }
  }

  const policy = input.approvalPolicy ?? settings.default_approval_policy;
  const approval = evaluateApprovalRequirement({
    policy,
    isFirstTimeImport,
    createsCount: createCount,
    updatesCount: updateCount,
    deletesCount: 0,
    sensitiveFieldsTouched: allSensitive,
    settings,
  });

  return {
    entity_type: input.entityType,
    entity_label: spec.label,
    spreadsheet_id: input.spreadsheetId,
    worksheet_title: input.worksheetTitle,
    headers: sheetData.headers,
    suggested_mappings: mappings,
    match_keys: matchKeys,
    is_first_time_import: isFirstTimeImport,
    approval_required: approval.required && (createCount + updateCount > 0),
    approval_reason: approval.reason,
    risk_level: approval.riskLevel,
    counts: {
      total_rows: sheetData.rows.length,
      create: createCount,
      update: updateCount,
      skip: skipCount,
      reject: rejectCount,
      pending_approval: approval.required ? createCount + updateCount : 0,
    },
    rows: previewRows,
  };
}

export async function executeImportFromSheets(
  ctx: AuthContext,
  input: ImportRequestInput & { triggerSource?: 'manual' | 'scheduled'; scheduleId?: string },
  ip?: string,
) {
  assertEntityPermission(ctx, input.entityType, 'write');
  const correlationId = crypto.randomUUID();

  // Idempotency check
  if (input.idempotencyKey) {
    const existingJob = await one<any>(
      `SELECT * FROM google_sync_jobs WHERE tenant_id = $1 AND idempotency_key = $2`,
      [ctx.tenantId, input.idempotencyKey],
    );
    if (existingJob) return { job: existingJob, idempotent_replay: true };
  }

  const preview = await previewImportFromSheets(ctx, input);
  const jobCode = await nextCode(ctx.tenantId, 'google_sync_job');

  // If approval is required, stage records & create approval request
  if (preview.approval_required && preview.counts.create + preview.counts.update > 0) {
    const staged = await withTransaction(async (client) => {
      const jobRes = await client.query<any>(
        `INSERT INTO google_sync_jobs (
           tenant_id, code, configuration_id, schedule_id, job_type, direction, entity_type,
           spreadsheet_id, spreadsheet_title, worksheet_title, trigger_source, idempotency_key,
           correlation_id, status, total_rows, skipped_count, rejected_count, pending_approval_count,
           summary, initiated_by, initiated_by_name, started_at
         ) VALUES ($1,$2,$3,$4,'import','import',$5,$6,$7,$8,$9,$10,$11,'pending_approval',$12,$13,$14,$15,$16,$17,$18,now())
         RETURNING *`,
        [
          ctx.tenantId,
          jobCode,
          input.configurationId ?? null,
          input.scheduleId ?? null,
          input.entityType,
          input.spreadsheetId,
          input.spreadsheetTitle ?? input.spreadsheetId,
          input.worksheetTitle,
          input.triggerSource ?? 'manual',
          input.idempotencyKey ?? null,
          correlationId,
          preview.counts.total_rows,
          preview.counts.skip,
          preview.counts.reject,
          preview.counts.pending_approval,
          JSON.stringify({ approval_reason: preview.approval_reason, counts: preview.counts }),
          ctx.userId,
          ctx.userName,
        ],
      );
      const job = jobRes.rows[0];

      for (const r of preview.rows) {
        const recStatus =
          r.action === 'create' || r.action === 'update'
            ? 'pending_approval'
            : r.action === 'reject'
              ? 'rejected'
              : 'skipped';
        await client.query(
          `INSERT INTO google_sync_records (
             tenant_id, job_id, configuration_id, entity_type, direction, row_number,
             external_row_key, flo360_record_id, flo360_record_code, action, status,
             before_snapshot, after_snapshot, sheet_row_data, validation_errors
           ) VALUES ($1,$2,$3,$4,'import',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            ctx.tenantId,
            job.id,
            input.configurationId ?? null,
            input.entityType,
            r.row_number,
            r.external_row_key,
            r.flo360_record_id,
            r.flo360_record_code,
            r.action,
            recStatus,
            r.before_values ? JSON.stringify(r.before_values) : null,
            JSON.stringify(r.proposed_values ?? {}),
            JSON.stringify(r.sheet_row ?? {}),
            JSON.stringify(r.errors ?? []),
          ],
        );
        if (r.action === 'reject') {
          await writeSyncError(
            ctx.tenantId,
            {
              jobId: job.id,
              configurationId: input.configurationId,
              correlationId,
              errorCode: 'validation_failed',
              errorCategory: 'validation',
              message: (r.errors ?? []).map((e: any) => `${e.field}: ${e.message}`).join('; '),
              rowNumber: r.row_number,
              fieldName: r.errors?.[0]?.field ?? null,
              payload: r.sheet_row,
              retryable: true,
            },
            client,
          );
        }
      }

      const approvalRes = await client.query<any>(
        `INSERT INTO google_sync_approvals (
           tenant_id, job_id, configuration_id, entity_type, direction, summary, reason,
           risk_level, changes_preview, counts, status, requested_by, requested_by_name
         ) VALUES ($1,$2,$3,$4,'import',$5,$6,$7,$8,$9,'pending',$10,$11)
         RETURNING *`,
        [
          ctx.tenantId,
          job.id,
          input.configurationId ?? null,
          input.entityType,
          `Import ${preview.counts.create} new & ${preview.counts.update} updated ${preview.entity_label} from "${input.worksheetTitle}"`,
          preview.approval_reason,
          preview.risk_level,
          JSON.stringify(preview.rows.filter((r) => r.action === 'create' || r.action === 'update').slice(0, 25)),
          JSON.stringify(preview.counts),
          ctx.userId,
          ctx.userName,
        ],
      );

      await writeSyncLog(
        ctx.tenantId,
        {
          jobId: job.id,
          configurationId: input.configurationId,
          correlationId,
          eventType: 'import_staged_for_approval',
          message: `Staged import job ${job.code} for approval (${preview.counts.create} create, ${preview.counts.update} update, ${preview.counts.reject} rejected)`,
          actorId: ctx.userId,
          actorName: ctx.userName,
        },
        client,
      );

      await notify(
        ctx.tenantId,
        null,
        `Google Sheets Import Pending Approval (${job.code})`,
        `${ctx.userName} staged ${preview.counts.create} new and ${preview.counts.update} updated ${preview.entity_label} from "${input.worksheetTitle}".`,
        '/integrations/google-sheets/approvals',
        'warning',
        client,
      );

      await recordAudit(
        {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          userName: ctx.userName,
          entity: 'google_sync_jobs',
          entityId: job.id,
          action: 'stage_import',
          summary: `Staged Google Sheets import ${job.code} for approval`,
          changes: preview.counts,
          ip,
        },
        client,
      );

      return { job, approval: approvalRes.rows[0] };
    });

    return { ...staged, requires_approval: true };
  }

  // Direct execution (low-risk auto-approved or zero mutations)
  return applyImportPreviewRows(ctx, {
    jobCode,
    correlationId,
    input,
    preview,
    ip,
  });
}

async function applyImportPreviewRows(
  ctx: AuthContext,
  args: {
    jobCode: string;
    correlationId: string;
    input: ImportRequestInput & { triggerSource?: 'manual' | 'scheduled'; scheduleId?: string };
    preview: Awaited<ReturnType<typeof previewImportFromSheets>>;
    ip?: string;
  },
) {
  const { jobCode, correlationId, input, preview, ip } = args;
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let rejected = 0;

  const job = await withTransaction(async (client) => {
    const jobRes = await client.query<any>(
      `INSERT INTO google_sync_jobs (
         tenant_id, code, configuration_id, schedule_id, job_type, direction, entity_type,
         spreadsheet_id, spreadsheet_title, worksheet_title, trigger_source, idempotency_key,
         correlation_id, status, total_rows, initiated_by, initiated_by_name, started_at
       ) VALUES ($1,$2,$3,$4,'import','import',$5,$6,$7,$8,$9,$10,$11,'running',$12,$13,$14,now())
       RETURNING *`,
      [
        ctx.tenantId,
        jobCode,
        input.configurationId ?? null,
        input.scheduleId ?? null,
        input.entityType,
        input.spreadsheetId,
        input.spreadsheetTitle ?? input.spreadsheetId,
        input.worksheetTitle,
        input.triggerSource ?? 'manual',
        input.idempotencyKey ?? null,
        correlationId,
        preview.counts.total_rows,
        ctx.userId,
        ctx.userName,
      ],
    );
    const jobRow = jobRes.rows[0];

    for (const r of preview.rows) {
      if (r.action === 'skip') {
        skipped++;
        await client.query(
          `INSERT INTO google_sync_records (
             tenant_id, job_id, configuration_id, entity_type, direction, row_number,
             external_row_key, flo360_record_id, flo360_record_code, action, status, sheet_row_data
           ) VALUES ($1,$2,$3,$4,'import',$5,$6,$7,$8,'skip','skipped',$9)`,
          [
            ctx.tenantId, jobRow.id, input.configurationId ?? null, input.entityType,
            r.row_number, r.external_row_key, r.flo360_record_id, r.flo360_record_code,
            JSON.stringify(r.sheet_row ?? {}),
          ],
        );
        continue;
      }

      if (r.action === 'reject') {
        rejected++;
        const recRes = await client.query<{ id: string }>(
          `INSERT INTO google_sync_records (
             tenant_id, job_id, configuration_id, entity_type, direction, row_number,
             external_row_key, action, status, sheet_row_data, validation_errors, error_message
           ) VALUES ($1,$2,$3,$4,'import',$5,$6,'reject','rejected',$7,$8,$9) RETURNING id`,
          [
            ctx.tenantId, jobRow.id, input.configurationId ?? null, input.entityType,
            r.row_number, r.external_row_key, JSON.stringify(r.sheet_row ?? {}),
            JSON.stringify(r.errors ?? []),
            (r.errors ?? []).map((e: any) => `${e.field}: ${e.message}`).join('; '),
          ],
        );
        await writeSyncError(
          ctx.tenantId,
          {
            jobId: jobRow.id,
            configurationId: input.configurationId,
            recordId: recRes.rows[0].id,
            correlationId,
            errorCode: 'validation_failed',
            errorCategory: 'validation',
            message: (r.errors ?? []).map((e: any) => `${e.field}: ${e.message}`).join('; '),
            rowNumber: r.row_number,
            fieldName: r.errors?.[0]?.field ?? null,
            payload: r.sheet_row,
            retryable: true,
          },
          client,
        );
        continue;
      }

      try {
        let recordId = r.flo360_record_id as string | null;
        let recordCode = r.flo360_record_code as string | null;

        if (r.action === 'create') {
          const ins = await createEntityRecord(ctx.tenantId, ctx.userId, input.entityType, r.proposed_values, client);
          recordId = ins.id;
          recordCode = ins.code;
          created++;
        } else if (r.action === 'update' && recordId) {
          await updateEntityRecord(ctx.tenantId, input.entityType, recordId, r.proposed_values, client);
          updated++;
        }

        const mergedSnapshot = { ...(r.before_values ?? {}), ...(r.proposed_values ?? {}) };
        const hash = hashRecordFields(mergedSnapshot);

        await client.query(
          `INSERT INTO google_sync_records (
             tenant_id, job_id, configuration_id, entity_type, direction, row_number,
             external_row_key, flo360_record_id, flo360_record_code, action, status,
             before_snapshot, after_snapshot, sheet_row_data
           ) VALUES ($1,$2,$3,$4,'import',$5,$6,$7,$8,$9,'applied',$10,$11,$12)`,
          [
            ctx.tenantId, jobRow.id, input.configurationId ?? null, input.entityType,
            r.row_number, r.external_row_key, recordId, recordCode, r.action,
            r.before_values ? JSON.stringify(r.before_values) : null,
            JSON.stringify(mergedSnapshot),
            JSON.stringify(r.sheet_row ?? {}),
          ],
        );

        if (recordId) {
          await client.query(
            `INSERT INTO google_external_record_mappings (
               tenant_id, configuration_id, entity_type, flo360_record_id, flo360_record_code,
               spreadsheet_id, worksheet_title, external_row_key, sheet_row_number,
               last_flo360_hash, last_sheet_hash, last_synced_snapshot, last_synced_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,now())
             ON CONFLICT (tenant_id, entity_type, flo360_record_id, spreadsheet_id, worksheet_title)
             DO UPDATE SET
               external_row_key = EXCLUDED.external_row_key,
               sheet_row_number = EXCLUDED.sheet_row_number,
               last_flo360_hash = EXCLUDED.last_flo360_hash,
               last_sheet_hash = EXCLUDED.last_sheet_hash,
               last_synced_snapshot = EXCLUDED.last_synced_snapshot,
               last_synced_at = now(),
               updated_at = now()`,
            [
              ctx.tenantId, input.configurationId ?? null, input.entityType,
              recordId, recordCode, input.spreadsheetId, input.worksheetTitle,
              r.external_row_key, r.row_number, hash, JSON.stringify(mergedSnapshot),
            ],
          );
        }
      } catch (err: any) {
        rejected++;
        const recRes = await client.query<{ id: string }>(
          `INSERT INTO google_sync_records (
             tenant_id, job_id, configuration_id, entity_type, direction, row_number,
             external_row_key, flo360_record_id, action, status, sheet_row_data, error_message
           ) VALUES ($1,$2,$3,$4,'import',$5,$6,$7,$8,'failed',$9,$10) RETURNING id`,
          [
            ctx.tenantId, jobRow.id, input.configurationId ?? null, input.entityType,
            r.row_number, r.external_row_key, r.flo360_record_id ?? null, r.action,
            JSON.stringify(r.sheet_row ?? {}), err?.message ?? 'Record write failed',
          ],
        );
        await writeSyncError(
          ctx.tenantId,
          {
            jobId: jobRow.id,
            configurationId: input.configurationId,
            recordId: recRes.rows[0].id,
            correlationId,
            errorCode: 'record_apply_failed',
            errorCategory: 'validation',
            message: err?.message ?? 'Failed to apply record',
            rowNumber: r.row_number,
            payload: r.sheet_row,
            retryable: true,
          },
          client,
        );
      }
    }

    const finalStatus = rejected > 0 && created + updated > 0 ? 'partial' : rejected > 0 && created + updated === 0 ? 'failed' : 'completed';
    const updatedJobRes = await client.query<any>(
      `UPDATE google_sync_jobs
          SET status = $2,
              created_count = $3,
              updated_count = $4,
              skipped_count = $5,
              rejected_count = $6,
              summary = $7,
              checkpoint_after = $8,
              completed_at = now()
        WHERE id = $1
        RETURNING *`,
      [
        jobRow.id,
        finalStatus,
        created,
        updated,
        skipped,
        rejected,
        JSON.stringify({ created, updated, skipped, rejected }),
        JSON.stringify({ synced_at: new Date().toISOString(), rows_processed: preview.counts.total_rows }),
      ],
    );

    if (input.configurationId) {
      await client.query(
        `UPDATE google_sync_configurations SET last_synced_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, input.configurationId],
      );
    }
    await client.query(
      `UPDATE google_connections SET last_synced_at = now() WHERE tenant_id = $1 AND status = 'connected'`,
      [ctx.tenantId],
    );

    await writeSyncLog(
      ctx.tenantId,
      {
        jobId: jobRow.id,
        configurationId: input.configurationId,
        correlationId,
        level: finalStatus === 'failed' ? 'error' : finalStatus === 'partial' ? 'warn' : 'info',
        eventType: 'import_executed',
        message: `Import ${jobCode} finished (${finalStatus}): ${created} created, ${updated} updated, ${skipped} skipped, ${rejected} rejected`,
        actorId: ctx.userId,
        actorName: ctx.userName,
      },
      client,
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_sync_jobs',
        entityId: jobRow.id,
        action: 'execute_import',
        summary: `Executed Google Sheets import ${jobCode}: ${created} created, ${updated} updated, ${rejected} rejected`,
        changes: { created, updated, skipped, rejected },
        ip,
      },
      client,
    );

    return updatedJobRes.rows[0];
  });

  return { job, requires_approval: false };
}

/* --------------------- EXPORT PREVIEW & EXECUTE ----------------------- */
export interface ExportRequestInput {
  configurationId?: string;
  spreadsheetId: string;
  spreadsheetTitle?: string;
  worksheetTitle: string;
  createNewWorksheet?: boolean;
  entityType: string;
  columns?: string[];
  includeRestrictedFields?: boolean;
  filterStatus?: string;
  search?: string;
  writeMode?: 'replace' | 'append';
  idempotencyKey?: string;
  headerToken?: string | null;
  skipRemoteWrite?: boolean; // for unit tests
}

export async function previewExportToSheets(ctx: AuthContext, input: ExportRequestInput) {
  const spec = assertEntityPermission(ctx, input.entityType, 'read');
  const settings = await getTenantGoogleSettings(ctx.tenantId);

  const allowRestricted =
    Boolean(input.includeRestrictedFields) &&
    can(ctx.permissions, 'integrations:admin') &&
    !settings.strip_restricted_fields_by_default;

  const allowedFields = spec.fields.filter((f) => allowRestricted || !f.restricted);
  const blockedRestricted = spec.fields.filter((f) => f.restricted && !allowRestricted).map((f) => f.field);

  const selectedFields = input.columns?.length
    ? input.columns
        .map((c) => allowedFields.find((f) => f.field === c))
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
    : allowedFields;

  const records = await listEntityRecords(ctx.tenantId, input.entityType, {
    filterStatus: input.filterStatus,
    search: input.search,
    limit: settings.max_rows_per_batch,
  });

  const headers = ['flo360_id', ...selectedFields.map((f) => f.label)];
  const rows = records.map((rec) => [
    rec.id,
    ...selectedFields.map((f) => {
      const val = rec.fields[f.field];
      if (val === null || val === undefined) return '';
      if (typeof val === 'boolean') return val ? 'Yes' : 'No';
      return String(val);
    }),
  ]);

  return {
    entity_type: input.entityType,
    entity_label: spec.label,
    spreadsheet_id: input.spreadsheetId,
    worksheet_title: input.worksheetTitle,
    headers,
    selected_fields: selectedFields.map((f) => ({ field: f.field, label: f.label, type: f.type })),
    restricted_fields_stripped: blockedRestricted,
    total_records: records.length,
    sample_rows: rows.slice(0, 20),
    records,
    rows,
  };
}

export async function executeExportToSheets(
  ctx: AuthContext,
  input: ExportRequestInput & { triggerSource?: 'manual' | 'scheduled'; scheduleId?: string },
  ip?: string,
) {
  assertEntityPermission(ctx, input.entityType, 'read');
  const correlationId = crypto.randomUUID();

  if (input.idempotencyKey) {
    const existingJob = await one<any>(
      `SELECT * FROM google_sync_jobs WHERE tenant_id = $1 AND idempotency_key = $2`,
      [ctx.tenantId, input.idempotencyKey],
    );
    if (existingJob) return { job: existingJob, idempotent_replay: true };
  }

  const preview = await previewExportToSheets(ctx, input);
  const jobCode = await nextCode(ctx.tenantId, 'google_sync_job');
  let connectionId: string | null = null;
  let updatedRange: string | undefined;

  if (!input.skipRemoteWrite) {
    const resolved = await resolveGoogleAccessToken(ctx.tenantId, input.headerToken);
    connectionId = resolved.connectionId;
    try {
      if (input.createNewWorksheet) {
        await createGoogleWorksheet(resolved.accessToken, input.spreadsheetId, input.worksheetTitle).catch(() => undefined);
      }
      const writeRes = await writeWorksheetRows(
        resolved.accessToken,
        input.spreadsheetId,
        input.worksheetTitle,
        preview.headers,
        preview.rows,
        input.writeMode ?? 'replace',
      );
      updatedRange = writeRes.updatedRange;
    } catch (err) {
      await handleGoogleCallError(ctx.tenantId, err, { correlationId, connectionId, configurationId: input.configurationId });
      throw err;
    }
  }

  const job = await withTransaction(async (client) => {
    const jobRes = await client.query<any>(
      `INSERT INTO google_sync_jobs (
         tenant_id, code, configuration_id, schedule_id, connection_id, job_type, direction,
         entity_type, spreadsheet_id, spreadsheet_title, worksheet_title, trigger_source,
         idempotency_key, correlation_id, status, total_rows, exported_count, summary,
         checkpoint_after, initiated_by, initiated_by_name, started_at, completed_at
       ) VALUES ($1,$2,$3,$4,$5,'export','export',$6,$7,$8,$9,$10,$11,$12,'completed',$13,$13,$14,$15,$16,$17,now(),now())
       RETURNING *`,
      [
        ctx.tenantId,
        jobCode,
        input.configurationId ?? null,
        input.scheduleId ?? null,
        connectionId,
        input.entityType,
        input.spreadsheetId,
        input.spreadsheetTitle ?? input.spreadsheetId,
        input.worksheetTitle,
        input.triggerSource ?? 'manual',
        input.idempotencyKey ?? null,
        correlationId,
        preview.total_records,
        JSON.stringify({
          exported: preview.total_records,
          updated_range: updatedRange,
          restricted_fields_stripped: preview.restricted_fields_stripped,
        }),
        JSON.stringify({ synced_at: new Date().toISOString(), exported_rows: preview.total_records }),
        ctx.userId,
        ctx.userName,
      ],
    );
    const jobRow = jobRes.rows[0];

    for (let i = 0; i < preview.records.length; i++) {
      const rec = preview.records[i];
      const rowNum = i + 2;
      const snapshot: Record<string, unknown> = {};
      for (const f of preview.selected_fields) {
        snapshot[f.field] = rec.fields[f.field];
      }
      const hash = hashRecordFields(snapshot);

      await client.query(
        `INSERT INTO google_sync_records (
           tenant_id, job_id, configuration_id, entity_type, direction, row_number,
           external_row_key, flo360_record_id, flo360_record_code, action, status, after_snapshot
         ) VALUES ($1,$2,$3,$4,'export',$5,$6,$7,$8,'export','applied',$9)`,
        [
          ctx.tenantId, jobRow.id, input.configurationId ?? null, input.entityType,
          rowNum, rec.id, rec.id, rec.code, JSON.stringify(snapshot),
        ],
      );

      await client.query(
        `INSERT INTO google_external_record_mappings (
           tenant_id, configuration_id, entity_type, flo360_record_id, flo360_record_code,
           spreadsheet_id, worksheet_title, external_row_key, sheet_row_number,
           last_flo360_hash, last_sheet_hash, last_synced_snapshot, last_flo360_updated_at, last_synced_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,now())
         ON CONFLICT (tenant_id, entity_type, flo360_record_id, spreadsheet_id, worksheet_title)
         DO UPDATE SET
           sheet_row_number = EXCLUDED.sheet_row_number,
           last_flo360_hash = EXCLUDED.last_flo360_hash,
           last_sheet_hash = EXCLUDED.last_sheet_hash,
           last_synced_snapshot = EXCLUDED.last_synced_snapshot,
           last_flo360_updated_at = EXCLUDED.last_flo360_updated_at,
           last_synced_at = now(),
           updated_at = now()`,
        [
          ctx.tenantId, input.configurationId ?? null, input.entityType,
          rec.id, rec.code, input.spreadsheetId, input.worksheetTitle,
          rec.id, rowNum, hash, JSON.stringify(snapshot), rec.updated_at,
        ],
      );
    }

    await client.query(
      `UPDATE google_spreadsheets SET last_synced_at = now(), updated_at = now()
        WHERE tenant_id = $1 AND spreadsheet_id = $2`,
      [ctx.tenantId, input.spreadsheetId],
    );
    await client.query(
      `UPDATE google_connections SET last_synced_at = now() WHERE tenant_id = $1 AND status = 'connected'`,
      [ctx.tenantId],
    );

    await writeSyncLog(
      ctx.tenantId,
      {
        jobId: jobRow.id,
        configurationId: input.configurationId,
        correlationId,
        eventType: 'export_executed',
        message: `Exported ${preview.total_records} ${preview.entity_label} rows to "${input.worksheetTitle}"`,
        actorId: ctx.userId,
        actorName: ctx.userName,
        details: { updatedRange },
      },
      client,
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_sync_jobs',
        entityId: jobRow.id,
        action: 'execute_export',
        summary: `Exported ${preview.total_records} ${preview.entity_label} to Google Sheets (${jobCode})`,
        ip,
      },
      client,
    );

    return jobRow;
  });

  return { job, updated_range: updatedRange, exported_count: preview.total_records };
}

/* --------------------- TWO-WAY SYNC PREVIEW & EXECUTE ----------------- */
export interface TwoWaySyncInput {
  configurationId?: string;
  spreadsheetId: string;
  spreadsheetTitle?: string;
  worksheetTitle: string;
  entityType: string;
  mappings?: MappingInput[];
  matchKeys?: string[];
  conflictPolicy?: ConflictPolicy;
  approvalPolicy?: ApprovalPolicy;
  idempotencyKey?: string;
  headerToken?: string | null;
  mockSheetData?: SheetReadResult;
  skipRemoteWrite?: boolean;
}

export interface DetectedConflictItem {
  flo360_record_id: string;
  flo360_record_code: string | null;
  external_row_key: string;
  sheet_row_number: number;
  field_name: string;
  field_label: string;
  previous_synced_value: string;
  flo360_value: string;
  sheet_value: string;
  flo360_modified_at: string | null;
  sheet_modified_at: string;
  modification_source: string;
  recommended_resolution: 'keep_flo360' | 'use_sheets' | 'manual';
  policy_hint: string;
}

export async function previewTwoWaySync(ctx: AuthContext, input: TwoWaySyncInput) {
  const spec = assertEntityPermission(ctx, input.entityType, 'write');
  const settings = await getTenantGoogleSettings(ctx.tenantId);
  const correlationId = crypto.randomUUID();

  let configRow: any = null;
  if (input.configurationId) {
    configRow = await one<any>(
      `SELECT * FROM google_sync_configurations WHERE tenant_id = $1 AND id = $2`,
      [ctx.tenantId, input.configurationId],
    );
  }

  let sheetData: SheetReadResult;
  if (input.mockSheetData) {
    sheetData = input.mockSheetData;
  } else {
    const { accessToken, connectionId } = await resolveGoogleAccessToken(ctx.tenantId, input.headerToken);
    try {
      sheetData = await readWorksheetRows(accessToken, input.spreadsheetId, input.worksheetTitle, settings.max_rows_per_batch);
    } catch (err) {
      await handleGoogleCallError(ctx.tenantId, err, { correlationId, connectionId, configurationId: input.configurationId });
      throw err;
    }
  }

  let mappings = input.mappings?.length ? input.mappings : [];
  if (!mappings.length && input.configurationId) {
    mappings = await query<any>(
      `SELECT * FROM google_field_mappings WHERE tenant_id = $1 AND configuration_id = $2 ORDER BY column_order ASC`,
      [ctx.tenantId, input.configurationId],
    );
  }
  if (!mappings.length) {
    mappings = sheetData.headers.length
      ? suggestFieldMappings(input.entityType, sheetData.headers)
      : defaultExportMappings(input.entityType, false);
  }

  const conflictPolicy: ConflictPolicy = input.conflictPolicy ?? configRow?.conflict_policy ?? settings.default_conflict_policy;
  const approvalPolicy: ApprovalPolicy = input.approvalPolicy ?? configRow?.approval_policy ?? settings.default_approval_policy;
  const matchKeys = input.matchKeys?.length ? input.matchKeys : configRow?.match_keys?.length ? configRow.match_keys : spec.defaultMatchKeys;

  const flo360Records = await listEntityRecords(ctx.tenantId, input.entityType, { limit: 1000 });
  const extMappings = await query<any>(
    `SELECT * FROM google_external_record_mappings
      WHERE tenant_id = $1 AND spreadsheet_id = $2 AND worksheet_title = $3 AND entity_type = $4`,
    [ctx.tenantId, input.spreadsheetId, input.worksheetTitle, input.entityType],
  );
  const extByRecordId = new Map<string, any>(extMappings.map((m: any) => [m.flo360_record_id, m]));
  const fieldLabelMap = new Map(spec.fields.map((f) => [f.field, f.label]));

  const matchedFloIds = new Set<string>();
  const planItems: any[] = [];
  const conflicts: DetectedConflictItem[] = [];
  const allSensitive: string[] = [];

  let createsInFlo = 0;
  let updatesInFlo = 0;
  let exportsToSheet = 0;
  let skipped = 0;
  let rejected = 0;

  // Step 1: Walk every Sheet row -> detect create / sheet->flo360 update / flo360->sheet update / conflict / no-op
  for (const row of sheetData.rows) {
    const sheetFloId = row.values['flo360_id'] || row.values['FLO360 ID'] || row.values['FLO360_ID'] || '';
    const probeValues: Record<string, unknown> = {};
    for (const m of mappings) {
      if (row.values[m.sheet_column] !== undefined) probeValues[m.flo360_field] = row.values[m.sheet_column];
    }

    const matched = await findMatchingRecord(flo360Records, sheetFloId, probeValues, matchKeys);

    if (!matched) {
      // New record in Google Sheets -> import to FLO360
      const validated = coerceAndValidateRow(input.entityType, row.values, mappings, 'create');
      if (!validated.valid) {
        rejected++;
        planItems.push({
          direction: 'import',
          action: 'reject',
          row_number: row.rowNumber,
          external_row_key: `row:${row.rowNumber}`,
          errors: validated.errors,
          sheet_row: row.values,
        });
      } else {
        createsInFlo++;
        allSensitive.push(...validated.touchedSensitiveFields);
        planItems.push({
          direction: 'import',
          action: 'create',
          row_number: row.rowNumber,
          external_row_key: `row:${row.rowNumber}`,
          proposed_values: validated.values,
          sheet_row: row.values,
          sensitive_fields: validated.touchedSensitiveFields,
        });
      }
      continue;
    }

    matchedFloIds.add(matched.id);
    const prevExt = extByRecordId.get(matched.id);
    const prevSnapshot: Record<string, unknown> = (prevExt?.last_synced_snapshot ?? {}) as Record<string, unknown>;

    const validated = coerceAndValidateRow(input.entityType, row.values, mappings, 'update');
    if (!validated.valid) {
      rejected++;
      planItems.push({
        direction: 'import',
        action: 'reject',
        row_number: row.rowNumber,
        external_row_key: matched.id,
        flo360_record_id: matched.id,
        flo360_record_code: matched.code,
        errors: validated.errors,
        sheet_row: row.values,
      });
      continue;
    }

    // Compare each mapped field against last synced snapshot (3-way diff!)
    const updatesToFlo: Record<string, unknown> = {};
    const updatesToSheet: Record<string, unknown> = {};
    const rowConflicts: DetectedConflictItem[] = [];

    for (const m of mappings) {
      const f = m.flo360_field;
      const floStr = String(matched.fields[f] ?? '').trim();
      const hasSheetVal = validated.values[f] !== undefined;
      const sheetStr = hasSheetVal ? String(validated.values[f] ?? '').trim() : String(row.values[m.sheet_column] ?? '').trim();
      const prevStr = prevExt ? String(prevSnapshot[f] ?? '').trim() : '';

      if (floStr === sheetStr) continue; // In sync!

      const floChanged = prevExt ? floStr !== prevStr : true;
      const sheetChanged = prevExt ? sheetStr !== prevStr : sheetStr !== '';

      // Field authority rules (Section 3 architectural rule!)
      const authority: SourceOfTruth = m.source_of_truth ?? 'configurable';

      if (floChanged && !sheetChanged) {
        // Only FLO360 changed -> push to Sheet
        if (m.sync_direction !== 'import') {
          updatesToSheet[f] = matched.fields[f];
        }
        continue;
      }

      if (!floChanged && sheetChanged) {
        // Only Sheet changed
        if (m.sync_direction === 'export' || authority === 'flo360') {
          // Sheet tried to edit a FLO360-authoritative field -> conflict/flag, never silently overwrite!
          rowConflicts.push({
            flo360_record_id: matched.id,
            flo360_record_code: matched.code,
            external_row_key: matched.id,
            sheet_row_number: row.rowNumber,
            field_name: f,
            field_label: fieldLabelMap.get(f) ?? f,
            previous_synced_value: prevStr,
            flo360_value: floStr,
            sheet_value: sheetStr,
            flo360_modified_at: matched.updated_at,
            sheet_modified_at: new Date().toISOString(),
            modification_source: 'google_sheets_against_flo360_authority',
            recommended_resolution: 'keep_flo360',
            policy_hint: `"${fieldLabelMap.get(f) ?? f}" is FLO360-authoritative; keeping FLO360 value is recommended.`,
          });
        } else if (hasSheetVal) {
          updatesToFlo[f] = validated.values[f];
          if (validated.touchedSensitiveFields.includes(f)) allSensitive.push(f);
        }
        continue;
      }

      // BOTH sides changed (or first two-way sync with divergent values)!
      if (conflictPolicy === 'manual') {
        rowConflicts.push({
          flo360_record_id: matched.id,
          flo360_record_code: matched.code,
          external_row_key: matched.id,
          sheet_row_number: row.rowNumber,
          field_name: f,
          field_label: fieldLabelMap.get(f) ?? f,
          previous_synced_value: prevStr,
          flo360_value: floStr,
          sheet_value: sheetStr,
          flo360_modified_at: matched.updated_at,
          sheet_modified_at: new Date().toISOString(),
          modification_source: 'both',
          recommended_resolution: authority === 'sheets' ? 'use_sheets' : 'keep_flo360',
          policy_hint: 'Manual conflict resolution policy: awaiting explicit operator decision.',
        });
      } else if (conflictPolicy === 'flo360_wins' || (conflictPolicy === 'field_level' && authority === 'flo360')) {
        // Still record a conflict if sensitive, else flag recommended keep_flo360
        if (m.is_sensitive) {
          rowConflicts.push({
            flo360_record_id: matched.id,
            flo360_record_code: matched.code,
            external_row_key: matched.id,
            sheet_row_number: row.rowNumber,
            field_name: f,
            field_label: fieldLabelMap.get(f) ?? f,
            previous_synced_value: prevStr,
            flo360_value: floStr,
            sheet_value: sheetStr,
            flo360_modified_at: matched.updated_at,
            sheet_modified_at: new Date().toISOString(),
            modification_source: 'both',
            recommended_resolution: 'keep_flo360',
            policy_hint: 'Sensitive field conflict requires explicit resolution (FLO360 recommended).',
          });
        } else {
          updatesToSheet[f] = matched.fields[f];
        }
      } else if (conflictPolicy === 'sheets_wins' || (conflictPolicy === 'field_level' && authority === 'sheets')) {
        if (m.is_sensitive) {
          rowConflicts.push({
            flo360_record_id: matched.id,
            flo360_record_code: matched.code,
            external_row_key: matched.id,
            sheet_row_number: row.rowNumber,
            field_name: f,
            field_label: fieldLabelMap.get(f) ?? f,
            previous_synced_value: prevStr,
            flo360_value: floStr,
            sheet_value: sheetStr,
            flo360_modified_at: matched.updated_at,
            sheet_modified_at: new Date().toISOString(),
            modification_source: 'both',
            recommended_resolution: 'use_sheets',
            policy_hint: 'Sensitive field conflict requires explicit resolution (Google Sheets configured as source).',
          });
        } else if (hasSheetVal) {
          updatesToFlo[f] = validated.values[f];
        }
      } else {
        // field_level + configurable -> never silently overwrite a true two-sided conflict!
        rowConflicts.push({
          flo360_record_id: matched.id,
          flo360_record_code: matched.code,
          external_row_key: matched.id,
          sheet_row_number: row.rowNumber,
          field_name: f,
          field_label: fieldLabelMap.get(f) ?? f,
          previous_synced_value: prevStr,
          flo360_value: floStr,
          sheet_value: sheetStr,
          flo360_modified_at: matched.updated_at,
          sheet_modified_at: new Date().toISOString(),
          modification_source: 'both',
          recommended_resolution: 'manual',
          policy_hint: 'Both FLO360 and Google Sheets modified this configurable field since the last sync.',
        });
      }
    }

    conflicts.push(...rowConflicts);

    if (Object.keys(updatesToFlo).length > 0) {
      updatesInFlo++;
      planItems.push({
        direction: 'import',
        action: 'update',
        row_number: row.rowNumber,
        external_row_key: matched.id,
        flo360_record_id: matched.id,
        flo360_record_code: matched.code,
        before_values: matched.fields,
        proposed_values: updatesToFlo,
        sheet_row: row.values,
      });
    }
    if (Object.keys(updatesToSheet).length > 0) {
      exportsToSheet++;
      planItems.push({
        direction: 'export',
        action: 'export',
        row_number: row.rowNumber,
        external_row_key: matched.id,
        flo360_record_id: matched.id,
        flo360_record_code: matched.code,
        proposed_values: matched.fields,
        updated_fields: Object.keys(updatesToSheet),
      });
    }
    if (Object.keys(updatesToFlo).length === 0 && Object.keys(updatesToSheet).length === 0 && rowConflicts.length === 0) {
      skipped++;
    }
  }

  // Step 2: FLO360 records not yet present in the Sheet -> export (append) to Sheet
  for (const rec of flo360Records) {
    if (matchedFloIds.has(rec.id)) continue;
    exportsToSheet++;
    planItems.push({
      direction: 'export',
      action: 'export',
      row_number: null, // append
      external_row_key: rec.id,
      flo360_record_id: rec.id,
      flo360_record_code: rec.code,
      proposed_values: rec.fields,
      is_new_sheet_row: true,
    });
  }

  const approval = evaluateApprovalRequirement({
    policy: approvalPolicy,
    isFirstTimeImport: extMappings.length === 0 && createsInFlo > 0,
    createsCount: createsInFlo,
    updatesCount: updatesInFlo,
    deletesCount: 0,
    sensitiveFieldsTouched: allSensitive,
    settings,
  });

  return {
    entity_type: input.entityType,
    entity_label: spec.label,
    spreadsheet_id: input.spreadsheetId,
    worksheet_title: input.worksheetTitle,
    conflict_policy: conflictPolicy,
    approval_policy: approvalPolicy,
    mappings,
    headers: sheetData.headers.length ? sheetData.headers : ['flo360_id', ...mappings.map((m) => m.sheet_column)],
    approval_required: approval.required && createsInFlo + updatesInFlo > 0,
    approval_reason: approval.reason,
    risk_level: approval.riskLevel,
    counts: {
      total_rows: sheetData.rows.length + flo360Records.filter((r) => !matchedFloIds.has(r.id)).length,
      create_in_flo360: createsInFlo,
      update_in_flo360: updatesInFlo,
      export_to_sheets: exportsToSheet,
      conflicts: conflicts.length,
      skipped,
      rejected,
    },
    conflicts,
    plan: planItems,
  };
}

export async function executeTwoWaySync(
  ctx: AuthContext,
  input: TwoWaySyncInput & { triggerSource?: 'manual' | 'scheduled'; scheduleId?: string },
  ip?: string,
) {
  assertEntityPermission(ctx, input.entityType, 'write');
  const correlationId = crypto.randomUUID();

  if (input.idempotencyKey) {
    const existingJob = await one<any>(
      `SELECT * FROM google_sync_jobs WHERE tenant_id = $1 AND idempotency_key = $2`,
      [ctx.tenantId, input.idempotencyKey],
    );
    if (existingJob) return { job: existingJob, idempotent_replay: true };
  }

  const preview = await previewTwoWaySync(ctx, input);
  const jobCode = await nextCode(ctx.tenantId, 'google_sync_job');

  let accessToken: string | null = null;
  let connectionId: string | null = null;
  if (!input.skipRemoteWrite && preview.counts.export_to_sheets > 0) {
    const resolved = await resolveGoogleAccessToken(ctx.tenantId, input.headerToken);
    accessToken = resolved.accessToken;
    connectionId = resolved.connectionId;
  }

  const result = await withTransaction(async (client) => {
    const hasPendingApproval = preview.approval_required && (preview.counts.create_in_flo360 + preview.counts.update_in_flo360 > 0);
    const jobRes = await client.query<any>(
      `INSERT INTO google_sync_jobs (
         tenant_id, code, configuration_id, schedule_id, connection_id, job_type, direction,
         entity_type, spreadsheet_id, spreadsheet_title, worksheet_title, trigger_source,
         idempotency_key, correlation_id, status, total_rows, skipped_count, rejected_count,
         conflict_count, initiated_by, initiated_by_name, started_at
       ) VALUES ($1,$2,$3,$4,$5,'two_way','two_way',$6,$7,$8,$9,$10,$11,$12,'running',$13,$14,$15,$16,$17,$18,now())
       RETURNING *`,
      [
        ctx.tenantId,
        jobCode,
        input.configurationId ?? null,
        input.scheduleId ?? null,
        connectionId,
        input.entityType,
        input.spreadsheetId,
        input.spreadsheetTitle ?? input.spreadsheetId,
        input.worksheetTitle,
        input.triggerSource ?? 'manual',
        input.idempotencyKey ?? null,
        correlationId,
        preview.counts.total_rows,
        preview.counts.skipped,
        preview.counts.rejected,
        preview.counts.conflicts,
        ctx.userId,
        ctx.userName,
      ],
    );
    const job = jobRes.rows[0];

    // Record all conflicts explicitly — NEVER silently overwrite!
    for (const c of preview.conflicts) {
      await client.query(
        `INSERT INTO google_sync_conflicts (
           tenant_id, job_id, configuration_id, entity_type, flo360_record_id, flo360_record_code,
           external_row_key, sheet_row_number, field_name, field_label, previous_synced_value,
           flo360_value, sheet_value, flo360_modified_at, sheet_modified_at,
           modification_source, recommended_resolution, policy_hint, status
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'open')`,
        [
          ctx.tenantId, job.id, input.configurationId ?? null, input.entityType,
          c.flo360_record_id, c.flo360_record_code, c.external_row_key, c.sheet_row_number,
          c.field_name, c.field_label, c.previous_synced_value, c.flo360_value, c.sheet_value,
          c.flo360_modified_at, c.sheet_modified_at, c.modification_source,
          c.recommended_resolution, c.policy_hint,
        ],
      );
    }

    let created = 0;
    let updated = 0;
    let exported = 0;
    let pendingApprovalCount = 0;

    // Process inbound items (Sheet -> FLO360)
    const inboundItems = preview.plan.filter((p) => p.direction === 'import');
    for (const item of inboundItems) {
      if (item.action === 'reject') {
        await client.query(
          `INSERT INTO google_sync_records (
             tenant_id, job_id, configuration_id, entity_type, direction, row_number,
             external_row_key, action, status, sheet_row_data, validation_errors
           ) VALUES ($1,$2,$3,$4,'import',$5,$6,'reject','rejected',$7,$8)`,
          [
            ctx.tenantId, job.id, input.configurationId ?? null, input.entityType,
            item.row_number, item.external_row_key, JSON.stringify(item.sheet_row ?? {}),
            JSON.stringify(item.errors ?? []),
          ],
        );
        continue;
      }

      if (hasPendingApproval) {
        pendingApprovalCount++;
        await client.query(
          `INSERT INTO google_sync_records (
             tenant_id, job_id, configuration_id, entity_type, direction, row_number,
             external_row_key, flo360_record_id, flo360_record_code, action, status,
             before_snapshot, after_snapshot, sheet_row_data
           ) VALUES ($1,$2,$3,$4,'import',$5,$6,$7,$8,$9,'pending_approval',$10,$11,$12)`,
          [
            ctx.tenantId, job.id, input.configurationId ?? null, input.entityType,
            item.row_number, item.external_row_key, item.flo360_record_id ?? null,
            item.flo360_record_code ?? null, item.action,
            item.before_values ? JSON.stringify(item.before_values) : null,
            JSON.stringify(item.proposed_values ?? {}),
            JSON.stringify(item.sheet_row ?? {}),
          ],
        );
        continue;
      }

      let recId = item.flo360_record_id as string | null;
      let recCode = item.flo360_record_code as string | null;
      if (item.action === 'create') {
        const ins = await createEntityRecord(ctx.tenantId, ctx.userId, input.entityType, item.proposed_values, client);
        recId = ins.id;
        recCode = ins.code;
        created++;
      } else if (item.action === 'update' && recId) {
        await updateEntityRecord(ctx.tenantId, input.entityType, recId, item.proposed_values, client);
        updated++;
      }

      const merged = { ...(item.before_values ?? {}), ...(item.proposed_values ?? {}) };
      const hash = hashRecordFields(merged);
      await client.query(
        `INSERT INTO google_sync_records (
           tenant_id, job_id, configuration_id, entity_type, direction, row_number,
           external_row_key, flo360_record_id, flo360_record_code, action, status,
           before_snapshot, after_snapshot, sheet_row_data
         ) VALUES ($1,$2,$3,$4,'import',$5,$6,$7,$8,$9,'applied',$10,$11,$12)`,
        [
          ctx.tenantId, job.id, input.configurationId ?? null, input.entityType,
          item.row_number, item.external_row_key, recId, recCode, item.action,
          item.before_values ? JSON.stringify(item.before_values) : null,
          JSON.stringify(merged), JSON.stringify(item.sheet_row ?? {}),
        ],
      );
      if (recId) {
        await client.query(
          `INSERT INTO google_external_record_mappings (
             tenant_id, configuration_id, entity_type, flo360_record_id, flo360_record_code,
             spreadsheet_id, worksheet_title, external_row_key, sheet_row_number,
             last_flo360_hash, last_sheet_hash, last_synced_snapshot, last_synced_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,now())
           ON CONFLICT (tenant_id, entity_type, flo360_record_id, spreadsheet_id, worksheet_title)
           DO UPDATE SET
             sheet_row_number = EXCLUDED.sheet_row_number,
             last_flo360_hash = EXCLUDED.last_flo360_hash,
             last_sheet_hash = EXCLUDED.last_sheet_hash,
             last_synced_snapshot = EXCLUDED.last_synced_snapshot,
             last_synced_at = now(), updated_at = now()`,
          [
            ctx.tenantId, input.configurationId ?? null, input.entityType,
            recId, recCode, input.spreadsheetId, input.worksheetTitle,
            recId, item.row_number, hash, JSON.stringify(merged),
          ],
        );
      }
    }

    // Create approval ticket if inbound items were staged
    let approvalRow: any = null;
    if (hasPendingApproval && pendingApprovalCount > 0) {
      const appRes = await client.query<any>(
        `INSERT INTO google_sync_approvals (
           tenant_id, job_id, configuration_id, entity_type, direction, summary, reason,
           risk_level, changes_preview, counts, status, requested_by, requested_by_name
         ) VALUES ($1,$2,$3,$4,'two_way',$5,$6,$7,$8,$9,'pending',$10,$11)
         RETURNING *`,
        [
          ctx.tenantId, job.id, input.configurationId ?? null, input.entityType,
          `Two-way sync ${jobCode}: ${preview.counts.create_in_flo360} new & ${preview.counts.update_in_flo360} updates for ${preview.entity_label}`,
          preview.approval_reason, preview.risk_level,
          JSON.stringify(inboundItems.filter((i) => i.action !== 'reject').slice(0, 25)),
          JSON.stringify(preview.counts), ctx.userId, ctx.userName,
        ],
      );
      approvalRow = appRes.rows[0];
    }

    // Process outbound items (FLO360 -> Google Sheets)
    const outboundItems = preview.plan.filter((p) => p.direction === 'export');
    const headers = preview.headers.includes('flo360_id')
      ? preview.headers
      : ['flo360_id', ...preview.mappings.map((m: MappingInput) => m.sheet_column)];

    const buildSheetRowArray = (fields: Record<string, unknown>, id: string): string[] =>
      headers.map((h) => {
        if (h === 'flo360_id' || h === 'FLO360 ID') return id;
        const m = preview.mappings.find((mp: MappingInput) => mp.sheet_column === h);
        if (!m) return '';
        const v = fields[m.flo360_field];
        if (v === null || v === undefined) return '';
        if (typeof v === 'boolean') return v ? 'Yes' : 'No';
        return String(v);
      });

    const rowUpdates: Array<{ rowNumber: number; values: string[] }> = [];
    const appendRows: string[][] = [];

    for (const item of outboundItems) {
      const rowArr = buildSheetRowArray(item.proposed_values, item.flo360_record_id);
      if (item.row_number) rowUpdates.push({ rowNumber: item.row_number, values: rowArr });
      else appendRows.push(rowArr);

      exported++;
      const hash = hashRecordFields(item.proposed_values);
      await client.query(
        `INSERT INTO google_sync_records (
           tenant_id, job_id, configuration_id, entity_type, direction, row_number,
           external_row_key, flo360_record_id, flo360_record_code, action, status, after_snapshot
         ) VALUES ($1,$2,$3,$4,'export',$5,$6,$7,$8,'export','applied',$9)`,
        [
          ctx.tenantId, job.id, input.configurationId ?? null, input.entityType,
          item.row_number, item.flo360_record_id, item.flo360_record_id,
          item.flo360_record_code, JSON.stringify(item.proposed_values),
        ],
      );
      await client.query(
        `INSERT INTO google_external_record_mappings (
           tenant_id, configuration_id, entity_type, flo360_record_id, flo360_record_code,
           spreadsheet_id, worksheet_title, external_row_key, sheet_row_number,
           last_flo360_hash, last_sheet_hash, last_synced_snapshot, last_synced_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,now())
         ON CONFLICT (tenant_id, entity_type, flo360_record_id, spreadsheet_id, worksheet_title)
         DO UPDATE SET
           sheet_row_number = COALESCE(EXCLUDED.sheet_row_number, google_external_record_mappings.sheet_row_number),
           last_flo360_hash = EXCLUDED.last_flo360_hash,
           last_sheet_hash = EXCLUDED.last_sheet_hash,
           last_synced_snapshot = EXCLUDED.last_synced_snapshot,
           last_synced_at = now(), updated_at = now()`,
        [
          ctx.tenantId, input.configurationId ?? null, input.entityType,
          item.flo360_record_id, item.flo360_record_code, input.spreadsheetId,
          input.worksheetTitle, item.flo360_record_id, item.row_number,
          hash, JSON.stringify(item.proposed_values),
        ],
      );
    }

    if (accessToken && !input.skipRemoteWrite) {
      if (rowUpdates.length > 0) {
        await updateSheetRowValues(accessToken, input.spreadsheetId, input.worksheetTitle, rowUpdates);
      }
      if (appendRows.length > 0) {
        await writeWorksheetRows(accessToken, input.spreadsheetId, input.worksheetTitle, headers, appendRows, 'append');
      }
    }

    const finalStatus = hasPendingApproval
      ? 'pending_approval'
      : preview.counts.conflicts > 0 || preview.counts.rejected > 0
        ? 'partial'
        : 'completed';

    const doneJob = await client.query<any>(
      `UPDATE google_sync_jobs
          SET status = $2,
              created_count = $3,
              updated_count = $4,
              exported_count = $5,
              pending_approval_count = $6,
              conflict_count = $7,
              summary = $8,
              checkpoint_after = $9,
              completed_at = CASE WHEN $2 = 'pending_approval' THEN NULL ELSE now() END
        WHERE id = $1
        RETURNING *`,
      [
        job.id,
        finalStatus,
        created,
        updated,
        exported,
        pendingApprovalCount,
        preview.counts.conflicts,
        JSON.stringify({
          created,
          updated,
          exported,
          pending_approval: pendingApprovalCount,
          conflicts: preview.counts.conflicts,
          skipped: preview.counts.skipped,
          rejected: preview.counts.rejected,
        }),
        JSON.stringify({ synced_at: new Date().toISOString() }),
      ],
    );

    if (input.configurationId) {
      await client.query(
        `UPDATE google_sync_configurations SET last_synced_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, input.configurationId],
      );
    }

    await writeSyncLog(
      ctx.tenantId,
      {
        jobId: job.id,
        configurationId: input.configurationId,
        correlationId,
        level: preview.counts.conflicts > 0 ? 'warn' : 'info',
        eventType: 'two_way_sync_executed',
        message: `Two-way sync ${jobCode} (${finalStatus}): ${created} created, ${updated} updated, ${exported} exported, ${preview.counts.conflicts} conflicts, ${pendingApprovalCount} pending approval`,
        actorId: ctx.userId,
        actorName: ctx.userName,
      },
      client,
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_sync_jobs',
        entityId: job.id,
        action: 'execute_two_way_sync',
        summary: `Two-way Google Sheets sync ${jobCode} (${finalStatus})`,
        changes: { created, updated, exported, conflicts: preview.counts.conflicts, pendingApprovalCount },
        ip,
      },
      client,
    );

    return { job: doneJob.rows[0], approval: approvalRow, conflicts_created: preview.counts.conflicts };
  });

  return result;
}

/* --------------------- APPROVALS WORKFLOW ----------------------------- */
export async function approveSyncRequest(
  ctx: AuthContext,
  approvalId: string,
  notes?: string,
  ip?: string,
) {
  const correlationId = crypto.randomUUID();
  const approval = await one<any>(
    `SELECT * FROM google_sync_approvals WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, approvalId],
  );
  if (!approval) throw notFound('Sync approval request not found.');
  if (approval.status !== 'pending') throw conflictErr(`Approval is already "${approval.status}".`);

  assertEntityPermission(ctx, approval.entity_type, 'write');

  const job = await one<any>(
    `SELECT * FROM google_sync_jobs WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, approval.job_id],
  );
  if (!job) throw notFound('Associated sync job not found.');

  const pendingRecords = await query<any>(
    `SELECT * FROM google_sync_records WHERE tenant_id = $1 AND job_id = $2 AND status = 'pending_approval' ORDER BY row_number ASC`,
    [ctx.tenantId, job.id],
  );

  let created = 0;
  let updated = 0;
  let failed = 0;

  const updatedApproval = await withTransaction(async (client) => {
    for (const rec of pendingRecords) {
      try {
        let recId = rec.flo360_record_id as string | null;
        let recCode = rec.flo360_record_code as string | null;
        const payload = (rec.after_snapshot ?? {}) as Record<string, unknown>;

        if (rec.action === 'create') {
          const ins = await createEntityRecord(ctx.tenantId, ctx.userId, rec.entity_type, payload, client);
          recId = ins.id;
          recCode = ins.code;
          created++;
        } else if (rec.action === 'update' && recId) {
          await updateEntityRecord(ctx.tenantId, rec.entity_type, recId, payload, client);
          updated++;
        }

        const merged = { ...(rec.before_snapshot ?? {}), ...payload };
        const hash = hashRecordFields(merged);

        await client.query(
          `UPDATE google_sync_records
              SET status = 'applied', flo360_record_id = $2, flo360_record_code = $3,
                  after_snapshot = $4, updated_at = now()
            WHERE id = $1`,
          [rec.id, recId, recCode, JSON.stringify(merged)],
        );

        if (recId) {
          await client.query(
            `INSERT INTO google_external_record_mappings (
               tenant_id, configuration_id, entity_type, flo360_record_id, flo360_record_code,
               spreadsheet_id, worksheet_title, external_row_key, sheet_row_number,
               last_flo360_hash, last_sheet_hash, last_synced_snapshot, last_synced_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,now())
             ON CONFLICT (tenant_id, entity_type, flo360_record_id, spreadsheet_id, worksheet_title)
             DO UPDATE SET
               last_flo360_hash = EXCLUDED.last_flo360_hash,
               last_sheet_hash = EXCLUDED.last_sheet_hash,
               last_synced_snapshot = EXCLUDED.last_synced_snapshot,
               last_synced_at = now(), updated_at = now()`,
            [
              ctx.tenantId, job.configuration_id, rec.entity_type,
              recId, recCode, job.spreadsheet_id, job.worksheet_title,
              rec.external_row_key ?? recId, rec.row_number, hash, JSON.stringify(merged),
            ],
          );
        }
      } catch (err: any) {
        failed++;
        await client.query(
          `UPDATE google_sync_records SET status = 'failed', error_message = $2, updated_at = now() WHERE id = $1`,
          [rec.id, err?.message ?? 'Execution failed after approval'],
        );
        await writeSyncError(
          ctx.tenantId,
          {
            jobId: job.id,
            configurationId: job.configuration_id,
            recordId: rec.id,
            correlationId,
            errorCode: 'approved_record_failed',
            errorCategory: 'validation',
            message: err?.message ?? 'Approved record failed during execution',
            rowNumber: rec.row_number,
            retryable: true,
          },
          client,
        );
      }
    }

    const finalJobStatus = failed > 0 && created + updated > 0 ? 'partial' : failed > 0 ? 'failed' : 'completed';
    await client.query(
      `UPDATE google_sync_jobs
          SET status = $2,
              created_count = created_count + $3,
              updated_count = updated_count + $4,
              rejected_count = rejected_count + $5,
              pending_approval_count = 0,
              completed_at = now()
        WHERE id = $1`,
      [job.id, finalJobStatus, created, updated, failed],
    );

    const appRes = await client.query<any>(
      `UPDATE google_sync_approvals
          SET status = $2, reviewed_by = $3, reviewed_by_name = $4, reviewed_at = now(), decision_notes = $5
        WHERE id = $1
        RETURNING *`,
      [approval.id, failed > 0 && created + updated === 0 ? 'failed' : 'executed', ctx.userId, ctx.userName, notes ?? null],
    );

    await writeSyncLog(
      ctx.tenantId,
      {
        jobId: job.id,
        configurationId: job.configuration_id,
        correlationId,
        eventType: 'sync_approval_executed',
        message: `Approved & executed ${job.code}: ${created} created, ${updated} updated, ${failed} failed`,
        actorId: ctx.userId,
        actorName: ctx.userName,
      },
      client,
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_sync_approvals',
        entityId: approval.id,
        action: 'approve',
        summary: `Approved Google Sheets sync ${job.code}: ${created} created, ${updated} updated`,
        changes: { created, updated, failed, notes },
        ip,
      },
      client,
    );

    return appRes.rows[0];
  });

  return { approval: updatedApproval, applied: { created, updated, failed } };
}

export async function rejectSyncRequest(
  ctx: AuthContext,
  approvalId: string,
  notes?: string,
  ip?: string,
) {
  const correlationId = crypto.randomUUID();
  const approval = await one<any>(
    `SELECT * FROM google_sync_approvals WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, approvalId],
  );
  if (!approval) throw notFound('Sync approval request not found.');
  if (approval.status !== 'pending') throw conflictErr(`Approval is already "${approval.status}".`);

  const updated = await withTransaction(async (client) => {
    await client.query(
      `UPDATE google_sync_records SET status = 'rejected', error_message = $2, updated_at = now()
        WHERE tenant_id = $1 AND job_id = $3 AND status = 'pending_approval'`,
      [ctx.tenantId, notes || 'Rejected by approver', approval.job_id],
    );
    await client.query(
      `UPDATE google_sync_jobs
          SET status = 'cancelled', pending_approval_count = 0, completed_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [ctx.tenantId, approval.job_id],
    );
    const res = await client.query<any>(
      `UPDATE google_sync_approvals
          SET status = 'rejected', reviewed_by = $2, reviewed_by_name = $3, reviewed_at = now(), decision_notes = $4
        WHERE id = $1
        RETURNING *`,
      [approval.id, ctx.userId, ctx.userName, notes ?? 'Rejected'],
    );
    await writeSyncLog(
      ctx.tenantId,
      {
        jobId: approval.job_id,
        configurationId: approval.configuration_id,
        correlationId,
        level: 'warn',
        eventType: 'sync_approval_rejected',
        message: `Rejected sync approval request: ${notes || 'No reason provided'}`,
        actorId: ctx.userId,
        actorName: ctx.userName,
      },
      client,
    );
    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_sync_approvals',
        entityId: approval.id,
        action: 'reject',
        summary: `Rejected Google Sheets sync approval`,
        changes: { notes },
        ip,
      },
      client,
    );
    return res.rows[0];
  });

  return updated;
}

/* --------------------- CONFLICT RESOLUTION ---------------------------- */
export async function resolveSyncConflict(
  ctx: AuthContext,
  conflictId: string,
  input: {
    resolution: 'keep_flo360' | 'use_sheets' | 'custom' | 'ignore';
    customValue?: string;
    notes?: string;
    headerToken?: string | null;
  },
  ip?: string,
) {
  const correlationId = crypto.randomUUID();
  const c = await one<any>(
    `SELECT * FROM google_sync_conflicts WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, conflictId],
  );
  if (!c) throw notFound('Sync conflict not found.');
  if (c.status !== 'open') throw conflictErr(`Conflict is already "${c.status}".`);

  assertEntityPermission(ctx, c.entity_type, 'write');

  const winningValue =
    input.resolution === 'keep_flo360'
      ? c.flo360_value
      : input.resolution === 'use_sheets'
        ? c.sheet_value
        : input.resolution === 'custom'
          ? (input.customValue ?? '')
          : null;

  const updated = await withTransaction(async (client) => {
    if ((input.resolution === 'use_sheets' || input.resolution === 'custom') && c.flo360_record_id) {
      await updateEntityRecord(
        ctx.tenantId,
        c.entity_type,
        c.flo360_record_id,
        { [c.field_name]: winningValue },
        client,
      );
    }

    if (c.flo360_record_id && winningValue !== null) {
      await client.query(
        `UPDATE google_external_record_mappings
            SET last_synced_snapshot = jsonb_set(COALESCE(last_synced_snapshot, '{}'::jsonb), ARRAY[$3::text], to_jsonb($4::text), true),
                last_synced_at = now(),
                updated_at = now()
          WHERE tenant_id = $1 AND flo360_record_id = $2 AND entity_type = $5`,
        [ctx.tenantId, c.flo360_record_id, c.field_name, String(winningValue), c.entity_type],
      );
    }

    const res = await client.query<any>(
      `UPDATE google_sync_conflicts
          SET status = $2,
              resolved_action = $3,
              resolved_value = $4,
              resolved_by = $5,
              resolved_by_name = $6,
              resolved_at = now(),
              resolution_notes = $7
        WHERE id = $1
        RETURNING *`,
      [
        c.id,
        input.resolution === 'ignore' ? 'ignored' : 'resolved',
        input.resolution,
        winningValue,
        ctx.userId,
        ctx.userName,
        input.notes ?? null,
      ],
    );

    await writeSyncLog(
      ctx.tenantId,
      {
        jobId: c.job_id,
        configurationId: c.configuration_id,
        correlationId,
        eventType: 'sync_conflict_resolved',
        message: `Resolved conflict on ${c.entity_type}.${c.field_name} (${c.flo360_record_code ?? c.flo360_record_id}) via ${input.resolution}`,
        actorId: ctx.userId,
        actorName: ctx.userName,
        details: { winningValue, notes: input.notes },
      },
      client,
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_sync_conflicts',
        entityId: c.id,
        action: 'resolve_conflict',
        summary: `Resolved Google Sheets conflict on ${c.entity_type}.${c.field_name} (${input.resolution})`,
        changes: { resolution: input.resolution, winningValue, notes: input.notes },
        ip,
      },
      client,
    );

    return res.rows[0];
  });

  return updated;
}

/* --------------------- RETRY FAILED & ROLLBACK ------------------------ */
export async function retryFailedSyncJob(ctx: AuthContext, jobId: string, ip?: string) {
  const correlationId = crypto.randomUUID();
  const job = await one<any>(
    `SELECT * FROM google_sync_jobs WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, jobId],
  );
  if (!job) throw notFound('Sync job not found.');

  assertEntityPermission(ctx, job.entity_type, 'write');

  const failedRecs = await query<any>(
    `SELECT * FROM google_sync_records
      WHERE tenant_id = $1 AND job_id = $2 AND status IN ('failed','rejected')
      ORDER BY row_number ASC`,
    [ctx.tenantId, job.id],
  );
  if (failedRecs.length === 0) {
    throw badRequest('This job has no failed or rejected records to retry.');
  }

  let succeeded = 0;
  let stillFailed = 0;

  await withTransaction(async (client) => {
    for (const rec of failedRecs) {
      const payload = (rec.after_snapshot ?? {}) as Record<string, unknown>;
      if (!Object.keys(payload).length) {
        stillFailed++;
        continue;
      }
      try {
        let recId = rec.flo360_record_id as string | null;
        let recCode = rec.flo360_record_code as string | null;
        if (rec.action === 'create' || (!recId && rec.action !== 'export')) {
          const ins = await createEntityRecord(ctx.tenantId, ctx.userId, rec.entity_type, payload, client);
          recId = ins.id;
          recCode = ins.code;
        } else if (recId) {
          await updateEntityRecord(ctx.tenantId, rec.entity_type, recId, payload, client);
        }
        succeeded++;
        await client.query(
          `UPDATE google_sync_records
              SET status = 'applied', flo360_record_id = $2, flo360_record_code = $3,
                  error_message = NULL, updated_at = now()
            WHERE id = $1`,
          [rec.id, recId, recCode],
        );
        await client.query(
          `UPDATE google_sync_errors
              SET resolved_at = now(), resolved_by = $2, retry_count = retry_count + 1
            WHERE tenant_id = $1 AND record_id = $3 AND resolved_at IS NULL`,
          [ctx.tenantId, ctx.userId, rec.id],
        );
      } catch (err: any) {
        stillFailed++;
        await client.query(
          `UPDATE google_sync_records SET error_message = $2, updated_at = now() WHERE id = $1`,
          [rec.id, err?.message ?? 'Retry failed'],
        );
        await client.query(
          `UPDATE google_sync_errors SET retry_count = retry_count + 1 WHERE tenant_id = $1 AND record_id = $2`,
          [ctx.tenantId, rec.id],
        );
      }
    }

    await client.query(
      `UPDATE google_sync_jobs
          SET status = CASE WHEN $3 = 0 THEN 'completed' ELSE 'partial' END,
              updated_count = updated_count + $2,
              rejected_count = $3
        WHERE id = $1`,
      [job.id, succeeded, stillFailed],
    );

    await writeSyncLog(
      ctx.tenantId,
      {
        jobId: job.id,
        configurationId: job.configuration_id,
        correlationId,
        eventType: 'sync_job_retried',
        message: `Retried ${failedRecs.length} failed records on ${job.code}: ${succeeded} succeeded, ${stillFailed} still failed`,
        actorId: ctx.userId,
        actorName: ctx.userName,
      },
      client,
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_sync_jobs',
        entityId: job.id,
        action: 'retry',
        summary: `Retried failed records for job ${job.code}: ${succeeded} succeeded`,
        ip,
      },
      client,
    );
  });

  return { ok: true, retried: failedRecs.length, succeeded, still_failed: stillFailed };
}

export async function rollbackSyncJob(ctx: AuthContext, jobId: string, ip?: string) {
  const correlationId = crypto.randomUUID();
  const job = await one<any>(
    `SELECT * FROM google_sync_jobs WHERE tenant_id = $1 AND id = $2`,
    [ctx.tenantId, jobId],
  );
  if (!job) throw notFound('Sync job not found.');
  if (job.status === 'rolled_back') throw conflictErr('Job has already been rolled back.');

  assertEntityPermission(ctx, job.entity_type, 'write');

  const appliedUpdates = await query<any>(
    `SELECT * FROM google_sync_records
      WHERE tenant_id = $1 AND job_id = $2 AND status = 'applied' AND action = 'update' AND before_snapshot IS NOT NULL`,
    [ctx.tenantId, job.id],
  );

  let restored = 0;
  await withTransaction(async (client) => {
    for (const rec of appliedUpdates) {
      if (!rec.flo360_record_id || !rec.before_snapshot) continue;
      await updateEntityRecord(ctx.tenantId, rec.entity_type, rec.flo360_record_id, rec.before_snapshot, client);
      await client.query(
        `UPDATE google_sync_records SET status = 'rolled_back', updated_at = now() WHERE id = $1`,
        [rec.id],
      );
      restored++;
    }

    await client.query(
      `UPDATE google_sync_jobs SET status = 'rolled_back' WHERE id = $1`,
      [job.id],
    );

    await writeSyncLog(
      ctx.tenantId,
      {
        jobId: job.id,
        configurationId: job.configuration_id,
        correlationId,
        level: 'warn',
        eventType: 'sync_job_rolled_back',
        message: `Rolled back ${job.code}: restored ${restored} updated record(s) to prior snapshots`,
        actorId: ctx.userId,
        actorName: ctx.userName,
      },
      client,
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'google_sync_jobs',
        entityId: job.id,
        action: 'rollback',
        summary: `Rolled back Google Sheets sync job ${job.code} (${restored} records restored)`,
        ip,
      },
      client,
    );
  });

  return { ok: true, restored_count: restored };
}

/* --------------------- SCHEDULED SYNC WORKER -------------------------- */
export function computeNextRunAt(frequency: string, intervalMinutes = 60, fromDate = new Date()): string | null {
  if (frequency === 'manual') return null;
  const mins =
    frequency === 'hourly'
      ? 60
      : frequency === 'daily'
        ? 1440
        : frequency === 'weekly'
          ? 10080
          : Math.max(15, Number(intervalMinutes) || 60);
  return new Date(fromDate.getTime() + mins * 60_000).toISOString();
}

export async function runDueSyncSchedules(): Promise<{ processed: number; failed: number }> {
  const due = await query<any>(
    `SELECT s.*, c.entity_type, c.spreadsheet_id, c.spreadsheet_title, c.worksheet_title,
            c.approval_policy, c.conflict_policy, c.match_keys, c.connection_id,
            t.code AS tenant_code, t.name AS tenant_name, t.mode AS tenant_mode, t.state_code
       FROM google_sync_schedules s
       JOIN google_sync_configurations c ON c.id = s.configuration_id
       JOIN tenants t ON t.id = s.tenant_id
      WHERE s.status = 'active'
        AND c.status = 'active'
        AND s.frequency <> 'manual'
        AND s.next_run_at IS NOT NULL
        AND s.next_run_at <= now()
      LIMIT 10`,
  );

  let processed = 0;
  let failed = 0;

  for (const sched of due) {
    const nextRun = computeNextRunAt(sched.frequency, sched.interval_minutes);
    const systemCtx: AuthContext = {
      userId: sched.created_by ?? '00000000-0000-0000-0000-000000000000',
      userName: 'FLO360 Scheduler',
      email: 'scheduler@flo360.local',
      tenantId: sched.tenant_id,
      tenantCode: sched.tenant_code,
      tenantName: sched.tenant_name,
      tenantMode: sched.tenant_mode,
      tenantStateCode: sched.state_code,
      roleCode: 'tenant_admin',
      roleName: 'Scheduler',
      permissions: ['*'],
      isPlatformAdmin: false,
      entitlements: [],
    };

    try {
      if (sched.direction === 'export') {
        await executeExportToSheets(systemCtx, {
          configurationId: sched.configuration_id,
          spreadsheetId: sched.spreadsheet_id,
          spreadsheetTitle: sched.spreadsheet_title,
          worksheetTitle: sched.worksheet_title,
          entityType: sched.entity_type,
          triggerSource: 'scheduled',
          scheduleId: sched.id,
        });
      } else if (sched.direction === 'import') {
        await executeImportFromSheets(systemCtx, {
          configurationId: sched.configuration_id,
          spreadsheetId: sched.spreadsheet_id,
          spreadsheetTitle: sched.spreadsheet_title,
          worksheetTitle: sched.worksheet_title,
          entityType: sched.entity_type,
          matchKeys: sched.match_keys,
          approvalPolicy: sched.approval_policy,
          triggerSource: 'scheduled',
          scheduleId: sched.id,
        });
      } else {
        await executeTwoWaySync(systemCtx, {
          configurationId: sched.configuration_id,
          spreadsheetId: sched.spreadsheet_id,
          spreadsheetTitle: sched.spreadsheet_title,
          worksheetTitle: sched.worksheet_title,
          entityType: sched.entity_type,
          matchKeys: sched.match_keys,
          conflictPolicy: sched.conflict_policy,
          approvalPolicy: sched.approval_policy,
          triggerSource: 'scheduled',
          scheduleId: sched.id,
        });
      }

      await query(
        `UPDATE google_sync_schedules
            SET last_run_at = now(), last_run_status = 'completed',
                next_run_at = $2, consecutive_failures = 0, updated_at = now()
          WHERE id = $1`,
        [sched.id, nextRun],
      );
      processed++;
    } catch (err: any) {
      failed++;
      await query(
        `UPDATE google_sync_schedules
            SET last_run_at = now(), last_run_status = 'failed',
                next_run_at = $2, consecutive_failures = consecutive_failures + 1, updated_at = now()
          WHERE id = $1`,
        [sched.id, nextRun],
      ).catch(() => undefined);

      if (sched.notify_on_failure) {
        await notify(
          sched.tenant_id,
          null,
          `Scheduled Google Sheets Sync Failed (${sched.worksheet_title})`,
          err?.message ?? 'Scheduled synchronization failed. Please check Error Logs or reconnect Google.',
          '/integrations/google-sheets/errors',
          'danger',
        ).catch(() => undefined);
      }
    }
  }

  return { processed, failed };
}

let schedulerTimer: NodeJS.Timeout | null = null;

export function startGoogleSyncScheduler() {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    runDueSyncSchedules().catch((err) => {
      console.error('[google-sync-scheduler] tick error:', err?.message ?? err);
    });
  }, 60_000);
  schedulerTimer.unref?.();
}

export function stopGoogleSyncScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
