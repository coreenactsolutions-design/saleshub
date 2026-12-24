import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth, type MfaChallengePayload } from '@/lib/auth';
import { ApiBanner } from '@/components/layout/ApiBanner';
import { Modal, Spinner } from '@/components/ui/Primitives';
import { BrandLogo } from '@/components/ui/BrandLogo';

export default function Login() {
  const { login, completeMfaLogin, me, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const rawFrom = (location.state as { from?: string } | null)?.from;
  const redirectTo =
    rawFrom &&
    rawFrom.startsWith('/') &&
    !rawFrom.startsWith('//') &&
    !['/login', '/signup', '/register', '/welcome'].some((p) => rawFrom === p || rawFrom.startsWith(`${p}?`))
      ? rawFrom
      : '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengePayload | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaTenantId, setMfaTenantId] = useState('');
  const [mfaResending, setMfaResending] = useState(false);
  const [mfaInfo, setMfaInfo] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>('request');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotErr, setForgotErr] = useState<string | null>(null);
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);
  const activateToken = new URLSearchParams(location.search).get('activate')?.trim() || '';
  const [actPass, setActPass] = useState('');
  const [actConfirm, setActConfirm] = useState('');
  const [actBusy, setActBusy] = useState(false);
  const [actErr, setActErr] = useState<string | null>(null);
  const [actDone, setActDone] = useState(false);

  if (loading) {
    return (
      <div
        className="min-h-screen w-full flex items-center justify-center p-10"
        style={{ background: 'var(--surface-2)', color: 'var(--ink)' }}
      >
        <Spinner label="Checking session…" />
      </div>
    );
  }

  if (me) return <Navigate to={redirectTo} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMfaInfo(null);
    setBusy(true);
    try {
      const result = await login(email.trim(), password);
      if (result.mfaRequired) {
        setMfaChallenge(result);
        setMfaTenantId(result.tenant?.id ?? '');
        setMfaCode('');
        return;
      }
      navigate(redirectTo, { replace: true });
    } catch (err: any) {
      setError(err.message ?? 'Could not sign in');
    } finally {
      setBusy(false);
    }
  };

  const submitMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge) return;
    setError(null);
    setBusy(true);
    try {
      await completeMfaLogin(mfaChallenge.challenge_token, mfaCode.trim(), mfaTenantId || undefined);
      navigate(redirectTo, { replace: true });
    } catch (err: any) {
      setError(err.message ?? 'Invalid authentication code');
    } finally {
      setBusy(false);
    }
  };

  const resendMfaEmail = async () => {
    if (!mfaChallenge) return;
    setError(null);
    setMfaInfo(null);
    setMfaResending(true);
    try {
      const res = await api<{
        data: { challenge_token?: string; delivery_email_masked?: string; demo_mfa_code?: string };
      }>('/auth/login/mfa/resend', {
        method: 'POST',
        body: { challengeToken: mfaChallenge.challenge_token },
      });
      setMfaChallenge((prev) =>
        prev
          ? {
              ...prev,
              challenge_token: res.data?.challenge_token ?? prev.challenge_token,
              delivery_email_masked: res.data?.delivery_email_masked ?? prev.delivery_email_masked,
              demo_mfa_code: res.data?.demo_mfa_code,
            }
          : prev,
      );
      setMfaInfo(
        res.data?.demo_mfa_code
          ? `New demo verification code issued: ${res.data.demo_mfa_code}`
          : `A new verification code was sent to ${res.data?.delivery_email_masked || mfaChallenge.user.email}.`,
      );
    } catch (err: any) {
      setError(err.message ?? 'Could not resend verification code');
    } finally {
      setMfaResending(false);
    }
  };

  const openForgot = () => {
    setForgotEmail(email.trim());
    setResetCode('');
    setNewPass('');
    setConfirmPass('');
    setForgotErr(null);
    setForgotMsg(null);
    setForgotStep('request');
    setForgotOpen(true);
  };

  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotErr(null);
    setForgotMsg(null);
    setForgotBusy(true);
    try {
      const res = await api<{ data: { message: string; demo_reset_code?: string } }>('/auth/forgot-password', {
        method: 'POST',
        body: { email: forgotEmail.trim() },
      });
      if (res.data?.demo_reset_code) {
        setResetCode(res.data.demo_reset_code);
        setForgotMsg(`Demo mode code generated: ${res.data.demo_reset_code}. Enter your new password below.`);
      } else {
        setForgotMsg(res.data?.message ?? 'If that email exists, a 6-digit reset code has been sent.');
      }
      setForgotStep('reset');
    } catch (err: any) {
      setForgotErr(err.message ?? 'Could not request reset code');
    } finally {
      setForgotBusy(false);
    }
  };

  const submitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotErr(null);
    if (newPass.length < 8) {
      setForgotErr('Password must be at least 8 characters');
      return;
    }
    if (newPass !== confirmPass) {
      setForgotErr('Passwords do not match');
      return;
    }
    setForgotBusy(true);
    try {
      await api('/auth/reset-password', {
        method: 'POST',
        body: {
          email: forgotEmail.trim(),
          code: resetCode.trim(),
          newPassword: newPass,
        },
      });
      setEmail(forgotEmail.trim());
      setPassword('');
      setForgotOpen(false);
      setError(null);
    } catch (err: any) {
      setForgotErr(err.message ?? 'Could not reset password');
    } finally {
      setForgotBusy(false);
    }
  };

  const submitActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setActErr(null);
    if (actPass.length < 8) {
      setActErr('Password must be at least 8 characters');
      return;
    }
    if (actPass !== actConfirm) {
      setActErr('Passwords do not match');
      return;
    }
    setActBusy(true);
    try {
      const res = await api<{ data: { email?: string; message?: string } }>('/auth/activate', {
        method: 'POST',
        body: { token: activateToken, newPassword: actPass },
      });
      if (res.data?.email) setEmail(res.data.email);
      setActDone(true);
      setActPass('');
      setActConfirm('');
    } catch (err: any) {
      setActErr(err.message ?? 'Activation link is invalid or expired.');
    } finally {
      setActBusy(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col items-center justify-center px-4 py-10 relative overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--brand) 7%, transparent) 0%, transparent 52%), var(--surface-2)',
        color: 'var(--ink)',
        fontFamily: 'var(--font)',
      }}
    >
      <main className="w-full max-w-[420px] relative z-10">
        <div
          className="rounded-2xl p-7 sm:p-9"
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            boxShadow: 'var(--shadow)',
          }}
        >
          <div className="flex flex-col items-center text-center">
            <div className="mb-5">
              <BrandLogo height={34} />
            </div>
            <h1
              className="text-2xl font-bold tracking-tight"
              style={{
                fontFamily: 'var(--display)',
                color: 'var(--ink)',
                textWrap: 'balance',
              }}
            >
              Sign in to Flo360
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              Enter your work credentials to access your workspace.
            </p>
          </div>

          <div className="mt-5">
            <ApiBanner />
          </div>

          {activateToken && !actDone ? (
            <form onSubmit={submitActivate} className="mt-6 space-y-4">
              <div
                className="rounded-xl px-3.5 py-3 text-xs flex items-start gap-2.5"
                style={{ background: 'var(--brand-soft)', color: 'var(--ink)' }}
              >
                <ShieldCheck size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--brand)' }} />
                <div>
                  <div className="font-semibold">Activate your account</div>
                  <div className="mt-0.5" style={{ color: 'var(--ink-soft)' }}>
                    Set a new password to activate your account and sign in.
                  </div>
                </div>
              </div>
              <div>
                <label className="label" htmlFor="act-pass">New password</label>
                <input
                  id="act-pass"
                  type="password"
                  className="input !h-11 text-sm"
                  minLength={8}
                  required
                  value={actPass}
                  onChange={(e) => setActPass(e.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
              </div>
              <div>
                <label className="label" htmlFor="act-confirm">Confirm new password</label>
                <input
                  id="act-confirm"
                  type="password"
                  className="input !h-11 text-sm"
                  minLength={8}
                  required
                  value={actConfirm}
                  onChange={(e) => setActConfirm(e.target.value)}
                  placeholder="Re-enter your new password"
                  autoComplete="new-password"
                />
              </div>
              {actErr ? (
                <div
                  role="alert"
                  className="rounded-xl px-3.5 py-2.5 text-xs font-medium"
                  style={{
                    background: 'var(--danger-soft)',
                    color: 'var(--danger)',
                    border: '1px solid color-mix(in srgb, var(--danger) 24%, transparent)',
                  }}
                >
                  {actErr}
                </div>
              ) : null}
              <button type="submit" disabled={actBusy} className="btn btn-primary w-full !h-11 text-sm">
                <span>{actBusy ? 'Activating…' : 'Activate account & set password'}</span>
                <ArrowRight size={15} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm w-full"
                onClick={() => navigate('/login', { replace: true })}
              >
                <ArrowLeft size={13} /> Back to sign in
              </button>
            </form>
          ) : mfaChallenge ? (
            <form onSubmit={submitMfa} className="mt-6 space-y-4">
              <div
                className="rounded-xl px-3.5 py-3 text-xs flex items-start gap-2.5"
                style={{ background: 'var(--brand-soft)', color: 'var(--ink)' }}
              >
                <ShieldCheck size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--brand)' }} />
                <div className="min-w-0">
                  <div className="font-semibold">Email OTP verification required</div>
                  <div className="mt-0.5 truncate" style={{ color: 'var(--ink-soft)' }}>
                    {mfaChallenge.user.email} · Email One-Time Password (OTP)
                  </div>
                  <div className="mt-1" style={{ color: 'var(--ink-soft)' }}>
                    A 6-digit OTP has been sent to{' '}
                    <span className="font-semibold">{mfaChallenge.delivery_email_masked || mfaChallenge.user.email}</span>.
                    Enter it below to access your workspace.
                  </div>
                </div>
              </div>

              {mfaChallenge.demo_mfa_code ? (
                <div
                  className="rounded-xl px-3.5 py-2.5 text-xs"
                  style={{ background: 'var(--surface-3)', border: '1px solid var(--line)', color: 'var(--ink)' }}
                >
                  Email server not configured in preview mode — your login OTP is{' '}
                  <code className="mono font-bold text-sm">{mfaChallenge.demo_mfa_code}</code>
                </div>
              ) : null}

              {mfaInfo ? (
                <div
                  className="rounded-xl px-3.5 py-2.5 text-xs font-medium"
                  style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}
                >
                  {mfaInfo}
                </div>
              ) : null}

              {mfaChallenge.tenants.length > 1 ? (
                <div>
                  <label className="label" htmlFor="mfa-tenant">Workspace</label>
                  <select
                    id="mfa-tenant"
                    className="select !h-11 text-sm"
                    value={mfaTenantId}
                    onChange={(e) => setMfaTenantId(e.target.value)}
                  >
                    {mfaChallenge.tenants.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--ink-soft)' }} htmlFor="mfa-code">
                  Enter 6-digit Email OTP
                </label>
                <input
                  id="mfa-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  autoFocus
                  className="input mono !h-11 text-center tracking-widest text-sm"
                  placeholder="000000"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  required
                />
              </div>

              {error ? (
                <div
                  role="alert"
                  className="rounded-xl px-3.5 py-2.5 text-xs font-medium"
                  style={{
                    background: 'var(--danger-soft)',
                    color: 'var(--danger)',
                    border: '1px solid color-mix(in srgb, var(--danger) 24%, transparent)',
                  }}
                >
                  {error}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={busy || mfaCode.trim().length < 6}
                className="btn btn-primary w-full !h-11 text-sm whitespace-nowrap"
              >
                <span>{busy ? 'Verifying OTP…' : 'Verify OTP & sign in'}</span>
                <ArrowRight size={15} />
              </button>

              <button
                type="button"
                className="btn btn-sm w-full"
                disabled={mfaResending || busy}
                onClick={() => void resendMfaEmail()}
              >
                {mfaResending ? 'Sending OTP…' : 'Resend email OTP'}
              </button>

              <button
                type="button"
                className="btn btn-ghost btn-sm w-full"
                onClick={() => { setMfaChallenge(null); setMfaCode(''); setMfaInfo(null); setError(null); }}
              >
                <ArrowLeft size={13} /> Use a different email or password
              </button>
            </form>
          ) : (
            <form onSubmit={submit} className="mt-6 space-y-4">
              {actDone ? (
                <div
                  className="rounded-xl px-3.5 py-2.5 text-xs font-medium"
                  style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
                >
                  Account activated! Sign in below with your new password.
                </div>
              ) : null}
              <div>
                <label
                  className="block text-xs font-semibold mb-1.5"
                  style={{ color: 'var(--ink-soft)' }}
                  htmlFor="email"
                >
                  Work email
                </label>
                <div className="relative">
                  <Mail
                    size={15}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--ink-muted)' }}
                  />
                  <input
                    id="email"
                    type="email"
                    className="input !h-11 !pl-10 !pr-3.5 text-sm"
                    placeholder="name@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="username"
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--ink-soft)' }}
                    htmlFor="password"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={openForgot}
                    className="text-xs font-semibold hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
                    style={{ color: 'var(--brand)' }}
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock
                    size={15}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--ink-muted)' }}
                  />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    className="input !h-11 !pl-10 !pr-10 text-sm"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-colors cursor-pointer"
                    style={{ color: 'var(--ink-muted)' }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="rounded-xl px-3.5 py-2.5 text-xs font-medium"
                  style={{
                    background: 'var(--danger-soft)',
                    color: 'var(--danger)',
                    border: '1px solid color-mix(in srgb, var(--danger) 24%, transparent)',
                  }}
                >
                  {error}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className="btn btn-primary w-full !h-11 text-sm whitespace-nowrap"
              >
                <span>{busy ? 'Signing in…' : 'Sign in'}</span>
                <ArrowRight size={15} />
              </button>
            </form>
          )}

          <div
            className="mt-6 pt-5 flex items-center justify-between gap-2 text-xs"
            style={{ borderTop: '1px solid var(--line)' }}
          >
            <span style={{ color: 'var(--ink-muted)' }}>Need a workspace?</span>
            <div className="flex items-center gap-3">
              <Link
                to="/signup"
                className="font-semibold hover:underline whitespace-nowrap shrink-0"
                style={{ color: 'var(--brand)' }}
              >
                Start free trial
              </Link>
              <span aria-hidden="true" style={{ color: 'var(--line-strong)' }}>·</span>
              <Link
                to="/register"
                className="hover:underline whitespace-nowrap shrink-0"
                style={{ color: 'var(--ink-soft)' }}
              >
                Request demo
              </Link>
            </div>
          </div>
        </div>

        <footer className="mt-5 text-center text-xs" style={{ color: 'var(--ink-muted)' }}>
          © {new Date().getFullYear()} Coreenact Solutions
        </footer>
      </main>

      <Modal
        open={forgotOpen}
        title={forgotStep === 'request' ? 'Reset your password' : 'Enter verification code'}
        onClose={() => !forgotBusy && setForgotOpen(false)}
        width={440}
      >
        {forgotStep === 'request' ? (
          <form onSubmit={requestReset} className="space-y-4">
            <p className="text-[13px] muted">
              Enter your registered work email and we will issue a 6-digit password reset code.
            </p>
            <div>
              <label className="label" htmlFor="forgot-email">Work email</label>
              <input
                id="forgot-email"
                type="email"
                className="input"
                required
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                placeholder="name@company.com"
              />
            </div>
            {forgotErr ? (
              <div className="rounded-xl px-3 py-2 text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                {forgotErr}
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-sm" onClick={() => setForgotOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={forgotBusy || !forgotEmail.trim()}>
                {forgotBusy ? 'Sending…' : 'Send reset code'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={submitReset} className="space-y-3.5">
            {forgotMsg ? (
              <div className="rounded-xl px-3 py-2 text-[12.5px]" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}>
                {forgotMsg}
              </div>
            ) : null}
            <div>
              <label className="label" htmlFor="reset-code">6-digit code</label>
              <input
                id="reset-code"
                className="input mono"
                required
                maxLength={6}
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="123456"
              />
            </div>
            <div>
              <label className="label" htmlFor="reset-pass">New password</label>
              <input
                id="reset-pass"
                type="password"
                className="input"
                required
                minLength={8}
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                placeholder="At least 8 characters"
              />
            </div>
            <div>
              <label className="label" htmlFor="reset-pass-confirm">Confirm new password</label>
              <input
                id="reset-pass-confirm"
                type="password"
                className="input"
                required
                minLength={8}
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
              />
            </div>
            {forgotErr ? (
              <div className="rounded-xl px-3 py-2 text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                {forgotErr}
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-2 pt-1">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForgotStep('request')}>
                Back
              </button>
              <div className="flex gap-2">
                <button type="button" className="btn btn-sm" onClick={() => setForgotOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={forgotBusy}>
                  {forgotBusy ? 'Resetting…' : 'Update password'}
                </button>
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
