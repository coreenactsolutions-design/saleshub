import { useMemo, useState } from 'react';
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
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Wind,
} from 'lucide-react';
import { api } from '@/lib/api';
import { inr, inrShort, num, pct } from '@/lib/format';
import { Spinner } from '@/components/ui/Primitives';
import {
  ActivityDonutChart,
  ComparisonBarChart,
  InteractiveBarChart,
} from '@/components/ui/LazyCharts';
import { DrillDownDashboardCards } from '@/components/edgetech/DrillDownDashboardCards';

const ROLE_OPTIONS = [
  { key: 'vp_sales_ops', label: 'VP – Sales Ops' },
  { key: 'rsh_south', label: 'RSH – South' },
  { key: 'rsh_west', label: 'RSH – West' },
  { key: 'sales_engineer', label: 'Sales Engineer' },
  { key: 'sales_support', label: 'Sales Support' },
  { key: 'sales_ops', label: 'Sales Operations' },
];

const ZONE_OPTIONS = ['', 'NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT'];

export default function EdgetechCommandHub() {
  const [tab, setTab] = useState<'executive' | 'national' | 'ai'>('executive');
  const [roleView, setRoleView] = useState('vp_sales_ops');
  const [selectedZone, setSelectedZone] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['edgetech-dashboards'],
    queryFn: () => api<{ data: any }>('/edgetech/dashboards'),
  });

  const roleParams = new URLSearchParams({ role: roleView });
  if (selectedZone) roleParams.set('zone', selectedZone);

  const { data: roleRes, isFetching: fetchingRole } = useQuery({
    queryKey: ['edgetech-role-dashboard', roleView, selectedZone],
    queryFn: () => api<{ data: any }>(`/edgetech/role-dashboard?${roleParams.toString()}`),
  });

  const toggleZone = (z: string) => {
    setSelectedZone((prev) => (prev === z ? '' : z));
  };

  const roleData = roleRes?.data;
  const kpis = roleData?.kpis;

  const zoneChartData = useMemo(() => {
    const rows: any[] = roleData?.zone_breakdown ?? [];
    return rows.map((z) => ({
      key: String(z.zone_code),
      label: String(z.zone_code),
      value: Number(z.value ?? 0),
      count: Number(z.projects ?? 0),
      meta: `${num(z.projects)} projects`,
    }));
  }, [roleData?.zone_breakdown]);

  const financeChartData = useMemo(() => {
    if (!kpis) return [];
    return [
      { key: 'billed', label: 'Billed', value: Number(kpis.billed ?? 0), meta: `${num(kpis.invoices)} invoices`, color: 'var(--azure)' },
      { key: 'collected', label: 'Collected', value: Number(kpis.collected ?? 0), meta: `${num(kpis.receipts)} receipts`, color: 'var(--success)' },
      { key: 'outstanding', label: 'Outstanding', value: Number(kpis.outstanding ?? 0), meta: 'Open AR balance', color: 'var(--warning)' },
      { key: 'overdue', label: 'Overdue', value: Number(kpis.overdue_amount ?? 0), meta: `${num(kpis.overdue_milestones)} overdue milestones`, color: 'var(--danger)' },
    ];
  }, [kpis]);

  const collectionRate = useMemo(() => {
    const billed = Number(kpis?.billed ?? 0);
    const collected = Number(kpis?.collected ?? 0);
    if (billed <= 0) return 0;
    return Math.min(100, (collected / billed) * 100);
  }, [kpis]);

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

  const zoneTargetData = (nsh.zone_performance ?? []).map((z: any) => ({
    key: String(z.code),
    label: String(z.code),
    target: Number(z.annual_target ?? 0),
    achieved: Number(z.achieved_value ?? 0),
    pct: Number(z.achievement_pct ?? 0),
  }));

  const aiDonutData = [
    { name: 'Processed Clean', value: Math.max(0, Number(ai.boqs_processed ?? 0) - Number(ai.potential_duplicates ?? 0)) },
    { name: 'Pending Verify', value: Number(ai.pending_verification ?? 0) },
    { name: 'Confirmed Dup', value: Number(ai.confirmed_duplicates ?? 0) },
    { name: 'Rejected / Held', value: Number(ai.rejected_matches ?? 0) + Number(ai.boqs_failed ?? 0) },
  ];

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div
        className="card p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
        style={{ background: 'var(--hero-gradient)', color: 'var(--on-hero)', border: 'none' }}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className="grid place-items-center rounded-xl shrink-0"
            style={{ width: 44, height: 44, background: 'rgba(255,255,255,0.18)' }}
          >
            <Wind size={22} />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider font-semibold opacity-85">
              Edgetech Air Systems · Project Flow Command Hub
            </div>
            <h1 className="text-[22px] font-bold tracking-tight mt-0.5 leading-tight">
              Sales &amp; Project Intelligence
            </h1>
            <p className="text-[12.5px] opacity-85 mt-0.5 max-w-2xl">
              Multi-zone project ownership, 3-tier BOQ fingerprinting, duplicate alerts, costing controls, ERP order tracking, and AMC operations.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Link to="/edgetech/boq-intelligence" className="btn btn-sm whitespace-nowrap shrink-0" style={{ background: '#ffffff', color: '#0f172a', border: 'none' }}>
            <FileSpreadsheet size={14} /> Upload BOQ
          </Link>
          <Link to="/edgetech/projects" className="btn btn-sm whitespace-nowrap shrink-0" style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.32)' }}>
            <Building2 size={14} /> Projects
          </Link>
          <Link to="/project-flow/team" className="btn btn-sm whitespace-nowrap shrink-0" style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.32)' }}>
            <Users size={14} /> Team
          </Link>
          <Link to="/project-flow/acceptance-test" className="btn btn-sm whitespace-nowrap shrink-0" style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.32)' }}>
            <CheckCircle2 size={14} /> E2E Check
          </Link>
        </div>
      </div>

      {/* Role & Zone Control Surface */}
      <div className="card overflow-hidden">
        <div
          className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[13.5px] font-bold">Role &amp; Region View</span>
            {selectedZone ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm whitespace-nowrap shrink-0"
                onClick={() => setSelectedZone('')}
                style={{ color: 'var(--brand)', height: 26, padding: '0 8px' }}
              >
                <RotateCcw size={12} /> {selectedZone} Zone · Clear
              </button>
            ) : (
              <span className="text-[12px] muted">All Regions</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {ROLE_OPTIONS.map((r) => (
              <button
                key={r.key}
                type="button"
                className={`btn btn-sm whitespace-nowrap shrink-0 ${roleView === r.key ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setRoleView(r.key)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {kpis ? (
          <div
            className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 transition-opacity alt-kpi"
            style={{ opacity: fetchingRole ? 0.6 : 1 }}
          >
            {[
              {
                label: 'Projects',
                value: num(kpis.projects),
                sub: inrShort(kpis.pipeline_value),
                tone: 'var(--ink)',
              },
              {
                label: 'Opportunities',
                value: num(kpis.opportunities),
                sub: `${num(kpis.won_deals)} won`,
                tone: 'var(--brand)',
              },
              {
                label: 'Quotations',
                value: num(kpis.quotations),
                sub: inrShort(kpis.quote_value),
                tone: 'var(--ink)',
              },
              {
                label: 'Pending Alerts',
                value: num(Number(kpis.pending_duplicates ?? 0) + Number(kpis.pending_approvals ?? 0)),
                sub: `${num(kpis.pending_duplicates)} dup · ${num(kpis.pending_approvals)} app`,
                tone: Number(kpis.pending_duplicates ?? 0) > 0 ? 'var(--warning)' : 'var(--success)',
              },
              {
                label: 'Collections',
                value: inrShort(kpis.collected),
                sub: `${num(kpis.receipts)} receipts · ${pct(collectionRate, 0)}`,
                tone: 'var(--success)',
              },
              {
                label: 'Team & AMC',
                value: `${num(kpis.team_active)}/${num(kpis.team_total)}`,
                sub: `${num(kpis.amc_count)} AMCs · ${num(kpis.team_pending)} pending`,
                tone: 'var(--ink)',
              },
            ].map((item, idx) => (
              <div
                key={item.label}
                className="px-5 py-4"
                style={{
                  borderRight: idx < 5 ? '1px solid var(--line)' : 'none',
                  borderBottom: '1px solid var(--line)',
                }}
              >
                <div className="text-[11.5px] font-medium muted">{item.label}</div>
                <div
                  className="text-[22px] font-bold tracking-tight mt-1 mono leading-none"
                  style={{ color: item.tone }}
                >
                  {item.value}
                </div>
                <div className="text-[11.5px] muted mt-1.5 tnum truncate">{item.sub}</div>
              </div>
            ))}
          </div>
        ) : null}

        {/* Zone Quick-Filter Strip */}
        <div className="px-5 py-2.5 flex items-center gap-2 flex-wrap" style={{ background: 'var(--surface-2)' }}>
          <span className="text-[11px] font-semibold uppercase tracking-wider muted mr-1">Region:</span>
          {ZONE_OPTIONS.map((z) => {
            const active = selectedZone === z;
            return (
              <button
                key={z || 'ALL'}
                type="button"
                onClick={() => setSelectedZone(z)}
                className="px-2.5 py-1 rounded-md text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                style={{
                  background: active ? 'var(--brand)' : 'transparent',
                  color: active ? 'var(--on-violet)' : 'var(--ink-soft)',
                }}
              >
                {z || 'All Zones'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-5 flex flex-col justify-between min-w-0">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <h2 className="text-[16px] font-bold tracking-tight">Pipeline Value by Region</h2>
              <p className="text-[12px] muted">Click any region bar to cross-filter the dashboard and cards.</p>
            </div>
            {selectedZone ? (
              <span className="text-[12px] font-semibold mono" style={{ color: 'var(--brand)' }}>
                {selectedZone}
              </span>
            ) : (
              <span className="text-[12px] font-semibold mono muted">
                {zoneChartData.length} zones
              </span>
            )}
          </div>
          {zoneChartData.length > 0 ? (
            <InteractiveBarChart
              data={zoneChartData}
              height={235}
              activeKey={selectedZone || 'ALL'}
              onSelect={toggleZone}
              valueLabel="Pipeline"
            />
          ) : (
            <div className="py-12 text-center text-[13px] muted">No regional project data available.</div>
          )}
        </div>

        <div className="card p-5 flex flex-col justify-between min-w-0">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <h2 className="text-[16px] font-bold tracking-tight">Financial Health Overview</h2>
              <p className="text-[12px] muted">Billed vs collected receipts, open receivables, and overdue milestones.</p>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[11px] uppercase tracking-wider muted font-semibold">Collection Rate</div>
              <div className="text-[18px] font-bold mono leading-tight" style={{ color: 'var(--success)' }}>
                {pct(collectionRate)}
              </div>
            </div>
          </div>
          {financeChartData.length > 0 ? (
            <InteractiveBarChart
              data={financeChartData}
              height={235}
              valueLabel="Amount"
            />
          ) : (
            <div className="py-12 text-center text-[13px] muted">No billing data yet.</div>
          )}
        </div>
      </div>

      {/* 16 Live Clickable Drill-Down Cards */}
      <DrillDownDashboardCards zone={selectedZone} onZoneChange={setSelectedZone} />

      {/* Dashboard Tabs */}
      <div className="tabs mb-0">
        {[
          { key: 'executive', label: 'Sales Executive', icon: <Target size={14} /> },
          { key: 'national', label: 'National Sales Head', icon: <BarChart3 size={14} /> },
          { key: 'ai', label: 'AI Project Intelligence', icon: <Sparkles size={14} /> },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as any)}
            className={`tab inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${tab === t.key ? 'active' : ''}`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: SALES EXECUTIVE */}
      {tab === 'executive' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 alt-kpi">
            {[
              { label: 'Active opportunities', value: num(se.active_opportunities), tone: 'var(--brand)' },
              { label: 'Pipeline value', value: inrShort(se.pipeline_value), tone: 'var(--ink)' },
              { label: "Today's follow-ups", value: num(se.todays_follow_ups), tone: 'var(--warning)' },
              { label: 'Pending quotations', value: num(se.pending_quotations), tone: 'var(--ink)' },
              { label: 'Duplicate alerts', value: num(se.duplicate_alerts), tone: se.duplicate_alerts > 0 ? 'var(--danger)' : 'var(--success)' },
              { label: 'Orders won', value: num(se.orders_won), tone: 'var(--success)' },
            ].map((k) => (
              <div key={k.label} className="card p-4">
                <div className="text-[11.5px] font-medium muted">{k.label}</div>
                <div className="text-[22px] font-bold tracking-tight mt-1.5 mono" style={{ color: k.tone }}>{k.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="card p-5 lg:col-span-2">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-[11.5px] muted uppercase tracking-wider font-semibold">Annual Sales Target Achievement</div>
                  <div className="text-[28px] font-bold tracking-tight mono mt-1">{inr(se.sales_achieved)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11.5px] muted">Annual Target</div>
                  <div className="text-[16px] font-semibold mono">{inr(se.sales_target)}</div>
                  <div className="text-[12.5px] font-bold mono mt-0.5" style={{ color: 'var(--brand)' }}>
                    {pct(se.achievement_pct)} achieved
                  </div>
                </div>
              </div>
              <div className="w-full h-2.5 rounded-full mt-4 overflow-hidden" style={{ background: 'var(--surface-3)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${Math.min(100, Number(se.achievement_pct || 0))}%`, background: 'var(--brand)' }}
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 alt-cards">
                {[
                  { label: 'Upload BOQ', desc: 'Scan & fingerprint', to: '/edgetech/boq-intelligence', icon: <FileSpreadsheet size={16} /> },
                  { label: 'Projects & Zones', desc: 'Ownership & aliases', to: '/edgetech/projects', icon: <Layers size={16} /> },
                  { label: 'Costing & Quotes', desc: 'Backend-guarded', to: '/edgetech/commercial', icon: <TrendingUp size={16} /> },
                  { label: 'ERP & Service', desc: 'Orders & AMC', to: '/edgetech/operations', icon: <CheckCircle2 size={16} /> },
                ].map((link) => (
                  <Link
                    key={link.to}
                    to={link.to}
                    className="p-3.5 rounded-xl transition-colors hover:opacity-90 flex flex-col justify-between"
                    style={{ background: 'var(--surface-2)' }}
                  >
                    <div className="flex items-center justify-between" style={{ color: 'var(--brand)' }}>
                      {link.icon}
                      <ArrowRight size={13} />
                    </div>
                    <div className="font-semibold text-[13px] mt-2.5">{link.label}</div>
                    <div className="text-[11.5px] muted">{link.desc}</div>
                  </Link>
                ))}
              </div>
            </div>

            <div className="card p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-[13.5px] font-bold" style={{ color: 'var(--danger)' }}>
                  <ShieldAlert size={16} /> Mandatory Lifecycle Gate
                </div>
                <p className="text-[12.5px] muted mt-2 leading-relaxed">
                  Independent quotations cannot be released until the project is registered, AI duplicate BOQ checks are verified, engineering approves technical evaluation, and costing meets margin policy.
                </p>
              </div>
              <ol className="space-y-2.5 mt-4 list-none p-0 m-0">
                {[
                  'Enquiry → BOQ Upload → AI Extraction',
                  'Cross-Zone Duplicate Check',
                  'Single Primary Project Owner',
                  'Tech Eval → Costing → Quotation',
                  'Customer PO → ERP → AMC',
                ].map((step, i) => (
                  <li key={step} className="flex items-center gap-2.5 text-[12.5px]">
                    <span
                      className="grid place-items-center rounded-full text-[11px] font-bold mono shrink-0"
                      style={{ width: 22, height: 22, background: 'var(--brand-soft)', color: 'var(--brand)' }}
                    >
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: NATIONAL SALES HEAD */}
      {tab === 'national' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 alt-kpi">
            {[
              { label: 'Total target', value: inrShort(nsh.total_target), sub: inr(nsh.total_target) },
              { label: 'Actual booking', value: inrShort(nsh.order_booking_value), sub: inr(nsh.order_booking_value) },
              { label: 'Weighted pipeline', value: inrShort(nsh.weighted_pipeline), sub: inr(nsh.weighted_pipeline) },
              { label: 'Avg gross margin', value: pct(nsh.gross_margin_pct), sub: 'Policy tracked' },
              { label: 'Outstanding AR', value: inrShort(nsh.outstanding_payments), sub: inr(nsh.outstanding_payments) },
            ].map((k) => (
              <div key={k.label} className="card p-4">
                <div className="text-[11.5px] font-medium muted">{k.label}</div>
                <div className="text-[22px] font-bold tracking-tight mono mt-1">{k.value}</div>
                <div className="text-[11px] muted mono mt-1 truncate">{k.sub}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="card p-5 lg:col-span-2 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                <div>
                  <h2 className="font-bold text-[15.5px]">Zone Target vs Achieved</h2>
                  <p className="text-[12px] muted">Click a zone group to highlight and cross-filter.</p>
                </div>
                <Link to="/edgetech/projects" className="btn btn-sm whitespace-nowrap shrink-0">Manage Zones</Link>
              </div>
              <ComparisonBarChart
                data={zoneTargetData}
                primaryKey="target"
                primaryName="Annual Target"
                secondaryKey="achieved"
                secondaryName="Achieved"
                height={250}
                activeKey={selectedZone || 'ALL'}
                onSelect={toggleZone}
              />
            </div>

            <div className="card overflow-hidden flex flex-col">
              <div className="px-5 py-4 font-bold text-[15px]" style={{ borderBottom: '1px solid var(--line)' }}>
                Executive Control Queue
              </div>
              <div className="divide-y flex-1 alt-list" style={{ borderColor: 'var(--line)' }}>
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
                    className="flex items-center justify-between px-5 py-3.5 hover:opacity-80 transition-opacity"
                  >
                    <span className="text-[13px] font-medium">{row.label}</span>
                    <span className="inline-flex items-center gap-2 font-bold text-[15px] mono" style={{ color: 'var(--brand)' }}>
                      {num(row.value)}
                      <ArrowRight size={13} className="muted" />
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
              <h3 className="font-bold text-[15px]">Regional Performance Breakdown</h3>
              <span className="text-[12px] muted mono">{(nsh.zone_performance ?? []).length} zones</span>
            </div>
            <div className="table-wrap" style={{ borderRadius: 0 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Zone</th>
                    <th>Branch Office</th>
                    <th>Regional Head</th>
                    <th className="num">Achieved</th>
                    <th className="num">Annual Target</th>
                    <th className="num" style={{ minWidth: 160 }}>Attainment</th>
                  </tr>
                </thead>
                <tbody>
                  {(nsh.zone_performance ?? []).map((z: any) => {
                    const ap = Number(z.achievement_pct ?? 0);
                    const barColor = ap >= 75 ? 'var(--success)' : ap >= 55 ? 'var(--brand)' : 'var(--warning)';
                    return (
                      <tr key={z.code} onClick={() => toggleZone(String(z.code))}>
                        <td>
                          <div className="cell-strong">{z.name}</div>
                          <div className="cell-sub mono">{z.code}</div>
                        </td>
                        <td>{z.branch_office || '—'}</td>
                        <td>{z.regional_manager_name || '—'}</td>
                        <td className="num mono font-semibold">{inr(z.achieved_value)}</td>
                        <td className="num mono muted">{inr(z.annual_target)}</td>
                        <td className="num">
                          <div className="flex items-center justify-end gap-2.5">
                            <div className="w-20 h-2 rounded-full overflow-hidden shrink-0" style={{ background: 'var(--surface-3)' }}>
                              <div className="h-full rounded-full" style={{ width: `${Math.min(100, ap)}%`, background: barColor }} />
                            </div>
                            <span className="mono font-semibold text-[12.5px] w-[46px] text-right" style={{ color: barColor }}>
                              {pct(ap)}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: AI PROJECT INTELLIGENCE */}
      {tab === 'ai' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 alt-kpi">
            {[
              { label: 'BOQs uploaded', value: num(ai.boqs_uploaded) },
              { label: 'Processed by AI', value: num(ai.boqs_processed) },
              { label: 'Potential duplicates', value: num(ai.potential_duplicates), tone: 'var(--warning)' },
              { label: 'Pending verification', value: num(ai.pending_verification), tone: 'var(--warning)' },
              { label: 'Confirmed duplicates', value: num(ai.confirmed_duplicates), tone: 'var(--danger)' },
              { label: 'Extraction accuracy', value: pct(ai.avg_extraction_accuracy), tone: 'var(--success)' },
            ].map((k) => (
              <div key={k.label} className="card p-4">
                <div className="text-[11.5px] font-medium muted">{k.label}</div>
                <div className="text-[22px] font-bold tracking-tight mono mt-1" style={{ color: k.tone ?? 'var(--ink)' }}>
                  {k.value}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="card p-5">
              <h2 className="font-bold text-[15px] mb-1">BOQ Verification Mix</h2>
              <p className="text-[12px] muted mb-3">Current breakdown of AI-fingerprinted documents.</p>
              <ActivityDonutChart
                data={aiDonutData}
                centerValue={pct(ai.avg_extraction_accuracy, 0)}
                centerSub="accuracy"
                height={220}
              />
            </div>

            <div className="card overflow-hidden flex flex-col">
              <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
                <h2 className="font-bold text-[15px] flex items-center gap-2">
                  <GitCompare size={15} style={{ color: 'var(--brand)' }} /> Cross-Zone Overlaps
                </h2>
                <Link to="/edgetech/boq-intelligence" className="btn btn-sm whitespace-nowrap shrink-0">Review</Link>
              </div>
              {(ai.cross_zone_alerts ?? []).length === 0 ? (
                <div className="text-[13px] muted py-10 px-5 text-center">No active cross-zone overlaps detected.</div>
              ) : (
                <div className="table-wrap flex-1" style={{ borderRadius: 0 }}>
                  <table className="data static">
                    <thead>
                      <tr>
                        <th>Zone Pair</th>
                        <th className="num">Matches</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ai.cross_zone_alerts.map((cz: any) => (
                        <tr key={cz.pair}>
                          <td>
                            <span className="inline-flex items-center gap-2 font-medium">
                              <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />
                              {cz.pair}
                            </span>
                          </td>
                          <td className="num mono font-bold" style={{ color: 'var(--warning)' }}>
                            {num(cz.count)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card p-5 flex flex-col justify-between">
              <div>
                <h2 className="font-bold text-[15px] mb-1">AI Governance Metrics</h2>
                <p className="text-[12px] muted mb-4">Audit-safe human-in-the-loop controls.</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                    <div className="muted text-[11.5px]">Revisions tracked</div>
                    <div className="font-bold text-[20px] mono mt-0.5">{num(ai.revisions_tracked)}</div>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                    <div className="muted text-[11.5px]">False-positive rate</div>
                    <div className="font-bold text-[20px] mono mt-0.5">{pct(ai.false_positive_rate)}</div>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                    <div className="muted text-[11.5px]">Rejected matches</div>
                    <div className="font-bold text-[20px] mono mt-0.5">{num(ai.rejected_matches)}</div>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                    <div className="muted text-[11.5px]">Held extractions</div>
                    <div className="font-bold text-[20px] mono mt-0.5">{num(ai.boqs_failed)}</div>
                  </div>
                </div>
              </div>
              <p className="text-[11.5px] muted mt-4 leading-relaxed">
                AI similarity assists verification and never auto-merges projects or transfers ownership. Missing fields are never treated as mismatches.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
