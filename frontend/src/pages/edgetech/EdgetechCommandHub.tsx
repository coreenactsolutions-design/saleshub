import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  GitCompare,
  Layers,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Wind,
} from 'lucide-react';
import { api } from '@/lib/api';
import { inrShort } from '@/lib/format';
import { Spinner } from '@/components/ui/Primitives';
import { DrillDownDashboardCards } from '@/components/edgetech/DrillDownDashboardCards';

export default function EdgetechCommandHub() {
  const [tab, setTab] = useState<'executive' | 'national' | 'ai'>('executive');
  const [roleView, setRoleView] = useState('vp_sales_ops');
  const { data, isLoading, error } = useQuery({
    queryKey: ['edgetech-dashboards'],
    queryFn: () => api<{ data: any }>('/edgetech/dashboards'),
  });
  const { data: roleRes } = useQuery({
    queryKey: ['edgetech-role-dashboard', roleView],
    queryFn: () => api<{ data: any }>(`/edgetech/role-dashboard?role=${encodeURIComponent(roleView)}`),
  });

  if (isLoading) {
    return (
      <div className="p-10 flex items-center justify-center">
        <Spinner label="Loading Edgetech Air Systems intelligence…" />
      </div>
    );
  }
  if (error || !data?.data) {
    return (
      <div className="card empty">
        <div className="font-semibold text-[16px]">Could not load Edgetech dashboards</div>
        <div className="text-[13px] muted mt-1">{(error as any)?.message ?? 'Verify tenant access.'}</div>
      </div>
    );
  }

  const { sales_executive: se, national_sales_head: nsh, ai_intelligence: ai } = data.data;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div
        className="card p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
        style={{ background: 'var(--hero-gradient)', color: 'var(--on-hero)', border: 'none' }}
      >
        <div className="flex items-start gap-3.5">
          <div
            className="grid place-items-center rounded-xl shrink-0"
            style={{ width: 44, height: 44, background: 'rgba(255,255,255,0.18)' }}
          >
            <Wind size={22} />
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider font-semibold opacity-85">
              Edgetech Air Systems · Tenant-Exclusive Suite
            </div>
            <h1 className="text-[22px] font-bold tracking-tight mt-0.5">
              AI-Powered Sales &amp; Project Intelligence
            </h1>
            <p className="text-[12.5px] opacity-85 mt-0.5 max-w-2xl">
              Centralized multi-zone project ownership, 3-tier BOQ fingerprinting, cross-zone duplicate alerts,
              costing controls, ERP order tracking, and warranty/AMC operations.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/edgetech/boq-intelligence" className="btn btn-sm" style={{ background: '#ffffff', color: '#0f172a', border: 'none' }}>
            <FileSpreadsheet size={14} /> Upload &amp; Scan BOQ
          </Link>
          <Link to="/edgetech/projects" className="btn btn-sm" style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.35)' }}>
            <Building2 size={14} /> Project Master
          </Link>
          <Link to="/project-flow/team" className="btn btn-sm" style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.35)' }}>
            <Users size={14} /> Team Master
          </Link>
          <Link to="/project-flow/acceptance-test" className="btn btn-sm" style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.35)' }}>
            <CheckCircle2 size={14} /> E2E Acceptance
          </Link>
        </div>
      </div>

      {/* Role-Based KPI Strip */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] font-semibold">Role-Based Control View</div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: 'vp_sales_ops', label: 'VP – Sales Ops' },
              { key: 'rsh_south', label: 'Regional Head – South' },
              { key: 'rsh_west', label: 'Regional Head – West' },
              { key: 'sales_engineer', label: 'Sales Engineer' },
              { key: 'sales_support', label: 'Sales Support' },
              { key: 'sales_ops', label: 'Sales Operations' },
            ].map((r) => (
              <button
                key={r.key}
                type="button"
                className={`btn btn-sm ${roleView === r.key ? 'btn-primary' : ''}`}
                onClick={() => setRoleView(r.key)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        {roleRes?.data?.kpis && (
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2.5 text-[12px]">
            <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}><div className="muted">Projects</div><div className="text-[17px] font-bold">{roleRes.data.kpis.projects}</div><div className="muted text-[11px]">{inrShort(roleRes.data.kpis.pipeline_value)}</div></div>
            <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}><div className="muted">Opportunities</div><div className="text-[17px] font-bold">{roleRes.data.kpis.opportunities}</div><div className="muted text-[11px]">{roleRes.data.kpis.won_deals} Won</div></div>
            <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}><div className="muted">Quotations</div><div className="text-[17px] font-bold">{roleRes.data.kpis.quotations}</div><div className="muted text-[11px]">{inrShort(roleRes.data.kpis.quote_value)}</div></div>
            <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}><div className="muted">Pending Alerts</div><div className="text-[17px] font-bold" style={{ color: 'var(--warning)' }}>{roleRes.data.kpis.pending_duplicates} dup · {roleRes.data.kpis.pending_approvals} app</div><div className="muted text-[11px]">{roleRes.data.kpis.overdue_milestones} overdue mil.</div></div>
            <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}><div className="muted">Collections</div><div className="text-[17px] font-bold" style={{ color: 'var(--success)' }}>{inrShort(roleRes.data.kpis.collected)}</div><div className="muted text-[11px]">{roleRes.data.kpis.receipts} receipts</div></div>
            <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}><div className="muted">Team / AMC</div><div className="text-[17px] font-bold">{roleRes.data.kpis.team_active}/{roleRes.data.kpis.team_total}</div><div className="muted text-[11px]">{roleRes.data.kpis.amc_count} AMCs · {roleRes.data.kpis.team_pending} pending</div></div>
          </div>
        )}
      </div>

      {/* 16 Live Clickable Drill-Down Cards */}
      <DrillDownDashboardCards />

      {/* Dashboard Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--line)' }}>
        {[
          { key: 'executive', label: 'Sales Executive Dashboard', icon: <Target size={14} /> },
          { key: 'national', label: 'National Sales Head Dashboard', icon: <BarChart3 size={14} /> },
          { key: 'ai', label: 'AI Project Intelligence', icon: <Sparkles size={14} /> },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as any)}
            className={`btn btn-sm ${tab === t.key ? 'btn-primary' : ''}`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {tab === 'executive' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            {[
              { label: 'Active opportunities', value: se.active_opportunities, tone: 'var(--brand)' },
              { label: 'Pipeline value', value: inrShort(se.pipeline_value), tone: 'var(--ink)' },
              { label: "Today's follow-ups", value: se.todays_follow_ups, tone: 'var(--warning)' },
              { label: 'Pending quotations', value: se.pending_quotations, tone: 'var(--ink)' },
              { label: 'Duplicate alerts', value: se.duplicate_alerts, tone: se.duplicate_alerts > 0 ? 'var(--danger)' : 'var(--success)' },
              { label: 'Orders won', value: se.orders_won, tone: 'var(--success)' },
            ].map((k) => (
              <div key={k.label} className="card p-4">
                <div className="text-[11.5px] muted">{k.label}</div>
                <div className="text-[22px] font-bold mt-1" style={{ color: k.tone }}>{k.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="card p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[12px] muted uppercase tracking-wider font-semibold">Sales target achievement</div>
                  <div className="text-[28px] font-bold mt-1">{inrShort(se.sales_achieved)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[12px] muted">Annual Target</div>
                  <div className="text-[16px] font-semibold">{inrShort(se.sales_target)}</div>
                  <span className="badge mt-1">{se.achievement_pct}% achieved</span>
                </div>
              </div>
              <div className="w-full h-3 rounded-full mt-4 overflow-hidden" style={{ background: 'var(--surface-3)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${Math.min(100, se.achievement_pct)}%`, background: 'var(--brand)' }}
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
                {[
                  { label: 'Upload BOQ', desc: 'Scan & fingerprint', to: '/edgetech/boq-intelligence', icon: <FileSpreadsheet size={16} /> },
                  { label: 'Projects & Zones', desc: 'Ownership & aliases', to: '/edgetech/projects', icon: <Layers size={16} /> },
                  { label: 'Costing & Quotes', desc: 'Backend-guarded', to: '/edgetech/commercial', icon: <TrendingUp size={16} /> },
                  { label: 'ERP & Service', desc: 'Orders & AMC', to: '/edgetech/operations', icon: <CheckCircle2 size={16} /> },
                ].map((link) => (
                  <Link
                    key={link.to}
                    to={link.to}
                    className="p-3 rounded-xl transition-colors hover:opacity-90"
                    style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
                  >
                    <div className="flex items-center justify-between" style={{ color: 'var(--brand)' }}>
                      {link.icon}
                      <ArrowRight size={13} />
                    </div>
                    <div className="font-semibold text-[13px] mt-2">{link.label}</div>
                    <div className="text-[11px] muted">{link.desc}</div>
                  </Link>
                ))}
              </div>
            </div>

            <div className="card p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--danger)' }}>
                  <ShieldAlert size={16} /> Mandatory Lifecycle Gate
                </div>
                <p className="text-[12.5px] muted mt-2 leading-relaxed">
                  Independent quotations cannot be released until the project is registered, AI duplicate BOQ checks are verified,
                  engineering approves technical evaluation, and costing meets minimum margin policy.
                </p>
              </div>
              <div className="space-y-2 mt-4">
                {[
                  'Enquiry → BOQ Upload → AI Extraction',
                  'Cross-Zone Duplicate Check',
                  'Single Primary Project Owner',
                  'Tech Eval → Costing → Quotation',
                  'Customer PO → ERP → AMC',
                ].map((step, i) => (
                  <div key={step} className="flex items-center gap-2 text-[12px]">
                    <span
                      className="grid place-items-center rounded-full text-[10px] font-bold shrink-0"
                      style={{ width: 20, height: 20, background: 'var(--brand-soft)', color: 'var(--brand)' }}
                    >
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'national' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total target', value: inrShort(nsh.total_target) },
              { label: 'Actual booking', value: inrShort(nsh.order_booking_value) },
              { label: 'Weighted pipeline', value: inrShort(nsh.weighted_pipeline) },
              { label: 'Avg gross margin', value: `${nsh.gross_margin_pct}%` },
              { label: 'Outstanding AR', value: inrShort(nsh.outstanding_payments) },
            ].map((k) => (
              <div key={k.label} className="card p-4">
                <div className="text-[11.5px] muted">{k.label}</div>
                <div className="text-[22px] font-bold mt-1">{k.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="card p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-semibold text-[15px]">Zone-wise Annual Target Achievement</h2>
                  <p className="text-[12px] muted">Configurable across North, West, South, East, and Central zones.</p>
                </div>
                <Link to="/edgetech/projects" className="btn btn-sm">Manage Zones</Link>
              </div>
              <div className="space-y-4">
                {(nsh.zone_performance ?? []).map((z: any) => (
                  <div key={z.code}>
                    <div className="flex items-center justify-between text-[13px]">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{z.name}</span>
                        <span className="text-[11.5px] muted">({z.branch_office} · {z.regional_manager_name})</span>
                      </div>
                      <div className="font-semibold">
                        {inrShort(z.achieved_value)} / {inrShort(z.annual_target)}{' '}
                        <span className="badge ml-1">{z.achievement_pct}%</span>
                      </div>
                    </div>
                    <div className="w-full h-2.5 rounded-full mt-1.5 overflow-hidden" style={{ background: 'var(--surface-3)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, z.achievement_pct)}%`,
                          background: z.achievement_pct >= 75 ? 'var(--success)' : z.achievement_pct >= 55 ? 'var(--brand)' : 'var(--warning)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card p-5 space-y-3">
              <h2 className="font-semibold text-[15px]">Executive Control Queue</h2>
              {[
                { label: 'Pending approvals', value: nsh.pending_approvals, to: '/edgetech/commercial' },
                { label: 'Duplicate BOQ alerts', value: nsh.duplicate_alerts, to: '/edgetech/boq-intelligence' },
                { label: 'Central projects tracked', value: nsh.total_projects, to: '/edgetech/projects' },
                { label: 'Open service tickets', value: nsh.open_service_tickets, to: '/edgetech/operations' },
                { label: 'AMC renewals due', value: nsh.amc_renewal_due, to: '/edgetech/operations' },
              ].map((row) => (
                <Link
                  key={row.label}
                  to={row.to}
                  className="flex items-center justify-between p-3 rounded-xl hover:opacity-90"
                  style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
                >
                  <span className="text-[13px] font-medium">{row.label}</span>
                  <span className="font-bold text-[15px]" style={{ color: 'var(--brand)' }}>{row.value}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'ai' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            {[
              { label: 'BOQs uploaded', value: ai.boqs_uploaded },
              { label: 'Processed by AI', value: ai.boqs_processed },
              { label: 'Potential duplicates', value: ai.potential_duplicates },
              { label: 'Pending verification', value: ai.pending_verification },
              { label: 'Confirmed duplicates', value: ai.confirmed_duplicates },
              { label: 'Extraction accuracy', value: `${ai.avg_extraction_accuracy}%` },
            ].map((k) => (
              <div key={k.label} className="card p-4">
                <div className="text-[11.5px] muted">{k.label}</div>
                <div className="text-[22px] font-bold mt-1">{k.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-[15px] flex items-center gap-2">
                  <GitCompare size={16} style={{ color: 'var(--brand)' }} /> Cross-Zone Duplicate Alerts
                </h2>
                <Link to="/edgetech/boq-intelligence" className="btn btn-sm">Review Matches</Link>
              </div>
              {(ai.cross_zone_alerts ?? []).length === 0 ? (
                <div className="text-[13px] muted py-6 text-center">No active cross-zone overlaps detected.</div>
              ) : (
                <div className="space-y-2.5">
                  {ai.cross_zone_alerts.map((cz: any) => (
                    <div
                      key={cz.pair}
                      className="flex items-center justify-between p-3 rounded-xl"
                      style={{ background: 'var(--warning-soft)', border: '1px solid var(--line)' }}
                    >
                      <div className="flex items-center gap-2 font-semibold text-[13px]">
                        <AlertTriangle size={15} style={{ color: 'var(--warning)' }} />
                        {cz.pair}
                      </div>
                      <span className="badge">{cz.count} match{cz.count === 1 ? '' : 'es'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card p-5 space-y-3">
              <h2 className="font-semibold text-[15px] flex items-center gap-2">
                <Users size={16} style={{ color: 'var(--brand)' }} /> AI Governance &amp; Learning Metrics
              </h2>
              <div className="grid grid-cols-2 gap-3 text-[13px]">
                <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                  <div className="muted text-[11.5px]">BOQ revisions tracked</div>
                  <div className="font-bold text-[18px] mt-0.5">{ai.revisions_tracked}</div>
                </div>
                <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                  <div className="muted text-[11.5px]">False-positive rate</div>
                  <div className="font-bold text-[18px] mt-0.5">{ai.false_positive_rate}%</div>
                </div>
                <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                  <div className="muted text-[11.5px]">Rejected matches</div>
                  <div className="font-bold text-[18px] mt-0.5">{ai.rejected_matches}</div>
                </div>
                <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                  <div className="muted text-[11.5px]">Failed extractions (held)</div>
                  <div className="font-bold text-[18px] mt-0.5">{ai.boqs_failed}</div>
                </div>
              </div>
              <p className="text-[11.5px] muted">
                AI similarity assists verification and never auto-merges projects or transfers ownership. Missing fields are never treated as mismatches.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
