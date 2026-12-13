import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Eye, FileDown, FileText, Plus, Printer, Send, ShoppingCart, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveBrandColor, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { QuotationPrintSheet } from '@/components/commercial/QuotationPrintSheet';
import { fmtDate, inr } from '@/lib/format';

interface Item {
  product_id: string | null;
  description: string;
  hsn_sac: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  gst_rate: number;
}

export default function QuotationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { push } = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [dirty, setDirty] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [previewMode, setPreviewMode] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['quotation', id],
    queryFn: () => api<{ data: any }>(`/quotations/${id}`),
  });

  const { data: products } = useQuery({
    queryKey: ['ref', 'products'],
    queryFn: () => api<{ data: any[] }>('/products?pageSize=200'),
  });

  useEffect(() => {
    if (data?.data?.items && !dirty) {
      setItems(
        data.data.items.map((i: any) => ({
          product_id: i.product_id, description: i.description, hsn_sac: i.hsn_sac ?? '',
          quantity: Number(i.quantity), unit_price: Number(i.unit_price),
          discount_pct: Number(i.discount_pct), gst_rate: Number(i.gst_rate),
        })),
      );
    }
  }, [data, dirty]);

  const save = useMutation({
    mutationFn: () => api(`/quotations/${id}`, { method: 'PATCH', body: { items } }),
    onSuccess: () => {
      setDirty(false);
      qc.invalidateQueries({ queryKey: ['quotation', id] });
      qc.invalidateQueries({ queryKey: ['quotations'] });
      push('Quotation saved');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const action = (path: string, message: string, redirect?: string) =>
    api(path, { method: 'POST', body: {} })
      .then(() => {
        qc.invalidateQueries({ queryKey: ['quotation', id] });
        qc.invalidateQueries({ queryKey: ['quotations'] });
        qc.invalidateQueries({ queryKey: ['approvals'] });
        push(message);
        if (redirect) navigate(redirect);
      })
      .catch((e) => push(e.message, 'error'));

  const reject = useMutation({
    mutationFn: () =>
      api(`/quotations/${id}/reject`, {
        method: 'POST',
        body: { comments: rejectReason.trim() || undefined },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['quotation', id] });
      qc.invalidateQueries({ queryKey: ['quotations'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      setRejectOpen(false);
      setRejectReason('');
      push('Quotation declined');
    },
    onError: (e: any) => push(e.message ?? 'Could not decline quotation', 'error'),
  });

  const totals = useMemo(() => {
    const interstate = data?.data?.place_of_supply
      ? data.data.place_of_supply !== data.data.supplier?.state_code
      : false;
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
    return { subtotal, discount, taxable, cgst, sgst, igst, total, roundOff: total - (taxable + cgst + sgst + igst), interstate };
  }, [items, data]);

  if (isLoading) return <Spinner />;
  if (error || !data?.data) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Quotation could not be loaded</div>
        <div className="text-[13px] muted mt-1">{(error as any)?.message ?? 'This quotation was not found in the active workspace.'}</div>
        <div className="mt-4"><Link to="/quotations" className="btn btn-sm"><ArrowLeft size={13} /> Back to quotations</Link></div>
      </div>
    );
  }
  const q = data.data;
  const locked = q.status === 'approved' || q.status === 'accepted';
  const supplier = q.supplier ?? {};
  const supplierSettings = (supplier.settings && typeof supplier.settings === 'object' ? supplier.settings : {}) as Record<string, any>;
  const brandColor = resolveBrandColor(supplier.brand_color);

  const update = (idx: number, patch: Partial<Item>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    setDirty(true);
  };

  const addRow = () => {
    setItems((prev) => [...prev, { product_id: null, description: '', hsn_sac: '', quantity: 1, unit_price: 0, discount_pct: 0, gst_rate: 18 }]);
    setDirty(true);
  };

  const pickProduct = (idx: number, productId: string) => {
    const p = (products?.data ?? []).find((x) => x.id === productId);
    if (!p) return;
    update(idx, {
      product_id: p.id, description: p.name, hsn_sac: p.hsn_sac ?? '',
      unit_price: Number(p.list_price), gst_rate: Number(p.gst_rate),
    });
  };

  return (
    <div>
      <div className="no-print">
      <div className="page-head">
        <div>
          <Link to="/quotations" className="breadcrumb"><ArrowLeft size={12} /> Quotations</Link>
          <h1 className="page-title">{q.title}</h1>
          <p className="page-sub">
            {q.code} · {q.account_name ?? 'No account'} · valid until {fmtDate(q.valid_until)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge value={q.status} />
          <div className="inline-flex items-center rounded-[10px] p-0.5" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
            <button
              type="button"
              className="px-2.5 py-1 text-[12px] font-medium rounded-[8px] transition-colors whitespace-nowrap"
              style={!previewMode ? { background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'var(--shadow-sm)' } : { color: 'var(--ink-muted)' }}
              onClick={() => setPreviewMode(false)}
            >
              <span className="inline-flex items-center gap-1.5"><FileText size={12} /> {locked ? 'Details' : 'Edit & terms'}</span>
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
          <button type="button" className="btn btn-sm whitespace-nowrap" onClick={() => window.print()}>
            <Printer size={14} /> Print
          </button>
          {q.status === 'draft' && can('quotations:write') ? (
            <button className="btn btn-sm" onClick={() => action(`/quotations/${id}/send`, 'Quotation sent for approval')}>
              <Send size={14} /> Send
            </button>
          ) : null}
          {['draft', 'sent'].includes(q.status) && can('quotations:approve') ? (
            <>
              <button className="btn btn-sm" onClick={() => action(`/quotations/${id}/approve`, 'Quotation approved')}>
                <Check size={14} /> Approve
              </button>
              <button className="btn btn-sm" style={{ color: 'var(--danger)' }} onClick={() => setRejectOpen(true)}>
                <X size={14} /> Decline
              </button>
            </>
          ) : null}
          {q.status === 'approved' && can('orders:write') ? (
            <button className="btn btn-sm" onClick={() => action(`/quotations/${id}/convert-to-order`, 'Sales order created', '/sales-orders')}>
              <ShoppingCart size={14} /> To sales order
            </button>
          ) : null}
          {['approved', 'accepted'].includes(q.status) && can('invoices:write') ? (
            <button className="btn btn-primary btn-sm" onClick={() => action(`/invoices/from-quotation/${id}`, 'Invoice drafted', '/invoices')}>
              <FileDown size={14} /> Create invoice
            </button>
          ) : null}
        </div>
      </div>

      {previewMode ? (
        <div className="py-2">
          <QuotationPrintSheet
            quotation={q}
            itemsOverride={items}
            totalsOverride={totals}
          />
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-3.5 items-start">
        <div className="card min-w-0 overflow-hidden">
          <div style={{ height: 4, background: brandColor }} />
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="flex items-center gap-3 min-w-0">
              <CompanyLogoMark
                logoUrl={resolveCompanyLogoUrl(supplierSettings)}
                name={supplier.legal_name ?? supplier.name}
                initials={supplier.logo_initials}
                brandColor={brandColor}
                height={30}
              />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold truncate">{supplier.legal_name ?? supplier.name ?? 'Line items'}</div>
                <div className="text-[11.5px] muted truncate">
                  {[supplier.gstin ? `GSTIN ${supplier.gstin}` : null, `${items.length} line item(s)`].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
            {!locked && can('quotations:write') ? (
              <div className="flex gap-2">
                <button className="btn btn-sm" onClick={addRow}><Plus size={13} /> Add line</button>
                <button className="btn btn-primary btn-sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                  {save.isPending ? 'Saving…' : 'Save lines'}
                </button>
              </div>
            ) : null}
          </div>
          <div className="table-wrap">
            <table className="data compact">
              <thead>
                <tr>
                  <th style={{ minWidth: 176 }}>Item</th>
                  <th style={{ width: 86 }}>HSN/SAC</th>
                  <th style={{ width: 64, textAlign: 'right' }}>Qty</th>
                  <th style={{ width: 86, textAlign: 'right' }}>Rate</th>
                  <th style={{ width: 68, textAlign: 'right' }}>Disc %</th>
                  <th style={{ width: 68, textAlign: 'right' }}>GST %</th>
                  <th style={{ width: 96, textAlign: 'right' }}>Amount</th>
                  {!locked ? <th style={{ width: 40 }} /> : null}
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const gross = item.quantity * item.unit_price;
                  const net = gross * (1 - item.discount_pct / 100) * (1 + item.gst_rate / 100);
                  return (
                    <tr key={idx} style={{ cursor: 'default' }}>
                      <td>
                        <div className="flex flex-col gap-1">
                        <select
                          className="select"
                          style={{ height: 30, fontSize: 12 }}
                          value={item.product_id ?? ''}
                          disabled={locked}
                          onChange={(e) => pickProduct(idx, e.target.value)}
                        >
                          <option value="">Custom line…</option>
                          {(products?.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <input
                          className="input"
                          style={{ height: 30, fontSize: 12 }}
                          value={item.description}
                          placeholder="Description"
                          disabled={locked}
                          onChange={(e) => update(idx, { description: e.target.value })}
                        />
                        </div>
                      </td>
                      <td>
                        <input className="input" style={{ height: 30, width: 90, fontSize: 12 }} value={item.hsn_sac}
                               disabled={locked} onChange={(e) => update(idx, { hsn_sac: e.target.value })} />
                      </td>
                      <td>
                        <input className="input" type="number" style={{ height: 30, fontSize: 12, textAlign: 'right' }} value={item.quantity}
                               disabled={locked} onChange={(e) => update(idx, { quantity: Number(e.target.value) })} />
                      </td>
                      <td>
                        <input className="input" type="number" style={{ height: 30, fontSize: 12, textAlign: 'right' }} value={item.unit_price}
                               disabled={locked} onChange={(e) => update(idx, { unit_price: Number(e.target.value) })} />
                      </td>
                      <td>
                        <input className="input" type="number" style={{ height: 30, fontSize: 12, textAlign: 'right' }} value={item.discount_pct}
                               disabled={locked} onChange={(e) => update(idx, { discount_pct: Number(e.target.value) })} />
                      </td>
                      <td>
                        <input className="input" type="number" style={{ height: 30, fontSize: 12, textAlign: 'right' }} value={item.gst_rate}
                               disabled={locked} onChange={(e) => update(idx, { gst_rate: Number(e.target.value) })} />
                      </td>
                      <td className="num mono">{inr(net)}</td>
                      {!locked ? (
                        <td>
                          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => { setItems((p) => p.filter((_, i) => i !== idx)); setDirty(true); }}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!items.length ? <div className="empty text-[13px]">No line items yet — add your first line.</div> : null}
          </div>
        </div>

        <div className="space-y-4">
          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-3">Summary</div>
            <div className="space-y-2 text-[13px]">
              <Row label="Subtotal" value={inr(totals.subtotal)} />
              <Row label="Discount" value={`− ${inr(totals.discount)}`} />
              <Row label="Taxable value" value={inr(totals.taxable)} strong />
              {totals.interstate ? (
                <Row label="IGST" value={inr(totals.igst)} />
              ) : (
                <>
                  <Row label="CGST" value={inr(totals.cgst)} />
                  <Row label="SGST" value={inr(totals.sgst)} />
                </>
              )}
              <Row label="Round off" value={inr(totals.roundOff)} />
              <div style={{ borderTop: '1px solid var(--line)', marginTop: 8, paddingTop: 8 }}>
                <Row label="Total" value={inr(totals.total)} strong big />
              </div>
            </div>
            <div className="mt-3 text-[11.5px] muted">
              {totals.interstate ? 'Interstate supply — IGST applied.' : 'Intra-state supply — CGST + SGST applied.'}
              {' '}Place of supply {q.place_of_supply ?? '—'} vs supplier {q.supplier?.state_code ?? '—'}.
            </div>
          </div>

          <div className="card card-pad">
            <div className="text-[13px] font-semibold mb-2">Commercial terms</div>
            <dl className="kv" style={{ gridTemplateColumns: '120px 1fr' }}>
              <dt>Advance</dt><dd>{Number(q.advance_pct)}%</dd>
              <dt>Account</dt><dd>{q.account_name ?? '—'}</dd>
              <dt>Opportunity</dt><dd>{q.opportunity_name ?? '—'}</dd>
              <dt>Owner</dt><dd>{q.owner_name ?? '—'}</dd>
              <dt>Approved</dt><dd>{q.approved_at ? fmtDate(q.approved_at) : 'Pending'}</dd>
            </dl>
            {q.terms ? <p className="text-[12px] muted mt-3">{q.terms}</p> : null}
          </div>
        </div>
      </div>
      )}
      </div>

      <div className="print-only">
        <QuotationPrintSheet
          quotation={q}
          itemsOverride={items}
          totalsOverride={totals}
        />
      </div>

      <Modal
        open={rejectOpen}
        title={`Decline quotation ${q.code}`}
        onClose={() => !reject.isPending && setRejectOpen(false)}
        width={420}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={reject.isPending} onClick={() => setRejectOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={reject.isPending}
              onClick={() => reject.mutate()}
            >
              {reject.isPending ? 'Declining…' : 'Decline quotation'}
            </button>
          </>
        }
      >
        <div>
          <label className="label">Reason / feedback (optional)</label>
          <textarea
            className="textarea"
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Margin too low, revise payment terms…"
          />
        </div>
      </Modal>
    </div>
  );
}

function Row({ label, value, strong, big }: { label: string; value: string; strong?: boolean; big?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={strong ? 'font-medium' : 'muted'}>{label}</span>
      <span className={`mono ${strong ? 'font-semibold' : ''}`} style={big ? { fontSize: 17 } : undefined}>{value}</span>
    </div>
  );
}
