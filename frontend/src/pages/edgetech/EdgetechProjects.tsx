import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, FolderKanban, Lock, MapPin, Plus, UserCheck, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { inrShort } from '@/lib/format';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { CUSTOMER_CATEGORIES, DISCLOSURE_OPTIONS, LEAD_SOURCES, statusBadgeTone, toneBadgeClass } from '@/lib/edgetech';

export default function EdgetechProjects() {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<'projects' | 'enquiries' | 'customers' | 'zones'>('projects');
  const [newEnqOpen, setNewEnqOpen] = useState(false);
  const [newCustOpen, setNewCustOpen] = useState(false);
  const [aliasModal, setAliasModal] = useState<any | null>(null);
  const [aliasName, setAliasName] = useState('');
  const [intermCustId, setIntermCustId] = useState('');
  const [intermRole, setIntermRole] = useState('dealer');
  const [ownerReqModal, setOwnerReqModal] = useState<any | null>(null);
  const [ownerReqReason, setOwnerReqReason] = useState('');

  const [enqForm, setEnqForm] = useState({
    enquiring_company_name: '',
    intermediary_type: 'dealer',
    contact_person: '',
    contact_email: '',
    contact_mobile: '',
    project_name: '',
    end_customer_name: '',
    disclosure_status: 'not_disclosed',
    project_location: '',
    product_category: 'Air Handling Units',
    source: 'dealer',
    estimated_value: '',
    requirement: '',
    zone_id: '',
  });
  const [custForm, setCustForm] = useState({
    company_name: '',
    category: 'dealer',
    gstin: '',
    industry: '',
    city: '',
    state: '',
    contact_person: '',
    contact_email: '',
    contact_mobile: '',
    zone_id: '',
  });

  const { data: meta } = useQuery({ queryKey: ['edg-meta'], queryFn: () => api<{ data: any }>('/edgetech/meta') });
  const { data: projectsData, isLoading: prjLoading } = useQuery({ queryKey: ['edg-projects'], queryFn: () => api<{ data: any[] }>('/edgetech/projects') });
  const { data: enquiriesData } = useQuery({ queryKey: ['edg-enquiries'], queryFn: () => api<{ data: any[] }>('/edgetech/enquiries') });
  const { data: customersData } = useQuery({ queryKey: ['edg-customers'], queryFn: () => api<{ data: any[] }>('/edgetech/customers') });
  const { data: zonesData } = useQuery({ queryKey: ['edg-zones'], queryFn: () => api<{ data: any[] }>('/edgetech/zones') });

  const createEnqMut = useMutation({
    mutationFn: (body: any) => api('/edgetech/enquiries', { method: 'POST', body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-enquiries'] });
      setNewEnqOpen(false);
      toast.push('Enquiry registered. Upload BOQ next for AI duplicate check.', 'success');
    },
    onError: (e: any) => toast.push(e.message, 'error'),
  });

  const createCustMut = useMutation({
    mutationFn: (body: any) => api('/edgetech/customers', { method: 'POST', body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-customers'] });
      qc.invalidateQueries({ queryKey: ['edg-meta'] });
      setNewCustOpen(false);
      toast.push('Customer / intermediary saved', 'success');
    },
    onError: (e: any) => toast.push(e.message, 'error'),
  });

  const addAliasMut = useMutation({
    mutationFn: ({ id, alias_name }: { id: string; alias_name: string }) =>
      api(`/edgetech/projects/${id}/aliases`, { method: 'POST', body: { alias_name } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-projects'] });
      setAliasName('');
      toast.push('Project alias added', 'success');
    },
  });

  const linkIntermMut = useMutation({
    mutationFn: ({ id, customer_id, role }: { id: string; customer_id: string; role: string }) =>
      api(`/edgetech/projects/${id}/intermediaries`, { method: 'POST', body: { customer_id, role } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-projects'] });
      setIntermCustId('');
      toast.push('Intermediary linked to central project', 'success');
    },
  });

  const ownerReqMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(`/edgetech/projects/${id}/ownership-request`, { method: 'POST', body: { request_type: 'reassignment', reason } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-approvals'] });
      setOwnerReqModal(null);
      setOwnerReqReason('');
      toast.push('Ownership request routed to National Sales Head', 'success');
    },
    onError: (e: any) => toast.push(e.message, 'error'),
  });

  const projects = projectsData?.data ?? [];
  const enquiries = enquiriesData?.data ?? [];
  const customers = customersData?.data ?? [];
  const zones = zonesData?.data ?? [];
  const categories = meta?.data?.product_categories ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <FolderKanban size={20} style={{ color: 'var(--brand)' }} />
            Central Project Master & Zones
          </h1>
          <p className="text-[13px] muted mt-0.5">
            Single primary owner per project · Multi-intermediary mapping · Cross-zone commercial confidentiality
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'projects', label: `Projects (${projects.length})`, icon: <FolderKanban size={14} /> },
            { id: 'enquiries', label: `Enquiries (${enquiries.length})`, icon: <Users size={14} /> },
            { id: 'customers', label: `Customers & Partners (${customers.length})`, icon: <Building2 size={14} /> },
            { id: 'zones', label: `Zones (${zones.length})`, icon: <MapPin size={14} /> },
          ].map((t) => (
            <button key={t.id} onClick={() => setTab(t.id as any)} className={`btn btn-sm ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* CENTRAL PROJECTS */}
      {tab === 'projects' ? (
        prjLoading ? <Spinner label="Loading central projects…" /> : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {projects.map((p) => (
              <div key={p.id} className="card p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[12px] font-bold" style={{ color: 'var(--brand)' }}>{p.project_code}</span>
                      <span className={toneBadgeClass(statusBadgeTone(p.status))}>{p.status.replace(/_/g, ' ')}</span>
                      <span className={toneBadgeClass(p.duplicate_verified ? 'success' : 'warning')}>
                        {p.duplicate_verified ? 'Dup Verified' : 'Pending Verify'}
                      </span>
                    </div>
                    <h2 className="text-[16px] font-bold mt-1">{p.project_name}</h2>
                    <div className="text-[12px] muted">{p.location ?? p.city ?? 'Location undisclosed'} · {p.industry}</div>
                  </div>
                  <div className="text-right">
                    {p.commercial_restricted ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg" style={{ background: 'var(--surface-3)', color: 'var(--ink-soft)' }}>
                        <Lock size={11} /> Commercial Restricted
                      </span>
                    ) : (
                      <div className="text-lg font-bold font-mono">{inrShort(p.estimated_value ?? 0)}</div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-[12px]">
                  <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                    <div className="muted text-[10.5px] uppercase">Primary Owner</div>
                    <div className="font-semibold flex items-center gap-1 mt-0.5"><UserCheck size={12} /> {p.owner_name ?? 'Unassigned'}</div>
                  </div>
                  <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                    <div className="muted text-[10.5px] uppercase">Assigned Zone</div>
                    <div className="font-semibold mt-0.5">{p.zone_name ?? '—'} · {p.project_phase}</div>
                  </div>
                </div>

                {(p.aliases ?? []).length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="muted font-semibold">Aliases:</span>
                    {p.aliases.map((a: string) => (
                      <span key={a} className="px-2 py-0.5 rounded" style={{ background: 'var(--surface-3)' }}>{a}</span>
                    ))}
                  </div>
                ) : null}

                {(p.intermediaries ?? []).length > 0 ? (
                  <div className="space-y-1 text-[12px]">
                    <div className="muted text-[10.5px] uppercase font-semibold">Linked Intermediaries ({p.intermediaries.length})</div>
                    <div className="flex flex-wrap gap-1.5">
                      {p.intermediaries.map((im: any) => (
                        <span key={im.id} className="px-2 py-0.5 rounded-md border text-[11.5px]" style={{ borderColor: 'var(--line)' }}>
                          <strong>{im.role.replace('_', ' ')}:</strong> {im.company_name}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11.5px]" style={{ borderColor: 'var(--line)' }}>
                  <span className="muted">{p.enquiry_count} enquiries · {p.boq_count} BOQs · {p.quotation_count} quotes</span>
                  <div className="flex gap-2">
                    <button onClick={() => setAliasModal(p)} className="btn btn-secondary btn-sm">Alias / Link</button>
                    <button onClick={() => setOwnerReqModal(p)} className="btn btn-ghost btn-sm">Request Transfer</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* ENQUIRIES */}
      {tab === 'enquiries' ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => setNewEnqOpen(true)} className="btn btn-primary btn-sm"><Plus size={14} /> Register Enquiry</button>
          </div>
          <div className="card overflow-x-auto">
            <table className="table w-full text-[13px]">
              <thead>
                <tr>
                  <th>Enquiry No</th>
                  <th>Enquiring Company</th>
                  <th>Disclosure</th>
                  <th>Zone / Owner</th>
                  <th>Product</th>
                  <th>Linked BOQ / Project</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {enquiries.map((e) => (
                  <tr key={e.id}>
                    <td className="font-mono font-semibold">{e.enquiry_no}</td>
                    <td>
                      <div className="font-medium">{e.enquiring_company_name}</div>
                      <div className="text-[11px] muted">{e.contact_person} · {e.intermediary_type?.replace('_', ' ')}</div>
                    </td>
                    <td><span className={toneBadgeClass(e.disclosure_status === 'disclosed' ? 'success' : 'warning')}>{e.disclosure_status.replace(/_/g, ' ')}</span></td>
                    <td>{e.zone_name ?? '—'} · <span className="muted">{e.owner_name}</span></td>
                    <td>{e.product_category}</td>
                    <td className="text-[12px]">{e.boq_no ?? 'No BOQ'} / {e.project_code ?? 'Unlinked'}</td>
                    <td><span className={toneBadgeClass(statusBadgeTone(e.status))}>{e.status.replace(/_/g, ' ')}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* CUSTOMERS & INTERMEDIARIES */}
      {tab === 'customers' ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => setNewCustOpen(true)} className="btn btn-primary btn-sm"><Plus size={14} /> Add Customer / Intermediary</button>
          </div>
          <div className="card overflow-x-auto">
            <table className="table w-full text-[13px]">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Company</th>
                  <th>Category</th>
                  <th>Location</th>
                  <th>Contact</th>
                  <th>Zone</th>
                  <th>Class</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="font-mono text-[12px]">{c.code}</td>
                    <td className="font-semibold">{c.company_name}</td>
                    <td><span className={toneBadgeClass('info')}>{c.category.replace(/_/g, ' ')}</span></td>
                    <td>{c.city}, {c.state}</td>
                    <td className="text-[12px]">{c.contact_person}<div className="muted">{c.contact_mobile}</div></td>
                    <td>{c.zone_name ?? '—'}</td>
                    <td><span className={toneBadgeClass('neutral')}>{c.classification}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* ZONES */}
      {tab === 'zones' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {zones.map((z) => (
            <div key={z.id} className="card p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}>{z.code}</span>
                <span className={toneBadgeClass(z.is_active ? 'success' : 'neutral')}>{z.is_active ? 'Active' : 'Inactive'}</span>
              </div>
              <h3 className="text-[16px] font-bold">{z.name}</h3>
              <div className="text-[12px] muted">{z.branch_office}</div>
              <div className="text-[12.5px]"><strong>RSM:</strong> {z.regional_manager_name ?? '—'}</div>
              <div className="text-[12.5px]"><strong>Annual Target:</strong> <span className="font-mono font-bold">{inrShort(z.annual_target)}</span></div>
              <div className="flex flex-wrap gap-1 pt-1">
                {(z.states_covered ?? []).map((s: string) => (
                  <span key={s} className="px-2 py-0.5 text-[11px] rounded" style={{ background: 'var(--surface-2)' }}>{s}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* NEW ENQUIRY MODAL */}
      <Modal open={newEnqOpen} onClose={() => setNewEnqOpen(false)} title="Register Lead / Customer Enquiry">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block"><span className="text-[12px]">Enquiring Company *</span><input className="input mt-1" value={enqForm.enquiring_company_name} onChange={(e) => setEnqForm({ ...enqForm, enquiring_company_name: e.target.value })} /></label>
          <label className="block"><span className="text-[12px]">Intermediary Type</span><select className="input mt-1" value={enqForm.intermediary_type} onChange={(e) => setEnqForm({ ...enqForm, intermediary_type: e.target.value })}>{CUSTOMER_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
          <label className="block"><span className="text-[12px]">Contact Person *</span><input className="input mt-1" value={enqForm.contact_person} onChange={(e) => setEnqForm({ ...enqForm, contact_person: e.target.value })} /></label>
          <label className="block"><span className="text-[12px]">Lead Source</span><select className="input mt-1" value={enqForm.source} onChange={(e) => setEnqForm({ ...enqForm, source: e.target.value })}>{LEAD_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
          <label className="block"><span className="text-[12px]">End Customer Disclosure</span><select className="input mt-1" value={enqForm.disclosure_status} onChange={(e) => setEnqForm({ ...enqForm, disclosure_status: e.target.value })}>{DISCLOSURE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
          <label className="block"><span className="text-[12px]">Sales Zone</span><select className="input mt-1" value={enqForm.zone_id} onChange={(e) => setEnqForm({ ...enqForm, zone_id: e.target.value })}><option value="">Select Zone…</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
          <label className="block"><span className="text-[12px]">Product Category *</span><select className="input mt-1" value={enqForm.product_category} onChange={(e) => setEnqForm({ ...enqForm, product_category: e.target.value })}>{categories.map((c: string) => <option key={c} value={c}>{c}</option>)}</select></label>
          <label className="block"><span className="text-[12px]">Project Location</span><input className="input mt-1" value={enqForm.project_location} onChange={(e) => setEnqForm({ ...enqForm, project_location: e.target.value })} /></label>
          <label className="block sm:col-span-2"><span className="text-[12px]">Customer Requirement *</span><textarea className="input mt-1" rows={2} value={enqForm.requirement} onChange={(e) => setEnqForm({ ...enqForm, requirement: e.target.value })} /></label>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-secondary btn-sm" onClick={() => setNewEnqOpen(false)}>Cancel</button>
          <button className="btn btn-primary btn-sm" onClick={() => createEnqMut.mutate(enqForm)}>Save Enquiry</button>
        </div>
      </Modal>

      {/* NEW CUSTOMER MODAL */}
      <Modal open={newCustOpen} onClose={() => setNewCustOpen(false)} title="Add Customer or Intermediary">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block"><span className="text-[12px]">Company Name *</span><input className="input mt-1" value={custForm.company_name} onChange={(e) => setCustForm({ ...custForm, company_name: e.target.value })} /></label>
          <label className="block"><span className="text-[12px]">Category</span><select className="input mt-1" value={custForm.category} onChange={(e) => setCustForm({ ...custForm, category: e.target.value })}>{CUSTOMER_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
          <label className="block"><span className="text-[12px]">City</span><input className="input mt-1" value={custForm.city} onChange={(e) => setCustForm({ ...custForm, city: e.target.value })} /></label>
          <label className="block"><span className="text-[12px]">State</span><input className="input mt-1" value={custForm.state} onChange={(e) => setCustForm({ ...custForm, state: e.target.value })} /></label>
          <label className="block"><span className="text-[12px]">Contact Person</span><input className="input mt-1" value={custForm.contact_person} onChange={(e) => setCustForm({ ...custForm, contact_person: e.target.value })} /></label>
          <label className="block"><span className="text-[12px]">Mobile</span><input className="input mt-1" value={custForm.contact_mobile} onChange={(e) => setCustForm({ ...custForm, contact_mobile: e.target.value })} /></label>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-secondary btn-sm" onClick={() => setNewCustOpen(false)}>Cancel</button>
          <button className="btn btn-primary btn-sm" onClick={() => createCustMut.mutate(custForm)}>Save</button>
        </div>
      </Modal>

      {/* ALIAS / INTERMEDIARY MODAL */}
      <Modal open={Boolean(aliasModal)} onClose={() => setAliasModal(null)} title={aliasModal ? `Manage ${aliasModal.project_code}` : ''}>
        {aliasModal ? (
          <div className="space-y-4">
            <div className="flex gap-2">
              <input className="input flex-1" placeholder="Add alternative project name / alias…" value={aliasName} onChange={(e) => setAliasName(e.target.value)} />
              <button className="btn btn-primary btn-sm" onClick={() => addAliasMut.mutate({ id: aliasModal.id, alias_name: aliasName })} disabled={!aliasName.trim()}>Add Alias</button>
            </div>
            <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--line)' }}>
              <div className="text-[12px] font-semibold">Link Intermediary to Project</div>
              <div className="grid grid-cols-2 gap-2">
                <select className="input" value={intermCustId} onChange={(e) => setIntermCustId(e.target.value)}>
                  <option value="">Select partner…</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
                </select>
                <select className="input" value={intermRole} onChange={(e) => setIntermRole(e.target.value)}>
                  <option value="dealer">Dealer</option>
                  <option value="consultant">Consultant</option>
                  <option value="contractor">Contractor</option>
                  <option value="epc_company">EPC Company</option>
                  <option value="channel_partner">Channel Partner</option>
                </select>
              </div>
              <button className="btn btn-secondary btn-sm" disabled={!intermCustId} onClick={() => linkIntermMut.mutate({ id: aliasModal.id, customer_id: intermCustId, role: intermRole })}>
                Link Intermediary
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* OWNERSHIP REQUEST MODAL */}
      <Modal open={Boolean(ownerReqModal)} onClose={() => setOwnerReqModal(null)} title={ownerReqModal ? `Ownership Request · ${ownerReqModal.project_code}` : ''}>
        {ownerReqModal ? (
          <div className="space-y-3">
            <p className="text-[12.5px] muted">Current owner: <strong>{ownerReqModal.owner_name}</strong> ({ownerReqModal.zone_name}). Reassignment requires National Sales Head approval.</p>
            <textarea className="input w-full" rows={3} placeholder="Mandatory justification reason…" value={ownerReqReason} onChange={(e) => setOwnerReqReason(e.target.value)} />
            <div className="flex justify-end gap-2">
              <button className="btn btn-secondary btn-sm" onClick={() => setOwnerReqModal(null)}>Cancel</button>
              <button className="btn btn-primary btn-sm" disabled={!ownerReqReason.trim()} onClick={() => ownerReqMut.mutate({ id: ownerReqModal.id, reason: ownerReqReason })}>
                Submit Request
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
