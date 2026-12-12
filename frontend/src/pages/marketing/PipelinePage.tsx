import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Calendar, MessageSquare, Paperclip, RotateCcw,
} from 'lucide-react';
import { MarketingLayout } from '@/components/marketing/MarketingLayout';
import { Avatar } from '@/components/ui/Primitives';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { inr, inrShort } from '@/lib/format';

const STAGES = [
  { id: 'Contacted', label: 'Contacted', prob: 0.2, accent: '#b9e458', count: 16 },
  { id: 'Proposal', label: 'Proposal', prob: 0.45, accent: '#8ab4f8', count: 18 },
  { id: 'Negotiation', label: 'Negotiation', prob: 0.75, accent: '#212327', count: 12 },
  { id: 'Closed', label: 'Deal Closed', prob: 1.0, accent: '#f6cc46', count: 12 },
];

const QUARTER_FUNNELS: Record<string, { quarter: string; velocityDays: number; winRate: string; bars: number[] }> = {
  Q1: { quarter: 'Q1 FY26', velocityDays: 29, winRate: '21%', bars: [52, 64, 58, 72, 68, 79] },
  Q2: { quarter: 'Q2 FY26', velocityDays: 24, winRate: '24%', bars: [60, 68, 74, 81, 86, 92] },
  Q3: { quarter: 'Q3 FY26', velocityDays: 21, winRate: '26%', bars: [65, 76, 80, 88, 91, 96] },
  Q4: { quarter: 'Q4 FY26', velocityDays: 18, winRate: '29%', bars: [70, 79, 85, 92, 95, 100] },
};

const MATRIX_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed'];
const MATRIX_HOURS = ['10 AM', '12 PM', '2 PM', '4 PM', '6 PM'];
const MATRIX_VALUES = [
  [2, 4, 3, 5, 4, 2, 1, 4, 5, 3],
  [3, 5, 4, 4, 5, 3, 2, 5, 4, 4],
  [4, 3, 5, 5, 4, 2, 1, 3, 5, 5],
  [5, 4, 4, 5, 3, 3, 2, 4, 4, 5],
  [2, 3, 4, 3, 2, 1, 1, 3, 4, 3],
];

const PIPELINE_MECHANICS = [
  {
    num: '01.',
    title: 'Weighted stage forecasting without manual spreadsheets',
    body: 'Every column carries a calibrated close probability. Moving a deal card recalculates branch, regional, and consolidated quarterly forecasts instantaneously.',
    meta: 'Real-time probability weighting · Branch rollups',
  },
  {
    num: '02.',
    title: 'Stale-deal detection and follow-up cadence alerts',
    body: 'Deals sitting idle beyond stage SLA thresholds trigger automated follow-up reminders for the assigned account executive and sales director.',
    meta: 'Stage aging thresholds · Owner notifications',
  },
  {
    num: '03.',
    title: 'Direct quote and GST order conversion from the card',
    body: 'Generate a versioned commercial quotation straight from Negotiation without re-typing buyer GSTIN, billing address, or product line items.',
    meta: 'Zero re-entry · Linked commercial history',
  },
  {
    num: '04.',
    title: 'Role-scoped visibility across reps, managers, and leadership',
    body: 'Field reps see their active territory accounts while sales directors slice the entire board by rep, source, quarter, or expected close month.',
    meta: 'Multi-tenant RBAC · Audit-logged stage moves',
  },
];

export default function PipelinePage() {
  const { me } = useAuth();
  const [featuredStageIdx, setFeaturedStageIdx] = useState<number>(2);
  const [quarter, setQuarter] = useState<string>('Q4');
  const [selectedCell, setSelectedCell] = useState<{ dayIdx: number; hourIdx: number }>({ dayIdx: 3, hourIdx: 2 });
  const [stages, setStages] = useState(STAGES);
  const [liveDeals, setLiveDeals] = useState<Array<{
    company: string;
    value: number;
    owner: string;
    date: string;
    tag: string;
    tagCls: string;
  }>>([
    { company: 'Aster Manufacturing', value: 1450000, owner: 'Priya Menon', date: '18 May', tag: 'New lead', tagCls: 'kanban-tag kanban-tag-lime' },
    { company: 'BrightPath Logistics', value: 920000, owner: 'Arjun Nair', date: '24 May', tag: 'Returning', tagCls: 'kanban-tag kanban-tag-sky' },
    { company: 'NorthPeak Systems', value: 1180000, owner: 'Rohit Verma', date: '27 May', tag: 'Follow-up', tagCls: 'kanban-tag kanban-tag-amber' },
    { company: 'Greenline Retail', value: 1840000, owner: 'Kavita Iyer', date: '02 Jun', tag: 'Won deal', tagCls: 'kanban-tag kanban-tag-lime' },
  ]);

  useEffect(() => {
    let active = true;
    api<{
      data: {
        stages: Array<{
          stage: string;
          dealCount: number;
          company: string;
          value: number;
          owner: string;
          date: string;
          tag: string;
          tagCls: string;
        }>;
      };
    }>('/public/showcase')
      .then((res) => {
        if (!active || !res?.data?.stages || res.data.stages.length !== 4) return;
        setStages((prev) =>
          prev.map((s, idx) => ({
            ...s,
            count: res.data.stages[idx]?.dealCount ?? s.count,
          })),
        );
        setLiveDeals(
          res.data.stages.map((d) => ({
            company: d.company,
            value: d.value,
            owner: d.owner,
            date: d.date,
            tag: d.tag,
            tagCls: d.tagCls,
          })),
        );
      })
      .catch(() => {
        // Keep initial defaults if API is still warming
      });
    return () => {
      active = false;
    };
  }, []);

  const activeStage = stages[featuredStageIdx] ?? stages[0];
  const featuredValue = 2680000;
  const weightedValue = Math.round(featuredValue * activeStage.prob);
  const qData = QUARTER_FUNNELS[quarter];
  const selectedBurst = MATRIX_VALUES[selectedCell.hourIdx][selectedCell.dayIdx];

  return (
    <MarketingLayout>
      {/* Hero + Breadcrumb */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 pt-10 pb-8 flo-enter">
        <Link
          to="/welcome"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium mb-6 hover:underline underline-offset-4"
          style={{ color: 'var(--ink-soft)' }}
        >
          <ArrowLeft size={14} /> Back to overview
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-8 items-end">
          <div>
            <div className="text-[13px] font-medium mb-3" style={{ color: 'var(--ink-soft)' }}>
              Pipeline Architecture · Kanban Forecasting · Cadence Telemetry
            </div>
            <h1
              className="font-bold tracking-tight leading-[1.06]"
              style={{
                fontFamily: 'var(--display)',
                fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)',
                textWrap: 'balance',
              }}
            >
              Every deal in motion on one weighted Kanban board.
            </h1>
            <p className="mt-4 text-[16px] leading-relaxed max-w-[56ch]" style={{ color: 'var(--ink-soft)' }}>
              Inspect how Flo360 turns static opportunity lists into a live, drag-and-drop revenue board where stage shifts immediately update weighted pipeline and team activity heatmaps.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {[
              { value: '4 stages', label: 'Calibrated close probability' },
              { value: '18 days', label: 'Median cycle compression' },
              { value: '100%', label: 'Linked quote & order history' },
            ].map((stat) => (
              <div key={stat.label} className="card card-pad">
                <div className="text-[22px] font-bold mono" style={{ fontFamily: 'var(--display)' }}>
                  {stat.value}
                </div>
                <div className="text-[12px] muted mt-1">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Interactive Animated Pipeline Stage Simulator */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 py-6 flo-enter-delay-1">
        <div className="card card-pad">
          <div className="flex items-center justify-between gap-4 flex-wrap pb-5" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <h2 className="text-[20px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                Interactive Stage Transition Simulator
              </h2>
              <p className="text-[13px] muted mt-0.5">
                Advance or step back the priority opportunity below to watch live probability weighting and stage flow animate across the board.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                className="btn btn-sm"
                disabled={featuredStageIdx === 0}
                onClick={() => setFeaturedStageIdx((i) => Math.max(0, i - 1))}
              >
                <ArrowLeft size={13} /> Previous Stage
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={featuredStageIdx === stages.length - 1}
                onClick={() => setFeaturedStageIdx((i) => Math.min(stages.length - 1, i + 1))}
              >
                Advance Stage <ArrowRight size={13} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setFeaturedStageIdx(2)}
                title="Reset board"
              >
                <RotateCcw size={13} /> Reset
              </button>
            </div>
          </div>

          {/* Animated SVG Stage Connector Graphic */}
          <div className="mt-5 mb-4 px-2">
            <div className="relative flex items-center justify-between gap-2">
              <svg
                className="hidden md:block absolute left-8 right-8 top-1/2 -translate-y-1/2 h-3 w-[calc(100%-4rem)] pointer-events-none"
                viewBox="0 0 900 12"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <line x1="0" y1="6" x2="900" y2="6" stroke="var(--line-strong)" strokeWidth="2" strokeDasharray="6 6" />
                <line
                  x1="0"
                  y1="6"
                  x2={featuredStageIdx === 0 ? 40 : featuredStageIdx === 1 ? 300 : featuredStageIdx === 2 ? 600 : 900}
                  y2="6"
                  stroke="#4e80e6"
                  strokeWidth="3"
                  style={{ transition: 'all 320ms cubic-bezier(0.16, 1, 0.3, 1)' }}
                />
              </svg>

              {stages.map((stage, idx) => {
                const reached = idx <= featuredStageIdx;
                const isCurrent = idx === featuredStageIdx;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setFeaturedStageIdx(idx)}
                    className="relative z-10 flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-left transition-transform duration-200 hover:-translate-y-0.5"
                    style={{
                      background: isCurrent ? '#212327' : 'var(--surface-3)',
                      color: isCurrent ? '#ffffff' : 'var(--ink)',
                      border: `1px solid ${reached ? '#4e80e6' : 'var(--line)'}`,
                    }}
                  >
                    <span
                      className="w-6 h-6 rounded-full grid place-items-center text-[11.5px] font-bold mono shrink-0"
                      style={{
                        background: isCurrent ? '#b9e458' : reached ? '#4e80e6' : 'var(--surface)',
                        color: isCurrent ? '#1a2d08' : reached ? '#ffffff' : 'var(--ink-soft)',
                      }}
                    >
                      {idx + 1}
                    </span>
                    <div>
                      <div className="text-[12.5px] font-semibold whitespace-nowrap">{stage.label}</div>
                      <div className="text-[11px] mono" style={{ opacity: 0.78 }}>{Math.round(stage.prob * 100)}% prob.</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4-Column Interactive Board */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5 mt-4">
            {stages.map((stage, idx) => {
              const hasFeatured = idx === featuredStageIdx;
              const live = liveDeals[idx] ?? liveDeals[0];
              const staticDeal = {
                title: live.company,
                val: live.value,
                owner: live.owner,
                date: live.date,
                tag: live.tag,
                tagCls: live.tagCls,
              };

              return (
                <div
                  key={stage.id}
                  onClick={() => setFeaturedStageIdx(idx)}
                  className="rounded-2xl p-3.5 cursor-pointer transition-colors"
                  style={{
                    background: hasFeatured ? 'color-mix(in srgb, var(--accent-sky) 12%, var(--surface-3))' : 'var(--surface-3)',
                    border: `1px solid ${hasFeatured ? '#4e80e6' : 'var(--line)'}`,
                  }}
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[13.5px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                      {stage.label}
                    </span>
                    <span className="kanban-stage-count">{hasFeatured ? stage.count + 1 : stage.count}</span>
                  </div>

                  {hasFeatured ? (
                    <div
                      key={`featured-${featuredStageIdx}`}
                      className="rounded-xl p-4 flo-enter"
                      style={{
                        background: 'var(--accent-sky-card)',
                        border: '1px solid color-mix(in srgb, #4e80e6 35%, transparent)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="kanban-tag kanban-tag-dark">Priority Deal</span>
                        <span className="mono text-[12px] font-bold">{inr(featuredValue)}</span>
                      </div>
                      <div className="mt-2.5 text-[15px] font-bold" style={{ fontFamily: 'var(--display)' }}>
                        PulseWorks Health
                      </div>
                      <p className="mt-1 text-[12px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                        Enterprise CRM rollout, GST billing portal, and multi-branch SLA tracking.
                      </p>
                      <div className="mt-3 flex items-center gap-2">
                        <Avatar name="Neha Kulkarni" size={26} />
                        <div className="text-[11.5px] font-semibold">Neha Kulkarni</div>
                      </div>
                      <div className="mt-3 pt-2.5 flex items-center justify-between text-[11px] mono" style={{ borderTop: '1px solid rgba(30,32,36,0.1)' }}>
                        <span className="inline-flex items-center gap-1"><Calendar size={11} /> 29 May</span>
                        <span className="inline-flex items-center gap-2.5">
                          <span className="inline-flex items-center gap-1"><Paperclip size={11} /> 6</span>
                          <span className="inline-flex items-center gap-1"><MessageSquare size={11} /> 9</span>
                        </span>
                      </div>
                    </div>
                  ) : null}

                  <div
                    className={`rounded-xl p-3.5 ${hasFeatured ? 'mt-2.5' : ''}`}
                    style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={staticDeal.tagCls}>{staticDeal.tag}</span>
                      <span className="mono text-[11.5px] font-semibold muted">{inrShort(staticDeal.val)}</span>
                    </div>
                    <div className="mt-2 text-[14px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                      {staticDeal.title}
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] muted">
                      <span>{staticDeal.owner}</span>
                      <span className="mono">{staticDeal.date}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Weighted Calculation Strip */}
          <div
            className="mt-5 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center"
            style={{ background: '#212327', color: '#f8fafc' }}
          >
            <div>
              <div className="text-[11.5px]" style={{ color: '#9ca3af' }}>Selected Deal Stage</div>
              <div className="text-[18px] font-bold mt-0.5" style={{ fontFamily: 'var(--display)' }}>
                {activeStage.label} ({Math.round(activeStage.prob * 100)}% weighted)
              </div>
            </div>
            <div>
              <div className="text-[11.5px]" style={{ color: '#9ca3af' }}>Weighted Forecast Contribution</div>
              <div className="text-[22px] font-bold mono mt-0.5" style={{ color: '#b9e458', fontFamily: 'var(--display)' }}>
                {inr(weightedValue)}
              </div>
            </div>
            <div className="flex sm:justify-end">
              <Link
                to={me ? '/opportunities' : '/register'}
                className="btn h-10 px-4 text-[13px] font-semibold whitespace-nowrap"
                style={{ background: '#ffffff', color: '#181a1e', borderColor: '#ffffff' }}
              >
                Drag Real Deals in Live CRM <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Animated Velocity Bars + Interactive Cadence Matrix */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 py-8 flo-enter-delay-2">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Animated Quarterly Velocity Graph */}
          <div className="card card-pad flex flex-col justify-between">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <h3 className="text-[18px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                  Quarterly Conversion Velocity
                </h3>
                <p className="text-[12.5px] muted mt-0.5">Select a quarter to inspect stage-to-close velocity</p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: 'var(--surface-3)' }}>
                {Object.keys(QUARTER_FUNNELS).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuarter(q)}
                    className="px-2.5 py-1 rounded-lg text-[12px] font-semibold transition-colors"
                    style={{
                      background: quarter === q ? '#212327' : 'transparent',
                      color: quarter === q ? '#ffffff' : 'var(--ink-soft)',
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 grid grid-cols-6 gap-1.5 sm:gap-3 items-end h-44 px-1 sm:px-2">
              {qData.bars.map((val, idx) => (
                <div key={`${quarter}-${idx}`} className="flex flex-col items-center gap-2 h-full justify-end">
                  <div className="text-[11px] mono muted">{val}%</div>
                  <div className="w-full h-32 rounded-xl flex items-end p-1" style={{ background: 'var(--surface-3)' }}>
                    <div
                      className="w-full rounded-lg flo-bar-grow"
                      style={{
                        height: `${val}%`,
                        background: idx >= 4 ? '#b9e458' : '#8ab4f8',
                        animationDelay: `${idx * 45}ms`,
                      }}
                    />
                  </div>
                  <div className="text-[11px] mono muted">W{idx + 1}</div>
                </div>
              ))}
            </div>

            <div className="mt-5 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]" style={{ borderTop: '1px solid var(--line)' }}>
              <div>
                <div className="muted">Period</div>
                <div className="font-semibold mono mt-0.5">{qData.quarter}</div>
              </div>
              <div>
                <div className="muted">Median close time</div>
                <div className="font-semibold mono mt-0.5">{qData.velocityDays} days</div>
              </div>
              <div>
                <div className="muted">Lead-to-close rate</div>
                <div className="font-semibold mono mt-0.5">{qData.winRate}</div>
              </div>
            </div>
          </div>

          {/* Interactive Activity Cadence Matrix */}
          <div className="card card-pad flex flex-col justify-between min-w-0">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <h3 className="text-[18px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                  Interactive Rep Activity Heatmap
                </h3>
                <p className="text-[12.5px] muted mt-0.5">Click any block to inspect outbound call &amp; quote touchpoints</p>
              </div>
              <div className="text-left sm:text-right">
                <div className="text-[12px] muted">{MATRIX_DAYS[selectedCell.dayIdx]} · {MATRIX_HOURS[selectedCell.hourIdx]}</div>
                <div className="text-[16px] font-bold mono">{selectedBurst * 6} touchpoints</div>
              </div>
            </div>

            <div className="mt-5 overflow-x-auto pb-1">
              <div className="space-y-2 min-w-[380px]">
                {MATRIX_HOURS.map((hour, hIdx) => (
                  <div key={hour} className="grid grid-cols-[54px_1fr] gap-2 items-center">
                    <div className="text-[11px] mono muted">{hour}</div>
                    <div className="grid grid-cols-10 gap-1.5">
                      {MATRIX_VALUES[hIdx].map((level, dIdx) => {
                        const isSel = selectedCell.dayIdx === dIdx && selectedCell.hourIdx === hIdx;
                        const bg =
                          level === 5 ? '#4e80e6' :
                          level === 4 ? '#b9e458' :
                          level === 3 ? '#8ab4f8' :
                          level === 2 ? '#dce8fd' : '#ecece8';
                        return (
                          <button
                            key={dIdx}
                            type="button"
                            onClick={() => setSelectedCell({ dayIdx: dIdx, hourIdx: hIdx })}
                            aria-label={`${MATRIX_DAYS[dIdx]} at ${hour}: ${level * 6} touchpoints`}
                            className="h-7 rounded-md transition-transform duration-150 hover:scale-105"
                            style={{
                              background: bg,
                              outline: isSel ? '2px solid #212327' : 'none',
                              outlineOffset: '1px',
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div className="grid grid-cols-[54px_1fr] gap-2 pt-1">
                  <div />
                  <div className="grid grid-cols-10 gap-1.5 text-center text-[10.5px] mono muted">
                    {MATRIX_DAYS.map((d, i) => <span key={i}>{d}</span>)}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 flex flex-wrap items-center justify-between gap-2 text-[12px] muted" style={{ borderTop: '1px solid var(--line)' }}>
              <span>Touchpoints combine outbound calls, follow-up emails, and quotation revisions</span>
              <span className="mono font-semibold" style={{ color: 'var(--ink)' }}>Peak: 2 PM – 4 PM</span>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Mechanics Grid */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 py-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {PIPELINE_MECHANICS.map((item) => (
            <div key={item.num} className="card card-pad">
              <div className="text-[13px] font-semibold mono mb-2" style={{ color: 'var(--accent-sky-strong)' }}>
                {item.num}
              </div>
              <h3 className="text-[18px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                {item.title}
              </h3>
              <p className="mt-2 text-[13.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                {item.body}
              </p>
              <div className="mt-4 text-[12px] muted">{item.meta}</div>
            </div>
          ))}
        </div>

        <div className="mt-8 flex items-center justify-between gap-4 flex-wrap card card-pad">
          <div>
            <div className="text-[17px] font-bold" style={{ fontFamily: 'var(--display)' }}>
              Next: See how Excel lead imports &amp; GST billing connect to the board
            </div>
            <div className="text-[13px] muted mt-0.5">
              Explore column auto-mapping, intra/inter-state tax engines, and milestone handoff.
            </div>
          </div>
          <Link to="/explore/capabilities" className="btn btn-primary">
            Explore Capabilities <ArrowRight size={14} />
          </Link>
        </div>
      </section>
    </MarketingLayout>
  );
}
