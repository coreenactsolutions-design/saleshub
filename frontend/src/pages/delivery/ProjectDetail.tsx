import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Circle, Flag, ListChecks, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, KpiCard, Progress, Spinner, useToast } from '@/components/ui/Primitives';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';
import { fmtDate, inr, inrShort, titleCase } from '@/lib/format';

export default function ProjectDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [taskTitle, setTaskTitle] = useState('');
  const [milestoneOpen, setMilestoneOpen] = useState(false);
  const [milestoneName, setMilestoneName] = useState('');
  const [milestonePhase, setMilestonePhase] = useState('development');
  const [milestoneDue, setMilestoneDue] = useState('');
  const [milestoneAmount, setMilestoneAmount] = useState('0');

  const { data, isLoading, error } = useQuery({
    queryKey: ['project', id],
    queryFn: () => api<{ data: any }>(`/projects/${id}`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['project', id] });
    qc.invalidateQueries({ queryKey: ['projects'] });
  };

  const toggleMilestone = useMutation({
    mutationFn: ({ milestoneId, status }: { milestoneId: string; status: 'done' | 'pending' }) =>
      api(`/projects/${id}/milestones/${milestoneId}`, { method: 'PATCH', body: { status } }),
    onSuccess: (_res, vars) => {
      refresh();
      push(vars.status === 'done' ? 'Milestone completed' : 'Milestone reopened');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const addMilestone = useMutation({
    mutationFn: () =>
      api(`/projects/${id}/milestones`, {
        method: 'POST',
        body: {
          name: milestoneName.trim(),
          phase: milestonePhase,
          due_on: milestoneDue || null,
          amount: Number(milestoneAmount || 0),
        },
      }),
    onSuccess: () => {
      refresh();
      setMilestoneOpen(false);
      setMilestoneName('');
      setMilestoneDue('');
      setMilestoneAmount('0');
      push('Milestone added');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const seed = useMutation({
    mutationFn: () => api(`/projects/${id}/milestones/seed`, { method: 'POST' }),
    onSuccess: () => { refresh(); push('Standard milestone plan created'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const addTask = useMutation({
    mutationFn: () => api(`/projects/${id}/tasks`, { method: 'POST', body: { title: taskTitle } }),
    onSuccess: () => { refresh(); setTaskTitle(''); push('Task added'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const toggleTask = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: string }) =>
      api(`/projects/${id}/tasks/${taskId}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => refresh(),
  });

  const logTaskHours = useMutation({
    mutationFn: ({ taskId, logged_hrs }: { taskId: string; logged_hrs: number }) =>
      api(`/projects/${id}/tasks/${taskId}`, { method: 'PATCH', body: { logged_hrs } }),
    onSuccess: () => { refresh(); push('Hours logged'); },
    onError: (e: any) => push(e.message ?? 'Could not log hours', 'error'),
  });

  if (isLoading) return <Spinner />;
  if (error || !data?.data) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Project could not be loaded</div>
        <div className="text-[13px] muted mt-1">{(error as any)?.message ?? 'This project was not found in the active workspace.'}</div>
        <div className="mt-4"><Link to="/projects" className="btn btn-sm"><ArrowLeft size={13} /> Back to projects</Link></div>
      </div>
    );
  }
  const p = {
    ...data.data,
    milestones: Array.isArray(data.data.milestones) ? data.data.milestones : [],
    tasks: Array.isArray(data.data.tasks) ? data.data.tasks : [],
    tickets: Array.isArray(data.data.tickets) ? data.data.tickets : [],
    invoices: Array.isArray(data.data.invoices) ? data.data.invoices : [],
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <Link to="/projects" className="breadcrumb"><ArrowLeft size={12} /> Projects</Link>
          <h1 className="page-title">{p.name}</h1>
          <p className="page-sub">
            {p.code} · {p.account_name ?? 'Internal'} · {titleCase(p.type)} · due {fmtDate(p.due_on)}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge value={p.status} />
          <Badge value={p.health} />
          {can('projects:write') && !p.milestones.length ? (
            <button className="btn btn-sm" onClick={() => seed.mutate()}><Flag size={14} /> Seed milestone plan</button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 mb-4">
        <KpiCard label="Budget" value={inrShort(p.budget)} sub={`${inrShort(p.spent)} spent`} />
        <KpiCard label="Margin" value={`${p.budget > 0 ? Math.round(((p.budget - p.spent) / p.budget) * 100) : 0}%`} sub="Budget vs spend" tone={p.spent > p.budget ? 'danger' : 'success'} />
        <KpiCard label="Progress" value={`${p.progress}%`} sub={`${p.milestones.filter((m: any) => m.status === 'done').length}/${p.milestones.length} milestones`} tone="info" />
        <KpiCard label="Open tasks" value={p.tasks.filter((t: any) => t.status !== 'done').length} sub={`${p.tasks.length} total`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <div className="card card-pad">
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <div>
              <div className="text-[14px] font-semibold">Milestones</div>
              <span className="text-[12px] muted">{inr(p.milestones.reduce((s: number, m: any) => s + Number(m.amount), 0))} billable</span>
            </div>
            {can('projects:write') ? (
              <button type="button" className="btn btn-sm" onClick={() => setMilestoneOpen((v) => !v)}>
                <Plus size={13} /> Add milestone
              </button>
            ) : null}
          </div>
          {milestoneOpen && can('projects:write') ? (
            <div className="card card-pad mb-3 space-y-2.5" style={{ background: 'var(--surface-2)' }}>
              <input
                className="input"
                placeholder="Milestone name (e.g. UAT Sign-off)"
                value={milestoneName}
                onChange={(e) => setMilestoneName(e.target.value)}
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select className="select" value={milestonePhase} onChange={(e) => setMilestonePhase(e.target.value)}>
                  {['advance', 'frd', 'development', 'uat', 'golive'].map((ph) => (
                    <option key={ph} value={ph}>{titleCase(ph)}</option>
                  ))}
                </select>
                <input className="input" type="date" value={milestoneDue} onChange={(e) => setMilestoneDue(e.target.value)} />
                <input className="input" type="number" min="0" placeholder="Billable ₹" value={milestoneAmount} onChange={(e) => setMilestoneAmount(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn btn-sm" onClick={() => setMilestoneOpen(false)}>Cancel</button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!milestoneName.trim() || addMilestone.isPending}
                  onClick={() => addMilestone.mutate()}
                >
                  Save milestone
                </button>
              </div>
            </div>
          ) : null}
          {p.milestones.length ? (
            <div className="space-y-1">
              {p.milestones.map((m: any) => (
                <div key={m.id} className="flex items-center gap-3 py-2.5" style={{ borderBottom: '1px solid var(--line)' }}>
                  <button
                    className="btn btn-ghost btn-icon btn-sm"
                    disabled={!can('projects:write') || toggleMilestone.isPending}
                    onClick={() => toggleMilestone.mutate({ milestoneId: m.id, status: m.status === 'done' ? 'pending' : 'done' })}
                    title={m.status === 'done' ? 'Reopen milestone' : 'Mark complete'}
                  >
                    {m.status === 'done'
                      ? <CheckCircle2 size={17} color="var(--success)" />
                      : <Circle size={17} style={{ color: 'var(--ink-muted)' }} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium">{m.name}</div>
                    <div className="text-[11.5px] muted">
                      {titleCase(m.phase)} · due {fmtDate(m.due_on)} · {m.invoice_pct}% of contract
                    </div>
                  </div>
                  <span className="mono text-[12.5px]">{inrShort(m.amount)}</span>
                  <Badge value={m.status} />
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[13px] muted py-6 text-center">
              No milestone plan yet. Seed the standard Advance → FRD → Development → UAT → Go-live plan.
            </div>
          )}
          <div className="mt-4">
            <Progress value={p.progress} />
          </div>
        </div>

        <div className="card card-pad">
          <div className="flex items-center justify-between mb-3">
            <div className="text-[14px] font-semibold">Tasks</div>
            <ListChecks size={15} style={{ color: 'var(--ink-muted)' }} />
          </div>
          {can('projects:write') ? (
            <div className="flex gap-2 mb-3">
              <input className="input" placeholder="Add a task…" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
              <button className="btn btn-sm" disabled={!taskTitle || addTask.isPending} onClick={() => addTask.mutate()}>
                <Plus size={14} />
              </button>
            </div>
          ) : null}
          <div className="space-y-1">
            {p.tasks.map((t: any) => (
              <div key={t.id} className="flex items-center gap-2.5 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                <input
                  type="checkbox"
                  checked={t.status === 'done'}
                  disabled={!can('projects:write')}
                  onChange={(e) => toggleTask.mutate({ taskId: t.id, status: e.target.checked ? 'done' : 'todo' })}
                  style={{ accentColor: 'var(--brand)' }}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[12.8px]" style={{ textDecoration: t.status === 'done' ? 'line-through' : 'none', opacity: t.status === 'done' ? 0.6 : 1 }}>
                    {t.title}
                  </div>
                  <div className="text-[11px] muted">
                    {t.assignee_name ?? 'Unassigned'} · due {fmtDate(t.due_on)} · {Number(t.logged_hrs ?? 0)}h logged
                  </div>
                </div>
                {can('projects:write') ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm mono"
                    title="Log +1 hour"
                    onClick={() => logTaskHours.mutate({ taskId: t.id, logged_hrs: Number(t.logged_hrs ?? 0) + 1 })}
                  >
                    +1h
                  </button>
                ) : null}
                <Badge value={t.status} />
              </div>
            ))}
            {!p.tasks.length ? <div className="text-[13px] muted py-6 text-center">No tasks yet.</div> : null}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-4">
        <div className="card card-pad">
          <div className="text-[14px] font-semibold mb-3">Raised tickets</div>
          {p.tickets.length ? p.tickets.map((t: any) => (
            <Link key={t.id} to={`/tickets/${t.id}`} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="min-w-0 flex-1">
                <div className="text-[12.8px] truncate">{t.subject}</div>
                <div className="text-[11px] muted mono">{t.code}</div>
              </div>
              <Badge value={t.priority} />
              <Badge value={t.status} />
            </Link>
          )) : <div className="text-[13px] muted">No tickets linked to this project.</div>}
        </div>
        <div className="card card-pad">
          <div className="text-[14px] font-semibold mb-3">Invoiced against this project</div>
          {p.invoices.length ? p.invoices.map((i: any) => (
            <Link key={i.id} to={`/invoices/${i.id}`} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="min-w-0 flex-1">
                <div className="text-[12.8px] mono">{i.code}</div>
                <div className="text-[11px] muted">{fmtDate(i.invoice_date)}</div>
              </div>
              <Badge value={i.status} />
              <span className="mono text-[12.5px]">{inr(i.total)}</span>
            </Link>
          )) : <div className="text-[13px] muted">Nothing invoiced yet.</div>}
        </div>
      </div>

      {id ? (
        <div className="mt-4">
          <RecordTimeline entity="projects" recordId={id} />
        </div>
      ) : null}
    </div>
  );
}
