import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  GitBranch,
  History,
  Layers,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { inr, relative } from '@/lib/format';
import { Spinner, useToast } from '@/components/ui/Primitives';

export interface WorkspaceTarget {
  entityType: string;
  id: string;
}

const TABS = [
  { key: 'overview', label: 'Overview', icon: <ClipboardList size={13} /> },
  { key: 'details', label: 'Transaction Details', icon: <FileText size={13} /> },
  { key: 'flow', label: 'Process Flow', icon: <GitBranch size={13} /> },
  { key: 'items', label: 'Line Items', icon: <Layers size={13} /> },
  { key: 'related', label: 'Related Records', icon: <Link2 size={13} /> },
  { key: 'docs', label: 'Documents', icon: <FileText size={13} /> },
  { key: 'approvals', label: 'Approvals', icon: <ShieldCheck size={13} /> },
  { key: 'milestones', label: 'Payment Milestones', icon: <Clock size={13} /> },
  { key: 'activities', label: 'Activities', icon: <Activity size={13} /> },
  { key: 'notifications', label: 'Notifications', icon: <Bell size={13} /> },
  { key: 'erp', label: 'ERP Sync', icon: <RefreshCw size={13} /> },
  { key: 'audit', label: 'Audit History', icon: <History size={13} /> },
] as const;

type TabKey = (typeof TABS)[number]['key'];

function badgeClass(status?: string) {
  const s = (status || '').toLowerCase();
  if (['synced', 'paid', 'approved', 'verified', 'completed', 'compliant', 'delivered', 'cleared', 'closed'].includes(s)) return 'badge-success';
  if (['failed', 'rejected', 'overdue', 'shortage', 'critical', 'payment hold'].includes(s)) return 'badge-danger';
  if (['pending', 'partially_paid', 'awaiting_approval', 'warning', 'in_progress'].includes(s)) return 'badge-warning';
  return 'badge-neutral';
}

export function TransactionWorkspaceDrawer({
  target,
  onClose,
  onNavigate,
}: {
  target: WorkspaceTarget | null;
  onClose: () => void;
  onNavigate?: (next: WorkspaceTarget) => void;
}) {
  const qc = useQueryClient();
  const { push } = useToast();
  const [tab, setTab] = useState<TabKey>('overview');
  const [commentMsg, setCommentMsg] = useState('');
  const [commentType, setCommentType] = useState<'comment' | 'call' | 'meeting' | 'follow_up'>('comment');
  const [docName, setDocName] = useState('');
  const [docVersion, setDocVersion] = useState('v1.0');
  const [overrideReason, setOverrideReason] = useState('');

  const { data: res, isLoading } = useQuery({
    queryKey: ['pf-workspace', target?.entityType, target?.id],
    enabled: Boolean(target),
    queryFn: () =>
      api<{ data: any }>(`/project-flow/workspace/transactions/${target!.entityType}/${target!.id}`),
  });

  const advanceMut = useMutation({
    mutationFn: ({ targetStage, reason }: { targetStage: string; reason?: string }) =>
      api(`/project-flow/workspace/transactions/${target!.entityType}/${target!.id}/advance`, {
        method: 'POST',
        body: { target_stage: targetStage, override_reason: reason || undefined },
      }),
    onSuccess: () => {
      push('Process stage updated.');
      setOverrideReason('');
      qc.invalidateQueries({ queryKey: ['pf-workspace', target?.entityType, target?.id] });
      qc.invalidateQueries({ queryKey: ['pf-dashboard-cards'] });
      qc.invalidateQueries({ queryKey: ['pf-leads'] });
      qc.invalidateQueries({ queryKey: ['pf-opps'] });
      qc.invalidateQueries({ queryKey: ['pf-pos'] });
      qc.invalidateQueries({ queryKey: ['pf-procurement'] });
      qc.invalidateQueries({ queryKey: ['pf-inventory'] });
      qc.invalidateQueries({ queryKey: ['pf-exec'] });
      qc.invalidateQueries({ queryKey: ['pf-qd'] });
      qc.invalidateQueries({ queryKey: ['pf-invs'] });
      qc.invalidateQueries({ queryKey: ['pf-closures'] });
      qc.invalidateQueries({ queryKey: ['edgetech-projects'] });
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const commentMut = useMutation({
    mutationFn: () =>
      api(`/project-flow/workspace/transactions/${target!.entityType}/${target!.id}/comments`, {
        method: 'POST',
        body: { entry_type: commentType, message: commentMsg, project_id: res?.data?.header?.project_id || undefined },
      }),
    onSuccess: () => {
      setCommentMsg('');
      push('Activity logged.');
      qc.invalidateQueries({ queryKey: ['pf-workspace', target?.entityType, target?.id] });
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const docMut = useMutation({
    mutationFn: () =>
      api(`/project-flow/workspace/transactions/${target!.entityType}/${target!.id}/documents`, {
        method: 'POST',
        body: { doc_name: docName, version: docVersion, project_id: res?.data?.header?.project_id || undefined },
      }),
    onSuccess: () => {
      setDocName('');
      push('Document registered.');
      qc.invalidateQueries({ queryKey: ['pf-workspace', target?.entityType, target?.id] });
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (!target) return null;

  const ws = res?.data;
  const header = ws?.header;
  const flow: any[] = ws?.process_flow ?? [];
  const curIdx = flow.findIndex((s) => s.state === 'current');
  const prevStage = curIdx > 0 ? flow[curIdx - 1] : null;
  const nextStage = curIdx >= 0 && curIdx < flow.length - 1 ? flow[curIdx + 1] : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" style={{ background: 'rgba(15, 23, 42, 0.45)' }} onClick={onClose}>
      <div
        className="w-full max-w-[920px] h-full flex flex-col shadow-2xl"
        style={{ background: 'var(--surface)', borderLeft: '1px solid var(--line)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Standardized Common Transaction Header (Section 8) */}
        <div className="px-5 py-4 border-b shrink-0" style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-semibold uppercase tracking-wider muted">{target.entityType.replace(/_/g, ' ')}</span>
                <span className="font-mono text-[12px] font-semibold" style={{ color: 'var(--brand)' }}>{header?.doc_no || '…'}</span>
                {header?.project_code ? (
                  <span className="badge badge-neutral font-mono">{header.project_code}</span>
                ) : null}
                {header?.read_only_erp ? (
                  <span className="badge badge-neutral flex items-center gap-1"><Lock size={10} /> Controlled in D365 BC</span>
                ) : null}
                <span className={`badge ${badgeClass(header?.sync_status)}`}>{String(header?.sync_status || 'pending').replace(/_/g, ' ')}</span>
                <span className={`badge ${badgeClass(header?.approval_status)}`}>{header?.approval_status || '—'}</span>
              </div>
              <h2 className="serif text-[21px] leading-snug mt-1 truncate">{header?.title || 'Loading transaction…'}</h2>
            </div>
            <button type="button" className="btn btn-ghost btn-icon btn-sm shrink-0" onClick={onClose} aria-label="Close workspace">
              <X size={18} />
            </button>
          </div>

          {header ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t text-[12px]" style={{ borderColor: 'var(--line)' }}>
              <div><span className="muted">Customer / Party</span><div className="font-medium truncate">{header.customer_name || '—'}</div></div>
              <div><span className="muted">Zone / Owner</span><div className="font-medium truncate">{header.zone_code} · {header.owner_name}</div></div>
              <div><span className="muted">ERP Reference</span><div className="font-mono font-medium truncate">{header.erp_ref || 'CRM only'}</div></div>
              <div><span className="muted">Transaction Value</span><div className="font-semibold">{header.value ? inr(header.value) : '—'}</div></div>
            </div>
          ) : null}
        </div>

        {/* Embedded Visual Business Process Flow Ribbon (Section 3) */}
        {flow.length > 0 ? (
          <div className="px-5 py-3 border-b shrink-0 overflow-x-auto" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center gap-1.5 min-w-max">
              {flow.map((step, idx) => (
                <div key={step.code} className="flex items-center gap-1.5">
                  <div
                    className="px-2.5 py-1 rounded-full text-[11.5px] font-medium flex items-center gap-1 border"
                    style={{
                      background: step.state === 'current' ? 'var(--brand)' : step.state === 'completed' ? 'color-mix(in srgb, var(--success) 12%, transparent)' : 'var(--surface-2)',
                      color: step.state === 'current' ? '#fff' : step.state === 'completed' ? 'var(--success)' : 'var(--ink-muted)',
                      borderColor: step.state === 'current' ? 'var(--brand)' : 'var(--line)',
                    }}
                  >
                    {step.state === 'completed' ? <Check size={11} /> : <span>{idx + 1}.</span>}
                    {step.label}
                  </div>
                  {idx < flow.length - 1 ? <ArrowRight size={11} className="muted shrink-0" /> : null}
                </div>
              ))}
            </div>
            {!header?.read_only_erp && (prevStage || nextStage) ? (
              <div className="flex items-center justify-between gap-2 mt-2.5 flex-wrap">
                <div className="flex items-center gap-2">
                  {prevStage ? (
                    <button type="button" className="btn btn-sm" disabled={advanceMut.isPending} onClick={() => advanceMut.mutate({ targetStage: prevStage.code })}>
                      <ArrowLeft size={12} /> {prevStage.label}
                    </button>
                  ) : null}
                  {nextStage ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={advanceMut.isPending}
                      onClick={() => advanceMut.mutate({ targetStage: nextStage.code, reason: overrideReason })}
                    >
                      Move to {nextStage.label} <ArrowRight size={12} />
                    </button>
                  ) : null}
                </div>
                {header?.dispatch_hold ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[11.5px] font-semibold flex items-center gap-1" style={{ color: 'var(--danger)' }}>
                      <AlertTriangle size={13} /> Payment hold active
                    </span>
                    <input
                      className="input input-sm w-[200px]"
                      placeholder="Override reason (if authorized)"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 12 Standard Tabs (Section 4) */}
        <div className="px-4 border-b shrink-0 overflow-x-auto flex items-center gap-0.5" style={{ borderColor: 'var(--line)' }}>
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className="px-2.5 py-2.5 text-[12px] font-medium whitespace-nowrap flex items-center gap-1 border-b-2 transition-colors"
              style={{
                borderColor: tab === t.key ? 'var(--brand)' : 'transparent',
                color: tab === t.key ? 'var(--ink)' : 'var(--ink-muted)',
              }}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {isLoading ? (
            <Spinner label="Loading transaction workspace…" />
          ) : !ws ? (
            <div className="text-[13px] muted py-10 text-center">Unable to load this record.</div>
          ) : tab === 'overview' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(ws.fields || []).slice(0, 8).map((f: any) => (
                  <div key={f.label} className="rounded-lg border p-3" style={{ borderColor: 'var(--line)' }}>
                    <div className="text-[11px] muted">{f.label}</div>
                    <div className="text-[13px] font-medium mt-0.5 break-words">{String(f.value ?? '—')}</div>
                  </div>
                ))}
              </div>
              {ws.notifications?.length > 0 ? (
                <div className="rounded-lg border p-3.5 space-y-2" style={{ borderColor: 'var(--warning)' }}>
                  <div className="text-[12.5px] font-semibold flex items-center gap-1.5" style={{ color: 'var(--warning)' }}>
                    <AlertTriangle size={14} /> Active Payment / Escalation Alerts
                  </div>
                  {ws.notifications.map((n: any) => (
                    <div key={n.id} className="text-[12px]">{n.title} — <span className="muted">{n.detail}</span></div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : tab === 'details' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(ws.fields || []).map((f: any) => (
                <div key={f.label} className="rounded-lg border p-3" style={{ borderColor: 'var(--line)' }}>
                  <div className="text-[11px] muted">{f.label}</div>
                  <div className="text-[13px] font-medium mt-0.5 break-words">{String(f.value ?? '—')}</div>
                </div>
              ))}
            </div>
          ) : tab === 'flow' ? (
            <div className="space-y-2.5">
              {flow.map((s, idx) => (
                <div key={s.code} className="rounded-lg border p-3 flex items-center justify-between" style={{ borderColor: s.state === 'current' ? 'var(--brand)' : 'var(--line)' }}>
                  <div className="flex items-center gap-2.5">
                    <span className={`badge ${s.state === 'completed' ? 'badge-success' : s.state === 'current' ? 'badge-warning' : 'badge-neutral'}`}>
                      {idx + 1}
                    </span>
                    <span className="font-medium text-[13px]">{s.label}</span>
                  </div>
                  <span className="text-[12px] muted capitalize">{s.state}</span>
                </div>
              ))}
            </div>
          ) : tab === 'items' ? (
            (ws.line_items || []).length === 0 ? (
              <div className="text-[13px] muted py-8 text-center">No separate line items recorded on this header transaction.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>{Object.keys(ws.line_items[0]).map((k) => <th key={k}>{k.replace(/_/g, ' ')}</th>)}</tr>
                  </thead>
                  <tbody>
                    {ws.line_items.map((row: any, i: number) => (
                      <tr key={i}>
                        {Object.values(row).map((v: any, j: number) => <td key={j}>{String(v ?? '—')}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : tab === 'related' ? (
            <div className="space-y-2">
              <p className="text-[12.5px] muted mb-3">Connected upstream &amp; downstream transactions linked through centralized Project ID <strong>{header?.project_code || '—'}</strong>.</p>
              {(ws.related_records || []).length === 0 ? (
                <div className="text-[13px] muted py-6 text-center">Link this record to a Project Master ID to navigate related documents.</div>
              ) : (ws.related_records || []).map((r: any) => (
                <button
                  key={`${r.entity_type}-${r.id}`}
                  type="button"
                  onClick={() => onNavigate?.({ entityType: r.entity_type, id: r.id })}
                  className="w-full text-left rounded-lg border p-3 flex items-center justify-between hover:bg-black/5 transition-colors"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <div>
                    <div className="text-[12px] font-mono font-semibold" style={{ color: 'var(--brand)' }}>{r.ref}</div>
                    <div className="text-[13px] font-medium">{r.label}</div>
                  </div>
                  <span className={`badge ${badgeClass(r.status)}`}>{r.status}</span>
                </button>
              ))}
            </div>
          ) : tab === 'docs' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 flex-wrap">
                <input className="input input-sm flex-1 min-w-[200px]" placeholder="Document file name (e.g. Approved_GA_Rev4.pdf)" value={docName} onChange={(e) => setDocName(e.target.value)} />
                <input className="input input-sm w-[88px]" placeholder="v1.0" value={docVersion} onChange={(e) => setDocVersion(e.target.value)} />
                <button type="button" className="btn btn-primary btn-sm" disabled={!docName.trim() || docMut.isPending} onClick={() => docMut.mutate()}>
                  <Plus size={13} /> Add Document
                </button>
              </div>
              {(ws.documents || []).length === 0 ? (
                <div className="text-[13px] muted py-6 text-center">No documents attached yet.</div>
              ) : (ws.documents || []).map((d: any) => (
                <div key={d.id} className="rounded-lg border p-3 flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
                  <div>
                    <div className="text-[13px] font-medium">{d.doc_name}</div>
                    <div className="text-[11.5px] muted">{d.version} · Uploaded by {d.uploaded_by} · {relative(d.created_at)}</div>
                  </div>
                  <span className="badge badge-neutral">{d.doc_type.replace(/_/g, ' ')}</span>
                </div>
              ))}
            </div>
          ) : tab === 'approvals' ? (
            <div className="space-y-2.5">
              {(ws.approvals || []).length === 0 ? (
                <div className="text-[13px] muted py-6 text-center">No approval requests logged.</div>
              ) : (ws.approvals || []).slice(0, 12).map((a: any) => (
                <div key={a.id} className="rounded-lg border p-3 flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
                  <div>
                    <div className="text-[13px] font-medium">{a.title || a.entity_type || 'Commercial Approval'}</div>
                    <div className="text-[11.5px] muted">{a.requested_by_name || 'System'} · {relative(a.created_at)}</div>
                  </div>
                  <span className={`badge ${badgeClass(a.status)}`}>{a.status}</span>
                </div>
              ))}
            </div>
          ) : tab === 'milestones' ? (
            <div className="space-y-2.5">
              {(ws.payment_milestones || []).map((m: any) => (
                <div key={m.id} className="rounded-lg border p-3 flex items-center justify-between gap-2" style={{ borderColor: 'var(--line)' }}>
                  <div>
                    <div className="text-[13px] font-semibold">{m.milestone_label} <span className="muted font-normal">({m.so_number})</span></div>
                    <div className="text-[12px] muted">Due {inr(m.amount_due)} · Received {inr(m.amount_received)} · Date {m.due_date || '—'}</div>
                  </div>
                  <span className={`badge ${badgeClass(m.status)}`}>{m.status}</span>
                </div>
              ))}
            </div>
          ) : tab === 'activities' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 flex-wrap">
                <select className="input input-sm" value={commentType} onChange={(e) => setCommentType(e.target.value as any)}>
                  <option value="comment">Comment</option>
                  <option value="call">Call</option>
                  <option value="meeting">Meeting</option>
                  <option value="follow_up">Follow-up</option>
                </select>
                <input className="input input-sm flex-1 min-w-[200px]" placeholder="Log discussion, commitment, or next follow-up…" value={commentMsg} onChange={(e) => setCommentMsg(e.target.value)} />
                <button type="button" className="btn btn-primary btn-sm" disabled={commentMsg.trim().length < 2 || commentMut.isPending} onClick={() => commentMut.mutate()}>
                  Log
                </button>
              </div>
              {(ws.activities || []).length === 0 ? (
                <div className="text-[13px] muted py-6 text-center">No activities recorded yet.</div>
              ) : (ws.activities || []).map((c: any) => (
                <div key={c.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--line)' }}>
                  <div className="flex items-center justify-between text-[11.5px] muted">
                    <span className="font-semibold" style={{ color: 'var(--ink)' }}>{c.author_name}</span>
                    <span>{c.entry_type.replace(/_/g, ' ')} · {relative(c.created_at)}</span>
                  </div>
                  <div className="text-[13px] mt-1">{c.message}</div>
                </div>
              ))}
            </div>
          ) : tab === 'notifications' ? (
            (ws.notifications || []).length === 0 ? (
              <div className="text-[13px] muted py-6 text-center flex flex-col items-center gap-2">
                <CheckCircle2 size={22} style={{ color: 'var(--success)' }} /> No pending alerts or escalations.
              </div>
            ) : (
              <div className="space-y-2.5">
                {ws.notifications.map((n: any) => (
                  <div key={n.id} className="rounded-lg border p-3 flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
                    <div>
                      <div className="text-[13px] font-medium">{n.title}</div>
                      <div className="text-[12px] muted">{n.detail}</div>
                    </div>
                    <span className={`badge ${badgeClass(n.level)}`}>{n.level}</span>
                  </div>
                ))}
              </div>
            )
          ) : tab === 'erp' ? (
            <div className="space-y-2.5">
              {(ws.erp_sync || []).map((e: any) => (
                <div key={e.id} className="rounded-lg border p-3 flex items-center justify-between gap-2" style={{ borderColor: 'var(--line)' }}>
                  <div className="min-w-0">
                    <div className="font-mono text-[12px] font-semibold">{e.txn_id} · {e.source_ref}</div>
                    <div className="text-[11.5px] muted">{e.direction === 'bc_to_crm' ? 'BC → CRM' : 'CRM → BC'} · BC Doc: {e.bc_document_no || '—'} · {relative(e.created_at)}</div>
                  </div>
                  <span className={`badge ${badgeClass(e.sync_status)}`}>{e.sync_status}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {(ws.audit_history || []).length === 0 ? (
                <div className="text-[13px] muted py-6 text-center">No change history recorded for this ID yet.</div>
              ) : (ws.audit_history || []).map((a: any) => (
                <div key={a.id} className="rounded-lg border p-3" style={{ borderColor: 'var(--line)' }}>
                  <div className="flex items-center justify-between text-[11.5px] muted">
                    <span><strong style={{ color: 'var(--ink)' }}>{a.user_name}</strong> · {a.action}</span>
                    <span>{relative(a.created_at)}</span>
                  </div>
                  <div className="text-[12.5px] mt-1">{a.summary}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
