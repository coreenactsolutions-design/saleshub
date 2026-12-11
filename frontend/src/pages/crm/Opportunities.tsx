import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Columns3, LayoutList, MessageSquare, MoreHorizontal, Paperclip, Plus, Sparkles } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { DataTable } from '@/components/crud/DataTable';
import { RecordDrawer } from '@/components/crud/RecordDrawer';
import { EntityIntelligencePanel } from '@/components/ai/EntityIntelligencePanel';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';
import { Avatar, Badge, Spinner, useToast } from '@/components/ui/Primitives';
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
  const isMine = searchParams.get('mine') === '1';

  const [view, setView] = useState<'board' | 'table'>('board');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'stage' | 'intelligence' | 'timeline'>('stage');
  const [selected, setSelected] = useState<any | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const board = useQuery({
    queryKey: ['opportunities', 'board'],
    queryFn: () => api<{ data: { stages: { stage: string; items: any[]; value: number }[] } }>('/opportunities/board'),
    enabled: view === 'board',
  });

  const table = useQuery({
    queryKey: ['opportunities', 'table', isMine],
    queryFn: () =>
      api<{ data: any[]; meta: any }>(
        `/opportunities${qs({ pageSize: 50, sort: 'amount', dir: 'desc', ...(isMine ? { mine: '1' } : {}) })}`,
      ),
    enabled: view === 'table',
  });

  const move = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) =>
      api(`/opportunities/${id}/stage`, { method: 'PATCH', body: { stage } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
      push('Stage updated');
    },
    onError: (e: any) => push(e.message, 'error'),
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

  const total = stages.reduce((s, c) => s + c.value, 0);
  const featuredId = stages.find((s) => s.stage === 'negotiation')?.items?.[0]?.id ?? null;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{isMine ? 'My Opportunities' : 'Pipeline'}</h1>
          <p className="page-sub">
            {view === 'board'
              ? `${inrShort(total)} ${isMine ? 'assigned to you ' : ''}in flight across four stages — drag a card to move it.`
              : 'Every deal with value, stage and next step.'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isMine ? (
            <Link to="/opportunities" className="btn btn-sm">All Pipeline</Link>
          ) : (
            <Link to="/opportunities?mine=1" className="btn btn-sm">My Opportunities</Link>
          )}
          <div className="flex p-1 rounded-xl" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <button
              className="btn btn-sm"
              style={{
                borderRadius: 8, border: 'none', height: 28,
                background: view === 'board' ? 'var(--brand)' : 'transparent',
                color: view === 'board' ? 'var(--surface)' : 'var(--ink-soft)',
              }}
              onClick={() => setView('board')}
            >
              <Columns3 size={14} /> Board
            </button>
            <button
              className="btn btn-sm"
              style={{
                borderRadius: 8, border: 'none', height: 28,
                background: view === 'table' ? 'var(--brand)' : 'transparent',
                color: view === 'table' ? 'var(--surface)' : 'var(--ink-soft)',
              }}
              onClick={() => setView('table')}
            >
              <LayoutList size={14} /> Table
            </button>
          </div>
          {can('opportunities:write') ? (
            <button className="btn btn-primary btn-sm" onClick={() => { setSelected(null); setDrawerOpen(true); }}>
              <Plus size={14} /> New opportunity
            </button>
          ) : null}
        </div>
      </div>

      {view === 'board' ? (
        board.isLoading ? <Spinner /> : (
          <div className="kanban">
            {stages.map((col) => (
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

                      <div className="mt-3 text-[15px] font-semibold leading-snug tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                        {o.account_name ?? o.name}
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
                  <div className="card text-[12px] muted text-center py-6">Drop a deal here</div>
                ) : null}
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="card">
          <DataTable
            columns={RESOURCES.opportunities.columns}
            rows={table.data?.data ?? []}
            loading={table.isLoading}
            onRowClick={(row) => { setSelected(row); setDrawerOpen(true); }}
          />
        </div>
      )}

      <RecordDrawer
        config={RESOURCES.opportunities}
        record={selected}
        open={drawerOpen}
        onClose={() => { setDrawerOpen(false); setDrawerTab('stage'); }}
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

              {drawerTab === 'stage' ? (
                <div className="card card-pad" style={{ background: 'var(--surface-3)' }}>
                  <div className="text-[12px] uppercase tracking-wider muted mb-2">Move stage</div>
                  <div className="flex flex-wrap gap-1.5">
                    {['qualification', 'discovery', 'proposal', 'negotiation', 'won', 'lost'].map((s) => (
                      <button
                        key={s}
                        className="btn btn-sm"
                        disabled={selected.stage === s || !can('opportunities:write')}
                        onClick={() => {
                          if (s === 'lost') {
                            const reason = prompt('Lost reason (mandatory)') ?? '';
                            if (!reason.trim()) return;
                            move.mutate({ id: selected.id, stage: s });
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
              ) : null}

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
    </div>
  );
}
