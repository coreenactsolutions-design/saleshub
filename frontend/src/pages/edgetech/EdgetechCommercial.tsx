import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, CheckCircle2, ClipboardCheck, FileText, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { inr } from '@/lib/format';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { statusBadgeTone, toneBadgeClass } from '@/lib/edgetech';

export default function EdgetechCommercial() {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<'quotations' | 'costing' | 'tech' | 'approvals'>('quotations');
  const [gateModal, setGateModal] = useState<any | null>(null);
  const [decideModal, setDecideModal] = useState<any | null>(null);
  const [decideRemarks, setDecideRemarks] = useState('');

  // Quick Costing Calculator state
  const [costDraft, setCostDraft] = useState({
    raw_material: 450000, bought_out: 180000, labour: 75000, overhead: 50000, freight: 25000, installation: 20000, target_margin_pct: 20, discount_pct: 0,
  });
  const totalCost = costDraft.raw_material + costDraft.bought_out + costDraft.labour + costDraft.overhead + costDraft.freight + costDraft.installation;
  const recPrice = Math.round(totalCost / (1 - Math.min(80, costDraft.target_margin_pct) / 100));
  const finalPrice = Math.round(recPrice * (1 - costDraft.discount_pct / 100));
  const effMargin = finalPrice > 0 ? Math.round(((finalPrice - totalCost) / finalPrice) * 1000) / 10 : 0;

  const { data: qtnData, isLoading } = useQuery({ queryKey: ['edg-quotations'], queryFn: () => api<{ data: any[] }>('/edgetech/quotations') });
  const { data: costData } = useQuery({ queryKey: ['edg-costings'], queryFn: () => api<{ data: any[]; restricted?: boolean }>('/edgetech/costings') });
  const { data: techData } = useQuery({ queryKey: ['edg-tech'], queryFn: () => api<{ data: any[] }>('/edgetech/technical-evaluations') });
  const { data: aprData } = useQuery({ queryKey: ['edg-approvals'], queryFn: () => api<{ data: any[] }>('/edgetech/approvals') });
  const { data: prjData } = useQuery({ queryKey: ['edg-projects'], queryFn: () => api<{ data: any[] }>('/edgetech/projects') });

  const checkGateMut = useMutation({
    mutationFn: (project_id: string) => api<{ data: any }>('/edgetech/quotations/validate-gate', { method: 'POST', body: { project_id } }),
    onSuccess: (res) => setGateModal(res.data),
  });

  const decideAprMut = useMutation({
    mutationFn: ({ id, decision, remarks }: { id: string; decision: string; remarks: string }) =>
      api(`/edgetech/approvals/${id}/decide`, { method: 'POST', body: { decision, remarks } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-approvals'] });
      qc.invalidateQueries({ queryKey: ['edgetech-dashboard'] });
      setDecideModal(null);
      setDecideRemarks('');
      toast.push('Approval decision recorded', 'success');
    },
    onError: (e: any) => toast.push(e.message, 'error'),
  });

  const approveCostMut = useMutation({
    mutationFn: (id: string) => api(`/edgetech/costings/${id}/approve`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-costings'] });
      toast.push('Costing approved', 'success');
    },
  });

  const decideTechMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api(`/edgetech/technical-evaluations/${id}/decide`, { method: 'POST', body: { status } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-tech'] });
      toast.push('Technical evaluation updated', 'success');
    },
  });

  const quotations = qtnData?.data ?? [];
  const costings = costData?.data ?? [];
  const techEvals = techData?.data ?? [];
  const approvals = aprData?.data ?? [];
  const projects = prjData?.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <ClipboardCheck size={20} style={{ color: 'var(--brand)' }} />
            Technical, Costing, Quotations & Approvals
          </h1>
          <p className="text-[13px] muted mt-0.5">
            Backend-enforced 7-point quotation release gate & restricted commercial access
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'quotations', label: `Quotations (${quotations.length})`, icon: <FileText size={14} /> },
            { id: 'costing', label: 'Costing & Estimation', icon: <Calculator size={14} /> },
            { id: 'tech', label: `Tech Eval (${techEvals.length})`, icon: <ShieldCheck size={14} /> },
            { id: 'approvals', label: `Approvals (${approvals.filter((a) => a.status === 'pending').length})`, icon: <ClipboardCheck size={14} /> },
          ].map((t) => (
            <button key={t.id} onClick={() => setTab(t.id as any)} className={`btn btn-sm ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* QUOTATIONS */}
      {tab === 'quotations' ? (
        isLoading ? <Spinner label="Loading quotations…" /> : (
          <div className="space-y-4">
            <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[12.5px]">
                <strong>Live Quotation Release Gate Check:</strong> Verify if a project clears all 7 mandatory backend checks before issuing a quotation.
              </div>
              <div className="flex flex-wrap gap-2">
                {projects.slice(0, 3).map((p) => (
                  <button key={p.id} onClick={() => checkGateMut.mutate(p.id)} className="btn btn-secondary btn-sm">
                    Check {p.project_code}
                  </button>
                ))}
              </div>
            </div>

            <div className="card overflow-x-auto">
              <table className="table w-full text-[13px]">
                <thead>
                  <tr>
                    <th>Quotation No</th>
                    <th>Project</th>
                    <th>Customer / Intermediary</th>
                    <th>Zone / Owner</th>
                    <th>Total (Incl. GST)</th>
                    <th>Margin</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {quotations.map((q) => (
                    <tr key={q.id}>
                      <td className="font-mono font-semibold text-[12px]">{q.quotation_no}</td>
                      <td><div className="font-medium">{q.project_code}</div><div className="text-[11px] muted">{q.project_name}</div></td>
                      <td>{q.customer_name ?? '—'}{q.intermediary_name ? <div className="text-[11px] muted">via {q.intermediary_name}</div> : null}</td>
                      <td>{q.zone_name} · <span className="muted">{q.owner_name}</span></td>
                      <td className="font-mono">{q.commercial_restricted ? <span className="inline-flex items-center gap-1 muted"><Lock size={11} /> Restricted</span> : inr(q.total_amount ?? 0)}</td>
                      <td className="font-mono">{q.commercial_restricted ? '—' : `${q.gross_margin_pct}%`}</td>
                      <td><span className={toneBadgeClass(statusBadgeTone(q.status))}>{q.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {/* COSTING */}
      {tab === 'costing' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="card p-5 lg:col-span-5 space-y-3">
            <h2 className="text-[15px] font-bold">Costing Calculator</h2>
            <p className="text-[12px] muted">Formula: Selling Price = Cost ÷ (1 − Gross Margin)</p>
            <div className="grid grid-cols-2 gap-2.5 text-[12px]">
              {[
                ['raw_material', 'Raw Material (₹)'],
                ['bought_out', 'Bought-Out (₹)'],
                ['labour', 'Labour (₹)'],
                ['overhead', 'Mfg. Overhead (₹)'],
                ['freight', 'Freight (₹)'],
                ['installation', 'Installation (₹)'],
                ['target_margin_pct', 'Target Margin (%)'],
                ['discount_pct', 'Discount (%)'],
              ].map(([key, label]) => (
                <label key={key}>
                  <span className="muted">{label}</span>
                  <input
                    type="number"
                    className="input mt-1 font-mono"
                    value={(costDraft as any)[key]}
                    onChange={(e) => setCostDraft({ ...costDraft, [key]: Number(e.target.value) })}
                  />
                </label>
              ))}
            </div>
            <div className="p-3.5 rounded-xl space-y-1.5" style={{ background: 'var(--brand-soft)' }}>
              <div className="flex justify-between text-[12.5px]"><span>Total Cost</span><strong className="font-mono">{inr(totalCost)}</strong></div>
              <div className="flex justify-between text-[12.5px]"><span>Recommended Price (ex-GST)</span><strong className="font-mono" style={{ color: 'var(--brand)' }}>{inr(recPrice)}</strong></div>
              <div className="flex justify-between text-[12.5px]"><span>Effective Margin (after discount)</span><strong className="font-mono" style={{ color: effMargin < 15 ? 'var(--danger)' : 'var(--success)' }}>{effMargin}% {effMargin < 15 ? '(Below 15% floor!)' : ''}</strong></div>
            </div>
          </div>

          <div className="card p-5 lg:col-span-7 overflow-x-auto">
            <h2 className="text-[15px] font-bold mb-3">Saved Costing Sheets</h2>
            {costData?.restricted ? (
              <div className="py-10 text-center muted flex flex-col items-center gap-2">
                <Lock size={22} /> Internal costing is restricted for Sales Executive accounts.
              </div>
            ) : (
              <table className="table w-full text-[13px]">
                <thead><tr><th>Costing No</th><th>Project</th><th>Total Cost</th><th>Selling (ex-GST)</th><th>Margin</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {costings.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono font-semibold">{c.costing_no}</td>
                      <td>{c.project_code}</td>
                      <td className="font-mono">{inr(Number(c.total_cost))}</td>
                      <td className="font-mono font-bold">{inr(Number(c.final_price_before_gst))}</td>
                      <td className="font-mono">{c.effective_margin_pct}%</td>
                      <td><span className={toneBadgeClass(statusBadgeTone(c.status))}>{c.status}</span></td>
                      <td>{c.status !== 'approved' ? <button onClick={() => approveCostMut.mutate(c.id)} className="btn btn-primary btn-sm">Approve</button> : <span className="muted text-[11px]">Locked</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : null}

      {/* TECHNICAL EVALUATIONS */}
      {tab === 'tech' ? (
        <div className="space-y-4">
          {techEvals.map((te) => (
            <div key={te.id} className="card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[12px] font-bold" style={{ color: 'var(--brand)' }}>{te.eval_no}</span>
                  <h3 className="text-[15px] font-bold">{te.project_code} · {te.project_name}</h3>
                  <div className="text-[12px] muted">Drawing: {te.drawings_ref} · Delivery: {te.delivery_weeks} weeks</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={toneBadgeClass(statusBadgeTone(te.status))}>{te.status}</span>
                  {te.status !== 'approved' ? (
                    <button onClick={() => decideTechMut.mutate({ id: te.id, status: 'approved' })} className="btn btn-primary btn-sm">Approve</button>
                  ) : null}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="table w-full text-[12.5px]">
                  <thead><tr><th>Parameter</th><th>Customer Requirement</th><th>Proposed Spec</th><th>Status</th></tr></thead>
                  <tbody>
                    {(te.compliance_matrix ?? []).map((row: any, idx: number) => (
                      <tr key={idx}>
                        <td className="font-semibold">{row.requirement}</td>
                        <td>{row.customer_spec}</td>
                        <td>{row.proposed_spec}</td>
                        <td><span className={toneBadgeClass(statusBadgeTone(row.status))}>{row.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* APPROVALS */}
      {tab === 'approvals' ? (
        <div className="card overflow-x-auto">
          <table className="table w-full text-[13px]">
            <thead><tr><th>Ref</th><th>Type</th><th>Title</th><th>Approver Role</th><th>Requested By</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {approvals.map((a) => (
                <tr key={a.id}>
                  <td className="font-mono font-semibold">{a.approval_no}</td>
                  <td><span className={toneBadgeClass('info')}>{a.approval_type.replace(/_/g, ' ')}</span></td>
                  <td><div className="font-medium">{a.title}</div><div className="text-[11px] muted">{a.description}</div></td>
                  <td>{a.approver_role}</td>
                  <td>{a.requested_by_name}</td>
                  <td><span className={toneBadgeClass(statusBadgeTone(a.status))}>{a.status}</span></td>
                  <td>
                    {a.status === 'pending' ? (
                      <button onClick={() => setDecideModal(a)} className="btn btn-primary btn-sm">Review</button>
                    ) : <span className="muted text-[11px]">{a.remarks ?? 'Decided'}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* GATE CHECK MODAL */}
      <Modal open={Boolean(gateModal)} onClose={() => setGateModal(null)} title="Mandatory Quotation Release Gate">
        {gateModal ? (
          <div className="space-y-2.5">
            {Object.entries(gateModal.checks ?? {}).map(([k, ok]) => (
              <div key={k} className="flex items-center justify-between p-2.5 rounded-lg" style={{ background: ok ? 'var(--success-soft)' : 'var(--danger-soft)' }}>
                <span className="text-[13px] font-medium capitalize">{k.replace(/_/g, ' ')}</span>
                {ok ? <CheckCircle2 size={16} style={{ color: 'var(--success)' }} /> : <XCircle size={16} style={{ color: 'var(--danger)' }} />}
              </div>
            ))}
            <div className="pt-2 text-[13px] font-semibold">
              {gateModal.passed ? 'All 7 checks passed — quotation release allowed.' : 'Release BLOCKED by backend until failed checks are cleared.'}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* APPROVAL DECISION MODAL */}
      <Modal open={Boolean(decideModal)} onClose={() => setDecideModal(null)} title={decideModal?.title ?? 'Decision'}>
        <div className="space-y-3">
          <textarea className="input w-full" rows={3} placeholder="Remarks (mandatory if rejecting)…" value={decideRemarks} onChange={(e) => setDecideRemarks(e.target.value)} />
          <div className="flex justify-end gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => decideAprMut.mutate({ id: decideModal.id, decision: 'rejected', remarks: decideRemarks })}>Reject</button>
            <button className="btn btn-primary btn-sm" onClick={() => decideAprMut.mutate({ id: decideModal.id, decision: 'approved', remarks: decideRemarks })}>Approve</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
