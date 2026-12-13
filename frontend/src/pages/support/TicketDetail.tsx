import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, Lock, MessageSquare, RotateCcw } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';
import { fmtDateTime, relative, titleCase } from '@/lib/format';

export default function TicketDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [comment, setComment] = useState('');
  const [internal, setInternal] = useState(false);
  const [resolution, setResolution] = useState('');
  const [csat, setCsat] = useState('');
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['ticket', id],
    queryFn: () => api<{ data: any }>(`/tickets/${id}`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['ticket', id] });
    qc.invalidateQueries({ queryKey: ['tickets'] });
  };

  const addComment = useMutation({
    mutationFn: () => api(`/tickets/${id}/comments`, { method: 'POST', body: { body: comment, isInternal: internal } }),
    onSuccess: () => { refresh(); setComment(''); push('Comment added'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const resolve = useMutation({
    mutationFn: () =>
      api(`/tickets/${id}/resolve`, {
        method: 'POST',
        body: { resolution, ...(csat ? { csat: Number(csat) } : {}) },
      }),
    onSuccess: () => { refresh(); setResolution(''); setCsat(''); push('Ticket resolved'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const closeTicket = useMutation({
    mutationFn: () => api(`/tickets/${id}/close`, { method: 'POST', body: {} }),
    onSuccess: () => { refresh(); push('Ticket closed'); },
    onError: (e: any) => push(e.message ?? 'Could not close ticket', 'error'),
  });

  const reopenTicket = useMutation({
    mutationFn: () =>
      api(`/tickets/${id}/reopen`, {
        method: 'POST',
        body: { reason: reopenReason.trim() || 'Reopened for follow-up' },
      }),
    onSuccess: () => {
      refresh();
      setReopenOpen(false);
      setReopenReason('');
      push('Ticket reopened');
    },
    onError: (e: any) => push(e.message ?? 'Could not reopen ticket', 'error'),
  });

  if (isLoading) return <Spinner />;
  if (error || !data?.data) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Ticket could not be loaded</div>
        <div className="text-[13px] muted mt-1">{(error as any)?.message ?? 'This ticket was not found in the active workspace.'}</div>
        <div className="mt-4"><Link to="/tickets" className="btn btn-sm"><ArrowLeft size={13} /> Back to support</Link></div>
      </div>
    );
  }
  const t = data.data;
  const comments: any[] = Array.isArray(t.comments) ? t.comments : [];
  const ageHours = Math.round((Date.now() - new Date(t.created_at).getTime()) / 3600000);

  return (
    <div>
      <div className="page-head">
        <div>
          <Link to="/tickets" className="breadcrumb"><ArrowLeft size={12} /> Support</Link>
          <h1 className="page-title">{t.subject}</h1>
          <p className="page-sub">
            {t.code} · {t.account_name ?? 'No account'} · raised {fmtDateTime(t.created_at)} ({ageHours}h ago)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge value={t.priority} />
          <Badge value={t.status} />
          <Badge value={t.billing_type} />
          {t.sla_breached ? <span className="badge badge-danger">SLA breached</span> : <span className="badge badge-success">Within SLA</span>}
          {can('tickets:write') && t.status !== 'closed' ? (
            <button
              type="button"
              className="btn btn-sm"
              disabled={closeTicket.isPending}
              onClick={() => closeTicket.mutate()}
            >
              <Lock size={13} /> Close ticket
            </button>
          ) : null}
          {can('tickets:write') && ['resolved', 'closed'].includes(t.status) ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setReopenOpen(true)}
            >
              <RotateCcw size={13} /> Reopen
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-3.5 items-start">
        <div className="card min-w-0">
          <div className="p-4" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="text-[12px] uppercase tracking-wider muted mb-2">Description</div>
            <p className="text-[13.5px] leading-relaxed">{t.description ?? 'No description supplied.'}</p>
          </div>

          <div className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <MessageSquare size={15} style={{ color: 'var(--ink-muted)' }} />
              <div className="text-[13.5px] font-semibold">Conversation</div>
              <span className="text-[12px] muted">({comments.length})</span>
            </div>
            <div className="space-y-3">
              {comments.map((c: any) => (
                <div key={c.id} className="rounded-lg p-3"
                     style={{ background: c.is_internal ? 'var(--warning-soft)' : 'var(--surface-2)', border: '1px solid var(--line)' }}>
                  <div className="flex items-center gap-2 text-[11.5px] muted">
                    <span className="font-medium" style={{ color: 'var(--ink)' }}>{c.author_name ?? 'System'}</span>
                    <span>·</span>
                    <span>{fmtDateTime(c.created_at)}</span>
                    {c.is_internal ? <span className="badge badge-warning">Internal</span> : null}
                  </div>
                  <div className="text-[13px] mt-1.5">{c.body}</div>
                </div>
              ))}
              {!comments.length ? <div className="text-[13px] muted">No replies yet.</div> : null}
            </div>

            {can('tickets:write') ? (
              <div className="mt-4">
                <textarea
                  className="textarea"
                  placeholder="Add a reply or internal note…"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
                <div className="flex items-center gap-3 mt-2">
                  <label className="flex items-center gap-1.5 text-[12.5px] muted">
                    <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} style={{ accentColor: 'var(--brand)' }} />
                    Internal note
                  </label>
                  <button className="btn btn-primary btn-sm ml-auto" disabled={!comment || addComment.isPending} onClick={() => addComment.mutate()}>
                    {addComment.isPending ? 'Posting…' : 'Post reply'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="space-y-4">
          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-3">SLA</div>
            <dl className="kv" style={{ gridTemplateColumns: '130px 1fr' }}>
              <dt>Response target</dt><dd>{t.sla_response_mins} min</dd>
              <dt>Resolve target</dt><dd>{Math.round(t.sla_resolve_mins / 60)} h</dd>
              <dt>First response</dt><dd>{t.first_response_at ? fmtDateTime(t.first_response_at) : 'Pending'}</dd>
              <dt>Resolved</dt><dd>{t.resolved_at ? fmtDateTime(t.resolved_at) : '—'}</dd>
            </dl>
            <div className="mt-3 flex items-center gap-2 text-[12px] muted">
              <Clock size={13} /> Age {ageHours}h · {relative(t.created_at)}
            </div>
          </div>

          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-3">Context</div>
            <dl className="kv" style={{ gridTemplateColumns: '110px 1fr' }}>
              <dt>Account</dt><dd>{t.account_name ?? '—'}</dd>
              <dt>Contact</dt><dd>{t.contact_name ?? '—'}</dd>
              <dt>Owner</dt><dd>{t.owner_name ?? 'Unassigned'}</dd>
              <dt>Category</dt><dd>{titleCase(t.category)}</dd>
              <dt>Billing</dt><dd>{titleCase(t.billing_type)}</dd>
              <dt>CSAT</dt><dd>{t.csat ?? '—'}</dd>
            </dl>
          </div>

          {['open', 'in_progress', 'pending_customer', 'reopened'].includes(t.status) && can('tickets:write') ? (
            <div className="card card-pad">
              <div className="text-[13px] font-semibold mb-2">Resolve</div>
              <textarea className="textarea" placeholder="Resolution summary (visible to the customer)" value={resolution} onChange={(e) => setResolution(e.target.value)} />
              <div className="mt-2">
                <label className="label" htmlFor="ticket-csat">Customer CSAT (optional)</label>
                <select id="ticket-csat" className="select" value={csat} onChange={(e) => setCsat(e.target.value)}>
                  <option value="">Not recorded</option>
                  <option value="5">5 — Very satisfied</option>
                  <option value="4">4 — Satisfied</option>
                  <option value="3">3 — Neutral</option>
                  <option value="2">2 — Dissatisfied</option>
                  <option value="1">1 — Very dissatisfied</option>
                </select>
              </div>
              <button className="btn btn-primary btn-sm w-full mt-2.5" disabled={!resolution || resolve.isPending} onClick={() => resolve.mutate()}>
                <CheckCircle2 size={14} /> {resolve.isPending ? 'Resolving…' : 'Mark resolved'}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {id ? (
        <div className="mt-4">
          <RecordTimeline entity="tickets" recordId={id} />
        </div>
      ) : null}

      <Modal
        open={reopenOpen}
        title={`Reopen ticket ${t.code}`}
        onClose={() => !reopenTicket.isPending && setReopenOpen(false)}
        width={420}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={reopenTicket.isPending} onClick={() => setReopenOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={reopenTicket.isPending}
              onClick={() => reopenTicket.mutate()}
            >
              {reopenTicket.isPending ? 'Reopening…' : 'Reopen ticket'}
            </button>
          </>
        }
      >
        <div>
          <label className="label">Reason for reopening</label>
          <textarea
            className="textarea"
            rows={3}
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="Issue re-occurred in production after deployment…"
          />
        </div>
      </Modal>
    </div>
  );
}
