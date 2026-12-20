import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, inr, inrShort, num, relative, titleCase } from '@/lib/format';
import { Badge, EmptyState, KpiCard, Modal, Progress, Spinner, useToast } from '@/components/ui/Primitives';

type FloTab = 'command' | 'agents' | 'predict' | 'governance';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  confidence?: number;
  keyNumbers?: Array<{ label: string; value: string }>;
  citations?: Array<{ label: string; route: string; type: string }>;
  followUpPrompts?: string[];
  queuedAction?: any;
  created_at?: string;
}

const ROLE_PROMPTS: Record<string, string[]> = {
  sales_rep: [
    'Which leads should I contact first today and why?',
    'Which deals are stalled and need a follow-up this week?',
    'Draft a crisp follow-up message for our highest-value open deal.',
    'Create a follow-up task for my most urgent pending lead.',
  ],
  finance_manager: [
    'Which invoices are overdue and carry the highest collection risk?',
    'Summarise total overdue receivables and recommend collection priorities.',
    'Draft a polite GST payment reminder for our largest overdue invoice.',
    'Queue a collection follow-up task for our oldest overdue account.',
  ],
  project_manager: [
    'Which active projects have delayed milestones or delivery risk?',
    'Generate an executive delivery status summary across open projects.',
    'Which accounts have both active project delays and open support tickets?',
    'Queue a risk mitigation task for our most urgent project.',
  ],
  support_agent: [
    'Which support tickets are at SLA breach risk or show recurring issues?',
    'Summarise open critical and high-priority tickets by account.',
    'Recommend which ticket should be escalated to L2 support today.',
    'Draft a customer status update for our highest-priority open ticket.',
  ],
  default: [
    'Give me today’s executive briefing across pipeline, collections, and delivery.',
    'What is our projected quarterly revenue vs target and biggest gap?',
    'Which leads have the highest conversion probability right now?',
    'Identify accounts at renewal or churn risk and propose a follow-up task.',
  ],
};

export default function FloCommandCentre() {
  const { me, can } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { push } = useToast();

  const [tab, setTab] = useState<FloTab>('command');
  const [question, setQuestion] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [askError, setAskError] = useState<string | null>(null);

  const [agentFocus, setAgentFocus] = useState('');
  const [activeAgentKey, setActiveAgentKey] = useState<string | null>(null);
  const [agentResult, setAgentResult] = useState<any>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<'all' | 'pending' | 'executed' | 'rejected'>('pending');

  const [kbOpen, setKbOpen] = useState(false);
  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState<'product' | 'pricing' | 'support' | 'policy' | 'playbook'>('product');
  const [kbContent, setKbContent] = useState('');

  const { data: ccRes, isLoading: ccLoading, refetch: refetchCc } = useQuery({
    queryKey: ['flo', 'command-centre'],
    queryFn: () => api<{ data: any }>('/ai/command-centre'),
  });

  const { data: actionsRes, refetch: refetchActions } = useQuery({
    queryKey: ['flo', 'actions', actionFilter],
    queryFn: () =>
      api<{ data: any[] }>(
        actionFilter === 'all' ? '/ai/actions' : `/ai/actions?status=${actionFilter}`,
      ),
  });

  const { data: analyticsRes } = useQuery({
    queryKey: ['flo', 'analytics'],
    enabled: tab === 'governance',
    queryFn: () => api<{ data: any }>('/ai/analytics'),
  });

  const { data: kbRes } = useQuery({
    queryKey: ['flo', 'knowledge'],
    enabled: tab === 'governance',
    queryFn: () => api<{ data: any[] }>('/ai/knowledge'),
  });

  const { data: convsRes } = useQuery({
    queryKey: ['flo', 'conversations'],
    queryFn: () => api<{ data: any[] }>('/ai/conversations'),
  });

  const cc = ccRes?.data;
  const actions = actionsRes?.data ?? [];
  const analytics = analyticsRes?.data;
  const kbDocs = kbRes?.data ?? [];
  const conversations = convsRes?.data ?? [];
  const canApprove = can('ai:approve');

  const starterPrompts = useMemo(() => {
    const rc = me?.user?.role_code ?? '';
    return ROLE_PROMPTS[rc] ?? ROLE_PROMPTS.default;
  }, [me?.user?.role_code]);

  const askMut = useMutation({
    mutationFn: (msg: string) =>
      api<{ data: any }>('/ai/ask', {
        method: 'POST',
        body: { message: msg, conversationId },
      }),
    onMutate: (msg) => {
      setAskError(null);
      setTurns((prev) => [
        ...prev,
        { id: `local-u-${Date.now()}`, role: 'user', content: msg },
      ]);
      setQuestion('');
    },
    onSuccess: (res) => {
      const d = res.data;
      setConversationId(d.conversationId);
      setTurns((prev) => [
        ...prev,
        {
          id: d.message?.id ?? `local-a-${Date.now()}`,
          role: 'assistant',
          content: d.message?.content ?? '',
          confidence: d.confidence,
          keyNumbers: d.keyNumbers ?? [],
          citations: d.citations ?? [],
          followUpPrompts: d.followUpPrompts ?? [],
          queuedAction: d.queuedAction ?? null,
          created_at: d.message?.created_at,
        },
      ]);
      qc.invalidateQueries({ queryKey: ['flo'] });
    },
    onError: (err: any) => {
      setAskError(err?.message ?? 'Could not reach flo AI.');
    },
  });

  const runAgentMut = useMutation({
    mutationFn: ({ key, focus }: { key: string; focus?: string }) =>
      api<{ data: any }>(`/ai/agents/${key}/run`, {
        method: 'POST',
        body: { focus: focus || undefined },
      }),
    onMutate: ({ key }) => {
      setActiveAgentKey(key);
      setAgentError(null);
    },
    onSuccess: (res) => {
      setAgentResult(res.data);
      setActiveAgentKey(null);
      qc.invalidateQueries({ queryKey: ['flo'] });
      push(`${res.data.agent?.name ?? 'Agent'} completed — ${res.data.queuedActions?.length ?? 0} action(s) queued for approval`);
    },
    onError: (err: any) => {
      setActiveAgentKey(null);
      setAgentError(err?.message ?? 'Agent run failed.');
    },
  });

  const approveMut = useMutation({
    mutationFn: (id: string) => api<{ data: any }>(`/ai/actions/${id}/approve`, { method: 'POST' }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['flo'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['campaigns'] });
      const msg = res.data?.execution_result?.message ?? 'Action approved and executed';
      push(msg);
    },
    onError: (err: any) => push(err?.message ?? 'Approval failed', 'error'),
  });

  const rejectMut = useMutation({
    mutationFn: (id: string) =>
      api<{ data: any }>(`/ai/actions/${id}/reject`, {
        method: 'POST',
        body: { reason: 'Declined in flo Command Centre' },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['flo'] });
      push('Action declined', 'info');
    },
    onError: (err: any) => push(err?.message ?? 'Could not reject action', 'error'),
  });

  const createKbMut = useMutation({
    mutationFn: () =>
      api('/ai/knowledge', {
        method: 'POST',
        body: { title: kbTitle.trim(), category: kbCategory, content: kbContent.trim() },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['flo', 'knowledge'] });
      setKbTitle('');
      setKbContent('');
      setKbOpen(false);
      push('Knowledge document added to flo');
    },
    onError: (err: any) => push(err?.message ?? 'Could not save document', 'error'),
  });

  const deleteKbMut = useMutation({
    mutationFn: (id: string) => api(`/ai/knowledge/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['flo', 'knowledge'] });
      push('Knowledge document removed', 'info');
    },
    onError: (err: any) => push(err?.message ?? 'Could not remove document', 'error'),
  });

  const loadConversation = async (id: string) => {
    try {
      const res = await api<{ data: { conversation: any; messages: any[] } }>(`/ai/conversations/${id}`);
      setConversationId(id);
      setAskError(null);
      setTurns(
        (res.data.messages ?? []).map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          citations: Array.isArray(m.citations) ? m.citations : [],
          queuedAction: Array.isArray(m.suggested_actions) ? m.suggested_actions[0] : null,
          created_at: m.created_at,
        })),
      );
    } catch (err: any) {
      push(err?.message ?? 'Could not load conversation', 'error');
    }
  };

  const handleAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || askMut.isPending) return;
    askMut.mutate(trimmed);
  };

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => push('Copied to clipboard', 'info')).catch(() => undefined);
  };

  if (ccLoading || !cc) {
    return <Spinner label="Loading flo AI Command Centre" />;
  }

  const pendingCount = Number(cc.pendingAiActions ?? 0);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-[12px] font-semibold muted">
            <Sparkles size={13} style={{ color: 'var(--accent-sky-strong)' }} />
            <span>flo AI Command Centre · {me?.tenant?.name}</span>
          </div>
          <h1
            className="text-[26px] sm:text-[30px] font-bold tracking-tight mt-1"
            style={{ fontFamily: 'var(--display)' }}
          >
            {cc.greeting}
          </h1>
          <p className="text-[13.5px] muted mt-0.5">{cc.roleFocus}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Link to="/ai/recommendations" className="btn btn-sm whitespace-nowrap">
            AI Recommendations
          </Link>
          {(can('tasks:view_team') || can('tasks:view_all') || can('audit:read')) ? (
            <Link to="/team-dashboard" className="btn btn-sm whitespace-nowrap">
              Team Dashboard
            </Link>
          ) : null}
          <button
            type="button"
            className="btn btn-sm whitespace-nowrap"
            onClick={() => {
              void refetchCc();
              void refetchActions();
            }}
          >
            <RefreshCw size={13} /> Refresh live data
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm whitespace-nowrap"
            onClick={() => {
              setTab('command');
              setConversationId(null);
              setTurns([]);
              setAskError(null);
            }}
          >
            <Plus size={14} /> New Ask flo session
          </button>
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div
        className="flex items-center gap-1 overflow-x-auto pb-1"
        style={{ borderBottom: '1px solid var(--line)' }}
      >
        {[
          { key: 'command', label: 'Command Centre', icon: <Sparkles size={14} /> },
          {
            key: 'agents',
            label: pendingCount > 0 ? `AI Agents & Approvals (${pendingCount})` : 'AI Agents & Approvals',
            icon: <Bot size={14} />,
          },
          { key: 'predict', label: 'Predict & 360 Intelligence', icon: <TrendingUp size={14} /> },
          { key: 'governance', label: 'ROI, Usage & Governance', icon: <ShieldCheck size={14} /> },
        ].map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key as FloTab)}
              className="flex items-center gap-2 px-3.5 py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors"
              style={{
                color: active ? 'var(--ink)' : 'var(--ink-muted)',
                borderBottom: active ? '2px solid var(--ink)' : '2px solid transparent',
                marginBottom: -1,
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: COMMAND CENTRE                                             */}
      {/* ================================================================= */}
      {tab === 'command' ? (
        <div className="space-y-6">
          {/* Live Executive KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Open opportunities"
              value={num(cc.kpis.openOpportunities)}
              sub={`Weighted pipeline ${inrShort(cc.kpis.weightedPipeline)}`}
              icon={<Layers size={16} />}
              onClick={() => navigate('/opportunities')}
            />
            <KpiCard
              label="Pipeline value"
              value={inrShort(cc.kpis.pipelineValue)}
              sub={`Quarter won ${inrShort(cc.forecast.quarterWonActual)}`}
              tone="info"
              icon={<TrendingUp size={16} />}
              onClick={() => navigate('/opportunities')}
            />
            <KpiCard
              label="At-risk deals"
              value={num(cc.kpis.atRiskDeals)}
              sub={cc.kpis.overdueInvoiceCount > 0 ? `${cc.kpis.overdueInvoiceCount} overdue invoices (${inrShort(cc.kpis.overdueReceivables)})` : 'No overdue invoices'}
              tone={cc.kpis.atRiskDeals > 0 ? 'warning' : 'success'}
              icon={<AlertTriangle size={16} />}
              onClick={() => setTab('predict')}
            />
            <KpiCard
              label="Pending follow-ups"
              value={num(cc.kpis.pendingFollowUps)}
              sub={pendingCount > 0 ? `${pendingCount} AI actions awaiting approval` : `${cc.kpis.openTickets} open support tickets`}
              tone={pendingCount > 0 ? 'brand' : 'info'}
              icon={<CheckCircle2 size={16} />}
              onClick={() => navigate('/activities')}
            />
          </div>

          {/* Ask flo + Live Recommendations */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_0.95fr] gap-5 items-start">
            {/* Left: Ask flo Conversational Workspace */}
            <div className="card flex flex-col" style={{ minHeight: 540 }}>
              <div
                className="px-5 py-3.5 flex items-center justify-between gap-3 flex-wrap"
                style={{ borderBottom: '1px solid var(--line)' }}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="grid place-items-center rounded-lg shrink-0"
                    style={{ width: 30, height: 30, background: 'var(--violet)', color: 'var(--on-violet)' }}
                  >
                    <Sparkles size={15} />
                  </span>
                  <div>
                    <div className="text-[14px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                      Ask flo
                    </div>
                    <div className="text-[11.5px] muted">
                      Live CRM Q&amp;A · RBAC-scoped · Approval-gated actions
                    </div>
                  </div>
                </div>

                {conversations.length > 0 ? (
                  <select
                    className="select text-[12px] w-full sm:w-[200px]"
                    style={{ height: 32 }}
                    value={conversationId ?? ''}
                    onChange={(e) => {
                      if (e.target.value) void loadConversation(e.target.value);
                      else {
                        setConversationId(null);
                        setTurns([]);
                      }
                    }}
                    aria-label="Conversation history"
                  >
                    <option value="">Current session</option>
                    {conversations.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>

              {/* Conversation Feed */}
              <div className="flex-1 p-5 space-y-4 overflow-y-auto" style={{ maxHeight: 460 }}>
                {turns.length === 0 ? (
                  <div className="space-y-5 py-2">
                    <div>
                      <div className="text-[15px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                        Ask anything about your leads, pipeline, invoices, projects, or customers.
                      </div>
                      <p className="text-[13px] muted mt-1">
                        flo reads only the live {me?.tenant?.name} records you are permitted to access, explains its confidence, and routes any CRM changes through human approval.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {starterPrompts.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => askMut.mutate(p)}
                          disabled={askMut.isPending}
                          className="text-left p-3 rounded-xl text-[12.5px] leading-snug transition-colors hover:bg-black/5"
                          style={{ border: '1px solid var(--line)', background: 'var(--surface-3)', color: 'var(--ink)' }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span>{p}</span>
                            <ArrowRight size={13} className="shrink-0 mt-0.5 muted" />
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  turns.map((t) => (
                    <div
                      key={t.id}
                      className={`flex flex-col ${t.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className="rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed max-w-[92%]"
                        style={
                          t.role === 'user'
                            ? { background: 'var(--violet)', color: 'var(--on-violet)' }
                            : { background: 'var(--surface-3)', border: '1px solid var(--line)', color: 'var(--ink)' }
                        }
                      >
                        <div className="whitespace-pre-wrap">{t.content}</div>

                        {t.keyNumbers && t.keyNumbers.length > 0 ? (
                          <div
                            className="mt-3 pt-3 grid grid-cols-2 sm:grid-cols-3 gap-2.5"
                            style={{ borderTop: '1px solid var(--line)' }}
                          >
                            {t.keyNumbers.map((kn, idx) => (
                              <div key={idx}>
                                <div className="text-[11px] muted">{kn.label}</div>
                                <div className="text-[13.5px] font-semibold mono mt-0.5">{kn.value}</div>
                              </div>
                            ))}
                          </div>
                        ) : null}

                        {t.citations && t.citations.length > 0 ? (
                          <div
                            className="mt-3 pt-2.5 flex items-center gap-3 flex-wrap text-[11.5px] muted"
                            style={{ borderTop: '1px solid var(--line)' }}
                          >
                            <span className="font-medium">Sources:</span>
                            {t.citations.map((c, idx) => (
                              <Link
                                key={idx}
                                to={c.route}
                                className="hover:underline"
                                style={{ color: 'var(--accent-sky-strong)' }}
                              >
                                {c.label}
                              </Link>
                            ))}
                            {t.confidence ? <span className="ml-auto mono">Confidence {t.confidence}%</span> : null}
                          </div>
                        ) : null}

                        {t.queuedAction ? (
                          <div
                            className="mt-3 p-3 rounded-xl flex items-center justify-between gap-3 flex-wrap"
                            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                          >
                            <div className="min-w-0">
                              <div className="text-[11.5px] font-semibold" style={{ color: 'var(--accent-sky-strong)' }}>
                                Proposed CRM action · Awaiting approval
                              </div>
                              <div className="text-[13px] font-medium mt-0.5">{t.queuedAction.title}</div>
                            </div>
                            {canApprove ? (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={approveMut.isPending}
                                  onClick={() => approveMut.mutate(t.queuedAction.id)}
                                >
                                  <Check size={13} /> Approve
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={rejectMut.isPending}
                                  onClick={() => rejectMut.mutate(t.queuedAction.id)}
                                >
                                  <X size={13} /> Decline
                                </button>
                              </div>
                            ) : (
                              <button type="button" className="btn btn-sm" onClick={() => setTab('agents')}>
                                View in queue
                              </button>
                            )}
                          </div>
                        ) : null}

                        {t.followUpPrompts && t.followUpPrompts.length > 0 ? (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {t.followUpPrompts.map((fp) => (
                              <button
                                key={fp}
                                type="button"
                                onClick={() => askMut.mutate(fp)}
                                disabled={askMut.isPending}
                                className="text-[11.5px] px-2.5 py-1 rounded-lg transition-colors hover:bg-black/5"
                                style={{ border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--ink-soft)' }}
                              >
                                {fp}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))
                )}

                {askMut.isPending ? (
                  <div className="text-[12.5px] muted flex items-center gap-2 py-2">
                    <Spinner label="flo is analysing live workspace data" />
                  </div>
                ) : null}

                {askError ? (
                  <div
                    className="rounded-xl px-4 py-3 text-[13px]"
                    style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                  >
                    {askError}
                  </div>
                ) : null}
              </div>

              {/* Prompt Input */}
              <form
                onSubmit={handleAskSubmit}
                className="p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                style={{ borderTop: '1px solid var(--line)' }}
              >
                <input
                  className="input flex-1 min-w-0"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask flo: e.g. 'Which deals are likely to close this month?' or 'Queue a follow-up for overdue invoices'"
                  disabled={askMut.isPending}
                />
                <button
                  type="submit"
                  className="btn btn-primary whitespace-nowrap shrink-0"
                  disabled={!question.trim() || askMut.isPending}
                >
                  <Send size={14} /> Ask flo
                </button>
              </form>
            </div>

            {/* Right: Live AI Recommendations & Quick Action Queue */}
            <div className="space-y-5">
              <div className="card card-pad">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-[15px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                      Live AI recommendations
                    </h2>
                    <div className="text-[12px] muted">Grounded in real-time workspace records</div>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTab('agents')}>
                    All agents <ArrowRight size={13} />
                  </button>
                </div>

                {cc.isEmptyWorkspace ? (
                  <EmptyState
                    title="Workspace ready for your first records"
                    body={`${me?.tenant?.name} currently has no leads, deals, or invoices entered yet. Add your first lead or upload an Excel sheet, and flo will automatically score intent, detect risks, and forecast revenue.`}
                    action={
                      <div className="flex items-center gap-2">
                        <Link to="/leads" className="btn btn-primary btn-sm">Add first lead</Link>
                        <button type="button" className="btn btn-sm" onClick={() => setTab('governance')}>
                          Add company knowledge
                        </button>
                      </div>
                    }
                  />
                ) : cc.recommendations.length === 0 ? (
                  <div className="py-6 text-center text-[13px] muted">
                    Operations look nominal across leads, deals, invoices, and delivery. Run an AI agent anytime for a deep-dive scan.
                  </div>
                ) : (
                  <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                    {cc.recommendations.map((rec: any) => (
                      <div key={rec.id} className="py-3.5 first:pt-1 last:pb-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-semibold leading-snug">{rec.title}</div>
                            <p className="text-[12.5px] muted mt-1 leading-relaxed">{rec.detail}</p>
                            <div className="text-[11.5px] muted mt-1.5 mono">
                              {rec.source} · {rec.confidence}% confidence
                            </div>
                          </div>
                        </div>
                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={runAgentMut.isPending}
                            onClick={() => {
                              setTab('agents');
                              runAgentMut.mutate({ key: rec.suggestedAgent });
                            }}
                          >
                            <Play size={12} /> Run {titleCase(rec.suggestedAgent)} Agent
                          </button>
                          <Link to={rec.route} className="btn btn-ghost btn-sm">
                            Open records <ArrowRight size={12} />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Pending Approval Preview */}
              <div className="card card-pad">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-[15px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                      Human approval queue
                    </h2>
                    <div className="text-[12px] muted">AI proposes · Humans approve &amp; execute</div>
                  </div>
                  <span className="mono text-[12px] font-semibold">{pendingCount} pending</span>
                </div>

                {(cc.pendingActionsPreview ?? []).length === 0 ? (
                  <div className="text-[12.5px] muted py-3">
                    No actions awaiting review. Run any of the {cc.agents?.length ?? 10} AI agents to generate reviewable CRM actions.
                  </div>
                ) : (
                  <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                    {(cc.pendingActionsPreview ?? []).slice(0, 3).map((act: any) => (
                      <div key={act.id} className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium truncate">{act.title}</div>
                          <div className="text-[11.5px] muted mt-0.5">
                            {titleCase(act.agent_key)} Agent · {titleCase(act.action_type)} · {act.confidence}% confidence
                          </div>
                        </div>
                        {canApprove ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={approveMut.isPending}
                              onClick={() => approveMut.mutate(act.id)}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm btn-icon"
                              disabled={rejectMut.isPending}
                              onClick={() => rejectMut.mutate(act.id)}
                              title="Decline"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 pt-3" style={{ borderTop: '1px solid var(--line)' }}>
                  <button type="button" className="btn btn-sm w-full" onClick={() => setTab('agents')}>
                    Manage all {cc.agents?.length ?? 10} AI agents &amp; approvals <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 2: SPECIALIZED AI AGENTS & HUMAN APPROVAL QUEUE               */}
      {/* ================================================================= */}
      {tab === 'agents' ? (
        <div className="space-y-6">
          <div className="card card-pad flex items-center justify-between gap-4 flex-wrap">
            <div className="max-w-[620px]">
              <div className="text-[15px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                {cc.agents?.length ?? 10} Specialized Business Agents
              </div>
              <p className="text-[12.5px] muted mt-0.5">
                Each agent scans live authorized CRM data for its domain, produces grounded insights and draft messages, and queues proposed actions below for human review.
              </p>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-1 sm:min-w-[260px] sm:max-w-[420px]">
              <input
                className="input flex-1 text-[13px]"
                value={agentFocus}
                onChange={(e) => setAgentFocus(e.target.value)}
                placeholder="Optional focus (e.g. 'Focus on Pune accounts' or 'Q2 renewals')"
              />
            </div>
          </div>

          {agentError ? (
            <div
              className="rounded-xl px-4 py-3 text-[13px]"
              style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              {agentError}
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(cc.agents ?? []).map((agent: any) => {
              const running = runAgentMut.isPending && activeAgentKey === agent.key;
              const allowed = can(agent.requiredReadPermission);
              return (
                <div key={agent.key} className="card card-pad flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[14.5px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                        {agent.name}
                      </div>
                      <span className="text-[11px] muted">{agent.pillar}</span>
                    </div>
                    <p className="text-[12.5px] muted mt-1.5 leading-relaxed">{agent.description}</p>
                    <div className="text-[11.5px] muted mt-2.5">
                      {(agent.capabilities ?? []).join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm w-full"
                    disabled={!allowed || runAgentMut.isPending || !cc.quota?.aiAgentsEnabled}
                    onClick={() => runAgentMut.mutate({ key: agent.key, focus: agentFocus })}
                  >
                    {running ? 'Scanning live data…' : !allowed ? 'No module access' : !cc.quota?.aiAgentsEnabled ? 'Growth/Enterprise plan' : (
                      <>
                        <Play size={13} /> Run {agent.name}
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Latest Agent Run Output */}
          {agentResult ? (
            <div className="card card-pad space-y-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-[12px] font-semibold" style={{ color: 'var(--accent-sky-strong)' }}>
                    {agentResult.agent?.name} · Completed
                  </div>
                  <h3 className="text-[17px] font-semibold mt-0.5" style={{ fontFamily: 'var(--display)' }}>
                    {agentResult.executiveSummary}
                  </h3>
                </div>
                <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setAgentResult(null)}>
                  <X size={14} />
                </button>
              </div>

              {(agentResult.findings ?? []).length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {agentResult.findings.map((f: any, idx: number) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl"
                      style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[13.5px] font-semibold">{f.title}</div>
                        <span className="mono text-[11px] muted">{f.confidence}%</span>
                      </div>
                      <p className="text-[12.5px] muted mt-1 leading-relaxed">{f.detail}</p>
                      <div className="text-[11px] muted mt-1.5">Source: {f.sourceRef}</div>
                    </div>
                  ))}
                </div>
              ) : null}

              {agentResult.draftCommunication?.body ? (
                <div
                  className="p-4 rounded-xl"
                  style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="text-[12.5px] font-semibold">
                      Draft {titleCase(agentResult.draftCommunication.channel)} · {agentResult.draftCommunication.subject}
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        copyText(
                          `${agentResult.draftCommunication.subject}\n\n${agentResult.draftCommunication.body}`,
                        )
                      }
                    >
                      <Copy size={12} /> Copy draft
                    </button>
                  </div>
                  <div className="text-[13px] whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                    {agentResult.draftCommunication.body}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Full Human Approval Queue */}
          <div className="card">
            <div
              className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <div>
                <h2 className="text-[16px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                  AI Action Approval Queue
                </h2>
                <div className="text-[12px] muted">
                  Approved actions execute real CRM mutations with full RBAC verification and audit logging.
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {(['pending', 'executed', 'rejected', 'all'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setActionFilter(st)}
                    className={`btn btn-sm ${actionFilter === st ? 'btn-primary' : ''}`}
                  >
                    {titleCase(st)}
                  </button>
                ))}
              </div>
            </div>

            {actions.length === 0 ? (
              <div className="p-8 text-center text-[13px] muted">
                No {actionFilter === 'all' ? '' : actionFilter} AI actions yet. Run an agent above to generate reviewable CRM actions.
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {actions.map((act: any) => (
                  <div key={act.id} className="px-5 py-4 flex items-start justify-between gap-4 flex-wrap">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[14px] font-semibold">{act.title}</span>
                        <Badge value={act.status} />
                      </div>
                      <p className="text-[12.5px] muted leading-relaxed">{act.rationale}</p>
                      <div className="text-[11.5px] muted mono">
                        {titleCase(act.agent_key)} Agent · {titleCase(act.action_type)} · Confidence {act.confidence}% · Source: {act.source_ref ?? 'Live CRM'} · {relative(act.created_at)}
                      </div>
                      {act.execution_result?.message ? (
                        <div className="text-[12px] font-medium pt-1" style={{ color: 'var(--success)' }}>
                          {act.execution_result.message}
                          {act.execution_result.route ? (
                            <>
                              {' · '}
                              <Link to={act.execution_result.route} className="underline">
                                View record
                              </Link>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {act.status === 'pending' && canApprove ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={approveMut.isPending}
                          onClick={() => approveMut.mutate(act.id)}
                        >
                          <Check size={13} /> Approve &amp; Execute
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={rejectMut.isPending}
                          onClick={() => rejectMut.mutate(act.id)}
                        >
                          <X size={13} /> Decline
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 3: PREDICT & 360 INTELLIGENCE                                 */}
      {/* ================================================================= */}
      {tab === 'predict' ? (
        <div className="space-y-6">
          {/* Quarterly Revenue Forecast vs Target */}
          <div className="card card-pad">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <h2 className="text-[16px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                  Quarterly Revenue Forecast &amp; Gap Analysis
                </h2>
                <div className="text-[12.5px] muted mt-0.5">
                  Deterministic weighted forecast calculated from live won deals and stage-probability pipeline.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={runAgentMut.isPending}
                onClick={() => {
                  setTab('agents');
                  runAgentMut.mutate({ key: 'management' });
                }}
              >
                <Play size={12} /> Run Management Forecast Brief
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-5">
              <div>
                <div className="kpi-label">Closed won (Quarter)</div>
                <div className="text-[22px] font-bold mono mt-1">{inrShort(cc.forecast.quarterWonActual)}</div>
              </div>
              <div>
                <div className="kpi-label">Weighted open pipeline</div>
                <div className="text-[22px] font-bold mono mt-1">{inrShort(cc.forecast.weightedOpenPipeline)}</div>
              </div>
              <div>
                <div className="kpi-label">Projected quarter revenue</div>
                <div className="text-[22px] font-bold mono mt-1">{inrShort(cc.forecast.projectedQuarterRevenue)}</div>
              </div>
              <div>
                <div className="kpi-label">Projected attainment</div>
                <div className="text-[22px] font-bold mono mt-1">
                  {cc.forecast.attainmentPct}%
                </div>
                <div className="text-[11.5px] muted mt-0.5">
                  {cc.forecast.gapToTarget > 0 ? `Gap: ${inrShort(cc.forecast.gapToTarget)}` : 'On track against target'}
                </div>
              </div>
            </div>

            <div className="mt-4">
              <Progress
                value={Math.min(100, cc.forecast.attainmentPct)}
                tone={cc.forecast.attainmentPct >= 85 ? 'green' : cc.forecast.attainmentPct >= 60 ? 'amber' : 'red'}
              />
            </div>
          </div>

          {/* AI Lead Intelligence Scoring Table */}
          <div className="card">
            <div
              className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <div>
                <h2 className="text-[15.5px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                  AI Lead Intelligence — Conversion Probability Ranking
                </h2>
                <div className="text-[12px] muted mono">
                  {cc.leadIntelligence.totalOpenLeads} open leads · {cc.leadIntelligence.highIntentCount} high-intent · {cc.leadIntelligence.duplicateCount} duplicates · {cc.leadIntelligence.incompleteCount} incomplete
                </div>
              </div>
              <Link to="/leads" className="btn btn-sm">
                Open Leads <ArrowRight size={13} />
              </Link>
            </div>

            {(cc.leadIntelligence.topLeads ?? []).length === 0 ? (
              <div className="p-8 text-center text-[13px] muted">
                No open leads in {me?.tenant?.name} yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Lead</th>
                      <th>Company</th>
                      <th>Owner</th>
                      <th className="text-right">Est. value</th>
                      <th className="text-right">Conversion prob.</th>
                      <th>Signals &amp; hygiene</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cc.leadIntelligence.topLeads.map((l: any) => (
                      <tr key={l.id}>
                        <td>
                          <div className="font-medium">{l.contact_name}</div>
                          <div className="text-[11.5px] muted mono">{l.code} · {titleCase(l.status)}</div>
                        </td>
                        <td>
                          <div>{l.company_name ?? '—'}</div>
                          <div className="text-[11.5px] muted">{l.industry ?? 'Industry missing'}</div>
                        </td>
                        <td className="text-[12.5px]">{l.owner_name ?? 'Unassigned'}</td>
                        <td className="text-right mono">{inr(l.estimated_value)}</td>
                        <td className="text-right mono font-semibold">
                          <span
                            style={{
                              color:
                                l.intent_tier === 'high'
                                  ? 'var(--success)'
                                  : l.intent_tier === 'medium'
                                  ? 'var(--warning)'
                                  : 'var(--ink-muted)',
                            }}
                          >
                            {l.conversion_probability}%
                          </span>
                        </td>
                        <td className="text-[12px] muted">
                          {l.signals.join(' · ')}
                          {l.is_duplicate ? ' · Potential duplicate' : ''}
                          {l.missing_fields.length > 0 ? ` · Missing: ${l.missing_fields.slice(0, 2).join(', ')}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Stalled Deals & Overdue Collections */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="card">
              <div
                className="px-5 py-3.5 flex items-center justify-between gap-2"
                style={{ borderBottom: '1px solid var(--line)' }}
              >
                <div>
                  <h3 className="text-[14.5px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                    Stalled &amp; At-Risk Deals
                  </h3>
                  <div className="text-[11.5px] muted">No recent stage movement or overdue close date</div>
                </div>
                <Link to="/opportunities" className="btn btn-ghost btn-sm">Pipeline</Link>
              </div>
              {(cc.stalledDeals ?? []).length === 0 ? (
                <div className="p-6 text-center text-[12.5px] muted">No stalled opportunities detected.</div>
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                  {cc.stalledDeals.slice(0, 6).map((d: any) => (
                    <div key={d.id} className="px-5 py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium truncate">{d.name}</div>
                        <div className="text-[11.5px] muted mt-0.5">
                          {d.account_name ?? 'Account'} · {titleCase(d.stage)} · {d.risk_reason}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[13px] font-semibold mono">{inrShort(d.amount)}</div>
                        <div className="text-[11px] muted mono">{d.probability}% prob</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card">
              <div
                className="px-5 py-3.5 flex items-center justify-between gap-2"
                style={{ borderBottom: '1px solid var(--line)' }}
              >
                <div>
                  <h3 className="text-[14.5px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                    Overdue Collection Priority
                  </h3>
                  <div className="text-[11.5px] muted">Ranked by overdue balance &amp; ageing days</div>
                </div>
                <Link to="/finance" className="btn btn-ghost btn-sm">GST &amp; Ageing</Link>
              </div>
              {(cc.overdueCollections ?? []).length === 0 ? (
                <div className="p-6 text-center text-[12.5px] muted">No overdue invoices right now.</div>
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                  {cc.overdueCollections.slice(0, 6).map((inv: any) => (
                    <div key={inv.id} className="px-5 py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link to={`/invoices/${inv.id}`} className="text-[13px] font-medium hover:underline">
                          {inv.code} · {inv.account_name ?? 'Customer'}
                        </Link>
                        <div className="text-[11.5px] muted mt-0.5 mono">
                          Due {fmtDate(inv.due_date)} · {inv.days_overdue} days overdue
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[13px] font-semibold mono" style={{ color: 'var(--danger)' }}>
                          {inr(inv.balance)}
                        </div>
                        <div className="text-[11px] muted">{titleCase(inv.priority)} priority</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Delivery, Support & Renewals Radar */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="card card-pad">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[14px] font-semibold" style={{ fontFamily: 'var(--display)' }}>Project Delivery Risk</h3>
                <Link to="/projects" className="text-[12px] hover:underline" style={{ color: 'var(--accent-sky-strong)' }}>Projects</Link>
              </div>
              {(cc.projectRisks ?? []).length === 0 ? (
                <div className="text-[12.5px] muted">No delayed milestones or amber/red projects.</div>
              ) : (
                <div className="space-y-3">
                  {cc.projectRisks.slice(0, 4).map((p: any) => (
                    <div key={p.id} className="text-[12.5px]">
                      <Link to={`/projects/${p.id}`} className="font-medium hover:underline">{p.name}</Link>
                      <div className="text-[11.5px] muted mt-0.5">{p.risk_summary}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card card-pad">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[14px] font-semibold" style={{ fontFamily: 'var(--display)' }}>Support SLA &amp; Recurrence</h3>
                <Link to="/tickets" className="text-[12px] hover:underline" style={{ color: 'var(--accent-sky-strong)' }}>Tickets</Link>
              </div>
              {(cc.supportRisks ?? []).length === 0 ? (
                <div className="text-[12.5px] muted">No SLA breaches or recurring ticket spikes.</div>
              ) : (
                <div className="space-y-3">
                  {cc.supportRisks.slice(0, 4).map((t: any) => (
                    <div key={t.id} className="text-[12.5px]">
                      <Link to={`/tickets/${t.id}`} className="font-medium hover:underline">
                        {t.code} · {t.subject}
                      </Link>
                      <div className="text-[11.5px] muted mt-0.5">
                        {t.account_name ?? 'Account'} · {titleCase(t.priority)} {t.sla_breached ? '· SLA Breached' : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card card-pad">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[14px] font-semibold" style={{ fontFamily: 'var(--display)' }}>60-Day Renewal &amp; Churn</h3>
                <Link to="/contracts" className="text-[12px] hover:underline" style={{ color: 'var(--accent-sky-strong)' }}>Contracts</Link>
              </div>
              {(cc.renewalRisks ?? []).length === 0 ? (
                <div className="text-[12.5px] muted">No contracts expiring in the next 60 days.</div>
              ) : (
                <div className="space-y-3">
                  {cc.renewalRisks.slice(0, 4).map((c: any) => (
                    <div key={c.id} className="text-[12.5px]">
                      <div className="font-medium">{c.code} · {c.account_name ?? 'Account'}</div>
                      <div className="text-[11.5px] muted mt-0.5 mono">
                        {inrShort(c.value)} · {c.days_to_expiry}d left · {titleCase(c.churn_risk)} churn risk
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 4: ROI, USAGE, KNOWLEDGE BASE & GOVERNANCE                    */}
      {/* ================================================================= */}
      {tab === 'governance' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="AI team adoption (30d)"
              value={`${analytics?.metrics?.adoptionPct ?? 0}%`}
              sub={`${analytics?.metrics?.activeAiUsers ?? 0} of ${analytics?.metrics?.totalUsers ?? 1} active users`}
            />
            <KpiCard
              label="AI requests (30d)"
              value={num(analytics?.metrics?.totalRequests30d ?? 0)}
              sub={`Avg latency ${num(analytics?.metrics?.avgLatencyMs ?? 0)} ms`}
            />
            <KpiCard
              label="Action approval rate"
              value={`${analytics?.metrics?.approvalRatePct ?? 0}%`}
              sub={`${analytics?.metrics?.actionsExecuted ?? 0} executed · ${analytics?.metrics?.actionsPending ?? 0} pending`}
            />
            <KpiCard
              label="Monthly quota usage"
              value={`${cc.quota?.utilizationPct ?? 0}%`}
              sub={`${num(cc.quota?.tokensUsedThisMonth ?? 0)} / ${num(cc.quota?.monthlyTokenLimit ?? 0)} tokens (${cc.quota?.aiTier})`}
            />
          </div>

          {/* Tenant Knowledge Base for RAG Grounding */}
          <div className="card">
            <div
              className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap"
              style={{ borderBottom: '1px solid var(--line)' }}
            >
              <div>
                <h2 className="text-[15.5px] font-semibold flex items-center gap-2" style={{ fontFamily: 'var(--display)' }}>
                  <BookOpen size={15} /> Company Knowledge Base
                </h2>
                <div className="text-[12px] muted">
                  Tenant-isolated product specs, pricing policies, and support playbooks used by flo when drafting replies and proposals.
                </div>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setKbOpen(true)}>
                <Plus size={14} /> Add knowledge doc
              </button>
            </div>

            {kbDocs.length === 0 ? (
              <div className="p-6 text-center text-[13px] muted">
                No company knowledge documents added yet. Add product pricing, SLA policies, or sales playbooks so flo tailors every draft to {me?.tenant?.name}.
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {kbDocs.map((doc: any) => (
                  <div key={doc.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold flex items-center gap-2">
                        <FileText size={13} className="muted" />
                        <span>{doc.title}</span>
                      </div>
                      <div className="text-[11.5px] muted mt-0.5">
                        {titleCase(doc.category)} · Updated {relative(doc.updated_at)}
                      </div>
                      <p className="text-[12.5px] muted mt-1.5 line-clamp-2">{doc.content}</p>
                    </div>
                    {canApprove ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-icon shrink-0"
                        onClick={() => deleteKbMut.mutate(doc.id)}
                        title="Delete document"
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* AI Security & Human Control Matrix */}
          <div className="card">
            <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
              <h2 className="text-[15.5px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                AI Security, Permissions &amp; Human Approval Controls
              </h2>
              <div className="text-[12px] muted">
                Enforced server-side on every flo AI request and agent execution.
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Action category</th>
                    <th>Control level</th>
                    <th>Enforcement rule</th>
                  </tr>
                </thead>
                <tbody>
                  {(cc.controlMatrix ?? []).map((row: any) => (
                    <tr key={row.category}>
                      <td className="font-medium text-[13px]">{row.category}</td>
                      <td className="text-[12.5px] font-medium">{row.autonomy}</td>
                      <td className="text-[12.5px] muted">{row.rule}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Usage Breakdown by Feature */}
          {(analytics?.usageByFeature ?? []).length > 0 ? (
            <div className="card">
              <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
                <h2 className="text-[15px] font-semibold" style={{ fontFamily: 'var(--display)' }}>
                  AI Usage &amp; Cost Metering by Feature (30 Days)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Feature</th>
                      <th className="text-right">Requests</th>
                      <th className="text-right">Tokens</th>
                      <th className="text-right">Est. cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.usageByFeature.map((u: any) => (
                      <tr key={u.feature}>
                        <td className="font-medium mono text-[12.5px]">{u.feature}</td>
                        <td className="text-right mono">{num(u.requests)}</td>
                        <td className="text-right mono">{num(u.tokens)}</td>
                        <td className="text-right mono">{inr(u.cost_inr, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Add Knowledge Document Modal */}
      <Modal
        open={kbOpen}
        title="Add Company Knowledge Document"
        onClose={() => setKbOpen(false)}
        width={540}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setKbOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!kbTitle.trim() || kbContent.trim().length < 10 || createKbMut.isPending}
              onClick={() => createKbMut.mutate()}
            >
              {createKbMut.isPending ? 'Saving…' : 'Save to flo Knowledge Base'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="label">Document title</label>
            <input
              className="input"
              value={kbTitle}
              onChange={(e) => setKbTitle(e.target.value)}
              placeholder="e.g. Enterprise AMC SLA & Escalation Policy"
            />
          </div>
          <div>
            <label className="label">Category</label>
            <select
              className="select"
              value={kbCategory}
              onChange={(e) => setKbCategory(e.target.value as any)}
            >
              <option value="product">Product specification</option>
              <option value="pricing">Pricing &amp; discounts</option>
              <option value="support">Support resolution guide</option>
              <option value="policy">Company policy / SLA</option>
              <option value="playbook">Sales playbook</option>
            </select>
          </div>
          <div>
            <label className="label">Content</label>
            <textarea
              className="input"
              rows={6}
              value={kbContent}
              onChange={(e) => setKbContent(e.target.value)}
              placeholder="Paste product details, response templates, pricing guidelines, or troubleshooting steps for flo to reference..."
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
