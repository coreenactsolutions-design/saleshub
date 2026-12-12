import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowRight, Check, CheckCircle2, Lock, Mail, Sparkles, User } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ApiBanner } from '@/components/layout/ApiBanner';
import { BrandLogo } from '@/components/ui/BrandLogo';

const PLANS = [
  {
    code: 'starter' as const,
    name: 'Starter',
    price: '₹4,999/mo',
    seats: '5 seats',
    summary: 'CRM, quotations & GST invoicing',
  },
  {
    code: 'growth' as const,
    name: 'Growth',
    price: '₹14,999/mo',
    seats: '25 seats',
    summary: 'Adds projects, SLA support & BI reports',
  },
  {
    code: 'enterprise' as const,
    name: 'Enterprise',
    price: '₹39,999/mo',
    seats: '100 seats',
    summary: 'Full suite + campaigns, partners & portal',
  },
];

export default function Signup() {
  const { signup, me } = useAuth();
  const [workspaceName, setWorkspaceName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [plan, setPlan] = useState<'starter' | 'growth' | 'enterprise'>('growth');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  if (me) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signup({ workspaceName, fullName, email, password, plan });
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message ?? 'Could not submit trial application');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="grid-lines" />
        <div className="relative">
          <Link to="/welcome" className="inline-flex flex-col items-start gap-1 text-white no-underline">
            <BrandLogo height={34} inverted />
            <div className="text-[11.5px] pl-0.5" style={{ color: '#94a3b8' }}>by Coreenact Solutions</div>
          </Link>
        </div>

        <div className="relative max-w-[440px]">
          <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider px-2.5 py-1 rounded-full mb-4"
               style={{ background: 'rgba(255,255,255,.08)', color: '#a5b4fc' }}>
            <Sparkles size={12} /> 14-day free SaaS trial
          </div>
          <h1 className="serif text-[40px] leading-[1.08] text-white">
            Launch your isolated workspace in seconds.
          </h1>
          <p className="mt-4 text-[14px] leading-relaxed" style={{ color: '#cbd5e1' }}>
            Instant multi-tenant provisioning with default roles, GST billing setup, and module
            entitlements — no credit card required during trial.
          </p>
        </div>

        <div className="relative text-[11.5px]" style={{ color: '#64748b' }}>
          Multi-tenant SaaS · Isolated data boundary · Instant provisioning
        </div>
      </div>

      <div className="flex items-center justify-center px-6 py-10" style={{ background: 'var(--surface)' }}>
        <div className="w-full max-w-[430px]">
          <div className="lg:hidden mb-5">
            <BrandLogo height={30} />
          </div>
          <ApiBanner />

          {submitted ? (
            <div className="card card-pad space-y-3" style={{ background: 'var(--surface-2)' }}>
              <div className="flex items-center gap-2" style={{ color: 'var(--success)' }}>
                <CheckCircle2 size={20} />
                <span className="text-[16px] font-semibold">Trial application submitted</span>
              </div>
              <p className="text-[13.5px] leading-relaxed muted">
                Your 14-day <strong>{PLANS.find((p) => p.code === plan)?.name}</strong> trial request for{' '}
                <strong>{workspaceName}</strong> has been sent to our Super Admin for approval.
              </p>
              <p className="text-[13px] muted">
                Once approved, you will receive a confirmation email at <strong>{email}</strong> and can sign in immediately.
              </p>
              <div className="pt-2">
                <Link to="/login" className="btn btn-primary w-full justify-center">
                  Go to Sign in <ArrowRight size={15} />
                </Link>
              </div>
            </div>
          ) : (
            <>
              <h2 className="text-[24px] font-semibold tracking-[-0.02em]">Apply for a 14-day trial</h2>
              <p className="text-[13px] muted mt-1">Submit your workspace request. Access is activated upon Super Admin approval.</p>

              <form onSubmit={submit} className="mt-5 space-y-3.5">
                <div>
                  <label className="label">Company / Workspace name</label>
                  <input
                    className="input"
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    placeholder="Acme Industries Pvt Ltd"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label">Your full name</label>
                    <div className="relative">
                      <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        className="input pl-9"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Priya Menon"
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label">Work email</label>
                    <div className="relative">
                      <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        className="input pl-9"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@company.in"
                        required
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="label">Password</label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                    <input
                      className="input pl-9"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      minLength={8}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="label">Select plan (free for 14 days)</label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {PLANS.map((p) => {
                      const active = plan === p.code;
                      return (
                        <button
                          type="button"
                          key={p.code}
                          onClick={() => setPlan(p.code)}
                          className="text-left rounded-lg p-2.5 transition-all"
                          style={{
                            border: active ? '1.5px solid var(--brand)' : '1px solid var(--line)',
                            background: active ? 'var(--brand-soft)' : 'var(--surface-2)',
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[12.5px] font-semibold">{p.name}</span>
                            {active ? <Check size={13} style={{ color: 'var(--brand)' }} /> : null}
                          </div>
                          <div className="text-[11.5px] font-medium mt-0.5">{p.price}</div>
                          <div className="text-[10.5px] muted">{p.seats}</div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="hint mt-1">{PLANS.find((p) => p.code === plan)?.summary}</div>
                </div>

                {error ? (
                  <div className="rounded-lg px-3 py-2 text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                    {error}
                  </div>
                ) : null}

                <button className="btn btn-primary w-full" disabled={busy}>
                  {busy ? 'Submitting request…' : 'Submit trial request'} <ArrowRight size={15} />
                </button>
              </form>
            </>
          )}

          <div className="mt-4 pt-3 text-[12.5px] flex items-center justify-between" style={{ borderTop: '1px solid var(--line)' }}>
            <span className="muted">Already have a workspace?</span>
            <Link to="/login" className="font-semibold hover:underline" style={{ color: 'var(--accent-sky-strong)' }}>
              Sign in →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
