import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Globe2,
  Lock,
  Plus,
  ShieldCheck,
  Tag,
  Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { inrShort } from '@/lib/format';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';

const PRODUCT_CATEGORIES = [
  'Air Handling Units', 'Fans', 'Blowers', 'Ventilation systems', 'Exhaust systems',
  'Industrial air systems', 'Air filtration systems', 'Dampers', 'Air distribution equipment',
  'Spare parts', 'Installation services',
];

const PIPELINE_STAGES = [
  { key: 'new_enquiry', label: 'New Enquiry (10%)' },
  { key: 'qualified', label: 'Qualified (20%)' },
  { key: 'technical_evaluation', label: 'Technical Evaluation (35%)' },
  { key: 'costing', label: 'Costing (45%)' },
  { key: 'quotation_submitted', label: 'Quotation Submitted (60%)' },
  { key: 'negotiation', label: 'Negotiation (75%)' },
  { key: 'final_approval', label: 'Final Approval (90%)' },
  { key: 'order_won', label: 'Order Won (100%)' },
  { key: 'on_hold', label: 'On Hold' },
  { key: 'lost', label: 'Lost' },
  { key: 'budget_pending', label: 'Budget Pending' },
];

export default function EdgetechProjectsAndZones({
  initialTab = 'projects',
}: {
  initialTab?: 'projects' | 'enquiries' | 'zones' | 'intermediaries';
}) {
  const qc = useQueryClient();
  const { push } = useToast();
  const [tab, setTab] = useState<'projects' | 'enquiries' | 'zones' | 'intermediaries'>(initialTab);

  // Modals
  const [aliasProject, setAliasProject] = useState<any>(null);
  const [aliasName, setAliasName] = useState('');
  const [linkProject, setLinkProject] = useState<any>(null);
  const [linkName, setLinkName] = useState('');
  const [linkRole, setLinkRole] = useState('dealer');
  const [ownProject, setOwnProject] = useState<any>(null);
  const [ownType, setOwnType] = useState('separate_quotation');
  const [ownZone, setOwnZone] = useState('WEST');
  const [ownTarget, setOwnTarget] = useState('');
  const [ownReason, setOwnReason] = useState('');

  // New project form
  const [newPrjOpen, setNewPrjOpen] = useState(false);
  const [pForm, setPForm] = useState({ project_name: '', end_customer_name: '', disclosure_status: 'disclosed', location: '', industry: 'Manufacturing', zone_code: 'NORTH', estimated_value: 2500000 });

  // New enquiry form
  const [newEnqOpen, setNewEnqOpen] = useState(false);
  const [eForm, setEForm] = useState({
    source: 'dealer', zone_code: 'NORTH', enquiring_company: '', contact_person: '', project_name: '',
    disclosure_status: 'not_disclosed', project_location: '', product_category: 'Air Handling Units',
    estimated_value: 1500000, expected_closure: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    next_follow_up: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), requirement_summary: '',
  });

  // New zone form
  const [newZoneOpen, setNewZoneOpen] = useState(false);
  const [zForm, setZForm] = useState({ code: '', name: '', regional_manager_name: '', branch_office: '', annual_target: 30000000, states: '' });

  // New intermediary form
  const [newIntOpen, setNewIntOpen] = useState(false);
  const [iForm, setIForm] = useState({ name: '', category: 'dealer', zone_code: 'WEST', city: '', state: '', contact_person: '', mobile: '' });

  const { data: prjRes, isLoading } = useQuery({
    queryKey: ['edgetech-projects'],
    queryFn: () => api<{ data: { projects: any[]; ownership_requests: any[] } }>('/edgetech/projects'),
  });
  const { data: enqRes } = useQuery({
    queryKey: ['edgetech-enquiries'],
    queryFn: () => api<{ data: any[] }>('/edgetech/enquiries'),
  });
  const { data: zoneRes } = useQuery({
    queryKey: ['edgetech-zones'],
    queryFn: () => api<{ data: { zones: any[]; territories: any[] } }>('/edgetech/zones'),
  });
  const { data: intRes } = useQuery({
    queryKey: ['edgetech-intermediaries'],
    queryFn: () => api<{ data: any[] }>('/edgetech/intermediaries'),
  });

  const addAliasMut = useMutation({
    mutationFn: () => api(`/edgetech/projects/${aliasProject.id}/aliases`, { method: 'POST', body: { alias_name: aliasName } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-projects'] }); setAliasProject(null); setAliasName(''); push('Project alias added.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const linkIntMut = useMutation({
    mutationFn: () => api(`/edgetech/projects/${linkProject.id}/intermediaries`, { method: 'POST', body: { intermediary_name: linkName, role_type: linkRole } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-projects'] }); setLinkProject(null); setLinkName(''); push('Intermediary linked to project.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const ownReqMut = useMutation({
    mutationFn: () => api(`/edgetech/projects/${ownProject.id}/ownership-request`, {
      method: 'POST',
      body: { request_type: ownType, requested_zone: ownZone, target_owner_name: ownTarget || null, reason: ownReason },
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-projects'] }); setOwnProject(null); setOwnReason(''); push('Ownership request submitted for approval.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const createPrjMut = useMutation({
    mutationFn: () => api('/edgetech/projects', { method: 'POST', body: { ...pForm, estimated_value: Number(pForm.estimated_value) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-projects'] }); setNewPrjOpen(false); push('Central project registered.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const createEnqMut = useMutation({
    mutationFn: () => api('/edgetech/enquiries', { method: 'POST', body: { ...eForm, estimated_value: Number(eForm.estimated_value) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-enquiries'] }); setNewEnqOpen(false); push('Enquiry registered. Upload a BOQ to run duplicate check.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const updateStageMut = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) => api(`/edgetech/enquiries/${id}/stage`, { method: 'PATCH', body: { pipeline_stage: stage } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-enquiries'] }); qc.invalidateQueries({ queryKey: ['edgetech-dashboards'] }); push('Pipeline stage updated.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const createZoneMut = useMutation({
    mutationFn: () => api('/edgetech/zones', {
      method: 'POST',
      body: { ...zForm, annual_target: Number(zForm.annual_target), states_covered: zForm.states.split(',').map((s) => s.trim()).filter(Boolean) },
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-zones'] }); setNewZoneOpen(false); push('Sales zone saved.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const createIntMut = useMutation({
    mutationFn: () => api('/edgetech/intermediaries', { method: 'POST', body: iForm }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['edgetech-intermediaries'] }); setNewIntOpen(false); push('Intermediary added.'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (isLoading) return <div className="p-10 flex justify-center"><Spinner label="Loading Edgetech projects & zones…" /></div>;

  const projects = prjRes?.data?.projects ?? [];
  const enquiries = enqRes?.data ?? [];
  const zones = zoneRes?.data?.zones ?? [];
  const territories = zoneRes?.data?.territories ?? [];
  const intermediaries = intRes?.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">Central Project Master, Zones &amp; Enquiries</h1>
          <p className="text-[13px] muted">Single primary project ownership, alias tracking, multi-intermediary links, and configurable sales zones.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm" onClick={() => setNewEnqOpen(true)}><Plus size={14} /> New Enquiry</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setNewPrjOpen(true)}><Plus size={14} /> Register Project</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--line)' }}>
        {[
          { key: 'projects', label: `Central Projects (${projects.length})`, icon: <Building2 size={14} /> },
          { key: 'enquiries', label: `Enquiries & Pipeline (${enquiries.length})`, icon: <ShieldCheck size={14} /> },
          { key: 'zones', label: `Zones & Territories (${zones.length})`, icon: <Globe2 size={14} /> },
          { key: 'intermediaries', label: `Intermediaries (${intermediaries.length})`, icon: <Users size={14} /> },
        ].map((t) => (
          <button key={t.key} type="button" className={`btn btn-sm ${tab === t.key ? 'btn-primary' : ''}`} onClick={() => setTab(t.key as any)}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {tab === 'projects' && (
        <div className="space-y-4">
          {projects.map((p) => (
            <div key={p.id} className="card p-5 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[13px]">{p.project_code}</span>
                    <span className="badge">{p.zone_code} ZONE</span>
                    <span className="badge">{p.status.replace(/_/g, ' ')}</span>
                    <span className="badge">{p.disclosure_status.replace(/_/g, ' ')}</span>
                    {p.commercial_restricted ? (
                      <span className="badge" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
                        <Lock size={11} /> Pricing Restricted
                      </span>
                    ) : null}
                  </div>
                  <h2 className="text-[17px] font-bold mt-1">{p.project_name}</h2>
                  <div className="text-[12.5px] muted">
                    Primary Owner: <strong>{p.primary_owner_name}</strong> · Location: {p.location || 'Unknown'} · End Customer: {p.end_customer_name || 'Not disclosed'}
                  </div>
                </div>
                <div className="text-left lg:text-right">
                  <div className="text-[11px] muted uppercase tracking-wider">Estimated Value</div>
                  <div className="text-[20px] font-bold">
                    {p.commercial_restricted ? 'Restricted' : inrShort(p.estimated_value)}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-1 justify-end text-[10.5px]">
                    <span className="badge" style={{ background: p.duplicate_verified ? 'var(--success-soft)' : 'var(--warning-soft)', color: p.duplicate_verified ? 'var(--success)' : 'var(--warning)' }}>
                      Dup: {p.duplicate_verified ? 'Verified' : 'Pending'}
                    </span>
                    <span className="badge" style={{ background: p.technical_approved ? 'var(--success-soft)' : 'var(--surface-3)', color: p.technical_approved ? 'var(--success)' : 'var(--ink-muted)' }}>
                      Tech: {p.technical_approved ? 'Approved' : 'Pending'}
                    </span>
                    <span className="badge" style={{ background: p.costing_approved ? 'var(--success-soft)' : 'var(--surface-3)', color: p.costing_approved ? 'var(--success)' : 'var(--ink-muted)' }}>
                      Cost: {p.costing_approved ? 'Approved' : 'Pending'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
                <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                  <div className="font-semibold mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1"><Tag size={12} /> Project Aliases</span>
                    <button type="button" className="text-[11px] underline" onClick={() => setAliasProject(p)}>+ Add</button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(p.aliases ?? []).length === 0 ? <span className="muted">No aliases recorded</span> : p.aliases.map((a: any) => (
                      <span key={a.id} className="badge">{a.alias_name}</span>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                  <div className="font-semibold mb-1.5 flex items-center justify-between">
                    <span>Linked Intermediaries</span>
                    <button type="button" className="text-[11px] underline" onClick={() => setLinkProject(p)}>+ Link</button>
                  </div>
                  <div className="space-y-1">
                    {(p.intermediaries ?? []).length === 0 ? <span className="muted">Direct enquiry</span> : p.intermediaries.map((l: any) => (
                      <div key={l.id} className="flex justify-between gap-2">
                        <span className="truncate">{l.intermediary_name}</span>
                        <span className="badge uppercase text-[9.5px]">{l.role_type}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                  <div className="font-semibold mb-1.5 flex items-center justify-between">
                    <span>Supporting Team &amp; Ownership</span>
                    <button type="button" className="text-[11px] underline" onClick={() => setOwnProject(p)}>Request</button>
                  </div>
                  <div className="space-y-1">
                    {(p.team ?? []).length === 0 ? <span className="muted">Single zone owner</span> : p.team.map((tm: any) => (
                      <div key={tm.id} className="flex justify-between">
                        <span>{tm.user_name} ({tm.zone_code})</span>
                        <span className="muted">{tm.credit_pct}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'enquiries' && (
        <div className="card overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                <th className="text-left px-3.5 py-2.5">Enquiry</th>
                <th className="text-left px-3.5 py-2.5">Company &amp; Contact</th>
                <th className="text-left px-3.5 py-2.5">Disclosure</th>
                <th className="text-left px-3.5 py-2.5">Zone / Owner</th>
                <th className="text-left px-3.5 py-2.5">Product</th>
                <th className="text-left px-3.5 py-2.5">Est. Value</th>
                <th className="text-left px-3.5 py-2.5">Stage</th>
              </tr>
            </thead>
            <tbody>
              {enquiries.map((e) => (
                <tr key={e.id} style={{ borderBottom: '1px solid var(--line)' }}>
                  <td className="px-3.5 py-2.5 font-mono font-semibold">{e.enquiry_no}</td>
                  <td className="px-3.5 py-2.5">
                    <div className="font-semibold">{e.enquiring_company}</div>
                    <div className="text-[11px] muted">{e.contact_person} · {e.project_location || 'Location TBD'}</div>
                  </td>
                  <td className="px-3.5 py-2.5"><span className="badge">{e.disclosure_status.replace(/_/g, ' ')}</span></td>
                  <td className="px-3.5 py-2.5">{e.zone_code} · {e.sales_owner_name}</td>
                  <td className="px-3.5 py-2.5">{e.product_category}</td>
                  <td className="px-3.5 py-2.5 font-semibold">{inrShort(e.estimated_value)}</td>
                  <td className="px-3.5 py-2.5">
                    <select
                      className="select text-[12px]"
                      value={e.pipeline_stage}
                      onChange={(ev) => updateStageMut.mutate({ id: e.id, stage: ev.target.value })}
                    >
                      {PIPELINE_STAGES.map((st) => <option key={st.key} value={st.key}>{st.label}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'zones' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setNewZoneOpen(true)}><Plus size={14} /> Add / Edit Zone</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {zones.map((z) => (
              <div key={z.id} className="card p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[15px]">{z.name}</span>
                  <span className="badge">{z.code}</span>
                </div>
                <div className="text-[12.5px] muted">Branch: <strong>{z.branch_office}</strong> · RSM: <strong>{z.regional_manager_name}</strong></div>
                <div className="text-[12px]">States: {(z.states_covered ?? []).join(', ') || '—'}</div>
                <div className="text-[12.5px] font-semibold pt-1">Target: {inrShort(z.annual_target)}</div>
              </div>
            ))}
          </div>

          <div className="card overflow-x-auto">
            <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>Territory Master</div>
            <table className="w-full text-[12.5px]">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="text-left px-3.5 py-2">Zone</th>
                  <th className="text-left px-3.5 py-2">State</th>
                  <th className="text-left px-3.5 py-2">City / District</th>
                  <th className="text-left px-3.5 py-2">Industrial Area</th>
                  <th className="text-left px-3.5 py-2">Assigned Exec</th>
                </tr>
              </thead>
              <tbody>
                {territories.map((t) => (
                  <tr key={t.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="px-3.5 py-2"><span className="badge">{t.zone_code}</span></td>
                    <td className="px-3.5 py-2">{t.state}</td>
                    <td className="px-3.5 py-2">{t.city} ({t.district})</td>
                    <td className="px-3.5 py-2">{t.industrial_area || '—'}</td>
                    <td className="px-3.5 py-2">{t.assigned_user_name || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'intermediaries' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setNewIntOpen(true)}><Plus size={14} /> Add Intermediary / Customer</button>
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="text-left px-3.5 py-2">Code</th>
                  <th className="text-left px-3.5 py-2">Company Name</th>
                  <th className="text-left px-3.5 py-2">Category</th>
                  <th className="text-left px-3.5 py-2">Zone / Location</th>
                  <th className="text-left px-3.5 py-2">Contact</th>
                  <th className="text-left px-3.5 py-2">Owner</th>
                </tr>
              </thead>
              <tbody>
                {intermediaries.map((i) => (
                  <tr key={i.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="px-3.5 py-2 font-mono">{i.code}</td>
                    <td className="px-3.5 py-2 font-semibold">{i.name}</td>
                    <td className="px-3.5 py-2"><span className="badge uppercase text-[10px]">{i.category.replace(/_/g, ' ')}</span></td>
                    <td className="px-3.5 py-2">{i.zone_code} · {i.city}, {i.state}</td>
                    <td className="px-3.5 py-2">{i.contact_person} {i.mobile ? `(${i.mobile})` : ''}</td>
                    <td className="px-3.5 py-2">{i.owner_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modals */}
      <Modal open={Boolean(aliasProject)} title={`Add Alias · ${aliasProject?.project_code ?? ''}`} onClose={() => setAliasProject(null)} footer={<><button className="btn btn-sm" onClick={() => setAliasProject(null)}>Cancel</button><button className="btn btn-primary btn-sm" disabled={aliasName.trim().length < 2} onClick={() => addAliasMut.mutate()}>Add Alias</button></>}>
        <label className="label">Alternative Project Name</label>
        <input className="input" value={aliasName} onChange={(e) => setAliasName(e.target.value)} placeholder="e.g. Project Alpha" />
      </Modal>

      <Modal open={Boolean(linkProject)} title={`Link Intermediary · ${linkProject?.project_code ?? ''}`} onClose={() => setLinkProject(null)} footer={<><button className="btn btn-sm" onClick={() => setLinkProject(null)}>Cancel</button><button className="btn btn-primary btn-sm" disabled={linkName.trim().length < 2} onClick={() => linkIntMut.mutate()}>Link</button></>}>
        <div className="space-y-3">
          <div><label className="label">Intermediary Name</label><input className="input" value={linkName} onChange={(e) => setLinkName(e.target.value)} placeholder="e.g. Delta Contractors LLP" /></div>
          <div><label className="label">Role</label><select className="select" value={linkRole} onChange={(e) => setLinkRole(e.target.value)}>{['dealer', 'consultant', 'contractor', 'epc', 'distributor', 'oem'].map((r) => <option key={r} value={r}>{r}</option>)}</select></div>
        </div>
      </Modal>

      <Modal open={Boolean(ownProject)} title={`Ownership Request · ${ownProject?.project_code ?? ''}`} onClose={() => setOwnProject(null)} footer={<><button className="btn btn-sm" onClick={() => setOwnProject(null)}>Cancel</button><button className="btn btn-primary btn-sm" disabled={ownReason.trim().length < 5} onClick={() => ownReqMut.mutate()}>Submit Request</button></>}>
        <div className="space-y-3">
          <div><label className="label">Request Type</label><select className="select" value={ownType} onChange={(e) => setOwnType(e.target.value)}><option value="separate_quotation">Approve Separate Contractor Quote</option><option value="collaboration">Request Cross-Zone Collaboration</option><option value="reassignment">Transfer Primary Ownership</option><option value="dispute_escalation">Escalate Dispute to NSH</option></select></div>
          <div><label className="label">Requesting Zone</label><select className="select" value={ownZone} onChange={(e) => setOwnZone(e.target.value)}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z} value={z}>{z}</option>)}</select></div>
          {ownType === 'reassignment' && <div><label className="label">Target Owner Name</label><input className="input" value={ownTarget} onChange={(e) => setOwnTarget(e.target.value)} /></div>}
          <div><label className="label">Mandatory Justification</label><textarea className="input min-h-[80px]" value={ownReason} onChange={(e) => setOwnReason(e.target.value)} /></div>
        </div>
      </Modal>

      <Modal open={newPrjOpen} title="Register Central Project" onClose={() => setNewPrjOpen(false)} footer={<><button className="btn btn-sm" onClick={() => setNewPrjOpen(false)}>Cancel</button><button className="btn btn-primary btn-sm" onClick={() => createPrjMut.mutate()}>Register</button></>}>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className="label">Project Name</label><input className="input" value={pForm.project_name} onChange={(e) => setPForm({ ...pForm, project_name: e.target.value })} /></div>
          <div><label className="label">Disclosure Status</label><select className="select" value={pForm.disclosure_status} onChange={(e) => setPForm({ ...pForm, disclosure_status: e.target.value })}>{['disclosed', 'not_disclosed', 'confidential', 'awaiting_confirmation', 'not_known'].map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <div><label className="label">Zone</label><select className="select" value={pForm.zone_code} onChange={(e) => setPForm({ ...pForm, zone_code: e.target.value })}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z} value={z}>{z}</option>)}</select></div>
          <div><label className="label">End Customer</label><input className="input" value={pForm.end_customer_name} onChange={(e) => setPForm({ ...pForm, end_customer_name: e.target.value })} /></div>
          <div><label className="label">Location</label><input className="input" value={pForm.location} onChange={(e) => setPForm({ ...pForm, location: e.target.value })} /></div>
          <div><label className="label">Industry</label><input className="input" value={pForm.industry} onChange={(e) => setPForm({ ...pForm, industry: e.target.value })} /></div>
          <div><label className="label">Estimated Value (₹)</label><input className="input" type="number" value={pForm.estimated_value} onChange={(e) => setPForm({ ...pForm, estimated_value: Number(e.target.value) })} /></div>
        </div>
      </Modal>

      <Modal open={newEnqOpen} title="Register Customer Enquiry" onClose={() => setNewEnqOpen(false)} footer={<><button className="btn btn-sm" onClick={() => setNewEnqOpen(false)}>Cancel</button><button className="btn btn-primary btn-sm" onClick={() => createEnqMut.mutate()}>Save Enquiry</button></>}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Enquiring Company *</label><input className="input" value={eForm.enquiring_company} onChange={(e) => setEForm({ ...eForm, enquiring_company: e.target.value })} /></div>
          <div><label className="label">Contact Person *</label><input className="input" value={eForm.contact_person} onChange={(e) => setEForm({ ...eForm, contact_person: e.target.value })} /></div>
          <div><label className="label">Lead Source</label><select className="select" value={eForm.source} onChange={(e) => setEForm({ ...eForm, source: e.target.value })}>{['website', 'email', 'indiamart', 'direct_calling', 'sales_visit', 'consultant', 'dealer', 'exhibition', 'tender', 'referral'].map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <div><label className="label">Zone</label><select className="select" value={eForm.zone_code} onChange={(e) => setEForm({ ...eForm, zone_code: e.target.value })}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z} value={z}>{z}</option>)}</select></div>
          <div><label className="label">Product Category *</label><select className="select" value={eForm.product_category} onChange={(e) => setEForm({ ...eForm, product_category: e.target.value })}>{PRODUCT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
          <div><label className="label">End Customer Disclosure</label><select className="select" value={eForm.disclosure_status} onChange={(e) => setEForm({ ...eForm, disclosure_status: e.target.value })}>{['disclosed', 'not_disclosed', 'confidential', 'awaiting_confirmation', 'not_known'].map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <div><label className="label">Expected Closure *</label><input className="input" type="date" value={eForm.expected_closure} onChange={(e) => setEForm({ ...eForm, expected_closure: e.target.value })} /></div>
          <div><label className="label">Next Follow-up *</label><input className="input" type="date" value={eForm.next_follow_up} onChange={(e) => setEForm({ ...eForm, next_follow_up: e.target.value })} /></div>
          <div className="col-span-2"><label className="label">Customer Requirement *</label><textarea className="input min-h-[70px]" value={eForm.requirement_summary} onChange={(e) => setEForm({ ...eForm, requirement_summary: e.target.value })} /></div>
        </div>
      </Modal>

      <Modal open={newZoneOpen} title="Add / Configure Sales Zone" onClose={() => setNewZoneOpen(false)} footer={<><button className="btn btn-sm" onClick={() => setNewZoneOpen(false)}>Cancel</button><button className="btn btn-primary btn-sm" onClick={() => createZoneMut.mutate()}>Save Zone</button></>}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Zone Code</label><input className="input" value={zForm.code} onChange={(e) => setZForm({ ...zForm, code: e.target.value })} placeholder="e.g. NE" /></div>
          <div><label className="label">Zone Name</label><input className="input" value={zForm.name} onChange={(e) => setZForm({ ...zForm, name: e.target.value })} placeholder="e.g. North East Zone" /></div>
          <div><label className="label">Regional Manager</label><input className="input" value={zForm.regional_manager_name} onChange={(e) => setZForm({ ...zForm, regional_manager_name: e.target.value })} /></div>
          <div><label className="label">Branch Office</label><input className="input" value={zForm.branch_office} onChange={(e) => setZForm({ ...zForm, branch_office: e.target.value })} /></div>
          <div className="col-span-2"><label className="label">States Covered (comma-separated)</label><input className="input" value={zForm.states} onChange={(e) => setZForm({ ...zForm, states: e.target.value })} placeholder="Assam, Meghalaya, Tripura" /></div>
          <div className="col-span-2"><label className="label">Annual Target (₹)</label><input className="input" type="number" value={zForm.annual_target} onChange={(e) => setZForm({ ...zForm, annual_target: Number(e.target.value) })} /></div>
        </div>
      </Modal>

      <Modal open={newIntOpen} title="Add Customer / Intermediary" onClose={() => setNewIntOpen(false)} footer={<><button className="btn btn-sm" onClick={() => setNewIntOpen(false)}>Cancel</button><button className="btn btn-primary btn-sm" onClick={() => createIntMut.mutate()}>Save</button></>}>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className="label">Company Name</label><input className="input" value={iForm.name} onChange={(e) => setIForm({ ...iForm, name: e.target.value })} /></div>
          <div><label className="label">Category</label><select className="select" value={iForm.category} onChange={(e) => setIForm({ ...iForm, category: e.target.value })}>{['direct_customer', 'end_customer', 'dealer', 'distributor', 'consultant', 'contractor', 'epc', 'channel_partner', 'oem', 'government'].map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
          <div><label className="label">Zone</label><select className="select" value={iForm.zone_code} onChange={(e) => setIForm({ ...iForm, zone_code: e.target.value })}>{['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z} value={z}>{z}</option>)}</select></div>
          <div><label className="label">City</label><input className="input" value={iForm.city} onChange={(e) => setIForm({ ...iForm, city: e.target.value })} /></div>
          <div><label className="label">State</label><input className="input" value={iForm.state} onChange={(e) => setIForm({ ...iForm, state: e.target.value })} /></div>
          <div><label className="label">Contact Person</label><input className="input" value={iForm.contact_person} onChange={(e) => setIForm({ ...iForm, contact_person: e.target.value })} /></div>
          <div><label className="label">Mobile</label><input className="input" value={iForm.mobile} onChange={(e) => setIForm({ ...iForm, mobile: e.target.value })} /></div>
        </div>
      </Modal>
    </div>
  );
}
