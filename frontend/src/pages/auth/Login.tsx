import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Lock, Mail, Moon, Sun } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ApiBanner } from '@/components/layout/ApiBanner';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { Modal } from '@/components/ui/Primitives';

function CrmGeometricBackground({ isDark }: { isDark: boolean }) {
  const strokeMain = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(30,32,36,0.13)';
  const strokeSoft = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(30,32,36,0.07)';
  const nodeFill = isDark ? '#181b20' : '#ffffff';
  const nodeFillAlt = isDark ? '#20242b' : '#f5f5f2';
  const labelColor = isDark ? 'rgba(241,243,245,0.62)' : 'rgba(30,32,36,0.58)';
  const subLabelColor = isDark ? 'rgba(139,145,157,0.62)' : 'rgba(78,82,90,0.52)';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';
  const lime = isDark ? '#b9e458' : '#659418';
  const amber = isDark ? '#f6cc46' : '#c28b00';

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="login-geo-grid" />

      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <radialGradient id="crmHubGlow" cx="50%" cy="50%" r="48%">
            <stop offset="0%" stopColor={sky} stopOpacity={isDark ? '0.16' : '0.11'} />
            <stop offset="55%" stopColor={lime} stopOpacity={isDark ? '0.06' : '0.05'} />
            <stop offset="100%" stopColor={sky} stopOpacity="0" />
          </radialGradient>
          <linearGradient id="trackLeft" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={lime} stopOpacity="0.8" />
            <stop offset="100%" stopColor={sky} stopOpacity="0.9" />
          </linearGradient>
          <linearGradient id="trackRight" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={sky} stopOpacity="0.9" />
            <stop offset="100%" stopColor={amber} stopOpacity="0.85" />
          </linearGradient>
        </defs>

        {/* Soft architectural focus field behind centered card */}
        <circle cx="720" cy="450" r="390" fill="url(#crmHubGlow)" />

        {/* Concentric geometric hub rings framing the center card */}
        <circle cx="720" cy="450" r="286" fill="none" stroke={strokeSoft} strokeWidth="1" />
        <circle
          cx="720"
          cy="450"
          r="348"
          fill="none"
          stroke={strokeMain}
          strokeWidth="1"
          strokeDasharray="6 10"
        />
        <circle cx="720" cy="450" r="424" fill="none" stroke={strokeSoft} strokeWidth="1" />

        {/* Geometric diagonal construction vectors */}
        <line x1="0" y1="130" x2="430" y2="345" stroke={strokeSoft} strokeWidth="1" />
        <line x1="1440" y1="130" x2="1010" y2="345" stroke={strokeSoft} strokeWidth="1" />
        <line x1="0" y1="770" x2="430" y2="555" stroke={strokeSoft} strokeWidth="1" />
        <line x1="1440" y1="770" x2="1010" y2="555" stroke={strokeSoft} strokeWidth="1" />

        {/* -----------------------------------------------------------------
            CRM PROCESS CIRCUIT TRACKS (Left Acquisition -> Hub -> Right Commercial/Delivery)
           ----------------------------------------------------------------- */}

        {/* Track 1: Lead Capture (top-left) -> Qualification -> Center Hub */}
        <path
          d="M 164 214 L 312 214 L 368 270 L 368 412 L 486 412"
          fill="none"
          stroke={strokeMain}
          strokeWidth="1.5"
        />
        <path
          d="M 164 214 L 312 214 L 368 270 L 368 412 L 486 412"
          fill="none"
          stroke="url(#trackLeft)"
          strokeWidth="2"
          strokeDasharray="10 150"
          strokeLinecap="round"
          className="flo-geo-flow"
        />

        {/* Track 2: Qualification (mid-left) -> Center Hub */}
        <path
          d="M 244 452 L 478 452"
          fill="none"
          stroke={strokeMain}
          strokeWidth="1.5"
        />
        <path
          d="M 244 452 L 478 452"
          fill="none"
          stroke={sky}
          strokeWidth="2"
          strokeDasharray="12 148"
          strokeLinecap="round"
          className="flo-geo-flow-slow"
        />

        {/* Track 3: Pipeline & Quote (bottom-left) -> Center Hub */}
        <path
          d="M 186 686 L 336 686 L 392 630 L 392 492 L 486 492"
          fill="none"
          stroke={strokeMain}
          strokeWidth="1.5"
        />
        <path
          d="M 186 686 L 336 686 L 392 630 L 392 492 L 486 492"
          fill="none"
          stroke={lime}
          strokeWidth="2"
          strokeDasharray="10 150"
          strokeLinecap="round"
          className="flo-geo-flow"
        />

        {/* Track 4: Center Hub -> Approvals & Orders (top-right) */}
        <path
          d="M 954 412 L 1072 412 L 1128 356 L 1128 214 L 1268 214"
          fill="none"
          stroke={strokeMain}
          strokeWidth="1.5"
        />
        <path
          d="M 954 412 L 1072 412 L 1128 356 L 1128 214 L 1268 214"
          fill="none"
          stroke="url(#trackRight)"
          strokeWidth="2"
          strokeDasharray="10 150"
          strokeLinecap="round"
          className="flo-geo-flow"
        />

        {/* Track 5: Center Hub -> GST Billing & Collections (mid-right) */}
        <path
          d="M 962 452 L 1196 452"
          fill="none"
          stroke={strokeMain}
          strokeWidth="1.5"
        />
        <path
          d="M 962 452 L 1196 452"
          fill="none"
          stroke={sky}
          strokeWidth="2"
          strokeDasharray="12 148"
          strokeLinecap="round"
          className="flo-geo-flow-slow"
        />

        {/* Track 6: Center Hub -> Delivery & Retention (bottom-right) */}
        <path
          d="M 954 492 L 1048 492 L 1104 548 L 1104 686 L 1254 686"
          fill="none"
          stroke={strokeMain}
          strokeWidth="1.5"
        />
        <path
          d="M 954 492 L 1048 492 L 1104 548 L 1104 686 L 1254 686"
          fill="none"
          stroke={amber}
          strokeWidth="2"
          strokeDasharray="10 150"
          strokeLinecap="round"
          className="flo-geo-flow"
        />

        {/* Lower retention feedback arc connecting Delivery back to Lead Expansion */}
        <path
          d="M 1254 736 C 1020 842, 420 842, 186 736"
          fill="none"
          stroke={strokeSoft}
          strokeWidth="1.25"
          strokeDasharray="5 8"
        />

        {/* Junction diamonds on key bends */}
        {[
          { x: 368, y: 270, c: lime },
          { x: 392, y: 630, c: sky },
          { x: 1128, y: 356, c: sky },
          { x: 1104, y: 548, c: amber },
        ].map((j, idx) => (
          <g key={idx} transform={`translate(${j.x}, ${j.y}) rotate(45)`}>
            <rect x="-5" y="-5" width="10" height="10" fill={nodeFill} stroke={j.c} strokeWidth="1.6" />
          </g>
        ))}

        {/* -----------------------------------------------------------------
            LEFT PROCESS NODES: 01 Lead Capture · 02 Qualification · 03 Pipeline
           ----------------------------------------------------------------- */}

        {/* 01. Lead Capture — Geometric Funnel Prism */}
        <g transform="translate(128, 214)">
          <polygon
            points="0,-46 42,-23 42,23 0,46 -42,23 -42,-23"
            fill={nodeFill}
            stroke={strokeMain}
            strokeWidth="1.5"
          />
          <polygon
            points="-18,-14 18,-14 7,3 7,17 -7,11 -7,3"
            fill={nodeFillAlt}
            stroke={lime}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="-12" cy="-22" r="2.2" fill={lime} />
          <circle cx="0" cy="-25" r="2.2" fill={sky} />
          <circle cx="12" cy="-22" r="2.2" fill={amber} />
          <text
            x="0"
            y="68"
            textAnchor="middle"
            fill={labelColor}
            fontSize="12"
            fontWeight="600"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            01. Lead Capture
          </text>
          <text
            x="0"
            y="84"
            textAnchor="middle"
            fill={subLabelColor}
            fontSize="10.5"
            fontFamily="DM Sans, sans-serif"
          >
            Intake &amp; deduplication
          </text>
        </g>

        {/* 02. Qualification — Geometric Scoring Bars & Diamond */}
        <g transform="translate(200, 452)">
          <rect
            x="-44"
            y="-44"
            width="88"
            height="88"
            rx="16"
            fill={nodeFill}
            stroke={strokeMain}
            strokeWidth="1.5"
          />
          <rect x="-22" y="4" width="10" height="18" rx="2" fill={strokeMain} />
          <rect x="-5" y="-8" width="10" height="30" rx="2" fill={sky} opacity="0.8" />
          <rect x="12" y="-20" width="10" height="42" rx="2" fill={lime} opacity="0.9" />
          <text
            x="0"
            y="66"
            textAnchor="middle"
            fill={labelColor}
            fontSize="12"
            fontWeight="600"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            02. Qualification
          </text>
          <text
            x="0"
            y="82"
            textAnchor="middle"
            fill={subLabelColor}
            fontSize="10.5"
            fontFamily="DM Sans, sans-serif"
          >
            Scoring &amp; territory routing
          </text>
        </g>

        {/* 03. Pipeline & Quotes — Layered Geometric Kanban Planes */}
        <g transform="translate(142, 686)">
          <rect
            x="-44"
            y="-40"
            width="88"
            height="80"
            rx="16"
            fill={nodeFill}
            stroke={strokeMain}
            strokeWidth="1.5"
          />
          <rect x="-28" y="-20" width="16" height="40" rx="4" fill={nodeFillAlt} stroke={strokeMain} strokeWidth="1.2" />
          <rect x="-8" y="-20" width="16" height="28" rx="4" fill={sky} opacity="0.28" stroke={sky} strokeWidth="1.4" />
          <rect x="12" y="-20" width="16" height="18" rx="4" fill={lime} opacity="0.35" stroke={lime} strokeWidth="1.4" />
          <text
            x="0"
            y="62"
            textAnchor="middle"
            fill={labelColor}
            fontSize="12"
            fontWeight="600"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            03. Pipeline &amp; Quotes
          </text>
          <text
            x="0"
            y="78"
            textAnchor="middle"
            fill={subLabelColor}
            fontSize="10.5"
            fontFamily="DM Sans, sans-serif"
          >
            Stages &amp; weighted forecast
          </text>
        </g>

        {/* -----------------------------------------------------------------
            RIGHT PROCESS NODES: 04 Approvals · 05 GST Billing · 06 Delivery
           ----------------------------------------------------------------- */}

        {/* 04. Orders & Approvals — Geometric Octagon Check */}
        <g transform="translate(1312, 214)">
          <polygon
            points="-19,-44 19,-44 44,-19 44,19 19,44 -19,44 -44,19 -44,-19"
            fill={nodeFill}
            stroke={strokeMain}
            strokeWidth="1.5"
          />
          <polyline
            points="-14,1 -3,12 16,-11"
            fill="none"
            stroke={sky}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text
            x="0"
            y="68"
            textAnchor="middle"
            fill={labelColor}
            fontSize="12"
            fontWeight="600"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            04. Approvals &amp; Orders
          </text>
          <text
            x="0"
            y="84"
            textAnchor="middle"
            fill={subLabelColor}
            fontSize="10.5"
            fontFamily="DM Sans, sans-serif"
          >
            Commercial sign-off
          </text>
        </g>

        {/* 05. GST Billing — Geometric Document & Ledger Matrix */}
        <g transform="translate(1240, 452)">
          <rect
            x="-44"
            y="-44"
            width="88"
            height="88"
            rx="16"
            fill={nodeFill}
            stroke={strokeMain}
            strokeWidth="1.5"
          />
          <rect x="-22" y="-22" width="44" height="10" rx="3" fill={sky} opacity="0.24" stroke={sky} strokeWidth="1.3" />
          <line x1="-22" y1="0" x2="22" y2="0" stroke={strokeMain} strokeWidth="1.6" />
          <line x1="-22" y1="10" x2="8" y2="10" stroke={strokeMain} strokeWidth="1.6" />
          <line x1="-22" y1="20" x2="22" y2="20" stroke={amber} strokeWidth="1.8" />
          <text
            x="0"
            y="66"
            textAnchor="middle"
            fill={labelColor}
            fontSize="12"
            fontWeight="600"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            05. GST &amp; Invoicing
          </text>
          <text
            x="0"
            y="82"
            textAnchor="middle"
            fill={subLabelColor}
            fontSize="10.5"
            fontFamily="DM Sans, sans-serif"
          >
            Tax splits &amp; collections
          </text>
        </g>

        {/* 06. Delivery & Retention — Geometric Orbital Loop */}
        <g transform="translate(1298, 686)">
          <polygon
            points="0,-44 44,0 0,44 -44,0"
            fill={nodeFill}
            stroke={strokeMain}
            strokeWidth="1.5"
          />
          <circle cx="0" cy="0" r="14" fill="none" stroke={amber} strokeWidth="1.8" strokeDasharray="24 8" />
          <circle cx="0" cy="0" r="5" fill={lime} />
          <text
            x="0"
            y="66"
            textAnchor="middle"
            fill={labelColor}
            fontSize="12"
            fontWeight="600"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            06. Delivery &amp; SLA
          </text>
          <text
            x="0"
            y="82"
            textAnchor="middle"
            fill={subLabelColor}
            fontSize="10.5"
            fontFamily="DM Sans, sans-serif"
          >
            Go-live &amp; renewals
          </text>
        </g>

        {/* Precision corner registration brackets */}
        <g stroke={strokeMain} strokeWidth="1.25" fill="none">
          <path d="M 36 52 L 36 36 L 52 36" />
          <path d="M 1404 52 L 1404 36 L 1388 36" />
          <path d="M 36 848 L 36 864 L 52 864" />
          <path d="M 1404 848 L 1404 864 L 1388 864" />
        </g>
      </svg>
    </div>
  );
}

export default function Login() {
  const { login, me, theme, toggleTheme } = useAuth();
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
    <div className="login-stage">
      <CrmGeometricBackground isDark={theme === 'dark'} />

      {/* Quiet utility top row */}
      <header className="relative z-10 w-full min-w-0 flex items-center justify-between gap-3 px-4 sm:px-8 pt-4 sm:pt-5">
        <Link
          to="/welcome"
          className="inline-flex items-center gap-2 text-[13px] font-medium hover:underline underline-offset-4 min-w-0 truncate"
          style={{ color: 'var(--ink-soft)' }}
        >
          <ArrowLeft size={14} className="shrink-0" />
          <span className="truncate">Back to Flo360 overview</span>
        </Link>

        <button
          type="button"
          onClick={toggleTheme}
          className="btn btn-sm btn-icon shrink-0"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </header>

      {/* Centered Login Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-8">
        <div className="w-full max-w-[428px] login-card-elevated p-7 sm:p-9 flo-enter">
          <div className="mb-6">
            <BrandLogo height={36} />
          </div>

          <h1
            className="text-[26px] font-semibold tracking-[-0.025em] leading-tight"
            style={{ fontFamily: 'var(--display)', textWrap: 'balance' }}
          >
            Sign in to your workspace
          </h1>
          <p className="text-[13.5px] muted mt-1.5">
            Enter your work email and password to access your CRM.
          </p>

          <div className="mt-4">
            <ApiBanner />
          </div>

          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label className="label" htmlFor="email">Work email</label>
              <div className="relative">
                <Mail
                  size={15}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--ink-muted)' }}
                />
                <input
                  id="email"
                  type="email"
                  className="input h-11 pl-10"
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
              <div className="flex items-center justify-between gap-2">
                <label className="label" htmlFor="password">Password</label>
                <button
                  type="button"
                  onClick={openForgot}
                  className="text-[12px] font-medium hover:underline underline-offset-4 mb-1.5"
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
                  className="input h-11 pl-10 pr-10"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-colors hover:bg-black/5"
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
                className="rounded-xl px-3.5 py-2.5 text-[12.5px] font-medium"
                style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              className="btn btn-primary w-full h-11 text-[13.5px]"
              disabled={busy}
            >
              {busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={15} />
            </button>
          </form>

          <div
            className="mt-6 pt-5 text-[12.5px] flex items-center justify-between gap-2"
            style={{ borderTop: '1px solid var(--line)' }}
          >
            <span className="muted">New to Flo360?</span>
            <div className="flex items-center gap-3">
              <Link
                to="/signup"
                className="font-semibold hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                style={{ color: 'var(--brand)' }}
              >
                Start free trial →
              </Link>
              <Link
                to="/register"
                className="text-[12px] muted hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Demo approval
              </Link>
            </div>
          </div>
        </div>
      </main>

      {/* Quiet footer */}
      <footer className="relative z-10 px-5 pb-5 text-center text-[12px] muted">
        Lead Capture · Qualification · Pipeline · Approvals · GST Invoicing · Delivery
      </footer>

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
