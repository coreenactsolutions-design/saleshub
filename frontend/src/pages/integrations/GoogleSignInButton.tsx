import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/ui/Primitives';

export function GoogleSignInButton({
  onClick,
  loading,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  loading?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="gsi-material-button inline-flex items-center justify-center gap-2.5 px-4 h-10 rounded-xl border text-[13.5px] font-medium transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
      style={{
        background: '#ffffff',
        borderColor: '#dadce0',
        color: '#1f1f1f',
        boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
      }}
    >
      <span className="gsi-material-button-icon shrink-0" style={{ width: 18, height: 18 }}>
        <svg
          version="1.1"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 48 48"
          style={{ display: 'block', width: 18, height: 18 }}
        >
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
          />
          <path
            fill="#FBBC05"
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
          />
          <path fill="none" d="M0 0h48v48H0z" />
        </svg>
      </span>
      <span className="gsi-material-button-contents">{loading ? 'Connecting…' : label}</span>
    </button>
  );
}

export function ConfirmMutationModal({
  open,
  title,
  description,
  details,
  confirmLabel = 'Confirm & Proceed',
  tone = 'primary',
  pending,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  details?: Array<{ label: string; value: React.ReactNode }>;
  confirmLabel?: string;
  tone?: 'primary' | 'danger';
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      width={500}
      footer={
        <>
          <button type="button" className="btn btn-sm" onClick={onCancel} disabled={pending}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={pending}
          >
            {pending ? 'Processing…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div
          className="flex items-start gap-3 p-3.5 rounded-xl"
          style={{
            background: tone === 'danger' ? 'var(--danger-soft)' : 'var(--warning-soft)',
            color: tone === 'danger' ? 'var(--danger)' : 'var(--warning)',
          }}
        >
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <div className="text-[13px] leading-relaxed">{description}</div>
        </div>
        {details && details.length > 0 ? (
          <div
            className="rounded-xl divide-y"
            style={{ border: '1px solid var(--line)', background: 'var(--surface-3)' }}
          >
            {details.map((d, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px]"
                style={{ borderColor: 'var(--line)' }}
              >
                <span className="muted">{d.label}</span>
                <span className="font-semibold text-right">{d.value}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

export function ChangeSyncEmailModal({
  open,
  currentEmail,
  otherConnectedAccounts,
  connecting,
  savingEmail,
  switchingId,
  onClose,
  onSwitchWithNewEmail,
  onSaveEmailOnly,
  onSelectExistingConnection,
}: {
  open: boolean;
  currentEmail?: string | null;
  otherConnectedAccounts: Array<{ id: string; google_email: string; google_name?: string | null }>;
  connecting: boolean;
  savingEmail?: boolean;
  switchingId?: string | null;
  onClose: () => void;
  onSwitchWithNewEmail: (opts: {
    loginHint?: string;
    reassignConfigurations: boolean;
    replacePrevious: boolean;
  }) => void;
  onSaveEmailOnly?: (email: string, reassignConfigurations: boolean) => void;
  onSelectExistingConnection: (connectionId: string, reassignConfigurations: boolean) => void;
}) {
  const [targetEmail, setTargetEmail] = React.useState('');
  const [reassignConfigs, setReassignConfigs] = React.useState(true);
  const [replacePrevious, setReplacePrevious] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setTargetEmail('');
      setReassignConfigs(true);
      setReplacePrevious(false);
    }
  }, [open]);

  return (
    <Modal
      open={open}
      title="Change Google Sheets Sync Email"
      onClose={onClose}
      width={560}
      footer={
        <button type="button" className="btn btn-sm" onClick={onClose} disabled={connecting || Boolean(switchingId)}>
          Cancel
        </button>
      }
    >
      <div className="space-y-4">
        {currentEmail ? (
          <div
            className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-[12.5px]"
            style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
          >
            <span className="muted">Current sync email</span>
            <span className="font-semibold font-mono truncate">{currentEmail}</span>
          </div>
        ) : null}

        <div className="space-y-3 rounded-xl p-4" style={{ border: '1px solid var(--line)', background: 'var(--surface-2)' }}>
          <div>
            <div className="text-[13.5px] font-semibold">Authorize a Different Google Email</div>
            <p className="text-[12px] muted mt-0.5">
              Optionally enter the Google email you want to sync with, then sign in with Google to verify access and switch sync ownership.
            </p>
          </div>

          <div>
            <label className="label">New Google Sync Email (optional hint)</label>
            <input
              type="email"
              className="input"
              value={targetEmail}
              onChange={(e) => setTargetEmail(e.target.value)}
              placeholder="e.g. ops.sheets@company.com (leave blank to pick from Google)"
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-start gap-2.5 text-[12.5px] cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={reassignConfigs}
                onChange={(e) => setReassignConfigs(e.target.checked)}
              />
              <span>
                <strong>Update existing sync configurations</strong> to use the new Google email automatically
              </span>
            </label>

            {currentEmail ? (
              <label className="flex items-start gap-2.5 text-[12.5px] cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={replacePrevious}
                  onChange={(e) => setReplacePrevious(e.target.checked)}
                />
                <span>
                  <strong>Disconnect previous account ({currentEmail})</strong> after switching (revokes its stored token)
                </span>
              </label>
            ) : null}
          </div>

          <div className="pt-1 flex flex-wrap items-center gap-2">
            <GoogleSignInButton
              loading={connecting}
              label="Continue with New Google Account"
              onClick={() =>
                onSwitchWithNewEmail({
                  loginHint: targetEmail.trim() || undefined,
                  reassignConfigurations: reassignConfigs,
                  replacePrevious,
                })
              }
            />
            {onSaveEmailOnly ? (
              <button
                type="button"
                className="btn btn-sm h-10"
                disabled={connecting || savingEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail.trim())}
                onClick={() => onSaveEmailOnly(targetEmail.trim(), reassignConfigs)}
              >
                {savingEmail ? 'Saving…' : 'Save Email Only'}
              </button>
            ) : null}
          </div>
        </div>

        {otherConnectedAccounts.length > 0 ? (
          <div className="space-y-2.5">
            <div className="text-[12px] font-semibold uppercase tracking-wider muted">
              Or Switch to Another Connected Google Email
            </div>
            <div className="rounded-xl divide-y" style={{ border: '1px solid var(--line)' }}>
              {otherConnectedAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium truncate">{acc.google_name ?? acc.google_email}</div>
                    <div className="text-[11.5px] muted font-mono truncate">{acc.google_email}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary shrink-0"
                    disabled={Boolean(switchingId) || connecting}
                    onClick={() => onSelectExistingConnection(acc.id, reassignConfigs)}
                  >
                    {switchingId === acc.id ? 'Switching…' : 'Use This Email'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

const GOOGLE_CLIENT_ID_PATTERN = /^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/;

export function OAuthClientSetupModal({
  open,
  initialClientId,
  syncEmail,
  saving,
  onClose,
  onSave,
}: {
  open: boolean;
  initialClientId?: string | null;
  syncEmail?: string | null;
  saving?: boolean;
  onClose: () => void;
  onSave: (clientId: string, authorizeAfterSave: boolean) => void;
}) {
  const [clientId, setClientId] = React.useState(initialClientId ?? '');
  const [copiedOrigin, setCopiedOrigin] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setClientId(initialClientId ?? '');
      setCopiedOrigin(false);
    }
  }, [open, initialClientId]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const trimmed = clientId.trim();
  const isValid = GOOGLE_CLIENT_ID_PATTERN.test(trimmed);

  const handleCopyOrigin = async () => {
    if (!origin) return;
    try {
      await navigator.clipboard.writeText(origin);
      setCopiedOrigin(true);
      setTimeout(() => setCopiedOrigin(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <Modal
      open={open}
      title="Configure Google OAuth 2.0 Web Client ID"
      onClose={onClose}
      width={600}
      footer={
        <>
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!isValid || saving}
            onClick={() => onSave(trimmed, false)}
          >
            {saving ? 'Saving…' : 'Save Client ID'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!isValid || saving}
            onClick={() => onSave(trimmed, true)}
          >
            {saving ? 'Saving…' : syncEmail ? `Save & Authorize ${syncEmail}` : 'Save & Authorize with Google'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div
          className="rounded-xl p-3.5 text-[12.5px] leading-relaxed"
          style={{ background: 'var(--info-soft)', color: 'var(--info)' }}
        >
          FLO360 uses direct <strong>Google Identity Services</strong> (no Firebase) and stores all integration settings inside your PostgreSQL database. Enter your public Google OAuth 2.0 <strong>Web Client ID</strong> below, or set <code className="font-mono">GOOGLE_CLIENT_ID</code> in your deployment environment variables.
        </div>

        <ol className="space-y-2 text-[12.5px] list-decimal pl-5 soft">
          <li>
            In Google Cloud Console, enable <strong>Google Sheets API</strong> and <strong>Google Drive API</strong>, then create an <strong>OAuth 2.0 Client ID</strong> of type <strong>Web application</strong>.
          </li>
          <li>
            Add this app origin to <strong>Authorized JavaScript origins</strong>:
            <div
              className="mt-1.5 flex items-center justify-between gap-2 rounded-lg px-3 py-2"
              style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
            >
              <code className="font-mono text-[11.5px] truncate" style={{ color: 'var(--ink)' }}>{origin}</code>
              <button
                type="button"
                className="btn btn-sm shrink-0"
                onClick={() => void handleCopyOrigin()}
              >
                {copiedOrigin ? 'Copied' : 'Copy Origin'}
              </button>
            </div>
          </li>
          <li>
            {syncEmail ? (
              <>
                If your OAuth consent screen is in Testing mode, add <strong className="font-mono">{syncEmail}</strong> under <strong>Test users</strong>.
              </>
            ) : (
              <>If your OAuth consent screen is in Testing mode, add your Google sync email under <strong>Test users</strong>.</>
            )}
          </li>
        </ol>

        <div>
          <label className="label">Google OAuth 2.0 Web Client ID (public)</label>
          <input
            type="text"
            className="input font-mono text-[12.5px]"
            placeholder="123456789012-abc123xyz.apps.googleusercontent.com"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            autoComplete="off"
          />
          {trimmed && !isValid ? (
            <div className="text-[11.5px] mt-1.5" style={{ color: 'var(--danger)' }}>
              Must be a public Google Web Client ID ending in <span className="font-mono">.apps.googleusercontent.com</span>. Never paste a Client Secret.
            </div>
          ) : (
            <div className="text-[11.5px] muted mt-1.5">
              Saved directly in FLO360&apos;s PostgreSQL database for this workspace. Client Secrets are not needed or accepted.
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

