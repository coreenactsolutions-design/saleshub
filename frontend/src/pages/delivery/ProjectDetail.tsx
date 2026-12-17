import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, CheckCircle2, Circle, Flag, Handshake, ListChecks, Plus, SlidersHorizontal, Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, KpiCard, Progress, Spinner, useToast } from '@/components/ui/Primitives';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';
import { MilestonePlanModal, type MilestonePlanSubmitPayload } from '@/components/delivery/MilestonePlanModal';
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
  const [milestonePct, setMilestonePct] = useState('20');
  const [milestoneAmount, setMilestoneAmount] = useState('');
  const [milestonePartnerPct, setMilestonePartnerPct] = useState('');

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [payingMilestoneId, setPayingMilestoneId] = useState<string | null>(null);
  const [payoutRefInput, setPayoutRefInput] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['project', id],
    queryFn: () => api<{ data: any }>(`/projects/${id}`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['project', id] });
    qc.invalidateQueries({ queryKey: ['projects'] });
    qc.invalidateQueries({ queryKey: ['partners'] });
  };

  const toggleMilestone = useMutation({
    mutationFn: ({ milestoneId, status }: { milestoneId: string; status: 'done' | 'pending' }) =>
      api(`/projects/${id}/milestones/${milestoneId}`, { method: 'PATCH', body: { status } }),
    onSuccess: (_res, vars) => {
      refresh();
      push(vars.status === 'done' ? 'Milestone completed — partner share is now Due' : 'Milestone reopened');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const updatePayoutStatus = useMutation({
    mutationFn: ({
      milestoneId,
      partner_payout_status,
      partner_payout_ref,
    }: {
      milestoneId: string;
      partner_payout_status: 'pending' | 'due' | 'approved' | 'paid';
      partner_payout_ref?: string;
    }) =>
      api(`/projects/${id}/milestones/${milestoneId}`, {
        method: 'PATCH',
        body: {
          partner_payout_status,
          ...(partner_payout_ref !== undefined ? { partner_payout_ref } : {}),
        },
      }),
    onSuccess: (_res, vars) => {
      refresh();
      setPayingMilestoneId(null);
      setPayoutRefInput('');
      push(
        vars.partner_payout_status === 'paid'
          ? 'Partner milestone payout marked Paid'
          : `Partner payout status updated to ${titleCase(vars.partner_payout_status)}`,
      );
    },
    onError: (e: any) => push(e.message ?? 'Could not update payout status', 'error'),
  });

  const saveMilestonePlan = useMutation({
    mutationFn: (payload: MilestonePlanSubmitPayload) =>
      api(`/projects/${id}/milestones/plan`, {
        method: 'PUT',
        body: payload,
      }),
    onSuccess: () => {
      refresh();
      setPlanModalOpen(false);
      push('Project final value & milestone split saved');
    },
    onError: (e: any) => push(e.message ?? 'Could not save milestone plan', 'error'),
  });

  const addMilestone = useMutation({
    mutationFn: () => {
      const budget = Number(data?.data?.budget ?? 0);
      const pctNum = milestonePct !== '' ? Number(milestonePct) : undefined;
      const amtNum =
        milestoneAmount !== ''
          ? Number(milestoneAmount)
          : pctNum !== undefined && budget > 0
            ? Math.round(((budget * pctNum) / 100) * 100) / 100
            : 0;
      return api(`/projects/${id}/milestones`, {
        method: 'POST',
        body: {
          name: milestoneName.trim(),
          phase: milestonePhase,
          due_on: milestoneDue || null,
          ...(pctNum !== undefined ? { invoice_pct: pctNum } : {}),
          amount: amtNum,
          ...(milestonePartnerPct !== '' ? { partner_share_pct: Number(milestonePartnerPct) } : {}),
        },
      });
    },
    onSuccess: () => {
      refresh();
      setMilestoneOpen(false);
      setMilestoneName('');
      setMilestoneDue('');
      setMilestonePct('20');
      setMilestoneAmount('');
      setMilestonePartnerPct('');
      push('Milestone added with revenue split');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const deleteMilestone = useMutation({
    mutationFn: (milestoneId: string) =>
      api(`/projects/${id}/milestones/${milestoneId}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      push('Milestone removed');
    },
    onError: (e: any) => push(e.message ?? 'Could not remove milestone', 'error'),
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

  const summary = p.partner_summary ?? {
    final_value: Number(p.budget ?? 0),
    partner_share_pct: p.partner_id ? Number(p.partner_share_pct ?? 0) : 0,
    company_share_pct: p.partner_id ? Math.max(0, 100 - Number(p.partner_share_pct ?? 0)) : 100,
    allocated_pct: p.milestones.reduce((s: number, m: any) => s + Number(m.invoice_pct ?? 0), 0),
    milestone_total: p.milestones.reduce((s: number, m: any) => s + Number(m.amount ?? 0), 0),
    partner_total: p.milestones.reduce((s: number, m: any) => s + Number(m.partner_share_amount ?? 0), 0),
    company_total: p.milestones.reduce((s: number, m: any) => s + Number(m.company_share_amount ?? 0), 0),
    partner_due: 0,
    partner_paid: 0,
    partner_pending: 0,
  };

  const quickAmtPreview = (() => {
    if (milestoneAmount !== '') return Number(milestoneAmount) || 0;
    const pct = Number(milestonePct) || 0;
    return Math.round(((Number(p.budget ?? 0) * pct) / 100) * 100) / 100;
  })();
  const quickPartnerPct = p.partner_id
    ? Number(milestonePartnerPct !== '' ? milestonePartnerPct : p.partner_share_pct ?? 0)
    : 0;
  const quickPartnerAmt = Math.round(((quickAmtPreview * quickPartnerPct) / 100) * 100) / 100;

  return (
    <div>
      <div className="page-head">
        <div>
          <Link to="/projects" className="breadcrumb"><ArrowLeft size={12} /> Projects</Link>
          <h1 className="page-title">{p.name}</h1>
          <p className="page-sub">
            {p.code} · {p.account_name ?? 'Internal'} · {titleCase(p.type)}
            {p.sales_order_code ? ` · Order ${p.sales_order_code}` : ''} · due {fmtDate(p.due_on)}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge value={p.status} />
          <Badge value={p.health} />
          {can('projects:write') ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setPlanModalOpen(true)}>
              <SlidersHorizontal size={14} /> Divide value &amp; partner split
            </button>
          ) : null}
          {can('projects:write') && !p.milestones.length ? (
            <button type="button" className="btn btn-sm" onClick={() => seed.mutate()}>
              <Flag size={14} /> Seed standard plan
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 mb-4">
        <KpiCard label="Final Project Value" value={inrShort(p.budget)} sub={`${summary.allocated_pct}% divided in milestones`} />
        <KpiCard
          label={p.partner_id ? `Partner Share (${summary.partner_share_pct}%)` : 'Implementation Partner'}
          value={p.partner_id ? inrShort(summary.partner_total || ((Number(p.budget ?? 0) * summary.partner_share_pct) / 100)) : 'In-house'}
          sub={p.partner_id ? `${p.partner_name ?? 'Partner'} · Due ${inrShort(summary.partner_due)}` : '100% retained in-house'}
          tone={p.partner_id ? 'brand' : 'info'}
        />
        <KpiCard
          label="Company Retained"
          value={inrShort(summary.company_total || Math.max(0, Number(p.budget ?? 0) - ((Number(p.budget ?? 0) * summary.partner_share_pct) / 100)))}
          sub={`${summary.company_share_pct}% share · Paid to partner ${inrShort(summary.partner_paid)}`}
          tone="success"
        />
        <KpiCard
          label="Delivery Progress"
          value={`${p.progress}%`}
          sub={`${p.milestones.filter((m: any) => m.status === 'done').length}/${p.milestones.length} milestones · ${p.tasks.filter((t: any) => t.status !== 'done').length} open tasks`}
          tone="info"
        />
      </div>

      {/* Implementation Partner & Revenue Split Card */}
      <div className="card card-pad mb-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Handshake size={16} style={{ color: 'var(--brand)' }} />
            <div>
              <div className="text-[14px] font-semibold">
                {p.partner_id
                  ? `Implementation Partner: ${p.partner_name ?? 'Assigned Partner'}`
                  : 'Implementation Delivery & Value Split'}
              </div>
              <div className="text-[12px] muted">
                {p.partner_id
                  ? `${summary.partner_share_pct}% Partner / ${summary.company_share_pct}% Company split across ${p.milestones.length} milestone(s)${p.partner_share_notes ? ` · ${p.partner_share_notes}` : ''}`
                  : 'Currently 100% in-house. Assign an implementation partner or divide the final value across percentage milestones.'}
              </div>
            </div>
          </div>
          {can('projects:write') ? (
            <button type="button" className="btn btn-sm" onClick={() => setPlanModalOpen(true)}>
              <SlidersHorizontal size={13} /> {p.partner_id ? 'Edit split & milestones' : 'Assign partner & divide'}
            </button>
          ) : null}
        </div>

        {/* Visual split bar */}
        <div className="space-y-1.5">
          <div className="h-2.5 w-full rounded-full overflow-hidden flex" style={{ background: 'var(--surface-3)' }}>
            {summary.partner_share_pct > 0 ? (
              <div style={{ width: `${summary.partner_share_pct}%`, background: 'var(--brand)' }} />
            ) : null}
            <div style={{ width: `${summary.company_share_pct}%`, background: 'var(--success)' }} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[12px]">
            <div className="p-2 rounded-lg" style={{ background: 'var(--surface-2)' }}>
              <span className="muted block text-[11px]">Final Value</span>
              <strong className="mono">{inr(summary.final_value)}</strong>
            </div>
            <div className="p-2 rounded-lg" style={{ background: 'var(--surface-2)' }}>
              <span className="muted block text-[11px]">Partner Total ({summary.partner_share_pct}%)</span>
              <strong className="mono" style={{ color: 'var(--brand)' }}>{inr(summary.partner_total)}</strong>
            </div>
            <div className="p-2 rounded-lg" style={{ background: 'var(--surface-2)' }}>
              <span className="muted block text-[11px]">Company Share ({summary.company_share_pct}%)</span>
              <strong className="mono" style={{ color: 'var(--success)' }}>{inr(summary.company_total)}</strong>
            </div>
            <div className="p-2 rounded-lg" style={{ background: 'var(--surface-2)' }}>
              <span className="muted block text-[11px]">Partner Due / Approved</span>
              <strong className="mono" style={{ color: 'var(--warning)' }}>{inr(summary.partner_due)}</strong>
            </div>
            <div className="p-2 rounded-lg" style={{ background: 'var(--surface-2)' }}>
              <span className="muted block text-[11px]">Partner Paid</span>
              <strong className="mono" style={{ color: 'var(--success)' }}>{inr(summary.partner_paid)}</strong>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <div className="card card-pad">
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <div>
              <div className="text-[14px] font-semibold">Milestones &amp; Partner Payouts</div>
              <span className="text-[12px] muted">
                {inr(summary.milestone_total)} across {p.milestones.length} milestone(s) ({summary.allocated_pct}% of final value)
              </span>
            </div>
            {can('projects:write') ? (
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn btn-sm" onClick={() => setPlanModalOpen(true)}>
                  <SlidersHorizontal size={13} /> Plan %
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setMilestoneOpen((v) => !v)}>
                  <Plus size={13} /> Add
                </button>
              </div>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select className="select" value={milestonePhase} onChange={(e) => setMilestonePhase(e.target.value)}>
                  {['advance', 'frd', 'development', 'uat', 'go_live', 'support'].map((ph) => (
                    <option key={ph} value={ph}>{titleCase(ph)}</option>
                  ))}
                </select>
                <input className="input" type="date" value={milestoneDue} onChange={(e) => setMilestoneDue(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="label">% of Final Value</label>
                  <input
                    className="input mono"
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={milestonePct}
                    onChange={(e) => { setMilestonePct(e.target.value); setMilestoneAmount(''); }}
                  />
                </div>
                <div>
                  <label className="label">Milestone ₹ (auto)</label>
                  <input
                    className="input mono"
                    type="number"
                    min="0"
                    placeholder={String(quickAmtPreview)}
                    value={milestoneAmount}
                    onChange={(e) => setMilestoneAmount(e.target.value)}
                  />
                </div>
                {p.partner_id ? (
                  <div>
                    <label className="label">Partner % (override)</label>
                    <input
                      className="input mono"
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      placeholder={String(p.partner_share_pct ?? 0)}
                      value={milestonePartnerPct}
                      onChange={(e) => setMilestonePartnerPct(e.target.value)}
                    />
                  </div>
                ) : null}
              </div>
              <div className="text-[11.5px] muted">
                Preview: <strong className="mono">{inr(quickAmtPreview)}</strong>
                {p.partner_id ? (
                  <>
                    {' · '}Partner ({quickPartnerPct}%): <strong className="mono" style={{ color: 'var(--brand)' }}>{inr(quickPartnerAmt)}</strong>
                    {' · '}Company: <strong className="mono" style={{ color: 'var(--success)' }}>{inr(Math.max(0, quickAmtPreview - quickPartnerAmt))}</strong>
                  </>
                ) : null}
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
            <div className="space-y-2">
              {p.milestones.map((m: any) => {
                const payoutStatus = m.partner_payout_status ?? 'pending';
                const isPaying = payingMilestoneId === m.id;
                const showPartnerRow = Boolean(p.partner_id) || Number(m.partner_share_amount ?? 0) > 0;
                return (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-xl space-y-2"
                    style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon btn-sm mt-0.5 shrink-0"
                        disabled={!can('projects:write') || toggleMilestone.isPending}
                        onClick={() => toggleMilestone.mutate({ milestoneId: m.id, status: m.status === 'done' ? 'pending' : 'done' })}
                        title={m.status === 'done' ? 'Reopen milestone' : 'Mark complete'}
                      >
                        {m.status === 'done'
                          ? <CheckCircle2 size={17} color="var(--success)" />
                          : <Circle size={17} style={{ color: 'var(--ink-muted)' }} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-[13px] font-semibold truncate">{m.name}</div>
                          <span className="mono text-[13px] font-semibold shrink-0">{inr(m.amount)}</span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11.5px] muted mt-0.5">
                          <span>
                            {titleCase(m.phase)} · {m.invoice_pct}% of final value · due {fmtDate(m.due_on)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Badge value={m.status} />
                            {can('projects:write') && payoutStatus !== 'paid' ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon btn-sm"
                                style={{ width: 22, height: 22 }}
                                title="Delete milestone"
                                onClick={() => deleteMilestone.mutate(m.id)}
                              >
                                <Trash2 size={12} style={{ color: 'var(--danger)' }} />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>

                    {showPartnerRow ? (
                      <div
                        className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
                        style={{ borderTop: '1px solid var(--line)' }}
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            Partner ({m.partner_share_pct ?? 0}%):{' '}
                            <strong className="mono" style={{ color: 'var(--brand)' }}>{inr(m.partner_share_amount ?? 0)}</strong>
                          </span>
                          <span>
                            Company:{' '}
                            <strong className="mono" style={{ color: 'var(--success)' }}>{inr(m.company_share_amount ?? 0)}</strong>
                          </span>
                          <Badge value={payoutStatus} label={`Payout: ${titleCase(payoutStatus)}`} />
                          {m.partner_payout_ref ? (
                            <span className="muted mono">Ref: {m.partner_payout_ref}</span>
                          ) : null}
                        </div>

                        {can('projects:write') && payoutStatus !== 'paid' ? (
                          <div className="flex items-center gap-1.5">
                            {payoutStatus === 'due' ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={updatePayoutStatus.isPending}
                                onClick={() =>
                                  updatePayoutStatus.mutate({
                                    milestoneId: m.id,
                                    partner_payout_status: 'approved',
                                  })
                                }
                              >
                                Approve
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ color: 'var(--success)' }}
                              onClick={() => {
                                setPayingMilestoneId(isPaying ? null : m.id);
                                setPayoutRefInput('');
                              }}
                            >
                              Mark paid
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {isPaying ? (
                      <div className="flex gap-2 pt-1.5" style={{ borderTop: '1px solid var(--line)' }}>
                        <input
                          className="input h-8 text-[12px]"
                          placeholder="UTR / Bank transfer reference (optional)"
                          value={payoutRefInput}
                          onChange={(e) => setPayoutRefInput(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm shrink-0"
                          disabled={updatePayoutStatus.isPending}
                          onClick={() =>
                            updatePayoutStatus.mutate({
                              milestoneId: m.id,
                              partner_payout_status: 'paid',
                              partner_payout_ref: payoutRefInput.trim() || undefined,
                            })
                          }
                        >
                          Confirm Paid
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-[13px] muted py-6 text-center space-y-2">
              <div>No milestone division yet. Divide the won project value into percentage-based milestones.</div>
              {can('projects:write') ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setPlanModalOpen(true)}>
                  <SlidersHorizontal size={13} /> Divide final value into milestones
                </button>
              ) : null}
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

      <MilestonePlanModal
        open={planModalOpen}
        title={`Divide Final Value & Partner Split · ${p.code}`}
        submitLabel="Save milestone split"
        isPending={saveMilestonePlan.isPending}
        initialFinalValue={Number(p.budget ?? 0)}
        initialPartnerId={p.partner_id}
        initialPartnerSharePct={p.partner_share_pct}
        initialPartnerNotes={p.partner_share_notes}
        initialMilestones={p.milestones.length ? p.milestones : undefined}
        onClose={() => setPlanModalOpen(false)}
        onSubmit={(payload) => saveMilestonePlan.mutate(payload)}
      />
    </div>
  );
}
