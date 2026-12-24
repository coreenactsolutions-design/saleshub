import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { Spinner } from '@/components/ui/Primitives';

export default function EdgetechAcceptanceTracker() {
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['edgetech-acceptance-test'],
    queryFn: () => api<{ data: { passed: number; total: number; counts: Record<string, number>; steps: any[] } }>('/edgetech/acceptance-test'),
  });

  if (isLoading) {
    return (
      <div className="p-10 flex items-center justify-center">
        <Spinner label="Running live 32-step acceptance check…" />
      </div>
    );
  }

  const res = data?.data;
  const steps = res?.steps ?? [];
  const counts = res?.counts ?? {};
  const pct = res?.total ? Math.round((res.passed / res.total) * 100) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">Section 40 · 32-Step End-to-End Acceptance Tracker</h1>
          <p className="text-[13px] muted">
            Live database verification of the complete Edgetech HVAC lifecycle — Ajay Sharma (EAST) ↔ Sachin Sharma (NORTH) duplicate BOQ through D365 BC CRONUS Sandbox, invoicing, payment collection, warranty, and AMC.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /> Re-Run Live Check
        </button>
      </div>

      {/* Overall score banner */}
      <div className="card p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
            <ShieldCheck size={24} />
          </div>
          <div>
            <div className="text-[18px] font-bold">
              {res?.passed ?? 0} / {res?.total ?? 32} Steps Verified ({pct}%)
            </div>
            <div className="text-[12.5px] muted">
              Backed by live Edgetech (`EDG`) PostgreSQL/PGlite records — zero mocked pass states.
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-[11.5px]">
          <span className="badge">{counts.users ?? 0} Users</span>
          <span className="badge">{counts.zones ?? 0} Zones</span>
          <span className="badge">{counts.projects ?? 0} Projects</span>
          <span className="badge">{counts.boqs ?? 0} BOQs</span>
          <span className="badge">{counts.boq_lines ?? 0} BOQ Lines</span>
          <span className="badge">{counts.quotations ?? 0} Quotes</span>
          <span className="badge">{counts.sos ?? 0} SOs</span>
          <span className="badge">{counts.receipts ?? 0} Receipts</span>
        </div>
      </div>

      {/* 32-step grid */}
      <div className="card overflow-x-auto">
        <table className="table w-full text-[13px]">
          <thead>
            <tr>
              <th style={{ width: 64 }}>Step</th>
              <th>End-to-End Acceptance Criterion</th>
              <th>Live DB Reference</th>
              <th style={{ width: 120 }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((s) => (
              <tr key={s.step}>
                <td className="font-mono font-semibold">#{String(s.step).padStart(2, '0')}</td>
                <td className="font-medium">{s.title}</td>
                <td className="text-[12px] muted font-mono">{s.ref}</td>
                <td>
                  <span
                    className="badge"
                    style={{
                      background: s.pass ? 'var(--success-soft)' : 'var(--danger-soft)',
                      color: s.pass ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {s.pass ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                    {s.pass ? 'PASS' : 'PENDING'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
