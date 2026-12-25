import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, CheckCircle2, ClipboardCheck, Cpu,
  FileSpreadsheet, FolderKanban, ShieldAlert, TrendingUp, Wrench,
} from 'lucide-react';
import { api } from '@/lib/api';
import { inrShort } from '@/lib/format';
import { Spinner } from '@/components/ui/Primitives';

export default function EdgetechDashboard() {
  const { data, isLoading } = useQuery({
    queryKey: ['edgetech-dashboard'],
    queryFn: () => api<{ data: any }>('/edgetech/dashboard'),
  });

  if (isLoading) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center">
        <Spinner label="Loading Edgetech Air Systems control tower…" />
      </div>
    );
  }

  const d = data?.data;
  const k = d?.kpis ?? {};
  const ai = d?.ai_intelligence ?? {};
  const zones: any[] = d?.zone_performance ?? [];
  const flow: string[] = d?.mandatory_process_flow ?? [];

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div
        className="rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
        style={{ background: 'var(--hero-gradient)', color: 'var(--on-hero)', boxShadow: 'var(--hero-shadow)' }}
      >
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] opacity-85 font-semibold">
            Edgetech Air Systems · Dedicated Enterprise Process
          </div>
          <h1 className="text-2xl font-bold mt-1 tracking-tight">
            National Sales & AI Project Intelligence
          </h1>
          <p className="text-sm opacity-90 mt-1 max-w-2xl">
            Centralized cross-zone project ownership, AI BOQ fingerprinting, duplicate verification, and mandatory quotation release governance.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          <Link
            to="/edgetech/boq-intelligence"
            className="px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2"
            style={{ background: 'var(--hero-icon-bg)', color: 'var(--hero-icon-fg)' }}
          >
            <Cpu size={15} />
            AI BOQ Intelligence
          </Link>
          <Link
            to="/edgetech/projects"
            className="px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 border border-white/30 bg-white/10 text-white"
          >
            <FolderKanban size={15} />
            Central Projects
          </Link>
        </div>
      </div>

      {/* Mandatory Process Strip */}
      <div className="card p-4 overflow-x-auto">
        <div className="text-[11px] font-semibold uppercase tracking-wider muted mb-3">
          Mandatory Edgetech Sales Lifecycle
        </div>
        <div className="flex items-center gap-1.5 min-w-max">
          {flow.map((step, i) => (
            <div key={step} className="flex items-center gap-1.5">
              <span
                className="px-2.5 py-1 rounded-lg text-[11.5px] font-semibold whitespace-nowrap"
                style={{
                  background: step === 'AI Analysis' || step === 'Duplicate Verification' ? 'var(--brand-soft)' : 'var(--surface-3)',
                  color: step === 'AI Analysis' || step === 'Duplicate Verification' ? 'var(--brand)' : 'var(--ink-soft)',
                }}
              >
                {i + 1}. {step}
              </span>
              {i < flow.length - 1 ? <ArrowRight size={12} className="muted shrink-0" /> : null}
            </div>
          ))}
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium muted">Sales Pipeline</span>
            <TrendingUp size={16} style={{ color: 'var(--brand)' }} />
          </div>
          <div className="text-2xl font-bold mt-2">{inrShort(k.pipeline_value ?? 0)}</div>
          <div className="text-[11.5px] muted mt-1">
            {k.active_opportunities ?? 0} active · Weighted {inrShort(k.weighted_pipeline ?? 0)}
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium muted">Annual Target Achievement</span>
            <CheckCircle2 size={16} style={{ color: 'var(--success)' }} />
          </div>
          <div className="text-2xl font-bold mt-2">{k.target_achievement_pct ?? 0}%</div>
          <div className="text-[11.5px] muted mt-1">
            {inrShort(k.total_achieved ?? 0)} / {inrShort(k.total_target ?? 0)}
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium muted">Duplicate Alerts Pending</span>
            <ShieldAlert size={16} style={{ color: 'var(--warning)' }} />
          </div>
          <div className="text-2xl font-bold mt-2" style={{ color: (ai.pending_verification ?? 0) > 0 ? 'var(--warning)' : 'var(--ink)' }}>
            {ai.pending_verification ?? 0}
          </div>
          <div className="text-[11.5px] muted mt-1">
            {ai.cross_zone_alerts ?? 0} cross-zone matches flagged
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium muted">Orders & After-Sales</span>
            <Wrench size={16} style={{ color: 'var(--accent-sky-strong)' }} />
          </div>
          <div className="text-2xl font-bold mt-2">{inrShort(k.order_booking ?? 0)}</div>
          <div className="text-[11.5px] muted mt-1">
            {k.open_service_tickets ?? 0} tickets · {k.amc_renewals_due ?? 0} AMC due
          </div>
        </div>
      </div>

      {/* Main Two-Column Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Zone Performance */}
        <div className="card p-5 lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-[15px] font-bold">Zone-Wise Annual Target Achievement</h2>
              <p className="text-[12px] muted">Centralized view across all 5 Edgetech sales zones</p>
            </div>
            <Link to="/edgetech/operations?tab=targets" className="text-[12px] font-semibold" style={{ color: 'var(--brand)' }}>
              View Credits →
            </Link>
          </div>
          <div className="space-y-4">
            {zones.map((z) => (
              <div key={z.zone_code}>
                <div className="flex items-center justify-between text-[13px] mb-1.5">
                  <span className="font-semibold">{z.zone_name}</span>
                  <span className="font-mono text-[12px]">
                    {inrShort(z.achieved_amount)} / {inrShort(z.target_amount)}{' '}
                    <span className="font-bold ml-1.5" style={{ color: z.pct >= 75 ? 'var(--success)' : z.pct >= 55 ? 'var(--brand)' : 'var(--warning)' }}>
                      {z.pct}%
                    </span>
                  </span>
                </div>
                <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, z.pct)}%`,
                      background: z.pct >= 75 ? 'var(--success)' : z.pct >= 55 ? 'var(--brand)' : 'var(--warning)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* AI Project Intelligence Card */}
        <div className="card p-5 lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-[15px] font-bold">AI Project Intelligence</h2>
                <p className="text-[12px] muted">BOQ fingerprinting & duplicate prevention</p>
              </div>
              <FileSpreadsheet size={18} style={{ color: 'var(--brand)' }} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <div className="text-[11px] muted uppercase tracking-wide">BOQs Uploaded</div>
                <div className="text-xl font-bold mt-1">{ai.boqs_uploaded ?? 0}</div>
              </div>
              <div className="rounded-xl p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <div className="text-[11px] muted uppercase tracking-wide">AI Processed</div>
                <div className="text-xl font-bold mt-1">{ai.boqs_processed ?? 0}</div>
              </div>
              <div className="rounded-xl p-3" style={{ background: 'var(--warning-soft)' }}>
                <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--warning)' }}>Pending Review</div>
                <div className="text-xl font-bold mt-1" style={{ color: 'var(--warning)' }}>{ai.pending_verification ?? 0}</div>
              </div>
              <div className="rounded-xl p-3" style={{ background: 'var(--success-soft)' }}>
                <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--success)' }}>Confirmed Dups</div>
                <div className="text-xl font-bold mt-1" style={{ color: 'var(--success)' }}>{ai.confirmed_duplicates ?? 0}</div>
              </div>
            </div>
            {(k.erp_failed_logs ?? 0) > 0 ? (
              <div
                className="mt-4 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-[12px]"
                style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                <span className="flex items-center gap-2 font-medium">
                  <AlertTriangle size={14} /> {k.erp_failed_logs} ERP sync transaction requires retry
                </span>
                <Link to="/edgetech/operations?tab=erp" className="font-bold underline">Retry</Link>
              </div>
            ) : null}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <Link to="/edgetech/commercial" className="btn btn-secondary btn-sm justify-center">
              <ClipboardCheck size={14} /> Commercial Gate
            </Link>
            <Link to="/edgetech/boq-intelligence" className="btn btn-primary btn-sm justify-center">
              Review Matches
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
