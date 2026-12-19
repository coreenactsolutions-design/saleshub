import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Calendar, MessageSquarePlus, PanelRightOpen, RotateCcw, Send } from 'lucide-react';
import { api } from '@/lib/api';
import { ACTIVITY_STATUS_OPTIONS, opportunityStageLabel } from '@/lib/erpPipeline';
import { Badge, Modal, useToast } from '@/components/ui/Primitives';
import { fmtDateTime, inrShort } from '@/lib/format';

interface OpportunityRemarkModalProps {
  opportunity: any | null;
  onClose: () => void;
  onSaved?: (updated: any) => void;
  onOpenDetail?: (opportunity: any) => void;
}

const REMARK_TYPES = [
  { value: 'note', label: 'Remark / Note' },
  { value: 'call', label: 'Call Update' },
  { value: 'meeting', label: 'Meeting Update' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'demo', label: 'Demo Feedback' },
] as const;

export function OpportunityRemarkModal({
  opportunity,
  onClose,
  onSaved,
  onOpenDetail,
}: OpportunityRemarkModalProps) {
  const { push } = useToast();
  const qc = useQueryClient();

  const [remark, setRemark] = useState('');
  const [type, setType] = useState<string>('note');
  const [activityStatus, setActivityStatus] = useState<string>('follow_up_pending');
  const [nextFollowUp, setNextFollowUp] = useState<string>('');

  const currentRemark = String(opportunity?.latest_remark ?? opportunity?.remarks ?? '').trim();
  const currentRemarkAt = opportunity?.latest_remark_at ?? opportunity?.remarks_updated_at ?? null;
  const isClosed = Boolean(opportunity && ['won', 'lost'].includes(opportunity.stage));

  useEffect(() => {
    if (!opportunity) return;
    setRemark('');
    setType('note');
    setActivityStatus(opportunity.activity_status ?? 'follow_up_pending');
    setNextFollowUp(opportunity.next_follow_up ? String(opportunity.next_follow_up).slice(0, 10) : '');
  }, [opportunity?.id, opportunity?.activity_status, opportunity?.next_follow_up]);

  const saveRemark = useMutation({
    mutationFn: () =>
      api<{ data: any }>(`/opportunities/${opportunity.id}/remark`, {
        method: 'PATCH',
        body: {
          remark: remark.trim(),
          type,
          ...(!isClosed ? { activityStatus } : {}),
          ...(!isClosed ? { nextFollowUp: nextFollowUp || null } : {}),
        },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['record-timeline', 'opportunities', opportunity?.id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
      push('Remark updated and logged to timeline');
      onSaved?.(res?.data);
      onClose();
    },
    onError: (err: any) => push(err?.message ?? 'Could not update remark', 'error'),
  });

  const handleSubmit = () => {
    if (!opportunity?.id || !remark.trim() || saveRemark.isPending) return;
    saveRemark.mutate();
  };

  return (
    <Modal
      open={Boolean(opportunity)}
      title={`Update Remark · ${opportunity?.name ?? 'Opportunity'}`}
      onClose={() => !saveRemark.isPending && onClose()}
      width={540}
      footer={
        <div className="w-full flex items-center justify-between gap-2 flex-wrap">
          <div>
            {onOpenDetail && opportunity ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={saveRemark.isPending}
                onClick={() => {
                  const target = opportunity;
                  onClose();
                  onOpenDetail(target);
                }}
              >
                <PanelRightOpen size={13} /> Open full details
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-sm"
              disabled={saveRemark.isPending}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!remark.trim() || saveRemark.isPending}
              onClick={handleSubmit}
            >
              <Send size={13} /> {saveRemark.isPending ? 'Saving…' : 'Save remark'}
            </button>
          </div>
        </div>
      }
    >
      {opportunity ? (
        <div className="space-y-3.5">
          {/* Deal context strip */}
          <div
            className="rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap text-[12px]"
            style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
          >
            <div className="min-w-0">
              <div className="font-semibold truncate" style={{ color: 'var(--ink)' }}>
                {opportunity.account_name ?? opportunity.prospect_name ?? opportunity.name}
              </div>
              <div className="muted flex items-center gap-1.5 flex-wrap mt-0.5">
                {opportunity.code ? <span className="mono">{opportunity.code}</span> : null}
                <span>·</span>
                <span className="mono font-medium">{inrShort(opportunity.amount)}</span>
                {opportunity.owner_name ? (
                  <>
                    <span>·</span>
                    <span>{opportunity.owner_name}</span>
                  </>
                ) : null}
              </div>
            </div>
            <Badge value={opportunity.stage} label={opportunityStageLabel(opportunity.stage, true)} />
          </div>

          {/* Previous / latest remark preview */}
          {currentRemark ? (
            <div
              className="rounded-xl px-3 py-2.5 space-y-1"
              style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] uppercase tracking-wider font-semibold muted">
                  Latest saved remark
                </span>
                <div className="flex items-center gap-2">
                  {currentRemarkAt ? (
                    <span className="text-[11px] muted mono">{fmtDateTime(currentRemarkAt)}</span>
                  ) : null}
                  <button
                    type="button"
                    className="text-[11.5px] font-medium inline-flex items-center gap-1 hover:underline"
                    style={{ color: 'var(--brand)' }}
                    onClick={() => setRemark(currentRemark)}
                  >
                    <RotateCcw size={11} /> Edit current
                  </button>
                </div>
              </div>
              <p className="text-[12.5px] whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                {currentRemark}
              </p>
            </div>
          ) : null}

          {/* New / updated remark input */}
          <div>
            <label className="label flex items-center gap-1.5" htmlFor="opp-quick-remark">
              <MessageSquarePlus size={13} style={{ color: 'var(--brand)' }} />
              Remark / latest update <span style={{ color: 'var(--danger)' }}>*</span>
            </label>
            <textarea
              id="opp-quick-remark"
              className="textarea"
              rows={4}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="e.g. Spoke with CFO — commercial proposal approved in principle, PO expected by Friday…"
              autoFocus
            />
            <div className="hint">
              Saved directly on this opportunity and logged to its Timeline (Ctrl/Cmd + Enter to save).
            </div>
          </div>

          {/* Optional quick status & follow-up controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="label" htmlFor="opp-remark-type">Update type</label>
              <select
                id="opp-remark-type"
                className="select h-9 text-[12.5px]"
                value={type}
                onChange={(e) => setType(e.target.value)}
              >
                {REMARK_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            {!isClosed ? (
              <>
                <div>
                  <label className="label" htmlFor="opp-remark-activity">Activity status</label>
                  <select
                    id="opp-remark-activity"
                    className="select h-9 text-[12.5px]"
                    value={activityStatus}
                    onChange={(e) => setActivityStatus(e.target.value)}
                  >
                    {ACTIVITY_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label flex items-center gap-1" htmlFor="opp-remark-followup">
                    <Calendar size={11} /> Next follow-up
                  </label>
                  <input
                    id="opp-remark-followup"
                    type="date"
                    className="input h-9 text-[12.5px]"
                    value={nextFollowUp}
                    onChange={(e) => setNextFollowUp(e.target.value)}
                  />
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
