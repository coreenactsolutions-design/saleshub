import crypto from 'crypto';
import { one, query, withTransaction } from '../db';
import { can } from '../core/permissions';
import { badRequest, forbidden, notFound } from '../core/http';
import { nextCode } from '../core/numbering';
import { recordAudit } from '../core/audit';
import type { AuthContext } from '../middleware/auth';
import { extractTimelineSignals } from './timelineIntelligence';

export type RecommendationType =
  | 'create_task'
  | 'update_task'
  | 'schedule_followup'
  | 'request_info'
  | 'prepare_proposal'
  | 'arrange_meeting'
  | 'escalate_issue'
  | 'reassess_qualification'
  | 'update_forecast'
  | 'renewal_or_collection';

export type RecommendationModule =
  | 'tasks'
  | 'leads'
  | 'opportunities'
  | 'accounts'
  | 'projects'
  | 'support'
  | 'finance'
  | 'marketing'
  | 'contracts';

export type RecommendationPriority = 'urgent' | 'high' | 'medium' | 'low';

export interface CandidateRecommendation {
  assignedUserId: string | null;
  module: RecommendationModule;
  recommendationType: RecommendationType;
  priority: RecommendationPriority;
  title: string;
  summary: string;
  rationale: string;
  suggestedAction: string;
  sourceType: string;
  sourceRef: string;
  sourceRecordIds: string[];
  evidence: string[];
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  confidence: number;
  dedupeKey: string;
  linkedTaskId?: string | null;
  actionPayload: {
    taskTitle: string;
    taskCategory: 'sales' | 'customer' | 'project' | 'support' | 'finance' | 'marketing' | 'internal';
    taskPriority: 'low' | 'normal' | 'high' | 'urgent';
    dueInDays: number;
    leadId?: string | null;
    accountId?: string | null;
    opportunityId?: string | null;
    projectId?: string | null;
    ticketId?: string | null;
    notes?: string;
  };
}

/**
 * Pure helper for duplicate-task detection (unit-testable).
 * Returns the matching open task if the same entity already has an open task with overlapping keywords.
 */
export function findEquivalentOpenTask(
  openTasks: Array<{ id: string; code: string; title: string; lead_id?: string | null; opportunity_id?: string | null; account_id?: string | null; ticket_id?: string | null; project_id?: string | null }>,
  candidate: { entityType: string | null; entityId: string | null; title: string },
) {
  if (!candidate.entityType || !candidate.entityId) return null;
  const words = candidate.title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['follow', 'with', 'from', 'that', 'this', 'customer', 'review'].includes(w));

  for (const t of openTasks) {
    const matchesEntity =
      (candidate.entityType === 'lead' && t.lead_id === candidate.entityId) ||
      (candidate.entityType === 'opportunity' && t.opportunity_id === candidate.entityId) ||
      (candidate.entityType === 'account' && t.account_id === candidate.entityId) ||
      (candidate.entityType === 'ticket' && t.ticket_id === candidate.entityId) ||
      (candidate.entityType === 'project' && t.project_id === candidate.entityId);
    if (!matchesEntity) continue;

    const tl = t.title.toLowerCase();
    const overlap = words.filter((w) => tl.includes(w)).length;
    if (overlap >= 2 || tl === candidate.title.toLowerCase()) {
      return t;
    }
  }
  return null;
}

function makeDedupeKey(tenantId: string, parts: Array<string | null | undefined>): string {
  return crypto
    .createHash('sha1')
    .update([tenantId, ...parts.map((p) => (p ?? '').toLowerCase().trim())].join('|'))
    .digest('hex')
    .slice(0, 24);
}

/**
 * Rebuilds live, grounded, duplicate-safe recommendations for a tenant (optionally scoped to a user)
 * by combining timeline remarks, commitments, leads, opportunities, tasks, support, projects, invoices & renewals.
 */
export async function generateWorkspaceRecommendations(
  tenantId: string,
  options?: { userId?: string; triggerEvent?: string },
): Promise<{ upserted: number; expired: number }> {
  // 1. Wake up snoozed recommendations whose snooze window passed & expire old ones
  await query(
    `UPDATE ai_recommendations
        SET status = 'pending', snooze_until = NULL, updated_at = now()
      WHERE tenant_id = $1 AND status = 'snoozed' AND snooze_until IS NOT NULL AND snooze_until <= now()`,
    [tenantId],
  ).catch(() => undefined);

  const expiredRes = await query<{ id: string }>(
    `UPDATE ai_recommendations
        SET status = 'expired', updated_at = now()
      WHERE tenant_id = $1 AND status = 'pending' AND expires_at IS NOT NULL AND expires_at < now()
      RETURNING id`,
    [tenantId],
  ).catch(() => []);

  // Load live tenant workspace signals in parallel
  const [openTasks, leads, opps, recentActivities, overdueInvoices, openTickets, delayedProjects, expiringContracts] =
    await Promise.all([
      query<any>(
        `SELECT id, code, title, status, priority, due_date, owner_id, lead_id, opportunity_id, account_id, ticket_id, project_id
           FROM tasks
          WHERE tenant_id = $1 AND status NOT IN ('completed','cancelled')
          ORDER BY due_date ASC NULLS LAST
          LIMIT 150`,
        [tenantId],
      ),
      query<any>(
        `SELECT l.id, l.code, l.subject, l.contact_name, l.company_name, l.status, l.score, l.estimated_value::float8 AS estimated_value,
                l.budget_confirmed, l.authority, l.timeline, l.requirement, l.owner_id, l.created_at, l.updated_at
           FROM leads l
          WHERE l.tenant_id = $1 AND l.status NOT IN ('converted','disqualified')
          ORDER BY l.score DESC, l.updated_at ASC
          LIMIT 40`,
        [tenantId],
      ),
      query<any>(
        `SELECT o.id, o.code, o.name, o.stage, o.amount::float8 AS amount, o.probability, o.expected_close_on,
                o.next_step, o.competitors, o.owner_id, o.account_id, o.updated_at, a.legal_name AS account_name
           FROM opportunities o
           LEFT JOIN accounts a ON a.id = o.account_id
          WHERE o.tenant_id = $1 AND o.stage NOT IN ('won','lost')
          ORDER BY o.amount DESC
          LIMIT 40`,
        [tenantId],
      ),
      query<any>(
        `SELECT id, type, channel, subject, notes, outcome, next_action, due_at, created_at,
                owner_id, lead_id, opportunity_id, account_id, visibility
           FROM activities
          WHERE tenant_id = $1 AND visibility <> 'private'
          ORDER BY created_at DESC
          LIMIT 120`,
        [tenantId],
      ),
      query<any>(
        `SELECT i.id, i.code, i.account_id, a.legal_name AS account_name, a.owner_id,
                i.balance::float8 AS balance, i.due_date::text AS due_date,
                GREATEST(0, (CURRENT_DATE - i.due_date))::int AS days_overdue
           FROM invoices i
           LEFT JOIN accounts a ON a.id = i.account_id
          WHERE i.tenant_id = $1 AND i.balance > 0 AND i.status IN ('overdue','issued','partially_paid') AND i.due_date < CURRENT_DATE
          ORDER BY i.balance DESC
          LIMIT 10`,
        [tenantId],
      ),
      query<any>(
        `SELECT t.id, t.code, t.subject, t.priority, t.status, t.sla_breached, t.owner_id, t.account_id, a.legal_name AS account_name
           FROM tickets t
           LEFT JOIN accounts a ON a.id = t.account_id
          WHERE t.tenant_id = $1 AND t.status IN ('open','in_progress','pending_customer','reopened')
            AND (t.sla_breached = true OR t.priority IN ('critical','high'))
          ORDER BY t.sla_breached DESC, t.created_at ASC
          LIMIT 10`,
        [tenantId],
      ),
      query<any>(
        `SELECT p.id, p.code, p.name, p.health, p.progress, p.manager_id, p.account_id, a.legal_name AS account_name,
                (SELECT COUNT(*)::int FROM project_milestones pm
                  WHERE pm.project_id = p.id AND pm.status <> 'done'
                    AND (pm.status = 'blocked' OR (pm.due_on IS NOT NULL AND pm.due_on < CURRENT_DATE))
                ) AS delayed_milestones
           FROM projects p
           LEFT JOIN accounts a ON a.id = p.account_id
          WHERE p.tenant_id = $1 AND p.status NOT IN ('completed','cancelled')
            AND (p.health IN ('red','amber') OR EXISTS (
              SELECT 1 FROM project_milestones pm WHERE pm.project_id = p.id AND pm.status <> 'done' AND (pm.status = 'blocked' OR pm.due_on < CURRENT_DATE)
            ))
          LIMIT 10`,
        [tenantId],
      ),
      query<any>(
        `SELECT c.id, c.code, c.type, c.value::float8 AS value, c.end_on::text AS end_on, c.account_id,
                a.legal_name AS account_name, a.owner_id, (c.end_on - CURRENT_DATE)::int AS days_to_expiry
           FROM contracts c
           LEFT JOIN accounts a ON a.id = c.account_id
          WHERE c.tenant_id = $1 AND c.status = 'active' AND c.end_on IS NOT NULL AND c.end_on <= CURRENT_DATE + interval '60 days'
          ORDER BY c.end_on ASC
          LIMIT 10`,
        [tenantId],
      ),
    ]);

  // Empty workspace guard (keeps Coreenact Solutions 100% clean)
  if (
    openTasks.length === 0 &&
    leads.length === 0 &&
    opps.length === 0 &&
    overdueInvoices.length === 0 &&
    openTickets.length === 0 &&
    delayedProjects.length === 0 &&
    expiringContracts.length === 0
  ) {
    return { upserted: 0, expired: expiredRes.length };
  }

  const fallbackOwner = await one<{ user_id: string }>(
    `SELECT tu.user_id FROM tenant_users tu JOIN roles r ON r.id = tu.role_id
      WHERE tu.tenant_id = $1 AND tu.status = 'active'
      ORDER BY CASE r.code WHEN 'tenant_admin' THEN 0 WHEN 'sales_manager' THEN 1 ELSE 2 END LIMIT 1`,
    [tenantId],
  );
  const defaultAssignee = options?.userId ?? fallbackOwner?.user_id ?? null;

  const candidates: CandidateRecommendation[] = [];

  // Index activities by entity for fast timeline intelligence analysis
  const actsByOpp = new Map<string, any[]>();
  const actsByLead = new Map<string, any[]>();
  for (const a of recentActivities) {
    if (a.opportunity_id) {
      const arr = actsByOpp.get(a.opportunity_id) ?? [];
      arr.push(a);
      actsByOpp.set(a.opportunity_id, arr);
    }
    if (a.lead_id) {
      const arr = actsByLead.get(a.lead_id) ?? [];
      arr.push(a);
      actsByLead.set(a.lead_id, arr);
    }
  }

  // A. Opportunity Timeline & Remark Intelligence Recommendations
  for (const o of opps.slice(0, 15)) {
    const evs = (actsByOpp.get(o.id) ?? []).map((a) => ({
      id: a.id,
      sourceType: 'activity' as const,
      channel: a.channel || a.type || 'activity',
      subject: a.subject || 'Activity',
      body: [a.notes, a.next_action].filter(Boolean).join(' '),
      outcome: a.outcome,
      occurredAt: new Date(a.created_at ?? Date.now()).toISOString(),
    }));
    const tl = extractTimelineSignals({
      entityType: 'opportunity',
      entityId: o.id,
      entityLabel: `${o.name} (${o.code})`,
      record: o,
      events: evs,
    });

    const assignee = o.owner_id ?? defaultAssignee;
    const hasPricingObj = tl.objections.find((x) => x.category === 'pricing');
    const hasApprovalCommit = tl.commitments.find((x) => x.commitmentType === 'approval');
    const hasDocCommit = tl.commitments.find((x) => x.commitmentType === 'document');
    const daysInactive = Math.max(0, Math.floor((Date.now() - new Date(o.updated_at ?? Date.now()).getTime()) / 86_400_000));

    if (hasApprovalCommit) {
      candidates.push({
        assignedUserId: assignee,
        module: 'opportunities',
        recommendationType: 'schedule_followup',
        priority: 'urgent',
        title: `Follow up on pending customer approval — ${o.account_name ?? o.name}`,
        summary: `Latest remark on ${o.code} indicates management approval is pending. Review the agreed response date and schedule the follow-up.`,
        rationale: hasApprovalCommit.sourceSnippet || tl.summary,
        suggestedAction: 'Schedule approval follow-up task',
        sourceType: 'Opportunity timeline',
        sourceRef: `${o.code} · ${o.account_name ?? o.name}`,
        sourceRecordIds: [o.id, ...(hasApprovalCommit.sourceId ? [hasApprovalCommit.sourceId] : [])],
        evidence: [hasApprovalCommit.description, ...tl.epistemicBreakdown.facts.slice(0, 2)],
        entityType: 'opportunity',
        entityId: o.id,
        entityLabel: `${o.code} · ${o.name}`,
        confidence: 91,
        dedupeKey: makeDedupeKey(tenantId, ['opp-approval', o.id]),
        actionPayload: {
          taskTitle: `Follow up on pending management approval — ${o.account_name ?? o.name} (${o.code})`,
          taskCategory: 'sales',
          taskPriority: 'urgent',
          dueInDays: 1,
          opportunityId: o.id,
          accountId: o.account_id,
          notes: hasApprovalCommit.sourceSnippet,
        },
      });
    }

    if (hasPricingObj) {
      candidates.push({
        assignedUserId: assignee,
        module: 'opportunities',
        recommendationType: 'prepare_proposal',
        priority: 'high',
        title: `Prepare revised commercial proposal — ${o.account_name ?? o.name}`,
        summary: `Customer raised a pricing objection on ${o.code} (₹${Math.round(o.amount).toLocaleString('en-IN')}). Prepare a revised quote with clear value breakdown.`,
        rationale: hasPricingObj.detail,
        suggestedAction: 'Create revised proposal task',
        sourceType: 'Customer remark',
        sourceRef: hasPricingObj.sourceRef,
        sourceRecordIds: [o.id],
        evidence: [hasPricingObj.detail, `Current stage: ${o.stage} (${o.probability}%)`],
        entityType: 'opportunity',
        entityId: o.id,
        entityLabel: `${o.code} · ${o.name}`,
        confidence: 88,
        dedupeKey: makeDedupeKey(tenantId, ['opp-pricing', o.id]),
        actionPayload: {
          taskTitle: `Prepare revised commercial proposal for ${o.account_name ?? o.name} (${o.code})`,
          taskCategory: 'sales',
          taskPriority: 'high',
          dueInDays: 2,
          opportunityId: o.id,
          accountId: o.account_id,
          notes: hasPricingObj.detail,
        },
      });
    }

    if (hasDocCommit) {
      candidates.push({
        assignedUserId: assignee,
        module: 'opportunities',
        recommendationType: 'request_info',
        priority: 'medium',
        title: `Check pending requirement document — ${o.account_name ?? o.name}`,
        summary: `Customer committed to sharing a requirement/specification document on ${o.code}. Follow up to prevent timeline slippage.`,
        rationale: hasDocCommit.description,
        suggestedAction: 'Request pending document',
        sourceType: 'Call activity',
        sourceRef: `${o.code} · ${hasDocCommit.sourceType}`,
        sourceRecordIds: [o.id, ...(hasDocCommit.sourceId ? [hasDocCommit.sourceId] : [])],
        evidence: [hasDocCommit.sourceSnippet || hasDocCommit.description],
        entityType: 'opportunity',
        entityId: o.id,
        entityLabel: `${o.code} · ${o.name}`,
        confidence: 86,
        dedupeKey: makeDedupeKey(tenantId, ['opp-doc', o.id]),
        actionPayload: {
          taskTitle: `Collect pending requirement document — ${o.account_name ?? o.name} (${o.code})`,
          taskCategory: 'sales',
          taskPriority: 'normal',
          dueInDays: 2,
          opportunityId: o.id,
          accountId: o.account_id,
          notes: hasDocCommit.description,
        },
      });
    }

    if (tl.contradictions.length > 0) {
      candidates.push({
        assignedUserId: assignee,
        module: 'opportunities',
        recommendationType: 'update_forecast',
        priority: 'high',
        title: `Review forecast probability & contradiction — ${o.code}`,
        summary: tl.contradictions[0].detail,
        rationale: `Earlier: ${tl.contradictions[0].earlierRef} vs Later: ${tl.contradictions[0].laterRef}`,
        suggestedAction: 'Re-validate opportunity forecast',
        sourceType: 'Timeline contradiction',
        sourceRef: `${o.code} · ${o.name}`,
        sourceRecordIds: [o.id],
        evidence: [tl.contradictions[0].earlierRef, tl.contradictions[0].laterRef],
        entityType: 'opportunity',
        entityId: o.id,
        entityLabel: `${o.code} · ${o.name}`,
        confidence: 84,
        dedupeKey: makeDedupeKey(tenantId, ['opp-contradiction', o.id]),
        actionPayload: {
          taskTitle: `Re-validate forecast & close date for ${o.code} (${o.name})`,
          taskCategory: 'sales',
          taskPriority: 'high',
          dueInDays: 1,
          opportunityId: o.id,
          accountId: o.account_id,
          notes: tl.contradictions[0].detail,
        },
      });
    } else if (daysInactive >= 7 || (o.expected_close_on && new Date(o.expected_close_on).getTime() < Date.now() + 7 * 86_400_000)) {
      candidates.push({
        assignedUserId: assignee,
        module: 'opportunities',
        recommendationType: 'arrange_meeting',
        priority: daysInactive >= 12 ? 'urgent' : 'high',
        title: `Re-engage stalled deal — ${o.account_name ?? o.name}`,
        summary: `${o.code} (₹${Math.round(o.amount).toLocaleString('en-IN')}) in ${o.stage} has had no movement for ${daysInactive} day(s). Arrange a decision review call.`,
        rationale: tl.recommendedNextAction,
        suggestedAction: 'Schedule stakeholder review call',
        sourceType: 'Opportunity timeline',
        sourceRef: `${o.code} · ${o.stage}`,
        sourceRecordIds: [o.id],
        evidence: [`Stage: ${o.stage}`, `Value: ₹${Math.round(o.amount).toLocaleString('en-IN')}`, `Days inactive: ${daysInactive}`],
        entityType: 'opportunity',
        entityId: o.id,
        entityLabel: `${o.code} · ${o.name}`,
        confidence: 85,
        dedupeKey: makeDedupeKey(tenantId, ['opp-stalled', o.id]),
        actionPayload: {
          taskTitle: `Arrange decision review meeting — ${o.account_name ?? o.name} (${o.code})`,
          taskCategory: 'sales',
          taskPriority: daysInactive >= 12 ? 'urgent' : 'high',
          dueInDays: 1,
          opportunityId: o.id,
          accountId: o.account_id,
          notes: tl.summary,
        },
      });
    }
  }

  // B. Lead Qualification & Intent Recommendations
  for (const l of leads.slice(0, 12)) {
    const evs = (actsByLead.get(l.id) ?? []).map((a) => ({
      id: a.id,
      sourceType: 'activity' as const,
      channel: a.channel || a.type || 'activity',
      subject: a.subject || 'Activity',
      body: [a.notes, a.next_action].filter(Boolean).join(' '),
      outcome: a.outcome,
      occurredAt: new Date(a.created_at ?? Date.now()).toISOString(),
    }));
    const tl = extractTimelineSignals({
      entityType: 'lead',
      entityId: l.id,
      entityLabel: `${l.company_name || l.contact_name} (${l.code})`,
      record: l,
      events: evs,
    });
    const assignee = l.owner_id ?? defaultAssignee;

    if (l.score >= 70 || tl.customerIntent === 'interested') {
      candidates.push({
        assignedUserId: assignee,
        module: 'leads',
        recommendationType: 'arrange_meeting',
        priority: l.score >= 82 ? 'urgent' : 'high',
        title: `Contact high-intent lead — ${l.company_name || l.contact_name}`,
        summary: `${l.code} shows strong buying intent (score ${l.score}/100${l.budget_confirmed ? ', budget confirmed' : ''}). Schedule a discovery demo today.`,
        rationale: tl.recommendedNextAction,
        suggestedAction: 'Schedule discovery demo',
        sourceType: 'Lead intelligence',
        sourceRef: `${l.code} · ${l.company_name || l.contact_name}`,
        sourceRecordIds: [l.id],
        evidence: [`Score: ${l.score}/100`, `Intent: ${tl.customerIntent}`, `Status: ${l.status}`],
        entityType: 'lead',
        entityId: l.id,
        entityLabel: `${l.code} · ${l.company_name || l.contact_name}`,
        confidence: 87,
        dedupeKey: makeDedupeKey(tenantId, ['lead-high-intent', l.id]),
        actionPayload: {
          taskTitle: `Schedule discovery demo with ${l.company_name || l.contact_name} (${l.code})`,
          taskCategory: 'sales',
          taskPriority: l.score >= 82 ? 'urgent' : 'high',
          dueInDays: 1,
          leadId: l.id,
          notes: tl.summary,
        },
      });
    } else if (!l.budget_confirmed || !l.authority || !l.timeline) {
      const missing = [
        !l.budget_confirmed ? 'budget' : null,
        !l.authority ? 'decision authority' : null,
        !l.timeline ? 'target timeline' : null,
      ].filter(Boolean);
      candidates.push({
        assignedUserId: assignee,
        module: 'leads',
        recommendationType: 'reassess_qualification',
        priority: 'medium',
        title: `Complete BANT qualification — ${l.company_name || l.contact_name}`,
        summary: `${l.code} is missing ${missing.join(', ')}. Reassess qualification before allocating proposal bandwidth.`,
        rationale: `Incomplete BANT fields (${missing.join(', ')}) reduce forecast accuracy.`,
        suggestedAction: 'Create qualification check task',
        sourceType: 'Lead intelligence',
        sourceRef: `${l.code} · Qualification check`,
        sourceRecordIds: [l.id],
        evidence: [`Missing: ${missing.join(', ')}`, `Current status: ${l.status}`],
        entityType: 'lead',
        entityId: l.id,
        entityLabel: `${l.code} · ${l.company_name || l.contact_name}`,
        confidence: 82,
        dedupeKey: makeDedupeKey(tenantId, ['lead-bant', l.id]),
        actionPayload: {
          taskTitle: `Verify BANT (${missing.join(', ')}) for ${l.company_name || l.contact_name} (${l.code})`,
          taskCategory: 'sales',
          taskPriority: 'normal',
          dueInDays: 2,
          leadId: l.id,
          notes: `Confirm ${missing.join(', ')} on next discovery touchpoint.`,
        },
      });
    }
  }

  // C. Overdue Tasks — Suggest updating/escalating existing task (never duplicate!)
  const overdueTasks = openTasks.filter((t) => t.due_date && new Date(t.due_date).getTime() < Date.now());
  for (const tk of overdueTasks.slice(0, 6)) {
    const daysLate = Math.max(1, Math.floor((Date.now() - new Date(tk.due_date).getTime()) / 86_400_000));
    candidates.push({
      assignedUserId: tk.owner_id ?? defaultAssignee,
      module: 'tasks',
      recommendationType: 'update_task',
      priority: daysLate >= 3 || tk.priority === 'urgent' ? 'urgent' : 'high',
      title: `Reprioritise overdue task — ${tk.title}`,
      summary: `${tk.code} is overdue by ${daysLate} day(s). Update its deadline, log progress, or escalate blockers.`,
      rationale: `Task ${tk.code} crossed its target due date without completion.`,
      suggestedAction: 'Update task priority & schedule',
      sourceType: 'Task intelligence',
      sourceRef: `${tk.code} · Overdue ${daysLate}d`,
      sourceRecordIds: [tk.id],
      evidence: [`Due date passed ${daysLate} day(s) ago`, `Current status: ${tk.status}`],
      entityType: 'task',
      entityId: tk.id,
      entityLabel: `${tk.code} · ${tk.title}`,
      confidence: 94,
      dedupeKey: makeDedupeKey(tenantId, ['task-overdue', tk.id]),
      linkedTaskId: tk.id,
      actionPayload: {
        taskTitle: tk.title,
        taskCategory: 'internal',
        taskPriority: 'urgent',
        dueInDays: 1,
        notes: `Reprioritised via flo AI (${daysLate}d overdue).`,
      },
    });
  }

  // D. Support SLA / Critical Ticket Escalations
  for (const tk of openTickets.slice(0, 5)) {
    candidates.push({
      assignedUserId: tk.owner_id ?? defaultAssignee,
      module: 'support',
      recommendationType: 'escalate_issue',
      priority: tk.sla_breached || tk.priority === 'critical' ? 'urgent' : 'high',
      title: `Escalate priority ticket ${tk.code} — ${tk.account_name ?? 'Customer'}`,
      summary: `${tk.subject}${tk.sla_breached ? ' has breached its SLA target' : ` is marked ${tk.priority} priority`}. Escalate to L2 and update customer.`,
      rationale: `Protecting customer satisfaction on ${tk.account_name ?? 'account'} requires immediate SLA action.`,
      suggestedAction: 'Create L2 escalation task',
      sourceType: 'Support SLA watch',
      sourceRef: `${tk.code} · ${tk.priority}`,
      sourceRecordIds: [tk.id],
      evidence: [`Ticket ${tk.code}`, `Status: ${tk.status}`, tk.sla_breached ? 'SLA Breached' : `Priority: ${tk.priority}`],
      entityType: 'ticket',
      entityId: tk.id,
      entityLabel: `${tk.code} · ${tk.subject}`,
      confidence: 92,
      dedupeKey: makeDedupeKey(tenantId, ['ticket-sla', tk.id]),
      actionPayload: {
        taskTitle: `L2 escalation & customer update for ${tk.code} (${tk.account_name ?? 'Customer'})`,
        taskCategory: 'support',
        taskPriority: 'urgent',
        dueInDays: 0,
        ticketId: tk.id,
        accountId: tk.account_id,
        notes: `Subject: ${tk.subject}`,
      },
    });
  }

  // E. Finance Overdue Collections
  for (const inv of overdueInvoices.slice(0, 5)) {
    candidates.push({
      assignedUserId: inv.owner_id ?? defaultAssignee,
      module: 'finance',
      recommendationType: 'renewal_or_collection',
      priority: inv.days_overdue >= 30 || inv.balance >= 500_000 ? 'urgent' : 'high',
      title: `Collection follow-up for ${inv.code} — ${inv.account_name ?? 'Customer'}`,
      summary: `Balance ₹${Math.round(inv.balance).toLocaleString('en-IN')} is overdue by ${inv.days_overdue} day(s). Send GST payment reminder and log payment commitment.`,
      rationale: `Invoice ${inv.code} due date (${inv.due_date}) passed ${inv.days_overdue} days ago.`,
      suggestedAction: 'Create collection follow-up task',
      sourceType: 'Finance ageing',
      sourceRef: `${inv.code} · ${inv.days_overdue}d overdue`,
      sourceRecordIds: [inv.id],
      evidence: [`Balance due: ₹${Math.round(inv.balance).toLocaleString('en-IN')}`, `Overdue: ${inv.days_overdue} days`],
      entityType: 'account',
      entityId: inv.account_id,
      entityLabel: `${inv.code} · ${inv.account_name ?? 'Customer'}`,
      confidence: 95,
      dedupeKey: makeDedupeKey(tenantId, ['inv-overdue', inv.id]),
      actionPayload: {
        taskTitle: `Collect overdue GST invoice ${inv.code} (₹${Math.round(inv.balance).toLocaleString('en-IN')}) — ${inv.account_name ?? 'Customer'}`,
        taskCategory: 'finance',
        taskPriority: inv.days_overdue >= 30 ? 'urgent' : 'high',
        dueInDays: 1,
        accountId: inv.account_id,
        notes: `Invoice ${inv.code} is ${inv.days_overdue} days overdue.`,
      },
    });
  }

  // F. Project Milestone Delays
  for (const p of delayedProjects.slice(0, 4)) {
    candidates.push({
      assignedUserId: p.manager_id ?? defaultAssignee,
      module: 'projects',
      recommendationType: 'create_task',
      priority: p.health === 'red' ? 'urgent' : 'high',
      title: `Mitigate milestone delay — ${p.name}`,
      summary: `${p.code} (${p.account_name ?? 'Account'}) has ${p.delayed_milestones} delayed/blocked milestone(s) at ${p.progress}% progress.`,
      rationale: `Project health is ${p.health}; corrective action is needed to protect go-live.`,
      suggestedAction: 'Create milestone recovery task',
      sourceType: 'Project tracker',
      sourceRef: `${p.code} · Health ${p.health}`,
      sourceRecordIds: [p.id],
      evidence: [`Health: ${p.health}`, `Progress: ${p.progress}%`, `Delayed milestones: ${p.delayed_milestones}`],
      entityType: 'project',
      entityId: p.id,
      entityLabel: `${p.code} · ${p.name}`,
      confidence: 88,
      dedupeKey: makeDedupeKey(tenantId, ['project-risk', p.id]),
      actionPayload: {
        taskTitle: `Resolve blocked/delayed milestones on ${p.code} — ${p.name}`,
        taskCategory: 'project',
        taskPriority: p.health === 'red' ? 'urgent' : 'high',
        dueInDays: 1,
        projectId: p.id,
        accountId: p.account_id,
        notes: `${p.delayed_milestones} delayed milestone(s), health=${p.health}.`,
      },
    });
  }

  // G. Approaching Contract / AMC Renewals
  for (const c of expiringContracts.slice(0, 4)) {
    candidates.push({
      assignedUserId: c.owner_id ?? defaultAssignee,
      module: 'contracts',
      recommendationType: 'renewal_or_collection',
      priority: c.days_to_expiry <= 15 ? 'urgent' : 'high',
      title: `Initiate contract renewal — ${c.account_name ?? c.code}`,
      summary: `${c.code} (${c.type}, ₹${Math.round(c.value).toLocaleString('en-IN')}) expires in ${c.days_to_expiry} day(s) on ${c.end_on}. Start renewal quote early.`,
      rationale: `Proactive renewal outreach prevents silent churn before expiry.`,
      suggestedAction: 'Create renewal outreach task',
      sourceType: 'Contracts radar',
      sourceRef: `${c.code} · Expires in ${c.days_to_expiry}d`,
      sourceRecordIds: [c.id],
      evidence: [`Contract value: ₹${Math.round(c.value).toLocaleString('en-IN')}`, `End date: ${c.end_on}`],
      entityType: 'account',
      entityId: c.account_id,
      entityLabel: `${c.code} · ${c.account_name ?? 'Account'}`,
      confidence: 90,
      dedupeKey: makeDedupeKey(tenantId, ['contract-renewal', c.id]),
      actionPayload: {
        taskTitle: `Prepare renewal proposal for ${c.code} (${c.account_name ?? 'Account'})`,
        taskCategory: 'customer',
        taskPriority: c.days_to_expiry <= 15 ? 'urgent' : 'high',
        dueInDays: 2,
        accountId: c.account_id,
        notes: `Contract ${c.code} expires on ${c.end_on}.`,
      },
    });
  }

  // Duplicate Task Prevention: if an equivalent open task already exists, pivot recommendation to 'update_task'
  let upserted = 0;
  for (const cand of candidates.slice(0, 40)) {
    let recType = cand.recommendationType;
    let linkedTaskId = cand.linkedTaskId ?? null;
    let suggestedAction = cand.suggestedAction;

    if (!linkedTaskId && recType !== 'update_task') {
      const existingTask = findEquivalentOpenTask(openTasks, {
        entityType: cand.entityType,
        entityId: cand.entityId,
        title: cand.actionPayload.taskTitle,
      });
      if (existingTask) {
        recType = 'update_task';
        linkedTaskId = existingTask.id;
        suggestedAction = `Update existing task ${existingTask.code}`;
      }
    }

    // Do not recreate if already pending/snoozed/accepted/dismissed recently for same dedupeKey
    const existingRec = await one<{ id: string; status: string }>(
      `SELECT id, status FROM ai_recommendations
        WHERE tenant_id = $1 AND dedupe_key = $2
          AND (status IN ('pending','snoozed') OR decided_at >= now() - interval '7 days')
        LIMIT 1`,
      [tenantId, cand.dedupeKey],
    );

    if (existingRec) {
      if (existingRec.status === 'pending') {
        await query(
          `UPDATE ai_recommendations
              SET priority = $1, summary = $2, rationale = $3, suggested_action = $4,
                  recommendation_type = $5, linked_task_id = $6, evidence = $7::jsonb,
                  confidence = $8, updated_at = now()
            WHERE id = $9`,
          [
            cand.priority,
            cand.summary,
            cand.rationale,
            suggestedAction,
            recType,
            linkedTaskId,
            JSON.stringify(cand.evidence),
            cand.confidence,
            existingRec.id,
          ],
        );
      }
      continue;
    }

    await query(
      `INSERT INTO ai_recommendations (
         tenant_id, assigned_user_id, module, recommendation_type, priority,
         title, summary, rationale, suggested_action, source_type, source_ref,
         source_record_ids, evidence, entity_type, entity_id, entity_label,
         confidence, status, expires_at, dedupe_key, linked_task_id, action_payload
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,$15,$16,$17,'pending',now() + interval '14 days',$18,$19,$20::jsonb)`,
      [
        tenantId,
        cand.assignedUserId,
        cand.module,
        recType,
        cand.priority,
        cand.title.slice(0, 180),
        cand.summary.slice(0, 600),
        cand.rationale.slice(0, 800),
        suggestedAction.slice(0, 140),
        cand.sourceType,
        cand.sourceRef.slice(0, 140),
        JSON.stringify(cand.sourceRecordIds),
        JSON.stringify(cand.evidence),
        cand.entityType,
        cand.entityId,
        cand.entityLabel,
        cand.confidence,
        cand.dedupeKey,
        linkedTaskId,
        JSON.stringify(cand.actionPayload),
      ],
    );
    upserted += 1;
  }

  return { upserted, expired: expiredRes.length };
}

export interface RecommendationFilters {
  status?: string;
  priority?: string;
  module?: string;
  type?: string;
  period?: string;
  assignedUserId?: string;
  scope?: 'mine' | 'team' | 'all';
}

export async function listRecommendations(ctx: AuthContext, filters: RecommendationFilters = {}) {
  const canViewTeam =
    can(ctx.permissions, 'tasks:view_team') ||
    can(ctx.permissions, 'tasks:view_all') ||
    can(ctx.permissions, 'audit:read');

  // Auto-seed fresh recommendations if user has none yet and workspace has records
  const countRow = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM ai_recommendations WHERE tenant_id = $1', [ctx.tenantId]);
  if (Number(countRow?.c ?? 0) === 0) {
    await generateWorkspaceRecommendations(ctx.tenantId, { userId: ctx.userId, triggerEvent: 'initial_load' }).catch(() => undefined);
  }

  const params: any[] = [ctx.tenantId];
  const where: string[] = ['r.tenant_id = $1'];

  // Enforce strict role/module visibility
  if (filters.scope === 'mine' || !canViewTeam) {
    params.push(ctx.userId);
    where.push(`(r.assigned_user_id = $${params.length} OR r.assigned_user_id IS NULL)`);
  } else if (filters.assignedUserId && filters.assignedUserId !== 'all') {
    params.push(filters.assignedUserId);
    where.push(`r.assigned_user_id = $${params.length}`);
  }

  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    where.push(`r.status = $${params.length}`);
  } else if (!filters.status) {
    where.push(`r.status IN ('pending','snoozed')`);
  }

  if (filters.priority && filters.priority !== 'all') {
    params.push(filters.priority);
    where.push(`r.priority = $${params.length}`);
  }
  if (filters.module && filters.module !== 'all') {
    params.push(filters.module);
    where.push(`r.module = $${params.length}`);
  }
  if (filters.type && filters.type !== 'all') {
    params.push(filters.type);
    where.push(`r.recommendation_type = $${params.length}`);
  }
  if (filters.period === 'today') {
    where.push(`r.created_at >= CURRENT_DATE`);
  } else if (filters.period === '7d') {
    where.push(`r.created_at >= now() - interval '7 days'`);
  } else if (filters.period === '30d') {
    where.push(`r.created_at >= now() - interval '30 days'`);
  }

  // Module-level RBAC filter so users never see recommendations for modules they cannot read
  const allowedModules: string[] = ['tasks'];
  if (can(ctx.permissions, 'leads:read')) allowedModules.push('leads');
  if (can(ctx.permissions, 'opportunities:read')) allowedModules.push('opportunities');
  if (can(ctx.permissions, 'accounts:read')) allowedModules.push('accounts');
  if (can(ctx.permissions, 'projects:read')) allowedModules.push('projects');
  if (can(ctx.permissions, 'tickets:read')) allowedModules.push('support');
  if (can(ctx.permissions, 'invoices:read')) allowedModules.push('finance');
  if (can(ctx.permissions, 'campaigns:read')) allowedModules.push('marketing');
  if (can(ctx.permissions, 'contracts:read')) allowedModules.push('contracts');
  params.push(allowedModules);
  where.push(`r.module = ANY($${params.length}::text[])`);

  return query<any>(
    `SELECT r.*, u.full_name AS assigned_user_name, du.full_name AS decided_by_name,
            tk.code AS linked_task_code, tk.status AS linked_task_status
       FROM ai_recommendations r
       LEFT JOIN users u ON u.id = r.assigned_user_id
       LEFT JOIN users du ON du.id = r.decided_by
       LEFT JOIN tasks tk ON tk.id = r.linked_task_id
      WHERE ${where.join(' AND ')}
      ORDER BY
        CASE r.status WHEN 'pending' THEN 0 WHEN 'snoozed' THEN 1 ELSE 2 END,
        CASE r.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
        r.confidence DESC,
        r.created_at DESC
      LIMIT 80`,
    params,
  );
}

async function ensureRecommendationAccess(ctx: AuthContext, recId: string) {
  const rec = await one<any>('SELECT * FROM ai_recommendations WHERE id = $1 AND tenant_id = $2', [recId, ctx.tenantId]);
  if (!rec) throw notFound('AI recommendation not found');
  const canTeam = can(ctx.permissions, 'tasks:view_team') || can(ctx.permissions, 'tasks:view_all') || can(ctx.permissions, 'ai:approve');
  if (!canTeam && rec.assigned_user_id && rec.assigned_user_id !== ctx.userId) {
    throw forbidden('You can only act on recommendations assigned to you.');
  }
  return rec;
}

export async function acceptOrModifyRecommendation(
  ctx: AuthContext,
  recId: string,
  mode: 'accept' | 'modify',
  edits?: {
    title?: string;
    priority?: 'low' | 'normal' | 'high' | 'urgent';
    dueDate?: string;
    assigneeId?: string;
    notes?: string;
  },
) {
  if (!can(ctx.permissions, 'tasks:write') && !can(ctx.permissions, 'ai:use')) {
    throw forbidden('Missing permission to execute recommendation');
  }
  const rec = await ensureRecommendationAccess(ctx, recId);
  if (!['pending', 'snoozed'].includes(rec.status)) {
    throw badRequest(`Recommendation is already ${rec.status}.`);
  }

  const payload = (rec.action_payload ?? {}) as Record<string, any>;
  const taskTitle = (edits?.title?.trim() || payload.taskTitle || rec.title).slice(0, 180);
  const taskPriority = edits?.priority || payload.taskPriority || (rec.priority === 'urgent' ? 'urgent' : rec.priority === 'high' ? 'high' : 'normal');
  const dueDate = edits?.dueDate
    ? new Date(edits.dueDate).toISOString()
    : new Date(Date.now() + Math.max(0, Number(payload.dueInDays ?? 1)) * 86_400_000).toISOString();
  const assigneeId = edits?.assigneeId || rec.assigned_user_id || ctx.userId;
  const noteText = [
    `Created from flo AI recommendation (${rec.source_type}: ${rec.source_ref ?? 'CRM context'}).`,
    rec.rationale,
    edits?.notes ? `User modification note: ${edits.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return withTransaction(async (client) => {
    let taskRow: any = null;

    if (rec.recommendation_type === 'update_task' && rec.linked_task_id) {
      const updated = await client.query<any>(
        `UPDATE tasks
            SET title = $1, priority = $2, due_date = $3, owner_id = $4,
                description = COALESCE(description, '') || E'\n' || $5,
                updated_at = now()
          WHERE id = $6 AND tenant_id = $7
          RETURNING *`,
        [taskTitle, taskPriority, dueDate, assigneeId, noteText, rec.linked_task_id, ctx.tenantId],
      );
      taskRow = updated.rows[0] ?? null;
    }

    if (!taskRow) {
      const code = await nextCode(ctx.tenantId, 'task', client);
      const validCategories = ['sales', 'customer', 'project', 'support', 'finance', 'marketing', 'internal'];
      const category = validCategories.includes(payload.taskCategory) ? payload.taskCategory : 'sales';
      const ins = await client.query<any>(
        `INSERT INTO tasks (
           tenant_id, code, title, description, category, task_type, priority, status,
           due_date, created_by, owner_id, lead_id, account_id, opportunity_id, project_id, ticket_id,
           source_origin, ai_recommendation_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,'open',$8,$9,$10,$11,$12,$13,$14,$15,'ai',$16)
         RETURNING *`,
        [
          ctx.tenantId,
          code,
          taskTitle,
          noteText.slice(0, 3000),
          category,
          rec.recommendation_type,
          taskPriority,
          dueDate,
          ctx.userId,
          assigneeId,
          payload.leadId ?? (rec.entity_type === 'lead' ? rec.entity_id : null),
          payload.accountId ?? (rec.entity_type === 'account' ? rec.entity_id : null),
          payload.opportunityId ?? (rec.entity_type === 'opportunity' ? rec.entity_id : null),
          payload.projectId ?? (rec.entity_type === 'project' ? rec.entity_id : null),
          payload.ticketId ?? (rec.entity_type === 'ticket' ? rec.entity_id : null),
          rec.id,
        ],
      );
      taskRow = ins.rows[0];

      await client.query(
        `INSERT INTO task_assignees (tenant_id, task_id, user_id, role, assigned_by)
         VALUES ($1,$2,$3,'owner',$4) ON CONFLICT (task_id, user_id) DO NOTHING`,
        [ctx.tenantId, taskRow.id, assigneeId, ctx.userId],
      );
      await client.query(
        `INSERT INTO task_status_history (tenant_id, task_id, from_status, to_status, changed_by, changed_by_name, note)
         VALUES ($1,$2,NULL,'open',$3,$4,$5)`,
        [ctx.tenantId, taskRow.id, ctx.userId, ctx.userName, `Accepted flo AI recommendation (${rec.recommendation_type})`],
      );
    }

    const finalStatus = mode === 'modify' ? 'modified' : 'accepted';
    const updatedRec = await client.query<any>(
      `UPDATE ai_recommendations
          SET status = $1, linked_task_id = $2, decided_by = $3, decided_at = now(), updated_at = now()
        WHERE id = $4 AND tenant_id = $5
        RETURNING *`,
      [finalStatus, taskRow.id, ctx.userId, rec.id, ctx.tenantId],
    );

    await client.query(
      `INSERT INTO ai_recommendation_feedback (tenant_id, recommendation_id, user_id, decision, correction_notes, modified_payload)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [ctx.tenantId, rec.id, ctx.userId, mode, edits?.notes ?? null, edits ? JSON.stringify(edits) : null],
    );

    await recordAudit(
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.userName,
        entity: 'ai_recommendation',
        entityId: rec.id,
        action: mode,
        summary: `${mode === 'modify' ? 'Modified & executed' : 'Accepted'} AI recommendation "${rec.title}" → Task ${taskRow.code}`,
        changes: { taskId: taskRow.id, taskCode: taskRow.code, recommendationType: rec.recommendation_type },
      },
      client,
    );

    return { recommendation: updatedRec.rows[0], task: taskRow };
  });
}

export async function dismissRecommendation(ctx: AuthContext, recId: string, reason?: string) {
  const rec = await ensureRecommendationAccess(ctx, recId);
  return withTransaction(async (client) => {
    const updated = await client.query<any>(
      `UPDATE ai_recommendations
          SET status = 'dismissed', decided_by = $1, decided_at = now(), updated_at = now()
        WHERE id = $2 AND tenant_id = $3
        RETURNING *`,
      [ctx.userId, rec.id, ctx.tenantId],
    );
    await client.query(
      `INSERT INTO ai_recommendation_feedback (tenant_id, recommendation_id, user_id, decision, correction_notes)
       VALUES ($1,$2,$3,'dismiss',$4)`,
      [ctx.tenantId, rec.id, ctx.userId, (reason ?? 'Dismissed by user').slice(0, 400)],
    );
    return updated.rows[0];
  });
}

export async function snoozeRecommendation(ctx: AuthContext, recId: string, hours = 24) {
  const rec = await ensureRecommendationAccess(ctx, recId);
  const safeHours = Math.min(24 * 14, Math.max(1, Number(hours) || 24));
  const until = new Date(Date.now() + safeHours * 3_600_000).toISOString();
  return withTransaction(async (client) => {
    const updated = await client.query<any>(
      `UPDATE ai_recommendations
          SET status = 'snoozed', snooze_until = $1, decided_by = $2, decided_at = now(), updated_at = now()
        WHERE id = $3 AND tenant_id = $4
        RETURNING *`,
      [until, ctx.userId, rec.id, ctx.tenantId],
    );
    await client.query(
      `INSERT INTO ai_recommendation_feedback (tenant_id, recommendation_id, user_id, decision, correction_notes)
       VALUES ($1,$2,$3,'snooze',$4)`,
      [ctx.tenantId, rec.id, ctx.userId, `Snoozed for ${safeHours}h`],
    );
    return updated.rows[0];
  });
}

/**
 * Personalised AI Workday Dashboard for the logged-in user (role & permission scoped).
 */
export async function buildMyAiWorkday(ctx: AuthContext) {
  const tid = ctx.tenantId;
  const uid = ctx.userId;

  // Ensure tenant has live recommendations generated (skips empty tenants like COR)
  const existingRecCount = await one<{ c: number }>('SELECT COUNT(*)::int AS c FROM ai_recommendations WHERE tenant_id = $1', [tid]);
  if (Number(existingRecCount?.c ?? 0) === 0) {
    await generateWorkspaceRecommendations(tid, { userId: uid, triggerEvent: 'dashboard_load' }).catch(() => undefined);
  }

  const [
    taskStats,
    myTasks,
    myLeadsStats,
    myLeads,
    myOppsStats,
    myOpps,
    recommendations,
    commitments,
    roleMetrics,
  ] = await Promise.all([
    can(ctx.permissions, 'tasks:read')
      ? one<{ my_tasks: number; overdue: number; ai_tasks: number; system_tasks: number; user_tasks: number }>(
          `SELECT
             COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled'))::int AS my_tasks,
             COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled') AND due_date IS NOT NULL AND due_date < now())::int AS overdue,
             COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled') AND source_origin = 'ai')::int AS ai_tasks,
             COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled') AND source_origin = 'system')::int AS system_tasks,
             COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled') AND COALESCE(source_origin,'user') = 'user')::int AS user_tasks
           FROM tasks
          WHERE tenant_id = $1 AND (owner_id = $2 OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = tasks.id AND ta.user_id = $2))`,
          [tid, uid],
        )
      : Promise.resolve(null),

    can(ctx.permissions, 'tasks:read')
      ? query<any>(
          `SELECT t.id, t.code, t.title, t.category, t.priority, t.status, t.due_date, t.progress_pct,
                  COALESCE(t.source_origin, 'user') AS source_origin,
                  a.legal_name AS account_name, o.name AS opportunity_name, l.company_name AS lead_company
             FROM tasks t
             LEFT JOIN accounts a ON a.id = t.account_id
             LEFT JOIN opportunities o ON o.id = t.opportunity_id
             LEFT JOIN leads l ON l.id = t.lead_id
            WHERE t.tenant_id = $1
              AND t.status NOT IN ('completed','cancelled')
              AND (t.owner_id = $2 OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = $2))
            ORDER BY (t.due_date < now()) DESC,
                     CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
                     t.due_date ASC NULLS LAST
            LIMIT 10`,
          [tid, uid],
        )
      : Promise.resolve([]),

    can(ctx.permissions, 'leads:read')
      ? one<{ my_leads: number; high_intent: number }>(
          `SELECT COUNT(*) FILTER (WHERE status NOT IN ('converted','disqualified'))::int AS my_leads,
                  COUNT(*) FILTER (WHERE status NOT IN ('converted','disqualified') AND score >= 70)::int AS high_intent
             FROM leads WHERE tenant_id = $1 AND owner_id = $2`,
          [tid, uid],
        )
      : Promise.resolve(null),

    can(ctx.permissions, 'leads:read')
      ? query<any>(
          `SELECT id, code, contact_name, company_name, status, score, estimated_value::float8 AS estimated_value, updated_at
             FROM leads
            WHERE tenant_id = $1 AND owner_id = $2 AND status NOT IN ('converted','disqualified')
            ORDER BY score DESC, estimated_value DESC
            LIMIT 6`,
          [tid, uid],
        )
      : Promise.resolve([]),

    can(ctx.permissions, 'opportunities:read')
      ? one<{ my_opportunities: number; my_pipeline_value: number; at_risk: number }>(
          `SELECT COUNT(*) FILTER (WHERE stage NOT IN ('won','lost'))::int AS my_opportunities,
                  COALESCE(SUM(amount) FILTER (WHERE stage NOT IN ('won','lost')), 0)::float8 AS my_pipeline_value,
                  COUNT(*) FILTER (WHERE stage NOT IN ('won','lost') AND (updated_at < now() - interval '7 days' OR (expected_close_on IS NOT NULL AND expected_close_on < CURRENT_DATE)))::int AS at_risk
             FROM opportunities WHERE tenant_id = $1 AND owner_id = $2`,
          [tid, uid],
        )
      : Promise.resolve(null),

    can(ctx.permissions, 'opportunities:read')
      ? query<any>(
          `SELECT o.id, o.code, o.name, o.stage, o.amount::float8 AS amount, o.probability, o.expected_close_on,
                  a.legal_name AS account_name,
                  GREATEST(0, EXTRACT(DAY FROM now() - o.updated_at)::int) AS days_inactive
             FROM opportunities o
             LEFT JOIN accounts a ON a.id = o.account_id
            WHERE o.tenant_id = $1 AND o.owner_id = $2 AND o.stage NOT IN ('won','lost')
            ORDER BY o.amount DESC
            LIMIT 6`,
          [tid, uid],
        )
      : Promise.resolve([]),

    listRecommendations(ctx, { scope: 'mine', status: 'pending' }),

    query<any>(
      `SELECT id, entity_type, entity_id, entity_label, committed_by, commitment_type,
              description, due_date, status, source_type, confidence
         FROM ai_extracted_commitments
        WHERE tenant_id = $1 AND status IN ('open','overdue')
          AND (owner_id = $2 OR owner_id IS NULL)
        ORDER BY (status = 'overdue') DESC, due_date ASC NULLS LAST
        LIMIT 10`,
      [tid, uid],
    ),

    // Role-specific operational pulse (finance/support/projects/campaigns)
    Promise.all([
      can(ctx.permissions, 'invoices:read')
        ? one<{ overdue_count: number; overdue_balance: number }>(
            `SELECT COUNT(*) FILTER (WHERE balance > 0 AND due_date < CURRENT_DATE)::int AS overdue_count,
                    COALESCE(SUM(balance) FILTER (WHERE balance > 0 AND due_date < CURRENT_DATE), 0)::float8 AS overdue_balance
               FROM invoices WHERE tenant_id = $1`,
            [tid],
          )
        : Promise.resolve(null),
      can(ctx.permissions, 'tickets:read')
        ? one<{ open_tickets: number; sla_breached: number }>(
            `SELECT COUNT(*) FILTER (WHERE status IN ('open','in_progress','pending_customer','reopened'))::int AS open_tickets,
                    COUNT(*) FILTER (WHERE status IN ('open','in_progress','pending_customer','reopened') AND sla_breached = true)::int AS sla_breached
               FROM tickets WHERE tenant_id = $1`,
            [tid],
          )
        : Promise.resolve(null),
      can(ctx.permissions, 'projects:read')
        ? one<{ active_projects: number; at_risk_projects: number }>(
            `SELECT COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled'))::int AS active_projects,
                    COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled') AND health IN ('red','amber'))::int AS at_risk_projects
               FROM projects WHERE tenant_id = $1`,
            [tid],
          )
        : Promise.resolve(null),
      can(ctx.permissions, 'campaigns:read')
        ? one<{ active_campaigns: number }>(
            `SELECT COUNT(*) FILTER (WHERE status IN ('active','scheduled'))::int AS active_campaigns
               FROM campaigns WHERE tenant_id = $1`,
            [tid],
          )
        : Promise.resolve(null),
    ]),
  ]);

  // If the signed-in user is an admin/manager with 0 personal assignments, also surface workspace totals cleanly
  const [wsFallbackTasks, wsFallbackLeads, wsFallbackOpps] = await Promise.all([
    Number(taskStats?.my_tasks ?? 0) === 0 && can(ctx.permissions, 'tasks:view_all')
      ? one<{ c: number; o: number }>(
          `SELECT COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled'))::int AS c,
                  COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled') AND due_date < now())::int AS o
             FROM tasks WHERE tenant_id = $1`,
          [tid],
        )
      : Promise.resolve(null),
    Number(myLeadsStats?.my_leads ?? 0) === 0 && can(ctx.permissions, 'leads:read') && can(ctx.permissions, 'tasks:view_all')
      ? one<{ c: number }>(`SELECT COUNT(*) FILTER (WHERE status NOT IN ('converted','disqualified'))::int AS c FROM leads WHERE tenant_id = $1`, [tid])
      : Promise.resolve(null),
    Number(myOppsStats?.my_opportunities ?? 0) === 0 && can(ctx.permissions, 'opportunities:read') && can(ctx.permissions, 'tasks:view_all')
      ? one<{ c: number; v: number }>(
          `SELECT COUNT(*) FILTER (WHERE stage NOT IN ('won','lost'))::int AS c,
                  COALESCE(SUM(amount) FILTER (WHERE stage NOT IN ('won','lost')), 0)::float8 AS v
             FROM opportunities WHERE tenant_id = $1`,
          [tid],
        )
      : Promise.resolve(null),
  ]);

  return {
    user: {
      id: ctx.userId,
      name: ctx.userName,
      roleCode: ctx.roleCode,
      roleName: ctx.roleName,
      canViewTeam:
        can(ctx.permissions, 'tasks:view_team') ||
        can(ctx.permissions, 'tasks:view_all') ||
        can(ctx.permissions, 'audit:read'),
    },
    workday: {
      myTasks: Number(taskStats?.my_tasks ?? 0) || Number(wsFallbackTasks?.c ?? 0),
      overdueTasks: Number(taskStats?.overdue ?? 0) || Number(wsFallbackTasks?.o ?? 0),
      myLeads: Number(myLeadsStats?.my_leads ?? 0) || Number(wsFallbackLeads?.c ?? 0),
      myOpportunities: Number(myOppsStats?.my_opportunities ?? 0) || Number(wsFallbackOpps?.c ?? 0),
      myPipelineValue: Number(myOppsStats?.my_pipeline_value ?? 0) || Number(wsFallbackOpps?.v ?? 0),
      highIntentLeads: Number(myLeadsStats?.high_intent ?? 0),
      atRiskDeals: Number(myOppsStats?.at_risk ?? 0),
      taskBreakdown: {
        ai: Number(taskStats?.ai_tasks ?? 0),
        system: Number(taskStats?.system_tasks ?? 0),
        user: Number(taskStats?.user_tasks ?? 0),
      },
      showingWorkspaceScope: Boolean(wsFallbackTasks || wsFallbackLeads || wsFallbackOpps),
    },
    recommendations: recommendations.slice(0, 8),
    tasks: myTasks,
    leads: myLeads,
    opportunities: myOpps,
    commitments,
    rolePulse: {
      overdueInvoices: Number(roleMetrics[0]?.overdue_count ?? 0),
      overdueReceivables: Number(roleMetrics[0]?.overdue_balance ?? 0),
      openTickets: Number(roleMetrics[1]?.open_tickets ?? 0),
      slaBreachedTickets: Number(roleMetrics[1]?.sla_breached ?? 0),
      activeProjects: Number(roleMetrics[2]?.active_projects ?? 0),
      atRiskProjects: Number(roleMetrics[2]?.at_risk_projects ?? 0),
      activeCampaigns: Number(roleMetrics[3]?.active_campaigns ?? 0),
    },
  };
}

/**
 * Permission-based Team Intelligence Dashboard for Managers, Business Heads, and Admins.
 * Enforces strict tenant isolation and excludes private remarks/notes.
 */
export async function buildTeamAiDashboard(ctx: AuthContext) {
  const allowed =
    can(ctx.permissions, 'tasks:view_team') ||
    can(ctx.permissions, 'tasks:view_all') ||
    can(ctx.permissions, 'audit:read');
  if (!allowed) {
    throw forbidden('Team Dashboard requires manager or team view permission.');
  }
  const tid = ctx.tenantId;

  const [members, teamRecs, stalledDeals, openCommitments, recStats] = await Promise.all([
    query<any>(
      `SELECT u.id, u.full_name, r.name AS role_name, r.code AS role_code,
              (SELECT COUNT(*)::int FROM tasks t WHERE t.tenant_id = $1 AND t.owner_id = u.id AND t.status NOT IN ('completed','cancelled')) AS open_tasks,
              (SELECT COUNT(*)::int FROM tasks t WHERE t.tenant_id = $1 AND t.owner_id = u.id AND t.status NOT IN ('completed','cancelled') AND t.due_date < now()) AS overdue_tasks,
              (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = $1 AND l.owner_id = u.id AND l.status NOT IN ('converted','disqualified')) AS active_leads,
              (SELECT COUNT(*)::int FROM opportunities o WHERE o.tenant_id = $1 AND o.owner_id = u.id AND o.stage NOT IN ('won','lost')) AS open_opps,
              (SELECT COALESCE(SUM(o.amount), 0)::float8 FROM opportunities o WHERE o.tenant_id = $1 AND o.owner_id = u.id AND o.stage NOT IN ('won','lost')) AS pipeline_value,
              (SELECT COUNT(*)::int FROM ai_recommendations ar WHERE ar.tenant_id = $1 AND ar.assigned_user_id = u.id AND ar.status = 'pending') AS pending_recommendations
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
         JOIN roles r ON r.id = tu.role_id
        WHERE tu.tenant_id = $1 AND tu.status = 'active' AND u.status = 'active'
        ORDER BY pipeline_value DESC, open_tasks DESC`,
      [tid],
    ),
    listRecommendations(ctx, { scope: 'team', status: 'pending' }),
    can(ctx.permissions, 'opportunities:read')
      ? query<any>(
          `SELECT o.id, o.code, o.name, o.stage, o.amount::float8 AS amount, o.probability,
                  o.expected_close_on, a.legal_name AS account_name, u.full_name AS owner_name,
                  GREATEST(0, EXTRACT(DAY FROM now() - o.updated_at)::int) AS days_inactive
             FROM opportunities o
             LEFT JOIN accounts a ON a.id = o.account_id
             LEFT JOIN users u ON u.id = o.owner_id
            WHERE o.tenant_id = $1 AND o.stage NOT IN ('won','lost')
              AND (o.updated_at < now() - interval '7 days' OR (o.expected_close_on IS NOT NULL AND o.expected_close_on < CURRENT_DATE + interval '7 days'))
            ORDER BY o.amount DESC
            LIMIT 10`,
          [tid],
        )
      : Promise.resolve([]),
    query<any>(
      `SELECT c.id, c.entity_type, c.entity_id, c.entity_label, c.committed_by, c.commitment_type,
              c.description, c.due_date, c.status, u.full_name AS owner_name
         FROM ai_extracted_commitments c
         LEFT JOIN users u ON u.id = c.owner_id
        WHERE c.tenant_id = $1 AND c.status IN ('open','overdue')
        ORDER BY (c.status = 'overdue') DESC, c.due_date ASC NULLS LAST
        LIMIT 12`,
      [tid],
    ),
    one<{ pending: number; accepted: number; modified: number; dismissed: number; urgent: number }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'accepted')::int AS accepted,
         COUNT(*) FILTER (WHERE status = 'modified')::int AS modified,
         COUNT(*) FILTER (WHERE status = 'dismissed')::int AS dismissed,
         COUNT(*) FILTER (WHERE status = 'pending' AND priority = 'urgent')::int AS urgent
       FROM ai_recommendations WHERE tenant_id = $1`,
      [tid],
    ),
  ]);

  const totals = members.reduce(
    (acc, m) => ({
      openTasks: acc.openTasks + Number(m.open_tasks ?? 0),
      overdueTasks: acc.overdueTasks + Number(m.overdue_tasks ?? 0),
      activeLeads: acc.activeLeads + Number(m.active_leads ?? 0),
      openOpps: acc.openOpps + Number(m.open_opps ?? 0),
      pipelineValue: acc.pipelineValue + Number(m.pipeline_value ?? 0),
    }),
    { openTasks: 0, overdueTasks: 0, activeLeads: 0, openOpps: 0, pipelineValue: 0 },
  );

  return {
    totals,
    recommendationStats: {
      pending: Number(recStats?.pending ?? 0),
      accepted: Number(recStats?.accepted ?? 0),
      modified: Number(recStats?.modified ?? 0),
      dismissed: Number(recStats?.dismissed ?? 0),
      urgent: Number(recStats?.urgent ?? 0),
    },
    members,
    topRecommendations: teamRecs.slice(0, 10),
    stalledDeals,
    openCommitments,
  };
}

/**
 * Non-blocking event-driven intelligence hook called whenever CRM mutations happen
 * (new lead, new remark/activity, stage change, task delay/completion, ticket/milestone update).
 */
export function emitIntelligenceEvent(params: {
  tenantId: string;
  event: string;
  entityType?: string;
  entityId?: string;
  actorId?: string;
}) {
  setImmediate(async () => {
    try {
      await generateWorkspaceRecommendations(params.tenantId, {
        userId: params.actorId,
        triggerEvent: params.event,
      });
      await query(
        `INSERT INTO ai_analysis_history
           (tenant_id, entity_type, entity_id, analysis_type, trigger_event, triggered_by, summary, snapshot, model)
         VALUES ($1,$2,$3,'recommendation_refresh',$4,$5,$6,$7::jsonb,'flo-event-engine-v1')`,
        [
          params.tenantId,
          params.entityType ?? 'workspace',
          params.entityId ?? null,
          params.event,
          params.actorId ?? null,
          `Event-driven intelligence refresh triggered by ${params.event}`,
          JSON.stringify({ event: params.event }),
        ],
      );
    } catch {
      // Never block or crash primary CRM API mutations
    }
  });
}

/**
 * Scheduled reconciliation across a tenant (or all active tenants) to detect missed events,
 * mark overdue commitments, wake snoozed items, and expire stale recommendations.
 */
export async function reconcileTenantIntelligence(tenantId?: string): Promise<{ tenantsProcessed: number; totalUpserted: number; totalExpired: number }> {
  const tenantIds: string[] = tenantId
    ? [tenantId]
    : (await query<{ id: string }>(`SELECT id FROM tenants WHERE status IN ('active','trial')`)).map((t) => t.id);

  let totalUpserted = 0;
  let totalExpired = 0;

  for (const tid of tenantIds) {
    // Flag commitments past due date as overdue
    await query(
      `UPDATE ai_extracted_commitments
          SET status = 'overdue', updated_at = now()
        WHERE tenant_id = $1 AND status = 'open' AND due_date IS NOT NULL AND due_date < now()`,
      [tid],
    ).catch(() => undefined);

    const res = await generateWorkspaceRecommendations(tid, { triggerEvent: 'scheduled_reconciliation' }).catch(() => ({ upserted: 0, expired: 0 }));
    totalUpserted += res.upserted;
    totalExpired += res.expired;
  }

  return { tenantsProcessed: tenantIds.length, totalUpserted, totalExpired };
}
