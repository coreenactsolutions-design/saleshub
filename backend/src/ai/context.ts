import { one, query } from '../db';
import { can } from '../core/permissions';
import type { AuthContext } from '../middleware/auth';

export interface PredictiveLeadScore {
  id: string;
  code: string;
  contact_name: string;
  company_name: string | null;
  industry: string | null;
  status: string;
  estimated_value: number;
  owner_name: string | null;
  conversion_probability: number;
  intent_tier: 'high' | 'medium' | 'low';
  signals: string[];
  missing_fields: string[];
  is_duplicate: boolean;
}

export interface StalledOpportunity {
  id: string;
  code: string;
  name: string;
  account_name: string | null;
  owner_name: string | null;
  stage: string;
  amount: number;
  probability: number;
  expected_close_on: string | null;
  days_inactive: number;
  risk_reason: string;
}

export interface OverdueInvoiceSignal {
  id: string;
  code: string;
  account_id: string | null;
  account_name: string | null;
  balance: number;
  due_date: string | null;
  days_overdue: number;
  priority: 'critical' | 'high' | 'medium';
}

export interface ProjectRiskSignal {
  id: string;
  code: string;
  name: string;
  account_name: string | null;
  manager_name: string | null;
  status: string;
  health: string;
  progress: number;
  delayed_milestones: number;
  due_on: string | null;
  risk_summary: string;
}

export interface SupportRiskSignal {
  id: string;
  code: string;
  subject: string;
  account_id: string | null;
  account_name: string | null;
  priority: string;
  status: string;
  sla_breached: boolean;
  repeat_issue_count: number;
}

export interface RenewalRiskSignal {
  id: string;
  code: string;
  account_id: string | null;
  account_name: string | null;
  type: string;
  value: number;
  end_on: string;
  days_to_expiry: number;
  open_tickets: number;
  overdue_balance: number;
  churn_risk: 'high' | 'medium' | 'low';
}

export interface CommandRecommendation {
  id: string;
  category: 'lead' | 'sales' | 'finance' | 'support' | 'project' | 'renewal' | 'marketing';
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  confidence: number;
  source: string;
  route: string;
  suggestedAgent: 'lead' | 'sales' | 'marketing' | 'support' | 'project' | 'finance' | 'renewal' | 'management';
}

export interface CommandCentreSnapshot {
  greeting: string;
  roleFocus: string;
  kpis: {
    openOpportunities: number;
    pipelineValue: number;
    weightedPipeline: number;
    atRiskDeals: number;
    pendingFollowUps: number;
    overdueReceivables: number;
    overdueInvoiceCount: number;
    openTickets: number;
    delayedProjects: number;
    renewalsDue60d: number;
  };
  forecast: {
    quarterWonActual: number;
    weightedOpenPipeline: number;
    projectedQuarterRevenue: number;
    quarterTargetEstimate: number;
    attainmentPct: number;
    gapToTarget: number;
  };
  recommendations: CommandRecommendation[];
  leadIntelligence: {
    totalOpenLeads: number;
    highIntentCount: number;
    duplicateCount: number;
    incompleteCount: number;
    topLeads: PredictiveLeadScore[];
  };
  stalledDeals: StalledOpportunity[];
  overdueCollections: OverdueInvoiceSignal[];
  projectRisks: ProjectRiskSignal[];
  supportRisks: SupportRiskSignal[];
  renewalRisks: RenewalRiskSignal[];
  pendingAiActions: number;
  isEmptyWorkspace: boolean;
}

function getTimeGreeting(name: string): string {
  const first = (name || 'there').trim().split(/\s+/)[0];
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${first}.`;
}

function getRoleFocusLabel(roleCode: string): string {
  switch (roleCode) {
    case 'sales_rep':
      return 'Sales Execution — Prioritised leads, deal follow-ups & proposals';
    case 'sales_manager':
    case 'sales_director':
      return 'Revenue Leadership — Pipeline forecast, stalled deals & conversion velocity';
    case 'finance_manager':
      return 'Finance & Collections — Overdue receivables, GST compliance & cashflow risk';
    case 'project_manager':
      return 'Project Delivery — Milestone health, dependencies & UAT risk monitoring';
    case 'support_agent':
      return 'Customer Support — Ticket triage, SLA protection & recurring issues';
    case 'marketing_manager':
      return 'Growth & Campaigns — Audience segments, pipeline attribution & campaign copy';
    default:
      return 'Executive Operations — Cross-functional intelligence across CRM, Finance & Delivery';
  }
}

export async function buildCommandCentreSnapshot(ctx: AuthContext): Promise<CommandCentreSnapshot> {
  const tid = ctx.tenantId;
  const allowLeads = can(ctx.permissions, 'leads:read');
  const allowOpps = can(ctx.permissions, 'opportunities:read');
  const allowActivities = can(ctx.permissions, 'activities:read');
  const allowInvoices = can(ctx.permissions, 'invoices:read');
  const allowProjects = can(ctx.permissions, 'projects:read');
  const allowTickets = can(ctx.permissions, 'tickets:read');
  const allowContracts = can(ctx.permissions, 'contracts:read');

  const [
    oppStats,
    stalledRows,
    activityStats,
    leadRows,
    invoiceStats,
    overdueInvoiceRows,
    projectRiskRows,
    ticketStats,
    supportRiskRows,
    renewalRows,
    pendingActionsRow,
  ] = await Promise.all([
    allowOpps
      ? one<{
          open_count: number;
          pipeline_val: number;
          weighted_val: number;
          won_quarter: number;
          won_total: number;
        }>(
          `SELECT
             COUNT(*) FILTER (WHERE stage NOT IN ('won','lost'))::int AS open_count,
             COALESCE(SUM(amount) FILTER (WHERE stage NOT IN ('won','lost')), 0)::float8 AS pipeline_val,
             COALESCE(SUM(amount * probability / 100.0) FILTER (WHERE stage NOT IN ('won','lost')), 0)::float8 AS weighted_val,
             COALESCE(SUM(amount) FILTER (WHERE stage = 'won' AND COALESCE(closed_on, updated_at::date) >= date_trunc('quarter', CURRENT_DATE)), 0)::float8 AS won_quarter,
             COALESCE(SUM(amount) FILTER (WHERE stage = 'won'), 0)::float8 AS won_total
           FROM opportunities WHERE tenant_id = $1`,
          [tid],
        )
      : Promise.resolve(null),

    allowOpps
      ? query<{
          id: string;
          code: string;
          name: string;
          account_name: string | null;
          owner_name: string | null;
          stage: string;
          amount: number;
          probability: number;
          expected_close_on: string | null;
          days_inactive: number;
        }>(
          `SELECT o.id, o.code, o.name, a.legal_name AS account_name, u.full_name AS owner_name,
                  o.stage, o.amount::float8 AS amount, o.probability,
                  o.expected_close_on::text AS expected_close_on,
                  GREATEST(0, EXTRACT(DAY FROM now() - o.updated_at)::int) AS days_inactive
             FROM opportunities o
             LEFT JOIN accounts a ON a.id = o.account_id
             LEFT JOIN users u ON u.id = o.owner_id
            WHERE o.tenant_id = $1
              AND o.stage NOT IN ('won','lost')
              AND (
                o.updated_at < now() - interval '7 days'
                OR (o.expected_close_on IS NOT NULL AND o.expected_close_on < CURRENT_DATE + interval '7 days')
              )
            ORDER BY o.amount DESC
            LIMIT 12`,
          [tid],
        )
      : Promise.resolve([]),

    allowActivities || can(ctx.permissions, 'tasks:read')
      ? one<{ pending_count: number }>(
          `SELECT (
             (SELECT COUNT(*)::int FROM activities
               WHERE tenant_id = $1 AND status = 'open' AND (due_at IS NULL OR due_at <= now() + interval '7 days'))
             +
             (SELECT COUNT(*)::int FROM tasks
               WHERE tenant_id = $1 AND status NOT IN ('completed','cancelled') AND (due_date IS NULL OR due_date <= now() + interval '7 days'))
           ) AS pending_count`,
          [tid],
        )
      : Promise.resolve(null),

    allowLeads
      ? query<{
          id: string;
          code: string;
          contact_name: string;
          company_name: string | null;
          email: string | null;
          phone: string | null;
          industry: string | null;
          status: string;
          estimated_value: number;
          score: number;
          budget_confirmed: boolean;
          authority: string | null;
          timeline: string | null;
          requirement: string | null;
          owner_name: string | null;
          days_old: number;
        }>(
          `SELECT l.id, l.code, l.contact_name, l.company_name, l.email, l.phone,
                  l.industry, l.status, l.estimated_value::float8 AS estimated_value,
                  l.score, l.budget_confirmed, l.authority, l.timeline, l.requirement,
                  u.full_name AS owner_name,
                  GREATEST(0, EXTRACT(DAY FROM now() - l.created_at)::int) AS days_old
             FROM leads l
             LEFT JOIN users u ON u.id = l.owner_id
            WHERE l.tenant_id = $1
              AND l.status NOT IN ('converted','disqualified')
            ORDER BY l.score DESC, l.estimated_value DESC
            LIMIT 60`,
          [tid],
        )
      : Promise.resolve([]),

    allowInvoices
      ? one<{ overdue_balance: number; overdue_count: number }>(
          `SELECT
             COALESCE(SUM(balance) FILTER (WHERE status IN ('overdue','issued','partially_paid') AND balance > 0 AND due_date < CURRENT_DATE), 0)::float8 AS overdue_balance,
             COUNT(*) FILTER (WHERE status IN ('overdue','issued','partially_paid') AND balance > 0 AND due_date < CURRENT_DATE)::int AS overdue_count
           FROM invoices WHERE tenant_id = $1`,
          [tid],
        )
      : Promise.resolve(null),

    allowInvoices
      ? query<{
          id: string;
          code: string;
          account_id: string | null;
          account_name: string | null;
          balance: number;
          due_date: string | null;
          days_overdue: number;
        }>(
          `SELECT i.id, i.code, i.account_id, a.legal_name AS account_name,
                  i.balance::float8 AS balance, i.due_date::text AS due_date,
                  GREATEST(0, (CURRENT_DATE - i.due_date))::int AS days_overdue
             FROM invoices i
             LEFT JOIN accounts a ON a.id = i.account_id
            WHERE i.tenant_id = $1
              AND i.balance > 0
              AND i.status IN ('overdue','issued','partially_paid')
              AND i.due_date < CURRENT_DATE
            ORDER BY i.balance DESC
            LIMIT 10`,
          [tid],
        )
      : Promise.resolve([]),

    allowProjects
      ? query<{
          id: string;
          code: string;
          name: string;
          account_name: string | null;
          manager_name: string | null;
          status: string;
          health: string;
          progress: number;
          due_on: string | null;
          delayed_milestones: number;
        }>(
          `SELECT p.id, p.code, p.name, a.legal_name AS account_name, u.full_name AS manager_name,
                  p.status, p.health, p.progress, p.due_on::text AS due_on,
                  (SELECT COUNT(*)::int FROM project_milestones pm
                    WHERE pm.project_id = p.id AND pm.status <> 'done'
                      AND (pm.status = 'blocked' OR (pm.due_on IS NOT NULL AND pm.due_on < CURRENT_DATE))
                  ) AS delayed_milestones
             FROM projects p
             LEFT JOIN accounts a ON a.id = p.account_id
             LEFT JOIN users u ON u.id = p.manager_id
            WHERE p.tenant_id = $1
              AND p.status NOT IN ('completed','cancelled')
            ORDER BY (CASE p.health WHEN 'red' THEN 0 WHEN 'amber' THEN 1 ELSE 2 END), p.due_on ASC NULLS LAST
            LIMIT 10`,
          [tid],
        )
      : Promise.resolve([]),

    allowTickets
      ? one<{ open_count: number }>(
          `SELECT COUNT(*)::int AS open_count
             FROM tickets
            WHERE tenant_id = $1
              AND status IN ('open','in_progress','pending_customer','reopened')`,
          [tid],
        )
      : Promise.resolve(null),

    allowTickets
      ? query<{
          id: string;
          code: string;
          subject: string;
          account_id: string | null;
          account_name: string | null;
          priority: string;
          status: string;
          sla_breached: boolean;
          repeat_issue_count: number;
        }>(
          `SELECT t.id, t.code, t.subject, t.account_id, a.legal_name AS account_name,
                  t.priority, t.status, t.sla_breached,
                  (SELECT COUNT(*)::int FROM tickets t2
                    WHERE t2.tenant_id = t.tenant_id AND t2.account_id = t.account_id
                      AND t2.created_at >= now() - interval '60 days'
                  ) AS repeat_issue_count
             FROM tickets t
             LEFT JOIN accounts a ON a.id = t.account_id
            WHERE t.tenant_id = $1
              AND t.status IN ('open','in_progress','pending_customer','reopened')
            ORDER BY t.sla_breached DESC,
                     (CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END),
                     t.created_at ASC
            LIMIT 10`,
          [tid],
        )
      : Promise.resolve([]),

    allowContracts
      ? query<{
          id: string;
          code: string;
          account_id: string | null;
          account_name: string | null;
          type: string;
          value: number;
          end_on: string;
          days_to_expiry: number;
          open_tickets: number;
          overdue_balance: number;
        }>(
          `SELECT c.id, c.code, c.account_id, a.legal_name AS account_name, c.type,
                  c.value::float8 AS value, c.end_on::text AS end_on,
                  (c.end_on - CURRENT_DATE)::int AS days_to_expiry,
                  (SELECT COUNT(*)::int FROM tickets t
                    WHERE t.tenant_id = c.tenant_id AND t.account_id = c.account_id
                      AND t.status IN ('open','in_progress','reopened')) AS open_tickets,
                  (SELECT COALESCE(SUM(i.balance), 0)::float8 FROM invoices i
                    WHERE i.tenant_id = c.tenant_id AND i.account_id = c.account_id
                      AND i.balance > 0 AND i.due_date < CURRENT_DATE) AS overdue_balance
             FROM contracts c
             LEFT JOIN accounts a ON a.id = c.account_id
            WHERE c.tenant_id = $1
              AND c.status = 'active'
              AND c.end_on IS NOT NULL
              AND c.end_on <= CURRENT_DATE + interval '60 days'
            ORDER BY c.end_on ASC
            LIMIT 10`,
          [tid],
        )
      : Promise.resolve([]),

    one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM ai_actions WHERE tenant_id = $1 AND status = 'pending'`,
      [tid],
    ),
  ]);

  // 1. Lead intelligence scoring + duplicate & completeness detection
  const emailCounts = new Map<string, number>();
  const phoneCounts = new Map<string, number>();
  for (const l of leadRows) {
    const em = (l.email ?? '').trim().toLowerCase();
    const ph = (l.phone ?? '').replace(/\D/g, '');
    if (em) emailCounts.set(em, (emailCounts.get(em) ?? 0) + 1);
    if (ph.length >= 7) phoneCounts.set(ph, (phoneCounts.get(ph) ?? 0) + 1);
  }

  let duplicateCount = 0;
  let incompleteCount = 0;
  const scoredLeads: PredictiveLeadScore[] = leadRows.map((l) => {
    const signals: string[] = [];
    const missing: string[] = [];
    let prob = Math.min(45, Math.max(12, Math.round((Number(l.score) || 25) * 0.45)));

    if (l.budget_confirmed) {
      prob += 20;
      signals.push('Budget confirmed');
    } else {
      missing.push('budget');
    }
    if (l.estimated_value >= 500_000) {
      prob += 12;
      signals.push('High deal value');
    } else if (l.estimated_value > 0) {
      prob += 6;
    } else {
      missing.push('estimated value');
    }
    if (l.authority) {
      prob += 8;
      signals.push('Decision authority mapped');
    }
    if (l.timeline) {
      prob += 7;
      signals.push(`Timeline: ${l.timeline}`);
    }
    if (l.status === 'qualified') {
      prob += 12;
      signals.push('Qualified stage');
    } else if (l.status === 'contacted') {
      prob += 5;
    }
    if (!l.email) missing.push('email');
    if (!l.phone) missing.push('phone');
    if (!l.industry) missing.push('industry');
    if (!l.owner_name) missing.push('owner');
    if (missing.length >= 2) incompleteCount += 1;

    const em = (l.email ?? '').trim().toLowerCase();
    const ph = (l.phone ?? '').replace(/\D/g, '');
    const isDuplicate = (em !== '' && (emailCounts.get(em) ?? 0) > 1) || (ph.length >= 7 && (phoneCounts.get(ph) ?? 0) > 1);
    if (isDuplicate) duplicateCount += 1;

    const conversionProbability = Math.min(96, Math.max(8, prob));
    const intentTier: 'high' | 'medium' | 'low' =
      conversionProbability >= 68 ? 'high' : conversionProbability >= 42 ? 'medium' : 'low';

    return {
      id: l.id,
      code: l.code,
      contact_name: l.contact_name,
      company_name: l.company_name,
      industry: l.industry,
      status: l.status,
      estimated_value: Number(l.estimated_value ?? 0),
      owner_name: l.owner_name,
      conversion_probability: conversionProbability,
      intent_tier: intentTier,
      signals: signals.length ? signals : ['Active inbound prospect'],
      missing_fields: missing,
      is_duplicate: isDuplicate,
    };
  });
  scoredLeads.sort((a, b) => b.conversion_probability - a.conversion_probability || b.estimated_value - a.estimated_value);
  const highIntentCount = scoredLeads.filter((l) => l.intent_tier === 'high').length;

  // 2. Stalled opportunities
  const stalledDeals: StalledOpportunity[] = stalledRows.map((o) => {
    const overdueClose = o.expected_close_on && new Date(o.expected_close_on) < new Date();
    const riskReason = overdueClose
      ? `Expected close (${o.expected_close_on}) passed without stage progression`
      : o.days_inactive >= 7
      ? `No pipeline update for ${o.days_inactive} days in ${o.stage} stage`
      : `Closing soon (${o.expected_close_on}) — confirm next action`;
    return {
      ...o,
      risk_reason: riskReason,
    };
  });

  // 3. Overdue collections
  const overdueCollections: OverdueInvoiceSignal[] = overdueInvoiceRows.map((inv) => ({
    ...inv,
    priority:
      inv.days_overdue >= 45 || inv.balance >= 500_000
        ? 'critical'
        : inv.days_overdue >= 15
        ? 'high'
        : 'medium',
  }));

  // 4. Project delivery risks
  const projectRisks: ProjectRiskSignal[] = projectRiskRows
    .filter((p) => p.health !== 'green' || p.delayed_milestones > 0 || (p.due_on && new Date(p.due_on) < new Date()))
    .map((p) => ({
      ...p,
      risk_summary:
        p.delayed_milestones > 0
          ? `${p.delayed_milestones} delayed or blocked milestone${p.delayed_milestones === 1 ? '' : 's'} (${p.progress}% complete)`
          : p.health === 'red'
          ? `Project health marked red at ${p.progress}% progress`
          : `Schedule slippage risk near ${p.due_on ?? 'target date'}`,
    }));

  // 5. Support risks
  const supportRisks: SupportRiskSignal[] = supportRiskRows.filter(
    (t) => t.sla_breached || t.priority === 'critical' || t.priority === 'high' || t.repeat_issue_count >= 2,
  );

  // 6. Renewal risks
  const renewalRisks: RenewalRiskSignal[] = renewalRows.map((c) => {
    const churnRisk: 'high' | 'medium' | 'low' =
      c.open_tickets >= 2 || c.overdue_balance > 0 || c.days_to_expiry <= 15
        ? 'high'
        : c.days_to_expiry <= 35
        ? 'medium'
        : 'low';
    return { ...c, churn_risk: churnRisk };
  });

  // 7. Quarterly Forecast math (100% deterministic from live DB)
  const openOpportunities = Number(oppStats?.open_count ?? 0);
  const pipelineValue = Number(oppStats?.pipeline_val ?? 0);
  const weightedPipeline = Number(oppStats?.weighted_val ?? 0);
  const quarterWonActual = Number(oppStats?.won_quarter ?? 0);
  const projectedQuarterRevenue = quarterWonActual + weightedPipeline;
  const quarterTargetEstimate =
    projectedQuarterRevenue > 0
      ? Math.round((quarterWonActual + pipelineValue * 0.65) / 10_000) * 10_000
      : 0;
  const attainmentPct =
    quarterTargetEstimate > 0 ? Math.min(200, Math.round((projectedQuarterRevenue / quarterTargetEstimate) * 100)) : 0;
  const gapToTarget = Math.max(0, quarterTargetEstimate - projectedQuarterRevenue);

  const isEmptyWorkspace =
    openOpportunities === 0 &&
    leadRows.length === 0 &&
    Number(invoiceStats?.overdue_count ?? 0) === 0 &&
    Number(ticketStats?.open_count ?? 0) === 0 &&
    projectRiskRows.length === 0;

  // 8. Synthesized live recommendations
  const recommendations: CommandRecommendation[] = [];

  if (highIntentCount > 0) {
    const topNames = scoredLeads
      .slice(0, 3)
      .map((l) => l.company_name || l.contact_name)
      .join(', ');
    recommendations.push({
      id: 'rec-leads',
      category: 'lead',
      severity: 'high',
      title: `${highIntentCount} high-intent lead${highIntentCount === 1 ? '' : 's'} ready for outreach`,
      detail: `Prioritise contacting ${topNames}. Top lead carries ${scoredLeads[0].conversion_probability}% conversion probability.`,
      confidence: 88,
      source: 'Live Lead Scoring Engine',
      route: '/leads',
      suggestedAgent: 'lead',
    });
  }

  if (stalledDeals.length > 0) {
    const topDeal = stalledDeals[0];
    recommendations.push({
      id: 'rec-stalled',
      category: 'sales',
      severity: 'high',
      title: `${stalledDeals.length} deal${stalledDeals.length === 1 ? '' : 's'} showing stall or close-date risk`,
      detail: `"${topDeal.name}" (${topDeal.account_name ?? 'Account'}) — ${topDeal.risk_reason}.`,
      confidence: 85,
      source: 'Pipeline Velocity Monitor',
      route: '/opportunities',
      suggestedAgent: 'sales',
    });
  }

  if (overdueCollections.length > 0) {
    const topInv = overdueCollections[0];
    recommendations.push({
      id: 'rec-collections',
      category: 'finance',
      severity: 'high',
      title: `${overdueCollections.length} overdue invoice${overdueCollections.length === 1 ? '' : 's'} awaiting collection follow-up`,
      detail: `Highest balance: ${topInv.code} (${topInv.account_name ?? 'Customer'}) overdue by ${topInv.days_overdue} days.`,
      confidence: 95,
      source: 'GST Receivables Ageing',
      route: '/finance',
      suggestedAgent: 'finance',
    });
  }

  if (projectRisks.length > 0) {
    const topProj = projectRisks[0];
    recommendations.push({
      id: 'rec-projects',
      category: 'project',
      severity: 'medium',
      title: `${projectRisks.length} active project${projectRisks.length === 1 ? '' : 's'} with milestone or health risk`,
      detail: `${topProj.name}: ${topProj.risk_summary}.`,
      confidence: 86,
      source: 'Project Milestone Tracker',
      route: `/projects/${topProj.id}`,
      suggestedAgent: 'project',
    });
  }

  if (supportRisks.length > 0) {
    const topTicket = supportRisks[0];
    recommendations.push({
      id: 'rec-support',
      category: 'support',
      severity: topTicket.sla_breached ? 'high' : 'medium',
      title: `${supportRisks.length} support ticket${supportRisks.length === 1 ? '' : 's'} needing triage or escalation`,
      detail: `${topTicket.code} (${topTicket.account_name ?? 'Customer'}): ${topTicket.subject}${topTicket.repeat_issue_count >= 2 ? ` — ${topTicket.repeat_issue_count} recent tickets from this account.` : '.'}`,
      confidence: 84,
      source: 'Support SLA & Recurrence Watch',
      route: `/tickets/${topTicket.id}`,
      suggestedAgent: 'support',
    });
  }

  if (renewalRisks.length > 0) {
    const topRenewal = renewalRisks[0];
    recommendations.push({
      id: 'rec-renewal',
      category: 'renewal',
      severity: topRenewal.churn_risk === 'high' ? 'high' : 'medium',
      title: `${renewalRisks.length} contract renewal${renewalRisks.length === 1 ? '' : 's'} due within 60 days`,
      detail: `${topRenewal.code} (${topRenewal.account_name ?? 'Account'}) expires in ${topRenewal.days_to_expiry} days.`,
      confidence: 90,
      source: 'Contracts & AMC Renewal Watch',
      route: '/contracts',
      suggestedAgent: 'renewal',
    });
  }

  if (duplicateCount > 0 || incompleteCount > 0) {
    recommendations.push({
      id: 'rec-hygiene',
      category: 'lead',
      severity: 'info',
      title: `Data hygiene: ${duplicateCount} potential duplicate${duplicateCount === 1 ? '' : 's'} & ${incompleteCount} incomplete lead${incompleteCount === 1 ? '' : 's'}`,
      detail: 'Run the Lead Agent to review duplicates and queue enrichment tasks for your sales team.',
      confidence: 92,
      source: 'CRM Data Hygiene Check',
      route: '/leads',
      suggestedAgent: 'lead',
    });
  }

  return {
    greeting: getTimeGreeting(ctx.userName),
    roleFocus: getRoleFocusLabel(ctx.roleCode),
    kpis: {
      openOpportunities,
      pipelineValue,
      weightedPipeline,
      atRiskDeals: stalledDeals.length,
      pendingFollowUps: Number(activityStats?.pending_count ?? 0),
      overdueReceivables: Number(invoiceStats?.overdue_balance ?? 0),
      overdueInvoiceCount: Number(invoiceStats?.overdue_count ?? 0),
      openTickets: Number(ticketStats?.open_count ?? 0),
      delayedProjects: projectRisks.length,
      renewalsDue60d: renewalRisks.length,
    },
    forecast: {
      quarterWonActual,
      weightedOpenPipeline: weightedPipeline,
      projectedQuarterRevenue,
      quarterTargetEstimate,
      attainmentPct,
      gapToTarget,
    },
    recommendations,
    leadIntelligence: {
      totalOpenLeads: leadRows.length,
      highIntentCount,
      duplicateCount,
      incompleteCount,
      topLeads: scoredLeads.slice(0, 10),
    },
    stalledDeals,
    overdueCollections,
    projectRisks,
    supportRisks,
    renewalRisks,
    pendingAiActions: Number(pendingActionsRow?.c ?? 0),
    isEmptyWorkspace,
  };
}

export async function gatherGroundedCrmContext(
  ctx: AuthContext,
  options?: { module?: string; entityId?: string; queryText?: string },
): Promise<{ contextText: string; citations: Array<{ label: string; route: string; type: string }> }> {
  const tid = ctx.tenantId;
  const snapshot = await buildCommandCentreSnapshot(ctx);
  const citations: Array<{ label: string; route: string; type: string }> = [];
  const blocks: string[] = [];

  blocks.push(
    `WORKSPACE SUMMARY: Tenant="${ctx.tenantName}" (${ctx.tenantCode}), User="${ctx.userName}", Role="${ctx.roleName}".`,
    `KPIs: Open opportunities=${snapshot.kpis.openOpportunities}, Pipeline INR=${Math.round(snapshot.kpis.pipelineValue)}, Weighted Pipeline INR=${Math.round(snapshot.kpis.weightedPipeline)}, At-risk deals=${snapshot.kpis.atRiskDeals}, Pending follow-ups=${snapshot.kpis.pendingFollowUps}, Overdue receivables INR=${Math.round(snapshot.kpis.overdueReceivables)} (${snapshot.kpis.overdueInvoiceCount} invoices), Open tickets=${snapshot.kpis.openTickets}, Delayed projects=${snapshot.kpis.delayedProjects}, Renewals due 60d=${snapshot.kpis.renewalsDue60d}.`,
  );

  if (snapshot.leadIntelligence.topLeads.length && can(ctx.permissions, 'leads:read')) {
    blocks.push(
      'TOP SCORED LEADS:\n' +
        snapshot.leadIntelligence.topLeads
          .slice(0, 6)
          .map(
            (l) =>
              `- [${l.code}] ${l.contact_name} @ ${l.company_name ?? 'Unknown'} | Status=${l.status} | EstVal=${l.estimated_value} | ConvProb=${l.conversion_probability}% | Owner=${l.owner_name ?? 'Unassigned'} | Signals=${l.signals.join(', ')}`,
          )
          .join('\n'),
    );
    citations.push({ label: `${snapshot.leadIntelligence.totalOpenLeads} open leads`, route: '/leads', type: 'leads' });
  }

  if (snapshot.stalledDeals.length && can(ctx.permissions, 'opportunities:read')) {
    blocks.push(
      'AT-RISK / STALLED OPPORTUNITIES:\n' +
        snapshot.stalledDeals
          .slice(0, 6)
          .map(
            (o) =>
              `- [${o.code}] ${o.name} | Account=${o.account_name ?? 'N/A'} | Stage=${o.stage} | Amount=${o.amount} | Prob=${o.probability}% | Owner=${o.owner_name ?? 'Unassigned'} | Risk=${o.risk_reason}`,
          )
          .join('\n'),
    );
    citations.push({ label: `${snapshot.stalledDeals.length} at-risk deals`, route: '/opportunities', type: 'opportunities' });
  }

  if (snapshot.overdueCollections.length && can(ctx.permissions, 'invoices:read')) {
    blocks.push(
      'OVERDUE INVOICES:\n' +
        snapshot.overdueCollections
          .slice(0, 6)
          .map(
            (i) =>
              `- [${i.code}] Account=${i.account_name ?? 'N/A'} | Balance=${i.balance} | Due=${i.due_date} | DaysOverdue=${i.days_overdue} | Priority=${i.priority}`,
          )
          .join('\n'),
    );
    citations.push({ label: `${snapshot.overdueCollections.length} overdue invoices`, route: '/finance', type: 'invoices' });
  }

  if (snapshot.projectRisks.length && can(ctx.permissions, 'projects:read')) {
    blocks.push(
      'AT-RISK PROJECTS:\n' +
        snapshot.projectRisks
          .slice(0, 5)
          .map(
            (p) =>
              `- [${p.code}] ${p.name} | Account=${p.account_name ?? 'N/A'} | Health=${p.health} | Progress=${p.progress}% | ${p.risk_summary}`,
          )
          .join('\n'),
    );
    citations.push({ label: `${snapshot.projectRisks.length} projects at risk`, route: '/projects', type: 'projects' });
  }

  if (snapshot.supportRisks.length && can(ctx.permissions, 'tickets:read')) {
    blocks.push(
      'PRIORITY SUPPORT TICKETS:\n' +
        snapshot.supportRisks
          .slice(0, 5)
          .map(
            (t) =>
              `- [${t.code}] ${t.subject} | Account=${t.account_name ?? 'N/A'} | Priority=${t.priority} | Status=${t.status} | SLABreached=${t.sla_breached} | Repeat60d=${t.repeat_issue_count}`,
          )
          .join('\n'),
    );
    citations.push({ label: `${snapshot.supportRisks.length} priority tickets`, route: '/tickets', type: 'tickets' });
  }

  if (snapshot.renewalRisks.length && can(ctx.permissions, 'contracts:read')) {
    blocks.push(
      'UPCOMING CONTRACT RENEWALS (60 DAYS):\n' +
        snapshot.renewalRisks
          .slice(0, 5)
          .map(
            (c) =>
              `- [${c.code}] Account=${c.account_name ?? 'N/A'} | Type=${c.type} | Value=${c.value} | End=${c.end_on} (${c.days_to_expiry}d) | ChurnRisk=${c.churn_risk}`,
          )
          .join('\n'),
    );
    citations.push({ label: `${snapshot.renewalRisks.length} renewals due`, route: '/contracts', type: 'contracts' });
  }

  // Standalone Tasks & Lead Allocation queue summary for Ask flo / Copilot
  if (can(ctx.permissions, 'tasks:read')) {
    const openTasks = await query<{ code: string; title: string; category: string; priority: string; status: string; due_date: string | null; owner_name: string | null }>(
      `SELECT tk.code, tk.title, tk.category, tk.priority, tk.status, tk.due_date::text AS due_date, u.full_name AS owner_name
         FROM tasks tk
         LEFT JOIN users u ON u.id = tk.owner_id
        WHERE tk.tenant_id = $1 AND tk.status NOT IN ('completed','cancelled')
        ORDER BY (tk.due_date < now()) DESC, tk.due_date ASC NULLS LAST
        LIMIT 8`,
      [tid],
    );
    if (openTasks.length) {
      blocks.push(
        'OPEN & OVERDUE TASKS:\n' +
          openTasks
            .map((t) => `- [${t.code}] ${t.title} | Category=${t.category} | Priority=${t.priority} | Status=${t.status} | Due=${t.due_date ?? 'N/A'} | Owner=${t.owner_name ?? 'Unassigned'}`)
            .join('\n'),
      );
      citations.push({ label: `${openTasks.length} active tasks`, route: '/tasks', type: 'tasks' });
    }
  }

  // Optional targeted record detail (strictly tenant-scoped and RBAC-checked)
  if (options?.entityId && options?.module) {
    const detail = await loadSpecificRecordContext(ctx, options.module, options.entityId);
    if (detail) {
      blocks.push(`ACTIVE RECORD FOCUS:\n${detail.text}`);
      citations.unshift({ label: detail.label, route: detail.route, type: options.module });
    }
  }

  // Team directory (names + roles for assignment suggestions)
  const team = await query<{ id: string; full_name: string; role_name: string }>(
    `SELECT u.id, u.full_name, r.name AS role_name
       FROM tenant_users tu
       JOIN users u ON u.id = tu.user_id
       JOIN roles r ON r.id = tu.role_id
      WHERE tu.tenant_id = $1 AND tu.status = 'active' AND u.status = 'active'
      ORDER BY u.full_name ASC LIMIT 20`,
    [tid],
  );
  if (team.length) {
    blocks.push('TEAM MEMBERS:\n' + team.map((m) => `- ${m.full_name} (${m.role_name}) [id:${m.id}]`).join('\n'));
  }

  // Tenant knowledge base documents
  const kbDocs = await query<{ title: string; category: string; content: string }>(
    `SELECT title, category, content
       FROM ai_knowledge_docs
      WHERE tenant_id = $1
      ORDER BY updated_at DESC
      LIMIT 6`,
    [tid],
  );
  if (kbDocs.length) {
    blocks.push(
      'COMPANY KNOWLEDGE BASE:\n' +
        kbDocs.map((d) => `- [${d.category}] ${d.title}: ${d.content.slice(0, 600)}`).join('\n'),
    );
    citations.push({ label: `${kbDocs.length} company knowledge doc${kbDocs.length === 1 ? '' : 's'}`, route: '/flo', type: 'knowledge' });
  }

  return {
    contextText: `<CRM_DATA_BEGIN>\n${blocks.join('\n\n')}\n<CRM_DATA_END>`,
    citations: citations.slice(0, 6),
  };
}

async function loadSpecificRecordContext(
  ctx: AuthContext,
  module: string,
  entityId: string,
): Promise<{ text: string; label: string; route: string } | null> {
  const tid = ctx.tenantId;
  if (!/^[0-9a-f-]{36}$/i.test(entityId)) return null;

  if (module === 'accounts' && can(ctx.permissions, 'accounts:read')) {
    const acc = await one<any>('SELECT * FROM accounts WHERE id = $1 AND tenant_id = $2', [entityId, tid]);
    if (!acc) return null;
    const [opps, invoices, tickets, projects, contracts] = await Promise.all([
      can(ctx.permissions, 'opportunities:read')
        ? query<any>('SELECT code, name, stage, amount, probability FROM opportunities WHERE account_id = $1 AND tenant_id = $2 LIMIT 8', [entityId, tid])
        : Promise.resolve([]),
      can(ctx.permissions, 'invoices:read')
        ? query<any>('SELECT code, status, total, balance, due_date FROM invoices WHERE account_id = $1 AND tenant_id = $2 LIMIT 8', [entityId, tid])
        : Promise.resolve([]),
      can(ctx.permissions, 'tickets:read')
        ? query<any>('SELECT code, subject, priority, status, sla_breached FROM tickets WHERE account_id = $1 AND tenant_id = $2 LIMIT 8', [entityId, tid])
        : Promise.resolve([]),
      can(ctx.permissions, 'projects:read')
        ? query<any>('SELECT code, name, status, health, progress FROM projects WHERE account_id = $1 AND tenant_id = $2 LIMIT 5', [entityId, tid])
        : Promise.resolve([]),
      can(ctx.permissions, 'contracts:read')
        ? query<any>('SELECT code, type, value, status, end_on FROM contracts WHERE account_id = $1 AND tenant_id = $2 LIMIT 5', [entityId, tid])
        : Promise.resolve([]),
    ]);
    return {
      label: `Account: ${acc.legal_name}`,
      route: `/accounts/${acc.id}`,
      text: [
        `Account ${acc.legal_name} (${acc.code}) | Industry=${acc.industry ?? 'N/A'} | Tier=${acc.classification ?? 'standard'} | Status=${acc.status} | Health=${acc.health_score ?? 70} | City=${acc.city ?? 'N/A'} | Turnover=${acc.turnover_band ?? 'N/A'}`,
        `Opportunities (${opps.length}): ${JSON.stringify(opps)}`,
        `Invoices (${invoices.length}): ${JSON.stringify(invoices)}`,
        `Tickets (${tickets.length}): ${JSON.stringify(tickets)}`,
        `Projects (${projects.length}): ${JSON.stringify(projects)}`,
        `Contracts (${contracts.length}): ${JSON.stringify(contracts)}`,
      ].join('\n'),
    };
  }

  if (module === 'tickets' && can(ctx.permissions, 'tickets:read')) {
    const t = await one<any>(
      `SELECT t.*, a.legal_name AS account_name FROM tickets t LEFT JOIN accounts a ON a.id = t.account_id WHERE t.id = $1 AND t.tenant_id = $2`,
      [entityId, tid],
    );
    if (!t) return null;
    const comments = await query<any>(
      'SELECT author_name, body, is_internal, created_at FROM ticket_comments WHERE ticket_id = $1 AND tenant_id = $2 ORDER BY created_at DESC LIMIT 8',
      [entityId, tid],
    );
    return {
      label: `Ticket ${t.code}`,
      route: `/tickets/${t.id}`,
      text: `Ticket [${t.code}] ${t.subject} | Account=${t.account_name ?? 'N/A'} | Priority=${t.priority} | Severity=${t.severity} | Status=${t.status} | SLABreached=${t.sla_breached}\nDescription: ${t.description ?? 'None'}\nRecent Comments: ${JSON.stringify(comments)}`,
    };
  }

  if (module === 'projects' && can(ctx.permissions, 'projects:read')) {
    const p = await one<any>(
      `SELECT p.*, a.legal_name AS account_name FROM projects p LEFT JOIN accounts a ON a.id = p.account_id WHERE p.id = $1 AND p.tenant_id = $2`,
      [entityId, tid],
    );
    if (!p) return null;
    const [milestones, tasks] = await Promise.all([
      query<any>('SELECT name, phase, status, due_on, amount FROM project_milestones WHERE project_id = $1 AND tenant_id = $2 ORDER BY sort_order', [entityId, tid]),
      query<any>('SELECT title, status, priority, due_on FROM project_tasks WHERE project_id = $1 AND tenant_id = $2 LIMIT 12', [entityId, tid]),
    ]);
    return {
      label: `Project ${p.code}`,
      route: `/projects/${p.id}`,
      text: `Project [${p.code}] ${p.name} | Account=${p.account_name ?? 'N/A'} | Status=${p.status} | Health=${p.health} | Progress=${p.progress}% | Due=${p.due_on}\nMilestones: ${JSON.stringify(milestones)}\nTasks: ${JSON.stringify(tasks)}`,
    };
  }

  if (module === 'invoices' && can(ctx.permissions, 'invoices:read')) {
    const inv = await one<any>(
      `SELECT i.*, a.legal_name AS account_name FROM invoices i LEFT JOIN accounts a ON a.id = i.account_id WHERE i.id = $1 AND i.tenant_id = $2`,
      [entityId, tid],
    );
    if (!inv) return null;
    return {
      label: `Invoice ${inv.code}`,
      route: `/invoices/${inv.id}`,
      text: `Invoice [${inv.code}] Account=${inv.account_name ?? 'N/A'} | Status=${inv.status} | Total=${inv.total} | Paid=${inv.amount_paid} | Balance=${inv.balance} | Due=${inv.due_date} | CGST=${inv.cgst} SGST=${inv.sgst} IGST=${inv.igst}`,
    };
  }

  if (module === 'quotations' && can(ctx.permissions, 'quotations:read')) {
    const q = await one<any>(
      `SELECT q.*, a.legal_name AS account_name FROM quotations q LEFT JOIN accounts a ON a.id = q.account_id WHERE q.id = $1 AND q.tenant_id = $2`,
      [entityId, tid],
    );
    if (!q) return null;
    const sections = Array.isArray(q.sections_config) ? q.sections_config : [];
    const enabledSectionTitles = sections.filter((s: any) => s?.enabled).map((s: any) => s.title);
    const scopeItems = Array.isArray(q.scope_items) ? q.scope_items : [];
    return {
      label: `Quotation ${q.code}`,
      route: `/quotations/${q.id}`,
      text: `Quotation [${q.code}] ${q.title} | Format=${q.document_type ?? 'commercial_quotation'} | Category=${q.proposal_category ?? 'standard'} | Account=${q.account_name ?? 'N/A'} | Status=${q.status} | Total=${q.total} | ValidUntil=${q.valid_until} | ActiveSections=${enabledSectionTitles.join(', ') || 'Default'} | ScopeOfWorkPhases=${scopeItems.length}`,
    };
  }

  return null;
}
