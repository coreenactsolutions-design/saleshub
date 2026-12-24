import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownUp, ArrowUpRight, Briefcase, Download, Filter, IndianRupee,
  MoreVertical, Receipt, RefreshCw, Search, TrendingUp, Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getPaletteDefinition } from '@/lib/themePalettes';
import { Avatar, Spinner } from '@/components/ui/Primitives';
import { ActivityDonutChart, PerformanceAreaChart } from '@/components/ui/LazyCharts';
import { fmtDate, inr, inrShort, titleCase } from '@/lib/format';
import { opportunityStageLabel } from '@/lib/erpPipeline';

type SortField = 'code' | 'customer' | 'owner' | 'product' | 'amount' | 'expected_close_on' | 'stage';

function formatClockTime(ts: number): string {
  if (!ts) return 'Just now';
  return new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function downloadCsv(filename: string, rows: Record<string, any>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (v: any) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function OverviewDashboard({
  dashboardData,
  updatedAt,
  onNewDeal,
  canCreateDeal,
}: {
  dashboardData: any;
  updatedAt: number;
  onNewDeal: () => void;
  canCreateDeal: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { palette, theme, paletteOverrides } = useAuth();
  const paletteDef = getPaletteDefinition(palette, paletteOverrides);
  const stagePalette = theme === 'dark' ? paletteDef.stageColorsDark : paletteDef.stageColors;
  const dotPalette = theme === 'dark' ? paletteDef.chartColorsDark : paletteDef.chartColors;

  const [range, setRange] = useState<'12' | '6' | '3'>('12');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [sortField, setSortField] = useState<SortField>('amount');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [refreshing, setRefreshing] = useState(false);

  const stageColor = (stage?: string | null): string => {
    switch (stage) {
      case 'won':
      case 'proposal':
        return stagePalette.won;
      case 'negotiation':
      case 'demo_presentation':
      case 'requirement_analysis':
        return stagePalette.active;
      case 'final_approval':
        return stagePalette.approval;
      case 'lost':
        return stagePalette.lost;
      default:
        return stagePalette.default;
    }
  };

  const productDotColor = (idx: number, product?: string | null): string => {
    const key = (product ?? '').toLowerCase();
    if (key.includes('consult') || key.includes('impl') || key.includes('service')) return dotPalette[2];
    if (key.includes('support') || key.includes('amc')) return dotPalette[3];
    if (key.includes('erp') || key.includes('sap') || key.includes('oracle') || key.includes('netsuite')) return dotPalette[1];
    return dotPalette[idx % 4];
  };

  const oppsRes = useQuery({
    queryKey: ['dashboard-overview-opportunities'],
    queryFn: () => api<{ data: any[] }>('/opportunities?pageSize=60&sort=created_at&dir=desc'),
  });

  const d = dashboardData ?? {};
  const h = d.headline ?? {};

  const revenueSeries = useMemo(() => {
    const raw: { label: string; billed: number; collected: number }[] = Array.isArray(d.revenue) ? d.revenue : [];
    const limit = Number(range);
    const sliced = raw.slice(-limit);
    if (sliced.length > 0) {
      return { rows: sliced, isPipelineFallback: false };
    }
    const pipe: { stage: string; count: number; value: number }[] = Array.isArray(d.pipeline) ? d.pipeline : [];
    return {
      rows: pipe.map((p) => ({
        label: opportunityStageLabel(p.stage, true),
        billed: Number(p.value || 0),
        collected: Number(p.value || 0),
        deals: p.count,
      })),
      isPipelineFallback: true,
    };
  }, [d.revenue, d.pipeline, range]);

  const totalCollected = useMemo(
    () => revenueSeries.rows.reduce((sum, r) => sum + Number(r.collected || 0), 0),
    [revenueSeries.rows],
  );
  const totalBilled = useMemo(
    () => revenueSeries.rows.reduce((sum, r) => sum + Number(r.billed || 0), 0),
    [revenueSeries.rows],
  );
  const collectionPct = totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 1000) / 10) : 0;
  const latestPointValue = revenueSeries.rows.length
    ? Number(revenueSeries.rows[revenueSeries.rows.length - 1].collected || 0)
    : Number(h.won_this_month || 0);

  const donutInfo = useMemo(() => {
    const sources: { source: string; count: number }[] = Array.isArray(d.leads_by_source) ? d.leads_by_source : [];
    if (sources.length > 0) {
      const top = sources.slice(0, 4).map((s) => ({
        name: titleCase(s.source),
        value: Number(s.count || 0),
      }));
      const total = top.reduce((s, x) => s + x.value, 0);
      const allTotal = sources.reduce((s, x) => s + Number(x.count || 0), 0);
      const pct = allTotal > 0 ? Math.round((total / allTotal) * 100) : 0;
      return { data: top, centerValue: `${pct}%`, centerSub: `${allTotal} leads` };
    }
    const pipe: { stage: string; count: number; value: number }[] = Array.isArray(d.pipeline) ? d.pipeline : [];
    const top = pipe.slice(0, 4).map((p) => ({
      name: opportunityStageLabel(p.stage, true),
      value: Number(p.count || 0),
    }));
    const total = top.reduce((s, x) => s + x.value, 0);
    return {
      data: top,
      centerValue: total > 0 ? '100%' : '0%',
      centerSub: total > 0 ? `${total} deals` : 'No data',
    };
  }, [d.leads_by_source, d.pipeline]);

  const rawOpps: any[] = oppsRes.data?.data ?? [];

  const availableStages = useMemo(() => {
    const set = new Set<string>();
    rawOpps.forEach((o) => { if (o.stage) set.add(o.stage); });
    return Array.from(set);
  }, [rawOpps]);

  const filteredOpps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rawOpps.filter((o) => {
      if (stageFilter !== 'all' && o.stage !== stageFilter) return false;
      if (!q) return true;
      const hay = [
        o.code,
        o.name,
        o.account_name,
        o.prospect_name,
        o.contact_name,
        o.owner_name,
        o.erp_product,
        o.opportunity_type,
        opportunityStageLabel(o.stage, false),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'amount') cmp = Number(a.amount || 0) - Number(b.amount || 0);
      else if (sortField === 'expected_close_on') cmp = String(a.expected_close_on ?? '').localeCompare(String(b.expected_close_on ?? ''));
      else if (sortField === 'customer') cmp = String(a.prospect_name ?? a.account_name ?? a.name ?? '').localeCompare(String(b.prospect_name ?? b.account_name ?? b.name ?? ''));
      else if (sortField === 'owner') cmp = String(a.owner_name ?? '').localeCompare(String(b.owner_name ?? ''));
      else if (sortField === 'product') cmp = String(a.erp_product ?? a.opportunity_type ?? '').localeCompare(String(b.erp_product ?? b.opportunity_type ?? ''));
      else if (sortField === 'stage') cmp = String(a.stage ?? '').localeCompare(String(b.stage ?? ''));
      else cmp = String(a.code ?? '').localeCompare(String(b.code ?? ''));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rawOpps, search, stageFilter, sortField, sortDir]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    else {
      setSortField(field);
      setSortDir(field === 'amount' ? 'desc' : 'asc');
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
      qc.invalidateQueries({ queryKey: ['dashboard-overview-opportunities'] }),
    ]);
    setTimeout(() => setRefreshing(false), 300);
  };

  const handleExport = () => {
    const rows = filteredOpps.map((o) => ({
      'Deal ID': o.code ?? '',
      'Deal Name': o.name ?? '',
      'Customer': o.prospect_name ?? o.account_name ?? '',
      'Owner': o.owner_name ?? '',
      'Product & Service': o.erp_product || titleCase(o.opportunity_type) || 'Enterprise CRM',
      'Deal Value (INR)': Number(o.amount || 0),
      'Close Date': o.expected_close_on ?? '',
      'Deal Stage': opportunityStageLabel(o.stage, false),
    }));
    downloadCsv(`sales-data-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const SortTh = ({ field, label, align = 'left' }: { field: SortField; label: string; align?: 'left' | 'right' }) => (
    <th
      className="sortable"
      onClick={() => toggleSort(field)}
      style={{ textAlign: align }}
    >
      <span className={`inline-flex items-center gap-1.5 ${align === 'right' ? 'justify-end' : ''}`}>
        {label}
        <ArrowDownUp
          size={12}
          style={{
            color: sortField === field ? 'var(--brand)' : 'var(--ink-muted)',
            opacity: sortField === field ? 1 : 0.65,
          }}
        />
      </span>
    </th>
  );

  return (
    <div className="space-y-5">
      {/* Row 1: 4 Equal KPI Cards driven dynamically by active Branding palette */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Dynamic Hero Gradient */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => navigate('/opportunities')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') navigate('/opportunities'); }}
          className="kpi-hero-azure rounded-[16px] p-5 cursor-pointer transition-all flex flex-col justify-between min-h-[126px]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="icon-circle shadow-sm"
                style={{ background: 'var(--hero-icon-bg)', color: 'var(--hero-icon-fg)' }}
              >
                <Briefcase size={18} strokeWidth={2.2} />
              </div>
              <span className="text-[14px] font-semibold truncate" style={{ color: 'var(--on-hero)' }}>
                Total Pipeline
              </span>
            </div>
            <MoreVertical size={17} style={{ color: 'var(--on-hero)', opacity: 0.8 }} className="shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-5 flex-wrap">
            <span className="text-[26px] font-bold tracking-tight leading-none mono" style={{ color: 'var(--on-hero)' }}>
              {inrShort(h.pipeline_value ?? 0)}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--on-hero)', opacity: 0.94 }}>
              <span
                className="inline-flex items-center justify-center rounded-[5px] px-1 py-0.5"
                style={{ background: 'rgba(255,255,255,0.18)', border: '1px solid rgba(255,255,255,0.28)' }}
              >
                <TrendingUp size={11} />
              </span>
              {h.open_opportunities ?? 0} open deals
            </span>
          </div>
        </div>

        {/* Card 2: Palette Accent 2 */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => navigate('/accounts')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') navigate('/accounts'); }}
          className="card card-hover p-5 cursor-pointer flex flex-col justify-between min-h-[126px]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="icon-circle" style={{ background: 'var(--kpi-2-bg)', color: 'var(--kpi-2-fg)' }}>
                <Users size={18} strokeWidth={2.2} />
              </div>
              <span className="kpi-label truncate">Active Accounts</span>
            </div>
            <MoreVertical size={17} style={{ color: 'var(--ink-muted)' }} className="shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-5 flex-wrap">
            <span className="text-[26px] font-bold tracking-tight leading-none mono" style={{ color: 'var(--ink)' }}>
              {Number(h.active_accounts ?? 0).toLocaleString('en-IN')}
            </span>
            <span className="inline-flex items-center gap-1 text-[12px] font-medium" style={{ color: 'var(--ink-muted)' }}>
              <span className="font-semibold" style={{ color: 'var(--kpi-2-ink)' }}>{h.open_leads ?? 0}</span>
              open leads
            </span>
          </div>
        </div>

        {/* Card 3: Palette Accent 3 */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => navigate('/opportunities?stage=won')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') navigate('/opportunities?stage=won'); }}
          className="card card-hover p-5 cursor-pointer flex flex-col justify-between min-h-[126px]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="icon-circle" style={{ background: 'var(--kpi-3-bg)', color: 'var(--kpi-3-fg)' }}>
                <IndianRupee size={18} strokeWidth={2.3} />
              </div>
              <span className="kpi-label truncate">Won This Month</span>
            </div>
            <MoreVertical size={17} style={{ color: 'var(--ink-muted)' }} className="shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-5 flex-wrap">
            <span className="text-[26px] font-bold tracking-tight leading-none mono" style={{ color: 'var(--ink)' }}>
              {inrShort(h.won_this_month ?? 0)}
            </span>
            <span className="inline-flex items-center gap-1 text-[12px] font-medium" style={{ color: 'var(--ink-muted)' }}>
              <span className="font-semibold" style={{ color: 'var(--kpi-3-ink)' }}>
                +{h.win_rate ?? 0}%
              </span>
              win rate
            </span>
          </div>
        </div>

        {/* Card 4: Palette Accent 4 */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => navigate('/finance')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') navigate('/finance'); }}
          className="card card-hover p-5 cursor-pointer flex flex-col justify-between min-h-[126px]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="icon-circle" style={{ background: 'var(--kpi-4-bg)', color: 'var(--kpi-4-fg)' }}>
                <Receipt size={18} strokeWidth={2.2} />
              </div>
              <span className="kpi-label truncate">Receivables</span>
            </div>
            <MoreVertical size={17} style={{ color: 'var(--ink-muted)' }} className="shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-5 flex-wrap">
            <span className="text-[26px] font-bold tracking-tight leading-none mono" style={{ color: 'var(--ink)' }}>
              {inrShort(h.receivables ?? 0)}
            </span>
            <span className="inline-flex items-center gap-1 text-[12px] font-medium" style={{ color: 'var(--ink-muted)' }}>
              <span className="font-semibold" style={{ color: 'var(--kpi-4-ink)' }}>
                {inrShort(h.billed_this_month ?? 0)}
              </span>
              billed mo
            </span>
          </div>
        </div>
      </div>

      {/* Row 2: Performance Overview (~65%) + Customers Activity (~35%) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.85fr_1fr] gap-4 items-stretch">
        <div className="card card-pad flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-[19px] font-bold tracking-tight m-0" style={{ color: 'var(--ink)' }}>
                Performance Overview
              </h2>
              <div className="flex items-center gap-2">
                <select
                  className="select h-9 text-[12.5px] font-semibold w-auto pr-8 rounded-[10px]"
                  value={range}
                  onChange={(e) => setRange(e.target.value as '12' | '6' | '3')}
                  aria-label="Select timeframe"
                >
                  <option value="12">Last 12 Months</option>
                  <option value="6">Last 6 Months</option>
                  <option value="3">Last 3 Months</option>
                </select>
                <button
                  type="button"
                  className="btn btn-icon h-9 w-9 rounded-[10px]"
                  onClick={() => navigate('/reports')}
                  title="Open full reports"
                  aria-label="Open full reports"
                >
                  <MoreVertical size={16} />
                </button>
              </div>
            </div>

            <div className="mt-4">
              <div className="text-[12.5px] font-medium" style={{ color: 'var(--ink-muted)' }}>
                {revenueSeries.isPipelineFallback ? 'Total Pipeline Value' : 'Total Revenue Collected'}
              </div>
              <div className="flex items-center justify-between gap-3 mt-1.5 flex-wrap">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-[28px] sm:text-[31px] font-extrabold tracking-tight leading-none mono" style={{ color: 'var(--ink)' }}>
                    {inr(totalCollected)}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold mono"
                    style={{ background: 'var(--hero-pill-bg)', color: 'var(--hero-pill-fg)' }}
                  >
                    ▲ {revenueSeries.isPipelineFallback ? `${h.win_rate ?? 0}%` : `${collectionPct}%`}
                  </span>
                  <span
                    className="inline-flex items-center px-2.5 py-1 rounded-full text-[11.5px] font-semibold mono"
                    style={{ background: 'var(--hero-pill-alt-bg)', color: 'var(--hero-pill-alt-fg)' }}
                  >
                    {inrShort(latestPointValue)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleRefresh}
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium hover:opacity-80 transition-opacity"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <span>
                    Update: <strong style={{ color: 'var(--ink)' }}>{formatClockTime(updatedAt)}</strong>
                  </span>
                  <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} style={{ color: 'var(--ink)' }} />
                </button>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-1">
            <PerformanceAreaChart
              data={revenueSeries.rows}
              dataKey="collected"
              seriesName={revenueSeries.isPipelineFallback ? 'Pipeline' : 'Collected'}
              secondaryKey={revenueSeries.isPipelineFallback ? undefined : 'billed'}
              secondaryName="Billed"
              height={240}
            />
          </div>
        </div>

        <div className="card card-pad flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="text-[19px] font-bold tracking-tight m-0" style={{ color: 'var(--ink)' }}>
              Customers Activity
            </h2>
            <button
              type="button"
              className="btn btn-icon h-9 w-9 rounded-[10px]"
              onClick={() => navigate('/leads')}
              title="Open leads breakdown"
              aria-label="Open leads breakdown"
            >
              <MoreVertical size={16} />
            </button>
          </div>
          <div className="flex-1 flex flex-col justify-center">
            <ActivityDonutChart
              data={donutInfo.data}
              centerValue={donutInfo.centerValue}
              centerSub={donutInfo.centerSub}
              height={230}
            />
          </div>
        </div>
      </div>

      {/* Row 3: Full-Width Sales Data Table */}
      <div className="card overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap" style={{ borderBottom: '1px solid var(--line)' }}>
          <h2 className="text-[18.5px] font-bold tracking-tight m-0" style={{ color: 'var(--ink)' }}>
            Sales Data Table
          </h2>
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="relative">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--ink-muted)' }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="input h-9 pl-9 pr-3 text-[13px] w-[200px] sm:w-[230px] rounded-[10px]"
                aria-label="Search sales data"
              />
            </div>

            <div className="flex items-center gap-1.5 px-2.5 h-9 rounded-[10px]" style={{ border: '1px solid var(--line-strong)', background: 'var(--surface)' }}>
              <Filter size={14} style={{ color: 'var(--ink-muted)' }} />
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                className="bg-transparent text-[13px] font-semibold outline-none cursor-pointer"
                style={{ color: 'var(--ink)' }}
                aria-label="Filter by deal stage"
              >
                <option value="all">Filter</option>
                {availableStages.map((s) => (
                  <option key={s} value={s}>{opportunityStageLabel(s, true)}</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleExport}
              disabled={!filteredOpps.length}
              className="btn h-9 px-3.5 text-[13px] font-semibold rounded-[10px]"
            >
              <Download size={14} />
              Export
            </button>
          </div>
        </div>

        {oppsRes.isLoading ? (
          <Spinner label="Loading sales data" />
        ) : filteredOpps.length === 0 ? (
          <div className="py-12 px-5 text-center">
            <div className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
              {rawOpps.length === 0 ? 'No opportunities yet' : 'No matching deals'}
            </div>
            <p className="text-[13px] muted mt-1">
              {rawOpps.length === 0
                ? 'Create your first opportunity to populate the live sales pipeline table.'
                : 'Try adjusting your search query or stage filter.'}
            </p>
            {rawOpps.length === 0 && canCreateDeal ? (
              <button type="button" className="btn btn-primary btn-sm mt-4" onClick={onNewDeal}>
                + New opportunity
              </button>
            ) : null}
          </div>
        ) : (
          <div className="table-wrap" style={{ borderRadius: 0 }}>
            <table className="data">
              <thead>
                <tr>
                  <SortTh field="code" label="Deal ID" />
                  <SortTh field="customer" label="Customer Name" />
                  <SortTh field="owner" label="Deal Owner" />
                  <SortTh field="product" label="Product & Service" />
                  <SortTh field="amount" label="Deal Value" align="right" />
                  <SortTh field="expected_close_on" label="Close Date" />
                  <SortTh field="stage" label="Deal Stage" />
                </tr>
              </thead>
              <tbody>
                {filteredOpps.slice(0, 12).map((o, idx) => {
                  const customerName = o.prospect_name || o.account_name || o.contact_name || o.name;
                  const productLabel = o.erp_product || (o.opportunity_type ? titleCase(o.opportunity_type) : 'CRM Implementation');
                  const dotColor = productDotColor(idx, productLabel);
                  const stColor = stageColor(o.stage);
                  return (
                    <tr key={o.id} onClick={() => navigate(`/opportunities/${o.id}`)}>
                      <td className="font-medium mono text-[12.5px] whitespace-nowrap" style={{ color: 'var(--ink-soft)' }}>
                        {o.code || o.id.slice(0, 8)}
                      </td>
                      <td>
                        <div className="flex items-center gap-2.5 min-w-[170px]">
                          <Avatar name={customerName} size={30} />
                          <div className="min-w-0">
                            <div className="cell-strong truncate max-w-[210px]">{customerName}</div>
                            {o.name && o.name !== customerName ? (
                              <div className="cell-sub truncate max-w-[210px]">{o.name}</div>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="text-[13px] whitespace-nowrap" style={{ color: 'var(--ink-soft)' }}>
                        {o.owner_name || 'Unassigned'}
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: dotColor }}>
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: dotColor }} />
                          <span className="truncate max-w-[180px]">{productLabel}</span>
                        </span>
                      </td>
                      <td className="num mono font-semibold text-[13px] whitespace-nowrap" style={{ color: 'var(--ink)' }}>
                        {inr(o.amount ?? 0)}
                      </td>
                      <td className="text-[13px] mono whitespace-nowrap" style={{ color: 'var(--ink-soft)' }}>
                        {o.expected_close_on ? fmtDate(o.expected_close_on) : '—'}
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 text-[13px] font-semibold" style={{ color: stColor }}>
                          {opportunityStageLabel(o.stage, true)}
                          <ArrowUpRight size={13} className="opacity-60" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredOpps.length > 12 ? (
              <div
                className="px-5 py-3 flex items-center justify-between text-[12.5px]"
                style={{ borderTop: '1px solid var(--line)', color: 'var(--ink-muted)' }}
              >
                <span>Showing 12 of {filteredOpps.length} deals</span>
                <button
                  type="button"
                  className="font-semibold hover:underline inline-flex items-center gap-1"
                  style={{ color: 'var(--brand)' }}
                  onClick={() => navigate('/opportunities')}
                >
                  View all opportunities <ArrowUpRight size={13} />
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
