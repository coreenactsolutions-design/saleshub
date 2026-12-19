import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, Calendar, CheckSquare, Columns3, FileCheck2, FileText, Handshake, LayoutList, Lock,
  MessageSquarePlus, MessageSquareText, MoreHorizontal, PauseCircle, PlayCircle, Plus, RotateCcw,
  ShoppingCart, Sparkles, X,
} from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES, type Column } from '@/lib/resources';
import {
  ACTIVITY_STATUS_OPTIONS,
  ERP_PIPELINE_STAGES,
  OPEN_ERP_STAGES,
  getStageMeta,
  opportunityStageLabel,
} from '@/lib/erpPipeline';
import {
  type GateTarget,
  type GateTransitionPayload,
  StageTransitionModal,
} from '@/components/crm/StageTransitionModal';
import { OpportunityRemarkModal } from '@/components/crm/OpportunityRemarkModal';
import { DataTable } from '@/components/crud/DataTable';
import { RecordDrawer } from '@/components/crud/RecordDrawer';
import { EntityIntelligencePanel } from '@/components/ai/EntityIntelligencePanel';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';
import { Avatar, Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, fmtDateTime, inr, inrShort, titleCase } from '@/lib/format';

export default function Opportunities() {
  const { me, can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { id: routeOppId } = useParams();
  const isMine = searchParams.get('mine') === '1';
  const openedDeepLink = useRef<string | null>(null);

  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'on_hold'>('all');
  const [listStageFilter, setListStageFilter] = useState<string>('all');
  const [listStatusFilter, setListStatusFilter] = useState<string>('all');
  const [mobileStage, setMobileStage] = useState<string>('all');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'stage' | 'intelligence' | 'timeline'>('stage');
  const [selected, setSelected] = useState<any | null>(null);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  // Controlled stage transition modal (Proposal doc / Won PO or Agreement / Lost reason)
  const [gateTarget, setGateTarget] = useState<GateTarget | null>(null);
  const [gateMode, setGateMode] = useState<'single' | 'bulk'>('single');

  // Reopen & Sales order modals
  const [reopenTarget, setReopenTarget] = useState<any | null>(null);
  const [reopenStage, setReopenStage] = useState('negotiation');
  const [reopenReason, setReopenReason] = useState('');
  const [orderTarget, setOrderTarget] = useState<any | null>(null);
  const [orderBillingPlan, setOrderBillingPlan] = useState('100_advance');
  const [orderNotes, setOrderNotes] = useState('');

  // Bulk list controls
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkStage, setBulkStage] = useState('qualification');

  // Drawer On Hold / Activity controls
  const [holdModalOpen, setHoldModalOpen] = useState(false);
  const [holdReasonInput, setHoldReasonInput] = useState('');
  const [activityDraft, setActivityDraft] = useState('');
  const [followUpDraft, setFollowUpDraft] = useState('');

  // Quick Remark modal (card / list / detail)
  const [remarkTarget, setRemarkTarget] = useState<any | null>(null);

  const deepLinkOpp = useQuery({
    queryKey: ['opportunities', 'detail', routeOppId],
    enabled: Boolean(routeOppId),
    retry: false,
    queryFn: () => api<{ data: any }>(`/opportunities/${routeOppId}`),
  });

  useEffect(() => {
    if (!routeOppId) {
      openedDeepLink.current = null;
      return;
    }
    if (deepLinkOpp.isError) {
      openedDeepLink.current = routeOppId;
      push('Opportunity not found or inaccessible', 'error');
      navigate(isMine ? '/opportunities?mine=1' : '/opportunities', { replace: true });
      return;
    }
    if (routeOppId && deepLinkOpp.data?.data && openedDeepLink.current !== routeOppId) {
      openedDeepLink.current = routeOppId;
      setSelected(deepLinkOpp.data.data);
      setDrawerOpen(true);
    }
  }, [routeOppId, deepLinkOpp.data, deepLinkOpp.isError, isMine, navigate, push]);

  useEffect(() => {
    if (!selected) return;
    setActivityDraft(selected.activity_status ?? 'follow_up_pending');
    setFollowUpDraft(selected.next_follow_up ? String(selected.next_follow_up).slice(0, 10) : '');
  }, [selected?.id, selected?.activity_status, selected?.next_follow_up]);

  const board = useQuery({
    queryKey: ['opportunities', 'board'],
    queryFn: () => api<{ data: { stages: { stage: string; items: any[]; value: number }[] } }>('/opportunities/board'),
    enabled: view === 'kanban',
  });

  const table = useQuery({
    queryKey: ['opportunities', 'table', isMine, listStageFilter, listStatusFilter],
    queryFn: () =>
      api<{ data: any[]; meta: any }>(
        `/opportunities${qs({
          pageSize: 100,
          sort: 'amount',
          dir: 'desc',
          ...(isMine ? { mine: '1' } : {}),
          ...(listStageFilter !== 'all' ? { stage: listStageFilter } : {}),
          ...(listStatusFilter !== 'all' ? { opportunity_status: listStatusFilter } : {}),
        })}`,
      ),
    enabled: view === 'list',
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['opportunities'] });
    qc.invalidateQueries({ queryKey: ['accounts'] });
    qc.invalidateQueries({ queryKey: ['contacts'] });
    qc.invalidateQueries({ queryKey: ['leads'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['ai'] });
  };

  const move = useMutation({
    mutationFn: ({ id, ...payload }: { id: string } & GateTransitionPayload) =>
      api(`/opportunities/${id}/stage`, { method: 'PATCH', body: payload }),
    onSuccess: (res: any, vars) => {
      invalidateAll();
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
    onError: (e: any) => push(e.message ?? 'Stage update failed', 'error'),
  });

  const updateOppStatus = useMutation({
    mutationFn: ({
      id,
      opportunityStatus,
      activityStatus,
      holdReason,
      nextFollowUp,
    }: {
      id: string;
      opportunityStatus?: 'open' | 'on_hold';
      activityStatus?: string;
      holdReason?: string;
      nextFollowUp?: string;
    }) =>
      api<{ data: any }>(`/opportunities/${id}/status`, {
        method: 'PATCH',
        body: {
          ...(opportunityStatus ? { opportunityStatus } : {}),
          ...(activityStatus ? { activityStatus } : {}),
          ...(holdReason !== undefined ? { holdReason } : {}),
          ...(nextFollowUp !== undefined ? { nextFollowUp: nextFollowUp || null } : {}),
        },
      }),
    onSuccess: (res, vars) => {
      invalidateAll();
      if (selected?.id === vars.id && res?.data) {
        setSelected((prev: any) => (prev ? { ...prev, ...res.data } : res.data));
      }
      setHoldModalOpen(false);
      setHoldReasonInput('');
      if (vars.opportunityStatus === 'on_hold') {
        push('Opportunity placed On Hold (pipeline stage preserved)');
      } else if (vars.opportunityStatus === 'open') {
        push('Opportunity resumed to Open status');
      } else {
        push('Activity status & follow-up updated');
      }
    },
    onError: (e: any) => push(e.message ?? 'Could not update status', 'error'),
  });

  const bulkMove = useMutation({
    mutationFn: ({ ids, ...payload }: { ids: string[] } & GateTransitionPayload) =>
      api<{ data: any }>('/opportunities/bulk-stage', {
        method: 'PATCH',
        body: { opportunityIds: ids, ...payload },
      }),
    onSuccess: (res, vars) => {
      invalidateAll();
      setSelectedIds([]);
      setGateTarget(null);
      const updated = res?.data?.updated ?? 0;
      const skipped = res?.data?.skipped ?? 0;
      const createdCust = res?.data?.customersCreated ?? 0;
      const stageLabel = opportunityStageLabel(vars.stage);
      const custNote = createdCust ? ` · ${createdCust} customer account(s) created` : '';
      push(
        skipped
          ? `Moved ${updated} deal(s) to ${stageLabel} (${skipped} skipped)${custNote}`
          : `Moved ${updated} deal(s) to ${stageLabel}${custNote}`,
      );
    },
    onError: (e: any) => push(e.message ?? 'Bulk stage update failed', 'error'),
  });

  const requestStageTransition = (opp: any, nextStage: string) => {
    if (!opp || !nextStage || nextStage === opp.stage) return;
    if (nextStage === 'proposal' || nextStage === 'won' || nextStage === 'lost') {
      setGateMode('single');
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

  const requestBulkTransition = () => {
    if (!selectedIds.length) return;
    if (bulkStage === 'proposal' || bulkStage === 'won' || bulkStage === 'lost') {
      setGateMode('bulk');
      setGateTarget({
        ids: selectedIds,
        stage: bulkStage,
      });
    } else {
      bulkMove.mutate({ ids: selectedIds, stage: bulkStage });
    }
  };

  const toggleSelect = (row: any) => {
    setSelectedIds((prev) => (prev.includes(row.id) ? prev.filter((x) => x !== row.id) : [...prev, row.id]));
  };

  const toggleSelectAll = (selectableRows: any[], checked: boolean) => {
    const visibleIds = selectableRows.map((r) => r.id);
    if (checked) {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    } else {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    }
  };

  const createQuotation = useMutation({
    mutationFn: (opp: any) =>
      api<{ data: any }>('/quotations', {
        method: 'POST',
        body: {
          title: `${opp.name} Quotation`,
          opportunity_id: opp.id,
          account_id: opp.account_id || undefined,
          contact_id: opp.contact_id || undefined,
          items: [],
        },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['quotations'] });
      push('Draft quotation created — customer account will be auto-created on submission');
      navigate(`/quotations/${res.data.id}`);
    },
    onError: (e: any) => push(e.message ?? 'Could not create quotation', 'error'),
  });

  const reopenDeal = useMutation({
    mutationFn: ({ id, stage, reason }: { id: string; stage: string; reason: string }) =>
      api<{ data: any }>(`/opportunities/${id}/reopen`, { method: 'POST', body: { stage, reason } }),
    onSuccess: (res) => {
      invalidateAll();
      if (res?.data && selected?.id === res.data.id) {
        setSelected((prev: any) => (prev ? { ...prev, ...res.data } : res.data));
      }
      setReopenTarget(null);
      setReopenReason('');
      push('Opportunity reopened with audit log');
    },
    onError: (e: any) => push(e.message ?? 'Could not reopen opportunity', 'error'),
  });

  const createSalesOrder = useMutation({
    mutationFn: ({ id, billing_plan, notes }: { id: string; billing_plan: string; notes?: string }) =>
      api<{ data: any }>(`/opportunities/${id}/create-order`, {
        method: 'POST',
        body: { billing_plan, ...(notes?.trim() ? { notes: notes.trim() } : {}) },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['quotations'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setOrderTarget(null);
      setOrderNotes('');
      push(`Sales order ${res?.data?.code ?? ''} created`);
      navigate('/sales-orders');
    },
    onError: (e: any) => push(e.message ?? 'Could not create sales order', 'error'),
  });

  const allBoardDealsMap = new Map<string, any>();
  (board.data?.data?.stages ?? []).forEach((c) => c.items.forEach((o) => allBoardDealsMap.set(o.id, o)));

  const stages = (board.data?.data?.stages ?? []).map((col) => {
    const filtered = col.items.filter((o) => {
      if (isMine && me?.user?.id && o.owner_id !== me.user.id) return false;
      const st = o.opportunity_status ?? 'open';
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      return true;
    });
    return {
      ...col,
      meta: getStageMeta(col.stage),
      items: filtered,
      value: filtered.reduce((s, o) => s + Number(o.amount || 0), 0),
    };
  });

  const visibleStages = mobileStage === 'all' ? stages : stages.filter((s) => s.stage === mobileStage);
  const total = stages.reduce((s, c) => s + c.value, 0);
  const totalCount = stages.reduce((s, c) => s + c.items.length, 0);
  const featuredId = stages.find((s) => s.stage === 'negotiation')?.items?.[0]?.id
    ?? stages.find((s) => s.stage === 'final_approval')?.items?.[0]?.id
    ?? null;
  const listRows = table.data?.data ?? [];
  const canWriteOpp = can('opportunities:write');

  const listColumns: Column[] = [
    ...RESOURCES.opportunities.columns.slice(0, 7),
    {
      key: 'latest_remark',
      label: 'Latest Remark',
      width: '210px',
      render: (row: any) => {
        const text = String(row.latest_remark ?? row.remarks ?? '').trim();
        if (!text) {
          return canWriteOpp ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-[12px] font-medium hover:underline"
              style={{ color: 'var(--brand)' }}
              onClick={(e) => {
                e.stopPropagation();
                setRemarkTarget(row);
              }}
            >
              <MessageSquarePlus size={12} /> Add remark
            </button>
          ) : (
            <span className="muted">—</span>
          );
        }
        return (
          <div
            className="max-w-[210px]"
            title={row.latest_remark_at ? `${text}\nUpdated ${fmtDateTime(row.latest_remark_at)}` : text}
          >
            <div className="text-[12px] line-clamp-2 leading-snug" style={{ color: 'var(--ink-soft)' }}>
              {text}
            </div>
            {row.latest_remark_at ? (
              <div className="text-[10.5px] muted mono mt-0.5">{fmtDate(row.latest_remark_at)}</div>
            ) : null}
          </div>
        );
      },
    },
    ...RESOURCES.opportunities.columns.slice(7),
  ];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{isMine ? 'My Opportunities' : 'ERP Sales Pipeline'}</h1>
          <p className="page-sub">
            {view === 'kanban'
              ? `${inrShort(total)} across ${totalCount} ${isMine ? 'assigned ' : ''}active deals · 10-stage ERP sales cycle with controlled gates.`
              : 'Track Opportunity Stage, Activity Status, and Opportunity Status (Open / On Hold / Closed) independently.'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isMine ? (
            <Link to="/opportunities" className="btn btn-sm">All Pipeline</Link>
          ) : (
            <Link to="/opportunities?mine=1" className="btn btn-sm">My Opportunities</Link>
          )}
          {view === 'kanban' ? (
            <select
              aria-label="Filter by opportunity status"
              className="select h-8 text-[12px]"
              style={{ width: 'auto', minWidth: 135 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
            >
              <option value="all">Status: All Open & Hold</option>
              <option value="open">Status: Open Only</option>
              <option value="on_hold">Status: On Hold Only</option>
            </select>
          ) : null}
          <div
            className="flex p-1 rounded-xl"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
            role="group"
            aria-label="Opportunity view mode"
          >
            <button
              type="button"
              className="btn btn-sm"
              style={{
                borderRadius: 8, border: 'none', height: 28,
                background: view === 'list' ? 'var(--brand)' : 'transparent',
                color: view === 'list' ? '#ffffff' : 'var(--ink-soft)',
              }}
              onClick={() => setView('list')}
            >
              <LayoutList size={14} /> List
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{
                borderRadius: 8, border: 'none', height: 28,
                background: view === 'kanban' ? 'var(--brand)' : 'transparent',
                color: view === 'kanban' ? '#ffffff' : 'var(--ink-soft)',
              }}
              onClick={() => setView('kanban')}
            >
              <Columns3 size={14} /> Kanban
            </button>
          </div>
          {can('opportunities:write') ? (
            <button className="btn btn-primary btn-sm" onClick={() => { setSelected(null); setDrawerOpen(true); }}>
              <Plus size={14} /> New opportunity
            </button>
          ) : null}
        </div>
      </div>

      {view === 'kanban' ? (
        board.isLoading ? <Spinner /> : (
          <>
            {/* Mobile / quick stage jump bar */}
            <div className="md:hidden flex items-center gap-1.5 overflow-x-auto pb-3 [-webkit-overflow-scrolling:touch]">
              <button
                type="button"
                onClick={() => setMobileStage('all')}
                className="px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                style={{
                  background: mobileStage === 'all' ? 'var(--brand)' : 'var(--surface)',
                  color: mobileStage === 'all' ? '#ffffff' : 'var(--ink-soft)',
                  border: '1px solid var(--line)',
                }}
              >
                All ({totalCount})
              </button>
              {stages.map((col) => (
                <button
                  key={col.stage}
                  type="button"
                  onClick={() => setMobileStage(col.stage)}
                  className="px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                  style={{
                    background: mobileStage === col.stage ? 'var(--brand)' : 'var(--surface)',
                    color: mobileStage === col.stage ? '#ffffff' : 'var(--ink-soft)',
                    border: '1px solid var(--line)',
                  }}
                >
                  {col.meta?.num ? `${col.meta.num}. ` : ''}{col.meta?.shortLabel ?? titleCase(col.stage)} ({col.items.length})
                </button>
              ))}
            </div>

            <div className={`kanban ${mobileStage !== 'all' ? 'kanban-single' : ''}`}>
              {visibleStages.map((col) => (
                <div
                  key={col.stage}
                  className={`kanban-col ${dragOver === col.stage ? 'drag-over' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(col.stage); }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={() => {
                    if (dragId) {
                      const dragged = allBoardDealsMap.get(dragId);
                      if (dragged) {
                        requestStageTransition(dragged, col.stage);
                      } else {
                        move.mutate({ id: dragId, stage: col.stage });
                      }
                    }
                    setDragId(null);
                    setDragOver(null);
                  }}
                >
                  <div className="px-1 pb-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[14.5px] font-semibold tracking-tight truncate" style={{ fontFamily: 'var(--display)' }}>
                          {col.meta?.num ? `${col.meta.num}. ` : ''}{col.meta?.shortLabel ?? titleCase(col.stage)}
                        </span>
                        <span className="kanban-stage-count">{col.items.length}</span>
                      </div>
                      <span className="text-[11px] font-semibold mono shrink-0" style={{ color: 'var(--brand)' }}>
                        {col.meta?.probability ?? 0}%
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] muted">
                      <span className="truncate" title={col.meta?.exitCriteria}>{col.meta?.exitOutput}</span>
                      <span className="mono shrink-0">{inrShort(col.value)}</span>
                    </div>
                  </div>

                  {col.items.map((o) => {
                    const isFeatured = o.id === featuredId;
                    const isOnHold = o.opportunity_status === 'on_hold';
                    return (
                      <div
                        key={o.id}
                        className={`kanban-card ${isFeatured ? 'featured' : ''}`}
                        draggable={can('opportunities:write')}
                        onDragStart={() => setDragId(o.id)}
                        onDragEnd={() => setDragId(null)}
                        onClick={() => { setSelected(o); setDrawerOpen(true); }}
                      >
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={isFeatured ? 'kanban-tag kanban-tag-dark' : (col.meta?.tagClass ?? 'kanban-tag kanban-tag-sky')}>
                              {col.meta?.probability ?? o.probability ?? 0}% · {col.meta?.shortLabel ?? titleCase(col.stage)}
                            </span>
                            {isOnHold ? (
                              <span className="badge badge-warning text-[10px]">On Hold</span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1">
                            {can('opportunities:write') ? (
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
                                  <option key={st.key} value={st.key}>{st.label} ({st.probability}%)</option>
                                ))}
                              </select>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon btn-sm"
                              style={{ width: 24, height: 24 }}
                              onClick={(e) => { e.stopPropagation(); setSelected(o); setDrawerOpen(true); }}
                              aria-label={`Open ${o.name}`}
                            >
                              <MoreHorizontal size={14} />
                            </button>
                          </div>
                        </div>

                        <div className="mt-2.5 text-[14.5px] font-semibold leading-snug tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                          {o.account_name ?? o.prospect_name ?? o.name}
                        </div>
                        <p className="mt-0.5 text-[12px] leading-snug line-clamp-2" style={{ color: isFeatured ? 'var(--ink)' : 'var(--ink-soft)' }}>
                          {o.name}
                        </p>

                        {(o.erp_product || o.opportunity_type || o.activity_status || o.partner_name) ? (
                          <div className="mt-2 flex items-center gap-1.5 flex-wrap text-[10.5px]">
                            {o.erp_product ? (
                              <span className="px-2 py-0.5 rounded-md font-medium" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink)' }}>
                                {o.erp_product}
                              </span>
                            ) : null}
                            {o.partner_name ? (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium"
                                style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}
                                title={`Implementation Partner: ${o.partner_name} (${o.partner_share_pct ?? 0}%)`}
                              >
                                <Handshake size={10} /> {o.partner_name} · {o.partner_share_pct ?? 0}%
                              </span>
                            ) : null}
                            {o.opportunity_type ? (
                              <span className="px-2 py-0.5 rounded-md muted" style={{ background: 'var(--surface-2)' }}>
                                {titleCase(o.opportunity_type)}
                              </span>
                            ) : null}
                            {o.activity_status ? (
                              <Badge value={o.activity_status} />
                            ) : null}
                          </div>
                        ) : null}

                        {(o.latest_remark || o.remarks) ? (
                          <div
                            className="mt-2.5 rounded-lg px-2.5 py-1.5 text-[11.5px] leading-snug"
                            style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
                            title={o.latest_remark_at ? `Updated ${fmtDateTime(o.latest_remark_at)}` : undefined}
                          >
                            <div className="flex items-start gap-1.5">
                              <MessageSquareText size={12} className="shrink-0 mt-0.5" style={{ color: 'var(--brand)' }} />
                              <span className="line-clamp-2" style={{ color: 'var(--ink-soft)' }}>
                                {o.latest_remark ?? o.remarks}
                              </span>
                            </div>
                          </div>
                        ) : null}

                        <div className="mt-3 flex items-center gap-2">
                          <Avatar name={o.owner_name ?? 'Unassigned'} size={26} />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-semibold truncate">{o.owner_name ?? 'Unassigned'}</div>
                            <div className="text-[11px] muted mono truncate">
                              {inrShort(o.amount)}
                              {Number(o.license_value) > 0 || Number(o.implementation_value) > 0
                                ? ` · Lic ${inrShort(o.license_value)} + Impl ${inrShort(o.implementation_value)}`
                                : ''}
                            </div>
                          </div>
                        </div>

                        <div className="mt-2.5 pt-2 flex items-center justify-between gap-2 text-[11px] muted" style={{ borderTop: '1px solid color-mix(in srgb, var(--line) 80%, transparent)' }}>
                          <span className="inline-flex items-center gap-1 mono truncate" title="Next Follow-up / Close Date">
                            <Calendar size={11} className="shrink-0" />
                            {o.next_follow_up ? `F/U ${fmtDate(o.next_follow_up)}` : fmtDate(o.expected_close_on ?? o.created_at)}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {canWriteOpp ? (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors"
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
                                <MessageSquarePlus size={11} />
                                {o.latest_remark || o.remarks ? 'Remark' : 'Add remark'}
                              </button>
                            ) : o.decision_maker ? (
                              <span className="truncate max-w-[110px]" title={`Decision maker: ${o.decision_maker}`}>
                                DM: {o.decision_maker}
                              </span>
                            ) : (
                              <span className="mono">{o.code}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {!col.items.length ? (
                    <div className="card text-[11.5px] muted text-center py-6 px-3">
                      No deals in {col.meta?.shortLabel ?? col.stage}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </>
        )
      ) : (
        <div className="card">
          {/* List view quick concept filters */}
          <div
            className="px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-2"
            style={{ borderBottom: '1px solid var(--line)', background: 'var(--surface-2)' }}
          >
            <select
              aria-label="Filter by pipeline stage"
              className="select h-8 text-[12px]"
              style={{ width: 'auto', minWidth: 190 }}
              value={listStageFilter}
              onChange={(e) => setListStageFilter(e.target.value)}
            >
              <option value="all">Stage: All 10+1 Stages</option>
              {ERP_PIPELINE_STAGES.map((st) => (
                <option key={st.key} value={st.key}>{st.label} ({st.probability}%)</option>
              ))}
            </select>
            <select
              aria-label="Filter by opportunity status"
              className="select h-8 text-[12px]"
              style={{ width: 'auto', minWidth: 160 }}
              value={listStatusFilter}
              onChange={(e) => setListStatusFilter(e.target.value)}
            >
              <option value="all">Opp. Status: All</option>
              <option value="open">Open</option>
              <option value="on_hold">On Hold</option>
              <option value="closed_won">Closed Won</option>
              <option value="closed_lost">Closed Lost</option>
            </select>
            {(listStageFilter !== 'all' || listStatusFilter !== 'all') ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => { setListStageFilter('all'); setListStatusFilter('all'); }}
              >
                Reset
              </button>
            ) : null}
            <span className="ml-auto text-[12px] muted mono">{listRows.length} opportunity record(s)</span>
          </div>

          {can('opportunities:write') && selectedIds.length > 0 ? (
            <div
              className="px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-2.5"
              style={{ background: 'var(--brand-soft)', borderBottom: '1px solid var(--line)' }}
            >
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                <CheckSquare size={14} style={{ color: 'var(--brand)' }} />
                {selectedIds.length} selected
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedIds([])}
              >
                <X size={13} /> Clear
              </button>
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <select
                  aria-label="Bulk pipeline stage"
                  className="select h-8 text-[12px]"
                  style={{ minWidth: 230, width: 'auto' }}
                  value={bulkStage}
                  onChange={(e) => setBulkStage(e.target.value)}
                >
                  {ERP_PIPELINE_STAGES.map((st) => (
                    <option key={st.key} value={st.key}>
                      {st.label} ({st.probability}%)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={bulkMove.isPending}
                  onClick={requestBulkTransition}
                >
                  {bulkMove.isPending ? 'Updating…' : `Update ${selectedIds.length} deal(s)`}
                </button>
              </div>
            </div>
          ) : null}

          <div className="hidden md:block">
            <DataTable
              columns={listColumns}
              rows={listRows}
              loading={table.isLoading}
              onRowClick={(row) => { setSelected(row); setDrawerOpen(true); }}
              selectedIds={canWriteOpp ? selectedIds : undefined}
              onToggleSelect={canWriteOpp ? toggleSelect : undefined}
              onToggleSelectAll={canWriteOpp ? toggleSelectAll : undefined}
              isRowSelectable={(row) => !['won', 'lost'].includes(row.stage)}
              rowActionsLabel={canWriteOpp ? 'Actions' : undefined}
              renderRowActions={
                canWriteOpp
                  ? (row) => {
                      const closed = ['won', 'lost'].includes(row.stage);
                      return (
                        <div className="inline-flex items-center justify-end gap-1.5">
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
                          {closed ? (
                            <span className="inline-flex items-center gap-1 text-[11px] muted">
                              <Lock size={11} /> {opportunityStageLabel(row.stage, true)}
                            </span>
                          ) : (
                            <select
                              aria-label={`Change stage for ${row.name}`}
                              className="select h-7 px-2 text-[11.5px]"
                              style={{ minWidth: 155, width: 'auto' }}
                              value={row.stage}
                              disabled={move.isPending}
                              onChange={(e) => requestStageTransition(row, e.target.value)}
                            >
                              {ERP_PIPELINE_STAGES.map((st) => (
                                <option key={st.key} value={st.key}>
                                  {st.num ? `${st.num}. ` : ''}{st.shortLabel} ({st.probability}%)
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    }
                  : undefined
              }
            />
          </div>
          <div className="md:hidden divide-y" style={{ borderColor: 'var(--line)' }}>
            {table.isLoading ? (
              <Spinner />
            ) : listRows.length === 0 ? (
              <div className="empty">
                <div className="serif text-[18px]" style={{ color: 'var(--ink)' }}>No opportunities yet</div>
                <div className="mt-1 text-[13px]">Create your first opportunity to get started.</div>
              </div>
            ) : (
              listRows.map((o) => {
                const closed = ['won', 'lost'].includes(o.stage);
                const checked = selectedIds.includes(o.id);
                return (
                <div
                  key={o.id}
                  onClick={() => { setSelected(o); setDrawerOpen(true); }}
                  className="w-full text-left p-3.5 transition-colors hover:bg-black/5 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {can('opportunities:write') && !closed ? (
                        <input
                          type="checkbox"
                          className="mt-1 shrink-0"
                          checked={checked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelect(o)}
                          aria-label={`Select ${o.name}`}
                        />
                      ) : null}
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--ink)' }}>{o.name}</div>
                        <div className="text-[12px] muted truncate mt-0.5">
                          {o.account_name ?? o.prospect_name ?? 'Prospect'} · {o.erp_product ?? 'ERP'} · {o.owner_name ?? 'Unassigned'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge value={o.stage} label={opportunityStageLabel(o.stage, true)} />
                      {o.opportunity_status === 'on_hold' ? <Badge value="on_hold" /> : null}
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px]">
                    <span className="font-semibold mono" style={{ color: 'var(--ink)' }}>{inr(o.amount)}</span>
                    <span className="muted mono">
                      {o.probability ?? 0}% · {fmtDate(o.next_follow_up ?? o.expected_close_on ?? o.created_at)}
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
                  <div className="mt-2 flex items-center justify-between gap-2 text-[11.5px]">
                    <div className="flex items-center gap-2 min-w-0">
                      {o.activity_status ? <Badge value={o.activity_status} /> : null}
                      {o.next_step ? <span className="muted truncate">{o.next_step}</span> : null}
                    </div>
                    {canWriteOpp ? (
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
                );
              })
            )}
          </div>
        </div>
      )}

      <RecordDrawer
        config={RESOURCES.opportunities}
        record={selected}
        open={drawerOpen}
        onSaved={(row) => setSelected(row)}
        onClose={() => {
          setDrawerOpen(false);
          setDrawerTab('stage');
          if (routeOppId) navigate(isMine ? '/opportunities?mine=1' : '/opportunities', { replace: true });
        }}
        extra={
          selected?.id ? (
            <div className="space-y-3">
              <div className="tabs">
                <button type="button" className={`tab ${drawerTab === 'stage' ? 'active' : ''}`} onClick={() => setDrawerTab('stage')}>
                  Stage & Controls
                </button>
                {can('ai:read') ? (
                  <button type="button" className={`tab ${drawerTab === 'intelligence' ? 'active' : ''}`} onClick={() => setDrawerTab('intelligence')}>
                    <Sparkles size={12} className="inline mr-1" /> AI Intelligence
                  </button>
                ) : null}
                <button type="button" className={`tab ${drawerTab === 'timeline' ? 'active' : ''}`} onClick={() => setDrawerTab('timeline')}>
                  Timeline
                </button>
              </div>

              {drawerTab === 'stage' ? (() => {
                const isClosedDeal = ['won', 'lost'].includes(selected.stage);
                const isOnHold = selected.opportunity_status === 'on_hold';
                const stageMeta = getStageMeta(selected.stage);
                return (
                <div className="space-y-3">
                  {/* Concept 1: Opportunity Stage (Sales Cycle 1-10) */}
                  <div className="card card-pad space-y-3" style={{ background: 'var(--surface-3)' }}>
                    {isClosedDeal ? (
                      <div
                        className="rounded-xl px-3 py-2.5 text-[12px] flex items-center justify-between gap-2 flex-wrap"
                        style={{ background: 'var(--warning-soft)', color: 'var(--ink)' }}
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Lock size={13} /> {opportunityStageLabel(selected.stage)} deals are locked against stage edits.
                        </span>
                        {can('opportunities:reopen') ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              setReopenTarget(selected);
                              setReopenStage('negotiation');
                              setReopenReason('');
                            }}
                          >
                            <RotateCcw size={12} /> Reopen deal
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="text-[11.5px] uppercase tracking-wider muted font-semibold">
                          1. Opportunity Stage (Sales Cycle)
                        </div>
                        <span className="text-[11.5px] mono font-semibold" style={{ color: 'var(--brand)' }}>
                          {stageMeta?.label ?? titleCase(selected.stage)} · {selected.probability ?? stageMeta?.probability ?? 0}%
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {ERP_PIPELINE_STAGES.map((st) => {
                          const active = selected.stage === st.key;
                          const needsGate = st.requiresProposalDoc || st.requiresClosureDoc;
                          return (
                            <button
                              key={st.key}
                              type="button"
                              className="px-2.5 py-1.5 rounded-lg text-left text-[12px] font-medium border flex items-center justify-between gap-1.5 transition-colors"
                              style={{
                                background: active ? 'var(--brand)' : 'var(--surface)',
                                color: active ? '#ffffff' : 'var(--ink)',
                                borderColor: active ? 'var(--brand)' : 'var(--line)',
                                opacity: isClosedDeal && !active ? 0.55 : 1,
                              }}
                              disabled={active || isClosedDeal || !can('opportunities:write') || move.isPending}
                              title={st.exitCriteria}
                              onClick={() => requestStageTransition(selected, st.key)}
                            >
                              <span className="truncate flex items-center gap-1">
                                {needsGate ? <Lock size={11} className="shrink-0 opacity-75" /> : null}
                                {st.label}
                              </span>
                              <span className="mono text-[10.5px] shrink-0" style={{ opacity: active ? 0.95 : 0.65 }}>
                                {st.probability}%
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {stageMeta?.exitOutput ? (
                        <div className="mt-2 text-[11.5px] muted">
                          <strong>Stage output:</strong> {stageMeta.exitOutput}
                        </div>
                      ) : null}

                      {(selected.proposal_doc_ref || selected.proposal_doc_name || selected.po_reference || selected.signed_agreement_ref || selected.closure_doc_name) ? (
                        <div className="mt-2.5 p-2.5 rounded-lg space-y-1 text-[11.5px]" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                          {(selected.proposal_doc_ref || selected.proposal_doc_name) ? (
                            <div className="flex items-center gap-1.5">
                              <FileCheck2 size={13} style={{ color: 'var(--brand)' }} />
                              <span>Proposal Doc: <strong>{selected.proposal_doc_ref || selected.proposal_doc_name}</strong></span>
                            </div>
                          ) : null}
                          {(selected.po_reference || selected.signed_agreement_ref || selected.closure_doc_name) ? (
                            <div className="flex items-center gap-1.5">
                              <FileCheck2 size={13} style={{ color: 'var(--success)' }} />
                              <span>
                                Closure ({selected.closure_doc_type === 'signed_agreement' ? 'Signed Agreement' : 'PO'}):{' '}
                                <strong>{selected.po_reference || selected.signed_agreement_ref || selected.closure_doc_name}</strong>
                              </span>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {/* Concept 2 & 3: Opportunity Status (Open / On Hold) & Activity Status */}
                    {!isClosedDeal ? (
                      <div className="pt-3 grid grid-cols-1 gap-3" style={{ borderTop: '1px solid var(--line)' }}>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div>
                            <div className="text-[11.5px] uppercase tracking-wider muted font-semibold">
                              2. Opportunity Status
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <Badge value={selected.opportunity_status ?? 'open'} />
                              {isOnHold && selected.hold_reason ? (
                                <span className="text-[11.5px] muted">{selected.hold_reason}</span>
                              ) : null}
                            </div>
                          </div>
                          {can('opportunities:write') ? (
                            isOnHold ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={updateOppStatus.isPending}
                                onClick={() => updateOppStatus.mutate({ id: selected.id, opportunityStatus: 'open' })}
                              >
                                <PlayCircle size={13} /> Resume (Open)
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={updateOppStatus.isPending}
                                onClick={() => {
                                  setHoldReasonInput(selected.hold_reason ?? '');
                                  setHoldModalOpen(true);
                                }}
                              >
                                <PauseCircle size={13} /> Put On Hold
                              </button>
                            )
                          ) : null}
                        </div>

                        <div className="pt-2.5" style={{ borderTop: '1px solid var(--line)' }}>
                          <div className="text-[11.5px] uppercase tracking-wider muted font-semibold mb-1.5 flex items-center gap-1.5">
                            <Activity size={12} /> 3. Activity Status & Next Follow-up
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-2">
                            <select
                              aria-label="Activity status"
                              className="select h-8 text-[12px]"
                              value={activityDraft}
                              disabled={!can('opportunities:write')}
                              onChange={(e) => setActivityDraft(e.target.value)}
                            >
                              {ACTIVITY_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                              ))}
                            </select>
                            <input
                              type="date"
                              aria-label="Next follow-up date"
                              className="input h-8 text-[12px]"
                              value={followUpDraft}
                              disabled={!can('opportunities:write')}
                              onChange={(e) => setFollowUpDraft(e.target.value)}
                            />
                            {can('opportunities:write') ? (
                              <button
                                type="button"
                                className="btn btn-sm h-8"
                                disabled={updateOppStatus.isPending}
                                onClick={() =>
                                  updateOppStatus.mutate({
                                    id: selected.id,
                                    activityStatus: activityDraft,
                                    nextFollowUp: followUpDraft,
                                  })
                                }
                              >
                                Save
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {/* Latest Remark Quick Summary inside Details */}
                    <div className="pt-3" style={{ borderTop: '1px solid var(--line)' }}>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="text-[11.5px] uppercase tracking-wider muted font-semibold flex items-center gap-1.5">
                          <MessageSquareText size={12} /> Latest Remark
                        </div>
                        {canWriteOpp ? (
                          <button
                            type="button"
                            className="btn btn-sm h-7 px-2.5 text-[11.5px]"
                            style={{
                              background: 'var(--brand-soft)',
                              color: 'var(--brand)',
                              borderColor: 'color-mix(in srgb, var(--brand) 25%, transparent)',
                            }}
                            onClick={() => setRemarkTarget(selected)}
                          >
                            <MessageSquarePlus size={12} /> Update remark
                          </button>
                        ) : null}
                      </div>
                      {(selected.latest_remark || selected.remarks) ? (
                        <div
                          className="rounded-lg px-3 py-2 text-[12.5px] whitespace-pre-wrap"
                          style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--ink-soft)' }}
                        >
                          {selected.latest_remark ?? selected.remarks}
                          {(selected.latest_remark_at || selected.remarks_updated_at) ? (
                            <div className="text-[11px] muted mono mt-1">
                              Updated {fmtDateTime(selected.latest_remark_at ?? selected.remarks_updated_at)}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <div className="text-[12px] muted">
                          No remarks logged yet. Click &ldquo;Update remark&rdquo; to record your latest discussion.
                        </div>
                      )}
                    </div>

                    {/* Commercial Breakdown Summary */}
                    <div className="pt-3 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11.5px]" style={{ borderTop: '1px solid var(--line)' }}>
                      <div>
                        <span className="muted block">Estimated Value</span>
                        <strong className="mono">{inr(selected.amount)}</strong>
                      </div>
                      <div>
                        <span className="muted block">License Value</span>
                        <strong className="mono">{inr(selected.license_value ?? 0)}</strong>
                      </div>
                      <div>
                        <span className="muted block">Implementation Value</span>
                        <strong className="mono">{inr(selected.implementation_value ?? 0)}</strong>
                      </div>
                      <div>
                        <span className="muted block">ERP Product</span>
                        <strong>{selected.erp_product ?? '—'}</strong>
                      </div>
                      <div>
                        <span className="muted block">Existing ERP</span>
                        <strong>{selected.existing_erp ?? '—'}</strong>
                      </div>
                      <div>
                        <span className="muted block">Decision Maker</span>
                        <strong>{selected.decision_maker ?? '—'}</strong>
                      </div>
                      {selected.partner_id ? (
                        <div className="col-span-2 sm:col-span-3 p-2.5 rounded-lg flex flex-wrap items-center justify-between gap-2" style={{ background: 'var(--brand-soft)' }}>
                          <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--brand)' }}>
                            <Handshake size={13} /> Partner: {selected.partner_name ?? 'Assigned Partner'} ({selected.partner_share_pct ?? 0}%)
                          </span>
                          <span className="mono text-[11.5px]">
                            Est. Partner Share {inr((Number(selected.amount ?? 0) * Number(selected.partner_share_pct ?? 0)) / 100)}
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <div className="pt-3 flex flex-wrap items-center justify-between gap-2" style={{ borderTop: '1px solid var(--line)' }}>
                      <div className="text-[12px] muted min-w-0 flex-1">
                        {selected.account_id ? (
                          <>
                            Customer:{' '}
                            <Link to={`/accounts/${selected.account_id}`} className="font-medium underline" style={{ color: 'var(--ink)' }}>
                              {selected.account_name ?? 'View customer account'}
                            </Link>
                          </>
                        ) : (
                          'Customer account will be created automatically when a quotation is submitted or this deal is Closed Won.'
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {selected.stage === 'won' && can('orders:write') ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm whitespace-nowrap"
                            onClick={() => {
                              setOrderTarget(selected);
                              setOrderBillingPlan(selected.partner_id ? 'milestone' : '100_advance');
                              setOrderNotes('');
                            }}
                          >
                            <ShoppingCart size={13} /> Create sales order
                          </button>
                        ) : null}
                        {!isClosedDeal && can('quotations:write') ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm whitespace-nowrap"
                            disabled={createQuotation.isPending}
                            onClick={() => createQuotation.mutate(selected)}
                          >
                            <FileText size={13} /> {createQuotation.isPending ? 'Creating…' : 'Create quotation'}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
                );
              })() : null}

              {drawerTab === 'intelligence' ? (
                <EntityIntelligencePanel entityType="opportunity" entityId={selected.id} />
              ) : null}

              {drawerTab === 'timeline' ? (
                <RecordTimeline entity="opportunities" recordId={selected.id} compact />
              ) : null}
            </div>
          ) : null
        }
      />

      {/* Controlled Stage Transition Gate Modal */}
      <StageTransitionModal
        target={gateTarget}
        isPending={move.isPending || bulkMove.isPending}
        onClose={() => setGateTarget(null)}
        onConfirm={(payload) => {
          if (!gateTarget) return;
          if (gateMode === 'bulk' && gateTarget.ids?.length) {
            bulkMove.mutate({ ids: gateTarget.ids, ...payload });
          } else if (gateTarget.id) {
            move.mutate({ id: gateTarget.id, ...payload });
          }
        }}
      />

      {/* Quick Remark Update Modal */}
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

      {/* Put On Hold Modal */}
      <Modal
        open={holdModalOpen}
        title={`Place "${selected?.name ?? 'opportunity'}" On Hold`}
        onClose={() => !updateOppStatus.isPending && setHoldModalOpen(false)}
        width={430}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={updateOppStatus.isPending} onClick={() => setHoldModalOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={updateOppStatus.isPending}
              onClick={() =>
                selected?.id &&
                updateOppStatus.mutate({
                  id: selected.id,
                  opportunityStatus: 'on_hold',
                  holdReason: holdReasonInput.trim(),
                })
              }
            >
              <PauseCircle size={13} /> {updateOppStatus.isPending ? 'Saving…' : 'Confirm On Hold'}
            </button>
          </>
        }
      >
        <div className="space-y-2.5">
          <p className="text-[12.5px] muted">
            Placing this deal <strong>On Hold</strong> preserves its current pipeline stage ({opportunityStageLabel(selected?.stage)}) while marking Opportunity Status as On Hold.
          </p>
          <div>
            <label className="label">Postponement reason</label>
            <textarea
              className="textarea"
              rows={3}
              value={holdReasonInput}
              onChange={(e) => setHoldReasonInput(e.target.value)}
              placeholder="e.g. Customer deferred ERP rollout to Q3 pending warehouse expansion…"
              autoFocus
            />
          </div>
        </div>
      </Modal>

      {/* Reopen Closed Deal Modal */}
      <Modal
        open={Boolean(reopenTarget)}
        title={`Reopen closed deal: ${reopenTarget?.name ?? ''}`}
        onClose={() => !reopenDeal.isPending && setReopenTarget(null)}
        width={440}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={reopenDeal.isPending} onClick={() => setReopenTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={reopenReason.trim().length < 5 || reopenDeal.isPending}
              onClick={() =>
                reopenTarget &&
                reopenDeal.mutate({
                  id: reopenTarget.id,
                  stage: reopenStage,
                  reason: reopenReason.trim(),
                })
              }
            >
              <RotateCcw size={13} /> {reopenDeal.isPending ? 'Reopening…' : 'Reopen deal'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-[10px] px-3 py-2 text-[12.5px]" style={{ background: 'var(--warning-soft)', color: 'var(--ink)' }}>
            Reopening requires no active sales orders or uncancelled invoices downstream, and records a permanent audit entry.
          </div>
          <div>
            <label className="label">Return to pipeline stage</label>
            <select className="select" value={reopenStage} onChange={(e) => setReopenStage(e.target.value)}>
              {OPEN_ERP_STAGES.map((st) => (
                <option key={st.key} value={st.key}>{st.label} ({st.probability}%)</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Audit reason (mandatory, min 5 chars)</label>
            <textarea
              className="textarea"
              rows={3}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="e.g. Customer resumed budget approval with revised scope…"
            />
          </div>
        </div>
      </Modal>

      {/* Create Sales Order Modal */}
      <Modal
        open={Boolean(orderTarget)}
        title={`Create Sales Order from "${orderTarget?.name ?? ''}"`}
        onClose={() => !createSalesOrder.isPending && setOrderTarget(null)}
        width={440}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={createSalesOrder.isPending} onClick={() => setOrderTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={createSalesOrder.isPending}
              onClick={() =>
                orderTarget &&
                createSalesOrder.mutate({
                  id: orderTarget.id,
                  billing_plan: orderBillingPlan,
                  notes: orderNotes,
                })
              }
            >
              <ShoppingCart size={13} /> {createSalesOrder.isPending ? 'Creating…' : 'Confirm & create order'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[12.5px] muted">
            Converts this won deal ({inr(orderTarget?.amount ?? 0)}) into a confirmed Sales Order. If an approved quotation is linked, order value &amp; link will carry forward automatically.
          </p>
          {orderTarget?.partner_id ? (
            <div className="p-2.5 rounded-lg text-[12px] space-y-1" style={{ background: 'var(--brand-soft)', border: '1px solid var(--line)' }}>
              <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--brand)' }}>
                <Handshake size={13} /> Partner Implementation Split Carried Forward
              </div>
              <div>
                <strong>{orderTarget.partner_name ?? 'Implementation Partner'}</strong> ·{' '}
                <strong className="mono">{orderTarget.partner_share_pct ?? 0}% Partner</strong> /{' '}
                <strong className="mono">{Math.max(0, 100 - Number(orderTarget.partner_share_pct ?? 0))}% Company</strong>
              </div>
              <div className="text-[11.5px] muted">
                After creating the order, launch the Delivery Project to divide the final value across percentage milestones.
              </div>
            </div>
          ) : null}
          <div>
            <label className="label">Billing plan</label>
            <select className="select" value={orderBillingPlan} onChange={(e) => setOrderBillingPlan(e.target.value)}>
              <option value="100_advance">100% Advance</option>
              <option value="milestone">Milestone Based</option>
              <option value="net_30">Net 30 Days</option>
            </select>
          </div>
          <div>
            <label className="label">Order notes (optional)</label>
            <textarea
              className="textarea"
              rows={2}
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Delivery instructions or PO reference…"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
