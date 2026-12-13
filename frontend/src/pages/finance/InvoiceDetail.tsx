import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Eye, FileText, IndianRupee, Plus, Printer, ReceiptText, Save, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveBrandColor, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { InvoicePrintSheet } from '@/components/finance/InvoicePrintSheet';
import { fmtDate, gstStateLabel, inr } from '@/lib/format';

interface InvoiceItemDraft {
  product_id: string | null;
  description: string;
  hsn_sac: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  gst_rate: number;
}

export default function InvoiceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { push } = useToast();
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('neft');
  const [reference, setReference] = useState('');
  const [items, setItems] = useState<InvoiceItemDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api<{ data: any }>(`/invoices/${id}`),
  });

  const { data: products } = useQuery({
    queryKey: ['ref', 'products'],
    queryFn: () => api<{ data: any[] }>('/products?pageSize=200'),
  });

  useEffect(() => {
    if (Array.isArray(data?.data?.items) && !dirty) {
      setItems(
        data.data.items.map((it: any) => ({
          product_id: it.product_id ?? null,
          description: it.description ?? '',
          hsn_sac: it.hsn_sac ?? '',
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          discount_pct: Number(it.discount_pct ?? 0),
          gst_rate: Number(it.gst_rate ?? 18),
        })),
      );
    }
  }, [data, dirty]);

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

  const saveDraft = useMutation({
    mutationFn: () => api(`/invoices/${id}`, { method: 'PATCH', body: { items } }),
    onSuccess: () => {
      setDirty(false);
      refresh();
      push('Draft invoice updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not save invoice lines', 'error'),
  });

  const deleteDraft = useMutation({
    mutationFn: () => api(`/invoices/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      push('Draft invoice deleted');
      navigate('/invoices');
    },
    onError: (e: any) => push(e.message ?? 'Could not delete draft', 'error'),
  });

  const previewTotals = useMemo(() => {
    const interstate = Boolean(data?.data?.is_interstate);
    let subtotal = 0, discount = 0, taxable = 0, cgst = 0, sgst = 0, igst = 0;
    items.forEach((i) => {
      const gross = i.quantity * i.unit_price;
      const disc = (gross * i.discount_pct) / 100;
      const t = gross - disc;
      const tax = (t * i.gst_rate) / 100;
      subtotal += gross; discount += disc; taxable += t;
      if (interstate) igst += tax; else { cgst += tax / 2; sgst += tax / 2; }
    });
    const total = Math.round(taxable + cgst + sgst + igst);
    return { subtotal, discount, taxable, cgst, sgst, igst, total, roundOff: total - (taxable + cgst + sgst + igst) };
  }, [items, data?.data?.is_interstate]);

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
  const isDraftEditable = inv.status === 'draft' && can('invoices:write');
  const updateItem = (idx: number, patch: Partial<InvoiceItemDraft>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    setDirty(true);
  };
  const pickProduct = (idx: number, productId: string) => {
    const p = (products?.data ?? []).find((x) => x.id === productId);
    if (!p) return;
    updateItem(idx, {
      product_id: p.id,
      description: p.name,
      hsn_sac: p.hsn_sac ?? '',
      unit_price: Number(p.list_price),
      gst_rate: Number(p.gst_rate ?? 18),
    });
  };
  const addLine = () => {
    setItems((prev) => [...prev, { product_id: null, description: '', hsn_sac: '', quantity: 1, unit_price: 0, discount_pct: 0, gst_rate: 18 }]);
    setDirty(true);
  };
  const shownSubtotal = isDraftEditable ? previewTotals.subtotal : inv.subtotal;
  const shownDiscount = isDraftEditable ? previewTotals.discount : inv.discount_total;
  const shownTaxable = isDraftEditable ? previewTotals.taxable : inv.taxable_value;
  const shownIgst = isDraftEditable ? previewTotals.igst : inv.igst;
  const shownCgst = isDraftEditable ? previewTotals.cgst : inv.cgst;
  const shownSgst = isDraftEditable ? previewTotals.sgst : inv.sgst;
  const shownRoundOff = isDraftEditable ? previewTotals.roundOff : inv.round_off;
  const shownTotal = isDraftEditable ? previewTotals.total : inv.total;

  const supplierSettings = (supplier.settings && typeof supplier.settings === 'object' ? supplier.settings : {}) as Record<string, any>;
  const brandColor = resolveBrandColor(supplier.brand_color);

  return (
    <div>
      {/* Screen workspace (hidden during window.print so printed output uses the clean A4 sheet) */}
      <div className="no-print">
      <div className="page-head">
        <div>
          <Link to="/invoices" className="breadcrumb"><ArrowLeft size={12} /> Invoices</Link>
          <h1 className="page-title">{inv.code}</h1>
          <p className="page-sub">
            {inv.doc_type === 'proforma' ? 'Proforma invoice' : inv.doc_type === 'credit_note' ? 'Credit note' : 'Tax invoice'} · {inv.account_name ?? 'No account'} · {fmtDate(inv.invoice_date)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge value={inv.status} />
          <div className="inline-flex items-center rounded-[10px] p-0.5" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
            <button
              type="button"
              className="px-2.5 py-1 text-[12px] font-medium rounded-[8px] transition-colors whitespace-nowrap"
              style={!previewMode ? { background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'var(--shadow-sm)' } : { color: 'var(--ink-muted)' }}
              onClick={() => setPreviewMode(false)}
            >
              <span className="inline-flex items-center gap-1.5"><FileText size={12} /> {isDraftEditable ? 'Edit & ledger' : 'Details'}</span>
            </button>
            <button
              type="button"
              className="px-2.5 py-1 text-[12px] font-medium rounded-[8px] transition-colors whitespace-nowrap"
              style={previewMode ? { background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'var(--shadow-sm)' } : { color: 'var(--ink-muted)' }}
              onClick={() => setPreviewMode(true)}
            >
              <span className="inline-flex items-center gap-1.5"><Eye size={12} /> Print preview</span>
            </button>
          </div>
          <Link to={`/invoices/${id}/print`} className="btn btn-sm whitespace-nowrap">
            Full print view
          </Link>
          <button className="btn btn-sm whitespace-nowrap" onClick={() => window.print()}><Printer size={14} /> Print</button>
          {isDraftEditable ? (
            <button className="btn btn-sm" style={{ color: 'var(--danger)' }} onClick={() => setDeleteOpen(true)}>
              <Trash2 size={14} /> Delete draft
            </button>
          ) : null}
          {inv.status === 'draft' && can('invoices:issue') ? (
            <button className="btn btn-primary btn-sm" disabled={issue.isPending || dirty} title={dirty ? 'Save line item changes before issuing' : undefined} onClick={() => issue.mutate()}>
              <BadgeCheck size={14} /> Issue document
            </button>
          ) : null}
          {inv.doc_type === 'proforma' && !['void', 'cancelled'].includes(inv.status) && can('invoices:issue') ? (
            <button className="btn btn-sm" onClick={() => convert.mutate()}>Convert to tax invoice</button>
          ) : null}
          {['issued', 'partially_paid', 'overdue'].includes(inv.status) && can('payments:write') ? (
            <button className="btn btn-sm" onClick={() => { setAmount(String(inv.balance)); setPayOpen(true); }}>
              <IndianRupee size={14} /> Record payment
            </button>
          ) : null}
        </div>
      </div>

      {previewMode ? (
        <div className="py-2">
          <InvoicePrintSheet
            invoice={inv}
            itemsOverride={isDraftEditable ? items : undefined}
            totalsOverride={isDraftEditable ? previewTotals : undefined}
          />
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-3.5 items-start">
        <div className="card overflow-hidden min-w-0">
          <div style={{ height: 4, background: brandColor }} />
          <div className="p-4 sm:p-7">
          <div className="flex justify-between gap-4 sm:gap-6 flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <CompanyLogoMark
                  logoUrl={resolveCompanyLogoUrl(supplierSettings)}
                  name={supplier.legal_name ?? supplier.name}
                  initials={supplier.logo_initials}
                  brandColor={brandColor}
                  height={34}
                />
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wider muted">Supplier</div>
                  <div className="text-[16px] font-semibold truncate">{supplier.legal_name ?? supplier.name}</div>
                </div>
              </div>
              <div className="text-[12px] muted mt-2 whitespace-pre-line">
                {supplier.address_line1 ?? ''}{supplier.address_line1 ? '\n' : ''}
                {[supplier.city, supplier.state, supplier.pincode].filter(Boolean).join(', ')}
              </div>
              <div className="text-[12px] mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
                <span className="mono">GSTIN {supplier.gstin ?? '—'}</span>
                {supplier.pan ? <span className="mono muted">PAN {supplier.pan}</span> : null}
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="serif text-[26px]" style={{ color: 'var(--ink)' }}>
                {inv.doc_type === 'proforma' ? 'Proforma invoice' : inv.doc_type === 'credit_note' ? 'Credit note' : 'Tax invoice'}
              </div>
              <div className="text-[12px] muted mt-1 mono">{inv.code}</div>
              <div className="text-[12px] muted">Date {fmtDate(inv.invoice_date)}</div>
              <div className="text-[12px] muted">Due {fmtDate(inv.due_date)}</div>
              <div className="text-[12px] muted mt-1">Place of supply: {gstStateLabel(inv.place_of_supply, inv.account_state)}</div>
            </div>
          </div>

          <div className="mt-6 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4" style={{ borderTop: '1px solid var(--line)' }}>
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Billed to</div>
              <div className="text-[14px] font-semibold mt-1">{inv.account_name ?? '—'}</div>
              <div className="text-[12px] muted">{inv.billing_address ?? ''}</div>
              <div className="text-[12px] muted">{[inv.account_city, inv.account_state, inv.account_pincode].filter(Boolean).join(', ')}</div>
              <div className="text-[12px] mono mt-1">GSTIN {inv.account_gstin ?? 'Unregistered'}</div>
            </div>
            {(inv.sales_order_code || inv.quotation_code || inv.project_code) ? (
              <div className="sm:text-right">
                <div className="text-[11px] uppercase tracking-wider muted">Linked references</div>
                <div className="mt-1 space-y-0.5 text-[12px]">
                  {inv.sales_order_code ? <div>Sales order: <span className="mono font-medium">{inv.sales_order_code}</span></div> : null}
                  {inv.quotation_code ? <div>Quotation: <span className="mono font-medium">{inv.quotation_code}</span></div> : null}
                  {inv.project_code ? <div>Project: <span className="mono font-medium">{inv.project_code}</span></div> : null}
                </div>
              </div>
            ) : null}
          </div>

          {isDraftEditable ? (
            <div className="mt-6 flex items-center justify-between gap-2">
              <div className="text-[12.5px] font-semibold">Line items (Draft)</div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-sm" onClick={addLine}><Plus size={13} /> Add line</button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!dirty || saveDraft.isPending}
                  onClick={() => saveDraft.mutate()}
                >
                  <Save size={13} /> {saveDraft.isPending ? 'Saving…' : 'Save lines'}
                </button>
              </div>
            </div>
          ) : null}

          <div className="table-wrap mt-3">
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
                  {isDraftEditable ? <th style={{ width: 40 }} /> : null}
                </tr>
              </thead>
              <tbody>
                {isDraftEditable ? (
                  items.map((it, i) => {
                    const gross = it.quantity * it.unit_price;
                    const lineTotal = gross * (1 - it.discount_pct / 100) * (1 + it.gst_rate / 100);
                    return (
                      <tr key={i} style={{ cursor: 'default' }}>
                        <td className="muted">{i + 1}</td>
                        <td>
                          <div className="flex flex-col gap-1">
                            <select
                              className="select"
                              style={{ height: 28, fontSize: 12 }}
                              value={it.product_id ?? ''}
                              onChange={(e) => pickProduct(i, e.target.value)}
                            >
                              <option value="">Custom line…</option>
                              {(products?.data ?? []).map((p) => (
                                <option key={p.id} value={p.id}>{p.name}</option>
                              ))}
                            </select>
                            <input
                              className="input"
                              style={{ height: 28, fontSize: 12 }}
                              value={it.description}
                              placeholder="Item description"
                              onChange={(e) => updateItem(i, { description: e.target.value })}
                            />
                          </div>
                        </td>
                        <td>
                          <input className="input mono" style={{ height: 28, width: 84, fontSize: 12 }} value={it.hsn_sac} onChange={(e) => updateItem(i, { hsn_sac: e.target.value })} />
                        </td>
                        <td>
                          <input className="input" type="number" style={{ height: 28, width: 64, fontSize: 12, textAlign: 'right' }} value={it.quantity} onChange={(e) => updateItem(i, { quantity: Number(e.target.value) })} />
                        </td>
                        <td>
                          <input className="input" type="number" style={{ height: 28, width: 86, fontSize: 12, textAlign: 'right' }} value={it.unit_price} onChange={(e) => updateItem(i, { unit_price: Number(e.target.value) })} />
                        </td>
                        <td>
                          <input className="input" type="number" style={{ height: 28, width: 64, fontSize: 12, textAlign: 'right' }} value={it.discount_pct} onChange={(e) => updateItem(i, { discount_pct: Number(e.target.value) })} />
                        </td>
                        <td>
                          <input className="input" type="number" style={{ height: 28, width: 64, fontSize: 12, textAlign: 'right' }} value={it.gst_rate} onChange={(e) => updateItem(i, { gst_rate: Number(e.target.value) })} />
                        </td>
                        <td className="num mono">{inr(lineTotal)}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-icon"
                            onClick={() => { setItems((p) => p.filter((_, idx) => idx !== i)); setDirty(true); }}
                            title="Remove line"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  inv.items.map((it: any, i: number) => (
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
                  ))
                )}
              </tbody>
            </table>
            {isDraftEditable && !items.length ? (
              <div className="empty text-[13px]">No line items yet — add at least one line before issuing.</div>
            ) : null}
          </div>

          <div className="flex justify-end mt-6">
            <div className="w-full sm:w-[320px]">
              <div className="space-y-1.5 text-[13px]">
                <Line label="Subtotal" value={inr(shownSubtotal)} />
                <Line label="Discount" value={`− ${inr(shownDiscount)}`} />
                <Line label="Taxable value" value={inr(shownTaxable)} />
                {inv.is_interstate || Number(shownIgst) > 0 ? <Line label="IGST" value={inr(shownIgst)} /> : (
                  <>
                    <Line label="CGST" value={inr(shownCgst)} />
                    <Line label="SGST" value={inr(shownSgst)} />
                  </>
                )}
                <Line label="Round off" value={inr(shownRoundOff)} />
                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8, marginTop: 6 }}>
                  <Line label="Total" value={inr(shownTotal)} strong />
                  <Line label="Paid" value={inr(inv.amount_paid)} />
                  <Line label="Balance due" value={inr(isDraftEditable ? Math.max(0, shownTotal - Number(inv.amount_paid || 0)) : inv.balance)} strong />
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
      )}
      </div>

      {/* Print-only A4 branded invoice output */}
      <div className="print-only">
        <InvoicePrintSheet
          invoice={inv}
          itemsOverride={isDraftEditable ? items : undefined}
          totalsOverride={isDraftEditable ? previewTotals : undefined}
        />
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

      <Modal
        open={deleteOpen}
        title={`Delete draft ${inv.code}?`}
        onClose={() => !deleteDraft.isPending && setDeleteOpen(false)}
        width={400}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={deleteDraft.isPending} onClick={() => setDeleteOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-danger btn-sm" disabled={deleteDraft.isPending} onClick={() => deleteDraft.mutate()}>
              <Trash2 size={13} /> {deleteDraft.isPending ? 'Deleting…' : 'Delete draft'}
            </button>
          </>
        }
      >
        <p className="text-[13px] muted">
          This permanently deletes draft {inv.doc_type === 'proforma' ? 'proforma' : 'invoice'} <span className="mono font-medium">{inv.code}</span> and its line items. Issued documents cannot be deleted.
        </p>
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
