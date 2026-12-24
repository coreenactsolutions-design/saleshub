import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Shield, User } from 'lucide-react';
import { api } from '@/lib/api';
import { Modal, useToast } from '@/components/ui/Primitives';
import { AvatarUploader } from './AvatarUploader';

interface MasterItem {
  id: string;
  master_type: string;
  code: string;
  name: string;
  parent_code?: string | null;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
}

interface ManagerItem {
  id: string;
  full_name: string;
  designation?: string | null;
  department?: string | null;
}

interface CreatedCredentials {
  user_id: string;
  user_code: string;
  employee_code: string;
  username: string;
  full_name: string;
  temporary_password?: string | null;
  activation_token?: string;
  activation_expires_at?: string;
}

interface UserFormModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  bootstrap: {
    masters: MasterItem[];
    roles: RoleItem[];
    managers: ManagerItem[];
    territories: Array<{ code: string; name: string }>;
  } | null;
  editingUser?: any | null;
}

const GENDERS = ['Male', 'Female', 'Non-Binary', 'Prefer not to say'];
const EMP_TYPES = ['Permanent', 'Contract', 'Consultant'];
const EMP_STATUSES = ['Active', 'Inactive', 'Resigned'];

export function UserFormModal({ open, onClose, onSaved, bootstrap, editingUser }: UserFormModalProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'personal' | 'org'>('personal');
  const [saving, setSaving] = useState(false);
  const [credentials, setCredentials] = useState<CreatedCredentials | null>(null);
  const [emailChangeOpen, setEmailChangeOpen] = useState(false);
  const [emailChangeStep, setEmailChangeStep] = useState<'request' | 'confirm'>('request');
  const [emailChangeNew, setEmailChangeNew] = useState('');
  const [emailChangeCode, setEmailChangeCode] = useState('');
  const [emailChangeMasked, setEmailChangeMasked] = useState('');
  const [emailChangeDemo, setEmailChangeDemo] = useState<string | null>(null);
  const [emailChangeErr, setEmailChangeErr] = useState<string | null>(null);
  const [emailChangeBusy, setEmailChangeBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [form, setForm] = useState({
    employee_code: '',
    avatar_url: '' as string | null,
    first_name: '',
    middle_name: '',
    last_name: '',
    official_email: '',
    alternate_email: '',
    mobile: '',
    alternate_mobile: '',
    dob: '',
    gender: '',
    address: '',
    city: '',
    state: '',
    country: 'India',
    pin_code: '',
    business_unit: '',
    branch_location: '',
    department: '',
    sub_department: '',
    designation: '',
    employee_type: 'Permanent',
    reporting_manager_id: '',
    functional_manager_id: '',
    joining_date: '',
    primary_role_id: '',
    additional_role_ids: [] as string[],
    territories: [] as Array<{ code: string; name: string }>,
    cost_centre: '',
    employment_status: 'Active',
  });

  useEffect(() => {
    if (!open) return;
    setTab('personal');
    setCredentials(null);
    if (editingUser) {
      const p = editingUser.profile ?? editingUser;
      const assignedRoles: any[] = editingUser.roles ?? [];
      const additional = assignedRoles.filter((r) => !r.is_primary).map((r) => r.role_id);
      const terr = (editingUser.territories ?? []).map((t: any) => ({
        code: t.territory_code ?? t.code,
        name: t.region_name ?? t.name,
      }));
      const nameParts = String(p.full_name ?? '').trim().split(/\s+/);
      setForm({
        employee_code: p.employee_code ?? '',
        avatar_url: p.avatar_url ?? null,
        first_name: p.first_name ?? nameParts[0] ?? '',
        middle_name: p.middle_name ?? '',
        last_name: p.last_name ?? nameParts.slice(1).join(' ') ?? '',
        official_email: p.official_email ?? p.email ?? '',
        alternate_email: p.alternate_email ?? '',
        mobile: p.mobile ?? '',
        alternate_mobile: p.alternate_mobile ?? '',
        dob: p.dob ? String(p.dob).slice(0, 10) : '',
        gender: p.gender ?? '',
        address: p.address ?? '',
        city: p.city ?? '',
        state: p.state ?? '',
        country: p.country ?? 'India',
        pin_code: p.pin_code ?? '',
        business_unit: p.business_unit ?? '',
        branch_location: p.branch_location ?? '',
        department: p.department ?? '',
        sub_department: p.sub_department ?? '',
        designation: p.designation ?? '',
        employee_type: p.employee_type ?? 'Permanent',
        reporting_manager_id: p.reporting_manager_id ?? '',
        functional_manager_id: p.functional_manager_id ?? '',
        joining_date: p.joining_date ? String(p.joining_date).slice(0, 10) : '',
        primary_role_id: p.primary_role_id ?? '',
        additional_role_ids: additional,
        territories: terr,
        cost_centre: p.cost_centre ?? '',
        employment_status: p.employment_status ?? 'Active',
      });
    } else {
      setForm({
        employee_code: '',
        avatar_url: null,
        first_name: '',
        middle_name: '',
        last_name: '',
        official_email: '',
        alternate_email: '',
        mobile: '',
        alternate_mobile: '',
        dob: '',
        gender: '',
        address: '',
        city: '',
        state: '',
        country: 'India',
        pin_code: '',
        business_unit: '',
        branch_location: '',
        department: '',
        sub_department: '',
        designation: '',
        employee_type: 'Permanent',
        reporting_manager_id: '',
        functional_manager_id: '',
        joining_date: new Date().toISOString().slice(0, 10),
        primary_role_id: bootstrap?.roles?.[0]?.id ?? '',
        additional_role_ids: [],
        territories: [],
        cost_centre: '',
        employment_status: 'Active',
      });
    }
  }, [open, editingUser, bootstrap?.roles]);

  const mastersOf = (type: string) => (bootstrap?.masters ?? []).filter((m) => m.master_type === type);
  const fullNamePreview = [form.first_name, form.middle_name, form.last_name].filter(Boolean).join(' ').trim();

  const toggleAdditionalRole = (roleId: string) => {
    setForm((prev) => ({
      ...prev,
      additional_role_ids: prev.additional_role_ids.includes(roleId)
        ? prev.additional_role_ids.filter((id) => id !== roleId)
        : [...prev.additional_role_ids, roleId],
    }));
  };

  const toggleTerritory = (t: { code: string; name: string }) => {
    setForm((prev) => {
      const exists = prev.territories.some((x) => x.code === t.code);
      return {
        ...prev,
        territories: exists ? prev.territories.filter((x) => x.code !== t.code) : [...prev.territories, t],
      };
    });
  };

  const copyText = (key: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => undefined);
    setCopiedKey(key);
    toast.push('Copied to clipboard', 'info');
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const editUserId = editingUser?.profile?.user_id ?? editingUser?.user_id ?? '';

  const openEmailChange = () => {
    setEmailChangeStep('request');
    setEmailChangeNew('');
    setEmailChangeCode('');
    setEmailChangeMasked('');
    setEmailChangeDemo(null);
    setEmailChangeErr(null);
    setEmailChangeOpen(true);
  };

  const requestAdminEmailChange = async () => {
    if (!editUserId) return;
    setEmailChangeErr(null);
    setEmailChangeBusy(true);
    try {
      const res = await api<{ data: any }>(`/admin/users/${editUserId}/email-change/request`, {
        method: 'POST',
        body: { new_email: emailChangeNew.trim() },
      });
      setEmailChangeMasked(res.data.delivery_email_masked);
      setEmailChangeDemo(res.data.demo_email_change_code ?? null);
      setEmailChangeCode('');
      setEmailChangeStep('confirm');
    } catch (err: any) {
      setEmailChangeErr(err?.message ?? 'Could not send the verification code.');
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const confirmAdminEmailChange = async () => {
    if (!editUserId) return;
    setEmailChangeErr(null);
    setEmailChangeBusy(true);
    try {
      const res = await api<{ data: { email: string } }>(`/admin/users/${editUserId}/email-change/confirm`, {
        method: 'POST',
        body: { code: emailChangeCode.trim() },
      });
      toast.push(`Login email changed to ${res.data.email}`);
      setForm((prev) => ({ ...prev, official_email: res.data.email }));
      setEmailChangeOpen(false);
      onSaved();
    } catch (err: any) {
      setEmailChangeErr(err?.message ?? 'Could not verify the code.');
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!form.first_name.trim()) {
      setTab('personal');
      toast.push('First name is required', 'error');
      return;
    }
    if (!editingUser && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.official_email.trim())) {
      setTab('personal');
      toast.push('Please enter a valid official email address', 'error');
      return;
    }
    if (!form.primary_role_id) {
      setTab('org');
      toast.push('Please select a primary role', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editingUser) {
        const uid = editingUser.profile?.user_id ?? editingUser.user_id;
        await api(`/rbac/users/${uid}`, { method: 'PATCH', body: form });
        toast.push('User profile updated');
        onSaved();
        onClose();
      } else {
        const res = await api<{ data: CreatedCredentials }>('/rbac/users', { method: 'POST', body: form });
        toast.push(`Created ${res.data.full_name} (${res.data.user_code})`);
        setCredentials(res.data);
        onSaved();
      }
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to save user', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activationUrl = credentials?.activation_token
    ? `${window.location.origin}/login?activate=${credentials.activation_token}`
    : '';

  return (
    <>
    <Modal
      open={open}
      title={
        credentials
          ? 'User Created — Generated Credentials'
          : editingUser
            ? `Edit User Master · ${fullNamePreview || 'User'}`
            : 'Create New User'
      }
      onClose={onClose}
      width={780}
      footer={
        credentials ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Cancel
            </button>
            {tab === 'personal' ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('org')}>
                Next: Organizational Info
              </button>
            ) : (
              <>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTab('personal')}>
                  Back
                </button>
                <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={handleSubmit}>
                  {saving ? 'Saving…' : editingUser ? 'Save Changes' : 'Create User & Generate Credentials'}
                </button>
              </>
            )}
          </>
        )
      }
    >
      {credentials ? (
        <div className="space-y-4">
          <div className="rounded-xl p-4 border" style={{ background: 'var(--success-soft)', borderColor: 'var(--success)' }}>
            <div className="flex items-center gap-2 font-semibold text-[14px]" style={{ color: 'var(--success)' }}>
              <KeyRound size={16} /> One-Time Credentials Generated
            </div>
            <div className="text-[12.5px] muted mt-1">
              Copy and share these credentials securely. The password is encrypted and cannot be viewed again after closing this window. First login requires a password change.
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 alt-cards">
            {[
              { k: 'uid', label: 'User ID', val: credentials.user_code },
              { k: 'emp', label: 'Employee Code', val: credentials.employee_code },
              { k: 'usr', label: 'Username (Email)', val: credentials.username },
              { k: 'pwd', label: 'Initial Temporary Password', val: credentials.temporary_password ?? '(Existing account reused)' },
            ].map((item) => (
              <div key={item.k} className="card p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wider muted">{item.label}</div>
                  <div className="font-mono font-semibold text-[13.5px] truncate mt-0.5">{item.val}</div>
                </div>
                {item.val && !item.val.startsWith('(') && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm shrink-0"
                    onClick={() => copyText(item.k, item.val)}
                  >
                    {copiedKey === item.k ? <Check size={14} color="var(--success)" /> : <Copy size={14} />}
                  </button>
                )}
              </div>
            ))}
          </div>

          {activationUrl && (
            <div className="card p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] uppercase tracking-wider muted">One-Time Activation Link (72h)</div>
                <div className="font-mono text-[12px] truncate mt-0.5">{activationUrl}</div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => copyText('act', activationUrl)}>
                {copiedKey === 'act' ? <Check size={13} /> : <Copy size={13} />} Copy Link
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Tabs */}
          <div className="flex gap-2 pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
            <button
              type="button"
              onClick={() => setTab('personal')}
              className={`btn btn-sm ${tab === 'personal' ? 'btn-primary' : 'btn-ghost'}`}
            >
              <User size={14} /> 1. Personal Information
            </button>
            <button
              type="button"
              onClick={() => setTab('org')}
              className={`btn btn-sm ${tab === 'org' ? 'btn-primary' : 'btn-ghost'}`}
            >
              <Shield size={14} /> 2. Organizational & Roles
            </button>
          </div>

          {tab === 'personal' ? (
            <div className="space-y-4">
              <div className="card p-3.5" style={{ background: 'var(--surface-2)' }}>
                <AvatarUploader
                  name={fullNamePreview || 'New User'}
                  value={form.avatar_url}
                  onChange={(url) => setForm((p) => ({ ...p, avatar_url: url }))}
                  size={68}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="field-label">First Name *</label>
                  <input className="input" value={form.first_name} onChange={(e) => setForm((p) => ({ ...p, first_name: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Middle Name</label>
                  <input className="input" value={form.middle_name} onChange={(e) => setForm((p) => ({ ...p, middle_name: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Last Name *</label>
                  <input className="input" value={form.last_name} onChange={(e) => setForm((p) => ({ ...p, last_name: e.target.value }))} />
                </div>

                <div className="sm:col-span-2">
                  <label className="field-label">Full Name (Auto-Generated)</label>
                  <input className="input opacity-80" readOnly value={fullNamePreview} placeholder="Generated from first, middle, last name" />
                </div>
                <div>
                  <label className="field-label">Employee Code (blank = auto)</label>
                  <input className="input font-mono" value={form.employee_code} onChange={(e) => setForm((p) => ({ ...p, employee_code: e.target.value }))} placeholder="Auto EMP-00001" />
                </div>

                <div>
                  <label className="field-label">Official Email (Sign-in) *</label>
                  <div className="flex items-center gap-2">
                    <input
                      className="input"
                      type="email"
                      disabled={Boolean(editingUser)}
                      value={form.official_email}
                      onChange={(e) => setForm((p) => ({ ...p, official_email: e.target.value }))}
                    />
                    {editingUser ? (
                      <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={openEmailChange}>
                        Change
                      </button>
                    ) : null}
                  </div>
                </div>
                <div>
                  <label className="field-label">Alternate Email</label>
                  <input className="input" type="email" value={form.alternate_email} onChange={(e) => setForm((p) => ({ ...p, alternate_email: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Mobile Number *</label>
                  <input className="input" value={form.mobile} onChange={(e) => setForm((p) => ({ ...p, mobile: e.target.value }))} placeholder="+91 98XXXXXXXX" />
                </div>

                <div>
                  <label className="field-label">Alternate Mobile</label>
                  <input className="input" value={form.alternate_mobile} onChange={(e) => setForm((p) => ({ ...p, alternate_mobile: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Date of Birth</label>
                  <input className="input" type="date" value={form.dob} onChange={(e) => setForm((p) => ({ ...p, dob: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Gender</label>
                  <select className="input" value={form.gender} onChange={(e) => setForm((p) => ({ ...p, gender: e.target.value }))}>
                    <option value="">Select gender</option>
                    {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="field-label">Address</label>
                  <textarea className="input" rows={2} value={form.address} onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))} />
                </div>

                <div>
                  <label className="field-label">City</label>
                  <input className="input" value={form.city} onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">State</label>
                  <input className="input" value={form.state} onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="field-label">Country</label>
                    <input className="input" value={form.country} onChange={(e) => setForm((p) => ({ ...p, country: e.target.value }))} />
                  </div>
                  <div>
                    <label className="field-label">PIN Code</label>
                    <input className="input font-mono" value={form.pin_code} onChange={(e) => setForm((p) => ({ ...p, pin_code: e.target.value }))} />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="field-label">Business Unit</label>
                  <select className="input" value={form.business_unit} onChange={(e) => setForm((p) => ({ ...p, business_unit: e.target.value }))}>
                    <option value="">Select unit</option>
                    {mastersOf('business_unit').map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label">Branch / Location</label>
                  <select className="input" value={form.branch_location} onChange={(e) => setForm((p) => ({ ...p, branch_location: e.target.value }))}>
                    <option value="">Select branch</option>
                    {mastersOf('branch').map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label">Cost Centre</label>
                  <select className="input" value={form.cost_centre} onChange={(e) => setForm((p) => ({ ...p, cost_centre: e.target.value }))}>
                    <option value="">Select cost centre</option>
                    {mastersOf('cost_centre').map((m) => <option key={m.id} value={m.name}>{m.code} · {m.name}</option>)}
                  </select>
                </div>

                <div>
                  <label className="field-label">Department</label>
                  <select className="input" value={form.department} onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}>
                    <option value="">Select department</option>
                    {mastersOf('department').map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label">Sub-Department</label>
                  <select className="input" value={form.sub_department} onChange={(e) => setForm((p) => ({ ...p, sub_department: e.target.value }))}>
                    <option value="">Select sub-dept</option>
                    {mastersOf('sub_department').map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label">Designation</label>
                  <select className="input" value={form.designation} onChange={(e) => setForm((p) => ({ ...p, designation: e.target.value }))}>
                    <option value="">Select designation</option>
                    {mastersOf('designation').map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                  </select>
                </div>

                <div>
                  <label className="field-label">Employee Type</label>
                  <select className="input" value={form.employee_type} onChange={(e) => setForm((p) => ({ ...p, employee_type: e.target.value }))}>
                    {EMP_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label">Joining Date</label>
                  <input className="input" type="date" value={form.joining_date} onChange={(e) => setForm((p) => ({ ...p, joining_date: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Employment Status</label>
                  <select className="input" value={form.employment_status} onChange={(e) => setForm((p) => ({ ...p, employment_status: e.target.value }))}>
                    {EMP_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                <div>
                  <label className="field-label">Reporting Manager</label>
                  <select className="input" value={form.reporting_manager_id} onChange={(e) => setForm((p) => ({ ...p, reporting_manager_id: e.target.value }))}>
                    <option value="">None (Top level)</option>
                    {(bootstrap?.managers ?? []).map((m) => (
                      <option key={m.id} value={m.id}>{m.full_name}{m.designation ? ` — ${m.designation}` : ''}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Functional Manager</label>
                  <select className="input" value={form.functional_manager_id} onChange={(e) => setForm((p) => ({ ...p, functional_manager_id: e.target.value }))}>
                    <option value="">None</option>
                    {(bootstrap?.managers ?? []).map((m) => (
                      <option key={m.id} value={m.id}>{m.full_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Primary Role *</label>
                  <select className="input" value={form.primary_role_id} onChange={(e) => setForm((p) => ({ ...p, primary_role_id: e.target.value }))}>
                    <option value="">Select primary role</option>
                    {(bootstrap?.roles ?? []).map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="field-label">Additional Roles (Multi-Role Access)</label>
                <div className="flex flex-wrap gap-2 mt-1">
                  {(bootstrap?.roles ?? [])
                    .filter((r) => r.id !== form.primary_role_id)
                    .map((r) => {
                      const active = form.additional_role_ids.includes(r.id);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => toggleAdditionalRole(r.id)}
                          className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                        >
                          {active && <Check size={12} />} {r.name}
                        </button>
                      );
                    })}
                </div>
              </div>

              <div>
                <label className="field-label">Assigned Territories / Regions</label>
                <div className="flex flex-wrap gap-2 mt-1">
                  {(bootstrap?.territories ?? []).map((t) => {
                    const active = form.territories.some((x) => x.code === t.code);
                    return (
                      <button
                        key={t.code}
                        type="button"
                        onClick={() => toggleTerritory(t)}
                        className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {active && <Check size={12} />} {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>

    <Modal
      open={emailChangeOpen}
      title="Change sign-in email"
      onClose={() => setEmailChangeOpen(false)}
      footer={
        emailChangeStep === 'request' ? (
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEmailChangeOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={emailChangeBusy || !emailChangeNew.trim()}
              onClick={() => void requestAdminEmailChange()}
            >
              {emailChangeBusy ? 'Sending…' : 'Send verification code'}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEmailChangeStep('request')}>Back</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={emailChangeBusy || emailChangeCode.trim().length !== 6}
              onClick={() => void confirmAdminEmailChange()}
            >
              {emailChangeBusy ? 'Verifying…' : 'Verify & change email'}
            </button>
          </>
        )
      }
    >
      {emailChangeStep === 'request' ? (
        <div className="space-y-3">
          <div className="text-[12.5px] muted">
            Enter the new sign-in email for this user. A 6-digit code is sent to the new address and the change applies only after the code is entered.
          </div>
          <div>
            <label className="field-label">New email</label>
            <input
              className="input"
              type="email"
              value={emailChangeNew}
              placeholder="user@company.com"
              onChange={(e) => setEmailChangeNew(e.target.value)}
            />
          </div>
          {emailChangeErr ? <div className="text-[12.5px]" style={{ color: 'var(--danger, #dc2626)' }}>{emailChangeErr}</div> : null}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-[12.5px] muted">
            Enter the 6-digit code sent to <span className="font-semibold">{emailChangeMasked}</span> (valid 10 minutes).
          </div>
          {emailChangeDemo ? (
            <div className="text-[12px]" style={{ color: 'var(--accent-sky-strong)' }}>
              Demo mode: the code is <span className="font-mono font-semibold">{emailChangeDemo}</span>
            </div>
          ) : null}
          <div>
            <label className="field-label">Verification code</label>
            <input
              className="input font-mono"
              inputMode="numeric"
              maxLength={6}
              value={emailChangeCode}
              placeholder="000000"
              onChange={(e) => setEmailChangeCode(e.target.value.replace(/[^0-9]/g, ''))}
            />
          </div>
          {emailChangeErr ? <div className="text-[12.5px]" style={{ color: 'var(--danger, #dc2626)' }}>{emailChangeErr}</div> : null}
        </div>
      )}
    </Modal>
    </>
  );
}
