import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Check, Plus, ShieldCheck, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, Badge, Modal, Spinner, useToast } from '../components/ui';
import { fmtDate, fmtDateTime, initials, inr, titleCase } from '../lib/format';

/* ------------------------------- USERS -------------------------------- */
export function AdminUsers() {
  const { can, me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: '', fullName: '', roleId: '', title: '' });

  const users = useQuery({ queryKey: ['admin-users'], queryFn: () => api<{ data: any[] }>('/admin/users') });
  const roles = useQuery({ queryKey: ['admin-roles'], queryFn: () => api<{ data: any[] }>('/admin/roles') });

  const add = useMutation({
    mutationFn: () => api('/admin/users', { method: 'POST', body: form }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setOpen(false);
      setForm({ email: '', fullName: '', roleId: '', title: '' });
      push('Member added to the workspace');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const update = useMutation({
    mutationFn: ({ userId, patch }: { userId: string; patch: any }) =>
      api(`/admin/users/${userId}`, { method: 'PATCH', body: patch }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-users'] }); push('Member updated'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (users.isLoading) return <Spinner />;
  const rows = users.data?.data ?? [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Users</h1>
          <p className="page-sub">{rows.length} people in {me?.tenant?.name} · seats {me?.subscription?.seats_used}/{me?.subscription?.seats}</p>
        </div>
        {can('users:write') ? (
          <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><UserPlus size={14} /> Add member</button>
        ) : null}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>Member</th><th>Role</th><th>Title</th><th>Status</th><th>Last login</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.membership_id} style={{ cursor: 'default' }}>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={u.full_name} />
                      <div>
                        <div className="cell-strong">{u.full_name}</div>
                        <div className="cell-sub">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {can('users:write') ? (
                      <select
                        className="select"
                        style={{ height: 30, width: 190, fontSize: 12.5 }}
                        value={u.role_id}
                        onChange={(e) => update.mutate({ userId: u.id, patch: { roleId: e.target.value } })}
                      >
                        {(roles.data?.data ?? []).map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </select>
                    ) : (
                      <Badge value={u.role_code} label={u.role_name} />
                    )}
                  </td>
                  <td className="muted">{u.title ?? '—'}</td>
                  <td><Badge value={u.status} /></td>
                  <td className="muted">{u.last_login_at ? fmtDateTime(u.last_login_at) : 'Never'}</td>
                  <td className="num">
                    {can('users:write') && u.id !== me?.user?.id ? (
                      <button
                        className="btn btn-sm"
                        style={{ color: u.status === 'active' ? 'var(--danger)' : 'var(--success)' }}
                        onClick={() => update.mutate({ userId: u.id, patch: { status: u.status === 'active' ? 'disabled' : 'active' } })}
                      >
                        {u.status === 'active' ? 'Disable' : 'Enable'}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={open}
        title="Add workspace member"
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={!form.email || !form.roleId || add.isPending} onClick={() => add.mutate()}>
              {add.isPending ? 'Adding…' : 'Add member'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Email</label>
            <input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="person@company.in" />
          </div>
          <div>
            <label className="label">Full name</label>
            <input className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </div>
          <div>
            <label className="label">Role</label>
            <select className="select" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
              <option value="">Select a role…</option>
              {(roles.data?.data ?? []).filter((r) => r.tenant_id).map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Title</label>
            <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Account Executive" />
          </div>
          <p className="hint">New people get the workspace default password and can change it after first sign-in.</p>
        </div>
      </Modal>
    </div>
  );
}

/* -------------------------------- ROLES ------------------------------- */
export function AdminRoles() {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<{ name: string; description: string; permissions: string[] }>({ name: '', description: '', permissions: [] });

  const roles = useQuery({ queryKey: ['admin-roles'], queryFn: () => api<{ data: any[]; meta: { modules: any[] } }>('/admin/roles') });
  const catalogue = roles.data?.meta?.modules ?? [];

  const create = useMutation({
    mutationFn: () => api('/admin/roles', { method: 'POST', body: form }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-roles'] }); setOpen(false); push('Role created'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const update = useMutation({
    mutationFn: ({ id, permissions }: { id: string; permissions: string[] }) =>
      api(`/admin/roles/${id}`, { method: 'PATCH', body: { permissions } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-roles'] }); push('Role permissions saved'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (roles.isLoading) return <Spinner />;
  const rows = roles.data?.data ?? [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Roles & permissions</h1>
          <p className="page-sub">Permissions are enforced by the API on every request — the UI only mirrors them.</p>
        </div>
        {can('roles:write') ? (
          <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><ShieldCheck size={14} /> New role</button>
        ) : null}
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        {rows.map((r) => (
          <div key={r.id} className="card card-pad">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[14px] font-semibold">{r.name}</div>
                <div className="text-[12px] muted mt-0.5">{r.description ?? '—'}</div>
              </div>
              <div className="text-right">
                <span className="badge">{r.user_count} users</span>
                {r.is_system ? <div className="text-[10.5px] muted mt-1">built-in</div> : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-1 mt-3" style={{ maxHeight: 96, overflow: 'hidden' }}>
              {(r.permissions ?? []).slice(0, 14).map((p: string) => (
                <span key={p} className="badge mono" style={{ fontSize: 10.5 }}>{p}</span>
              ))}
              {(r.permissions ?? []).length > 14 ? <span className="badge">+{r.permissions.length - 14}</span> : null}
            </div>
            {!r.is_system && can('roles:write') ? (
              <div className="mt-3">
                <select
                  className="select"
                  style={{ height: 30, fontSize: 12 }}
                  onChange={(e) => {
                    const preset = rows.find((x) => x.id === e.target.value);
                    if (preset) update.mutate({ id: r.id, permissions: preset.permissions });
                  }}
                  value=""
                >
                  <option value="">Copy permissions from…</option>
                  {rows.filter((x) => x.id !== r.id).map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <Modal
        open={open}
        title="Create role"
        width={720}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={!form.name || !form.permissions.length || create.isPending} onClick={() => create.mutate()}>
              Create role
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Role name</label>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label">Description</label>
              <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Permissions ({form.permissions.length} selected)</label>
            <div className="space-y-2 max-h-[42vh] overflow-auto pr-1">
              {catalogue.map((m: any) => (
                <div key={m.key} className="flex items-center gap-3 flex-wrap">
                  <span className="text-[12.5px] font-medium w-[150px]">{m.label}</span>
                  {m.actions.map((a: string) => {
                    const perm = `${m.key}:${a}`;
                    const on = form.permissions.includes(perm);
                    return (
                      <button
                        key={perm}
                        className="badge"
                        style={{
                          cursor: 'pointer',
                          background: on ? 'var(--brand-soft)' : 'var(--surface-3)',
                          color: on ? 'var(--brand)' : 'var(--ink-muted)',
                        }}
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            permissions: on ? f.permissions.filter((p) => p !== perm) : [...f.permissions, perm],
                          }))
                        }
                      >
                        {on ? <Check size={10} /> : null} {a}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ------------------------------- TENANTS ------------------------------ */
export function AdminTenants() {
  const { me, can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', mode: 'saas', plan: 'growth', adminEmail: '', gstin: '', stateCode: '29' });

  const tenants = useQuery({ queryKey: ['admin-tenants'], queryFn: () => api<{ data: any[] }>('/admin/tenants') });

  const create = useMutation({
    mutationFn: () => api('/admin/tenants', { method: 'POST', body: form }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-tenants'] }); setOpen(false); push('Tenant provisioned with roles and subscription'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) => api(`/admin/tenants/${id}`, { method: 'PATCH', body }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-tenants'] }); push('Tenant updated'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (tenants.isLoading) return <Spinner />;
  if (tenants.error) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Platform administration only</div>
        <div className="text-[13px] mt-1">This workspace is not visible to you as a platform administrator.</div>
      </div>
    );
  }
  const rows = tenants.data?.data ?? [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Tenants</h1>
          <p className="page-sub">Provision workspaces, modules and subscriptions. Internal and SaaS tenants share one codebase.</p>
        </div>
        {me?.user?.is_platform_admin ? (
          <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Building2 size={14} /> Provision tenant</button>
        ) : null}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Workspace</th><th>Mode</th><th>Plan</th>
                <th className="text-right">Users</th><th className="text-right">Accounts</th>
                <th className="text-right">Billed</th><th>Status</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} style={{ cursor: 'default' }}>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <span className="grid place-items-center rounded-md text-[10px] font-bold"
                            style={{ width: 26, height: 26, background: t.brand_color ?? '#4f46e5', color: '#fff' }}>
                        {initials(t.name)}
                      </span>
                      <div>
                        <div className="cell-strong">{t.name}</div>
                        <div className="cell-sub mono">{t.code} · {t.gstin ?? 'no GSTIN'}</div>
                      </div>
                    </div>
                  </td>
                  <td><Badge value={t.mode === 'internal' ? 'brand' : 'info'} label={t.mode === 'internal' ? 'Internal' : 'SaaS'} /></td>
                  <td className="muted">{titleCase(t.subscription_plan ?? t.plan)}</td>
                  <td className="num">{t.user_count}</td>
                  <td className="num">{t.account_count}</td>
                  <td className="num mono">{inr(t.billed)}</td>
                  <td><Badge value={t.status} /></td>
                  <td className="num">
                    {me?.user?.is_platform_admin && t.mode !== 'internal' ? (
                      <button
                        className="btn btn-sm"
                        onClick={() => patch.mutate({ id: t.id, body: { status: t.status === 'active' ? 'suspended' : 'active' } })}
                      >
                        {t.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={open}
        title="Provision a new tenant"
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={!form.name || !form.code || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? 'Provisioning…' : 'Provision tenant'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="label">Workspace name</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="label">Short code</label>
            <input className="input" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="NIM" />
          </div>
          <div>
            <label className="label">Mode</label>
            <select className="select" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
              <option value="saas">SaaS tenant</option>
              <option value="internal">Internal workspace</option>
            </select>
          </div>
          <div>
            <label className="label">Plan</label>
            <select className="select" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}>
              {['starter', 'growth', 'enterprise'].map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}
            </select>
          </div>
          <div>
            <label className="label">GSTIN</label>
            <input className="input" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
          </div>
          <div>
            <label className="label">GST state code</label>
            <input className="input" value={form.stateCode} onChange={(e) => setForm({ ...form, stateCode: e.target.value })} />
          </div>
          <div className="col-span-2">
            <label className="label">Workspace admin email</label>
            <input className="input" value={form.adminEmail} onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} placeholder="owner@company.in" />
            <div className="hint">Creates the workspace, all default roles, a subscription and the first admin membership.</div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* -------------------------------- AUDIT ------------------------------- */
export function AdminAudit() {
  const [q, setQ] = useState('');
  const audit = useQuery({
    queryKey: ['admin-audit', q],
    queryFn: () => api<{ data: any[] }>(`/admin/audit${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });

  if (audit.isLoading) return <Spinner />;
  const rows = audit.data?.data ?? [];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Audit log</h1>
          <p className="page-sub">Append-only trail of every create, update, approval and deletion.</p>
        </div>
        <input className="input" style={{ width: 260 }} placeholder="Search action or person…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>When</th><th>Who</th><th>Entity</th><th>Action</th><th>Summary</th><th>IP</th></tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} style={{ cursor: 'default' }}>
                  <td className="muted whitespace-nowrap">{fmtDateTime(a.created_at)}</td>
                  <td>{a.user_name ?? 'System'}</td>
                  <td><span className="badge">{a.entity}</span></td>
                  <td><Badge value={a.action} /></td>
                  <td>{a.summary ?? '—'}</td>
                  <td className="muted mono">{a.ip ?? '—'}</td>
                </tr>
              ))}
              {!rows.length ? <tr><td colSpan={6} className="text-center muted py-6">No audit entries.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- SETTINGS ----------------------------- */
export function AdminSettings() {
  const { can, refresh, me } = useAuth();
  const { push } = useToast();
  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: () => api<{ data: any }>('/admin/settings') });
  const [form, setForm] = useState<Record<string, any> | null>(null);

  const save = useMutation({
    mutationFn: () => api('/admin/settings', { method: 'PATCH', body: form }),
    onSuccess: () => { push('Workspace settings saved'); void refresh(); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (settings.isLoading) return <Spinner />;
  const tenant = settings.data?.data?.tenant ?? {};
  const values = form ?? tenant;
  const set = (k: string, v: any) => setForm({ ...values, [k]: v });

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Workspace settings</h1>
          <p className="page-sub">Legal identity, GST registration and branding used on invoices.</p>
        </div>
        {can('tenants:write') ? (
          <button className="btn btn-primary btn-sm" disabled={!form || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </button>
        ) : null}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)' }}>
        <div className="card card-pad">
          <div className="text-[14px] font-semibold mb-4">Business identity</div>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="label">Workspace name</label>
              <input className="input" value={values.name ?? ''} onChange={(e) => set('name', e.target.value)} />
            </div>
            <div className="col-span-2">
              <label className="label">Legal name</label>
              <input className="input" value={values.legal_name ?? ''} onChange={(e) => set('legal_name', e.target.value)} />
            </div>
            <div>
              <label className="label">GSTIN</label>
              <input className="input mono" value={values.gstin ?? ''} onChange={(e) => set('gstin', e.target.value)} />
            </div>
            <div>
              <label className="label">PAN</label>
              <input className="input mono" value={values.pan ?? ''} onChange={(e) => set('pan', e.target.value)} />
            </div>
            <div className="col-span-2">
              <label className="label">Registered address</label>
              <input className="input" value={values.address_line1 ?? ''} onChange={(e) => set('address_line1', e.target.value)} />
            </div>
            <div>
              <label className="label">City</label>
              <input className="input" value={values.city ?? ''} onChange={(e) => set('city', e.target.value)} />
            </div>
            <div>
              <label className="label">State</label>
              <input className="input" value={values.state ?? ''} onChange={(e) => set('state', e.target.value)} />
            </div>
            <div>
              <label className="label">GST state code</label>
              <input className="input" value={values.state_code ?? ''} onChange={(e) => set('state_code', e.target.value)} />
            </div>
            <div>
              <label className="label">PIN code</label>
              <input className="input" value={values.pincode ?? ''} onChange={(e) => set('pincode', e.target.value)} />
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card card-pad">
            <div className="text-[14px] font-semibold mb-3">Branding</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Brand colour</label>
                <input className="input" type="color" value={values.brand_color ?? '#4f46e5'} onChange={(e) => set('brand_color', e.target.value)} style={{ padding: 4 }} />
              </div>
              <div>
                <label className="label">Logo initials</label>
                <input className="input" value={values.logo_initials ?? ''} onChange={(e) => set('logo_initials', e.target.value.toUpperCase())} maxLength={3} />
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="text-[14px] font-semibold mb-3">Subscription</div>
            <dl className="kv" style={{ gridTemplateColumns: '110px 1fr' }}>
              <dt>Plan</dt><dd>{titleCase(me?.subscription?.plan ?? '—')}</dd>
              <dt>Seats</dt><dd>{me?.subscription?.seats_used}/{me?.subscription?.seats}</dd>
              <dt>Renews</dt><dd>{fmtDate(me?.subscription?.renews_on)}</dd>
              <dt>Mode</dt><dd>{me?.tenant?.mode === 'internal' ? 'Internal workspace' : 'SaaS tenant'}</dd>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1">
              {(me?.entitlements ?? []).map((m) => <span key={m} className="badge badge-brand">{titleCase(m)}</span>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
