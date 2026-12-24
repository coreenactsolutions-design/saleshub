import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Filter } from 'lucide-react';
import { api } from '@/lib/api';
import { inrShort } from '@/lib/format';
import { Spinner } from '@/components/ui/Primitives';

const ZONES = ['', 'NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT'];

export function DrillDownDashboardCards() {
  const [zone, setZone] = useState('');
  const [owner, setOwner] = useState('');

  const params = new URLSearchParams();
  if (zone) params.set('zone', zone);
  if (owner.trim()) params.set('owner', owner.trim());

  const { data: res, isLoading } = useQuery({
    queryKey: ['pf-dashboard-cards', zone, owner],
    queryFn: () => api<{ data: { cards: any[] } }>(`/project-flow/workspace/dashboard-cards?${params.toString()}`),
  });

  const cards = res?.data?.cards ?? [];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-[15px] font-semibold">Live Transaction Control Board</h2>
          <p className="text-[12px] muted">Every card is linked to real transaction records — click any card to drill down into its queue or workspace.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Filter size={13} className="muted" />
          <select className="input input-sm" value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Filter by zone">
            {ZONES.map((z) => <option key={z || 'all'} value={z}>{z ? `${z} Zone` : 'All Zones'}</option>)}
          </select>
          <input
            className="input input-sm w-[170px]"
            placeholder="Filter by owner…"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
          />
        </div>
      </div>

      {isLoading ? (
        <div className="py-6"><Spinner label="Refreshing live cards…" /></div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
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
                className="card p-3.5 group hover:shadow-md transition-all flex flex-col justify-between min-h-[96px]"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11.5px] font-medium muted leading-snug">{c.label}</span>
                  <ArrowUpRight size={13} className="muted opacity-60 group-hover:opacity-100 shrink-0" />
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span className="text-[22px] font-bold leading-none" style={{ color: accent }}>{c.value}</span>
                  {c.amount ? <span className="text-[12px] font-semibold muted">{inrShort(c.amount)}</span> : null}
                </div>
                <div className="text-[11px] muted mt-1.5 truncate">{c.sub}</div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
