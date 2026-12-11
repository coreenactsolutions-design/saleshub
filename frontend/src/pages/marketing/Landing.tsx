import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Check, FileSpreadsheet, Layers,
  ShieldCheck, SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { MarketingLayout } from '@/components/marketing/MarketingLayout';
import { HeroLifecycleBlueprint } from '@/components/marketing/HeroLifecycleBlueprint';
import { inr, inrShort } from '@/lib/format';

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

  const currentAct = FLOW_ACTS.find((a) => a.key === flowAct) ?? FLOW_ACTS[0];
  const currentPipelineRevenue = Math.round(monthlyLeads * 0.18 * avgDealValue);
  const projectedLiftRevenue = Math.round(monthlyLeads * 0.25 * avgDealValue);
  const annualGain = (projectedLiftRevenue - currentPipelineRevenue) * 12;
  const baselineRatio = Math.max(0.45, Math.min(0.85, currentPipelineRevenue / Math.max(1, projectedLiftRevenue)));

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
      />

      {/* Full-Width 4-Column Kinetic Proof Strip */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 pt-2 pb-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 flo-enter-delay-2">
          <div className="card card-pad flex items-center justify-between gap-3">
            <div>
              <div className="text-[22px] font-bold tracking-tight mono" style={{ fontFamily: 'var(--display)' }}>500 rows</div>
              <div className="text-[12px] muted mt-0.5">Per Excel upload batch</div>
            </div>
            <svg width="40" height="40" viewBox="0 0 40 40" className="shrink-0 flo-spin-slow" aria-hidden="true">
              <circle cx="20" cy="20" r="15" fill="none" stroke="var(--line-strong)" strokeWidth="3" />
              <circle cx="20" cy="20" r="15" fill="none" stroke="#b9e458" strokeWidth="3.5" strokeDasharray="58 36" strokeLinecap="round" />
            </svg>
          </div>

          <div className="card card-pad flex items-center justify-between gap-3">
            <div>
              <div className="text-[22px] font-bold tracking-tight mono" style={{ fontFamily: 'var(--display)' }}>38% faster</div>
              <div className="text-[12px] muted mt-0.5">Lead-to-invoice cycle</div>
            </div>
            <div className="flex items-end gap-1 h-9 shrink-0" aria-hidden="true">
              {[55, 80, 100].map((h, i) => (
                <span
                  key={i}
                  className="w-2 rounded-sm flo-wave-bar"
                  style={{ height: `${h * 0.34}px`, background: i === 2 ? '#b9e458' : '#4e80e6', animationDelay: `${i * 220}ms` }}
                />
              ))}
            </div>
          </div>

          <div className="card card-pad flex items-center justify-between gap-3">
            <div>
              <div className="text-[22px] font-bold tracking-tight mono" style={{ fontFamily: 'var(--display)' }}>100% GST</div>
              <div className="text-[12px] muted mt-0.5">CGST, SGST &amp; IGST splits</div>
            </div>
            <div className="w-12 h-4 rounded-md overflow-hidden flex gap-0.5 shrink-0" aria-hidden="true">
              <span className="h-full flex-[3]" style={{ background: '#212327' }} />
              <span className="h-full flex-1" style={{ background: '#8ab4f8' }} />
              <span className="h-full flex-1" style={{ background: '#b9e458' }} />
            </div>
          </div>

          <div className="card card-pad flex items-center justify-between gap-3">
            <div>
              <div className="text-[22px] font-bold tracking-tight mono" style={{ fontFamily: 'var(--display)' }}>{liveMetrics.slaAdherencePct}% SLA</div>
              <div className="text-[12px] muted mt-0.5">Zero sales-to-delivery loss</div>
            </div>
            <ShieldCheck size={28} style={{ color: 'var(--success)' }} className="shrink-0" />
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
          <div className="relative mb-5 px-2 hidden lg:block">
            <div className="h-2 rounded-full overflow-hidden relative" style={{ background: 'var(--surface-3)' }}>
              <div
                className="flo-rail-travel absolute top-0 left-0 h-full w-1/4 rounded-full"
                style={{ background: 'linear-gradient(90deg, #8ab4f8, #b9e458)' }}
              />
            </div>
          </div>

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

          {/* Active Stage Animated Canvas */}
          <div
            key={flowAct}
            className="mt-5 rounded-2xl p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-[1fr_1.08fr] gap-6 items-center flo-enter"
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

            {/* Dynamic Live Animated Graphic per Act */}
            {flowAct === 'excel' ? (
              <div className="rounded-2xl p-4" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                <div className="flex items-center justify-between text-[12px] pb-3 mb-3" style={{ borderBottom: '1px solid var(--line)' }}>
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <FileSpreadsheet size={15} style={{ color: 'var(--success)' }} /> q2_inbound_prospects.xlsx
                  </span>
                  <span className="delta-pill">Auto-mapped</span>
                </div>
                <div className="space-y-2.5">
                  {[
                    { name: 'Vanguard Infra · Pune', score: 92, color: '#b9e458' },
                    { name: 'Kaveri MedTech · Bengaluru', score: 85, color: '#8ab4f8' },
                    { name: 'Indus ColdChain · Ahmedabad', score: 94, color: '#b9e458' },
                  ].map((r, i) => (
                    <div key={r.name} className="p-2.5 rounded-xl" style={{ background: 'var(--surface-3)' }}>
                      <div className="flex justify-between text-[12px] font-medium mb-1.5">
                        <span>{r.name}</span>
                        <span className="mono font-bold">BANT {r.score}/100</span>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface)' }}>
                        <div
                          className="h-full rounded-full flo-bar-grow"
                          style={{
                            width: `${r.score}%`,
                            background: r.color,
                            transformOrigin: 'left center',
                            animationDelay: `${i * 110}ms`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : flowAct === 'pipeline' ? (
              <div className="rounded-2xl p-4" style={{ background: 'var(--accent-sky-card)' }}>
                <div className="flex items-center justify-between text-[12.5px] font-semibold mb-4">
                  <span className="inline-flex items-center gap-1.5"><Layers size={15} /> Stage-by-Stage Conversion Momentum</span>
                  <span className="mono">42 active deals</span>
                </div>
                <div className="grid grid-cols-4 gap-3 items-end h-36 px-2">
                  {[
                    { label: 'Contacted', pct: 88, bg: '#ffffff' },
                    { label: 'Proposal', pct: 68, bg: '#dce8fd' },
                    { label: 'Negotiate', pct: 54, bg: '#212327' },
                    { label: 'Closed', pct: 42, bg: '#b9e458' },
                  ].map((col, idx) => (
                    <div key={col.label} className="flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="mono text-[11px] font-semibold">{col.pct}%</span>
                      <div className="w-full h-24 rounded-xl flex items-end p-1" style={{ background: 'rgba(255,255,255,0.45)' }}>
                        <div
                          className="w-full rounded-lg flo-bar-grow"
                          style={{ height: `${col.pct}%`, background: col.bg, animationDelay: `${idx * 80}ms` }}
                        />
                      </div>
                      <span className="text-[11px] font-medium">{col.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : flowAct === 'gst' ? (
              <div className="rounded-2xl p-5" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                <div className="flex items-center justify-between gap-2 flex-wrap mb-4">
                  <span className="text-[13px] font-semibold">Live Tax Split Preview</span>
                  <div className="flex items-center gap-1 p-1 rounded-lg" style={{ background: 'var(--surface-3)' }}>
                    <button
                      type="button"
                      onClick={() => setGstMode('intra')}
                      className="px-2.5 py-1 rounded text-[11.5px] font-semibold"
                      style={{ background: gstMode === 'intra' ? '#212327' : 'transparent', color: gstMode === 'intra' ? '#fff' : 'var(--ink-soft)' }}
                    >
                      CGST + SGST
                    </button>
                    <button
                      type="button"
                      onClick={() => setGstMode('inter')}
                      className="px-2.5 py-1 rounded text-[11.5px] font-semibold"
                      style={{ background: gstMode === 'inter' ? '#212327' : 'transparent', color: gstMode === 'inter' ? '#fff' : 'var(--ink-soft)' }}
                    >
                      IGST 18%
                    </button>
                  </div>
                </div>
                <div className="h-8 rounded-xl overflow-hidden flex gap-1 p-1 mb-4" style={{ background: 'var(--surface-3)' }}>
                  <div className="h-full rounded-lg flex items-center px-3 text-[11px] font-semibold text-white" style={{ width: '84.7%', background: '#212327' }}>
                    Taxable ₹4,20,000
                  </div>
                  {gstMode === 'intra' ? (
                    <>
                      <div className="h-full rounded-lg flex-1 grid place-items-center text-[10px] font-bold" style={{ background: '#8ab4f8' }}>9%</div>
                      <div className="h-full rounded-lg flex-1 grid place-items-center text-[10px] font-bold" style={{ background: '#b9e458' }}>9%</div>
                    </>
                  ) : (
                    <div className="h-full rounded-lg flex-1 grid place-items-center text-[10.5px] font-bold" style={{ background: '#f6cc46' }}>IGST 18%</div>
                  )}
                </div>
                <div className="flex items-center justify-between text-[13px] pt-3" style={{ borderTop: '1px solid var(--line)' }}>
                  <span className="muted">INV-2026-0412 · HSN 998314</span>
                  <span className="mono font-bold">₹4,95,600</span>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl p-5" style={{ background: '#212327', color: '#f8fafc' }}>
                <div className="flex items-center justify-between mb-4">
                  <span className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: '#b9e458' }}>
                    <ShieldCheck size={16} /> Milestone &amp; SLA Sync
                  </span>
                  <span className="mono text-[12px]" style={{ color: '#9ca3af' }}>98.4% on time</span>
                </div>
                <div className="space-y-2.5">
                  {[
                    { step: '01. Kick-off & Account Handoff', status: 'Done', pct: 100 },
                    { step: '02. Master Rate Card & UAT', status: 'Active', pct: 82 },
                    { step: '03. Portal SLA Go-Live', status: 'Queued', pct: 48 },
                  ].map((m, i) => (
                    <div key={m.step} className="p-2.5 rounded-xl" style={{ background: 'rgba(255,255,255,0.07)' }}>
                      <div className="flex justify-between text-[12px] mb-1.5">
                        <span>{m.step}</span>
                        <span className="mono" style={{ color: '#b9e458' }}>{m.status}</span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.12)' }}>
                        <div
                          className="h-full rounded-full flo-bar-grow"
                          style={{ width: `${m.pct}%`, background: '#b9e458', transformOrigin: 'left center', animationDelay: `${i * 120}ms` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Living Activity Heatmap + Proof + Interactive ROI Calculator */}
      <section id="impact" className="max-w-[1520px] mx-auto px-3 sm:px-5 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.05fr] gap-6 items-stretch">
          {/* Left: Live Breathing Activity Matrix + Customer Case Proof */}
          <div className="space-y-4 flex flex-col justify-between">
            <div className="card card-pad">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <h3 className="text-[18px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                    Live Team Activity Cadence
                  </h3>
                  <p className="text-[12.5px] muted">Hover or tap any cell to inspect rep outreach volume</p>
                </div>
                <div className="text-right">
                  <div className="text-[11.5px] muted">Selected Window</div>
                  <div className="text-[15px] font-bold mono">
                    {HEATMAP_ROWS[activeHeatCell.r][activeHeatCell.c] * 7} touchpoints
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                {HEATMAP_ROWS.map((row, rIdx) => (
                  <div key={rIdx} className="grid grid-cols-10 gap-1.5">
                    {row.map((val, cIdx) => {
                      const sel = activeHeatCell.r === rIdx && activeHeatCell.c === cIdx;
                      const bg =
                        val === 5 ? '#4e80e6' :
                        val === 4 ? '#b9e458' :
                        val === 3 ? '#8ab4f8' :
                        val === 2 ? '#dce8fd' : '#ecece8';
                      return (
                        <button
                          key={cIdx}
                          type="button"
                          onMouseEnter={() => setActiveHeatCell({ r: rIdx, c: cIdx })}
                          onClick={() => setActiveHeatCell({ r: rIdx, c: cIdx })}
                          aria-label={`Activity window row ${rIdx + 1} col ${cIdx + 1}: ${val * 7} touchpoints`}
                          className="h-6 rounded-md flo-heatmap-cell"
                          style={{
                            background: bg,
                            animationDelay: `${(rIdx * 10 + cIdx) * 45}ms`,
                            outline: sel ? '2px solid #212327' : 'none',
                            outlineOffset: '1px',
                          }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            <div className="card card-pad">
              <div className="text-[12px] muted mb-1">Manufacturing · Pune · 65 Sales Reps</div>
              <h3 className="text-[18px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                +142% Qualified Pipeline in 90 Days
              </h3>
              <p className="mt-2 text-[13.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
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

          {/* Right: Interactive ROI Calculator with Animated Comparison Bars */}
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

              {/* Animated ScaleX Comparison Bars */}
              <div className="mt-6 space-y-2.5 text-[12px]">
                <div className="flex justify-between">
                  <span style={{ color: '#9ca3af' }}>Current monthly revenue (18%)</span>
                  <span className="mono">{inrShort(currentPipelineRevenue)}</span>
                </div>
                <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.1)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: '100%',
                      background: '#8ab4f8',
                      transform: `scaleX(${baselineRatio})`,
                      transformOrigin: 'left center',
                      transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  />
                </div>

                <div className="flex justify-between pt-1">
                  <span style={{ color: '#b9e458' }}>Projected with Flo360 (25%)</span>
                  <span className="mono font-semibold" style={{ color: '#b9e458' }}>{inrShort(projectedLiftRevenue)}</span>
                </div>
                <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.1)' }}>
                  <div className="h-full rounded-full w-full" style={{ background: '#b9e458' }} />
                </div>
              </div>
            </div>

            <div className="mt-8 pt-6 grid grid-cols-2 gap-4" style={{ borderTop: '1px solid rgba(255,255,255,0.12)' }}>
              <div>
                <div className="text-[12px]" style={{ color: '#9ca3af' }}>Projected annual lift</div>
                <div className="text-[28px] font-bold mono mt-1" style={{ color: '#b9e458', fontFamily: 'var(--display)' }}>
                  +{inrShort(annualGain)}
                </div>
              </div>
              <div className="flex items-end justify-end">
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
            <div className="mt-5 space-y-2 text-[13px]" style={{ color: 'var(--ink-soft)' }}>
              <div className="flex items-center gap-2"><Check size={15} style={{ color: 'var(--success)' }} /> Day 1: Excel lead &amp; customer master migration</div>
              <div className="flex items-center gap-2"><Check size={15} style={{ color: 'var(--success)' }} /> Day 3: GST tax rules, discounts &amp; approval matrix</div>
              <div className="flex items-center gap-2"><Check size={15} style={{ color: 'var(--success)' }} /> Day 7: Live team launch with role-based workspaces</div>
            </div>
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
