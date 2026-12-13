import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Building2, Check, CheckCircle2, Lock, Mail, Phone, ShieldCheck, User,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ApiBanner } from '@/components/layout/ApiBanner';
import { BrandLogo } from '@/components/ui/BrandLogo';
import {
  type BillingCycle,
  FALLBACK_PRICING_CATALOG,
  formatRupees,
  type PlanCode,
  usePublicPricing,
} from '@/lib/pricing';

const VALID_PLANS: PlanCode[] = ['starter', 'growth', 'professional', 'enterprise'];

export default function Register() {
  const { me } = useAuth();
  const [searchParams] = useSearchParams();
  const { data: pricingData } = usePublicPricing();
  const catalog = pricingData ?? FALLBACK_PRICING_CATALOG;

  const queryPlan = searchParams.get('plan') as PlanCode | null;
  const queryBilling = searchParams.get('billing') as BillingCycle | null;

  const [selectedPlan, setSelectedPlan] = useState<PlanCode>(
    queryPlan && VALID_PLANS.includes(queryPlan) ? queryPlan : 'growth',
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    queryBilling === 'monthly' ? 'monthly' : 'annual',
  );

  useEffect(() => {
    if (queryPlan && VALID_PLANS.includes(queryPlan)) setSelectedPlan(queryPlan);
    if (queryBilling === 'monthly' || queryBilling === 'annual') setBillingCycle(queryBilling);
  }, [queryPlan, queryBilling]);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [teamSize, setTeamSize] = useState('1-25');
  const [focusArea, setFocusArea] = useState('Pipeline & CRM');
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<any | null>(null);

  if (me) return <Navigate to="/" replace />;

  const activePlan = catalog.plans.find((p) => p.code === selectedPlan) ?? catalog.plans[1] ?? catalog.plans[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !companyName.trim()) {
      setError('Full name and company name are required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid work email address.');
      return;
    }
    if (password.length < 6) {
      setError('Please choose a password with at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      const res = await api<{ data: any }>('/auth/register-demo', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          companyName: companyName.trim(),
          teamSize,
          focusArea,
          password,
          plan: selectedPlan,
          billingCycle,
          notes: notes.trim(),
        },
      });
      setCreated(res.data);
    } catch (err: any) {
      setError(err?.message ?? 'Could not submit registration. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      {/* Left Brand & Trial Overview */}
      <div className="login-art">
        <div className="grid-lines" />
        <div className="relative">
          <Link to="/welcome" className="inline-flex flex-col items-start gap-1">
            <BrandLogo height={34} inverted />
            <div className="text-[11.5px] pl-0.5" style={{ color: '#94a3b8' }}>Enterprise Sales CRM</div>
          </Link>
        </div>

        <div className="relative max-w-[460px]">
          <div className="text-[12.5px] font-medium mb-3" style={{ color: '#b9e458' }}>
            {catalog.trialDays}-day free trial · No credit card required
          </div>
          <h1 className="serif text-[38px] leading-[1.08] text-white" style={{ textWrap: 'balance' }}>
            Start your 14-day Flo360 free trial.
          </h1>
          <p className="mt-4 text-[14.5px] leading-relaxed" style={{ color: '#c4c9d4' }}>
            Every new workspace unlocks 14 days of Professional features — including Google Sheets two-way sync, GST billing, and flo AI — with plans starting at {formatRupees(catalog.startingPrice)}/user/month.
          </p>

          <div className="mt-7 space-y-3">
            {[
              { step: '01', title: 'Select your target plan', desc: 'Pick Starter, Growth, Professional, or Enterprise — switch anytime before billing starts.', color: '#b9e458', fg: '#1a2d08' },
              { step: '02', title: 'Workspace provisioning & approval', desc: 'Your isolated multi-tenant workspace is provisioned with default roles and 14-day trial entitlements.', color: '#8ab4f8', fg: '#111316' },
              { step: '03', title: 'Sign in & run live sales operations', desc: 'Import leads, sync Google Sheets, generate GST invoices, and automate follow-ups.', color: '#f6cc46', fg: '#3a2a00' },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-2xl p-3.5 flex items-start gap-3"
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
              >
                <span
                  className="px-2 py-0.5 rounded-md text-[11px] font-bold mono shrink-0"
                  style={{ background: item.color, color: item.fg }}
                >
                  {item.step}
                </span>
                <div>
                  <div className="text-[13.5px] font-semibold text-white">{item.title}</div>
                  <div className="text-[12px] mt-0.5" style={{ color: '#9ca3af' }}>{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-[11.5px]" style={{ color: '#7c8089' }}>
          Plans from {formatRupees(catalog.startingPrice)}/user/month · Prices exclude applicable GST
        </div>
      </div>

      {/* Right Registration Card */}
      <div className="flex items-center justify-center px-4 sm:px-6 py-8" style={{ background: 'var(--surface-2)' }}>
        <div className="w-full max-w-[520px] card card-pad flo-enter">
          <div className="lg:hidden mb-5">
            <BrandLogo height={30} />
          </div>

          <ApiBanner />

          <div className="flex items-center justify-between gap-3 mb-4">
            <Link to="/pricing" className="inline-flex items-center gap-1.5 text-[12.5px] muted hover:underline">
              <ArrowLeft size={13} /> Compare pricing plans
            </Link>
            <Link to="/welcome" className="text-[12.5px] muted hover:underline">
              Overview
            </Link>
          </div>

          {created ? (
            <div className="py-3 flo-enter">
              <div
                className="w-12 h-12 rounded-2xl grid place-items-center mb-4"
                style={{ background: '#b9e458', color: '#1a2d08' }}
              >
                <CheckCircle2 size={24} />
              </div>
              <h2 className="text-[24px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                14-day trial request submitted
              </h2>
              <p className="text-[13.5px] mt-2 leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                Thanks, <strong>{created.full_name}</strong>. Your <strong>{activePlan?.name}</strong> ({billingCycle}) trial request has been sent for workspace approval. Once approved, sign in with <strong>{created.email}</strong> to activate your 14-day free trial.
              </p>

              <div
                className="mt-5 rounded-2xl p-4 space-y-2 text-[13px]"
                style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
              >
                <div className="flex justify-between gap-2">
                  <span className="muted">Selected plan</span>
                  <span className="font-semibold">
                    {activePlan?.name} ({billingCycle === 'annual' ? 'Annual' : 'Monthly'})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="muted">Work email</span>
                  <span className="mono">{created.email}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="muted">Company</span>
                  <span className="font-medium">{created.company_name}</span>
                </div>
                <div className="flex justify-between gap-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
                  <span className="muted">Status</span>
                  <span className="badge badge-warning">Pending Activation Approval</span>
                </div>
              </div>

              <div className="mt-6 flex items-center gap-3 flex-wrap">
                <Link to="/login" className="btn btn-primary">
                  Go to Sign In <ArrowRight size={14} />
                </Link>
                <Link to="/pricing" className="btn">
                  Back to Pricing
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 text-[12px] font-semibold" style={{ color: 'var(--accent-sky-strong)' }}>
                <ShieldCheck size={14} /> 14-Day Free Trial · No Credit Card Required
              </div>
              <h2 className="text-[24px] font-bold tracking-[-0.02em] mt-1" style={{ fontFamily: 'var(--display)' }}>
                Create your Flo360 trial workspace
              </h2>

              {/* Plan & Billing Picker */}
              <div className="mt-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="label mb-0">Choose your plan</label>
                  <div
                    className="inline-flex items-center p-0.5 rounded-full text-[11px]"
                    style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setBillingCycle('annual')}
                      className="px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                      style={{
                        background: billingCycle === 'annual' ? 'var(--ink)' : 'transparent',
                        color: billingCycle === 'annual' ? 'var(--surface)' : 'var(--ink-soft)',
                      }}
                    >
                      Annual
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle('monthly')}
                      className="px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                      style={{
                        background: billingCycle === 'monthly' ? 'var(--ink)' : 'transparent',
                        color: billingCycle === 'monthly' ? 'var(--surface)' : 'var(--ink-soft)',
                      }}
                    >
                      Monthly
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {catalog.plans.map((p) => {
                    const active = selectedPlan === p.code;
                    const price = billingCycle === 'annual' ? p.annualPricePerUser : p.monthlyPricePerUser;
                    return (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() => setSelectedPlan(p.code)}
                        className="text-left rounded-xl p-2.5 transition-all cursor-pointer"
                        style={{
                          border: active ? '1.5px solid var(--ink)' : '1px solid var(--line)',
                          background: active ? 'var(--surface)' : 'var(--surface-2)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[12px] font-bold truncate">{p.shortName}</span>
                          {active ? <Check size={12} style={{ color: 'var(--brand)' }} /> : null}
                        </div>
                        <div className="text-[12px] font-semibold mt-0.5 tabular-nums">
                          {p.isCustom ? 'Custom' : `${formatRupees(price)}/u`}
                        </div>
                        <div className="text-[10.5px] muted">
                          {p.isPopular ? 'Most popular' : p.isCustom ? 'Contact sales' : `Up to ${p.maxUsers} users`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="reg-name">Full name</label>
                    <div className="relative">
                      <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        id="reg-name"
                        className="input pl-9"
                        placeholder="Priya Menon"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="reg-email">Work email</label>
                    <div className="relative">
                      <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        id="reg-email"
                        type="email"
                        className="input pl-9"
                        placeholder="priya@company.in"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="reg-company">Company name</label>
                    <div className="relative">
                      <Building2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        id="reg-company"
                        className="input pl-9"
                        placeholder="Veritas Precision Pvt Ltd"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="reg-phone">Phone / Mobile</label>
                    <div className="relative">
                      <Phone size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        id="reg-phone"
                        className="input pl-9"
                        placeholder="+91 98765 43210"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="reg-seats">Sales team size</label>
                    <select id="reg-seats" className="select" value={teamSize} onChange={(e) => setTeamSize(e.target.value)}>
                      <option value="1-5">1 – 5 users</option>
                      <option value="1-25">6 – 25 users</option>
                      <option value="25-100">25 – 100 users</option>
                      <option value="100-500">100+ users</option>
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="reg-focus">Primary focus</label>
                    <select id="reg-focus" className="select" value={focusArea} onChange={(e) => setFocusArea(e.target.value)}>
                      <option value="Pipeline & CRM">Pipeline &amp; Lead Allocation</option>
                      <option value="Google Sheets Sync">Google Sheets Two-Way Sync</option>
                      <option value="AI Sales Assistant">AI Sales Assistant &amp; Scoring</option>
                      <option value="GST Quotes & Invoices">GST Quotes &amp; Invoices</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="label" htmlFor="reg-password">Create password (min 6 characters)</label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                    <input
                      id="reg-password"
                      type="password"
                      className="input pl-9"
                      placeholder="Choose a password for your account"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                </div>

                <div>
                  <label className="label" htmlFor="reg-notes">Use case or team notes (optional)</label>
                  <textarea
                    id="reg-notes"
                    className="textarea"
                    style={{ minHeight: 60 }}
                    placeholder="Tell us about your team workflows, data migration, or integrations..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                {error ? (
                  <div className="rounded-xl px-3.5 py-2 text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                    {error}
                  </div>
                ) : null}

                <button type="submit" className="btn btn-primary w-full h-11" disabled={busy}>
                  {busy
                    ? 'Submitting trial request…'
                    : selectedPlan === 'enterprise'
                      ? 'Request Enterprise Consultation'
                      : `Start 14-Day Free Trial (${activePlan?.shortName})`}
                  <ArrowRight size={15} />
                </button>
              </form>

              <div className="mt-4 pt-4 flex items-center justify-between text-[12.5px]" style={{ borderTop: '1px solid var(--line)' }}>
                <span className="muted">Already have a workspace?</span>
                <Link to="/login" className="font-semibold hover:underline" style={{ color: 'var(--ink)' }}>
                  Sign in →
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
