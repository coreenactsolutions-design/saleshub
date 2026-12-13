import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Avatar, Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDateTime } from '@/lib/format';

export default function AdminUsers() {
  const { can, me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: '', fullName: '', roleId: '', title: '' });
  const [removeTarget, setRemoveTarget] = useState<any | null>(null);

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
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['me'] });
      push('Member updated');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const remove = useMutation({
    mutationFn: (userId: string) => api(`/admin/users/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['me'] });
      setRemoveTarget(null);
      push('Member removed from workspace');
    },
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
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          className="btn btn-sm"
                          style={{ color: u.status === 'active' ? 'var(--danger)' : 'var(--success)' }}
                          onClick={() => update.mutate({ userId: u.id, patch: { status: u.status === 'active' ? 'disabled' : 'active' } })}
                        >
                          {u.status === 'active' ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          className="btn btn-sm"
                          style={{ color: 'var(--danger)' }}
                          disabled={remove.isPending}
                          onClick={() => setRemoveTarget(u)}
                        >
                          Remove
                        </button>
                      </div>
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

      <Modal
        open={Boolean(removeTarget)}
        title="Remove workspace member"
        width={420}
        onClose={() => !remove.isPending && setRemoveTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={remove.isPending} onClick={() => setRemoveTarget(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={remove.isPending}
              onClick={() => removeTarget && remove.mutate(removeTarget.id)}
            >
              {remove.isPending ? 'Removing…' : 'Remove member'}
            </button>
          </>
        }
      >
        <p className="text-[13px] muted">
          Remove <strong>{removeTarget?.full_name}</strong> ({removeTarget?.email}) from {me?.tenant?.name}? Their active seat in this workspace will be released.
        </p>
      </Modal>
    </div>
  );
}
