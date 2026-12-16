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

export interface QuotationContentMaster {
  id: string;
  master_type: MasterType;
  title: string;
  category: string;
  summary: string | null;
  content: string;
  scope_items: ScopeOfWorkItem[];
  is_default: boolean;
  is_active: boolean;
  updated_at?: string;
}

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  commercial_quotation: 'Commercial Quotation',
  technical_proposal: 'Technical Proposal',
  combined: 'Combined Proposal & Quotation',
};

export const PROPOSAL_CATEGORY_OPTIONS: Array<{ key: ProposalCategory; label: string; hint: string }> = [
  { key: 'standard', label: 'Standard Commercial', hint: 'Pricing, payment terms, GST & standard terms' },
  { key: 'erp_implementation', label: 'ERP Implementation', hint: '6-phase SOW, functional coverage, timeline & commercial schedule' },
  { key: 'amc_renewal', label: 'AMC & Managed Support', hint: 'SLA matrix, preventive maintenance & annual billing' },
  { key: 'consulting', label: 'Advisory & Consulting', hint: 'Diagnostic scope, methodology, deliverables & commercial fee' },
  { key: 'service_agreement', label: 'Service Agreement', hint: 'Scope, SLA, responsibilities, exclusions & T&C' },
];

export const MASTER_TYPE_CATALOG: Array<{
  type: MasterType;
  label: string;
  shortLabel: string;
  description: string;
  sectionKey: string;
}> = [
  {
    type: 'scope_of_work',
    label: 'Scope of Work Master',
    shortLabel: 'Scope of Work',
    description: 'Phased work breakdown structures with activities, ownership, timelines & deliverables.',
    sectionKey: 'scope_of_work',
  },
  {
    type: 'deliverables',
    label: 'Deliverables Master',
    shortLabel: 'Deliverables',
    description: 'Expected project outputs, documentation packs, and sign-off artifacts.',
    sectionKey: 'deliverables',
  },
  {
    type: 'implementation_methodology',
    label: 'Implementation Methodology Master',
    shortLabel: 'Methodology',
    description: 'Delivery governance, sprint cadence, quality gates, and cutover methodology.',
    sectionKey: 'implementation_methodology',
  },
  {
    type: 'assumptions',
    label: 'Assumptions Master',
    shortLabel: 'Assumptions',
    description: 'Baseline conditions considered while preparing estimates and timelines.',
    sectionKey: 'assumptions',
  },
  {
    type: 'exclusions',
    label: 'Exclusions Master',
    shortLabel: 'Exclusions',
    description: 'Items explicitly outside the quotation/proposal scope.',
    sectionKey: 'exclusions',
  },
  {
    type: 'payment_terms',
    label: 'Payment Terms Master',
    shortLabel: 'Payment Terms',
    description: 'Milestone payment schedules, advances, and credit period clauses.',
    sectionKey: 'payment_terms',
  },
  {
    type: 'support_sla',
    label: 'Support & SLA Master',
    shortLabel: 'Support & SLA',
    description: 'Post go-live warranty periods, response/resolution targets, and AMC SLAs.',
    sectionKey: 'support_warranty',
  },
  {
    type: 'terms_conditions',
    label: 'Terms & Conditions Master',
    shortLabel: 'Terms & Conditions',
    description: 'Legal, validity, confidentiality, change control, and jurisdiction clauses.',
    sectionKey: 'terms_conditions',
  },
  {
    type: 'customer_responsibilities',
    label: 'Customer Responsibilities Master',
    shortLabel: 'Responsibilities',
    description: 'Customer resources, data templates, infrastructure, and timely approvals.',
    sectionKey: 'customer_responsibilities',
  },
];

export const CLIENT_SECTION_CATALOG: Array<{
  key: string;
  title: string;
  data_source: string;
  master_type: MasterType | null;
  defaultMandatory: boolean;
  formats: DocumentType[];
  defaultContent: string;
}> = [
  {
    key: 'cover_page',
    title: 'Cover Page',
    data_source: 'Company & Customer Master',
    master_type: null,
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
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• Third-party hardware, network infrastructure, and cloud hosting fees unless explicitly listed.\n• Customizations or third-party API integrations outside the agreed Scope of Work.',
  },
  {
    key: 'assumptions',
    title: 'Assumptions',
    data_source: 'Assumptions Master',
    master_type: 'assumptions',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• Customer will nominate a single point of contact (SPOC) and functional leads per department.\n• Legacy master data will be provided in standard CSV/Excel templates on schedule.',
  },
  {
    key: 'customer_responsibilities',
    title: 'Customer Responsibilities',
    data_source: 'Responsibility Master',
    master_type: 'customer_responsibilities',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• Provide timely access to business stakeholders, sample documents, and legacy exports.\n• Designate super-users for UAT execution and internal change management.',
  },
  {
    key: 'support_warranty',
    title: 'Support & Warranty',
    data_source: 'Service Master',
    master_type: 'support_sla',
    defaultMandatory: false,
    formats: ['technical_proposal', 'combined', 'commercial_quotation'],
    defaultContent:
      '• 30-day post Go-Live Hypercare warranty covering configuration defect resolution.\n• Severity 1 (Critical): 2-hour response / 8-hour resolution target.',
  },
  {
    key: 'terms_conditions',
    title: 'Terms & Conditions',
    data_source: 'T&C Master',
    master_type: 'terms_conditions',
    defaultMandatory: true,
    formats: ['commercial_quotation', 'technical_proposal', 'combined'],
    defaultContent:
      '1. Validity: Valid for 30 calendar days from date of issue.\n2. Change Control: Additional scope items require formal Change Request sign-off.',
  },
  {
    key: 'acceptance',
    title: 'Acceptance & Sign-off',
    data_source: 'Template',
    master_type: null,
    defaultMandatory: true,
    formats: ['commercial_quotation', 'technical_proposal', 'combined'],
    defaultContent:
      'By signing below, the Customer confirms acceptance of the scope, deliverables, commercial pricing, and terms outlined in this document.',
  },
];

const COMMERCIAL_ONLY_KEYS = new Set(['commercial_proposal', 'payment_terms', 'taxes']);
const TECHNICAL_ONLY_KEYS = new Set([
  'scope_of_work',
  'solution_overview',
  'functional_coverage',
  'implementation_methodology',
  'project_timeline',
  'deliverables',
]);

export function normalizeSections(rawSections: any, documentType: DocumentType = 'commercial_quotation'): ProposalSection[] {
  const existingMap = new Map<string, any>();
  if (Array.isArray(rawSections)) {
    rawSections.forEach((s) => {
      if (s && typeof s === 'object' && s.key) existingMap.set(s.key, s);
    });
  }

  const hasSaved = existingMap.size > 0;
  const merged: ProposalSection[] = [];

  if (hasSaved) {
    const orderedExisting = [...rawSections]
      .filter((s) => s && typeof s === 'object' && s.key)
      .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

    orderedExisting.forEach((s, idx) => {
      const cat = CLIENT_SECTION_CATALOG.find((c) => c.key === s.key);
      merged.push({
        key: s.key,
        title: s.title || cat?.title || s.key,
        enabled: Boolean(s.enabled),
        mandatory: s.mandatory !== undefined ? Boolean(s.mandatory) : Boolean(cat?.defaultMandatory),
        order: idx,
        data_source: s.data_source || cat?.data_source || 'Manual',
        master_type: s.master_type !== undefined ? s.master_type : (cat?.master_type ?? null),
        master_id: s.master_id ?? null,
        content: typeof s.content === 'string' ? s.content : (cat?.defaultContent ?? ''),
        metadata: s.metadata && typeof s.metadata === 'object' ? s.metadata : undefined,
      });
    });

    CLIENT_SECTION_CATALOG.forEach((cat) => {
      if (!existingMap.has(cat.key)) {
        merged.push({
          key: cat.key,
          title: cat.title,
          enabled: false,
          mandatory: cat.defaultMandatory,
          order: merged.length,
          data_source: cat.data_source,
          master_type: cat.master_type,
          master_id: null,
          content: cat.defaultContent,
        });
      }
    });
    return merged.map((s, idx) => ({ ...s, order: idx }));
  }

  const defaultEnabled =
    documentType === 'technical_proposal'
      ? new Set([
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
        ])
      : documentType === 'combined'
        ? new Set(CLIENT_SECTION_CATALOG.map((c) => c.key))
        : new Set([
            'introduction',
            'customer_requirements',
            'commercial_proposal',
            'payment_terms',
            'taxes',
            'terms_conditions',
            'acceptance',
          ]);

  return CLIENT_SECTION_CATALOG.map((cat, idx) => ({
    key: cat.key,
    title: cat.title,
    enabled: defaultEnabled.has(cat.key),
    mandatory: cat.defaultMandatory,
    order: idx,
    data_source: cat.data_source,
    master_type: cat.master_type,
    master_id: null,
    content: cat.defaultContent,
  }));
}

export function applySectionPreset(
  preset: 'erp' | 'commercial' | 'technical' | 'combined' | 'amc',
  currentSections: ProposalSection[],
): ProposalSection[] {
  const presetSets: Record<string, Set<string>> = {
    // Exact 10 core sections from ERP quotation configurator spec
    erp: new Set([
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
    ]),
    commercial: new Set([
      'introduction',
      'customer_requirements',
      'commercial_proposal',
      'payment_terms',
      'taxes',
      'terms_conditions',
      'acceptance',
    ]),
    technical: new Set([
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
    ]),
    combined: new Set(CLIENT_SECTION_CATALOG.map((c) => c.key)),
    amc: new Set([
      'cover_page',
      'introduction',
      'scope_of_work',
      'deliverables',
      'commercial_proposal',
      'payment_terms',
      'taxes',
      'exclusions',
      'support_warranty',
      'terms_conditions',
      'acceptance',
    ]),
  };

  const target = presetSets[preset] ?? presetSets.combined;
  return currentSections.map((s) => ({
    ...s,
    enabled: target.has(s.key),
  }));
}

export function filterSectionsForFormat(sections: ProposalSection[], format: DocumentType): ProposalSection[] {
  const active = [...sections]
    .filter((s) => s.enabled)
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

  if (format === 'technical_proposal') {
    return active.filter((s) => !COMMERCIAL_ONLY_KEYS.has(s.key));
  }
  if (format === 'commercial_quotation') {
    return active.filter((s) => !TECHNICAL_ONLY_KEYS.has(s.key));
  }
  return active;
}
