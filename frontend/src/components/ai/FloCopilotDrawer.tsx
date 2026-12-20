import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Copy, Sparkles, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/Primitives';

interface CopilotAction {
  task:
    | 'summarize'
    | 'draft_email'
    | 'draft_whatsapp'
    | 'next_actions'
    | 'risk_analysis'
    | 'triage'
    | 'status_report'
    | 'payment_reminder'
    | 'customer_360'
    | 'campaign_copy';
  label: string;
  hint: string;
}

function detectModuleContext(pathname: string): {
  module:
    | 'dashboard'
    | 'leads'
    | 'opportunities'
    | 'accounts'
    | 'tickets'
    | 'projects'
    | 'finance'
    | 'invoices'
    | 'quotations'
    | 'campaigns'
    | 'contracts';
  label: string;
  entityId: string | null;
  actions: CopilotAction[];
} {
  const parts = pathname.split('/').filter(Boolean);
  const root = parts[0] ?? '';
  const maybeId = parts[1] && /^[0-9a-f-]{36}$/i.test(parts[1]) ? parts[1] : null;

  if (root === 'leads') {
    return {
      module: 'leads',
      label: 'Lead Intelligence',
      entityId: maybeId,
      actions: [
        { task: 'next_actions', label: 'Prioritise top leads', hint: 'Rank leads to contact first today' },
        { task: 'draft_whatsapp', label: 'Draft WhatsApp intro', hint: 'Short business outreach template' },
        { task: 'draft_email', label: 'Draft intro email', hint: 'Grounded in lead requirements' },
      ],
    };
  }
  if (root === 'opportunities') {
    return {
      module: 'opportunities',
      label: 'Sales Copilot',
      entityId: maybeId,
      actions: [
        { task: 'risk_analysis', label: 'Detect stalled deals', hint: 'Spot close-date & stage slippage' },
        { task: 'draft_email', label: 'Draft follow-up email', hint: 'Re-engage quiet prospects' },
        { task: 'draft_whatsapp', label: 'Draft WhatsApp check-in', hint: 'Concise proposal nudge' },
      ],
    };
  }
  if (root === 'accounts') {
    return {
      module: 'accounts',
      label: maybeId ? 'Customer 360 Intelligence' : 'Customer Intelligence',
      entityId: maybeId,
      actions: [
        { task: 'customer_360', label: 'Customer 360 brief', hint: 'Sales, billing, support & upsell' },
        { task: 'risk_analysis', label: 'Check churn & renewal risk', hint: 'Cross-module health signals' },
        { task: 'draft_email', label: 'Draft account check-in', hint: 'Executive relationship note' },
      ],
    };
  }
  if (root === 'tickets') {
    return {
      module: 'tickets',
      label: 'Customer Support Copilot',
      entityId: maybeId,
      actions: [
        { task: 'triage', label: 'Triage & SLA risk', hint: 'Prioritise escalations & repeats' },
        { task: 'draft_email', label: 'Draft customer reply', hint: 'Grounded in ticket & KB docs' },
        { task: 'summarize', label: 'Summarise issue history', hint: 'Fast handoff brief for L2' },
      ],
    };
  }
  if (root === 'projects') {
    return {
      module: 'projects',
      label: 'Project Delivery Copilot',
      entityId: maybeId,
      actions: [
        { task: 'status_report', label: 'Generate status report', hint: 'Progress, milestones & next week' },
        { task: 'risk_analysis', label: 'Predict delivery risks', hint: 'Delayed milestones & blockers' },
        { task: 'next_actions', label: 'Recommend mitigations', hint: 'Unblock UAT & go-live' },
      ],
    };
  }
  if (root === 'invoices' || root === 'finance' || root === 'payments') {
    return {
      module: root === 'invoices' ? 'invoices' : 'finance',
      label: 'Finance & Collections Copilot',
      entityId: maybeId,
      actions: [
        { task: 'payment_reminder', label: 'Draft payment reminder', hint: 'Polite GST invoice follow-up' },
        { task: 'risk_analysis', label: 'Overdue collection risk', hint: 'Rank accounts by ageing & exposure' },
        { task: 'summarize', label: 'Receivables summary', hint: 'Cashflow & ageing brief' },
      ],
    };
  }
  if (root === 'quotations') {
    return {
      module: 'quotations',
      label: 'Commercial Copilot',
      entityId: maybeId,
      actions: [
        { task: 'draft_email', label: 'Draft proposal cover email', hint: 'Ready to send with quotation' },
        { task: 'draft_whatsapp', label: 'Draft quote follow-up', hint: 'Concise WhatsApp nudge' },
        { task: 'summarize', label: 'Summarise quote terms', hint: 'Key value & validity highlights' },
      ],
    };
  }
  if (root === 'campaigns') {
    return {
      module: 'campaigns',
      label: 'Marketing Copilot',
      entityId: maybeId,
      actions: [
        { task: 'campaign_copy', label: 'Generate campaign copy', hint: 'Email + WhatsApp + segment' },
        { task: 'summarize', label: 'Analyse campaign impact', hint: 'Pipeline & lead attribution' },
        { task: 'next_actions', label: 'Suggest next segment', hint: 'High-intent CRM audience' },
      ],
    };
  }
  if (root === 'contracts') {
    return {
      module: 'contracts',
      label: 'Renewal & AMC Copilot',
      entityId: maybeId,
      actions: [
        { task: 'risk_analysis', label: '60-day renewal radar', hint: 'Expiring contracts & churn risk' },
        { task: 'draft_email', label: 'Draft renewal outreach', hint: 'Proactive AMC renewal note' },
        { task: 'next_actions', label: 'Renewal action plan', hint: 'Prioritised account outreach' },
      ],
    };
  }
  return {
    module: 'dashboard',
    label: 'Executive Copilot',
    entityId: null,
    actions: [
      { task: 'summarize', label: 'Executive daily brief', hint: 'Pipeline, billing & delivery pulse' },
      { task: 'risk_analysis', label: 'Top business risks', hint: 'Stalled deals, overdue bills & SLAs' },
      { task: 'next_actions', label: 'Today’s top priorities', hint: 'Highest-impact actions right now' },
    ],
  };
}

export function FloCopilotDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const location = useLocation();
  const { push } = useToast();
  const [instructions, setInstructions] = useState('');
  const [selectedTask, setSelectedTask] = useState<CopilotAction['task'] | null>(null);
  const [output, setOutput] = useState<string>('');
  const [citations, setCitations] = useState<Array<{ label: string; route: string }>>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ctx = useMemo(() => detectModuleContext(location.pathname), [location.pathname]);

  useEffect(() => {
    setOutput('');
    setErrorMsg(null);
    setCitations([]);
    setSelectedTask(null);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const runMut = useMutation({
    mutationFn: (task: CopilotAction['task']) =>
      api<{ data: any }>('/ai/copilot', {
        method: 'POST',
        body: {
          module: ctx.module,
          task,
          entityId: ctx.entityId,
          instructions: instructions.trim() || undefined,
        },
      }),
    onMutate: (task) => {
      setSelectedTask(task);
      setErrorMsg(null);
    },
    onSuccess: (res) => {
      setOutput(res.data?.output ?? '');
      setCitations(res.data?.citations ?? []);
    },
    onError: (err: any) => {
      setErrorMsg(err?.message ?? 'flo Copilot could not complete this request.');
    },
  });

  if (!open) return null;

  const copyOutput = () => {
    navigator.clipboard?.writeText(output).then(() => push('Copied to clipboard', 'info')).catch(() => undefined);
  };

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside
        className="fixed top-0 right-0 bottom-0 z-[75] flex flex-col"
        style={{
          width: 'min(480px, 95vw)',
          background: 'var(--surface)',
          borderLeft: '1px solid var(--line)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <div
          className="px-5 py-4 flex items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="grid place-items-center rounded-lg shrink-0"
              style={{ width: 32, height: 32, background: 'var(--violet)', color: 'var(--on-violet)' }}
            >
              <Sparkles size={15} />
            </span>
            <div className="min-w-0">
              <div className="text-[14.5px] font-semibold truncate" style={{ fontFamily: 'var(--display)' }}>
                flo Copilot
              </div>
              <div className="text-[11.5px] muted truncate">
                {ctx.label}{ctx.entityId ? ' · Active record' : ''}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close flo Copilot">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div>
            <div className="text-[12px] font-semibold muted mb-2">Contextual actions for this screen</div>
            <div className="space-y-2">
              {ctx.actions.map((act) => {
                const active = selectedTask === act.task;
                return (
                  <button
                    key={act.task}
                    type="button"
                    disabled={runMut.isPending}
                    onClick={() => runMut.mutate(act.task)}
                    className="w-full text-left p-3 rounded-xl transition-colors hover:bg-black/5 flex items-center justify-between gap-3"
                    style={{
                      background: active ? 'var(--surface-3)' : 'var(--surface)',
                      border: `1px solid ${active ? 'var(--ink)' : 'var(--line)'}`,
                    }}
                  >
                    <div>
                      <div className="text-[13px] font-semibold">{act.label}</div>
                      <div className="text-[11.5px] muted">{act.hint}</div>
                    </div>
                    <ArrowRight size={14} className="muted shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="label">Optional guidance for flo</label>
            <textarea
              className="input text-[13px]"
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g. Keep tone formal, mention 18% GST schedule, focus on Q2 renewal..."
            />
          </div>

          {runMut.isPending ? (
            <div className="p-4 rounded-xl text-[13px] muted" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
              flo is reading authorized live records and drafting your response…
            </div>
          ) : null}

          {errorMsg ? (
            <div
              className="p-3.5 rounded-xl text-[12.5px]"
              style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              {errorMsg}
            </div>
          ) : null}

          {output ? (
            <div
              className="p-4 rounded-xl space-y-3"
              style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[12px] font-semibold">flo Output</div>
                <button type="button" className="btn btn-sm" onClick={copyOutput}>
                  <Copy size={12} /> Copy
                </button>
              </div>
              <div className="text-[13px] whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--ink)' }}>
                {output}
              </div>
              {citations.length > 0 ? (
                <div className="pt-2.5 flex items-center gap-2.5 flex-wrap text-[11.5px] muted" style={{ borderTop: '1px solid var(--line)' }}>
                  <span>Grounded in:</span>
                  {citations.map((c, idx) => (
                    <Link
                      key={idx}
                      to={c.route}
                      onClick={onClose}
                      className="hover:underline"
                      style={{ color: 'var(--accent-sky-strong)' }}
                    >
                      {c.label}
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div
          className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3"
          style={{ borderTop: '1px solid var(--line)', background: 'var(--surface-3)' }}
        >
          <span className="text-[11.5px] muted">Need agents or approvals?</span>
          <Link to="/flo" onClick={onClose} className="btn btn-primary btn-sm whitespace-nowrap">
            Open flo Command Centre <ArrowRight size={13} />
          </Link>
        </div>
      </aside>
    </>
  );
}
