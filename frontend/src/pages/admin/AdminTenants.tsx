import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, Check, Eraser, Eye, EyeOff, LogIn, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDateTime, initials, inr, titleCase } from '@/lib/format';

export default function AdminTenants() {
  const { me, refresh, directLoginTenant } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [form, setForm] = useState({
    name: '', code: '', mode: 'saas', plan: 'growth',
    adminEmail: '', adminPassword: '', gstin: '', stateCode: '29',
    modules: ['sales', 'commercial', 'finance', 'delivery', 'support', 'automation', 'analytics'] as string[],
  });
  const [modulesTarget, setModulesTarget] = useState<any | null>(null);
  const [editModules, setEditModules] = useState<string[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [confirmCode, setConfirmCode] = useState('');
  const [clearTarget, setClearTarget] = useState<any | null>(null);
  const [clearConfirmCode, setClearConfirmCode] = useState('');
  const [loggingInId, setLoggingInId] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<any | null>(null);
  const [declineReason, setDeclineReason] = useState('');

  const tenants = useQuery({ queryKey: ['admin-tenants'], queryFn: () => api<{ data: any[]; meta?: { modules?: string[]; module_catalogue?: Array<{ key: string; label: string; description: string }> } }>('/admin/tenants') });
  const moduleCatalogue = tenants.data?.meta?.module_catalogue ?? [
    { key: 'project_flow', label: 'Project Flow', description: 'Dedicated 20-stage project-based sales lifecycle with AI BOQ Intelligence.' },
    { key: 'sales', label: 'Sales & CRM', description: 'Standard leads, accounts, contacts, and opportunities.' },
    { key: 'commercial', label: 'Commercial', description: 'Products, quotations, orders, and contracts.' },
    { key: 'finance', label: 'Finance & GST', description: 'Invoices, GST compliance, and payments.' },
    { key: 'delivery', label: 'Delivery', description: 'Project delivery and milestones.' },
    { key: 'support', label: 'Support', description: 'Helpdesk and SLA tickets.' },
    { key: 'marketing', label: 'Marketing', description: 'Campaigns and demand generation.' },
    { key: 'partners', label: 'Partners', description: 'Channel partners and deal registrations.' },
    { key: 'automation', label: 'Automation', description: 'Approvals and workflows.' },
    { key: 'analytics', label: 'Analytics', description: 'Reports and BI.' },
    { key: 'portal', label: 'Customer Portal', description: 'External customer portal.' },
  ];
  const toggleFormModule = (key: string) => {
    setForm((prev) => {
      if (key === 'project_flow') {
        const has = prev.modules.includes('project_flow');
        return { ...prev, modules: has ? ['sales', 'commercial', 'finance', 'delivery', 'support', 'analytics'] : ['project_flow'] };
      }
      const next = prev.modules.includes(key)
        ? prev.modules.filter((m) => m !== key)
        : [...prev.modules.filter((m) => m !== 'project_flow'), key];
      return { ...prev, modules: next };
    });
  };
  const toggleEditModule = (key: string) => {
    setEditModules((prev) => {
      if (key === 'project_flow') {
        return prev.includes('project_flow') ? ['sales', 'commercial', 'finance', 'analytics'] : ['project_flow'];
      }
      return prev.includes(key)
        ? prev.filter((m) => m !== key)
        : [...prev.filter((m) => m !== 'project_flow'), key];
    });
  };
  const planRequests = useQuery({
    queryKey: ['admin-plan-requests'],
    queryFn: () => api<{ data: any[] }>('/admin/plan-requests'),
    enabled: Boolean(me?.user?.is_platform_admin),
  });

  const approvePlanReq = useMutation({
    mutationFn: (id: string) => api(`/admin/plan-requests/${id}/approve`, { method: 'POST', body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['admin-plan-requests'] });
      await qc.invalidateQueries({ queryKey: ['admin-tenants'] });
      await qc.invalidateQueries({ queryKey: ['admin-settings'] });
      await refresh();
      push('Plan change approved and activated');
    },
    onError: (e: any) => push(e.message ?? 'Could not approve plan request', 'error'),
  });

  const rejectPlanReq = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(`/admin/plan-requests/${id}/reject`, { method: 'POST', body: { reason } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['admin-plan-requests'] });
      await qc.invalidateQueries({ queryKey: ['admin-settings'] });
      setDeclineTarget(null);
      setDeclineReason('');
      push('Plan change request declined');
    },
    onError: (e: any) => push(e.message ?? 'Could not decline plan request', 'error'),
  });

  const create = useMutation({
    mutationFn: () => api<{ data: any }>('/admin/tenants', { method: 'POST', body: form }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['admin-tenants'] });
      void refresh();
      setOpen(false);
      const d = res?.data;
      if (d?.admin_email && d?.initial_password) {
        push(`Tenant provisioned! Login: ${d.admin_email} / ${d.initial_password}`);
      } else {
        push('Tenant provisioned with roles and subscription');
      }
      setForm({
        name: '', code: '', mode: 'saas', plan: 'growth',
        adminEmail: '', adminPassword: '', gstin: '', stateCode: '29',
        modules: ['sales', 'commercial', 'finance', 'delivery', 'support', 'automation', 'analytics'],
      });
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) => api(`/admin/tenants/${id}`, { method: 'PATCH', body }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-tenants'] }); setModulesTarget(null); void refresh(); push('Tenant updated'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const directLogin = useMutation({
    mutationFn: async (tenant: any) => {
      setLoggingInId(tenant.id);
      await directLoginTenant(tenant.id);
      return tenant;
    },
    onSuccess: (tenant) => {
      push(`Signed in to ${tenant.name}`);
    },
    onError: (e: any) => push(e.message, 'error'),
    onSettled: () => setLoggingInId(null),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/admin/tenants/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      const name = deleteTarget?.name;
      qc.invalidateQueries({ queryKey: ['admin-tenants'] });
      void refresh();
      setDeleteTarget(null);
      setConfirmCode('');
      push(name ? `Tenant "${name}" deleted` : 'Tenant deleted');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const clearData = useMutation({
    mutationFn: (id: string) =>
      api<{ data: { tenant: { name: string }; totalDeleted: number } }>(`/admin/tenants/${id}/clear-data`, {
        method: 'POST',
        body: {},
      }),
    onSuccess: (res) => {
      const name = res?.data?.tenant?.name ?? clearTarget?.name ?? 'Tenant';
      const count = res?.data?.totalDeleted ?? 0;
      qc.invalidateQueries();
      void refresh();
      setClearTarget(null);
      setClearConfirmCode('');
      push(`Removed ${count} business record${count === 1 ? '' : 's'} from ${name}`);
    },
    onError: (e: any) => push(e.message ?? 'Could not clear tenant data', 'error'),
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
  const pendingPlanReqs = (planRequests.data?.data ?? []).filter((r: any) => r.status === 'pending');
  const deleteConfirmed =
    Boolean(deleteTarget) &&
    confirmCode.trim().toUpperCase() === String(deleteTarget.code ?? '').trim().toUpperCase();
  const clearConfirmed =
    Boolean(clearTarget) &&
    clearConfirmCode.trim().toUpperCase() === String(clearTarget.code ?? '').trim().toUpperCase();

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

      {pendingPlanReqs.length > 0 ? (
        <div className="card mb-4">
          <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <div className="text-[13.5px] font-semibold">Pending plan change requests</div>
              <div className="text-[12px] muted">{pendingPlanReqs.length} awaiting Super Admin approval</div>
            </div>
            <span className="badge badge-warning">{pendingPlanReqs.length} pending</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
            {pendingPlanReqs.map((r: any) => (
              <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold">
                    {r.tenant_name} <span className="mono muted">({r.tenant_code})</span>
                  </div>
                  <div className="text-[12px] muted mt-0.5">
                    {titleCase(r.current_plan)} → <strong>{titleCase(r.requested_plan)}</strong> ({r.requested_seats} seats)
                    {' · '}requested by {r.requester_name ?? r.requester_email ?? 'Workspace Admin'} · {fmtDateTime(r.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={approvePlanReq.isPending}
                    onClick={() => approvePlanReq.mutate(r.id)}
                  >
                    <Check size={13} /> Approve
                  </button>
                  <button
                    className="btn btn-sm"
                    style={{ color: 'var(--danger)' }}
                    disabled={rejectPlanReq.isPending}
                    onClick={() => { setDeclineTarget(r); setDeclineReason(''); }}
                  >
                    <X size={13} /> Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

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
              {rows.map((t) => {
                const isCurrent = t.id === me?.tenant?.id;
                return (
                  <tr key={t.id} style={{ cursor: 'default' }}>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <span className="grid place-items-center rounded-md text-[10px] font-bold"
                              style={{ width: 26, height: 26, background: t.brand_color ?? 'var(--violet)', color: 'var(--on-violet)' }}>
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
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <Badge value={t.mode === 'internal' ? 'brand' : 'info'} label={t.mode === 'internal' ? 'Internal' : 'SaaS'} />
                        {(t.modules ?? []).includes('project_flow') ? (
                          <Badge value="success" label="Project Flow" />
                        ) : null}
                      </div>
                    </td>
                    <td className="muted">{titleCase(t.subscription_plan ?? t.plan)}</td>
                    <td className="num">{t.user_count}</td>
                    <td className="num">{t.account_count}</td>
                    <td className="num mono">{inr(t.billed)}</td>
                    <td><Badge value={t.status} /></td>
                    <td className="num">
                      {me?.user?.is_platform_admin ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            className={`btn btn-sm ${isCurrent ? '' : 'btn-primary'}`}
                            disabled={isCurrent || t.status === 'suspended' || directLogin.isPending}
                            title={
                              isCurrent
                                ? 'You are currently signed in to this workspace'
                                : t.status === 'suspended'
                                  ? 'Activate this tenant before signing in'
                                  : `Sign directly into ${t.name}`
                            }
                            onClick={() => directLogin.mutate(t)}
                          >
                            <LogIn size={13} />
                            {loggingInId === t.id ? 'Signing in…' : isCurrent ? 'Current' : 'Login'}
                          </button>
                          <button
                            className="btn btn-sm"
                            style={{ color: 'var(--warning)' }}
                            disabled={clearData.isPending || directLogin.isPending}
                            title={`Remove all business data from ${t.name} while keeping users and settings`}
                            onClick={() => { setClearTarget(t); setClearConfirmCode(''); }}
                          >
                            <Eraser size={13} /> Clear data
                          </button>
                          {t.mode !== 'internal' ? (
                            <>
                              <button
                                className="btn btn-sm"
                                disabled={patch.isPending || directLogin.isPending}
                                onClick={() => { setModulesTarget(t); setEditModules(Array.isArray(t.modules) ? [...t.modules] : []); }}
                              >
                                Modules
                              </button>
                              <button
                                className="btn btn-sm"
                                disabled={patch.isPending || directLogin.isPending}
                                onClick={() => patch.mutate({ id: t.id, body: { status: t.status === 'active' ? 'suspended' : 'active' } })}
                              >
                                {t.status === 'active' ? 'Suspend' : 'Activate'}
                              </button>
                              <button
                                className="btn btn-sm"
                                style={{ color: 'var(--danger)' }}
                                disabled={isCurrent || directLogin.isPending}
                                title={isCurrent ? 'Switch to another workspace before deleting this tenant' : `Delete ${t.name}`}
                                onClick={() => { setDeleteTarget(t); setConfirmCode(''); }}
                              >
                                <Trash2 size={13} /> Delete
                              </button>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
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
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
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
          <div className="sm:col-span-2">
            <label className="label">Workspace admin email</label>
            <input className="input" value={form.adminEmail} onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} placeholder="owner@company.in" />
          </div>
          <div className="sm:col-span-2">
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
          <div className="sm:col-span-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <label className="label">Module selection</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
              {moduleCatalogue.map((mod) => {
                const selected = form.modules.includes(mod.key);
                const isPf = mod.key === 'project_flow';
                return (
                  <button
                    key={mod.key}
                    type="button"
                    onClick={() => toggleFormModule(mod.key)}
                    className={`text-left rounded-xl p-2.5 border transition ${isPf ? 'sm:col-span-2' : ''}`}
                    style={{
                      borderColor: selected ? (isPf ? '#0284c7' : 'var(--brand)') : 'var(--line)',
                      background: selected ? (isPf ? 'color-mix(in srgb, #0284c7 10%, var(--surface))' : 'var(--brand-soft)') : 'var(--surface)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold">{mod.label}</span>
                      <span className="badge text-[10px]" style={{ background: selected ? (isPf ? '#0284c7' : 'var(--brand)') : 'var(--surface-3)', color: selected ? '#fff' : 'var(--ink-muted)' }}>
                        {selected ? 'Selected' : 'Off'}
                      </span>
                    </div>
                    <div className="text-[11px] muted mt-0.5 leading-snug">{mod.description}</div>
                  </button>
                );
              })}
            </div>
            <div className="hint mt-1">Selecting <strong>Project Flow</strong> provisions a dedicated 20-stage project sales CRM without the legacy modules.</div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(modulesTarget)}
        title={`Modules · ${modulesTarget?.name ?? ''}`}
        onClose={() => setModulesTarget(null)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setModulesTarget(null)}>Cancel</button>
            <button
              className="btn btn-primary btn-sm"
              disabled={editModules.length === 0 || patch.isPending}
              onClick={() => modulesTarget && patch.mutate({ id: modulesTarget.id, body: { modules: editModules } })}
            >
              {patch.isPending ? 'Saving…' : 'Save modules'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {moduleCatalogue.map((mod) => {
            const selected = editModules.includes(mod.key);
            const isPf = mod.key === 'project_flow';
            return (
              <button
                key={mod.key}
                type="button"
                onClick={() => toggleEditModule(mod.key)}
                className={`text-left rounded-xl p-2.5 border transition ${isPf ? 'sm:col-span-2' : ''}`}
                style={{
                  borderColor: selected ? (isPf ? '#0284c7' : 'var(--brand)') : 'var(--line)',
                  background: selected ? (isPf ? 'color-mix(in srgb, #0284c7 10%, var(--surface))' : 'var(--brand-soft)') : 'var(--surface)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold">{mod.label}</span>
                  <span className="badge text-[10px]" style={{ background: selected ? (isPf ? '#0284c7' : 'var(--brand)') : 'var(--surface-3)', color: selected ? '#fff' : 'var(--ink-muted)' }}>
                    {selected ? 'Enabled' : 'Off'}
                  </span>
                </div>
                <div className="text-[11px] muted mt-0.5 leading-snug">{mod.description}</div>
              </button>
            );
          })}
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        title="Delete tenant"
        width={460}
        onClose={() => { if (!remove.isPending) { setDeleteTarget(null); setConfirmCode(''); } }}
        footer={
          <>
            <button
              className="btn btn-sm"
              disabled={remove.isPending}
              onClick={() => { setDeleteTarget(null); setConfirmCode(''); }}
            >
              Cancel
            </button>
            <button
              className="btn btn-danger btn-sm"
              disabled={!deleteConfirmed || remove.isPending}
              onClick={() => deleteTarget && remove.mutate(deleteTarget.id)}
            >
              <Trash2 size={13} />
              {remove.isPending ? 'Deleting…' : 'Delete tenant'}
            </button>
          </>
        }
      >
        {deleteTarget ? (
          <div className="space-y-4">
            <div
              className="flex items-start gap-2.5 rounded-xl p-3 text-[13px]"
              style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">This action cannot be undone.</div>
                <div className="mt-0.5 opacity-90">
                  Deleting <strong>{deleteTarget.name}</strong> ({deleteTarget.code}) will permanently remove its workspace, subscription, {deleteTarget.user_count} user membership{Number(deleteTarget.user_count) === 1 ? '' : 's'}, {deleteTarget.account_count} account{Number(deleteTarget.account_count) === 1 ? '' : 's'}, and all associated CRM, commercial, finance, project, and support records.
                </div>
              </div>
            </div>
            <div>
              <label className="label">
                Type <span className="mono">{deleteTarget.code}</span> to confirm deletion
              </label>
              <input
                className="input mono"
                value={confirmCode}
                onChange={(e) => setConfirmCode(e.target.value)}
                placeholder={deleteTarget.code}
                autoFocus
              />
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(clearTarget)}
        title="Clear all tenant data"
        width={460}
        onClose={() => { if (!clearData.isPending) { setClearTarget(null); setClearConfirmCode(''); } }}
        footer={
          <>
            <button
              className="btn btn-sm"
              disabled={clearData.isPending}
              onClick={() => { setClearTarget(null); setClearConfirmCode(''); }}
            >
              Cancel
            </button>
            <button
              className="btn btn-danger btn-sm"
              disabled={!clearConfirmed || clearData.isPending}
              onClick={() => clearTarget && clearData.mutate(clearTarget.id)}
            >
              <Eraser size={13} />
              {clearData.isPending ? 'Clearing…' : 'Clear all data'}
            </button>
          </>
        }
      >
        {clearTarget ? (
          <div className="space-y-4">
            <div
              className="flex items-start gap-2.5 rounded-xl p-3 text-[13px]"
              style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">This permanently removes all business data.</div>
                <div className="mt-0.5 opacity-90">
                  All leads, accounts, contacts, opportunities, products, quotations, sales orders, contracts, invoices, payments, projects, tickets, tasks, activities, AI records, notifications, audit logs, and sync records in <strong>{clearTarget.name}</strong> ({clearTarget.code}) will be deleted. Users, roles, and workspace settings will be kept.
                </div>
              </div>
            </div>
            <div>
              <label className="label">
                Type <span className="mono">{clearTarget.code}</span> to confirm clearing all data
              </label>
              <input
                className="input mono"
                value={clearConfirmCode}
                onChange={(e) => setClearConfirmCode(e.target.value)}
                placeholder={clearTarget.code}
                autoFocus
              />
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(declineTarget)}
        title="Decline plan change request"
        width={420}
        onClose={() => !rejectPlanReq.isPending && setDeclineTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="btn btn-sm"
              disabled={rejectPlanReq.isPending}
              onClick={() => setDeclineTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={rejectPlanReq.isPending}
              onClick={() => declineTarget && rejectPlanReq.mutate({ id: declineTarget.id, reason: declineReason.trim() })}
            >
              {rejectPlanReq.isPending ? 'Declining…' : 'Decline request'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {declineTarget ? (
            <div className="text-[12.5px] muted">
              {declineTarget.tenant_name}: {titleCase(declineTarget.current_plan)} → {titleCase(declineTarget.requested_plan)}
            </div>
          ) : null}
          <div>
            <label className="label">Optional reason</label>
            <textarea
              className="textarea"
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="Reason shared with workspace administrator…"
              autoFocus
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
