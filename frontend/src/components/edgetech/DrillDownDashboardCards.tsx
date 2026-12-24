import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Filter, RotateCcw, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { inrShort, num } from '@/lib/format';
import { Spinner } from '@/components/ui/Primitives';

const ZONES = ['', 'NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT'];

export function DrillDownDashboardCards({
  zone: controlledZone,
  onZoneChange,
}: {
  zone?: string;
  onZoneChange?: (next: string) => void;
} = {}) {
  const [internalZone, setInternalZone] = useState('');
  const [owner, setOwner] = useState('');

  const zone = controlledZone !== undefined ? controlledZone : internalZone;
  const setZone = (next: string) => {
    if (onZoneChange) onZoneChange(next);
    else setInternalZone(next);
  };

  const params = new URLSearchParams();
  if (zone) params.set('zone', zone);
  if (owner.trim()) params.set('owner', owner.trim());

  const { data: res, isLoading } = useQuery({
    queryKey: ['pf-dashboard-cards', zone, owner],
    queryFn: () => api<{ data: { cards: any[] } }>(`/project-flow/workspace/dashboard-cards?${params.toString()}`),
  });

  const cards = res?.data?.cards ?? [];
  const hasFilter = Boolean(zone || owner.trim());

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-[16px] font-bold tracking-tight">Live Transaction Control Board</h2>
          <p className="text-[12.5px] muted">
            Real-time counts linked to Edgetech records. Click any card to drill straight into its queue.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 muted" />
            <input
              className="input h-8 pl-8 pr-3 text-[12.5px] w-[170px]"
              placeholder="Filter by owner…"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              aria-label="Filter cards by owner"
            />
          </div>
          <div
            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[9px]"
            style={{ border: '1px solid var(--line-strong)', background: 'var(--surface)' }}
          >
            <Filter size={12.5} className="muted" />
            <select
              className="bg-transparent text-[12.5px] font-semibold outline-none cursor-pointer"
              style={{ color: 'var(--ink)' }}
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              aria-label="Filter cards by zone"
            >
              {ZONES.map((z) => (
                <option key={z || 'all'} value={z}>{z ? `${z} Zone` : 'All Zones'}</option>
              ))}
            </select>
          </div>
          {hasFilter ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm whitespace-nowrap shrink-0"
              onClick={() => { setZone(''); setOwner(''); }}
            >
              <RotateCcw size={12.5} /> Reset
            </button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <div className="card py-8 flex justify-center">
          <Spinner label="Refreshing live transaction cards…" />
        </div>
      ) : cards.length === 0 ? (
        <div className="card empty">
          <div className="font-semibold text-[14px]" style={{ color: 'var(--ink)' }}>No matching metrics</div>
          <p className="text-[12.5px] muted mt-1">Adjust the zone or owner filter to see live counts.</p>
          {hasFilter ? (
            <button type="button" className="btn btn-sm mt-3" onClick={() => { setZone(''); setOwner(''); }}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 alt-cards">
          {cards.map((c) => {
            const accent =
              c.tone === 'danger' ? 'var(--danger)' :
              c.tone === 'warning' ? 'var(--warning)' :
              c.tone === 'success' ? 'var(--success)' :
              c.tone === 'brand' ? 'var(--brand)' :
              'var(--ink)';
            return (
              <Link
                key={c.key}
                to={c.to}
                className="card card-hover p-4 group flex flex-col justify-between min-h-[100px]"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[12px] font-medium muted leading-snug">{c.label}</span>
                  <ArrowUpRight size={14} className="muted opacity-55 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
                </div>
                <div className="mt-2.5 flex items-baseline justify-between gap-2">
                  <span className="text-[24px] font-bold tracking-tight leading-none mono" style={{ color: accent }}>
                    {typeof c.value === 'number' ? num(c.value) : c.value}
                  </span>
                  {c.amount ? (
                    <span className="text-[12px] font-semibold mono" style={{ color: 'var(--ink-soft)' }}>
                      {inrShort(c.amount)}
                    </span>
                  ) : null}
                </div>
                <div className="text-[11.5px] muted mt-2 truncate">{c.sub}</div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
