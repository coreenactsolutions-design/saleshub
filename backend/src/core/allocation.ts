/**
 * Pure, deterministic Lead Allocation distribution & rule-matching engine.
 * Supports all 5 mandatory bulk/automated methods:
 *   - manual       (explicit target owner)
 *   - equal        (balances count equally across chosen assignees)
 *   - round_robin  (sequential rotation from starting cursor)
 *   - weighted     (distributes proportionally to configured weights)
 *   - capacity     (always picks assignee with highest remaining lead capacity)
 */

export type AllocationMethod = 'manual' | 'equal' | 'round_robin' | 'weighted' | 'capacity';

export interface AssigneeCandidate {
  userId: string;
  fullName: string;
  isActive: boolean;
  isAvailable: boolean;
  weight: number;
  maxActiveLeads: number;
  currentActiveLeads: number;
  skills?: string[];
  territories?: string[];
  team?: string | null;
}

export interface LeadCandidate {
  id: string;
  code: string;
  subject: string;
  status: string;
  ownerId: string | null;
  ownerName?: string | null;
  source?: string | null;
  territory?: string | null;
  industry?: string | null;
  team?: string | null;
  productInterest?: string[];
}

export interface PlannedAllocation {
  leadId: string;
  leadCode: string;
  leadSubject: string;
  fromOwnerId: string | null;
  fromOwnerName: string | null;
  toOwnerId: string | null;
  toOwnerName: string | null;
  status: 'planned' | 'skipped';
  reason?: string;
}

export interface AllocationPlanResult {
  items: PlannedAllocation[];
  nextCursor: number;
  capacitySummary: Array<{
    userId: string;
    fullName: string;
    beforeActive: number;
    added: number;
    afterActive: number;
    maxActiveLeads: number;
    utilizationPct: number;
  }>;
}

export function isLeadEligibleForAllocation(
  lead: LeadCandidate,
  mode: 'assign' | 'transfer',
  allowClosedOverride = false,
): { eligible: boolean; reason?: string } {
  if (!allowClosedOverride && (lead.status === 'converted' || lead.status === 'disqualified')) {
    return {
      eligible: false,
      reason: `Lead is ${lead.status} and cannot be ${mode === 'transfer' ? 'transferred' : 'allocated'}`,
    };
  }
  return { eligible: true };
}

export function planLeadAllocations(opts: {
  leads: LeadCandidate[];
  assignees: AssigneeCandidate[];
  method: AllocationMethod;
  mode: 'assign' | 'transfer';
  respectCapacity?: boolean;
  startCursor?: number;
  allowClosedOverride?: boolean;
}): AllocationPlanResult {
  const { leads, assignees, method, mode, respectCapacity = true, startCursor = 0, allowClosedOverride = false } = opts;

  const eligibleAssignees = assignees.filter((a) => a.isActive && a.isAvailable);
  const workingLoad = new Map<string, number>();
  const assignedInBatch = new Map<string, number>();
  for (const a of eligibleAssignees) {
    workingLoad.set(a.userId, a.currentActiveLeads);
    assignedInBatch.set(a.userId, 0);
  }

  let cursor = Math.max(0, startCursor);
  const items: PlannedAllocation[] = [];

  // Precompute normalized weight targets for weighted distribution
  const totalWeight = eligibleAssignees.reduce((s, a) => s + Math.max(1, a.weight), 0) || 1;

  for (const lead of leads) {
    const elig = isLeadEligibleForAllocation(lead, mode, allowClosedOverride);
    if (!elig.eligible) {
      items.push({
        leadId: lead.id,
        leadCode: lead.code,
        leadSubject: lead.subject,
        fromOwnerId: lead.ownerId,
        fromOwnerName: lead.ownerName ?? null,
        toOwnerId: null,
        toOwnerName: null,
        status: 'skipped',
        reason: elig.reason,
      });
      continue;
    }

    // Filter pool for capacity (and for transfer, avoid no-op transferring to exact same owner if others exist)
    const availablePool = eligibleAssignees.filter((a) => {
      if (respectCapacity && (workingLoad.get(a.userId) ?? 0) >= a.maxActiveLeads) {
        return false;
      }
      return true;
    });

    if (!availablePool.length) {
      items.push({
        leadId: lead.id,
        leadCode: lead.code,
        leadSubject: lead.subject,
        fromOwnerId: lead.ownerId,
        fromOwnerName: lead.ownerName ?? null,
        toOwnerId: null,
        toOwnerName: null,
        status: 'skipped',
        reason: eligibleAssignees.length === 0
          ? 'No active, available employees selected'
          : 'All eligible employees have reached maximum active lead capacity',
      });
      continue;
    }

    let chosen: AssigneeCandidate | null = null;

    if (method === 'manual') {
      chosen = availablePool[0];
    } else if (method === 'round_robin') {
      // Advance sequentially over eligibleAssignees and pick first available
      for (let step = 0; step < eligibleAssignees.length; step++) {
        const idx = (cursor + step) % eligibleAssignees.length;
        const cand = eligibleAssignees[idx];
        if (availablePool.some((p) => p.userId === cand.userId)) {
          chosen = cand;
          cursor = (idx + 1) % eligibleAssignees.length;
          break;
        }
      }
    } else if (method === 'equal') {
      // Pick the candidate with the fewest leads assigned in this batch (tie-break by lowest current load)
      chosen = [...availablePool].sort((a, b) => {
        const diffBatch = (assignedInBatch.get(a.userId) ?? 0) - (assignedInBatch.get(b.userId) ?? 0);
        if (diffBatch !== 0) return diffBatch;
        return (workingLoad.get(a.userId) ?? 0) - (workingLoad.get(b.userId) ?? 0);
      })[0];
    } else if (method === 'weighted') {
      // Largest deficit between target share (weight / totalWeight) and actual assigned share in this batch
      const totalAssignedSoFar = Array.from(assignedInBatch.values()).reduce((s, n) => s + n, 0) + 1;
      chosen = [...availablePool].sort((a, b) => {
        const targetA = (Math.max(1, a.weight) / totalWeight) * totalAssignedSoFar;
        const targetB = (Math.max(1, b.weight) / totalWeight) * totalAssignedSoFar;
        const deficitA = targetA - (assignedInBatch.get(a.userId) ?? 0);
        const deficitB = targetB - (assignedInBatch.get(b.userId) ?? 0);
        if (Math.abs(deficitB - deficitA) > 1e-6) return deficitB - deficitA;
        return (workingLoad.get(a.userId) ?? 0) - (workingLoad.get(b.userId) ?? 0);
      })[0];
    } else if (method === 'capacity') {
      // Pick candidate with highest remaining capacity (maxActiveLeads - currentLoad)
      chosen = [...availablePool].sort((a, b) => {
        const remA = a.maxActiveLeads - (workingLoad.get(a.userId) ?? 0);
        const remB = b.maxActiveLeads - (workingLoad.get(b.userId) ?? 0);
        if (remB !== remA) return remB - remA;
        return (workingLoad.get(a.userId) ?? 0) - (workingLoad.get(b.userId) ?? 0);
      })[0];
    }

    if (!chosen) {
      items.push({
        leadId: lead.id,
        leadCode: lead.code,
        leadSubject: lead.subject,
        fromOwnerId: lead.ownerId,
        fromOwnerName: lead.ownerName ?? null,
        toOwnerId: null,
        toOwnerName: null,
        status: 'skipped',
        reason: 'Could not determine an eligible assignee',
      });
      continue;
    }

    if (mode === 'transfer' && lead.ownerId === chosen.userId) {
      items.push({
        leadId: lead.id,
        leadCode: lead.code,
        leadSubject: lead.subject,
        fromOwnerId: lead.ownerId,
        fromOwnerName: lead.ownerName ?? null,
        toOwnerId: chosen.userId,
        toOwnerName: chosen.fullName,
        status: 'skipped',
        reason: 'Lead is already owned by the target employee',
      });
      continue;
    }

    workingLoad.set(chosen.userId, (workingLoad.get(chosen.userId) ?? 0) + 1);
    assignedInBatch.set(chosen.userId, (assignedInBatch.get(chosen.userId) ?? 0) + 1);

    items.push({
      leadId: lead.id,
      leadCode: lead.code,
      leadSubject: lead.subject,
      fromOwnerId: lead.ownerId,
      fromOwnerName: lead.ownerName ?? null,
      toOwnerId: chosen.userId,
      toOwnerName: chosen.fullName,
      status: 'planned',
    });
  }

  const capacitySummary = assignees.map((a) => {
    const added = assignedInBatch.get(a.userId) ?? 0;
    const afterActive = a.currentActiveLeads + added;
    return {
      userId: a.userId,
      fullName: a.fullName,
      beforeActive: a.currentActiveLeads,
      added,
      afterActive,
      maxActiveLeads: a.maxActiveLeads,
      utilizationPct: Math.min(100, Math.round((afterActive / Math.max(1, a.maxActiveLeads)) * 100)),
    };
  });

  return { items, nextCursor: cursor, capacitySummary };
}

export interface AllocationRuleRow {
  id: string;
  name: string;
  priority: number;
  allocation_method: AllocationMethod;
  match_sources: string[];
  match_products: string[];
  match_territories: string[];
  match_industries: string[];
  match_teams: string[];
  required_skills: string[];
  assignee_ids: string[];
  respect_capacity: boolean;
  create_followup_task: boolean;
  followup_sla_hours: number;
  rr_cursor: number;
}

export function ruleMatchesLead(rule: AllocationRuleRow, lead: LeadCandidate): boolean {
  const lowerArr = (arr?: string[]) => (arr ?? []).map((s) => s.toLowerCase().trim()).filter(Boolean);

  const sources = lowerArr(rule.match_sources);
  if (sources.length && (!lead.source || !sources.includes(lead.source.toLowerCase()))) return false;

  const territories = lowerArr(rule.match_territories);
  if (territories.length && (!lead.territory || !territories.includes(lead.territory.toLowerCase()))) return false;

  const industries = lowerArr(rule.match_industries);
  if (industries.length && (!lead.industry || !industries.includes(lead.industry.toLowerCase()))) return false;

  const teams = lowerArr(rule.match_teams);
  if (teams.length && (!lead.team || !teams.includes(lead.team.toLowerCase()))) return false;

  const products = lowerArr(rule.match_products);
  if (products.length) {
    const leadProds = lowerArr(lead.productInterest);
    if (!leadProds.some((p) => products.some((mp) => p.includes(mp) || mp.includes(p)))) return false;
  }

  return true;
}
