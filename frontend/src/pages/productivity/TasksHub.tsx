import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle2, Clock, ListChecks, Plus, RefreshCw,
  RotateCcw, Sparkles, Trash2, UserPlus, Users, X, Play, Link2, Paperclip,
} from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, dateTime, titleCase } from '@/lib/format';
import { Avatar, Badge, EmptyState, KpiCard, Modal, Progress, Spinner, useToast } from '@/components/ui/Primitives';
import { ProductivityNav } from '@/components/productivity/ProductivityNav';

interface Props {
  initialMode?: 'overview' | 'my' | 'team' | 'assigned_by_me' | 'all' | 'board' | 'recurring' | 'templates';
}

const KANBAN_COLS = [
  { key: 'open', label: 'Open' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'waiting', label: 'Waiting' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'completed', label: 'Completed' },
];

const CATEGORIES = ['sales', 'customer', 'project', 'support', 'finance', 'marketing', 'internal'];

function taskOriginInfo(origin?: string): { label: string; color: string } {
  if (origin === 'ai') return { label: 'AI Task', color: 'var(--accent-sky-strong)' };
  if (origin === 'system') return { label: 'System Task', color: 'var(--warning)' };
  return { label: 'Manual', color: 'var(--ink-muted)' };
}

export default function TasksHub({ initialMode = 'overview' }: Props) {
  const { can, me } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTaskId = searchParams.get('id');

  const [view, setView] = useState<string>(
    initialMode === 'my'
      ? 'my'
      : initialMode === 'team'
      ? 'team'
      : initialMode === 'assigned_by_me'
      ? 'assigned_by_me'
      : initialMode === 'templates'
      ? 'templates'
      : 'all',
  );
  const [displayMode, setDisplayMode] = useState<'list' | 'board' | 'timeline' | 'workload' | 'recurring' | 'templates'>(
    initialMode === 'board'
      ? 'board'
      : initialMode === 'recurring'
      ? 'recurring'
      : initialMode === 'templates'
      ? 'templates'
      : 'list',
  );
  const [category, setCategory] = useState('all');
  const [priority, setPriority] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [q, setQ] = useState('');

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(urlTaskId);

  useEffect(() => {
    if (urlTaskId) setSelectedTaskId(urlTaskId);
  }, [urlTaskId]);

  const closeTaskDetail = () => {
    setSelectedTaskId(null);
    if (searchParams.has('id')) {
      const next = new URLSearchParams(searchParams);
      next.delete('id');
      setSearchParams(next, { replace: true });
    }
  };
  const [createOpen, setCreateOpen] = useState(false);
  const [recurrenceOpen, setRecurrenceOpen] = useState(false);
  const [aiNotesOpen, setAiNotesOpen] = useState(false);
  const [completeModal, setCompleteModal] = useState<{ id: string; code: string } | null>(null);
  const [completeNotes, setCompleteNotes] = useState('');
  const [completeOutcome, setCompleteOutcome] = useState('Completed');
  const [completeHours, setCompleteHours] = useState('1');

  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    category: 'sales',
    task_type: 'follow_up',
    priority: 'normal',
    due_date: '',
    owner_id: me?.user.id ?? '',
    reviewer_id: '',
    assignee_ids: [] as string[],
    estimated_hours: 1,
    lead_id: '',
    account_id: '',
    opportunity_id: '',
    checklistsText: '',
  });

  const [newRule, setNewRule] = useState({
    title: '',
    description: '',
    category: 'sales',
    priority: 'normal',
    frequency: 'weekly',
    interval_count: 1,
    owner_id: me?.user.id ?? '',
    estimated_hours: 1,
    checklistText: '',
  });

  const [meetingNotes, setMeetingNotes] = useState('');
  const [autoCreateAiTasks, setAutoCreateAiTasks] = useState(true);
  const [aiExtraction, setAiExtraction] = useState<any>(null);

  const [newCheckItem, setNewCheckItem] = useState('');
  const [newComment, setNewComment] = useState('');
  const [newAttName, setNewAttName] = useState('');
  const [newAttUrl, setNewAttUrl] = useState('');
  const [reassignOwner, setReassignOwner] = useState('');

  const { data: teamRes } = useQuery({ queryKey: ['team'], queryFn: () => api<{ data: any[] }>('/team') });
  const { data: leadsRes } = useQuery({ queryKey: ['leads-mini'], enabled: createOpen, queryFn: () => api<{ data: any[] }>('/leads?pageSize=50') });
  const { data: accountsRes } = useQuery({ queryKey: ['accounts-mini'], enabled: createOpen, queryFn: () => api<{ data: any[] }>('/accounts?pageSize=50') });

  const effectiveView = displayMode === 'templates' ? 'templates' : view;

  const { data: tasksRes, isLoading } = useQuery({
    queryKey: ['tasks', effectiveView, category, priority, statusFilter, q, displayMode],
    enabled: displayMode !== 'workload' && displayMode !== 'recurring',
    queryFn: () =>
      api<{ data: any[]; meta: { total: number; summary: any } }>(
        `/tasks${qs({
          view: effectiveView,
          category,
          priority,
          status: statusFilter,
          q,
          pageSize: displayMode === 'board' ? 100 : 50,
        })}`,
      ),
  });

  const { data: workloadRes, isLoading: workloadLoading } = useQuery({
    queryKey: ['tasks-workload'],
    enabled: displayMode === 'workload',
    queryFn: () => api<{ data: any[] }>('/tasks/workload'),
  });

  const { data: recurrenceRes, isLoading: recLoading } = useQuery({
    queryKey: ['tasks-recurrence'],
    enabled: displayMode === 'recurring',
    queryFn: () => api<{ data: any[] }>('/tasks/recurrence'),
  });

  const { data: detailRes, isLoading: detailLoading } = useQuery({
    queryKey: ['task-detail', selectedTaskId],
    enabled: Boolean(selectedTaskId),
    queryFn: () => api<{ data: any }>(`/tasks/${selectedTaskId}`),
  });

  const invalidateTasks = () => {
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['tasks-workload'] });
    if (selectedTaskId) qc.invalidateQueries({ queryKey: ['task-detail', selectedTaskId] });
  };

  const createTask = useMutation({
    mutationFn: () =>
      api('/tasks', {
        method: 'POST',
        body: {
          title: newTask.title,
          description: newTask.description || null,
          category: newTask.category,
          task_type: newTask.task_type,
          priority: newTask.priority,
          due_date: newTask.due_date ? new Date(newTask.due_date).toISOString() : null,
          owner_id: newTask.owner_id || undefined,
          reviewer_id: newTask.reviewer_id || null,
          assignee_ids: newTask.assignee_ids,
          estimated_hours: Number(newTask.estimated_hours) || 0,
          is_template: displayMode === 'templates',
          lead_id: newTask.lead_id || null,
          account_id: newTask.account_id || null,
          opportunity_id: newTask.opportunity_id || null,
          checklists: newTask.checklistsText.split('\n').map((s) => s.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => {
      toast.push('Task created', 'success');
      setCreateOpen(false);
      setNewTask({
        title: '', description: '', category: 'sales', task_type: 'follow_up', priority: 'normal',
        due_date: '', owner_id: me?.user.id ?? '', reviewer_id: '', assignee_ids: [],
        estimated_hours: 1, lead_id: '', account_id: '', opportunity_id: '', checklistsText: '',
      });
      invalidateTasks();
    },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to create task', 'error'),
  });

  const patchTask = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api(`/tasks/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      toast.push('Task updated', 'success');
      invalidateTasks();
    },
    onError: (err: any) => toast.push(err?.message ?? 'Could not update task', 'error'),
  });

  const completeTask = useMutation({
    mutationFn: () =>
      api(`/tasks/${completeModal!.id}/complete`, {
        method: 'POST',
        body: { completion_notes: completeNotes, outcome: completeOutcome, actual_hours: Number(completeHours) || 0 },
      }),
    onSuccess: () => {
      toast.push(`Task ${completeModal?.code} completed`, 'success');
      setCompleteModal(null);
      setCompleteNotes('');
      invalidateTasks();
    },
    onError: (err: any) => toast.push(err?.message ?? 'Could not complete task', 'error'),
  });

  const reopenTask = useMutation({
    mutationFn: (id: string) => api(`/tasks/${id}/reopen`, { method: 'POST', body: { reason: 'Reopened from task workspace' } }),
    onSuccess: () => { toast.push('Task reopened', 'info'); invalidateTasks(); },
    onError: (err: any) => toast.push(err?.message ?? 'Could not reopen task', 'error'),
  });

  const reassignTask = useMutation({
    mutationFn: ({ id, owner_id }: { id: string; owner_id: string }) =>
      api(`/tasks/${id}/assign`, { method: 'POST', body: { owner_id } }),
    onSuccess: () => { toast.push('Task reassigned', 'success'); setReassignOwner(''); invalidateTasks(); },
    onError: (err: any) => toast.push(err?.message ?? 'Reassignment failed', 'error'),
  });

  const toggleChecklist = useMutation({
    mutationFn: ({ taskId, itemId, is_done }: { taskId: string; itemId: string; is_done: boolean }) =>
      api(`/tasks/${taskId}/checklists/${itemId}`, { method: 'PATCH', body: { is_done } }),
    onSuccess: () => invalidateTasks(),
  });

  const addChecklist = useMutation({
    mutationFn: () => api(`/tasks/${selectedTaskId}/checklists`, { method: 'POST', body: { title: newCheckItem } }),
    onSuccess: () => { setNewCheckItem(''); invalidateTasks(); },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to add checklist item', 'error'),
  });

  const addComment = useMutation({
    mutationFn: () => api(`/tasks/${selectedTaskId}/comments`, { method: 'POST', body: { body: newComment } }),
    onSuccess: () => { setNewComment(''); invalidateTasks(); },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to post comment', 'error'),
  });

  const addAttachment = useMutation({
    mutationFn: () => api(`/tasks/${selectedTaskId}/attachments`, { method: 'POST', body: { file_name: newAttName, file_url: newAttUrl } }),
    onSuccess: () => { setNewAttName(''); setNewAttUrl(''); toast.push('Attachment added', 'success'); invalidateTasks(); },
    onError: (err: any) => toast.push(err?.message ?? 'Invalid attachment URL', 'error'),
  });

  const createRecurrence = useMutation({
    mutationFn: () =>
      api('/tasks/recurrence', {
        method: 'POST',
        body: {
          title: newRule.title,
          description: newRule.description || null,
          category: newRule.category,
          priority: newRule.priority,
          frequency: newRule.frequency,
          interval_count: Number(newRule.interval_count) || 1,
          owner_id: newRule.owner_id || undefined,
          estimated_hours: Number(newRule.estimated_hours) || 1,
          checklist_template: newRule.checklistText.split('\n').map((s) => s.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => {
      toast.push('Recurring task schedule created', 'success');
      setRecurrenceOpen(false);
      setNewRule({ title: '', description: '', category: 'sales', priority: 'normal', frequency: 'weekly', interval_count: 1, owner_id: me?.user.id ?? '', estimated_hours: 1, checklistText: '' });
      qc.invalidateQueries({ queryKey: ['tasks-recurrence'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to create recurring rule', 'error'),
  });

  const runRecurrenceNow = useMutation({
    mutationFn: (id: string) => api(`/tasks/recurrence/${id}/run`, { method: 'POST' }),
    onSuccess: (res: any) => {
      toast.push(`Generated task ${res?.data?.code ?? ''}`, 'success');
      qc.invalidateQueries({ queryKey: ['tasks-recurrence'] });
      invalidateTasks();
    },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to run recurrence rule', 'error'),
  });

  const deleteRecurrence = useMutation({
    mutationFn: (id: string) => api(`/tasks/recurrence/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.push('Recurrence rule removed', 'info');
      qc.invalidateQueries({ queryKey: ['tasks-recurrence'] });
    },
  });

  const extractMeetingTasks = useMutation({
    mutationFn: () =>
      api<{ data: any }>('/productivity/ai/meeting-to-tasks', {
        method: 'POST',
        body: { notes: meetingNotes, autoCreateTasks: autoCreateAiTasks },
      }),
    onSuccess: (res) => {
      setAiExtraction(res.data);
      if (res.data.createdTasks?.length) {
        toast.push(`flo AI created ${res.data.createdTasks.length} actionable task(s)`, 'success');
        invalidateTasks();
      } else {
        toast.push('flo AI extracted meeting summary and tasks', 'success');
      }
    },
    onError: (err: any) => toast.push(err?.message ?? 'flo AI extraction failed', 'error'),
  });

  const tasks = tasksRes?.data ?? [];
  const summary = tasksRes?.meta?.summary ?? {};
  const team = teamRes?.data ?? [];
  const detail = detailRes?.data;

  return (
    <div className="space-y-4">
      <ProductivityNav />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">
            {displayMode === 'templates'
              ? 'Task Templates'
              : displayMode === 'recurring'
              ? 'Recurring Tasks'
              : displayMode === 'board'
              ? 'Task Board'
              : initialMode === 'my'
              ? 'My Tasks'
              : initialMode === 'team'
              ? 'Team Tasks'
              : initialMode === 'assigned_by_me'
              ? 'Assigned by Me'
              : initialMode === 'all'
              ? 'All Tasks'
              : 'Tasks & Work Management'}
          </h1>
          <p className="muted text-[13px] mt-0.5">
            Create, assign, track checklists, monitor employee workload, and automate operational work across FLO360.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can('ai:use') && (
            <button className="btn btn-secondary" onClick={() => { setAiExtraction(null); setAiNotesOpen(true); }}>
              <Sparkles size={14} /> Meeting Notes to Tasks
            </button>
          )}
          {displayMode === 'recurring' && can('tasks:write') && (
            <button className="btn btn-primary" onClick={() => setRecurrenceOpen(true)}>
              <Plus size={14} /> New Recurring Rule
            </button>
          )}
          {displayMode !== 'recurring' && can('tasks:write') && (
            <button className="btn btn-primary" onClick={() => setCreateOpen(true)}>
              <Plus size={14} /> {displayMode === 'templates' ? 'New Template' : 'New Task'}
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard label="Active Tasks" value={summary.active ?? 0} icon={<ListChecks size={16} />} />
        <KpiCard label="My Open" value={summary.my_open ?? 0} icon={<CheckCircle2 size={16} />} tone="info" />
        <KpiCard label="Due Today" value={summary.due_today ?? 0} icon={<Clock size={16} />} tone="warning" />
        <KpiCard label="Overdue" value={summary.overdue ?? 0} icon={<AlertTriangle size={16} />} tone="danger" />
        <KpiCard label="Completed" value={summary.completed ?? 0} icon={<CheckCircle2 size={16} />} tone="success" />
      </div>

      {/* View Switcher & Display Mode */}
      <div className="card card-pad space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: 'All Tasks' },
              { id: 'my', label: 'My Tasks' },
              { id: 'assigned_by_me', label: 'Assigned by Me' },
              { id: 'today', label: "Today's Tasks" },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'overdue', label: 'Overdue' },
              { id: 'completed', label: 'Completed' },
            ].map((v) => (
              <button
                key={v.id}
                className={`btn btn-sm ${view === v.id && displayMode !== 'workload' && displayMode !== 'recurring' && displayMode !== 'templates' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => {
                  setView(v.id);
                  if (displayMode === 'workload' || displayMode === 'recurring' || displayMode === 'templates') setDisplayMode('list');
                }}
              >
                {v.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg p-1" style={{ background: 'var(--surface-3)' }}>
            {[
              { id: 'list', label: 'List' },
              { id: 'board', label: 'Kanban' },
              { id: 'timeline', label: 'Timeline' },
              { id: 'workload', label: 'Workload' },
              { id: 'recurring', label: 'Recurring' },
              { id: 'templates', label: 'Templates' },
            ].map((m) => (
              <button
                key={m.id}
                className={`px-2.5 py-1 rounded-md text-[12px] font-medium ${displayMode === m.id ? 'bg-[var(--surface)] shadow-xs text-[var(--ink)]' : 'muted'}`}
                onClick={() => setDisplayMode(m.id as any)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {displayMode !== 'workload' && displayMode !== 'recurring' && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <input
              className="input"
              placeholder="Search task code, title, description…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
            </select>
            <select className="select" value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="all">All priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
            <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="waiting">Waiting</option>
              <option value="blocked">Blocked</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {displayMode === 'recurring' ? (
        <div className="card overflow-hidden">
          {recLoading ? <Spinner label="Loading recurring schedules" /> : (recurrenceRes?.data ?? []).length === 0 ? (
            <EmptyState
              title="No recurring task rules yet"
              body="Automate weekly finance collections, pipeline hygiene reviews, or monthly AMC audits."
              action={can('tasks:write') ? <button className="btn btn-primary" onClick={() => setRecurrenceOpen(true)}><Plus size={14} /> New Recurring Rule</button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Rule Title</th>
                    <th>Category</th>
                    <th>Frequency</th>
                    <th>Owner</th>
                    <th>Next Run</th>
                    <th>Generated</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(recurrenceRes?.data ?? []).map((r: any) => (
                    <tr key={r.id}>
                      <td>
                        <div className="font-medium">{r.title}</div>
                        {r.description && <div className="text-[12px] muted truncate max-w-[320px]">{r.description}</div>}
                      </td>
                      <td><Badge value={r.category} /></td>
                      <td className="mono text-[12.5px]">Every {r.interval_count} {r.frequency}</td>
                      <td>{r.owner_name ?? '—'}</td>
                      <td className="mono text-[12.5px]">{date(r.next_run_at)}</td>
                      <td className="mono">{r.generated_count ?? 0}</td>
                      <td><Badge value={r.is_active ? 'active' : 'paused'} /></td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1">
                          {can('tasks:write') && (
                            <button className="btn btn-secondary btn-sm" onClick={() => runRecurrenceNow.mutate(r.id)}>
                              <Play size={12} /> Generate Now
                            </button>
                          )}
                          {can('tasks:delete') && (
                            <button className="btn btn-ghost btn-sm" onClick={() => deleteRecurrence.mutate(r.id)} title="Delete rule">
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : displayMode === 'workload' ? (
        <div className="card overflow-hidden">
          {workloadLoading ? <Spinner label="Loading team workload" /> : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Role / Team</th>
                    <th>Open Tasks</th>
                    <th>In Progress</th>
                    <th>Overdue</th>
                    <th>Completed</th>
                    <th>Est / Actual Hrs</th>
                    <th>Active Leads / Cap</th>
                  </tr>
                </thead>
                <tbody>
                  {(workloadRes?.data ?? []).map((emp: any) => {
                    const util = Math.min(100, Math.round((Number(emp.active_leads) / Math.max(1, Number(emp.max_active_leads))) * 100));
                    return (
                      <tr key={emp.id}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <Avatar name={emp.full_name} size={28} />
                            <div>
                              <div className="font-medium">{emp.full_name}</div>
                              <div className="text-[11.5px] muted">{emp.title}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="text-[12.5px]">{emp.role_name}</div>
                          <div className="text-[11.5px] muted">{emp.team}</div>
                        </td>
                        <td className="mono font-semibold">{emp.open_tasks}</td>
                        <td className="mono">{emp.in_progress_tasks}</td>
                        <td className="mono" style={{ color: Number(emp.overdue_tasks) > 0 ? 'var(--danger)' : undefined }}>
                          {emp.overdue_tasks}
                        </td>
                        <td className="mono" style={{ color: 'var(--success)' }}>{emp.completed_tasks}</td>
                        <td className="mono text-[12.5px]">{Number(emp.open_estimated_hours).toFixed(1)}h / {Number(emp.total_actual_hours).toFixed(1)}h</td>
                        <td style={{ minWidth: 160 }}>
                          <div className="text-[11.5px] mono mb-1">{emp.active_leads} / {emp.max_active_leads} leads</div>
                          <Progress value={util} tone={util >= 85 ? 'red' : util >= 65 ? 'amber' : 'green'} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : isLoading ? (
        <Spinner label="Loading tasks" />
      ) : tasks.length === 0 ? (
        <EmptyState
          title="No tasks match this view"
          body="Create a task manually, generate from meeting notes with flo AI, or adjust filters."
          action={can('tasks:write') ? <button className="btn btn-primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> New Task</button> : undefined}
        />
      ) : displayMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3">
          {KANBAN_COLS.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.key);
            return (
              <div key={col.key} className="card p-3 flex flex-col gap-2.5" style={{ background: 'var(--surface-2)' }}>
                <div className="flex items-center justify-between px-1">
                  <span className="font-semibold text-[13px]">{col.label}</span>
                  <span className="mono text-[12px] muted">{colTasks.length}</span>
                </div>
                <div className="space-y-2">
                  {colTasks.map((tk) => (
                    <div
                      key={tk.id}
                      className="p-3 rounded-xl cursor-pointer transition-colors hover:border-[var(--ink)]"
                      style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                      onClick={() => setSelectedTaskId(tk.id)}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] muted mono">
                        <span>
                          {tk.code} · <span style={{ color: taskOriginInfo(tk.source_origin).color, fontWeight: 600 }}>{taskOriginInfo(tk.source_origin).label}</span>
                        </span>
                        <Badge value={tk.priority} />
                      </div>
                      <div className="font-medium text-[13px] mt-1 leading-snug">{tk.title}</div>
                      <div className="flex items-center justify-between mt-2 text-[11.5px] muted">
                        <span>{tk.owner_name ?? 'Unassigned'}</span>
                        <span className="mono">{tk.due_date ? date(tk.due_date) : 'No due'}</span>
                      </div>
                      {tk.checklist_total > 0 && (
                        <div className="mt-2">
                          <Progress value={tk.progress_pct} />
                        </div>
                      )}
                      {can('tasks:write') && col.key !== 'completed' && (
                        <div className="mt-2 pt-2 flex justify-end gap-1" style={{ borderTop: '1px solid var(--line)' }} onClick={(e) => e.stopPropagation()}>
                          {col.key === 'open' && (
                            <button className="btn btn-ghost btn-sm text-[11px]" onClick={() => patchTask.mutate({ id: tk.id, body: { status: 'in_progress' } })}>
                              Start
                            </button>
                          )}
                          <button className="btn btn-ghost btn-sm text-[11px]" onClick={() => setCompleteModal({ id: tk.id, code: tk.code })}>
                            Complete
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : displayMode === 'timeline' ? (
        <div className="card card-pad space-y-2.5">
          {tasks.map((tk) => {
            const overdue = tk.due_date && new Date(tk.due_date) < new Date() && !['completed', 'cancelled'].includes(tk.status);
            return (
              <div
                key={tk.id}
                onClick={() => setSelectedTaskId(tk.id)}
                className="flex flex-wrap items-center gap-4 p-3 rounded-xl cursor-pointer hover:bg-[var(--surface-3)]"
                style={{ border: '1px solid var(--line)' }}
              >
                <div className="w-[115px] shrink-0 mono text-[12px]" style={{ color: overdue ? 'var(--danger)' : 'var(--ink-muted)' }}>
                  {tk.due_date ? date(tk.due_date) : 'No due date'}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-[13.5px]">{tk.code} · {tk.title}</div>
                  <div className="text-[12px] muted">
                    <span style={{ color: taskOriginInfo(tk.source_origin).color, fontWeight: 600 }}>{taskOriginInfo(tk.source_origin).label}</span>
                    {' · '}
                    {tk.owner_name ?? 'Unassigned'} {tk.account_name ? `• ${tk.account_name}` : ''} {tk.lead_code ? `• Lead ${tk.lead_code}` : ''}
                  </div>
                </div>
                <div className="w-[140px]">
                  <Progress value={tk.progress_pct} tone={overdue ? 'red' : tk.status === 'completed' ? 'green' : 'amber'} />
                </div>
                <Badge value={tk.priority} />
                <Badge value={tk.status} />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Category</th>
                  <th>Owner & Assignees</th>
                  <th>Linked Record</th>
                  <th>Due Date</th>
                  <th>Progress</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((tk) => {
                  const overdue = tk.due_date && new Date(tk.due_date) < new Date() && !['completed', 'cancelled'].includes(tk.status);
                  return (
                    <tr key={tk.id} className="cursor-pointer" onClick={() => setSelectedTaskId(tk.id)}>
                      <td>
                        <div className="mono text-[11.5px] muted">
                          {tk.code} · <span style={{ color: taskOriginInfo(tk.source_origin).color, fontWeight: 600 }}>{taskOriginInfo(tk.source_origin).label}</span>
                        </div>
                        <div className="font-medium text-[13.5px]">{tk.title}</div>
                        {tk.checklist_total > 0 && (
                          <div className="text-[11.5px] muted">{tk.checklist_done}/{tk.checklist_total} checklist items</div>
                        )}
                      </td>
                      <td><Badge value={tk.category} /></td>
                      <td>
                        <div className="flex items-center gap-2">
                          <Avatar name={tk.owner_name} size={24} />
                          <div>
                            <div className="text-[13px]">{tk.owner_name ?? 'Unassigned'}</div>
                            {Array.isArray(tk.assignees) && tk.assignees.length > 1 && (
                              <div className="text-[11px] muted">+{tk.assignees.length - 1} collaborator(s)</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="text-[12.5px] muted">
                        {tk.lead_code ? `Lead ${tk.lead_code}` : tk.account_name ?? tk.opportunity_code ?? tk.project_code ?? tk.ticket_code ?? '—'}
                      </td>
                      <td className="mono text-[12.5px]" style={{ color: overdue ? 'var(--danger)' : undefined }}>
                        {tk.due_date ? date(tk.due_date) : '—'}
                      </td>
                      <td><Progress value={tk.progress_pct} tone={tk.status === 'completed' ? 'green' : overdue ? 'red' : undefined} /></td>
                      <td><Badge value={tk.priority} /></td>
                      <td><Badge value={tk.status} /></td>
                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        {can('tasks:write') && tk.status !== 'completed' && tk.status !== 'cancelled' && (
                          <button className="btn btn-secondary btn-sm" onClick={() => setCompleteModal({ id: tk.id, code: tk.code })}>
                            Complete
                          </button>
                        )}
                        {can('tasks:write') && (tk.status === 'completed' || tk.status === 'cancelled') && (
                          <button className="btn btn-ghost btn-sm" onClick={() => reopenTask.mutate(tk.id)}>
                            <RotateCcw size={12} /> Reopen
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Task Detail Drawer */}
      {selectedTaskId && (
        <>
          <div className="overlay" onClick={closeTaskDetail} />
          <div className="drawer" style={{ width: 'min(620px, 95vw)' }}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
              <div>
                <div className="mono text-[12px] muted">{detail?.code ?? 'Task Detail'}</div>
                <div className="font-semibold text-[16px]">{detail?.title ?? 'Loading…'}</div>
              </div>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={closeTaskDetail}>
                <X size={16} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {detailLoading || !detail ? (
                <Spinner label="Loading task details" />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge value={detail.status} />
                    <Badge value={detail.priority} />
                    <Badge value={detail.category} />
                    <span className="text-[12px] muted mono">Due: {detail.due_date ? dateTime(detail.due_date) : 'Unscheduled'}</span>
                    <span className="text-[12px] muted mono">Est: {detail.estimated_hours ?? 0}h / Act: {detail.actual_hours ?? 0}h</span>
                  </div>

                  {detail.description && (
                    <div className="p-3 rounded-xl text-[13px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                      {detail.description}
                    </div>
                  )}

                  {/* Quick Status & Reassign Controls */}
                  {can('tasks:write') && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                      <div>
                        <label className="label">Update Status</label>
                        <select
                          className="select"
                          value={detail.status}
                          onChange={(e) => patchTask.mutate({ id: detail.id, body: { status: e.target.value } })}
                        >
                          <option value="open">Open</option>
                          <option value="in_progress">In Progress</option>
                          <option value="waiting">Waiting</option>
                          <option value="blocked">Blocked</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </div>
                      {can('tasks:assign') && (
                        <div>
                          <label className="label">Reassign Owner ({detail.owner_name ?? 'Unassigned'})</label>
                          <div className="flex gap-1.5">
                            <select className="select flex-1" value={reassignOwner} onChange={(e) => setReassignOwner(e.target.value)}>
                              <option value="">Select employee…</option>
                              {team.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                            </select>
                            <button
                              className="btn btn-secondary btn-sm"
                              disabled={!reassignOwner || reassignTask.isPending}
                              onClick={() => reassignTask.mutate({ id: detail.id, owner_id: reassignOwner })}
                            >
                              <UserPlus size={13} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Checklists */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="font-semibold text-[13.5px]">Checklists & Subtasks</div>
                      <Progress value={detail.progress_pct} />
                    </div>
                    <div className="space-y-1.5">
                      {(detail.checklists ?? []).map((item: any) => (
                        <label
                          key={item.id}
                          className="flex items-center gap-2.5 p-2 rounded-lg cursor-pointer hover:bg-[var(--surface-3)]"
                          style={{ border: '1px solid var(--line)' }}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(item.is_done)}
                            onChange={(e) => toggleChecklist.mutate({ taskId: detail.id, itemId: item.id, is_done: e.target.checked })}
                          />
                          <span className={`text-[13px] flex-1 ${item.is_done ? 'line-through muted' : ''}`}>{item.title}</span>
                        </label>
                      ))}
                    </div>
                    {can('tasks:write') && (
                      <div className="flex gap-2">
                        <input
                          className="input flex-1"
                          placeholder="Add subtask or checklist item…"
                          value={newCheckItem}
                          onChange={(e) => setNewCheckItem(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter' && newCheckItem.trim()) addChecklist.mutate(); }}
                        />
                        <button className="btn btn-secondary btn-sm" disabled={!newCheckItem.trim()} onClick={() => addChecklist.mutate()}>Add</button>
                      </div>
                    )}
                  </div>

                  {/* Attachments */}
                  <div className="space-y-2">
                    <div className="font-semibold text-[13.5px] flex items-center gap-1.5"><Paperclip size={14} /> Attachments ({(detail.attachments ?? []).length})</div>
                    {(detail.attachments ?? []).map((att: any) => (
                      <a key={att.id} href={att.file_url} target="_blank" rel="noreferrer" className="flex items-center justify-between p-2 rounded-lg text-[12.5px] hover:bg-[var(--surface-3)]" style={{ border: '1px solid var(--line)' }}>
                        <span className="inline-flex items-center gap-1.5 font-medium"><Link2 size={13} /> {att.file_name}</span>
                        <span className="muted text-[11.5px]">{att.uploaded_by_name}</span>
                      </a>
                    ))}
                    {can('tasks:write') && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input className="input" placeholder="Document name" value={newAttName} onChange={(e) => setNewAttName(e.target.value)} />
                        <input className="input" placeholder="https://..." value={newAttUrl} onChange={(e) => setNewAttUrl(e.target.value)} />
                        <button className="btn btn-secondary btn-sm" disabled={!newAttName.trim() || !newAttUrl.trim()} onClick={() => addAttachment.mutate()}>Attach Link</button>
                      </div>
                    )}
                  </div>

                  {/* Comments */}
                  <div className="space-y-2">
                    <div className="font-semibold text-[13.5px]">Comments & Internal Notes</div>
                    <div className="space-y-2">
                      {(detail.comments ?? []).map((c: any) => (
                        <div key={c.id} className="p-2.5 rounded-lg text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                          <div className="flex justify-between text-[11.5px] muted">
                            <span className="font-medium text-[var(--ink)]">{c.author_name}</span>
                            <span className="mono">{dateTime(c.created_at)}</span>
                          </div>
                          <div className="mt-1">{c.body}</div>
                        </div>
                      ))}
                    </div>
                    {can('tasks:write') && (
                      <div className="flex gap-2">
                        <input className="input flex-1" placeholder="Write a comment or progress note…" value={newComment} onChange={(e) => setNewComment(e.target.value)} />
                        <button className="btn btn-primary btn-sm" disabled={!newComment.trim()} onClick={() => addComment.mutate()}>Post</button>
                      </div>
                    )}
                  </div>

                  {/* Status History */}
                  <div className="space-y-1.5">
                    <div className="font-semibold text-[13.5px]">Status History</div>
                    {(detail.history ?? []).map((h: any) => (
                      <div key={h.id} className="flex items-center justify-between text-[12px] py-1" style={{ borderBottom: '1px solid var(--line)' }}>
                        <span>{h.from_status ? `${h.from_status} -> ` : ''}<strong>{h.to_status}</strong> {h.note ? `— ${h.note}` : ''}</span>
                        <span className="muted mono">{h.changed_by_name} · {dateTime(h.created_at)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* Create Task / Template Modal */}
      <Modal
        open={createOpen}
        title={displayMode === 'templates' ? 'Create Task Template' : 'Create Task'}
        width={640}
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={!newTask.title.trim() || createTask.isPending} onClick={() => createTask.mutate()}>
              {createTask.isPending ? 'Saving…' : displayMode === 'templates' ? 'Save Template' : 'Create Task'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <label className="label">Task Title *</label>
            <input className="input" value={newTask.title} onChange={(e) => setNewTask({ ...newTask, title: e.target.value })} placeholder="e.g. Follow up on ERP commercial proposal" />
          </div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={newTask.category} onChange={(e) => setNewTask({ ...newTask, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Priority</label>
            <select className="select" value={newTask.priority} onChange={(e) => setNewTask({ ...newTask, priority: e.target.value })}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <div>
            <label className="label">Owner</label>
            <select className="select" value={newTask.owner_id} onChange={(e) => setNewTask({ ...newTask, owner_id: e.target.value })}>
              <option value="">Myself</option>
              {team.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Reviewer (Optional)</label>
            <select className="select" value={newTask.reviewer_id} onChange={(e) => setNewTask({ ...newTask, reviewer_id: e.target.value })}>
              <option value="">None</option>
              {team.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Due Date & Time</label>
            <input type="datetime-local" className="input" value={newTask.due_date} onChange={(e) => setNewTask({ ...newTask, due_date: e.target.value })} />
          </div>
          <div>
            <label className="label">Estimated Hours</label>
            <input type="number" step="0.5" className="input" value={newTask.estimated_hours} onChange={(e) => setNewTask({ ...newTask, estimated_hours: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label">Related Lead</label>
            <select className="select" value={newTask.lead_id} onChange={(e) => setNewTask({ ...newTask, lead_id: e.target.value })}>
              <option value="">None</option>
              {(leadsRes?.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.code} — {l.subject}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Related Account</label>
            <select className="select" value={newTask.account_id} onChange={(e) => setNewTask({ ...newTask, account_id: e.target.value })}>
              <option value="">None</option>
              {(accountsRes?.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.code} — {a.legal_name}</option>)}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="label">Description</label>
            <textarea className="textarea" rows={2} value={newTask.description} onChange={(e) => setNewTask({ ...newTask, description: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <label className="label">Checklist Items (one per line)</label>
            <textarea className="textarea" rows={3} placeholder="Confirm pricing approval&#10;Send GST commercial sheet&#10;Book review call" value={newTask.checklistsText} onChange={(e) => setNewTask({ ...newTask, checklistsText: e.target.value })} />
          </div>
        </div>
      </Modal>

      {/* Complete Task Modal */}
      <Modal
        open={Boolean(completeModal)}
        title={`Complete Task ${completeModal?.code ?? ''}`}
        onClose={() => setCompleteModal(null)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setCompleteModal(null)}>Cancel</button>
            <button className="btn btn-primary" disabled={completeTask.isPending} onClick={() => completeTask.mutate()}>
              {completeTask.isPending ? 'Completing…' : 'Mark Completed'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Outcome</label>
            <input className="input" value={completeOutcome} onChange={(e) => setCompleteOutcome(e.target.value)} />
          </div>
          <div>
            <label className="label">Actual Hours Logged</label>
            <input type="number" step="0.5" className="input" value={completeHours} onChange={(e) => setCompleteHours(e.target.value)} />
          </div>
          <div>
            <label className="label">Completion Notes</label>
            <textarea className="textarea" rows={3} value={completeNotes} onChange={(e) => setCompleteNotes(e.target.value)} placeholder="Summary of completed work and next steps…" />
          </div>
        </div>
      </Modal>

      {/* Recurring Rule Modal */}
      <Modal
        open={recurrenceOpen}
        title="Create Recurring Task Rule"
        onClose={() => setRecurrenceOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setRecurrenceOpen(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={!newRule.title.trim() || createRecurrence.isPending} onClick={() => createRecurrence.mutate()}>
              Create Schedule
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <label className="label">Task Title Template *</label>
            <input className="input" value={newRule.title} onChange={(e) => setNewRule({ ...newRule, title: e.target.value })} placeholder="e.g. Weekly Pipeline Hygiene Audit" />
          </div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={newRule.category} onChange={(e) => setNewRule({ ...newRule, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Frequency</label>
            <select className="select" value={newRule.frequency} onChange={(e) => setNewRule({ ...newRule, frequency: e.target.value })}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="biweekly">Biweekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
            </select>
          </div>
          <div>
            <label className="label">Owner</label>
            <select className="select" value={newRule.owner_id} onChange={(e) => setNewRule({ ...newRule, owner_id: e.target.value })}>
              {team.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Priority</label>
            <select className="select" value={newRule.priority} onChange={(e) => setNewRule({ ...newRule, priority: e.target.value })}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="label">Checklist Template (one per line)</label>
            <textarea className="textarea" rows={3} value={newRule.checklistText} onChange={(e) => setNewRule({ ...newRule, checklistText: e.target.value })} />
          </div>
        </div>
      </Modal>

      {/* AI Meeting Notes -> Tasks Modal */}
      <Modal
        open={aiNotesOpen}
        title="flo AI · Convert Meeting / Call Notes into Tasks"
        width={640}
        onClose={() => setAiNotesOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setAiNotesOpen(false)}>Close</button>
            <button className="btn btn-primary" disabled={meetingNotes.trim().length < 15 || extractMeetingTasks.isPending} onClick={() => extractMeetingTasks.mutate()}>
              <Sparkles size={14} /> {extractMeetingTasks.isPending ? 'Analyzing with flo…' : 'Summarize & Extract Tasks'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[12.5px] muted">
            Paste raw call transcripts or meeting minutes. flo AI generates an executive summary, recommends the optimal follow-up cadence, and creates structured CRM tasks.
          </p>
          <textarea
            className="textarea"
            rows={5}
            placeholder="Paste meeting notes here (at least 15 characters)…"
            value={meetingNotes}
            onChange={(e) => setMeetingNotes(e.target.value)}
          />
          <label className="flex items-center gap-2 text-[13px] cursor-pointer">
            <input type="checkbox" checked={autoCreateAiTasks} onChange={(e) => setAutoCreateAiTasks(e.target.checked)} />
            <span>Automatically create extracted tasks in my Tasks list</span>
          </label>
          {aiExtraction && (
            <div className="p-3.5 rounded-xl space-y-2.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
              <div className="font-semibold text-[13.5px]">Summary</div>
              <div className="text-[13px]">{aiExtraction.summary}</div>
              <div className="text-[12px] muted">
                Recommended follow-up: <strong>in {aiExtraction.recommendedFollowUpDays} day(s)</strong> — {aiExtraction.recommendedNextAction}
              </div>
              <div className="font-semibold text-[13px] pt-1">Extracted Tasks ({(aiExtraction.tasks ?? []).length})</div>
              <div className="space-y-1.5">
                {(aiExtraction.tasks ?? []).map((t: any, idx: number) => (
                  <div key={idx} className="p-2 rounded-lg text-[12.5px] flex items-center justify-between gap-2" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                    <span>{t.title}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge value={t.category} />
                      <Badge value={t.priority} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
