import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, BarChart3, Bell, Calendar, CheckCircle2, Play, Save, Sparkles, Workflow, Zap,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime, titleCase } from '@/lib/format';
import { Badge, EmptyState, KpiCard, Progress, Spinner, useToast } from '@/components/ui/Primitives';
import { BrandedReportHeader } from '@/components/ui/CompanyBrand';
import { ProductivityNav } from '@/components/productivity/ProductivityNav';

interface Props {
  section: 'automation' | 'reports' | 'settings';
}

export default function ProductivityReportsAndSettings({ section }: Props) {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();

  // Automation Queries
  const { data: autoRes, isLoading: autoLoading } = useQuery({
    queryKey: ['prod-automation'],
    enabled: section === 'automation',
    queryFn: () => api<{ data: { workflows: any[]; runs: any[]; catalog: any[] } }>('/productivity/automation'),
  });

  // Reports & AI Briefing Queries
  const { data: reportRes, isLoading: reportLoading } = useQuery({
    queryKey: ['prod-reports'],
    enabled: section === 'reports',
    queryFn: () => api<{ data: any }>('/productivity/reports'),
  });

  const { data: briefingRes } = useQuery({
    queryKey: ['prod-ai-briefing'],
    enabled: section === 'reports',
    queryFn: () => api<{ data: any }>('/productivity/ai/briefing'),
  });

  // Settings Query
  const { data: settingsRes, isLoading: settingsLoading } = useQuery({
    queryKey: ['prod-settings'],
    enabled: section === 'settings',
    queryFn: () => api<{ data: any }>('/productivity/settings'),
  });

  const [settingsForm, setSettingsForm] = useState<any>(null);
  useEffect(() => {
    if (settingsRes?.data) setSettingsForm(settingsRes.data);
  }, [settingsRes?.data]);

  const seedDefaults = useMutation({
    mutationFn: () => api<{ data: { created: number } }>('/productivity/automation/seed-defaults', { method: 'POST' }),
    onSuccess: (res) => {
      toast.push(`Installed ${res.data.created} FLO360 productivity automation rule(s)`, 'success');
      qc.invalidateQueries({ queryKey: ['prod-automation'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to install rules', 'error'),
  });

  const runWorkflow = useMutation({
    mutationFn: (id: string) => api<{ data: { createdTasks: number } }>(`/productivity/automation/${id}/run`, { method: 'POST' }),
    onSuccess: (res) => {
      toast.push(
        res.data.createdTasks > 0
          ? `Workflow created ${res.data.createdTasks} task(s)`
          : 'Workflow executed (idempotent check: no duplicate tasks created)',
        'success',
      );
      qc.invalidateQueries({ queryKey: ['prod-automation'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Workflow run failed', 'error'),
  });

  const runEscalations = useMutation({
    mutationFn: () => api<{ data: { escalated: number } }>('/productivity/escalations/run', { method: 'POST' }),
    onSuccess: (res) => {
      toast.push(`Escalated ${res.data.escalated} overdue task(s)`, 'info');
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Escalation sweep failed', 'error'),
  });

  const saveSettings = useMutation({
    mutationFn: () =>
      api('/productivity/settings', {
        method: 'PATCH',
        body: {
          timezone: settingsForm.timezone,
          reassign_open_tasks_policy: settingsForm.reassign_open_tasks_policy,
          require_transfer_approval: settingsForm.require_transfer_approval,
          allow_rep_single_assign: settingsForm.allow_rep_single_assign,
          neglected_lead_days: Number(settingsForm.neglected_lead_days) || 5,
          overdue_escalation_hours: Number(settingsForm.overdue_escalation_hours) || 24,
          outlook_sync_config: settingsForm.outlook_sync_config,
          notification_prefs: settingsForm.notification_prefs,
        },
      }),
    onSuccess: () => {
      toast.push('Productivity module settings saved', 'success');
      qc.invalidateQueries({ queryKey: ['prod-settings'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Could not save settings', 'error'),
  });

  if (section === 'automation') {
    const workflows = autoRes?.data?.workflows ?? [];
    const runs = autoRes?.data?.runs ?? [];
    return (
      <div className="space-y-4">
        <ProductivityNav />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="page-title">Task & Activity Automation Engine</h1>
            <p className="muted text-[13px] mt-0.5">
              Idempotent, retry-safe trigger-action rules across leads, demos, proposals, overdue invoices, support SLAs, AMC renewals, and project milestones.
            </p>
          </div>
          {can('workflows:write') && (
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-secondary" disabled={runEscalations.isPending} onClick={() => runEscalations.mutate()}>
                <AlertTriangle size={14} /> Run Overdue Escalations
              </button>
              <button className="btn btn-primary" disabled={seedDefaults.isPending} onClick={() => seedDefaults.mutate()}>
                <Zap size={14} /> Install All 13 Standard Rules
              </button>
            </div>
          )}
        </div>

        <div className="card overflow-hidden">
          {autoLoading ? <Spinner /> : workflows.length === 0 ? (
            <EmptyState
              title="No automation rules active yet"
              body="Click 'Install All 13 Standard Rules' to activate FLO360's full CRM task & activity automation suite."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Workflow Rule</th>
                    <th>Entity / Trigger</th>
                    <th>Action</th>
                    <th>Runs</th>
                    <th>Last Run</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {workflows.map((w: any) => (
                    <tr key={w.id}>
                      <td>
                        <div className="font-medium text-[13px]">{w.name}</div>
                        <div className="mono text-[11.5px] muted">{w.condition}</div>
                      </td>
                      <td>
                        <Badge value={w.entity} />
                        <div className="text-[11.5px] muted mt-0.5">{w.trigger}</div>
                      </td>
                      <td className="text-[12.5px] max-w-[260px]">{w.action}</td>
                      <td className="mono">{w.runs ?? 0}</td>
                      <td className="mono text-[12px] muted">{w.last_run_at ? dateTime(w.last_run_at) : 'Never'}</td>
                      <td><Badge value={w.is_active ? 'active' : 'paused'} /></td>
                      <td className="text-right">
                        {can('workflows:write') && (
                          <button className="btn btn-secondary btn-sm" onClick={() => runWorkflow.mutate(w.id)}>
                            <Play size={12} /> Run Now
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card overflow-hidden">
          <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
            Recent Automation Execution Logs ({runs.length})
          </div>
          {runs.length === 0 ? (
            <div className="p-6 text-center muted text-[13px]">Run any automation rule above to see idempotent execution logs.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Trigger</th><th>Status</th><th>Result</th><th>Timestamp</th></tr></thead>
                <tbody>
                  {runs.map((r: any) => (
                    <tr key={r.id}>
                      <td className="mono text-[12px]">{r.trigger_key}</td>
                      <td><Badge value={r.status} /></td>
                      <td className="text-[12.5px]">{r.result_summary}</td>
                      <td className="mono text-[12px] muted">{dateTime(r.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'reports') {
    const r = reportRes?.data;
    const b = briefingRes?.data;
    return (
      <div className="space-y-4 printable-report">
        <div className="no-print">
          <ProductivityNav />
        </div>
        <BrandedReportHeader
          title="Productivity, Activity & Lead Allocation Report"
          subtitle="Live SQL-reconciled task completion, customer interaction performance, and workload briefing"
          onPrint={() => window.print()}
        />

        {reportLoading || !r ? <Spinner label="Calculating SQL analytics" /> : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <KpiCard label="Tasks Created" value={r.tasks.totals.total_created} sub={`${r.tasks.totals.completed} completed`} icon={<BarChart3 size={16} />} />
              <KpiCard label="Overdue Tasks" value={r.tasks.totals.overdue} sub={`Avg close ${r.tasks.totals.avg_completion_hours}h`} icon={<AlertTriangle size={16} />} tone="danger" />
              <KpiCard label="Total Activities" value={r.activities.totals.total_activities} sub={`${r.activities.totals.calls} calls · ${r.activities.totals.meetings} mtgs`} icon={<CheckCircle2 size={16} />} tone="info" />
              <KpiCard label="Allocated Leads" value={`${r.leadAllocation.summary.allocated_leads}/${r.leadAllocation.summary.total_leads}`} sub={`${r.leadAllocation.summary.unallocated_leads} unallocated`} icon={<Workflow size={16} />} tone="success" />
              <KpiCard label="Avg Time to Contact" value={`${r.leadAllocation.timing.avg_hours_to_first_contact}h`} sub={`Assign: ${r.leadAllocation.timing.avg_hours_to_assign}h`} icon={<Calendar size={16} />} />
            </div>

            {/* AI Daily Briefing & Workload Balancing */}
            {b && (
              <div className="card card-pad space-y-3">
                <div className="flex items-center gap-2 font-semibold text-[14.5px]">
                  <Sparkles size={16} /> flo AI Daily Productivity Briefing & Workload Balance
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                    <div className="font-semibold text-[12.5px] mb-1.5">Workload Balancing Insights</div>
                    {(b.balancingRecommendations ?? []).map((rec: string, i: number) => (
                      <div key={i} className="text-[12.5px] muted">{rec}</div>
                    ))}
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                    <div className="font-semibold text-[12.5px] mb-1.5">Neglected Leads (&gt;{b.neglectedThresholdDays}d no touch)</div>
                    {(b.neglectedLeads ?? []).length === 0 ? (
                      <div className="text-[12.5px] muted">All active leads have recent interactions.</div>
                    ) : (
                      <div className="space-y-1">
                        {b.neglectedLeads.slice(0, 4).map((l: any) => (
                          <div key={l.id} className="text-[12px] flex justify-between gap-2">
                            <span className="truncate"><strong className="mono">{l.code}</strong> {l.subject}</span>
                            <span className="muted shrink-0">{l.owner_name ?? 'Unassigned'}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                    <div className="font-semibold text-[12.5px] mb-1.5">Top Overdue Tasks</div>
                    {(b.overdueTasks ?? []).length === 0 ? (
                      <div className="text-[12.5px] muted">No overdue tasks in queue.</div>
                    ) : (
                      <div className="space-y-1">
                        {b.overdueTasks.slice(0, 4).map((tk: any) => (
                          <div key={tk.id} className="text-[12px] flex justify-between gap-2">
                            <span className="truncate"><strong className="mono">{tk.code}</strong> {tk.title}</span>
                            <span className="muted shrink-0">{tk.owner_name}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Employee Task & Productivity Table */}
              <div className="card overflow-hidden">
                <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
                  Employee Task Productivity
                </div>
                <table className="table">
                  <thead><tr><th>Employee</th><th>Total</th><th>Done</th><th>Pending</th><th>Overdue</th><th>Hours</th></tr></thead>
                  <tbody>
                    {(r.tasks.byEmployee ?? []).map((e: any) => (
                      <tr key={e.user_id}>
                        <td className="font-medium">{e.full_name}</td>
                        <td className="mono">{e.total_tasks}</td>
                        <td className="mono" style={{ color: 'var(--success)' }}>{e.completed_tasks}</td>
                        <td className="mono">{e.pending_tasks}</td>
                        <td className="mono" style={{ color: e.overdue_tasks > 0 ? 'var(--danger)' : undefined }}>{e.overdue_tasks}</td>
                        <td className="mono">{Number(e.logged_hours).toFixed(1)}h</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Lead Allocation Capacity & Transfer Utilization */}
              <div className="card overflow-hidden">
                <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
                  Lead Allocation Capacity & Transfers by Employee
                </div>
                <table className="table">
                  <thead><tr><th>Employee</th><th>Active / Cap</th><th>Converted</th><th>In / Out</th><th>Utilization</th></tr></thead>
                  <tbody>
                    {(r.leadAllocation.byOwner ?? []).map((o: any) => (
                      <tr key={o.user_id}>
                        <td className="font-medium">{o.full_name}</td>
                        <td className="mono">{o.active_leads} / {o.max_active_leads}</td>
                        <td className="mono" style={{ color: 'var(--success)' }}>{o.converted_leads}</td>
                        <td className="mono text-[12px]">+{o.transfers_in} / -{o.transfers_out}</td>
                        <td style={{ minWidth: 120 }}><Progress value={o.utilization_pct} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Activity Breakdown */}
              <div className="card overflow-hidden">
                <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
                  Activities by Employee & Channel
                </div>
                <table className="table">
                  <thead><tr><th>Employee</th><th>Total</th><th>Calls</th><th>Mtgs/Demos</th><th>Email/WA</th><th>Done</th></tr></thead>
                  <tbody>
                    {(r.activities.byEmployee ?? []).map((a: any) => (
                      <tr key={a.user_id}>
                        <td className="font-medium">{a.full_name}</td>
                        <td className="mono">{a.total}</td>
                        <td className="mono">{a.calls}</td>
                        <td className="mono">{a.meetings_demos}</td>
                        <td className="mono">{a.email_whatsapp}</td>
                        <td className="mono">{a.completed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Allocation by Source & Method */}
              <div className="card overflow-hidden">
                <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
                  Lead Allocation by Source
                </div>
                <table className="table">
                  <thead><tr><th>Source</th><th>Total Leads</th><th>Allocated</th><th>Converted</th></tr></thead>
                  <tbody>
                    {(r.leadAllocation.bySource ?? []).map((s: any) => (
                      <tr key={s.source}>
                        <td>{titleCase(s.source)}</td>
                        <td className="mono">{s.total}</td>
                        <td className="mono">{s.allocated}</td>
                        <td className="mono" style={{ color: 'var(--success)' }}>{s.converted}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  // MODULE SETTINGS
  return (
    <div className="space-y-4">
      <ProductivityNav />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Tasks, Activities & Lead Allocation Settings</h1>
          <p className="muted text-[13px] mt-0.5">
            Configure default timezone, lead transfer handover policies, Microsoft Outlook / M365 calendar sync, and notification channels.
          </p>
        </div>
        {can('workflows:write') && settingsForm && (
          <button className="btn btn-primary" disabled={saveSettings.isPending} onClick={() => saveSettings.mutate()}>
            <Save size={14} /> {saveSettings.isPending ? 'Saving…' : 'Save Settings'}
          </button>
        )}
      </div>

      {settingsLoading || !settingsForm ? <Spinner /> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card card-pad space-y-4">
            <div className="font-semibold text-[14.5px]">Scheduling & Lead Transfer Policies</div>
            <div>
              <label className="label">Workspace Timezone</label>
              <select className="select" value={settingsForm.timezone} onChange={(e) => setSettingsForm({ ...settingsForm, timezone: e.target.value })}>
                <option value="Asia/Kolkata">Asia/Kolkata (IST, UTC+05:30)</option>
                <option value="Asia/Dubai">Asia/Dubai (GST, UTC+04:00)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT, UTC+08:00)</option>
                <option value="Europe/London">Europe/London (GMT/BST)</option>
                <option value="America/New_York">America/New_York (EST/EDT)</option>
              </select>
            </div>
            <div>
              <label className="label">Open Follow-up Tasks on Lead Transfer</label>
              <select
                className="select"
                value={settingsForm.reassign_open_tasks_policy}
                onChange={(e) => setSettingsForm({ ...settingsForm, reassign_open_tasks_policy: e.target.value })}
              >
                <option value="optional">Optional — Manager chooses per transfer (Recommended)</option>
                <option value="always">Always reassign open follow-up tasks to new owner</option>
                <option value="never">Never reassign open tasks automatically</option>
              </select>
              <div className="text-[11.5px] muted mt-1">Completed tasks and historical calls/emails/meetings are strictly preserved regardless of policy.</div>
            </div>
            <label className="flex items-center gap-2 text-[13px] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settingsForm.require_transfer_approval)}
                onChange={(e) => setSettingsForm({ ...settingsForm, require_transfer_approval: e.target.checked })}
              />
              <span>Require manager approval before executing non-admin lead transfer requests</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Neglected Lead Alert (days)</label>
                <input
                  type="number"
                  className="input"
                  value={settingsForm.neglected_lead_days}
                  onChange={(e) => setSettingsForm({ ...settingsForm, neglected_lead_days: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="label">Overdue Task Escalation (hours)</label>
                <input
                  type="number"
                  className="input"
                  value={settingsForm.overdue_escalation_hours}
                  onChange={(e) => setSettingsForm({ ...settingsForm, overdue_escalation_hours: Number(e.target.value) })}
                />
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="card card-pad space-y-3">
              <div className="font-semibold text-[14.5px] flex items-center gap-2"><Calendar size={15} /> Microsoft Outlook / M365 Calendar Sync</div>
              <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.outlook_sync_config?.enabled)}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      outlook_sync_config: { ...(settingsForm.outlook_sync_config ?? {}), enabled: e.target.checked },
                    })
                  }
                />
                <span>Enable Microsoft 365 / Outlook calendar integration metadata & `.ics` feed</span>
              </label>
              <div>
                <label className="label">Target Outlook Calendar Name</label>
                <input
                  className="input"
                  value={settingsForm.outlook_sync_config?.calendar_name ?? 'FLO360 CRM'}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      outlook_sync_config: { ...(settingsForm.outlook_sync_config ?? {}), calendar_name: e.target.value },
                    })
                  }
                />
              </div>
            </div>

            <div className="card card-pad space-y-3">
              <div className="font-semibold text-[14.5px] flex items-center gap-2"><Bell size={15} /> Notification Channels by Event</div>
              {Object.entries(settingsForm.notification_prefs ?? {}).map(([eventKey, channels]: [string, any]) => (
                <div key={eventKey} className="flex items-center justify-between gap-2 text-[12.5px] py-1" style={{ borderBottom: '1px solid var(--line)' }}>
                  <span className="font-medium">{titleCase(eventKey)}</span>
                  <div className="flex items-center gap-3">
                    {['in_app', 'email', 'whatsapp'].map((ch) => {
                      const active = Array.isArray(channels) && channels.includes(ch);
                      return (
                        <label key={ch} className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? Array.from(new Set([...(channels ?? []), ch]))
                                : (channels ?? []).filter((x: string) => x !== ch);
                              setSettingsForm({
                                ...settingsForm,
                                notification_prefs: { ...(settingsForm.notification_prefs ?? {}), [eventKey]: next },
                              });
                            }}
                          />
                          <span className="muted">{titleCase(ch)}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
