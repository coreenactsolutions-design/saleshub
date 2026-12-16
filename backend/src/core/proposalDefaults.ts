import { PoolClient } from 'pg';

export type DocumentType = 'commercial_quotation' | 'technical_proposal' | 'combined';
export type ProposalCategory =
  | 'standard'
  | 'erp_implementation'
  | 'amc_renewal'
  | 'consulting'
  | 'service_agreement';

export type MasterType =
  | 'scope_of_work'
  | 'deliverables'
  | 'implementation_methodology'
  | 'assumptions'
  | 'exclusions'
  | 'payment_terms'
  | 'support_sla'
  | 'terms_conditions'
  | 'customer_responsibilities'
  | 'introduction'
  | 'solution_overview'
  | 'functional_coverage'
  | 'project_timeline';

export interface ProposalSection {
  key: string;
  title: string;
  enabled: boolean;
  mandatory: boolean;
  order: number;
  data_source: string;
  master_type?: MasterType | null;
  master_id?: string | null;
  content: string;
  metadata?: Record<string, any>;
}

export interface ScopeOfWorkItem {
  id: string;
  phase: string;
  activity: string;
  description: string;
  sub_description: string;
  responsible_party: string;
  duration: string;
  deliverable: string;
  dependencies: string;
  remarks: string;
  sort_order: number;
}

export interface SectionCatalogItem {
  key: string;
  title: string;
  data_source: string;
  master_type: MasterType | null;
  category: 'overview' | 'technical' | 'commercial' | 'governance';
  defaultMandatory: boolean;
  formats: DocumentType[];
  defaultContent: string;
}

export const SECTION_CATALOG: SectionCatalogItem[] = [
  {
    key: 'cover_page',
    title: 'Cover Page',
    data_source: 'Company & Customer Master',
    master_type: null,
    category: 'overview',
    defaultMandatory: false,
    formats: ['commercial_quotation', 'technical_proposal', 'combined'],
    defaultContent:
      'Prepared exclusively for the customer leadership and evaluation committee. Contains confidential commercial and technical solution details.',
  },
  {
    key: 'introduction',
    title: 'Introduction',
    data_source: 'Company Profile',
    master_type: 'introduction',
    category: 'overview',
    defaultMandatory: true,
    formats: ['commercial_quotation', 'technical_proposal', 'combined'],
    defaultContent:
      'We bring proven domain expertise, structured delivery governance, and dedicated engineering support to ensure measurable business outcomes on schedule.',
  },
  {
    key: 'customer_requirements',
    title: 'Customer Requirements',
    data_source: 'Opportunity / Manual',
    master_type: null,
    category: 'overview',
    defaultMandatory: true,
    formats: ['commercial_quotation', 'technical_proposal', 'combined'],
    defaultContent:
      '• Streamline core operational workflows with real-time visibility across departments.\n• Establish audit-ready compliance, approval controls, and role-based governance.\n• Enable seamless data migration and team onboarding without disrupting daily operations.',
  },
  {
    key: 'scope_of_work',
    title: 'Scope of Work',
    data_source: 'Scope Master / Manual',
    master_type: 'scope_of_work',
    category: 'technical',
    defaultMandatory: true,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      'The implementation scope covers end-to-end discovery, configuration, data migration, UAT validation, user training, and production go-live support across all agreed phases.',
  },
  {
    key: 'solution_overview',
    title: 'Solution Overview',
    data_source: 'Product / Service Master',
    master_type: 'solution_overview',
    category: 'technical',
    defaultMandatory: true,
    formats: ['technical_proposal', 'combined'],
    defaultContent:
      'A unified modular architecture designed for scalability, high availability, and role-based control—integrating operational execution with automated reporting and financial compliance.',
  },
  {
    key: 'functional_coverage',
    title: 'Functional Coverage',
    data_source: 'Product Master',
    master_type: 'functional_coverage',
    category: 'technical',
    defaultMandatory: true,
    formats: ['technical_proposal', 'combined'],
    defaultContent:
      '• Core Master Data & Role-Based Access Control\n• Sales Pipeline, Quotations & Approval Workflows\n• Order Management, Billing & GST Compliance\n• Project Delivery, Support Ticketing & Executive Dashboards',
  },
  {
    key: 'implementation_methodology',
    title: 'Implementation Methodology',
    data_source: 'Implementation Methodology Master',
    master_type: 'implementation_methodology',
    category: 'technical',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined'],
    defaultContent:
      'Structured phase-gate methodology combining rapid agile sprints with formal sign-off checkpoints at Discovery, Configuration, Migration, UAT, and Production Cutover.',
  },
  {
    key: 'project_timeline',
    title: 'Project Timeline',
    data_source: 'Project Plan / Manual',
    master_type: 'project_timeline',
    category: 'technical',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined'],
    defaultContent:
      '• Weeks 1–2: Discovery & Blueprint Sign-off\n• Weeks 3–5: Core Configuration & Workflows\n• Weeks 6–7: Master & Opening Balance Migration\n• Weeks 8–9: Functional & UAT Testing\n• Week 10: End-User Training & Production Go-Live',
  },
  {
    key: 'deliverables',
    title: 'Deliverables',
    data_source: 'Deliverables Master',
    master_type: 'deliverables',
    category: 'technical',
    defaultMandatory: true,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• Business Requirement & Solution Blueprint Document\n• Configured Production & Sandbox Environments\n• Validated Master & Transactional Data Migration\n• UAT Test Scripts, Sign-off Pack & User Manuals\n• Go-Live Readiness & Hypercare Handover Report',
  },
  {
    key: 'commercial_proposal',
    title: 'Commercial Proposal',
    data_source: 'Pricing Master',
    master_type: null,
    category: 'commercial',
    defaultMandatory: true,
    formats: ['commercial_quotation', 'combined'],
    defaultContent:
      'Commercial pricing covers software licensing, implementation services, and applicable subscriptions detailed in the schedule below.',
  },
  {
    key: 'payment_terms',
    title: 'Payment Terms',
    data_source: 'Commercial Terms Master',
    master_type: 'payment_terms',
    category: 'commercial',
    defaultMandatory: true,
    formats: ['commercial_quotation', 'combined'],
    defaultContent:
      '• 40% Advance along with Purchase Order / Work Order\n• 30% On Configuration & UAT Delivery\n• 30% On Production Go-Live Sign-off\n• Invoices payable within 15 days of issue.',
  },
  {
    key: 'taxes',
    title: 'Taxes',
    data_source: 'Tax Master',
    master_type: null,
    category: 'commercial',
    defaultMandatory: false,
    formats: ['commercial_quotation', 'combined'],
    defaultContent:
      'All quoted values exclude applicable GST (CGST/SGST or IGST as per Place of Supply). Statutory tax rates prevailing on the invoice date will apply.',
  },
  {
    key: 'exclusions',
    title: 'Exclusions',
    data_source: 'Exclusion Master',
    master_type: 'exclusions',
    category: 'governance',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• Third-party hardware, network infrastructure, and cloud hosting fees unless explicitly listed.\n• Customizations or third-party API integrations outside the agreed Scope of Work.\n• Cleansing of corrupted legacy data prior to template submission.',
  },
  {
    key: 'assumptions',
    title: 'Assumptions',
    data_source: 'Assumptions Master',
    master_type: 'assumptions',
    category: 'governance',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• Customer will nominate a single point of contact (SPOC) and functional leads per department.\n• Legacy master data will be provided in standard CSV/Excel templates on schedule.\n• Approvals and UAT feedback will be shared within 3 business days of milestone submission.',
  },
  {
    key: 'customer_responsibilities',
    title: 'Customer Responsibilities',
    data_source: 'Responsibility Master',
    master_type: 'customer_responsibilities',
    category: 'governance',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• Provide timely access to business stakeholders, sample documents, and legacy exports.\n• Designate super-users for UAT execution and internal change management.\n• Ensure required workstations, internet connectivity, and internal sign-offs.',
  },
  {
    key: 'support_warranty',
    title: 'Support & Warranty',
    data_source: 'Service Master',
    master_type: 'support_sla',
    category: 'governance',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• 30-day post Go-Live Hypercare warranty covering configuration defect resolution.\n• Severity 1 (Critical): 2-hour response / 8-hour resolution target.\n• Severity 2 (High): 4-hour response / 1 business day resolution target.',
  },
  {
    key: 'terms_conditions',
    title: 'Terms & Conditions',
    data_source: 'T&C Master',
    master_type: 'terms_conditions',
    category: 'governance',
    defaultMandatory: true,
    formats: ['commercial_quotation', 'technical_proposal', 'combined'],
    defaultContent:
      '1. Validity: This proposal/quotation remains valid for 30 days from the date of issue.\n2. Change Control: Any scope additions beyond agreed deliverables will be estimated via a formal Change Request.\n3. Confidentiality: Both parties shall maintain strict confidentiality of shared business and technical data.\n4. Governing Law: Subject to applicable jurisdiction of the supplier registered office.',
  },
  {
    key: 'acceptance',
    title: 'Acceptance & Sign-off',
    data_source: 'Template',
    master_type: null,
    category: 'governance',
    defaultMandatory: true,
    formats: ['commercial_quotation', 'technical_proposal', 'combined'],
    defaultContent:
      'By signing below, the Customer confirms acceptance of the scope, deliverables, commercial pricing, and terms outlined in this document.',
  },
];

export const DEFAULT_ERP_SCOPE_ITEMS: Omit<ScopeOfWorkItem, 'id'>[] = [
  {
    phase: '1. Discovery',
    activity: 'Requirement workshops and process study',
    description: 'Conduct stakeholder interviews across finance, sales, inventory, and operations to map As-Is vs To-Be workflows.',
    sub_description: 'Document chart of accounts, approval hierarchy, tax rules, and reporting KPIs.',
    responsible_party: 'Joint (Vendor BA + Customer SPOC)',
    duration: '1–2 Weeks',
    deliverable: 'Requirement document',
    dependencies: 'Kick-off sign-off & stakeholder availability',
    remarks: 'Sign-off freezes baseline scope',
    sort_order: 0,
  },
  {
    phase: '2. Configuration',
    activity: 'ERP modules and workflows setup',
    description: 'Configure core modules, role permissions, GST matrices, numbering series, and multi-level approval rules.',
    sub_description: 'Set up document templates, price lists, and dashboard views.',
    responsible_party: 'Vendor Implementation Team',
    duration: '2–3 Weeks',
    deliverable: 'Configured ERP',
    dependencies: 'Approved Requirement Document',
    remarks: 'Weekly sprint walkthroughs included',
    sort_order: 1,
  },
  {
    phase: '3. Migration',
    activity: 'Data preparation and migration',
    description: 'Cleanse, validate, and import customer, vendor, product, and opening balance masters into sandbox and production.',
    sub_description: 'Reconcile trial balances and open receivables/payables.',
    responsible_party: 'Customer Data Lead + Vendor Engineer',
    duration: '1–2 Weeks',
    deliverable: 'Migrated data',
    dependencies: 'Customer template submission',
    remarks: 'Two trial loads before final cutover',
    sort_order: 2,
  },
  {
    phase: '4. Testing',
    activity: 'Functional and UAT testing',
    description: 'Execute end-to-end test scenarios covering lead-to-cash, procurement, GST invoicing, and approval exceptions.',
    sub_description: 'Track, resolve, and re-verify UAT defects with business key users.',
    responsible_party: 'Customer Key Users + Vendor QA',
    duration: '1–2 Weeks',
    deliverable: 'UAT sign-off',
    dependencies: 'Configured ERP & trial data migration',
    remarks: 'Formal UAT sign-off required prior to Go-Live',
    sort_order: 3,
  },
  {
    phase: '5. Training',
    activity: 'User training and documentation',
    description: 'Deliver role-based hands-on training sessions for administrators, managers, and operational end-users.',
    sub_description: 'Provide quick-reference SOP guides and recorded walkthroughs.',
    responsible_party: 'Vendor Functional Trainer',
    duration: '1 Week',
    deliverable: 'Training completion',
    dependencies: 'UAT sign-off',
    remarks: 'Train-the-trainer + department cohorts',
    sort_order: 4,
  },
  {
    phase: '6. Go-Live',
    activity: 'Production deployment',
    description: 'Execute production cutover checklist, final opening balances upload, and 30-day post-launch hypercare support.',
    sub_description: 'Monitor daily transactions and close initial month-end reconciliation.',
    responsible_party: 'Vendor Delivery Lead + Customer Ops',
    duration: '1 Week + 30d Hypercare',
    deliverable: 'Go-live sign-off',
    dependencies: 'Training completion & cutover freeze',
    remarks: 'Transition to ongoing Support & SLA desk',
    sort_order: 5,
  },
];

export const DEFAULT_AMC_SCOPE_ITEMS: Omit<ScopeOfWorkItem, 'id'>[] = [
  {
    phase: '1. Onboarding & Audit',
    activity: 'Baseline health check and SLA setup',
    description: 'Audit existing deployment configuration, ticket backlog, backup policies, and escalation contacts.',
    sub_description: 'Publish support portal access and severity response matrix.',
    responsible_party: 'Vendor Support Lead',
    duration: '1 Week',
    deliverable: 'Health Check & Support Runbook',
    dependencies: 'Active AMC contract start',
    remarks: 'Establishes baseline metrics',
    sort_order: 0,
  },
  {
    phase: '2. Preventive Maintenance',
    activity: 'Scheduled patching, backups & performance reviews',
    description: 'Monthly system health audits, security patch updates, database optimization, and audit log reviews.',
    sub_description: 'Quarterly business & utilization review with customer IT lead.',
    responsible_party: 'Vendor Managed Services Team',
    duration: 'Ongoing (Monthly/Quarterly)',
    deliverable: 'Monthly SLA & Health Report',
    dependencies: 'Scheduled maintenance window',
    remarks: 'Zero unplanned downtime target',
    sort_order: 1,
  },
  {
    phase: '3. Incident & Enhancement Support',
    activity: 'L1/L2/L3 ticket resolution & minor configuration changes',
    description: 'Continuous helpdesk support for operational queries, bug fixes, report adjustments, and user onboarding.',
    sub_description: 'Priority SLA tracking by Severity 1–3.',
    responsible_party: 'Vendor Support Desk',
    duration: '12 Months',
    deliverable: 'Resolved Ticket Logs & Quarterly Review',
    dependencies: 'Customer tickets logged via portal/email',
    remarks: 'Major new modules handled via CR',
    sort_order: 2,
  },
];

export const DEFAULT_CONSULTING_SCOPE_ITEMS: Omit<ScopeOfWorkItem, 'id'>[] = [
  {
    phase: '1. Diagnostic Assessment',
    activity: 'Stakeholder interviews & current-state assessment',
    description: 'Evaluate existing processes, bottlenecks, system landscape, and compliance gaps.',
    sub_description: 'Benchmark key turnaround times and cost drivers.',
    responsible_party: 'Lead Consultant',
    duration: '2 Weeks',
    deliverable: 'Current-State Diagnostic Report',
    dependencies: 'Access to department heads',
    remarks: 'Includes executive readout',
    sort_order: 0,
  },
  {
    phase: '2. Target Operating Design',
    activity: 'Future-state architecture & roadmap definition',
    description: 'Design optimized processes, governance SOPs, KPI framework, and phased implementation roadmap.',
    sub_description: 'Prioritize quick wins vs strategic transformation initiatives.',
    responsible_party: 'Vendor Advisory Team + Customer Sponsor',
    duration: '2 Weeks',
    deliverable: 'Target Blueprint & Execution Roadmap',
    dependencies: 'Diagnostic Report approval',
    remarks: 'Actionable 90/180-day plan',
    sort_order: 1,
  },
  {
    phase: '3. Advisory Handover',
    activity: 'Leadership alignment & governance enablement',
    description: 'Present final recommendations, ROI model, and implementation governance charter to leadership.',
    sub_description: 'Conduct handover workshop with internal PMO.',
    responsible_party: 'Principal Advisor',
    duration: '1 Week',
    deliverable: 'Executive Presentation & Handover Pack',
    dependencies: 'Draft roadmap feedback',
    remarks: 'Completion of advisory engagement',
    sort_order: 2,
  },
];

const ENABLED_SECTIONS_BY_FORMAT: Record<DocumentType, string[]> = {
  commercial_quotation: [
    'introduction',
    'customer_requirements',
    'commercial_proposal',
    'payment_terms',
    'taxes',
    'terms_conditions',
    'acceptance',
  ],
  technical_proposal: [
    'cover_page',
    'introduction',
    'customer_requirements',
    'scope_of_work',
    'solution_overview',
    'functional_coverage',
    'implementation_methodology',
    'project_timeline',
    'deliverables',
    'exclusions',
    'assumptions',
    'customer_responsibilities',
    'support_warranty',
    'terms_conditions',
    'acceptance',
  ],
  combined: [
    'cover_page',
    'introduction',
    'customer_requirements',
    'scope_of_work',
    'solution_overview',
    'functional_coverage',
    'implementation_methodology',
    'project_timeline',
    'deliverables',
    'commercial_proposal',
    'payment_terms',
    'taxes',
    'exclusions',
    'assumptions',
    'customer_responsibilities',
    'support_warranty',
    'terms_conditions',
    'acceptance',
  ],
};

// Matches the 10 core mandatory sections for ERP quotation structure + enables technical/commercial context
const ERP_ENABLED_SECTIONS: string[] = [
  'introduction',
  'customer_requirements',
  'scope_of_work',
  'solution_overview',
  'functional_coverage',
  'deliverables',
  'commercial_proposal',
  'payment_terms',
  'terms_conditions',
  'acceptance',
];

export function buildDefaultSections(opts: {
  documentType?: DocumentType;
  proposalCategory?: ProposalCategory;
  supplierName?: string;
  customerRequirementsText?: string;
  termsText?: string;
  advancePct?: number;
}): ProposalSection[] {
  const docType: DocumentType = opts.documentType ?? 'commercial_quotation';
  const category: ProposalCategory = opts.proposalCategory ?? 'standard';

  let enabledKeys = ENABLED_SECTIONS_BY_FORMAT[docType] ?? ENABLED_SECTIONS_BY_FORMAT.commercial_quotation;
  if (category === 'erp_implementation' && docType === 'combined') {
    enabledKeys = [
      'cover_page',
      ...ERP_ENABLED_SECTIONS,
      'implementation_methodology',
      'project_timeline',
      'taxes',
      'exclusions',
      'assumptions',
      'customer_responsibilities',
      'support_warranty',
    ];
  } else if (category === 'erp_implementation' && docType === 'commercial_quotation') {
    enabledKeys = ERP_ENABLED_SECTIONS;
  }

  return SECTION_CATALOG.map((item, idx) => {
    let content = item.defaultContent;
    if (item.key === 'introduction' && opts.supplierName) {
      content = `${opts.supplierName} is pleased to submit this ${
        docType === 'technical_proposal'
          ? 'Technical Proposal'
          : docType === 'combined'
            ? 'Combined Technical & Commercial Proposal'
            : 'Commercial Quotation'
      }. ${item.defaultContent}`;
    }
    if (item.key === 'customer_requirements' && opts.customerRequirementsText?.trim()) {
      content = opts.customerRequirementsText.trim();
    }
    if (item.key === 'terms_conditions' && opts.termsText?.trim()) {
      content = opts.termsText.trim();
    }
    if (item.key === 'payment_terms' && opts.advancePct !== undefined && Number(opts.advancePct) === 100) {
      content =
        '• 100% Advance upon order confirmation / work order issuance.\n• Payments via NEFT / RTGS / UPI / Cheque favouring the supplier account.';
    }

    return {
      key: item.key,
      title: item.title,
      enabled: enabledKeys.includes(item.key),
      mandatory: item.defaultMandatory,
      order: idx,
      data_source: item.data_source,
      master_type: item.master_type,
      master_id: null,
      content,
    };
  });
}

export function buildDefaultScopeItems(category?: ProposalCategory | string): ScopeOfWorkItem[] {
  const source =
    category === 'amc_renewal'
      ? DEFAULT_AMC_SCOPE_ITEMS
      : category === 'consulting'
        ? DEFAULT_CONSULTING_SCOPE_ITEMS
        : DEFAULT_ERP_SCOPE_ITEMS;

  return source.map((item, idx) => ({
    ...item,
    id: `sow-${Date.now()}-${idx}`,
    sort_order: idx,
  }));
}

export const MASTER_TYPE_META: Array<{
  type: MasterType;
  label: string;
  description: string;
  sectionKey: string;
}> = [
  {
    type: 'scope_of_work',
    label: 'Scope of Work Master',
    description: 'Reusable phased work breakdown structures, activities, ownership, timelines & deliverables.',
    sectionKey: 'scope_of_work',
  },
  {
    type: 'deliverables',
    label: 'Deliverables Master',
    description: 'Standardized project outputs, documentation packs, and sign-off artifacts.',
    sectionKey: 'deliverables',
  },
  {
    type: 'implementation_methodology',
    label: 'Implementation Methodology Master',
    description: 'Delivery governance, sprint cadence, quality gates, and cutover methodology.',
    sectionKey: 'implementation_methodology',
  },
  {
    type: 'assumptions',
    label: 'Assumptions Master',
    description: 'Pre-agreed baseline conditions considered while estimating effort and timelines.',
    sectionKey: 'assumptions',
  },
  {
    type: 'exclusions',
    label: 'Exclusions Master',
    description: 'Explicitly out-of-scope items to prevent scope creep and protect delivery margins.',
    sectionKey: 'exclusions',
  },
  {
    type: 'payment_terms',
    label: 'Payment Terms Master',
    description: 'Milestone-based billing schedules, advance requirements, and credit terms.',
    sectionKey: 'payment_terms',
  },
  {
    type: 'support_sla',
    label: 'Support & SLA Master',
    description: 'Warranty windows, response/resolution SLAs, and post-go-live AMC coverage.',
    sectionKey: 'support_warranty',
  },
  {
    type: 'terms_conditions',
    label: 'Terms & Conditions Master',
    description: 'Legal, validity, confidentiality, change-control, and commercial clauses.',
    sectionKey: 'terms_conditions',
  },
  {
    type: 'customer_responsibilities',
    label: 'Customer Responsibilities Master',
    description: 'Client stakeholder commitments, data readiness, infrastructure, and UAT approvals.',
    sectionKey: 'customer_responsibilities',
  },
];

const SEED_MASTERS: Array<{
  master_type: MasterType;
  title: string;
  category: string;
  summary: string;
  content: string;
  scope_items?: Omit<ScopeOfWorkItem, 'id'>[];
  is_default?: boolean;
}> = [
  {
    master_type: 'scope_of_work',
    title: 'ERP Implementation — 6-Phase Standard',
    category: 'erp_implementation',
    summary: 'Discovery, Configuration, Data Migration, UAT Testing, User Training & Go-Live.',
    content:
      'Complete 6-phase enterprise ERP rollout covering process discovery, module configuration, master & balance migration, UAT sign-off, team training, and production cutover.',
    scope_items: DEFAULT_ERP_SCOPE_ITEMS,
    is_default: true,
  },
  {
    master_type: 'scope_of_work',
    title: 'Annual Maintenance & Managed Support (AMC)',
    category: 'amc_renewal',
    summary: 'Health check, preventive maintenance & SLA-backed L1/L2/L3 incident support.',
    content:
      '12-month managed support scope covering onboarding audit, monthly preventive checks, security patching, and SLA-governed incident resolution.',
    scope_items: DEFAULT_AMC_SCOPE_ITEMS,
  },
  {
    master_type: 'scope_of_work',
    title: 'Business Process & Digital Advisory',
    category: 'consulting',
    summary: 'Diagnostic assessment, target operating design & leadership handover roadmap.',
    content:
      'Focused advisory engagement covering stakeholder diagnostics, future-state blueprint, KPI design, and executive roadmap alignment.',
    scope_items: DEFAULT_CONSULTING_SCOPE_ITEMS,
  },
  {
    master_type: 'deliverables',
    title: 'ERP Go-Live Deliverable Pack',
    category: 'erp_implementation',
    summary: 'Blueprint, Configured Instance, Migrated Data, UAT Pack & Go-Live Certificate.',
    content:
      '• Business Requirement & Solution Blueprint (BRS/FRS)\n• Configured Production & UAT Sandbox Environments\n• Validated Master Data & Opening Balance Import Logs\n• Functional Test Cases & Signed UAT Acceptance Certificate\n• Role-Based User SOP Manuals & Training Attendance Log\n• Production Go-Live & Hypercare Transition Sign-off',
    is_default: true,
  },
  {
    master_type: 'deliverables',
    title: 'AMC & Managed Services Deliverables',
    category: 'amc_renewal',
    summary: 'Monthly SLA scorecards, quarterly reviews & RCA reports.',
    content:
      '• Onboarding System Health Audit Report\n• Monthly SLA Performance & Ticket Ageing Scorecard\n• Root Cause Analysis (RCA) for Severity 1 Incidents\n• Quarterly Optimization & Release Readiness Brief',
  },
  {
    master_type: 'implementation_methodology',
    title: 'Agile Phase-Gate Delivery Methodology',
    category: 'erp_implementation',
    summary: 'Structured 6-stage phase-gate approach with weekly sprint demos.',
    content:
      '1. Kick-off & Governance: Joint steering cadence, risk register, and milestone tracker.\n2. Iterative Blueprinting: Rapid conference-room pilots using live templates.\n3. Sprint Configuration: Weekly show-and-tell walkthroughs with departmental leads.\n4. Controlled Migration: Two dry-run migration cycles before final production cutover.\n5. Gate-Controlled UAT & Cutover: Formal sign-offs before training and production launch.',
    is_default: true,
  },
  {
    master_type: 'assumptions',
    title: 'Standard Implementation Assumptions',
    category: 'erp_implementation',
    summary: 'SPOC availability, clean master templates, and timely UAT turnaround.',
    content:
      '• Customer will assign a dedicated Project Manager / SPOC with decision authority.\n• Historical master records (Customers, Vendors, Items, Trial Balance) will be supplied in provided Excel/CSV formats.\n• UAT feedback and milestone sign-offs will be provided within 3 business days.\n• Standard out-of-the-box workflows will be prioritized; bespoke changes require a signed Change Request.',
    is_default: true,
  },
  {
    master_type: 'exclusions',
    title: 'Standard Commercial & Technical Exclusions',
    category: 'general',
    summary: 'Out-of-scope hardware, third-party licenses, and unapproved custom APIs.',
    content:
      '• Client workstations, barcode printers, networking hardware, and third-party SSL/cloud infrastructure not listed in Commercial Proposal.\n• Custom integrations with external ERPs/biometric/legacy tools unless explicitly itemized.\n• Data entry or manual cleansing of unformatted physical paper archives.\n• On-site travel, lodging, and out-of-pocket expenses outside base city (billed at actuals with prior approval).',
    is_default: true,
  },
  {
    master_type: 'payment_terms',
    title: 'ERP Milestone Payment Schedule (40 / 30 / 30)',
    category: 'erp_implementation',
    summary: '40% Advance · 30% UAT Delivery · 30% Go-Live.',
    content:
      '• 40% Advance payable upon Purchase Order / Agreement signing.\n• 30% Payable upon core configuration completion & UAT handover.\n• 30% Payable upon Production Go-Live sign-off (or 45 days post UAT handover, whichever is earlier).\n• Credit period: Net 15 days from invoice date.',
    is_default: true,
  },
  {
    master_type: 'payment_terms',
    title: '100% Advance / Annual Subscription',
    category: 'amc_renewal',
    summary: '100% upfront annual billing prior to license/AMC activation.',
    content:
      '• 100% Annual fee payable in advance prior to subscription or AMC period activation.\n• Renewal invoices issued 30 days prior to contract expiry.',
  },
  {
    master_type: 'support_sla',
    title: 'Enterprise SLA & 30-Day Hypercare',
    category: 'erp_implementation',
    summary: '30-day warranty + Sev-1 (2h), Sev-2 (4h), Sev-3 (1 day) response SLAs.',
    content:
      '• Post Go-Live Warranty: 30 calendar days of dedicated hypercare for configuration & migration defects.\n• Severity 1 (System Down / Billing Blocked): Response within 2 hours, Resolution target 8 hours.\n• Severity 2 (Major Module Degraded): Response within 4 hours, Resolution target 1 business day.\n• Severity 3 (Minor / How-to Query): Response within 1 business day.\n• Support Window: Monday–Saturday, 9:30 AM – 6:30 PM IST (24x7 P1 escalation on AMC).',
    is_default: true,
  },
  {
    master_type: 'terms_conditions',
    title: 'Standard Master Commercial Terms & Conditions',
    category: 'general',
    summary: '30-day validity, IP & confidentiality, Change Control & Force Majeure.',
    content:
      '1. Proposal Validity: Valid for 30 calendar days from the quotation date.\n2. Scope & Change Control: Any requirement beyond the signed Scope of Work shall be scoped, estimated, and billed via a formal Change Request.\n3. Confidentiality: Both parties undertake to treat technical designs, pricing, and business records as strictly confidential.\n4. Limitation of Liability: Aggregate liability under this engagement shall not exceed total fees paid under the corresponding order.\n5. Taxes & Statutory Levies: GST and statutory levies apply at rates prevailing on the date of invoicing.\n6. Governing Law & Jurisdiction: Governed by the laws of India with jurisdiction at the Supplier registered office.',
    is_default: true,
  },
  {
    master_type: 'customer_responsibilities',
    title: 'Standard Client Project Responsibilities',
    category: 'erp_implementation',
    summary: 'Stakeholder time, master data readiness, test participation & IT infra.',
    content:
      '• Nominate a single executive sponsor and functional champions across Sales, Finance, and Operations.\n• Supply verified master lists, tax registrations, letterheads, and opening balances prior to Phase 3.\n• Allocate functional users for UAT script execution and end-user training attendance.\n• Provide timely review and written sign-off on Blueprint, UAT, and Go-Live milestones.',
    is_default: true,
  },
];

export async function ensureTenantContentMasters(tenantId: string, client: PoolClient) {
  const countRes = await client.query<{ cnt: number }>(
    'SELECT COUNT(*)::int AS cnt FROM quotation_content_masters WHERE tenant_id = $1',
    [tenantId],
  );
  if ((countRes.rows[0]?.cnt ?? 0) > 0) return;

  for (const m of SEED_MASTERS) {
    const scopeItems = (m.scope_items ?? []).map((item, idx) => ({
      ...item,
      id: `seed-${m.category}-${idx}`,
      sort_order: idx,
    }));
    await client.query(
      `INSERT INTO quotation_content_masters
         (tenant_id, master_type, title, category, summary, content, scope_items, is_default, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,true)`,
      [
        tenantId,
        m.master_type,
        m.title,
        m.category,
        m.summary,
        m.content,
        JSON.stringify(scopeItems),
        Boolean(m.is_default),
      ],
    );
  }
}
