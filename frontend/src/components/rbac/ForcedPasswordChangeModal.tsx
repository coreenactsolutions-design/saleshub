import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/components/ui/Primitives';

export function ForcedPasswordChangeModal() {
  const { me, refresh, updateAccessToken, logout } = useAuth();
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!me?.user?.must_change_password) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await api<{ data: { token?: string; access_token?: string; expires_in?: number } }>('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword, revokeOtherSessions: true },
      });
      const tok = res.data?.access_token ?? res.data?.token;
      if (tok) updateAccessToken(tok, res.data?.expires_in);
      toast.push('Password updated — your account is now fully active!');
      await refresh();
    } catch (err: any) {
      setError(err?.message ?? 'Failed to update password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] grid place-items-center bg-black/60 p-4">
      <form onSubmit={submit} className="card w-full max-w-[440px] p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}>
            <KeyRound size={20} />
          </div>
          <div>
            <div className="font-bold text-[16px]">Change Temporary Password</div>
            <div className="text-[12px] muted">Mandatory security step on first login</div>
          </div>
        </div>
        <div className="space-y-3">
          <div>
            <label className="field-label">Current / Temporary Password</label>
            <input type="password" className="input" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          </div>
          <div>
            <label className="field-label">New Password (min 8 characters)</label>
            <input type="password" className="input" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <div>
            <label className="field-label">Confirm New Password</label>
            <input type="password" className="input" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          </div>
        </div>
        {error && <div className="text-[12.5px]" style={{ color: 'var(--danger)' }}>{error}</div>}
        <div className="flex items-center justify-between pt-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>Sign Out</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
            {busy ? 'Updating…' : 'Set New Password'}
          </button>
        </div>
      </form>
    </div>
  );
}
