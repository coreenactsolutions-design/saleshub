import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight, ArrowRightLeft, Ban, Calendar, CheckSquare, Columns3, ExternalLink,
  FileSpreadsheet, Handshake, History, LayoutList, MoreHorizontal, Plus, Sparkles, UserCheck, Users, X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { DataTable } from '@/components/crud/DataTable';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';

const LeadBulkUploadModal = lazy(() =>
  import('@/components/crm/LeadBulkUploadModal').then((m) => ({ default: m.LeadBulkUploadModal })),
);
import { EntityIntelligencePanel } from '@/components/ai/EntityIntelligencePanel';
import { Avatar, Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, fmtDateTime, inr, inrShort, titleCase } from '@/lib/format';
import {
  ERP_PIPELINE_STAGES,
  ERP_PRODUCT_OPTIONS,
  OPPORTUNITY_TYPE_OPTIONS,
  opportunityStageLabel,
} from '@/lib/erpPipeline';

const LEAD_STAGES = [
  { key: 'new', label: 'New', tag: 'kanban-tag kanban-tag-lime' },
  { key: 'assigned', label: 'Assigned', tag: 'kanban-tag kanban-tag-sky' },
  { key: 'contacted', label: 'Contacted', tag: 'kanban-tag kanban-tag-amber' },
  { key: 'qualified', label: 'Qualified', tag: 'kanban-tag kanban-tag-dark' },
  { key: 'converted', label: 'Converted', tag: 'kanban-tag kanban-tag-lime' },
] as const;

const PIPELINE_STAGES = ERP_PIPELINE_STAGES.filter((s) => s.key !== 'lost');

function invalidateLeadConversionQueries(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['leads'] });
  qc.invalidateQueries({ queryKey: ['opportunities'] });
  qc.invalidateQueries({ queryKey: ['accounts'] });
  qc.invalidateQueries({ queryKey: ['contacts'] });
  qc.invalidateQueries({ queryKey: ['dashboard'] });
  qc.invalidateQueries({ queryKey: ['ai'] });
}

interface ConvertTarget {
  lead?: any;
  leadIds?: string[];
  initialStage?: string;
}

function ConvertLeadModal({
  target,
  onClose,
  onConverted,
}: {
  target: ConvertTarget | null;
  onClose: () => void;
  onConverted?: (leadIds: string[]) => void;
}) {
  const { push } = useToast();
  const qc = useQueryClient();
  const isBulk = Boolean(target?.leadIds && target.leadIds.length > 1);
  const singleLead = target?.lead ?? null;
  const bulkIds = target?.leadIds ?? (singleLead ? [singleLead.id] : []);

  const [stage, setStage] = useState<string>('new_opportunity');
  const [opportunityName, setOpportunityName] = useState('');
  const [erpProduct, setErpProduct] = useState('');
  const [opportunityType, setOpportunityType] = useState('new_implementation');
  const [amount, setAmount] = useState('');
  const [licenseValue, setLicenseValue] = useState('');
  const [implementationValue, setImplementationValue] = useState('');
  const [expectedCloseOn, setExpectedCloseOn] = useState('');
  const [nextFollowUp, setNextFollowUp] = useState('');
  const [productInterestText, setProductInterestText] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [proposalDocRef, setProposalDocRef] = useState('');
  const [closureDocType, setClosureDocType] = useState<'purchase_order' | 'signed_agreement'>('purchase_order');
  const [poReference, setPoReference] = useState('');
  const [signedAgreementRef, setSignedAgreementRef] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [partnerSharePct, setPartnerSharePct] = useState('0');
  const [partnerShareNotes, setPartnerShareNotes] = useState('');

  const { data: partnersRes } = useQuery({
    queryKey: ['ref', 'partners'],
    enabled: Boolean(target),
    queryFn: () => api<{ data: any[] }>('/partners?pageSize=200'),
  });
  const partnersList = partnersRes?.data ?? [];

  useEffect(() => {
    if (!target) return;
    const initStage = target.initialStage || 'new_opportunity';
    setStage(initStage);
    const stageMeta = PIPELINE_STAGES.find((s) => s.key === initStage);
    setNextStep(stageMeta?.nextStep ?? '');
    setProposalDocRef('');
    setClosureDocType('purchase_order');
    setPoReference('');
    setSignedAgreementRef('');

    if (singleLead) {
      const products: string[] = Array.isArray(singleLead.product_interest) ? singleLead.product_interest : [];
      const defaultName = products.length
        ? `${singleLead.company_name ?? singleLead.contact_name} - ${products[0]}`
        : singleLead.company_name
          ? `${singleLead.company_name} - ${singleLead.subject}`
          : singleLead.subject || singleLead.contact_name || '';
      setOpportunityName(defaultName);
      setErpProduct(products[0] ?? '');
      setOpportunityType('new_implementation');
      setAmount(singleLead.estimated_value ? String(singleLead.estimated_value) : '');
      setLicenseValue('');
      setImplementationValue('');
      const fup = singleLead.next_follow_up ? String(singleLead.next_follow_up).slice(0, 10) : '';
      setExpectedCloseOn(fup);
      setNextFollowUp(fup);
      setProductInterestText(products.join(', '));
      setPartnerId(singleLead.partner_id ?? '');
      setPartnerSharePct(String(Number(singleLead.partner_share_pct ?? 0)));
      setPartnerShareNotes(singleLead.partner_share_notes ?? '');
    } else {
      setOpportunityName('');
      setErpProduct('');
      setOpportunityType('new_implementation');
      setAmount('');
      setLicenseValue('');
      setImplementationValue('');
      setExpectedCloseOn('');
      setNextFollowUp('');
      setProductInterestText('');
      setPartnerId('');
      setPartnerSharePct('0');
      setPartnerShareNotes('');
    }
  }, [target, singleLead]);

  const handleStageSelect = (next: string) => {
    const prevMeta = PIPELINE_STAGES.find((s) => s.key === stage);
    const nextMeta = PIPELINE_STAGES.find((s) => s.key === next);
    setStage(next);
    if (!nextStep || nextStep === prevMeta?.nextStep) {
      setNextStep(nextMeta?.nextStep ?? '');
    }
  };

  const gateValid = (() => {
    if (stage === 'proposal') return proposalDocRef.trim().length > 0;
    if (stage === 'won') {
      return closureDocType === 'purchase_order'
        ? poReference.trim().length > 0
        : signedAgreementRef.trim().length > 0;
    }
    return true;
  })();

  const hasBreakdown = licenseValue !== '' || implementationValue !== '';
  const computedAmount = hasBreakdown
    ? Math.round(((Number(licenseValue) || 0) + (Number(implementationValue) || 0)) * 100) / 100
    : amount !== ''
      ? Number(amount)
      : 0;

  const convertSingle = useMutation({
    mutationFn: () =>
      api<{ data: any }>(`/leads/${singleLead.id}/convert`, {
        method: 'POST',
        body: {
          stage,
          ...(opportunityName.trim() ? { opportunityName: opportunityName.trim() } : {}),
          ...(erpProduct ? { erpProduct } : {}),
          ...(opportunityType ? { opportunityType } : {}),
          ...(hasBreakdown
            ? {
                licenseValue: Number(licenseValue) || 0,
                implementationValue: Number(implementationValue) || 0,
                amount: computedAmount,
              }
            : amount !== ''
              ? { amount: Number(amount) }
              : {}),
          ...(expectedCloseOn ? { expectedCloseOn } : {}),
          ...(nextFollowUp ? { nextFollowUp } : {}),
          ...(productInterestText.trim() ? { productInterest: productInterestText.trim() } : {}),
          ...(nextStep.trim() ? { nextStep: nextStep.trim() } : {}),
          ...(stage === 'proposal' && proposalDocRef.trim() ? { proposalDocRef: proposalDocRef.trim() } : {}),
          ...(stage === 'won'
            ? {
                closureDocType,
                ...(closureDocType === 'purchase_order' ? { poReference: poReference.trim() } : { signedAgreementRef: signedAgreementRef.trim() }),
              }
            : {}),
          partnerId: partnerId || null,
          partnerSharePct: partnerId ? Number(partnerSharePct || 0) : 0,
          ...(partnerShareNotes.trim() ? { partnerShareNotes: partnerShareNotes.trim() } : {}),
        },
      }),
    onSuccess: (res) => {
      invalidateLeadConversionQueries(qc);
      const stageLabel = opportunityStageLabel(stage);
      if (res?.data?.customerCreated && res?.data?.createdAccount?.legal_name) {
        push(`Converted to Closed Won (${res.data.opportunity.code}) & created customer "${res.data.createdAccount.legal_name}"`);
      } else {
        push(`Lead converted to opportunity ${res?.data?.opportunity?.code ?? ''} at ${stageLabel}`);
      }
      onConverted?.([singleLead.id]);
      onClose();
    },
    onError: (e: any) => push(e.message ?? 'Could not convert lead', 'error'),
  });

  const convertBulk = useMutation({
    mutationFn: () =>
      api<{ data: any }>('/leads/bulk-convert', {
        method: 'POST',
        body: {
          leadIds: bulkIds,
          stage,
          ...(erpProduct ? { erpProduct } : {}),
          ...(opportunityType ? { opportunityType } : {}),
          ...(productInterestText.trim() ? { productInterest: productInterestText.trim() } : {}),
          ...(nextStep.trim() ? { nextStep: nextStep.trim() } : {}),
          ...(expectedCloseOn ? { expectedCloseOn } : {}),
          ...(nextFollowUp ? { nextFollowUp } : {}),
          ...(stage === 'proposal' && proposalDocRef.trim() ? { proposalDocRef: proposalDocRef.trim() } : {}),
          ...(stage === 'won'
            ? {
                closureDocType,
                ...(closureDocType === 'purchase_order' ? { poReference: poReference.trim() } : { signedAgreementRef: signedAgreementRef.trim() }),
              }
            : {}),
        },
      }),
    onSuccess: (res) => {
      invalidateLeadConversionQueries(qc);
      const count = res?.data?.converted ?? 0;
      const skipped = res?.data?.skipped ?? 0;
      const stageLabel = opportunityStageLabel(stage);
      push(
        skipped
          ? `Converted ${count} lead(s) to ${stageLabel} (${skipped} skipped)`
          : `Converted ${count} lead(s) to Opportunities at ${stageLabel}`,
      );
      onConverted?.(bulkIds);
      onClose();
    },
    onError: (e: any) => push(e.message ?? 'Bulk conversion failed', 'error'),
  });

  const isPending = convertSingle.isPending || convertBulk.isPending;

  return (
    <Modal
      open={Boolean(target)}
      title={
        isBulk
          ? `Convert ${bulkIds.length} Leads to ERP Opportunities`
          : `Convert "${singleLead?.subject ?? singleLead?.contact_name ?? 'Lead'}" to Opportunity`
      }
      onClose={() => !isPending && onClose()}
      width={600}
      footer={
        <>
          <button type="button" className="btn btn-sm" disabled={isPending} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={isPending || !gateValid}
            onClick={() => (isBulk ? convertBulk.mutate() : convertSingle.mutate())}
          >
            <ArrowRightLeft size={14} />
            {isPending
              ? 'Converting…'
              : isBulk
                ? `Convert ${bulkIds.length} leads`
                : 'Convert to opportunity'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label">Target ERP opportunity stage (10-stage sales cycle)</label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {PIPELINE_STAGES.map((st) => {
              const active = stage === st.key;
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => handleStageSelect(st.key)}
                  className="px-2.5 py-2 rounded-xl text-left transition-all border"
                  style={{
                    background: active ? 'var(--brand)' : 'var(--surface-2)',
                    color: active ? '#ffffff' : 'var(--ink)',
                    borderColor: active ? 'var(--brand)' : 'var(--line)',
                  }}
                >
                  <div className="text-[12px] font-semibold truncate">
                    {st.num ? `${st.num}. ` : ''}{st.shortLabel}
                  </div>
                  <div className="text-[10.5px] mono" style={{ opacity: active ? 0.9 : 0.65 }}>
                    {st.probability}% probability
                  </div>
                </button>
              );
            })}
          </div>
          {stage === 'proposal' ? (
            <div className="mt-2.5">
              <label className="label">
                Proposal Document Reference <span style={{ color: 'var(--danger)' }}>*</span>
              </label>
              <input
                className="input"
                value={proposalDocRef}
                onChange={(e) => setProposalDocRef(e.target.value)}
                placeholder="Required for Proposal stage (e.g. PROP-2026-041)"
              />
            </div>
          ) : null}
          {stage === 'won' ? (
            <div className="mt-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="px-3 py-1.5 rounded-lg border text-[12px] font-medium"
                  style={{
                    background: closureDocType === 'purchase_order' ? 'var(--brand)' : 'var(--surface-2)',
                    color: closureDocType === 'purchase_order' ? '#fff' : 'var(--ink)',
                    borderColor: closureDocType === 'purchase_order' ? 'var(--brand)' : 'var(--line)',
                  }}
                  onClick={() => setClosureDocType('purchase_order')}
                >
                  Purchase Order (PO)
                </button>
                <button
                  type="button"
                  className="px-3 py-1.5 rounded-lg border text-[12px] font-medium"
                  style={{
                    background: closureDocType === 'signed_agreement' ? 'var(--brand)' : 'var(--surface-2)',
                    color: closureDocType === 'signed_agreement' ? '#fff' : 'var(--ink)',
                    borderColor: closureDocType === 'signed_agreement' ? 'var(--brand)' : 'var(--line)',
                  }}
                  onClick={() => setClosureDocType('signed_agreement')}
                >
                  Signed Agreement
                </button>
              </div>
              <input
                className="input"
                value={closureDocType === 'purchase_order' ? poReference : signedAgreementRef}
                onChange={(e) =>
                  closureDocType === 'purchase_order'
                    ? setPoReference(e.target.value)
                    : setSignedAgreementRef(e.target.value)
                }
                placeholder={closureDocType === 'purchase_order' ? 'Mandatory PO Reference (e.g. PO-2026-099)' : 'Mandatory Signed Agreement Ref'}
              />
              <div className="hint">
                Converting straight to Closed Won locks the deal and automatically creates/links the Customer Account.
              </div>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="label">ERP Product</label>
            <select className="select" value={erpProduct} onChange={(e) => setErpProduct(e.target.value)}>
              <option value="">Select ERP product…</option>
              {ERP_PRODUCT_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Opportunity Type</label>
            <select className="select" value={opportunityType} onChange={(e) => setOpportunityType(e.target.value)}>
              {OPPORTUNITY_TYPE_OPTIONS.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
        </div>

        {!isBulk && singleLead ? (
          <>
            <div>
              <label className="label">Opportunity name</label>
              <input
                className="input"
                value={opportunityName}
                onChange={(e) => setOpportunityName(e.target.value)}
                placeholder="Deal title"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="label">License Value (₹)</label>
                <input
                  className="input mono tabular-nums"
                  type="number"
                  min={0}
                  value={licenseValue}
                  onChange={(e) => setLicenseValue(e.target.value)}
                  placeholder="0"
                />
              </div>
              <div>
                <label className="label">Implementation Value (₹)</label>
                <input
                  className="input mono tabular-nums"
                  type="number"
                  min={0}
                  value={implementationValue}
                  onChange={(e) => setImplementationValue(e.target.value)}
                  placeholder="0"
                />
              </div>
              <div>
                <label className="label">Estimated Deal Value (₹)</label>
                <input
                  className="input mono tabular-nums"
                  type="number"
                  readOnly
                  value={computedAmount}
                  style={{ background: 'var(--surface-3)', color: 'var(--ink)', cursor: 'not-allowed', fontWeight: 600 }}
                />
                <div className="hint">
                  {hasBreakdown
                    ? 'License + Implementation'
                    : Number(amount) > 0
                      ? 'From lead estimate (auto-updates once License/Impl entered)'
                      : 'Auto-calculated sum'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Expected Closing Date</label>
                <input
                  className="input"
                  type="date"
                  value={expectedCloseOn}
                  onChange={(e) => setExpectedCloseOn(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Next Follow-up Date</label>
                <input
                  className="input"
                  type="date"
                  value={nextFollowUp}
                  onChange={(e) => setNextFollowUp(e.target.value)}
                />
              </div>
            </div>

            <div className="p-3 rounded-xl space-y-2.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
              <div className="flex items-center gap-1.5 text-[11.5px] uppercase tracking-wider muted font-semibold">
                <Handshake size={13} /> Implementation Partner Split (carried to Won Order &amp; Milestones)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px] gap-2.5">
                <div>
                  <label className="label">Implementation Partner</label>
                  <select
                    className="select"
                    value={partnerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setPartnerId(nextId);
                      if (!nextId) {
                        setPartnerSharePct('0');
                      } else {
                        const found = partnersList.find((p) => p.id === nextId);
                        if (found && Number(partnerSharePct || 0) === 0 && Number(found.commission_pct || 0) > 0) {
                          setPartnerSharePct(String(found.commission_pct));
                        }
                      }
                    }}
                  >
                    <option value="">In-house (no partner)</option>
                    {partnersList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.commission_pct ?? 0}% default)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Partner Share %</label>
                  <input
                    className="input mono"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    disabled={!partnerId}
                    value={partnerId ? partnerSharePct : '0'}
                    onChange={(e) => setPartnerSharePct(e.target.value)}
                  />
                </div>
              </div>
              {partnerId ? (
                <div className="text-[11.5px] muted">
                  Split: <strong style={{ color: 'var(--brand)' }}>{Number(partnerSharePct || 0)}% Partner</strong> /{' '}
                  <strong style={{ color: 'var(--success)' }}>{Math.max(0, 100 - Number(partnerSharePct || 0))}% Company</strong>
                  {Number(amount || 0) > 0
                    ? ` · Est. partner share ${inr((Number(amount) * Number(partnerSharePct || 0)) / 100)}`
                    : ''}
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <div className="rounded-xl px-3.5 py-2.5 text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
            Each selected lead will create a linked Contact & Opportunity at <strong>{opportunityStageLabel(stage)}</strong>, carrying forward its company, industry, value, owner, and follow-up date.
          </div>
        )}

        <div>
          <label className="label">{isBulk ? 'Default modules / product interest (optional)' : 'Modules / product interest (optional)'}</label>
          <input
            className="input"
            value={productInterestText}
            onChange={(e) => setProductInterestText(e.target.value)}
            placeholder="e.g. Core ERP, Finance, Supply Chain (comma separated)"
          />
        </div>

        <div>
          <label className="label">Next step</label>
          <input
            className="input"
            value={nextStep}
            onChange={(e) => setNextStep(e.target.value)}
            placeholder="Next milestone for this opportunity"
          />
        </div>
      </div>
    </Modal>
  );
}

function LeadActions({
  record,
  onOpenConvertModal,
}: {
  record: any;
  onOpenConvertModal: (lead: any, stage: string) => void;
}) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [drawerTab, setDrawerTab] = useState<'actions' | 'intelligence' | 'timeline' | 'history'>('actions');
  const [convertStage, setConvertStage] = useState('new_opportunity');
  const [reason, setReason] = useState('');
  const [owner, setOwner] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [reassignOpenTasks, setReassignOpenTasks] = useState(true);
  const [sharePartnerId, setSharePartnerId] = useState(record.partner_id ?? '');
  const [sharePct, setSharePct] = useState(String(Number(record.partner_share_pct ?? 0)));
  const [shareNotes, setShareNotes] = useState(record.partner_share_notes ?? '');

  useEffect(() => {
    setSharePartnerId(record.partner_id ?? '');
    setSharePct(String(Number(record.partner_share_pct ?? 0)));
    setShareNotes(record.partner_share_notes ?? '');
  }, [record.id, record.partner_id, record.partner_share_pct, record.partner_share_notes]);

  const { data: team } = useQuery({
    queryKey: ['ref', 'team'],
    queryFn: () => api<{ data: any[] }>('/team'),
  });

  const { data: partnersRes } = useQuery({
    queryKey: ['ref', 'partners'],
    enabled: drawerTab === 'actions',
    queryFn: () => api<{ data: any[] }>('/partners?pageSize=200'),
  });
  const partnersList = partnersRes?.data ?? [];

  const { data: historyRes } = useQuery({
    queryKey: ['lead-history', record.id],
    enabled: drawerTab === 'history',
    queryFn: () => api<{ data: { history: any[]; assignments: any[]; transfers: any[] } }>(`/leads/${record.id}/assignment-history`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['leads'] });
    qc.invalidateQueries({ queryKey: ['lead-history', record.id] });
    qc.invalidateQueries({ queryKey: ['record-timeline', 'leads', record.id] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const convert = useMutation({
    mutationFn: () => api<{ data: any }>(`/leads/${record.id}/convert`, { method: 'POST', body: { stage: convertStage } }),
    onSuccess: (res) => {
      invalidateLeadConversionQueries(qc);
      qc.invalidateQueries({ queryKey: ['lead-history', record.id] });
      qc.invalidateQueries({ queryKey: ['record-timeline', 'leads', record.id] });
      const stageLabel = opportunityStageLabel(convertStage);
      if (res?.data?.customerCreated && res?.data?.createdAccount?.legal_name) {
        push(`Converted to Won deal & created customer "${res.data.createdAccount.legal_name}"`);
      } else {
        push(`Lead converted to opportunity ${res?.data?.opportunity?.code ?? ''} (${stageLabel})`);
      }
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const disqualify = useMutation({
    mutationFn: () => api(`/leads/${record.id}/disqualify`, { method: 'POST', body: { reason } }),
    onSuccess: () => { refresh(); push('Lead disqualified'); setReason(''); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const assign = useMutation({
    mutationFn: () => api(`/leads/${record.id}/assign`, { method: 'POST', body: { ownerId: owner } }),
    onSuccess: () => { refresh(); push('Lead assigned & ownership history recorded'); setOwner(''); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const transfer = useMutation({
    mutationFn: () =>
      api(`/leads/${record.id}/transfer`, {
        method: 'POST',
        body: {
          toOwnerId: transferTo,
          reason: transferReason,
          reassignOpenTasks,
        },
      }),
    onSuccess: (res: any) => {
      refresh();
      const status = res?.data?.status;
      if (status === 'pending') {
        push('Transfer request submitted for manager approval', 'info');
      } else {
        const moved = res?.data?.tasksReassigned ?? 0;
        push(`Lead transferred (${moved} open follow-up task(s) reassigned; historical activities preserved)`);
      }
      setTransferTo('');
      setTransferReason('');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const sharePartner = useMutation({
    mutationFn: (remove?: boolean) =>
      api<{ data: any }>(`/leads/${record.id}/share-partner`, {
        method: 'POST',
        body: remove
          ? { partner_id: null, partner_share_pct: 0, partner_share_notes: null, sync_opportunity: true }
          : {
              partner_id: sharePartnerId || null,
              partner_share_pct: Number(sharePct || 0),
              partner_share_notes: shareNotes.trim() || null,
              sync_opportunity: true,
            },
      }),
    onSuccess: (_res, remove) => {
      refresh();
      qc.invalidateQueries({ queryKey: ['partners'] });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      if (remove) {
        setSharePartnerId('');
        setSharePct('0');
        setShareNotes('');
        push('Partner implementation share removed');
      } else {
        push('Lead shared with implementation partner');
      }
    },
    onError: (e: any) => push(e.message ?? 'Could not update partner share', 'error'),
  });

  const closed = ['converted', 'disqualified'].includes(record.status);
  const ownershipHistory = historyRes?.data?.history ?? [];

  return (
    <div className="space-y-3">
      <div className="tabs">
        <button type="button" className={`tab ${drawerTab === 'actions' ? 'active' : ''}`} onClick={() => setDrawerTab('actions')}>
          Actions & Transfer
        </button>
        {can('ai:read') ? (
          <button type="button" className={`tab ${drawerTab === 'intelligence' ? 'active' : ''}`} onClick={() => setDrawerTab('intelligence')}>
            <Sparkles size={12} className="inline mr-1" /> AI Intelligence
          </button>
        ) : null}
        <button type="button" className={`tab ${drawerTab === 'timeline' ? 'active' : ''}`} onClick={() => setDrawerTab('timeline')}>
          Timeline
        </button>
        <button type="button" className={`tab ${drawerTab === 'history' ? 'active' : ''}`} onClick={() => setDrawerTab('history')}>
          <History size={12} className="inline mr-1" /> Ownership History
        </button>
      </div>

      {drawerTab === 'actions' ? (
        <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
          <div className="text-[12px] uppercase tracking-wider muted mb-3">Lead actions</div>

          {closed ? (
            <div className="text-[13px] muted space-y-2">
              <div>
                {record.status === 'converted'
                  ? 'This lead is converted. Contact and opportunity are linked; the customer account is created automatically when a quotation is submitted or the deal is won.'
                  : `Disqualified: ${record.disqualify_reason ?? 'no reason recorded'}`}
              </div>
              {record.status === 'converted' && record.converted_opportunity_id ? (
                <Link to={`/opportunities/${record.converted_opportunity_id}`} className="btn btn-sm inline-flex">
                  <ExternalLink size={13} /> Open linked opportunity
                </Link>
              ) : null}
              {record.partner_id ? (
                <div className="p-2.5 rounded-lg text-[12px]" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                  Shared with <strong>{record.partner_name ?? 'Implementation Partner'}</strong> ·{' '}
                  <strong style={{ color: 'var(--brand)' }}>{record.partner_share_pct ?? 0}% Partner</strong> /{' '}
                  <strong style={{ color: 'var(--success)' }}>{Math.max(0, 100 - Number(record.partner_share_pct ?? 0))}% Company</strong>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              {can('leads:write') ? (
                <div className="space-y-2">
                  <label className="label">Convert to Opportunity stage</label>
                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <select
                      className="select"
                      value={convertStage}
                      onChange={(e) => setConvertStage(e.target.value)}
                    >
                      {PIPELINE_STAGES.map((st) => (
                        <option key={st.key} value={st.key}>{st.label} ({st.probability}%)</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm shrink-0"
                      onClick={() => {
                        if (convertStage === 'proposal' || convertStage === 'won') {
                          onOpenConvertModal(record, convertStage);
                        } else {
                          convert.mutate();
                        }
                      }}
                      disabled={convert.isPending}
                    >
                      <ArrowRightLeft size={14} /> {convert.isPending ? 'Converting…' : 'Convert now'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11.5px] muted">
                    <span>
                      {(record.product_interest ?? []).length
                        ? `Products: ${record.product_interest.join(', ')}`
                        : 'Optional details can be edited before converting.'}
                    </span>
                    <button
                      type="button"
                      className="font-medium underline shrink-0"
                      style={{ color: 'var(--brand)' }}
                      onClick={() => onOpenConvertModal(record, convertStage)}
                    >
                      Customise…
                    </button>
                  </div>
                </div>
              ) : null}

              {can('leads:assign') ? (
                <div>
                  <label className="label">Assign owner</label>
                  <div className="flex gap-2">
                    <select className="select" value={owner} onChange={(e) => setOwner(e.target.value)}>
                      <option value="">Select a teammate…</option>
                      {(team?.data ?? []).map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} · {t.role_name}</option>
                      ))}
                    </select>
                    <button className="btn btn-sm" disabled={!owner || assign.isPending} onClick={() => assign.mutate()}>
                      <UserCheck size={14} /> Assign
                    </button>
                  </div>
                </div>
              ) : null}

              {can('leads:write') ? (
                <div className="pt-3 space-y-2.5" style={{ borderTop: '1px solid var(--line)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <label className="label mb-0 flex items-center gap-1.5">
                      <Handshake size={13} /> Share with implementation partner (%)
                    </label>
                    {record.partner_id ? (
                      <span className="text-[11px] font-semibold mono" style={{ color: 'var(--brand)' }}>
                        {record.partner_share_pct ?? 0}% split active
                      </span>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-2">
                    <select
                      className="select"
                      value={sharePartnerId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSharePartnerId(nextId);
                        if (!nextId) {
                          setSharePct('0');
                        } else {
                          const found = partnersList.find((p) => p.id === nextId);
                          if (found && Number(sharePct || 0) === 0 && Number(found.commission_pct || 0) > 0) {
                            setSharePct(String(found.commission_pct));
                          }
                        }
                      }}
                    >
                      <option value="">Select implementation partner…</option>
                      {partnersList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.commission_pct ?? 0}% default)
                        </option>
                      ))}
                    </select>
                    <input
                      className="input mono"
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      placeholder="%"
                      disabled={!sharePartnerId}
                      value={sharePartnerId ? sharePct : '0'}
                      onChange={(e) => setSharePct(e.target.value)}
                    />
                  </div>
                  {sharePartnerId ? (
                    <>
                      <input
                        className="input"
                        placeholder="Implementation scope shared with partner (optional)"
                        value={shareNotes}
                        onChange={(e) => setShareNotes(e.target.value)}
                      />
                      <div className="text-[11.5px] muted">
                        Partner: <strong className="mono" style={{ color: 'var(--brand)' }}>{Number(sharePct || 0)}%</strong>
                        {' · '}Company: <strong className="mono" style={{ color: 'var(--success)' }}>{Math.max(0, 100 - Number(sharePct || 0))}%</strong>
                        {Number(record.estimated_value ?? 0) > 0
                          ? ` · Est. partner share ${inr((Number(record.estimated_value) * Number(sharePct || 0)) / 100)}`
                          : ''}
                      </div>
                    </>
                  ) : null}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-sm flex-1"
                      disabled={!sharePartnerId || sharePartner.isPending}
                      onClick={() => sharePartner.mutate(false)}
                    >
                      <Handshake size={14} /> {sharePartner.isPending ? 'Saving…' : record.partner_id ? 'Update partner split' : 'Share with partner'}
                    </button>
                    {record.partner_id ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--danger)' }}
                        disabled={sharePartner.isPending}
                        onClick={() => sharePartner.mutate(true)}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {can('leads:transfer') ? (
                <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
                  <div className="flex items-center justify-between">
                    <label className="label mb-0">Transfer lead ownership</label>
                    <Link to="/leads/transfer" className="text-[11px] font-medium" style={{ color: 'var(--brand)' }}>
                      Bulk transfer →
                    </Link>
                  </div>
                  <select className="select" value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
                    <option value="">Transfer to employee…</option>
                    {(team?.data ?? [])
                      .filter((t) => t.id !== record.owner_id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} · {t.role_name}</option>
                      ))}
                  </select>
                  <input
                    className="input"
                    placeholder="Transfer reason (mandatory, e.g. Territory change or leave coverage)"
                    value={transferReason}
                    onChange={(e) => setTransferReason(e.target.value)}
                  />
                  <label className="flex items-center gap-2 text-[12px] muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reassignOpenTasks}
                      onChange={(e) => setReassignOpenTasks(e.target.checked)}
                    />
                    Reassign open follow-up tasks (historical activities stay with original owner)
                  </label>
                  <button
                    className="btn btn-sm w-full"
                    disabled={!transferTo || transferReason.trim().length < 3 || transfer.isPending}
                    onClick={() => transfer.mutate()}
                  >
                    <ArrowLeftRight size={14} /> {transfer.isPending ? 'Transferring…' : 'Transfer lead'}
                  </button>
                </div>
              ) : null}

              {can('leads:write') ? (
                <div className="pt-3" style={{ borderTop: '1px solid var(--line)' }}>
                  <label className="label">Disqualify (reason is mandatory)</label>
                  <div className="flex gap-2">
                    <input
                      className="input"
                      placeholder="e.g. No budget this fiscal"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <button
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      disabled={reason.trim().length < 3 || disqualify.isPending}
                      onClick={() => disqualify.mutate()}
                    >
                      <Ban size={14} /> Disqualify
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {drawerTab === 'intelligence' ? (
        <EntityIntelligencePanel entityType="lead" entityId={record.id} />
      ) : null}

      {drawerTab === 'timeline' ? (
        <RecordTimeline entity="leads" recordId={record.id} compact />
      ) : null}

      {drawerTab === 'history' ? (
        <div className="card card-pad space-y-2.5" style={{ background: 'var(--surface-2)' }}>
          <div className="text-[12px] uppercase tracking-wider muted">Append-only ownership audit</div>
          {ownershipHistory.length === 0 ? (
            <div className="text-[12.5px] muted py-4 text-center">No ownership transitions recorded yet.</div>
          ) : (
            ownershipHistory.map((h: any) => (
              <div key={h.id} className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                <div className="flex items-center justify-between gap-2">
                  <Badge value={h.action} label={titleCase(h.action)} />
                  <span className="text-[11px] muted">{fmtDateTime(h.created_at)}</span>
                </div>
                <div className="text-[12.5px] font-medium mt-1">
                  {h.from_owner_name ?? 'Unassigned'} → {h.to_owner_name ?? 'Unassigned'}
                </div>
                {h.reason ? <div className="text-[11.5px] muted mt-0.5">{h.reason}</div> : null}
                <div className="text-[11px] muted mt-0.5">
                  By {h.actor_name ?? 'System'}{h.tasks_reassigned ? ` · ${h.tasks_reassigned} open task(s) moved` : ''}
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export default function Leads() {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [mobileStage, setMobileStage] = useState<string>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);

  // Quick conversion & multi-select state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkLeadStage, setBulkLeadStage] = useState('qualified');
  const [bulkPipelineStage, setBulkPipelineStage] = useState('new_opportunity');
  const [convertTarget, setConvertTarget] = useState<ConvertTarget | null>(null);

  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { id: routeLeadId } = useParams();
  const isMine = searchParams.get('mine') === '1';

  const moveStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api(`/leads/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
      push('Lead status updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not update lead status', 'error'),
  });

  const bulkStatusUpdate = useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: string }) =>
      api<{ data: any }>('/leads/bulk-status', { method: 'PATCH', body: { leadIds: ids, status } }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
      setSelectedIds([]);
      const updated = res?.data?.updated ?? 0;
      const skipped = res?.data?.skipped ?? 0;
      push(
        skipped
          ? `Updated ${updated} lead(s) to ${titleCase(bulkLeadStage)} (${skipped} skipped)`
          : `Updated ${updated} lead(s) to ${titleCase(bulkLeadStage)}`,
      );
    },
    onError: (e: any) => push(e.message ?? 'Could not update selected leads', 'error'),
  });

  const bulkConvertDirect = useMutation({
    mutationFn: ({ ids, stage }: { ids: string[]; stage: string }) =>
      api<{ data: any }>('/leads/bulk-convert', { method: 'POST', body: { leadIds: ids, stage } }),
    onSuccess: (res) => {
      invalidateLeadConversionQueries(qc);
      setSelectedIds([]);
      const converted = res?.data?.converted ?? 0;
      const skipped = res?.data?.skipped ?? 0;
      const stageLabel = opportunityStageLabel(bulkPipelineStage);
      push(
        skipped
          ? `Converted ${converted} lead(s) to ${stageLabel} (${skipped} skipped)`
          : `Converted ${converted} lead(s) to Opportunities at ${stageLabel}`,
      );
    },
    onError: (e: any) => push(e.message ?? 'Bulk convert failed', 'error'),
  });

  const toggleSelect = (row: any) => {
    setSelectedIds((prev) => (prev.includes(row.id) ? prev.filter((x) => x !== row.id) : [...prev, row.id]));
  };

  const toggleSelectAll = (selectableRows: any[], checked: boolean) => {
    const visibleIds = selectableRows.map((r) => r.id);
    if (checked) {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    } else {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    }
  };

  return (
    <>
      <ResourcePage
        config={RESOURCES.leads}
        initialRecordId={routeLeadId}
        onCloseDeepLink={() => navigate(isMine ? '/leads?mine=1' : '/leads', { replace: true })}
        title={isMine ? 'My Leads' : undefined}
        subtitle={isMine ? 'Leads assigned to you, prioritised for qualification and follow-up.' : undefined}
        extraQuery={isMine ? { mine: '1' } : undefined}
        pageSize={view === 'kanban' ? 50 : 25}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isMine ? (
              <Link to="/leads" className="btn btn-sm">All Leads</Link>
            ) : (
              <Link to="/leads?mine=1" className="btn btn-sm">My Leads</Link>
            )}
            <div
              className="flex p-1 rounded-xl"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
              role="group"
              aria-label="Lead view mode"
            >
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  borderRadius: 8, border: 'none', height: 28,
                  background: view === 'list' ? 'var(--brand)' : 'transparent',
                  color: view === 'list' ? '#ffffff' : 'var(--ink-soft)',
                }}
                onClick={() => setView('list')}
              >
                <LayoutList size={14} /> List
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  borderRadius: 8, border: 'none', height: 28,
                  background: view === 'kanban' ? 'var(--brand)' : 'transparent',
                  color: view === 'kanban' ? '#ffffff' : 'var(--ink-soft)',
                }}
                onClick={() => setView('kanban')}
              >
                <Columns3 size={14} /> Kanban
              </button>
            </div>
            {can('leads:bulk_assign') || can('leads:assign') ? (
              <Link to="/leads/allocation" className="btn btn-sm">
                <Users size={14} /> Bulk Allocate
              </Link>
            ) : null}
            {can('leads:transfer') || can('leads:bulk_transfer') ? (
              <Link to="/leads/transfer" className="btn btn-sm">
                <ArrowLeftRight size={14} /> Lead Transfer
              </Link>
            ) : null}
            {can('leads:write') ? (
              <button className="btn btn-sm" onClick={() => setBulkOpen(true)}>
                <FileSpreadsheet size={14} /> Import Excel
              </button>
            ) : null}
          </div>
        }
        renderDrawerExtra={(record) => (
          record?.id ? (
            <LeadActions
              record={record}
              onOpenConvertModal={(lead, initialStage) => setConvertTarget({ lead, initialStage })}
            />
          ) : null
        )}
      >
        {(rows, helpers) => {
          const canWriteLeads = can('leads:write');

          if (view === 'list') {
            return (
              <>
                {canWriteLeads && selectedIds.length > 0 ? (
                  <div
                    className="px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-2.5"
                    style={{ background: 'var(--brand-soft)', borderBottom: '1px solid var(--line)' }}
                  >
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                      <CheckSquare size={14} style={{ color: 'var(--brand)' }} />
                      {selectedIds.length} selected
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setSelectedIds([])}
                      title="Clear selection"
                    >
                      <X size={13} /> Clear
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                      <select
                        aria-label="Bulk update lead stage"
                        className="select h-8 text-[12px]"
                        style={{ minWidth: 130, width: 'auto' }}
                        value={bulkLeadStage}
                        onChange={(e) => setBulkLeadStage(e.target.value)}
                      >
                        <option value="new">Lead: New</option>
                        <option value="assigned">Lead: Assigned</option>
                        <option value="contacted">Lead: Contacted</option>
                        <option value="qualified">Lead: Qualified</option>
                      </select>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={bulkStatusUpdate.isPending}
                        onClick={() => bulkStatusUpdate.mutate({ ids: selectedIds, status: bulkLeadStage })}
                      >
                        {bulkStatusUpdate.isPending ? 'Updating…' : 'Update stage'}
                      </button>

                      <span className="hidden sm:inline text-[12px] muted px-1">|</span>

                      <select
                        aria-label="Target opportunity pipeline stage"
                        className="select h-8 text-[12px]"
                        style={{ minWidth: 170, width: 'auto' }}
                        value={bulkPipelineStage}
                        onChange={(e) => setBulkPipelineStage(e.target.value)}
                      >
                        {PIPELINE_STAGES.map((st) => (
                          <option key={st.key} value={st.key}>
                            {st.label} ({st.probability}%)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={bulkConvertDirect.isPending}
                        onClick={() => {
                          if (bulkPipelineStage === 'proposal' || bulkPipelineStage === 'won') {
                            setConvertTarget({ leadIds: selectedIds, initialStage: bulkPipelineStage });
                          } else {
                            bulkConvertDirect.mutate({ ids: selectedIds, stage: bulkPipelineStage });
                          }
                        }}
                      >
                        <ArrowRightLeft size={13} />
                        {bulkConvertDirect.isPending ? 'Converting…' : `Convert ${selectedIds.length} to Opportunity`}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setConvertTarget({ leadIds: selectedIds, initialStage: bulkPipelineStage })}
                      >
                        Options…
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="hidden md:block">
                  <DataTable
                    columns={RESOURCES.leads.columns}
                    rows={rows}
                    loading={helpers.loading}
                    onRowClick={helpers.onRowClick}
                    sort={helpers.sort}
                    dir={helpers.dir}
                    onSort={helpers.onSort}
                    emptyTitle={helpers.emptyTitle}
                    emptyBody={helpers.emptyBody}
                    selectedIds={canWriteLeads ? selectedIds : undefined}
                    onToggleSelect={canWriteLeads ? toggleSelect : undefined}
                    onToggleSelectAll={canWriteLeads ? toggleSelectAll : undefined}
                    isRowSelectable={(row) => !['converted', 'disqualified'].includes(row.status)}
                    rowActionsLabel="Action"
                    renderRowActions={(row) => {
                      if (row.status === 'converted') {
                        return row.converted_opportunity_id ? (
                          <Link
                            to={`/opportunities/${row.converted_opportunity_id}`}
                            className="btn btn-ghost btn-sm whitespace-nowrap"
                            style={{ color: 'var(--brand)' }}
                          >
                            <ExternalLink size={12} /> Deal
                          </Link>
                        ) : <span className="text-[11px] muted">Converted</span>;
                      }
                      if (row.status === 'disqualified' || !canWriteLeads) return null;
                      return (
                        <button
                          type="button"
                          className="btn btn-sm whitespace-nowrap"
                          onClick={() => setConvertTarget({ lead: row, initialStage: 'new_opportunity' })}
                        >
                          <ArrowRightLeft size={12} /> Convert
                        </button>
                      );
                    }}
                    emptyAction={
                      can('leads:write') ? (
                        <button className="btn btn-primary btn-sm" onClick={helpers.openCreate}>
                          <Plus size={14} /> New lead
                        </button>
                      ) : undefined
                    }
                  />
                </div>
                <div className="md:hidden divide-y" style={{ borderColor: 'var(--line)' }}>
                  {helpers.loading ? (
                    <Spinner />
                  ) : rows.length === 0 ? (
                    <div className="empty">
                      <div className="serif text-[18px]" style={{ color: 'var(--ink)' }}>{helpers.emptyTitle}</div>
                      <div className="mt-1 text-[13px]">{helpers.emptyBody}</div>
                    </div>
                  ) : (
                    rows.map((l) => {
                      const locked = ['converted', 'disqualified'].includes(l.status);
                      const checked = selectedIds.includes(l.id);
                      return (
                        <div
                          key={l.id}
                          onClick={() => helpers.onRowClick(l)}
                          className="w-full text-left p-3.5 transition-colors hover:bg-black/5 cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              {canWriteLeads && !locked ? (
                                <input
                                  type="checkbox"
                                  className="mt-1 shrink-0"
                                  checked={checked}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={() => toggleSelect(l)}
                                  aria-label={`Select ${l.subject}`}
                                />
                              ) : null}
                              <div className="min-w-0">
                                <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--ink)' }}>
                                  {l.subject}
                                </div>
                                <div className="text-[12px] muted truncate mt-0.5">
                                  {l.company_name ?? 'No company'} · {l.contact_name}
                                </div>
                              </div>
                            </div>
                            <Badge value={l.status} />
                          </div>
                          <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px]">
                            <span className="font-semibold mono" style={{ color: 'var(--ink)' }}>
                              {inr(l.estimated_value)}
                            </span>
                            <span className="muted mono">
                              Score {l.score ?? 0} · {l.owner_name ?? 'Unassigned'}
                            </span>
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-2 text-[11.5px] muted">
                            <span className="mono">{l.next_follow_up ? `Follow-up ${fmtDate(l.next_follow_up)}` : fmtDate(l.created_at)}</span>
                            {canWriteLeads && !locked ? (
                              <button
                                type="button"
                                className="btn btn-sm h-7 px-2.5"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConvertTarget({ lead: l, initialStage: 'new_opportunity' });
                                }}
                              >
                                <ArrowRightLeft size={12} /> Convert
                              </button>
                            ) : l.status === 'converted' && l.converted_opportunity_id ? (
                              <Link
                                to={`/opportunities/${l.converted_opportunity_id}`}
                                className="font-medium underline"
                                style={{ color: 'var(--brand)' }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                View opportunity →
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            );
          }

          if (helpers.loading) return <Spinner />;

          const stageList = rows.some((r) => r.status === 'disqualified')
            ? [...LEAD_STAGES, { key: 'disqualified', label: 'Disqualified', tag: 'kanban-tag kanban-tag-dark' } as const]
            : [...LEAD_STAGES];

          const columns = stageList.map((stage) => {
            const items = rows.filter((r) => (r.status || 'new') === stage.key);
            return {
              ...stage,
              items,
              value: items.reduce((s, l) => s + Number(l.estimated_value || 0), 0),
            };
          });
          const visibleColumns = mobileStage === 'all'
            ? columns
            : columns.filter((c) => c.key === mobileStage);

          return (
            <div className="p-3 sm:p-4">
              {/* Mobile stage quick selector */}
              <div className="md:hidden flex items-center gap-1.5 overflow-x-auto pb-3 [-webkit-overflow-scrolling:touch]">
                <button
                  type="button"
                  onClick={() => setMobileStage('all')}
                  className="px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                  style={{
                    background: mobileStage === 'all' ? 'var(--brand)' : 'var(--surface-2)',
                    color: mobileStage === 'all' ? '#ffffff' : 'var(--ink-soft)',
                    border: '1px solid var(--line)',
                  }}
                >
                  All ({columns.reduce((s, c) => s + c.items.length, 0)})
                </button>
                {columns.map((col) => (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => setMobileStage(col.key)}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                    style={{
                      background: mobileStage === col.key ? 'var(--brand)' : 'var(--surface-2)',
                      color: mobileStage === col.key ? '#ffffff' : 'var(--ink-soft)',
                      border: '1px solid var(--line)',
                    }}
                  >
                    {col.label} ({col.items.length})
                  </button>
                ))}
              </div>

              <div className={`kanban ${mobileStage !== 'all' ? 'kanban-single' : ''}`}>
                {visibleColumns.map((col) => {
                  const canDropStage = col.key !== 'disqualified';
                  return (
                    <div
                      key={col.key}
                      className={`kanban-col ${dragOver === col.key && canDropStage ? 'drag-over' : ''}`}
                      onDragOver={(e) => {
                        if (!canDropStage) return;
                        e.preventDefault();
                        setDragOver(col.key);
                      }}
                      onDragLeave={() => setDragOver(null)}
                      onDrop={() => {
                        if (dragId && canDropStage) {
                          if (col.key === 'converted') {
                            const draggedLead = rows.find((r) => r.id === dragId);
                            if (draggedLead && !['converted', 'disqualified'].includes(draggedLead.status)) {
                              setConvertTarget({ lead: draggedLead, initialStage: 'new_opportunity' });
                            }
                          } else {
                            moveStatus.mutate({ id: dragId, status: col.key });
                          }
                        }
                        setDragId(null);
                        setDragOver(null);
                      }}
                    >
                      <div className="flex items-center justify-between px-1 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="text-[15.5px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                            {col.label}
                          </span>
                          <span className="kanban-stage-count">{col.items.length}</span>
                        </div>
                        <span className="text-[12px] muted mono">{inrShort(col.value)}</span>
                      </div>

                      {col.items.map((l) => {
                        const locked = ['converted', 'disqualified'].includes(l.status);
                        return (
                          <div
                            key={l.id}
                            className="kanban-card"
                            draggable={!locked && canWriteLeads}
                            onDragStart={() => setDragId(l.id)}
                            onDragEnd={() => setDragId(null)}
                            onClick={() => helpers.onRowClick(l)}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className={col.tag}>{col.label}</span>
                              <div className="flex items-center gap-1.5">
                                {canWriteLeads && !locked ? (
                                  <select
                                    aria-label={`Move ${l.subject} status`}
                                    className="md:hidden h-7 px-2 rounded-lg text-[11px] font-medium"
                                    style={{ background: 'var(--surface-3)', border: '1px solid var(--line)', color: 'var(--ink)' }}
                                    value={l.status}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      const next = e.target.value;
                                      if (next === 'converted') {
                                        setConvertTarget({ lead: l, initialStage: 'new_opportunity' });
                                      } else if (next && next !== l.status) {
                                        moveStatus.mutate({ id: l.id, status: next });
                                      }
                                    }}
                                  >
                                    {LEAD_STAGES.map((st) => (
                                      <option key={st.key} value={st.key}>{st.label}</option>
                                    ))}
                                  </select>
                                ) : null}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-icon btn-sm"
                                  style={{ width: 26, height: 26 }}
                                  onClick={(e) => { e.stopPropagation(); helpers.onRowClick(l); }}
                                  aria-label={`Open ${l.subject}`}
                                >
                                  <MoreHorizontal size={15} />
                                </button>
                              </div>
                            </div>

                            <div className="mt-3 text-[15px] font-semibold leading-snug tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                              {l.subject}
                            </div>
                            <p className="mt-1 text-[12.5px] leading-relaxed line-clamp-2" style={{ color: 'var(--ink-soft)' }}>
                              {l.company_name ? `${l.company_name} · ` : ''}{l.contact_name}
                            </p>

                            <div className="mt-3 flex items-center gap-2.5">
                              <Avatar name={l.owner_name ?? 'Unassigned'} size={28} />
                              <div className="min-w-0">
                                <div className="text-[12.5px] font-semibold truncate">{l.owner_name ?? 'Unassigned'}</div>
                                <div className="text-[11px] muted mono">{inrShort(l.estimated_value)}</div>
                              </div>
                            </div>

                            <div className="mt-3 pt-2.5 flex items-center justify-between gap-2 text-[11.5px] muted" style={{ borderTop: '1px solid color-mix(in srgb, var(--line) 80%, transparent)' }}>
                              <span className="inline-flex items-center gap-1.5 mono">
                                <Calendar size={12} /> {fmtDate(l.next_follow_up ?? l.created_at)}
                              </span>
                              {canWriteLeads && !locked ? (
                                <button
                                  type="button"
                                  className="btn btn-sm h-7 px-2 text-[11px]"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConvertTarget({ lead: l, initialStage: 'new_opportunity' });
                                  }}
                                >
                                  <ArrowRightLeft size={11} /> Convert
                                </button>
                              ) : l.status === 'converted' && l.converted_opportunity_id ? (
                                <Link
                                  to={`/opportunities/${l.converted_opportunity_id}`}
                                  className="inline-flex items-center gap-1 font-medium underline"
                                  style={{ color: 'var(--brand)' }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <ExternalLink size={11} /> Deal
                                </Link>
                              ) : (
                                <span className="mono font-medium">
                                  Score {l.score ?? 0}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {!col.items.length ? (
                        <div className="card text-[12px] muted text-center py-6">
                          {col.key === 'converted'
                            ? 'Drop a lead here to convert to an opportunity'
                            : `No leads in ${col.label}`}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }}
      </ResourcePage>
      <ConvertLeadModal
        target={convertTarget}
        onClose={() => setConvertTarget(null)}
        onConverted={(ids) => {
          const doneSet = new Set(ids);
          setSelectedIds((prev) => prev.filter((id) => !doneSet.has(id)));
        }}
      />
      {bulkOpen ? (
        <Suspense fallback={null}>
          <LeadBulkUploadModal open={bulkOpen} onClose={() => setBulkOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
