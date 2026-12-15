import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';

interface RoleForm {
  name: string;
  description: string;
  permissions: string[];
}

const EMPTY_FORM: RoleForm = { name: '', description: '', permissions: [] };

export default function AdminRoles() {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<any | null>(null);
  const [form, setForm] = useState<RoleForm>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  const roles = useQuery({
    queryKey: ['admin-roles'],
    queryFn: () => api<{ data: any[]; meta: { modules: any[] } }>('/admin/roles'),
  });
  const catalogue = roles.data?.meta?.modules ?? [];
  const allPerms: string[] = catalogue.flatMap((m: any) =>
    (m.actions ?? []).map((a: string) => `${m.key}:${a}`),
  );

  const expandPermissions = (perms: string[]): string[] => {
    const out = new Set<string>();
    for (const p of perms ?? []) {
      if (p === '*') {
        allPerms.forEach((ap) => out.add(ap));
      } else if (p.endsWith(':*')) {
        const modKey = p.slice(0, -2);
        const mod = catalogue.find((m: any) => m.key === modKey);
        (mod?.actions ?? []).forEach((a: string) => out.add(`${modKey}:${a}`));
      } else {
        out.add(p);
      }
    }
    return Array.from(out);
  };

  const openCreate = () => {
    setEditingRole(null);
    setForm(EMPTY_FORM);
    setEditorOpen(true);
  };

  const openEdit = (role: any) => {
    setEditingRole(role);
    setForm({
      name: role.name ?? '',
      description: role.description ?? '',
      permissions: expandPermissions(role.permissions ?? []),
    });
    setEditorOpen(true);
  };

  const saveRole = useMutation({
    mutationFn: () =>
      editingRole
        ? api(`/admin/roles/${editingRole.id}`, { method: 'PATCH', body: form })
        : api('/admin/roles', { method: 'POST', body: form }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-roles'] });
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setEditorOpen(false);
      setEditingRole(null);
      setForm(EMPTY_FORM);
      push(editingRole ? 'Role updated' : 'Role created');
    },
    onError: (e: any) => push(e.message ?? 'Could not save role', 'error'),
  });

  const deleteRole = useMutation({
    mutationFn: (id: string) => api(`/admin/roles/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-roles'] });
      setDeleteTarget(null);
      push('Role deleted');
    },
    onError: (e: any) => push(e.message ?? 'Could not delete role', 'error'),
  });

  const toggleModuleAll = (mod: any) => {
    const modPerms = (mod.actions ?? []).map((a: string) => `${mod.key}:${a}`);
    const allSelected = modPerms.every((p: string) => form.permissions.includes(p));
    setForm((f) => ({
      ...f,
      permissions: allSelected
        ? f.permissions.filter((p) => !modPerms.includes(p))
        : Array.from(new Set([...f.permissions, ...modPerms])),
    }));
  };

  if (roles.isLoading) return <Spinner />;
  const rows = roles.data?.data ?? [];
  const customRolesCount = rows.filter((r) => !r.is_system).length;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Roles & permissions</h1>
          <p className="page-sub">
            Create and manage custom roles for your workspace. Permissions are enforced by the API on every request.
          </p>
        </div>
        {can('roles:write') ? (
          <button className="btn btn-primary btn-sm" onClick={openCreate}>
            <ShieldCheck size={14} /> New role
          </button>
        ) : null}
      </div>

      {customRolesCount === 0 && can('roles:write') ? (
        <div className="card card-pad mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-[14px] font-semibold">No custom roles created yet</div>
            <div className="text-[12.5px] muted mt-0.5">
              Predefined roles are disabled. Create roles tailored to your team and assign them when adding users.
            </div>
          </div>
          <button className="btn btn-primary btn-sm shrink-0" onClick={openCreate}>
            <ShieldCheck size={14} /> Create first role
          </button>
        </div>
      ) : null}

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))' }}>
        {rows.map((r) => (
          <div key={r.id} className="card card-pad flex flex-col justify-between">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[14px] font-semibold">{r.name}</div>
                  <div className="text-[12px] muted mt-0.5">{r.description ?? '—'}</div>
                </div>
                <div className="text-right shrink-0">
                  <span className="badge">
                    {r.user_count} {r.user_count === 1 ? 'user' : 'users'}
                  </span>
                  {r.is_system ? <div className="text-[10.5px] muted mt-1">admin role</div> : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-1 mt-3" style={{ maxHeight: 96, overflow: 'hidden' }}>
                {(r.permissions ?? []).slice(0, 14).map((p: string) => (
                  <span key={p} className="badge mono" style={{ fontSize: 10.5 }}>{p}</span>
                ))}
                {(r.permissions ?? []).length > 14 ? (
                  <span className="badge">+{r.permissions.length - 14}</span>
                ) : null}
              </div>
            </div>

            {!r.is_system && can('roles:write') ? (
              <div className="mt-4 pt-3 flex items-center justify-end gap-2" style={{ borderTop: '1px solid var(--line)' }}>
                <button type="button" className="btn btn-sm" onClick={() => openEdit(r)}>
                  <Pencil size={12} /> Edit
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ color: 'var(--danger)' }}
                  onClick={() => setDeleteTarget(r)}
                >
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <Modal
        open={editorOpen}
        title={editingRole ? `Edit role — ${editingRole.name}` : 'Create role'}
        width={740}
        onClose={() => !saveRole.isPending && setEditorOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={saveRole.isPending} onClick={() => setEditorOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!form.name.trim() || !form.permissions.length || saveRole.isPending}
              onClick={() => saveRole.mutate()}
            >
              {saveRole.isPending ? 'Saving…' : editingRole ? 'Save changes' : 'Create role'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Role name</label>
              <input
                className="input"
                placeholder="e.g. Sales Executive, Billing Clerk"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Description</label>
              <input
                className="input"
                placeholder="Short summary of responsibilities"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="label !mb-0">Permissions ({form.permissions.length} selected)</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="text-[11.5px] font-medium hover:underline cursor-pointer"
                  style={{ color: 'var(--brand)' }}
                  onClick={() => setForm((f) => ({ ...f, permissions: allPerms }))}
                >
                  Select all
                </button>
                <span className="muted text-[11px]">·</span>
                <button
                  type="button"
                  className="text-[11.5px] font-medium hover:underline cursor-pointer muted"
                  onClick={() => setForm((f) => ({ ...f, permissions: [] }))}
                >
                  Clear all
                </button>
              </div>
            </div>
            <div className="space-y-2 max-h-[44vh] overflow-auto pr-1">
              {catalogue.map((m: any) => {
                const modPerms = (m.actions ?? []).map((a: string) => `${m.key}:${a}`);
                const allOn = modPerms.length > 0 && modPerms.every((p: string) => form.permissions.includes(p));
                return (
                  <div key={m.key} className="flex items-center gap-2 sm:gap-3 flex-wrap py-1" style={{ borderBottom: '1px solid var(--line)' }}>
                    <button
                      type="button"
                      onClick={() => toggleModuleAll(m)}
                      className="text-left text-[12.5px] font-medium w-full sm:w-[165px] hover:underline cursor-pointer"
                      style={{ color: allOn ? 'var(--brand)' : 'var(--ink)' }}
                      title="Toggle all permissions in this module"
                    >
                      {m.label}
                    </button>
                    {m.actions.map((a: string) => {
                      const perm = `${m.key}:${a}`;
                      const on = form.permissions.includes(perm);
                      return (
                        <button
                          type="button"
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
                );
              })}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        title="Delete role"
        width={430}
        onClose={() => !deleteRole.isPending && setDeleteTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={deleteRole.isPending} onClick={() => setDeleteTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={deleteRole.isPending || Number(deleteTarget?.user_count ?? 0) > 0}
              onClick={() => deleteTarget && deleteRole.mutate(deleteTarget.id)}
            >
              {deleteRole.isPending ? 'Deleting…' : 'Delete role'}
            </button>
          </>
        }
      >
        {Number(deleteTarget?.user_count ?? 0) > 0 ? (
          <p className="text-[13px] muted">
            <strong>{deleteTarget?.name}</strong> is currently assigned to{' '}
            <strong>{deleteTarget?.user_count}</strong> {deleteTarget?.user_count === 1 ? 'member' : 'members'}.
            Reassign those members to another role in <strong>Users</strong> before deleting this role.
          </p>
        ) : (
          <p className="text-[13px] muted">
            Permanently delete the <strong>{deleteTarget?.name}</strong> role from this workspace?
          </p>
        )}
      </Modal>
    </div>
  );
}
