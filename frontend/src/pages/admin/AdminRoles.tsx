import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';

export default function AdminRoles() {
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

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))' }}>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div key={m.key} className="flex items-center gap-2 sm:gap-3 flex-wrap">
                  <span className="text-[12.5px] font-medium w-full sm:w-[150px]">{m.label}</span>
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
