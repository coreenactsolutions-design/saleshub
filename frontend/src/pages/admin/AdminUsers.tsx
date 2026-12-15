import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Eye, EyeOff, UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Avatar, Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDateTime } from '@/lib/format';

const EMPTY_MEMBER = { email: '', fullName: '', roleId: '', title: '', password: '' };

export default function AdminUsers() {
  const { can, me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState(EMPTY_MEMBER);
  const [removeTarget, setRemoveTarget] = useState<any | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<{
    fullName: string;
    email: string;
    password: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const users = useQuery({ queryKey: ['admin-users'], queryFn: () => api<{ data: any[] }>('/admin/users') });
  const roles = useQuery({ queryKey: ['admin-roles'], queryFn: () => api<{ data: any[] }>('/admin/roles') });

  const add = useMutation({
    mutationFn: () =>
      api<{ data: { email: string; full_name: string; initial_password?: string } }>('/admin/users', {
        method: 'POST',
        body: {
          email: form.email.trim(),
          fullName: form.fullName.trim(),
          roleId: form.roleId,
          title: form.title.trim() || undefined,
          ...(form.password.trim() ? { password: form.password.trim() } : {}),
        },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['admin-roles'] });
      qc.invalidateQueries({ queryKey: ['me'] });
      setOpen(false);
      setShowPassword(false);
      setForm(EMPTY_MEMBER);
      if (res.data?.initial_password) {
        setCreatedCredentials({
          fullName: res.data.full_name,
          email: res.data.email,
          password: res.data.initial_password,
        });
        setCopied(false);
      }
      push('Member added to the workspace');
    },
    onError: (e: any) => push(e.message ?? 'Could not add member', 'error'),
  });

  const update = useMutation({
    mutationFn: ({ userId, patch }: { userId: string; patch: any }) =>
      api(`/admin/users/${userId}`, { method: 'PATCH', body: patch }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['admin-roles'] });
      qc.invalidateQueries({ queryKey: ['me'] });
      push('Member updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not update member', 'error'),
  });

  const remove = useMutation({
    mutationFn: (userId: string) => api(`/admin/users/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['admin-roles'] });
      qc.invalidateQueries({ queryKey: ['me'] });
      setRemoveTarget(null);
      push('Member removed from workspace');
    },
    onError: (e: any) => push(e.message ?? 'Could not remove member', 'error'),
  });

  const copyPassword = async () => {
    if (!createdCredentials?.password) return;
    try {
      await navigator.clipboard.writeText(createdCredentials.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      push('Copy failed — please select and copy the password manually', 'error');
    }
  };

  if (users.isLoading) return <Spinner />;
  const rows = users.data?.data ?? [];
  const roleRows = roles.data?.data ?? [];
  const hasCustomRoles = roleRows.some((r) => !r.is_system);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Users</h1>
          <p className="page-sub">
            {rows.length} {rows.length === 1 ? 'person' : 'people'} in {me?.tenant?.name} · seats {me?.subscription?.seats_used}/{me?.subscription?.seats}
          </p>
        </div>
        {can('users:write') ? (
          <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
            <UserPlus size={14} /> Add member
          </button>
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
                        {roleRows.map((r) => (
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
        onClose={() => !add.isPending && setOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={add.isPending} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!form.email.trim() || !form.fullName.trim() || !form.roleId || add.isPending}
              onClick={() => add.mutate()}
            >
              {add.isPending ? 'Adding…' : 'Add member'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Email</label>
            <input
              type="email"
              className="input"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="person@company.in"
            />
          </div>
          <div>
            <label className="label">Full name</label>
            <input
              className="input"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="e.g. Ananya Sharma"
            />
          </div>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="label !mb-0">Role</label>
              {!hasCustomRoles && can('roles:write') ? (
                <Link
                  to="/admin/roles"
                  onClick={() => setOpen(false)}
                  className="text-[11.5px] font-medium hover:underline"
                  style={{ color: 'var(--brand)' }}
                >
                  Create custom roles →
                </Link>
              ) : null}
            </div>
            <select className="select" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
              <option value="">Select a role…</option>
              {roleRows.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Title</label>
            <input
              className="input"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Account Executive"
            />
          </div>
          <div>
            <label className="label">Initial password (optional)</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                className="input !pr-10"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Min 8 chars, or leave blank to auto-generate"
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <p className="hint mt-1">
              If left blank, a temporary password is generated once and shown after creation. Email OTP is verified on every sign-in.
            </p>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(createdCredentials)}
        title="Temporary password generated"
        width={440}
        onClose={() => setCreatedCredentials(null)}
        footer={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreatedCredentials(null)}>
            Done
          </button>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] muted">
            Share these sign-in details with <strong>{createdCredentials?.fullName}</strong>. This temporary password is shown only once.
          </p>
          <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
            <div>
              <div className="text-[11px] muted uppercase tracking-wide">Email</div>
              <div className="text-[13px] font-medium mono">{createdCredentials?.email}</div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] muted uppercase tracking-wide">Temporary password</div>
                <div className="text-[14px] font-semibold mono">{createdCredentials?.password}</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={copyPassword}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(removeTarget)}
        title="Remove workspace member"
        width={420}
        onClose={() => !remove.isPending && setRemoveTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={remove.isPending} onClick={() => setRemoveTarget(null)}>
              Cancel
            </button>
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
