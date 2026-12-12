import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, IndianRupee, Printer, ReceiptText } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, inr } from '@/lib/format';

export default function InvoiceDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { push } = useToast();
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('neft');
  const [reference, setReference] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api<{ data: any }>(`/invoices/${id}`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['invoice', id] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const issue = useMutation({
    mutationFn: () => api(`/invoices/${id}/issue`, { method: 'POST' }),
    onSuccess: () => { refresh(); push('Document issued'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const convert = useMutation({
    mutationFn: () => api(`/invoices/${id}/convert-to-tax-invoice`, { method: 'POST' }),
    onSuccess: () => { refresh(); push('Tax invoice raised from proforma'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const pay = useMutation({
    mutationFn: () => api('/payments', {
      method: 'POST',
      body: {
        account_id: inv.account_id,
        amount: Number(amount),
        mode,
        reference,
        allocations: [{ invoiceId: id, amount: Number(amount) }],
      },
    }),
    onSuccess: () => { refresh(); setPayOpen(false); setAmount(''); push('Payment recorded and allocated'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (isLoading) return <Spinner />;
  if (error || !data?.data) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Invoice could not be loaded</div>
        <div className="text-[13px] muted mt-1">{(error as any)?.message ?? 'This invoice was not found in the active workspace.'}</div>
        <div className="mt-4"><Link to="/invoices" className="btn btn-sm"><ArrowLeft size={13} /> Back to invoices</Link></div>
      </div>
    );
  }
  const inv = {
    ...data.data,
    items: Array.isArray(data.data.items) ? data.data.items : [],
    payments: Array.isArray(data.data.payments) ? data.data.payments : [],
  };
  const supplier = inv.supplier ?? {};

  return (
    <div>
      <div className="page-head">
        <div>
          <Link to="/invoices" className="breadcrumb"><ArrowLeft size={12} /> Invoices</Link>
          <h1 className="page-title">{inv.code}</h1>
          <p className="page-sub">
            {inv.doc_type === 'proforma' ? 'Proforma invoice' : 'Tax invoice'} · {inv.account_name ?? 'No account'} · {fmtDate(inv.invoice_date)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge value={inv.status} />
          <button className="btn btn-sm" onClick={() => window.print()}><Printer size={14} /> Print</button>
          {inv.status === 'draft' && can('invoices:issue') ? (
            <button className="btn btn-primary btn-sm" onClick={() => issue.mutate()}>
              <BadgeCheck size={14} /> Issue document
            </button>
          ) : null}
          {inv.doc_type === 'proforma' && can('invoices:issue') ? (
            <button className="btn btn-sm" onClick={() => convert.mutate()}>Convert to tax invoice</button>
          ) : null}
          {['issued', 'partially_paid', 'overdue'].includes(inv.status) && can('payments:write') ? (
            <button className="btn btn-sm" onClick={() => { setAmount(String(inv.balance)); setPayOpen(true); }}>
              <IndianRupee size={14} /> Record payment
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-3.5 items-start">
        <div className="card p-4 sm:p-7 min-w-0">
          <div className="flex justify-between gap-4 sm:gap-6 flex-wrap">
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Supplier</div>
              <div className="text-[16px] font-semibold mt-1">{supplier.legal_name ?? supplier.name}</div>
              <div className="text-[12px] muted mt-1 whitespace-pre-line">
                {supplier.address_line1 ?? ''}{supplier.address_line1 ? '\n' : ''}
                {[supplier.city, supplier.state].filter(Boolean).join(', ')}
              </div>
              <div className="text-[12px] mt-1 mono">GSTIN {supplier.gstin ?? '—'}</div>
            </div>
            <div className="text-left sm:text-right">
              <div className="serif text-[26px]" style={{ color: 'var(--ink)' }}>
                {inv.doc_type === 'proforma' ? 'Proforma invoice' : 'Tax invoice'}
              </div>
              <div className="text-[12px] muted mt-1 mono">{inv.code}</div>
              <div className="text-[12px] muted">Date {fmtDate(inv.invoice_date)}</div>
              <div className="text-[12px] muted">Due {fmtDate(inv.due_date)}</div>
              <div className="text-[12px] muted mt-1">Place of supply: {inv.place_of_supply ?? '—'}</div>
            </div>
          </div>

          <div className="mt-6 pt-5" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="text-[11px] uppercase tracking-wider muted">Billed to</div>
            <div className="text-[14px] font-semibold mt-1">{inv.account_name ?? '—'}</div>
            <div className="text-[12px] muted">{inv.billing_address ?? ''}</div>
            <div className="text-[12px] muted">{[inv.account_city, inv.account_state].filter(Boolean).join(', ')}</div>
            <div className="text-[12px] mono mt-1">GSTIN {inv.account_gstin ?? '—'}</div>
          </div>

          <div className="table-wrap mt-6">
            <table className="data">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Description</th>
                  <th>HSN/SAC</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th style={{ textAlign: 'right' }}>Rate</th>
                  <th style={{ textAlign: 'right' }}>Disc %</th>
                  <th style={{ textAlign: 'right' }}>GST %</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {inv.items.map((it: any, i: number) => (
                  <tr key={it.id} style={{ cursor: 'default' }}>
                    <td className="muted">{i + 1}</td>
                    <td>{it.description}</td>
                    <td className="mono muted">{it.hsn_sac ?? '—'}</td>
                    <td className="num">{Number(it.quantity)}</td>
                    <td className="num">{inr(it.unit_price)}</td>
                    <td className="num">{Number(it.discount_pct)}%</td>
                    <td className="num">{Number(it.gst_rate)}%</td>
                    <td className="num mono">{inr(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end mt-6">
            <div className="w-full sm:w-[320px]">
              <div className="space-y-1.5 text-[13px]">
                <Line label="Subtotal" value={inr(inv.subtotal)} />
                <Line label="Discount" value={`− ${inr(inv.discount_total)}`} />
                <Line label="Taxable value" value={inr(inv.taxable_value)} />
                {Number(inv.igst) > 0 ? <Line label="IGST" value={inr(inv.igst)} /> : (
                  <>
                    <Line label="CGST" value={inr(inv.cgst)} />
                    <Line label="SGST" value={inr(inv.sgst)} />
                  </>
                )}
                <Line label="Round off" value={inr(inv.round_off)} />
                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8, marginTop: 6 }}>
                  <Line label="Total" value={inr(inv.total)} strong />
                  <Line label="Paid" value={inr(inv.amount_paid)} />
                  <Line label="Balance due" value={inr(inv.balance)} strong />
                </div>
              </div>
              <div className="text-[11.5px] muted mt-4 leading-relaxed">
                {inv.doc_type === 'proforma'
                  ? 'This is a proforma invoice. It is not a statutory tax document and cannot be used for input tax credit.'
                  : 'Payment due within the agreed credit period. Interest may apply on delayed payments.'}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-3">Payments received</div>
            {inv.payments?.length ? (
              <div className="space-y-2">
                {inv.payments.map((p: any, i: number) => (
                  <div key={i} className="flex items-center justify-between text-[12.5px] py-1.5" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div>
                      <div className="mono">{p.code}</div>
                      <div className="text-[11px] muted">{p.mode} · {fmtDate(p.received_on)}</div>
                    </div>
                    <span className="mono font-medium">{inr(p.amount)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[12.5px] muted">No payment allocated yet.</div>
            )}
            <div className="mt-3 flex items-center justify-between text-[13px]">
              <span className="muted">Outstanding</span>
              <span className="mono font-semibold">{inr(inv.balance)}</span>
            </div>
          </div>

          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-2">Document trail</div>
            <div className="timeline">
              <div className="timeline-item">
                <div className="text-[12.5px]">Created</div>
                <div className="text-[11px] muted">{fmtDate(inv.created_at)}</div>
              </div>
              {inv.issued_at ? (
                <div className="timeline-item">
                  <div className="text-[12.5px]">Issued</div>
                  <div className="text-[11px] muted">{fmtDate(inv.issued_at)}</div>
                </div>
              ) : null}
              <div className="timeline-item">
                <div className="text-[12.5px]">Status</div>
                <div className="text-[11px] muted"><Badge value={inv.status} /></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={payOpen}
        title={`Record payment against ${inv.code}`}
        onClose={() => setPayOpen(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setPayOpen(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={!amount || pay.isPending} onClick={() => pay.mutate()}>
              <ReceiptText size={14} /> {pay.isPending ? 'Posting…' : 'Post payment'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Amount (₹)</label>
            <input className="input" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <div className="hint">Outstanding balance {inr(inv.balance)}. Allocation is posted transactionally.</div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Mode</label>
              <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
                {['upi', 'neft', 'rtgs', 'cheque', 'cash', 'card', 'razorpay'].map((m) => (
                  <option key={m} value={m}>{m.toUpperCase()}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Reference</label>
              <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no." />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={strong ? 'font-medium' : 'muted'}>{label}</span>
      <span className={`mono ${strong ? 'font-semibold' : ''}`}>{value}</span>
    </div>
  );
}
