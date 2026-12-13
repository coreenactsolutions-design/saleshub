import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, ExternalLink, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDateTime, inr, titleCase } from '@/lib/format';

const ACTION_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  approve: { label: 'Approval', cls: 'badge badge-info' },
  edit: { label: 'Edit request', cls: 'badge badge-brand' },
  reverse: { label: 'Reverse request', cls: 'badge badge-warning' },
  delete: { label: 'Delete request', cls: 'badge badge-danger' },
};

function entityUrl(a: any): string | null {
  if (!a?.entity_id) return null;
  if (a.status === 'approved' && a.action_type === 'delete') return null;
  if (a.entity === 'quotations') return `/quotations/${a.entity_id}`;
  if (a.entity === 'invoices') return `/invoices/${a.entity_id}`;
  return null;
}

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
      qc.invalidateQueries({ queryKey: ['quotation'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['invoice'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setReject(null);
      setComment('');
      push('Decision recorded');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const canDecideItem = (a: any) => {
    if (!can('approvals:approve')) return false;
    const act = a.action_type || 'approve';
    if (a.entity === 'quotations') {
      if (act === 'reverse') return can('quotations:reverse') || can('quotations:approve');
      if (act === 'delete') return can('quotations:delete') || can('quotations:approve');
      return can('quotations:approve');
    }
    if (a.entity === 'invoices') {
      if (act === 'reverse') return can('invoices:reverse') || can('invoices:approve');
      if (act === 'delete') return can('invoices:delete') || can('invoices:approve');
      return can('invoices:approve');
    }
    return true;
  };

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
        <span className="badge badge-brand">Commercial & finance controls</span>
      </div>

      <div className="space-y-3">
        {pending.map((a) => {
          const actMeta = ACTION_BADGE_MAP[a.action_type || 'approve'] ?? {
            label: titleCase(a.action_type || 'approve'),
            cls: 'badge badge-info',
          };
          const payload = a.payload && typeof a.payload === 'object' ? a.payload : {};
          const link = entityUrl(a);
          const allowed = canDecideItem(a);
          const changeFields =
            payload.changes && typeof payload.changes === 'object'
              ? Object.keys(payload.changes).filter((k) => payload.changes[k] !== undefined)
              : [];

          return (
            <div key={a.id} className="card card-pad">
              <div className="flex items-start gap-4 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="badge badge-warning">Pending</span>
                    <span className={actMeta.cls}>{actMeta.label}</span>
                    <span className="text-[11.5px] muted uppercase tracking-wider">{a.entity}</span>
                    {a.entity_code ? <span className="mono text-[12px] muted">{a.entity_code}</span> : null}
                    {link ? (
                      <Link to={link} className="inline-flex items-center gap-1 text-[12px] font-medium underline">
                        Open record <ExternalLink size={11} />
                      </Link>
                    ) : null}
                  </div>
                  <div className="text-[14.5px] font-semibold mt-1.5">{a.title}</div>
                  {payload.reason ? (
                    <div className="text-[12.5px] mt-1">
                      <span className="muted">Reason:</span> {payload.reason}
                    </div>
                  ) : null}
                  {changeFields.length > 0 ? (
                    <div className="text-[11.5px] muted mt-0.5">
                      Proposed changes: {changeFields.join(', ')}
                      {Array.isArray(payload.changes?.items) ? ` (${payload.changes.items.length} line item(s))` : ''}
                    </div>
                  ) : null}
                  <div className="text-[12px] muted mt-1">
                    Requested by {a.requested_by_name ?? '—'} · {fmtDateTime(a.created_at)} · approver {a.approver_name ?? 'unassigned'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="kpi-value mono" style={{ fontSize: 20 }}>{inr(a.amount)}</div>
                  <div className="text-[11px] muted">stage {a.stage}</div>
                </div>
                {allowed ? (
                  <div className="flex gap-2">
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ id: a.id, decision: 'approved' })}
                    >
                      <Check size={14} /> Approve
                    </button>
                    <button
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      disabled={decide.isPending}
                      onClick={() => { setReject(a); setComment(''); }}
                    >
                      <X size={14} /> Reject
                    </button>
                  </div>
                ) : (
                  <span className="text-[11.5px] muted">Requires {a.entity === 'invoices' ? 'Finance' : 'Sales'} approval rights</span>
                )}
              </div>
            </div>
          );
        })}
        {!pending.length ? (
          <div className="card empty">
            <div className="serif text-[22px]">No approvals pending</div>
            <div className="text-[13px] mt-1">Quotation & invoice approvals, edits, reversals, and deletion requests will appear here.</div>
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
              <tr><th>Request</th><th>Action</th><th>Entity</th><th className="text-right">Amount</th><th>Status</th><th>Decided</th><th>By</th></tr>
            </thead>
            <tbody>
              {decided.map((a) => {
                const actMeta = ACTION_BADGE_MAP[a.action_type || 'approve'] ?? {
                  label: titleCase(a.action_type || 'approve'),
                  cls: 'badge',
                };
                const link = entityUrl(a);
                return (
                  <tr key={a.id} style={{ cursor: 'default' }}>
                    <td className="cell-strong">
                      <div>{a.title}</div>
                      {a.comments ? <div className="text-[11.5px] muted font-normal">{a.comments}</div> : null}
                    </td>
                    <td><span className={actMeta.cls}>{actMeta.label}</span></td>
                    <td className="muted">
                      {link ? <Link to={link} className="mono underline">{a.entity_code ?? a.entity}</Link> : (a.entity_code ?? a.entity)}
                    </td>
                    <td className="num">{inr(a.amount)}</td>
                    <td><Badge value={a.status} /></td>
                    <td className="muted">{a.decided_at ? fmtDateTime(a.decided_at) : '—'}</td>
                    <td className="muted">{a.approver_name ?? '—'}</td>
                  </tr>
                );
              })}
              {!decided.length ? <tr><td colSpan={7} className="text-center muted py-6">No decisions yet.</td></tr> : null}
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
            <button
              className="btn btn-danger btn-sm"
              disabled={!comment.trim() || decide.isPending}
              onClick={() => decide.mutate({ id: reject.id, decision: 'rejected', comments: comment.trim() })}
            >
              Reject
            </button>
          </>
        }
      >
        <p className="text-[13px] muted mb-2">{reject?.title}</p>
        <textarea
          className="textarea"
          placeholder="Reason for rejection (shared with the requester)"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </Modal>
    </div>
  );
}
