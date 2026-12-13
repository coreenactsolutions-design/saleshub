import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Pause, Play } from 'lucide-react';
import { inrShort } from '@/lib/format';

export interface HeroMetrics {
  leadBatchLimit: number;
  totalLeads: number;
  activeDeals: number;
  weightedPipeline: number;
  gstInvoicesIssued: number;
  slaAdherencePct: number;
}

interface LifecycleStage {
  id: string;
  num: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  detail: string;
  route: string;
  routeLabel: string;
  accent: 'lime' | 'sky' | 'amber';
  cx: number;
  cy: number;
  trackPath: string;
  junction?: { x: number; y: number };
}

const STAGES: LifecycleStage[] = [
  {
    id: 'lead-capture',
    num: '01',
    shortLabel: 'Lead Capture',
    title: '01. Lead Capture',
    subtitle: 'Intake & deduplication',
    detail: 'Ingest 500-row .xlsx and .csv sheets with automatic duplicate checks and custom column mapping.',
    route: '/explore/capabilities',
    routeLabel: 'Inspect ingestion',
    accent: 'lime',
    cx: 148,
    cy: 184,
    trackPath: 'M 192 184 L 316 184 L 372 240 L 372 344 L 468 344',
    junction: { x: 372, y: 240 },
  },
  {
    id: 'qualification',
    num: '02',
    shortLabel: 'Qualification',
    title: '02. Qualification',
    subtitle: 'Scoring & territory routing',
    detail: 'Score every prospect on BANT criteria and route qualified leads automatically to branch owners.',
    route: '/explore/capabilities',
    routeLabel: 'See scoring logic',
    accent: 'sky',
    cx: 214,
    cy: 416,
    trackPath: 'M 258 416 L 444 416',
  },
  {
    id: 'pipeline',
    num: '03',
    shortLabel: 'Pipeline',
    title: '03. Pipeline Stages',
    subtitle: 'Weighted Kanban & forecast',
    detail: 'Advance deals across Contacted, Proposal, Negotiation, and Closed with instant weighted forecasting.',
    route: '/explore/pipeline',
    routeLabel: 'Explore pipeline',
    accent: 'lime',
    cx: 158,
    cy: 646,
    trackPath: 'M 202 646 L 328 646 L 384 590 L 384 488 L 468 488',
    junction: { x: 384, y: 590 },
  },
  {
    id: 'approvals',
    num: '04',
    shortLabel: 'Approvals',
    title: '04. Approvals & Orders',
    subtitle: 'Commercial sign-off',
    detail: 'Enforce multi-tier discount thresholds and convert approved quotations cleanly into sales orders.',
    route: '/explore/capabilities',
    routeLabel: 'View governance',
    accent: 'sky',
    cx: 1292,
    cy: 184,
    trackPath: 'M 972 344 L 1068 344 L 1124 288 L 1124 184 L 1248 184',
    junction: { x: 1124, y: 288 },
  },
  {
    id: 'gst-invoicing',
    num: '05',
    shortLabel: 'GST Invoicing',
    title: '05. GST Invoicing',
    subtitle: 'Tax splits & ageing',
    detail: 'Generate proforma and tax invoices with automatic CGST/SGST or IGST splits and live ageing ledgers.',
    route: '/explore/capabilities',
    routeLabel: 'Inspect GST billing',
    accent: 'amber',
    cx: 1226,
    cy: 416,
    trackPath: 'M 996 416 L 1182 416',
  },
  {
    id: 'delivery',
    num: '06',
    shortLabel: 'Delivery',
    title: '06. Delivery & SLA',
    subtitle: 'Go-live & renewals',
    detail: 'Hand won deals straight into milestone projects, customer portals, and SLA-monitored support desks.',
    route: '/explore/impact',
    routeLabel: 'See customer impact',
    accent: 'amber',
    cx: 1282,
    cy: 646,
    trackPath: 'M 972 488 L 1056 488 L 1112 544 L 1112 646 L 1238 646',
    junction: { x: 1112, y: 544 },
  },
];

function getStageMetric(stageId: string, metrics: HeroMetrics): { value: string; caption: string } {
  switch (stageId) {
    case 'lead-capture':
      return {
        value: metrics.totalLeads > 0 ? `${metrics.totalLeads} live leads` : `${metrics.leadBatchLimit} rows / batch`,
        caption: 'Transactional .xlsx import',
      };
    case 'qualification':
      return {
        value: 'BANT 0–100',
        caption: 'Auto branch assignment',
      };
    case 'pipeline':
      return {
        value: metrics.weightedPipeline > 0 ? inrShort(metrics.weightedPipeline) : '38% faster',
        caption: metrics.activeDeals > 0 ? `${metrics.activeDeals} active deals` : 'Weighted forecast',
      };
    case 'approvals':
      return {
        value: 'Multi-tier',
        caption: 'Discount & order rules',
      };
    case 'gst-invoicing':
      return {
        value: metrics.gstInvoicesIssued > 0 ? `${metrics.gstInvoicesIssued} invoices` : '100% GST',
        caption: 'CGST · SGST · IGST split',
      };
    case 'delivery':
    default:
      return {
        value: `${metrics.slaAdherencePct}% SLA`,
        caption: 'Portal & milestone sync',
      };
  }
}

export function HeroLifecycleBlueprint({
  isAuthenticated,
  isDark,
  metrics,
  startingPrice = 399,
}: {
  isAuthenticated: boolean;
  isDark: boolean;
  metrics: HeroMetrics;
  startingPrice?: number;
}) {
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [autoCycle, setAutoCycle] = useState<boolean>(true);

  useEffect(() => {
    if (!autoCycle) return;
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % STAGES.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [autoCycle]);

  const activeStage = STAGES[activeIdx] ?? STAGES[0];
  const activeMetric = getStageMetric(activeStage.id, metrics);

  const strokeMain = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(30,32,36,0.13)';
  const strokeSoft = isDark ? 'rgba(255,255,255,0.065)' : 'rgba(30,32,36,0.065)';
  const nodeFill = isDark ? '#181b20' : '#ffffff';
  const nodeFillAlt = isDark ? '#20242b' : '#f5f5f2';
  const labelColor = isDark ? 'rgba(241,243,245,0.72)' : 'rgba(30,32,36,0.72)';
  const subLabelColor = isDark ? 'rgba(139,145,157,0.7)' : 'rgba(78,82,90,0.62)';

  const palette = {
    lime: isDark ? '#b9e458' : '#659418',
    sky: isDark ? '#8ab4f8' : '#4e80e6',
    amber: isDark ? '#f6cc46' : '#c28b00',
  };

  const selectStage = (idx: number) => {
    setAutoCycle(false);
    setActiveIdx(idx);
  };

  return (
    <section
      id="top"
      className="relative w-full overflow-hidden flex flex-col justify-center min-h-0 lg:min-h-[calc(100vh-84px)] py-8 sm:py-12 lg:py-14"
    >
      {/* Full-Viewport Geometric Blueprint Layer */}
      <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="login-geo-grid" />

        <svg
          viewBox="0 0 1440 860"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 h-full w-full opacity-75 lg:opacity-100"
        >
          <defs>
            <radialGradient id="heroHubGlow" cx="50%" cy="48%" r="48%">
              <stop offset="0%" stopColor={palette.sky} stopOpacity={isDark ? '0.18' : '0.13'} />
              <stop offset="52%" stopColor={palette.lime} stopOpacity={isDark ? '0.08' : '0.06'} />
              <stop offset="100%" stopColor={palette.sky} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="heroNodeAura" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={palette[activeStage.accent]} stopOpacity={isDark ? '0.32' : '0.22'} />
              <stop offset="100%" stopColor={palette[activeStage.accent]} stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Central atmospheric focus field */}
          <circle cx="720" cy="416" r="415" fill="url(#heroHubGlow)" />

          {/* Concentric precision architectural rings around central hero focal area */}
          <circle cx="720" cy="416" r="294" fill="none" stroke={strokeSoft} strokeWidth="1" />
          <circle
            cx="720"
            cy="416"
            r="358"
            fill="none"
            stroke={strokeMain}
            strokeWidth="1"
            strokeDasharray="6 10"
            className="flo-spin-slow"
            style={{ transformOrigin: '720px 416px' }}
          />
          <circle cx="720" cy="416" r="434" fill="none" stroke={strokeSoft} strokeWidth="1" />

          {/* Wide desktop flank schematics, circuit tracks & interactive nodes */}
          <g className="hidden lg:block">
            {/* Cardinal compass ticks on central ring */}
            <g stroke={strokeMain} strokeWidth="1.25">
              <line x1="720" y1="48" x2="720" y2="66" />
              <line x1="720" y1="766" x2="720" y2="784" />
              <line x1="352" y1="416" x2="370" y2="416" />
              <line x1="1070" y1="416" x2="1088" y2="416" />
            </g>

            {/* Architectural diagonal construction rays */}
            <line x1="0" y1="92" x2="430" y2="306" stroke={strokeSoft} strokeWidth="1" />
            <line x1="1440" y1="92" x2="1010" y2="306" stroke={strokeSoft} strokeWidth="1" />
            <line x1="0" y1="744" x2="430" y2="528" stroke={strokeSoft} strokeWidth="1" />
            <line x1="1440" y1="744" x2="1010" y2="528" stroke={strokeSoft} strokeWidth="1" />

            {/* Sweeping retention & expansion feedback arc connecting Delivery back to Lead Capture */}
            <path
              d="M 1282 706 C 1040 832, 400 832, 158 706"
              fill="none"
              stroke={strokeSoft}
              strokeWidth="1.25"
              strokeDasharray="5 8"
            />
            <path
              d="M 1282 706 C 1040 832, 400 832, 158 706"
              fill="none"
              stroke={palette.amber}
              strokeOpacity="0.45"
              strokeWidth="1.6"
              strokeDasharray="10 150"
              strokeLinecap="round"
              className="flo-geo-flow-slow"
            />

            {/* Circuit tracks for all 6 CRM lifecycle stages */}
            {STAGES.map((stage, idx) => {
              const isActive = idx === activeIdx;
              const accentHex = palette[stage.accent];
              return (
                <g key={stage.id}>
                  <path
                    d={stage.trackPath}
                    fill="none"
                    stroke={isActive ? accentHex : strokeMain}
                    strokeOpacity={isActive ? 0.55 : 1}
                    strokeWidth={isActive ? 2 : 1.4}
                    style={{ transition: 'stroke 220ms ease, stroke-opacity 220ms ease' }}
                  />
                  <path
                    d={stage.trackPath}
                    fill="none"
                    stroke={accentHex}
                    strokeWidth={isActive ? 2.6 : 1.75}
                    strokeOpacity={isActive ? 0.95 : 0.45}
                    strokeDasharray={isActive ? '18 142' : '8 152'}
                    strokeLinecap="round"
                    className={idx % 2 === 0 ? 'flo-geo-flow' : 'flo-geo-flow-slow'}
                  />
                  {stage.junction ? (
                    <g transform={`translate(${stage.junction.x}, ${stage.junction.y}) rotate(45)`}>
                      <rect
                        x="-5.5"
                        y="-5.5"
                        width="11"
                        height="11"
                        fill={isActive ? accentHex : nodeFill}
                        stroke={accentHex}
                        strokeWidth="1.6"
                        style={{ transition: 'fill 200ms ease' }}
                      />
                    </g>
                  ) : null}
                </g>
              );
            })}

            {/* Highlighted aura behind the active node */}
            <circle cx={activeStage.cx} cy={activeStage.cy} r="78" fill="url(#heroNodeAura)" />

            {/* Interactive 6-Stage Geometric Nodes (visible on wide desktop flanks) */}
            {STAGES.map((stage, idx) => {
              const isActive = idx === activeIdx;
              const accentHex = palette[stage.accent];
              const outerStroke = isActive ? accentHex : strokeMain;
              const outerWidth = isActive ? 2.2 : 1.5;

              return (
                <g
                  key={`node-${stage.id}`}
                  transform={`translate(${stage.cx}, ${stage.cy})`}
                  onClick={() => selectStage(idx)}
                  className="cursor-pointer pointer-events-auto"
                  role="button"
                  tabIndex={-1}
                >
                  {/* Node Geometry per Lifecycle Stage */}
                  {stage.id === 'lead-capture' && (
                    <>
                      <polygon
                        points="0,-48 44,-24 44,24 0,48 -44,24 -44,-24"
                        fill={nodeFill}
                        stroke={outerStroke}
                        strokeWidth={outerWidth}
                      />
                      <polygon
                        points="-19,-15 19,-15 7,3 7,18 -7,12 -7,3"
                        fill={nodeFillAlt}
                        stroke={accentHex}
                        strokeWidth="1.9"
                        strokeLinejoin="round"
                      />
                      <circle cx="-13" cy="-24" r="2.5" fill={palette.lime} />
                      <circle cx="0" cy="-27" r="2.5" fill={palette.sky} />
                      <circle cx="13" cy="-24" r="2.5" fill={palette.amber} />
                    </>
                  )}

                  {stage.id === 'qualification' && (
                    <>
                      <rect
                        x="-45"
                        y="-45"
                        width="90"
                        height="90"
                        rx="18"
                        fill={nodeFill}
                        stroke={outerStroke}
                        strokeWidth={outerWidth}
                      />
                      <rect x="-23" y="4" width="11" height="19" rx="2.5" fill={strokeMain} />
                      <rect x="-5.5" y="-9" width="11" height="32" rx="2.5" fill={palette.sky} opacity="0.88" />
                      <rect x="12" y="-22" width="11" height="45" rx="2.5" fill={palette.lime} opacity="0.92" />
                    </>
                  )}

                  {stage.id === 'pipeline' && (
                    <>
                      <rect
                        x="-46"
                        y="-42"
                        width="92"
                        height="84"
                        rx="18"
                        fill={nodeFill}
                        stroke={outerStroke}
                        strokeWidth={outerWidth}
                      />
                      <rect x="-30" y="-21" width="17" height="42" rx="4" fill={nodeFillAlt} stroke={strokeMain} strokeWidth="1.2" />
                      <rect x="-8.5" y="-21" width="17" height="30" rx="4" fill={palette.sky} opacity="0.28" stroke={palette.sky} strokeWidth="1.4" />
                      <rect x="13" y="-21" width="17" height="20" rx="4" fill={palette.lime} opacity="0.34" stroke={palette.lime} strokeWidth="1.4" />
                    </>
                  )}

                  {stage.id === 'approvals' && (
                    <>
                      <polygon
                        points="-20,-46 20,-46 46,-20 46,20 20,46 -20,46 -46,20 -46,-20"
                        fill={nodeFill}
                        stroke={outerStroke}
                        strokeWidth={outerWidth}
                      />
                      <polyline
                        points="-15,1 -3,13 17,-12"
                        fill="none"
                        stroke={accentHex}
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  )}

                  {stage.id === 'gst-invoicing' && (
                    <>
                      <rect
                        x="-45"
                        y="-45"
                        width="90"
                        height="90"
                        rx="18"
                        fill={nodeFill}
                        stroke={outerStroke}
                        strokeWidth={outerWidth}
                      />
                      <rect x="-23" y="-23" width="46" height="11" rx="3" fill={palette.sky} opacity="0.24" stroke={palette.sky} strokeWidth="1.3" />
                      <line x1="-23" y1="0" x2="23" y2="0" stroke={strokeMain} strokeWidth="1.6" />
                      <line x1="-23" y1="10" x2="8" y2="10" stroke={strokeMain} strokeWidth="1.6" />
                      <line x1="-23" y1="21" x2="23" y2="21" stroke={palette.amber} strokeWidth="2" />
                    </>
                  )}

                  {stage.id === 'delivery' && (
                    <>
                      <polygon
                        points="0,-46 46,0 0,46 -46,0"
                        fill={nodeFill}
                        stroke={outerStroke}
                        strokeWidth={outerWidth}
                      />
                      <circle cx="0" cy="0" r="15" fill="none" stroke={palette.amber} strokeWidth="2" strokeDasharray="26 8" />
                      <circle cx="0" cy="0" r="5.5" fill={palette.lime} />
                    </>
                  )}

                  <text
                    x="0"
                    y="69"
                    textAnchor="middle"
                    fill={isActive ? (isDark ? '#f8fafc' : '#111316') : labelColor}
                    fontSize="12.5"
                    fontWeight={isActive ? '700' : '600'}
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {stage.title}
                  </text>
                  <text
                    x="0"
                    y="85"
                    textAnchor="middle"
                    fill={subLabelColor}
                    fontSize="10.5"
                    fontFamily="DM Sans, sans-serif"
                  >
                    {stage.subtitle}
                  </text>
                </g>
              );
            })}

            {/* Precision architectural corner registration marks */}
            <g stroke={strokeMain} strokeWidth="1.35" fill="none">
              <path d="M 32 50 L 32 32 L 50 32" />
              <path d="M 1408 50 L 1408 32 L 1390 32" />
              <path d="M 32 810 L 32 828 L 50 828" />
              <path d="M 1408 810 L 1408 828 L 1390 828" />
            </g>
          </g>
        </svg>
      </div>

      {/* Centered Hero Focal Stage */}
      <div className="relative z-10 w-full min-w-0 max-w-[780px] mx-auto px-4 sm:px-6 text-center flex flex-col items-center">
        <div
          className="text-[11.5px] sm:text-[13px] leading-snug font-medium mb-3 sm:mb-4 max-w-[36ch] sm:max-w-none flo-enter"
          style={{ color: 'var(--ink-soft)' }}
        >
          flo360 · AI-Powered CRM &amp; Business Operations Platform · Powered by flo
        </div>

        <h1
          className="font-bold tracking-[-0.03em] leading-[1.08] sm:leading-[1.03] flo-enter"
          style={{
            fontFamily: 'var(--display)',
            fontSize: 'clamp(1.85rem, 5.2vw, 4.1rem)',
            textWrap: 'balance',
          }}
        >
          More than a CRM. Your AI-powered business operating platform.
        </h1>

        <p
          className="mt-3.5 sm:mt-5 text-[14.5px] sm:text-[17px] leading-relaxed max-w-[56ch] flo-enter-delay-1"
          style={{ color: 'var(--ink-soft)' }}
        >
          Unify leads, weighted pipeline, GST invoicing, delivery projects, and support with flo — embedded AI that scores intent, forecasts revenue, drafts outreach, and executes human-approved CRM actions.
        </p>

        {/* Primary CTA + Secondary Text Link */}
        <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-6 w-full sm:w-auto flo-enter-delay-1">
          <Link
            to={isAuthenticated ? '/flo' : '/register?plan=growth&billing=annual'}
            className="btn btn-primary w-full sm:w-auto h-11 sm:h-12 px-5 sm:px-7 text-[14px] sm:text-[14.5px] whitespace-nowrap shrink-0"
          >
            {isAuthenticated ? 'Open flo AI Command Centre' : 'Start 14-Day Free Trial'} <ArrowRight size={15} />
          </Link>
          <Link
            to="/pricing"
            className="text-[13.5px] sm:text-[14px] font-semibold hover:underline underline-offset-4 whitespace-nowrap shrink-0 py-1 sm:py-0 tabular-nums"
            style={{ color: 'var(--ink)' }}
          >
            Plans from ₹{startingPrice.toLocaleString('en-IN')}/user/mo
          </Link>
        </div>

        <div className="mt-3 text-[12px] sm:text-[12.5px] flo-enter-delay-1" style={{ color: 'var(--ink-soft)' }}>
          14-day free trial · No credit card required · GST-ready Indian CRM
        </div>

        {/* Interactive 6-Stage Lifecycle Blueprint Controller Dock */}
        <div className="mt-7 sm:mt-10 w-full min-w-0 max-w-[740px] login-card-elevated p-3.5 sm:p-5 text-left flo-enter-delay-2">
          <div className="flex items-center justify-between gap-2 pb-3 sm:pb-3.5 min-w-0" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1 pb-0.5 [-webkit-overflow-scrolling:touch]">
              {STAGES.map((stage, idx) => {
                const active = idx === activeIdx;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => selectStage(idx)}
                    className="px-2.5 py-1.5 rounded-lg text-[11.5px] sm:text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0"
                    style={{
                      background: active ? 'var(--brand)' : 'transparent',
                      color: active ? (isDark ? '#14171c' : '#ffffff') : 'var(--ink-soft)',
                    }}
                  >
                    <span className="mono opacity-75 mr-1">{stage.num}</span>
                    {stage.shortLabel}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setAutoCycle((p) => !p)}
              aria-label={autoCycle ? 'Pause lifecycle cycle' : 'Play lifecycle cycle'}
              title={autoCycle ? 'Pause cycle' : 'Auto-cycle stages'}
              className="btn btn-ghost btn-sm btn-icon shrink-0"
              style={{ width: 32, height: 32 }}
            >
              {autoCycle ? <Pause size={13} /> : <Play size={13} />}
            </button>
          </div>

          {/* Active Stage Telemetry & Mechanism Readout */}
          <div
            key={activeStage.id}
            className="pt-3.5 sm:pt-4 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3.5 sm:gap-4 items-center flo-enter"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[14.5px] sm:text-[15px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                <span>{activeStage.title}</span>
                <span className="text-[12px] sm:text-[12.5px] font-normal muted">· {activeStage.subtitle}</span>
              </div>
              <p className="mt-1 text-[13px] sm:text-[13.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                {activeStage.detail}
              </p>
            </div>

            <div
              className="flex sm:flex-col items-center sm:items-end justify-between gap-2 w-full sm:w-auto shrink-0 pt-3 sm:pt-0 border-t sm:border-t-0 sm:pl-5 sm:border-l"
              style={{ borderColor: 'var(--line)' }}
            >
              <div className="min-w-0 sm:text-right">
                <div className="text-[17px] sm:text-[19px] font-bold mono leading-tight" style={{ fontFamily: 'var(--display)' }}>
                  {activeMetric.value}
                </div>
                <div className="text-[11px] sm:text-[11.5px] muted">{activeMetric.caption}</div>
              </div>
              <Link
                to={activeStage.route}
                className="inline-flex items-center gap-1 text-[12.5px] font-semibold hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                style={{ color: 'var(--accent-sky-strong)' }}
              >
                {activeStage.routeLabel} <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
