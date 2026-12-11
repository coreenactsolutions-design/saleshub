import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Lock, Mail, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ApiBanner } from '@/components/layout/ApiBanner';

const PERSONAS = [
  { email: 'shalv@coreenact.in', name: 'Shalv Sharma', role: 'Platform admin · internal CRM' },
  { email: 'priya.menon@coreenact.in', name: 'Priya Menon', role: 'Sales director · pipeline & approvals' },
  { email: 'kavita.iyer@coreenact.in', name: 'Kavita Iyer', role: 'Finance manager · GST & collections' },
  { email: 'ananya.das@coreenact.in', name: 'Ananya Das', role: 'Support agent · tickets & SLA' },
  { email: 'owner@nimbusretail.in', name: 'Karan Shetty', role: 'SaaS tenant admin · Nimbus Retail' },
];

export default function Login() {
  const { login, demoLogin, me } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('shalv@coreenact.in');
  const [password, setPassword] = useState('Flo360@123');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [params] = useSearchParams();

  // Shareable demo links: /login?demo=shalv@coreenact.in signs straight in.
  useEffect(() => {
    const demo = params.get('demo');
    if (demo && !me) {
      setBusy(demo);
      demoLogin(demo)
        .then(() => navigate('/'))
        .catch((err) => setError(err.message ?? 'Could not sign in'))
        .finally(() => setBusy(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (me) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy('form');
    try {
      await login(email, password);
      navigate('/');
    } catch (err: any) {
      setError(err.message ?? 'Could not sign in');
    } finally {
      setBusy(null);
    }
  };

  const quick = async (persona: string) => {
    setError(null);
    setBusy(persona);
    try {
      await demoLogin(persona);
      navigate('/');
    } catch (err: any) {
      setError(err.message ?? 'Could not sign in');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="grid-lines" />
        <div className="relative">
          <div className="flex items-center gap-2.5">
            <div className="brand-mark">F</div>
            <div>
              <div className="text-[17px] font-semibold text-white leading-tight">Flo360</div>
              <div className="text-[11.5px]" style={{ color: '#94a3b8' }}>Enterprise CRM</div>
            </div>
          </div>
        </div>

        <div className="relative max-w-[440px]">
          <h1 className="serif text-[40px] leading-[1.08] text-white">
            One platform for the whole customer lifecycle.
          </h1>
          <p className="mt-4 text-[14.5px] leading-relaxed" style={{ color: '#c4c9d4' }}>
            Leads to licence, quotation to GST invoice, kick-off to go-live, ticket to resolution —
            Flo360 runs the commercial engine of the business on one record model.
          </p>
          <div className="mt-8 grid grid-cols-2 gap-3">
            {[
              { icon: <Zap size={15} />, label: 'Sales execution', value: 'Pipeline, forecast, targets', accent: '#b9e458' },
              { icon: <ShieldCheck size={15} />, label: 'GST-ready billing', value: 'Proforma → tax invoice', accent: '#8ab4f8' },
              { icon: <Sparkles size={15} />, label: 'Delivery', value: 'Milestones & go-live', accent: '#f6cc46' },
              { icon: <Lock size={15} />, label: 'Isolation', value: 'Per-tenant data boundary', accent: '#8ab4f8' },
            ].map((f) => (
              <div key={f.label} className="rounded-2xl p-3.5" style={{ background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.09)' }}>
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold" style={{ color: f.accent }}>
                  {f.icon} {f.label}
                </div>
                <div className="text-[12.5px] mt-1" style={{ color: '#e5e7eb' }}>{f.value}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-[11.5px]" style={{ color: '#7c8089' }}>
          Multi-tenant SaaS · modular monolith · React + Node + PostgreSQL
        </div>
      </div>

      <div className="flex items-center justify-center px-6 py-10" style={{ background: 'var(--surface-2)' }}>
        <div className="w-full max-w-[420px] card card-pad">
          <div className="lg:hidden flex items-center gap-2 mb-6">
            <div className="brand-mark">F</div>
            <div className="text-[17px] font-bold">Flo360</div>
          </div>

          <ApiBanner />

          <Link to="/welcome" className="inline-flex items-center gap-1.5 text-[12.5px] muted hover:underline mb-4">
            <ArrowLeft size={13} /> Back to Flo360 overview
          </Link>

          <h2 className="text-[24px] font-semibold tracking-[-0.02em]">Sign in</h2>
          <p className="text-[13px] muted mt-1">Use your workspace credentials, or jump in with a demo persona.</p>

          <form onSubmit={submit} className="mt-6 space-y-3.5">
            <div>
              <label className="label" htmlFor="email">Work email</label>
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                <input
                  id="email"
                  className="input pl-9"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <div className="relative">
                <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                <input
                  id="password"
                  type="password"
                  className="input pl-9"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
            </div>

            {error ? (
              <div className="rounded-lg px-3 py-2 text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                {error}
              </div>
            ) : null}

            <button className="btn btn-primary w-full" disabled={busy === 'form'}>
              {busy === 'form' ? 'Signing in…' : 'Sign in'} <ArrowRight size={15} />
            </button>
          </form>

          <div className="flex items-center gap-3 my-6">
            <div style={{ height: 1, background: 'var(--line)', flex: 1 }} />
            <span className="text-[11px] uppercase tracking-wider muted">or demo persona</span>
            <div style={{ height: 1, background: 'var(--line)', flex: 1 }} />
          </div>

          <div className="space-y-1.5">
            {PERSONAS.map((p) => (
              <button
                key={p.email}
                className="w-full text-left px-3 py-2.5 rounded-lg card card-hover"
                onClick={() => quick(p.email)}
                disabled={Boolean(busy)}
                style={{ opacity: busy && busy !== p.email ? 0.55 : 1 }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium">{p.name}</div>
                    <div className="text-[11.5px] muted truncate">{p.role}</div>
                  </div>
                  <ArrowRight size={14} style={{ color: 'var(--ink-muted)' }} />
                </div>
              </button>
            ))}
          </div>

          <p className="text-[11.5px] muted mt-5">
            Demo accounts share the password <span className="mono">Flo360@123</span>.
          </p>
          <div className="mt-3 pt-3 text-[12.5px] flex items-center justify-between gap-2" style={{ borderTop: '1px solid var(--line)' }}>
            <span className="muted">New to Flo360?</span>
            <div className="flex items-center gap-3">
              <Link to="/signup" className="font-semibold hover:underline" style={{ color: 'var(--brand)' }}>
                Start free trial →
              </Link>
              <Link to="/register" className="text-[12px] muted hover:underline">
                Demo approval
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
