// Force isolated embedded PGlite database for end-to-end tests so external databases are never touched.
process.env.DATABASE_URL = '';
process.env.PGPASSWORD = '';
process.env.SUPABASE_DB_PASSWORD = '';
process.env.DEMO_MODE = 'true';

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { ensureDbReady, one, pool, query } from '../src/db';
import * as googleApi from '../src/integrations/googleApiClient';
import {
  coerceAndValidateRow,
  getEntitySpec,
  hashRecordFields,
  suggestFieldMappings,
} from '../src/integrations/googleEntityRegistry';

interface ApiResult<T = any> {
  status: number;
  body: T;
}

let server: http.Server;
let baseUrl = '';
let adminToken = '';
let secondTenantToken = '';
let tenantId = '';

const TEST_SHEET_ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';

async function req<T = any>(
  method: string,
  path: string,
  token?: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<ApiResult<T>> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(extraHeaders ?? {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

describe('FLO360 Google Sheets Integration (Two-Way, Approval-Controlled)', () => {
  beforeAll(async () => {
    await ensureDbReady();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    const loginStep1 = async (email: string) => {
      const s1 = await req('POST', '/auth/login', undefined, { email, password: 'Flo360@123' });
      expect(s1.status).toBe(200);
      expect(s1.body.data.mfa_required).toBe(true);
      const s2 = await req('POST', '/auth/login/mfa', undefined, {
        challengeToken: s1.body.data.challenge_token,
        code: s1.body.data.demo_mfa_code,
      });
      expect(s2.status).toBe(200);
      return s2.body.data as { token: string; tenant: { id: string } };
    };

    const loginAdmin = await loginStep1('owner@nimbusretail.in');
    adminToken = loginAdmin.token;
    tenantId = loginAdmin.tenant.id;

    const loginOther = await loginStep1('shalv@coreenact.com');
    secondTenantToken = loginOther.token;
  }, 30000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await pool.end();
  }, 15000);

  it('encrypts/decrypts OAuth tokens with AES-256-GCM and rejects unsafe spreadsheet IDs', () => {
    const sample = 'ya29.a0AfH6SMC_test_access_token_value';
    const enc = googleApi.encryptToken(sample);
    expect(enc.ciphertext).not.toContain(sample);
    expect(googleApi.decryptToken(enc.ciphertext, enc.iv, enc.tag)).toBe(sample);

    expect(googleApi.validateSpreadsheetId(TEST_SHEET_ID)).toBe(TEST_SHEET_ID);
    expect(() => googleApi.validateSpreadsheetId('../etc/passwd')).toThrow();
    expect(() => googleApi.validateSpreadsheetId('https://evil.example/sheet')).toThrow();
  });

  it('enforces entity rules, auto-mapping, validation, and export-only financial ledger guardrails', () => {
    const suggested = suggestFieldMappings('leads', [
      'Subject',
      'Company Name',
      'Contact Name',
      'Email',
      'Phone',
      'Estimated Value',
      'Notes',
    ]);
    expect(suggested.find((m) => m.flo360_field === 'company_name')?.sheet_column).toBe('Company Name');
    expect(suggested.find((m) => m.flo360_field === 'subject')?.sheet_column).toBe('Subject');
    expect(suggested.find((m) => m.flo360_field === 'email')?.sheet_column).toBe('Email');
    expect(suggested.find((m) => m.flo360_field === 'requirement')?.sheet_column).toBe('Notes');

    // Validation catches missing required fields & malformed email
    const bad = coerceAndValidateRow(
      'leads',
      {
        Subject: '',
        'Company Name': 'Test Co',
        'Contact Name': 'Ananya',
        Email: 'not-an-email',
        'Estimated Value': 'abc',
      },
      suggested,
      'create',
    );
    expect(bad.valid).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(2);

    // Invoices and payments are strictly export-only
    expect(getEntitySpec('invoices')?.exportOnly).toBe(true);
    expect(getEntitySpec('payments')?.exportOnly).toBe(true);
    expect(hashRecordFields({ a: 1, b: 'x' })).toBe(hashRecordFields({ b: 'x', a: 1 }));
  });

  it('connects a Google account, stores encrypted token, and never leaks token in status API', async () => {
    vi.spyOn(googleApi, 'verifyGoogleAccessToken').mockResolvedValueOnce({
      email: 'ops.sheets@coreenact.com',
      name: 'Coreenact Ops',
      sub: 'google-sub-12345',
      picture: 'https://lh3.googleusercontent.com/a/example',
    });

    const connectRes = await req(
      'POST',
      '/integrations/google/connect',
      adminToken,
      {
        scopes: [
          'https://www.googleapis.com/auth/spreadsheets',
          'https://www.googleapis.com/auth/drive.metadata.readonly',
        ],
      },
      { 'X-Google-Access-Token': 'ya29.mock_google_oauth_token_for_test' },
    );
    expect(connectRes.status).toBe(200);
    expect(connectRes.body.data.google_email).toBe('ops.sheets@coreenact.com');
    expect(JSON.stringify(connectRes.body)).not.toContain('ya29.mock_google_oauth_token_for_test');

    const statusRes = await req('GET', '/integrations/google/status', adminToken);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.connected).toBe(true);
    expect(JSON.stringify(statusRes.body)).not.toContain('ya29.mock_google_oauth_token_for_test');
  });

  it('runs import preview, stages pending approval batch, executes on approval, enforces idempotency, and rolls back cleanly', async () => {
    const readSpy = vi.spyOn(googleApi, 'readWorksheetRows').mockResolvedValue({
      headers: ['Subject', 'Company Name', 'Contact Name', 'Email', 'Phone', 'Source', 'Estimated Value', 'Notes'],
      rows: [
        {
          rowNumber: 2,
          values: {
            Subject: 'Warehouse Automation ERP',
            'Company Name': 'Kaveri Precision Robotics',
            'Contact Name': 'Rohan Deshmukh',
            Email: 'rohan@kaverirobotics.in',
            Phone: '+91 9820112233',
            Source: 'website',
            'Estimated Value': '450000',
            Notes: 'Imported from Q2 campaign sheet',
          },
        },
        {
          rowNumber: 3,
          values: {
            Subject: '',
            'Company Name': '',
            'Contact Name': 'Invalid Lead',
            Email: 'bad-email',
            Phone: '',
            Source: 'website',
            'Estimated Value': 'not-a-number',
            Notes: '',
          },
        },
      ],
    });

    const preview = await req('POST', '/integrations/google/import/preview', adminToken, {
      spreadsheet_id: TEST_SHEET_ID,
      spreadsheet_title: 'Q2 Lead Pipeline',
      worksheet_title: 'Leads_Q2',
      entity_type: 'leads',
      approval_policy: 'always_require',
    });
    expect(preview.status).toBe(200);
    expect(preview.body.data.counts.create).toBe(1);
    expect(preview.body.data.counts.reject).toBe(1);
    expect(preview.body.data.approval_required).toBe(true);

    // Reject importing export-only invoices
    const invoiceImport = await req('POST', '/integrations/google/import/preview', adminToken, {
      spreadsheet_id: TEST_SHEET_ID,
      worksheet_title: 'Invoices',
      entity_type: 'invoices',
    });
    expect(invoiceImport.status).toBe(403);

    // Execute with always_require -> should stage approval without creating the lead yet
    const idemKey = `test-import-${Date.now()}`;
    const exec1 = await req('POST', '/integrations/google/import/execute', adminToken, {
      spreadsheet_id: TEST_SHEET_ID,
      spreadsheet_title: 'Q2 Lead Pipeline',
      worksheet_title: 'Leads_Q2',
      entity_type: 'leads',
      approval_policy: 'always_require',
      idempotency_key: idemKey,
    });
    expect(exec1.status).toBe(200);
    expect(exec1.body.data.job.status).toBe('pending_approval');
    expect(exec1.body.data.approval?.id).toBeTruthy();

    // Idempotent replay returns same job without duplicating
    const execReplay = await req('POST', '/integrations/google/import/execute', adminToken, {
      spreadsheet_id: TEST_SHEET_ID,
      spreadsheet_title: 'Q2 Lead Pipeline',
      worksheet_title: 'Leads_Q2',
      entity_type: 'leads',
      approval_policy: 'always_require',
      idempotency_key: idemKey,
    });
    expect(execReplay.status).toBe(200);
    expect(execReplay.body.data.job.id).toBe(exec1.body.data.job.id);
    expect(execReplay.body.data.idempotent_replay).toBe(true);

    // Lead does not exist before approval
    const beforeApprove = await one<{ id: string }>(
      `SELECT id FROM leads WHERE tenant_id = $1 AND email = 'rohan@kaverirobotics.in'`,
      [tenantId],
    );
    expect(beforeApprove).toBeNull();

    // Approve staged batch -> lead is created
    const approveRes = await req(
      'POST',
      `/integrations/google/approvals/${exec1.body.data.approval.id}/approve`,
      adminToken,
      { notes: 'Verified Q2 campaign sheet' },
    );
    expect(approveRes.status).toBe(200);

    const afterApprove = await one<{ id: string; company_name: string }>(
      `SELECT id, company_name FROM leads WHERE tenant_id = $1 AND email = 'rohan@kaverirobotics.in'`,
      [tenantId],
    );
    expect(afterApprove?.company_name).toBe('Kaveri Precision Robotics');

    // Rollback the job cleanly
    const rollbackRes = await req(
      'POST',
      `/integrations/google/sync/jobs/${exec1.body.data.job.id}/rollback`,
      adminToken,
    );
    expect(rollbackRes.status).toBe(200);
    expect(rollbackRes.body.data.ok).toBe(true);

    const jobAfterRollback = await req('GET', `/integrations/google/sync/jobs/${exec1.body.data.job.id}`, adminToken);
    expect(jobAfterRollback.status).toBe(200);
    expect(jobAfterRollback.body.data.job.status).toBe('rolled_back');

    readSpy.mockRestore();
  });

  it('strips restricted fields by default on export preview and preserves stable flo360_id', async () => {
    const expPreview = await req('POST', '/integrations/google/export/preview', adminToken, {
      spreadsheet_id: TEST_SHEET_ID,
      worksheet_title: 'Products_Export',
      entity_type: 'products',
      columns: ['sku', 'name', 'unit_price', 'cost_price'],
      include_restricted_fields: false,
    });
    expect(expPreview.status).toBe(200);
    expect(expPreview.body.data.restricted_fields_stripped).toContain('cost_price');
    expect(expPreview.body.data.headers).toContain('flo360_id');
    expect(expPreview.body.data.selected_fields).not.toContain('cost_price');
  });

  it('detects two-way conflicts without silent overwrite and applies explicit conflict resolution', async () => {
    // Pick an existing lead in tenant 1
    const lead = await one<any>(
      `SELECT id, code, subject, company_name, contact_name, email, phone, requirement FROM leads WHERE tenant_id = $1 ORDER BY created_at ASC LIMIT 1`,
      [tenantId],
    );
    expect(lead).toBeTruthy();

    // Seed last-synced checkpoint with an older requirement baseline so BOTH FLO360 and Sheet diverged
    const baselineSnapshot = {
      subject: lead.subject,
      company_name: lead.company_name,
      contact_name: lead.contact_name,
      email: lead.email,
      phone: lead.phone ?? '+91 9000000000',
      requirement: 'Baseline synced requirement',
    };
    const baselineHash = hashRecordFields(baselineSnapshot);

    // Ensure FLO360 has a distinct current requirement value
    await query(`UPDATE leads SET requirement = 'Updated in FLO360 by AE', updated_at = now() WHERE id = $1`, [lead.id]);

    await query(
      `INSERT INTO google_external_record_mappings (
         tenant_id, entity_type, flo360_record_id, flo360_record_code,
         spreadsheet_id, worksheet_title, external_row_key, sheet_row_number,
         last_flo360_hash, last_sheet_hash, last_synced_snapshot, last_synced_at
       ) VALUES ($1,'leads',$2,$3,$4,'TwoWay_Leads',$5,2,$6,$6,$7::jsonb, now() - interval '1 hour')
       ON CONFLICT (tenant_id, entity_type, flo360_record_id, spreadsheet_id, worksheet_title)
       DO UPDATE SET last_flo360_hash = EXCLUDED.last_flo360_hash,
                     last_sheet_hash = EXCLUDED.last_sheet_hash,
                     last_synced_snapshot = EXCLUDED.last_synced_snapshot`,
      [tenantId, lead.id, lead.code, TEST_SHEET_ID, lead.id, baselineHash, JSON.stringify(baselineSnapshot)],
    );

    const readSpy = vi.spyOn(googleApi, 'readWorksheetRows').mockResolvedValue({
      headers: ['flo360_id', 'Subject', 'Company Name', 'Contact Name', 'Email', 'Phone', 'Requirement'],
      rows: [
        {
          rowNumber: 2,
          values: {
            flo360_id: lead.id,
            Subject: lead.subject ?? 'Lead Subject',
            'Company Name': lead.company_name ?? '',
            'Contact Name': lead.contact_name ?? '',
            Email: lead.email ?? '',
            Phone: lead.phone ?? '+91 9000000000',
            Requirement: 'Edited independently in Google Sheets',
          },
        },
      ],
    });
    const writeSpy = vi.spyOn(googleApi, 'writeWorksheetRows').mockResolvedValue({ updatedRows: 1, updatedRange: 'TwoWay_Leads!A1:G2' });
    const rowUpdateSpy = vi.spyOn(googleApi, 'updateSheetRowValues').mockResolvedValue(undefined);

    const syncRes = await req('POST', '/integrations/google/sync/execute', adminToken, {
      spreadsheet_id: TEST_SHEET_ID,
      spreadsheet_title: 'Two-Way Leads Sheet',
      worksheet_title: 'TwoWay_Leads',
      entity_type: 'leads',
      conflict_policy: 'manual',
      approval_policy: 'auto_low_risk',
    });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.job.conflict_count).toBeGreaterThanOrEqual(1);

    // Verify FLO360 requirement was NOT silently overwritten
    const leadAfterSync = await one<{ requirement: string }>(`SELECT requirement FROM leads WHERE id = $1`, [lead.id]);
    expect(leadAfterSync?.requirement).toBe('Updated in FLO360 by AE');

    // Fetch open conflicts
    const conflictsRes = await req('GET', '/integrations/google/sync/conflicts?status=open', adminToken);
    expect(conflictsRes.status).toBe(200);
    const reqConflict = conflictsRes.body.data.find(
      (c: any) => c.flo360_record_id === lead.id && c.field_name === 'requirement',
    );
    expect(reqConflict).toBeTruthy();
    expect(reqConflict.previous_synced_value).toBe('Baseline synced requirement');
    expect(reqConflict.flo360_value).toBe('Updated in FLO360 by AE');
    expect(reqConflict.sheet_value).toBe('Edited independently in Google Sheets');

    // Tenant 2 cannot see or resolve Tenant 1's conflict
    const crossTenantConflicts = await req('GET', '/integrations/google/sync/conflicts?status=open', secondTenantToken);
    expect(crossTenantConflicts.status).toBe(200);
    expect(crossTenantConflicts.body.data.find((c: any) => c.id === reqConflict.id)).toBeUndefined();

    const crossTenantResolve = await req(
      'POST',
      `/integrations/google/sync/conflicts/${reqConflict.id}/resolve`,
      secondTenantToken,
      { resolution: 'use_sheets' },
    );
    expect(crossTenantResolve.status).toBe(404);

    // Tenant 1 resolves conflict choosing Sheets value
    const resolveRes = await req(
      'POST',
      `/integrations/google/sync/conflicts/${reqConflict.id}/resolve`,
      adminToken,
      { resolution: 'use_sheets', notes: 'Sheet planning note is newer' },
    );
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe('resolved');

    const leadAfterResolve = await one<{ requirement: string }>(`SELECT requirement FROM leads WHERE id = $1`, [lead.id]);
    expect(leadAfterResolve?.requirement).toBe('Edited independently in Google Sheets');

    readSpy.mockRestore();
    writeSpy.mockRestore();
    rowUpdateSpy.mockRestore();
  });

  it('persists tenant integration settings while enforcing hard safeguards', async () => {
    const patchRes = await req('PATCH', '/integrations/google/settings', adminToken, {
      default_approval_policy: 'always_require',
      default_conflict_policy: 'manual',
      max_rows_per_batch: 750,
      default_timezone: 'Asia/Kolkata',
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.default_approval_policy).toBe('always_require');
    expect(patchRes.body.data.allow_auto_deletions).toBe(false);
  });

  it('allows changing the Google Sheets sync email, switching primary accounts, and reassigning sync configurations safely', async () => {
    // Create a sync config linked to the first connected Google email
    const cfgRes = await req('POST', '/integrations/google/configurations', adminToken, {
      name: 'Leads Master Sync',
      spreadsheet_id: TEST_SHEET_ID,
      spreadsheet_title: 'Leads Master',
      worksheet_title: 'Leads',
      entity_type: 'leads',
      direction: 'two_way',
    });
    expect(cfgRes.status).toBe(201);
    const firstConnId = cfgRes.body.data.connection_id;
    expect(firstConnId).toBeTruthy();

    // Connect a second Google email with reassign_configurations = true
    vi.spyOn(googleApi, 'verifyGoogleAccessToken').mockResolvedValueOnce({
      email: 'finance.sync@coreenact.com',
      name: 'Coreenact Finance Sync',
      sub: 'google-sub-99999',
    });
    const connect2 = await req(
      'POST',
      '/integrations/google/connect',
      adminToken,
      { reassign_configurations: true, replace_previous: false },
      { 'X-Google-Access-Token': 'ya29.second_google_account_token_xyz' },
    );
    expect(connect2.status).toBe(200);
    expect(connect2.body.data.google_email).toBe('finance.sync@coreenact.com');
    expect(connect2.body.data.is_primary).toBe(true);
    expect(connect2.body.data.reassigned_configurations).toBeGreaterThanOrEqual(1);

    const cfgAfterSwitch = await one<{ connection_id: string }>(
      `SELECT connection_id FROM google_sync_configurations WHERE id = $1`,
      [cfgRes.body.data.id],
    );
    expect(cfgAfterSwitch?.connection_id).toBe(connect2.body.data.id);

    // Cross-tenant attempt to switch Tenant 1's connection is rejected with 404
    const crossTenantSwitch = await req(
      'POST',
      `/integrations/google/connections/${firstConnId}/set-primary`,
      secondTenantToken,
      { reassign_configurations: true },
    );
    expect(crossTenantSwitch.status).toBe(404);

    // Tenant 1 can switch primary sync email back to the first connected account
    const switchBack = await req(
      'POST',
      `/integrations/google/connections/${firstConnId}/set-primary`,
      adminToken,
      { reassign_configurations: true },
    );
    expect(switchBack.status).toBe(200);
    expect(switchBack.body.data.google_email).toBe('ops.sheets@coreenact.com');
    expect(switchBack.body.data.is_primary).toBe(true);

    // Connect a third email with replace_previous = true -> previous accounts disconnected & tokens wiped
    vi.spyOn(googleApi, 'verifyGoogleAccessToken').mockResolvedValueOnce({
      email: 'admin.sheets@coreenact.com',
      name: 'Coreenact Admin Sheets',
      sub: 'google-sub-77777',
    });
    const replaceRes = await req(
      'POST',
      '/integrations/google/connect',
      adminToken,
      { reassign_configurations: true, replace_previous: true },
      { 'X-Google-Access-Token': 'ya29.third_google_account_token_abc' },
    );
    expect(replaceRes.status).toBe(200);
    expect(replaceRes.body.data.google_email).toBe('admin.sheets@coreenact.com');

    const oldConnRow = await one<{ status: string; encrypted_access_token: string | null }>(
      `SELECT status, encrypted_access_token FROM google_connections WHERE id = $1`,
      [firstConnId],
    );
    expect(oldConnRow?.status).toBe('disconnected');
    expect(oldConnRow?.encrypted_access_token).toBeNull();
  });

  it('pre-configures Coreenact Solutions Google Sheets connectivity with shalv.kumar@byteeit.com and upgrades on OAuth consent', async () => {
    const corStatus = await req('GET', '/integrations/google/status', secondTenantToken);
    expect(corStatus.status).toBe(200);
    expect(corStatus.body.data.pending_authorization).toBe(true);
    expect(corStatus.body.data.configured_email).toBe('shalv.kumar@byteeit.com');
    expect(corStatus.body.data.active_connection.google_email).toBe('shalv.kumar@byteeit.com');
    expect(corStatus.body.data.active_connection.status).toBe('pending_auth');
    expect(corStatus.body.data.active_connection.is_primary).toBe(true);
    expect(corStatus.body.data.settings.failure_notification_emails).toContain('shalv.kumar@byteeit.com');

    const preId = corStatus.body.data.active_connection.id;

    // Completing Google OAuth for shalv.kumar@byteeit.com upgrades the same row to connected
    vi.spyOn(googleApi, 'verifyGoogleAccessToken').mockResolvedValueOnce({
      email: 'shalv.kumar@byteeit.com',
      name: 'Shalv Kumar',
      sub: 'google-sub-shalv-byteeit',
    });
    const connectCor = await req(
      'POST',
      '/integrations/google/connect',
      secondTenantToken,
      {},
      { 'X-Google-Access-Token': 'ya29.shalv_kumar_byteeit_oauth_token' },
    );
    expect(connectCor.status).toBe(200);
    expect(connectCor.body.data.id).toBe(preId);
    expect(connectCor.body.data.google_email).toBe('shalv.kumar@byteeit.com');
    expect(connectCor.body.data.status).toBe('connected');
    expect(connectCor.body.data.is_primary).toBe(true);

    // Admins can also pre-configure an additional sync email in PostgreSQL
    const cfgEmail = await req('POST', '/integrations/google/connections/configure', secondTenantToken, {
      google_email: 'sheets.backup@byteeit.com',
      google_name: 'ByteeIT Backup Sheets',
      set_primary: false,
    });
    expect(cfgEmail.status).toBe(200);
    expect(cfgEmail.body.data.google_email).toBe('sheets.backup@byteeit.com');
    expect(cfgEmail.body.data.status).toBe('pending_auth');

    // Rejects invalid OAuth Client IDs or secrets
    const badClientId = await req('PATCH', '/integrations/google/settings', secondTenantToken, {
      oauth_client_id: 'GOCSPX-not-a-public-client-id',
    });
    expect(badClientId.status).toBe(400);

    // Persists valid public Web Client ID in PostgreSQL and exposes it in status
    const sampleClientId = '409560434934-coreenactwebclient.apps.googleusercontent.com';
    const goodClientId = await req('PATCH', '/integrations/google/settings', secondTenantToken, {
      oauth_client_id: sampleClientId,
    });
    expect(goodClientId.status).toBe(200);
    expect(goodClientId.body.data.oauth_client_id).toBe(sampleClientId);

    const statusAfterClientId = await req('GET', '/integrations/google/status', secondTenantToken);
    expect(statusAfterClientId.status).toBe(200);
    expect(statusAfterClientId.body.data.oauth_client_id).toBe(sampleClientId);
    expect(statusAfterClientId.body.data.oauth_client_id_source).toBe('database');
  });
});

