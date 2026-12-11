import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Eye, EyeOff } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { initials, inr, titleCase } from '@/lib/format';

export default function AdminTenants() {
  const { me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', mode: 'saas', plan: 'growth', adminEmail: '', adminPassword: '', gstin: '', stateCode: '29' });

  const tenants = useQuery({ queryKey: ['admin-tenants'], queryFn: () => api<{ data: any[] }>('/admin/tenants') });

  const create = useMutation({
    mutationFn: () => api<{ data: any }>('/admin/tenants', { method: 'POST', body: form }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['admin-tenants'] });
      setOpen(false);
      const d = res?.data;
      if (d?.admin_email && d?.initial_password) {
        push(`Tenant provisioned! Login: ${d.admin_email} / ${d.initial_password}`);
      } else {
        push('Tenant provisioned with roles and subscription');
      }
      setForm({ name: '', code: '', mode: 'saas', plan: 'growth', adminEmail: '', adminPassword: '', gstin: '', stateCode: '29' });
    },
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
                        <div className="cell-sub mono">
                          {t.code} · {t.gstin ?? 'no GSTIN'}{t.admin_email ? ` · ${t.admin_email}` : ''}
                        </div>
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
          </div>
          <div className="col-span-2">
            <label className="label">Workspace admin password (optional)</label>
            <div className="relative">
              <input
                className="input pr-9"
                type={showPass ? 'text' : 'password'}
                value={form.adminPassword}
                onChange={(e) => setForm({ ...form, adminPassword: e.target.value })}
                placeholder="Defaults to Welcome@123 (min 6 chars)"
                minLength={6}
              />
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm absolute right-1 top-1/2 -translate-y-1/2"
                onClick={() => setShowPass((s) => !s)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
              >
                {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
            <div className="hint">Creates the workspace, all default roles, a subscription and the first admin membership.</div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
