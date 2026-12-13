import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, BadgeIndianRupee, Landmark, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, KpiCard, Spinner } from '@/components/ui/Primitives';
import { BrandedReportHeader } from '@/components/ui/CompanyBrand';
import { fmtDate, inr, inrShort } from '@/lib/format';

export default function Finance() {
  const aging = useQuery({ queryKey: ['finance-aging'], queryFn: () => api<{ data: any[] }>('/finance/aging') });
  const gst = useQuery({ queryKey: ['finance-gst'], queryFn: () => api<{ data: any[] }>('/finance/gst-summary') });
  const collections = useQuery({ queryKey: ['finance-collections'], queryFn: () => api<{ data: any }>('/finance/collections') });

  if (aging.isLoading || gst.isLoading || collections.isLoading) return <Spinner />;

  const rows = aging.data?.data ?? [];
  const totals = rows.reduce(
    (acc, r) => ({
      current: acc.current + r.current, d1: acc.d1 + r.d1_30, d31: acc.d31 + r.d31_60,
      d61: acc.d61 + r.d61_90, d90: acc.d90 + r.d90_plus, total: acc.total + r.total,
    }),
    { current: 0, d1: 0, d31: 0, d61: 0, d90: 0, total: 0 },
  );
  const gstRows = gst.data?.data ?? [];
  const gstTotals = gstRows.reduce(
    (a, r) => ({ taxable: a.taxable + r.taxable_value, cgst: a.cgst + r.cgst, sgst: a.sgst + r.sgst, igst: a.igst + r.igst, total: a.total + r.total }),
    { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 },
  );

  return (
    <div className="printable-report">
      <BrandedReportHeader
        title="GST & receivables report"
        subtitle="Ageing, tax liability and collection risk across the ledger"
        onPrint={() => window.print()}
        printLabel="Print GST & ageing"
        actions={<Link to="/invoices" className="btn btn-sm">Open invoices</Link>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 mb-4">
        <KpiCard label="Total receivable" value={inrShort(totals.total)} sub={`${rows.length} accounts with balance`} icon={<Wallet size={16} />} tone="warning" />
        <KpiCard label="Not yet due" value={inrShort(totals.current)} sub="Within credit terms" icon={<Landmark size={16} />} tone="success" />
        <KpiCard label="Over 60 days" value={inrShort(totals.d61 + totals.d90)} sub="Escalate to collections" icon={<AlertTriangle size={16} />} tone="danger" />
        <KpiCard label="GST collected" value={inrShort(gstTotals.cgst + gstTotals.sgst + gstTotals.igst)} sub={`On ${inrShort(gstTotals.taxable)} taxable value`} icon={<BadgeIndianRupee size={16} />} tone="info" />
      </div>

      <div className="card mb-4">
        <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="text-[14px] font-semibold">Receivables ageing</div>
          <div className="text-[12px] muted">Bucketed by days past due date</div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Customer</th>
                <th style={{ textAlign: 'right' }}>Not due</th>
                <th style={{ textAlign: 'right' }}>1–30</th>
                <th style={{ textAlign: 'right' }}>31–60</th>
                <th style={{ textAlign: 'right' }}>61–90</th>
                <th style={{ textAlign: 'right' }}>90+</th>
                <th style={{ textAlign: 'right' }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.account_id} style={{ cursor: 'default' }}>
                  <td className="cell-strong">{r.account_name}</td>
                  <td className="num">{inr(r.current)}</td>
                  <td className="num">{inr(r.d1_30)}</td>
                  <td className="num">{inr(r.d31_60)}</td>
                  <td className="num" style={{ color: r.d61_90 ? 'var(--warning)' : undefined }}>{inr(r.d61_90)}</td>
                  <td className="num" style={{ color: r.d90_plus ? 'var(--danger)' : undefined }}>{inr(r.d90_plus)}</td>
                  <td className="num mono font-semibold">{inr(r.total)}</td>
                </tr>
              ))}
              {!rows.length ? <tr><td colSpan={7} className="text-center muted py-6">Nothing outstanding.</td></tr> : null}
            </tbody>
            {rows.length ? (
              <tfoot>
                <tr style={{ background: 'var(--surface-2)' }}>
                  <td className="cell-strong">Total</td>
                  <td className="num mono">{inr(totals.current)}</td>
                  <td className="num mono">{inr(totals.d1)}</td>
                  <td className="num mono">{inr(totals.d31)}</td>
                  <td className="num mono">{inr(totals.d61)}</td>
                  <td className="num mono">{inr(totals.d90)}</td>
                  <td className="num mono font-semibold">{inr(totals.total)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3.5 items-start">
        <div className="card">
          <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="text-[14px] font-semibold">GST summary by period</div>
            <div className="text-[12px] muted">Tax invoices only, drafts excluded</div>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Period</th>
                  <th style={{ textAlign: 'right' }}>Taxable</th>
                  <th style={{ textAlign: 'right' }}>CGST</th>
                  <th style={{ textAlign: 'right' }}>SGST</th>
                  <th style={{ textAlign: 'right' }}>IGST</th>
                  <th style={{ textAlign: 'right' }}>Invoices</th>
                </tr>
              </thead>
              <tbody>
                {gstRows.map((r) => (
                  <tr key={r.period} style={{ cursor: 'default' }}>
                    <td className="cell-strong">{r.period}</td>
                    <td className="num">{inr(r.taxable_value)}</td>
                    <td className="num">{inr(r.cgst)}</td>
                    <td className="num">{inr(r.sgst)}</td>
                    <td className="num">{inr(r.igst)}</td>
                    <td className="num">{r.documents}</td>
                  </tr>
                ))}
                {!gstRows.length ? <tr><td colSpan={6} className="text-center muted py-6">No issued invoices yet.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card card-pad">
            <div className="text-[14px] font-semibold mb-3">Due in the next 15 days</div>
            <div className="space-y-2">
              {(collections.data?.data?.due_soon ?? []).map((d: any) => (
                <div key={d.id} className="flex items-center gap-2 py-1.5" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium mono">{d.code}</div>
                    <div className="text-[11px] muted truncate">{d.account_name} · due {fmtDate(d.due_date)}</div>
                  </div>
                  <span className="mono text-[12.5px]">{inr(d.balance)}</span>
                </div>
              ))}
              {!(collections.data?.data?.due_soon ?? []).length ? <div className="text-[13px] muted">Nothing due in the near term.</div> : null}
            </div>
          </div>

          <div className="card card-pad">
            <div className="text-[14px] font-semibold mb-3">Recent receipts</div>
            <div className="space-y-2">
              {(collections.data?.data?.recent_payments ?? []).map((p: any) => (
                <div key={p.id} className="flex items-center gap-2 py-1.5" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium mono">{p.code}</div>
                    <div className="text-[11px] muted truncate">{p.account_name} · {p.mode.toUpperCase()}</div>
                  </div>
                  <span className="mono text-[12.5px]">{inr(p.amount)}</span>
                  <Badge value={p.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
