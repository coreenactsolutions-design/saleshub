import { describe, expect, it } from 'vitest';
import { planLeadAllocations, ruleMatchesLead, type AssigneeCandidate, type LeadCandidate } from '../src/core/allocation';

const makeLeads = (n: number, status = 'new'): LeadCandidate[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `lead-${i + 1}`,
    code: `LD-${String(i + 1).padStart(5, '0')}`,
    subject: `Lead ${i + 1}`,
    status,
    ownerId: null,
    source: 'website',
    territory: 'South',
    productInterest: ['ERP Suite'],
  }));

const assignees: AssigneeCandidate[] = [
  { userId: 'u1', fullName: 'Asha', isActive: true, isAvailable: true, weight: 60, maxActiveLeads: 10, currentActiveLeads: 2 },
  { userId: 'u2', fullName: 'Bharat', isActive: true, isAvailable: true, weight: 30, maxActiveLeads: 10, currentActiveLeads: 5 },
  { userId: 'u3', fullName: 'Chitra', isActive: true, isAvailable: true, weight: 10, maxActiveLeads: 10, currentActiveLeads: 8 },
];

describe('lead allocation engine', () => {
  it('distributes leads equally across eligible assignees', () => {
    const plan = planLeadAllocations({ leads: makeLeads(6), assignees, method: 'equal', mode: 'assign' });
    const counts = plan.capacitySummary.map((c) => c.added);
    expect(counts).toEqual([2, 2, 2]);
  });

  it('distributes sequentially in round-robin order and advances cursor', () => {
    const plan = planLeadAllocations({ leads: makeLeads(4), assignees, method: 'round_robin', mode: 'assign', startCursor: 1 });
    expect(plan.items.map((i) => i.toOwnerId)).toEqual(['u2', 'u3', 'u1', 'u2']);
    expect(plan.nextCursor).toBe(2);
  });

  it('distributes proportionally to configured weights', () => {
    const bigCap = assignees.map((a) => ({ ...a, maxActiveLeads: 100, currentActiveLeads: 0 }));
    const plan = planLeadAllocations({ leads: makeLeads(10), assignees: bigCap, method: 'weighted', mode: 'assign' });
    const byId = Object.fromEntries(plan.capacitySummary.map((c) => [c.userId, c.added]));
    expect(byId.u1).toBe(6);
    expect(byId.u2).toBe(3);
    expect(byId.u3).toBe(1);
  });

  it('allocates based on highest remaining capacity first', () => {
    const plan = planLeadAllocations({ leads: makeLeads(4), assignees, method: 'capacity', mode: 'assign' });
    // u1 has 8 remaining, u2 has 5 remaining, u3 has 2 remaining
    // 1st -> u1 (7 rem), 2nd -> u1 (6 rem), 3rd -> u1 (5 rem), 4th -> u1 or u2 (tie-break lowest load -> u1 has 5 vs u2 has 5)
    expect(plan.items[0].toOwnerId).toBe('u1');
    expect(plan.items[1].toOwnerId).toBe('u1');
  });

  it('skips inactive/unavailable employees and converted/disqualified leads', () => {
    const inactive: AssigneeCandidate[] = [
      { userId: 'u-inactive', fullName: 'Former Rep', isActive: false, isAvailable: true, weight: 10, maxActiveLeads: 20, currentActiveLeads: 0 },
      { userId: 'u-ooo', fullName: 'On Leave', isActive: true, isAvailable: false, weight: 10, maxActiveLeads: 20, currentActiveLeads: 0 },
    ];
    const planInactive = planLeadAllocations({ leads: makeLeads(2), assignees: inactive, method: 'equal', mode: 'assign' });
    expect(planInactive.items.every((i) => i.status === 'skipped')).toBe(true);

    const closedLead = makeLeads(1, 'converted');
    const planClosed = planLeadAllocations({ leads: closedLead, assignees, method: 'manual', mode: 'transfer' });
    expect(planClosed.items[0].status).toBe('skipped');
    expect(planClosed.items[0].reason).toContain('converted');
  });

  it('matches allocation rules by source, territory, and product interest', () => {
    const lead = makeLeads(1)[0];
    expect(
      ruleMatchesLead(
        {
          id: 'r1', name: 'South ERP', priority: 10, allocation_method: 'round_robin',
          match_sources: ['website'], match_products: ['erp'], match_territories: ['south'],
          match_industries: [], match_teams: [], required_skills: [], assignee_ids: [],
          respect_capacity: true, create_followup_task: true, followup_sla_hours: 24, rr_cursor: 0,
        },
        lead,
      ),
    ).toBe(true);
    expect(
      ruleMatchesLead(
        {
          id: 'r2', name: 'North Only', priority: 10, allocation_method: 'round_robin',
          match_sources: ['website'], match_products: [], match_territories: ['north'],
          match_industries: [], match_teams: [], required_skills: [], assignee_ids: [],
          respect_capacity: true, create_followup_task: true, followup_sla_hours: 24, rr_cursor: 0,
        },
        lead,
      ),
    ).toBe(false);
  });
});
