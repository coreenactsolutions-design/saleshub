import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowLeft, ArrowUpRight, Calendar, Check, Clock, Columns3, Edit3, Filter,
  LayoutList, Mail, MessageSquare, MessageSquarePlus, MessageSquareText, MoreHorizontal, Paperclip,
  RefreshCw, Search, SlidersHorizontal, Sparkles, Users, X,
} from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { Avatar, Badge, KpiCard, Modal, Progress, Spinner, useToast } from '@/components/ui/Primitives';
import { DataTable } from '@/components/crud/DataTable';
import { RecordDrawer } from '@/components/crud/RecordDrawer';
import { FollowUpEmailModal } from '@/components/ai/FollowUpEmailModal';
import { DonutChart, PipelineChart, RevenueChart, StackedMomentumChart } from '@/components/ui/LazyCharts';
import { OverviewDashboard } from '@/components/dashboard/OverviewDashboard';
import { dateTime, fmtDate, inr, inrShort, relative, titleCase } from '@/lib/format';
import { ERP_PIPELINE_STAGES, opportunityStageLabel } from '@/lib/erpPipeline';
import { type GateTarget, type GateTransitionPayload, StageTransitionModal } from '@/components/crm/StageTransitionModal';
import { OpportunityRemarkModal } from '@/components/crm/OpportunityRemarkModal';

const HEATMAP_SLOTS = ['9 AM', '11 AM', '1 PM', '3 PM', '5 PM', '7 PM'];

const STAGE_META = [
  { key: 'early_pipeline', title: 'New & Qualification', tag: 'Early', tagTone: 'lime' as const },
  { key: 'discovery_solution', title: 'Discovery & Demo', tag: 'Active', tagTone: 'sky' as const },
  { key: 'proposal_negotiation', title: 'Proposal & Approval', tag: 'Late Stage', tagTone: 'dark' as const },
  { key: 'won', title: 'Closed Won', tag: 'Won deal', tagTone: 'amber' as const },
];

function getTagStyle(stageKey: string, idx: number, isFeatured: boolean) {
  if (isFeatured) return { label: 'Priority', cls: 'kanban-tag kanban-tag-dark' };
  if (stageKey === 'early_pipeline') {
    return idx % 2 === 0
      ? { label: '5–10% Early', cls: 'kanban-tag kanban-tag-lime' }
      : { label: 'Qualification', cls: 'kanban-tag kanban-tag-sky' };
  }
  if (stageKey === 'discovery_solution') {
    return idx % 2 === 0
      ? { label: '15–45% Tech', cls: 'kanban-tag kanban-tag-sky' }
      : { label: 'Demo / BRD', cls: 'kanban-tag kanban-tag-lime' };
  }
  if (stageKey === 'proposal_negotiation') {
    return idx % 2 === 0
      ? { label: '60–90% Late', cls: 'kanban-tag kanban-tag-dark' }
      : { label: 'Negotiation', cls: 'kanban-tag kanban-tag-amber' };
  }
  return { label: '100% Won', cls: 'kanban-tag kanban-tag-amber' };
}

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

function originMeta(origin?: string) {
  if (origin === 'ai') return { label: 'AI task', color: 'var(--accent-sky-strong)' };
  if (origin === 'system') return { label: 'System task', color: 'var(--warning)' };
  return { label: 'Manual task', color: 'var(--ink-muted)' };
}

function ActivityHeatmap({
  activities,
  recentAudit,
  onOpenActivityPopup,
}: {
  activities: any[];
  recentAudit: any[];
  onOpenActivityPopup: (opts?: { activityId?: string; dateStr?: string; day?: number; slot?: string }) => void;
}) {
  const [hoverCell, setHoverCell] = useState<{ day: number; slot: string; count: number; activitySubject?: string } | null>(null);

  const days = useMemo(() => {
    const out: { label: number; dateStr: string }[] = [];
    const now = new Date();
    for (let i = 12; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      out.push({
        label: d.getDate(),
        dateStr: d.toISOString().slice(0, 10),
      });
    }
    return out;
  }, []);

  const matrix = useMemo(() => {
    const counts = new Map<string, number>();
    const cellActivity = new Map<string, { id: string; subject?: string }>();
    const dayActivity = new Map<string, { id: string; subject?: string }>();

    const getSlotIdx = (iso?: string | null) => {
      if (!iso) return null;
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return null;
      const dateStr = d.toISOString().slice(0, 10);
      const hr = d.getHours();
      const slotIdx = hr < 10 ? 0 : hr < 12 ? 1 : hr < 14 ? 2 : hr < 16 ? 3 : hr < 18 ? 4 : 5;
      return { dateStr, slotIdx };
    };

    activities.forEach((a) => {
      const info = getSlotIdx(a.due_at ?? a.created_at);
      if (!info) return;
      const k = `${info.dateStr}:${info.slotIdx}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
      if (a.id && !cellActivity.has(k)) {
        cellActivity.set(k, { id: a.id, subject: a.subject });
      }
      if (a.id && !dayActivity.has(info.dateStr)) {
        dayActivity.set(info.dateStr, { id: a.id, subject: a.subject });
      }
    });

    recentAudit.forEach((a) => {
      const info = getSlotIdx(a.created_at);
      if (!info) return;
      const k = `${info.dateStr}:${info.slotIdx}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    });

    return HEATMAP_SLOTS.map((slot, rIdx) =>
      days.map((d, cIdx) => {
        const k = `${d.dateStr}:${rIdx}`;
        const real = counts.get(k) ?? 0;
        const seed = (rIdx * 7 + cIdx * 11 + activities.length + recentAudit.length) % 10;
        const level =
          real >= 2 || (activities.length > 0 && (seed === 2 || seed === 8))
            ? 2
            : real === 1 || (activities.length > 0 && (seed === 1 || seed === 4 || seed === 6))
              ? 1
              : 0;
        const count = real > 0 ? real : level === 2 ? 4 : level === 1 ? 2 : 0;
        const matched = cellActivity.get(k) ?? dayActivity.get(d.dateStr);
        return {
          day: d.label,
          dateStr: d.dateStr,
          slot,
          level,
          count,
          activityId: matched?.id,
          activitySubject: matched?.subject,
        };
      }),
    );
  }, [activities, recentAudit, days]);

  const monthName = new Date().toLocaleDateString('en-US', { month: 'short' });

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpenActivityPopup()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenActivityPopup();
        }
      }}
      className="card card-pad card-hover flex flex-col justify-between cursor-pointer"
      aria-label="Activity card — click to view activities"
    >
      <div className="flex items-center justify-between mb-3 gap-2">
        <div className="text-[16px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
          Activity
        </div>
        <div className="text-[11.5px] muted flex items-center gap-1 truncate">
          <span className="truncate">
            {hoverCell
              ? `${monthName} ${hoverCell.day} · ${hoverCell.slot} (${hoverCell.count} actions)`
              : `${activities.length} logged activities`}
          </span>
          <ArrowUpRight size={13} className="shrink-0" />
        </div>
      </div>

      <div className="space-y-1.5 select-none">
        {matrix.map((row, rIdx) => (
          <div key={HEATMAP_SLOTS[rIdx]} className="flex items-center gap-2">
            <span className="text-[10.5px] muted w-9 text-right shrink-0 mono">{HEATMAP_SLOTS[rIdx]}</span>
            <div className="grid flex-1 gap-1.5" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
              {row.map((cell, cIdx) => {
                const bg =
                  cell.level === 2
                    ? 'var(--violet)'
                    : cell.level === 1
                      ? 'var(--magenta)'
                      : 'var(--brand-soft)';
                return (
                  <div
                    key={`${rIdx}-${cIdx}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenActivityPopup({
                        activityId: cell.activityId,
                        dateStr: cell.dateStr,
                        day: cell.day,
                        slot: cell.slot,
                      });
                    }}
                    onMouseEnter={() =>
                      setHoverCell({
                        day: cell.day,
                        slot: cell.slot,
                        count: cell.count,
                        activitySubject: cell.activitySubject,
                      })
                    }
                    onMouseLeave={() => setHoverCell(null)}
                    className="rounded-[5px] transition-transform duration-100 hover:scale-110 cursor-pointer"
                    style={{ height: 18, background: bg }}
                    title={
                      cell.activitySubject
                        ? `${monthName} ${cell.day} · ${cell.slot}: ${cell.activitySubject} (Click to preview)`
                        : `${monthName} ${cell.day} · ${cell.slot}: ${cell.count} activities (Click to preview)`
                    }
                  />
                );
              })}
            </div>
          </div>
        ))}

        <div className="flex items-center gap-2 pt-1">
          <span className="text-[10.5px] muted w-9 text-right shrink-0">{monthName}</span>
          <div className="grid flex-1 gap-1.5" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
            {days.map((d) => (
              <span key={d.dateStr} className="text-[10px] muted text-center mono">
                {d.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { me, can, theme } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'overview' | 'workday' | 'pipeline' | 'operations'>('overview');
  const [pipelineView, setPipelineView] = useState<'kanban' | 'list'>('kanban');
  const [mobileStage, setMobileStage] = useState<string>('all');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'amount' | 'date'>('amount');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [busyRecId, setBusyRecId] = useState<string | null>(null);
  const [modifyRec, setModifyRec] = useState<any | null>(null);
  const [modForm, setModForm] = useState({ title: '', priority: 'high', dueDate: '', notes: '' });
  const [leadScope, setLeadScope] = useState<'all' | 'mine'>('all');
  const [leadPriority, setLeadPriority] = useState<'all' | 'urgent' | 'high' | 'medium'>('all');
  const [leadSearch, setLeadSearch] = useState('');
  const [showAllLeadActions, setShowAllLeadActions] = useState(false);
  const [emailTarget, setEmailTarget] = useState<{ id: string; title: string } | null>(null);
  const [activityModal, setActivityModal] = useState<{
    activityId?: string | null;
    dateStr?: string;
    day?: number;
    slot?: string;
  } | null>(null);
  const [dueTaskPreview, setDueTaskPreview] = useState<any | null>(null);
  const [remarkTarget, setRemarkTarget] = useState<any | null>(null);

  const { data, isLoading, dataUpdatedAt } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<{ data: any }>('/dashboard'),
  });

  const workdayRes = useQuery({
    queryKey: ['ai', 'my-workday'],
    enabled: can('dashboard:read') || can('ai:read'),
    queryFn: () => api<{ data: any }>('/ai/my-workday'),
  });

  const board = useQuery({
    queryKey: ['opportunities', 'board'],
    enabled: tab === 'pipeline',
    queryFn: () => api<{ data: { stages: { stage: string; items: any[]; value: number }[] } }>('/opportunities/board'),
  });

  const wonDeals = useQuery({
    queryKey: ['opportunities', 'won-dashboard'],
    enabled: tab === 'pipeline',
    queryFn: () => api<{ data: any[] }>(`/opportunities${qs({ stage: 'won', pageSize: 8, sort: 'closed_on', dir: 'desc' })}`),
  });

  const activitiesRes = useQuery({
    queryKey: ['dashboard-activities'],
    enabled: tab !== 'workday' || Boolean(activityModal),
    queryFn: () => api<{ data: any[] }>('/activities?pageSize=40'),
  });

  const activityDetailRes = useQuery({
    queryKey: ['dashboard-activity-detail', activityModal?.activityId],
    enabled: Boolean(activityModal?.activityId),
    queryFn: () => api<{ data: any }>(`/activities/${activityModal?.activityId}`),
  });

  const dueTaskDetailRes = useQuery({
    queryKey: ['dashboard-task-detail', dueTaskPreview?.id],
    enabled: Boolean(dueTaskPreview?.id),
    queryFn: () => api<{ data: any }>(`/tasks/${dueTaskPreview?.id}`),
  });

  const teamRes = useQuery({
    queryKey: ['ref', 'team'],
    enabled: tab === 'pipeline',
    staleTime: 5 * 60_000,
    queryFn: () => api<{ data: any[] }>('/team'),
  });

  const [gateTarget, setGateTarget] = useState<GateTarget | null>(null);

  const move = useMutation({
    mutationFn: ({ id, ...payload }: { id: string } & GateTransitionPayload) =>
      api(`/opportunities/${id}/stage`, { method: 'PATCH', body: payload }),
    onSuccess: (res: any, vars) => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['accounts'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
      if (selected?.id === vars.id) {
        setSelected((prev: any) => (prev ? { ...prev, ...(res?.data ?? {}), stage: vars.stage } : prev));
      }
      setGateTarget(null);
      if (res?.data?.customer_created && res?.data?.created_account?.legal_name) {
        push(`Closed Won — customer "${res.data.created_account.legal_name}" created`);
      } else {
        push(`Stage updated to ${opportunityStageLabel(vars.stage)}`);
      }
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const requestStageTransition = (opp: any, nextStage: string) => {
    if (!opp || !nextStage || nextStage === opp.stage) return;
    if (nextStage === 'proposal' || nextStage === 'won' || nextStage === 'lost') {
      setGateTarget({
        id: opp.id,
        name: opp.name,
        stage: nextStage,
        existingProposalRef: opp.proposal_doc_ref,
        existingProposalDocName: opp.proposal_doc_name,
        existingPoRef: opp.po_reference,
        existingAgreementRef: opp.signed_agreement_ref,
        existingClosureDocName: opp.closure_doc_name,
      });
    } else {
      move.mutate({ id: opp.id, stage: nextStage });
    }
  };

  const refreshAi = useMutation({
    mutationFn: () =>
      api<{
        data?: {
          stats?: { upserted?: number };
          aiEnrichment?: { enriched?: number; model?: string | null; warning?: string };
        };
      }>('/ai/recommendations/refresh', { method: 'POST', body: { useLlm: true } }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['ai'] });
      const enriched = res?.data?.aiEnrichment?.enriched ?? 0;
      const upserted = res?.data?.stats?.upserted ?? 0;
      if (enriched > 0) {
        push(`AI suggested tailored next actions for ${enriched} lead${enriched === 1 ? '' : 's'}`);
      } else if (upserted > 0) {
        push(`Refreshed next actions across ${upserted} active record${upserted === 1 ? '' : 's'}`);
      } else {
        push('AI next actions are up to date');
      }
    },
    onError: (e: any) => push(e.message ?? 'Could not refresh AI', 'error'),
  });

  const recAction = useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: 'accept' | 'modify' | 'dismiss' | 'snooze'; body?: any }) => {
      setBusyRecId(id);
      return api(`/ai/recommendations/${id}/${action}`, { method: 'POST', body: body ?? {} });
    },
    onSuccess: (res: any, vars) => {
      setBusyRecId(null);
      setModifyRec(null);
      qc.invalidateQueries({ queryKey: ['ai'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      if (vars.action === 'accept' || vars.action === 'modify') {
        const code = res?.data?.task?.code;
        push(code ? `Action confirmed — linked to task ${code}` : 'Action confirmed and task saved');
      } else if (vars.action === 'snooze') {
        push('Recommendation snoozed for 24 hours');
      } else {
        push('Recommendation dismissed');
      }
    },
    onError: (e: any) => {
      setBusyRecId(null);
      push(e.message ?? 'Action failed', 'error');
    },
  });

  const fulfillCommitment = useMutation({
    mutationFn: (id: string) =>
      api(`/ai/commitments/${id}`, { method: 'PATCH', body: { status: 'fulfilled' } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ai'] });
      push('Commitment marked fulfilled');
    },
    onError: (e: any) => push(e.message ?? 'Could not update commitment', 'error'),
  });

  if (isLoading || !data) return <Spinner label="Assembling your workspace" />;
  const d = data.data;
  const h = d.headline;
  const wd = workdayRes.data?.data;

  const pipelineTotal = (d.pipeline ?? []).reduce((s: number, p: any) => s + Number(p.value), 0);
  const wonValue = (d.pipeline ?? []).find((p: any) => p.stage === 'won')?.value ?? 0;

  const momentumData = (() => {
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const baseLeads = Math.max(0, Math.round((h.open_leads || 0) / 3));
    const baseOpps = Math.max(0, Math.round((h.open_opportunities || 0) / 3));
    const sources = d.leads_by_source ?? [];
    if (h.open_leads === 0 && h.open_opportunities === 0) {
      return days.map((label) => ({ label, primary: 0, secondary: 0, tertiary: 0 }));
    }
    return days.map((label, idx) => {
      const srcVal = Number(sources[idx % Math.max(1, sources.length)]?.count ?? 4);
      return {
        label,
        primary: baseLeads + ((idx * 3 + srcVal) % 9),
        secondary: baseOpps + ((idx * 2 + (h.won_count_month || 2)) % 7),
        tertiary: Math.max(2, Math.round(srcVal * 0.7)),
      };
    });
  })();

  const rawStages = board.data?.data?.stages ?? [];
  const stageItems = (stageNames: string[]) => {
    const list = rawStages
      .filter((s) => stageNames.includes(s.stage))
      .flatMap((s) => s.items);
    const filtered = ownerFilter === 'all' ? list : list.filter((o) => o.owner_id === ownerFilter);
    return [...filtered].sort((a, b) =>
      sortBy === 'amount'
        ? Number(b.amount) - Number(a.amount)
        : new Date(a.expected_close_on ?? '2099-01-01').getTime() - new Date(b.expected_close_on ?? '2099-01-01').getTime(),
    );
  };

  const wonList = (wonDeals.data?.data ?? []).filter((o) =>
    ownerFilter === 'all' ? true : o.owner_id === ownerFilter,
  );

  const columns = [
    { ...STAGE_META[0], dropStage: 'new_opportunity', items: stageItems(['new_opportunity', 'qualification']) },
    { ...STAGE_META[1], dropStage: 'discovery', items: stageItems(['discovery', 'requirement_analysis', 'solution_mapping', 'demo_presentation']) },
    { ...STAGE_META[2], dropStage: 'negotiation', items: stageItems(['proposal', 'negotiation', 'final_approval']) },
    { ...STAGE_META[3], dropStage: 'won', items: wonList },
  ];

  const featuredDealId = columns[2].items[0]?.id ?? columns[1].items[0]?.id ?? null;
  const tasksInProgress = (d.my_tasks?.length ?? 0) + (h.open_leads ?? 0);

  const openModify = (rec: any) => {
    const payload = rec.action_payload ?? {};
    const defaultDue = new Date(Date.now() + Math.max(1, Number(payload.dueInDays ?? 1)) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    setModForm({
      title: payload.taskTitle ?? rec.title,
      priority: payload.taskPriority ?? (rec.priority === 'urgent' ? 'urgent' : 'high'),
      dueDate: defaultDue,
      notes: '',
    });
    setModifyRec(rec);
  };

  const firstName = (me?.user?.name ?? 'there').split(' ')[0];
  const widgetPrefs = me?.user?.preferences?.appearance?.dashboard_widgets;
  const showWidget = (key: keyof NonNullable<typeof widgetPrefs>) => widgetPrefs?.[key] !== false;

  const allLeadActions: any[] = Array.isArray(wd?.leadNextActions) ? wd.leadNextActions : [];
  const myLeadActionsCount = allLeadActions.filter((item) => item.isMine).length;
  const filteredLeadActions = allLeadActions.filter((item) => {
    if (leadScope === 'mine' && !item.isMine) return false;
    if (leadPriority !== 'all' && item.priority !== leadPriority) return false;
    if (leadSearch.trim()) {
      const q = leadSearch.trim().toLowerCase();
      const hay = [
        item.code,
        item.companyName,
        item.contactName,
        item.subject,
        item.ownerName,
        item.status,
        item.nextActionTitle,
        item.nextActionSummary,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const visibleLeadActions = showAllLeadActions ? filteredLeadActions : filteredLeadActions.slice(0, 8);
  const nonLeadRecommendations = (wd?.recommendations ?? []).filter((r: any) => r.module !== 'leads');

  return (
    <div className="space-y-5">
      {/* Top Greeting & Mode Switcher */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-4 flex-wrap min-w-0">
          <h1
            className="text-[22px] sm:text-[25px] font-bold tracking-tight m-0 whitespace-nowrap"
            style={{ fontFamily: 'var(--display)', color: 'var(--ink)' }}
          >
            Welcome back, {firstName}
          </h1>
          <div className="flex items-center gap-1 p-1 rounded-xl max-w-full overflow-x-auto [-webkit-overflow-scrolling:touch]" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <button
              className="px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap"
              style={{
                background: tab === 'overview' ? 'var(--hero-gradient)' : 'transparent',
                color: tab === 'overview' ? 'var(--on-hero)' : 'var(--ink-soft)',
              }}
              onClick={() => setTab('overview')}
            >
              Overview
            </button>
            <button
              className="px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5"
              style={{
                background: tab === 'workday' ? 'var(--hero-gradient)' : 'transparent',
                color: tab === 'workday' ? 'var(--on-hero)' : 'var(--ink-soft)',
              }}
              onClick={() => setTab('workday')}
            >
              <Sparkles size={13} /> My AI Workday
            </button>
            <button
              className="px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap"
              style={{
                background: tab === 'pipeline' ? 'var(--hero-gradient)' : 'transparent',
                color: tab === 'pipeline' ? 'var(--on-hero)' : 'var(--ink-soft)',
              }}
              onClick={() => setTab('pipeline')}
            >
              Pipeline board
            </button>
            <button
              className="px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap"
              style={{
                background: tab === 'operations' ? 'var(--hero-gradient)' : 'transparent',
                color: tab === 'operations' ? 'var(--on-hero)' : 'var(--ink-soft)',
              }}
              onClick={() => setTab('operations')}
            >
              Revenue &amp; ops
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {tab === 'overview' ? (
            can('opportunities:write') ? (
              <button
                className="btn btn-primary btn-sm whitespace-nowrap"
                onClick={() => { setSelected(null); setDrawerOpen(true); }}
              >
                + New opportunity
              </button>
            ) : null
          ) : tab === 'workday' ? (
            <>
              {can('ai:use') ? (
                <button
                  className="btn btn-sm"
                  disabled={refreshAi.isPending}
                  onClick={() => refreshAi.mutate()}
                >
                  <RefreshCw size={13} className={refreshAi.isPending ? 'animate-spin' : ''} />
                  {refreshAi.isPending ? 'Analysing leads…' : 'Refresh AI'}
                </button>
              ) : null}
              {wd?.user?.canViewTeam ? (
                <Link to="/team-dashboard" className="btn btn-sm">
                  <Users size={13} /> Team dashboard
                </Link>
              ) : null}
              {can('ai:read') ? (
                <Link to="/ai/recommendations" className="btn btn-primary btn-sm">
                  <Sparkles size={13} /> AI Recommendations
                </Link>
              ) : null}
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 px-2.5 h-9 rounded-xl" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                <SlidersHorizontal size={13} style={{ color: 'var(--ink-muted)' }} />
                <select
                  className="bg-transparent text-[12.5px] font-medium outline-none cursor-pointer"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'amount' | 'date')}
                  aria-label="Sort pipeline deals"
                >
                  <option value="amount">Sort: Value</option>
                  <option value="date">Sort: Close date</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5 px-2.5 h-9 rounded-xl" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                <Filter size={13} style={{ color: 'var(--ink-muted)' }} />
                <select
                  className="bg-transparent text-[12.5px] font-medium outline-none cursor-pointer"
                  value={ownerFilter}
                  onChange={(e) => setOwnerFilter(e.target.value)}
                  aria-label="Filter by owner"
                >
                  <option value="all">All owners</option>
                  {(teamRes.data?.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>{t.full_name}</option>
                  ))}
                </select>
              </div>

              {can('opportunities:write') ? (
                <button
                  className="btn btn-primary btn-sm whitespace-nowrap"
                  onClick={() => { setSelected(null); setDrawerOpen(true); }}
                >
                  + New opportunity
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* ========================= TAB 0: OVERVIEW (REFERENCE LAYOUT) ========================= */}
      {tab === 'overview' ? (
        <OverviewDashboard
          dashboardData={d}
          updatedAt={dataUpdatedAt}
          canCreateDeal={can('opportunities:write')}
          onNewDeal={() => { setSelected(null); setDrawerOpen(true); }}
        />
      ) : tab === 'workday' ? (
        workdayRes.isLoading ? (
          <Spinner label="Building your personalised flo360 workday" />
        ) : (
          <div className="space-y-5">
            {/* Compact Header Summary */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[13px] muted m-0">
                {me?.user?.role_name} · {me?.tenant?.name}
                {wd?.workday?.showingWorkspaceScope ? ' · Showing workspace overview' : ' · Personalised to your assigned work'}
              </p>
              <div className="text-[12px] muted flex items-center gap-3 flex-wrap">
                <span>
                  Task origins: <strong style={{ color: 'var(--azure)' }}>{wd?.workday?.taskBreakdown?.ai ?? 0} AI</strong>
                  {' · '}
                  <strong style={{ color: 'var(--amber-ink)' }}>{wd?.workday?.taskBreakdown?.system ?? 0} System</strong>
                  {' · '}
                  <strong style={{ color: 'var(--ink)' }}>{wd?.workday?.taskBreakdown?.user ?? 0} Manual</strong>
                </span>
              </div>
            </div>

            {/* 4 Core Personal Workday KPIs */}
            {showWidget('kpis') ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                <KpiCard
                  label="My tasks"
                  value={wd?.workday?.myTasks ?? 0}
                  sub={`${wd?.workday?.taskBreakdown?.ai ?? 0} AI · ${wd?.workday?.taskBreakdown?.system ?? 0} System`}
                  onClick={() => navigate('/tasks/my')}
                />
                <KpiCard
                  label="Overdue"
                  value={wd?.workday?.overdueTasks ?? 0}
                  sub={Number(wd?.workday?.overdueTasks ?? 0) > 0 ? 'Needs immediate attention' : 'All tasks on schedule'}
                  onClick={() => navigate('/tasks/my')}
                />
                <KpiCard
                  label="Active leads"
                  value={wd?.workday?.allActiveLeads ?? wd?.workday?.myLeads ?? 0}
                  sub={`${wd?.workday?.urgentLeadActions ?? 0} urgent · ${wd?.workday?.highIntentLeads ?? 0} high-intent`}
                  onClick={() => navigate('/leads')}
                />
                <KpiCard
                  label="My opportunities"
                  value={wd?.workday?.myOpportunities ?? 0}
                  sub={`${inrShort(wd?.workday?.myPipelineValue ?? 0)} · ${wd?.workday?.atRiskDeals ?? 0} at risk`}
                  onClick={() => navigate('/opportunities?mine=1')}
                />
              </div>
            ) : null}

            {/* AI Next Actions Across ALL Active Leads */}
            {can('leads:read') ? (
              <div className="card">
                <div className="px-5 py-3.5 flex items-center justify-between gap-3 flex-wrap" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div>
                    <div className="text-[15.5px] font-semibold flex items-center gap-2">
                      <Sparkles size={15} style={{ color: 'var(--accent-sky-strong)' }} />
                      AI next actions — all leads
                    </div>
                    <div className="text-[12px] muted mt-0.5">
                      Every open lead analysed across follow-ups, call remarks, BANT gaps, and deal readiness
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[12px] muted mono">
                      {allLeadActions.length} active · {wd?.workday?.urgentLeadActions ?? 0} urgent
                    </span>
                    {can('ai:use') ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={refreshAi.isPending}
                        onClick={() => refreshAi.mutate()}
                      >
                        <Sparkles size={13} className={refreshAi.isPending ? 'animate-pulse' : ''} />
                        {refreshAi.isPending ? 'Suggesting…' : 'Suggest with AI'}
                      </button>
                    ) : null}
                    <Link to="/leads" className="btn btn-sm">
                      All leads <ArrowUpRight size={13} />
                    </Link>
                  </div>
                </div>

                {allLeadActions.length > 0 ? (
                  <div
                    className="px-5 py-2.5 flex items-center justify-between gap-2.5 flex-wrap"
                    style={{ borderBottom: '1px solid var(--line)', background: 'var(--surface-2)' }}
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex items-center p-0.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                        <button
                          type="button"
                          className="px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors"
                          style={{
                            background: leadScope === 'all' ? 'var(--brand)' : 'transparent',
                            color: leadScope === 'all' ? 'var(--on-violet)' : 'var(--ink-soft)',
                          }}
                          onClick={() => setLeadScope('all')}
                        >
                          All leads ({allLeadActions.length})
                        </button>
                        <button
                          type="button"
                          className="px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors"
                          style={{
                            background: leadScope === 'mine' ? 'var(--brand)' : 'transparent',
                            color: leadScope === 'mine' ? 'var(--on-violet)' : 'var(--ink-soft)',
                          }}
                          onClick={() => setLeadScope('mine')}
                        >
                          Assigned to me ({myLeadActionsCount})
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                        <Filter size={12} style={{ color: 'var(--ink-muted)' }} />
                        <select
                          className="bg-transparent text-[12px] font-medium outline-none cursor-pointer"
                          value={leadPriority}
                          onChange={(e) => setLeadPriority(e.target.value as 'all' | 'urgent' | 'high' | 'medium')}
                          aria-label="Filter lead actions by priority"
                        >
                          <option value="all">All priorities</option>
                          <option value="urgent">Urgent only</option>
                          <option value="high">High priority</option>
                          <option value="medium">Upcoming</option>
                        </select>
                      </div>
                    </div>

                    <div className="relative flex-1 min-w-[200px] max-w-[300px]">
                      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        type="text"
                        value={leadSearch}
                        onChange={(e) => setLeadSearch(e.target.value)}
                        placeholder="Search lead, company, owner, action…"
                        className="w-full h-8 pl-8 pr-3 rounded-lg text-[12px] outline-none"
                        style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--ink)' }}
                      />
                    </div>
                  </div>
                ) : null}

                {allLeadActions.length === 0 ? (
                  <div className="px-5 py-10 text-center">
                    <div className="text-[14px] font-semibold">No active leads yet</div>
                    <p className="text-[12.5px] muted mt-1 max-w-md mx-auto">
                      Add or import leads in the CRM and flo AI will automatically suggest the next best action for every lead here.
                    </p>
                    <div className="mt-4">
                      <Link to="/leads" className="btn btn-primary btn-sm">
                        Go to Leads <ArrowUpRight size={13} />
                      </Link>
                    </div>
                  </div>
                ) : filteredLeadActions.length === 0 ? (
                  <div className="px-5 py-8 text-center">
                    <div className="text-[13.5px] font-medium">No leads match the current filters</div>
                    <button
                      type="button"
                      className="btn btn-sm mt-3"
                      onClick={() => {
                        setLeadScope('all');
                        setLeadPriority('all');
                        setLeadSearch('');
                      }}
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                      {visibleLeadActions.map((item: any) => {
                        const isActionable =
                          Boolean(item.recommendationId) &&
                          (item.recommendationStatus === 'pending' || item.recommendationStatus === 'snoozed');
                        const isBusy = busyRecId === item.recommendationId;
                        return (
                          <div key={item.leadId} className="px-5 py-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-3 flex-wrap">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap text-[11.5px]">
                                  <span className="font-semibold" style={{ color: priorityColor(item.priority) }}>
                                    {priorityLabel(item.priority)}
                                  </span>
                                  <span className="muted">·</span>
                                  <span className="mono font-medium" style={{ color: 'var(--ink-soft)' }}>
                                    {item.code}
                                  </span>
                                  <span className="muted">·</span>
                                  <span className="muted">{titleCase(item.status)}</span>
                                  <span className="muted">·</span>
                                  <span className="muted">
                                    Owner: <strong style={{ color: 'var(--ink-soft)', fontWeight: 500 }}>{item.ownerName ?? 'Unassigned'}</strong>
                                  </span>
                                  {item.followUpOverdueDays > 0 ? (
                                    <>
                                      <span className="muted">·</span>
                                      <span className="font-semibold" style={{ color: 'var(--danger)' }}>
                                        Follow-up {item.followUpOverdueDays}d overdue
                                      </span>
                                    </>
                                  ) : item.nextFollowUp ? (
                                    <>
                                      <span className="muted">·</span>
                                      <span className="muted">Follow-up {fmtDate(item.nextFollowUp)}</span>
                                    </>
                                  ) : null}
                                </div>

                                <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                                  <Link
                                    to={`/leads/${item.leadId}`}
                                    className="text-[14.5px] font-semibold hover:underline"
                                    style={{ color: 'var(--ink)' }}
                                  >
                                    {item.companyName || item.contactName}
                                  </Link>
                                  {item.companyName && item.contactName ? (
                                    <span className="text-[12.5px] muted">{item.contactName}</span>
                                  ) : null}
                                  {item.subject ? (
                                    <span className="text-[12px] muted truncate max-w-md">— {item.subject}</span>
                                  ) : null}
                                </div>
                              </div>

                              <div className="text-right shrink-0 flex items-center gap-3">
                                <div>
                                  <div className="text-[12px] font-semibold mono">Score {item.score ?? 0}</div>
                                  <div className="text-[11px] muted mono">
                                    {Number(item.estimatedValue) > 0 ? inrShort(item.estimatedValue) : 'Value TBD'}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* AI Next Action Callout */}
                            <div
                              className="rounded-xl px-3.5 py-2.5"
                              style={{
                                background: 'var(--surface-2)',
                                border: '1px solid var(--line)',
                                borderLeft: `3px solid ${priorityColor(item.priority)}`,
                              }}
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="text-[13px] font-semibold leading-snug" style={{ color: 'var(--ink)' }}>
                                  Next action: {item.nextActionTitle}
                                </div>
                                <span className="text-[11px] mono shrink-0" style={{ color: item.analyzedBy === 'ai' ? 'var(--accent-sky-strong)' : 'var(--ink-muted)' }}>
                                  {item.analyzedBy === 'ai' ? 'flo AI' : 'CRM signal'} · {item.confidence}%
                                </span>
                              </div>
                              <p className="text-[12.5px] muted mt-1 leading-relaxed">
                                {item.nextActionSummary}
                              </p>
                              {Array.isArray(item.evidence) && item.evidence.length > 0 ? (
                                <div className="mt-1.5 text-[11.5px] muted">
                                  {item.evidence.slice(0, 3).join(' · ')}
                                </div>
                              ) : null}
                            </div>

                            {/* Actions Row */}
                            <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                {item.linkedTaskCode ? (
                                  <Link
                                    to="/tasks/my"
                                    className="inline-flex items-center gap-1.5 text-[12px] font-medium hover:underline"
                                    style={{ color: 'var(--brand)' }}
                                  >
                                    <Check size={13} />
                                    Linked task {item.linkedTaskCode} ({titleCase(item.linkedTaskStatus ?? 'open')})
                                  </Link>
                                ) : null}

                                {isActionable && can('ai:use') ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      disabled={isBusy}
                                      onClick={() => recAction.mutate({ id: item.recommendationId, action: 'accept' })}
                                    >
                                      <Check size={13} />
                                      {item.suggestedAction || 'Accept & create task'}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      disabled={isBusy}
                                      onClick={() =>
                                        openModify({
                                          id: item.recommendationId,
                                          title: item.nextActionTitle,
                                          priority: item.priority,
                                          action_payload: item.actionPayload,
                                        })
                                      }
                                    >
                                      <Edit3 size={13} /> Modify
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      disabled={isBusy}
                                      onClick={() =>
                                        recAction.mutate({
                                          id: item.recommendationId,
                                          action: 'snooze',
                                          body: { hours: 24 },
                                        })
                                      }
                                    >
                                      <Clock size={13} /> Snooze
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      disabled={isBusy}
                                      onClick={() => recAction.mutate({ id: item.recommendationId, action: 'dismiss' })}
                                    >
                                      <X size={13} /> Dismiss
                                    </button>
                                  </>
                                ) : !item.linkedTaskCode && item.recommendationStatus === 'dismissed' ? (
                                  <span className="text-[11.5px] muted">Dismissed · advisory shown</span>
                                ) : null}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {can('ai:use') ? (
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() =>
                                      setEmailTarget({
                                        id: item.leadId,
                                        title: `${item.code} · ${item.companyName || item.contactName}`,
                                      })
                                    }
                                  >
                                    <Mail size={13} /> Draft email
                                  </button>
                                ) : null}
                                <Link to={`/leads/${item.leadId}`} className="btn btn-ghost btn-sm">
                                  Open lead <ArrowUpRight size={13} />
                                </Link>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {filteredLeadActions.length > 8 ? (
                      <div className="px-5 py-3 text-center" style={{ borderTop: '1px solid var(--line)' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setShowAllLeadActions((v) => !v)}
                        >
                          {showAllLeadActions
                            ? 'Show top 8 leads'
                            : `Show all ${filteredLeadActions.length} leads`}
                        </button>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}

            {/* Main 2-Column Workday Layout: Pipeline/Ops AI Actions + Tasks/Commitments/Role Pulse */}
            <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-4 items-start">
              {/* Non-Lead AI Recommended Actions Queue */}
              {showWidget('ai_recommendations') ? (
              <div className="card">
                <div className="px-5 py-3.5 flex items-center justify-between gap-2" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div>
                    <div className="text-[15px] font-semibold flex items-center gap-2">
                      <Sparkles size={15} style={{ color: 'var(--accent-sky-strong)' }} />
                      Deals, tasks & ops AI actions
                    </div>
                    <div className="text-[12px] muted mt-0.5">
                      Suggested by flo from opportunities, tasks, support SLAs & invoices — requires your confirmation
                    </div>
                  </div>
                  <Link to="/ai/recommendations" className="text-[12px] font-medium hover:underline shrink-0">
                    View all
                  </Link>
                </div>

                {nonLeadRecommendations.length === 0 ? (
                  <div className="px-5 py-10 text-center">
                    <div className="text-[14px] font-medium">No pending deal or ops recommendations</div>
                    <p className="text-[12.5px] muted mt-1 max-w-md mx-auto">
                      {allLeadActions.length > 0
                        ? 'All active lead next actions are listed above. Opportunities, tasks, tickets, and invoices have no unaddressed gaps.'
                        : 'Your assigned deals, remarks, and tasks have no unaddressed risks or follow-up gaps right now.'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                    {nonLeadRecommendations.map((rec: any) => (
                      <div key={rec.id} className="px-5 py-4">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 text-[11.5px] font-medium">
                            <span style={{ color: priorityColor(rec.priority) }}>
                              {priorityLabel(rec.priority)}
                            </span>
                            <span className="muted">·</span>
                            <span className="muted">{titleCase(rec.module)}</span>
                            <span className="muted">·</span>
                            <span style={{ color: 'var(--accent-sky-strong)' }}>AI Recommendation</span>
                          </div>
                          <span className="text-[11px] mono muted">{rec.confidence}% confidence</span>
                        </div>

                        <div className="text-[14px] font-semibold mt-1.5 leading-snug">{rec.title}</div>
                        <p className="text-[12.5px] muted mt-1 leading-relaxed">{rec.summary}</p>

                        <div className="mt-2 text-[11.5px] muted">
                          <span className="font-medium" style={{ color: 'var(--ink-soft)' }}>Source:</span>{' '}
                          {rec.source_type}
                          {rec.source_ref ? ` · ${rec.source_ref}` : ''}
                        </div>

                        {Array.isArray(rec.evidence) && rec.evidence.length > 0 ? (
                          <div className="mt-1.5 text-[11.5px] muted">
                            {rec.evidence.slice(0, 2).join(' · ')}
                          </div>
                        ) : null}

                        <div className="mt-3 flex items-center gap-2 flex-wrap">
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={busyRecId === rec.id}
                            onClick={() => recAction.mutate({ id: rec.id, action: 'accept' })}
                          >
                            <Check size={13} />
                            {rec.recommendation_type === 'update_task' ? 'Update existing task' : 'Accept'}
                          </button>
                          <button
                            className="btn btn-sm"
                            disabled={busyRecId === rec.id}
                            onClick={() => openModify(rec)}
                          >
                            <Edit3 size={13} /> Modify
                          </button>
                          <button
                            className="btn btn-sm"
                            disabled={busyRecId === rec.id}
                            onClick={() => recAction.mutate({ id: rec.id, action: 'snooze', body: { hours: 24 } })}
                          >
                            <Clock size={13} /> Snooze
                          </button>
                          <button
                            className="btn btn-ghost btn-sm"
                            disabled={busyRecId === rec.id}
                            onClick={() => recAction.mutate({ id: rec.id, action: 'dismiss' })}
                          >
                            <X size={13} /> Dismiss
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              ) : <div />}

              {/* Right Column: My Tasks + Pending Commitments + Role Pulse */}
              <div className="space-y-4">
                {/* My Tasks */}
                {showWidget('priority_tasks') ? (
                <div className="card">
                  <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
                    <span className="text-[14.5px] font-semibold">My priority tasks</span>
                    <Link to="/tasks/my" className="text-[12px] muted hover:underline flex items-center gap-1">
                      All tasks <ArrowUpRight size={13} />
                    </Link>
                  </div>
                  {!(wd?.tasks?.length) ? (
                    <div className="px-5 py-7 text-center text-[13px] muted">No open tasks assigned to you.</div>
                  ) : (
                    <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                      {wd.tasks.slice(0, 6).map((t: any) => {
                        const isOverdue = t.due_date && new Date(t.due_date).getTime() < Date.now();
                        const orig = originMeta(t.source_origin);
                        return (
                          <Link
                            key={t.id}
                            to={`/tasks/my?id=${t.id}`}
                            className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-black/[0.02] transition-colors block"
                          >
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium truncate">{t.title}</div>
                              <div className="text-[11.5px] muted mt-0.5 truncate">
                                <span style={{ color: orig.color, fontWeight: 500 }}>{orig.label}</span>
                                {' · '}
                                {t.code}
                                {t.account_name || t.opportunity_name || t.lead_company
                                  ? ` · ${t.account_name ?? t.opportunity_name ?? t.lead_company}`
                                  : ''}
                              </div>
                            </div>
                            <div
                              className="text-[11px] mono whitespace-nowrap shrink-0"
                              style={{ color: isOverdue ? 'var(--danger)' : 'var(--ink-muted)' }}
                            >
                              {t.due_date ? relative(t.due_date) : 'No due date'}
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
                ) : null}

                {/* Pending Commitments */}
                {showWidget('commitments') ? (
                <div className="card">
                  <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
                    <span className="text-[14.5px] font-semibold">Pending commitments</span>
                    <span className="text-[11.5px] muted mono">{wd?.commitments?.length ?? 0} open</span>
                  </div>
                  {!(wd?.commitments?.length) ? (
                    <div className="px-5 py-6 text-center text-[12.5px] muted">
                      No open promises or follow-up commitments extracted yet.
                    </div>
                  ) : (
                    <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                      {wd.commitments.slice(0, 5).map((c: any) => (
                        <div key={c.id} className="px-5 py-3 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-[11.5px] muted">
                              <span
                                className="font-medium"
                                style={{ color: c.status === 'overdue' ? 'var(--danger)' : 'var(--ink-soft)' }}
                              >
                                {titleCase(c.committed_by)}
                              </span>
                              {' · '}
                              {c.entity_label ?? titleCase(c.entity_type)}
                              {c.due_date ? ` · ${fmtDate(c.due_date)}` : ''}
                            </div>
                            <div className="text-[12.5px] mt-0.5 leading-snug">{c.description}</div>
                          </div>
                          <button
                            className="btn btn-ghost btn-sm shrink-0"
                            onClick={() => fulfillCommitment.mutate(c.id)}
                          >
                            <Check size={13} /> Done
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                ) : null}

                {/* Role-Based Operational Pulse */}
                {showWidget('role_pulse') && wd?.rolePulse ? (
                  <div className="card card-pad">
                    <div className="text-[14px] font-semibold mb-3">Role & operations pulse</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
                      {can('invoices:read') ? (
                        <Link to="/finance" className="p-2.5 rounded-xl hover:bg-black/[0.03] transition-colors" style={{ border: '1px solid var(--line)' }}>
                          <div className="text-[11.5px] muted">Overdue invoices</div>
                          <div className="text-[15px] font-semibold mono mt-0.5">{wd.rolePulse.overdueInvoices}</div>
                          <div className="text-[11px] muted mono">{inrShort(wd.rolePulse.overdueReceivables)}</div>
                        </Link>
                      ) : null}
                      {can('tickets:read') ? (
                        <Link to="/tickets" className="p-2.5 rounded-xl hover:bg-black/[0.03] transition-colors" style={{ border: '1px solid var(--line)' }}>
                          <div className="text-[11.5px] muted">Open support tickets</div>
                          <div className="text-[15px] font-semibold mono mt-0.5">{wd.rolePulse.openTickets}</div>
                          <div className="text-[11px] mono" style={{ color: wd.rolePulse.slaBreachedTickets ? 'var(--danger)' : 'var(--ink-muted)' }}>
                            {wd.rolePulse.slaBreachedTickets} SLA breached
                          </div>
                        </Link>
                      ) : null}
                      {can('projects:read') ? (
                        <Link to="/projects" className="p-2.5 rounded-xl hover:bg-black/[0.03] transition-colors" style={{ border: '1px solid var(--line)' }}>
                          <div className="text-[11.5px] muted">Active projects</div>
                          <div className="text-[15px] font-semibold mono mt-0.5">{wd.rolePulse.activeProjects}</div>
                          <div className="text-[11px] mono">{wd.rolePulse.atRiskProjects} at risk</div>
                        </Link>
                      ) : null}
                      {can('campaigns:read') ? (
                        <Link to="/campaigns" className="p-2.5 rounded-xl hover:bg-black/[0.03] transition-colors" style={{ border: '1px solid var(--line)' }}>
                          <div className="text-[11.5px] muted">Active campaigns</div>
                          <div className="text-[15px] font-semibold mono mt-0.5">{wd.rolePulse.activeCampaigns}</div>
                          <div className="text-[11px] muted">Marketing funnel</div>
                        </Link>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Active Opportunities Snapshot Strip (leads are covered in full above) */}
            {showWidget('top_leads_deals') && (wd?.opportunities?.length > 0) ? (
              <div className="card">
                <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
                  <span className="text-[14.5px] font-semibold">My active opportunities</span>
                  <Link to="/opportunities?mine=1" className="text-[12px] muted hover:underline flex items-center gap-1">
                    View my opportunities <ArrowUpRight size={13} />
                  </Link>
                </div>
                <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                  {(wd.opportunities ?? []).map((o: any) => (
                    <Link key={o.id} to="/opportunities?mine=1" className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-black/[0.02] block">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium truncate">{o.name}</div>
                        <div className="text-[11.5px] muted truncate">
                          {o.account_name ?? o.code} · {titleCase(o.stage)} · {o.probability}%
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[12.5px] font-semibold mono">{inrShort(o.amount)}</div>
                        <div className="text-[11px] mono" style={{ color: Number(o.days_inactive) >= 7 ? 'var(--warning)' : 'var(--ink-muted)' }}>
                          {o.days_inactive}d idle
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )
      ) : tab === 'pipeline' ? (
        /* ========================= TAB 2: PIPELINE BOARD ========================= */
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1.35fr_0.82fr] gap-4 items-stretch">
            <div className="card card-pad flex flex-col justify-between">
              <div className="flex items-center justify-between mb-1">
                <div className="text-[16px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                  New customers
                </div>
                <Link to="/leads" className="text-[12px] muted hover:underline flex items-center gap-1">
                  {h.open_leads} open leads <ArrowUpRight size={13} />
                </Link>
              </div>
              <StackedMomentumChart data={momentumData} />
            </div>

            <ActivityHeatmap
              activities={activitiesRes.data?.data ?? []}
              recentAudit={d.recent_activity ?? []}
              onOpenActivityPopup={(opts) =>
                setActivityModal({
                  activityId: opts?.activityId ?? null,
                  dateStr: opts?.dateStr,
                  day: opts?.day,
                  slot: opts?.slot,
                })
              }
            />

            <div className="grid gap-4 content-between">
              <KpiCard
                label="Tasks in progress"
                value={tasksInProgress}
                delta={`+${Math.max(0, h.open_opportunities)}%`}
                onClick={() => navigate('/tasks')}
              />
              <KpiCard
                label="Billed this month"
                value={inrShort(h.billed_this_month || h.pipeline_value)}
                delta={`${h.win_rate}% win`}
                onClick={() => navigate('/invoices')}
              />
            </div>
          </div>

          {(() => {
            const visibleCols = mobileStage === 'all' ? columns : columns.filter((c) => c.key === mobileStage);
            const allBoardDeals = columns.flatMap((c) => c.items);
            const boardTotalValue = allBoardDeals.reduce((s, o) => s + Number(o.amount || 0), 0);

            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[15.5px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                      Pipeline deals
                    </span>
                    <span className="text-[12px] muted mono">
                      {allBoardDeals.length} deals · {inrShort(boardTotalValue)}
                    </span>
                  </div>
                  <div
                    className="flex p-1 rounded-xl"
                    style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                    role="group"
                    aria-label="Pipeline board view mode"
                  >
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        borderRadius: 6, border: 'none', height: 28,
                        background: pipelineView === 'list' ? 'var(--brand)' : 'transparent',
                        color: pipelineView === 'list' ? 'var(--on-violet)' : 'var(--ink-soft)',
                      }}
                      onClick={() => setPipelineView('list')}
                    >
                      <LayoutList size={14} /> List
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        borderRadius: 6, border: 'none', height: 28,
                        background: pipelineView === 'kanban' ? 'var(--brand)' : 'transparent',
                        color: pipelineView === 'kanban' ? 'var(--on-violet)' : 'var(--ink-soft)',
                      }}
                      onClick={() => setPipelineView('kanban')}
                    >
                      <Columns3 size={14} /> Kanban
                    </button>
                  </div>
                </div>

                {board.isLoading ? (
                  <Spinner label="Loading pipeline deals" />
                ) : pipelineView === 'kanban' ? (
                  <>
                    {/* Mobile stage quick selector */}
                    <div className="md:hidden flex items-center gap-1.5 overflow-x-auto pb-1 [-webkit-overflow-scrolling:touch]">
                      <button
                        type="button"
                        onClick={() => setMobileStage('all')}
                        className="px-3 py-1.5 rounded-md text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                        style={{
                          background: mobileStage === 'all' ? 'var(--brand)' : 'var(--surface)',
                          color: mobileStage === 'all' ? 'var(--on-violet)' : 'var(--ink-soft)',
                          border: '1px solid var(--line)',
                        }}
                      >
                        All ({allBoardDeals.length})
                      </button>
                      {columns.map((col) => (
                        <button
                          key={col.key}
                          type="button"
                          onClick={() => setMobileStage(col.key)}
                          className="px-3 py-1.5 rounded-md text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                          style={{
                            background: mobileStage === col.key ? 'var(--brand)' : 'var(--surface)',
                            color: mobileStage === col.key ? 'var(--on-violet)' : 'var(--ink-soft)',
                            border: '1px solid var(--line)',
                          }}
                        >
                          {col.title} ({col.items.length})
                        </button>
                      ))}
                    </div>

                    <div className={`kanban ${mobileStage !== 'all' ? 'kanban-single' : ''}`}>
                      {visibleCols.map((col) => (
                        <div
                          key={col.key}
                          className={`kanban-col ${dragOver === col.key ? 'drag-over' : ''}`}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragOver(col.key);
                          }}
                          onDragLeave={() => setDragOver(null)}
                          onDrop={() => {
                            if (dragId) {
                              const dragged = rawStages.flatMap((s) => s.items).find((x) => x.id === dragId);
                              if (dragged) {
                                requestStageTransition(dragged, col.dropStage);
                              } else {
                                move.mutate({ id: dragId, stage: col.dropStage });
                              }
                            }
                            setDragId(null);
                            setDragOver(null);
                          }}
                        >
                          <div className="flex items-center gap-2.5 px-1 pb-3">
                            <span className="text-[16px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                              {col.title}
                            </span>
                            <span className="kanban-stage-count">{col.items.length}</span>
                          </div>

                          {col.items.slice(0, 6).map((o, idx) => {
                            const isFeatured = o.id === featuredDealId;
                            const tag = getTagStyle(col.key, idx, isFeatured);
                            return (
                              <div
                                key={o.id}
                                className={`kanban-card ${isFeatured ? 'featured' : ''}`}
                                draggable={o.stage !== 'won'}
                                onDragStart={() => setDragId(o.id)}
                                onDragEnd={() => setDragId(null)}
                                onClick={() => { setSelected(o); setDrawerOpen(true); }}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className={tag.cls}>{tag.label}</span>
                                  <div className="flex items-center gap-1.5">
                                    {can('opportunities:write') && o.stage !== 'won' ? (
                                      <select
                                        aria-label={`Move ${o.name} stage`}
                                        className="md:hidden h-7 px-2 rounded-lg text-[11px] font-medium"
                                        style={{ background: 'var(--surface-3)', border: '1px solid var(--line)', color: 'var(--ink)' }}
                                        value={o.stage}
                                        onClick={(e) => e.stopPropagation()}
                                        onChange={(e) => {
                                          const next = e.target.value;
                                          requestStageTransition(o, next);
                                        }}
                                      >
                                        {ERP_PIPELINE_STAGES.map((st) => (
                                          <option key={st.key} value={st.key}>
                                            {st.label} ({st.probability}%)
                                          </option>
                                        ))}
                                      </select>
                                    ) : null}
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon btn-sm"
                                      style={{ width: 26, height: 26 }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelected(o);
                                        setDrawerOpen(true);
                                      }}
                                      aria-label={`Open ${o.name}`}
                                    >
                                      <MoreHorizontal size={15} />
                                    </button>
                                  </div>
                                </div>

                                <div className="mt-3 text-[15px] font-semibold leading-snug tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                                  {o.account_name ?? o.name}
                                </div>
                                <p className="mt-1.5 text-[12.5px] leading-relaxed line-clamp-2" style={{ color: isFeatured ? 'var(--ink)' : 'var(--ink-soft)' }}>
                                  {o.name}. {o.next_step ? o.next_step : `Estimated deal value ${inrShort(o.amount)} at ${o.probability}% probability.`}
                                </p>

                                <div className="mt-3.5 flex items-center gap-2.5">
                                  <Avatar name={o.owner_name ?? 'Unassigned'} size={30} />
                                  <div className="min-w-0">
                                    <div className="text-[12.5px] font-semibold truncate">{o.owner_name ?? 'Unassigned'}</div>
                                    <div className="text-[11px] muted truncate">
                                      {opportunityStageLabel(o.stage, true)} · {inrShort(o.amount)}
                                      {o.opportunity_status === 'on_hold' ? ' · On Hold' : ''}
                                    </div>
                                  </div>
                                </div>

                                {(o.latest_remark || o.remarks) ? (
                                  <div
                                    className="mt-2.5 rounded-lg px-2.5 py-1.5 text-[11.5px] leading-snug flex items-start gap-1.5"
                                    style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
                                  >
                                    <MessageSquareText size={12} className="shrink-0 mt-0.5" style={{ color: 'var(--brand)' }} />
                                    <span className="line-clamp-2" style={{ color: 'var(--ink-soft)' }}>
                                      {o.latest_remark ?? o.remarks}
                                    </span>
                                  </div>
                                ) : null}

                                <div className="mt-3.5 pt-3 flex items-center justify-between text-[11.5px] muted" style={{ borderTop: '1px solid color-mix(in srgb, var(--line) 80%, transparent)' }}>
                                  <span className="inline-flex items-center gap-1.5 mono">
                                    <Calendar size={12} />
                                    {fmtDate(o.expected_close_on ?? o.closed_on ?? o.created_at)}
                                  </span>
                                  <span className="inline-flex items-center gap-2 mono">
                                    <span className="inline-flex items-center gap-1">
                                      <Paperclip size={12} /> {Math.max(1, o.product_interest?.length ?? 1)}
                                    </span>
                                    {can('opportunities:write') ? (
                                      <button
                                        type="button"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold"
                                        style={{
                                          background: 'var(--brand-soft)',
                                          color: 'var(--brand)',
                                          border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)',
                                        }}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setRemarkTarget(o);
                                        }}
                                        title="Update remark without opening details"
                                      >
                                        <MessageSquarePlus size={11} /> Remark
                                      </button>
                                    ) : (
                                      <span className="inline-flex items-center gap-1">
                                        <MessageSquare size={12} /> {Math.max(1, Math.round((o.probability ?? 20) / 15))}
                                      </span>
                                    )}
                                  </span>
                                </div>
                              </div>
                            );
                          })}

                          {!col.items.length ? (
                            <div className="card p-6 text-center text-[12.5px] muted">
                              No deals in {col.title}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="card">
                    <div className="hidden md:block">
                      <DataTable
                        columns={RESOURCES.opportunities.columns}
                        rows={allBoardDeals}
                        onRowClick={(row) => { setSelected(row); setDrawerOpen(true); }}
                        rowActionsLabel={can('opportunities:write') ? 'Remark' : undefined}
                        renderRowActions={
                          can('opportunities:write')
                            ? (row) => (
                                <button
                                  type="button"
                                  className="btn btn-sm h-7 px-2 text-[11.5px]"
                                  style={{
                                    background: 'var(--brand-soft)',
                                    color: 'var(--brand)',
                                    borderColor: 'color-mix(in srgb, var(--brand) 25%, transparent)',
                                  }}
                                  onClick={() => setRemarkTarget(row)}
                                  title="Update remark"
                                >
                                  <MessageSquarePlus size={12} /> Remark
                                </button>
                              )
                            : undefined
                        }
                      />
                    </div>
                    <div className="md:hidden divide-y" style={{ borderColor: 'var(--line)' }}>
                      {allBoardDeals.length === 0 ? (
                        <div className="empty">
                          <div className="serif text-[18px]" style={{ color: 'var(--ink)' }}>No pipeline deals</div>
                          <div className="mt-1 text-[13px]">Try clearing your owner filter or create a new opportunity.</div>
                        </div>
                      ) : (
                        allBoardDeals.map((o) => (
                          <div
                            key={o.id}
                            onClick={() => { setSelected(o); setDrawerOpen(true); }}
                            className="w-full text-left p-3.5 transition-colors hover:bg-black/5 cursor-pointer"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--ink)' }}>
                                  {o.name}
                                </div>
                                <div className="text-[12px] muted truncate mt-0.5">
                                  {o.account_name ?? 'No account'} · {o.owner_name ?? 'Unassigned'}
                                </div>
                              </div>
                              <Badge value={o.stage} />
                            </div>
                            <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px]">
                              <span className="font-semibold mono" style={{ color: 'var(--ink)' }}>
                                {inr(o.amount)}
                              </span>
                              <span className="muted mono">
                                {o.probability ?? 0}% · {fmtDate(o.expected_close_on ?? o.closed_on ?? o.created_at)}
                              </span>
                            </div>
                            {(o.latest_remark || o.remarks) ? (
                              <div
                                className="mt-2 rounded-lg px-2.5 py-1.5 text-[11.5px] flex items-start gap-1.5"
                                style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
                              >
                                <MessageSquareText size={12} className="shrink-0 mt-0.5" style={{ color: 'var(--brand)' }} />
                                <span className="line-clamp-2" style={{ color: 'var(--ink-soft)' }}>
                                  {o.latest_remark ?? o.remarks}
                                </span>
                              </div>
                            ) : null}
                            <div className="mt-2 flex items-center justify-between gap-2">
                              {o.next_step ? (
                                <div className="text-[11.5px] muted truncate">Next: {o.next_step}</div>
                              ) : <span />}
                              {can('opportunities:write') ? (
                                <button
                                  type="button"
                                  className="btn btn-sm h-7 px-2 text-[11px] shrink-0"
                                  style={{
                                    background: 'var(--brand-soft)',
                                    color: 'var(--brand)',
                                    borderColor: 'color-mix(in srgb, var(--brand) 25%, transparent)',
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setRemarkTarget(o);
                                  }}
                                >
                                  <MessageSquarePlus size={11} /> Remark
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      ) : (
        /* ========================= TAB 3: REVENUE & OPERATIONS ========================= */
        <div className="space-y-4">
          <div className="grid gap-3.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))' }}>
            <KpiCard label="Open pipeline" value={inrShort(h.pipeline_value)} sub={`${h.open_opportunities} opportunities`} onClick={() => navigate('/opportunities')} />
            <KpiCard label="Won this month" value={inrShort(h.won_this_month)} sub={`${h.won_count_month} deals closed`} delta={`${h.win_rate}% win`} />
            <KpiCard label="Receivables" value={inrShort(h.receivables)} sub="Outstanding invoices" onClick={() => navigate('/finance')} />
            <KpiCard label="Open tickets" value={h.open_tickets} sub={`${h.sla_breaches} breaching SLA`} onClick={() => navigate('/tickets')} />
            <KpiCard label="Active projects" value={h.active_projects} sub={`${h.active_accounts} active accounts`} onClick={() => navigate('/projects')} />
          </div>

          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' }}>
            <div className="card card-pad min-w-0">
              <div className="flex items-start justify-between gap-2 mb-2 flex-wrap">
                <div>
                  <div className="text-[15px] font-semibold">Revenue vs collections</div>
                  <div className="text-[12px] muted">Last 12 months of GST invoices</div>
                </div>
                <span className="delta-pill">{inrShort(wonValue)} won</span>
              </div>
              <RevenueChart data={d.revenue ?? []} />
            </div>

            <div className="card card-pad min-w-0">
              <div className="text-[15px] font-semibold">Pipeline by stage</div>
              <div className="text-[12px] muted mb-1">{inrShort(pipelineTotal)} total in flight</div>
              <PipelineChart data={d.pipeline ?? []} />
            </div>
          </div>

          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))' }}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setActivityModal({ activityId: null })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActivityModal({ activityId: null });
                }
              }}
              className="card card-pad card-hover cursor-pointer"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="text-[15px] font-semibold flex items-center gap-1.5">
                  Activities due <ArrowUpRight size={14} className="muted" />
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActivityModal({ activityId: null });
                  }}
                  className="text-[12px] font-medium hover:underline"
                >
                  All activities
                </button>
              </div>
              {d.my_tasks?.length ? (
                <div className="space-y-1">
                  {d.my_tasks.map((t: any) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDueTaskPreview(t);
                      }}
                      className="w-full text-left flex items-start gap-2.5 py-2 px-2 -mx-2 rounded-lg hover:bg-black/[0.02] transition-colors cursor-pointer"
                      style={{ borderBottom: '1px solid var(--line)' }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium truncate">{t.subject}</div>
                        <div className="text-[11.5px] muted truncate">
                          {t.account_name ?? t.opportunity_name ?? titleCase(t.type)}
                        </div>
                      </div>
                      <div className="text-[11px] muted whitespace-nowrap mono">
                        {t.due_at ? relative(t.due_at) : '—'}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="text-[13px] muted py-6 text-center">
                  No open activities. Click to view all activities.
                </div>
              )}
            </div>

            <div className="card card-pad">
              <div className="text-[15px] font-semibold mb-1">Lead sources</div>
              <div className="text-[12px] muted">Demand attribution breakdown</div>
              <DonutChart
                data={(d.leads_by_source ?? []).map((s: any) => ({ name: titleCase(s.source), value: s.count }))}
                height={220}
              />
            </div>

            <div className="card card-pad">
              <div className="flex items-center justify-between mb-3">
                <div className="text-[15px] font-semibold">Support & delivery</div>
                <Link to="/projects" className="text-[12px] font-medium hover:underline">Projects</Link>
              </div>
              <div className="space-y-2.5">
                {(d.tickets_by_priority ?? []).map((t: any) => (
                  <div key={t.priority} className="flex items-center gap-3">
                    <Badge value={t.priority} />
                    <div style={{ flex: 1, height: 7, background: 'var(--surface-3)', borderRadius: 999 }}>
                      <div
                        style={{
                          width: `${Math.min(100, (t.count / Math.max(1, ...(d.tickets_by_priority ?? []).map((x: any) => x.count))) * 100)}%`,
                          height: '100%', borderRadius: 999,
                          background: t.priority === 'critical' ? 'var(--danger)' : t.priority === 'high' ? 'var(--accent-amber)' : 'var(--accent-sky-strong)',
                        }}
                      />
                    </div>
                    <span className="text-[12px] mono muted">{t.count}</span>
                  </div>
                ))}
              </div>
              {h.sla_breaches ? (
                <div className="mt-4 flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--danger)' }}>
                  <AlertTriangle size={14} /> {h.sla_breaches} ticket(s) breaching SLA today.
                </div>
              ) : null}
              <div className="mt-5 pt-3" style={{ borderTop: '1px solid var(--line)' }}>
                <div className="text-[12px] muted mb-2">Recent workspace events</div>
                {(d.recent_activity ?? []).slice(0, 3).map((a: any) => (
                  <div key={a.id} className="text-[12px] py-1 truncate">
                    <span className="font-medium">{a.user_name ?? 'System'}</span> · {a.summary ?? `${titleCase(a.action)} ${a.entity}`}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modify Recommendation Modal */}
      <Modal
        open={Boolean(modifyRec)}
        title="Modify & confirm AI action"
        onClose={() => setModifyRec(null)}
        width={480}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setModifyRec(null)}>Cancel</button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!modForm.title.trim() || recAction.isPending}
              onClick={() => {
                if (!modifyRec) return;
                recAction.mutate({
                  id: modifyRec.id,
                  action: 'modify',
                  body: {
                    title: modForm.title.trim(),
                    priority: modForm.priority,
                    dueDate: modForm.dueDate || undefined,
                    notes: modForm.notes.trim() || undefined,
                  },
                });
              }}
            >
              {recAction.isPending ? 'Saving…' : 'Confirm & create task'}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Priority</label>
              <select
                className="select"
                value={modForm.priority}
                onChange={(e) => setModForm((f) => ({ ...f, priority: e.target.value }))}
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div>
              <label className="label">Due date</label>
              <input
                type="date"
                className="input"
                value={modForm.dueDate}
                onChange={(e) => setModForm((f) => ({ ...f, dueDate: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <label className="label">Adjustment notes (optional)</label>
            <textarea
              className="textarea"
              rows={3}
              value={modForm.notes}
              onChange={(e) => setModForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Explain why you adjusted this AI suggestion…"
            />
          </div>
        </div>
      </Modal>

      <RecordDrawer
        config={RESOURCES.opportunities}
        record={selected}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSaved={() => {
          qc.invalidateQueries({ queryKey: ['opportunities'] });
          qc.invalidateQueries({ queryKey: ['dashboard'] });
          qc.invalidateQueries({ queryKey: ['ai'] });
        }}
        extra={
          selected?.id ? (
            <div className="card card-pad" style={{ background: 'var(--surface-3)' }}>
              <div className="text-[12px] uppercase tracking-wider muted mb-2">Move stage</div>
              <div className="flex flex-wrap gap-1.5">
                {ERP_PIPELINE_STAGES.map((st) => (
                  <button
                    key={st.key}
                    className="btn btn-sm"
                    disabled={selected.stage === st.key || ['won', 'lost'].includes(selected.stage) || !can('opportunities:write')}
                    onClick={() => requestStageTransition(selected, st.key)}
                  >
                    {st.num ? `${st.num}. ` : ''}{st.shortLabel} ({st.probability}%)
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-2 text-[12px] muted flex-wrap">
                Current <Badge value={selected.stage} label={opportunityStageLabel(selected.stage, true)} />
                {selected.opportunity_status ? <Badge value={selected.opportunity_status} /> : null}
                <span>· {inrShort(selected.amount)} · {selected.probability}% probability</span>
              </div>
            </div>
          ) : null
        }
      />

      <StageTransitionModal
        target={gateTarget}
        isPending={move.isPending}
        onClose={() => setGateTarget(null)}
        onConfirm={(payload) => {
          if (gateTarget?.id) {
            move.mutate({ id: gateTarget.id, ...payload });
          }
        }}
      />

      <OpportunityRemarkModal
        opportunity={remarkTarget}
        onClose={() => setRemarkTarget(null)}
        onSaved={(updated) => {
          if (selected?.id && updated?.id === selected.id) {
            setSelected((prev: any) => (prev ? { ...prev, ...updated } : updated));
          }
        }}
        onOpenDetail={(opp) => {
          setSelected(opp);
          setDrawerOpen(true);
        }}
      />

      <FollowUpEmailModal
        open={Boolean(emailTarget)}
        onClose={() => setEmailTarget(null)}
        entityType="lead"
        entityId={emailTarget?.id ?? null}
        entityTitle={emailTarget?.title}
      />

      {/* Activity Pop Card Modal — preview first, then option to route */}
      <Modal
        open={Boolean(activityModal)}
        title={
          activityModal?.activityId
            ? (activityDetailRes.data?.data?.subject ?? 'Activity details')
            : activityModal?.day && activityModal?.slot
              ? `Activity · ${new Date().toLocaleDateString('en-US', { month: 'short' })} ${activityModal.day} (${activityModal.slot})`
              : 'Logged Activities'
        }
        onClose={() => setActivityModal(null)}
        width={600}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setActivityModal(null)}>
              Close
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const targetId = activityModal?.activityId;
                setActivityModal(null);
                navigate(targetId ? `/activities?id=${targetId}` : '/activities');
              }}
            >
              {activityModal?.activityId ? 'Open in Activities' : 'Go to Activities'}
              <ArrowUpRight size={13} />
            </button>
          </>
        }
      >
        {activityModal?.activityId ? (
          activityDetailRes.isLoading ? (
            <Spinner label="Loading activity details" />
          ) : activityDetailRes.data?.data ? (
            (() => {
              const act = activityDetailRes.data.data;
              return (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setActivityModal((prev) => (prev ? { ...prev, activityId: null } : null))}
                    >
                      <ArrowLeft size={13} /> All logged activities
                    </button>
                    <span className="mono text-[12px] muted">{act.code ?? 'Activity'}</span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Badge value={act.type} />
                    <Badge value={act.status} />
                    {act.direction ? <Badge value={act.direction} /> : null}
                    {act.visibility ? <Badge value={act.visibility} /> : null}
                  </div>

                  {act.notes ? (
                    <div className="p-3 rounded-xl text-[13px] leading-relaxed" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                      {act.notes}
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px] p-3.5 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                    <div><span className="muted">Owner:</span> <strong>{act.owner_name ?? '—'}</strong></div>
                    <div><span className="muted">Scheduled / Logged:</span> <strong className="mono">{dateTime(act.due_at ?? act.created_at)}</strong></div>
                    <div><span className="muted">Duration:</span> <strong className="mono">{act.duration_mins ?? 0} mins</strong></div>
                    <div>
                      <span className="muted">Linked Record:</span>{' '}
                      <strong>{act.account_name ?? act.opportunity_name ?? (act.lead_code ? `Lead ${act.lead_code}` : '—')}</strong>
                    </div>
                    <div><span className="muted">Outcome:</span> <strong>{act.outcome ?? '—'}</strong></div>
                    <div><span className="muted">Next Action:</span> <strong>{act.next_action ?? '—'}</strong></div>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="py-8 text-center text-[13px] muted">
              Could not load this activity. Use the button below to open Activities.
            </div>
          )
        ) : (
          <div className="space-y-2.5">
            {(activitiesRes.data?.data ?? []).length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <div className="grid place-items-center mx-auto rounded-xl" style={{ width: 38, height: 38, background: 'var(--surface-3)', color: 'var(--ink-muted)' }}>
                  <Activity size={18} />
                </div>
                <div className="text-[14px] font-semibold">No logged activities yet</div>
                <p className="text-[12.5px] muted max-w-sm mx-auto">
                  Log calls, meetings, emails, or WhatsApp follow-ups from the Activities hub to see them here.
                </p>
              </div>
            ) : (
              <>
                <div className="text-[12px] muted">
                  Click any activity below to inspect its details, or route directly to the Activities hub.
                </div>
                <div className="divide-y rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                  {(activitiesRes.data?.data ?? []).slice(0, 12).map((act: any) => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => setActivityModal((prev) => (prev ? { ...prev, activityId: act.id } : { activityId: act.id }))}
                      className="w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-3 hover:bg-black/[0.02] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold truncate">{act.subject}</div>
                        <div className="text-[11.5px] muted truncate mt-0.5">
                          {act.code ? `${act.code} · ` : ''}{titleCase(act.type)}
                          {act.owner_name ? ` · ${act.owner_name}` : ''}
                          {act.account_name ? ` · ${act.account_name}` : act.lead_code ? ` · Lead ${act.lead_code}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge value={act.status} />
                        <span className="text-[11px] muted mono whitespace-nowrap">
                          {relative(act.due_at ?? act.created_at)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* Activities Due Item Pop Card Modal — preview first, then option to route */}
      <Modal
        open={Boolean(dueTaskPreview)}
        title={dueTaskDetailRes.data?.data?.title ?? dueTaskPreview?.subject ?? 'Activity details'}
        onClose={() => setDueTaskPreview(null)}
        width={540}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setDueTaskPreview(null)}>
              Close
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const taskId = dueTaskPreview?.id;
                setDueTaskPreview(null);
                navigate(taskId ? `/tasks?id=${taskId}` : '/tasks');
              }}
            >
              Open in Tasks <ArrowUpRight size={13} />
            </button>
          </>
        }
      >
        {dueTaskDetailRes.isLoading ? (
          <Spinner label="Loading details" />
        ) : (
          (() => {
            const detail = dueTaskDetailRes.data?.data ?? dueTaskPreview;
            if (!detail) return null;
            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono text-[12px] muted">{detail.code ?? 'Task'}</span>
                  <Badge value={detail.status} />
                  {detail.priority ? <Badge value={detail.priority} /> : null}
                  {detail.category ?? detail.type ? <Badge value={detail.category ?? detail.type} /> : null}
                </div>

                {detail.description ? (
                  <div className="p-3 rounded-xl text-[13px] leading-relaxed" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                    {detail.description}
                  </div>
                ) : null}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px] p-3.5 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                  <div><span className="muted">Due:</span> <strong className="mono">{dateTime(detail.due_date ?? detail.due_at)}</strong></div>
                  <div><span className="muted">Owner:</span> <strong>{detail.owner_name ?? 'Assigned'}</strong></div>
                  <div>
                    <span className="muted">Linked Record:</span>{' '}
                    <strong>{detail.account_name ?? detail.opportunity_name ?? (detail.lead_code ? `Lead ${detail.lead_code}` : '—')}</strong>
                  </div>
                  <div>
                    <span className="muted">Progress:</span>{' '}
                    <div className="mt-1"><Progress value={detail.progress_pct ?? 0} /></div>
                  </div>
                </div>
              </div>
            );
          })()
        )}
      </Modal>
    </div>
  );
}
