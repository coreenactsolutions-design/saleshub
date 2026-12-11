import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpRight, Check, Clock, RefreshCw, Sparkles, Users, X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar, KpiCard, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, inrShort, titleCase } from '@/lib/format';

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

export default function TeamDashboardPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['ai', 'team-dashboard'],
    queryFn: () => api<{ data: any }>('/ai/team-dashboard'),
  });

  const reconcile = useMutation({
    mutationFn: () => api('/ai/reconcile', { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ai'] });
      push('Team intelligence reconciled');
    },
    onError: (e: any) => push(e.message ?? 'Reconciliation failed', 'error'),
  });

  const actRec = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'dismiss' | 'snooze' }) => {
      setBusyId(id);
      return api(`/ai/recommendations/${id}/${action}`, {
        method: 'POST',
        body: action === 'snooze' ? { hours: 24 } : {},
      });
    },
    onSuccess: (_, vars) => {
      setBusyId(null);
      qc.invalidateQueries({ queryKey: ['ai'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      push(
        vars.action === 'accept'
          ? 'Recommendation converted into task'
          : vars.action === 'snooze'
            ? 'Snoozed for 24 hours'
            : 'Recommendation dismissed',
      );
    },
    onError: (e: any) => {
      setBusyId(null);
      push(e.message ?? 'Action failed', 'error');
    },
  });

  const completeCommitment = useMutation({
    mutationFn: (id: string) =>
      api(`/ai/commitments/${id}`, { method: 'PATCH', body: { status: 'fulfilled' } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ai'] });
      push('Commitment marked fulfilled');
    },
    onError: (e: any) => push(e.message ?? 'Update failed', 'error'),
  });

  if (isLoading) return <Spinner label="Loading team intelligence" />;
  if (error) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Team Dashboard unavailable</div>
        <div className="text-[13px] muted mt-1">
          {(error as any)?.message ?? 'Manager or team reporting permission is required to view this dashboard.'}
        </div>
      </div>
    );
  }

  const d = data?.data;
  const totals = d?.totals ?? { openTasks: 0, overdueTasks: 0, activeLeads: 0, openOpps: 0, pipelineValue: 0 };
  const recStats = d?.recommendationStats ?? { pending: 0, accepted: 0, modified: 0, dismissed: 0, urgent: 0 };
  const members: any[] = d?.members ?? [];
  const stalledDeals: any[] = d?.stalledDeals ?? [];
  const openCommitments: any[] = d?.openCommitments ?? [];
  const topRecommendations: any[] = d?.topRecommendations ?? [];

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
            Team Intelligence Dashboard
          </h1>
          <p className="text-[13px] muted mt-0.5">
            Live workload, pipeline risk, extracted commitments, and AI priorities across your team. Private remarks remain excluded.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn btn-sm"
            disabled={reconcile.isPending}
            onClick={() => reconcile.mutate()}
          >
            <RefreshCw size={14} className={reconcile.isPending ? 'animate-spin' : ''} />
            {reconcile.isPending ? 'Reconciling…' : 'Refresh AI'}
          </button>
          <Link to="/ai/recommendations" className="btn btn-primary btn-sm">
            <Sparkles size={14} /> All recommendations
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <KpiCard label="Team open tasks" value={totals.openTasks} sub={`${totals.overdueTasks} overdue`} />
        <KpiCard label="Active team leads" value={totals.activeLeads} sub={`${members.length} active members`} />
        <KpiCard label="Team pipeline" value={inrShort(totals.pipelineValue)} sub={`${totals.openOpps} open opportunities`} />
        <KpiCard label="Pending AI actions" value={recStats.pending} sub={`${recStats.urgent} urgent · ${recStats.accepted + recStats.modified} executed`} />
      </div>

      {/* Member Workload & Pipeline Table */}
      <div className="card">
        <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="flex items-center gap-2">
            <Users size={15} style={{ color: 'var(--ink-muted)' }} />
            <span className="text-[14.5px] font-semibold">Team workload & pipeline coverage</span>
          </div>
          <Link to="/tasks/reports" className="text-[12px] muted hover:underline flex items-center gap-1">
            Productivity BI <ArrowUpRight size={13} />
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Team member</th>
                <th className="text-right">Open tasks</th>
                <th className="text-right">Overdue</th>
                <th className="text-right">Active leads</th>
                <th className="text-right">Open deals</th>
                <th className="text-right">Pipeline value</th>
                <th className="text-right">AI actions</th>
              </tr>
            </thead>
            <tbody>
              {members.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 muted text-[13px]">
                    No active team members found in this workspace.
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={m.full_name} size={28} />
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium truncate">{m.full_name}</div>
                          <div className="text-[11.5px] muted truncate">{m.role_name}</div>
                        </div>
                      </div>
                    </td>
                    <td className="text-right mono">{m.open_tasks}</td>
                    <td
                      className="text-right mono font-medium"
                      style={{ color: Number(m.overdue_tasks) > 0 ? 'var(--danger)' : 'var(--ink-muted)' }}
                    >
                      {m.overdue_tasks}
                    </td>
                    <td className="text-right mono">{m.active_leads}</td>
                    <td className="text-right mono">{m.open_opps}</td>
                    <td className="text-right mono font-medium">{inrShort(m.pipeline_value)}</td>
                    <td className="text-right mono">{m.pending_recommendations}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Two-column: Top Team Recommendations + Stalled Deals & Commitments */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-4 items-start">
        <div className="card">
          <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <div className="text-[14.5px] font-semibold">Team AI recommended actions</div>
              <div className="text-[12px] muted">Actionable suggestions awaiting human review</div>
            </div>
            <Link to="/ai/recommendations" className="text-[12px] font-medium hover:underline">
              Open queue
            </Link>
          </div>
          {topRecommendations.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13px] muted">
              No pending AI recommendations for the team right now.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {topRecommendations.map((r) => (
                <div key={r.id} className="px-5 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11.5px] font-medium">
                        <span style={{ color: priorityColor(r.priority) }}>
                          {priorityLabel(r.priority)}
                        </span>
                        <span className="muted">·</span>
                        <span className="muted">{titleCase(r.module)}</span>
                        <span className="muted">·</span>
                        <span className="muted">{r.assigned_user_name ?? 'Team'}</span>
                        <span className="muted">·</span>
                        <span className="mono muted">{r.confidence}% conf</span>
                      </div>
                      <div className="text-[13.5px] font-semibold mt-1">{r.title}</div>
                      <p className="text-[12.5px] muted mt-0.5 leading-relaxed">{r.summary}</p>
                      <div className="text-[11.5px] muted mt-1.5">
                        Source: <span className="font-medium" style={{ color: 'var(--ink-soft)' }}>{r.source_type}</span>
                        {r.source_ref ? ` · ${r.source_ref}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={busyId === r.id}
                      onClick={() => actRec.mutate({ id: r.id, action: 'accept' })}
                    >
                      <Check size={13} /> {r.recommendation_type === 'update_task' ? 'Update task' : 'Accept'}
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={busyId === r.id}
                      onClick={() => actRec.mutate({ id: r.id, action: 'snooze' })}
                    >
                      <Clock size={13} /> Snooze 24h
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      disabled={busyId === r.id}
                      onClick={() => actRec.mutate({ id: r.id, action: 'dismiss' })}
                    >
                      <X size={13} /> Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4">
          {/* Stalled & At-Risk Deals */}
          <div className="card">
            <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="flex items-center gap-2">
                <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />
                <span className="text-[14.5px] font-semibold">Stalled & closing-soon deals</span>
              </div>
              <Link to="/opportunities" className="text-[12px] muted hover:underline">Pipeline</Link>
            </div>
            {stalledDeals.length === 0 ? (
              <div className="px-5 py-7 text-center text-[13px] muted">No stalled deals detected.</div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {stalledDeals.map((o) => (
                  <div key={o.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold truncate">{o.name}</div>
                      <div className="text-[11.5px] muted mt-0.5 truncate">
                        {o.account_name ?? 'Account'} · {titleCase(o.stage)} · {o.owner_name ?? 'Unassigned'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[12.5px] font-semibold mono">{inrShort(o.amount)}</div>
                      <div className="text-[11px] mono" style={{ color: Number(o.days_inactive) >= 10 ? 'var(--danger)' : 'var(--warning)' }}>
                        {o.days_inactive}d idle
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Open Team Commitments */}
          <div className="card">
            <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
              <span className="text-[14.5px] font-semibold">Open team commitments</span>
              <span className="text-[11.5px] muted mono">{openCommitments.length} tracked</span>
            </div>
            {openCommitments.length === 0 ? (
              <div className="px-5 py-7 text-center text-[13px] muted">
                No pending commitments extracted from recent remarks.
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {openCommitments.map((c) => (
                  <div key={c.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11.5px] muted">
                        <span className="font-medium" style={{ color: c.status === 'overdue' ? 'var(--danger)' : 'var(--ink-soft)' }}>
                          {titleCase(c.committed_by)}
                        </span>
                        {' · '}
                        {c.entity_label ?? titleCase(c.entity_type)}
                        {c.due_date ? ` · Due ${fmtDate(c.due_date)}` : ''}
                      </div>
                      <div className="text-[12.5px] mt-0.5 leading-snug">{c.description}</div>
                    </div>
                    <button
                      className="btn btn-ghost btn-sm shrink-0"
                      onClick={() => completeCommitment.mutate(c.id)}
                      title="Mark commitment fulfilled"
                    >
                      <Check size={13} /> Done
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
