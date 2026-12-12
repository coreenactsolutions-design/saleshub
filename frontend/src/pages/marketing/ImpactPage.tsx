import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, SlidersHorizontal, TrendingUp } from 'lucide-react';
import { MarketingLayout } from '@/components/marketing/MarketingLayout';
import { useAuth } from '@/lib/auth';
import { inr, inrShort } from '@/lib/format';

type CohortKey = 'manufacturing' | 'distribution' | 'services';

const COHORTS: Record<
  CohortKey,
  {
    label: string;
    headline: string;
    cycleReduction: string;
    conversionLift: string;
    dsoReduction: string;
    months: string[];
    beforeSeries: number[];
    afterSeries: number[];
  }
> = {
  manufacturing: {
    label: 'Industrial Manufacturing',
    headline: '65+ field reps cut Friday spreadsheet rollups and accelerate technical quoting.',
    cycleReduction: '-38% cycle time',
    conversionLift: '+142% qualified pipeline',
    dsoReduction: '14 days faster cash',
    months: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'],
    beforeSeries: [28, 30, 31, 29, 32, 33],
    afterSeries: [31, 44, 56, 68, 79, 92],
  },
  distribution: {
    label: 'B2B Distribution',
    headline: 'Multi-branch rate cards and instant CGST/SGST/IGST splits eliminate billing lag.',
    cycleReduction: '4.2x faster invoicing',
    conversionLift: '+39% repeat reorders',
    dsoReduction: '19 days faster cash',
    months: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'],
    beforeSeries: [35, 34, 38, 36, 39, 41],
    afterSeries: [38, 51, 64, 76, 85, 95],
  },
  services: {
    label: 'IT & Managed Services',
    headline: 'Zero context loss between commercial SOW sign-off and SLA-tracked project delivery.',
    cycleReduction: '-44% handoff delay',
    conversionLift: '98.4% SLA adherence',
    dsoReduction: '11 days faster cash',
    months: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'],
    beforeSeries: [32, 35, 34, 37, 36, 38],
    afterSeries: [36, 48, 59, 71, 84, 94],
  },
};

const CASE_STUDIES = [
  {
    context: 'Manufacturing · Pune · 65 Sales Reps',
    headline: '+142% Qualified Pipeline in 90 Days',
    before: 'Regional managers manually merged Excel lead sheets every Friday evening.',
    change: 'Switched to Flo360 bulk Excel ingestion with automatic territory routing and stage follow-up alerts.',
    outcome: 'Cut lead response latency from 42 hours to 19 minutes across 4 plants.',
    author: 'Raghav Deshmukh · VP Commercial Operations, Veritas Precision',
    points: [24, 38, 52, 67, 81, 95],
  },
  {
    context: 'Distribution & Retail · Bengaluru · Multi-branch',
    headline: '4.2x Faster Quotation-to-Invoice Handoff',
    before: 'Finance re-typed approved PDF quotations into separate GST accounting software.',
    change: 'Connected Flo360 multi-tier approvals straight to IGST/CGST tax invoicing and ageing ledgers.',
    outcome: 'Month-end receivables reconciliation dropped from 5 days to under 2 hours.',
    author: 'Kavita Iyer · Finance Controller, Coreenact Solutions',
    points: [32, 41, 58, 70, 82, 91],
  },
  {
    context: 'Enterprise Delivery · Mumbai · 40 Implementation Engineers',
    headline: '98.4% SLA Compliance Post Go-Live',
    before: 'Delivery teams lost track of custom pricing commitments and UAT timelines after deal close.',
    change: 'Enabled automated deal-to-project conversion with customer portal milestone tracking.',
    outcome: 'Eliminated post-sale scope disputes and lifted annual contract renewals to 94%.',
    author: 'Siddharth Rao · Head of Delivery, Nimbus Retail Systems',
    points: [40, 52, 63, 74, 88, 97],
  },
];

export default function ImpactPage() {
  const { me } = useAuth();
  const [cohort, setCohort] = useState<CohortKey>('manufacturing');
  const [monthlyLeads, setMonthlyLeads] = useState<number>(200);
  const [avgDealValue, setAvgDealValue] = useState<number>(480000);

  const data = COHORTS[cohort];
  const currentMonthlyRev = Math.round(monthlyLeads * 0.18 * avgDealValue);
  const projectedMonthlyRev = Math.round(monthlyLeads * 0.25 * avgDealValue);
  const annualGain = (projectedMonthlyRev - currentMonthlyRev) * 12;
  const hoursSavedMonthly = Math.round(monthlyLeads * 0.22);

  return (
    <MarketingLayout>
      {/* Header */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 pt-10 pb-8 flo-enter">
        <Link
          to="/welcome"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium mb-6 hover:underline underline-offset-4"
          style={{ color: 'var(--ink-soft)' }}
        >
          <ArrowLeft size={14} /> Back to overview
        </Link>

        <div className="max-w-[780px]">
          <div className="text-[13px] font-medium mb-3" style={{ color: 'var(--ink-soft)' }}>
            Customer Proof · Cohort Benchmarks · Revenue Impact Model
          </div>
          <h1
            className="font-bold tracking-tight leading-[1.06]"
            style={{
              fontFamily: 'var(--display)',
              fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)',
              textWrap: 'balance',
            }}
          >
            Measurable pipeline lift within one sales quarter.
          </h1>
          <p className="mt-4 text-[16px] leading-relaxed max-w-[58ch]" style={{ color: 'var(--ink-soft)' }}>
            Compare 6-month pipeline progression across customer cohorts and model the exact revenue impact for your lead volume and average ticket size.
          </p>
        </div>
      </section>

      {/* Interactive Cohort Trajectory Chart + ROI Estimator */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 pb-10 flo-enter-delay-1">
        <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-6 items-stretch">
          {/* Animated Cohort Comparison Chart */}
          <div className="card card-pad flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-[19px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                    6-Month Before vs. After Trajectory
                  </h2>
                  <p className="text-[12.5px] muted mt-0.5">Select an industry cohort to compare qualified pipeline index</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 p-1 rounded-xl mt-4 overflow-x-auto" style={{ background: 'var(--surface-3)' }}>
                {(Object.keys(COHORTS) as CohortKey[]).map((key) => {
                  const active = key === cohort;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCohort(key)}
                      className="px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0"
                      style={{
                        background: active ? '#212327' : 'transparent',
                        color: active ? '#ffffff' : 'var(--ink-soft)',
                      }}
                    >
                      {COHORTS[key].label}
                    </button>
                  );
                })}
              </div>

              <p className="mt-4 text-[13.5px]" style={{ color: 'var(--ink-soft)' }}>
                {data.headline}
              </p>

              {/* Animated Grouped Bar Graphic */}
              <div key={cohort} className="mt-5 grid grid-cols-6 gap-1.5 sm:gap-3 items-end h-48 pt-4 px-1.5 sm:px-2 rounded-2xl" style={{ background: 'var(--surface-3)' }}>
                {data.months.map((m, idx) => (
                  <div key={m} className="flex flex-col items-center gap-1.5 h-full justify-end pb-3">
                    <div className="flex items-end gap-1 h-32 w-full justify-center">
                      <div
                        className="w-3 sm:w-3.5 rounded-t-md flo-bar-grow"
                        title={`Before Flo360: ${data.beforeSeries[idx]}`}
                        style={{
                          height: `${data.beforeSeries[idx]}%`,
                          background: '#c9cbc4',
                          animationDelay: `${idx * 40}ms`,
                        }}
                      />
                      <div
                        className="w-3 sm:w-3.5 rounded-t-md flo-bar-grow"
                        title={`With Flo360: ${data.afterSeries[idx]}`}
                        style={{
                          height: `${data.afterSeries[idx]}%`,
                          background: idx >= 4 ? '#b9e458' : '#4e80e6',
                          animationDelay: `${80 + idx * 50}ms`,
                        }}
                      />
                    </div>
                    <div className="text-[11px] mono muted">{m}</div>
                  </div>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm inline-block" style={{ background: '#c9cbc4' }} /> Prior spreadsheets
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm inline-block" style={{ background: '#4e80e6' }} /> Flo360 rollout
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm inline-block" style={{ background: '#b9e458' }} /> Mature velocity
                </span>
              </div>
            </div>

            <div className="mt-5 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]" style={{ borderTop: '1px solid var(--line)' }}>
              <div>
                <div className="text-[11.5px] muted">Pipeline lift</div>
                <div className="font-bold mono mt-0.5">{data.conversionLift}</div>
              </div>
              <div>
                <div className="text-[11.5px] muted">Speed</div>
                <div className="font-bold mono mt-0.5">{data.cycleReduction}</div>
              </div>
              <div>
                <div className="text-[11.5px] muted">Receivables</div>
                <div className="font-bold mono mt-0.5">{data.dsoReduction}</div>
              </div>
            </div>
          </div>

          {/* Interactive Revenue & Hours Saved Model */}
          <div className="card card-pad flex flex-col justify-between" style={{ background: '#212327', color: '#f8fafc', borderColor: '#212327' }}>
            <div>
              <div className="flex items-center gap-2 text-[12.5px] font-medium" style={{ color: '#b9e458' }}>
                <SlidersHorizontal size={14} /> Revenue &amp; Capacity Calculator
              </div>
              <h2 className="mt-2 text-[22px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                Calculate annual pipeline upside
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: '#b4b8c2' }}>
                Structured Excel lead qualification and instant quote approvals lift average win rate from 18% to 25%.
              </p>

              <div className="mt-5 space-y-4">
                <div>
                  <div className="flex justify-between text-[13px] mb-1.5">
                    <span style={{ color: '#cbd5e1' }}>Monthly leads captured</span>
                    <span className="mono font-semibold">{monthlyLeads} / mo</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={1000}
                    step={10}
                    value={monthlyLeads}
                    onChange={(e) => setMonthlyLeads(Number(e.target.value))}
                    className="w-full accent-[#b9e458] cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[13px] mb-1.5">
                    <span style={{ color: '#cbd5e1' }}>Average contract value</span>
                    <span className="mono font-semibold">{inr(avgDealValue)}</span>
                  </div>
                  <input
                    type="range"
                    min={50000}
                    max={2500000}
                    step={25000}
                    value={avgDealValue}
                    onChange={(e) => setAvgDealValue(Number(e.target.value))}
                    className="w-full accent-[#8ab4f8] cursor-pointer"
                  />
                </div>
              </div>

              {/* Visual Ratio Bar */}
              <div className="mt-6 space-y-2.5 text-[12px]">
                <div className="flex justify-between">
                  <span style={{ color: '#9ca3af' }}>Current monthly close (18%)</span>
                  <span className="mono">{inrShort(currentMonthlyRev)}</span>
                </div>
                <div className="h-3 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.1)' }}>
                  <div className="h-full rounded-full" style={{ width: '72%', background: '#8ab4f8', transition: 'width 200ms ease' }} />
                </div>

                <div className="flex justify-between pt-1">
                  <span style={{ color: '#b9e458' }}>Projected with Flo360 (25%)</span>
                  <span className="mono font-semibold" style={{ color: '#b9e458' }}>{inrShort(projectedMonthlyRev)}</span>
                </div>
                <div className="h-3 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.1)' }}>
                  <div className="h-full rounded-full" style={{ width: '100%', background: '#b9e458', transition: 'width 200ms ease' }} />
                </div>
              </div>
            </div>

            <div className="mt-6 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-end" style={{ borderTop: '1px solid rgba(255,255,255,0.12)' }}>
              <div>
                <div className="text-[11.5px]" style={{ color: '#9ca3af' }}>Annual gain · {hoursSavedMonthly} hrs saved/mo</div>
                <div className="text-[26px] font-bold mono mt-0.5" style={{ color: '#b9e458', fontFamily: 'var(--display)' }}>
                  +{inrShort(annualGain)}
                </div>
              </div>
              <div className="flex sm:justify-end">
                <Link
                  to={me ? '/reports' : '/register'}
                  className="btn h-10 px-4 text-[13px] font-semibold whitespace-nowrap"
                  style={{ background: '#ffffff', color: '#181a1e', borderColor: '#ffffff' }}
                >
                  Open Reports Demo <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Case Studies with Mini SVG Trajectory Sparklines */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 pb-12 flo-enter-delay-2">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {CASE_STUDIES.map((cs) => (
            <div key={cs.headline} className="card card-pad flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-[11.5px] muted">{cs.context}</span>
                  <TrendingUp size={15} style={{ color: 'var(--success)' }} />
                </div>
                <h3 className="text-[18px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                  {cs.headline}
                </h3>

                {/* Mini Sparkline Graphic */}
                <div className="my-4 p-3 rounded-xl flex items-end gap-1.5 h-16" style={{ background: 'var(--surface-3)' }}>
                  {cs.points.map((pt, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-sm flo-bar-grow"
                      style={{
                        height: `${pt}%`,
                        background: i === cs.points.length - 1 ? '#b9e458' : '#8ab4f8',
                        animationDelay: `${i * 50}ms`,
                      }}
                    />
                  ))}
                </div>

                <div className="space-y-2 text-[13px]" style={{ color: 'var(--ink-soft)' }}>
                  <p><strong style={{ color: 'var(--ink)' }}>Before:</strong> {cs.before}</p>
                  <p><strong style={{ color: 'var(--ink)' }}>Change:</strong> {cs.change}</p>
                  <p><strong style={{ color: 'var(--ink)' }}>Outcome:</strong> {cs.outcome}</p>
                </div>
              </div>

              <div className="mt-5 pt-3 text-[12px] font-medium" style={{ borderTop: '1px solid var(--line)' }}>
                {cs.author}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-8 card card-pad flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[17px] font-bold" style={{ fontFamily: 'var(--display)' }}>
              Ready to test Flo360 with your own Excel sheet and team roles?
            </div>
            <div className="text-[13px] muted mt-0.5">
              Request a guided sandbox walkthrough or sign straight into our live demo workspace.
            </div>
          </div>
          <Link to="/explore/demo" className="btn btn-primary">
            Request Guided Demo <ArrowRight size={14} />
          </Link>
        </div>
      </section>
    </MarketingLayout>
  );
}
