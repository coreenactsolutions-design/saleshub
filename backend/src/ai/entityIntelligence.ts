import { one, query } from '../db';
import { can } from '../core/permissions';
import { forbidden, notFound } from '../core/http';
import type { AuthContext } from '../middleware/auth';
import { analyzeEntityTimeline, type TimelineIntelligenceResult } from './timelineIntelligence';

export interface MethodologyFactor {
  factor: string;
  impact: string;
  evidence: string;
}

export interface LeadIntelligenceReport {
  leadId: string;
  leadScore: number;
  conversionProbability: number;
  qualificationCompleteness: number;
  buyingIntent: string;
  requirementSummary: string;
  decisionMakerInfo: string;
  budgetStatus: string;
  competitorInfo: string;
  recommendedNextAction: string;
  methodology: MethodologyFactor[];
  signals: string[];
  missingFields: string[];
  isDuplicate: boolean;
  sourceRefs: Array<{ id: string; type: string; label: string; occurredAt?: string }>;
  timeline: TimelineIntelligenceResult;
  disclaimer: string;
  computedAt: string;
}

export interface OpportunityIntelligenceReport {
  opportunityId: string;
  winProbability: number;
  dealHealth: 'healthy' | 'watch' | 'at_risk' | 'critical';
  commercialRisk: 'low' | 'medium' | 'high';
  expectedClosureRisk: string;
  stakeholderEngagement: string;
  budgetNegotiationStatus: string;
  competitorPositioning: string;
  recommendedNextAction: string;
  methodology: MethodologyFactor[];
  riskFactors: string[];
  positiveSignals: string[];
  sourceRefs: Array<{ id: string; type: string; label: string; occurredAt?: string }>;
  timeline: TimelineIntelligenceResult;
  disclaimer: string;
  computedAt: string;
}

export interface Customer360IntelligenceReport {
  accountId: string;
  healthScore: number;
  satisfactionTier: 'advocate' | 'satisfied' | 'stable' | 'watch' | 'at_risk';
  sentiment: string;
  renewalRisk: 'low' | 'medium' | 'high';
  commercialFootprint: {
    lifetimeBilled: number;
    overdueBalance: number;
    openPipeline: number;
    activeContracts: number;
    openTickets: number;
    activeProjects: number;
  };
  crossSellOpportunities: string[];
  keyRisks: string[];
  recommendedActions: string[];
  summary: string;
  methodology: MethodologyFactor[];
  sourceRefs: Array<{ id: string; type: string; label: string; occurredAt?: string }>;
  timeline: TimelineIntelligenceResult;
  computedAt: string;
}

const METHODOLOGY_DISCLAIMER =
  'Scores and predictions are probabilistic estimates derived from live CRM records, timeline signals, and historical tenant outcomes — not guaranteed results.';

/**
 * Pure deterministic Lead Intelligence scoring calculator (unit-testable).
 */
export function computeLeadScoreBreakdown(params: {
  lead: Record<string, any>;
  timeline: TimelineIntelligenceResult;
  historicalConversionRate: number;
  isDuplicate: boolean;
}) {
  const { lead, timeline, historicalConversionRate, isDuplicate } = params;
  const methodology: MethodologyFactor[] = [];
  const signals: string[] = [];
  const missingFields: string[] = [];

  // Qualification completeness across 8 BANT + contact dimensions
  const checks: Array<[string, boolean]> = [
    ['Email', Boolean(lead.email)],
    ['Phone', Boolean(lead.phone)],
    ['Company', Boolean(lead.company_name)],
    ['Industry', Boolean(lead.industry)],
    ['Budget confirmed', Boolean(lead.budget_confirmed)],
    ['Decision authority', Boolean(lead.authority)],
    ['Timeline', Boolean(lead.timeline)],
    ['Requirement', Boolean(lead.requirement || timeline.requirements.length)],
  ];
  const filledCount = checks.filter(([, ok]) => ok).length;
  for (const [label, ok] of checks) {
    if (!ok) missingFields.push(label);
  }
  const qualificationCompleteness = Math.round((filledCount / checks.length) * 100);

  let score = Math.round(historicalConversionRate * 0.35) + 18;
  methodology.push({
    factor: 'Historical baseline',
    impact: `+${score}`,
    evidence: `Calibrated from ${Math.round(historicalConversionRate)}% tenant conversion baseline`,
  });

  if (lead.budget_confirmed) {
    score += 18;
    signals.push('Budget confirmed');
    methodology.push({ factor: 'Budget verification', impact: '+18', evidence: 'Lead budget_confirmed flag is true' });
  }
  if (lead.authority) {
    score += 10;
    signals.push(`Authority mapped: ${lead.authority}`);
    methodology.push({ factor: 'Decision-maker access', impact: '+10', evidence: String(lead.authority) });
  }
  if (lead.timeline) {
    score += 8;
    signals.push(`Timeline: ${lead.timeline}`);
    methodology.push({ factor: 'Target timeline', impact: '+8', evidence: String(lead.timeline) });
  }
  if (Number(lead.estimated_value) >= 500_000) {
    score += 10;
    signals.push(`High deal value (₹${Number(lead.estimated_value).toLocaleString('en-IN')})`);
    methodology.push({ factor: 'Commercial size', impact: '+10', evidence: `Estimated value ≥ ₹5L` });
  } else if (Number(lead.estimated_value) > 0) {
    score += 5;
  }

  // Timeline & remark intent modulation
  if (timeline.customerIntent === 'interested') {
    score += 14;
    signals.push('High buying intent in recent remarks');
    methodology.push({ factor: 'Timeline intent (Interested)', impact: '+14', evidence: `${timeline.sourceEventCount} interaction(s) analysed` });
  } else if (timeline.customerIntent === 'postponing') {
    score -= 14;
    methodology.push({ factor: 'Timeline intent (Postponing)', impact: '-14', evidence: 'Deferral cues detected in remarks' });
  } else if (timeline.customerIntent === 'not_interested') {
    score -= 35;
    methodology.push({ factor: 'Timeline intent (Not interested)', impact: '-35', evidence: 'Disengagement signals detected' });
  }

  if (timeline.objections.some((o) => o.category === 'pricing')) {
    score -= 6;
    methodology.push({ factor: 'Pricing objection', impact: '-6', evidence: 'Commercial objection recorded on timeline' });
  }
  if (timeline.contradictions.length > 0) {
    score -= 8;
    methodology.push({ factor: 'Timeline contradiction', impact: '-8', evidence: timeline.contradictions[0].detail });
  }
  if (isDuplicate) {
    score -= 10;
    methodology.push({ factor: 'Potential duplicate record', impact: '-10', evidence: 'Matching email or phone exists on another active lead' });
  }

  const leadScore = Math.max(5, Math.min(98, score));
  const conversionProbability = Math.max(5, Math.min(95, Math.round(leadScore * 0.92)));

  const competitorObjections = timeline.objections.filter((o) => o.category === 'competition').map((o) => o.detail);
  const competitorInfo = competitorObjections.length
    ? competitorObjections.join('; ')
    : 'No competitor mentioned in recorded remarks.';

  return {
    leadScore,
    conversionProbability,
    qualificationCompleteness,
    buyingIntent: timeline.customerIntent,
    requirementSummary:
      lead.requirement ||
      timeline.requirements.slice(0, 2).join('; ') ||
      'Requirement not yet detailed — capture scope during discovery call.',
    decisionMakerInfo: lead.authority
      ? `${lead.authority} (mapped)`
      : timeline.stakeholders[0]
      ? `${timeline.stakeholders[0].name} (${timeline.stakeholders[0].role})`
      : 'Decision-maker not yet identified.',
    budgetStatus: timeline.commercials.budgetStatus,
    competitorInfo,
    recommendedNextAction: timeline.recommendedNextAction,
    methodology,
    signals: signals.length ? signals : ['Active lead in pipeline'],
    missingFields,
    isDuplicate,
  };
}

export async function analyzeLeadIntelligence(
  ctx: AuthContext,
  leadId: string,
  options?: { useLlm?: boolean; triggerEvent?: string },
): Promise<LeadIntelligenceReport> {
  if (!can(ctx.permissions, 'leads:read')) throw forbidden('Missing permission: leads:read');
  const tid = ctx.tenantId;
  const lead = await one<any>('SELECT * FROM leads WHERE id = $1 AND tenant_id = $2', [leadId, tid]);
  if (!lead) throw notFound('Lead not found');

  const [timeline, hist, dupRow] = await Promise.all([
    analyzeEntityTimeline(ctx, 'lead', leadId, options),
    one<{ total: number; converted: number }>(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'converted')::int AS converted
         FROM leads WHERE tenant_id = $1`,
      [tid],
    ),
    one<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM leads
        WHERE tenant_id = $1 AND id <> $2 AND status NOT IN ('disqualified')
          AND (
            ($3::text IS NOT NULL AND $3 <> '' AND lower(email) = lower($3))
            OR ($4::text IS NOT NULL AND length(regexp_replace($4, '\\D', '', 'g')) >= 7
                AND regexp_replace(COALESCE(phone,''), '\\D', '', 'g') = regexp_replace($4, '\\D', '', 'g'))
          )`,
      [tid, leadId, lead.email ?? '', lead.phone ?? ''],
    ),
  ]);

  const historicalConversionRate =
    hist && hist.total >= 3 ? Math.round((hist.converted / hist.total) * 100) : 32;

  const calc = computeLeadScoreBreakdown({
    lead,
    timeline,
    historicalConversionRate,
    isDuplicate: Number(dupRow?.c ?? 0) > 0,
  });

  await query(
    `INSERT INTO ai_lead_scores (
       tenant_id, lead_id, lead_score, conversion_probability, qualification_completeness,
       buying_intent, requirement_summary, decision_maker_info, budget_status, competitor_info,
       recommended_next_action, methodology, signals, missing_fields, is_duplicate, source_refs, computed_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14::jsonb,$15,$16::jsonb,now())
     ON CONFLICT (tenant_id, lead_id)
     DO UPDATE SET
       lead_score = EXCLUDED.lead_score,
       conversion_probability = EXCLUDED.conversion_probability,
       qualification_completeness = EXCLUDED.qualification_completeness,
       buying_intent = EXCLUDED.buying_intent,
       requirement_summary = EXCLUDED.requirement_summary,
       decision_maker_info = EXCLUDED.decision_maker_info,
       budget_status = EXCLUDED.budget_status,
       competitor_info = EXCLUDED.competitor_info,
       recommended_next_action = EXCLUDED.recommended_next_action,
       methodology = EXCLUDED.methodology,
       signals = EXCLUDED.signals,
       missing_fields = EXCLUDED.missing_fields,
       is_duplicate = EXCLUDED.is_duplicate,
       source_refs = EXCLUDED.source_refs,
       computed_at = now()`,
    [
      tid,
      leadId,
      calc.leadScore,
      calc.conversionProbability,
      calc.qualificationCompleteness,
      calc.buyingIntent,
      calc.requirementSummary,
      calc.decisionMakerInfo,
      calc.budgetStatus,
      calc.competitorInfo,
      calc.recommendedNextAction,
      JSON.stringify(calc.methodology),
      JSON.stringify(calc.signals),
      JSON.stringify(calc.missingFields),
      calc.isDuplicate,
      JSON.stringify(timeline.sourceRefs),
    ],
  );

  return {
    leadId,
    ...calc,
    sourceRefs: timeline.sourceRefs,
    timeline,
    disclaimer: METHODOLOGY_DISCLAIMER,
    computedAt: new Date().toISOString(),
  };
}

/**
 * Pure deterministic Opportunity Intelligence calculator (unit-testable).
 */
export function computeOpportunityPrediction(params: {
  opp: Record<string, any>;
  timeline: TimelineIntelligenceResult;
  historicalWinRate: number;
  openQuotesCount: number;
  decisionMakersCount: number;
}) {
  const { opp, timeline, historicalWinRate, openQuotesCount, decisionMakersCount } = params;
  const methodology: MethodologyFactor[] = [];
  const riskFactors: string[] = [];
  const positiveSignals: string[] = [];

  const stageBaseline: Record<string, number> = {
    qualification: 20,
    discovery: 35,
    proposal: 55,
    negotiation: 72,
    won: 100,
    lost: 0,
  };
  let prob = Math.round(((stageBaseline[opp.stage] ?? 35) * 0.7) + (historicalWinRate * 0.3));
  methodology.push({
    factor: `Stage & historical calibration (${opp.stage})`,
    impact: `${prob}% base`,
    evidence: `Blends stage benchmark with ${Math.round(historicalWinRate)}% historical tenant win rate`,
  });

  if (timeline.customerIntent === 'interested') {
    prob += 12;
    positiveSignals.push('Positive buying intent in recent conversations');
    methodology.push({ factor: 'Timeline intent (Interested)', impact: '+12%', evidence: timeline.summary });
  } else if (timeline.customerIntent === 'postponing') {
    prob -= 18;
    riskFactors.push('Customer signalled deferral / postponement in remarks');
    methodology.push({ factor: 'Timeline intent (Postponing)', impact: '-18%', evidence: 'Postponement signals detected' });
  } else if (timeline.customerIntent === 'not_interested') {
    prob -= 35;
    riskFactors.push('Strong disengagement / non-interest cues on timeline');
  }

  const pricingObjection = timeline.objections.some((o) => o.category === 'pricing');
  if (pricingObjection) {
    prob -= 10;
    riskFactors.push('Unresolved pricing or discount objection');
    methodology.push({ factor: 'Commercial / pricing objection', impact: '-10%', evidence: 'Raised in timeline discussion' });
  }

  if (timeline.contradictions.length > 0) {
    prob -= 8;
    riskFactors.push(`Contradiction detected: ${timeline.contradictions[0].detail}`);
    methodology.push({ factor: 'Timeline contradiction', impact: '-8%', evidence: timeline.contradictions[0].detail });
  }

  const daysInactive = Math.max(0, Math.floor((Date.now() - new Date(opp.updated_at ?? Date.now()).getTime()) / 86_400_000));
  if (daysInactive >= 10 && !['won', 'lost'].includes(opp.stage)) {
    prob -= 12;
    riskFactors.push(`No stage or pipeline activity for ${daysInactive} days`);
    methodology.push({ factor: 'Deal stall / inactivity', impact: '-12%', evidence: `${daysInactive} days since last update` });
  }

  const closeDatePassed = opp.expected_close_on ? new Date(opp.expected_close_on).getTime() < Date.now() : false;
  if (closeDatePassed && !['won', 'lost'].includes(opp.stage)) {
    prob -= 10;
    riskFactors.push(`Expected close date (${String(opp.expected_close_on).slice(0, 10)}) has passed`);
  }

  if (openQuotesCount > 0) {
    prob += 6;
    positiveSignals.push(`${openQuotesCount} quotation(s) submitted`);
  }
  if (decisionMakersCount > 0) {
    prob += 7;
    positiveSignals.push(`${decisionMakersCount} decision-maker(s) mapped on account`);
  } else {
    riskFactors.push('No confirmed decision-maker contact linked to the account');
  }

  const winProbability =
    opp.stage === 'won' ? 100 : opp.stage === 'lost' ? 0 : Math.max(5, Math.min(95, prob));

  const commercialRisk: 'low' | 'medium' | 'high' =
    pricingObjection && (Number(opp.amount) >= 500_000 || timeline.contradictions.length > 0)
      ? 'high'
      : pricingObjection || timeline.objections.some((o) => o.category === 'competition')
      ? 'medium'
      : 'low';

  const dealHealth: 'healthy' | 'watch' | 'at_risk' | 'critical' =
    riskFactors.length >= 3 || (closeDatePassed && daysInactive >= 12)
      ? 'critical'
      : riskFactors.length >= 2 || commercialRisk === 'high'
      ? 'at_risk'
      : riskFactors.length === 1
      ? 'watch'
      : 'healthy';

  const expectedClosureRisk = closeDatePassed
    ? `Overdue close target (${String(opp.expected_close_on).slice(0, 10)}) — revise forecast or accelerate sign-off.`
    : daysInactive >= 10
    ? `Slippage risk: ${daysInactive} days without movement ahead of ${opp.expected_close_on ? String(opp.expected_close_on).slice(0, 10) : 'target close'}.`
    : opp.expected_close_on
    ? `On track toward ${String(opp.expected_close_on).slice(0, 10)} (${timeline.commitments.length} open commitment(s)).`
    : 'Close date not set — forecast reliability is reduced.';

  const stakeholderEngagement =
    decisionMakersCount > 0
      ? `${decisionMakersCount} decision-maker(s) engaged across ${timeline.sourceEventCount} recorded interaction(s).`
      : `Low executive coverage: ${timeline.stakeholders.length} stakeholder(s) noted, no confirmed decision-maker mapped.`;

  const competitorMentions = [
    opp.competitors,
    ...timeline.objections.filter((o) => o.category === 'competition').map((o) => o.detail),
  ].filter(Boolean);

  return {
    winProbability,
    dealHealth,
    commercialRisk,
    expectedClosureRisk,
    stakeholderEngagement,
    budgetNegotiationStatus: `${timeline.commercials.budgetStatus} · ${timeline.commercials.approvalStatus}`,
    competitorPositioning: competitorMentions.length
      ? competitorMentions.join(' | ')
      : 'No active competitor threat detected on this deal.',
    recommendedNextAction: timeline.recommendedNextAction,
    methodology,
    riskFactors,
    positiveSignals: positiveSignals.length ? positiveSignals : ['Active opportunity in pipeline'],
  };
}

export async function analyzeOpportunityIntelligence(
  ctx: AuthContext,
  opportunityId: string,
  options?: { useLlm?: boolean; triggerEvent?: string },
): Promise<OpportunityIntelligenceReport> {
  if (!can(ctx.permissions, 'opportunities:read')) throw forbidden('Missing permission: opportunities:read');
  const tid = ctx.tenantId;
  const opp = await one<any>(
    `SELECT o.*, a.legal_name AS account_name
       FROM opportunities o LEFT JOIN accounts a ON a.id = o.account_id
      WHERE o.id = $1 AND o.tenant_id = $2`,
    [opportunityId, tid],
  );
  if (!opp) throw notFound('Opportunity not found');

  const [timeline, hist, quoteRow, dmRow] = await Promise.all([
    analyzeEntityTimeline(ctx, 'opportunity', opportunityId, options),
    one<{ closed: number; won: number }>(
      `SELECT COUNT(*) FILTER (WHERE stage IN ('won','lost'))::int AS closed,
              COUNT(*) FILTER (WHERE stage = 'won')::int AS won
         FROM opportunities WHERE tenant_id = $1`,
      [tid],
    ),
    one<{ c: number }>('SELECT COUNT(*)::int AS c FROM quotations WHERE tenant_id = $1 AND opportunity_id = $2', [tid, opportunityId]),
    opp.account_id
      ? one<{ c: number }>('SELECT COUNT(*)::int AS c FROM contacts WHERE tenant_id = $1 AND account_id = $2 AND decision_maker = true', [tid, opp.account_id])
      : Promise.resolve({ c: 0 }),
  ]);

  const historicalWinRate = hist && hist.closed >= 3 ? Math.round((hist.won / hist.closed) * 100) : 42;
  const calc = computeOpportunityPrediction({
    opp,
    timeline,
    historicalWinRate,
    openQuotesCount: Number(quoteRow?.c ?? 0),
    decisionMakersCount: Number(dmRow?.c ?? 0),
  });

  await query(
    `INSERT INTO ai_opportunity_predictions (
       tenant_id, opportunity_id, win_probability, deal_health, commercial_risk,
       expected_closure_risk, stakeholder_engagement, budget_negotiation_status,
       competitor_positioning, recommended_next_action, methodology, risk_factors,
       positive_signals, source_refs, computed_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,$14::jsonb,now())
     ON CONFLICT (tenant_id, opportunity_id)
     DO UPDATE SET
       win_probability = EXCLUDED.win_probability,
       deal_health = EXCLUDED.deal_health,
       commercial_risk = EXCLUDED.commercial_risk,
       expected_closure_risk = EXCLUDED.expected_closure_risk,
       stakeholder_engagement = EXCLUDED.stakeholder_engagement,
       budget_negotiation_status = EXCLUDED.budget_negotiation_status,
       competitor_positioning = EXCLUDED.competitor_positioning,
       recommended_next_action = EXCLUDED.recommended_next_action,
       methodology = EXCLUDED.methodology,
       risk_factors = EXCLUDED.risk_factors,
       positive_signals = EXCLUDED.positive_signals,
       source_refs = EXCLUDED.source_refs,
       computed_at = now()`,
    [
      tid,
      opportunityId,
      calc.winProbability,
      calc.dealHealth,
      calc.commercialRisk,
      calc.expectedClosureRisk,
      calc.stakeholderEngagement,
      calc.budgetNegotiationStatus,
      calc.competitorPositioning,
      calc.recommendedNextAction,
      JSON.stringify(calc.methodology),
      JSON.stringify(calc.riskFactors),
      JSON.stringify(calc.positiveSignals),
      JSON.stringify(timeline.sourceRefs),
    ],
  );

  return {
    opportunityId,
    ...calc,
    sourceRefs: timeline.sourceRefs,
    timeline,
    disclaimer: METHODOLOGY_DISCLAIMER,
    computedAt: new Date().toISOString(),
  };
}

export async function analyzeCustomerIntelligence(
  ctx: AuthContext,
  accountId: string,
  options?: { useLlm?: boolean; triggerEvent?: string },
): Promise<Customer360IntelligenceReport> {
  if (!can(ctx.permissions, 'accounts:read')) throw forbidden('Missing permission: accounts:read');
  const tid = ctx.tenantId;
  const acc = await one<any>('SELECT * FROM accounts WHERE id = $1 AND tenant_id = $2', [accountId, tid]);
  if (!acc) throw notFound('Account not found');

  const [timeline, invStats, oppStats, ticketStats, contractStats, projectStats] = await Promise.all([
    analyzeEntityTimeline(ctx, 'account', accountId, options),
    one<{ billed: number; overdue: number }>(
      `SELECT COALESCE(SUM(total), 0)::float8 AS billed,
              COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND due_date < CURRENT_DATE), 0)::float8 AS overdue
         FROM invoices WHERE tenant_id = $1 AND account_id = $2`,
      [tid, accountId],
    ),
    one<{ open_val: number; open_count: number }>(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE stage NOT IN ('won','lost')), 0)::float8 AS open_val,
              COUNT(*) FILTER (WHERE stage NOT IN ('won','lost'))::int AS open_count
         FROM opportunities WHERE tenant_id = $1 AND account_id = $2`,
      [tid, accountId],
    ),
    one<{ open_count: number; breached: number }>(
      `SELECT COUNT(*) FILTER (WHERE status NOT IN ('resolved','closed'))::int AS open_count,
              COUNT(*) FILTER (WHERE sla_breached = true AND status NOT IN ('resolved','closed'))::int AS breached
         FROM tickets WHERE tenant_id = $1 AND account_id = $2`,
      [tid, accountId],
    ),
    one<{ active_count: number; expiring_60d: number }>(
      `SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active_count,
              COUNT(*) FILTER (WHERE status = 'active' AND end_on IS NOT NULL AND end_on <= CURRENT_DATE + interval '60 days')::int AS expiring_60d
         FROM contracts WHERE tenant_id = $1 AND account_id = $2`,
      [tid, accountId],
    ),
    one<{ active_count: number; red_count: number }>(
      `SELECT COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled'))::int AS active_count,
              COUNT(*) FILTER (WHERE health = 'red' AND status NOT IN ('completed','cancelled'))::int AS red_count
         FROM projects WHERE tenant_id = $1 AND account_id = $2`,
      [tid, accountId],
    ),
  ]);

  const footprint = {
    lifetimeBilled: Number(invStats?.billed ?? 0),
    overdueBalance: Number(invStats?.overdue ?? 0),
    openPipeline: Number(oppStats?.open_val ?? 0),
    activeContracts: Number(contractStats?.active_count ?? 0),
    openTickets: Number(ticketStats?.open_count ?? 0),
    activeProjects: Number(projectStats?.active_count ?? 0),
  };

  let health = Number(acc.health_score ?? 75);
  const keyRisks: string[] = [];
  const crossSellOpportunities: string[] = [];
  const recommendedActions: string[] = [];
  const methodology: MethodologyFactor[] = [
    { factor: 'Account baseline health', impact: `${health}/100`, evidence: `CRM health_score for ${acc.legal_name}` },
  ];

  if (Number(ticketStats?.breached ?? 0) > 0) {
    health -= 18;
    keyRisks.push(`${ticketStats?.breached} open support ticket(s) breaching SLA.`);
    recommendedActions.push('Escalate SLA-breaching support tickets and brief account owner before renewal outreach.');
    methodology.push({ factor: 'Support SLA breach', impact: '-18', evidence: 'Open breached ticket(s) on account' });
  }
  if (footprint.overdueBalance > 0) {
    health -= 12;
    keyRisks.push(`Overdue GST receivables of ₹${Math.round(footprint.overdueBalance).toLocaleString('en-IN')}.`);
    recommendedActions.push('Coordinate collections follow-up with finance executive before expanding credit.');
    methodology.push({ factor: 'Overdue receivables', impact: '-12', evidence: `₹${Math.round(footprint.overdueBalance).toLocaleString('en-IN')} past due` });
  }
  if (Number(projectStats?.red_count ?? 0) > 0) {
    health -= 15;
    keyRisks.push(`${projectStats?.red_count} active delivery project(s) marked red.`);
    recommendedActions.push('Conduct joint delivery recovery review with project manager and customer sponsor.');
  }
  if (timeline.sentiment === 'negative') {
    health -= 10;
    keyRisks.push('Negative conversation sentiment detected on recent timeline interactions.');
  } else if (timeline.sentiment === 'positive') {
    health += 6;
  }

  health = Math.max(10, Math.min(99, health));

  const renewalRisk: 'low' | 'medium' | 'high' =
    Number(contractStats?.expiring_60d ?? 0) > 0 && (health < 65 || footprint.openTickets >= 2 || footprint.overdueBalance > 0)
      ? 'high'
      : Number(contractStats?.expiring_60d ?? 0) > 0 || health < 60
      ? 'medium'
      : 'low';

  if (health >= 72 && footprint.activeContracts > 0) {
    crossSellOpportunities.push('Strong account health — pitch AI Automation & Analytics add-on or annual AMC multi-year lock-in.');
  }
  if (footprint.lifetimeBilled >= 500_000 && footprint.openPipeline === 0) {
    crossSellOpportunities.push('Established high-value customer with no active expansion deal — schedule quarterly business review (QBR).');
  }
  if (!crossSellOpportunities.length) {
    crossSellOpportunities.push('Stabilise active delivery and support commitments before positioning expansion modules.');
  }
  if (!recommendedActions.length) {
    recommendedActions.push(timeline.recommendedNextAction);
  }

  const satisfactionTier: Customer360IntelligenceReport['satisfactionTier'] =
    health >= 85 ? 'advocate' : health >= 72 ? 'satisfied' : health >= 58 ? 'stable' : health >= 42 ? 'watch' : 'at_risk';

  const summary = `${acc.legal_name} carries a ${health}/100 Customer 360 health score (${satisfactionTier}) with ${renewalRisk} renewal risk, ₹${Math.round(footprint.lifetimeBilled).toLocaleString('en-IN')} lifetime billed, and ${timeline.commitments.length} tracked timeline commitment(s).`;

  await query(
    `INSERT INTO ai_customer_insights (
       tenant_id, account_id, health_score, satisfaction_tier, sentiment, renewal_risk,
       commercial_footprint, cross_sell_opportunities, key_risks, recommended_actions,
       summary, methodology, source_refs, computed_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12::jsonb,$13::jsonb,now())
     ON CONFLICT (tenant_id, account_id)
     DO UPDATE SET
       health_score = EXCLUDED.health_score,
       satisfaction_tier = EXCLUDED.satisfaction_tier,
       sentiment = EXCLUDED.sentiment,
       renewal_risk = EXCLUDED.renewal_risk,
       commercial_footprint = EXCLUDED.commercial_footprint,
       cross_sell_opportunities = EXCLUDED.cross_sell_opportunities,
       key_risks = EXCLUDED.key_risks,
       recommended_actions = EXCLUDED.recommended_actions,
       summary = EXCLUDED.summary,
       methodology = EXCLUDED.methodology,
       source_refs = EXCLUDED.source_refs,
       computed_at = now()`,
    [
      tid,
      accountId,
      health,
      satisfactionTier,
      timeline.sentiment,
      renewalRisk,
      JSON.stringify(footprint),
      JSON.stringify(crossSellOpportunities),
      JSON.stringify(keyRisks),
      JSON.stringify(recommendedActions),
      summary,
      JSON.stringify(methodology),
      JSON.stringify(timeline.sourceRefs),
    ],
  );

  return {
    accountId,
    healthScore: health,
    satisfactionTier,
    sentiment: timeline.sentiment,
    renewalRisk,
    commercialFootprint: footprint,
    crossSellOpportunities,
    keyRisks,
    recommendedActions,
    summary,
    methodology,
    sourceRefs: timeline.sourceRefs,
    timeline,
    computedAt: new Date().toISOString(),
  };
}
