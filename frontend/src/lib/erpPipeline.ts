export interface ErpStageMeta {
  num: number | null;
  key: string;
  label: string;
  shortLabel: string;
  probability: number;
  exitCriteria: string;
  exitOutput: string;
  nextStep: string;
  tagClass: string;
  isOpen: boolean;
  requiresProposalDoc?: boolean;
  requiresClosureDoc?: boolean;
  requiresLostReason?: boolean;
}

export const ERP_PIPELINE_STAGES: ErpStageMeta[] = [
  {
    num: 1,
    key: 'new_opportunity',
    label: '1. New Opportunity',
    shortLabel: 'New Opp.',
    probability: 5,
    exitCriteria: 'Lead converted into an opportunity or potential ERP project identified.',
    exitOutput: 'Opportunity created with customer and contact details',
    nextStep: 'Verify company profile and schedule qualification call',
    tagClass: 'kanban-tag kanban-tag-lime',
    isOpen: true,
  },
  {
    num: 2,
    key: 'qualification',
    label: '2. Qualification',
    shortLabel: 'Qualification',
    probability: 10,
    exitCriteria: 'Understand business profile, industry, existing ERP, challenges, budget, authority & timeline.',
    exitOutput: 'Qualified business requirement',
    nextStep: 'Assess industry, existing ERP, budget, authority & timeline',
    tagClass: 'kanban-tag kanban-tag-lime',
    isOpen: true,
  },
  {
    num: 3,
    key: 'discovery',
    label: '3. Initial Discussion / Discovery',
    shortLabel: 'Discovery',
    probability: 15,
    exitCriteria: 'Meeting with customer to understand business processes, pain points & expectations.',
    exitOutput: 'Initial requirement understanding',
    nextStep: 'Conduct initial discussion on business processes & pain points',
    tagClass: 'kanban-tag kanban-tag-sky',
    isOpen: true,
  },
  {
    num: 4,
    key: 'requirement_analysis',
    label: '4. Requirement Analysis',
    shortLabel: 'Req. Analysis',
    probability: 25,
    exitCriteria: 'Detailed functional & technical discussions, department-wise requirements, integrations & customization.',
    exitOutput: 'Requirement document / BRD',
    nextStep: 'Document department-wise functional/technical BRD & integrations',
    tagClass: 'kanban-tag kanban-tag-sky',
    isOpen: true,
  },
  {
    num: 5,
    key: 'solution_mapping',
    label: '5. Solution Mapping',
    shortLabel: 'Solution Map',
    probability: 35,
    exitCriteria: 'Map requirements with ERP modules, functionality, workflows & proposed solution architecture.',
    exitOutput: 'Proposed solution and scope',
    nextStep: 'Map requirements to ERP modules & solution architecture',
    tagClass: 'kanban-tag kanban-tag-sky',
    isOpen: true,
  },
  {
    num: 6,
    key: 'demo_presentation',
    label: '6. Demo / Presentation',
    shortLabel: 'Demo / POC',
    probability: 45,
    exitCriteria: 'Product demonstration, use-case presentation, proof of concept (if required).',
    exitOutput: 'Customer feedback and solution validation',
    nextStep: 'Deliver tailored ERP demo / POC & capture feedback',
    tagClass: 'kanban-tag kanban-tag-amber',
    isOpen: true,
  },
  {
    num: 7,
    key: 'proposal',
    label: '7. Proposal / Quotation Submitted',
    shortLabel: 'Proposal',
    probability: 60,
    exitCriteria: 'Commercial proposal, scope of work, implementation approach, licensing & pricing shared.',
    exitOutput: 'Proposal submitted to customer',
    nextStep: 'Share commercial proposal, SOW, licensing & implementation quote',
    tagClass: 'kanban-tag kanban-tag-amber',
    isOpen: true,
    requiresProposalDoc: true,
  },
  {
    num: 8,
    key: 'negotiation',
    label: '8. Negotiation',
    shortLabel: 'Negotiation',
    probability: 75,
    exitCriteria: 'Commercial negotiations, scope discussions, payment terms, discounts & contract discussions.',
    exitOutput: 'Commercial and scope alignment',
    nextStep: 'Align pricing, payment terms, discounts & contract scope',
    tagClass: 'kanban-tag kanban-tag-dark',
    isOpen: true,
  },
  {
    num: 9,
    key: 'final_approval',
    label: '9. Final Approval',
    shortLabel: 'Final Approval',
    probability: 90,
    exitCriteria: 'Customer management approval, vendor finalization, legal & procurement formalities.',
    exitOutput: 'Final customer approval',
    nextStep: 'Complete executive sign-off, legal & procurement formalities',
    tagClass: 'kanban-tag kanban-tag-dark',
    isOpen: true,
  },
  {
    num: 10,
    key: 'won',
    label: '10. Closed Won',
    shortLabel: 'Closed Won',
    probability: 100,
    exitCriteria: 'Purchase order / signed agreement received and order confirmed.',
    exitOutput: 'Confirmed ERP implementation order',
    nextStep: 'Confirm PO / signed agreement and handover to implementation',
    tagClass: 'kanban-tag kanban-tag-lime',
    isOpen: false,
    requiresClosureDoc: true,
  },
  {
    num: null,
    key: 'lost',
    label: 'Closed Lost',
    shortLabel: 'Closed Lost',
    probability: 0,
    exitCriteria: 'Opportunity lost to competitor, budget constraints, no decision or cancelled.',
    exitOutput: 'Closed lost with documented reason',
    nextStep: 'Closed lost',
    tagClass: 'kanban-tag kanban-tag-dark',
    isOpen: false,
    requiresLostReason: true,
  },
];

export const OPEN_ERP_STAGES = ERP_PIPELINE_STAGES.filter((s) => s.isOpen);

export const OPPORTUNITY_STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'closed_won', label: 'Closed Won' },
  { value: 'closed_lost', label: 'Closed Lost' },
] as const;

export const ACTIVE_OPPORTUNITY_STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'on_hold', label: 'On Hold' },
] as const;

export const ACTIVITY_STATUS_OPTIONS = [
  { value: 'not_started', label: 'Not Started' },
  { value: 'follow_up_pending', label: 'Follow-up Pending' },
  { value: 'call_completed', label: 'Call Completed' },
  { value: 'meeting_scheduled', label: 'Meeting Scheduled' },
  { value: 'demo_scheduled', label: 'Demo Scheduled' },
  { value: 'awaiting_customer', label: 'Awaiting Customer' },
  { value: 'completed', label: 'Completed' },
] as const;

export const ERP_PRODUCT_OPTIONS = [
  { value: 'Epicor', label: 'Epicor' },
  { value: 'SAP', label: 'SAP' },
  { value: 'Microsoft BC', label: 'Microsoft BC' },
  { value: 'Core ERP', label: 'Core ERP' },
  { value: 'Flo360 ERP', label: 'Flo360 ERP' },
  { value: 'Odoo', label: 'Odoo' },
  { value: 'NetSuite', label: 'NetSuite' },
] as const;

export const OPPORTUNITY_TYPE_OPTIONS = [
  { value: 'new_implementation', label: 'New Implementation' },
  { value: 'upgrade', label: 'Upgrade' },
  { value: 'migration', label: 'Migration' },
  { value: 'support', label: 'Support' },
] as const;

export function getStageMeta(stage?: string | null): ErpStageMeta | undefined {
  return ERP_PIPELINE_STAGES.find((s) => s.key === stage);
}

export function opportunityStageLabel(stage?: string | null, short = false): string {
  const m = getStageMeta(stage);
  if (!m) return (stage ?? '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return short ? m.shortLabel : m.label;
}
