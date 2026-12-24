import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Plus, Truck } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, inr, titleCase } from '@/lib/format';
import { TransactionWorkspaceDrawer, type WorkspaceTarget } from '@/components/edgetech/TransactionWorkspaceDrawer';

export function ProjectFlowPurchaseOrdersPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [wsTarget, setWsTarget] = useState<WorkspaceTarget | null>(null);
  const [form, setForm] = useState({
    po_number: '', customer_name: '', quotation_id: '', po_value: 950000,
    payment_terms: '60 days credit', delivery_schedule: '8 weeks', warranty_terms: '12 months from commissioning',
    ld_clause: '', retention_amount: 0,
  });
  const posQ = useQuery({ queryKey: ['pf-pos'], queryFn: () => api<{ data: any[] }>('/project-flow/purchase-orders') });
  const commQ = useQuery({ queryKey: ['edgetech-commercial'], queryFn: () => api<{ data: { quotations: any[] } }>('/edgetech/commercial') });

  const createPo = useMutation({
    mutationFn: () => api('/project-flow/purchase-orders', {
      method: 'POST',
      body: { ...form, quotation_id: form.quotation_id || undefined, po_value: Number(form.po_value), retention_amount: Number(form.retention_amount) },
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-pos'] }); setOpen(false); push('Customer PO logged and compared with quotation'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  const verify = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api(`/project-flow/purchase-orders/${id}/verify`, { method: 'POST', body: { status } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-pos'] }); push('PO verification updated'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (posQ.isLoading) return <Spinner />;
  const rows = posQ.data?.data ?? [];
  const quotes = commQ.data?.data?.quotations ?? [];

  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Customer PO Management</h1>
          <p className="page-sub">Stage 13 · Verify incoming POs automatically against approved quotations before booking Sales Orders.</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> Log Customer PO</button>
      </div>

      <div className="space-y-4">
        {rows.length === 0 ? <div className="card p-8 text-center muted">No customer POs received yet.</div> : rows.map((po) => (
          <div key={po.id} className="card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[14px] mono">
                  <button type="button" className="hover:underline" style={{ color: 'var(--brand)' }} onClick={() => setWsTarget({ entityType: 'customer_po', id: po.id })}>
                    {po.po_number}
                  </button>{' '}
                  <span className="font-normal muted">· {po.customer_name}</span>
                </div>
                <div className="text-[12px] muted">Linked quote: <span className="mono">{po.quotation_ref || '—'}</span> · Value: <strong>{inr(po.po_value)}</strong> (+GST {inr(po.gst_amount)}) · Retention: {inr(po.retention_amount)}</div>
              </div>
              <div className="flex items-center gap-2">
                <Badge value={po.has_deviation ? 'warning' : 'success'} label={po.has_deviation ? 'Deviation Identified' : 'Matched'} />
                <Badge value={po.status === 'order_booked' ? 'success' : po.status === 'approved' ? 'brand' : 'info'} label={titleCase(po.status)} />
                {po.status !== 'order_booked' ? (
                  <button className="btn btn-primary btn-sm" onClick={() => verify.mutate({ id: po.id, status: po.status === 'approved' ? 'order_booked' : 'approved' })}>
                    <CheckCircle2 size={13} /> {po.status === 'approved' ? 'Book Order' : 'Approve PO'}
                  </button>
                ) : null}
              </div>
            </div>

            {Array.isArray(po.comparison_matrix) && po.comparison_matrix.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--line)' }}>
                <table className="table w-full">
                  <thead><tr><th>Parameter</th><th>Approved Quotation</th><th>Customer PO</th><th>Result</th></tr></thead>
                  <tbody>
                    {po.comparison_matrix.map((m: any, i: number) => (
                      <tr key={i}>
                        <td className="font-medium text-[12.5px]">{m.parameter}</td>
                        <td className="text-[12.5px] muted">{m.quotation}</td>
                        <td className="text-[12.5px]">{m.po}</td>
                        <td>
                          <Badge value={m.result === 'Match' ? 'success' : 'warning'} label={m.result} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <Modal open={open} title="Log Customer PO & Run Verification" onClose={() => setOpen(false)} footer={
        <>
          <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn btn-primary btn-sm" disabled={!form.po_number || !form.customer_name || createPo.isPending} onClick={() => createPo.mutate()}>Save &amp; Verify PO</button>
        </>
      }>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className="label">PO number *</label><input className="input mono" value={form.po_number} onChange={(e) => setForm({ ...form, po_number: e.target.value })} /></div>
          <div><label className="label">Customer *</label><input className="input" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} /></div>
          <div className="sm:col-span-2">
            <label className="label">Compare with quotation</label>
            <select className="select" value={form.quotation_id} onChange={(e) => setForm({ ...form, quotation_id: e.target.value })}>
              <option value="">None (manual)</option>
              {quotes.map((qt) => <option key={qt.id} value={qt.id}>{qt.quote_number} — {qt.customer_name} ({inr(qt.subtotal)})</option>)}
            </select>
          </div>
          <div><label className="label">PO value (₹) *</label><input type="number" className="input" value={form.po_value} onChange={(e) => setForm({ ...form, po_value: Number(e.target.value) })} /></div>
          <div><label className="label">Retention (₹)</label><input type="number" className="input" value={form.retention_amount} onChange={(e) => setForm({ ...form, retention_amount: Number(e.target.value) })} /></div>
          <div><label className="label">Payment terms</label><input className="input" value={form.payment_terms} onChange={(e) => setForm({ ...form, payment_terms: e.target.value })} /></div>
          <div><label className="label">Delivery schedule</label><input className="input" value={form.delivery_schedule} onChange={(e) => setForm({ ...form, delivery_schedule: e.target.value })} /></div>
          <div><label className="label">Warranty terms</label><input className="input" value={form.warranty_terms} onChange={(e) => setForm({ ...form, warranty_terms: e.target.value })} /></div>
          <div><label className="label">LD clause</label><input className="input" value={form.ld_clause} onChange={(e) => setForm({ ...form, ld_clause: e.target.value })} /></div>
        </div>
      </Modal>
      <TransactionWorkspaceDrawer target={wsTarget} onClose={() => setWsTarget(null)} onNavigate={setWsTarget} />
    </div>
  );
}

export function ProjectFlowExecutionPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [wsTarget, setWsTarget] = useState<WorkspaceTarget | null>(null);
  const q = useQuery({ queryKey: ['pf-exec'], queryFn: () => api<{ data: any[] }>('/project-flow/execution') });
  const upd = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) => api(`/project-flow/execution/${id}`, { method: 'PATCH', body }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-exec'] }); push('Execution status updated'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  if (q.isLoading) return <Spinner />;
  const rows = q.data?.data ?? [];
  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Order Execution Tracking</h1>
          <p className="page-sub">Stage 15 · Live ERP visibility across BOM, MRP, Procurement, Production, Quality &amp; Ready for Dispatch.</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3">
        {rows.length === 0 ? <div className="card p-8 text-center muted">No active production orders yet.</div> : rows.map((r) => (
          <div key={r.id} className="card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[14px] mono">
                  <button type="button" className="hover:underline" style={{ color: 'var(--brand)' }} onClick={() => setWsTarget({ entityType: 'production', id: r.id })}>
                    {r.so_number}
                  </button>{' '}
                  · <span className="muted font-normal">{r.production_order_no || 'PROD-PENDING'}</span>
                </div>
                <div className="text-[12px] muted">BOM: {r.bom_ref || '—'} · Dept: {r.responsible_dept} · Target completion: {r.planned_completion ? fmtDate(r.planned_completion) : '—'}</div>
              </div>
              <div className="flex items-center gap-2">
                <select className="select text-[12px] py-1" value={r.stage} onChange={(e) => upd.mutate({ id: r.id, body: { stage: e.target.value } })}>
                  {['order_released', 'engineering', 'material_planning', 'procurement', 'production', 'quality', 'ready_for_dispatch'].map((s) => (
                    <option key={s} value={s}>{titleCase(s)}</option>
                  ))}
                </select>
                <span className="mono font-bold text-[13px]">{r.progress_pct}%</span>
              </div>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}>
              <div className="h-full rounded-full transition-all" style={{ width: `${r.progress_pct}%`, background: '#0284c7' }} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-[12px]">
              <div className="p-2 rounded-lg" style={{ background: 'var(--surface-2)' }}><span className="muted block text-[10.5px]">MRP / Material</span><strong>{r.material_planning_status}</strong></div>
              <div className="p-2 rounded-lg" style={{ background: 'var(--surface-2)' }}><span className="muted block text-[10.5px]">Procurement</span><strong>{r.procurement_status}</strong></div>
              <div className="p-2 rounded-lg" style={{ background: 'var(--surface-2)' }}><span className="muted block text-[10.5px]">Manufacturing</span><strong>{r.manufacturing_status}</strong></div>
            </div>
          </div>
        ))}
      </div>
      <TransactionWorkspaceDrawer target={wsTarget} onClose={() => setWsTarget(null)} onNavigate={setWsTarget} />
    </div>
  );
}

export function ProjectFlowQualityDispatchPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [qcOpen, setQcOpen] = useState(false);
  const [dspOpen, setDspOpen] = useState(false);
  const [wsTarget, setWsTarget] = useState<WorkspaceTarget | null>(null);
  const [qcForm, setQcForm] = useState({ so_number: 'SO-EDGE-000128', equipment_tag: '', inspection_type: 'FAT', result: 'passed', quality_remarks: '' });
  const [dspForm, setDspForm] = useState({ so_number: 'SO-EDGE-000128', delivery_challan: '', transporter: '', vehicle_no: '', lr_number: '', eway_bill_ref: '', dispatch_qty: 1, delivery_address: '' });

  const q = useQuery({ queryKey: ['pf-qd'], queryFn: () => api<{ data: { qc_inspections: any[]; dispatches: any[] } }>('/project-flow/quality-dispatch') });
  const addQc = useMutation({
    mutationFn: () => api('/project-flow/qc-inspections', { method: 'POST', body: qcForm }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-qd'] }); setQcOpen(false); push('QC inspection logged'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  const addDsp = useMutation({
    mutationFn: () => api('/project-flow/dispatches', { method: 'POST', body: { ...dspForm, dispatch_qty: Number(dspForm.dispatch_qty) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-qd'] }); setDspOpen(false); push('Dispatch recorded'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (q.isLoading) return <Spinner />;
  const qcRows = q.data?.data?.qc_inspections ?? [];
  const dspRows = q.data?.data?.dispatches ?? [];

  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Quality &amp; Dispatch</h1>
          <p className="page-sub">Stage 16 · QC / QA / FAT / NCR inspections alongside Delivery Challan, LR, E-way bill &amp; POD dispatch tracking.</p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-sm" onClick={() => setQcOpen(true)}><Plus size={14} /> Log QC / FAT</button>
          <button className="btn btn-primary btn-sm" onClick={() => setDspOpen(true)}><Truck size={14} /> New Dispatch</button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-3 font-semibold text-[13.5px]" style={{ borderBottom: '1px solid var(--line)' }}>Quality Inspections (QC / FAT / NCR)</div>
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead><tr><th>Ref</th><th>SO Number</th><th>Tag</th><th>Type</th><th>Result</th><th>Certificate / Remarks</th></tr></thead>
            <tbody>
              {qcRows.map((r) => (
                <tr key={r.id}>
                  <td className="mono font-semibold text-[12px]">{r.inspection_ref}</td>
                  <td className="mono text-[12px]">{r.so_number}</td>
                  <td className="text-[12px]">{r.equipment_tag || '—'}</td>
                  <td><Badge value="info" label={r.inspection_type} /></td>
                  <td><Badge value={r.result === 'passed' ? 'success' : r.result === 'failed' ? 'danger' : 'warning'} label={titleCase(r.result)} /></td>
                  <td className="text-[12px] muted">{r.certificate_ref ? `${r.certificate_ref} · ` : ''}{r.quality_remarks || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-3 font-semibold text-[13.5px]" style={{ borderBottom: '1px solid var(--line)' }}>Dispatches (DC / LR / E-Way / POD)</div>
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead><tr><th>Dispatch #</th><th>SO / DC</th><th>Transporter / Vehicle</th><th>LR / E-Way</th><th>Qty</th><th>Expected Delivery</th><th>Status</th></tr></thead>
            <tbody>
              {dspRows.map((d) => (
                <tr key={d.id}>
                  <td className="mono font-semibold text-[12px]">
                    <button type="button" className="hover:underline" style={{ color: 'var(--brand)' }} onClick={() => setWsTarget({ entityType: 'dispatch', id: d.id })}>
                      {d.dispatch_no}
                    </button>
                  </td>
                  <td className="text-[12px] mono">{d.so_number}<div className="muted text-[11px]">{d.delivery_challan || '—'}</div></td>
                  <td className="text-[12px]">{d.transporter || '—'}<div className="muted text-[11px] mono">{d.vehicle_no || ''}</div></td>
                  <td className="text-[12px] mono">{d.lr_number || '—'}<div className="muted text-[11px]">{d.eway_bill_ref || ''}</div></td>
                  <td className="num mono">{d.dispatch_qty}</td>
                  <td className="text-[12px] muted">{d.expected_delivery ? fmtDate(d.expected_delivery) : '—'}</td>
                  <td>
                    {d.dispatch_hold ? (
                      <Badge value="danger" label="Payment Hold" />
                    ) : (
                      <Badge value={d.status === 'delivered' ? 'success' : 'brand'} label={titleCase(d.status)} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={qcOpen} title="Log QC / FAT Inspection" onClose={() => setQcOpen(false)} footer={<button className="btn btn-primary btn-sm" onClick={() => addQc.mutate()}>Save Inspection</button>}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">SO number</label><input className="input mono" value={qcForm.so_number} onChange={(e) => setQcForm({ ...qcForm, so_number: e.target.value })} /></div>
          <div><label className="label">Equipment tag</label><input className="input" value={qcForm.equipment_tag} onChange={(e) => setQcForm({ ...qcForm, equipment_tag: e.target.value })} /></div>
          <div><label className="label">Type</label><select className="select" value={qcForm.inspection_type} onChange={(e) => setQcForm({ ...qcForm, inspection_type: e.target.value })}>{['QC', 'QA', 'FAT', 'ITP', 'MTC'].map((t) => <option key={t}>{t}</option>)}</select></div>
          <div><label className="label">Result</label><select className="select" value={qcForm.result} onChange={(e) => setQcForm({ ...qcForm, result: e.target.value })}>{['pending', 'passed', 'failed', 'conditional'].map((t) => <option key={t}>{t}</option>)}</select></div>
          <div className="col-span-2"><label className="label">Remarks</label><textarea className="input" rows={2} value={qcForm.quality_remarks} onChange={(e) => setQcForm({ ...qcForm, quality_remarks: e.target.value })} /></div>
        </div>
      </Modal>
      <Modal open={dspOpen} title="New Dispatch" onClose={() => setDspOpen(false)} footer={<button className="btn btn-primary btn-sm" onClick={() => addDsp.mutate()}>Save Dispatch</button>}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">SO number</label><input className="input mono" value={dspForm.so_number} onChange={(e) => setDspForm({ ...dspForm, so_number: e.target.value })} /></div>
          <div><label className="label">Delivery challan</label><input className="input" value={dspForm.delivery_challan} onChange={(e) => setDspForm({ ...dspForm, delivery_challan: e.target.value })} /></div>
          <div><label className="label">Transporter</label><input className="input" value={dspForm.transporter} onChange={(e) => setDspForm({ ...dspForm, transporter: e.target.value })} /></div>
          <div><label className="label">Vehicle no.</label><input className="input mono" value={dspForm.vehicle_no} onChange={(e) => setDspForm({ ...dspForm, vehicle_no: e.target.value })} /></div>
          <div><label className="label">LR number</label><input className="input mono" value={dspForm.lr_number} onChange={(e) => setDspForm({ ...dspForm, lr_number: e.target.value })} /></div>
          <div><label className="label">E-way bill</label><input className="input mono" value={dspForm.eway_bill_ref} onChange={(e) => setDspForm({ ...dspForm, eway_bill_ref: e.target.value })} /></div>
          <div className="col-span-2"><label className="label">Delivery address</label><input className="input" value={dspForm.delivery_address} onChange={(e) => setDspForm({ ...dspForm, delivery_address: e.target.value })} /></div>
        </div>
      </Modal>
      <TransactionWorkspaceDrawer target={wsTarget} onClose={() => setWsTarget(null)} onNavigate={setWsTarget} />
    </div>
  );
}

export function ProjectFlowInvoicesPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [payAmt, setPayAmt] = useState(0);
  const [wsTarget, setWsTarget] = useState<WorkspaceTarget | null>(null);
  const [form, setForm] = useState({ invoice_type: 'tax_invoice', so_number: 'SO-EDGE-000128', customer_name: '', invoice_value: 1000000, gst_pct: 18, retention_amount: 0, tds_amount: 0, due_date: '' });

  const q = useQuery({ queryKey: ['pf-invs'], queryFn: () => api<{ data: any[] }>('/project-flow/invoices') });
  const create = useMutation({
    mutationFn: () => api('/project-flow/invoices', { method: 'POST', body: { ...form, invoice_value: Number(form.invoice_value), gst_pct: Number(form.gst_pct), retention_amount: Number(form.retention_amount), tds_amount: Number(form.tds_amount) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-invs'] }); setOpen(false); push('Invoice created'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  const pay = useMutation({
    mutationFn: () => api(`/project-flow/invoices/${payTarget.id}/record-payment`, { method: 'POST', body: { amount: Number(payAmt) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-invs'] }); setPayTarget(null); push('Payment recorded'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (q.isLoading) return <Spinner />;
  const rows = q.data?.data ?? [];
  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Invoice &amp; Collection</h1>
          <p className="page-sub">Stage 18 · Proforma, tax, milestone &amp; progressive billing with retention, TDS, and receivables tracking.</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> New Invoice</button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4"><div className="text-[11.5px] muted">Total Invoiced</div><div className="text-[22px] font-bold mt-1">{inr(rows.reduce((s, r) => s + Number(r.total_amount || 0), 0))}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted">Collected</div><div className="text-[22px] font-bold mt-1">{inr(rows.reduce((s, r) => s + Number(r.payment_received || 0), 0))}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted">Outstanding</div><div className="text-[22px] font-bold mt-1">{inr(rows.reduce((s, r) => s + Number(r.outstanding_amount || 0), 0))}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted">Retention Held</div><div className="text-[22px] font-bold mt-1">{inr(rows.reduce((s, r) => s + Number(r.retention_amount || 0), 0))}</div></div>
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead><tr><th>Invoice #</th><th>Customer / SO</th><th>Type</th><th className="text-right">Total</th><th className="text-right">Received</th><th className="text-right">Outstanding</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono font-semibold text-[12px]">
                    <button type="button" className="hover:underline" style={{ color: 'var(--brand)' }} onClick={() => setWsTarget({ entityType: 'invoice', id: r.id })}>
                      {r.invoice_no}
                    </button>
                  </td>
                  <td><div className="font-medium text-[12.5px]">{r.customer_name}</div><div className="text-[11px] muted mono">{r.so_number || '—'}</div></td>
                  <td className="text-[12px]">{titleCase(r.invoice_type)}</td>
                  <td className="num mono">{inr(r.total_amount)}</td>
                  <td className="num mono">{inr(r.payment_received)}</td>
                  <td className="num mono font-semibold">{inr(r.outstanding_amount)}</td>
                  <td><Badge value={r.status === 'fully_paid' ? 'success' : r.status === 'overdue' ? 'danger' : 'warning'} label={titleCase(r.status)} /></td>
                  <td className="num">
                    {Number(r.outstanding_amount || 0) > 0 ? (
                      <button className="btn btn-sm" onClick={() => { setPayTarget(r); setPayAmt(Number(r.outstanding_amount || 0)); }}>Record Payment</button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} title="New Invoice" onClose={() => setOpen(false)} footer={<button className="btn btn-primary btn-sm" disabled={!form.customer_name} onClick={() => create.mutate()}>Create Invoice</button>}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Type</label><select className="select" value={form.invoice_type} onChange={(e) => setForm({ ...form, invoice_type: e.target.value })}>{['proforma_invoice', 'tax_invoice', 'milestone_billing', 'progressive_billing'].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</select></div>
          <div><label className="label">SO number</label><input className="input mono" value={form.so_number} onChange={(e) => setForm({ ...form, so_number: e.target.value })} /></div>
          <div className="col-span-2"><label className="label">Customer *</label><input className="input" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} /></div>
          <div><label className="label">Taxable value (₹)</label><input type="number" className="input" value={form.invoice_value} onChange={(e) => setForm({ ...form, invoice_value: Number(e.target.value) })} /></div>
          <div><label className="label">GST %</label><input type="number" className="input" value={form.gst_pct} onChange={(e) => setForm({ ...form, gst_pct: Number(e.target.value) })} /></div>
          <div><label className="label">Retention (₹)</label><input type="number" className="input" value={form.retention_amount} onChange={(e) => setForm({ ...form, retention_amount: Number(e.target.value) })} /></div>
          <div><label className="label">Due date</label><input type="date" className="input" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></div>
        </div>
      </Modal>

      <Modal open={Boolean(payTarget)} title={`Record Payment · ${payTarget?.invoice_no ?? ''}`} onClose={() => setPayTarget(null)} footer={<button className="btn btn-primary btn-sm" onClick={() => pay.mutate()}>Save Payment</button>}>
        <label className="label">Amount received (₹)</label>
        <input type="number" className="input" value={payAmt} onChange={(e) => setPayAmt(Number(e.target.value))} />
      </Modal>
      <TransactionWorkspaceDrawer target={wsTarget} onClose={() => setWsTarget(null)} onNavigate={setWsTarget} />
    </div>
  );
}

export function ProjectFlowClosuresPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [wsTarget, setWsTarget] = useState<WorkspaceTarget | null>(null);
  const q = useQuery({ queryKey: ['pf-closures'], queryFn: () => api<{ data: any[] }>('/project-flow/closures') });
  const upd = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) => api(`/project-flow/closures/${id}`, { method: 'PATCH', body }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-closures'] }); push('Closure status updated'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  if (q.isLoading) return <Spinner />;
  const rows = q.data?.data ?? [];
  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Project Closure</h1>
          <p className="page-sub">Stage 20 · Operational completion, payment settlement, and active warranty/AMC obligations tracked separately.</p>
        </div>
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead><tr><th>Project</th><th className="text-right">Order Value</th><th className="text-right">Outstanding</th><th>Operational</th><th>Commercial</th><th>Warranty / AMC</th><th>Closure Status</th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={7} className="text-center py-8 muted">No project closures recorded yet.</td></tr> : rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button type="button" className="mono font-semibold text-[12px] hover:underline" style={{ color: 'var(--brand)' }} onClick={() => setWsTarget({ entityType: 'closure', id: r.id })}>
                      {r.project_code}
                    </button>
                    <div className="text-[12px] muted">{r.project_name}</div>
                  </td>
                  <td className="num mono">{inr(r.final_order_value)}</td>
                  <td className="num mono">{inr(r.outstanding_amount)}</td>
                  <td><Badge value={r.operational_status === 'completed' ? 'success' : 'brand'} label={titleCase(r.operational_status)} /></td>
                  <td><Badge value={r.commercial_status === 'closed' ? 'success' : 'warning'} label={titleCase(r.commercial_status)} /></td>
                  <td className="text-[12px]">{r.warranty_active ? <Badge value="info" label="Warranty Active" /> : '—'} {r.amc_opportunity ? <Badge value="brand" label="AMC Opp" /> : null}</td>
                  <td>
                    <select className="select text-[12px] py-1" value={r.closure_status} onChange={(e) => upd.mutate({ id: r.id, body: { closure_status: e.target.value } })}>
                      {['successfully_completed', 'commercially_closed', 'operationally_closed', 'warranty_active', 'lost', 'cancelled', 'abandoned', 'on_hold'].map((s) => (
                        <option key={s} value={s}>{titleCase(s)}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card p-3.5 text-[12px] flex items-center gap-2 muted">
        <AlertTriangle size={15} className="shrink-0" style={{ color: 'var(--warning)' }} />
        A project may be operationally completed while payment collection or warranty/AMC obligations remain active. Track each independently above.
      </div>
      <TransactionWorkspaceDrawer target={wsTarget} onClose={() => setWsTarget(null)} onNavigate={setWsTarget} />
    </div>
  );
}
