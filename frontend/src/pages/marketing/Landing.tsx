import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Check, FileSpreadsheet, Layers,
  Pause, Play, Receipt, ShieldCheck, SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { MarketingLayout } from '@/components/marketing/MarketingLayout';
import { Avatar } from '@/components/ui/Primitives';
import { inr, inrShort } from '@/lib/format';

const PREVIEW_DEALS = [
  {
    stage: 'Contacted',
    prob: 0.2,
    tag: 'New lead',
    tagCls: 'kanban-tag kanban-tag-lime',
    company: 'Aster Manufacturing',
    summary: 'Multi-plant CRM deployment and automated lead scoring for 85 field reps.',
    owner: 'Priya Menon',
    role: 'Sales Director',
    value: 1450000,
    date: '18 May',
    files: 3,
    notes: 5,
    bars: [42, 55, 48, 64, 58, 72, 66],
  },
  {
    stage: 'Proposal',
    prob: 0.45,
    tag: 'Returning',
    tagCls: 'kanban-tag kanban-tag-sky',
    company: 'BrightPath Logistics',
    summary: 'GST-ready quotation engine, regional rate cards, and approval workflows.',
    owner: 'Arjun Nair',
    role: 'Regional Manager',
    value: 920000,
    date: '24 May',
    files: 4,
    notes: 7,
    bars: [50, 62, 70, 66, 78, 84, 80],
  },
  {
    stage: 'Negotiation',
    prob: 0.75,
    tag: 'Priority',
    tagCls: 'kanban-tag kanban-tag-dark',
    company: 'PulseWorks Health',
    summary: 'Enterprise suite rollout, customer portal access, and SLA support desk.',
    owner: 'Neha Kulkarni',
    role: 'Account Executive',
    value: 2680000,
    date: '29 May',
    files: 6,
    notes: 9,
    bars: [58, 70, 74, 86, 82, 92, 95],
  },
  {
    stage: 'Closed',
    prob: 1.0,
    tag: 'Won deal',
    tagCls: 'kanban-tag kanban-tag-amber',
    company: 'Greenline Retail',
    summary: 'Annual subscription signed with automated milestone handoff to delivery.',
    owner: 'Rohit Verma',
    role: 'Account Executive',
    value: 1840000,
    date: '02 Jun',
    files: 5,
    notes: 11,
    bars: [64, 72, 81, 88, 93, 97, 100],
  },
];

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
  const { me } = useAuth();
  const [stageIdx, setStageIdx] = useState<number>(2);
  const [autoPlay, setAutoPlay] = useState<boolean>(true);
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

  const [previewDeals, setPreviewDeals] = useState(PREVIEW_DEALS);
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
    api<{ data: { metrics: typeof liveMetrics; stages: typeof PREVIEW_DEALS } }>('/public/showcase')
      .then((res) => {
        if (!active || !res?.data) return;
        if (Array.isArray(res.data.stages) && res.data.stages.length === 4) {
          setPreviewDeals(res.data.stages);
        }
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

  useEffect(() => {
    if (!autoPlay) return;
    const timer = window.setInterval(() => {
      setStageIdx((prev) => (prev + 1) % previewDeals.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [autoPlay, previewDeals.length]);

  const currentDeal = previewDeals[stageIdx] ?? previewDeals[0];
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
      {/* Kinetic Hero Stage */}
      <section id="top" className="max-w-[1520px] mx-auto px-3 sm:px-5 pt-5 pb-6">
        <div className="grid grid-cols-1 lg:grid-cols-[0.86fr_1.14fr] gap-7 items-center">
          {/* Left Hero Copy: Tight, High-Impact */}
          <div className="flex flex-col justify-center py-2 flo-enter">
            <div className="text-[12.5px] font-semibold tracking-wide uppercase mb-3" style={{ color: 'var(--accent-sky-strong)' }}>
              Flo360 Revenue Engine
            </div>
            <h1
              className="font-bold tracking-tight leading-[1.03]"
              style={{
                fontFamily: 'var(--display)',
                fontSize: 'clamp(2.4rem, 4.2vw, 3.85rem)',
                textWrap: 'balance',
              }}
            >
              From Excel leads to closed revenue.
            </h1>
            <p className="mt-4 text-[16px] leading-relaxed max-w-[44ch]" style={{ color: 'var(--ink-soft)' }}>
              Upload prospects, move Kanban deals, and issue GST invoices in one live workspace.
            </p>

            <div className="mt-7 flex items-center gap-5 flex-wrap">
              <Link
                to={me ? '/' : '/register'}
                className="btn btn-primary h-11 px-6 text-[14px] whitespace-nowrap shrink-0"
              >
                Open Live Demo <ArrowRight size={15} />
              </Link>
              <Link
                to="/explore/pipeline"
                className="text-[13.5px] font-semibold hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                style={{ color: 'var(--ink)' }}
              >
                Explore Pipeline
              </Link>
            </div>

            {/* Minimal Unboxed Typographic Signal Row */}
            <div className="mt-9 pt-5 grid grid-cols-3 gap-4 max-w-[480px]" style={{ borderTop: '1px solid var(--line)' }}>
              <div>
                <div className="text-[20px] font-bold mono tracking-tight" style={{ fontFamily: 'var(--display)' }}>500 rows</div>
                <div className="text-[11.5px] muted">Per Excel batch</div>
              </div>
              <div>
                <div className="text-[20px] font-bold mono tracking-tight" style={{ fontFamily: 'var(--display)' }}>38% faster</div>
                <div className="text-[11.5px] muted">Lead-to-close</div>
              </div>
              <div>
                <div className="text-[20px] font-bold mono tracking-tight" style={{ fontFamily: 'var(--display)' }}>100% GST</div>
                <div className="text-[11.5px] muted">Auto tax split</div>
              </div>
            </div>
          </div>

          {/* Right Column: Eye-Catching Animated Revenue Circuit & Radar Centerpiece */}
          <div
            id="pipeline"
            className="relative rounded-[24px] p-5 sm:p-6 overflow-hidden flex flex-col justify-between min-h-[420px] flo-enter-delay-1"
            style={{
              background: 'radial-gradient(640px 380px at 82% 18%, rgba(185,228,88,0.14) 0%, transparent 60%), radial-gradient(620px 380px at 14% 85%, rgba(138,180,248,0.18) 0%, transparent 60%), #15171b',
              color: '#f8fafc',
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            <div className="grid-lines pointer-events-none" aria-hidden="true" />

            {/* Ambient Concentric Radar Orbit */}
            <svg
              viewBox="0 0 360 360"
              className="pointer-events-none absolute -right-14 -top-14 w-[340px] h-[340px] opacity-30 flo-spin-slow"
              aria-hidden="true"
            >
              <circle cx="180" cy="180" r="150" fill="none" stroke="#8ab4f8" strokeWidth="1" strokeDasharray="6 10" />
              <circle cx="180" cy="180" r="110" fill="none" stroke="#b9e458" strokeWidth="1.5" strokeDasharray="38 22" />
              <circle cx="180" cy="180" r="68" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
            </svg>

            {/* Top Interactive Stage Switcher & Forecast Readout */}
            <div className="relative z-10 flex items-center justify-between gap-3 flex-wrap pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
              <div className="flex items-center gap-1.5 flex-wrap">
                {previewDeals.map((d, idx) => {
                  const active = idx === stageIdx;
                  return (
                    <button
                      key={d.stage}
                      type="button"
                      onClick={() => {
                        setAutoPlay(false);
                        setStageIdx(idx);
                      }}
                      className="px-2.5 py-1 rounded-lg text-[11.5px] font-semibold transition-colors whitespace-nowrap"
                      style={{
                        background: active ? '#b9e458' : 'rgba(255,255,255,0.07)',
                        color: active ? '#142006' : '#cbd5e1',
                      }}
                    >
                      {d.stage}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setAutoPlay((p) => !p)}
                  aria-label={autoPlay ? 'Pause stage cycle' : 'Play stage cycle'}
                  className="w-7 h-7 rounded-lg grid place-items-center transition-colors"
                  style={{ background: 'rgba(255,255,255,0.08)', color: '#f8fafc' }}
                >
                  {autoPlay ? <Pause size={12} /> : <Play size={12} />}
                </button>
              </div>

              <div className="text-right">
                <span className="text-[11px] block" style={{ color: '#9ca3af' }}>Weighted Forecast</span>
                <span className="text-[22px] font-bold mono leading-none" style={{ fontFamily: 'var(--display)', color: '#b9e458' }}>
                  {inr(Math.round(currentDeal.value * currentDeal.prob))}
                </span>
              </div>
            </div>

            {/* Center: Animated 3-Node Revenue Flow Circuit + Floating Deal Spotlight */}
            <div className="relative z-10 my-5 space-y-4">
              {/* 3-Node Circuit Diagram */}
              <div className="grid grid-cols-3 gap-2.5 items-center relative">
                <div className="rounded-xl px-3 py-2.5 flo-float-slow" style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(185,228,88,0.35)' }}>
                  <div className="flex items-center justify-between text-[11px]">
                    <FileSpreadsheet size={14} style={{ color: '#b9e458' }} />
                    <span className="mono font-bold" style={{ color: '#b9e458' }}>.XLSX</span>
                  </div>
                  <div className="text-[12.5px] font-semibold mt-1">Excel Leads</div>
                  <div className="text-[10.5px] mono" style={{ color: '#9ca3af' }}>500 rows mapped</div>
                </div>

                <div className="rounded-xl px-3 py-2.5" style={{ background: 'rgba(138,180,248,0.14)', border: '1px solid rgba(138,180,248,0.45)' }}>
                  <div className="flex items-center justify-between text-[11px]">
                    <Layers size={14} style={{ color: '#8ab4f8' }} />
                    <span className="mono font-bold" style={{ color: '#8ab4f8' }}>{Math.round(currentDeal.prob * 100)}% PROB</span>
                  </div>
                  <div className="text-[12.5px] font-semibold mt-1">{currentDeal.stage}</div>
                  <div className="text-[10.5px] mono" style={{ color: '#cbd5e1' }}>Live Kanban</div>
                </div>

                <div className="rounded-xl px-3 py-2.5 flo-float-reverse" style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(246,204,70,0.35)' }}>
                  <div className="flex items-center justify-between text-[11px]">
                    <Receipt size={14} style={{ color: '#f6cc46' }} />
                    <span className="mono font-bold" style={{ color: '#f6cc46' }}>18% GST</span>
                  </div>
                  <div className="text-[12.5px] font-semibold mt-1">Tax Invoice</div>
                  <div className="text-[10.5px] mono" style={{ color: '#9ca3af' }}>CGST + SGST</div>
                </div>
              </div>

              {/* Animated Kinetic Signal Rail */}
              <div className="relative h-5 rounded-full overflow-hidden flex items-center px-2" style={{ background: 'rgba(0,0,0,0.36)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div className="w-full h-[1px]" style={{ background: 'rgba(255,255,255,0.14)' }} />
                <span className="flo-rail-travel absolute left-2 px-2 py-0.5 rounded text-[9.5px] font-bold mono" style={{ background: '#b9e458', color: '#142006' }}>
                  LEAD → QUOTE
                </span>
                <span className="flo-rail-travel absolute left-2 px-2 py-0.5 rounded text-[9.5px] font-bold mono" style={{ background: '#8ab4f8', color: '#111316', animationDelay: '1.8s' }}>
                  WON → GST
                </span>
              </div>

              {/* Floating Active Deal Card + Live Wave Equalizer */}
              <div
                key={`hero-card-${stageIdx}`}
                className="relative rounded-2xl p-4 sm:p-5 overflow-hidden flo-enter"
                style={{
                  background: '#b3cefc',
                  color: '#181a1e',
                  boxShadow: '0 22px 46px -18px rgba(0,0,0,0.65)',
                }}
              >
                <div
                  className="flo-sweep-x pointer-events-none absolute inset-y-0 w-24"
                  style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.42), transparent)' }}
                  aria-hidden="true"
                />
                <div className="relative flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={currentDeal.tagCls}>{currentDeal.tag}</span>
                      <span className="mono text-[11px] font-semibold" style={{ color: '#2b3240' }}>
                        Closing {currentDeal.date}
                      </span>
                    </div>
                    <div className="mt-2 text-[19px] font-bold tracking-tight truncate" style={{ fontFamily: 'var(--display)' }}>
                      {currentDeal.company}
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <Avatar name={currentDeal.owner} size={24} />
                      <span className="text-[12px] font-semibold">{currentDeal.owner}</span>
                      <span className="text-[11px]" style={{ color: '#394254' }}>· {currentDeal.role}</span>
                    </div>
                  </div>

                  {/* Deal Value + Animated Equalizer Bars */}
                  <div className="text-right shrink-0 flex flex-col items-end justify-between gap-2.5">
                    <div className="mono text-[18px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                      {inr(currentDeal.value)}
                    </div>
                    <div className="flex items-end gap-1 h-9 px-2 py-1 rounded-xl" style={{ background: '#181a1e' }} aria-hidden="true">
                      {currentDeal.bars.map((h, i) => (
                        <span
                          key={`${stageIdx}-${i}`}
                          className="w-1.5 rounded-sm flo-wave-bar"
                          style={{
                            height: `${Math.max(12, h * 0.28)}px`,
                            background: i >= 5 ? '#b9e458' : '#8ab4f8',
                            animationDelay: `${i * 160}ms`,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Stage Conversion Bar */}
            <div className="relative z-10 grid grid-cols-4 gap-2 pt-3" style={{ borderTop: '1px solid rgba(255,255,255,0.1)' }}>
              {previewDeals.map((d, idx) => {
                const reached = idx <= stageIdx;
                return (
                  <div key={d.stage} className="space-y-1">
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.12)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: '100%',
                          background: idx === stageIdx ? '#b9e458' : '#8ab4f8',
                          transform: reached ? 'scaleX(1)' : 'scaleX(0)',
                          transformOrigin: 'left center',
                          transition: 'transform 340ms cubic-bezier(0.16, 1, 0.3, 1)',
                        }}
                      />
                    </div>
                    <div className="text-[10.5px] mono flex justify-between" style={{ color: idx === stageIdx ? '#ffffff' : '#9ca3af' }}>
                      <span>{d.stage}</span>
                      <span>{Math.round(d.prob * 100)}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Kinetic Proof Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8 flo-enter-delay-2">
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
