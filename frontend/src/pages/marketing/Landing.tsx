import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Database,
  FileSpreadsheet,
  Layers,
  Menu,
  Pause,
  Play,
  Receipt,
  ShieldCheck,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { inr, inrShort } from '@/lib/format';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { ServiceHubHeroCanvas } from '@/components/marketing/ServiceHubHeroCanvas';

type LandingView = 'home' | 'platform' | 'workflow' | 'industries' | 'integrations' | 'walkthrough';

const NAV_VIEWS: Array<{ id: Exclude<LandingView, 'home'>; label: string }> = [
  { id: 'platform', label: 'Platform' },
  { id: 'workflow', label: 'Workflow' },
  { id: 'industries', label: 'Industries' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'walkthrough', label: 'Walkthrough' },
];

const EXPLORATION_CARDS: Array<{
  id: Exclude<LandingView, 'home' | 'walkthrough'>;
  index: string;
  title: string;
  summary: string;
}> = [
  {
    id: 'platform',
    index: '01',
    title: 'Platform Modules',
    summary: '500-row Excel intake, weighted Kanban pipeline, GST invoicing, and SLA client portal.',
  },
  {
    id: 'workflow',
    index: '02',
    title: '6-Stage Workflow',
    summary: 'Lead ingestion, BANT scoring, quote approvals, CGST/SGST splits, and delivery handoff.',
  },
  {
    id: 'industries',
    index: '03',
    title: 'Industry Playbooks',
    summary: 'Configured models for industrial manufacturing, B2B distribution, IT MSPs, and services.',
  },
  {
    id: 'integrations',
    index: '04',
    title: 'Open Integrations',
    summary: 'Run standalone in days or connect Excel, Google Sheets, GST ledgers, and REST webhooks.',
  },
];

const PLATFORM_MODULES = [
  {
    id: 'leads',
    indexLabel: '01',
    tabLabel: 'Excel & Lead Desk',
    shortDesc: '500-row .xlsx ingestion and automated BANT routing',
    eyebrow: 'Omnichannel Lead Intake',
    roles: 'Sales Operations · SDR Manager · Branch Lead',
    title: 'Capture and route 500-row lead sheets with zero manual cleanup',
    summary:
      'Bring Excel spreadsheets, Google Sheets, web inquiries, and partner deal registrations into one deduplicated lead desk. Every prospect receives an automated BANT score and territory assignment instantly.',
    capabilities: [
      'Transactional 500-row .xlsx and .csv upload with column auto-mapping',
      'Instant duplicate detection across email, phone, and company GSTIN',
      'Rule-based territory routing across branches and sales reps',
      'One-click conversion from qualified lead to weighted opportunity',
    ],
    metricValue: '-42%',
    metricLabel: 'Reduction in lead response latency across regional branches',
    appRoute: '/leads',
  },
  {
    id: 'pipeline',
    indexLabel: '02',
    tabLabel: 'Pipeline & Quotations',
    shortDesc: 'Weighted Kanban forecasting and versioned quotes',
    eyebrow: 'Commercial Deal Governance',
    roles: 'Account Executive · Sales Director · Approver',
    title: 'Forecast quarterly revenue and govern discount approvals cleanly',
    summary:
      'Manage every opportunity across Contacted, Proposal, Negotiation, and Closed stages while generating versioned quotations directly from your HSN/SAC product rate cards.',
    capabilities: [
      'Probability-weighted stage forecasting updated on every Kanban move',
      'Multi-tier discount approval rules enforced before quote release',
      'Revision history tracking with instant Sales Order conversion',
      'Daily rep activity cadence heatmaps and stale-deal escalation alerts',
    ],
    metricValue: '2.4x',
    metricLabel: 'Faster quotation turnaround from inquiry to signed approval',
    appRoute: '/opportunities',
  },
  {
    id: 'gst',
    indexLabel: '03',
    tabLabel: 'GST Billing & Ledger',
    shortDesc: 'Automated CGST/SGST/IGST tax invoices and ageing',
    eyebrow: 'Commercial Finance & Compliance',
    roles: 'Finance Controller · Billing Lead · Operations',
    title: 'Turn approved quotations into GST-compliant tax invoices in one click',
    summary:
      'Eliminate manual re-keying between sales and accounting. Flo360 automatically calculates intra-state CGST+SGST or inter-state IGST tax splits and tracks partial payments across ageing buckets.',
    capabilities: [
      'Automatic intra-state (CGST/SGST) and inter-state (IGST) tax engine',
      '1:1 traceability from quotation line items to sales orders and invoices',
      'Partial payment reconciliation with 0–30 / 31–60 / 61–90+ ageing',
      'Printable GST tax invoice sheets with HSN summary & bank details',
    ],
    metricValue: '1:1',
    metricLabel: 'Audit trail between approved sales orders, tax splits, and cash',
    appRoute: '/invoices',
  },
  {
    id: 'delivery',
    indexLabel: '04',
    tabLabel: 'Delivery & Client Portal',
    shortDesc: 'Milestone projects, SLAs, and isolated customer portal',
    eyebrow: 'Post-Sale Delivery & Support',
    roles: 'Delivery Manager · Support Lead · Client Portal',
    title: 'Hand won deals straight to delivery teams and tenant-isolated portals',
    summary:
      'Preserve every commercial promise, SOW milestone, and support SLA entitlement after deal close. Give client stakeholders a dedicated portal for UAT sign-offs, invoices, and ticket tracking.',
    capabilities: [
      'Automatic milestone project creation on opportunity close',
      'Business-hour SLA clocks on support tickets with escalation queues',
      'Role-scoped customer portal for invoices, UAT, and ticket updates',
      'Embedded flo AI copilot for briefs, risk radar, and follow-up drafts',
    ],
    metricValue: '98.4%',
    metricLabel: 'On-time SLA adherence across post-sale delivery engagements',
    appRoute: '/projects',
  },
];

const WORKFLOW_STAGES = [
  {
    id: 'intake',
    label: '01. Excel Intake',
    metric: '500 Rows / Batch',
    title: 'Bulk spreadsheet upload with instant validation',
    summary:
      'Drop regional .xlsx or .csv lead sheets. Flo360 checks duplicates, normalizes phone numbers and state codes, and commits valid records atomically.',
    gate: 'Duplicate & Schema Check',
  },
  {
    id: 'scoring',
    label: '02. BANT Routing',
    metric: '< 60s Assignment',
    title: 'Weighted lead scoring & territory dispatch',
    summary:
      'Leads are scored on Budget, Authority, Need, and Timeline before allocation rules route them to the right branch rep automatically.',
    gate: 'Territory SLA Timer',
  },
  {
    id: 'kanban',
    label: '03. Weighted Pipeline',
    metric: '4 Deal Stages',
    title: 'Stage velocity with real-time forecast recalculation',
    summary:
      'Reps progress opportunities across Contacted, Proposal, Negotiation, and Closed while directors inspect weighted branch revenue.',
    gate: 'Stale-Deal Follow-up Guard',
  },
  {
    id: 'approvals',
    label: '04. Quote Approvals',
    metric: 'Multi-Tier Matrix',
    title: 'Discount governance before commercial release',
    summary:
      'Versioned quotations exceeding standard discount thresholds automatically pause in the approval queue with full margin visibility.',
    gate: 'Margin & Discount Sign-off',
  },
  {
    id: 'invoicing',
    label: '05. GST Invoicing',
    metric: 'CGST · SGST · IGST',
    title: 'Zero-reentry tax billing & receivables ageing',
    summary:
      'Approved quotes convert straight into numbered tax invoices with HSN/SAC summaries, automated GST state splits, and payment tracking.',
    gate: 'GST State Code Verification',
  },
  {
    id: 'delivery',
    label: '06. Delivery & SLA',
    metric: '98.4% On-Time SLA',
    title: 'Implementation milestones & customer portal handoff',
    summary:
      'Signed contracts spin up project milestones and SLA-tracked support desks while client stakeholders track progress in an isolated portal.',
    gate: 'UAT & Portal Sign-off',
  },
];

const INDUSTRY_MODELS = [
  {
    id: 'manufacturing',
    name: 'Industrial Manufacturing',
    headline: 'Replace Friday branch spreadsheets with real-time plant quoting & GST billing.',
    detail:
      'Equip 50+ field reps and distributor managers with mobile-ready lead capture, custom bill-of-materials rate cards, and automated multi-plant IGST/CGST invoicing.',
    highlights: [
      'Territory routing across regional plants, dealers, and OEM accounts',
      'Multi-tier discount approvals for custom industrial machinery quotes',
      'Live receivables ageing linked directly to dispatch hold checks',
    ],
  },
  {
    id: 'distribution',
    name: 'B2B Distribution & Wholesale',
    headline: 'Accelerate repeat reorders, partner deal registration, and tax reconciliation.',
    detail:
      'Give regional hubs one unified catalog of HSN/SAC SKUs, partner channel protections, and instant invoice generation from approved sales orders.',
    highlights: [
      'Partner deal registration workflow with conflict protection',
      'Batch Excel order & lead ingestion with duplicate account merging',
      'Automated state-level CGST/SGST vs inter-state IGST calculation',
    ],
  },
  {
    id: 'services',
    name: 'IT & Managed Services',
    headline: 'Keep commercial SOW commitments connected to delivery milestones and SLAs.',
    detail:
      'Bridge the gap between pre-sales proposals and post-sale engineering delivery with shared project trackers, UAT checklists, and customer support SLAs.',
    highlights: [
      'Zero scope loss from negotiated quotation to project kickoff',
      'Customer portal access for ticket submission and milestone sign-off',
      'Embedded flo AI risk radar flagging overdue renewals and stalled deals',
    ],
  },
  {
    id: 'engineering',
    name: 'Engineering & Turnkey Projects',
    headline: 'Track complex multi-stage proposals through milestone billing and support.',
    detail:
      'Manage long-cycle enterprise bids, partial milestone invoices, and post-commissioning warranty support queues inside one tenant-isolated workspace.',
    highlights: [
      'Versioned commercial revisions with full margin audit history',
      'Partial payment tracking across progressive delivery milestones',
      'Dedicated warranty & SLA support queue tied to customer accounts',
    ],
  },
];

const INTEGRATIONS_LIST = [
  {
    icon: FileSpreadsheet,
    tag: 'Batch Ingestion',
    title: 'Excel (.xlsx / .csv) 500-Row Sync',
    desc: 'Drag and drop multi-column prospect sheets with live preview, custom column mapping, duplicate resolution, and BANT auto-scoring.',
  },
  {
    icon: Database,
    tag: 'Bidirectional Cloud',
    title: 'Google Sheets Two-Way Hub',
    desc: 'Connect Google Workspace spreadsheets to Flo360 entities with scheduled syncs, conflict review queues, and encrypted token storage.',
  },
  {
    icon: Receipt,
    tag: 'Tax Compliance',
    title: 'CGST · SGST · IGST Ledger Engine',
    desc: 'Automated place-of-supply detection based on buyer & supplier GST state codes, HSN tax tables, and printable PDF tax invoices.',
  },
  {
    icon: Workflow,
    tag: 'AI & Automation',
    title: 'flo Embedded AI & Approval Queue',
    desc: '8 role-scoped business agents draft outreach, surface churn or ageing risks, and propose CRM updates with mandatory human approval.',
  },
];

const CHAPTERS = [
  { id: 0, code: '01', label: 'Lead & Excel Desk' },
  { id: 1, code: '02', label: 'Weighted Pipeline' },
  { id: 2, code: '03', label: 'GST Invoicing' },
  { id: 3, code: '04', label: 'SLA Delivery' },
];

const VALID_VIEWS = new Set<LandingView>(['home', 'platform', 'workflow', 'industries', 'integrations', 'walkthrough']);

function getInitialView(): LandingView {
  if (typeof window === 'undefined') return 'home';
  const clean = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase() as LandingView;
  return VALID_VIEWS.has(clean) ? clean : 'home';
}

function SubViewHeader({
  crumb,
  title,
  subtitle,
  onBackHome,
  dark = false,
}: {
  crumb: string;
  title: string;
  subtitle: string;
  onBackHome: () => void;
  dark?: boolean;
}) {
  return (
    <section
      className={`border-b ${
        dark ? 'bg-[#090E1A] border-white/12 text-white' : 'bg-[#F6F8FB] border-[#E2E8F0] text-[#090E1A]'
      }`}
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-10 lg:py-14">
        <button
          type="button"
          onClick={onBackHome}
          className={`inline-flex items-center gap-1.5 text-xs font-semibold mb-5 cursor-pointer hover:underline ${
            dark ? 'text-[#38BDF8]' : 'text-[#0062D1]'
          }`}
        >
          <ArrowLeft size={14} /> Back to Overview
        </button>
        <div className="text-xs font-semibold mb-2 flex items-center gap-2">
          <span className={dark ? 'text-[#38BDF8]' : 'text-[#0062D1]'}>Flo360</span>
          <span aria-hidden="true" className={dark ? 'text-white/40' : 'text-[#94A3B8]'}>
            /
          </span>
          <span className={dark ? 'text-[#CBD5E1]' : 'text-[#52627A]'}>{crumb}</span>
        </div>
        <h1
          className="text-2xl sm:text-4xl font-bold tracking-tight leading-[1.15] max-w-3xl"
          style={{ fontFamily: '"Bricolage Grotesque", var(--display)', textWrap: 'balance' }}
        >
          {title}
        </h1>
        <p className={`mt-3 text-sm sm:text-base leading-relaxed max-w-2xl ${dark ? 'text-[#CBD5E1]' : 'text-[#52627A]'}`}>
          {subtitle}
        </p>
      </div>
    </section>
  );
}

export default function Landing() {
  const { me } = useAuth();
  const [view, setView] = useState<LandingView>(getInitialView);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [chapter, setChapter] = useState(0);
  const [playing, setPlaying] = useState(() =>
    typeof window === 'undefined' ? true : !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [logoFallback, setLogoFallback] = useState(false);

  // Interactive Platform & Workflow & Industry state
  const [platformTab, setPlatformTab] = useState(PLATFORM_MODULES[0].id);
  const [workflowTab, setWorkflowTab] = useState(WORKFLOW_STAGES[0].id);
  const [industryTab, setIndustryTab] = useState(INDUSTRY_MODELS[0].id);
  const [gstPreviewMode, setGstPreviewMode] = useState<'intra' | 'inter'>('intra');

  // Walkthrough / Demo form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [teamSize, setTeamSize] = useState('25-100');
  const [primaryFocus, setPrimaryFocus] = useState('Pipeline, Quotes & GST Invoicing');
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const [liveMetrics, setLiveMetrics] = useState({
    totalLeads: 148,
    activeDeals: 42,
    weightedPipeline: 4860000,
    gstInvoicesIssued: 94,
    slaAdherencePct: 98.4,
  });

  useEffect(() => {
    const onHash = () => {
      setView(getInitialView());
      setMobileOpen(false);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let active = true;
    api<{ data: { metrics: Partial<typeof liveMetrics> } }>('/public/showcase')
      .then((res) => {
        if (!active || !res?.data?.metrics) return;
        setLiveMetrics((prev) => ({
          totalLeads: res.data.metrics.totalLeads || prev.totalLeads,
          activeDeals: res.data.metrics.activeDeals || prev.activeDeals,
          weightedPipeline: res.data.metrics.weightedPipeline || prev.weightedPipeline,
          gstInvoicesIssued: res.data.metrics.gstInvoicesIssued || prev.gstInvoicesIssued,
          slaAdherencePct: res.data.metrics.slaAdherencePct || prev.slaAdherencePct,
        }));
      })
      .catch(() => {
        // Keep baseline preview metrics if backend is warming
      });
    return () => {
      active = false;
    };
  }, []);

  const navigateView = (next: LandingView) => {
    setView(next);
    setMobileOpen(false);
    if (typeof window !== 'undefined') {
      const targetHash = next === 'home' ? '#/' : `#/${next}`;
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', targetHash);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleWalkthroughSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!fullName.trim() || !organization.trim()) {
      setFormError('Please enter your full name and organization.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Please enter a valid work email address.');
      return;
    }
    if (password.length < 6) {
      setFormError('Please create a workspace password (minimum 6 characters).');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/register-demo', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim(),
          companyName: organization.trim(),
          teamSize,
          focusArea: primaryFocus,
          password,
          notes: notes.trim() || null,
        },
      });
      setSubmitted(true);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not submit walkthrough request.');
    } finally {
      setBusy(false);
    }
  };

  const activeModule = PLATFORM_MODULES.find((m) => m.id === platformTab) ?? PLATFORM_MODULES[0];
  const activeStage = WORKFLOW_STAGES.find((s) => s.id === workflowTab) ?? WORKFLOW_STAGES[0];
  const activeIndustry = INDUSTRY_MODELS.find((i) => i.id === industryTab) ?? INDUSTRY_MODELS[0];

  const baseAmt = 420000;
  const cgstAmt = gstPreviewMode === 'intra' ? Math.round(baseAmt * 0.09) : 0;
  const sgstAmt = gstPreviewMode === 'intra' ? Math.round(baseAmt * 0.09) : 0;
  const igstAmt = gstPreviewMode === 'inter' ? Math.round(baseAmt * 0.18) : 0;

  return (
    <div
      id="top"
      className="min-h-screen flex flex-col bg-[#FFFFFF] text-[#090E1A] overflow-x-clip [&_img.brand-logo-img]:!filter-none"
      style={{ fontFamily: '"Plus Jakarta Sans", var(--font)' }}
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E2E8F0]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 h-[72px] flex items-center justify-between gap-8">
          <a
            href="#/"
            onClick={(e) => {
              e.preventDefault();
              navigateView('home');
            }}
            aria-label="Flo360 Home"
            className="inline-flex items-center whitespace-nowrap shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0062D1]"
          >
            <BrandLogo height={30} />
          </a>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-sm font-medium text-[#334155]">
            {NAV_VIEWS.map((item) => {
              const active = view === item.id;
              return (
                <a
                  key={item.id}
                  href={`#/${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    navigateView(item.id);
                  }}
                  className={`transition-colors whitespace-nowrap shrink-0 underline-offset-8 ${
                    active ? 'text-[#0062D1] font-semibold underline decoration-2' : 'text-[#334155] hover:text-[#090E1A] hover:underline'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
            <Link
              to="/pricing"
              className="text-[#334155] hover:text-[#090E1A] hover:underline underline-offset-8 transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to={me ? '/' : '/login'}
              className="min-h-[40px] inline-flex items-center justify-center px-5 py-2 text-xs font-semibold text-white bg-[#090E1A] hover:bg-[#0062D1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0062D1] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {me ? 'Open Workspace' : 'Client Sign In'}
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
              className="md:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[#DCE3EE] text-[#090E1A] hover:bg-[#F6F8FB] cursor-pointer"
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {mobileOpen ? (
          <nav aria-label="Mobile navigation" className="md:hidden border-t border-[#E2E8F0] bg-white px-4 py-3 flex flex-col gap-1">
            <button
              type="button"
              onClick={() => navigateView('home')}
              className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                view === 'home' ? 'bg-[#EEF5FF] text-[#0062D1] font-semibold' : 'text-[#334155] hover:bg-[#F6F8FB]'
              }`}
            >
              Home
            </button>
            {NAV_VIEWS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateView(item.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                  view === item.id ? 'bg-[#EEF5FF] text-[#0062D1] font-semibold' : 'text-[#334155] hover:bg-[#F6F8FB]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <Link
              to="/pricing"
              onClick={() => setMobileOpen(false)}
              className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-[#334155] hover:bg-[#F6F8FB]"
            >
              Pricing
            </Link>
          </nav>
        ) : null}
      </header>

      <main className="flex-1">
        {/* HOME VIEW */}
        {view === 'home' ? (
          <section className="bg-[#F6F8FB]">
            {/* Knockout Animated Mesh Hero */}
            <div className="relative w-full min-h-[380px] sm:min-h-[480px] lg:min-h-[580px] isolate overflow-hidden flex items-center justify-center bg-white border-b border-[#E2E8F0]">
              <div className="absolute inset-0 z-0">
                <ServiceHubHeroCanvas playing={playing} activeChapter={chapter} onChapterAutoAdvance={setChapter} />
              </div>

              <div className="relative z-10 w-full min-h-[380px] sm:min-h-[480px] lg:min-h-[580px] bg-white mix-blend-screen px-3 sm:px-6 lg:px-10 py-10 sm:py-14 lg:py-16 flex flex-col items-center justify-center text-center select-none">
                <div className="w-full mb-4 sm:mb-6 flex items-center justify-center">
                  {logoFallback ? (
                    <span
                      className="font-extrabold text-3xl sm:text-5xl tracking-tight text-black"
                      style={{ fontFamily: '"Bricolage Grotesque", var(--display)' }}
                    >
                      Coreenact Solutions
                    </span>
                  ) : (
                    <img
                      src="/assets/aistudio/coreenact-logo_bfc38e0e.webp"
                      alt="Coreenact Solutions"
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFallback(true)}
                      className="w-[58%] sm:w-[44%] lg:w-[34%] max-w-[520px] h-auto object-contain brightness-0"
                    />
                  )}
                </div>

                <h1
                  aria-label="Flo 360"
                  className="w-full font-extrabold tracking-[-0.055em] leading-[0.84] text-black inline-flex items-baseline justify-center whitespace-nowrap"
                  style={{
                    fontFamily: '"Bricolage Grotesque", var(--display)',
                    fontSize: 'clamp(3.6rem, 16vw, 15.2rem)',
                  }}
                >
                  <span>Flo360</span>
                </h1>

                <div className="mt-6 sm:mt-8 h-[5px] w-[64%] sm:w-[52%] max-w-[820px] bg-black rounded-full" aria-hidden="true" />
              </div>

              {/* Subtle Interactive Chapter Controls Bar at Bottom-Right */}
              <div className="absolute bottom-3 right-3 sm:bottom-4 sm:right-6 z-20 flex items-center gap-1.5 bg-white/90 backdrop-blur-sm border border-[#DCE3EE] rounded-lg px-2 py-1 shadow-xs">
                {CHAPTERS.map((c) => {
                  const active = c.id === chapter;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setChapter(c.id);
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active ? 'bg-[#090E1A] text-white' : 'text-[#475569] hover:text-[#090E1A]'
                      }`}
                    >
                      <span className="font-mono opacity-75 mr-1">{c.code}</span>
                      <span className="hidden sm:inline">{c.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? 'Pause backdrop motion' : 'Play backdrop motion'}
                  className="w-7 h-7 inline-flex items-center justify-center rounded text-[#334155] hover:bg-[#F1F5F9] cursor-pointer"
                >
                  {playing ? <Pause size={12} /> : <Play size={12} />}
                </button>
              </div>
            </div>

            {/* Content Container */}
            <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-10 lg:py-14 space-y-10">
              {/* 12-Col Value Statement & Action Row */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-end">
                <div className="lg:col-span-7">
                  <p className="text-xs font-semibold text-[#0062D1] mb-2 flex flex-wrap items-center gap-2">
                    <span>Coreenact Solutions</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#52627A] font-medium">Leads, Pipeline, GST Invoicing &amp; SLA Delivery</span>
                  </p>
                  <h2
                    className="text-2xl sm:text-3xl font-bold tracking-tight text-[#090E1A] leading-[1.2] max-w-3xl"
                    style={{ fontFamily: '"Bricolage Grotesque", var(--display)', textWrap: 'balance' }}
                  >
                    Run omnichannel leads, weighted pipeline, GST billing, and SLA delivery from one customer record.
                  </h2>
                </div>

                <div className="lg:col-span-5 flex flex-wrap lg:justify-end items-center gap-5">
                  <button
                    type="button"
                    onClick={() => navigateView('walkthrough')}
                    className="min-h-[44px] inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0062D1] hover:bg-[#00479E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0062D1] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Schedule Discovery Call</span>
                    <ArrowRight size={16} />
                  </button>
                  <Link
                    to={me ? '/portal' : '/pricing'}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-2 py-2 text-sm font-semibold text-[#090E1A] hover:text-[#0062D1] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{me ? 'Open Customer Portal' : 'View Plans & Pricing'}</span>
                    <ArrowRight size={16} />
                  </Link>
                </div>
              </div>

              {/* 4-Column Quantitative KPI Strip */}
              <div className="bg-white border border-[#DCE3EE] rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[#E9EEF5]">
                <div className="p-5 sm:p-6">
                  <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#0062D1]">38%</p>
                  <p className="text-xs font-semibold text-[#090E1A] mt-1">Faster Lead-to-Invoice Cycle</p>
                </div>
                <div className="p-5 sm:p-6">
                  <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#D92D4B]">
                    {liveMetrics.slaAdherencePct}%
                  </p>
                  <p className="text-xs font-semibold text-[#090E1A] mt-1">On-Time SLA Adherence</p>
                </div>
                <div className="p-5 sm:p-6">
                  <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#0062D1]">
                    {liveMetrics.weightedPipeline > 0 ? inrShort(liveMetrics.weightedPipeline) : '1:1'}
                  </p>
                  <p className="text-xs font-semibold text-[#090E1A] mt-1">
                    {liveMetrics.activeDeals > 0 ? `${liveMetrics.activeDeals} Live Weighted Deals` : 'Quote-to-GST Audit Trail'}
                  </p>
                </div>
                <div className="p-5 sm:p-6">
                  <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#090E1A]">500 Rows</p>
                  <p className="text-xs font-semibold text-[#090E1A] mt-1">Transactional Excel Intake</p>
                </div>
              </div>

              {/* 4-Column Exploration Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {EXPLORATION_CARDS.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => navigateView(card.id)}
                    className="group text-left bg-white border border-[#DCE3EE] hover:border-[#0062D1] rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors cursor-pointer"
                  >
                    <div>
                      <p className="text-xs font-mono font-semibold text-[#0062D1] mb-2">{card.index}.</p>
                      <h3 className="text-base font-bold text-[#090E1A] group-hover:text-[#0062D1] transition-colors">
                        {card.title}
                      </h3>
                      <p className="text-xs text-[#52627A] mt-1.5 leading-relaxed">{card.summary}</p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#090E1A] group-hover:text-[#0062D1]">
                      <span>Explore</span>
                      <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* PLATFORM VIEW */}
        {view === 'platform' ? (
          <div>
            <SubViewHeader
              crumb="Platform"
              title="Built for every stage of modern commercial & service operations"
              subtitle="Inspect how Flo360 connects 500-row Excel lead ingestion, weighted Kanban pipelines, GST tax invoices, and tenant-isolated customer delivery portals."
              onBackHome={() => navigateView('home')}
            />
            <section className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-12 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
                {/* Left Tab Selector */}
                <div className="lg:col-span-4 space-y-6">
                  <div role="tablist" aria-label="Flo360 modules" className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]">
                    {PLATFORM_MODULES.map((mod) => {
                      const active = mod.id === activeModule.id;
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setPlatformTab(mod.id)}
                          className={`w-full text-left py-4 px-3 transition-colors flex items-start justify-between gap-4 cursor-pointer ${
                            active ? 'bg-[#F0F7FF] text-[#090E1A]' : 'bg-white text-[#334155] hover:bg-[#F8FAFC]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold flex items-center gap-2.5">
                              <span className={`font-mono text-xs ${active ? 'text-[#0062D1]' : 'text-[#64748B]'}`}>
                                {mod.indexLabel}.
                              </span>
                              <span className="truncate">{mod.tabLabel}</span>
                            </p>
                            <p className="text-xs text-[#52627A] mt-1 pl-6">{mod.shortDesc}</p>
                          </div>
                          <ArrowRight
                            size={16}
                            className={`mt-0.5 shrink-0 transition-transform ${
                              active ? 'text-[#0062D1] translate-x-0.5' : 'text-[#94A3B8]'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>

                  <div className="p-5 bg-[#F6F8FB] border border-[#DCE3EE] rounded-2xl space-y-3">
                    <p className="text-xs font-semibold text-[#090E1A]">Want a live system tour?</p>
                    <p className="text-xs text-[#52627A] leading-relaxed">
                      See these four modules running together with your own Excel sheets, GST state codes, and role structure.
                    </p>
                    <button
                      type="button"
                      onClick={() => navigateView('walkthrough')}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0062D1] hover:underline cursor-pointer"
                    >
                      <span>Schedule Discovery Call</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </div>

                {/* Right Detail Surface */}
                <div className="lg:col-span-8 bg-[#F8FAFC] border border-[#DCE3EE] rounded-2xl p-6 sm:p-8 lg:p-10 space-y-8">
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-stretch">
                    <div className="xl:col-span-7 flex flex-col justify-between gap-6">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#52627A] mb-3">
                          <span className="font-semibold text-[#0062D1]">{activeModule.eyebrow}</span>
                          <span aria-hidden="true">·</span>
                          <span>{activeModule.roles}</span>
                        </div>
                        <h2
                          className="text-xl sm:text-2xl font-bold text-[#090E1A] leading-snug mb-3"
                          style={{ fontFamily: '"Bricolage Grotesque", var(--display)', textWrap: 'balance' }}
                        >
                          {activeModule.title}
                        </h2>
                        <p className="text-sm text-[#334155] leading-[1.65] mb-6">{activeModule.summary}</p>
                        <ul className="space-y-2.5 text-sm text-[#090E1A]">
                          {activeModule.capabilities.map((cap) => (
                            <li key={cap} className="flex items-start gap-2.5">
                              <Check size={16} className="text-[#0062D1] mt-0.5 shrink-0" />
                              <span>{cap}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="pt-5 border-t border-[#DCE3EE] flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <div className="text-2xl font-bold font-mono text-[#0062D1] tabular-nums">
                            {activeModule.metricValue}
                          </div>
                          <div className="text-xs text-[#52627A]">{activeModule.metricLabel}</div>
                        </div>
                        <Link
                          to={me ? activeModule.appRoute : '/register'}
                          className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#090E1A] hover:bg-[#0062D1] rounded-lg transition-colors whitespace-nowrap"
                        >
                          <span>{me ? 'Open Module' : 'Try Live Workspace'}</span>
                          <ArrowRight size={14} />
                        </Link>
                      </div>
                    </div>

                    {/* Right Interactive Architectural Visual Card */}
                    <div className="xl:col-span-5 bg-white border border-[#DCE3EE] rounded-2xl p-5 flex flex-col justify-between">
                      {activeModule.id === 'gst' ? (
                        <div>
                          <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-[#E9EEF5]">
                            <span className="text-xs font-bold text-[#090E1A]">Live GST Split Preview</span>
                            <div className="flex gap-1 p-0.5 bg-[#F1F5F9] rounded-lg">
                              <button
                                type="button"
                                onClick={() => setGstPreviewMode('intra')}
                                className={`px-2 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                                  gstPreviewMode === 'intra' ? 'bg-[#090E1A] text-white' : 'text-[#52627A]'
                                }`}
                              >
                                Intra
                              </button>
                              <button
                                type="button"
                                onClick={() => setGstPreviewMode('inter')}
                                className={`px-2 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                                  gstPreviewMode === 'inter' ? 'bg-[#090E1A] text-white' : 'text-[#52627A]'
                                }`}
                              >
                                Inter
                              </button>
                            </div>
                          </div>
                          <div className="space-y-2.5 text-xs">
                            <div className="flex justify-between py-1.5 border-b border-[#F1F5F9]">
                              <span className="text-[#52627A]">Taxable Base</span>
                              <span className="font-mono font-semibold">{inr(baseAmt)}</span>
                            </div>
                            {gstPreviewMode === 'intra' ? (
                              <>
                                <div className="flex justify-between py-1.5 border-b border-[#F1F5F9]">
                                  <span className="text-[#0062D1] font-medium">CGST @ 9%</span>
                                  <span className="font-mono font-semibold">{inr(cgstAmt)}</span>
                                </div>
                                <div className="flex justify-between py-1.5 border-b border-[#F1F5F9]">
                                  <span className="text-[#0062D1] font-medium">SGST @ 9%</span>
                                  <span className="font-mono font-semibold">{inr(sgstAmt)}</span>
                                </div>
                              </>
                            ) : (
                              <div className="flex justify-between py-1.5 border-b border-[#F1F5F9]">
                                <span className="text-[#D92D4B] font-medium">IGST @ 18%</span>
                                <span className="font-mono font-semibold">{inr(igstAmt)}</span>
                              </div>
                            )}
                            <div className="flex justify-between pt-2 font-bold text-sm text-[#090E1A]">
                              <span>Invoice Total</span>
                              <span className="font-mono">{inr(baseAmt + cgstAmt + sgstAmt + igstAmt)}</span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between border-b border-[#E9EEF5] pb-3">
                            <span className="text-xs font-bold text-[#090E1A]">{activeModule.tabLabel}</span>
                            <span className="text-[11px] font-mono text-[#0062D1] font-semibold">Live Telemetry</span>
                          </div>
                          <div className="space-y-2.5">
                            {[
                              { label: 'Pipeline Velocity', pct: 86, val: '18d avg' },
                              { label: 'Approval Turnaround', pct: 94, val: '< 2 hrs' },
                              { label: 'SLA On-Time Rate', pct: 98, val: `${liveMetrics.slaAdherencePct}%` },
                            ].map((bar) => (
                              <div key={bar.label} className="space-y-1">
                                <div className="flex justify-between text-xs">
                                  <span className="text-[#52627A]">{bar.label}</span>
                                  <span className="font-mono font-semibold text-[#090E1A]">{bar.val}</span>
                                </div>
                                <div className="h-2 rounded-full bg-[#EEF2F7] overflow-hidden">
                                  <div className="h-full rounded-full bg-[#0062D1]" style={{ width: `${bar.pct}%` }} />
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="pt-3 border-t border-[#E9EEF5] flex items-center justify-between text-xs text-[#52627A]">
                            <span>Tenant Isolation</span>
                            <span className="font-semibold text-[#090E1A]">Verified</span>
                          </div>
                        </div>
                      )}

                      <Link
                        to={activeModule.id === 'pipeline' ? '/explore/pipeline' : '/explore/capabilities'}
                        className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0062D1] hover:underline"
                      >
                        <span>Open Interactive Deep Dive</span>
                        <ArrowRight size={13} />
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
        ) : null}

        {/* WORKFLOW VIEW */}
        {view === 'workflow' ? (
          <div>
            <SubViewHeader
              crumb="Workflow"
              title="One customer and billing ledger from lead capture to SLA close"
              subtitle="Every spreadsheet import, Kanban stage transition, discount approval, GST split, and portal sign-off passes through structured governance gates."
              onBackHome={() => navigateView('home')}
            />
            <section className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-12 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* 01. End-to-End Lifecycle */}
                <article className="lg:col-span-2 bg-white border border-[#DCE3EE] rounded-2xl p-7 flex flex-col justify-between gap-6">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                      <span className="text-xs font-semibold text-[#0062D1]">01. End-to-End Revenue &amp; Delivery Lifecycle</span>
                      <span className="text-xs font-mono tabular-nums font-semibold text-[#D92D4B]">{activeStage.metric}</span>
                    </div>

                    <div
                      role="tablist"
                      aria-label="Workflow lifecycle stages"
                      className="flex flex-wrap gap-1.5 p-1 bg-[#F6F8FB] border border-[#DCE3EE] rounded-xl mb-6"
                    >
                      {WORKFLOW_STAGES.map((s) => {
                        const sel = s.id === activeStage.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            role="tab"
                            aria-selected={sel}
                            onClick={() => setWorkflowTab(s.id)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              sel ? 'bg-[#090E1A] text-white' : 'text-[#52627A] hover:text-[#090E1A]'
                            }`}
                          >
                            {s.label}
                          </button>
                        );
                      })}
                    </div>

                    <h2 className="text-xl sm:text-2xl font-bold text-[#090E1A] mb-2.5">{activeStage.title}</h2>
                    <p className="text-sm text-[#334155] leading-relaxed max-w-[65ch]">{activeStage.summary}</p>
                  </div>

                  <div className="pt-4 border-t border-[#E9EEF5] flex flex-wrap items-center justify-between gap-3 text-xs text-[#52627A]">
                    <span>
                      Governance Gate: <strong className="font-semibold text-[#090E1A]">{activeStage.gate}</strong>
                    </span>
                    <span className="font-medium text-[#0062D1]">Auditable 6-Stage Flow</span>
                  </div>
                </article>

                {/* 02. Rep Cadence & Capacity */}
                <article className="lg:col-span-1 bg-[#F8FAFC] border border-[#DCE3EE] rounded-2xl p-7 flex flex-col justify-between gap-6">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#D92D4B] mb-3">
                      <Layers size={16} />
                      <span>02. Rep Cadence &amp; Territory Routing</span>
                    </div>
                    <h2 className="text-lg font-bold text-[#090E1A] mb-2.5">Balanced rep capacity &amp; lead allocation</h2>
                    <p className="text-sm text-[#334155] leading-relaxed mb-4">
                      Distribute inbound and spreadsheet-imported leads across regional sales territories while tracking daily outreach touchpoints and response SLAs.
                    </p>
                  </div>
                  <div className="pt-4 border-t border-[#DCE3EE] flex items-center justify-between text-xs text-[#52627A]">
                    <span>Automated Allocation</span>
                    <span className="font-semibold text-[#090E1A]">Zero Dropped Leads</span>
                  </div>
                </article>

                {/* 03. Dual-Portal Governance */}
                <article className="lg:col-span-1 bg-[#F8FAFC] border border-[#DCE3EE] rounded-2xl p-7 flex flex-col justify-between gap-6">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0062D1] mb-3">
                      <ShieldCheck size={16} />
                      <span>03. Dual-Portal Governance</span>
                    </div>
                    <h2 className="text-lg font-bold text-[#090E1A] mb-2.5">Internal CRM &amp; isolated customer portal</h2>
                    <p className="text-sm text-[#334155] leading-relaxed mb-4">
                      Sales, finance, delivery teams, and client stakeholders operate from the same underlying records—governed by multi-tenant RBAC boundaries.
                    </p>
                  </div>
                  <div className="pt-4 border-t border-[#DCE3EE] flex items-center justify-between text-xs text-[#52627A]">
                    <span>Granular Role Matrix</span>
                    <span className="font-semibold text-[#090E1A]">Full Audit Trail</span>
                  </div>
                </article>

                {/* 04. Complete Governance Checklist */}
                <article className="lg:col-span-2 bg-white border border-[#DCE3EE] rounded-2xl p-7 flex flex-col justify-between gap-6">
                  <div>
                    <p className="text-xs font-semibold text-[#0062D1] mb-2">04. Complete Governance Checklist</p>
                    <h2 className="text-lg sm:text-xl font-bold text-[#090E1A] mb-4">
                      Every stage links directly to immutable audit logs
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {WORKFLOW_STAGES.map((stage) => (
                        <button
                          key={stage.id}
                          type="button"
                          onClick={() => setWorkflowTab(stage.id)}
                          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                            stage.id === activeStage.id
                              ? 'bg-[#F0F7FF] border-[#0062D1]'
                              : 'bg-[#F8FAFC] border-[#DCE3EE] hover:border-[#60A5FA]'
                          }`}
                        >
                          <p className="text-xs font-bold text-[#090E1A]">{stage.label}</p>
                          <p className="text-[11px] text-[#52627A] mt-1 leading-snug">{stage.gate}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="pt-4 border-t border-[#E9EEF5] flex flex-wrap items-center justify-between gap-4">
                    <span className="text-xs text-[#52627A]">
                      Explore how this workflow connects with Excel, Google Sheets, and GST ledgers.
                    </span>
                    <button
                      type="button"
                      onClick={() => navigateView('integrations')}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0062D1] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      <span>View Integrations</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </article>
              </div>
            </section>
          </div>
        ) : null}

        {/* INDUSTRIES VIEW (Dark Obsidian Band) */}
        {view === 'industries' ? (
          <div className="bg-[#090E1A] text-white">
            <SubViewHeader
              crumb="Industries"
              title="Configured for commercial & delivery teams across every sector"
              subtitle="Select an industry operating model below to inspect how Flo360 adapts lead allocation, quote approvals, GST tax rules, and client portals."
              onBackHome={() => navigateView('home')}
              dark
            />
            <section className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-12 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start mb-12 pb-12 border-b border-white/12">
                <div className="lg:col-span-5 space-y-5">
                  <p className="text-xs font-semibold text-[#38BDF8]">Operating Models</p>
                  <div role="tablist" aria-label="Industries served" className="flex flex-col gap-2">
                    {INDUSTRY_MODELS.map((ind) => {
                      const active = ind.id === activeIndustry.id;
                      return (
                        <button
                          key={ind.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setIndustryTab(ind.id)}
                          className={`w-full text-left px-4 py-3 text-sm font-semibold rounded-xl transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                            active ? 'bg-[#0062D1] text-white' : 'bg-white/6 text-[#CBD5E1] hover:bg-white/12 hover:text-white'
                          }`}
                        >
                          <span>{ind.name}</span>
                          <ArrowRight size={16} className="shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-7 bg-[#111827] border border-white/12 rounded-2xl p-7 sm:p-9">
                  <p className="text-xs font-semibold text-[#38BDF8] mb-2">{activeIndustry.name}</p>
                  <h2 className="text-xl sm:text-2xl font-bold text-white mb-3">{activeIndustry.headline}</h2>
                  <p className="text-sm sm:text-base text-[#E2E8F0] leading-relaxed mb-6">{activeIndustry.detail}</p>
                  <ul className="space-y-3 text-sm text-white pt-5 border-t border-white/12">
                    {activeIndustry.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2.5">
                        <Check size={16} className="text-[#FB7185] mt-1 shrink-0" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-7 pt-5 border-t border-white/12 flex flex-wrap items-center justify-between gap-4">
                    <span className="text-xs text-[#94A3B8]">Configure pipelines, GST tax splits, and SLAs around your sector.</span>
                    <button
                      type="button"
                      onClick={() => navigateView('walkthrough')}
                      className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#0062D1] hover:bg-[#0284C7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span>Schedule Industry Walkthrough</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Executive Proof Quotes */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <blockquote className="bg-[#111827] border border-white/12 rounded-2xl p-7 flex flex-col justify-between">
                  <p className="text-sm sm:text-base text-[#F1F5F9] leading-relaxed mb-6">
                    “Before consolidating onto Flo360, our regional managers manually merged Excel lead sheets every Friday and finance re-typed PDF quotes into billing. Now spreadsheets ingest in seconds, approvals run cleanly, and GST invoices go out the same day.”
                  </p>
                  <footer className="pt-4 border-t border-white/12 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-white">Raghav Deshmukh</p>
                      <p className="text-xs text-[#94A3B8]">VP Commercial Operations · Veritas Precision Group</p>
                    </div>
                    <span className="text-xs font-semibold text-[#FB7185] font-mono tabular-nums">+142% Pipeline in 90 Days</span>
                  </footer>
                </blockquote>

                <blockquote className="bg-[#111827] border border-white/12 rounded-2xl p-7 flex flex-col justify-between">
                  <p className="text-sm sm:text-base text-[#F1F5F9] leading-relaxed mb-6">
                    “Passing exact commercial scope from sales to operations and billing has completely changed our delivery margin and receivables close. Every UAT milestone, GST split, and support SLA lives on one shared customer record.”
                  </p>
                  <footer className="pt-4 border-t border-white/12 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-white">Kavita Iyer</p>
                      <p className="text-xs text-[#94A3B8]">Finance Controller · Coreenact Solutions</p>
                    </div>
                    <span className="text-xs font-semibold text-[#FB7185] font-mono tabular-nums">5-Day Close → Under 2 Hours</span>
                  </footer>
                </blockquote>
              </div>
            </section>
          </div>
        ) : null}

        {/* INTEGRATIONS VIEW */}
        {view === 'integrations' ? (
          <div>
            <SubViewHeader
              crumb="Integrations"
              title="Run standalone in days or plug cleanly into your existing stack"
              subtitle="Import Excel lead workbooks, sync Google Sheets two-way, automate CGST/SGST/IGST billing, and govern tenant access with zero brittle scripts."
              onBackHome={() => navigateView('home')}
            />
            <section className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-12 lg:py-16">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {INTEGRATIONS_LIST.map((item) => {
                  const Icon = item.icon;
                  return (
                    <article
                      key={item.title}
                      className="bg-white border border-[#DCE3EE] rounded-2xl p-7 flex flex-col justify-between gap-5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-3 mb-4">
                          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#0062D1]">
                            <Icon size={16} />
                            <span>{item.tag}</span>
                          </span>
                          <Users size={15} className="text-[#94A3B8]" />
                        </div>
                        <h2 className="text-lg sm:text-xl font-bold text-[#090E1A] mb-2">{item.title}</h2>
                        <p className="text-sm text-[#334155] leading-relaxed">{item.desc}</p>
                      </div>
                      <div className="pt-4 border-t border-[#E9EEF5] flex items-center justify-between text-xs">
                        <span className="text-[#52627A]">Built-in Enterprise Connector</span>
                        <Link to="/explore/capabilities" className="font-semibold text-[#0062D1] hover:underline">
                          Explore Specs →
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="mt-8 bg-[#F6F8FB] border border-[#DCE3EE] rounded-2xl p-7 flex flex-wrap items-center justify-between gap-5">
                <div>
                  <h3 className="text-lg font-bold text-[#090E1A]">Ready to test Flo360 with your spreadsheets?</h3>
                  <p className="text-sm text-[#52627A] mt-1">
                    Book a guided walkthrough configured for your branch structure and GST state codes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigateView('walkthrough')}
                  className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#0062D1] hover:bg-[#00479E] rounded-lg transition-colors cursor-pointer"
                >
                  <span>Schedule Discovery Call</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            </section>
          </div>
        ) : null}

        {/* WALKTHROUGH / DISCOVERY CALL VIEW */}
        {view === 'walkthrough' ? (
          <div>
            <SubViewHeader
              crumb="Walkthrough"
              title="Schedule a tailored Flo360 discovery walkthrough"
              subtitle="Share your commercial team size and workflow priorities. Your request routes straight to Super Admin approval for a live guided workspace."
              onBackHome={() => navigateView('home')}
            />
            <section className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-12 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
                <div className="lg:col-span-5 space-y-6">
                  <div className="bg-[#F6F8FB] border border-[#DCE3EE] rounded-2xl p-7 space-y-4">
                    <div className="text-xs font-semibold text-[#0062D1]">7-Day Guided Rollout</div>
                    <h2 className="text-xl font-bold text-[#090E1A]">What we cover in your session</h2>
                    <ul className="space-y-3 text-sm text-[#334155]">
                      <li className="flex items-start gap-2.5">
                        <Check size={16} className="text-[#0062D1] mt-0.5 shrink-0" />
                        <span>Live 500-row Excel lead import &amp; duplicate scoring test</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <Check size={16} className="text-[#0062D1] mt-0.5 shrink-0" />
                        <span>Weighted Kanban pipeline &amp; multi-tier quotation approval setup</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <Check size={16} className="text-[#0062D1] mt-0.5 shrink-0" />
                        <span>Automated CGST/SGST/IGST invoice generation &amp; customer portal preview</span>
                      </li>
                    </ul>
                    <div className="pt-4 border-t border-[#DCE3EE] flex items-center justify-between text-xs text-[#52627A]">
                      <span>Already have credentials?</span>
                      <Link to="/login" className="font-semibold text-[#0062D1] hover:underline">
                        Client Sign In →
                      </Link>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 bg-white border border-[#DCE3EE] rounded-2xl p-6 sm:p-8 shadow-xs">
                  {submitted ? (
                    <div className="py-6 space-y-4">
                      <div className="w-11 h-11 rounded-xl bg-[#EEF5FF] text-[#0062D1] grid place-items-center">
                        <Check size={20} />
                      </div>
                      <h2 className="text-xl font-bold text-[#090E1A]">
                        Discovery request submitted for {organization}
                      </h2>
                      <p className="text-sm text-[#334155] leading-relaxed">
                        Thanks, {fullName}. Your workspace request for <strong>{teamSize} seats</strong> focused on{' '}
                        <strong>{primaryFocus}</strong> has been queued for Super Admin approval. Once approved, sign in with{' '}
                        <strong>{email}</strong>.
                      </p>
                      <div className="pt-2 flex flex-wrap items-center gap-3">
                        <Link
                          to="/login"
                          className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#0062D1] hover:bg-[#00479E] rounded-lg"
                        >
                          <span>Sign In Once Approved</span>
                          <ArrowRight size={14} />
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setSubmitted(false);
                            setFullName('');
                            setEmail('');
                            setOrganization('');
                            setPassword('');
                            setNotes('');
                          }}
                          className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#334155] border border-[#DCE3EE] rounded-lg hover:bg-[#F6F8FB] cursor-pointer"
                        >
                          Submit another request
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleWalkthroughSubmit} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="lead-name" className="block text-xs font-semibold text-[#090E1A] mb-1.5">
                            Full name
                          </label>
                          <input
                            id="lead-name"
                            type="text"
                            required
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="Priya Menon"
                            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                          />
                        </div>
                        <div>
                          <label htmlFor="lead-email" className="block text-xs font-semibold text-[#090E1A] mb-1.5">
                            Work email
                          </label>
                          <input
                            id="lead-email"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="priya@company.in"
                            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="lead-org" className="block text-xs font-semibold text-[#090E1A] mb-1.5">
                            Organization
                          </label>
                          <input
                            id="lead-org"
                            type="text"
                            required
                            value={organization}
                            onChange={(e) => setOrganization(e.target.value)}
                            placeholder="Veritas Precision Pvt Ltd"
                            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                          />
                        </div>
                        <div>
                          <label htmlFor="lead-size" className="block text-xs font-semibold text-[#090E1A] mb-1.5">
                            Team size
                          </label>
                          <select
                            id="lead-size"
                            value={teamSize}
                            onChange={(e) => setTeamSize(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                          >
                            <option value="1-25">1–25 Sales &amp; Delivery Staff</option>
                            <option value="25-100">25–100 Commercial Team</option>
                            <option value="100-500">100–500 Multi-Branch Operations</option>
                            <option value="500+">500+ Enterprise Organization</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="lead-focus" className="block text-xs font-semibold text-[#090E1A] mb-1.5">
                            Primary workflow focus
                          </label>
                          <select
                            id="lead-focus"
                            value={primaryFocus}
                            onChange={(e) => setPrimaryFocus(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                          >
                            <option value="Pipeline, Quotes & GST Invoicing">Pipeline, Quotes &amp; GST Invoicing</option>
                            <option value="500-Row Excel Lead Capture & Routing">500-Row Excel Lead Capture &amp; Routing</option>
                            <option value="Delivery Projects & SLA Customer Portal">Delivery Projects &amp; SLA Customer Portal</option>
                            <option value="Full Unified Platform & AI Copilot">Full Unified Platform &amp; AI Copilot</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="lead-pass" className="block text-xs font-semibold text-[#090E1A] mb-1.5">
                            Workspace password (min 6 chars)
                          </label>
                          <input
                            id="lead-pass"
                            type="password"
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Create password"
                            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="lead-notes" className="block text-xs font-semibold text-[#090E1A] mb-1.5">
                          Current workflow context (optional)
                        </label>
                        <textarea
                          id="lead-notes"
                          rows={3}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Share your Excel templates, GST branches, SLA targets, or integration needs..."
                          className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#090E1A] placeholder:text-[#64748B] focus:outline-none focus:bg-white focus:border-[#0062D1] focus:ring-2 focus:ring-[#0062D1]/15 resize-none"
                        />
                      </div>

                      {formError ? (
                        <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2 text-xs text-[#B91C1C]">
                          {formError}
                        </div>
                      ) : null}

                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0062D1] hover:bg-[#00479E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0062D1] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
                      >
                        <span>{busy ? 'Submitting Request...' : 'Schedule Discovery Call'}</span>
                        <ArrowRight size={16} />
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </section>
          </div>
        ) : null}
      </main>

      {/* Quiet ServiceHub Footer */}
      <footer className="bg-white border-t border-[#E2E8F0]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#52627A]">
          <div className="flex flex-wrap items-center gap-3">
            <BrandLogo height={22} />
            <span aria-hidden="true">·</span>
            <span>Unified CRM, GST Billing &amp; Service Operations</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">coreenact.com</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a
              href="#/"
              onClick={(e) => {
                e.preventDefault();
                navigateView('home');
              }}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                view === 'home' ? 'text-[#0062D1] font-semibold' : 'hover:text-[#090E1A]'
              }`}
            >
              Home
            </a>
            {NAV_VIEWS.map((item) => (
              <a
                key={item.id}
                href={`#/${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigateView(item.id);
                }}
                className={`transition-colors whitespace-nowrap shrink-0 ${
                  view === item.id ? 'text-[#0062D1] font-semibold' : 'hover:text-[#090E1A]'
                }`}
              >
                {item.label}
              </a>
            ))}
            <Link to="/pricing" className="hover:text-[#090E1A] whitespace-nowrap shrink-0">
              Pricing
            </Link>
            <Link to={me ? '/' : '/login'} className="font-semibold text-[#0062D1] hover:underline whitespace-nowrap shrink-0">
              {me ? 'Open Workspace' : 'Client Sign In'}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
