import type { Me } from './auth';

export function isEdgetechTenant(me: Me | null | undefined): boolean {
  if (!me?.tenant) return false;
  return (
    me.tenant.code === 'EDG' ||
    me.tenant.settings?.process_profile === 'edgetech_air_systems'
  );
}

export const EDGETECH_PIPELINE_STAGES = [
  { key: 'new_enquiry', label: 'New Enquiry', prob: 10 },
  { key: 'qualified', label: 'Qualified', prob: 20 },
  { key: 'technical_evaluation', label: 'Technical Evaluation', prob: 35 },
  { key: 'costing', label: 'Costing', prob: 45 },
  { key: 'quotation_submitted', label: 'Quotation Submitted', prob: 60 },
  { key: 'negotiation', label: 'Negotiation', prob: 75 },
  { key: 'final_approval', label: 'Final Approval', prob: 90 },
  { key: 'order_won', label: 'Order Won', prob: 100 },
];

export const EDGETECH_PROCESS_FLOW = [
  'Enquiry',
  'BOQ Upload',
  'AI Analysis',
  'Duplicate Verification',
  'Project Ownership',
  'Technical Evaluation',
  'Costing',
  'Quotation',
  'Sales Order',
  'ERP',
  'After-sales',
];

export const CUSTOMER_CATEGORIES = [
  { value: 'direct_customer', label: 'Direct Customer' },
  { value: 'end_customer', label: 'End Customer' },
  { value: 'dealer', label: 'Dealer' },
  { value: 'distributor', label: 'Distributor' },
  { value: 'consultant', label: 'Consultant' },
  { value: 'contractor', label: 'Contractor' },
  { value: 'epc_company', label: 'EPC Company' },
  { value: 'channel_partner', label: 'Channel Partner' },
  { value: 'oem', label: 'OEM' },
  { value: 'government', label: 'Government Organization' },
];

export const DISCLOSURE_OPTIONS = [
  { value: 'disclosed', label: 'Disclosed' },
  { value: 'not_disclosed', label: 'Not Disclosed' },
  { value: 'confidential', label: 'Confidential' },
  { value: 'awaiting_confirmation', label: 'Awaiting Confirmation' },
  { value: 'not_known', label: 'Not Known' },
];

export const LEAD_SOURCES = [
  { value: 'website', label: 'Website' },
  { value: 'email', label: 'Email' },
  { value: 'indiamart', label: 'IndiaMART' },
  { value: 'direct_calling', label: 'Direct Calling' },
  { value: 'sales_visit', label: 'Sales Visit' },
  { value: 'consultant', label: 'Consultant' },
  { value: 'dealer', label: 'Dealer' },
  { value: 'exhibition', label: 'Exhibition' },
  { value: 'tender', label: 'Tender' },
  { value: 'referral', label: 'Referral' },
  { value: 'existing_customer', label: 'Existing Customer' },
  { value: 'channel_partner', label: 'Channel Partner' },
];

export function statusBadgeTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  const s = (status || '').toLowerCase();
  if (['approved', 'verified_new', 'verified_duplicate', 'synced', 'won', 'order_won', 'submitted', 'active', 'compliant', 'signed_off', 'confirmed_duplicate', 'separate_approved'].includes(s)) return 'success';
  if (['pending', 'pending_verification', 'pending_approval', 'potential_duplicate', 'in_review', 'renewal_due', 'review required', 'costing', 'technical_evaluation', 'draft', 'info_requested'].includes(s)) return 'warning';
  if (['failed', 'processing_failed', 'rejected', 'lost', 'cancelled', 'escalated'].includes(s)) return 'danger';
  if (['qualified', 'linked', 'approved_new', 'in_production', 'assigned', 'negotiation', 'site_readiness'].includes(s)) return 'info';
  return 'neutral';
}

export function toneBadgeClass(tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral'): string {
  return tone === 'neutral' ? 'badge' : `badge badge-${tone}`;
}

