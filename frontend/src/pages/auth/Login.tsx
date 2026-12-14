import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Lock, Mail,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ApiBanner } from '@/components/layout/ApiBanner';
import { Modal } from '@/components/ui/Primitives';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { ServiceHubHeroCanvas } from '@/components/marketing/ServiceHubHeroCanvas';

export default function Login() {
  const { login, me } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const rawFrom = (location.state as { from?: string } | null)?.from;
  const redirectTo =
    rawFrom &&
    rawFrom.startsWith('/') &&
    !rawFrom.startsWith('//') &&
    !['/login', '/signup', '/register'].some((p) => rawFrom === p || rawFrom.startsWith(`${p}?`))
      ? rawFrom
      : '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>('request');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotErr, setForgotErr] = useState<string | null>(null);
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);

  if (me) return <Navigate to={redirectTo} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate(redirectTo, { replace: true });
    } catch (err: any) {
      setError(err.message ?? 'Could not sign in');
    } finally {
      setBusy(false);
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

  return (
    <div
      className="min-h-screen bg-[#FFFFFF] text-[#090E1A] grid grid-cols-1 lg:grid-cols-12"
      style={{ fontFamily: '"Plus Jakarta Sans", var(--font)' }}
    >
      {/* Left Architectural Brand Column */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden flex-col justify-between bg-[#090E1A] text-white p-10 xl:p-12">
        <div className="absolute inset-0 opacity-75">
          <ServiceHubHeroCanvas playing activeChapter={0} />
        </div>
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'linear-gradient(160deg, rgba(9,14,26,0.88) 0%, rgba(9,14,26,0.74) 55%, rgba(9,14,26,0.92) 100%)' }}
        />

        <div className="relative z-10">
          <Link to="/welcome" className="inline-flex flex-col items-start gap-2">
            <BrandLogo height={34} inverted />
            <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#38BDF8]">
              Coreenact Solutions · Commercial OS
            </span>
          </Link>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h2
            className="text-3xl xl:text-4xl font-bold tracking-tight leading-[1.12] text-white"
            style={{ fontFamily: '"Bricolage Grotesque", var(--display)', textWrap: 'balance' }}
          >
            Unified pipeline governance, GST billing &amp; delivery SLA control.
          </h2>
          <p className="text-sm leading-relaxed text-[#CBD5E1]">
            Sign in to your tenant-isolated workspace to manage bulk Excel lead sheets, weighted deal boards, CGST/SGST/IGST tax invoices, and post-sale customer portals.
          </p>
          <ul className="space-y-3 text-sm text-[#E2E8F0]">
            {[
              '500-row Excel lead ingestion & automated territory allocation',
              'Multi-tier quotation discount approvals & GST tax engine',
              'Milestone delivery tracking & role-scoped client portals',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 size={16} className="text-[#38BDF8] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 pt-6 border-t border-white/15 flex items-center justify-between text-xs text-[#94A3B8]">
          <span>Tenant-isolated RBAC workspace</span>
          <span className="font-mono">coreenact.com</span>
        </div>
      </aside>

      {/* Right Sign-In Column */}
      <div className="lg:col-span-7 flex flex-col justify-between bg-[#FFFFFF] px-5 sm:px-10 lg:px-14 py-6 sm:py-8">
        <header className="flex items-center justify-between gap-4">
          <Link
            to="/welcome"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52627A] hover:text-[#0062D1] transition-colors"
          >
            <ArrowLeft size={14} /> Back to Overview
          </Link>
          <div className="flex items-center gap-4 text-xs font-semibold">
            <Link to="/pricing" className="text-[#52627A] hover:text-[#090E1A]">Pricing</Link>
            <Link to="/signup" className="text-[#0062D1] hover:underline">Start Free Trial</Link>
          </div>
        </header>

        <main className="my-auto py-8 flex items-center justify-center">
          <div className="w-full max-w-[430px] [&_img.brand-logo-img]:!filter-none">
            <div className="lg:hidden mb-6">
              <BrandLogo height={30} />
            </div>

            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0062D1]">
              Workspace Authentication
            </div>
            <h1
              className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#090E1A]"
              style={{ fontFamily: '"Bricolage Grotesque", var(--display)' }}
            >
              Sign in to Flo360
            </h1>
            <p className="mt-1.5 text-sm text-[#52627A]">
              Enter your work credentials to access your sales, billing, and delivery desk.
            </p>

            <div className="mt-4">
              <ApiBanner />
            </div>

            <form onSubmit={submit} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="email">
                  Work email
                </label>
                <div className="relative">
                  <Mail
                    size={15}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]"
                  />
                  <input
                    id="email"
                    type="email"
                    className="w-full h-11 pl-10 pr-3.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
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
                  <label className="block text-xs font-semibold text-[#334155]" htmlFor="password">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={openForgot}
                    className="text-xs font-semibold text-[#0062D1] hover:underline underline-offset-4 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock
                    size={15}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#64748B]"
                  />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    className="w-full h-11 pl-10 pr-10 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#64748B] hover:text-[#090E1A] hover:bg-[#F1F5F9] cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="rounded-lg bg-[#FFF1F3] border border-[#FECDD6] px-3.5 py-2.5 text-xs font-medium text-[#9F1239]"
                >
                  {error}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#090E1A] hover:bg-[#0062D1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0062D1] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <span>{busy ? 'Signing in…' : 'Sign In to Workspace'}</span>
                <ArrowRight size={15} />
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-[#E2E8F0] flex items-center justify-between gap-2 text-xs">
              <span className="text-[#52627A]">Need a workspace?</span>
              <div className="flex items-center gap-4">
                <Link to="/signup" className="font-semibold text-[#0062D1] hover:underline whitespace-nowrap">
                  Start 14-day trial →
                </Link>
                <Link to="/register" className="text-[#52627A] hover:text-[#090E1A] hover:underline whitespace-nowrap">
                  Demo approval
                </Link>
              </div>
            </div>
          </div>
        </main>

        <footer className="text-xs text-[#64748B] flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#F1F5F9]">
          <span>Lead Intake · Pipeline · Approvals · GST Invoicing · SLA Delivery</span>
          <span className="font-mono">© {new Date().getFullYear()} Coreenact Solutions</span>
        </footer>
      </div>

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
