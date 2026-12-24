import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Presentation } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, KpiCard, Spinner } from '@/components/ui/Primitives';
import { BrandedReportHeader } from '@/components/ui/CompanyBrand';
import { DonutChart, ForecastChart, HorizontalBars, PipelineChart, RevenueChart } from '@/components/ui/LazyCharts';
import { inr, inrShort, titleCase } from '@/lib/format';

const TABS = ['Executive', 'Sales', 'Revenue', 'Forecast', 'Delivery', 'Support', 'Marketing'] as const;

export default function Reports() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Executive');
  const exec = useQuery({ queryKey: ['report-exec'], queryFn: () => api<{ data: any }>('/reports/executive') });
  const sales = useQuery({ queryKey: ['report-sales'], queryFn: () => api<{ data: any }>('/reports/sales') });
  const revenue = useQuery({ queryKey: ['report-revenue'], queryFn: () => api<{ data: any }>('/reports/revenue') });
  const forecast = useQuery({ queryKey: ['report-forecast'], queryFn: () => api<{ data: any[] }>('/reports/forecast') });
  const projects = useQuery({ queryKey: ['report-projects'], queryFn: () => api<{ data: any }>('/reports/projects') });
  const support = useQuery({ queryKey: ['report-support'], queryFn: () => api<{ data: any }>('/reports/support') });
  const marketing = useQuery({ queryKey: ['report-marketing'], queryFn: () => api<{ data: any[] }>('/reports/marketing') });

  if (exec.isLoading) return <Spinner />;
  const e = exec.data?.data ?? {};

  return (
    <div className="printable-report">
      <BrandedReportHeader
        title="Reports & business intelligence"
        subtitle="Board-level view of revenue, pipeline, delivery and service"
        scopeLabel={`${tab} summary`}
        onPrint={() => window.print()}
        actions={
          <>
            <Link to="/presentation" className="btn btn-sm whitespace-nowrap">
              <Presentation size={14} /> Process deck
            </Link>
            <a
              href="/exports/Flo360_Process_Flows_Presentation.pptx"
              download="Flo360_Process_Flows_Presentation.pptx"
              className="btn btn-primary btn-sm whitespace-nowrap"
            >
              <Download size={14} /> Export .pptx
            </a>
          </>
        }
      />

      <div className="tabs no-print">
        {TABS.map((t) => (
          <div key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{t}</div>
        ))}
      </div>

      {tab === 'Executive' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 mb-4">
            <KpiCard label="Revenue YTD" value={inrShort(e.summary?.revenue_ytd)} sub="Tax invoices issued" />
            <KpiCard label="Open pipeline" value={inrShort(e.summary?.pipeline)} sub="Unclosed opportunities" tone="info" />
            <KpiCard label="Receivables" value={inrShort(e.summary?.receivables)} sub="Outstanding balance" tone="warning" />
            <KpiCard label="Open tickets" value={e.summary?.open_tickets ?? 0} sub={`${e.summary?.red_projects ?? 0} red projects`} tone={e.summary?.red_projects ? 'danger' : 'success'} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="card card-pad">
              <div className="text-[14px] font-semibold mb-3">Top open deals</div>
              {(e.top_deals ?? []).map((d: any) => (
                <div key={d.name} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.8px] font-medium truncate">{d.name}</div>
                    <div className="text-[11px] muted truncate">{d.account}</div>
                  </div>
                  <Badge value={d.stage} />
                  <span className="mono text-[12.5px]">{inrShort(d.amount)}</span>
                </div>
              ))}
            </div>
            <div className="card card-pad">
              <div className="text-[14px] font-semibold mb-3">Accounts needing attention</div>
              {(e.at_risk ?? []).map((a: any) => (
                <div key={a.account} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="min-w-0 flex-1 text-[12.8px] font-medium truncate">{a.account}</div>
                  <span className="badge badge-warning">{a.tickets} open</span>
                  <span className="mono text-[12.5px]">{inrShort(a.overdue)}</span>
                </div>
              ))}
              {!(e.at_risk ?? []).length ? <div className="text-[13px] muted">Nothing at risk.</div> : null}
            </div>
          </div>
        </>
      ) : null}

      {tab === 'Sales' ? (
        sales.isLoading ? <Spinner /> : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="card card-pad min-w-0">
              <div className="text-[14px] font-semibold mb-3">Performance by rep</div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Rep</th><th className="text-right">Deals</th><th className="text-right">Pipeline</th><th className="text-right">Won</th><th className="text-right">Win rate</th></tr></thead>
                  <tbody>
                    {sales.data?.data?.by_rep?.map((r: any) => (
                      <tr key={r.rep} style={{ cursor: 'default' }}>
                        <td className="cell-strong">{r.rep}</td>
                        <td className="num">{r.deals}</td>
                        <td className="num">{inrShort(r.pipeline)}</td>
                        <td className="num">{inrShort(r.won)}</td>
                        <td className="num">{r.won_count + r.lost_count ? Math.round((r.won_count / (r.won_count + r.lost_count)) * 100) : 0}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card card-pad min-w-0">
              <div className="text-[14px] font-semibold mb-2">Funnel</div>
              <PipelineChart data={sales.data?.data?.funnel ?? []} />
            </div>
            <div className="card card-pad min-w-0">
              <div className="text-[14px] font-semibold mb-3">Lead sources</div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Source</th><th className="text-right">Leads</th><th className="text-right">Converted</th><th className="text-right">Value</th></tr></thead>
                  <tbody>
                    {sales.data?.data?.by_source?.map((s: any) => (
                      <tr key={s.source} style={{ cursor: 'default' }}>
                        <td className="cell-strong">{titleCase(s.source)}</td>
                        <td className="num">{s.leads}</td>
                        <td className="num">{s.converted}</td>
                        <td className="num">{inrShort(s.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card card-pad">
              <div className="text-[14px] font-semibold mb-2">Sales cycle</div>
              <div className="kpi-value mono">{sales.data?.data?.cycle?.[0]?.avg_days ?? 0} days</div>
              <div className="text-[12.5px] muted">Average time from creation to win across {sales.data?.data?.cycle?.[0]?.deals ?? 0} closed deals.</div>
              <div className="mt-6">
                <DonutChart data={(sales.data?.data?.funnel ?? []).map((f: any) => ({ name: titleCase(f.stage), value: f.count }))} />
              </div>
            </div>
          </div>
        )
      ) : null}

      {tab === 'Revenue' ? (
        revenue.isLoading ? <Spinner /> : (
          <>
            <div className="card card-pad mb-4">
              <div className="text-[14px] font-semibold mb-2">Billed vs collected</div>
              <RevenueChart data={(revenue.data?.data?.monthly ?? []).map((m: any) => ({ label: m.month, billed: m.billed, collected: m.collected }))} />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <div className="card card-pad">
                <div className="text-[14px] font-semibold mb-3">Revenue by product category</div>
                <HorizontalBars data={(revenue.data?.data?.by_product ?? []).filter((p: any) => p.category).map((p: any) => ({ label: p.category, value: p.revenue }))} />
              </div>
              <div className="card card-pad">
                <div className="text-[14px] font-semibold mb-3">Top accounts</div>
                {(revenue.data?.data?.top_accounts ?? []).map((a: any) => (
                  <div key={a.account} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div className="min-w-0 flex-1 text-[12.8px] truncate">{a.account}</div>
                    <span className="mono text-[12.5px]">{inr(a.billed)}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )
      ) : null}

      {tab === 'Forecast' ? (
        <div className="card card-pad">
          <div className="text-[14px] font-semibold mb-1">Weighted forecast by expected close month</div>
          <div className="text-[12px] muted mb-2">Gross pipeline versus probability-weighted value.</div>
          <ForecastChart data={forecast.data?.data ?? []} />
        </div>
      ) : null}

      {tab === 'Delivery' ? (
        projects.isLoading ? <Spinner /> : (
          <div className="card">
            <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="text-[14px] font-semibold">Project profitability</div>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Project</th><th>Account</th><th>Status</th>
                    <th className="text-right">Budget</th><th className="text-right">Spent</th>
                    <th className="text-right">Margin</th><th className="text-right">Progress</th><th>Health</th>
                  </tr>
                </thead>
                <tbody>
                  {(projects.data?.data?.portfolio ?? []).map((p: any) => (
                    <tr key={p.code} style={{ cursor: 'default' }}>
                      <td className="cell-strong">{p.name}</td>
                      <td className="muted">{p.account}</td>
                      <td><Badge value={p.status} /></td>
                      <td className="num">{inrShort(p.budget)}</td>
                      <td className="num">{inrShort(p.spent)}</td>
                      <td className="num" style={{ color: p.margin_pct < 20 ? 'var(--danger)' : 'var(--success)' }}>{p.margin_pct}%</td>
                      <td className="num">{p.progress}%</td>
                      <td><Badge value={p.health} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {tab === 'Support' ? (
        support.isLoading ? <Spinner /> : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="card card-pad">
              <div className="text-[14px] font-semibold mb-3">SLA performance</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div><div className="kpi-label">Tickets</div><div className="kpi-value mono">{support.data?.data?.sla?.total ?? 0}</div></div>
                <div><div className="kpi-label">Breached</div><div className="kpi-value mono" style={{ color: 'var(--danger)' }}>{support.data?.data?.sla?.breached ?? 0}</div></div>
                <div><div className="kpi-label">Avg resolve</div><div className="kpi-value mono">{support.data?.data?.sla?.avg_resolve_hours ?? 0}h</div></div>
              </div>
              <div className="mt-5">
                <div className="text-[12.5px] muted mb-2">By category</div>
                {(support.data?.data?.by_category ?? []).map((c: any) => (
                  <div key={c.category} className="flex items-center gap-3 py-1.5">
                    <span className="text-[12.5px] w-[120px]">{titleCase(c.category)}</span>
                    <span className="badge">{c.count}</span>
                    <span className="ml-auto text-[12px] muted">CSAT {c.avg_csat ?? '—'}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="card card-pad">
              <div className="text-[14px] font-semibold mb-3">Ticket volume</div>
              {(support.data?.data?.volume ?? []).map((v: any) => (
                <div key={v.month} className="flex items-center gap-3 py-1.5">
                  <span className="text-[12.5px] w-[70px]">{v.month}</span>
                  <div style={{ flex: 1, height: 6, background: 'var(--surface-3)', borderRadius: 999 }}>
                    <div style={{ width: `${Math.min(100, (v.tickets / Math.max(1, ...(support.data?.data?.volume ?? []).map((x: any) => x.tickets))) * 100)}%`, height: '100%', background: 'var(--brand)', borderRadius: 999 }} />
                  </div>
                  <span className="mono text-[12px] muted">{v.tickets}</span>
                </div>
              ))}
            </div>
          </div>
        )
      ) : null}

      {tab === 'Marketing' ? (
        marketing.isLoading ? <Spinner /> : (
          <div className="card">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Campaign</th><th>Type</th><th>Status</th>
                    <th className="text-right">Spend</th><th className="text-right">Leads</th>
                    <th className="text-right">Revenue</th><th className="text-right">ROI</th>
                  </tr>
                </thead>
                <tbody>
                  {(marketing.data?.data ?? []).map((c: any) => (
                    <tr key={c.name} style={{ cursor: 'default' }}>
                      <td className="cell-strong">{c.name}</td>
                      <td><Badge value={c.type} /></td>
                      <td><Badge value={c.status} /></td>
                      <td className="num">{inrShort(c.spend)}</td>
                      <td className="num">{c.leads_created}</td>
                      <td className="num">{inrShort(c.revenue)}</td>
                      <td className="num" style={{ color: c.roi_pct >= 0 ? 'var(--success)' : 'var(--danger)' }}>{c.roi_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}
