import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Building2, Check, CheckCircle2, Lock, Mail, Phone, ShieldCheck, User,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ApiBanner } from '@/components/layout/ApiBanner';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { Spinner } from '@/components/ui/Primitives';
import { ServiceHubHeroCanvas } from '@/components/marketing/ServiceHubHeroCanvas';
import {
  type BillingCycle,
  FALLBACK_PRICING_CATALOG,
  formatRupees,
  type PlanCode,
  usePublicPricing,
} from '@/lib/pricing';

const VALID_PLANS: PlanCode[] = ['starter', 'growth', 'professional', 'enterprise'];

export default function Register() {
  const { me, loading } = useAuth();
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

  if (loading) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center p-10" style={{ background: 'var(--surface-2)' }}>
        <Spinner label="Checking session…" />
      </div>
    );
  }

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
    <div
      className="min-h-screen bg-[#FFFFFF] text-[#090E1A] grid grid-cols-1 lg:grid-cols-12"
      style={{ fontFamily: '"Plus Jakarta Sans", var(--font)' }}
    >
      {/* Left Brand & Rollout Steps */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden flex-col justify-between bg-[#090E1A] text-white p-10 xl:p-12">
        <div className="absolute inset-0 opacity-75">
          <ServiceHubHeroCanvas playing activeChapter={2} />
        </div>
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'linear-gradient(160deg, rgba(9,14,26,0.9) 0%, rgba(9,14,26,0.78) 55%, rgba(9,14,26,0.94) 100%)' }}
        />

        <div className="relative z-10">
          <Link to="/login" className="inline-flex flex-col items-start gap-2">
            <BrandLogo height={34} inverted />
            <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#38BDF8]">
              Enterprise Sales CRM
            </span>
          </Link>
        </div>

        <div className="relative z-10 max-w-[460px]">
          <div className="text-xs font-semibold text-[#38BDF8] mb-3">
            {catalog.trialDays}-day free trial · No credit card required
          </div>
          <h2
            className="text-3xl xl:text-4xl leading-[1.1] font-bold text-white"
            style={{ fontFamily: '"Bricolage Grotesque", var(--display)', textWrap: 'balance' }}
          >
            Start your 14-day Flo360 free trial.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-[#CBD5E1]">
            Every new workspace unlocks 14 days of Professional features — including Google Sheets two-way sync, GST billing, and flo AI — with plans starting at {formatRupees(catalog.startingPrice)}/user/month.
          </p>

          <div className="mt-7 space-y-3">
            {[
              { step: '01', title: 'Select your target plan', desc: 'Pick Starter, Growth, Professional, or Enterprise — switch anytime before billing starts.', badgeBg: '#0062D1', badgeFg: '#ffffff' },
              { step: '02', title: 'Workspace provisioning & approval', desc: 'Your isolated multi-tenant workspace is provisioned with default roles and 14-day trial entitlements.', badgeBg: '#38BDF8', badgeFg: '#090E1A' },
              { step: '03', title: 'Sign in & run live sales operations', desc: 'Import leads, sync Google Sheets, generate GST invoices, and automate follow-ups.', badgeBg: '#D92D4B', badgeFg: '#ffffff' },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-xl p-3.5 flex items-start gap-3 bg-white/[0.05] border border-white/10"
              >
                <span
                  className="px-2 py-0.5 rounded-md text-[11px] font-bold font-mono shrink-0"
                  style={{ background: item.badgeBg, color: item.badgeFg }}
                >
                  {item.step}
                </span>
                <div>
                  <div className="text-[13.5px] font-semibold text-white">{item.title}</div>
                  <div className="text-xs mt-0.5 text-[#94A3B8]">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 pt-6 border-t border-white/15 flex items-center justify-between text-xs text-[#94A3B8]">
          <span>Plans from {formatRupees(catalog.startingPrice)}/user/month</span>
          <span>Prices exclude applicable GST</span>
        </div>
      </aside>

      {/* Right Registration Column */}
      <div className="lg:col-span-7 flex items-center justify-center bg-[#F6F8FB] px-4 sm:px-8 py-8">
        <div className="w-full max-w-[540px] bg-white border border-[#DCE3EE] rounded-2xl p-6 sm:p-8 shadow-sm [&_img.brand-logo-img]:!filter-none">
          <div className="lg:hidden mb-5">
            <BrandLogo height={30} />
          </div>

          <ApiBanner />

          <div className="flex items-center justify-between gap-3 mb-5">
            <Link to="/pricing" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52627A] hover:text-[#0062D1]">
              <ArrowLeft size={13} /> Compare pricing plans
            </Link>
            <Link to="/login" className="text-xs font-semibold text-[#52627A] hover:text-[#090E1A]">
              Sign In
            </Link>
          </div>

          {created ? (
            <div className="py-3">
              <div className="w-12 h-12 rounded-2xl grid place-items-center mb-4 bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
                <CheckCircle2 size={24} />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[#090E1A]" style={{ fontFamily: '"Bricolage Grotesque", var(--display)' }}>
                14-day trial request submitted
              </h1>
              <p className="text-sm mt-2 leading-relaxed text-[#334155]">
                Thanks, <strong>{created.full_name}</strong>. Your <strong>{activePlan?.name}</strong> ({billingCycle}) trial request has been sent for workspace approval. Once approved, sign in with <strong>{created.email}</strong> to activate your 14-day free trial.
              </p>

              <div className="mt-5 rounded-xl p-4 space-y-2 text-xs bg-[#F8FAFC] border border-[#DCE3EE]">
                <div className="flex justify-between gap-2">
                  <span className="text-[#52627A]">Selected plan</span>
                  <span className="font-semibold text-[#090E1A]">
                    {activePlan?.name} ({billingCycle === 'annual' ? 'Annual' : 'Monthly'})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#52627A]">Work email</span>
                  <span className="font-mono text-[#090E1A]">{created.email}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#52627A]">Company</span>
                  <span className="font-medium text-[#090E1A]">{created.company_name}</span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-[#E2E8F0]">
                  <span className="text-[#52627A]">Status</span>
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
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0062D1]">
                <ShieldCheck size={14} /> 14-Day Free Trial · No Credit Card Required
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[#090E1A] mt-1" style={{ fontFamily: '"Bricolage Grotesque", var(--display)' }}>
                Create your Flo360 trial workspace
              </h1>

              {/* Plan & Billing Picker */}
              <div className="mt-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-semibold text-[#334155]">Choose your plan</label>
                  <div className="inline-flex items-center p-0.5 rounded-full text-[11px] bg-[#F1F5F9] border border-[#DCE3EE]">
                    <button
                      type="button"
                      onClick={() => setBillingCycle('annual')}
                      className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer transition-colors ${
                        billingCycle === 'annual' ? 'bg-[#090E1A] text-white' : 'text-[#52627A]'
                      }`}
                    >
                      Annual
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle('monthly')}
                      className={`px-2.5 py-1 rounded-full font-semibold cursor-pointer transition-colors ${
                        billingCycle === 'monthly' ? 'bg-[#090E1A] text-white' : 'text-[#52627A]'
                      }`}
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
                        className={`text-left rounded-xl p-2.5 transition-all cursor-pointer border ${
                          active
                            ? 'bg-[#EEF5FF] border-[#0062D1] ring-1 ring-[#0062D1]/20'
                            : 'bg-[#F8FAFC] border-[#DCE3EE] hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[12px] font-bold truncate text-[#090E1A]">{p.shortName}</span>
                          {active ? <Check size={12} className="text-[#0062D1]" /> : null}
                        </div>
                        <div className="text-[12px] font-semibold mt-0.5 tabular-nums text-[#090E1A]">
                          {p.isCustom ? 'Custom' : `${formatRupees(price)}/u`}
                        </div>
                        <div className="text-[10.5px] text-[#52627A]">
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
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="reg-name">Full name</label>
                    <div className="relative">
                      <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                      <input
                        id="reg-name"
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                        placeholder="Priya Menon"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="reg-email">Work email</label>
                    <div className="relative">
                      <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                      <input
                        id="reg-email"
                        type="email"
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                        placeholder="priya@company.in"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="reg-company">Company name</label>
                    <div className="relative">
                      <Building2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                      <input
                        id="reg-company"
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                        placeholder="Veritas Precision Pvt Ltd"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="reg-phone">Phone / Mobile</label>
                    <div className="relative">
                      <Phone size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                      <input
                        id="reg-phone"
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                        placeholder="+91 98765 43210"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="reg-seats">Sales team size</label>
                    <select
                      id="reg-seats"
                      className="w-full h-10 px-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                      value={teamSize}
                      onChange={(e) => setTeamSize(e.target.value)}
                    >
                      <option value="1-5">1 – 5 users</option>
                      <option value="1-25">6 – 25 users</option>
                      <option value="25-100">25 – 100 users</option>
                      <option value="100-500">100+ users</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="reg-focus">Primary focus</label>
                    <select
                      id="reg-focus"
                      className="w-full h-10 px-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                      value={focusArea}
                      onChange={(e) => setFocusArea(e.target.value)}
                    >
                      <option value="Pipeline & CRM">Pipeline &amp; Lead Allocation</option>
                      <option value="Google Sheets Sync">Google Sheets Two-Way Sync</option>
                      <option value="AI Sales Assistant">AI Sales Assistant &amp; Scoring</option>
                      <option value="GST Quotes & Invoices">GST Quotes &amp; Invoices</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="reg-password">
                    Create password (min 6 characters)
                  </label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                    <input
                      id="reg-password"
                      type="password"
                      className="w-full h-10 pl-9 pr-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                      placeholder="Choose a password for your account"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1.5" htmlFor="reg-notes">
                    Use case or team notes (optional)
                  </label>
                  <textarea
                    id="reg-notes"
                    rows={2}
                    className="w-full px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15 resize-none"
                    placeholder="Tell us about your team workflows, data migration, or integrations..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                {error ? (
                  <div className="rounded-lg bg-[#FFF1F3] border border-[#FECDD6] px-3.5 py-2 text-xs font-medium text-[#9F1239]">
                    {error}
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0062D1] hover:bg-[#00479E] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                >
                  {busy
                    ? 'Submitting trial request…'
                    : selectedPlan === 'enterprise'
                      ? 'Request Enterprise Consultation'
                      : `Start 14-Day Free Trial (${activePlan?.shortName})`}
                  <ArrowRight size={15} />
                </button>
              </form>

              <div className="mt-4 pt-4 border-t border-[#E2E8F0] flex items-center justify-between text-xs">
                <span className="text-[#52627A]">Already have a workspace?</span>
                <Link to="/login" className="font-semibold text-[#0062D1] hover:underline">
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
