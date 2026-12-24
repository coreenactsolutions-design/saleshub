import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Modal } from '@/components/ui/Primitives';

interface DiffItem {
  field: string;
  previous?: string | number | boolean | null;
  updated?: string | number | boolean | null;
}

interface ReasonConfirmModalProps {
  open: boolean;
  title?: string;
  masterLabel: string;
  actionLabel: string;
  diffs?: DiffItem[];
  note?: string;
  confirmLabel?: string;
  confirmTone?: 'primary' | 'danger';
  loading?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

export function ReasonConfirmModal({
  open,
  title = 'Master Change Authorization',
  masterLabel,
  actionLabel,
  diffs = [],
  note,
  confirmLabel = 'Submit Change',
  confirmTone = 'primary',
  loading,
  onClose,
  onConfirm,
}: ReasonConfirmModalProps) {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) {
      setReason('');
      setErr('');
    }
  }, [open]);

  const submit = () => {
    const clean = reason.trim();
    if (clean.length < 3) {
      setErr('Please enter a mandatory reason (at least 3 characters).');
      return;
    }
    setErr('');
    onConfirm(clean);
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      width={540}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={loading}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn btn-sm ${confirmTone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            disabled={loading}
            onClick={submit}
          >
            {loading ? 'Submitting…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 alt-cards">
          <div className="card p-3">
            <div className="text-[11px] uppercase tracking-wider muted">Master</div>
            <div className="font-semibold text-[13.5px] mt-0.5">{masterLabel}</div>
          </div>
          <div className="card p-3">
            <div className="text-[11px] uppercase tracking-wider muted">Action</div>
            <div className="font-semibold text-[13.5px] mt-0.5 capitalize">{actionLabel.replace(/_/g, ' ')}</div>
          </div>
        </div>

        {note && (
          <div
            className="flex items-start gap-2 rounded-lg p-3 text-[12.5px] border"
            style={{ background: 'var(--warning-soft)', borderColor: 'var(--warning)', color: 'var(--ink)' }}
          >
            <ShieldAlert size={15} className="shrink-0 mt-0.5" color="var(--warning)" />
            <span>{note}</span>
          </div>
        )}

        {diffs.length > 0 && (
          <div className="table-wrap">
            <table className="data text-[12.5px]">
              <thead>
                <tr>
                  <th>Changed Field</th>
                  <th>Previous Value</th>
                  <th>Updated Value</th>
                </tr>
              </thead>
              <tbody>
                {diffs.map((d) => (
                  <tr key={d.field}>
                    <td className="font-medium">{d.field}</td>
                    <td className="muted font-mono">{d.previous === null || d.previous === undefined || d.previous === '' ? '—' : String(d.previous)}</td>
                    <td className="font-semibold font-mono" style={{ color: 'var(--brand)' }}>
                      {d.updated === null || d.updated === undefined || d.updated === '' ? '—' : String(d.updated)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div>
          <label className="field-label">
            Reason for Modification <span style={{ color: 'var(--danger)' }}>*</span>
          </label>
          <textarea
            className="input"
            rows={3}
            autoFocus
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (err) setErr('');
            }}
            placeholder="Enter a clear reason for this change (recorded in immutable audit history)…"
          />
          {err && <div className="text-[12px] mt-1" style={{ color: 'var(--danger)' }}>{err}</div>}
        </div>
      </div>
    </Modal>
  );
}
