import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity, Bell, BookOpen, Briefcase, Building2, Calendar, Camera, Check,
  CheckCircle2, Clock, Copy, Globe, HelpCircle, Key, KeyRound, Laptop,
  Link2, Lock, LogOut, Mail, Monitor, Palette, Phone, Plus, RefreshCw,
  Shield, ShieldCheck, Smartphone, Trash2, User, Users,
} from 'lucide-react';
import { api, tokenStore } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Avatar, Badge, EmptyState, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, fmtDateTime, relative, titleCase } from '@/lib/format';

type SectionKey =
  | 'overview'
  | 'personal'
  | 'work'
  | 'security'
  | 'sessions'
  | 'notifications'
  | 'appearance'
  | 'locale'
  | 'workspace'
  | 'integrations'
  | 'activity'
  | 'support';

const PROFILE_SECTIONS: { key: SectionKey; label: string; icon: React.ReactNode; desc: string }[] = [
  { key: 'overview', label: 'My Profile', icon: <User size={15} />, desc: 'Profile photo, identity summary & quick actions' },
  { key: 'personal', label: 'Personal Information', icon: <Mail size={15} />, desc: 'Name, mobile, address & date of birth' },
  { key: 'work', label: 'Work Information', icon: <Briefcase size={15} />, desc: 'Employee ID, department, reporting hierarchy & roles' },
  { key: 'security', label: 'Security & Password', icon: <Shield size={15} />, desc: 'Password, multi-factor authentication & recovery' },
  { key: 'sessions', label: 'Devices & Sessions', icon: <Laptop size={15} />, desc: 'Active devices and server-side session revocation' },
  { key: 'notifications', label: 'Notification Preferences', icon: <Bell size={15} />, desc: 'Email, in-app & WhatsApp alert rules' },
  { key: 'appearance', label: 'Appearance & Preferences', icon: <Palette size={15} />, desc: 'Theme, sidebar behaviour & dashboard widgets' },
  { key: 'locale', label: 'Language & Time Zone', icon: <Globe size={15} />, desc: 'Locale, currency, working hours & out-of-office' },
  { key: 'workspace', label: 'Workspace & Organization', icon: <Building2 size={15} />, desc: 'Current organization & authorized workspace switcher' },
  { key: 'integrations', label: 'Connected Applications', icon: <Link2 size={15} />, desc: 'Microsoft 365, Outlook sync & authorized API tokens' },
  { key: 'activity', label: 'Login & Activity History', icon: <Activity size={15} />, desc: 'Recent logins and security audit events' },
  { key: 'support', label: 'Help & Support', icon: <HelpCircle size={15} />, desc: 'Documentation & workspace support requests' },
];

const VALID_SECTIONS = new Set<string>(PROFILE_SECTIONS.map((s) => s.key));

const WIDGET_OPTIONS = [
  { key: 'kpis', label: 'My Workday KPI Strip', desc: 'My tasks, overdue count, my leads and active pipeline value' },
  { key: 'ai_recommendations', label: 'AI Recommended Actions', desc: 'Next-best actions suggested from timelines & follow-ups' },
  { key: 'priority_tasks', label: 'My Priority Tasks', desc: 'Upcoming deadlines ordered by urgency' },
  { key: 'commitments', label: 'Pending Commitments', desc: 'Extracted customer promises and follow-up commitments' },
  { key: 'role_pulse', label: 'Role & Operations Pulse', desc: 'Overdue invoices, SLA tickets, active projects & campaigns' },
  { key: 'top_leads_deals', label: 'My Top Leads & Active Opportunities', desc: 'Snapshot of prioritized leads and open deals' },
] as const;

const EVENT_ROWS = [
  { key: 'task_assigned', label: 'Task assigned to me' },
  { key: 'task_overdue', label: 'Task overdue or escalated' },
  { key: 'lead_assigned', label: 'New lead allocated to me' },
  { key: 'deal_updates', label: 'Deal stage & approval updates' },
  { key: 'ticket_escalations', label: 'Support ticket SLA escalations' },
] as const;

const WORKING_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Please choose a PNG, JPEG, or WebP image file.'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      reject(new Error('Image must be smaller than 5 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas not supported'));
          return;
        }
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function UserProfile() {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { push } = useToast();
  const { me, refresh, switchTenant, logout, applyTheme } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);

  const activeSection: SectionKey =
    section && VALID_SECTIONS.has(section) ? (section as SectionKey) : 'overview';

  useEffect(() => {
    if (section && !VALID_SECTIONS.has(section)) {
      navigate('/profile', { replace: true });
    }
  }, [section, navigate]);

  const setSection = (next: SectionKey) => {
    navigate(next === 'overview' ? '/profile' : `/profile/${next}`);
  };

  const profileRes = useQuery({
    queryKey: ['user-profile'],
    queryFn: () => api<{ data: any }>('/profile'),
  });

  const sessionsRes = useQuery({
    queryKey: ['user-profile-sessions'],
    enabled: activeSection === 'sessions' || activeSection === 'overview' || activeSection === 'security',
    queryFn: () => api<{ data: any[] }>('/profile/sessions'),
  });

  const activityRes = useQuery({
    queryKey: ['user-profile-activity'],
    enabled: activeSection === 'activity',
    queryFn: () => api<{ data: any[] }>('/profile/activity'),
  });

  const supportRes = useQuery({
    queryKey: ['user-profile-support'],
    enabled: activeSection === 'support',
    queryFn: () => api<{ data: any[] }>('/profile/support'),
  });

  const p = profileRes.data?.data;
  const canManageTokens = Boolean(p?.capabilities?.canManageApiTokens);

  const tokensRes = useQuery({
    queryKey: ['user-profile-tokens'],
    enabled: activeSection === 'integrations' && canManageTokens,
    queryFn: () => api<{ data: any[] }>('/profile/api-tokens'),
  });

  const teamRes = useQuery({
    queryKey: ['workspace-team-for-delegate'],
    enabled: activeSection === 'locale',
    queryFn: () => api<{ data: any[] }>('/team'),
  });

  /* ----------------------------- local form states ----------------------------- */
  const [personalForm, setPersonalForm] = useState({
    full_name: '',
    mobile: '',
    phone: '',
    address: '',
    date_of_birth: '',
    bio: '',
  });
  const [workForm, setWorkForm] = useState({
    employee_code: '',
    department: '',
    title: '',
    reporting_manager_id: '',
    joining_date: '',
    employment_status: 'active',
  });
  const [prefsForm, setPrefsForm] = useState<any>(null);

  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    revokeOtherSessions: true,
  });

  const [mfaModal, setMfaModal] = useState<'enable' | 'update' | 'disable' | null>(null);
  const [mfaMethod, setMfaMethod] = useState<'totp' | 'email' | 'authenticator'>('email');
  const [mfaPassword, setMfaPassword] = useState('');
  const [mfaSetupInfo, setMfaSetupInfo] = useState<{
    mfa_method?: string;
    delivery_email?: string | null;
    setup_secret?: string | null;
    otpauth_uri?: string | null;
    backup_codes: string[];
  } | null>(null);

  const [recoveryForm, setRecoveryForm] = useState({
    recovery_email: '',
    recovery_phone: '',
    currentPassword: '',
  });

  const [tokenForm, setTokenForm] = useState({
    name: '',
    expires_in_days: 90,
    scopes: ['read:crm', 'read:tasks'] as string[],
  });
  const [newTokenSecret, setNewTokenSecret] = useState<string | null>(null);

  const [supportForm, setSupportForm] = useState({
    subject: '',
    category: 'account',
    priority: 'normal',
    description: '',
  });

  useEffect(() => {
    if (!p) return;
    setPersonalForm({
      full_name: p.identity.full_name ?? '',
      mobile: p.identity.mobile ?? '',
      phone: p.identity.phone ?? '',
      address: p.identity.address ?? '',
      date_of_birth: p.identity.date_of_birth ?? '',
      bio: p.identity.bio ?? '',
    });
    setWorkForm({
      employee_code: p.work.employee_code ?? '',
      department: p.work.department ?? '',
      title: p.work.title ?? '',
      reporting_manager_id: p.work.reporting_manager?.id ?? '',
      joining_date: p.work.joining_date ?? '',
      employment_status: p.work.employment_status ?? 'active',
    });
    setRecoveryForm((prev) => ({
      ...prev,
      recovery_email: p.security.recovery_email ?? '',
      recovery_phone: p.security.recovery_phone ?? '',
    }));
    const serverMethod = p.security?.mfa_method;
    if (serverMethod === 'totp' || serverMethod === 'email' || serverMethod === 'authenticator') {
      setMfaMethod(serverMethod);
    }
    setPrefsForm(p.preferences);
  }, [p]);

  /* ----------------------------- mutations ----------------------------- */
  const savePersonal = useMutation({
    mutationFn: (body: any) => api('/profile/personal', { method: 'PATCH', body }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['user-profile'] }), refresh()]);
      push('Personal profile updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not save personal details', 'error'),
  });

  const saveWork = useMutation({
    mutationFn: (body: any) => api('/profile/work', { method: 'PATCH', body }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['user-profile'] }), refresh()]);
      push('Work information updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not update work information', 'error'),
  });

  const savePrefs = useMutation({
    mutationFn: (body: any) => api('/profile/preferences', { method: 'PATCH', body }),
    onSuccess: async (_res, vars) => {
      if (vars?.appearance?.theme) {
        applyTheme(vars.appearance.theme);
      }
      await Promise.all([qc.invalidateQueries({ queryKey: ['user-profile'] }), refresh()]);
      push('Preferences saved');
    },
    onError: (e: any) => push(e.message ?? 'Could not save preferences', 'error'),
  });

  const changePassword = useMutation({
    mutationFn: () =>
      api<{ data: { ok: boolean; token?: string } }>('/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: pwdForm.currentPassword,
          newPassword: pwdForm.newPassword,
          revokeOtherSessions: pwdForm.revokeOtherSessions,
        },
      }),
    onSuccess: async (res) => {
      if (res.data?.token) {
        tokenStore.set(res.data.token);
      }
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '', revokeOtherSessions: true });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['user-profile'] }),
        qc.invalidateQueries({ queryKey: ['user-profile-sessions'] }),
      ]);
      push('Password updated and active sessions rotated');
    },
    onError: (e: any) => push(e.message ?? 'Could not update password', 'error'),
  });

  const toggleMfa = useMutation({
    mutationFn: () =>
      api('/profile/security/mfa', {
        method: 'POST',
        body: { action: mfaModal, method: mfaMethod, currentPassword: mfaPassword },
      }),
    onSuccess: async (res: any) => {
      const actionUsed = mfaModal;
      setMfaPassword('');
      const savedData = res.data ?? {};
      if (savedData.mfa_method === 'totp' || savedData.mfa_method === 'email' || savedData.mfa_method === 'authenticator') {
        setMfaMethod(savedData.mfa_method);
      }
      qc.setQueryData(['user-profile'], (old: any) => {
        if (!old?.data) return old;
        return {
          ...old,
          data: {
            ...old.data,
            security: {
              ...old.data.security,
              mfa_enabled: Boolean(savedData.mfa_enabled),
              mfa_method: savedData.mfa_method ?? old.data.security?.mfa_method ?? 'totp',
            },
          },
        };
      });
      if (actionUsed === 'enable' || actionUsed === 'update') {
        setMfaSetupInfo(savedData);
        push(
          actionUsed === 'update'
            ? 'Multi-factor authentication method updated'
            : 'Multi-factor authentication enabled',
        );
      } else {
        setMfaSetupInfo(null);
        push('Multi-factor authentication disabled');
      }
      setMfaModal(null);
      await Promise.all([qc.invalidateQueries({ queryKey: ['user-profile'] }), refresh()]);
    },
    onError: (e: any) => push(e.message ?? 'Verification failed', 'error'),
  });

  const saveRecovery = useMutation({
    mutationFn: () =>
      api('/profile/security/recovery', {
        method: 'PATCH',
        body: {
          currentPassword: recoveryForm.currentPassword,
          recovery_email: recoveryForm.recovery_email || null,
          recovery_phone: recoveryForm.recovery_phone || null,
        },
      }),
    onSuccess: async () => {
      setRecoveryForm((prev) => ({ ...prev, currentPassword: '' }));
      await qc.invalidateQueries({ queryKey: ['user-profile'] });
      push('Recovery options updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not update recovery options', 'error'),
  });

  const revokeSession = useMutation({
    mutationFn: (id: string) => api(`/profile/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['user-profile-sessions'] });
      qc.invalidateQueries({ queryKey: ['user-profile'] });
      push('Device session signed out');
    },
    onError: (e: any) => push(e.message ?? 'Could not revoke session', 'error'),
  });

  const revokeOthers = useMutation({
    mutationFn: () => api('/profile/sessions/revoke-others', { method: 'POST' }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['user-profile-sessions'] });
      qc.invalidateQueries({ queryKey: ['user-profile'] });
      push(`Signed out ${res.data?.revokedCount ?? 0} other session(s)`);
    },
    onError: (e: any) => push(e.message ?? 'Could not revoke sessions', 'error'),
  });

  const integrationAction = useMutation({
    mutationFn: ({ provider, action }: { provider: string; action: 'connect' | 'disconnect' | 'sync' }) =>
      api(`/profile/integrations/${provider}`, {
        method: 'POST',
        body: { action, account_hint: p?.identity?.email },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['user-profile'] });
      push('Application connection updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not update integration', 'error'),
  });

  const createToken = useMutation({
    mutationFn: () => api('/profile/api-tokens', { method: 'POST', body: tokenForm }),
    onSuccess: (res: any) => {
      setNewTokenSecret(res.data?.plaintext_token ?? null);
      setTokenForm({ name: '', expires_in_days: 90, scopes: ['read:crm', 'read:tasks'] });
      qc.invalidateQueries({ queryKey: ['user-profile-tokens'] });
      push('Personal API token created — copy it now');
    },
    onError: (e: any) => push(e.message ?? 'Could not generate API token', 'error'),
  });

  const revokeToken = useMutation({
    mutationFn: (id: string) => api(`/profile/api-tokens/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['user-profile-tokens'] });
      push('API token revoked');
    },
    onError: (e: any) => push(e.message ?? 'Could not revoke API token', 'error'),
  });

  const submitSupport = useMutation({
    mutationFn: () => api('/profile/support', { method: 'POST', body: supportForm }),
    onSuccess: () => {
      setSupportForm({ subject: '', category: 'account', priority: 'normal', description: '' });
      qc.invalidateQueries({ queryKey: ['user-profile-support'] });
      push('Support request submitted');
    },
    onError: (e: any) => push(e.message ?? 'Could not submit request', 'error'),
  });

  const groupedPermissions = useMemo(() => {
    const perms: string[] = p?.work?.permissions ?? [];
    if (perms.includes('*')) {
      return [{ module: 'Full Workspace Access', actions: ['All modules & administrative permissions (*)'] }];
    }
    const byMod = new Map<string, string[]>();
    for (const perm of perms) {
      const [mod, act] = perm.split(':');
      const list = byMod.get(mod) ?? [];
      list.push(act === '*' ? 'full access' : act);
      byMod.set(mod, list);
    }
    return Array.from(byMod.entries()).map(([module, actions]) => ({
      module: titleCase(module),
      actions,
    }));
  }, [p?.work?.permissions]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      await savePersonal.mutateAsync({ avatar_url: dataUrl });
    } catch (err: any) {
      push(err?.message ?? 'Could not upload photo', 'error');
    } finally {
      e.target.value = '';
    }
  };

  if (profileRes.isLoading || !p || !prefsForm) {
    return <Spinner label="Loading user profile" />;
  }

  const sectionMeta = PROFILE_SECTIONS.find((s) => s.key === activeSection) ?? PROFILE_SECTIONS[0];
  const oooActive = Boolean(prefsForm.availability?.ooo_enabled);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[12px] muted">FLO360 Account Center</div>
          <h1 className="page-title">{sectionMeta.label}</h1>
          <p className="page-sub">{sectionMeta.desc}</p>
        </div>
        <div className="flex items-center gap-2">
          {oooActive ? <span className="badge badge-warning">Out of office</span> : <span className="badge badge-success">Available</span>}
          <span className="badge badge-info">
            <ShieldCheck size={12} /> {p.security.mfa_enabled ? `MFA (${p.security.mfa_method.toUpperCase()})` : 'Email OTP on login'}
          </span>
        </div>
      </div>

      <div className="profile-shell">
        {/* ======================== LEFT USER PROFILE SIDEBAR ======================== */}
        <aside className="card p-3 space-y-3">
          <div className="p-3 rounded-2xl" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
            <div className="flex items-center gap-3">
              <Avatar name={p.identity.full_name} src={p.identity.avatar_url} size={46} />
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-semibold truncate">{p.identity.full_name}</div>
                <div className="text-[12px] font-medium truncate" style={{ color: 'var(--accent-sky-strong)' }}>
                  {p.work.role_name}
                </div>
                <div className="text-[11.5px] muted truncate">{p.workspace?.name ?? me?.tenant?.name}</div>
              </div>
            </div>
          </div>

          <nav className="space-y-0.5" aria-label="User Profile Sections">
            {PROFILE_SECTIONS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`profile-nav-item ${activeSection === item.key ? 'active' : ''}`}
                onClick={() => setSection(item.key)}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <button
              type="button"
              className="profile-nav-item"
              style={{ color: 'var(--danger)' }}
              onClick={logout}
            >
              <LogOut size={15} />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* ======================== RIGHT CONTENT AREA ======================== */}
        <section className="space-y-4 min-w-0">
          {/* 1. MY PROFILE (OVERVIEW) */}
          {activeSection === 'overview' && (
            <>
              <div className="card card-pad">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-4">
                    <div className="relative">
                      <Avatar name={p.identity.full_name} src={p.identity.avatar_url} size={76} />
                      <button
                        type="button"
                        className="btn btn-icon btn-sm absolute -bottom-1 -right-1 rounded-full"
                        style={{ width: 28, height: 28 }}
                        onClick={() => fileRef.current?.click()}
                        title="Change profile photo"
                      >
                        <Camera size={13} />
                      </button>
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={handlePhotoUpload}
                      />
                    </div>
                    <div>
                      <h2 className="text-[20px] font-semibold tracking-tight">{p.identity.full_name}</h2>
                      <div className="text-[13.5px] soft">
                        {p.work.title ?? p.work.role_name} · {p.work.department ?? 'Workspace Member'}
                      </div>
                      <div className="flex items-center gap-2 mt-2 flex-wrap">
                        <span className="badge badge-info">{p.work.role_name}</span>
                        {p.work.employee_code ? <span className="badge mono">{p.work.employee_code}</span> : null}
                        <Badge value={p.work.employment_status} />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()}>
                      <Camera size={13} /> Upload photo
                    </button>
                    {p.identity.avatar_url ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => savePersonal.mutate({ avatar_url: null })}
                      >
                        Remove photo
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-6 pt-5" style={{ borderTop: '1px solid var(--line)' }}>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-3)' }}>
                    <div className="text-[11.5px] muted">Work Email</div>
                    <div className="text-[13px] font-medium mt-0.5 truncate">{p.identity.email}</div>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-3)' }}>
                    <div className="text-[11.5px] muted">Mobile / Contact</div>
                    <div className="text-[13px] font-medium mt-0.5">{p.identity.mobile || p.identity.phone || 'Not set'}</div>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-3)' }}>
                    <div className="text-[11.5px] muted">Active Workspace</div>
                    <div className="text-[13px] font-medium mt-0.5">{p.workspace?.name}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="card card-pad">
                  <div className="text-[13px] font-semibold">Security Posture</div>
                  <p className="text-[12px] muted mt-1">
                    {p.security.mfa_enabled ? `MFA enabled via ${p.security.mfa_method.toUpperCase()}` : 'Email OTP required on login'}
                    {' · '}
                    {sessionsRes.data?.data?.filter((s) => !s.is_revoked).length ?? p.security.active_sessions_count} active device(s)
                  </p>
                  <button type="button" className="btn btn-sm mt-3" onClick={() => setSection('security')}>
                    Manage security
                  </button>
                </div>

                <div className="card card-pad">
                  <div className="text-[13px] font-semibold">Availability & Hours</div>
                  <p className="text-[12px] muted mt-1">
                    {prefsForm.availability.working_hours_start} – {prefsForm.availability.working_hours_end} ({prefsForm.locale.timezone})
                  </p>
                  <button type="button" className="btn btn-sm mt-3" onClick={() => setSection('locale')}>
                    Configure schedule
                  </button>
                </div>

                <div className="card card-pad">
                  <div className="text-[13px] font-semibold">Workspace Access</div>
                  <p className="text-[12px] muted mt-1">
                    Member of {me?.tenants?.length ?? 1} authorized workspace(s).
                  </p>
                  <button type="button" className="btn btn-sm mt-3" onClick={() => setSection('workspace')}>
                    Switch workspace
                  </button>
                </div>
              </div>
            </>
          )}

          {/* 2. PERSONAL INFORMATION */}
          {activeSection === 'personal' && (
            <div className="card card-pad space-y-5">
              <div>
                <h2 className="text-[16px] font-semibold">Personal Details</h2>
                <p className="text-[12.5px] muted">Update your contact information, address, and bio visible to your organization.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="label">Full Name</label>
                  <input
                    className="input"
                    value={personalForm.full_name}
                    onChange={(e) => setPersonalForm((f) => ({ ...f, full_name: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label">Work Email (Account Identity)</label>
                  <input className="input" value={p.identity.email} disabled />
                </div>
                <div>
                  <label className="label">Mobile Number</label>
                  <input
                    className="input"
                    value={personalForm.mobile}
                    placeholder="+91 98XXXXXXXX"
                    onChange={(e) => setPersonalForm((f) => ({ ...f, mobile: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label">Work / Direct Phone</label>
                  <input
                    className="input"
                    value={personalForm.phone}
                    placeholder="+91 80XXXXXXXX"
                    onChange={(e) => setPersonalForm((f) => ({ ...f, phone: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label">Date of Birth</label>
                  <input
                    className="input"
                    type="date"
                    value={personalForm.date_of_birth}
                    onChange={(e) => setPersonalForm((f) => ({ ...f, date_of_birth: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label">Residential / Mailing Address</label>
                  <input
                    className="input"
                    value={personalForm.address}
                    placeholder="City, State, Country"
                    onChange={(e) => setPersonalForm((f) => ({ ...f, address: e.target.value }))}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="label">Bio / Role Summary</label>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={personalForm.bio}
                    placeholder="Brief introduction, focus territories, or responsibilities..."
                    onChange={(e) => setPersonalForm((f) => ({ ...f, bio: e.target.value }))}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={savePersonal.isPending || personalForm.full_name.trim().length < 2}
                  onClick={() =>
                    savePersonal.mutate({
                      ...personalForm,
                      date_of_birth: personalForm.date_of_birth || null,
                    })
                  }
                >
                  {savePersonal.isPending ? 'Saving…' : 'Save personal information'}
                </button>
              </div>
            </div>
          )}

          {/* 3. WORK INFORMATION */}
          {activeSection === 'work' && (
            <>
              <div className="card card-pad space-y-5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-[16px] font-semibold">Employment & Organization</h2>
                    <p className="text-[12.5px] muted">
                      {p.capabilities.canEditWorkInfo
                        ? 'HR / Admin permissions active — you can update employment details.'
                        : 'Employee ID, department, reporting manager and employment status are managed by HR/Admin.'}
                    </p>
                  </div>
                  {!p.capabilities.canEditWorkInfo ? (
                    <span className="badge"><Lock size={11} /> HR / Admin controlled</span>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="label">Employee ID</label>
                    <input
                      className="input mono"
                      value={workForm.employee_code}
                      disabled={!p.capabilities.canEditWorkInfo}
                      onChange={(e) => setWorkForm((f) => ({ ...f, employee_code: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label">Department</label>
                    <input
                      className="input"
                      value={workForm.department}
                      disabled={!p.capabilities.canEditWorkInfo}
                      onChange={(e) => setWorkForm((f) => ({ ...f, department: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label">Designation / Title</label>
                    <input
                      className="input"
                      value={workForm.title}
                      disabled={!p.capabilities.canEditWorkInfo}
                      onChange={(e) => setWorkForm((f) => ({ ...f, title: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label">Reporting Manager</label>
                    {p.capabilities.canEditWorkInfo ? (
                      <select
                        className="select"
                        value={workForm.reporting_manager_id}
                        onChange={(e) => setWorkForm((f) => ({ ...f, reporting_manager_id: e.target.value }))}
                      >
                        <option value="">None (Top-level / Executive)</option>
                        {(p.hr_directory ?? []).map((u: any) => (
                          <option key={u.id} value={u.id}>
                            {u.full_name} {u.title ? `· ${u.title}` : ''}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="input"
                        value={p.work.reporting_manager?.full_name ?? 'None assigned'}
                        disabled
                      />
                    )}
                  </div>
                  <div>
                    <label className="label">Joining Date</label>
                    <input
                      className="input"
                      type="date"
                      value={workForm.joining_date}
                      disabled={!p.capabilities.canEditWorkInfo}
                      onChange={(e) => setWorkForm((f) => ({ ...f, joining_date: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label">Employment Status</label>
                    <select
                      className="select"
                      value={workForm.employment_status}
                      disabled={!p.capabilities.canEditWorkInfo}
                      onChange={(e) => setWorkForm((f) => ({ ...f, employment_status: e.target.value }))}
                    >
                      <option value="active">Active</option>
                      <option value="probation">Probation</option>
                      <option value="on_leave">On Leave</option>
                      <option value="notice">Notice Period</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>

                {p.capabilities.canEditWorkInfo ? (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={saveWork.isPending}
                      onClick={() =>
                        saveWork.mutate({
                          ...workForm,
                          reporting_manager_id: workForm.reporting_manager_id || null,
                          joining_date: workForm.joining_date || null,
                        })
                      }
                    >
                      {saveWork.isPending ? 'Saving…' : 'Update work information'}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Reporting Hierarchy */}
              <div className="card card-pad space-y-4">
                <div className="flex items-center gap-2">
                  <Users size={16} style={{ color: 'var(--accent-sky-strong)' }} />
                  <h2 className="text-[16px] font-semibold">Reporting Hierarchy</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-xl" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                    <div className="text-[11px] uppercase tracking-wider muted font-semibold mb-2">Reports To</div>
                    {p.work.reporting_manager ? (
                      <div className="flex items-center gap-3">
                        <Avatar
                          name={p.work.reporting_manager.full_name}
                          src={p.work.reporting_manager.avatar_url}
                          size={36}
                        />
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-semibold truncate">{p.work.reporting_manager.full_name}</div>
                          <div className="text-[12px] muted truncate">{p.work.reporting_manager.title ?? p.work.reporting_manager.email}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[13px] muted">Executive / Top-level reporting line</div>
                    )}
                  </div>

                  <div className="p-3.5 rounded-xl" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                    <div className="text-[11px] uppercase tracking-wider muted font-semibold mb-2">
                      Direct Reports ({p.work.direct_reports?.length ?? 0})
                    </div>
                    {!(p.work.direct_reports?.length) ? (
                      <div className="text-[13px] muted">No direct reports assigned in this workspace.</div>
                    ) : (
                      <div className="space-y-2 max-h-44 overflow-auto">
                        {p.work.direct_reports.map((dr: any) => (
                          <div key={dr.id} className="flex items-center gap-2.5">
                            <Avatar name={dr.full_name} src={dr.avatar_url} size={28} />
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-medium truncate">{dr.full_name}</div>
                              <div className="text-[11px] muted truncate">{dr.title ?? dr.department}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Assigned Roles & Permissions (Read-Only) */}
              <div className="card card-pad space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="text-[16px] font-semibold">Assigned Role & Permissions</h2>
                    <p className="text-[12.5px] muted">Read-only summary of your effective access in {p.workspace?.name}.</p>
                  </div>
                  <span className="badge badge-info">{p.work.role_name}</span>
                </div>
                {p.work.role_description ? (
                  <p className="text-[12.5px] soft">{p.work.role_description}</p>
                ) : null}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {groupedPermissions.map((gp) => (
                    <div key={gp.module} className="p-3 rounded-xl" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                      <div className="text-[12.5px] font-semibold">{gp.module}</div>
                      <div className="text-[11.5px] muted mt-1">{gp.actions.join(', ')}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* 4. SECURITY & PASSWORD */}
          {activeSection === 'security' && (
            <>
              <div className="card card-pad space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="text-[16px] font-semibold">Change Password</h2>
                    <p className="text-[12.5px] muted">
                      Requires current password verification. Last changed: {p.security.password_changed_at ? fmtDateTime(p.security.password_changed_at) : 'Not recorded'}
                    </p>
                  </div>
                  <KeyRound size={18} style={{ color: 'var(--ink-muted)' }} />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="label">Current Password</label>
                    <input
                      className="input"
                      type="password"
                      value={pwdForm.currentPassword}
                      onChange={(e) => setPwdForm((f) => ({ ...f, currentPassword: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label">New Password</label>
                    <input
                      className="input"
                      type="password"
                      placeholder="Minimum 8 characters"
                      value={pwdForm.newPassword}
                      onChange={(e) => setPwdForm((f) => ({ ...f, newPassword: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label">Confirm New Password</label>
                    <input
                      className="input"
                      type="password"
                      value={pwdForm.confirmPassword}
                      onChange={(e) => setPwdForm((f) => ({ ...f, confirmPassword: e.target.value }))}
                    />
                    {pwdForm.confirmPassword && pwdForm.confirmPassword !== pwdForm.newPassword ? (
                      <div className="hint" style={{ color: 'var(--danger)' }}>Passwords do not match.</div>
                    ) : null}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pwdForm.revokeOtherSessions}
                    onChange={(e) => setPwdForm((f) => ({ ...f, revokeOtherSessions: e.target.checked }))}
                  />
                  Sign out of all other active devices when changing password
                </label>

                <div className="flex justify-end">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={
                      changePassword.isPending ||
                      !pwdForm.currentPassword ||
                      pwdForm.newPassword.length < 8 ||
                      pwdForm.newPassword !== pwdForm.confirmPassword
                    }
                    onClick={() => changePassword.mutate()}
                  >
                    {changePassword.isPending ? 'Updating…' : 'Update password'}
                  </button>
                </div>
              </div>

              {/* MFA */}
              <div className="card card-pad space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-[16px] font-semibold">Multi-Factor Authentication (MFA)</h2>
                    <p className="text-[12.5px] muted">
                      Email verification OTP is required at every login. You can also configure an authenticator app or generate backup recovery codes.
                    </p>
                  </div>
                  {p.security.mfa_enabled ? (
                    <span className="badge badge-success"><ShieldCheck size={12} /> Enabled ({p.security.mfa_method.toUpperCase()})</span>
                  ) : (
                    <span className="badge badge-success"><ShieldCheck size={12} /> Email OTP Active</span>
                  )}
                </div>

                {mfaSetupInfo ? (
                  <div className="p-4 rounded-xl space-y-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                    <div className="text-[13px] font-semibold flex items-center gap-2">
                      <CheckCircle2 size={15} style={{ color: 'var(--success)' }} /> MFA Configured — Save Your Recovery Details
                    </div>
                    {mfaSetupInfo.setup_secret ? (
                      <div className="text-[12px] muted">
                        Setup key: <code className="mono font-semibold">{mfaSetupInfo.setup_secret}</code>
                      </div>
                    ) : (
                      <div className="text-[12px] muted">
                        One-time verification codes will be emailed to <span className="font-semibold">{mfaSetupInfo.delivery_email || p.identity.email}</span> whenever you sign in.
                      </div>
                    )}
                    <div>
                      <div className="text-[12px] font-medium mb-1">One-time backup codes (shown once):</div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {mfaSetupInfo.backup_codes.map((c) => (
                          <div key={c} className="px-2.5 py-1.5 rounded-lg mono text-[12px] text-center" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                            {c}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center gap-3 flex-wrap">
                  <select
                    className="select w-full sm:w-[240px]"
                    value={mfaMethod}
                    onChange={(e) => setMfaMethod(e.target.value as 'totp' | 'email' | 'authenticator')}
                  >
                    <option value="totp">Authenticator App (TOTP)</option>
                    <option value="authenticator">Microsoft Authenticator</option>
                    <option value="email">Email One-Time Code</option>
                  </select>
                  {!p.security.mfa_enabled ? (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => setMfaModal('enable')}>
                      Enable MFA
                    </button>
                  ) : (
                    <>
                      {mfaMethod !== p.security.mfa_method ? (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setMfaModal('update')}>
                          Save MFA method
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-sm" style={{ color: 'var(--danger)' }} onClick={() => setMfaModal('disable')}>
                        Disable MFA
                      </button>
                    </>
                  )}
                </div>
                {p.security.mfa_enabled && mfaMethod !== p.security.mfa_method ? (
                  <div className="text-[12px]" style={{ color: 'var(--brand)' }}>
                    Method selection changed to <span className="font-semibold">{mfaMethod.toUpperCase()}</span>. Click <strong>Save MFA method</strong> and enter your password to persist this change.
                  </div>
                ) : null}
              </div>

              {/* Recovery options */}
              <div className="card card-pad space-y-4">
                <div>
                  <h2 className="text-[16px] font-semibold">Recovery Options</h2>
                  <p className="text-[12.5px] muted">
                    Backup email and phone used to recover access. Changing recovery details requires password confirmation.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="label">Recovery Email</label>
                    <input
                      className="input"
                      type="email"
                      placeholder="personal@example.com"
                      value={recoveryForm.recovery_email}
                      onChange={(e) => setRecoveryForm((f) => ({ ...f, recovery_email: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label">Recovery Phone</label>
                    <input
                      className="input"
                      placeholder="+91 98XXXXXXXX"
                      value={recoveryForm.recovery_phone}
                      onChange={(e) => setRecoveryForm((f) => ({ ...f, recovery_phone: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label">Current Password (Required)</label>
                    <input
                      className="input"
                      type="password"
                      placeholder="Confirm password to save"
                      value={recoveryForm.currentPassword}
                      onChange={(e) => setRecoveryForm((f) => ({ ...f, currentPassword: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={saveRecovery.isPending || !recoveryForm.currentPassword}
                    onClick={() => saveRecovery.mutate()}
                  >
                    {saveRecovery.isPending ? 'Saving…' : 'Save recovery options'}
                  </button>
                </div>
              </div>
            </>
          )}

          {/* 5. DEVICES & SESSIONS */}
          {activeSection === 'sessions' && (
            <div className="card card-pad space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-[16px] font-semibold">Active Devices & Sessions</h2>
                  <p className="text-[12.5px] muted">
                    Revoking a session immediately invalidates its server-side access across FLO360.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ color: 'var(--danger)' }}
                  disabled={revokeOthers.isPending}
                  onClick={() => revokeOthers.mutate()}
                >
                  <LogOut size={13} /> Sign out from all other devices
                </button>
              </div>

              {sessionsRes.isLoading ? (
                <Spinner label="Loading active sessions" />
              ) : !(sessionsRes.data?.data?.length) ? (
                <EmptyState title="No recorded sessions" body="Your active browser sessions will appear here." />
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                  {sessionsRes.data.data.map((s: any) => (
                    <div key={s.id} className="py-3.5 flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="grid place-items-center rounded-xl shrink-0" style={{ width: 38, height: 38, background: 'var(--surface-3)' }}>
                          {/iOS|Android/i.test(s.os ?? '') ? <Smartphone size={17} /> : <Monitor size={17} />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13.5px] font-semibold">{s.device_name}</span>
                            {s.is_current ? <span className="badge badge-success">Current session</span> : null}
                            {s.is_revoked ? <span className="badge badge-danger">Signed out</span> : null}
                          </div>
                          <div className="text-[12px] muted mt-0.5">
                            {s.tenant_name ? `${s.tenant_name} · ` : ''}
                            IP {s.ip_address ?? 'unknown'} · Last active {relative(s.last_seen_at)} · Signed in {fmtDateTime(s.created_at)}
                          </div>
                        </div>
                      </div>
                      {!s.is_current && !s.is_revoked ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={revokeSession.isPending}
                          onClick={() => revokeSession.mutate(s.id)}
                        >
                          Sign out device
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 6. NOTIFICATION PREFERENCES */}
          {activeSection === 'notifications' && (
            <div className="card card-pad space-y-5">
              <div>
                <h2 className="text-[16px] font-semibold">Delivery Channels & Alert Matrix</h2>
                <p className="text-[12.5px] muted">Choose how you receive CRM, task, and escalation notifications.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                {(['in_app', 'email', 'whatsapp'] as const).map((ch) => (
                  <label key={ch} className="p-3.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                    <span className="text-[13px] font-medium">
                      {ch === 'in_app' ? 'In-App Alerts' : ch === 'email' ? 'Email Notifications' : 'WhatsApp Alerts'}
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(prefsForm.notifications.channels[ch])}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          notifications: {
                            ...prev.notifications,
                            channels: { ...prev.notifications.channels, [ch]: e.target.checked },
                          },
                        }))
                      }
                    />
                  </label>
                ))}
                <div>
                  <label className="label">Summary Digest</label>
                  <select
                    className="select"
                    value={prefsForm.notifications.digest_frequency}
                    onChange={(e) =>
                      setPrefsForm((prev: any) => ({
                        ...prev,
                        notifications: { ...prev.notifications, digest_frequency: e.target.value },
                      }))
                    }
                  >
                    <option value="instant">Instant</option>
                    <option value="daily">Daily Morning Brief</option>
                    <option value="weekly">Weekly Summary</option>
                  </select>
                </div>
              </div>

              <div className="table-wrap" style={{ border: '1px solid var(--line)' }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>In-App</th>
                      <th>Email</th>
                      <th>WhatsApp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {EVENT_ROWS.map((ev) => {
                      const activeList: string[] = prefsForm.notifications.events[ev.key] ?? [];
                      const toggle = (ch: string) => {
                        const nextList = activeList.includes(ch)
                          ? activeList.filter((x) => x !== ch)
                          : [...activeList, ch];
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          notifications: {
                            ...prev.notifications,
                            events: { ...prev.notifications.events, [ev.key]: nextList },
                          },
                        }));
                      };
                      return (
                        <tr key={ev.key}>
                          <td className="font-medium">{ev.label}</td>
                          <td><input type="checkbox" checked={activeList.includes('in_app')} onChange={() => toggle('in_app')} /></td>
                          <td><input type="checkbox" checked={activeList.includes('email')} onChange={() => toggle('email')} /></td>
                          <td><input type="checkbox" checked={activeList.includes('whatsapp')} onChange={() => toggle('whatsapp')} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={savePrefs.isPending}
                  onClick={() => savePrefs.mutate({ notifications: prefsForm.notifications })}
                >
                  {savePrefs.isPending ? 'Saving…' : 'Save notification preferences'}
                </button>
              </div>
            </div>
          )}

          {/* 7. APPEARANCE & PREFERENCES */}
          {activeSection === 'appearance' && (
            <div className="card card-pad space-y-5">
              <div>
                <h2 className="text-[16px] font-semibold">Appearance & Personal Dashboard</h2>
                <p className="text-[12.5px] muted">Customize theme mode, sidebar defaults, and which widgets appear on your dashboard.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="label">Color Mode</label>
                  <select
                    className="select"
                    value={prefsForm.appearance.theme}
                    onChange={(e) =>
                      setPrefsForm((prev: any) => ({
                        ...prev,
                        appearance: { ...prev.appearance, theme: e.target.value },
                      }))
                    }
                  >
                    <option value="light">Light Mode (Warm Stone)</option>
                    <option value="dark">Dark Mode (Obsidian & Lime)</option>
                  </select>
                </div>
                <div>
                  <label className="label">Dashboard Density</label>
                  <select
                    className="select"
                    value={prefsForm.appearance.dashboard_layout}
                    onChange={(e) =>
                      setPrefsForm((prev: any) => ({
                        ...prev,
                        appearance: { ...prev.appearance, dashboard_layout: e.target.value },
                      }))
                    }
                  >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(prefsForm.appearance.sidebar_collapsed_default)}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          appearance: { ...prev.appearance, sidebar_collapsed_default: e.target.checked },
                        }))
                      }
                    />
                    Keep main sidebar collapsed by default
                  </label>
                </div>
              </div>

              <div className="pt-3" style={{ borderTop: '1px solid var(--line)' }}>
                <div className="text-[13.5px] font-semibold mb-3">Personal Dashboard Widgets</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {WIDGET_OPTIONS.map((w) => (
                    <label
                      key={w.key}
                      className="p-3 rounded-xl flex items-start justify-between gap-3 cursor-pointer"
                      style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium">{w.label}</div>
                        <div className="text-[11.5px] muted mt-0.5">{w.desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={prefsForm.appearance.dashboard_widgets?.[w.key] !== false}
                        onChange={(e) =>
                          setPrefsForm((prev: any) => ({
                            ...prev,
                            appearance: {
                              ...prev.appearance,
                              dashboard_widgets: {
                                ...prev.appearance.dashboard_widgets,
                                [w.key]: e.target.checked,
                              },
                            },
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={savePrefs.isPending}
                  onClick={() => savePrefs.mutate({ appearance: prefsForm.appearance })}
                >
                  {savePrefs.isPending ? 'Saving…' : 'Save appearance & widgets'}
                </button>
              </div>
            </div>
          )}

          {/* 8. LANGUAGE, TIME ZONE, WORKING HOURS & OUT OF OFFICE */}
          {activeSection === 'locale' && (
            <div className="space-y-4">
              <div className="card card-pad space-y-4">
                <div>
                  <h2 className="text-[16px] font-semibold">Language, Regional Format & Currency</h2>
                  <p className="text-[12.5px] muted">Set your preferred date/time conventions, time zone, and currency display.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="label">Language</label>
                    <select
                      className="select"
                      value={prefsForm.locale.language}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          locale: { ...prev.locale, language: e.target.value },
                        }))
                      }
                    >
                      <option value="en-IN">English (India)</option>
                      <option value="en-US">English (US)</option>
                      <option value="en-GB">English (UK)</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">Date Format</label>
                    <select
                      className="select"
                      value={prefsForm.locale.date_format}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          locale: { ...prev.locale, date_format: e.target.value },
                        }))
                      }
                    >
                      <option value="DD MMM YYYY">DD MMM YYYY (11 Dec 2026)</option>
                      <option value="DD/MM/YYYY">DD/MM/YYYY (11/12/2026)</option>
                      <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-11)</option>
                      <option value="MM/DD/YYYY">MM/DD/YYYY (12/11/2026)</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">Time Zone</label>
                    <select
                      className="select"
                      value={prefsForm.locale.timezone}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          locale: { ...prev.locale, timezone: e.target.value },
                        }))
                      }
                    >
                      <option value="Asia/Kolkata">Asia/Kolkata (IST · UTC+5:30)</option>
                      <option value="Asia/Dubai">Asia/Dubai (GST · UTC+4:00)</option>
                      <option value="Asia/Singapore">Asia/Singapore (SGT · UTC+8:00)</option>
                      <option value="Europe/London">Europe/London (GMT/BST)</option>
                      <option value="America/New_York">America/New_York (EST/EDT)</option>
                      <option value="UTC">UTC</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">Time Format</label>
                    <select
                      className="select"
                      value={prefsForm.locale.time_format}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          locale: { ...prev.locale, time_format: e.target.value },
                        }))
                      }
                    >
                      <option value="12h">12-hour (02:30 PM)</option>
                      <option value="24h">24-hour (14:30)</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">Currency Display</label>
                    <select
                      className="select"
                      value={prefsForm.locale.currency}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          locale: { ...prev.locale, currency: e.target.value },
                        }))
                      }
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="AED">AED (د.إ)</option>
                      <option value="SGD">SGD (S$)</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">Default Task Calendar View</label>
                    <select
                      className="select"
                      value={prefsForm.availability.default_calendar_view}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          availability: { ...prev.availability, default_calendar_view: e.target.value },
                        }))
                      }
                    >
                      <option value="day">Day</option>
                      <option value="week">Week</option>
                      <option value="month">Month</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="card card-pad space-y-4">
                <div>
                  <h2 className="text-[16px] font-semibold">Working Hours & Out-of-Office Status</h2>
                  <p className="text-[12.5px] muted">
                    Synchronizes with Task Calendar scheduling and Lead Allocation availability.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="label">Workday Start</label>
                    <input
                      className="input"
                      type="time"
                      value={prefsForm.availability.working_hours_start}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          availability: { ...prev.availability, working_hours_start: e.target.value },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className="label">Workday End</label>
                    <input
                      className="input"
                      type="time"
                      value={prefsForm.availability.working_hours_end}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          availability: { ...prev.availability, working_hours_end: e.target.value },
                        }))
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="label">Working Days</label>
                  <div className="flex flex-wrap gap-2">
                    {WORKING_DAYS.map((day) => {
                      const active = (prefsForm.availability.working_days ?? []).includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                          onClick={() => {
                            const list: string[] = prefsForm.availability.working_days ?? [];
                            const next = active ? list.filter((d) => d !== day) : [...list, day];
                            if (next.length === 0) return;
                            setPrefsForm((prev: any) => ({
                              ...prev,
                              availability: { ...prev.availability, working_days: next },
                            }));
                          }}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 space-y-3" style={{ borderTop: '1px solid var(--line)' }}>
                  <label className="flex items-center gap-2 text-[13.5px] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(prefsForm.availability.ooo_enabled)}
                      onChange={(e) =>
                        setPrefsForm((prev: any) => ({
                          ...prev,
                          availability: { ...prev.availability, ooo_enabled: e.target.checked },
                        }))
                      }
                    />
                    Enable Out-of-Office (pauses auto lead allocation to you)
                  </label>

                  {prefsForm.availability.ooo_enabled ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="label">From Date</label>
                        <input
                          className="input"
                          type="date"
                          value={prefsForm.availability.ooo_start ?? ''}
                          onChange={(e) =>
                            setPrefsForm((prev: any) => ({
                              ...prev,
                              availability: { ...prev.availability, ooo_start: e.target.value || null },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <label className="label">Until Date</label>
                        <input
                          className="input"
                          type="date"
                          value={prefsForm.availability.ooo_end ?? ''}
                          onChange={(e) =>
                            setPrefsForm((prev: any) => ({
                              ...prev,
                              availability: { ...prev.availability, ooo_end: e.target.value || null },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <label className="label">Approval Delegate (Out-of-Office Backup)</label>
                        <select
                          className="select"
                          value={prefsForm.availability.delegate_user_id ?? ''}
                          onChange={(e) =>
                            setPrefsForm((prev: any) => ({
                              ...prev,
                              availability: { ...prev.availability, delegate_user_id: e.target.value || null },
                            }))
                          }
                        >
                          <option value="">Auto-route to next eligible approver</option>
                          {(teamRes.data?.data ?? [])
                            .filter((m: any) => m.id !== p.identity.id)
                            .map((m: any) => (
                              <option key={m.id} value={m.id}>
                                {m.full_name} {m.role_name ? `(${m.role_name})` : ''}
                              </option>
                            ))}
                        </select>
                        <div className="hint">Approvals routed to you will automatically delegate to this colleague while OOO.</div>
                      </div>
                      <div>
                        <label className="label">Out-of-Office Note / Message</label>
                        <input
                          className="input"
                          value={prefsForm.availability.ooo_message ?? ''}
                          placeholder="e.g. Travelling until Monday; urgent approvals handled by Priya Menon."
                          onChange={(e) =>
                            setPrefsForm((prev: any) => ({
                              ...prev,
                              availability: { ...prev.availability, ooo_message: e.target.value },
                            }))
                          }
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={savePrefs.isPending}
                    onClick={() =>
                      savePrefs.mutate({
                        locale: prefsForm.locale,
                        availability: prefsForm.availability,
                      })
                    }
                  >
                    {savePrefs.isPending ? 'Saving…' : 'Save locale & availability'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 9. WORKSPACE & ORGANIZATION */}
          {activeSection === 'workspace' && (
            <div className="space-y-4">
              <div className="card card-pad">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="text-[11.5px] uppercase tracking-wider muted font-semibold">Current Organization</div>
                    <h2 className="text-[19px] font-semibold mt-1">{p.workspace?.legal_name || p.workspace?.name}</h2>
                    <div className="text-[13px] muted mt-0.5">
                      Code: <span className="mono">{p.workspace?.code}</span>
                      {p.workspace?.gstin ? <> · GSTIN <span className="mono">{p.workspace.gstin}</span></> : null}
                      {p.workspace?.city ? ` · ${p.workspace.city}, ${p.workspace.state}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="badge badge-info">{titleCase(p.workspace?.plan)} Plan</span>
                    <Badge value={p.workspace?.status} />
                  </div>
                </div>
              </div>

              <div className="card card-pad space-y-3">
                <div>
                  <h2 className="text-[16px] font-semibold">Authorized Workspaces</h2>
                  <p className="text-[12.5px] muted">
                    Switching workspaces revalidates your tenant membership, role permissions, and active session server-side.
                  </p>
                </div>
                <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                  {(me?.tenants ?? []).map((t) => {
                    const isCurrent = t.id === me?.tenant?.id;
                    return (
                      <div key={t.id} className="py-3.5 flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="grid place-items-center rounded-xl text-[12px] font-bold shrink-0"
                            style={{ width: 38, height: 38, background: t.brand_color ?? '#0062D1', color: '#fff' }}
                          >
                            {t.logo_initials || t.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[14px] font-semibold flex items-center gap-2 flex-wrap">
                              <span>{t.name}</span>
                              {isCurrent ? <span className="badge badge-success">Active</span> : null}
                            </div>
                            <div className="text-[12px] muted">
                              {t.code} · {titleCase(t.plan)} · Your role: {t.role_name ?? 'Member'}
                            </div>
                          </div>
                        </div>
                        {!isCurrent ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => void switchTenant(t.id)}
                          >
                            Switch workspace
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* 10. CONNECTED APPLICATIONS & AUTHORIZED API TOKENS */}
          {activeSection === 'integrations' && (
            <div className="space-y-4">
              <div className="card card-pad space-y-4">
                <div>
                  <h2 className="text-[16px] font-semibold">Connected Applications</h2>
                  <p className="text-[12.5px] muted">
                    Authorize Microsoft 365, Outlook Calendar, WhatsApp Business, or Google Workspace sync for your profile.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {(p.connected_apps ?? []).map((app: any) => {
                    const connected = app.status === 'connected';
                    return (
                      <div key={app.provider} className="p-4 rounded-2xl flex flex-col justify-between gap-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-[14px] font-semibold">{app.name}</div>
                            <Badge value={connected ? 'active' : 'inactive'} label={connected ? 'Connected' : 'Not connected'} />
                          </div>
                          <div className="text-[11px] muted mt-0.5">{app.category}</div>
                          <p className="text-[12.5px] soft mt-2 leading-relaxed">{app.description}</p>
                          {connected && app.account_hint ? (
                            <div className="text-[11.5px] muted mt-2">
                              Account: <span className="font-medium">{app.account_hint}</span>
                              {app.last_synced_at ? ` · Synced ${relative(app.last_synced_at)}` : ''}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          {connected ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={integrationAction.isPending}
                                onClick={() => integrationAction.mutate({ provider: app.provider, action: 'sync' })}
                              >
                                <RefreshCw size={12} /> Sync now
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ color: 'var(--danger)' }}
                                disabled={integrationAction.isPending}
                                onClick={() => integrationAction.mutate({ provider: app.provider, action: 'disconnect' })}
                              >
                                Disconnect
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={integrationAction.isPending}
                              onClick={() => integrationAction.mutate({ provider: app.provider, action: 'connect' })}
                            >
                              Connect {app.name}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {canManageTokens ? (
                <div className="card card-pad space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h2 className="text-[16px] font-semibold flex items-center gap-2">
                        <Key size={16} /> Personal API Tokens
                      </h2>
                      <p className="text-[12.5px] muted">
                        Available only to authorized administrator / automation roles. Tokens are hashed server-side and shown once.
                      </p>
                    </div>
                  </div>

                  {newTokenSecret ? (
                    <div className="p-3.5 rounded-xl flex items-center justify-between gap-3 flex-wrap" style={{ background: 'var(--success-soft)', border: '1px solid var(--line)' }}>
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold">New API Token (copy now — will not be shown again):</div>
                        <code className="mono text-[12.5px] break-all">{newTokenSecret}</code>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          void navigator.clipboard?.writeText(newTokenSecret);
                          push('Token copied to clipboard');
                        }}
                      >
                        <Copy size={12} /> Copy
                      </button>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 md:grid-cols-[1fr_160px_auto] gap-3 items-end">
                    <div>
                      <label className="label">Token Label</label>
                      <input
                        className="input"
                        placeholder="e.g. PowerBI Connector or ERP Sync"
                        value={tokenForm.name}
                        onChange={(e) => setTokenForm((f) => ({ ...f, name: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="label">Expiry (days)</label>
                      <input
                        className="input"
                        type="number"
                        min={7}
                        max={365}
                        value={tokenForm.expires_in_days}
                        onChange={(e) => setTokenForm((f) => ({ ...f, expires_in_days: Number(e.target.value) || 90 }))}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={createToken.isPending || tokenForm.name.trim().length < 2}
                      onClick={() => createToken.mutate()}
                    >
                      <Plus size={14} /> Generate token
                    </button>
                  </div>

                  {tokensRes.isLoading ? (
                    <Spinner label="Loading tokens" />
                  ) : !(tokensRes.data?.data?.length) ? (
                    <div className="text-[12.5px] muted py-2">No personal API tokens created yet.</div>
                  ) : (
                    <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                      {tokensRes.data.data.map((tk: any) => (
                        <div key={tk.id} className="py-3 flex items-center justify-between gap-3 flex-wrap">
                          <div>
                            <div className="text-[13.5px] font-semibold flex items-center gap-2">
                              <span>{tk.name}</span>
                              <code className="text-[11.5px] muted mono">{tk.token_prefix}…</code>
                              {tk.revoked_at ? <span className="badge badge-danger">Revoked</span> : <span className="badge badge-success">Active</span>}
                            </div>
                            <div className="text-[11.5px] muted mt-0.5">
                              Created {fmtDate(tk.created_at)} · Expires {fmtDate(tk.expires_at)}
                            </div>
                          </div>
                          {!tk.revoked_at ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ color: 'var(--danger)' }}
                              onClick={() => revokeToken.mutate(tk.id)}
                            >
                              <Trash2 size={13} /> Revoke
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {/* 11. LOGIN & ACTIVITY HISTORY */}
          {activeSection === 'activity' && (
            <div className="card card-pad space-y-4">
              <div>
                <h2 className="text-[16px] font-semibold">Login & Account Activity History</h2>
                <p className="text-[12.5px] muted">Audit trail of sign-ins, password updates, MFA changes, and workspace events.</p>
              </div>
              {activityRes.isLoading ? (
                <Spinner label="Loading account activity" />
              ) : !(activityRes.data?.data?.length) ? (
                <EmptyState title="No recent account activity" body="Logins and security events for your account will appear here." />
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                  {activityRes.data.data.map((ev: any) => (
                    <div key={ev.id} className="py-3 flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-medium">
                          {ev.summary || `${titleCase(ev.action)} · ${titleCase(ev.entity)}`}
                        </div>
                        <div className="text-[12px] muted mt-0.5">
                          <span className="badge mr-2">{titleCase(ev.entity)}</span>
                          {ev.tenant_name ? `${ev.tenant_name} · ` : ''}
                          {ev.ip ? `IP ${ev.ip}` : 'Internal event'}
                        </div>
                      </div>
                      <div className="text-[11.5px] muted mono shrink-0">
                        {fmtDateTime(ev.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 12. HELP & SUPPORT */}
          {activeSection === 'support' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {[
                  { title: 'Tasks & Activities Guide', body: 'Learn how to manage My Tasks, recurring schedules, and call/meeting logs.', to: '/tasks' },
                  { title: 'Security & MFA Setup', body: 'Best practices for authenticator apps, session management, and password hygiene.', action: () => setSection('security') },
                  { title: 'Lead Allocation Rules', body: 'Configure round-robin, load-balanced, and territory assignment workflows.', to: '/leads/allocation' },
                ].map((doc) => (
                  <div key={doc.title} className="card card-pad flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[14px] font-semibold">
                        <BookOpen size={15} style={{ color: 'var(--accent-sky-strong)' }} /> {doc.title}
                      </div>
                      <p className="text-[12.5px] muted mt-1.5 leading-relaxed">{doc.body}</p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm mt-3 self-start"
                      onClick={() => (doc.to ? navigate(doc.to) : doc.action?.())}
                    >
                      Open guide
                    </button>
                  </div>
                ))}
              </div>

              <div className="card card-pad space-y-4">
                <div>
                  <h2 className="text-[16px] font-semibold">Submit Support or Assistance Request</h2>
                  <p className="text-[12.5px] muted">Need role adjustments, account assistance, or integration help? Notify workspace admins directly.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-1">
                    <label className="label">Category</label>
                    <select
                      className="select"
                      value={supportForm.category}
                      onChange={(e) => setSupportForm((f) => ({ ...f, category: e.target.value }))}
                    >
                      <option value="account">Account & Profile</option>
                      <option value="permissions">Roles & Permissions</option>
                      <option value="integrations">Connected Applications</option>
                      <option value="billing">Billing & Plan</option>
                      <option value="bug">Issue / Bug Report</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="md:col-span-1">
                    <label className="label">Priority</label>
                    <select
                      className="select"
                      value={supportForm.priority}
                      onChange={(e) => setSupportForm((f) => ({ ...f, priority: e.target.value }))}
                    >
                      <option value="low">Low</option>
                      <option value="normal">Normal</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                  <div className="md:col-span-1">
                    <label className="label">Subject</label>
                    <input
                      className="input"
                      placeholder="Brief summary of request"
                      value={supportForm.subject}
                      onChange={(e) => setSupportForm((f) => ({ ...f, subject: e.target.value }))}
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="label">Details</label>
                    <textarea
                      className="textarea"
                      rows={3}
                      placeholder="Describe what you need help with..."
                      value={supportForm.description}
                      onChange={(e) => setSupportForm((f) => ({ ...f, description: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={submitSupport.isPending || supportForm.subject.trim().length < 4 || supportForm.description.trim().length < 10}
                    onClick={() => submitSupport.mutate()}
                  >
                    {submitSupport.isPending ? 'Submitting…' : 'Submit request'}
                  </button>
                </div>
              </div>

              <div className="card card-pad space-y-3">
                <div className="text-[15px] font-semibold">My Support Requests</div>
                {supportRes.isLoading ? (
                  <Spinner label="Loading requests" />
                ) : !(supportRes.data?.data?.length) ? (
                  <div className="text-[12.5px] muted">You have not submitted any support requests yet.</div>
                ) : (
                  <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                    {supportRes.data.data.map((sr: any) => (
                      <div key={sr.id} className="py-3 flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[13.5px] font-semibold">{sr.subject}</div>
                          <div className="text-[12px] muted mt-0.5">{sr.description}</div>
                          <div className="text-[11px] muted mt-1">
                            {titleCase(sr.category)} · {titleCase(sr.priority)} priority · {fmtDateTime(sr.created_at)}
                          </div>
                        </div>
                        <Badge value={sr.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Password confirmation modal for MFA toggle */}
      <Modal
        open={Boolean(mfaModal)}
        title={
          mfaModal === 'enable'
            ? 'Confirm Password to Enable MFA'
            : mfaModal === 'update'
              ? 'Confirm Password to Update MFA Method'
              : 'Confirm Password to Disable MFA'
        }
        onClose={() => { setMfaModal(null); setMfaPassword(''); }}
        width={420}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => { setMfaModal(null); setMfaPassword(''); }}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!mfaPassword || toggleMfa.isPending}
              onClick={() => toggleMfa.mutate()}
            >
              {toggleMfa.isPending
                ? 'Verifying…'
                : mfaModal === 'enable'
                  ? 'Enable MFA'
                  : mfaModal === 'update'
                    ? 'Update MFA Method'
                    : 'Disable MFA'}
            </button>
          </>
        }
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (mfaPassword && !toggleMfa.isPending) toggleMfa.mutate();
          }}
        >
          <p className="text-[13px] muted">
            {mfaModal === 'disable'
              ? 'Enter your current account password to disable Multi-Factor Authentication.'
              : `Enter your current account password to configure MFA via ${mfaMethod === 'email' ? 'Email One-Time Code' : mfaMethod === 'authenticator' ? 'Microsoft Authenticator' : 'Authenticator App (TOTP)'}.`}
          </p>
          <div>
            <label className="label">Current Password</label>
            <input
              className="input"
              type="password"
              autoFocus
              value={mfaPassword}
              onChange={(e) => setMfaPassword(e.target.value)}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
