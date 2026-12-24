import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightCircle, CheckCircle2, Plus, Target, TrendingUp } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, inr, titleCase } from '@/lib/format';
import { TransactionWorkspaceDrawer, type WorkspaceTarget } from '@/components/edgetech/TransactionWorkspaceDrawer';

const LEAD_SOURCES = [
  'Direct enquiry', 'Website enquiry', 'IndiaMART', 'Consultant reference', 'Dealer reference',
  'Contractor reference', 'EPC reference', 'Existing customer', 'Cold calling', 'Site visit',
  'Exhibition', 'Tender portal', 'Email enquiry', 'Management reference', 'Channel partner', 'LinkedIn',
];
const INDUSTRIES = [
  'Pharmaceuticals', 'Automotive & EV', 'Food & Beverage', 'Steel & Metallurgy', 'Data Centers',
  'Hospitals & Healthcare', 'Chemicals & Petrochem', 'Textiles', 'Commercial Buildings', 'Semiconductor & Electronics',
];
const PRODUCTS = [
  'Air Handling Units', 'Ventilation Systems', 'Industrial Air Systems', 'Air Filtration Systems',
  'Centrifugal Blowers', 'Exhaust Systems', 'Cleanroom HVAC', 'Axial Fans', 'Dampers & Accessories',
];
const QUAL_STATUSES = [
  'Qualified', 'Unqualified', 'Hot lead', 'Warm lead', 'Cold lead',
  'Nurturing', 'Budget pending', 'Requirement pending', 'Future opportunity',
];
const OPP_STAGES = [
  { code: 'qualification', label: 'Qualification', prob: 10 },
  { code: 'requirement_analysis', label: 'Requirement Analysis', prob: 20 },
  { code: 'technical_evaluation', label: 'Technical Evaluation', prob: 35 },
  { code: 'costing_estimation', label: 'Costing & Estimation', prob: 45 },
  { code: 'quotation_submitted', label: 'Quotation Submitted', prob: 60 },
  { code: 'commercial_negotiation', label: 'Commercial Negotiation', prob: 75 },
  { code: 'finalization_loi', label: 'Finalization / LOI', prob: 90 },
  { code: 'order_won', label: 'Order Won', prob: 100 },
];
const WIN_REASONS = ['Competitive pricing', 'Technical compliance', 'Product quality', 'Existing relationship', 'Delivery commitment', 'Commercial terms', 'Consultant recommendation', 'Service capability'];
const LOSS_REASONS = ['High price', 'Technical rejection', 'Delivery timeline', 'Competitor relationship', 'Project cancelled', 'Budget unavailable', 'Payment terms', 'Customer selected alternate product', 'Project postponed', 'No response', 'Internal ownership issue'];

export function ProjectFlowLeadsPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [qualTarget, setQualTarget] = useState<any | null>(null);
  const [wsTarget, setWsTarget] = useState<WorkspaceTarget | null>(null);
  const [form, setForm] = useState({
    lead_name: '', company_name: '', contact_person: '', designation: '', mobile: '', email: '',
    industry: 'Pharmaceuticals', lead_source: 'Direct enquiry', zone_code: 'NORTH', territory: '',
    product_interest: ['Air Handling Units'] as string[], estimated_value: 2500000,
    expected_req_date: '', next_follow_up_date: '', priority: 'warm', remarks: '',
  });
  const [qual, setQual] = useState({
    business_requirement: '', product_requirement: '', project_availability: 'Yes', customer_type: 'End user',
    budget_availability: 'Confirmed', qualified_order_value: 2500000, purchase_authority: '',
    expected_purchase_timeline: 'Q1 2027', decision_making_process: '', competitor_involvement: '',
    technical_requirement: '', qualification_remarks: '', qualification_status: 'Qualified', disqualify_reason: '',
  });

  const leadsQ = useQuery({ queryKey: ['pf-leads'], queryFn: () => api<{ data: any[] }>('/project-flow/leads') });

  const createLead = useMutation({
    mutationFn: () => api('/project-flow/leads', { method: 'POST', body: { ...form, estimated_value: Number(form.estimated_value) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-leads'] }); setCreateOpen(false); push('Lead created'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const qualifyLead = useMutation({
    mutationFn: () => api(`/project-flow/leads/${qualTarget.id}/qualify`, { method: 'POST', body: { ...qual, qualified_order_value: Number(qual.qualified_order_value) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-leads'] }); setQualTarget(null); push('Lead qualification saved'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const convertLead = useMutation({
    mutationFn: (id: string) => api<{ data: { enquiry?: { enquiry_no?: string } } }>(`/project-flow/leads/${id}/convert`, { method: 'POST', body: {} }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['pf-leads'] });
      qc.invalidateQueries({ queryKey: ['edgetech-enquiries'] });
      push(`Converted to enquiry ${res.data?.enquiry?.enquiry_no ?? ''}`);
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (leadsQ.isLoading) return <Spinner />;
  const rows = leadsQ.data?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Lead Management</h1>
          <p className="page-sub">Stage 1 &amp; 2 · Capture, qualify, and convert leads into RFQ enquiries without re-entering data.</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
          <Plus size={14} /> New Lead
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 alt-kpi">
        {[
          ['Total Leads', rows.length],
          ['Qualified', rows.filter((r) => r.status === 'qualified' || r.status === 'converted').length],
          ['Converted to Enquiry', rows.filter((r) => r.status === 'converted').length],
          ['Est. Pipeline', inr(rows.reduce((s, r) => s + Number(r.estimated_value || 0), 0))],
        ].map(([label, val]) => (
          <div key={String(label)} className="card p-4">
            <div className="text-[11.5px] muted">{label}</div>
            <div className="text-[22px] font-bold mt-1">{val}</div>
          </div>
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead>
              <tr>
                <th>Lead ID</th><th>Lead / Company</th><th>Contact</th><th>Zone / Source</th>
                <th className="text-right">Est. Value</th><th>Priority</th><th>Status</th><th>Next Follow-up</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={9} className="text-center py-8 muted">No leads yet. Create your first Project Flow lead.</td></tr>
              ) : rows.map((l) => (
                <tr key={l.id}>
                  <td className="mono font-semibold text-[12px]">
                    <button type="button" className="hover:underline" style={{ color: 'var(--brand)' }} onClick={() => setWsTarget({ entityType: 'lead', id: l.id })}>
                      {l.lead_code}
                    </button>
                  </td>
                  <td>
                    <div className="font-semibold text-[13px]">{l.lead_name}</div>
                    <div className="text-[11.5px] muted">{l.company_name} · {l.industry}</div>
                  </td>
                  <td className="text-[12.5px]">{l.contact_person}<div className="text-[11px] muted mono">{l.mobile}</div></td>
                  <td className="text-[12px]">{l.zone_code}<div className="text-[11px] muted">{l.lead_source}</div></td>
                  <td className="num mono">{inr(l.estimated_value)}</td>
                  <td><Badge value={l.priority === 'hot' ? 'danger' : l.priority === 'warm' ? 'warning' : 'info'} label={titleCase(l.priority)} /></td>
                  <td>
                    <Badge value={l.status === 'converted' ? 'success' : l.status === 'qualified' ? 'brand' : l.status === 'disqualified' ? 'danger' : 'info'} label={l.qualification_status || titleCase(l.status)} />
                  </td>
                  <td className="text-[12px] muted">{l.next_follow_up_date ? fmtDate(l.next_follow_up_date) : '—'}</td>
                  <td className="num">
                    <div className="inline-flex gap-1.5">
                      {l.status !== 'converted' ? (
                        <>
                          <button
                            className="btn btn-sm"
                            onClick={() => {
                              setQualTarget(l);
                              setQual({
                                business_requirement: l.business_requirement || l.lead_name,
                                product_requirement: l.product_requirement || (l.product_interest ?? []).join(', '),
                                project_availability: l.project_availability || 'Yes',
                                customer_type: l.customer_type || 'End user',
                                budget_availability: l.budget_availability || 'Confirmed',
                                qualified_order_value: Number(l.qualified_order_value || l.estimated_value || 0),
                                purchase_authority: l.purchase_authority || '',
                                expected_purchase_timeline: l.expected_purchase_timeline || 'Q1 2027',
                                decision_making_process: l.decision_making_process || '',
                                competitor_involvement: l.competitor_involvement || '',
                                technical_requirement: l.technical_requirement || 'Standard industrial HVAC',
                                qualification_remarks: l.qualification_remarks || '',
                                qualification_status: l.qualification_status || 'Qualified',
                                disqualify_reason: l.disqualify_reason || '',
                              });
                            }}
                          >
                            <CheckCircle2 size={13} /> Qualify
                          </button>
                          <button className="btn btn-primary btn-sm" onClick={() => convertLead.mutate(l.id)} disabled={convertLead.isPending}>
                            <ArrowRightCircle size={13} /> To Enquiry
                          </button>
                        </>
                      ) : <span className="text-[11px] muted">Converted</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={createOpen} title="New Lead (Stage 1)" onClose={() => setCreateOpen(false)} footer={
        <>
          <button className="btn btn-sm" onClick={() => setCreateOpen(false)}>Cancel</button>
          <button className="btn btn-primary btn-sm" disabled={!form.lead_name || !form.company_name || !form.contact_person || !form.mobile || createLead.isPending} onClick={() => createLead.mutate()}>
            {createLead.isPending ? 'Saving…' : 'Create Lead'}
          </button>
        </>
      }>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><label className="label">Lead name *</label><input className="input" value={form.lead_name} onChange={(e) => setForm({ ...form, lead_name: e.target.value })} /></div>
          <div><label className="label">Company name *</label><input className="input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></div>
          <div><label className="label">Contact person *</label><input className="input" value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} /></div>
          <div><label className="label">Mobile *</label><input className="input" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} /></div>
          <div><label className="label">Email</label><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div><label className="label">Industry *</label><select className="select" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })}>{INDUSTRIES.map((i) => <option key={i}>{i}</option>)}</select></div>
          <div><label className="label">Lead source *</label><select className="select" value={form.lead_source} onChange={(e) => setForm({ ...form, lead_source: e.target.value })}>{LEAD_SOURCES.map((s) => <option key={s}>{s}</option>)}</select></div>
          <div><label className="label">Sales zone *</label><select className="select" value={form.zone_code} onChange={(e) => setForm({ ...form, zone_code: e.target.value })}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z}>{z}</option>)}</select></div>
          <div><label className="label">Territory</label><input className="input" value={form.territory} onChange={(e) => setForm({ ...form, territory: e.target.value })} /></div>
          <div><label className="label">Estimated value (₹)</label><input type="number" className="input" value={form.estimated_value} onChange={(e) => setForm({ ...form, estimated_value: Number(e.target.value) })} /></div>
          <div><label className="label">Priority</label><select className="select" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="hot">Hot</option><option value="warm">Warm</option><option value="cold">Cold</option></select></div>
          <div><label className="label">Expected req. date</label><input type="date" className="input" value={form.expected_req_date} onChange={(e) => setForm({ ...form, expected_req_date: e.target.value })} /></div>
          <div><label className="label">Next follow-up date</label><input type="date" className="input" value={form.next_follow_up_date} onChange={(e) => setForm({ ...form, next_follow_up_date: e.target.value })} /></div>
          <div className="sm:col-span-2">
            <label className="label">Product interest</label>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {PRODUCTS.map((p) => {
                const active = form.product_interest.includes(p);
                return (
                  <button key={p} type="button" onClick={() => setForm({ ...form, product_interest: active ? form.product_interest.filter((x) => x !== p) : [...form.product_interest, p] })} className={`btn btn-sm text-[11px] ${active ? 'btn-primary' : ''}`}>{p}</button>
                );
              })}
            </div>
          </div>
          <div className="sm:col-span-2"><label className="label">Remarks</label><textarea className="input" rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></div>
        </div>
      </Modal>

      <Modal open={Boolean(qualTarget)} title={`Qualify Lead · ${qualTarget?.lead_code ?? ''}`} onClose={() => setQualTarget(null)} footer={
        <>
          <button className="btn btn-sm" onClick={() => setQualTarget(null)}>Cancel</button>
          <button className="btn btn-primary btn-sm" disabled={!qual.business_requirement || !qual.qualification_remarks || qualifyLead.isPending} onClick={() => qualifyLead.mutate()}>
            Save Qualification
          </button>
        </>
      }>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><label className="label">Business requirement *</label><input className="input" value={qual.business_requirement} onChange={(e) => setQual({ ...qual, business_requirement: e.target.value })} /></div>
          <div><label className="label">Product requirement *</label><input className="input" value={qual.product_requirement} onChange={(e) => setQual({ ...qual, product_requirement: e.target.value })} /></div>
          <div><label className="label">Technical requirement *</label><input className="input" value={qual.technical_requirement} onChange={(e) => setQual({ ...qual, technical_requirement: e.target.value })} /></div>
          <div><label className="label">Customer type *</label><select className="select" value={qual.customer_type} onChange={(e) => setQual({ ...qual, customer_type: e.target.value })}><option>End user</option><option>Consultant</option><option>EPC contractor</option><option>HVAC contractor</option><option>Dealer</option></select></div>
          <div><label className="label">Estimated order value (₹) *</label><input type="number" className="input" value={qual.qualified_order_value} onChange={(e) => setQual({ ...qual, qualified_order_value: Number(e.target.value) })} /></div>
          <div><label className="label">Expected purchase timeline *</label><input className="input" value={qual.expected_purchase_timeline} onChange={(e) => setQual({ ...qual, expected_purchase_timeline: e.target.value })} /></div>
          <div><label className="label">Qualification status *</label><select className="select" value={qual.qualification_status} onChange={(e) => setQual({ ...qual, qualification_status: e.target.value })}>{QUAL_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
          <div><label className="label">Competitor involvement</label><input className="input" value={qual.competitor_involvement} onChange={(e) => setQual({ ...qual, competitor_involvement: e.target.value })} /></div>
          <div><label className="label">Budget availability</label><input className="input" value={qual.budget_availability} onChange={(e) => setQual({ ...qual, budget_availability: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label">Qualification remarks *</label><textarea className="input" rows={2} value={qual.qualification_remarks} onChange={(e) => setQual({ ...qual, qualification_remarks: e.target.value })} /></div>
        </div>
      </Modal>
      <TransactionWorkspaceDrawer target={wsTarget} onClose={() => setWsTarget(null)} onNavigate={setWsTarget} />
    </div>
  );
}

export function ProjectFlowOpportunitiesPage() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [closeTarget, setCloseTarget] = useState<any | null>(null);
  const [wsTarget, setWsTarget] = useState<WorkspaceTarget | null>(null);
  const [form, setForm] = useState({
    opportunity_name: '', customer_name: '', zone_code: 'NORTH', product_category: 'Air Handling Units',
    estimated_value: 4500000, stage: 'qualification', expected_order_date: '', risk_level: 'medium', next_action: '',
  });
  const [closure, setClosure] = useState({
    closure_status: 'won', final_value: 0, winning_competitor: '', competitor_price: 0,
    win_loss_reason: 'Technical compliance', management_remarks: '', future_opportunity: false,
  });

  const q = useQuery({ queryKey: ['pf-opps'], queryFn: () => api<{ data: { opportunities: any[] } }>('/project-flow/opportunities') });

  const createOpp = useMutation({
    mutationFn: () => api('/project-flow/opportunities', { method: 'POST', body: { ...form, estimated_value: Number(form.estimated_value) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-opps'] }); setCreateOpen(false); push('Opportunity created'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  const moveStage = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) => api(`/project-flow/opportunities/${id}`, { method: 'PATCH', body: { stage } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-opps'] }); push('Stage updated'); },
    onError: (e: any) => push(e.message, 'error'),
  });
  const closeOpp = useMutation({
    mutationFn: () => api(`/project-flow/opportunities/${closeTarget.id}/close`, { method: 'POST', body: { ...closure, final_value: Number(closure.final_value), competitor_price: closure.competitor_price ? Number(closure.competitor_price) : undefined } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pf-opps'] }); setCloseTarget(null); push('Opportunity closed with reason'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (q.isLoading) return <Spinner />;
  const opps = q.data?.data?.opportunities ?? [];
  const openOpps = opps.filter((o) => !o.closure_status);
  const weighted = openOpps.reduce((s, o) => s + Number(o.estimated_value || 0) * (Number(o.probability_pct || 0) / 100), 0);

  return (
    <div className="space-y-4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Opportunity Management</h1>
          <p className="page-sub">Stage 7 &amp; Section 27 · 8-stage weighted sales pipeline (10% → 100%) with mandatory Win/Loss closure analysis.</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}><Plus size={14} /> New Opportunity</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 alt-kpi">
        <div className="card p-4"><div className="text-[11.5px] muted">Open Opportunities</div><div className="text-[22px] font-bold mt-1">{openOpps.length}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted">Total Pipeline</div><div className="text-[22px] font-bold mt-1">{inr(openOpps.reduce((s, o) => s + Number(o.estimated_value || 0), 0))}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted flex items-center gap-1"><TrendingUp size={13} /> Weighted Pipeline</div><div className="text-[22px] font-bold mt-1">{inr(Math.round(weighted))}</div></div>
        <div className="card p-4"><div className="text-[11.5px] muted flex items-center gap-1"><Target size={13} /> Order Won</div><div className="text-[22px] font-bold mt-1">{inr(opps.filter((o) => o.closure_status === 'won').reduce((s, o) => s + Number(o.final_value || o.estimated_value || 0), 0))}</div></div>
      </div>

      <div className="flex flex-wrap gap-2">
        {OPP_STAGES.map((st) => {
          const count = openOpps.filter((o) => o.stage === st.code).length;
          return (
            <div key={st.code} className="card px-3 py-2 text-[11.5px] flex items-center gap-2">
              <span className="font-semibold">{st.label}</span>
              <span className="badge badge-info">{st.prob}%</span>
              <span className="mono muted">({count})</span>
            </div>
          );
        })}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead>
              <tr><th>OPP ID</th><th>Opportunity / Customer</th><th>Zone / Category</th><th className="text-right">Value</th><th>Stage / Prob.</th><th>Risk</th><th>Closure / Reason</th><th /></tr>
            </thead>
            <tbody>
              {opps.map((o) => (
                <tr key={o.id}>
                  <td className="mono font-semibold text-[12px]">
                    <button type="button" className="hover:underline" style={{ color: 'var(--brand)' }} onClick={() => setWsTarget({ entityType: 'opportunity', id: o.id })}>
                      {o.opp_code}
                    </button>
                  </td>
                  <td><div className="font-semibold text-[13px]">{o.opportunity_name}</div><div className="text-[11.5px] muted">{o.customer_name} · {o.owner_name}</div></td>
                  <td className="text-[12px]">{o.zone_code}<div className="text-[11px] muted">{o.product_category}</div></td>
                  <td className="num mono">{inr(o.estimated_value)}</td>
                  <td>
                    {o.closure_status ? <span className="text-[12px] font-medium">{titleCase(o.stage)} ({o.probability_pct}%)</span> : (
                      <select className="select text-[12px] py-1" value={o.stage} onChange={(e) => moveStage.mutate({ id: o.id, stage: e.target.value })}>
                        {OPP_STAGES.map((s) => <option key={s.code} value={s.code}>{s.label} ({s.prob}%)</option>)}
                      </select>
                    )}
                  </td>
                  <td><Badge value={o.risk_level === 'high' ? 'danger' : o.risk_level === 'medium' ? 'warning' : 'success'} label={titleCase(o.risk_level)} /></td>
                  <td className="text-[12px]">
                    {o.closure_status ? (
                      <div>
                        <Badge value={o.closure_status === 'won' ? 'success' : 'danger'} label={titleCase(o.closure_status)} />
                        <div className="text-[11px] muted mt-0.5">{o.win_loss_reason}</div>
                      </div>
                    ) : <span className="muted">Open</span>}
                  </td>
                  <td className="num">
                    {!o.closure_status ? (
                      <button className="btn btn-sm" onClick={() => { setCloseTarget(o); setClosure({ ...closure, final_value: Number(o.estimated_value || 0), closure_status: 'won', win_loss_reason: 'Technical compliance' }); }}>
                        Close / Win-Loss
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={createOpen} title="New Opportunity (Stage 7)" onClose={() => setCreateOpen(false)} footer={
        <>
          <button className="btn btn-sm" onClick={() => setCreateOpen(false)}>Cancel</button>
          <button className="btn btn-primary btn-sm" disabled={!form.opportunity_name || !form.customer_name || createOpp.isPending} onClick={() => createOpp.mutate()}>Create Opportunity</button>
        </>
      }>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><label className="label">Opportunity name *</label><input className="input" value={form.opportunity_name} onChange={(e) => setForm({ ...form, opportunity_name: e.target.value })} /></div>
          <div><label className="label">Customer *</label><input className="input" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} /></div>
          <div><label className="label">Zone</label><select className="select" value={form.zone_code} onChange={(e) => setForm({ ...form, zone_code: e.target.value })}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z}>{z}</option>)}</select></div>
          <div><label className="label">Product category</label><select className="select" value={form.product_category} onChange={(e) => setForm({ ...form, product_category: e.target.value })}>{PRODUCTS.map((p) => <option key={p}>{p}</option>)}</select></div>
          <div><label className="label">Estimated value (₹)</label><input type="number" className="input" value={form.estimated_value} onChange={(e) => setForm({ ...form, estimated_value: Number(e.target.value) })} /></div>
          <div><label className="label">Stage</label><select className="select" value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })}>{OPP_STAGES.map((s) => <option key={s.code} value={s.code}>{s.label} ({s.prob}%)</option>)}</select></div>
          <div><label className="label">Expected order date</label><input type="date" className="input" value={form.expected_order_date} onChange={(e) => setForm({ ...form, expected_order_date: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label">Next action</label><input className="input" value={form.next_action} onChange={(e) => setForm({ ...form, next_action: e.target.value })} /></div>
        </div>
      </Modal>

      <Modal open={Boolean(closeTarget)} title={`Win / Loss Closure · ${closeTarget?.opp_code ?? ''}`} onClose={() => setCloseTarget(null)} footer={
        <>
          <button className="btn btn-sm" onClick={() => setCloseTarget(null)}>Cancel</button>
          <button className="btn btn-primary btn-sm" disabled={!closure.win_loss_reason || !closure.management_remarks || closeOpp.isPending} onClick={() => closeOpp.mutate()}>Confirm Closure</button>
        </>
      }>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="label">Closure status *</label>
            <select className="select" value={closure.closure_status} onChange={(e) => setClosure({ ...closure, closure_status: e.target.value, win_loss_reason: e.target.value === 'won' ? WIN_REASONS[0] : LOSS_REASONS[0] })}>
              {['won', 'lost', 'on_hold', 'cancelled', 'deferred', 'dropped', 'no_decision'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
            </select>
          </div>
          <div><label className="label">Final value (₹) *</label><input type="number" className="input" value={closure.final_value} onChange={(e) => setClosure({ ...closure, final_value: Number(e.target.value) })} /></div>
          <div className="sm:col-span-2">
            <label className="label">Win / Loss reason *</label>
            <select className="select" value={closure.win_loss_reason} onChange={(e) => setClosure({ ...closure, win_loss_reason: e.target.value })}>
              {(closure.closure_status === 'won' ? WIN_REASONS : LOSS_REASONS).map((r) => <option key={r}>{r}</option>)}
            </select>
          </div>
          <div><label className="label">Winning competitor</label><input className="input" value={closure.winning_competitor} onChange={(e) => setClosure({ ...closure, winning_competitor: e.target.value })} /></div>
          <div><label className="label">Competitor price (₹)</label><input type="number" className="input" value={closure.competitor_price} onChange={(e) => setClosure({ ...closure, competitor_price: Number(e.target.value) })} /></div>
          <div className="sm:col-span-2"><label className="label">Management remarks *</label><textarea className="input" rows={2} value={closure.management_remarks} onChange={(e) => setClosure({ ...closure, management_remarks: e.target.value })} /></div>
        </div>
      </Modal>
      <TransactionWorkspaceDrawer target={wsTarget} onClose={() => setWsTarget(null)} onNavigate={setWsTarget} />
    </div>
  );
}
