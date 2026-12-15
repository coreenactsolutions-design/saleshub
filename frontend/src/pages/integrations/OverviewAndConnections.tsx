import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, CheckCircle2,
  Clock, ExternalLink, FileSpreadsheet, Link2, Mail, Plus, RefreshCw, ShieldAlert,
  ShieldCheck, Table2, Unlink,
} from 'lucide-react';
import { googleSheetsApi } from '@/lib/googleSheetsApi';
import { clearGoogleMemoryToken, getGoogleAuthUser, googleSignOut } from '@/lib/googleAuth';
import { fmtDateTime, relative } from '@/lib/format';
import { Avatar, Badge, EmptyState, KpiCard, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { ConfirmMutationModal, GoogleSignInButton } from './GoogleSignInButton';

const SOURCE_OF_TRUTH_MATRIX = [
  { data: 'Lead ownership & assignment', authority: 'FLO360', rationale: 'Protects lead allocation rules and rep SLAs' },
  { data: 'Opportunity pipeline stage', authority: 'FLO360', rationale: 'Prevents unauthorized pipeline stage overrides' },
  { data: 'Customer & contact master', authority: 'Configurable', rationale: 'Supports field-level mapping & approval' },
  { data: 'Employee sales targets', authority: 'Configurable', rationale: 'Quota planning sheets can sync with approval' },
  { data: 'Task & activity status', authority: 'FLO360', rationale: 'Preserves workflow completion & audit history' },
  { data: 'Spreadsheet planning notes', authority: 'Google Sheets', rationale: 'Allowed where explicitly mapped as Sheets-owned' },
  { data: 'Posted invoices & payments', authority: 'FLO360 (Export-Only)', rationale: 'Financial ledger is immutable from spreadsheets' },
];

export function GoogleOverviewSection({
  status,
  onConnectGoogle,
  onOpenChangeEmail,
  connecting,
}: {
  status: any;
  onConnectGoogle: () => void;
  onOpenChangeEmail?: () => void;
  connecting: boolean;
}) {
  void onOpenChangeEmail;
  const navigate = useNavigate();
  const m = status?.metrics ?? {};
  const recentJobs: any[] = status?.recent_jobs ?? [];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <KpiCard
          label="Google Accounts"
          value={m.connected_accounts ?? 0}
          sub={
            status?.connected
              ? status.active_connection?.google_email
              : status?.pending_authorization && status?.active_connection?.google_email
                ? `${status.active_connection.google_email} · Authorize`
                : 'Not connected'
          }
          tone={status?.connected ? 'success' : 'warning'}
          icon={<Link2 size={16} />}
          onClick={() => navigate('/integrations/google-sheets/connections')}
        />
        <KpiCard
          label="Spreadsheets"
          value={m.spreadsheets ?? 0}
          sub="Discovered & tracked"
          tone="info"
          icon={<FileSpreadsheet size={16} />}
          onClick={() => navigate('/integrations/google-sheets/spreadsheets')}
        />
        <KpiCard
          label="Active Schedules"
          value={m.active_schedules ?? 0}
          sub={`${m.active_configurations ?? 0} sync configs`}
          tone="brand"
          icon={<Clock size={16} />}
          onClick={() => navigate('/integrations/google-sheets/schedules')}
        />
        <KpiCard
          label="Pending Approvals"
          value={m.pending_approvals ?? 0}
          sub="Awaiting review"
          tone={m.pending_approvals > 0 ? 'warning' : 'success'}
          icon={<ShieldCheck size={16} />}
          onClick={() => navigate('/integrations/google-sheets/approvals')}
        />
        <KpiCard
          label="Open Conflicts"
          value={m.open_conflicts ?? 0}
          sub="Require explicit decision"
          tone={m.open_conflicts > 0 ? 'danger' : 'success'}
          icon={<ShieldAlert size={16} />}
          onClick={() => navigate('/integrations/google-sheets/conflicts')}
        />
        <KpiCard
          label="Open Errors"
          value={m.open_errors ?? 0}
          sub="Retryable diagnostics"
          tone={m.open_errors > 0 ? 'danger' : 'brand'}
          icon={<AlertTriangle size={16} />}
          onClick={() => navigate('/integrations/google-sheets/errors')}
        />
      </div>

      {/* Quick Operations */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card card-pad card-hover flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="grid place-items-center rounded-xl w-9 h-9" style={{ background: 'var(--info-soft)', color: 'var(--info)' }}>
                <ArrowDownToLine size={17} />
              </span>
              <div>
                <div className="font-semibold text-[14.5px]">Google Sheets → FLO360</div>
                <div className="text-[12px] muted">Validated, duplicate-checked import</div>
              </div>
            </div>
            <p className="text-[12.5px] soft mt-3">
              Preview worksheet rows, map columns to FLO360 fields, validate formats, stage for approval and commit safely.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm w-full"
            onClick={() => navigate('/integrations/google-sheets/import')}
          >
            Open Import Wizard
          </button>
        </div>

        <div className="card card-pad card-hover flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="grid place-items-center rounded-xl w-9 h-9" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
                <ArrowUpFromLine size={17} />
              </span>
              <div>
                <div className="font-semibold text-[14.5px]">FLO360 → Google Sheets</div>
                <div className="text-[12px] muted">Controlled export with stable IDs</div>
              </div>
            </div>
            <p className="text-[12.5px] soft mt-3">
              Export filtered CRM datasets or financial reports into existing or new worksheets while stripping restricted fields.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm w-full"
            onClick={() => navigate('/integrations/google-sheets/export')}
          >
            Open Export Studio
          </button>
        </div>

        <div className="card card-pad card-hover flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="grid place-items-center rounded-xl w-9 h-9" style={{ background: 'var(--surface-3)', color: 'var(--ink)' }}>
                <ArrowLeftRight size={17} />
              </span>
              <div>
                <div className="font-semibold text-[14.5px]">Two-Way Sync Engine</div>
                <div className="text-[12px] muted">3-way checkpoint diff & conflict guard</div>
              </div>
            </div>
            <p className="text-[12.5px] soft mt-3">
              Synchronize authorized edits bidirectionally with loop prevention, field-level authority rules and explicit conflict resolution.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm w-full"
            onClick={() => navigate('/integrations/google-sheets/two-way-sync')}
          >
            Run Two-Way Sync
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Field-Level Authority Reference */}
        <div className="card xl:col-span-6 overflow-hidden">
          <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <div className="font-semibold text-[14.5px]">Field-Level Source-of-Truth Policy</div>
              <div className="text-[12px] muted">Prevents spreadsheet edits from silently overriding critical CRM or financial records</div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => navigate('/integrations/google-sheets/field-mapping')}
            >
              Configure Mappings
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--surface-3)' }}>
                  <th className="py-2.5 px-4 font-semibold">Business Domain</th>
                  <th className="py-2.5 px-4 font-semibold">Default Authority</th>
                  <th className="py-2.5 px-4 font-semibold">Safeguard</th>
                </tr>
              </thead>
              <tbody>
                {SOURCE_OF_TRUTH_MATRIX.map((row) => (
                  <tr key={row.data} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="py-2.5 px-4 font-medium">{row.data}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`badge ${
                          row.authority.startsWith('FLO360')
                            ? 'badge-brand'
                            : row.authority === 'Google Sheets'
                              ? 'badge-success'
                              : 'badge-info'
                        }`}
                      >
                        {row.authority}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 muted">{row.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Sync Runs */}
        <div className="card xl:col-span-6 overflow-hidden flex flex-col">
          <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <div className="font-semibold text-[14.5px]">Recent Synchronization Jobs</div>
              <div className="text-[12px] muted">Audited execution history across import, export & two-way runs</div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => navigate('/integrations/google-sheets/history')}
            >
              Full History
            </button>
          </div>
          {recentJobs.length === 0 ? (
            <div className="p-6 flex-1 flex flex-col items-center justify-center text-center">
              <EmptyState
                title="No sync runs yet"
                body={
                  status?.connected
                    ? 'Start an import, export, or two-way sync to see audited job activity here.'
                    : status?.pending_authorization && status?.active_connection?.google_email
                      ? `${status.active_connection.google_email} is configured for this workspace. Authorize Google access to browse spreadsheets and start syncing.`
                      : 'Connect your Google account first to browse Drive spreadsheets and run your first sync.'
                }
                action={
                  !status?.connected ? (
                    <GoogleSignInButton
                      onClick={onConnectGoogle}
                      loading={connecting}
                      label={
                        status?.pending_authorization && status?.active_connection?.google_email
                          ? `Authorize ${status.active_connection.google_email}`
                          : 'Sign in with Google'
                      }
                    />
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => navigate('/integrations/google-sheets/export')}
                    >
                      Run First Export
                    </button>
                  )
                }
              />
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {recentJobs.slice(0, 6).map((j) => (
                <div
                  key={j.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-[12.5px]"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="mono font-semibold">{j.code}</span>
                      <Badge value={j.status} />
                      <span className="badge">{j.direction}</span>
                      <span className="muted">{j.entity_type}</span>
                    </div>
                    <div className="text-[12px] muted truncate mt-0.5">
                      {j.spreadsheet_title ?? 'Spreadsheet'} → {j.worksheet_title}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="mono text-[12px]">
                      +{j.created_count} / ~{j.updated_count} / ↑{j.exported_count}
                      {j.conflict_count > 0 ? <span style={{ color: 'var(--danger)' }}> · {j.conflict_count} conflicts</span> : null}
                    </div>
                    <div className="text-[11px] muted">{relative(j.created_at)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function GoogleConnectionsSection({
  status,
  hasMemoryToken,
  onConnectGoogle,
  onOpenChangeEmail,
  connecting,
}: {
  status: any;
  hasMemoryToken: boolean;
  onConnectGoogle: (opts?: { loginHint?: string; switchAccount?: boolean; reassignConfigurations?: boolean; replacePrevious?: boolean }) => void;
  onOpenChangeEmail: () => void;
  connecting: boolean;
}) {
  const qc = useQueryClient();
  const { push } = useToast();
  const [disconnectTarget, setDisconnectTarget] = useState<any | null>(null);
  const [primaryTarget, setPrimaryTarget] = useState<any | null>(null);

  const setPrimary = useMutation({
    mutationFn: (connId: string) => googleSheetsApi.setPrimaryConnection(connId, true),
    onSuccess: (res) => {
      const nextEmail = res.data?.google_email;
      const currentMemEmail = getGoogleAuthUser()?.email;
      if (nextEmail && currentMemEmail && nextEmail.toLowerCase() !== currentMemEmail.toLowerCase()) {
        clearGoogleMemoryToken();
      }
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push(`Active Google Sheets sync email changed to ${nextEmail}`);
      setPrimaryTarget(null);
    },
    onError: (e: any) => push(e.message ?? 'Could not switch primary sync email', 'error'),
  });

  const disconnect = useMutation({
    mutationFn: async (connId: string) => {
      const res = await googleSheetsApi.disconnect(connId);
      await googleSignOut();
      return res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Google account disconnected and associated schedules paused');
      setDisconnectTarget(null);
    },
    onError: (e: any) => push(e.message ?? 'Disconnect failed', 'error'),
  });

  const connections: any[] = status?.connections ?? [];

  return (
    <div className="space-y-5">
      <div className="card card-pad flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="font-semibold text-[15px]">Google Workspace OAuth 2.0 Connection</div>
          <p className="text-[12.5px] muted max-w-2xl">
            Authorize FLO360 with least-privilege Google Sheets &amp; Drive metadata permissions. You can switch the Google email used for synchronization at any time. OAuth tokens are encrypted at rest with AES-256-GCM on the server and never exposed to the frontend.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(status?.required_scopes ?? []).map((sc: string) => (
              <span key={sc} className="badge mono text-[11px]">
                {sc.replace('https://www.googleapis.com/auth/', '')}
              </span>
            ))}
          </div>
        </div>
        <div className="shrink-0 flex flex-col items-start md:items-end gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {status?.connected || status?.pending_authorization ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={onOpenChangeEmail}
                disabled={connecting}
              >
                <Mail size={14} /> Change Sync Email
              </button>
            ) : null}
            <GoogleSignInButton
              onClick={() =>
                onConnectGoogle({
                  loginHint: status?.pending_authorization ? status?.active_connection?.google_email : undefined,
                  switchAccount: Boolean(status?.connected),
                })
              }
              loading={connecting}
              label={
                status?.connected
                  ? 'Add / Connect Another Email'
                  : status?.pending_authorization && status?.active_connection?.google_email
                    ? `Authorize ${status.active_connection.google_email}`
                    : 'Sign in with Google'
              }
            />
          </div>
          {status?.connected && status?.offline_refresh_ready ? (
            <span className="text-[11.5px]" style={{ color: 'var(--success)' }}>
              Offline OAuth refresh token is stored securely — scheduled syncs refresh automatically without browser sign-in.
            </span>
          ) : status?.connected && !hasMemoryToken ? (
            <span className="text-[11.5px]" style={{ color: 'var(--warning)' }}>
              {status?.server_code_exchange_enabled
                ? 'Authorize again to store an offline refresh token for unattended scheduled syncs.'
                : 'Reconnect to refresh live browser session token for instant Drive browsing.'}
            </span>
          ) : status?.pending_authorization && status?.active_connection?.google_email ? (
            <span className="text-[11.5px]" style={{ color: 'var(--warning)' }}>
              {status.active_connection.google_email} is configured in PostgreSQL — complete Google sign-in to activate live sheet sync.
            </span>
          ) : null}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-2" style={{ borderBottom: '1px solid var(--line)' }}>
          <div>
            <div className="font-semibold text-[14.5px]">Authorized Workspace Connections</div>
            <div className="text-[12px] muted">Tenant-isolated Google account authorizations · Choose which email drives Google Sheets sync</div>
          </div>
          {status?.active_connection?.google_email ? (
            <span className="text-[12px] muted">
              Active sync email: <strong className="font-mono" style={{ color: 'var(--ink)' }}>{status.active_connection.google_email}</strong>
            </span>
          ) : null}
        </div>

        {connections.length === 0 ? (
          <EmptyState
            title="No Google account connected"
            body="Sign in with Google above to connect your Google Drive and Google Sheets to this FLO360 workspace."
          />
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
            {connections.map((c) => (
              <div key={c.id} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={c.google_name ?? c.google_email} src={c.avatar_url} size={40} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-[14px] truncate">{c.google_name ?? c.google_email}</span>
                      <Badge
                        value={
                          c.status === 'connected'
                            ? 'active'
                            : c.status === 'pending_auth' || c.status === 'expired'
                              ? 'warning'
                              : 'inactive'
                        }
                        label={c.status === 'pending_auth' ? 'awaiting authorization' : c.status}
                      />
                      {c.is_primary ? <span className="badge badge-brand">Primary Sync Email</span> : null}
                    </div>
                    <div className="text-[12.5px] muted truncate font-mono">{c.google_email}</div>
                    <div className="text-[11.5px] muted mt-1 flex flex-wrap gap-x-4 gap-y-1">
                      <span>Verified: {c.last_verified_at ? fmtDateTime(c.last_verified_at) : 'Pending OAuth consent'}</span>
                      <span>Last Sync: {c.last_synced_at ? fmtDateTime(c.last_synced_at) : 'Never'}</span>
                      <span>Token Expires: {c.token_expires_at ? fmtDateTime(c.token_expires_at) : '—'}</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {c.status === 'connected' && !c.is_primary ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => setPrimaryTarget(c)}
                      disabled={setPrimary.isPending}
                    >
                      <CheckCircle2 size={13} /> Use for Sync
                    </button>
                  ) : null}
                  {c.status === 'pending_auth' ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => onConnectGoogle({ loginHint: c.google_email, switchAccount: false })}
                      disabled={connecting}
                    >
                      <Link2 size={13} /> Authorize with Google
                    </button>
                  ) : c.status !== 'connected' || (c.is_primary && !hasMemoryToken && !(c.has_refresh_token && status?.offline_refresh_ready)) ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onConnectGoogle({ loginHint: c.google_email, switchAccount: true })}
                      disabled={connecting}
                    >
                      <RefreshCw size={13} /> Reconnect
                    </button>
                  ) : c.is_primary ? (
                    <span className="badge badge-success">
                      <CheckCircle2 size={12} /> {c.has_refresh_token && status?.offline_refresh_ready ? 'Auto-Refresh Ready' : 'Active Session'}
                    </span>
                  ) : null}
                  {c.status === 'connected' ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => setDisconnectTarget(c)}
                    >
                      <Unlink size={13} /> Disconnect
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmMutationModal
        open={Boolean(primaryTarget)}
        title="Switch Active Google Sync Email?"
        description={`Switching the primary sync email to ${primaryTarget?.google_email} will update all existing Google Sheets sync configurations in this workspace to authenticate with this Google account.`}
        details={[
          { label: 'New Sync Email', value: primaryTarget?.google_email },
          { label: 'Current Sync Email', value: status?.active_connection?.google_email ?? 'None' },
          { label: 'Effect on Sync Configs', value: 'Existing sync configurations will use the new email' },
        ]}
        confirmLabel="Confirm & Switch Sync Email"
        tone="primary"
        pending={setPrimary.isPending}
        onCancel={() => setPrimaryTarget(null)}
        onConfirm={() => primaryTarget && setPrimary.mutate(primaryTarget.id)}
      />

      <ConfirmMutationModal
        open={Boolean(disconnectTarget)}
        title="Disconnect Google Account?"
        description={`Disconnecting ${disconnectTarget?.google_email} will revoke FLO360's stored encrypted OAuth token and pause all active scheduled sync jobs linked to this account.`}
        details={[
          { label: 'Google Account', value: disconnectTarget?.google_email },
          { label: 'Effect on Schedules', value: 'All linked active schedules will be paused' },
        ]}
        confirmLabel="Disconnect Account"
        tone="danger"
        pending={disconnect.isPending}
        onCancel={() => setDisconnectTarget(null)}
        onConfirm={() => disconnectTarget && disconnect.mutate(disconnectTarget.id)}
      />
    </div>
  );
}

export function GoogleSpreadsheetsSection({
  onConnectGoogle,
  connecting,
}: {
  onConnectGoogle: () => void;
  connecting: boolean;
}) {
  const qc = useQueryClient();
  const { push } = useToast();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [previewTab, setPreviewTab] = useState<string>('');
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTabTitle, setNewTabTitle] = useState('FLO360_Data');
  const [addWsOpen, setAddWsOpen] = useState(false);
  const [addWsTitle, setAddWsTitle] = useState('');

  const { data: sheetsRes, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['google-sheets', 'spreadsheets', search],
    queryFn: () => googleSheetsApi.spreadsheets({ q: search || undefined, live: true }),
  });

  const { data: wsRes, isLoading: loadingWs } = useQuery({
    queryKey: ['google-sheets', 'worksheets', selectedId, previewTab],
    enabled: Boolean(selectedId),
    queryFn: () => googleSheetsApi.worksheets(selectedId, previewTab || undefined),
  });

  const createSheet = useMutation({
    mutationFn: () => googleSheetsApi.createSpreadsheet(newTitle, newTabTitle),
    onSuccess: (res) => {
      push(`Created Google Spreadsheet "${res.data.title}"`);
      setCreateSheetOpen(false);
      setNewTitle('');
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      setSelectedId(res.data.spreadsheet_id);
    },
    onError: (e: any) => push(e.message ?? 'Could not create spreadsheet', 'error'),
  });

  const createWs = useMutation({
    mutationFn: () => googleSheetsApi.createWorksheet(selectedId, addWsTitle),
    onSuccess: (res) => {
      push(`Added worksheet "${res.data.title}"`);
      setAddWsOpen(false);
      setAddWsTitle('');
      qc.invalidateQueries({ queryKey: ['google-sheets', 'worksheets', selectedId] });
    },
    onError: (e: any) => push(e.message ?? 'Could not add worksheet', 'error'),
  });

  const spreadsheets = sheetsRes?.data ?? [];
  const worksheets = wsRes?.data ?? [];
  const preview = wsRes?.preview;

  return (
    <div className="space-y-4">
      <div className="card card-pad flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-md">
          <input
            className="input"
            placeholder="Search Google Drive spreadsheets by title…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" className="btn btn-sm shrink-0" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshCw size={13} className={isFetching ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateSheetOpen(true)}>
          <Plus size={14} /> New Google Spreadsheet
        </button>
      </div>

      {sheetsRes?.live_error ? (
        <div
          className="card px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
          style={{ background: 'var(--warning-soft)', color: 'var(--warning)', borderColor: 'transparent' }}
        >
          <span>{sheetsRes.live_error}</span>
          <GoogleSignInButton onClick={onConnectGoogle} loading={connecting} label="Reconnect Google" />
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Spreadsheets list */}
        <div className="card lg:col-span-5 overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="font-semibold text-[13.5px]">Google Drive Spreadsheets ({spreadsheets.length})</div>
          </div>
          {isLoading ? (
            <Spinner label="Fetching Drive spreadsheets" />
          ) : spreadsheets.length === 0 ? (
            <EmptyState
              title="No spreadsheets found"
              body="Connect Google Drive or create a new spreadsheet to start syncing."
            />
          ) : (
            <div className="divide-y max-h-[540px] overflow-y-auto" style={{ borderColor: 'var(--line)' }}>
              {spreadsheets.map((s) => {
                const active = selectedId === s.spreadsheet_id;
                return (
                  <button
                    key={s.spreadsheet_id}
                    type="button"
                    onClick={() => { setSelectedId(s.spreadsheet_id); setPreviewTab(''); }}
                    className="w-full text-left px-4 py-3 flex items-start justify-between gap-3 transition-colors"
                    style={{
                      background: active ? 'var(--surface-3)' : 'transparent',
                      borderColor: 'var(--line)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[13.5px] truncate flex items-center gap-2">
                        <FileSpreadsheet size={14} style={{ color: 'var(--success)' }} className="shrink-0" />
                        <span className="truncate">{s.title}</span>
                      </div>
                      <div className="text-[11.5px] muted mt-0.5 truncate">
                        {s.owner_email ? `${s.owner_email} · ` : ''}
                        Updated {relative(s.drive_modified_at ?? s.updated_at)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {s.config_count > 0 ? <span className="badge badge-info">{s.config_count} sync</span> : null}
                      {s.url ? (
                        <a
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="btn btn-ghost btn-icon btn-sm"
                          title="Open in Google Sheets"
                        >
                          <ExternalLink size={13} />
                        </a>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Worksheets & Live Data Preview */}
        <div className="card lg:col-span-7 overflow-hidden">
          {!selectedId ? (
            <EmptyState
              title="Select a spreadsheet"
              body="Choose a Google Spreadsheet on the left to inspect its worksheets, preview columns and launch import/export/sync."
            />
          ) : loadingWs ? (
            <Spinner label="Loading worksheets" />
          ) : (
            <div className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3" style={{ borderBottom: '1px solid var(--line)' }}>
                <div>
                  <div className="font-semibold text-[15px]">{wsRes?.spreadsheet?.title ?? selectedId}</div>
                  <div className="text-[12px] muted mono">{selectedId}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" className="btn btn-sm" onClick={() => setAddWsOpen(true)}>
                    <Plus size={13} /> Add Worksheet
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => navigate(`/integrations/google-sheets/import?sheet=${encodeURIComponent(selectedId)}&tab=${encodeURIComponent(previewTab || worksheets[0]?.title || '')}`)}
                  >
                    Import / Sync
                  </button>
                </div>
              </div>

              <div>
                <div className="label">Worksheets ({worksheets.length}) — click a tab to preview rows</div>
                <div className="flex flex-wrap gap-2">
                  {worksheets.map((ws: any) => (
                    <button
                      key={ws.id ?? ws.title}
                      type="button"
                      onClick={() => setPreviewTab(ws.title)}
                      className={`btn btn-sm ${previewTab === ws.title ? 'btn-primary' : ''}`}
                    >
                      <Table2 size={13} /> {ws.title}
                      <span className="text-[11px] opacity-75">({ws.row_count}×{ws.column_count})</span>
                    </button>
                  ))}
                </div>
              </div>

              {preview ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[12px] muted">
                    <span>Previewing <strong>{previewTab}</strong> ({preview.totalRows} data rows detected)</span>
                    <span>{preview.headers.length} columns</span>
                  </div>
                  <div className="overflow-x-auto rounded-xl" style={{ border: '1px solid var(--line)' }}>
                    <table className="w-full text-left border-collapse text-[12px]">
                      <thead>
                        <tr style={{ background: 'var(--surface-3)', borderBottom: '1px solid var(--line)' }}>
                          <th className="py-2 px-3 font-semibold muted">#</th>
                          {preview.headers.map((h: string) => (
                            <th key={h} className="py-2 px-3 font-semibold whitespace-nowrap">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {preview.rows.slice(0, 10).map((r: any) => (
                          <tr key={r.rowNumber} style={{ borderBottom: '1px solid var(--line)' }}>
                            <td className="py-1.5 px-3 mono muted">{r.rowNumber}</td>
                            {preview.headers.map((h: string) => (
                              <td key={h} className="py-1.5 px-3 whitespace-nowrap max-w-[200px] truncate">
                                {r.values[h] || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="text-[12.5px] muted py-6 text-center">
                  Select a worksheet tab above to preview its live columns and rows.
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal
        open={createSheetOpen}
        title="Create New Google Spreadsheet"
        onClose={() => setCreateSheetOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setCreateSheetOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!newTitle.trim() || createSheet.isPending}
              onClick={() => createSheet.mutate()}
            >
              {createSheet.isPending ? 'Creating…' : 'Create in Google Drive'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Spreadsheet Title</label>
            <input
              className="input"
              placeholder="e.g., FLO360 Q4 Pipeline & Leads Sync"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Initial Worksheet Name</label>
            <input
              className="input"
              value={newTabTitle}
              onChange={(e) => setNewTabTitle(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={addWsOpen}
        title="Add New Worksheet Tab"
        onClose={() => setAddWsOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setAddWsOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!addWsTitle.trim() || createWs.isPending}
              onClick={() => createWs.mutate()}
            >
              {createWs.isPending ? 'Adding…' : 'Add Worksheet'}
            </button>
          </>
        }
      >
        <div>
          <label className="label">Worksheet Name</label>
          <input
            className="input"
            placeholder="e.g., Leads_Export_Dec"
            value={addWsTitle}
            onChange={(e) => setAddWsTitle(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
