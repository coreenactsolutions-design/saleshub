import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, RefreshCw, Search, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { num, pct } from '@/lib/format';
import { Spinner } from '@/components/ui/Primitives';

export default function EdgetechAcceptanceTracker() {
  const [filter, setFilter] = useState<'all' | 'pass' | 'pending'>('all');
  const [search, setSearch] = useState('');

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['edgetech-acceptance-test'],
    queryFn: () =>
      api<{ data: { passed: number; total: number; counts: Record<string, number>; steps: any[] } }>(
        '/edgetech/acceptance-test',
      ),
  });

  const res = data?.data;
  const steps = useMemo(() => res?.steps ?? [], [res?.steps]);
  const counts = res?.counts ?? {};
  const total = res?.total ?? 32;
  const passed = res?.passed ?? 0;
  const pending = Math.max(0, total - passed);
  const ratio = total ? (passed / total) * 100 : 0;

  const filteredSteps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return steps.filter((s) => {
      if (filter === 'pass' && !s.pass) return false;
      if (filter === 'pending' && s.pass) return false;
      if (!q) return true;
      return `${s.step} ${s.title} ${s.ref}`.toLowerCase().includes(q);
    });
  }, [steps, filter, search]);

  if (isLoading) {
    return (
      <div className="p-10 flex items-center justify-center">
        <Spinner label="Running live 32-step acceptance check…" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">32-Step End-to-End Acceptance Tracker</h1>
          <p className="text-[13px] muted">
            Live verification of the Edgetech HVAC lifecycle — Ajay Sharma (EAST) ↔ Sachin Sharma (NORTH) duplicate BOQ through D365 BC, invoicing, receipts, warranty, and AMC.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm whitespace-nowrap shrink-0" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /> Re-Run Check
        </button>
      </div>

      {/* Overall Score Card */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
              style={{
                background: pending === 0 ? 'var(--success-soft)' : 'var(--warning-soft)',
                color: pending === 0 ? 'var(--success)' : 'var(--warning)',
              }}
            >
              <ShieldCheck size={24} />
            </div>
            <div>
              <div className="text-[20px] font-bold tracking-tight mono">
                {num(passed)} / {num(total)} Verified ({pct(ratio, 0)})
              </div>
              <div className="text-[12.5px] muted">
                Evaluated directly against live Edgetech (`EDG`) database records.
              </div>
            </div>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-x-4 gap-y-2 text-center">
            {[
              { label: 'Users', v: counts.users },
              { label: 'Zones', v: counts.zones },
              { label: 'Projects', v: counts.projects },
              { label: 'BOQs', v: counts.boqs },
              { label: 'BOQ Lines', v: counts.boq_lines },
              { label: 'Quotes', v: counts.quotations },
              { label: 'SOs', v: counts.sos },
              { label: 'Receipts', v: counts.receipts },
            ].map((m) => (
              <div key={m.label}>
                <div className="text-[16px] font-bold mono leading-tight">{num(m.v ?? 0)}</div>
                <div className="text-[10.5px] muted whitespace-nowrap">{m.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="w-full h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}>
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${Math.min(100, ratio)}%`,
              background: pending === 0 ? 'var(--success)' : 'var(--brand)',
            }}
          />
        </div>
      </div>

      {/* Filter Toolbar + Table */}
      <div className="card overflow-hidden">
        <div
          className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex items-center gap-1.5">
            {[
              { key: 'all', label: `All (${num(total)})` },
              { key: 'pass', label: `Passed (${num(passed)})` },
              { key: 'pending', label: `Pending (${num(pending)})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                className={`btn btn-sm whitespace-nowrap shrink-0 ${filter === t.key ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setFilter(t.key as any)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
            <input
              className="input h-9 pl-9 pr-3 text-[13px] w-[240px]"
              placeholder="Search criteria or reference…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search acceptance steps"
            />
          </div>
        </div>

        {filteredSteps.length === 0 ? (
          <div className="empty">
            <div className="font-semibold text-[15px]" style={{ color: 'var(--ink)' }}>No matching steps</div>
            <p className="text-[12.5px] muted mt-1">Try switching the filter tab or clearing your search.</p>
          </div>
        ) : (
          <div className="table-wrap" style={{ borderRadius: 0 }}>
            <table className="data static">
              <thead>
                <tr>
                  <th style={{ width: 72 }}>Step</th>
                  <th>Acceptance Criterion</th>
                  <th>Live DB Reference</th>
                  <th className="num" style={{ width: 130 }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredSteps.map((s) => (
                  <tr key={s.step}>
                    <td className="mono font-semibold muted">#{String(s.step).padStart(2, '0')}</td>
                    <td className="font-medium text-[13px]">{s.title}</td>
                    <td className="text-[12px] muted mono">{s.ref}</td>
                    <td className="num whitespace-nowrap">
                      <span
                        className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold"
                        style={{ color: s.pass ? 'var(--success)' : 'var(--danger)' }}
                      >
                        {s.pass ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                        {s.pass ? 'Pass' : 'Pending'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
