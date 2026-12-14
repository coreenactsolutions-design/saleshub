import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Check, ChevronDown, FileSpreadsheet, ShieldCheck, Sparkles, Users,
} from 'lucide-react';
import { MarketingLayout } from '@/components/marketing/MarketingLayout';
import {
  type BillingCycle,
  FALLBACK_PRICING_CATALOG,
  formatRupees,
  type PricingPlan,
  usePublicPricing,
} from '@/lib/pricing';

function planActionLink(plan: PricingPlan, billing: BillingCycle): string {
  if (plan.isCustom || plan.code === 'enterprise') {
    return `/explore/demo?plan=enterprise`;
  }
  return `/register?plan=${plan.code}&billing=${billing}`;
}

export function PricingPlanCards({
  plans,
  billing,
  compact = false,
}: {
  plans: PricingPlan[];
  billing: BillingCycle;
  compact?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
      {plans.map((plan) => {
        const isPopular = Boolean(plan.isPopular);
        const unitPrice = billing === 'annual' ? plan.annualPricePerUser : plan.monthlyPricePerUser;
        const annualTotal = plan.annualTotalPerUser || plan.annualPricePerUser * 12;
        const featureList = compact ? plan.features.slice(0, 7) : plan.features;
        const remainingCount = compact ? Math.max(0, plan.features.length - 7) : 0;

        return (
          <div
            key={plan.code}
            className="rounded-2xl p-6 flex flex-col justify-between transition-all relative"
            style={{
              background: 'var(--surface)',
              border: isPopular ? '2px solid #0062D1' : '1px solid #DCE3EE',
              boxShadow: isPopular
                ? '0 22px 46px -24px rgba(0, 98, 209, 0.25)'
                : '0 8px 24px -18px rgba(9, 14, 26, 0.08)',
            }}
          >
            <div>
              {/* Top Title Row */}
              <div className="flex items-start justify-between gap-2 min-h-[28px]">
                <h3
                  className="text-[19px] font-bold tracking-tight"
                  style={{ fontFamily: 'var(--display)', color: '#090E1A' }}
                >
                  {plan.name}
                </h3>
                {isPopular ? (
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md shrink-0"
                    style={{ background: '#EEF5FF', color: '#0062D1', border: '1px solid #C6DFFA' }}
                  >
                    {plan.badgeText || 'Most popular'}
                  </span>
                ) : null}
              </div>

              <p className="mt-2 text-[13.5px] leading-relaxed min-h-[42px]" style={{ color: 'var(--ink-soft)' }}>
                {plan.tagline}
              </p>

              {/* Price Block */}
              <div className="mt-5 pb-5" style={{ borderBottom: '1px solid var(--line)' }}>
                {plan.isCustom ? (
                  <>
                    <div
                      className="text-[32px] font-bold tracking-[-0.03em] leading-none"
                      style={{ fontFamily: 'var(--display)', color: 'var(--ink)' }}
                    >
                      Custom pricing
                    </div>
                    <div className="mt-2 text-[12.5px]" style={{ color: 'var(--ink-soft)' }}>
                      Tailored licensing, custom AI limits &amp; SLA
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span
                        className="text-[38px] font-bold tracking-[-0.035em] leading-none tabular-nums"
                        style={{ fontFamily: 'var(--display)', color: 'var(--ink)' }}
                      >
                        {formatRupees(unitPrice)}
                      </span>
                      <span className="text-[13px] font-medium" style={{ color: 'var(--ink-soft)' }}>
                        / user / month
                      </span>
                    </div>
                    <div className="mt-2 text-[12px] tabular-nums" style={{ color: 'var(--ink-soft)' }}>
                      {billing === 'annual'
                        ? `${formatRupees(annualTotal)} per user / year, billed annually`
                        : `Billed monthly · Save ${Math.round(((plan.monthlyPricePerUser - plan.annualPricePerUser) / Math.max(1, plan.monthlyPricePerUser)) * 100)}% with annual billing`}
                    </div>
                  </>
                )}

                {/* CTA Button */}
                <Link
                  to={planActionLink(plan, billing)}
                  className={`btn w-full h-11 mt-5 justify-center text-[13.5px] font-semibold ${
                    isPopular ? 'btn-primary' : ''
                  }`}
                  style={
                    isPopular
                      ? undefined
                      : {
                          background: 'var(--surface-2)',
                          borderColor: 'var(--line-strong)',
                          color: 'var(--ink)',
                        }
                  }
                >
                  {plan.ctaLabel || (plan.isCustom ? 'Contact sales' : 'Start free trial')}
                  <ArrowRight size={14} />
                </Link>

                {/* Live Quota Summary Line */}
                <div
                  className="mt-3 flex items-center justify-between gap-2 text-[11.5px] tabular-nums"
                  style={{ color: 'var(--ink-soft)' }}
                >
                  <span className="inline-flex items-center gap-1">
                    <Users size={12} />
                    {plan.isCustom ? `${plan.maxUsers}+ users` : `Up to ${plan.maxUsers} users`}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles size={12} />
                    {plan.aiMonthlyCredits > 0
                      ? `${plan.aiMonthlyCredits.toLocaleString('en-IN')} AI credits/mo`
                      : 'Core CRM'}
                  </span>
                </div>
              </div>

              {/* Included Features */}
              <div className="mt-5">
                <div className="text-[11.5px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--ink-muted)' }}>
                  What’s included
                </div>
                <ul className="space-y-2.5">
                  {featureList.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5 text-[13px] leading-snug">
                      <span
                        className="w-4 h-4 rounded-full grid place-items-center shrink-0 mt-0.5"
                        style={{
                          background: isPopular ? '#EEF5FF' : '#F1F5F9',
                          color: isPopular ? '#0062D1' : '#090E1A',
                        }}
                      >
                        <Check size={11} strokeWidth={2.5} />
                      </span>
                      <span style={{ color: 'var(--ink)' }}>{feat}</span>
                    </li>
                  ))}
                </ul>
                {remainingCount > 0 ? (
                  <Link
                    to="/pricing"
                    className="inline-flex items-center gap-1 mt-3 text-[12px] font-semibold hover:underline underline-offset-4"
                    style={{ color: 'var(--accent-sky-strong)' }}
                  >
                    + {remainingCount} more features on Pricing page
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function PricingPage() {
  const { data } = usePublicPricing();
  const catalog = data ?? FALLBACK_PRICING_CATALOG;
  const [billing, setBilling] = useState<BillingCycle>('annual');
  const [openFaq, setOpenFaq] = useState<number>(0);

  return (
    <MarketingLayout>
      {/* Hero Header */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-8 text-center flo-enter">
        <div className="text-[13px] font-medium" style={{ color: 'var(--ink-soft)' }}>
          {catalog.trialDays}-day free trial · No credit card required · Plans starting at {formatRupees(catalog.startingPrice)}/user/month
        </div>

        <h1
          className="mt-3 font-bold tracking-[-0.03em] leading-[1.05]"
          style={{
            fontFamily: 'var(--display)',
            fontSize: 'clamp(2.35rem, 4.6vw, 3.9rem)',
            textWrap: 'balance',
          }}
        >
          Simple pricing. Powerful CRM.
        </h1>

        <p
          className="mt-4 text-[15.5px] sm:text-[17px] leading-relaxed max-w-[60ch] mx-auto"
          style={{ color: 'var(--ink-soft)' }}
        >
          Choose the right plan for your sales team. Start small, grow faster and upgrade whenever your business needs more.
        </p>

        {/* Annual / Monthly Billing Toggle */}
        <div className="mt-8 flex flex-col items-center gap-2.5">
          <div className="text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            Choose your plan
          </div>
          <div
            className="inline-flex items-center p-1 rounded-full"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
            role="tablist"
            aria-label="Billing interval"
          >
            <button
              type="button"
              role="tab"
              aria-selected={billing === 'annual'}
              onClick={() => setBilling('annual')}
              className="px-4 sm:px-5 py-2 rounded-full text-[13px] font-semibold transition-all cursor-pointer"
              style={{
                background: billing === 'annual' ? 'var(--brand)' : 'transparent',
                color: billing === 'annual' ? '#ffffff' : 'var(--ink-soft)',
              }}
            >
              Annual billing
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={billing === 'monthly'}
              onClick={() => setBilling('monthly')}
              className="px-4 sm:px-5 py-2 rounded-full text-[13px] font-semibold transition-all cursor-pointer"
              style={{
                background: billing === 'monthly' ? 'var(--brand)' : 'transparent',
                color: billing === 'monthly' ? '#ffffff' : 'var(--ink-soft)',
              }}
            >
              Monthly billing
            </button>
          </div>
          <div className="text-[12px]" style={{ color: 'var(--ink-soft)' }}>
            {billing === 'annual'
              ? 'Save up to 20% compared to monthly billing · Payable upfront'
              : 'Switch to annual billing to unlock ₹399/user/month entry pricing'}
          </div>
        </div>
      </section>

      {/* 4-Tier Commercial Pricing Grid */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-8 flo-enter-delay-1">
        <PricingPlanCards plans={catalog.plans} billing={billing} />

        {/* GST & Billing Terms Notice */}
        <p
          className="mt-6 text-center text-[12.5px] leading-relaxed max-w-[74ch] mx-auto"
          style={{ color: 'var(--ink-soft)' }}
        >
          {catalog.gstNote}
        </p>
      </section>

      {/* Value Pillars Band (Why Indian B2B teams switch from Zoho/Freshsales to Flo360) */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-8">
        <div
          className="rounded-2xl p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-6"
          style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
        >
          <div>
            <div className="flex items-center gap-2 text-[14.5px] font-bold" style={{ fontFamily: 'var(--display)' }}>
              <ShieldCheck size={17} style={{ color: 'var(--brand)' }} />
              Built for Indian GST &amp; B2B sales
            </div>
            <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
              Native CGST/SGST/IGST quotations, tax invoices, partial payment ageing, and multi-branch territories included without bolt-on billing tools.
            </p>
          </div>
          <div>
            <div className="flex items-center gap-2 text-[14.5px] font-bold" style={{ fontFamily: 'var(--display)' }}>
              <FileSpreadsheet size={17} style={{ color: 'var(--brand)' }} />
              Controlled Google Sheets two-way sync
            </div>
            <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
              Import and sync live leads, accounts, products, and tasks with field-level mapping, approval gates, conflict resolution, and rollback history.
            </p>
          </div>
          <div>
            <div className="flex items-center gap-2 text-[14.5px] font-bold" style={{ fontFamily: 'var(--display)' }}>
              <Sparkles size={17} style={{ color: 'var(--brand)' }} />
              Actionable AI with transparent limits
            </div>
            <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
              Start with AI lead and task recommendations in Growth, and scale up to the full flo AI sales assistant, predictive scoring, and forecasting in Professional.
            </p>
          </div>
        </div>
      </section>

      {/* Add-on Services Table */}
      <section id="addons" className="max-w-[1140px] mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
              Optional capabilities &amp; services
            </div>
            <h2
              className="mt-1 text-[28px] sm:text-[32px] font-bold tracking-tight"
              style={{ fontFamily: 'var(--display)' }}
            >
              Add-on services
            </h2>
            <p className="mt-1.5 text-[14px]" style={{ color: 'var(--ink-soft)' }}>
              Expand messaging, AI capacity, migration, and custom integrations without changing your base subscription tier.
            </p>
          </div>
          <Link to="/explore/demo?plan=enterprise" className="btn btn-sm shrink-0">
            Request custom quote <ArrowRight size={13} />
          </Link>
        </div>

        <div
          className="rounded-2xl overflow-hidden"
          style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    Add-on
                  </th>
                  <th className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider hidden sm:table-cell" style={{ color: 'var(--ink-muted)' }}>
                    Scope
                  </th>
                  <th className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider text-right" style={{ color: 'var(--ink-muted)' }}>
                    Price
                  </th>
                </tr>
              </thead>
              <tbody>
                {catalog.addons.map((addon, idx) => (
                  <tr
                    key={addon.code}
                    style={{
                      borderBottom: idx < catalog.addons.length - 1 ? '1px solid var(--line)' : undefined,
                    }}
                  >
                    <td className="py-4 px-5 align-top">
                      <div className="text-[14px] font-semibold" style={{ color: 'var(--ink)' }}>
                        {addon.name}
                      </div>
                      <div className="text-[12.5px] mt-0.5 sm:hidden" style={{ color: 'var(--ink-soft)' }}>
                        {addon.description}
                      </div>
                    </td>
                    <td className="py-4 px-5 text-[13px] hidden sm:table-cell align-top" style={{ color: 'var(--ink-soft)' }}>
                      {addon.description}
                    </td>
                    <td className="py-4 px-5 text-right align-top whitespace-nowrap">
                      <span className="text-[14px] font-bold tabular-nums" style={{ color: 'var(--ink)' }}>
                        {addon.priceLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div
            className="px-5 py-3 text-[12px]"
            style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--line)', color: 'var(--ink-soft)' }}
          >
            {catalog.addonsNote} Prices exclude applicable GST.
          </div>
        </div>
      </section>

      {/* Pricing FAQs */}
      <section id="faq" className="max-w-[920px] mx-auto px-4 sm:px-6 py-10">
        <div className="text-center mb-8">
          <div className="text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            Questions &amp; answers
          </div>
          <h2
            className="mt-1 text-[28px] sm:text-[32px] font-bold tracking-tight"
            style={{ fontFamily: 'var(--display)' }}
          >
            Pricing FAQs
          </h2>
        </div>

        <div
          className="rounded-2xl overflow-hidden divide-y"
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderColor: 'var(--line)',
          }}
        >
          {catalog.faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={faq.question} style={{ borderColor: 'var(--line)' }}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                  className="w-full px-5 sm:px-6 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
                  aria-expanded={isOpen}
                >
                  <span className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
                    {faq.question}
                  </span>
                  <ChevronDown
                    size={17}
                    className="shrink-0 transition-transform"
                    style={{
                      color: 'var(--ink-soft)',
                      transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    }}
                  />
                </button>
                {isOpen ? (
                  <div className="px-5 sm:px-6 pb-5 text-[13.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                    {faq.answer}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Conversion Banner */}
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-4 pb-12">
        <div
          className="rounded-3xl p-8 sm:p-10 text-center"
          style={{
            background: 'linear-gradient(135deg, #090E1A 0%, #0E1B38 100%)',
            color: '#f8fafc',
            border: '1px solid #1E293B',
          }}
        >
          <div className="text-[12.5px] font-semibold" style={{ color: '#38BDF8' }}>
            {catalog.trialDays}-day free trial · Starts at {formatRupees(catalog.startingPrice)}/user/month · No credit card required
          </div>
          <h2
            className="mt-2.5 text-[28px] sm:text-[36px] font-bold tracking-tight text-white"
            style={{ fontFamily: 'var(--display)', textWrap: 'balance' }}
          >
            Ready to organise and accelerate your sales team?
          </h2>
          <p className="mt-3 text-[14.5px] max-w-[54ch] mx-auto" style={{ color: '#cbd5e1' }}>
            Try Flo360 Professional features free for 14 days, or talk to our team for multi-branch Enterprise onboarding.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              to={`/register?plan=growth&billing=${billing}`}
              className="btn h-11 px-6 font-semibold"
              style={{ background: '#0062D1', color: '#ffffff', borderColor: '#0062D1' }}
            >
              Start free trial <ArrowRight size={15} />
            </Link>
            <Link
              to="/explore/demo?plan=enterprise"
              className="btn h-11 px-6 font-semibold"
              style={{ background: 'rgba(255,255,255,0.08)', color: '#ffffff', borderColor: 'rgba(255,255,255,0.22)' }}
            >
              Contact sales
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
