import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight, ArrowRightLeft, Ban, Calendar, Columns3, FileSpreadsheet, History,
  LayoutList, MoreHorizontal, Plus, Sparkles, UserCheck, Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { DataTable } from '@/components/crud/DataTable';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { LeadBulkUploadModal } from '@/components/crm/LeadBulkUploadModal';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';
import { EntityIntelligencePanel } from '@/components/ai/EntityIntelligencePanel';
import { Avatar, Badge, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, fmtDateTime, inr, inrShort, titleCase } from '@/lib/format';

const LEAD_STAGES = [
  { key: 'new', label: 'New', tag: 'kanban-tag kanban-tag-lime' },
  { key: 'assigned', label: 'Assigned', tag: 'kanban-tag kanban-tag-sky' },
  { key: 'contacted', label: 'Contacted', tag: 'kanban-tag kanban-tag-amber' },
  { key: 'qualified', label: 'Qualified', tag: 'kanban-tag kanban-tag-dark' },
  { key: 'converted', label: 'Converted', tag: 'kanban-tag kanban-tag-lime' },
] as const;

function LeadActions({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [drawerTab, setDrawerTab] = useState<'actions' | 'intelligence' | 'timeline' | 'history'>('actions');
  const [reason, setReason] = useState('');
  const [owner, setOwner] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [reassignOpenTasks, setReassignOpenTasks] = useState(true);

  const { data: team } = useQuery({
    queryKey: ['ref', 'team'],
    queryFn: () => api<{ data: any[] }>('/team'),
  });

  const { data: historyRes } = useQuery({
    queryKey: ['lead-history', record.id],
    enabled: drawerTab === 'history',
    queryFn: () => api<{ data: { history: any[]; assignments: any[]; transfers: any[] } }>(`/leads/${record.id}/assignment-history`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['leads'] });
    qc.invalidateQueries({ queryKey: ['lead-history', record.id] });
    qc.invalidateQueries({ queryKey: ['record-timeline', 'leads', record.id] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const convert = useMutation({
    mutationFn: () => api(`/leads/${record.id}/convert`, { method: 'POST', body: {} }),
    onSuccess: () => {
      refresh();
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      push('Lead converted — contact and opportunity created (customer auto-creates on quotation submission or deal win)');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const disqualify = useMutation({
    mutationFn: () => api(`/leads/${record.id}/disqualify`, { method: 'POST', body: { reason } }),
    onSuccess: () => { refresh(); push('Lead disqualified'); setReason(''); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const assign = useMutation({
    mutationFn: () => api(`/leads/${record.id}/assign`, { method: 'POST', body: { ownerId: owner } }),
    onSuccess: () => { refresh(); push('Lead assigned & ownership history recorded'); setOwner(''); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const transfer = useMutation({
    mutationFn: () =>
      api(`/leads/${record.id}/transfer`, {
        method: 'POST',
        body: {
          toOwnerId: transferTo,
          reason: transferReason,
          reassignOpenTasks,
        },
      }),
    onSuccess: (res: any) => {
      refresh();
      const status = res?.data?.status;
      if (status === 'pending') {
        push('Transfer request submitted for manager approval', 'info');
      } else {
        const moved = res?.data?.tasksReassigned ?? 0;
        push(`Lead transferred (${moved} open follow-up task(s) reassigned; historical activities preserved)`);
      }
      setTransferTo('');
      setTransferReason('');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const closed = ['converted', 'disqualified'].includes(record.status);
  const ownershipHistory = historyRes?.data?.history ?? [];

  return (
    <div className="space-y-3">
      <div className="tabs">
        <button type="button" className={`tab ${drawerTab === 'actions' ? 'active' : ''}`} onClick={() => setDrawerTab('actions')}>
          Actions & Transfer
        </button>
        {can('ai:read') ? (
          <button type="button" className={`tab ${drawerTab === 'intelligence' ? 'active' : ''}`} onClick={() => setDrawerTab('intelligence')}>
            <Sparkles size={12} className="inline mr-1" /> AI Intelligence
          </button>
        ) : null}
        <button type="button" className={`tab ${drawerTab === 'timeline' ? 'active' : ''}`} onClick={() => setDrawerTab('timeline')}>
          Timeline
        </button>
        <button type="button" className={`tab ${drawerTab === 'history' ? 'active' : ''}`} onClick={() => setDrawerTab('history')}>
          <History size={12} className="inline mr-1" /> Ownership History
        </button>
      </div>

      {drawerTab === 'actions' ? (
        <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
          <div className="text-[12px] uppercase tracking-wider muted mb-3">Lead actions</div>

          {closed ? (
            <div className="text-[13px] muted">
              {record.status === 'converted'
                ? 'This lead is converted. Contact and opportunity are linked; the customer account is created automatically when a quotation is submitted or the deal is won.'
                : `Disqualified: ${record.disqualify_reason ?? 'no reason recorded'}`}
            </div>
          ) : (
            <div className="space-y-4">
              {can('leads:write') ? (
                <div>
                  <button className="btn btn-primary btn-sm w-full" onClick={() => convert.mutate()} disabled={convert.isPending}>
                    <ArrowRightLeft size={14} /> {convert.isPending ? 'Converting…' : 'Convert to opportunity'}
                  </button>
                  <div className="hint">
                    Product interest: {(record.product_interest ?? []).length
                      ? record.product_interest.join(', ')
                      : 'none captured — add at least one product before converting.'}
                  </div>
                </div>
              ) : null}

              {can('leads:assign') ? (
                <div>
                  <label className="label">Assign owner</label>
                  <div className="flex gap-2">
                    <select className="select" value={owner} onChange={(e) => setOwner(e.target.value)}>
                      <option value="">Select a teammate…</option>
                      {(team?.data ?? []).map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} · {t.role_name}</option>
                      ))}
                    </select>
                    <button className="btn btn-sm" disabled={!owner || assign.isPending} onClick={() => assign.mutate()}>
                      <UserCheck size={14} /> Assign
                    </button>
                  </div>
                </div>
              ) : null}

              {can('leads:transfer') ? (
                <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
                  <div className="flex items-center justify-between">
                    <label className="label mb-0">Transfer lead ownership</label>
                    <Link to="/leads/transfer" className="text-[11px] font-medium" style={{ color: 'var(--brand)' }}>
                      Bulk transfer →
                    </Link>
                  </div>
                  <select className="select" value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
                    <option value="">Transfer to employee…</option>
                    {(team?.data ?? [])
                      .filter((t) => t.id !== record.owner_id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} · {t.role_name}</option>
                      ))}
                  </select>
                  <input
                    className="input"
                    placeholder="Transfer reason (mandatory, e.g. Territory change or leave coverage)"
                    value={transferReason}
                    onChange={(e) => setTransferReason(e.target.value)}
                  />
                  <label className="flex items-center gap-2 text-[12px] muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reassignOpenTasks}
                      onChange={(e) => setReassignOpenTasks(e.target.checked)}
                    />
                    Reassign open follow-up tasks (historical activities stay with original owner)
                  </label>
                  <button
                    className="btn btn-sm w-full"
                    disabled={!transferTo || transferReason.trim().length < 3 || transfer.isPending}
                    onClick={() => transfer.mutate()}
                  >
                    <ArrowLeftRight size={14} /> {transfer.isPending ? 'Transferring…' : 'Transfer lead'}
                  </button>
                </div>
              ) : null}

              {can('leads:write') ? (
                <div className="pt-3" style={{ borderTop: '1px solid var(--line)' }}>
                  <label className="label">Disqualify (reason is mandatory)</label>
                  <div className="flex gap-2">
                    <input
                      className="input"
                      placeholder="e.g. No budget this fiscal"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <button
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      disabled={reason.trim().length < 3 || disqualify.isPending}
                      onClick={() => disqualify.mutate()}
                    >
                      <Ban size={14} /> Disqualify
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {drawerTab === 'intelligence' ? (
        <EntityIntelligencePanel entityType="lead" entityId={record.id} />
      ) : null}

      {drawerTab === 'timeline' ? (
        <RecordTimeline entity="leads" recordId={record.id} compact />
      ) : null}

      {drawerTab === 'history' ? (
        <div className="card card-pad space-y-2.5" style={{ background: 'var(--surface-2)' }}>
          <div className="text-[12px] uppercase tracking-wider muted">Append-only ownership audit</div>
          {ownershipHistory.length === 0 ? (
            <div className="text-[12.5px] muted py-4 text-center">No ownership transitions recorded yet.</div>
          ) : (
            ownershipHistory.map((h: any) => (
              <div key={h.id} className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                <div className="flex items-center justify-between gap-2">
                  <Badge value={h.action} label={titleCase(h.action)} />
                  <span className="text-[11px] muted">{fmtDateTime(h.created_at)}</span>
                </div>
                <div className="text-[12.5px] font-medium mt-1">
                  {h.from_owner_name ?? 'Unassigned'} → {h.to_owner_name ?? 'Unassigned'}
                </div>
                {h.reason ? <div className="text-[11.5px] muted mt-0.5">{h.reason}</div> : null}
                <div className="text-[11px] muted mt-0.5">
                  By {h.actor_name ?? 'System'}{h.tasks_reassigned ? ` · ${h.tasks_reassigned} open task(s) moved` : ''}
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export default function Leads() {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [mobileStage, setMobileStage] = useState<string>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { id: routeLeadId } = useParams();
  const isMine = searchParams.get('mine') === '1';

  const moveStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api(`/leads/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
      push('Lead status updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not update lead status', 'error'),
  });

  return (
    <>
      <ResourcePage
        config={RESOURCES.leads}
        initialRecordId={routeLeadId}
        onCloseDeepLink={() => navigate(isMine ? '/leads?mine=1' : '/leads', { replace: true })}
        title={isMine ? 'My Leads' : undefined}
        subtitle={isMine ? 'Leads assigned to you, prioritised for qualification and follow-up.' : undefined}
        extraQuery={isMine ? { mine: '1' } : undefined}
        pageSize={view === 'kanban' ? 50 : 25}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isMine ? (
              <Link to="/leads" className="btn btn-sm">All Leads</Link>
            ) : (
              <Link to="/leads?mine=1" className="btn btn-sm">My Leads</Link>
            )}
            <div
              className="flex p-1 rounded-xl"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
              role="group"
              aria-label="Lead view mode"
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
            {can('leads:bulk_assign') || can('leads:assign') ? (
              <Link to="/leads/allocation" className="btn btn-sm">
                <Users size={14} /> Bulk Allocate
              </Link>
            ) : null}
            {can('leads:transfer') || can('leads:bulk_transfer') ? (
              <Link to="/leads/transfer" className="btn btn-sm">
                <ArrowLeftRight size={14} /> Lead Transfer
              </Link>
            ) : null}
            {can('leads:write') ? (
              <button className="btn btn-sm" onClick={() => setBulkOpen(true)}>
                <FileSpreadsheet size={14} /> Import Excel
              </button>
            ) : null}
          </div>
        }
        renderDrawerExtra={(record) => (record?.id ? <LeadActions record={record} /> : null)}
      >
        {(rows, helpers) => {
          if (view === 'list') {
            return (
              <>
                <div className="hidden md:block">
                  <DataTable
                    columns={RESOURCES.leads.columns}
                    rows={rows}
                    loading={helpers.loading}
                    onRowClick={helpers.onRowClick}
                    sort={helpers.sort}
                    dir={helpers.dir}
                    onSort={helpers.onSort}
                    emptyTitle={helpers.emptyTitle}
                    emptyBody={helpers.emptyBody}
                    emptyAction={
                      can('leads:write') ? (
                        <button className="btn btn-primary btn-sm" onClick={helpers.openCreate}>
                          <Plus size={14} /> New lead
                        </button>
                      ) : undefined
                    }
                  />
                </div>
                <div className="md:hidden divide-y" style={{ borderColor: 'var(--line)' }}>
                  {helpers.loading ? (
                    <Spinner />
                  ) : rows.length === 0 ? (
                    <div className="empty">
                      <div className="serif text-[18px]" style={{ color: 'var(--ink)' }}>{helpers.emptyTitle}</div>
                      <div className="mt-1 text-[13px]">{helpers.emptyBody}</div>
                    </div>
                  ) : (
                    rows.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => helpers.onRowClick(l)}
                        className="w-full text-left p-3.5 transition-colors hover:bg-black/5 block"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--ink)' }}>
                              {l.subject}
                            </div>
                            <div className="text-[12px] muted truncate mt-0.5">
                              {l.company_name ?? 'No company'} · {l.contact_name}
                            </div>
                          </div>
                          <Badge value={l.status} />
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px]">
                          <span className="font-semibold mono" style={{ color: 'var(--ink)' }}>
                            {inr(l.estimated_value)}
                          </span>
                          <span className="muted mono">
                            Score {l.score ?? 0} · {l.owner_name ?? 'Unassigned'}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] muted">
                          <span>{titleCase(l.source ?? 'website')}</span>
                          <span className="mono">{l.next_follow_up ? `Follow-up ${fmtDate(l.next_follow_up)}` : fmtDate(l.created_at)}</span>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </>
            );
          }

          if (helpers.loading) return <Spinner />;

          const stageList = rows.some((r) => r.status === 'disqualified')
            ? [...LEAD_STAGES, { key: 'disqualified', label: 'Disqualified', tag: 'kanban-tag kanban-tag-dark' } as const]
            : [...LEAD_STAGES];

          const columns = stageList.map((stage) => {
            const items = rows.filter((r) => (r.status || 'new') === stage.key);
            return {
              ...stage,
              items,
              value: items.reduce((s, l) => s + Number(l.estimated_value || 0), 0),
            };
          });
          const visibleColumns = mobileStage === 'all'
            ? columns
            : columns.filter((c) => c.key === mobileStage);

          return (
            <div className="p-3 sm:p-4">
              {/* Mobile stage quick selector */}
              <div className="md:hidden flex items-center gap-1.5 overflow-x-auto pb-3 [-webkit-overflow-scrolling:touch]">
                <button
                  type="button"
                  onClick={() => setMobileStage('all')}
                  className="px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                  style={{
                    background: mobileStage === 'all' ? 'var(--brand)' : 'var(--surface-2)',
                    color: mobileStage === 'all' ? '#ffffff' : 'var(--ink-soft)',
                    border: '1px solid var(--line)',
                  }}
                >
                  All ({columns.reduce((s, c) => s + c.items.length, 0)})
                </button>
                {columns.map((col) => (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => setMobileStage(col.key)}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                    style={{
                      background: mobileStage === col.key ? 'var(--brand)' : 'var(--surface-2)',
                      color: mobileStage === col.key ? '#ffffff' : 'var(--ink-soft)',
                      border: '1px solid var(--line)',
                    }}
                  >
                    {col.label} ({col.items.length})
                  </button>
                ))}
              </div>

              <div className={`kanban ${mobileStage !== 'all' ? 'kanban-single' : ''}`}>
                {visibleColumns.map((col) => {
                  const canDropStage = col.key !== 'converted' && col.key !== 'disqualified';
                  return (
                    <div
                      key={col.key}
                      className={`kanban-col ${dragOver === col.key && canDropStage ? 'drag-over' : ''}`}
                      onDragOver={(e) => {
                        if (!canDropStage) return;
                        e.preventDefault();
                        setDragOver(col.key);
                      }}
                      onDragLeave={() => setDragOver(null)}
                      onDrop={() => {
                        if (dragId && canDropStage) {
                          moveStatus.mutate({ id: dragId, status: col.key });
                        }
                        setDragId(null);
                        setDragOver(null);
                      }}
                    >
                      <div className="flex items-center justify-between px-1 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="text-[15.5px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                            {col.label}
                          </span>
                          <span className="kanban-stage-count">{col.items.length}</span>
                        </div>
                        <span className="text-[12px] muted mono">{inrShort(col.value)}</span>
                      </div>

                      {col.items.map((l) => {
                        const locked = ['converted', 'disqualified'].includes(l.status);
                        return (
                          <div
                            key={l.id}
                            className="kanban-card"
                            draggable={!locked && can('leads:write')}
                            onDragStart={() => setDragId(l.id)}
                            onDragEnd={() => setDragId(null)}
                            onClick={() => helpers.onRowClick(l)}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className={col.tag}>{col.label}</span>
                              <div className="flex items-center gap-1.5">
                                {can('leads:write') && !locked ? (
                                  <select
                                    aria-label={`Move ${l.subject} status`}
                                    className="md:hidden h-7 px-2 rounded-lg text-[11px] font-medium"
                                    style={{ background: 'var(--surface-3)', border: '1px solid var(--line)', color: 'var(--ink)' }}
                                    value={l.status}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      const next = e.target.value;
                                      if (next && next !== l.status) moveStatus.mutate({ id: l.id, status: next });
                                    }}
                                  >
                                    {LEAD_STAGES.filter((s) => s.key !== 'converted').map((st) => (
                                      <option key={st.key} value={st.key}>{st.label}</option>
                                    ))}
                                  </select>
                                ) : null}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-icon btn-sm"
                                  style={{ width: 26, height: 26 }}
                                  onClick={(e) => { e.stopPropagation(); helpers.onRowClick(l); }}
                                  aria-label={`Open ${l.subject}`}
                                >
                                  <MoreHorizontal size={15} />
                                </button>
                              </div>
                            </div>

                            <div className="mt-3 text-[15px] font-semibold leading-snug tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                              {l.subject}
                            </div>
                            <p className="mt-1 text-[12.5px] leading-relaxed line-clamp-2" style={{ color: 'var(--ink-soft)' }}>
                              {l.company_name ? `${l.company_name} · ` : ''}{l.contact_name}
                            </p>

                            <div className="mt-3 flex items-center gap-2.5">
                              <Avatar name={l.owner_name ?? 'Unassigned'} size={28} />
                              <div className="min-w-0">
                                <div className="text-[12.5px] font-semibold truncate">{l.owner_name ?? 'Unassigned'}</div>
                                <div className="text-[11px] muted mono">{inrShort(l.estimated_value)}</div>
                              </div>
                            </div>

                            <div className="mt-3 pt-2.5 flex items-center justify-between text-[11.5px] muted" style={{ borderTop: '1px solid color-mix(in srgb, var(--line) 80%, transparent)' }}>
                              <span className="inline-flex items-center gap-1.5 mono">
                                <Calendar size={12} /> {fmtDate(l.next_follow_up ?? l.created_at)}
                              </span>
                              <span className="mono font-medium">
                                Score {l.score ?? 0}
                              </span>
                            </div>
                          </div>
                        );
                      })}

                      {!col.items.length ? (
                        <div className="card text-[12px] muted text-center py-6">
                          {canDropStage ? `No leads in ${col.label}` : 'Converted leads appear here'}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }}
      </ResourcePage>
      <LeadBulkUploadModal open={bulkOpen} onClose={() => setBulkOpen(false)} />
    </>
  );
}
