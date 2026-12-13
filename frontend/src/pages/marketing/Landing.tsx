import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { MarketingLayout } from '@/components/marketing/MarketingLayout';
import { HeroLifecycleBlueprint } from '@/components/marketing/HeroLifecycleBlueprint';
import {
  ActCircuitRail,
  CaseInflectionGraphic,
  DeliveryOrbitalSchematic,
  ExcelIngestionSchematic,
  GstTaxPrismSchematic,
  LaunchTimelineGraphic,
  PipelineGeometrySchematic,
  ProofGlyph,
  RoiTrajectoryGraphic,
  TeamCadenceBlueprintGraphic,
} from '@/components/marketing/LandingBlueprintGraphics';
import { inr, inrShort } from '@/lib/format';
import { PricingPlanCards } from '@/pages/marketing/PricingPage';
import { type BillingCycle, FALLBACK_PRICING_CATALOG, formatRupees, usePublicPricing } from '@/lib/pricing';

type FlowActKey = 'excel' | 'pipeline' | 'gst' | 'delivery';

const FLOW_ACTS: Array<{
  key: FlowActKey;
  num: string;
  label: string;
  title: string;
  description: string;
  detailRoute: string;
  meta: string;
}> = [
  {
    key: 'excel',
    num: '01.',
    label: 'Excel Ingestion',
    title: 'Upload 500-row spreadsheets with instant column mapping & BANT scoring',
    description: 'Drop any .xlsx or .csv export. Flo360 validates duplicates, maps custom columns, and scores every prospect before assigning branch owners.',
    detailRoute: '/explore/capabilities',
    meta: 'Zero manual cleanup · Transactional batch import',
  },
  {
    key: 'pipeline',
    num: '02.',
    label: 'Visual Kanban',
    title: 'Move deals across weighted stages with real-time forecast recalculation',
    description: 'Every drag across Contacted, Proposal, Negotiation, and Closed updates weighted revenue and rep cadence heatmaps automatically.',
    detailRoute: '/explore/pipeline',
    meta: 'Probability weighted · Stale-deal follow-up alerts',
  },
  {
    key: 'gst',
    num: '03.',
    label: 'GST Invoicing',
    title: 'Convert approved quotes directly into CGST/SGST or IGST tax invoices',
    description: 'Eliminate accounting re-entry with HSN/SAC tax splits, multi-tier discount approvals, and live receivables ageing.',
    detailRoute: '/explore/capabilities',
    meta: 'Intra & inter-state ready · Partial payment tracking',
  },
  {
    key: 'delivery',
    num: '04.',
    label: 'SLA Delivery',
    title: 'Hand won contracts to implementation & customer portal teams cleanly',
    description: 'Preserve pricing notes, SOW milestones, and UAT approvals inside a shared SLA-backed support workspace.',
    detailRoute: '/explore/impact',
    meta: '98.4% SLA adherence · Zero handoff loss',
  },
];

const HEATMAP_ROWS = [
  [2, 3, 4, 2, 5, 4, 3, 2, 4, 5],
  [3, 4, 5, 3, 4, 5, 2, 4, 5, 4],
  [4, 5, 3, 5, 4, 3, 4, 5, 3, 5],
  [2, 4, 5, 4, 5, 4, 3, 4, 5, 3],
  [1, 3, 4, 3, 4, 2, 2, 3, 4, 4],
];

export default function Landing() {
  const { me, theme } = useAuth();
  const [flowAct, setFlowAct] = useState<FlowActKey>('excel');
  const [gstMode, setGstMode] = useState<'intra' | 'inter'>('intra');
  const [activeHeatCell, setActiveHeatCell] = useState<{ r: number; c: number }>({ r: 2, c: 3 });

  const [monthlyLeads, setMonthlyLeads] = useState<number>(180);
  const [avgDealValue, setAvgDealValue] = useState<number>(450000);

  const [leadName, setLeadName] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadCompany, setLeadCompany] = useState('');
  const [teamSize, setTeamSize] = useState('25-100');
  const [leadPassword, setLeadPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pricingBilling, setPricingBilling] = useState<BillingCycle>('annual');
  const { data: pricingData } = usePublicPricing();
  const pricingCatalog = pricingData ?? FALLBACK_PRICING_CATALOG;
  const [submitted, setSubmitted] = useState(false);

  const [liveMetrics, setLiveMetrics] = useState<{
    leadBatchLimit: number;
    totalLeads: number;
    activeDeals: number;
    weightedPipeline: number;
    gstInvoicesIssued: number;
    slaAdherencePct: number;
  }>({
    leadBatchLimit: 500,
    totalLeads: 0,
    activeDeals: 0,
    weightedPipeline: 0,
    gstInvoicesIssued: 0,
    slaAdherencePct: 98.4,
  });

  useEffect(() => {
    let active = true;
    api<{ data: { metrics: typeof liveMetrics } }>('/public/showcase')
      .then((res) => {
        if (!active || !res?.data) return;
        if (res.data.metrics) {
          setLiveMetrics((prev) => ({ ...prev, ...res.data.metrics }));
        }
      })
      .catch(() => {
        // Keep initial preview defaults cleanly if API is still warming
      });
    return () => {
      active = false;
    };
  }, []);

  const currentActIdx = Math.max(0, FLOW_ACTS.findIndex((a) => a.key === flowAct));
  const currentAct = FLOW_ACTS[currentActIdx] ?? FLOW_ACTS[0];
  const currentPipelineRevenue = Math.round(monthlyLeads * 0.18 * avgDealValue);
  const projectedLiftRevenue = Math.round(monthlyLeads * 0.25 * avgDealValue);
  const annualGain = (projectedLiftRevenue - currentPipelineRevenue) * 12;

  const handleDemoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!leadName.trim() || !leadCompany.trim()) {
      setFormError('Please enter your full name and company name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(leadEmail.trim())) {
      setFormError('Please enter a valid work email address.');
      return;
    }
    if (leadPassword.length < 6) {
      setFormError('Please create a password with at least 6 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await api('/auth/register-demo', {
        method: 'POST',
        body: {
          fullName: leadName.trim(),
          email: leadEmail.trim(),
          companyName: leadCompany.trim(),
          teamSize,
          focusArea: 'Pipeline & CRM',
          password: leadPassword,
        },
      });
      setSubmitted(true);
    } catch (err: any) {
      setFormError(err?.message ?? 'Could not submit registration.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MarketingLayout>
      {/* Full-Viewport Geometric Blueprint Hero of the CRM Lifecycle */}
      <HeroLifecycleBlueprint
        isAuthenticated={Boolean(me)}
        isDark={theme === 'dark'}
        metrics={liveMetrics}
        startingPrice={pricingCatalog.startingPrice}
      />

      {/* Full-Width 4-Column Geometric Proof Strip */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 pt-2 pb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 flo-enter-delay-2">
          <div className="card card-pad flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[20px] sm:text-[22px] font-bold tracking-tight mono" style={{ fontFamily: 'var(--display)' }}>500 rows</div>
              <div className="text-[12px] muted mt-0.5">Per Excel upload batch</div>
            </div>
            <ProofGlyph kind="batch" isDark={theme === 'dark'} />
          </div>

          <div className="card card-pad flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[20px] sm:text-[22px] font-bold tracking-tight mono" style={{ fontFamily: 'var(--display)' }}>38% faster</div>
              <div className="text-[12px] muted mt-0.5">Lead-to-invoice cycle</div>
            </div>
            <ProofGlyph kind="velocity" isDark={theme === 'dark'} />
          </div>

          <div className="card card-pad flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[20px] sm:text-[22px] font-bold tracking-tight mono" style={{ fontFamily: 'var(--display)' }}>100% GST</div>
              <div className="text-[12px] muted mt-0.5">CGST, SGST &amp; IGST splits</div>
            </div>
            <ProofGlyph kind="gst" isDark={theme === 'dark'} />
          </div>

          <div className="card card-pad flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[20px] sm:text-[22px] font-bold tracking-tight mono" style={{ fontFamily: 'var(--display)' }}>{liveMetrics.slaAdherencePct}% SLA</div>
              <div className="text-[12px] muted mt-0.5">Zero sales-to-delivery loss</div>
            </div>
            <ProofGlyph kind="sla" isDark={theme === 'dark'} />
          </div>
        </div>
      </section>

      {/* 5 Signature flo AI Capabilities */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 py-8">
        <div className="flex items-end justify-between gap-4 flex-wrap mb-6">
          <div className="max-w-[680px]">
            <div className="text-[12.5px] font-semibold muted mb-2">Meet flo · Embedded AI Intelligence Layer</div>
            <h2
              className="text-[28px] sm:text-[34px] font-bold tracking-tight leading-tight"
              style={{ fontFamily: 'var(--display)', textWrap: 'balance' }}
            >
              AI that does not just report what happened — it helps your team act, with human approval.
            </h2>
          </div>
          <Link to={me ? '/flo' : '/register'} className="btn btn-primary btn-sm whitespace-nowrap shrink-0">
            {me ? 'Launch flo Command Centre' : 'Request flo AI Sandbox'} <ArrowRight size={13} />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
          <div className="card card-pad md:col-span-3 flex flex-col justify-between">
            <div>
              <div className="text-[12px] font-semibold mono" style={{ color: 'var(--accent-sky-strong)' }}>01. flo360 Intelligence</div>
              <h3 className="text-[19px] font-bold tracking-tight mt-1" style={{ fontFamily: 'var(--display)' }}>
                Role-aware Customer 360 &amp; Conversational Q&amp;A
              </h3>
              <p className="text-[13.5px] muted mt-2 leading-relaxed">
                Ask flo plain-language questions across sales, GST billing, projects, and support. Every answer is scoped strictly to the user’s tenant and permissions with live record citations.
              </p>
            </div>
            <div className="text-[12px] muted mt-4 pt-3" style={{ borderTop: '1px solid var(--line)' }}>
              Ask flo · Customer 360 briefs · Company knowledge grounding
            </div>
          </div>

          <div className="card card-pad md:col-span-3 flex flex-col justify-between">
            <div>
              <div className="text-[12px] font-semibold mono" style={{ color: 'var(--accent-sky-strong)' }}>02. flo360 Predict</div>
              <h3 className="text-[19px] font-bold tracking-tight mt-1" style={{ fontFamily: 'var(--display)' }}>
                Lead Scoring, Quarterly Forecasts &amp; Risk Radar
              </h3>
              <p className="text-[13.5px] muted mt-2 leading-relaxed">
                Score leads by conversion probability, flag stalled opportunities, project quarterly revenue vs target, and catch overdue collections, UAT delays, and renewal churn early.
              </p>
            </div>
            <div className="text-[12px] muted mt-4 pt-3" style={{ borderTop: '1px solid var(--line)' }}>
              Conversion scoring · Weighted forecast · Ageing &amp; churn alerts
            </div>
          </div>

          <div className="card card-pad md:col-span-2 flex flex-col justify-between">
            <div>
              <div className="text-[12px] font-semibold mono" style={{ color: 'var(--accent-sky-strong)' }}>03. flo360 Agents</div>
              <h3 className="text-[17px] font-bold tracking-tight mt-1" style={{ fontFamily: 'var(--display)' }}>
                8 Controlled Business Agents
              </h3>
              <p className="text-[13px] muted mt-2 leading-relaxed">
                Lead, Sales, Marketing, Support, Project, Finance, Renewal, and Management agents propose real CRM actions inside an approval queue.
              </p>
            </div>
            <div className="text-[12px] muted mt-3 pt-3" style={{ borderTop: '1px solid var(--line)' }}>
              Human-in-the-loop approval · Full audit log
            </div>
          </div>

          <div className="card card-pad md:col-span-2 flex flex-col justify-between">
            <div>
              <div className="text-[12px] font-semibold mono" style={{ color: 'var(--accent-sky-strong)' }}>04. flo360 Copilot</div>
              <h3 className="text-[17px] font-bold tracking-tight mt-1" style={{ fontFamily: 'var(--display)' }}>
                Contextual Module Drafting
              </h3>
              <p className="text-[13px] muted mt-2 leading-relaxed">
                Open flo on any lead, deal, customer, ticket, project, or invoice to draft emails, WhatsApp follow-ups, status reports, and payment reminders.
              </p>
            </div>
            <div className="text-[12px] muted mt-3 pt-3" style={{ borderTop: '1px solid var(--line)' }}>
              Email &amp; WhatsApp ready · Zero copy-paste hunting
            </div>
          </div>

          <div className="card card-pad md:col-span-2 flex flex-col justify-between">
            <div>
              <div className="text-[12px] font-semibold mono" style={{ color: 'var(--accent-sky-strong)' }}>05. flo360 Automation</div>
              <h3 className="text-[17px] font-bold tracking-tight mt-1" style={{ fontFamily: 'var(--display)' }}>
                Permission-Safe Execution
              </h3>
              <p className="text-[13px] muted mt-2 leading-relaxed">
                Assign leads, schedule follow-ups, escalate repeat support tickets, and stage draft campaigns — never deleting records autonomously.
              </p>
            </div>
            <div className="text-[12px] muted mt-3 pt-3" style={{ borderTop: '1px solid var(--line)' }}>
              Strict tenant isolation · Role-checked mutations
            </div>
          </div>
        </div>
      </section>

      {/* Interactive 4-Act Kinetic Commercial Flow */}
      <section id="capabilities" className="max-w-[1520px] mx-auto px-3 sm:px-5 py-8">
        <div className="flex items-end justify-between gap-4 flex-wrap mb-7">
          <div className="max-w-[660px]">
            <div className="text-[12.5px] font-semibold muted mb-2">End-to-End Revenue Architecture</div>
            <h2
              className="text-[28px] sm:text-[34px] font-bold tracking-tight leading-tight"
              style={{ fontFamily: 'var(--display)', textWrap: 'balance' }}
            >
              Watch one spreadsheet lead move cleanly to tax invoice and delivery.
            </h2>
          </div>
          <Link to="/explore/capabilities" className="btn btn-sm whitespace-nowrap shrink-0">
            Explore Full Capabilities <ArrowRight size={13} />
          </Link>
        </div>

        {/* Continuous Circuit Flow Track + Selectable 4 Acts */}
        <div className="card card-pad">
          <ActCircuitRail activeIndex={currentActIdx} isDark={theme === 'dark'} />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {FLOW_ACTS.map((act) => {
              const active = act.key === flowAct;
              return (
                <button
                  key={act.key}
                  type="button"
                  onClick={() => setFlowAct(act.key)}
                  className="text-left p-4 rounded-2xl transition-all duration-200 hover:-translate-y-0.5"
                  style={{
                    background: active ? '#212327' : 'var(--surface-3)',
                    color: active ? '#ffffff' : 'var(--ink)',
                    border: `1px solid ${active ? '#212327' : 'var(--line)'}`,
                  }}
                >
                  <div className="text-[12px] font-semibold mono" style={{ color: active ? '#b9e458' : 'var(--accent-sky-strong)' }}>
                    {act.num}
                  </div>
                  <div className="text-[15.5px] font-semibold mt-1" style={{ fontFamily: 'var(--display)' }}>
                    {act.label}
                  </div>
                  <div className="text-[12px] mt-1 line-clamp-2" style={{ color: active ? '#cbd5e1' : 'var(--ink-muted)' }}>
                    {act.meta}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Stage Animated Blueprint Canvas */}
          <div
            key={flowAct}
            className="mt-5 rounded-2xl p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-[0.94fr_1.14fr] gap-6 items-center flo-enter"
            style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
          >
            <div>
              <div className="text-[12.5px] font-semibold mono" style={{ color: 'var(--accent-sky-strong)' }}>
                {currentAct.num} {currentAct.label}
              </div>
              <h3 className="text-[22px] font-bold tracking-tight mt-1" style={{ fontFamily: 'var(--display)' }}>
                {currentAct.title}
              </h3>
              <p className="mt-2.5 text-[14px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                {currentAct.description}
              </p>
              <div className="mt-5 flex items-center gap-4 flex-wrap">
                <Link to={currentAct.detailRoute} className="btn btn-primary btn-sm">
                  Open Interactive Deep Dive <ArrowRight size={13} />
                </Link>
                <span className="text-[12px] muted">{currentAct.meta}</span>
              </div>
            </div>

            {/* Dynamic Architectural Geometric Graphic per Act */}
            {flowAct === 'excel' ? (
              <ExcelIngestionSchematic isDark={theme === 'dark'} />
            ) : flowAct === 'pipeline' ? (
              <PipelineGeometrySchematic activeDeals={liveMetrics.activeDeals} isDark={theme === 'dark'} />
            ) : flowAct === 'gst' ? (
              <GstTaxPrismSchematic gstMode={gstMode} onChangeMode={setGstMode} isDark={theme === 'dark'} />
            ) : (
              <DeliveryOrbitalSchematic slaPct={liveMetrics.slaAdherencePct} />
            )}
          </div>
        </div>
      </section>

      {/* Living Activity Blueprint Matrix + Proof + Interactive ROI Calculator */}
      <section id="impact" className="max-w-[1520px] mx-auto px-3 sm:px-5 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.05fr] gap-6 items-stretch">
          {/* Left: Hex-Grid Team Activity Cadence + 90-Day Case Inflection Proof */}
          <div className="flex flex-col gap-5">
            <div className="card card-pad flex-1 flex flex-col justify-between">
              <TeamCadenceBlueprintGraphic
                rows={HEATMAP_ROWS}
                activeCell={activeHeatCell}
                onSelectCell={setActiveHeatCell}
                isDark={theme === 'dark'}
              />
            </div>

            <div className="card card-pad">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-[12px] muted mb-1">Manufacturing · Pune · 65 Sales Reps</div>
                  <h3 className="text-[18px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                    +142% Qualified Pipeline in 90 Days
                  </h3>
                </div>
                <span className="mono text-[12px] font-bold" style={{ color: 'var(--success)' }}>
                  42 → 102 deals
                </span>
              </div>

              <CaseInflectionGraphic isDark={theme === 'dark'} />

              <p className="mt-3 text-[13.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                “Before Flo360, regional managers consolidated Excel lead sheets every Friday. Now spreadsheets upload in seconds and quotations go out the same afternoon.”
              </p>
              <div className="mt-4 pt-3 flex items-center justify-between gap-3 flex-wrap text-[12px] font-medium" style={{ borderTop: '1px solid var(--line)' }}>
                <span>Raghav Deshmukh · Veritas Precision</span>
                <Link to="/explore/impact" className="font-semibold hover:underline" style={{ color: 'var(--accent-sky-strong)' }}>
                  Read 3 case studies →
                </Link>
              </div>
            </div>
          </div>

          {/* Right: Interactive ROI Calculator with Live Geometric Trajectory Chart */}
          <div
            className="card card-pad flex flex-col justify-between"
            style={{ background: '#212327', color: '#f8fafc', borderColor: '#212327' }}
          >
            <div>
              <div className="flex items-center gap-2 text-[12.5px] font-medium" style={{ color: '#b9e458' }}>
                <SlidersHorizontal size={14} /> Pipeline Impact Estimator
              </div>
              <h3 className="mt-2 text-[24px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                Model your annual revenue lift with Flo360
              </h3>
              <p className="mt-2 text-[13.5px] leading-relaxed" style={{ color: '#b4b8c2' }}>
                Faster Excel lead follow-ups and structured stage reminders raise lead-to-close conversion from 18% to 25% on average.
              </p>

              <div className="mt-6 space-y-5">
                <div>
                  <div className="flex items-center justify-between text-[13px] mb-2">
                    <span style={{ color: '#cbd5e1' }}>Monthly inbound &amp; uploaded leads</span>
                    <span className="mono font-semibold text-white">{monthlyLeads} leads / mo</span>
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
                  <div className="flex items-center justify-between text-[13px] mb-2">
                    <span style={{ color: '#cbd5e1' }}>Average deal size</span>
                    <span className="mono font-semibold text-white">{inr(avgDealValue)}</span>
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

              <RoiTrajectoryGraphic
                currentMonthly={currentPipelineRevenue}
                projectedMonthly={projectedLiftRevenue}
              />
            </div>

            <div className="mt-8 pt-6 grid grid-cols-1 sm:grid-cols-2 gap-4" style={{ borderTop: '1px solid rgba(255,255,255,0.12)' }}>
              <div>
                <div className="text-[12px]" style={{ color: '#9ca3af' }}>Projected annual lift</div>
                <div className="text-[28px] font-bold mono mt-1" style={{ color: '#b9e458', fontFamily: 'var(--display)' }}>
                  +{inrShort(annualGain)}
                </div>
              </div>
              <div className="flex items-end sm:justify-end">
                <Link
                  to={me ? '/' : '/register'}
                  className="btn h-10 px-4 text-[13px] font-semibold whitespace-nowrap"
                  style={{ background: '#ffffff', color: '#181a1e', borderColor: '#ffffff' }}
                >
                  Test in Live CRM <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Commercial Pricing Preview Section */}
      <section id="pricing" className="max-w-[1520px] mx-auto px-3 sm:px-5 py-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 mb-7">
          <div className="max-w-[660px]">
            <div className="text-[12.5px] font-semibold muted mb-2">
              Simple pricing · {pricingCatalog.trialDays}-day free trial · Starts at {formatRupees(pricingCatalog.startingPrice)}/user/month
            </div>
            <h2
              className="text-[28px] sm:text-[36px] font-bold tracking-tight leading-tight"
              style={{ fontFamily: 'var(--display)', textWrap: 'balance' }}
            >
              Simple pricing. Powerful CRM.
            </h2>
            <p className="mt-2.5 text-[14.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
              Choose the right plan for your sales team. Start small, grow faster and upgrade whenever your business needs more.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className="inline-flex items-center p-1 rounded-full"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
              role="tablist"
              aria-label="Homepage pricing billing toggle"
            >
              <button
                type="button"
                role="tab"
                aria-selected={pricingBilling === 'annual'}
                onClick={() => setPricingBilling('annual')}
                className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold transition-all cursor-pointer"
                style={{
                  background: pricingBilling === 'annual' ? 'var(--ink)' : 'transparent',
                  color: pricingBilling === 'annual' ? 'var(--surface)' : 'var(--ink-soft)',
                }}
              >
                Annual billing
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={pricingBilling === 'monthly'}
                onClick={() => setPricingBilling('monthly')}
                className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold transition-all cursor-pointer"
                style={{
                  background: pricingBilling === 'monthly' ? 'var(--ink)' : 'transparent',
                  color: pricingBilling === 'monthly' ? 'var(--surface)' : 'var(--ink-soft)',
                }}
              >
                Monthly billing
              </button>
            </div>
            <Link to="/pricing" className="btn btn-sm whitespace-nowrap">
              Compare all features &amp; add-ons <ArrowRight size={13} />
            </Link>
          </div>
        </div>

        <PricingPlanCards plans={pricingCatalog.plans} billing={pricingBilling} compact />

        <p className="mt-5 text-[12px] muted text-center">
          {pricingCatalog.gstNote}
        </p>
      </section>

      {/* Lead Capture / Demo Request Section */}
      <section id="demo-request" className="max-w-[1520px] mx-auto px-3 sm:px-5 py-8">
        <div className="card card-pad grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-8 items-center">
          <div>
            <div className="text-[12.5px] font-semibold muted mb-2">7-Day Guided Launch</div>
            <h2
              className="text-[26px] sm:text-[32px] font-bold tracking-tight leading-tight"
              style={{ fontFamily: 'var(--display)', textWrap: 'balance' }}
            >
              Register for your guided Flo360 sandbox.
            </h2>
            <p className="mt-3 text-[14px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
              Submit your company details below. Your request goes straight to our Super Admin for approval and workspace role setup.
            </p>
            <LaunchTimelineGraphic isDark={theme === 'dark'} />
          </div>

          {submitted ? (
            <div className="rounded-2xl p-6 flo-enter" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
              <div className="text-[18px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                Registration sent for Super Admin approval
              </div>
              <p className="mt-2 text-[13.5px]" style={{ color: 'var(--ink-soft)' }}>
                Thanks, {leadName}. Your registration for <strong>{leadCompany}</strong> ({teamSize} seats) is now in the Super Admin queue. Once approved, sign in using <strong>{leadEmail}</strong>.
              </p>
              <div className="mt-5 flex items-center gap-3 flex-wrap">
                <Link to="/login" className="btn btn-primary btn-sm">
                  Sign in once approved <ArrowRight size={14} />
                </Link>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSubmitted(false);
                    setLeadName('');
                    setLeadEmail('');
                    setLeadCompany('');
                    setLeadPassword('');
                  }}
                >
                  Submit another
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleDemoSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="label" htmlFor="landing-name">Full name</label>
                  <input
                    id="landing-name"
                    className="input"
                    placeholder="Priya Menon"
                    value={leadName}
                    onChange={(e) => setLeadName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="landing-email">Work email</label>
                  <input
                    id="landing-email"
                    type="email"
                    className="input"
                    placeholder="priya@company.in"
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="label" htmlFor="landing-company">Company name</label>
                  <input
                    id="landing-company"
                    className="input"
                    placeholder="Veritas Precision Pvt Ltd"
                    value={leadCompany}
                    onChange={(e) => setLeadCompany(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="landing-seats">Sales team size</label>
                  <select
                    id="landing-seats"
                    className="select"
                    value={teamSize}
                    onChange={(e) => setTeamSize(e.target.value)}
                  >
                    <option value="1-25">1 – 25 reps</option>
                    <option value="25-100">25 – 100 reps</option>
                    <option value="100-500">100 – 500 reps</option>
                    <option value="500+">500+ reps</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="landing-pass">Password</label>
                  <input
                    id="landing-pass"
                    type="password"
                    className="input"
                    placeholder="Min 6 chars"
                    value={leadPassword}
                    onChange={(e) => setLeadPassword(e.target.value)}
                  />
                </div>
              </div>

              {formError ? (
                <div className="rounded-xl px-3.5 py-2 text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                  {formError}
                </div>
              ) : null}

              <button type="submit" className="btn btn-primary w-full h-11" disabled={submitting}>
                {submitting ? 'Submitting for approval…' : 'Register for Demo Approval'} <ArrowRight size={15} />
              </button>
            </form>
          )}
        </div>
      </section>
    </MarketingLayout>
  );
}
