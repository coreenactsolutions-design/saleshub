import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  GitBranch,
  KeyRound,
  Lock,
  Mail,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Unlock,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, apiBlob, qs } from '@/lib/api';
import { Avatar, Badge, EmptyState, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { UserFormModal } from '@/components/rbac/UserFormModal';
import { ReasonConfirmModal } from '@/components/rbac/ReasonConfirmModal';
import { fmtDateTime } from '@/lib/format';

export default function UserMasterPage() {
  const navigate = useNavigate();
  const toast = useToast();

  const [bootstrap, setBootstrap] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [roleId, setRoleId] = useState('all');
  const [department, setDepartment] = useState('all');
  const [branch, setBranch] = useState('all');
  const [territory, setTerritory] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);

  const [resetCreds, setResetCreds] = useState<any>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('first_name,last_name,official_email,mobile,department,designation,role\nAnanya,Sharma,ananya.sharma@company.com,9876543210,Sales,Executive,');
  const [bulkReason, setBulkReason] = useState('');
  const [bulkResult, setBulkResult] = useState<any[] | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [pendingAction, setPendingAction] = useState<{
    user: any;
    action: 'activate' | 'deactivate' | 'lock' | 'unlock' | 'suspend' | 'reset_password';
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await api<{ data: any }>('/rbac/bootstrap');
      setBootstrap(res.data);
    } catch {
      // handled gracefully
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ data: any }>(
        `/rbac/users${qs({ q, status, roleId, department, branch, territory, sortBy, sortDir, page, pageSize: 20 })}`,
      );
      setData(res.data);
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to load User Master', 'error');
    } finally {
      setLoading(false);
    }
  }, [q, status, roleId, department, branch, territory, sortBy, sortDir, page, toast]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    const t = setTimeout(() => void loadUsers(), 180);
    return () => clearTimeout(t);
  }, [loadUsers]);

  const mastersOf = (type: string) =>
    (bootstrap?.masters ?? []).filter((m: any) => m.master_type === type && !m.is_deleted && m.is_active);

  const toggleSort = (col: string) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const handleExport = async () => {
    try {
      const blob = await apiBlob('/rbac/users/export');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'user-master-export.csv';
      a.click();
      URL.revokeObjectURL(url);
      toast.push('Exported User Master CSV');
    } catch (err: any) {
      toast.push(err?.message ?? 'Export failed', 'error');
    }
  };

  const handleResendActivation = async (u: any) => {
    try {
      const res = await api<{ data: any }>(`/rbac/users/${u.user_id}/resend-activation`, { method: 'POST' });
      setResetCreds({
        full_name: res.data.full_name,
        email: res.data.email,
        activation_token: res.data.token,
        mode: 'activation',
      });
      toast.push('Fresh one-time activation link generated');
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to generate activation link', 'error');
    }
  };

  const confirmAccountAction = async (reason: string) => {
    if (!pendingAction) return;
    setActionBusy(true);
    try {
      if (pendingAction.action === 'reset_password') {
        const res = await api<{ data: any }>(`/rbac/users/${pendingAction.user.user_id}/reset-password`, {
          method: 'POST',
          body: { reason },
        });
        setResetCreds({ ...res.data, mode: 'reset' });
        toast.push('Temporary password generated');
      } else {
        await api(`/rbac/users/${pendingAction.user.user_id}/account-action`, {
          method: 'POST',
          body: { action: pendingAction.action, reason },
        });
        toast.push(`Account ${pendingAction.action} completed`);
      }
      setPendingAction(null);
      void loadUsers();
    } catch (err: any) {
      toast.push(err?.message ?? 'Action failed', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const runBulkImport = async () => {
    if (bulkReason.trim().length < 3) {
      toast.push('Enter a mandatory reason for bulk import', 'error');
      return;
    }
    const lines = bulkText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      toast.push('Provide a header row and at least one user row', 'error');
      return;
    }
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const rows = lines.slice(1).map((line) => {
      const vals = line.split(',').map((v) => v.trim());
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => { obj[h] = vals[idx] ?? ''; });
      return obj;
    });
    setBulkBusy(true);
    try {
      const res = await api<{ data: { results: any[] } }>('/rbac/users/bulk-import', {
        method: 'POST',
        body: { rows, reason: bulkReason },
      });
      setBulkResult(res.data.results);
      toast.push(`Processed ${rows.length} rows`);
      void loadUsers();
    } catch (err: any) {
      toast.push(err?.message ?? 'Bulk import failed', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const copyText = (k: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => undefined);
    setCopiedKey(k);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const openEdit = async (u: any) => {
    try {
      const res = await api<{ data: any }>(`/rbac/users/${u.user_id}`);
      setEditingUser(res.data);
      setFormOpen(true);
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to open user editor', 'error');
    }
  };

  const kpis = data?.kpis ?? { total: 0, active: 0, pending: 0, locked: 0, inactive: 0, must_change: 0 };
  const items: any[] = data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.pageSize ?? 20)));

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Users size={22} color="var(--brand)" /> User Master & Access Control
          </h1>
          <p className="text-[13px] muted mt-0.5">
            Centralized directory, automatic credential generation, multi-role assignments, and account lifecycle controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/admin/hierarchy" className="btn btn-secondary btn-sm">
            <GitBranch size={14} /> Org Hierarchy
          </Link>
          <Link to="/admin/roles" className="btn btn-secondary btn-sm">
            <ShieldCheck size={14} /> Authorization Matrix
          </Link>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setBulkResult(null); setBulkReason(''); setBulkOpen(true); }}>
            <Upload size={14} /> Bulk Import
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExport}>
            <Download size={14} /> Export CSV
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setEditingUser(null);
              setFormOpen(true);
            }}
          >
            <Plus size={14} /> Add User
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 alt-kpi">
        {[
          { label: 'Total Users', value: kpis.total, sub: 'In workspace' },
          { label: 'Active', value: kpis.active, sub: 'Enabled accounts' },
          { label: 'Pending Activation', value: kpis.pending, sub: 'Awaiting first login' },
          { label: 'Password Reset Req.', value: kpis.must_change, sub: 'Forced on sign-in' },
          { label: 'Locked', value: kpis.locked, sub: 'Failed logins / admin' },
          { label: 'Inactive / Suspended', value: kpis.inactive, sub: 'Disabled access' },
        ].map((k) => (
          <div key={k.label} className="card p-3.5">
            <div className="text-[11px] uppercase tracking-wider muted">{k.label}</div>
            <div className="text-[22px] font-bold tabular-nums mt-1">{k.value}</div>
            <div className="text-[11.5px] muted mt-0.5 truncate">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="card p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
          <input
            className="input pl-8"
            placeholder="Search name, email, EMP code, user ID, designation…"
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
          />
        </div>
        <select className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="pending_activation">Pending Activation</option>
          <option value="locked">Locked</option>
          <option value="suspended">Suspended</option>
          <option value="inactive">Inactive</option>
        </select>
        <select className="input w-auto" value={roleId} onChange={(e) => { setRoleId(e.target.value); setPage(1); }}>
          <option value="all">All Roles</option>
          {(bootstrap?.roles ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <select className="input w-auto" value={department} onChange={(e) => { setDepartment(e.target.value); setPage(1); }}>
          <option value="all">All Departments</option>
          {mastersOf('department').map((m: any) => <option key={m.id} value={m.name}>{m.name}</option>)}
        </select>
        <select className="input w-auto" value={branch} onChange={(e) => { setBranch(e.target.value); setPage(1); }}>
          <option value="all">All Branches</option>
          {mastersOf('branch').map((m: any) => <option key={m.id} value={m.name}>{m.name}</option>)}
        </select>
        <select className="input w-auto" value={territory} onChange={(e) => { setTerritory(e.target.value); setPage(1); }}>
          <option value="all">All Territories</option>
          {(bootstrap?.territories ?? []).map((t: any) => <option key={t.code} value={t.code}>{t.name}</option>)}
        </select>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        {loading && !data ? (
          <Spinner label="Loading User Master…" />
        ) : items.length === 0 ? (
          <EmptyState
            title="No users match your filters"
            body="Try clearing the search query or create a new user with auto-generated credentials."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={() => { setEditingUser(null); setFormOpen(true); }}>
                <UserPlus size={14} /> Add User
              </button>
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th className="cursor-pointer" onClick={() => toggleSort('name')}>User</th>
                    <th className="cursor-pointer" onClick={() => toggleSort('emp_code')}>IDs</th>
                    <th className="cursor-pointer" onClick={() => toggleSort('department')}>Org & Branch</th>
                    <th>Reporting Manager</th>
                    <th>Assigned Roles</th>
                    <th className="cursor-pointer" onClick={() => toggleSort('status')}>Status</th>
                    <th className="cursor-pointer" onClick={() => toggleSort('last_login')}>Last Login</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((u) => (
                    <tr key={u.user_id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <Avatar name={u.full_name} src={u.avatar_url} size={34} />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => navigate(`/admin/users/${u.user_id}`)}
                              className="font-semibold text-[13.5px] hover:underline text-left block truncate"
                              style={{ color: 'var(--ink)' }}
                            >
                              {u.full_name}
                            </button>
                            <div className="text-[11.5px] muted truncate">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="font-mono text-[12px] whitespace-nowrap">
                        <div className="font-semibold">{u.employee_code || '—'}</div>
                        <div className="text-[11px] muted">{u.user_code || '—'}</div>
                      </td>
                      <td className="text-[12.5px]">
                        <div className="font-medium">{u.designation || '—'}</div>
                        <div className="text-[11.5px] muted">
                          {[u.department, u.branch_location].filter(Boolean).join(' · ') || u.company_name}
                        </div>
                      </td>
                      <td>
                        {u.reporting_manager_name ? (
                          <div className="flex items-center gap-2 text-[12.5px]">
                            <Avatar name={u.reporting_manager_name} src={u.reporting_manager_avatar} size={24} />
                            <span className="truncate">{u.reporting_manager_name}</span>
                          </div>
                        ) : (
                          <span className="text-[12px] muted">Top level</span>
                        )}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1 max-w-[200px]">
                          {(u.roles ?? []).map((r: any) => (
                            <Badge key={r.role_id} value={r.is_primary ? 'active' : 'info'} label={r.role_name} />
                          ))}
                          {u.override_count > 0 && (
                            <Badge value="warning" label={`+${u.override_count} override`} />
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <Badge value={u.account_status} />
                        {u.must_change_password && (
                          <div className="text-[10.5px] mt-0.5 font-medium" style={{ color: 'var(--warning)' }}>
                            Pwd change due
                          </div>
                        )}
                      </td>
                      <td className="text-[12px] muted whitespace-nowrap tabular-nums">
                        {u.last_login_at ? fmtDateTime(u.last_login_at) : 'Never'}
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" className="btn btn-ghost btn-icon btn-sm" title="View 7-Section Profile" onClick={() => navigate(`/admin/users/${u.user_id}`)}>
                            <Eye size={14} />
                          </button>
                          <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Edit User Master" onClick={() => openEdit(u)}>
                            <Edit3 size={14} />
                          </button>
                          <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Manage Roles & Overrides" onClick={() => navigate(`/admin/users/${u.user_id}?tab=roles`)}>
                            <Shield size={14} />
                          </button>
                          <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Reset Password" onClick={() => setPendingAction({ user: u, action: 'reset_password' })}>
                            <KeyRound size={14} />
                          </button>
                          <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Generate Activation Link" onClick={() => handleResendActivation(u)}>
                            <Mail size={14} />
                          </button>
                          {u.account_status === 'locked' ? (
                            <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Unlock Account" onClick={() => setPendingAction({ user: u, action: 'unlock' })}>
                              <Unlock size={14} color="var(--success)" />
                            </button>
                          ) : u.account_status === 'active' ? (
                            <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Deactivate Account" onClick={() => setPendingAction({ user: u, action: 'deactivate' })}>
                              <UserMinus size={14} color="var(--danger)" />
                            </button>
                          ) : (
                            <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Activate Account" onClick={() => setPendingAction({ user: u, action: 'activate' })}>
                              <UserCheck size={14} color="var(--success)" />
                            </button>
                          )}
                          {u.account_status === 'active' && (
                            <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Lock Account" onClick={() => setPendingAction({ user: u, action: 'lock' })}>
                              <Lock size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[12.5px] muted" style={{ borderTop: '1px solid var(--line)' }}>
              <span>Showing {items.length} of {data?.total ?? 0} users</span>
              <div className="flex items-center gap-2">
                <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </button>
                <span className="tabular-nums">Page {page} / {totalPages}</span>
                <button type="button" className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Create / Edit Modal */}
      <UserFormModal
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditingUser(null); }}
        onSaved={() => { void loadUsers(); void loadBootstrap(); }}
        bootstrap={bootstrap}
        editingUser={editingUser}
      />

      {/* Reset / Activation Credentials Modal */}
      <Modal
        open={Boolean(resetCreds)}
        title={resetCreds?.mode === 'activation' ? 'One-Time Activation Link' : 'Password Reset Credentials'}
        onClose={() => setResetCreds(null)}
        width={520}
        footer={<button type="button" className="btn btn-primary btn-sm" onClick={() => setResetCreds(null)}>Done</button>}
      >
        {resetCreds && (
          <div className="space-y-3">
            <div className="text-[13px] muted">
              Generated securely for <strong>{resetCreds.full_name}</strong> ({resetCreds.email}). Share via a secure channel — secrets are not stored in plain text.
            </div>
            {resetCreds.temporary_password && (
              <div className="card p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] uppercase muted">New Temporary Password</div>
                  <div className="font-mono font-semibold text-[14px]">{resetCreds.temporary_password}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyText('rpwd', resetCreds.temporary_password)}>
                  {copiedKey === 'rpwd' ? <Check size={13} /> : <Copy size={13} />} Copy
                </button>
              </div>
            )}
            {(resetCreds.reset_token || resetCreds.activation_token) && (
              <div className="card p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] uppercase muted">One-Time Link</div>
                  <div className="font-mono text-[12px] truncate">
                    {`${window.location.origin}/login?activate=${resetCreds.reset_token || resetCreds.activation_token}`}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm shrink-0"
                  onClick={() => copyText('rlink', `${window.location.origin}/login?activate=${resetCreds.reset_token || resetCreds.activation_token}`)}
                >
                  {copiedKey === 'rlink' ? <Check size={13} /> : <Copy size={13} />} Copy
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={bulkOpen}
        title="Bulk User Import (CSV)"
        onClose={() => setBulkOpen(false)}
        width={680}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBulkOpen(false)}>Close</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={bulkBusy} onClick={runBulkImport}>
              {bulkBusy ? 'Importing…' : 'Run Import'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="text-[12.5px] muted">
            Paste CSV rows with columns: <code className="font-mono">first_name,last_name,official_email,mobile,department,designation,role</code>. Each created user gets an auto-generated User ID, Employee Code, and temporary password.
          </div>
          <textarea
            className="input font-mono text-[12px]"
            rows={7}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
          />
          <div>
            <label className="field-label">Mandatory Reason for Bulk Import *</label>
            <input className="input" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} placeholder="e.g., Q1 sales team onboarding batch" />
          </div>
          {bulkResult && (
            <div className="table-wrap max-h-[220px] overflow-auto">
              <table className="data text-[12px]">
                <thead>
                  <tr><th>Row</th><th>Email</th><th>Status</th><th>IDs / Password</th><th>Note</th></tr>
                </thead>
                <tbody>
                  {bulkResult.map((r) => (
                    <tr key={r.row}>
                      <td>{r.row}</td>
                      <td>{r.email}</td>
                      <td><Badge value={r.status === 'created' ? 'active' : r.status === 'error' ? 'danger' : 'warning'} label={r.status} /></td>
                      <td className="font-mono text-[11px]">
                        {r.user_code ? `${r.user_code} / ${r.employee_code}` : '—'}
                        {r.temporary_password && <div className="font-semibold">{r.temporary_password}</div>}
                      </td>
                      <td>{r.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      {/* Mandatory Reason Confirm Modal */}
      <ReasonConfirmModal
        open={Boolean(pendingAction)}
        masterLabel="User Master"
        actionLabel={pendingAction?.action ?? ''}
        diffs={
          pendingAction
            ? [
                {
                  field: 'User',
                  previous: pendingAction.user.full_name,
                  updated: pendingAction.action === 'reset_password'
                    ? 'Temporary password + force change on login'
                    : pendingAction.action,
                },
              ]
            : []
        }
        confirmTone={pendingAction && ['deactivate', 'lock', 'suspend'].includes(pendingAction.action) ? 'danger' : 'primary'}
        loading={actionBusy}
        onClose={() => setPendingAction(null)}
        onConfirm={confirmAccountAction}
      />
    </div>
  );
}
