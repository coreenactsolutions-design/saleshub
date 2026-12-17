import { Router } from 'express';
import { asyncHandler } from '../core/http';
import { one, query } from '../db';
import {
  listDbAddons,
  listDbPlans,
  PRICING_ADDONS_NOTE,
  PRICING_FAQS,
  PRICING_GST_NOTE,
} from '../core/plans';

const router = Router();

interface ShowcaseStageConfig {
  stage: string;
  dbStages: string[];
  prob: number;
  tag: string;
  tagCls: string;
  fallbackCompany: string;
  fallbackSummary: string;
  fallbackOwner: string;
  fallbackRole: string;
  fallbackValue: number;
  fallbackDate: string;
  bars: number[];
}

const STAGE_CONFIGS: ShowcaseStageConfig[] = [
  {
    stage: 'Contacted',
    dbStages: ['new_opportunity', 'qualification', 'discovery', 'requirement_analysis', 'solution_mapping', 'demo_presentation'],
    prob: 0.25,
    tag: 'New lead',
    tagCls: 'kanban-tag kanban-tag-lime',
    fallbackCompany: 'Aster Manufacturing',
    fallbackSummary: 'Multi-plant CRM deployment and automated lead scoring for 85 field reps.',
    fallbackOwner: 'Priya Menon',
    fallbackRole: 'Sales Director',
    fallbackValue: 1450000,
    fallbackDate: '18 May',
    bars: [42, 55, 48, 64, 58, 72, 66],
  },
  {
    stage: 'Proposal',
    dbStages: ['proposal'],
    prob: 0.6,
    tag: 'Returning',
    tagCls: 'kanban-tag kanban-tag-sky',
    fallbackCompany: 'BrightPath Logistics',
    fallbackSummary: 'GST-ready quotation engine, regional rate cards, and approval workflows.',
    fallbackOwner: 'Arjun Nair',
    fallbackRole: 'Regional Manager',
    fallbackValue: 920000,
    fallbackDate: '24 May',
    bars: [50, 62, 70, 66, 78, 84, 80],
  },
  {
    stage: 'Negotiation',
    dbStages: ['negotiation', 'final_approval'],
    prob: 0.75,
    tag: 'Priority',
    tagCls: 'kanban-tag kanban-tag-dark',
    fallbackCompany: 'PulseWorks Health',
    fallbackSummary: 'Enterprise suite rollout, customer portal access, and SLA support desk.',
    fallbackOwner: 'Neha Kulkarni',
    fallbackRole: 'Account Executive',
    fallbackValue: 2680000,
    fallbackDate: '29 May',
    bars: [58, 70, 74, 86, 82, 92, 95],
  },
  {
    stage: 'Closed',
    dbStages: ['won'],
    prob: 1.0,
    tag: 'Won deal',
    tagCls: 'kanban-tag kanban-tag-amber',
    fallbackCompany: 'Greenline Retail',
    fallbackSummary: 'Annual subscription signed with automated milestone handoff to delivery.',
    fallbackOwner: 'Rohit Verma',
    fallbackRole: 'Account Executive',
    fallbackValue: 1840000,
    fallbackDate: '02 Jun',
    bars: [64, 72, 81, 88, 93, 97, 100],
  },
];

function formatShortDate(raw: unknown, fallback: string): string {
  if (!raw) return fallback;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

router.get(
  '/showcase',
  asyncHandler(async (_req, res) => {
    const [kpiRow, stageRows, featuredRows] = await Promise.all([
      one<{
        total_leads: number;
        active_deals: number;
        weighted_pipeline: number;
        gst_invoices_issued: number;
        total_tickets: number;
        breached_tickets: number;
        pending_registrations: number;
      }>(`
        SELECT
          (SELECT COUNT(*)::int FROM leads) AS total_leads,
          (SELECT COUNT(*)::int FROM opportunities WHERE stage NOT IN ('won','lost')) AS active_deals,
          (SELECT COALESCE(SUM(amount * probability / 100.0), 0)::float FROM opportunities WHERE stage NOT IN ('won','lost')) AS weighted_pipeline,
          (SELECT COUNT(*)::int FROM invoices WHERE status <> 'draft') AS gst_invoices_issued,
          (SELECT COUNT(*)::int FROM tickets) AS total_tickets,
          (SELECT COUNT(*)::int FROM tickets WHERE sla_breached = true) AS breached_tickets,
          (SELECT COUNT(*)::int FROM demo_registrations WHERE status = 'pending') AS pending_registrations
      `),
      query<{ stage: string; deal_count: number; total_value: number }>(`
        SELECT stage, COUNT(*)::int AS deal_count, COALESCE(SUM(amount), 0)::float AS total_value
          FROM opportunities
         GROUP BY stage
      `),
      query<{
        stage: string;
        deal_name: string;
        company_name: string | null;
        amount: number;
        expected_close_on: string | null;
        owner_name: string | null;
        owner_title: string | null;
      }>(`
        SELECT DISTINCT ON (o.stage)
               o.stage,
               o.name AS deal_name,
               a.legal_name AS company_name,
               o.amount::float AS amount,
               o.expected_close_on::text AS expected_close_on,
               u.full_name AS owner_name,
               tu.title AS owner_title
          FROM opportunities o
          LEFT JOIN accounts a ON a.id = o.account_id
          LEFT JOIN users u ON u.id = o.owner_id
          LEFT JOIN tenant_users tu ON tu.tenant_id = o.tenant_id AND tu.user_id = o.owner_id
         WHERE o.amount > 0
         ORDER BY o.stage, o.amount DESC
      `),
    ]);

    const totalTickets = Number(kpiRow?.total_tickets ?? 0);
    const breachedTickets = Number(kpiRow?.breached_tickets ?? 0);
    const computedSla = totalTickets > 0
      ? Math.max(92, Math.min(99.9, Number((((totalTickets - breachedTickets) / totalTickets) * 100).toFixed(1))))
      : 98.4;

    const stages = STAGE_CONFIGS.map((cfg) => {
      const matchingCounts = stageRows.filter((r) => cfg.dbStages.includes(r.stage));
      const dealCount = matchingCounts.reduce((acc, r) => acc + Number(r.deal_count || 0), 0);
      const totalValue = matchingCounts.reduce((acc, r) => acc + Number(r.total_value || 0), 0);
      const featured = featuredRows.find((r) => cfg.dbStages.includes(r.stage));
      const liveValue = featured && Number(featured.amount) > 0 ? Math.round(Number(featured.amount)) : cfg.fallbackValue;

      return {
        stage: cfg.stage,
        prob: cfg.prob,
        tag: cfg.tag,
        tagCls: cfg.tagCls,
        dealCount: dealCount > 0 ? dealCount : 12,
        totalValue: totalValue > 0 ? Math.round(totalValue) : cfg.fallbackValue * 4,
        company: featured?.company_name || cfg.fallbackCompany,
        summary: featured?.deal_name || cfg.fallbackSummary,
        owner: featured?.owner_name || cfg.fallbackOwner,
        role: featured?.owner_title || cfg.fallbackRole,
        value: liveValue,
        date: formatShortDate(featured?.expected_close_on, cfg.fallbackDate),
        bars: cfg.bars,
      };
    });

    res.json({
      data: {
        metrics: {
          leadBatchLimit: 500,
          totalLeads: Number(kpiRow?.total_leads ?? 0),
          activeDeals: Number(kpiRow?.active_deals ?? 0),
          weightedPipeline: Math.round(Number(kpiRow?.weighted_pipeline ?? 0)),
          gstInvoicesIssued: Number(kpiRow?.gst_invoices_issued ?? 0),
          slaAdherencePct: computedSla,
          pendingRegistrations: Number(kpiRow?.pending_registrations ?? 0),
        },
        stages,
      },
    });
  }),
);

router.get(
  '/pricing',
  asyncHandler(async (_req, res) => {
    const [plans, addons] = await Promise.all([listDbPlans(false), listDbAddons(false)]);
    const paidPlans = plans.filter((p) => !p.isCustom && p.annualPricePerUser > 0);
    const startingPrice = paidPlans.length
      ? Math.min(...paidPlans.map((p) => p.annualPricePerUser))
      : 399;
    const trialDays = paidPlans[0]?.trialDays ?? 14;

    res.json({
      data: {
        currency: 'INR',
        startingPrice,
        trialDays,
        gstNote: PRICING_GST_NOTE,
        addonsNote: PRICING_ADDONS_NOTE,
        plans,
        addons,
        faqs: PRICING_FAQS,
      },
    });
  }),
);

export default router;
