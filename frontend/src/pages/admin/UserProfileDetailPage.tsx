import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  Check,
  Copy,
  Edit3,
  Globe,
  History,
  KeyRound,
  Lock,
  MapPin,
  Plus,
  Shield,
  ShieldBan,
  ShieldCheck,
  Trash2,
  Unlock,
  User,
  Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar, Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { AvatarUploader } from '@/components/rbac/AvatarUploader';
import { UserFormModal } from '@/components/rbac/UserFormModal';
import { fmtDate, fmtDateTime } from '@/lib/format';

type ProfileTab = 'personal' | 'org' | 'roles' | 'territory' | 'hierarchy' | 'activity' | 'settings';

export default function UserProfileDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const [tab, setTab] = useState<ProfileTab>((searchParams.get('tab') as ProfileTab) || 'personal');
  const [detail, setDetail] = useState<any>(null);
  const [bootstrap, setBootstrap] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);

  // User-specific master override form
  const [ovMaster, setOvMaster] = useState('customer_master');
  const [ovAction, setOvAction] = useState('view');
  const [ovEffect, setOvEffect] = useState<'grant' | 'deny'>('deny');
  const [ovReason, setOvReason] = useState('');
  const [ovBusy, setOvBusy] = useState(false);

  // Clone permissions state
  const [cloneSourceId, setCloneSourceId] = useState('');
  const [cloneReason, setCloneReason] = useState('');
  const [cloneOpen, setCloneOpen] = useState(false);

  // Reset creds display
  const [resetResult, setResetResult] = useState<any>(null);
  const [copied, setCopied] = useState(false);

  const loadAll = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const [dRes, bRes] = await Promise.all([
        api<{ data: any }>(`/rbac/users/${userId}`),
        api<{ data: any }>('/rbac/bootstrap'),
      ]);
      setDetail(dRes.data);
      setBootstrap(bRes.data);
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to load user profile', 'error');
    } finally {
      setLoading(false);
    }
  }, [userId, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const switchTab = (next: ProfileTab) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  const handleAvatarChange = async (dataUrl: string | null) => {
    if (!userId) return;
    try {
      if (dataUrl) {
        await api(`/rbac/users/${userId}/avatar`, { method: 'POST', body: { avatar_url: dataUrl } });
        toast.push('Profile image updated');
      } else {
        await api(`/rbac/users/${userId}/avatar`, { method: 'DELETE' });
        toast.push('Profile image removed');
      }
      void loadAll();
    } catch (err: any) {
      toast.push(err?.message ?? 'Avatar update failed', 'error');
    }
  };

  const addMasterOverride = async () => {
    if (!userId) return;
    if (ovReason.trim().length < 3) {
      toast.push('Enter a mandatory reason for this permission override', 'error');
      return;
    }
    setOvBusy(true);
    try {
      await api(`/rbac/users/${userId}/master-overrides`, {
        method: 'POST',
        body: { master_key: ovMaster, action_key: ovAction, effect: ovEffect, reason: ovReason },
      });
      toast.push(`Added ${ovEffect.toUpperCase()} override`);
      setOvReason('');
      void loadAll();
    } catch (err: any) {
      toast.push(err?.message ?? 'Override failed', 'error');
    } finally {
      setOvBusy(false);
    }
  };

  const removeMasterOverride = async (id: string) => {
    if (!userId) return;
    try {
      await api(`/rbac/users/${userId}/master-overrides/${id}`, { method: 'DELETE' });
      toast.push('Override removed');
      void loadAll();
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to remove override', 'error');
    }
  };

  const handleClone = async () => {
    if (!userId || !cloneSourceId || cloneReason.trim().length < 3) {
      toast.push('Select a source user and enter a mandatory reason', 'error');
      return;
    }
    try {
      await api(`/rbac/users/${userId}/clone-permissions`, {
        method: 'POST',
        body: { source_user_id: cloneSourceId, reason: cloneReason },
      });
      toast.push('Roles cloned from selected user');
      setCloneOpen(false);
      void loadAll();
    } catch (err: any) {
      toast.push(err?.message ?? 'Clone failed', 'error');
    }
  };

  const runAccountAction = async (action: string) => {
    if (!userId) return;
    try {
      if (action === 'reset') {
        const res = await api<{ data: any }>(`/rbac/users/${userId}/reset-password`, {
          method: 'POST',
          body: { reason: 'Admin password reset from profile settings' },
        });
        setResetResult(res.data);
        toast.push('Temporary password generated');
      } else {
        await api(`/rbac/users/${userId}/account-action`, {
          method: 'POST',
          body: { action, reason: `Account ${action} from profile settings` },
        });
        toast.push(`Account ${action} done`);
      }
      void loadAll();
    } catch (err: any) {
      toast.push(err?.message ?? 'Action failed', 'error');
    }
  };

  if (loading && !detail) return <Spinner label="Loading profile…" />;
  if (!detail?.profile) return <div className="card p-6 muted">User profile not found.</div>;

  const p = detail.profile;
  const eff = detail.effective_rbac;
  const masterOverrides: any[] = eff?.master_overrides ?? [];

  const tabs: Array<{ id: ProfileTab; label: string; icon: React.ReactNode }> = [
    { id: 'personal', label: 'Personal Information', icon: <User size={14} /> },
    { id: 'org', label: 'Organizational Info', icon: <Building2 size={14} /> },
    { id: 'roles', label: 'Roles & Effective Access', icon: <Shield size={14} /> },
    { id: 'territory', label: 'Assigned Territory', icon: <MapPin size={14} /> },
    { id: 'hierarchy', label: 'Reporting Hierarchy', icon: <Users size={14} /> },
    { id: 'activity', label: 'Login Activity & Audit', icon: <History size={14} /> },
    { id: 'settings', label: 'Account Settings', icon: <KeyRound size={14} /> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link to="/admin/users" className="btn btn-ghost btn-sm">
          <ArrowLeft size={14} /> Back to User Master
        </Link>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCloneOpen(true)}>
            <ShieldCheck size={14} /> Clone Permissions
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditOpen(true)}>
            <Edit3 size={14} /> Edit Profile
          </button>
        </div>
      </div>

      {/* Hero Summary Card */}
      <div className="card overflow-hidden">
        <div className="h-2" style={{ background: 'var(--hero-gradient)' }} />
        <div className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Avatar name={p.full_name} src={p.avatar_url} size={76} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] font-bold truncate">{p.full_name}</h1>
                <Badge value={p.account_status} />
                {p.must_change_password && <Badge value="warning" label="Password Change Due" />}
              </div>
              <div className="text-[13.5px] font-medium mt-0.5">{p.designation || p.primary_role_name}</div>
              <div className="text-[12.5px] muted mt-0.5 flex flex-wrap items-center gap-x-2">
                <span>{p.department || 'No department'}</span>
                {detail.territories?.[0] && <span>· {detail.territories[0].region_name}</span>}
                <span>· {p.official_email || p.email}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px] alt-cards">
            {[
              { label: 'Employee ID', val: p.employee_code || '—' },
              { label: 'Company', val: p.company_name || '—' },
              { label: 'Reporting Manager', val: p.reporting_manager_name || 'Top Level' },
              { label: 'Location', val: p.branch_location || p.city || '—' },
            ].map((meta) => (
              <div key={meta.label} className="card px-3 py-2">
                <div className="text-[10.5px] uppercase tracking-wider muted">{meta.label}</div>
                <div className="font-semibold mt-0.5 truncate max-w-[150px]">{meta.val}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Tab Bar */}
        <div className="flex overflow-x-auto gap-1 px-4 pb-2" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`btn btn-sm whitespace-nowrap ${tab === t.id ? 'btn-primary' : 'btn-ghost'}`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      {tab === 'personal' && (
        <div className="card p-5 space-y-5">
          <div className="p-4 rounded-xl border" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
            <div className="text-[12px] uppercase tracking-wider muted mb-3">Profile Image</div>
            <AvatarUploader name={p.full_name} value={p.avatar_url} onChange={handleAvatarChange} size={84} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 alt-cards">
            {[
              { label: 'User ID', val: p.user_code },
              { label: 'Employee Code', val: p.employee_code },
              { label: 'Full Name', val: p.full_name },
              { label: 'Official Email', val: p.official_email || p.email },
              { label: 'Alternate Email', val: p.alternate_email },
              { label: 'Mobile Number', val: p.mobile },
              { label: 'Alternate Mobile', val: p.alternate_mobile },
              { label: 'Date of Birth', val: p.dob ? fmtDate(p.dob) : null },
              { label: 'Gender', val: p.gender },
              { label: 'City / State', val: [p.city, p.state].filter(Boolean).join(', ') },
              { label: 'Country / PIN', val: [p.country, p.pin_code].filter(Boolean).join(' - ') },
              { label: 'Address', val: p.address },
            ].map((f) => (
              <div key={f.label} className="card p-3">
                <div className="text-[11px] uppercase tracking-wider muted">{f.label}</div>
                <div className="font-medium text-[13.5px] mt-0.5 break-words">{f.val || '—'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'org' && (
        <div className="card p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 alt-cards">
          {[
            { label: 'Company / Tenant', val: p.company_name },
            { label: 'Business Unit', val: p.business_unit },
            { label: 'Branch / Location', val: p.branch_location },
            { label: 'Department', val: p.department },
            { label: 'Sub-Department', val: p.sub_department },
            { label: 'Designation', val: p.designation },
            { label: 'Employee Type', val: p.employee_type },
            { label: 'Cost Centre', val: p.cost_centre },
            { label: 'Joining Date', val: p.joining_date ? fmtDate(p.joining_date) : null },
            { label: 'Reporting Manager', val: p.reporting_manager_name },
            { label: 'Functional Manager', val: p.functional_manager_name },
            { label: 'Employment Status', val: p.employment_status },
          ].map((f) => (
            <div key={f.label} className="card p-3">
              <div className="text-[11px] uppercase tracking-wider muted">{f.label}</div>
              <div className="font-medium text-[13.5px] mt-0.5">{f.val || '—'}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'roles' && (
        <div className="space-y-4">
          <div className="card p-5 space-y-3">
            <div className="font-semibold text-[15px]">Assigned Roles & Inheritance</div>
            <div className="flex flex-wrap gap-2">
              {(detail.roles ?? []).map((r: any) => (
                <div key={r.id} className="card px-3 py-2 flex items-center gap-2">
                  <Badge value={r.is_primary ? 'active' : 'info'} label={r.is_primary ? 'Primary' : 'Secondary'} />
                  <span className="font-semibold text-[13px]">{r.role_name}</span>
                  {r.effective_to && <span className="text-[11px] muted">until {fmtDate(r.effective_to)}</span>}
                </div>
              ))}
            </div>
          </div>

          {/* User-specific Master Overrides */}
          <div className="card p-5 space-y-4">
            <div>
              <div className="font-semibold text-[15px]">User-Specific Master Permission Overrides</div>
              <div className="text-[12.5px] muted">
                Explicit DENY always takes precedence over role grants and inherited parent roles. Mandatory reason required.
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
              <div>
                <label className="field-label">Master</label>
                <select className="input" value={ovMaster} onChange={(e) => setOvMaster(e.target.value)}>
                  {(bootstrap?.master_registry ?? []).map((m: any) => (
                    <option key={m.master_key} value={m.master_key}>{m.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">Action</label>
                <select className="input" value={ovAction} onChange={(e) => setOvAction(e.target.value)}>
                  {(bootstrap?.master_actions ?? []).map((a: string) => (
                    <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">Effect</label>
                <select className="input" value={ovEffect} onChange={(e) => setOvEffect(e.target.value as 'grant' | 'deny')}>
                  <option value="deny">Explicit DENY</option>
                  <option value="grant">Explicit GRANT</option>
                </select>
              </div>
              <div>
                <label className="field-label">Mandatory Reason *</label>
                <input className="input" value={ovReason} onChange={(e) => setOvReason(e.target.value)} placeholder="Why is this exception needed?" />
              </div>
              <button type="button" className="btn btn-primary btn-sm h-[38px]" disabled={ovBusy} onClick={addMasterOverride}>
                <Plus size={14} /> Add Override
              </button>
            </div>

            {masterOverrides.length > 0 && (
              <div className="table-wrap">
                <table className="data text-[12.5px]">
                  <thead>
                    <tr><th>Master</th><th>Action</th><th>Effect</th><th>Reason</th><th className="text-right">Remove</th></tr>
                  </thead>
                  <tbody>
                    {masterOverrides.map((ov) => (
                      <tr key={ov.id}>
                        <td className="font-medium capitalize">{ov.master_key.replace(/_/g, ' ')}</td>
                        <td className="capitalize">{ov.action_key.replace(/_/g, ' ')}</td>
                        <td>
                          {ov.effect === 'deny' ? (
                            <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--danger)' }}>
                              <ShieldBan size={13} /> DENY
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--success)' }}>
                              <ShieldCheck size={13} /> GRANT
                            </span>
                          )}
                        </td>
                        <td className="muted">{ov.reason}</td>
                        <td className="text-right">
                          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => removeMasterOverride(ov.id)}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Effective Access Preview */}
          <div className="card overflow-hidden">
            <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Effective Master Access Preview (Resolved from Roles + Inheritance + Overrides)
            </div>
            <div className="table-wrap">
              <table className="data text-[12px]">
                <thead>
                  <tr>
                    <th>Master</th>
                    <th>Scope</th>
                    <th>Granted Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(bootstrap?.master_registry ?? []).map((reg: any) => {
                    const entry = eff?.masters?.[reg.master_key];
                    const granted = Object.entries(entry?.actions ?? {}).filter(([, v]) => v).map(([k]) => k);
                    return (
                      <tr key={reg.master_key}>
                        <td className="font-semibold">{reg.label}</td>
                        <td><Badge value="info" label={(entry?.data_scope ?? 'own').replace(/_/g, ' ')} /></td>
                        <td>
                          {granted.length === 0 ? (
                            <span className="muted">Default Denied (no actions granted)</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {granted.map((g) => (
                                <Badge key={g} value="active" label={g.replace(/_/g, ' ')} />
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'territory' && (
        <div className="card p-5">
          <div className="font-semibold text-[15px] mb-3">Assigned Territories & Regions</div>
          {(detail.territories ?? []).length === 0 ? (
            <div className="text-[13px] muted">No territories assigned. Click Edit Profile to assign territories.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 alt-cards">
              {detail.territories.map((t: any) => (
                <div key={t.id} className="card p-3.5 flex items-center gap-3">
                  <Globe size={18} color="var(--brand)" />
                  <div>
                    <div className="font-semibold text-[13.5px]">{t.region_name}</div>
                    <div className="text-[11.5px] muted font-mono">{t.territory_code}{t.is_primary ? ' · Primary' : ''}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'hierarchy' && (
        <div className="card p-5 space-y-5">
          <div>
            <div className="text-[11px] uppercase tracking-wider muted mb-2">Reports To</div>
            {p.reporting_manager_name ? (
              <Link to={`/admin/users/${p.reporting_manager_id}`} className="card p-3 flex items-center gap-3 hover:opacity-90 max-w-[340px]">
                <Avatar name={p.reporting_manager_name} src={p.reporting_manager_avatar} size={40} />
                <div>
                  <div className="font-semibold text-[13.5px]">{p.reporting_manager_name}</div>
                  <div className="text-[12px] muted">{p.reporting_manager_designation || 'Reporting Manager'}</div>
                </div>
              </Link>
            ) : (
              <div className="text-[13px] muted">Top of reporting hierarchy</div>
            )}
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider muted mb-2">Direct Reports ({detail.direct_reports?.length ?? 0})</div>
            {(detail.direct_reports ?? []).length === 0 ? (
              <div className="text-[13px] muted">No direct reports assigned.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 alt-cards">
                {detail.direct_reports.map((dr: any) => (
                  <Link key={dr.user_id} to={`/admin/users/${dr.user_id}`} className="card p-3 flex items-center gap-3 hover:opacity-90">
                    <Avatar name={dr.full_name} src={dr.avatar_url} size={38} />
                    <div className="min-w-0">
                      <div className="font-semibold text-[13.5px] truncate">{dr.full_name}</div>
                      <div className="text-[11.5px] muted truncate">{dr.designation || dr.role_name}</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'activity' && (
        <div className="space-y-4">
          <div className="card overflow-hidden">
            <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Login Sessions & Device Activity
            </div>
            <div className="table-wrap">
              <table className="data text-[12.5px]">
                <thead><tr><th>Device</th><th>Browser / OS</th><th>IP Address</th><th>Signed In</th><th>Last Active</th><th>State</th></tr></thead>
                <tbody>
                  {(detail.login_activity ?? []).map((s: any) => (
                    <tr key={s.id}>
                      <td className="font-medium">{s.device_name || 'Web Browser'}</td>
                      <td className="muted">{[s.browser, s.os].filter(Boolean).join(' / ') || '—'}</td>
                      <td className="font-mono text-[12px]">{s.ip_address || '—'}</td>
                      <td className="tabular-nums">{fmtDateTime(s.created_at)}</td>
                      <td className="tabular-nums">{fmtDateTime(s.last_seen_at)}</td>
                      <td><Badge value={s.is_revoked ? 'inactive' : 'active'} label={s.is_revoked ? 'Ended' : 'Active'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Immutable Master Change Audit Trail
            </div>
            <div className="table-wrap">
              <table className="data text-[12.5px]">
                <thead><tr><th>When</th><th>Master</th><th>Action</th><th>Modified By</th><th>Reason</th><th>Approval</th></tr></thead>
                <tbody>
                  {(detail.audit_history ?? []).map((a: any) => (
                    <tr key={a.id}>
                      <td className="tabular-nums whitespace-nowrap">{fmtDateTime(a.created_at)}</td>
                      <td className="font-medium">{a.master_name}</td>
                      <td className="capitalize">{a.action_key.replace(/_/g, ' ')}</td>
                      <td>{a.modified_by_name} <span className="muted text-[11px]">({a.user_role})</span></td>
                      <td>{a.reason}</td>
                      <td><Badge value={a.approval_status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="card p-5 space-y-4">
          <div className="font-semibold text-[15px]">Account Security & Credentials</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 alt-cards">
            <div className="card p-3">
              <div className="text-[11px] uppercase muted">Account Status</div>
              <div className="mt-1"><Badge value={p.account_status} /></div>
            </div>
            <div className="card p-3">
              <div className="text-[11px] uppercase muted">Failed Login Attempts</div>
              <div className="text-[18px] font-bold tabular-nums mt-0.5">{p.failed_login_attempts ?? 0} / 5</div>
            </div>
            <div className="card p-3">
              <div className="text-[11px] uppercase muted">Last Password Change</div>
              <div className="text-[13px] font-medium mt-1">{p.last_password_change_at ? fmtDateTime(p.last_password_change_at) : 'Initial password'}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => runAccountAction('reset')}>
              <KeyRound size={14} /> Admin Reset Password
            </button>
            {p.account_status === 'locked' ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => runAccountAction('unlock')}>
                <Unlock size={14} /> Unlock Account
              </button>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => runAccountAction('lock')}>
                <Lock size={14} /> Lock Account
              </button>
            )}
            {p.account_status === 'active' ? (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => runAccountAction('deactivate')}>
                Deactivate Account
              </button>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => runAccountAction('activate')}>
                Activate Account
              </button>
            )}
          </div>
          {resetResult && (
            <div className="card p-3.5 border flex items-center justify-between gap-2" style={{ borderColor: 'var(--success)' }}>
              <div>
                <div className="text-[11px] uppercase muted">Generated Temporary Password (shown once)</div>
                <div className="font-mono font-bold text-[15px]">{resetResult.temporary_password}</div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  navigator.clipboard?.writeText(resetResult.temporary_password).catch(() => undefined);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />} Copy
              </button>
            </div>
          )}
        </div>
      )}

      <UserFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={() => void loadAll()}
        bootstrap={bootstrap}
        editingUser={detail}
      />

      <Modal
        open={cloneOpen}
        title="Clone Roles From Another User"
        onClose={() => setCloneOpen(false)}
        width={460}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCloneOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleClone}>Clone Roles</button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="field-label">Source User</label>
            <select className="input" value={cloneSourceId} onChange={(e) => setCloneSourceId(e.target.value)}>
              <option value="">Select user…</option>
              {(bootstrap?.managers ?? []).filter((m: any) => m.id !== userId).map((m: any) => (
                <option key={m.id} value={m.id}>{m.full_name} ({m.designation || 'Member'})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label">Mandatory Reason *</label>
            <input className="input" value={cloneReason} onChange={(e) => setCloneReason(e.target.value)} placeholder="Why are you cloning roles?" />
          </div>
        </div>
      </Modal>
    </div>
  );
}
