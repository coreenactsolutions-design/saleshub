import { useEffect, useState } from 'react';
import { CheckCircle2, FileCheck2, FileUp, Lock, XCircle } from 'lucide-react';
import { Modal } from '@/components/ui/Primitives';
import { getStageMeta } from '@/lib/erpPipeline';

export interface GateTransitionPayload {
  stage: string;
  lostReason?: string;
  proposalDocRef?: string;
  proposalDocName?: string;
  proposalDocUrl?: string;
  closureDocType?: 'purchase_order' | 'signed_agreement';
  poReference?: string;
  signedAgreementRef?: string;
  closureDocName?: string;
  closureDocUrl?: string;
  nextStep?: string;
}

export interface GateTarget {
  id?: string;
  ids?: string[];
  name?: string;
  stage: 'proposal' | 'won' | 'lost';
  existingProposalRef?: string | null;
  existingProposalDocName?: string | null;
  existingPoRef?: string | null;
  existingAgreementRef?: string | null;
  existingClosureDocName?: string | null;
  hasLinkedQuotation?: boolean;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export function StageTransitionModal({
  target,
  isPending,
  onClose,
  onConfirm,
}: {
  target: GateTarget | null;
  isPending?: boolean;
  onClose: () => void;
  onConfirm: (payload: GateTransitionPayload) => void;
}) {
  const [lostReason, setLostReason] = useState('');
  const [proposalDocRef, setProposalDocRef] = useState('');
  const [proposalDocName, setProposalDocName] = useState('');
  const [proposalDocUrl, setProposalDocUrl] = useState('');
  const [closureDocType, setClosureDocType] = useState<'purchase_order' | 'signed_agreement'>('purchase_order');
  const [poReference, setPoReference] = useState('');
  const [signedAgreementRef, setSignedAgreementRef] = useState('');
  const [closureDocName, setClosureDocName] = useState('');
  const [closureDocUrl, setClosureDocUrl] = useState('');

  useEffect(() => {
    if (!target) return;
    setLostReason('');
    setProposalDocRef(target.existingProposalRef ?? '');
    setProposalDocName(target.existingProposalDocName ?? '');
    setProposalDocUrl('');
    setClosureDocType(target.existingAgreementRef && !target.existingPoRef ? 'signed_agreement' : 'purchase_order');
    setPoReference(target.existingPoRef ?? '');
    setSignedAgreementRef(target.existingAgreementRef ?? '');
    setClosureDocName(target.existingClosureDocName ?? '');
    setClosureDocUrl('');
  }, [target]);

  if (!target) return null;

  const isBulk = Boolean(target.ids && target.ids.length > 1);
  const countLabel = target.ids?.length ? `${target.ids.length} deal(s)` : (target.name ? `"${target.name}"` : 'this opportunity');
  const stageMeta = getStageMeta(target.stage);

  const canSubmit = (() => {
    if (isPending) return false;
    if (target.stage === 'lost') return lostReason.trim().length > 0;
    if (target.stage === 'proposal') {
      return Boolean(
        proposalDocRef.trim() ||
        proposalDocName.trim() ||
        target.existingProposalRef ||
        target.existingProposalDocName ||
        target.hasLinkedQuotation,
      );
    }
    if (target.stage === 'won') {
      const refVal = closureDocType === 'purchase_order' ? poReference.trim() : signedAgreementRef.trim();
      return Boolean(
        refVal ||
        closureDocName.trim() ||
        target.existingPoRef ||
        target.existingAgreementRef ||
        target.existingClosureDocName,
      );
    }
    return true;
  })();

  const handleConfirm = () => {
    if (target.stage === 'lost') {
      onConfirm({ stage: 'lost', lostReason: lostReason.trim() });
      return;
    }
    if (target.stage === 'proposal') {
      onConfirm({
        stage: 'proposal',
        ...(proposalDocRef.trim() ? { proposalDocRef: proposalDocRef.trim() } : {}),
        ...(proposalDocName.trim() ? { proposalDocName: proposalDocName.trim() } : {}),
        ...(proposalDocUrl ? { proposalDocUrl } : {}),
      });
      return;
    }
    onConfirm({
      stage: 'won',
      closureDocType,
      ...(closureDocType === 'purchase_order' && poReference.trim() ? { poReference: poReference.trim() } : {}),
      ...(closureDocType === 'signed_agreement' && signedAgreementRef.trim()
        ? { signedAgreementRef: signedAgreementRef.trim() }
        : {}),
      ...(closureDocName.trim() ? { closureDocName: closureDocName.trim() } : {}),
      ...(closureDocUrl ? { closureDocUrl } : {}),
    });
  };

  return (
    <Modal
      open={Boolean(target)}
      title={
        target.stage === 'lost'
          ? `Mark ${isBulk ? countLabel : countLabel} as Closed Lost`
          : target.stage === 'proposal'
            ? `Move ${countLabel} to 7. Proposal / Quotation Submitted`
            : `Close ${countLabel} as Won (100%)`
      }
      onClose={() => !isPending && onClose()}
      width={500}
      footer={
        <>
          <button type="button" className="btn btn-sm" disabled={isPending} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn btn-sm ${target.stage === 'lost' ? 'btn-danger' : 'btn-primary'}`}
            disabled={!canSubmit}
            onClick={handleConfirm}
          >
            {target.stage === 'lost' ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
            {isPending
              ? 'Updating…'
              : target.stage === 'lost'
                ? 'Confirm Closed Lost'
                : target.stage === 'proposal'
                  ? 'Confirm Proposal Submitted'
                  : 'Confirm Closed Won'}
          </button>
        </>
      }
    >
      <div className="space-y-3.5">
        <div
          className="rounded-xl px-3.5 py-2.5 text-[12px] flex items-start gap-2.5"
          style={{
            background: target.stage === 'lost' ? 'var(--danger-soft)' : 'var(--brand-soft)',
            color: 'var(--ink)',
            border: '1px solid var(--line)',
          }}
        >
          <Lock size={14} className="shrink-0 mt-0.5" style={{ color: target.stage === 'lost' ? 'var(--danger)' : 'var(--brand)' }} />
          <div>
            <div className="font-semibold">
              Controlled stage gate · {stageMeta?.label} ({stageMeta?.probability}%)
            </div>
            <div className="muted mt-0.5">{stageMeta?.exitCriteria}</div>
          </div>
        </div>

        {target.stage === 'proposal' ? (
          <>
            {target.hasLinkedQuotation ? (
              <div className="rounded-lg px-3 py-2 text-[12px] flex items-center gap-2" style={{ background: 'var(--success-soft)', color: 'var(--ink)' }}>
                <FileCheck2 size={14} style={{ color: 'var(--success)' }} />
                Linked commercial quotation already detected on this opportunity. You may also attach/add a proposal reference below.
              </div>
            ) : null}
            <div>
              <label className="label">
                Proposal / Quotation Document Reference {!target.hasLinkedQuotation ? <span style={{ color: 'var(--danger)' }}>*</span> : null}
              </label>
              <input
                className="input"
                value={proposalDocRef}
                onChange={(e) => setProposalDocRef(e.target.value)}
                placeholder="e.g. PROP-2026-041 or QTN-2026-009"
                autoFocus
              />
            </div>
            <div>
              <label className="label">Upload Proposal / SOW Document (optional if ref given)</label>
              <label
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-dashed cursor-pointer text-[12.5px]"
                style={{ borderColor: 'var(--line-strong)', background: 'var(--surface-2)' }}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <FileUp size={14} />
                  {proposalDocName ? proposalDocName : 'Choose PDF, DOCX, or XLSX proposal file…'}
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setProposalDocName(f.name);
                    if (f.size <= 2_000_000) {
                      const url = await readFileAsDataUrl(f);
                      setProposalDocUrl(url);
                    }
                  }}
                />
                <span className="text-[11px] muted shrink-0">Browse</span>
              </label>
            </div>
          </>
        ) : null}

        {target.stage === 'won' ? (
          <>
            <div>
              <label className="label">Closure Confirmation Type <span style={{ color: 'var(--danger)' }}>*</span></label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setClosureDocType('purchase_order')}
                  className="px-3 py-2 rounded-xl border text-left text-[12.5px] font-medium transition-colors"
                  style={{
                    background: closureDocType === 'purchase_order' ? 'var(--brand)' : 'var(--surface-2)',
                    color: closureDocType === 'purchase_order' ? '#ffffff' : 'var(--ink)',
                    borderColor: closureDocType === 'purchase_order' ? 'var(--brand)' : 'var(--line)',
                  }}
                >
                  Purchase Order (PO)
                </button>
                <button
                  type="button"
                  onClick={() => setClosureDocType('signed_agreement')}
                  className="px-3 py-2 rounded-xl border text-left text-[12.5px] font-medium transition-colors"
                  style={{
                    background: closureDocType === 'signed_agreement' ? 'var(--brand)' : 'var(--surface-2)',
                    color: closureDocType === 'signed_agreement' ? '#ffffff' : 'var(--ink)',
                    borderColor: closureDocType === 'signed_agreement' ? 'var(--brand)' : 'var(--line)',
                  }}
                >
                  Signed Agreement / MSA
                </button>
              </div>
            </div>

            {closureDocType === 'purchase_order' ? (
              <div>
                <label className="label">
                  Purchase Order (PO) Reference <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <input
                  className="input"
                  value={poReference}
                  onChange={(e) => setPoReference(e.target.value)}
                  placeholder="e.g. PO-ACME-2026-104"
                  autoFocus
                />
              </div>
            ) : (
              <div>
                <label className="label">
                  Signed Agreement Reference <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <input
                  className="input"
                  value={signedAgreementRef}
                  onChange={(e) => setSignedAgreementRef(e.target.value)}
                  placeholder="e.g. MSA-SIGNED-2026-019"
                  autoFocus
                />
              </div>
            )}

            <div>
              <label className="label">Upload Signed PO / Agreement Copy (optional if ref entered)</label>
              <label
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-dashed cursor-pointer text-[12.5px]"
                style={{ borderColor: 'var(--line-strong)', background: 'var(--surface-2)' }}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <FileUp size={14} />
                  {closureDocName ? closureDocName : 'Choose signed PO / contract PDF…'}
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setClosureDocName(f.name);
                    if (f.size <= 2_000_000) {
                      const url = await readFileAsDataUrl(f);
                      setClosureDocUrl(url);
                    }
                  }}
                />
                <span className="text-[11px] muted shrink-0">Browse</span>
              </label>
            </div>
            <div className="hint">
              Confirming Closed Won locks the deal at 100% probability and automatically creates/links the Customer Account.
            </div>
          </>
        ) : null}

        {target.stage === 'lost' ? (
          <div>
            <label className="label">Lost reason <span style={{ color: 'var(--danger)' }}>*</span></label>
            <textarea
              className="textarea"
              rows={3}
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              placeholder="e.g. Selected SAP Business One, budget frozen, or project deferred indefinitely…"
              autoFocus
            />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
