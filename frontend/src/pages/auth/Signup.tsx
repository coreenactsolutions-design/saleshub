import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Lock, Mail, Sparkles, User } from 'lucide-react';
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

export default function Signup() {
  const { signup, me, loading } = useAuth();
  const [searchParams] = useSearchParams();
  const { data: pricingData } = usePublicPricing();
  const catalog = pricingData ?? FALLBACK_PRICING_CATALOG;

  const queryPlan = searchParams.get('plan') as PlanCode | null;
  const queryBilling = searchParams.get('billing') as BillingCycle | null;

  const [workspaceName, setWorkspaceName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [plan, setPlan] = useState<PlanCode>(
    queryPlan && VALID_PLANS.includes(queryPlan) ? queryPlan : 'growth',
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    queryBilling === 'monthly' ? 'monthly' : 'annual',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (queryPlan && VALID_PLANS.includes(queryPlan)) setPlan(queryPlan);
    if (queryBilling === 'monthly' || queryBilling === 'annual') setBillingCycle(queryBilling);
  }, [queryPlan, queryBilling]);

  if (loading) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center p-10" style={{ background: 'var(--surface-2)' }}>
        <Spinner label="Checking session…" />
      </div>
    );
  }

  if (me) return <Navigate to="/" replace />;

  const activePlan = catalog.plans.find((p) => p.code === plan) ?? catalog.plans[1] ?? catalog.plans[0];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signup({ workspaceName, fullName, email, password, plan, billingCycle });
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message ?? 'Could not submit trial application');
    } finally {
      setBusy(false);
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
          <ServiceHubHeroCanvas playing activeChapter={1} />
        </div>
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'linear-gradient(160deg, rgba(9,14,26,0.88) 0%, rgba(9,14,26,0.74) 55%, rgba(9,14,26,0.92) 100%)' }}
        />

        <div className="relative z-10">
          <Link to="/login" className="inline-flex flex-col items-start gap-2 text-white no-underline">
            <BrandLogo height={34} inverted />
            <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#38BDF8]">
              by Coreenact Solutions
            </span>
          </Link>
        </div>

        <div className="relative z-10 max-w-md space-y-5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#38BDF8]">
            <Sparkles size={13} /> {catalog.trialDays}-day free trial · Starts at {formatRupees(catalog.startingPrice)}/user/mo
          </div>
          <h2
            className="text-3xl xl:text-4xl leading-[1.1] font-bold text-white"
            style={{ fontFamily: '"Bricolage Grotesque", var(--display)', textWrap: 'balance' }}
          >
            Launch your isolated workspace in seconds.
          </h2>
          <p className="text-sm leading-relaxed text-[#CBD5E1]">
            Multi-tenant CRM with GST billing, Google Sheets two-way sync, and embedded flo AI — no credit card required during your 14-day free trial.
          </p>
          <ul className="space-y-2.5 text-sm text-[#E2E8F0]">
            {[
              'Tenant-isolated PostgreSQL & RBAC permission boundaries',
              'Full Professional capabilities active throughout trial',
              'Switch plans or upgrade seamlessly anytime',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 size={16} className="text-[#38BDF8] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 pt-6 border-t border-white/15 flex items-center justify-between text-xs text-[#94A3B8]">
          <span>Multi-tenant SaaS · Isolated data boundary</span>
          <span>Prices exclude GST</span>
        </div>
      </aside>

      {/* Right Trial Application Column */}
      <div className="lg:col-span-7 flex flex-col justify-between bg-[#FFFFFF] px-5 sm:px-10 lg:px-14 py-6 sm:py-8">
        <header className="flex items-center justify-between gap-4">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52627A] hover:text-[#0062D1] transition-colors"
          >
            <ArrowLeft size={14} /> Back to Sign In
          </Link>
          <div className="flex items-center gap-4 text-xs font-semibold">
            <Link to="/pricing" className="text-[#52627A] hover:text-[#090E1A]">Compare Plans</Link>
            <Link to="/login" className="text-[#0062D1] hover:underline">Sign In</Link>
          </div>
        </header>

        <main className="my-auto py-8 flex items-center justify-center">
          <div className="w-full max-w-[470px] [&_img.brand-logo-img]:!filter-none">
            <div className="lg:hidden mb-5">
              <BrandLogo height={30} />
            </div>
            <ApiBanner />

            {submitted ? (
              <div className="rounded-2xl bg-[#F6F8FB] border border-[#DCE3EE] p-6 space-y-3">
                <div className="flex items-center gap-2 text-[#047857]">
                  <CheckCircle2 size={20} />
                  <span className="text-base font-bold">14-day trial request submitted</span>
                </div>
                <p className="text-sm leading-relaxed text-[#334155]">
                  Your 14-day <strong>{activePlan?.name}</strong> ({billingCycle}) trial request for{' '}
                  <strong>{workspaceName}</strong> has been sent to our Super Admin for approval.
                </p>
                <p className="text-xs text-[#52627A]">
                  Once approved, you will receive a confirmation email at <strong>{email}</strong> and can sign in immediately.
                </p>
                <div className="pt-2">
                  <Link
                    to="/login"
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0062D1] hover:bg-[#00479E] rounded-lg transition-colors"
                  >
                    Go to Sign in <ArrowRight size={15} />
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0062D1]">
                  14-Day Free Trial
                </div>
                <h1
                  className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-[#090E1A]"
                  style={{ fontFamily: '"Bricolage Grotesque", var(--display)' }}
                >
                  Start your workspace trial
                </h1>
                <p className="text-sm text-[#52627A] mt-1">
                  Includes Professional features during your 14-day trial. No credit card required.
                </p>

                <form onSubmit={submit} className="mt-5 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5">Company / Workspace name</label>
                    <input
                      className="w-full h-10 px-3.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="Acme Industries Pvt Ltd"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1.5">Your full name</label>
                      <div className="relative">
                        <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                        <input
                          className="w-full h-10 pl-9 pr-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Priya Menon"
                          required
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1.5">Work email</label>
                      <div className="relative">
                        <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                        <input
                          className="w-full h-10 pl-9 pr-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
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
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5">Password</label>
                    <div className="relative">
                      <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
                      <input
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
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
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-[#334155]">Select plan (free for 14 days)</label>
                      <div className="inline-flex items-center p-0.5 rounded-full text-[11px] bg-[#F1F5F9] border border-[#DCE3EE]">
                        <button
                          type="button"
                          onClick={() => setBillingCycle('annual')}
                          className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer transition-colors ${
                            billingCycle === 'annual' ? 'bg-[#090E1A] text-white' : 'text-[#52627A]'
                          }`}
                        >
                          Annual
                        </button>
                        <button
                          type="button"
                          onClick={() => setBillingCycle('monthly')}
                          className={`px-2.5 py-0.5 rounded-full font-semibold cursor-pointer transition-colors ${
                            billingCycle === 'monthly' ? 'bg-[#090E1A] text-white' : 'text-[#52627A]'
                          }`}
                        >
                          Monthly
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {catalog.plans.map((p) => {
                        const active = plan === p.code;
                        const unitPrice = billingCycle === 'annual' ? p.annualPricePerUser : p.monthlyPricePerUser;
                        return (
                          <button
                            type="button"
                            key={p.code}
                            onClick={() => setPlan(p.code)}
                            className={`text-left rounded-lg p-2.5 transition-all cursor-pointer border ${
                              active
                                ? 'bg-[#EEF5FF] border-[#0062D1] ring-1 ring-[#0062D1]/20'
                                : 'bg-[#F8FAFC] border-[#DCE3EE] hover:border-[#CBD5E1]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[12.5px] font-semibold text-[#090E1A]">{p.shortName}</span>
                              {active ? <Check size={13} className="text-[#0062D1]" /> : null}
                            </div>
                            <div className="text-[12px] font-semibold mt-0.5 tabular-nums text-[#090E1A]">
                              {p.isCustom ? 'Custom pricing' : `${formatRupees(unitPrice)} /user/mo`}
                            </div>
                            <div className="text-[10.5px] text-[#52627A]">
                              {p.isPopular ? 'Most popular' : `Up to ${p.maxUsers} users`}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    <div className="text-[11.5px] text-[#64748B] mt-1">{activePlan?.tagline}</div>
                  </div>

                  {error ? (
                    <div className="rounded-lg bg-[#FFF1F3] border border-[#FECDD6] px-3 py-2 text-xs font-medium text-[#9F1239]">
                      {error}
                    </div>
                  ) : null}

                  <button
                    disabled={busy}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0062D1] hover:bg-[#00479E] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'Submitting request…' : 'Start 14-day free trial'} <ArrowRight size={15} />
                  </button>
                </form>
              </>
            )}

            <div className="mt-5 pt-4 border-t border-[#E2E8F0] text-xs flex items-center justify-between">
              <span className="text-[#52627A]">Already have a workspace?</span>
              <Link to="/login" className="font-semibold text-[#0062D1] hover:underline">
                Sign in →
              </Link>
            </div>
          </div>
        </main>

        <footer className="text-xs text-[#64748B] flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#F1F5F9]">
          <span>Multi-tenant SaaS · Isolated Data Boundary</span>
          <span className="font-mono">coreenact.com</span>
        </footer>
      </div>
    </div>
  );
}
