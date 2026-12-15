import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock, ExternalLink, RefreshCw, Settings2, UserCheck, X } from 'lucide-react';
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
  const { me, can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [reject, setReject] = useState<any | null>(null);
  const [comment, setComment] = useState('');
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    level2MinDiscountPct: 15,
    level2MinTotal: 1500000,
    reminderAfterHours: 12,
    escalateAfterHours: 24,
  });

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['approvals'],
    queryFn: () => api<{ data: any[] }>('/approvals'),
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const isPlatformAdmin = Boolean(me?.user?.is_platform_admin);
  const { data: regRes, refetch: refetchRegs, isFetching: fetchingRegs } = useQuery({
    queryKey: ['admin-registrations'],
    enabled: isPlatformAdmin,
    queryFn: () => api<{ data: any[]; meta: { pendingCount: number } }>('/admin/registrations'),
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const { data: policyRes } = useQuery({
    queryKey: ['quotation-approval-policy'],
    enabled: can('quotations:read'),
    queryFn: () => api<{ data: typeof policyForm }>('/quotations/approval-policy'),
  });

  useEffect(() => {
    if (policyRes?.data) {
      setPolicyForm({
        level2MinDiscountPct: Number(policyRes.data.level2MinDiscountPct ?? 15),
        level2MinTotal: Number(policyRes.data.level2MinTotal ?? 1500000),
        reminderAfterHours: Number(policyRes.data.reminderAfterHours ?? 12),
        escalateAfterHours: Number(policyRes.data.escalateAfterHours ?? 24),
      });
    }
  }, [policyRes]);

  const decide = useMutation({
    mutationFn: ({ id, decision, comments }: { id: string; decision: string; comments?: string }) =>
      api<{ data: any; execution?: any }>(`/approvals/${id}/decide`, { method: 'POST', body: { decision, comments } }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['quotations'] });
      qc.invalidateQueries({ queryKey: ['quotation'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['invoice'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setReject(null);
      setComment('');
      if (res?.execution?.awaiting_next_level) {
        const curLevel = Number(res.execution.current_level ?? 2);
        const totalLevels = Number(res.execution.total_levels ?? 2);
        const nextName = res.execution.next_approver ? ` (${res.execution.next_approver})` : '';
        push(`Level ${curLevel - 1} approved — routed to Level ${curLevel}/${totalLevels}${nextName}`);
      } else {
        push('Decision recorded');
      }
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const runEscalations = useMutation({
    mutationFn: () => api<{ data: { reminded: number; escalated: number } }>('/approvals/run-escalations', { method: 'POST' }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['approvals'] });
      const { reminded = 0, escalated = 0 } = res?.data ?? {};
      push(`SLA check complete: ${reminded} reminder(s), ${escalated} escalation(s)`);
    },
    onError: (e: any) => push(e.message ?? 'Could not run escalation check', 'error'),
  });

  const savePolicy = useMutation({
    mutationFn: () => api('/quotations/approval-policy', { method: 'PUT', body: policyForm }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['quotation-approval-policy'] });
      setPolicyOpen(false);
      push('Quotation approval rules saved');
    },
    onError: (e: any) => push(e.message ?? 'Could not update approval policy', 'error'),
  });

  const canDecideItem = (a: any) => {
    if (!can('approvals:approve')) return false;
    if (me?.user?.id && a.requested_by === me.user.id) return false;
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
  const pendingRegistrations = isPlatformAdmin
    ? (regRes?.data ?? []).filter((r) => r.status === 'pending')
    : [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Approvals</h1>
          <p className="page-sub">
            {pending.length} commercial request(s) waiting
            {isPlatformAdmin ? ` · ${pendingRegistrations.length} trial/demo signup(s) waiting` : ''}
            {` · ${decided.length} decided`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-sm"
            disabled={isFetching || fetchingRegs}
            onClick={() => {
              void refetch();
              if (isPlatformAdmin) void refetchRegs();
            }}
          >
            <RefreshCw size={13} className={isFetching || fetchingRegs ? 'animate-spin' : ''} /> Refresh
          </button>
          {isPlatformAdmin ? (
            <Link to="/admin/registrations" className="btn btn-sm">
              <UserCheck size={13} /> Trial &amp; Demo Approvals
              {pendingRegistrations.length > 0 ? (
                <span
                  className="ml-1 px-1.5 py-0.5 rounded-full text-[10.5px] font-bold"
                  style={{ background: 'var(--danger)', color: '#fff' }}
                >
                  {pendingRegistrations.length}
                </span>
              ) : null}
            </Link>
          ) : null}
          {can('approvals:approve') ? (
            <button
              type="button"
              className="btn btn-sm"
              disabled={runEscalations.isPending}
              onClick={() => runEscalations.mutate()}
            >
              <Clock size={13} /> {runEscalations.isPending ? 'Checking SLA…' : 'Check SLA escalations'}
            </button>
          ) : null}
          {can('quotations:approve') ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setPolicyOpen(true)}
            >
              <Settings2 size={13} /> Approval rules
            </button>
          ) : null}
          <span className="badge badge-brand">Commercial &amp; finance controls</span>
        </div>
      </div>

      {isPlatformAdmin && pendingRegistrations.length > 0 ? (
        <div className="mb-6 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <UserCheck size={16} style={{ color: 'var(--brand)' }} />
              <h2 className="text-[15px] font-semibold">
                Pending Trial &amp; Demo Requests ({pendingRegistrations.length})
              </h2>
            </div>
            <Link
              to="/admin/registrations"
              className="inline-flex items-center gap-1 text-[12.5px] font-semibold"
              style={{ color: 'var(--brand)' }}
            >
              Open full review queue <ArrowRight size={13} />
            </Link>
          </div>
          {pendingRegistrations.map((reg) => (
            <div key={reg.id} className="card card-pad">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="badge badge-warning">Pending Approval</span>
                    <span className="badge badge-brand">
                      {titleCase(reg.requested_plan || 'growth')} · {titleCase(reg.billing_cycle || 'annual')}
                    </span>
                    <span className="text-[11.5px] muted uppercase tracking-wider">Trial / Demo Signup</span>
                  </div>
                  <div className="text-[14.5px] font-semibold mt-1.5">
                    {reg.full_name} · {reg.company_name}
                  </div>
                  <div className="text-[12px] muted mt-1 flex items-center gap-2 flex-wrap">
                    <span className="mono">{reg.email}</span>
                    {reg.phone ? <span className="mono">· {reg.phone}</span> : null}
                    <span>· {reg.focus_area ?? 'Trial / Demo'}</span>
                    <span>· Submitted {fmtDateTime(reg.created_at)}</span>
                  </div>
                </div>
                <Link to="/admin/registrations" className="btn btn-primary btn-sm shrink-0">
                  Review &amp; Approve <ArrowRight size={13} />
                </Link>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="space-y-3">
        {pending.map((a) => {
          const actMeta = ACTION_BADGE_MAP[a.action_type || 'approve'] ?? {
            label: titleCase(a.action_type || 'approve'),
            cls: 'badge badge-info',
          };
          const payload = a.payload && typeof a.payload === 'object' ? a.payload : {};
          const ruleSnapshot = a.rule_snapshot && typeof a.rule_snapshot === 'object' ? a.rule_snapshot : {};
          const triggers: string[] = Array.isArray(ruleSnapshot.triggers) ? ruleSnapshot.triggers : [];
          const link = entityUrl(a);
          const isSelfReq = Boolean(me?.user?.id && a.requested_by === me.user.id);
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
                    <span className="badge badge-info">Level {a.level ?? 1}/{a.total_levels ?? 1}</span>
                    {a.delegated_from_name ? (
                      <span className="badge badge-brand">Delegated from {a.delegated_from_name}</span>
                    ) : null}
                    {a.escalated_at ? <span className="badge badge-danger">Escalated</span> : null}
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
                  {triggers.length > 0 ? (
                    <div className="text-[11.5px] muted mt-0.5">
                      Triggers: {triggers.join(' · ')}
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
                    {a.escalate_after ? ` · SLA ${fmtDateTime(a.escalate_after)}` : ''}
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
                ) : isSelfReq ? (
                  <span className="text-[11.5px] font-medium" style={{ color: 'var(--warning)' }}>
                    Self-approval blocked (requires peer)
                  </span>
                ) : (
                  <span className="text-[11.5px] muted">Requires {a.entity === 'invoices' ? 'Finance' : 'Sales'} approval rights</span>
                )}
              </div>
            </div>
          );
        })}
        {!pending.length ? (
          <div className="card empty">
            <div className="serif text-[22px]">
              {pendingRegistrations.length > 0 ? 'No commercial approvals pending' : 'No approvals pending'}
            </div>
            <div className="text-[13px] mt-1">Quotation &amp; invoice approvals, edits, reversals, and deletion requests will appear here.</div>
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

      <Modal
        open={policyOpen}
        title="Quotation Approval Rules & Escalation SLA"
        onClose={() => !savePolicy.isPending && setPolicyOpen(false)}
        width={500}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={savePolicy.isPending} onClick={() => setPolicyOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={savePolicy.isPending}
              onClick={() => savePolicy.mutate()}
            >
              {savePolicy.isPending ? 'Saving…' : 'Save rules'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          <p className="text-[12.5px] muted">
            Configure when quotations escalate from 1-level Manager approval to 2-level Director / Executive sign-off, plus reminder and auto-escalation SLAs. Self-approval is always strictly blocked.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Level 2 Discount Threshold (%)</label>
              <input
                type="number"
                className="input"
                min={0}
                max={100}
                value={policyForm.level2MinDiscountPct}
                onChange={(e) => setPolicyForm((f) => ({ ...f, level2MinDiscountPct: Number(e.target.value) }))}
              />
            </div>
            <div>
              <label className="label">Level 2 Deal Value Threshold (₹)</label>
              <input
                type="number"
                className="input"
                min={0}
                value={policyForm.level2MinTotal}
                onChange={(e) => setPolicyForm((f) => ({ ...f, level2MinTotal: Number(e.target.value) }))}
              />
            </div>
            <div>
              <label className="label">Reminder After (hours)</label>
              <input
                type="number"
                className="input"
                min={1}
                max={168}
                value={policyForm.reminderAfterHours}
                onChange={(e) => setPolicyForm((f) => ({ ...f, reminderAfterHours: Number(e.target.value) }))}
              />
            </div>
            <div>
              <label className="label">Auto-Escalate After (hours)</label>
              <input
                type="number"
                className="input"
                min={1}
                max={336}
                value={policyForm.escalateAfterHours}
                onChange={(e) => setPolicyForm((f) => ({ ...f, escalateAfterHours: Number(e.target.value) }))}
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
