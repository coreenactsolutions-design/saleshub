import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Check, Clock, Edit3, RefreshCw, Sparkles, ThumbsDown, ThumbsUp, X,
} from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDateTime, titleCase } from '@/lib/format';

const REC_TYPES = [
  { value: 'all', label: 'All action types' },
  { value: 'create_task', label: 'Create task' },
  { value: 'update_task', label: 'Update existing task' },
  { value: 'schedule_followup', label: 'Schedule follow-up' },
  { value: 'request_info', label: 'Request missing info' },
  { value: 'prepare_proposal', label: 'Prepare proposal' },
  { value: 'arrange_meeting', label: 'Arrange meeting' },
  { value: 'escalate_issue', label: 'Escalate issue / deal' },
  { value: 'reassess_qualification', label: 'Reassess qualification' },
  { value: 'update_forecast', label: 'Update forecast' },
  { value: 'renewal_or_collection', label: 'Renewal / collection' },
];

const MODULES = ['all', 'tasks', 'leads', 'opportunities', 'accounts', 'projects', 'support', 'finance', 'contracts'];

function priorityColor(priority: string): string {
  if (priority === 'urgent') return 'var(--danger)';
  if (priority === 'high') return 'var(--warning)';
  if (priority === 'medium') return 'var(--accent-sky-strong)';
  return 'var(--ink-muted)';
}

function priorityLabel(priority: string): string {
  if (priority === 'urgent') return 'Urgent';
  if (priority === 'high') return 'High priority';
  if (priority === 'medium') return 'Upcoming';
  return 'Low';
}

export default function AiRecommendationsPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const { push } = useToast();

  const canViewTeam = can('tasks:view_team') || can('tasks:view_all') || can('audit:read');

  const [scope, setScope] = useState<'mine' | 'team'>('mine');
  const [status, setStatus] = useState('pending');
  const [priority, setPriority] = useState('all');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [period, setPeriod] = useState('all');
  const [assignedUserId, setAssignedUserId] = useState('all');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [modifyRec, setModifyRec] = useState<any | null>(null);
  const [modForm, setModForm] = useState({ title: '', priority: 'high', dueDate: '', assigneeId: '', notes: '' });
  const [dismissRec, setDismissRec] = useState<any | null>(null);
  const [dismissReason, setDismissReason] = useState('');

  const { data: teamRes } = useQuery({
    queryKey: ['ref', 'team'],
    enabled: canViewTeam,
    queryFn: () => api<{ data: any[] }>('/team'),
  });

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['ai', 'recommendations', scope, status, priority, moduleFilter, typeFilter, period, assignedUserId],
    queryFn: () =>
      api<{ data: any[] }>(
        `/ai/recommendations${qs({
          scope,
          status,
          priority: priority !== 'all' ? priority : undefined,
          module: moduleFilter !== 'all' ? moduleFilter : undefined,
          type: typeFilter !== 'all' ? typeFilter : undefined,
          period: period !== 'all' ? period : undefined,
          assignedUserId: scope === 'team' && assignedUserId !== 'all' ? assignedUserId : undefined,
        })}`,
      ),
  });

  const refreshMut = useMutation({
    mutationFn: () => api('/ai/recommendations/refresh', { method: 'POST' }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['ai'] });
      const count = res?.data?.stats?.upserted ?? res?.data?.stats?.created ?? 0;
      push(count > 0 ? `Refreshed — ${count} recommendation(s) updated` : 'Recommendations are up to date');
    },
    onError: (e: any) => push(e.message ?? 'Refresh failed', 'error'),
  });

  const actionMut = useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: 'accept' | 'modify' | 'dismiss' | 'snooze'; body?: any }) => {
      setBusyId(id);
      return api(`/ai/recommendations/${id}/${action}`, { method: 'POST', body: body ?? {} });
    },
    onSuccess: (res: any, vars) => {
      setBusyId(null);
      setModifyRec(null);
      setDismissRec(null);
      setDismissReason('');
      qc.invalidateQueries({ queryKey: ['ai'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      if (vars.action === 'accept' || vars.action === 'modify') {
        const code = res?.data?.task?.code;
        push(code ? `Confirmed — linked to task ${code}` : 'Recommendation executed');
      } else if (vars.action === 'snooze') {
        push(`Snoozed for ${vars.body?.hours ?? 24} hours`);
      } else {
        push('Recommendation dismissed');
      }
    },
    onError: (e: any) => {
      setBusyId(null);
      push(e.message ?? 'Action failed', 'error');
    },
  });

  const feedbackMut = useMutation({
    mutationFn: ({ id, rating }: { id: string; rating: 1 | -1 }) =>
      api(`/ai/recommendations/${id}/feedback`, {
        method: 'POST',
        body: {
          decision: rating > 0 ? 'helpful' : 'not_helpful',
          rating: rating > 0 ? 5 : 1,
        },
      }),
    onSuccess: (_, vars) => {
      push(vars.rating > 0 ? 'Marked helpful — flo learns from your feedback' : 'Feedback recorded');
    },
    onError: (e: any) => push(e.message ?? 'Could not save feedback', 'error'),
  });

  const rows = data?.data ?? [];
  const team = teamRes?.data ?? [];

  const openModify = (rec: any) => {
    const payload = rec.action_payload ?? {};
    const defaultDue = new Date(Date.now() + Math.max(1, Number(payload.dueInDays ?? 1)) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    setModForm({
      title: payload.taskTitle ?? rec.title,
      priority: payload.taskPriority ?? (rec.priority === 'urgent' ? 'urgent' : 'high'),
      dueDate: defaultDue,
      assigneeId: rec.assigned_user_id ?? '',
      notes: '',
    });
    setModifyRec(rec);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
            AI Recommendations
          </h1>
          <p className="text-[13px] muted mt-0.5">
            Next-best actions derived from CRM timelines, remarks, commitments, and deal risk. Every action requires human confirmation.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            className="btn btn-sm"
            disabled={refreshMut.isPending}
            onClick={() => refreshMut.mutate()}
          >
            <RefreshCw size={13} className={refreshMut.isPending ? 'animate-spin' : ''} />
            {refreshMut.isPending ? 'Analysing…' : 'Refresh AI'}
          </button>
          <Link to="/tasks/my" className="btn btn-sm">My Tasks</Link>
          <Link to="/flo" className="btn btn-primary btn-sm">
            <Sparkles size={13} /> AI Command Centre
          </Link>
        </div>
      </div>

      {/* Origin Distinction Strip */}
      <div
        className="card px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap text-[12px]"
        style={{ background: 'var(--surface-2)' }}
      >
        <div className="flex items-center gap-4 flex-wrap">
          <span>
            <strong style={{ color: 'var(--accent-sky-strong)' }}>AI Recommendation</strong>
            <span className="muted"> — Advisory until accepted or modified</span>
          </span>
          <span>
            <strong style={{ color: 'var(--warning)' }}>System Task</strong>
            <span className="muted"> — Auto-assigned by rules & SLA workflows</span>
          </span>
          <span>
            <strong>Manual Task</strong>
            <span className="muted"> — Created directly by team members</span>
          </span>
        </div>
        <span className="mono muted">
          {isFetching ? 'Updating…' : `${rows.length} shown`}
        </span>
      </div>

      {/* Filter Bar */}
      <div className="card p-3.5 flex items-center gap-2.5 flex-wrap">
        {canViewTeam ? (
          <div className="flex items-center gap-1 p-0.5 rounded-lg" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
            <button
              className="px-2.5 py-1 rounded-md text-[12px] font-medium"
              style={{
                background: scope === 'mine' ? 'var(--brand)' : 'transparent',
                color: scope === 'mine' ? 'var(--surface)' : 'var(--ink-soft)',
              }}
              onClick={() => setScope('mine')}
            >
              My queue
            </button>
            <button
              className="px-2.5 py-1 rounded-md text-[12px] font-medium"
              style={{
                background: scope === 'team' ? 'var(--brand)' : 'transparent',
                color: scope === 'team' ? 'var(--surface)' : 'var(--ink-soft)',
              }}
              onClick={() => setScope('team')}
            >
              Team queue
            </button>
          </div>
        ) : null}

        <select className="select" style={{ width: 'auto', minWidth: 130 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="pending">Pending</option>
          <option value="snoozed">Snoozed</option>
          <option value="accepted">Accepted</option>
          <option value="modified">Modified</option>
          <option value="dismissed">Dismissed</option>
          <option value="all">All statuses</option>
        </select>

        <select className="select" style={{ width: 'auto', minWidth: 130 }} value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="all">All priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High priority</option>
          <option value="medium">Upcoming</option>
          <option value="low">Low</option>
        </select>

        <select className="select" style={{ width: 'auto', minWidth: 165 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          {REC_TYPES.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>

        <select className="select" style={{ width: 'auto', minWidth: 135 }} value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
          {MODULES.map((m) => (
            <option key={m} value={m}>{m === 'all' ? 'All modules' : titleCase(m)}</option>
          ))}
        </select>

        <select className="select" style={{ width: 'auto', minWidth: 120 }} value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="all">Any period</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
        </select>

        {canViewTeam && scope === 'team' ? (
          <select className="select" style={{ width: 'auto', minWidth: 155 }} value={assignedUserId} onChange={(e) => setAssignedUserId(e.target.value)}>
            <option value="all">All assignees</option>
            {team.map((u) => (
              <option key={u.id} value={u.id}>{u.full_name}</option>
            ))}
          </select>
        ) : null}
      </div>

      {/* Recommendations List */}
      {isLoading ? (
        <Spinner label="Loading AI recommendations" />
      ) : rows.length === 0 ? (
        <div className="card py-12 px-6 text-center">
          <div className="text-[15px] font-semibold">No recommendations match these filters</div>
          <p className="text-[13px] muted mt-1">
            Try switching the status filter or click Refresh AI to re-scan live CRM records and remarks.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((rec) => {
            const actionable = rec.status === 'pending' || rec.status === 'snoozed';
            return (
              <div key={rec.id} className="card p-5">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap text-[12px] font-medium">
                      <span style={{ color: priorityColor(rec.priority) }}>{priorityLabel(rec.priority)}</span>
                      <span className="muted">·</span>
                      <span className="muted">{titleCase(rec.module)}</span>
                      <span className="muted">·</span>
                      <span className="muted">{titleCase(rec.recommendation_type)}</span>
                      <span className="muted">·</span>
                      <span className="muted">{titleCase(rec.status)}</span>
                      {rec.assigned_user_name ? (
                        <>
                          <span className="muted">·</span>
                          <span className="muted">For {rec.assigned_user_name}</span>
                        </>
                      ) : null}
                    </div>

                    <div className="text-[15.5px] font-semibold mt-1.5 leading-snug">{rec.title}</div>
                    <p className="text-[13px] mt-1 leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                      {rec.summary}
                    </p>

                    {rec.rationale ? (
                      <p className="text-[12px] muted mt-1.5 leading-relaxed">
                        <span className="font-medium" style={{ color: 'var(--ink-soft)' }}>Why flo recommends this:</span>{' '}
                        {rec.rationale}
                      </p>
                    ) : null}

                    <div className="mt-2.5 flex items-center gap-3 flex-wrap text-[11.5px] muted">
                      <span>
                        <strong style={{ color: 'var(--ink-soft)' }}>Source:</strong> {rec.source_type}
                        {rec.source_ref ? ` · ${rec.source_ref}` : ''}
                      </span>
                      {rec.linked_task_code ? (
                        <span>
                          <strong style={{ color: 'var(--accent-sky-strong)' }}>Linked task:</strong>{' '}
                          <span className="mono">{rec.linked_task_code}</span> ({titleCase(rec.linked_task_status ?? 'open')})
                        </span>
                      ) : null}
                      {rec.snooze_until && rec.status === 'snoozed' ? (
                        <span className="mono">Snoozed until {fmtDateTime(rec.snooze_until)}</span>
                      ) : null}
                    </div>

                    {Array.isArray(rec.evidence) && rec.evidence.length > 0 ? (
                      <div className="mt-2 text-[11.5px] muted">
                        Evidence: {rec.evidence.join(' · ')}
                      </div>
                    ) : null}
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[12px] font-semibold mono">{rec.confidence}%</div>
                    <div className="text-[11px] muted">confidence</div>
                  </div>
                </div>

                <div className="mt-4 pt-3 flex items-center justify-between gap-3 flex-wrap" style={{ borderTop: '1px solid var(--line)' }}>
                  <div className="flex items-center gap-2 flex-wrap">
                    {actionable ? (
                      <>
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={busyId === rec.id}
                          onClick={() => actionMut.mutate({ id: rec.id, action: 'accept' })}
                        >
                          <Check size={13} />
                          {rec.recommendation_type === 'update_task' ? 'Update existing task' : 'Accept & create task'}
                        </button>
                        <button
                          className="btn btn-sm"
                          disabled={busyId === rec.id}
                          onClick={() => openModify(rec)}
                        >
                          <Edit3 size={13} /> Modify
                        </button>
                        <button
                          className="btn btn-sm"
                          disabled={busyId === rec.id}
                          onClick={() => actionMut.mutate({ id: rec.id, action: 'snooze', body: { hours: 24 } })}
                        >
                          <Clock size={13} /> Snooze 24h
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === rec.id}
                          onClick={() => { setDismissRec(rec); setDismissReason(''); }}
                        >
                          <X size={13} /> Dismiss
                        </button>
                      </>
                    ) : (
                      <span className="text-[12px] muted">
                        {titleCase(rec.status)}
                        {rec.decided_by_name ? ` by ${rec.decided_by_name}` : ''}
                        {rec.decided_at ? ` · ${fmtDateTime(rec.decided_at)}` : ''}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon btn-sm"
                      title="Mark recommendation helpful"
                      onClick={() => feedbackMut.mutate({ id: rec.id, rating: 1 })}
                    >
                      <ThumbsUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon btn-sm"
                      title="Mark recommendation not relevant"
                      onClick={() => feedbackMut.mutate({ id: rec.id, rating: -1 })}
                    >
                      <ThumbsDown size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modify Modal */}
      <Modal
        open={Boolean(modifyRec)}
        title="Modify & execute recommendation"
        onClose={() => setModifyRec(null)}
        width={480}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setModifyRec(null)}>Cancel</button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!modForm.title.trim() || actionMut.isPending}
              onClick={() => {
                if (!modifyRec) return;
                actionMut.mutate({
                  id: modifyRec.id,
                  action: 'modify',
                  body: {
                    title: modForm.title.trim(),
                    priority: modForm.priority,
                    dueDate: modForm.dueDate || undefined,
                    assigneeId: modForm.assigneeId || undefined,
                    notes: modForm.notes.trim() || undefined,
                  },
                });
              }}
            >
              {actionMut.isPending ? 'Executing…' : 'Confirm & save task'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="label">Task title</label>
            <input
              className="input"
              value={modForm.title}
              onChange={(e) => setModForm((f) => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Priority</label>
              <select className="select" value={modForm.priority} onChange={(e) => setModForm((f) => ({ ...f, priority: e.target.value }))}>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div>
              <label className="label">Due date</label>
              <input type="date" className="input" value={modForm.dueDate} onChange={(e) => setModForm((f) => ({ ...f, dueDate: e.target.value }))} />
            </div>
          </div>
          {canViewTeam && team.length > 0 ? (
            <div>
              <label className="label">Assignee</label>
              <select className="select" value={modForm.assigneeId} onChange={(e) => setModForm((f) => ({ ...f, assigneeId: e.target.value }))}>
                <option value="">Default assignee</option>
                {team.map((u) => (
                  <option key={u.id} value={u.id}>{u.full_name} · {u.role_name}</option>
                ))}
              </select>
            </div>
          ) : null}
          <div>
            <label className="label">Modification notes</label>
            <textarea
              className="textarea"
              rows={3}
              value={modForm.notes}
              onChange={(e) => setModForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional guidance or context for flo feedback…"
            />
          </div>
        </div>
      </Modal>

      {/* Dismiss Reason Modal */}
      <Modal
        open={Boolean(dismissRec)}
        title="Dismiss AI recommendation"
        onClose={() => setDismissRec(null)}
        width={420}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setDismissRec(null)}>Cancel</button>
            <button
              className="btn btn-primary btn-sm"
              disabled={actionMut.isPending}
              onClick={() => {
                if (!dismissRec) return;
                actionMut.mutate({
                  id: dismissRec.id,
                  action: 'dismiss',
                  body: { reason: dismissReason.trim() || 'Dismissed by user' },
                });
              }}
            >
              Dismiss
            </button>
          </>
        }
      >
        <div className="space-y-2.5">
          <div className="text-[13px] font-medium">{dismissRec?.title}</div>
          <label className="label">Why are you dismissing this? (optional)</label>
          <textarea
            className="textarea"
            rows={3}
            value={dismissReason}
            onChange={(e) => setDismissReason(e.target.value)}
            placeholder="e.g. Already handled offline, deal on hold until Q3…"
          />
        </div>
      </Modal>
    </div>
  );
}
