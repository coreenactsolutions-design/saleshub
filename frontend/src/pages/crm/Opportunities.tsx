import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Columns3, FileText, LayoutList, Lock, MessageSquare, MoreHorizontal, Paperclip, Plus, RotateCcw, ShoppingCart, Sparkles } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { DataTable } from '@/components/crud/DataTable';
import { RecordDrawer } from '@/components/crud/RecordDrawer';
import { EntityIntelligencePanel } from '@/components/ai/EntityIntelligencePanel';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';
import { Avatar, Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, inr, inrShort, titleCase } from '@/lib/format';

const STAGE_LABEL: Record<string, string> = {
  qualification: 'Qualification',
  discovery: 'Discovery',
  proposal: 'Proposal',
  negotiation: 'Negotiation',
};

const STAGE_TAG: Record<string, string> = {
  qualification: 'kanban-tag kanban-tag-lime',
  discovery: 'kanban-tag kanban-tag-sky',
  proposal: 'kanban-tag kanban-tag-amber',
  negotiation: 'kanban-tag kanban-tag-dark',
};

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
  const [mobileStage, setMobileStage] = useState<string>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'stage' | 'intelligence' | 'timeline'>('stage');
  const [selected, setSelected] = useState<any | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [lostTarget, setLostTarget] = useState<{ id: string; name?: string } | null>(null);
  const [lostReason, setLostReason] = useState('');
  const [reopenTarget, setReopenTarget] = useState<any | null>(null);
  const [reopenStage, setReopenStage] = useState('negotiation');
  const [reopenReason, setReopenReason] = useState('');
  const [orderTarget, setOrderTarget] = useState<any | null>(null);
  const [orderBillingPlan, setOrderBillingPlan] = useState('100_advance');
  const [orderNotes, setOrderNotes] = useState('');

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

  const board = useQuery({
    queryKey: ['opportunities', 'board'],
    queryFn: () => api<{ data: { stages: { stage: string; items: any[]; value: number }[] } }>('/opportunities/board'),
    enabled: view === 'kanban',
  });

  const table = useQuery({
    queryKey: ['opportunities', 'table', isMine],
    queryFn: () =>
      api<{ data: any[]; meta: any }>(
        `/opportunities${qs({ pageSize: 50, sort: 'amount', dir: 'desc', ...(isMine ? { mine: '1' } : {}) })}`,
      ),
    enabled: view === 'list',
  });

  const move = useMutation({
    mutationFn: ({ id, stage, lostReason: reason }: { id: string; stage: string; lostReason?: string }) =>
      api(`/opportunities/${id}/stage`, { method: 'PATCH', body: { stage, ...(reason ? { lostReason: reason } : {}) } }),
    onSuccess: (res: any, vars) => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['accounts'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
      if (selected?.id === vars.id) {
        setSelected((prev: any) => (prev ? { ...prev, ...(res?.data ?? {}), stage: vars.stage } : prev));
      }
      setLostTarget(null);
      setLostReason('');
      if (res?.data?.customer_created && res?.data?.created_account?.legal_name) {
        push(`Deal won — customer "${res.data.created_account.legal_name}" created`);
      } else {
        push('Stage updated');
      }
    },
    onError: (e: any) => push(e.message, 'error'),
  });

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
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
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

  const stages = (board.data?.data?.stages ?? []).map((col) => {
    if (!isMine || !me?.user?.id) return col;
    const filtered = col.items.filter((o) => o.owner_id === me.user.id);
    return {
      ...col,
      items: filtered,
      value: filtered.reduce((s, o) => s + Number(o.amount || 0), 0),
    };
  });

  const visibleStages = mobileStage === 'all' ? stages : stages.filter((s) => s.stage === mobileStage);
  const total = stages.reduce((s, c) => s + c.value, 0);
  const featuredId = stages.find((s) => s.stage === 'negotiation')?.items?.[0]?.id ?? null;
  const listRows = table.data?.data ?? [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{isMine ? 'My Opportunities' : 'Pipeline'}</h1>
          <p className="page-sub">
            {view === 'kanban'
              ? `${inrShort(total)} ${isMine ? 'assigned to you ' : ''}in flight across four stages.`
              : 'Every deal with value, stage and next step.'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isMine ? (
            <Link to="/opportunities" className="btn btn-sm">All Pipeline</Link>
          ) : (
            <Link to="/opportunities?mine=1" className="btn btn-sm">My Opportunities</Link>
          )}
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
            {/* Mobile stage quick selector */}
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
                All ({stages.reduce((s, c) => s + c.items.length, 0)})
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
                  {STAGE_LABEL[col.stage] ?? titleCase(col.stage)} ({col.items.length})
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
                    if (dragId) move.mutate({ id: dragId, stage: col.stage });
                    setDragId(null);
                    setDragOver(null);
                  }}
                >
                  <div className="flex items-center justify-between px-1 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[15.5px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                        {STAGE_LABEL[col.stage] ?? titleCase(col.stage)}
                      </span>
                      <span className="kanban-stage-count">{col.items.length}</span>
                    </div>
                    <span className="text-[12px] muted mono">{inrShort(col.value)}</span>
                  </div>
                  {col.items.map((o) => {
                    const isFeatured = o.id === featuredId;
                    return (
                      <div
                        key={o.id}
                        className={`kanban-card ${isFeatured ? 'featured' : ''}`}
                        draggable
                        onDragStart={() => setDragId(o.id)}
                        onDragEnd={() => setDragId(null)}
                        onClick={() => { setSelected(o); setDrawerOpen(true); }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={isFeatured ? 'kanban-tag kanban-tag-dark' : (STAGE_TAG[col.stage] ?? 'kanban-tag kanban-tag-sky')}>
                            {isFeatured ? 'Priority' : titleCase(col.stage)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {can('opportunities:write') ? (
                              <select
                                aria-label={`Move ${o.name} stage`}
                                className="md:hidden h-7 px-2 rounded-lg text-[11px] font-medium"
                                style={{ background: 'var(--surface-3)', border: '1px solid var(--line)', color: 'var(--ink)' }}
                                value={o.stage}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  const next = e.target.value;
                                  if (next && next !== o.stage) move.mutate({ id: o.id, stage: next });
                                }}
                              >
                                {['qualification', 'discovery', 'proposal', 'negotiation'].map((st) => (
                                  <option key={st} value={st}>{STAGE_LABEL[st]}</option>
                                ))}
                              </select>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon btn-sm"
                              style={{ width: 26, height: 26 }}
                              onClick={(e) => { e.stopPropagation(); setSelected(o); setDrawerOpen(true); }}
                              aria-label={`Open ${o.name}`}
                            >
                              <MoreHorizontal size={15} />
                            </button>
                          </div>
                        </div>

                        <div className="mt-3 text-[15px] font-semibold leading-snug tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                          {o.account_name ?? o.prospect_name ?? o.name}
                        </div>
                        <p className="mt-1 text-[12.5px] leading-relaxed line-clamp-2" style={{ color: isFeatured ? 'var(--ink)' : 'var(--ink-soft)' }}>
                          {o.name} · {o.next_step ?? `${o.probability}% win probability`}
                        </p>

                        <div className="mt-3 flex items-center gap-2.5">
                          <Avatar name={o.owner_name ?? 'Unassigned'} size={28} />
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold truncate">{o.owner_name ?? 'Unassigned'}</div>
                            <div className="text-[11px] muted mono">{inrShort(o.amount)}</div>
                          </div>
                        </div>

                        <div className="mt-3 pt-2.5 flex items-center justify-between text-[11.5px] muted" style={{ borderTop: '1px solid color-mix(in srgb, var(--line) 80%, transparent)' }}>
                          <span className="inline-flex items-center gap-1.5 mono">
                            <Calendar size={12} /> {fmtDate(o.expected_close_on ?? o.created_at)}
                          </span>
                          <span className="inline-flex items-center gap-2.5 mono">
                            <span className="inline-flex items-center gap-1"><Paperclip size={11} /> {Math.max(1, o.product_interest?.length ?? 1)}</span>
                            <span className="inline-flex items-center gap-1"><MessageSquare size={11} /> {Math.max(1, Math.round((o.probability ?? 20) / 15))}</span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {!col.items.length ? (
                    <div className="card text-[12px] muted text-center py-6">No deals in {STAGE_LABEL[col.stage] ?? col.stage}</div>
                  ) : null}
                </div>
              ))}
            </div>
          </>
        )
      ) : (
        <div className="card">
          <div className="hidden md:block">
            <DataTable
              columns={RESOURCES.opportunities.columns}
              rows={listRows}
              loading={table.isLoading}
              onRowClick={(row) => { setSelected(row); setDrawerOpen(true); }}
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
              listRows.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => { setSelected(o); setDrawerOpen(true); }}
                  className="w-full text-left p-3.5 transition-colors hover:bg-black/5 block"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--ink)' }}>{o.name}</div>
                      <div className="text-[12px] muted truncate mt-0.5">
                        {o.account_name ?? o.prospect_name ?? 'Prospect (no customer yet)'} · {o.owner_name ?? 'Unassigned'}
                      </div>
                    </div>
                    <Badge value={o.stage} />
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px]">
                    <span className="font-semibold mono" style={{ color: 'var(--ink)' }}>{inr(o.amount)}</span>
                    <span className="muted mono">
                      {o.probability ?? 0}% · {fmtDate(o.expected_close_on ?? o.created_at)}
                    </span>
                  </div>
                  {o.next_step ? (
                    <div className="mt-1.5 text-[11.5px] muted truncate">Next: {o.next_step}</div>
                  ) : null}
                </button>
              ))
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
                return (
                <div className="card card-pad space-y-3" style={{ background: 'var(--surface-3)' }}>
                  {isClosedDeal ? (
                    <div
                      className="rounded-xl px-3 py-2.5 text-[12px] flex items-center justify-between gap-2 flex-wrap"
                      style={{ background: 'var(--warning-soft)', color: 'var(--ink)' }}
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Lock size={13} /> Closed ({titleCase(selected.stage)}) deals are locked against stage edits.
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
                    <div className="text-[12px] uppercase tracking-wider muted mb-2">Move stage</div>
                    <div className="flex flex-wrap gap-1.5">
                      {['qualification', 'discovery', 'proposal', 'negotiation', 'won', 'lost'].map((s) => (
                        <button
                          key={s}
                          className="btn btn-sm"
                          disabled={selected.stage === s || isClosedDeal || !can('opportunities:write')}
                          title={isClosedDeal ? 'Closed deals must be reopened first' : undefined}
                          onClick={() => {
                            if (s === 'lost') {
                              setLostTarget({ id: selected.id, name: selected.name });
                              setLostReason('');
                            } else {
                              move.mutate({ id: selected.id, stage: s });
                            }
                          }}
                        >
                          {titleCase(s)}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 flex items-center gap-2 text-[12px] muted">
                      Current <Badge value={selected.stage} /> · {inr(selected.amount)} · {selected.probability}% probability
                    </div>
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
                        'Customer account will be created automatically when a quotation is submitted or this deal is marked Won.'
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {selected.stage === 'won' && can('orders:write') ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm whitespace-nowrap"
                          onClick={() => {
                            setOrderTarget(selected);
                            setOrderBillingPlan('100_advance');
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

      <Modal
        open={Boolean(lostTarget)}
        title={lostTarget?.name ? `Mark "${lostTarget.name}" as lost` : 'Mark opportunity as lost'}
        onClose={() => !move.isPending && setLostTarget(null)}
        width={420}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={move.isPending} onClick={() => setLostTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={!lostReason.trim() || move.isPending}
              onClick={() => lostTarget && move.mutate({ id: lostTarget.id, stage: 'lost', lostReason: lostReason.trim() })}
            >
              {move.isPending ? 'Saving…' : 'Mark as lost'}
            </button>
          </>
        }
      >
        <div>
          <label className="label">Lost reason (mandatory)</label>
          <textarea
            className="textarea"
            rows={3}
            value={lostReason}
            onChange={(e) => setLostReason(e.target.value)}
            placeholder="e.g. Budget frozen, went with incumbent vendor, pricing mismatch…"
            autoFocus
          />
        </div>
      </Modal>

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
              {['qualification', 'discovery', 'proposal', 'negotiation'].map((st) => (
                <option key={st} value={st}>{STAGE_LABEL[st]}</option>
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
            Converts this won deal ({inr(orderTarget?.amount ?? 0)}) into a confirmed Sales Order. If an approved quotation is linked, order value & link will carry forward automatically.
          </p>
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
