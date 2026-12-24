import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  History,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
  Users,
  Wrench,
} from 'lucide-react';
import { api } from '@/lib/api';
import { fmtDateTime, inr, inrShort, num, pct, statusColor, statusLabel } from '@/lib/format';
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
  const [search, setSearch] = useState('');
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'decided'>('all');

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

  // Approval action & history state
  const [activeApproval, setActiveApproval] = useState<any>(null);
  const [decisionRemarks, setDecisionRemarks] = useState('');
  const [historyApproval, setHistoryApproval] = useState<any>(null);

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
  const { data: historyRes, isLoading: loadingHistory } = useQuery({
    queryKey: ['edgetech-approval-history', historyApproval?.id],
    enabled: Boolean(historyApproval?.id),
    queryFn: () => api<{ data: any[] }>(`/edgetech/approvals/${historyApproval.id}/history`),
  });

  const totalCost =
    Number(costForm.raw_material) + Number(costForm.bought_out) + Number(costForm.labour_cost) +
    Number(costForm.overhead_cost) + Number(costForm.freight_cost) + Number(costForm.installation_cost);
  const marginFrac = Math.min(0.8, Math.max(0, Number(costForm.target_margin_pct) / 100));
  const recPrice = marginFrac < 1 ? Math.round(totalCost / (1 - marginFrac)) : totalCost;
  const netPrice = Math.round(recPrice * (1 - Number(costForm.discount_pct) / 100));
  const grossProfit = netPrice - totalCost;
  const effMargin = netPrice > 0 ? (grossProfit / netPrice) * 100 : 0;
  const markupPct = totalCost > 0 ? (grossProfit / totalCost) * 100 : 0;

  const comm = commRes?.data ?? {};
  const ops = opsRes?.data ?? {};
  const projects = comm.projects ?? [];
  const defaultProjectId = projects[0]?.id ?? '';

  const q = search.trim().toLowerCase();

  const filteredQuotes = useMemo(() => {
    const rows: any[] = comm.quotations ?? [];
    if (!q) return rows;
    return rows.filter((r) =>
      `${r.quote_number} ${r.project_code} ${r.project_name} ${r.customer_name} ${r.zone_code} ${r.owner_name} ${r.status}`
        .toLowerCase()
        .includes(q),
    );
  }, [comm.quotations, q]);

  const filteredCostings = useMemo(() => {
    const rows: any[] = comm.costings ?? [];
    if (!q) return rows;
    return rows.filter((r) =>
      `${r.costing_code} ${r.project_code} ${r.status}`.toLowerCase().includes(q),
    );
  }, [comm.costings, q]);

  const filteredApprovals = useMemo(() => {
    const rows: any[] = comm.approvals ?? [];
    const pendingSet = new Set(['pending', 'returned', 'clarification_requested', 'resubmitted', 'escalated']);
    return rows.filter((a) => {
      const isPending = pendingSet.has(a.status);
      if (approvalFilter === 'pending' && !isPending) return false;
      if (approvalFilter === 'decided' && isPending) return false;
      if (!q) return true;
      return `${a.entity_ref} ${a.approval_type} ${a.summary} ${a.required_role} ${a.requested_by_name} ${a.status}`
        .toLowerCase()
        .includes(q);
    });
  }, [comm.approvals, approvalFilter, q]);

  const filteredOrders = useMemo(() => {
    const rows: any[] = ops.sales_orders ?? [];
    if (!q) return rows;
    return rows.filter((so) =>
      `${so.so_number} ${so.customer_name} ${so.customer_po_no} ${so.erp_sync_status}`
        .toLowerCase()
        .includes(q),
    );
  }, [ops.sales_orders, q]);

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

  const pendingApprovalsCount = (comm.approvals ?? []).filter((a: any) =>
    ['pending', 'returned', 'clarification_requested', 'resubmitted', 'escalated'].includes(a.status),
  ).length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">
          {initialSection === 'operations' ? 'ERP Orders, Installations, Warranty/AMC & Sales Credits' : 'Technical Evaluation, Costing, Quotations & Approvals'}
        </h1>
        <p className="text-[13px] muted">
          Backend-enforced commercial guardrails, margin validation, ERP sync monitoring with retry, AMC tracking, and sales credit splits (≤100%).
        </p>
      </div>

      <div className="tabs mb-0">
        {[
          { key: 'quotes', label: `Quotations (${num((comm.quotations ?? []).length)})`, icon: <FileText size={14} /> },
          { key: 'tech', label: 'Technical Evaluation', icon: <ClipboardCheck size={14} /> },
          { key: 'costing', label: 'Costing & Estimation', icon: <Calculator size={14} /> },
          { key: 'approvals', label: `Approvals (${num(pendingApprovalsCount)})`, icon: <ShieldCheck size={14} /> },
          { key: 'erp', label: 'Orders & ERP Sync', icon: <Truck size={14} /> },
          { key: 'service', label: 'Warranty & AMC', icon: <Wrench size={14} /> },
          { key: 'credits', label: 'Sales Credits', icon: <Users size={14} /> },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tab inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${tab === t.key ? 'active' : ''}`}
            onClick={() => { setTab(t.key as any); setSearch(''); }}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* QUOTATIONS */}
      {tab === 'quotes' && (
        <div className="space-y-4">
          <div className="card p-5 space-y-3">
            <h2 className="font-bold text-[15px]">Generate Backend-Guarded Quotation</h2>
            <p className="text-[12.5px] muted">
              Enforces: Project Registered · Duplicate Verification Complete · Technical Evaluation Approved · Costing Approved · No unresolved ≥90% duplicate hold · Primary Owner Check.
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
                <input className="input mono" type="number" value={quoteForm.subtotal} onChange={(e) => setQuoteForm({ ...quoteForm, subtotal: Number(e.target.value) })} />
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
                className="btn btn-primary btn-sm whitespace-nowrap shrink-0"
                disabled={createQuoteMut.isPending || !(quoteForm.project_id || defaultProjectId) || quoteForm.customer_name.trim().length < 2}
                onClick={() => createQuoteMut.mutate()}
              >
                Validate &amp; Issue Quotation
              </button>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
              <span className="font-bold text-[14.5px]">Quotation Register</span>
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
                <input
                  className="input h-8 pl-9 pr-3 text-[12.5px] w-[220px]"
                  placeholder="Search quote #, customer…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            {filteredQuotes.length === 0 ? (
              <div className="empty">No matching quotations found.</div>
            ) : (
              <div className="table-wrap" style={{ borderRadius: 0 }}>
                <table className="data static">
                  <thead>
                    <tr>
                      <th>Quotation #</th>
                      <th>Project</th>
                      <th>Customer / Type</th>
                      <th>Zone / Owner</th>
                      <th className="num">Grand Total</th>
                      <th className="num">Margin</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredQuotes.map((qRow: any) => (
                      <tr key={qRow.id}>
                        <td className="mono font-semibold whitespace-nowrap">{qRow.quote_number}</td>
                        <td>
                          <div className="cell-strong mono text-[12.5px]">{qRow.project_code}</div>
                          <div className="cell-sub truncate max-w-[200px]">{qRow.project_name}</div>
                        </td>
                        <td>
                          {qRow.restricted ? (
                            <span className="inline-flex items-center gap-1.5 text-[12.5px] muted">
                              <Lock size={12} /> Restricted
                            </span>
                          ) : (
                            <div>
                              <div className="font-medium text-[13px]">{qRow.customer_name}</div>
                              <div className="cell-sub">{statusLabel(qRow.intermediary_type)}</div>
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="mono font-semibold text-[12px]" style={{ color: 'var(--ink-soft)' }}>{qRow.zone_code}</div>
                          <div className="cell-sub">{qRow.owner_name}</div>
                        </td>
                        <td className="num mono font-semibold whitespace-nowrap">{qRow.restricted ? '—' : inr(qRow.grand_total)}</td>
                        <td className="num mono font-medium whitespace-nowrap">{qRow.restricted ? '—' : pct(qRow.gross_margin_pct)}</td>
                        <td className="whitespace-nowrap">
                          <span className="font-semibold text-[12.5px]" style={{ color: statusColor(qRow.status) }}>
                            {statusLabel(qRow.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TECHNICAL EVALUATION */}
      {tab === 'tech' && (
        <div className="space-y-4">
          {(comm.technical_evaluations ?? []).map((te: any) => (
            <div key={te.id} className="card overflow-hidden">
              <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
                <div>
                  <div className="font-bold text-[15px] flex items-center gap-2 flex-wrap">
                    <span className="mono">{te.eval_code}</span>
                    <span className="muted font-normal">·</span>
                    <span>{te.project_code} ({te.project_name})</span>
                  </div>
                  <div className="text-[12.5px] muted mt-0.5">
                    Engineer: {te.assigned_engineer_name} · Drawing: <span className="mono">{te.drawing_ref || '—'}</span> · Delivery: <span className="mono">{te.estimated_delivery_weeks} wks</span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-[12.5px]" style={{ color: statusColor(te.status) }}>
                    {statusLabel(te.status)}
                  </span>
                  {te.status !== 'approved' ? (
                    <button type="button" className="btn btn-primary btn-sm whitespace-nowrap shrink-0" onClick={() => approveTeMut.mutate(te.id)}>
                      Approve
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="table-wrap" style={{ borderRadius: 0 }}>
                <table className="data static">
                  <thead>
                    <tr>
                      <th>Requirement</th>
                      <th>Customer Spec</th>
                      <th>Proposed Spec</th>
                      <th className="num">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(te.compliance_matrix ?? []).map((c: any) => (
                      <tr key={c.requirement}>
                        <td className="font-medium">{c.requirement}</td>
                        <td className="muted">{c.customer_spec}</td>
                        <td>{c.proposed_spec}</td>
                        <td className="num whitespace-nowrap">
                          <span className="font-semibold text-[12.5px]" style={{ color: statusColor(c.status) }}>
                            {statusLabel(c.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {te.deviations ? (
                <div className="px-5 py-3 text-[12.5px] muted" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--line)' }}>
                  <strong style={{ color: 'var(--ink)' }}>Deviation note:</strong> {te.deviations}
                </div>
              ) : null}
            </div>
          ))}

          {/* Technical Submissions & Consultant Approval */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 font-bold text-[15px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Technical Submissions &amp; Consultant Approvals
            </div>
            {(comm.technical_submissions ?? []).length === 0 ? (
              <div className="empty">No technical submissions recorded yet.</div>
            ) : (
              <div className="table-wrap" style={{ borderRadius: 0 }}>
                <table className="data static">
                  <thead>
                    <tr>
                      <th>Submission #</th>
                      <th>Project</th>
                      <th>Drawing / Rev</th>
                      <th>Consultant</th>
                      <th>Comments</th>
                      <th className="num">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(comm.technical_submissions ?? []).map((ts: any) => (
                      <tr key={ts.id}>
                        <td className="mono font-semibold whitespace-nowrap">{ts.submission_no}</td>
                        <td>
                          <div className="cell-strong mono text-[12.5px]">{ts.project_code}</div>
                          <div className="cell-sub truncate max-w-[180px]">{ts.project_name}</div>
                        </td>
                        <td className="mono text-[12.5px] whitespace-nowrap">{ts.drawing_ref || '—'} · {ts.revision}</td>
                        <td>{ts.consultant_name || '—'}</td>
                        <td className="muted max-w-[240px] truncate">{ts.consultant_comments || '—'}</td>
                        <td className="num whitespace-nowrap">
                          <span className="font-semibold text-[12.5px]" style={{ color: statusColor(ts.status) }}>
                            {statusLabel(ts.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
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
                <div>
                  <h2 className="font-bold text-[15px]">Cost Estimation Calculator</h2>
                  <p className="text-[12px] muted">Selling Price = Total Cost ÷ (1 − Gross Margin)</p>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div><label className="label">Project</label><select className="select" value={costForm.project_id || defaultProjectId} onChange={(e) => setCostForm({ ...costForm, project_id: e.target.value })}>{projects.map((p: any) => <option key={p.id} value={p.id}>{p.project_code}</option>)}</select></div>
                  <div><label className="label">Raw Material (₹)</label><input className="input mono" type="number" value={costForm.raw_material} onChange={(e) => setCostForm({ ...costForm, raw_material: Number(e.target.value) })} /></div>
                  <div><label className="label">Bought-out Items (₹)</label><input className="input mono" type="number" value={costForm.bought_out} onChange={(e) => setCostForm({ ...costForm, bought_out: Number(e.target.value) })} /></div>
                  <div><label className="label">Labour (₹)</label><input className="input mono" type="number" value={costForm.labour_cost} onChange={(e) => setCostForm({ ...costForm, labour_cost: Number(e.target.value) })} /></div>
                  <div><label className="label">Mfg Overhead (₹)</label><input className="input mono" type="number" value={costForm.overhead_cost} onChange={(e) => setCostForm({ ...costForm, overhead_cost: Number(e.target.value) })} /></div>
                  <div><label className="label">Freight (₹)</label><input className="input mono" type="number" value={costForm.freight_cost} onChange={(e) => setCostForm({ ...costForm, freight_cost: Number(e.target.value) })} /></div>
                  <div><label className="label">Installation (₹)</label><input className="input mono" type="number" value={costForm.installation_cost} onChange={(e) => setCostForm({ ...costForm, installation_cost: Number(e.target.value) })} /></div>
                  <div><label className="label">Target Margin (%)</label><input className="input mono" type="number" value={costForm.target_margin_pct} onChange={(e) => setCostForm({ ...costForm, target_margin_pct: Number(e.target.value) })} /></div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-3 p-4 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                  <div><div className="text-[11px] muted">Total Cost</div><div className="text-[17px] font-bold mono mt-0.5">{inr(totalCost)}</div></div>
                  <div><div className="text-[11px] muted">Selling Price</div><div className="text-[17px] font-bold mono mt-0.5" style={{ color: 'var(--brand)' }}>{inr(netPrice)}</div></div>
                  <div><div className="text-[11px] muted">Gross Profit</div><div className="text-[17px] font-bold mono mt-0.5">{inr(grossProfit)}</div></div>
                  <div><div className="text-[11px] muted">Gross Margin</div><div className="text-[17px] font-bold mono mt-0.5" style={{ color: effMargin < costForm.min_margin_pct ? 'var(--danger)' : 'var(--success)' }}>{pct(effMargin)}</div></div>
                  <div><div className="text-[11px] muted">Markup</div><div className="text-[17px] font-bold mono mt-0.5">{pct(markupPct)}</div></div>
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm whitespace-nowrap shrink-0"
                      disabled={saveCostMut.isPending || !(costForm.project_id || defaultProjectId)}
                      onClick={() => saveCostMut.mutate()}
                    >
                      {saveCostMut.isPending ? 'Saving…' : 'Save Sheet'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="card overflow-hidden">
                <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
                  <span className="font-bold text-[14.5px]">Saved Costing Sheets</span>
                  <div className="relative">
                    <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
                    <input
                      className="input h-8 pl-9 pr-3 text-[12.5px] w-[200px]"
                      placeholder="Search costing #…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                </div>
                {filteredCostings.length === 0 ? (
                  <div className="empty">No matching costing sheets.</div>
                ) : (
                  <div className="table-wrap" style={{ borderRadius: 0 }}>
                    <table className="data static">
                      <thead>
                        <tr>
                          <th>Costing #</th>
                          <th>Project</th>
                          <th className="num">Total Cost</th>
                          <th className="num">Selling Price</th>
                          <th className="num">Gross Profit</th>
                          <th className="num">Margin %</th>
                          <th className="num">Markup %</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredCostings.map((c: any) => {
                          const gp = c.gross_profit ?? Math.max(0, Number(c.net_selling_price) - Number(c.total_cost));
                          const mk = c.markup_pct ?? (Number(c.total_cost) > 0 ? ((Number(c.net_selling_price) - Number(c.total_cost)) / Number(c.total_cost)) * 100 : 0);
                          return (
                            <tr key={c.id}>
                              <td className="mono font-semibold whitespace-nowrap">{c.costing_code}</td>
                              <td className="mono text-[12.5px]">{c.project_code}</td>
                              <td className="num mono muted">{inr(c.total_cost)}</td>
                              <td className="num mono font-semibold">{inr(c.net_selling_price)}</td>
                              <td className="num mono" style={{ color: 'var(--success)' }}>{inr(gp)}</td>
                              <td className="num mono font-semibold">{pct(c.effective_margin_pct)}</td>
                              <td className="num mono muted">{pct(mk)}</td>
                              <td className="whitespace-nowrap">
                                <span className="font-semibold text-[12.5px]" style={{ color: statusColor(c.status) }}>
                                  {statusLabel(c.status)}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* APPROVALS */}
      {tab === 'approvals' && (
        <div className="space-y-4">
          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 font-bold text-[15px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Configurable Approval Matrix ({num((comm.approval_matrix ?? []).length)} Active Rules)
            </div>
            <div className="table-wrap" style={{ borderRadius: 0 }}>
              <table className="data static">
                <thead>
                  <tr>
                    <th>Rule Code</th>
                    <th>Transaction Type</th>
                    <th>Policy Rule</th>
                    <th>Region</th>
                    <th>Routing Levels</th>
                    <th className="num">SLA</th>
                  </tr>
                </thead>
                <tbody>
                  {(comm.approval_matrix ?? []).map((m: any) => (
                    <tr key={m.id}>
                      <td className="mono font-semibold whitespace-nowrap">{m.rule_code}</td>
                      <td className="whitespace-nowrap">{statusLabel(m.transaction_type)}</td>
                      <td className="font-medium">{m.rule_name}</td>
                      <td className="mono font-semibold text-[12px]" style={{ color: 'var(--ink-soft)' }}>{m.region_code}</td>
                      <td className="text-[12.5px] muted">{(m.routing_chain ?? []).map((r: any) => `L${r.level}: ${statusLabel(r.role)}`).join(' → ')}</td>
                      <td className="num mono font-medium whitespace-nowrap">{num(m.sla_hours)}h</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="flex items-center gap-1.5">
                {[
                  { key: 'all', label: 'All Requests' },
                  { key: 'pending', label: `Action Needed (${num(pendingApprovalsCount)})` },
                  { key: 'decided', label: 'Completed' },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className={`btn btn-sm whitespace-nowrap shrink-0 ${approvalFilter === f.key ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setApprovalFilter(f.key as any)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
                <input
                  className="input h-8 pl-9 pr-3 text-[12.5px] w-[220px]"
                  placeholder="Search ref, approver…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            {filteredApprovals.length === 0 ? (
              <div className="empty">No matching approval requests.</div>
            ) : (
              <div className="table-wrap" style={{ borderRadius: 0 }}>
                <table className="data static">
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Type &amp; Summary</th>
                      <th>Required Approver</th>
                      <th>Requested By</th>
                      <th>Status</th>
                      <th className="num">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredApprovals.map((a: any) => {
                      const canAct = ['pending', 'returned', 'clarification_requested', 'resubmitted', 'escalated'].includes(a.status);
                      return (
                        <tr key={a.id}>
                          <td className="mono font-semibold whitespace-nowrap">{a.entity_ref}</td>
                          <td>
                            <div className="cell-strong text-[12.5px]">{statusLabel(a.approval_type)}</div>
                            <div className="cell-sub max-w-[300px] truncate">{a.summary}</div>
                          </td>
                          <td className="whitespace-nowrap">{statusLabel(a.required_role)}</td>
                          <td className="whitespace-nowrap muted">{a.requested_by_name}</td>
                          <td className="whitespace-nowrap">
                            <span className="font-semibold text-[12.5px]" style={{ color: statusColor(a.status) }}>
                              {statusLabel(a.status)}
                            </span>
                            {a.decided_by_name ? (
                              <div className="cell-sub truncate max-w-[160px]">{a.decided_by_name}</div>
                            ) : null}
                          </td>
                          <td className="num whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                title="View audit history"
                                onClick={() => setHistoryApproval(a)}
                              >
                                <History size={13} /> History
                              </button>
                              {canAct ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => { setActiveApproval(a); setDecisionRemarks(''); }}
                                >
                                  Act
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ERP SYNC & SALES ORDERS */}
      {tab === 'erp' && (
        <div className="space-y-4">
          <div className="card overflow-hidden">
            <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
              <span className="font-bold text-[15px]">Sales Orders &amp; ERP Execution Status</span>
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
                <input
                  className="input h-8 pl-9 pr-3 text-[12.5px] w-[220px]"
                  placeholder="Search SO #, customer, PO…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            {filteredOrders.length === 0 ? (
              <div className="empty">No matching sales orders found.</div>
            ) : (
              <div className="table-wrap" style={{ borderRadius: 0 }}>
                <table className="data static">
                  <thead>
                    <tr>
                      <th>SO #</th>
                      <th>Customer / PO</th>
                      <th className="num">Order Value</th>
                      <th>Material</th>
                      <th>Production</th>
                      <th>Dispatch</th>
                      <th className="num">ERP Sync</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map((so: any) => (
                      <tr key={so.id}>
                        <td className="mono font-semibold whitespace-nowrap">{so.so_number}</td>
                        <td>
                          <div className="cell-strong">{so.customer_name}</div>
                          <div className="cell-sub mono">{so.customer_po_no || '—'}</div>
                        </td>
                        <td className="num mono font-semibold whitespace-nowrap">{inr(so.order_value)}</td>
                        <td className="whitespace-nowrap font-medium" style={{ color: statusColor(so.material_status) }}>{statusLabel(so.material_status)}</td>
                        <td className="whitespace-nowrap font-medium" style={{ color: statusColor(so.production_status) }}>{statusLabel(so.production_status)}</td>
                        <td className="whitespace-nowrap font-medium" style={{ color: statusColor(so.dispatch_status) }}>{statusLabel(so.dispatch_status)}</td>
                        <td className="num whitespace-nowrap font-semibold" style={{ color: statusColor(so.erp_sync_status) }}>
                          {statusLabel(so.erp_sync_status)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 font-bold text-[15px]" style={{ borderBottom: '1px solid var(--line)' }}>
              ERP Integration Logs &amp; Manual Retry
            </div>
            <div className="table-wrap" style={{ borderRadius: 0 }}>
              <table className="data static">
                <thead>
                  <tr>
                    <th>Transaction Ref</th>
                    <th>Entity</th>
                    <th className="num">Retries</th>
                    <th>Details</th>
                    <th className="num">Status / Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(ops.erp_logs ?? []).map((l: any) => (
                    <tr key={l.id}>
                      <td className="mono font-semibold whitespace-nowrap">{l.transaction_ref}</td>
                      <td>{statusLabel(l.entity_type)}</td>
                      <td className="num mono">{num(l.retry_count)}</td>
                      <td className="text-[12.5px]" style={{ color: l.error_message ? 'var(--danger)' : 'var(--ink-muted)' }}>
                        {l.error_message || 'Completed cleanly'}
                      </td>
                      <td className="num whitespace-nowrap">
                        {l.status === 'failed' ? (
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => retryErpMut.mutate(l.id)}>
                            <RefreshCw size={13} /> Retry Sync
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-[12.5px]" style={{ color: 'var(--success)' }}>
                            <CheckCircle2 size={13} /> Synced
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* INSTALLATION, WARRANTY, SERVICE & AMC */}
      {tab === 'service' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card overflow-hidden">
              <div className="px-5 py-3.5 font-bold text-[15px]" style={{ borderBottom: '1px solid var(--line)' }}>
                Installation &amp; Commissioning
              </div>
              <div className="table-wrap" style={{ borderRadius: 0 }}>
                <table className="data static">
                  <thead>
                    <tr>
                      <th>Customer Site</th>
                      <th>Equipment / Serial</th>
                      <th className="num">Stage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(ops.installations ?? []).map((inst: any) => (
                      <tr key={inst.id}>
                        <td>
                          <div className="cell-strong">{inst.customer_site}</div>
                          {inst.pending_issues ? <div className="cell-sub" style={{ color: 'var(--warning)' }}>Pending: {inst.pending_issues}</div> : null}
                        </td>
                        <td>
                          <div className="text-[12.5px]">{inst.equipment_summary}</div>
                          <div className="cell-sub mono">{inst.serial_no}</div>
                        </td>
                        <td className="num whitespace-nowrap font-semibold" style={{ color: statusColor(inst.stage) }}>
                          {statusLabel(inst.stage)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="px-5 py-3.5 font-bold text-[15px]" style={{ borderBottom: '1px solid var(--line)' }}>
                AMC Contracts &amp; Renewals
              </div>
              <div className="table-wrap" style={{ borderRadius: 0 }}>
                <table className="data static">
                  <thead>
                    <tr>
                      <th>Contract / Customer</th>
                      <th className="num">Value</th>
                      <th>Frequency</th>
                      <th className="num">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(ops.amc_contracts ?? []).map((amc: any) => (
                      <tr key={amc.id}>
                        <td>
                          <div className="cell-strong mono text-[12.5px]">{amc.amc_no}</div>
                          <div className="cell-sub">{amc.customer_name}</div>
                        </td>
                        <td className="num mono font-semibold whitespace-nowrap">{inrShort(amc.contract_value)}</td>
                        <td className="muted whitespace-nowrap">{statusLabel(amc.pm_frequency)}</td>
                        <td className="num whitespace-nowrap font-semibold" style={{ color: statusColor(amc.status) }}>
                          {statusLabel(amc.status)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 font-bold text-[15px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Service Tickets &amp; Warranty Validation
            </div>
            <div className="table-wrap" style={{ borderRadius: 0 }}>
              <table className="data static">
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Customer / Asset</th>
                    <th>Engineer</th>
                    <th>Coverage</th>
                    <th>Priority</th>
                    <th className="num">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(ops.service_tickets ?? []).map((t: any) => (
                    <tr key={t.id}>
                      <td>
                        <div className="cell-strong mono text-[12.5px]">{t.ticket_no}</div>
                        <div className="cell-sub truncate max-w-[200px]">{t.subject}</div>
                      </td>
                      <td>
                        <div className="font-medium text-[13px]">{t.customer_name}</div>
                        <div className="cell-sub mono">{t.asset_serial || '—'}</div>
                      </td>
                      <td className="muted whitespace-nowrap">{t.assigned_engineer || '—'}</td>
                      <td className="whitespace-nowrap font-medium" style={{ color: t.is_warranty ? 'var(--info)' : 'var(--warning)' }}>
                        {t.is_warranty ? 'Warranty' : 'Billable'}
                      </td>
                      <td className="whitespace-nowrap font-medium" style={{ color: statusColor(t.priority) }}>
                        {statusLabel(t.priority)}
                      </td>
                      <td className="num whitespace-nowrap font-semibold" style={{ color: statusColor(t.status) }}>
                        {statusLabel(t.status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SALES CREDIT ALLOCATION */}
      {tab === 'credits' && (
        <div className="space-y-4">
          <div className="card p-5 space-y-3">
            <h2 className="font-bold text-[15px]">Sales Credit Allocation (Backend enforces total ≤ 100% per project)</h2>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <div><label className="label">Project</label><select className="select" value={contribForm.project_id || defaultProjectId} onChange={(e) => setContribForm({ ...contribForm, project_id: e.target.value })}>{projects.map((p: any) => <option key={p.id} value={p.id}>{p.project_code}</option>)}</select></div>
              <div><label className="label">Sales Executive</label><input className="input" value={contribForm.user_name} onChange={(e) => setContribForm({ ...contribForm, user_name: e.target.value })} placeholder="Name" /></div>
              <div><label className="label">Zone</label><select className="select" value={contribForm.zone_code} onChange={(e) => setContribForm({ ...contribForm, zone_code: e.target.value })}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT'].map((z) => <option key={z} value={z}>{z}</option>)}</select></div>
              <div><label className="label">Role</label><select className="select" value={contribForm.contribution_role} onChange={(e) => setContribForm({ ...contribForm, contribution_role: e.target.value })}><option value="primary_owner">Primary Owner</option><option value="lead_generation">Lead Generation</option><option value="supporting_zone">Supporting Zone</option></select></div>
              <div><label className="label">Credit %</label><input className="input mono" type="number" value={contribForm.credit_pct} onChange={(e) => setContribForm({ ...contribForm, credit_pct: Number(e.target.value) })} /></div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                className="btn btn-primary btn-sm whitespace-nowrap shrink-0"
                disabled={addContribMut.isPending || !(contribForm.project_id || defaultProjectId) || contribForm.user_name.trim().length < 2}
                onClick={() => addContribMut.mutate()}
              >
                Add Credit Split
              </button>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="table-wrap" style={{ borderRadius: 0 }}>
              <table className="data static">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Sales Person</th>
                    <th>Zone</th>
                    <th>Contribution Role</th>
                    <th className="num">Credit %</th>
                    <th className="num">Credit Value</th>
                    <th className="num">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(ops.contributions ?? []).map((c: any) => (
                    <tr key={c.id}>
                      <td className="mono font-semibold whitespace-nowrap">{c.project_code}</td>
                      <td className="font-medium">{c.user_name}</td>
                      <td className="mono font-semibold text-[12px]" style={{ color: 'var(--ink-soft)' }}>{c.zone_code}</td>
                      <td className="muted">{statusLabel(c.contribution_role)}</td>
                      <td className="num mono font-bold">{pct(c.credit_pct, 0)}</td>
                      <td className="num mono font-semibold whitespace-nowrap">{inr(c.credit_value)}</td>
                      <td className="num whitespace-nowrap font-semibold" style={{ color: statusColor(c.approval_status) }}>
                        {statusLabel(c.approval_status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
            <button type="button" className="btn btn-sm" disabled={decisionRemarks.trim().length < 3 || decideMut.isPending} onClick={() => decideMut.mutate('reject')}>Reject</button>
            <button type="button" className="btn btn-sm" disabled={decisionRemarks.trim().length < 3 || decideMut.isPending} onClick={() => decideMut.mutate('return_for_correction')}>Return</button>
            <button type="button" className="btn btn-sm" disabled={decisionRemarks.trim().length < 3 || decideMut.isPending} onClick={() => decideMut.mutate('request_clarification')}>Clarify</button>
            <button type="button" className="btn btn-sm" disabled={decisionRemarks.trim().length < 3 || decideMut.isPending} onClick={() => decideMut.mutate('escalate')}>Escalate</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={decisionRemarks.trim().length < 3 || decideMut.isPending} onClick={() => decideMut.mutate('approve')}>Approve</button>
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

      {/* Approval History Modal */}
      <Modal
        open={Boolean(historyApproval)}
        title={`Approval History · ${historyApproval?.entity_ref ?? ''}`}
        onClose={() => setHistoryApproval(null)}
      >
        {loadingHistory ? (
          <div className="py-6 flex justify-center"><Spinner label="Loading audit trail…" /></div>
        ) : (historyRes?.data ?? []).length === 0 ? (
          <div className="py-6 text-center text-[13px] muted">No actions recorded yet for this approval request.</div>
        ) : (
          <div className="timeline mt-1">
            {(historyRes?.data ?? []).map((h: any) => (
              <div key={h.id} className="timeline-item">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold" style={{ color: statusColor(h.action) }}>
                    {statusLabel(h.action)}
                  </span>
                  <span className="mono text-[11.5px] muted">{fmtDateTime(h.acted_at ?? h.created_at)}</span>
                </div>
                <div className="text-[12.5px] mt-0.5">{h.comments || '—'}</div>
                <div className="text-[11.5px] muted mt-0.5">
                  By {h.acted_by_name || 'System'} ({statusLabel(h.acted_by_role)})
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
