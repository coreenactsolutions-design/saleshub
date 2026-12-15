import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertOctagon, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine,
  Clock, FileSpreadsheet, GitCompare, History, LayoutGrid, Link2, Mail, Settings,
  ShieldCheck, SlidersHorizontal,
} from 'lucide-react';
import { googleSheetsApi } from '@/lib/googleSheetsApi';
import {
  clearGoogleMemoryToken,
  getGoogleAccessToken,
  getGoogleAuthUser,
  googleSignIn,
  initGoogleAuth,
  requestGoogleOfflineAuthCode,
  SCOPES,
} from '@/lib/googleAuth';
import { Badge, Spinner, useToast } from '@/components/ui/Primitives';
import { ChangeSyncEmailModal, GoogleSignInButton, OAuthClientSetupModal } from './GoogleSignInButton';
import {
  GoogleConnectionsSection,
  GoogleOverviewSection,
  GoogleSpreadsheetsSection,
} from './OverviewAndConnections';
import {
  GoogleExportSection,
  GoogleImportSection,
  GoogleTwoWaySyncSection,
} from './ImportExportSyncPanel';
import {
  GoogleFieldMappingSection,
  GoogleSchedulesSection,
} from './FieldMappingAndSchedules';
import {
  GoogleApprovalsSection,
  GoogleConflictsSection,
  GoogleErrorsSection,
  GoogleHistorySection,
  GoogleSettingsSection,
} from './ApprovalsConflictsHistory';

export type GoogleSheetsSection =
  | 'overview'
  | 'connections'
  | 'spreadsheets'
  | 'import'
  | 'export'
  | 'two_way'
  | 'field_mapping'
  | 'schedules'
  | 'approvals'
  | 'conflicts'
  | 'history'
  | 'errors'
  | 'settings';

export interface ConnectGoogleOptions {
  loginHint?: string;
  switchAccount?: boolean;
  reassignConfigurations?: boolean;
  replacePrevious?: boolean;
  clientIdOverride?: string;
}

const SUB_TABS: Array<{
  key: GoogleSheetsSection;
  label: string;
  to: string;
  icon: React.ReactNode;
  badgeKey?: 'pending_approvals' | 'open_conflicts' | 'open_errors';
}> = [
  { key: 'overview', label: 'Overview', to: '/integrations/google-sheets', icon: <LayoutGrid size={14} /> },
  { key: 'connections', label: 'Google Accounts', to: '/integrations/google-sheets/connections', icon: <Link2 size={14} /> },
  { key: 'spreadsheets', label: 'Spreadsheets', to: '/integrations/google-sheets/spreadsheets', icon: <FileSpreadsheet size={14} /> },
  { key: 'import', label: 'Import Data', to: '/integrations/google-sheets/import', icon: <ArrowDownToLine size={14} /> },
  { key: 'export', label: 'Export Data', to: '/integrations/google-sheets/export', icon: <ArrowUpFromLine size={14} /> },
  { key: 'two_way', label: 'Two-Way Sync', to: '/integrations/google-sheets/two-way-sync', icon: <ArrowLeftRight size={14} /> },
  { key: 'field_mapping', label: 'Field Mapping', to: '/integrations/google-sheets/field-mapping', icon: <SlidersHorizontal size={14} /> },
  { key: 'schedules', label: 'Sync Schedules', to: '/integrations/google-sheets/schedules', icon: <Clock size={14} /> },
  { key: 'approvals', label: 'Approval Queue', to: '/integrations/google-sheets/approvals', icon: <ShieldCheck size={14} />, badgeKey: 'pending_approvals' },
  { key: 'conflicts', label: 'Conflicts', to: '/integrations/google-sheets/conflicts', icon: <GitCompare size={14} />, badgeKey: 'open_conflicts' },
  { key: 'history', label: 'Sync History', to: '/integrations/google-sheets/history', icon: <History size={14} /> },
  { key: 'errors', label: 'Error Logs', to: '/integrations/google-sheets/errors', icon: <AlertOctagon size={14} />, badgeKey: 'open_errors' },
  { key: 'settings', label: 'Settings', to: '/integrations/google-sheets/settings', icon: <Settings size={14} /> },
];

export default function GoogleSheetsHub({ section }: { section: GoogleSheetsSection }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { push } = useToast();
  const [connecting, setConnecting] = useState(false);
  const [changeEmailOpen, setChangeEmailOpen] = useState(false);
  const [oauthSetupOpen, setOauthSetupOpen] = useState(false);
  const [pendingConnectOpts, setPendingConnectOpts] = useState<ConnectGoogleOptions | undefined>(undefined);
  const [hasMemoryToken, setHasMemoryToken] = useState(() => Boolean(getGoogleAccessToken()));

  useEffect(() => {
    const unsub = initGoogleAuth(
      (_user, token) => setHasMemoryToken(Boolean(token)),
      () => setHasMemoryToken(false),
    );
    return () => unsub();
  }, []);

  const { data: statusRes, isLoading } = useQuery({
    queryKey: ['google-sheets', 'status'],
    queryFn: () => googleSheetsApi.status(),
  });
  const status = statusRes?.data;
  const metrics = status?.metrics ?? {};
  const activeEmail: string | null = status?.active_connection?.google_email ?? status?.configured_email ?? null;
  const pendingAuth = Boolean(status?.pending_authorization && !status?.connected);
  const effectiveOAuthClientId =
    status?.oauth_client_id?.trim() ||
    (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ||
    '';
  const otherConnectedAccounts = (status?.connections ?? []).filter(
    (c: any) => c.status === 'connected' && !c.is_primary,
  );

  const handleConnectGoogle = async (options?: ConnectGoogleOptions) => {
    const resolvedClientId = options?.clientIdOverride?.trim() || effectiveOAuthClientId;
    if (!resolvedClientId) {
      setPendingConnectOpts(options);
      setChangeEmailOpen(false);
      setOauthSetupOpen(true);
      return;
    }

    setConnecting(true);
    try {
      let res: { data: any };
      let connectedEmail = '';

      if (status?.server_code_exchange_enabled) {
        const { code } = await requestGoogleOfflineAuthCode({
          clientId: resolvedClientId,
          loginHint: options?.loginHint,
          switchAccount: options?.switchAccount,
        });
        res = await googleSheetsApi.exchangeCode({
          code,
          redirect_uri: 'postmessage',
          reassign_configurations: options?.reassignConfigurations ?? true,
          replace_previous: options?.replacePrevious ?? false,
        });
        connectedEmail = res.data?.google_email ?? options?.loginHint ?? '';
      } else {
        const auth = await googleSignIn({
          clientId: resolvedClientId,
          loginHint: options?.loginHint,
          switchAccount: options?.switchAccount,
        });
        setHasMemoryToken(Boolean(auth.accessToken));
        res = await googleSheetsApi.connect({
          accessToken: auth.accessToken,
          google_email: auth.user.email ?? undefined,
          google_name: auth.user.displayName ?? undefined,
          avatar_url: auth.user.photoURL ?? undefined,
          scopes: SCOPES,
          reassign_configurations: options?.reassignConfigurations ?? true,
          replace_previous: options?.replacePrevious ?? false,
        });
        connectedEmail = res.data?.google_email ?? auth.user.email ?? '';
      }

      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      setChangeEmailOpen(false);
      const reassigned = Number(res.data?.reassigned_configurations ?? 0);
      push(
        reassigned > 0
          ? `Google Sheets sync email set to ${connectedEmail} (${reassigned} sync configuration${reassigned === 1 ? '' : 's'} updated)`
          : status?.server_code_exchange_enabled
            ? `Connected Google Sheets with offline auto-refresh: ${connectedEmail}`
            : `Connected Google Sheets sync email: ${connectedEmail}`,
      );
    } catch (e: any) {
      push(e?.message ?? 'Could not connect Google account', 'error');
    } finally {
      setConnecting(false);
    }
  };

  const switchExistingMut = useMutation({
    mutationFn: ({ id, reassign }: { id: string; reassign: boolean }) =>
      googleSheetsApi.setPrimaryConnection(id, reassign),
    onSuccess: (res) => {
      const nextEmail = res.data?.google_email;
      const currentMemEmail = getGoogleAuthUser()?.email;
      if (nextEmail && currentMemEmail && nextEmail.toLowerCase() !== currentMemEmail.toLowerCase()) {
        clearGoogleMemoryToken();
        setHasMemoryToken(false);
      }
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      setChangeEmailOpen(false);
      push(`Active Google Sheets sync email changed to ${nextEmail}`);
    },
    onError: (e: any) => push(e?.message ?? 'Could not switch Google sync email', 'error'),
  });

  const configureEmailMut = useMutation({
    mutationFn: ({ email, reassign }: { email: string; reassign: boolean }) =>
      googleSheetsApi.configureSyncEmail({
        google_email: email,
        set_primary: true,
        reassign_configurations: reassign,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      setChangeEmailOpen(false);
      push(`Google Sheets sync email saved as ${res.data?.google_email}. Authorize with Google when ready to sync.`);
    },
    onError: (e: any) => push(e?.message ?? 'Could not save Google sync email', 'error'),
  });

  const saveOAuthClientMut = useMutation({
    mutationFn: ({ clientId }: { clientId: string; authorizeAfterSave: boolean }) =>
      googleSheetsApi.updateSettings({ oauth_client_id: clientId }),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      setOauthSetupOpen(false);
      push('Google OAuth Web Client ID saved in PostgreSQL');
      if (vars.authorizeAfterSave) {
        const nextOpts = pendingConnectOpts ?? { loginHint: activeEmail ?? undefined };
        setPendingConnectOpts(undefined);
        void handleConnectGoogle({ ...nextOpts, clientIdOverride: vars.clientId });
      } else {
        setPendingConnectOpts(undefined);
      }
    },
    onError: (e: any) => push(e?.message ?? 'Could not save Google OAuth Client ID', 'error'),
  });

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className="grid place-items-center rounded-xl shrink-0"
            style={{ width: 44, height: 44, background: 'var(--success-soft)', color: 'var(--success)' }}
          >
            <FileSpreadsheet size={22} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[20px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                Google Sheets Integration
              </h1>
              <Badge value="active" label="Integration Hub" />
              {status?.connected ? (
                <>
                  <Badge value="completed" label={`Sync Email · ${activeEmail ?? ''}`} />
                  {status?.offline_refresh_ready ? (
                    <Badge value="active" label="Offline Auto-Refresh Active" />
                  ) : null}
                </>
              ) : pendingAuth && activeEmail ? (
                <Badge value="pending" label={`Configured · ${activeEmail}`} />
              ) : (
                <Badge value="pending" label="Not Connected" />
              )}
            </div>
            <p className="text-[12.5px] muted mt-1">
              Two-way synchronization between FLO360 and Google Sheets with approval controls, field-level authority, conflict detection, and audit history.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!status?.connected ? (
            <>
              <GoogleSignInButton
                onClick={() => void handleConnectGoogle({ loginHint: activeEmail ?? undefined })}
                loading={connecting}
                label={pendingAuth && activeEmail ? `Authorize ${activeEmail}` : 'Sign in with Google'}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setChangeEmailOpen(true)}
                disabled={connecting}
              >
                <Mail size={14} /> {activeEmail ? 'Change Sync Email' : 'Set Sync Email'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setChangeEmailOpen(true)}
                disabled={connecting}
              >
                <Mail size={14} /> Change Sync Email
              </button>
              {!hasMemoryToken && !status?.offline_refresh_ready ? (
                <GoogleSignInButton
                  onClick={() => void handleConnectGoogle({ loginHint: activeEmail ?? undefined })}
                  loading={connecting}
                  label="Reconnect Session"
                />
              ) : null}
            </>
          )}
        </div>
      </div>

      {!isLoading && !effectiveOAuthClientId ? (
        <div
          className="card px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
          style={{ background: 'var(--warning-soft)', borderColor: 'transparent' }}
        >
          <div className="min-w-0" style={{ color: 'var(--warning)' }}>
            <strong>One-time Google OAuth setup needed:</strong> Add your Google Cloud Web Client ID (<code className="font-mono">*.apps.googleusercontent.com</code>) to enable sign-in for{' '}
            <strong className="font-mono">{activeEmail ?? 'your Google account'}</strong>.
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary shrink-0"
            onClick={() => setOauthSetupOpen(true)}
          >
            <Settings size={13} /> Configure OAuth Client ID
          </button>
        </div>
      ) : null}

      {/* Horizontal Sub-Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {SUB_TABS.map((t) => {
          const active = section === t.key;
          const badgeVal = t.badgeKey ? Number(metrics[t.badgeKey] ?? 0) : 0;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => navigate(t.to)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12.5px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                active ? 'btn-primary' : ''
              }`}
              style={
                active
                  ? undefined
                  : {
                      background: 'var(--surface-2)',
                      color: 'var(--ink-soft)',
                      border: '1px solid var(--line)',
                    }
              }
            >
              {t.icon}
              <span>{t.label}</span>
              {badgeVal > 0 ? (
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-bold"
                  style={{
                    background: active ? 'rgba(255,255,255,0.22)' : 'var(--danger-soft)',
                    color: active ? '#fff' : 'var(--danger)',
                  }}
                >
                  {badgeVal}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Active Section View */}
      {isLoading && (section === 'overview' || section === 'connections') ? (
        <div className="card p-10"><Spinner label="Loading Google Sheets integration" /></div>
      ) : (
        <>
          {section === 'overview' ? (
            <GoogleOverviewSection
              status={status}
              onConnectGoogle={() => void handleConnectGoogle({ loginHint: activeEmail ?? undefined })}
              onOpenChangeEmail={() => setChangeEmailOpen(true)}
              connecting={connecting}
            />
          ) : null}
          {section === 'connections' ? (
            <GoogleConnectionsSection
              status={status}
              hasMemoryToken={hasMemoryToken}
              onConnectGoogle={(opts) => void handleConnectGoogle(opts)}
              onOpenChangeEmail={() => setChangeEmailOpen(true)}
              connecting={connecting}
            />
          ) : null}
          {section === 'spreadsheets' ? (
            <GoogleSpreadsheetsSection
              onConnectGoogle={() => void handleConnectGoogle({ loginHint: activeEmail ?? undefined })}
              connecting={connecting}
            />
          ) : null}
          {section === 'import' ? <GoogleImportSection /> : null}
          {section === 'export' ? <GoogleExportSection /> : null}
          {section === 'two_way' ? <GoogleTwoWaySyncSection /> : null}
          {section === 'field_mapping' ? <GoogleFieldMappingSection /> : null}
          {section === 'schedules' ? <GoogleSchedulesSection /> : null}
          {section === 'approvals' ? <GoogleApprovalsSection /> : null}
          {section === 'conflicts' ? <GoogleConflictsSection /> : null}
          {section === 'history' ? <GoogleHistorySection /> : null}
          {section === 'errors' ? <GoogleErrorsSection /> : null}
          {section === 'settings' ? (
            <GoogleSettingsSection
              status={status}
              onOpenChangeEmail={() => setChangeEmailOpen(true)}
            />
          ) : null}
        </>
      )}

      <ChangeSyncEmailModal
        open={changeEmailOpen}
        currentEmail={activeEmail}
        otherConnectedAccounts={otherConnectedAccounts}
        connecting={connecting}
        savingEmail={configureEmailMut.isPending}
        switchingId={switchExistingMut.isPending ? switchExistingMut.variables?.id ?? null : null}
        onClose={() => setChangeEmailOpen(false)}
        onSwitchWithNewEmail={(opts) =>
          void handleConnectGoogle({
            loginHint: opts.loginHint,
            switchAccount: true,
            reassignConfigurations: opts.reassignConfigurations,
            replacePrevious: opts.replacePrevious,
          })
        }
        onSaveEmailOnly={(email, reassign) => configureEmailMut.mutate({ email, reassign })}
        onSelectExistingConnection={(id, reassign) => switchExistingMut.mutate({ id, reassign })}
      />

      <OAuthClientSetupModal
        open={oauthSetupOpen}
        initialClientId={effectiveOAuthClientId}
        syncEmail={pendingConnectOpts?.loginHint ?? activeEmail}
        saving={saveOAuthClientMut.isPending}
        onClose={() => {
          setOauthSetupOpen(false);
          setPendingConnectOpts(undefined);
        }}
        onSave={(clientId, authorizeAfterSave) =>
          saveOAuthClientMut.mutate({ clientId, authorizeAfterSave })
        }
      />
    </div>
  );
}
