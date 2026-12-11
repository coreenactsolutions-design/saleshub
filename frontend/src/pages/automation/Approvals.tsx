import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDateTime, inr } from '@/lib/format';

export default function Approvals() {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [reject, setReject] = useState<any | null>(null);
  const [comment, setComment] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['approvals'],
    queryFn: () => api<{ data: any[] }>('/approvals'),
  });

  const decide = useMutation({
    mutationFn: ({ id, decision, comments }: { id: string; decision: string; comments?: string }) =>
      api(`/approvals/${id}/decide`, { method: 'POST', body: { decision, comments } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['quotations'] });
      setReject(null);
      setComment('');
      push('Decision recorded');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (isLoading) return <Spinner />;
  const rows = data?.data ?? [];
  const pending = rows.filter((r) => r.status === 'pending');
  const decided = rows.filter((r) => r.status !== 'pending');

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Approvals</h1>
          <p className="page-sub">{pending.length} request(s) waiting · {decided.length} decided</p>
        </div>
        <span className="badge badge-brand">Commercial controls</span>
      </div>

      <div className="space-y-3">
        {pending.map((a) => (
          <div key={a.id} className="card card-pad">
            <div className="flex items-start gap-4 flex-wrap">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="badge badge-warning">Pending</span>
                  <span className="text-[11.5px] muted uppercase tracking-wider">{a.entity}</span>
                  {a.entity_code ? <span className="mono text-[12px] muted">{a.entity_code}</span> : null}
                </div>
                <div className="text-[14.5px] font-semibold mt-1.5">{a.title}</div>
                <div className="text-[12px] muted mt-1">
                  Requested by {a.requested_by_name ?? '—'} · {fmtDateTime(a.created_at)} · approver {a.approver_name ?? 'unassigned'}
                </div>
              </div>
              <div className="text-right">
                <div className="kpi-value mono" style={{ fontSize: 20 }}>{inr(a.amount)}</div>
                <div className="text-[11px] muted">stage {a.stage}</div>
              </div>
              {can('approvals:approve') ? (
                <div className="flex gap-2">
                  <button className="btn btn-primary btn-sm" onClick={() => decide.mutate({ id: a.id, decision: 'approved' })}>
                    <Check size={14} /> Approve
                  </button>
                  <button className="btn btn-sm" style={{ color: 'var(--danger)' }} onClick={() => { setReject(a); setComment(''); }}>
                    <X size={14} /> Reject
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ))}
        {!pending.length ? (
          <div className="card empty">
            <div className="serif text-[22px]">No approvals pending</div>
            <div className="text-[13px] mt-1">Quotations above the threshold will appear here automatically.</div>
          </div>
        ) : null}
      </div>

      <div className="card mt-6">
        <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="text-[14px] font-semibold">Decision history</div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>Request</th><th>Entity</th><th className="text-right">Amount</th><th>Status</th><th>Decided</th><th>By</th></tr>
            </thead>
            <tbody>
              {decided.map((a) => (
                <tr key={a.id} style={{ cursor: 'default' }}>
                  <td className="cell-strong">{a.title}</td>
                  <td className="muted">{a.entity_code ?? a.entity}</td>
                  <td className="num">{inr(a.amount)}</td>
                  <td><Badge value={a.status} /></td>
                  <td className="muted">{a.decided_at ? fmtDateTime(a.decided_at) : '—'}</td>
                  <td className="muted">{a.approver_name ?? '—'}</td>
                </tr>
              ))}
              {!decided.length ? <tr><td colSpan={6} className="text-center muted py-6">No decisions yet.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(reject)}
        title="Reject request"
        onClose={() => setReject(null)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setReject(null)}>Cancel</button>
            <button className="btn btn-danger btn-sm" disabled={!comment}
                    onClick={() => decide.mutate({ id: reject.id, decision: 'rejected', comments: comment })}>
              Reject
            </button>
          </>
        }
      >
        <p className="text-[13px] muted mb-2">{reject?.title}</p>
        <textarea className="textarea" placeholder="Reason for rejection (shared with the requester)" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Modal>
    </div>
  );
}
