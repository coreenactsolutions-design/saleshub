import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownUp,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { api } from '@/lib/api';
import { num, statusColor, statusLabel } from '@/lib/format';
import { Avatar, Modal, Spinner, useToast } from '@/components/ui/Primitives';

const ZONES = ['ALL', 'NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL', 'EXPORT'];
const CATEGORIES = [
  { key: 'ALL', label: 'All Profiles' },
  { key: 'sales_leadership', label: 'Sales Leadership' },
  { key: 'sales_engineer', label: 'Sales Engineers' },
  { key: 'sales_support', label: 'Sales Support' },
  { key: 'pending_profile', label: 'Pending Validation' },
  { key: 'functional_demo', label: 'Functional Demo Roles' },
];

type SortKey = 'full_name' | 'office_location' | 'sales_region' | 'lifecycle_status';

export default function EdgetechTeamMaster() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [category, setCategory] = useState('ALL');
  const [zone, setZone] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'pending_validation'>('ALL');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('full_name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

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
      push('Profile created in pending validation state.');
      setCreateOpen(false);
    },
    onError: (e: any) => push(e.message ?? 'Failed to add profile', 'error'),
  });

  const profiles = useMemo(() => data?.data?.profiles ?? [], [data?.data?.profiles]);
  const totalCount = profiles.length;
  const activeCount = profiles.filter((p) => p.lifecycle_status === 'active').length;
  const pendingCount = profiles.filter((p) => p.lifecycle_status === 'pending_validation').length;

  const displayedProfiles = useMemo(() => {
    const filtered = statusFilter === 'ALL'
      ? profiles
      : profiles.filter((p) => p.lifecycle_status === statusFilter);
    return [...filtered].sort((a, b) => {
      const av = String(a[sortKey] ?? '');
      const bv = String(b[sortKey] ?? '');
      const cmp = av.localeCompare(bv);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [profiles, statusFilter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const hasFilters = category !== 'ALL' || zone !== 'ALL' || statusFilter !== 'ALL' || Boolean(search.trim());
  const clearFilters = () => {
    setCategory('ALL');
    setZone('ALL');
    setStatusFilter('ALL');
    setSearch('');
  };

  const SortTh = ({ field, label }: { field: SortKey; label: string }) => (
    <th className="sortable" onClick={() => toggleSort(field)}>
      <span className="inline-flex items-center gap-1.5">
        {label}
        <ArrowDownUp
          size={12}
          style={{
            color: sortKey === field ? 'var(--brand)' : 'var(--ink-muted)',
            opacity: sortKey === field ? 1 : 0.6,
          }}
        />
      </span>
    </th>
  );

  if (isLoading) {
    return (
      <div className="p-10 flex items-center justify-center">
        <Spinner label="Loading Edgetech Team Master…" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">Team &amp; Organization Master</h1>
          <p className="text-[13px] muted">
            Edgetech sales profiles and departmental functional roles. Office location and assigned sales region are stored independently.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm whitespace-nowrap shrink-0" onClick={() => setCreateOpen(true)}>
          <UserPlus size={14} /> Add Profile
        </button>
      </div>

      {/* Clickable KPI Filter Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 alt-kpi">
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className="card card-hover p-4 text-left"
          style={{ borderColor: statusFilter === 'ALL' ? 'var(--brand)' : 'var(--line)' }}
        >
          <div className="text-[11.5px] font-medium muted">Profiles Shown</div>
          <div className="text-[26px] font-bold tracking-tight mono mt-1">{num(totalCount)}</div>
          <div className="text-[11px] muted mt-1">Click to view all</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter((s) => (s === 'active' ? 'ALL' : 'active'))}
          className="card card-hover p-4 text-left"
          style={{ borderColor: statusFilter === 'active' ? 'var(--success)' : 'var(--line)' }}
        >
          <div className="text-[11.5px] font-medium muted">Active Operational</div>
          <div className="text-[26px] font-bold tracking-tight mono mt-1" style={{ color: 'var(--success)' }}>
            {num(activeCount)}
          </div>
          <div className="text-[11px] muted mt-1">Login enabled</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter((s) => (s === 'pending_validation' ? 'ALL' : 'pending_validation'))}
          className="card card-hover p-4 text-left"
          style={{ borderColor: statusFilter === 'pending_validation' ? 'var(--warning)' : 'var(--line)' }}
        >
          <div className="text-[11.5px] font-medium muted">Pending Validation</div>
          <div className="text-[26px] font-bold tracking-tight mono mt-1" style={{ color: 'var(--warning)' }}>
            {num(pendingCount)}
          </div>
          <div className="text-[11px] muted mt-1">Access held until approved</div>
        </button>
        <div className="card p-4">
          <div className="text-[11.5px] font-medium muted">Regions Covered</div>
          <div className="text-[26px] font-bold tracking-tight mono mt-1">6</div>
          <div className="text-[11px] muted mt-1">North · West · South · East · Central · Export</div>
        </div>
      </div>

      {/* Directory Card with Integrated Toolbar */}
      <div className="card overflow-hidden">
        <div
          className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
              <input
                className="input h-9 pl-9 pr-3 text-[13px] w-[240px]"
                placeholder="Search name, designation, office…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search team profiles"
              />
            </div>
            <select className="select h-9 w-auto text-[12.5px] font-medium" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category">
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
            <select className="select h-9 w-auto text-[12.5px] font-medium" value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Filter by region">
              {ZONES.map((z) => (
                <option key={z} value={z}>{z === 'ALL' ? 'All Regions' : z}</option>
              ))}
            </select>
            {hasFilters ? (
              <button type="button" className="btn btn-ghost btn-sm whitespace-nowrap shrink-0" onClick={clearFilters}>
                <RotateCcw size={12.5} /> Clear
              </button>
            ) : null}
          </div>
          <span className="text-[12px] muted mono whitespace-nowrap">
            {num(displayedProfiles.length)} of {num(totalCount)}
          </span>
        </div>

        {displayedProfiles.length === 0 ? (
          <div className="empty">
            <div className="font-semibold text-[15px]" style={{ color: 'var(--ink)' }}>No matching profiles</div>
            <p className="text-[12.5px] muted mt-1">Adjust your search, category, region, or status filter.</p>
            {hasFilters ? (
              <button type="button" className="btn btn-sm mt-3" onClick={clearFilters}>Clear filters</button>
            ) : null}
          </div>
        ) : (
          <div className="table-wrap" style={{ borderRadius: 0 }}>
            <table className="data">
              <thead>
                <tr>
                  <SortTh field="full_name" label="Employee" />
                  <th>Designation / Dept</th>
                  <SortTh field="office_location" label="Office Location" />
                  <SortTh field="sales_region" label="Sales Region" />
                  <th>BC Code</th>
                  <th>Reporting Manager</th>
                  <th className="num">Projects</th>
                  <th className="num">Leads</th>
                  <th className="num">Quotes</th>
                  <SortTh field="lifecycle_status" label="Status" />
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {displayedProfiles.map((p) => {
                  const isActive = p.lifecycle_status === 'active';
                  const stColor = statusColor(p.lifecycle_status);
                  return (
                    <tr
                      key={p.id}
                      onClick={() => {
                        setSelected(p);
                        setNextStatus(p.lifecycle_status === 'pending_validation' ? 'approved' : p.lifecycle_status);
                        setStatusNote(p.validation_note || '');
                      }}
                    >
                      <td>
                        <div className="flex items-center gap-2.5 min-w-[190px]">
                          <Avatar name={p.full_name} size={30} />
                          <div className="min-w-0">
                            <div className="cell-strong truncate max-w-[180px]">{p.full_name}</div>
                            <div className="cell-sub mono truncate max-w-[200px]">
                              {p.employee_code} · {p.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="font-medium text-[13px]">{p.designation}</div>
                        <div className="cell-sub">{p.department}</div>
                      </td>
                      <td className="whitespace-nowrap text-[13px]">{p.office_location}</td>
                      <td className="whitespace-nowrap mono font-semibold text-[12px]" style={{ color: 'var(--ink-soft)' }}>
                        {p.sales_region}
                      </td>
                      <td className="mono text-[12px] muted whitespace-nowrap">{p.bc_salesperson_code || '—'}</td>
                      <td className="text-[12.5px] whitespace-nowrap">{p.reporting_manager_name || '—'}</td>
                      <td className="num mono font-medium">{num(p.stats?.projects ?? 0)}</td>
                      <td className="num mono muted">{num(p.stats?.leads ?? 0)}</td>
                      <td className="num mono muted">{num(p.stats?.quotations ?? 0)}</td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: stColor }}>
                          {isActive ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                          {statusLabel(p.lifecycle_status)}
                        </span>
                        {p.is_demo_placeholder ? (
                          <div className="cell-sub">Provisional / Demo</div>
                        ) : null}
                      </td>
                      <td className="num whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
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
        )}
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
            <div className="p-3.5 rounded-xl space-y-1" style={{ background: 'var(--surface-2)' }}>
              <div><strong>Office:</strong> {selected.office_location} · <strong>Sales Region:</strong> <span className="mono">{selected.sales_region}</span></div>
              <div><strong>Authorities:</strong> {(selected.approval_authority ?? []).map((a: string) => statusLabel(a)).join(', ') || 'None (restricted)'}</div>
              {selected.validation_note ? <div className="muted text-[12px] pt-1">{selected.validation_note}</div> : null}
            </div>
            <div>
              <label className="label">Lifecycle Status</label>
              <select className="select" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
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
          <div><label className="label">Email</label><input className="input" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></div>
          <div><label className="label">Office Location</label><input className="input" value={draft.office_location} onChange={(e) => setDraft({ ...draft, office_location: e.target.value })} /></div>
          <div>
            <label className="label">Assigned Sales Region</label>
            <select className="select" value={draft.sales_region} onChange={(e) => setDraft({ ...draft, sales_region: e.target.value, zone_code: e.target.value })}>
              {ZONES.filter((z) => z !== 'ALL').map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </div>
          <div><label className="label">BC Salesperson Code</label><input className="input" value={draft.bc_salesperson_code} onChange={(e) => setDraft({ ...draft, bc_salesperson_code: e.target.value })} /></div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={draft.profile_category} onChange={(e) => setDraft({ ...draft, profile_category: e.target.value })}>
              {CATEGORIES.filter((c) => c.key !== 'ALL').map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
          <div><label className="label">Reporting Manager</label><input className="input" value={draft.reporting_manager_name} onChange={(e) => setDraft({ ...draft, reporting_manager_name: e.target.value })} /></div>
        </div>
      </Modal>
    </div>
  );
}
