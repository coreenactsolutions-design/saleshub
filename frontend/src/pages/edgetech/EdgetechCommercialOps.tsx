import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
  Truck,
  Users,
  Wrench,
} from 'lucide-react';
import { api } from '@/lib/api';
import { inr, inrShort } from '@/lib/format';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';

export default function EdgetechCommercialOps({
  initialSection = 'commercial',
  initialTab,
}: {
  initialSection?: 'commercial' | 'operations';
  initialTab?: 'tech' | 'costing' | 'quotes' | 'approvals' | 'erp' | 'service' | 'credits';
}) {
  const qc = useQueryClient();
  const { push } = useToast();
  const [tab, setTab] = useState<'tech' | 'costing' | 'quotes' | 'approvals' | 'erp' | 'service' | 'credits'>(
    initialTab ?? (initialSection === 'operations' ? 'erp' : 'quotes'),
  );

  // Costing calculator state
  const [costForm, setCostForm] = useState({
    project_id: '', raw_material: 450000, bought_out: 180000, labour_cost: 75000,
    overhead_cost: 50000, freight_cost: 25000, installation_cost: 20000,
    target_margin_pct: 20, min_margin_pct: 15, discount_pct: 0, gst_pct: 18,
  });

  // Quotation form state
  const [quoteForm, setQuoteForm] = useState({
    project_id: '', customer_name: '', intermediary_type: 'contractor', zone_code: 'NORTH',
    quote_type: 'commercial', subtotal: 1000000, discount_pct: 0, gst_pct: 18,
    freight_charges: 25000, installation_charges: 20000, gross_margin_pct: 20, is_separate_contractor_quote: false,
  });
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Approval modal state
  const [activeApproval, setActiveApproval] = useState<any>(null);
  const [decisionRemarks, setDecisionRemarks] = useState('');

  // Contribution form
  const [contribForm, setContribForm] = useState({
    project_id: '', order_value: 5000000, user_name: '', zone_code: 'NORTH', contribution_role: 'supporting_zone', credit_pct: 10,
  });

  const { data: commRes, isLoading: loadingComm } = useQuery({
    queryKey: ['edgetech-commercial'],
    queryFn: () => api<{ data: any }>('/edgetech/commercial'),
  });
  const { data: opsRes, isLoading: loadingOps } = useQuery({
    queryKey: ['edgetech-operations'],
    queryFn: () => api<{ data: any }>('/edgetech/operations'),
  });

  const totalCost =
    Number(costForm.raw_material) + Number(costForm.bought_out) + Number(costForm.labour_cost) +
    Number(costForm.overhead_cost) + Number(costForm.freight_cost) + Number(costForm.installation_cost);
  const marginFrac = Math.min(0.8, Math.max(0, Number(costForm.target_margin_pct) / 100));
  const recPrice = marginFrac < 1 ? Math.round(totalCost / (1 - marginFrac)) : totalCost;
  const netPrice = Math.round(recPrice * (1 - Number(costForm.discount_pct) / 100));
  const grossProfit = netPrice - totalCost;
  const effMargin = netPrice > 0 ? ((grossProfit / netPrice) * 100).toFixed(1) : '0.0';
  const markupPct = totalCost > 0 ? ((grossProfit / totalCost) * 100).toFixed(1) : '0.0';

  const comm = commRes?.data ?? {};
  const ops = opsRes?.data ?? {};
  const projects = comm.projects ?? [];
  const defaultProjectId = projects[0]?.id ?? '';

  const saveCostMut = useMutation({
    mutationFn: () =>
      api('/edgetech/costings', {
        method: 'POST',
        body: { ...costForm, project_id: costForm.project_id || defaultProjectId },
      }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-commercial'] }); push('Costing sheet saved and margin checked.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const createQuoteMut = useMutation({
    mutationFn: () => {
      setQuoteError(null);
      return api('/edgetech/quotations', {
        method: 'POST',
        body: { ...quoteForm, project_id: quoteForm.project_id || defaultProjectId },
      });
    },
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['edgetech-commercial'] });
      qc.invalidateQueries({ queryKey: ['edgetech-dashboards'] });
      push(`Quotation ${res.data?.quote_number} generated.`);
    },
    onError: (e: any) => {
      setQuoteError(e.message ?? 'Quotation blocked by backend rules.');
      push('Quotation blocked by validation controls', 'error');
    },
  });

  const approveTeMut = useMutation({
    mutationFn: (id: string) => api(`/edgetech/technical-evaluations/${id}/approve`, { method: 'POST', body: { remarks: 'Approved for costing.' } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-commercial'] }); push('Technical evaluation approved.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const decideMut = useMutation({
    mutationFn: (action: string) =>
      api(`/edgetech/approvals/${activeApproval.id}/action`, { method: 'POST', body: { action, comments: decisionRemarks } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-commercial'] });
      setActiveApproval(null);
      setDecisionRemarks('');
      push('Approval action & audit history recorded.');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const retryErpMut = useMutation({
    mutationFn: (logId: string) => api(`/edgetech/erp-sync/${logId}/retry`, { method: 'POST' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-operations'] }); push('ERP transaction synchronized successfully.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const addContribMut = useMutation({
    mutationFn: () =>
      api('/edgetech/contributions', {
        method: 'POST',
        body: { ...contribForm, project_id: contribForm.project_id || defaultProjectId },
      }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-operations'] }); push('Sales credit allocation saved.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (loadingComm || loadingOps) {
    return <div className="p-10 flex justify-center"><Spinner label="Loading Edgetech commercial & operations…" /></div>;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">
          {initialSection === 'operations' ? 'ERP Orders, Installations, Warranty/AMC & Sales Credits' : 'Technical Evaluation, Costing, Quotations & Approvals'}
        </h1>
        <p className="text-[13px] muted">
          Backend-enforced commercial guardrails, margin validation, ERP sync monitoring with retry, after-sales AMC tracking, and sales credit splits (≤100%).
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--line)' }}>
        {[
          { key: 'quotes', label: 'Quotations', icon: <FileText size={14} /> },
          { key: 'tech', label: 'Technical Evaluation', icon: <ClipboardCheck size={14} /> },
          { key: 'costing', label: 'Costing & Estimation', icon: <Calculator size={14} /> },
          { key: 'approvals', label: `Approvals (${(comm.approvals ?? []).filter((a: any) => a.status === 'pending').length})`, icon: <ShieldCheck size={14} /> },
          { key: 'erp', label: 'Sales Orders & ERP Sync', icon: <Truck size={14} /> },
          { key: 'service', label: 'Installation, Warranty & AMC', icon: <Wrench size={14} /> },
          { key: 'credits', label: 'Sales Credit Allocation', icon: <Users size={14} /> },
        ].map((t) => (
          <button key={t.key} type="button" className={`btn btn-sm ${tab === t.key ? 'btn-primary' : ''}`} onClick={() => setTab(t.key as any)}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* QUOTATIONS */}
      {tab === 'quotes' && (
        <div className="space-y-4">
          <div className="card p-5 space-y-3">
            <h2 className="font-semibold text-[15px]">Generate Backend-Guarded Quotation (EDGE/ZONE/2026-27/QTN/...)</h2>
            <p className="text-[12px] muted">
              The server enforces: Project Registered · Duplicate Verification Complete · Technical Evaluation Approved · Costing Approved · No unresolved ≥90% duplicate hold · Primary Owner Check.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="label">Central Project</label>
                <select className="select" value={quoteForm.project_id || defaultProjectId} onChange={(e) => setQuoteForm({ ...quoteForm, project_id: e.target.value })}>
                  {projects.map((p: any) => <option key={p.id} value={p.id}>{p.project_code} · {p.project_name}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Customer / Intermediary</label>
                <input className="input" value={quoteForm.customer_name} onChange={(e) => setQuoteForm({ ...quoteForm, customer_name: e.target.value })} placeholder="e.g. Contractor A" />
              </div>
              <div>
                <label className="label">Zone</label>
                <select className="select" value={quoteForm.zone_code} onChange={(e) => setQuoteForm({ ...quoteForm, zone_code: e.target.value })}>
                  {['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT'].map((z) => <option key={z} value={z}>{z}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Subtotal (₹)</label>
                <input className="input" type="number" value={quoteForm.subtotal} onChange={(e) => setQuoteForm({ ...quoteForm, subtotal: Number(e.target.value) })} />
              </div>
            </div>
            {quoteError ? (
              <div className="p-3 rounded-xl text-[12.5px] font-medium" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                {quoteError}
              </div>
            ) : null}
            <div className="flex justify-end">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={createQuoteMut.isPending || !(quoteForm.project_id || defaultProjectId) || quoteForm.customer_name.trim().length < 2}
                onClick={() => createQuoteMut.mutate()}
              >
                Validate &amp; Issue Quotation
              </button>
            </div>
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="text-left px-3.5 py-2">Quotation #</th>
                  <th className="text-left px-3.5 py-2">Project</th>
                  <th className="text-left px-3.5 py-2">Customer / Type</th>
                  <th className="text-left px-3.5 py-2">Zone / Owner</th>
                  <th className="text-left px-3.5 py-2">Grand Total</th>
                  <th className="text-left px-3.5 py-2">Margin</th>
                  <th className="text-left px-3.5 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {(comm.quotations ?? []).map((q: any) => (
                  <tr key={q.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="px-3.5 py-2 font-mono font-semibold">{q.quote_number}</td>
                    <td className="px-3.5 py-2">{q.project_code} · {q.project_name}</td>
                    <td className="px-3.5 py-2">{q.restricted ? <span className="badge"><Lock size={11} /> Restricted</span> : `${q.customer_name} (${q.intermediary_type})`}</td>
                    <td className="px-3.5 py-2">{q.zone_code} · {q.owner_name}</td>
                    <td className="px-3.5 py-2 font-semibold">{q.restricted ? '—' : inr(q.grand_total)}</td>
                    <td className="px-3.5 py-2">{q.restricted ? '—' : `${q.gross_margin_pct}%`}</td>
                    <td className="px-3.5 py-2"><span className="badge">{q.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TECHNICAL EVALUATION */}
      {tab === 'tech' && (
        <div className="space-y-4">
          {(comm.technical_evaluations ?? []).map((te: any) => (
            <div key={te.id} className="card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-[15px]">{te.eval_code} · {te.project_code} ({te.project_name})</div>
                  <div className="text-[12.5px] muted">Engineer: {te.assigned_engineer_name} · Drawing: {te.drawing_ref || '—'} · Delivery: {te.estimated_delivery_weeks} wks</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="badge">{te.status}</span>
                  {te.status !== 'approved' ? (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => approveTeMut.mutate(te.id)}>Approve</button>
                  ) : null}
                </div>
              </div>
              <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--line)' }}>
                <table className="w-full text-[12px]">
                  <thead>
                    <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                      <th className="text-left px-3 py-1.5">Requirement</th>
                      <th className="text-left px-3 py-1.5">Customer Spec</th>
                      <th className="text-left px-3 py-1.5">Proposed Spec</th>
                      <th className="text-left px-3 py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(te.compliance_matrix ?? []).map((c: any) => (
                      <tr key={c.requirement} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td className="px-3 py-1.5 font-medium">{c.requirement}</td>
                        <td className="px-3 py-1.5">{c.customer_spec}</td>
                        <td className="px-3 py-1.5">{c.proposed_spec}</td>
                        <td className="px-3 py-1.5"><span className="badge">{c.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {te.deviations ? <div className="text-[12px] muted"><strong>Deviation note:</strong> {te.deviations}</div> : null}
            </div>
          ))}

          {/* Technical Submissions & Consultant Approval */}
          <div className="card overflow-x-auto">
            <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Technical Submissions &amp; Consultant Approvals
            </div>
            <table className="w-full text-[12px]">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="text-left px-3 py-2">Submission #</th>
                  <th className="text-left px-3 py-2">Project</th>
                  <th className="text-left px-3 py-2">Drawing / Rev</th>
                  <th className="text-left px-3 py-2">Consultant</th>
                  <th className="text-left px-3 py-2">Comments</th>
                  <th className="text-left px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {(comm.technical_submissions ?? []).map((ts: any) => (
                  <tr key={ts.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="px-3 py-2 font-mono font-semibold">{ts.submission_no}</td>
                    <td className="px-3 py-2">{ts.project_code} · {ts.project_name}</td>
                    <td className="px-3 py-2">{ts.drawing_ref || '—'} ({ts.revision})</td>
                    <td className="px-3 py-2">{ts.consultant_name || '—'}</td>
                    <td className="px-3 py-2 muted max-w-xs truncate">{ts.consultant_comments || '—'}</td>
                    <td className="px-3 py-2"><span className="badge">{String(ts.status).replace(/_/g, ' ')}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* COSTING */}
      {tab === 'costing' && (
        <div className="space-y-4">
          {!comm.commercial_access ? (
            <div className="card empty">
              <Lock size={24} className="mx-auto mb-2 muted" />
              <div className="font-semibold">Costing &amp; Margin Data Restricted</div>
              <div className="text-[13px] muted mt-1">Only Costing, Finance, and authorized leadership roles can view internal costing sheets.</div>
            </div>
          ) : (
            <>
              <div className="card p-5 space-y-4">
                <h2 className="font-semibold text-[15px]">Cost Estimation Calculator — Selling Price = Cost ÷ (1 − Gross Margin)</h2>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div><label className="label">Project</label><select className="select" value={costForm.project_id || defaultProjectId} onChange={(e) => setCostForm({ ...costForm, project_id: e.target.value })}>{projects.map((p: any) => <option key={p.id} value={p.id}>{p.project_code}</option>)}</select></div>
                  <div><label className="label">Raw Material (₹)</label><input className="input" type="number" value={costForm.raw_material} onChange={(e) => setCostForm({ ...costForm, raw_material: Number(e.target.value) })} /></div>
                  <div><label className="label">Bought-out Items (₹)</label><input className="input" type="number" value={costForm.bought_out} onChange={(e) => setCostForm({ ...costForm, bought_out: Number(e.target.value) })} /></div>
                  <div><label className="label">Labour (₹)</label><input className="input" type="number" value={costForm.labour_cost} onChange={(e) => setCostForm({ ...costForm, labour_cost: Number(e.target.value) })} /></div>
                  <div><label className="label">Mfg Overhead (₹)</label><input className="input" type="number" value={costForm.overhead_cost} onChange={(e) => setCostForm({ ...costForm, overhead_cost: Number(e.target.value) })} /></div>
                  <div><label className="label">Freight (₹)</label><input className="input" type="number" value={costForm.freight_cost} onChange={(e) => setCostForm({ ...costForm, freight_cost: Number(e.target.value) })} /></div>
                  <div><label className="label">Installation (₹)</label><input className="input" type="number" value={costForm.installation_cost} onChange={(e) => setCostForm({ ...costForm, installation_cost: Number(e.target.value) })} /></div>
                  <div><label className="label">Target Margin (%)</label><input className="input" type="number" value={costForm.target_margin_pct} onChange={(e) => setCostForm({ ...costForm, target_margin_pct: Number(e.target.value) })} /></div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-3 p-4 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                  <div><div className="text-[11px] muted">Total Cost</div><div className="text-[17px] font-bold">{inr(totalCost)}</div></div>
                  <div><div className="text-[11px] muted">Selling Price (pre-GST)</div><div className="text-[17px] font-bold" style={{ color: 'var(--brand)' }}>{inr(netPrice)}</div></div>
                  <div><div className="text-[11px] muted">Gross Profit</div><div className="text-[17px] font-bold">{inr(grossProfit)}</div></div>
                  <div><div className="text-[11px] muted">Gross Margin %</div><div className="text-[17px] font-bold" style={{ color: Number(effMargin) < costForm.min_margin_pct ? 'var(--danger)' : 'var(--success)' }}>{effMargin}%</div></div>
                  <div><div className="text-[11px] muted">Markup %</div><div className="text-[17px] font-bold">{markupPct}%</div></div>
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={saveCostMut.isPending || !(costForm.project_id || defaultProjectId)}
                      onClick={() => saveCostMut.mutate()}
                    >
                      {saveCostMut.isPending ? 'Saving…' : 'Save Costing Sheet'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="card overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead>
                    <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                      <th className="text-left px-3.5 py-2">Costing #</th>
                      <th className="text-left px-3.5 py-2">Project</th>
                      <th className="text-left px-3.5 py-2">Total Cost</th>
                      <th className="text-left px-3.5 py-2">Selling Price</th>
                      <th className="text-left px-3.5 py-2">Gross Profit</th>
                      <th className="text-left px-3.5 py-2">Gross Margin %</th>
                      <th className="text-left px-3.5 py-2">Markup %</th>
                      <th className="text-left px-3.5 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(comm.costings ?? []).map((c: any) => (
                      <tr key={c.id} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td className="px-3.5 py-2 font-mono font-semibold">{c.costing_code}</td>
                        <td className="px-3.5 py-2">{c.project_code}</td>
                        <td className="px-3.5 py-2">{inr(c.total_cost)}</td>
                        <td className="px-3.5 py-2 font-semibold">{inr(c.net_selling_price)}</td>
                        <td className="px-3.5 py-2">{inr(c.gross_profit ?? Math.max(0, Number(c.net_selling_price) - Number(c.total_cost)))}</td>
                        <td className="px-3.5 py-2">{c.effective_margin_pct}%</td>
                        <td className="px-3.5 py-2">{c.markup_pct ?? (Number(c.total_cost) > 0 ? (((Number(c.net_selling_price) - Number(c.total_cost)) / Number(c.total_cost)) * 100).toFixed(2) : '0.00')}%</td>
                        <td className="px-3.5 py-2"><span className="badge">{c.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* APPROVALS */}
      {tab === 'approvals' && (
        <div className="space-y-4">
          {/* Configurable Approval Matrix Summary */}
          <div className="card overflow-x-auto">
            <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Configurable Approval Matrix ({(comm.approval_matrix ?? []).length} Active Rules)
            </div>
            <table className="w-full text-[12px]">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="text-left px-3 py-2">Rule Code</th>
                  <th className="text-left px-3 py-2">Transaction Type</th>
                  <th className="text-left px-3 py-2">Policy Rule</th>
                  <th className="text-left px-3 py-2">Region</th>
                  <th className="text-left px-3 py-2">Routing Levels</th>
                  <th className="text-left px-3 py-2">SLA</th>
                </tr>
              </thead>
              <tbody>
                {(comm.approval_matrix ?? []).map((m: any) => (
                  <tr key={m.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="px-3 py-2 font-mono font-semibold">{m.rule_code}</td>
                    <td className="px-3 py-2">{String(m.transaction_type).replace(/_/g, ' ')}</td>
                    <td className="px-3 py-2">{m.rule_name}</td>
                    <td className="px-3 py-2"><span className="badge">{m.region_code}</span></td>
                    <td className="px-3 py-2">{(m.routing_chain ?? []).map((r: any) => `L${r.level}: ${r.role}`).join(' → ')}</td>
                    <td className="px-3 py-2">{m.sla_hours}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3">
            {(comm.approvals ?? []).map((a: any) => (
              <div key={a.id} className="card p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="badge uppercase text-[10px]">{a.approval_type.replace(/_/g, ' ')}</span>
                    <span className="font-mono font-semibold text-[12.5px]">{a.entity_ref}</span>
                    <span className="badge">{String(a.status).replace(/_/g, ' ')}</span>
                  </div>
                  <div className="text-[13px] mt-1">{a.summary}</div>
                  <div className="text-[11.5px] muted mt-0.5">Required Approver: {a.required_role} · Requested by {a.requested_by_name}</div>
                </div>
                {['pending', 'returned', 'clarification_requested', 'resubmitted', 'escalated'].includes(a.status) ? (
                  <button type="button" className="btn btn-primary btn-sm shrink-0" onClick={() => { setActiveApproval(a); setDecisionRemarks(''); }}>
                    Take Action
                  </button>
                ) : (
                  <div className="text-[11.5px] muted text-right">Decided by {a.decided_by_name}: {a.decision_remarks}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ERP SYNC & SALES ORDERS */}
      {tab === 'erp' && (
        <div className="space-y-4">
          <div className="card overflow-x-auto">
            <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>Sales Orders &amp; ERP Execution Status</div>
            <table className="w-full text-[12px]">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="text-left px-3 py-2">SO #</th>
                  <th className="text-left px-3 py-2">Customer / PO</th>
                  <th className="text-left px-3 py-2">Order Value</th>
                  <th className="text-left px-3 py-2">Material</th>
                  <th className="text-left px-3 py-2">Production</th>
                  <th className="text-left px-3 py-2">Dispatch</th>
                  <th className="text-left px-3 py-2">ERP Sync</th>
                </tr>
              </thead>
              <tbody>
                {(ops.sales_orders ?? []).map((so: any) => (
                  <tr key={so.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="px-3 py-2 font-mono font-semibold">{so.so_number}</td>
                    <td className="px-3 py-2"><div>{so.customer_name}</div><div className="text-[11px] muted">{so.customer_po_no}</div></td>
                    <td className="px-3 py-2 font-semibold">{inrShort(so.order_value)}</td>
                    <td className="px-3 py-2"><span className="badge">{so.material_status}</span></td>
                    <td className="px-3 py-2"><span className="badge">{so.production_status}</span></td>
                    <td className="px-3 py-2"><span className="badge">{so.dispatch_status}</span></td>
                    <td className="px-3 py-2"><span className="badge" style={{ background: so.erp_sync_status === 'synced' ? 'var(--success-soft)' : 'var(--danger-soft)', color: so.erp_sync_status === 'synced' ? 'var(--success)' : 'var(--danger)' }}>{so.erp_sync_status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card p-4 space-y-2.5">
            <div className="font-semibold text-[14px]">ERP Integration Logs &amp; Manual Retry</div>
            {(ops.erp_logs ?? []).map((l: any) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <div>
                  <span className="font-mono font-semibold">{l.transaction_ref}</span> · {l.entity_type} · Retries: {l.retry_count}
                  {l.error_message ? <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--danger)' }}>{l.error_message}</div> : null}
                </div>
                {l.status === 'failed' ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => retryErpMut.mutate(l.id)}>
                    <RefreshCw size={13} /> Retry Sync
                  </button>
                ) : (
                  <span className="badge" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}><CheckCircle2 size={12} /> Synced</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* INSTALLATION, WARRANTY, SERVICE & AMC */}
      {tab === 'service' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card p-4 space-y-2.5">
            <h3 className="font-semibold text-[14px]">Installation &amp; Commissioning</h3>
            {(ops.installations ?? []).map((inst: any) => (
              <div key={inst.id} className="p-3 rounded-xl text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <div className="flex justify-between font-semibold"><span>{inst.customer_site}</span><span className="badge">{inst.stage}</span></div>
                <div className="muted text-[11.5px] mt-0.5">{inst.equipment_summary} · Serial: {inst.serial_no}</div>
                {inst.pending_issues ? <div className="text-[11.5px] mt-1">Pending: {inst.pending_issues}</div> : null}
              </div>
            ))}
          </div>

          <div className="card p-4 space-y-2.5">
            <h3 className="font-semibold text-[14px]">AMC Contracts &amp; Renewal Tracking</h3>
            {(ops.amc_contracts ?? []).map((amc: any) => (
              <div key={amc.id} className="p-3 rounded-xl text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <div className="flex justify-between font-semibold"><span>{amc.amc_no} · {amc.customer_name}</span><span className="badge">{amc.status.replace(/_/g, ' ')}</span></div>
                <div className="muted text-[11.5px] mt-0.5">{amc.equipment_coverage} · {inrShort(amc.contract_value)} · {amc.pm_frequency}</div>
              </div>
            ))}
          </div>

          <div className="card p-4 space-y-2.5 lg:col-span-2">
            <h3 className="font-semibold text-[14px]">Service Tickets &amp; Warranty Validation</h3>
            {(ops.service_tickets ?? []).map((t: any) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <div>
                  <div className="font-semibold">{t.ticket_no} · {t.subject}</div>
                  <div className="muted text-[11.5px]">{t.customer_name} · Asset: {t.asset_serial} · Engineer: {t.assigned_engineer}</div>
                </div>
                <div className="flex gap-2">
                  <span className="badge">{t.is_warranty ? 'Under Warranty' : 'Billable'}</span>
                  <span className="badge">{t.priority}</span>
                  <span className="badge">{t.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SALES CREDIT ALLOCATION */}
      {tab === 'credits' && (
        <div className="space-y-4">
          <div className="card p-5 space-y-3">
            <h2 className="font-semibold text-[15px]">Sales Credit Allocation (Backend enforces total ≤ 100% per project)</h2>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <div><label className="label">Project</label><select className="select" value={contribForm.project_id || defaultProjectId} onChange={(e) => setContribForm({ ...contribForm, project_id: e.target.value })}>{projects.map((p: any) => <option key={p.id} value={p.id}>{p.project_code}</option>)}</select></div>
              <div><label className="label">Sales Executive</label><input className="input" value={contribForm.user_name} onChange={(e) => setContribForm({ ...contribForm, user_name: e.target.value })} placeholder="Name" /></div>
              <div><label className="label">Zone</label><select className="select" value={contribForm.zone_code} onChange={(e) => setContribForm({ ...contribForm, zone_code: e.target.value })}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT'].map((z) => <option key={z} value={z}>{z}</option>)}</select></div>
              <div><label className="label">Role</label><select className="select" value={contribForm.contribution_role} onChange={(e) => setContribForm({ ...contribForm, contribution_role: e.target.value })}><option value="primary_owner">Primary Owner</option><option value="lead_generation">Lead Generation</option><option value="supporting_zone">Supporting Zone</option></select></div>
              <div><label className="label">Credit %</label><input className="input" type="number" value={contribForm.credit_pct} onChange={(e) => setContribForm({ ...contribForm, credit_pct: Number(e.target.value) })} /></div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={addContribMut.isPending || !(contribForm.project_id || defaultProjectId) || contribForm.user_name.trim().length < 2}
                onClick={() => addContribMut.mutate()}
              >
                Add Credit Split
              </button>
            </div>
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="text-left px-3.5 py-2">Project</th>
                  <th className="text-left px-3.5 py-2">Sales Person</th>
                  <th className="text-left px-3.5 py-2">Zone</th>
                  <th className="text-left px-3.5 py-2">Contribution Role</th>
                  <th className="text-left px-3.5 py-2">Credit %</th>
                  <th className="text-left px-3.5 py-2">Sales Credit Value</th>
                  <th className="text-left px-3.5 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {(ops.contributions ?? []).map((c: any) => (
                  <tr key={c.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="px-3.5 py-2 font-mono font-semibold">{c.project_code}</td>
                    <td className="px-3.5 py-2">{c.user_name}</td>
                    <td className="px-3.5 py-2">{c.zone_code}</td>
                    <td className="px-3.5 py-2">{c.contribution_role.replace(/_/g, ' ')}</td>
                    <td className="px-3.5 py-2 font-bold">{c.credit_pct}%</td>
                    <td className="px-3.5 py-2 font-semibold">{inr(c.credit_value)}</td>
                    <td className="px-3.5 py-2"><span className="badge">{c.approval_status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Approval Decision Modal */}
      <Modal
        open={Boolean(activeApproval)}
        title={`Approval Decision · ${activeApproval?.entity_ref ?? ''}`}
        onClose={() => setActiveApproval(null)}
        footer={
          <div className="flex flex-wrap gap-2 justify-end">
            <button className="btn btn-sm" disabled={decisionRemarks.trim().length < 3} onClick={() => decideMut.mutate('reject')}>Reject</button>
            <button className="btn btn-sm" disabled={decisionRemarks.trim().length < 3} onClick={() => decideMut.mutate('return_for_correction')}>Return</button>
            <button className="btn btn-sm" disabled={decisionRemarks.trim().length < 3} onClick={() => decideMut.mutate('request_clarification')}>Clarify</button>
            <button className="btn btn-sm" disabled={decisionRemarks.trim().length < 3} onClick={() => decideMut.mutate('escalate')}>Escalate</button>
            <button className="btn btn-primary btn-sm" disabled={decisionRemarks.trim().length < 3} onClick={() => decideMut.mutate('approve')}>Approve</button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="text-[13px]">{activeApproval?.summary}</div>
          <div>
            <label className="label">Mandatory Remarks</label>
            <textarea className="input min-h-[85px]" value={decisionRemarks} onChange={(e) => setDecisionRemarks(e.target.value)} placeholder="Provide approval/rejection rationale..." />
          </div>
        </div>
      </Modal>
    </div>
  );
}
