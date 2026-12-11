import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Columns3, LayoutList, Plus } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { DataTable } from '@/components/crud/DataTable';
import { RecordDrawer } from '@/components/crud/RecordDrawer';
import { Badge, Spinner, useToast } from '@/components/ui/Primitives';
import { inr, inrShort, relative, titleCase } from '@/lib/format';

const STAGE_LABEL: Record<string, string> = {
  qualification: 'Qualification',
  discovery: 'Discovery',
  proposal: 'Proposal',
  negotiation: 'Negotiation',
};

export default function Opportunities() {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [view, setView] = useState<'board' | 'table'>('board');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const board = useQuery({
    queryKey: ['opportunities', 'board'],
    queryFn: () => api<{ data: { stages: { stage: string; items: any[]; value: number }[] } }>('/opportunities/board'),
    enabled: view === 'board',
  });

  const table = useQuery({
    queryKey: ['opportunities', 'table'],
    queryFn: () => api<{ data: any[]; meta: any }>(`/opportunities${qs({ pageSize: 50, sort: 'amount', dir: 'desc' })}`),
    enabled: view === 'table',
  });

  const move = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) =>
      api(`/opportunities/${id}/stage`, { method: 'PATCH', body: { stage } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      push('Stage updated');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const total = (board.data?.data?.stages ?? []).reduce((s, c) => s + c.value, 0);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Opportunities</h1>
          <p className="page-sub">
            {view === 'board' ? `${inrShort(total)} in flight across four stages — drag a card to move it.` : 'Every deal with value, stage and next step.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid var(--line-strong)' }}>
            <button
              className="btn btn-sm"
              style={{ borderRadius: 0, border: 'none', background: view === 'board' ? 'var(--brand-soft)' : 'transparent', color: view === 'board' ? 'var(--brand)' : undefined }}
              onClick={() => setView('board')}
            >
              <Columns3 size={14} /> Board
            </button>
            <button
              className="btn btn-sm"
              style={{ borderRadius: 0, border: 'none', background: view === 'table' ? 'var(--brand-soft)' : 'transparent', color: view === 'table' ? 'var(--brand)' : undefined }}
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
            {(board.data?.data?.stages ?? []).map((col) => (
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
                <div className="flex items-center justify-between px-1 pb-2">
                  <div className="text-[12.5px] font-semibold">{STAGE_LABEL[col.stage] ?? titleCase(col.stage)}</div>
                  <div className="text-[11.5px] muted mono">{inrShort(col.value)} · {col.items.length}</div>
                </div>
                {col.items.map((o) => (
                  <div
                    key={o.id}
                    className="kanban-card"
                    draggable
                    onDragStart={() => setDragId(o.id)}
                    onDragEnd={() => setDragId(null)}
                    onClick={() => { setSelected(o); setDrawerOpen(true); }}
                  >
                    <div className="text-[12.8px] font-medium leading-snug">{o.name}</div>
                    <div className="text-[11.5px] muted mt-0.5">{o.account_name}</div>
                    <div className="flex items-center justify-between mt-2.5">
                      <span className="text-[12.5px] font-semibold mono">{inrShort(o.amount)}</span>
                      <span className="text-[11px] muted">{o.probability}% · {o.owner_name?.split(' ')[0]}</span>
                    </div>
                    {o.expected_close_on ? (
                      <div className="text-[10.5px] muted mt-1">Close {relative(o.expected_close_on)}</div>
                    ) : null}
                  </div>
                ))}
                {!col.items.length ? (
                  <div className="text-[12px] muted text-center py-6">Drop a deal here</div>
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
        onClose={() => setDrawerOpen(false)}
        extra={
          selected?.id ? (
            <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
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
          ) : null
        }
      />
    </div>
  );
}
