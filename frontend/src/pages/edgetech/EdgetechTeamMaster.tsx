import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, ShieldAlert, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';

const ZONES = ['ALL', 'NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT'];
const CATEGORIES = [
  { key: 'ALL', label: 'All Profiles' },
  { key: 'sales_leadership', label: 'Sales Leadership' },
  { key: 'sales_engineer', label: 'Sales Engineers' },
  { key: 'sales_support', label: 'Sales Support' },
  { key: 'pending_profile', label: 'Pending Validation' },
  { key: 'functional_demo', label: 'Functional Demo Roles' },
];

export default function EdgetechTeamMaster() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [category, setCategory] = useState('ALL');
  const [zone, setZone] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [nextStatus, setNextStatus] = useState('approved');
  const [statusNote, setStatusNote] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState({
    full_name: '',
    designation: '',
    department: 'Sales',
    email: '',
    office_location: 'Delhi',
    sales_region: 'NORTH',
    zone_code: 'NORTH',
    territory: '',
    bc_salesperson_code: '',
    reporting_manager_name: 'Praveen Bhardwaj',
    profile_category: 'sales_engineer',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['edgetech-team', category, zone, search],
    queryFn: () =>
      api<{ data: { profiles: any[]; summary: any[] } }>(
        `/edgetech/team?category=${encodeURIComponent(category)}&zone=${encodeURIComponent(zone)}&search=${encodeURIComponent(search)}`,
      ),
  });

  const statusMut = useMutation({
    mutationFn: () =>
      api(`/edgetech/team/${selected.id}/status`, {
        method: 'PATCH',
        body: { lifecycle_status: nextStatus, validation_note: statusNote },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-team'] });
      push('Profile lifecycle status updated and access synced.');
      setSelected(null);
      setStatusNote('');
    },
    onError: (e: any) => push(e.message ?? 'Status update failed', 'error'),
  });

  const createMut = useMutation({
    mutationFn: () => api('/edgetech/team', { method: 'POST', body: draft }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-team'] });
      push('Profile created in pending_validation state.');
      setCreateOpen(false);
    },
    onError: (e: any) => push(e.message ?? 'Failed to add profile', 'error'),
  });

  if (isLoading) {
    return (
      <div className="p-10 flex items-center justify-center">
        <Spinner label="Loading Edgetech Team Master…" />
      </div>
    );
  }

  const profiles = data?.data?.profiles ?? [];
  const totalCount = profiles.length;
  const activeCount = profiles.filter((p) => p.lifecycle_status === 'active').length;
  const pendingCount = profiles.filter((p) => p.lifecycle_status === 'pending_validation').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">Edgetech Team &amp; Organization Master</h1>
          <p className="text-[13px] muted">
            Research-based Edgetech sales profiles (provisional demo data pending validation) plus departmental functional roles. Office location and sales region are stored separately.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
          <UserPlus size={14} /> Add Profile (Pending Validation)
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4">
          <div className="text-[11px] uppercase tracking-wider muted font-semibold">Profiles Shown</div>
          <div className="text-[24px] font-bold mt-1">{totalCount}</div>
        </div>
        <div className="card p-4">
          <div className="text-[11px] uppercase tracking-wider muted font-semibold">Active Operational</div>
          <div className="text-[24px] font-bold mt-1" style={{ color: 'var(--success)' }}>{activeCount}</div>
        </div>
        <div className="card p-4">
          <div className="text-[11px] uppercase tracking-wider muted font-semibold">Pending Validation (No Access)</div>
          <div className="text-[24px] font-bold mt-1" style={{ color: 'var(--warning)' }}>{pendingCount}</div>
        </div>
        <div className="card p-4">
          <div className="text-[11px] uppercase tracking-wider muted font-semibold">Regions Covered</div>
          <div className="text-[24px] font-bold mt-1">6</div>
          <div className="text-[11px] muted">NORTH · WEST · SOUTH · EAST · CENTRAL · EXPORT</div>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4 flex flex-wrap items-center gap-3">
        <input
          className="input max-w-xs"
          placeholder="Search name, designation, office, region…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="input w-auto" value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>{c.label}</option>
          ))}
        </select>
        <select className="input w-auto" value={zone} onChange={(e) => setZone(e.target.value)}>
          {ZONES.map((z) => (
            <option key={z} value={z}>{z === 'ALL' ? 'All Regions' : z}</option>
          ))}
        </select>
      </div>

      {/* Directory Table */}
      <div className="card overflow-x-auto">
        <table className="table w-full text-[13px]">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Designation / Dept</th>
              <th>Office Location</th>
              <th>Sales Region</th>
              <th>BC Code</th>
              <th>Reporting Manager</th>
              <th>Linked Records</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((p) => {
              const isPending = p.lifecycle_status === 'pending_validation';
              const isActive = p.lifecycle_status === 'active';
              return (
                <tr key={p.id}>
                  <td>
                    <div className="font-semibold flex items-center gap-1.5">
                      <Users size={13} className="muted" />
                      {p.full_name}
                    </div>
                    <div className="text-[11px] muted">{p.employee_code} · {p.email}</div>
                  </td>
                  <td>
                    <div>{p.designation}</div>
                    <div className="text-[11px] muted">{p.department}</div>
                  </td>
                  <td>
                    <span className="inline-flex items-center gap-1 text-[12px]">
                      <MapPin size={12} className="muted" /> {p.office_location}
                    </span>
                  </td>
                  <td>
                    <span className="badge">{p.sales_region}</span>
                  </td>
                  <td className="font-mono text-[12px]">{p.bc_salesperson_code || '—'}</td>
                  <td className="text-[12px]">{p.reporting_manager_name || '—'}</td>
                  <td className="text-[12px]">
                    {p.stats ? `${p.stats.projects} prj · ${p.stats.leads} ld · ${p.stats.quotations} qt` : '—'}
                  </td>
                  <td>
                    <span
                      className="badge"
                      style={{
                        background: isActive ? 'var(--success-soft)' : isPending ? 'var(--warning-soft)' : 'var(--danger-soft)',
                        color: isActive ? 'var(--success)' : isPending ? 'var(--warning)' : 'var(--danger)',
                      }}
                    >
                      {isActive ? <ShieldCheck size={11} /> : <ShieldAlert size={11} />}
                      {p.lifecycle_status.replace(/_/g, ' ')}
                    </span>
                    {p.is_demo_placeholder && (
                      <div className="text-[10px] muted mt-0.5">Provisional / Demo</div>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setSelected(p);
                        setNextStatus(p.lifecycle_status === 'pending_validation' ? 'approved' : p.lifecycle_status);
                        setStatusNote(p.validation_note || '');
                      }}
                    >
                      Manage
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Status Management Modal */}
      <Modal
        open={Boolean(selected)}
        title={`Manage Profile: ${selected?.full_name ?? ''}`}
        onClose={() => setSelected(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setSelected(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={statusNote.trim().length < 3 || statusMut.isPending}
              onClick={() => statusMut.mutate()}
            >
              Update Lifecycle Status
            </button>
          </>
        }
      >
        {selected && (
          <div className="space-y-3 text-[13px]">
            <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
              <div><strong>Office:</strong> {selected.office_location} · <strong>Sales Region:</strong> {selected.sales_region}</div>
              <div><strong>Authorities:</strong> {(selected.approval_authority ?? []).join(', ') || 'None (restricted)'}</div>
              <div className="muted text-[12px] mt-1">{selected.validation_note}</div>
            </div>
            <div>
              <label className="label">Lifecycle Status</label>
              <select className="input" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                <option value="pending_validation">Pending Validation (No Access)</option>
                <option value="approved">Approved (Pre-Activation)</option>
                <option value="active">Active (Operational Login Enabled)</option>
                <option value="inactive">Inactive</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            <div>
              <label className="label">Mandatory Validation / Audit Note</label>
              <textarea
                className="input min-h-[80px]"
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
                placeholder="Record Edgetech HR confirmation or reason for status change…"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Add Profile Modal */}
      <Modal
        open={createOpen}
        title="Register New Edgetech Profile (Pending Validation)"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!draft.full_name || !draft.email || createMut.isPending}
              onClick={() => createMut.mutate()}
            >
              Create Profile
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-[13px]">
          <div><label className="label">Full Name</label><input className="input" value={draft.full_name} onChange={(e) => setDraft({ ...draft, full_name: e.target.value })} /></div>
          <div><label className="label">Designation</label><input className="input" value={draft.designation} onChange={(e) => setDraft({ ...draft, designation: e.target.value })} /></div>
          <div><label className="label">Placeholder Email</label><input className="input" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></div>
          <div><label className="label">Office Location</label><input className="input" value={draft.office_location} onChange={(e) => setDraft({ ...draft, office_location: e.target.value })} /></div>
          <div>
            <label className="label">Assigned Sales Region</label>
            <select className="input" value={draft.sales_region} onChange={(e) => setDraft({ ...draft, sales_region: e.target.value, zone_code: e.target.value })}>
              {ZONES.filter((z) => z !== 'ALL').map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </div>
          <div><label className="label">BC Salesperson Code</label><input className="input" value={draft.bc_salesperson_code} onChange={(e) => setDraft({ ...draft, bc_salesperson_code: e.target.value })} /></div>
          <div>
            <label className="label">Category</label>
            <select className="input" value={draft.profile_category} onChange={(e) => setDraft({ ...draft, profile_category: e.target.value })}>
              {CATEGORIES.filter((c) => c.key !== 'ALL').map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
          <div><label className="label">Reporting Manager</label><input className="input" value={draft.reporting_manager_name} onChange={(e) => setDraft({ ...draft, reporting_manager_name: e.target.value })} /></div>
        </div>
      </Modal>
    </div>
  );
}
