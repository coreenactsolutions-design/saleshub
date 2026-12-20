import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, RefreshCw, UserCheck, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Avatar, Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDateTime, titleCase } from '@/lib/format';

export default function AdminRegistrations() {
  const { me, refresh } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();

  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [approveTarget, setApproveTarget] = useState<any | null>(null);
  const [rejectTarget, setRejectTarget] = useState<any | null>(null);

  const [provisionWorkspace, setProvisionWorkspace] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-registrations'],
    queryFn: () =>
      api<{
        data: any[];
        meta: {
          pendingCount: number;
          workspaces: Array<{ id: string; name: string; code: string; mode: string; plan: string }>;
          roles: Array<{ id: string; tenant_id: string | null; code: string; name: string }>;
        };
      }>('/admin/registrations'),
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const workspaces = data?.meta?.workspaces ?? [];
  const allRoles = data?.meta?.roles ?? [];

  const availableRoles = useMemo(() => {
    const tid = selectedTenantId || workspaces[0]?.id;
    return allRoles.filter((r) => r.tenant_id === tid || r.tenant_id === null);
  }, [allRoles, selectedTenantId, workspaces]);

  const openApprove = (reg: any) => {
    const defaultTenant = workspaces[0]?.id ?? me?.tenant?.id ?? '';
    const defaultRole =
      allRoles.find((r) => r.tenant_id === defaultTenant && r.code !== 'platform_admin' && r.code !== 'tenant_admin')?.id ??
      allRoles.find((r) => r.tenant_id === defaultTenant)?.id ??
      '';
    setApproveTarget(reg);
    setProvisionWorkspace(true);
    setWorkspaceName(reg.company_name ?? '');
    setSelectedTenantId(defaultTenant);
    setSelectedRoleId(defaultRole);
  };

  const approve = useMutation({
    mutationFn: () =>
      api(`/admin/registrations/${approveTarget.id}/approve`, {
        method: 'POST',
        body: {
          provisionWorkspace,
          workspaceName: provisionWorkspace ? workspaceName : undefined,
          tenantId: !provisionWorkspace ? selectedTenantId : undefined,
          roleId: !provisionWorkspace ? selectedRoleId : undefined,
        },
      }),
    onSuccess: async () => {
      setApproveTarget(null);
      await qc.invalidateQueries({ queryKey: ['admin-registrations'] });
      await qc.invalidateQueries({ queryKey: ['admin-users'] });
      await qc.invalidateQueries({ queryKey: ['admin-tenants'] });
      await refresh();
      push('Registration approved and user access provisioned');
    },
    onError: (e: any) => {
      if (e?.status === 404 || e?.status === 409) {
        setApproveTarget(null);
        void qc.invalidateQueries({ queryKey: ['admin-registrations'] });
        void refresh();
      }
      push(e.message ?? 'Approval failed', 'error');
    },
  });

  const reject = useMutation({
    mutationFn: () =>
      api(`/admin/registrations/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: { reason: rejectReason },
      }),
    onSuccess: async () => {
      setRejectTarget(null);
      setRejectReason('');
      await qc.invalidateQueries({ queryKey: ['admin-registrations'] });
      await refresh();
      push('Registration declined');
    },
    onError: (e: any) => {
      if (e?.status === 404 || e?.status === 409) {
        setRejectTarget(null);
        setRejectReason('');
        void qc.invalidateQueries({ queryKey: ['admin-registrations'] });
        void refresh();
      }
      push(e.message ?? 'Could not decline registration', 'error');
    },
  });

  if (isLoading) return <Spinner label="Loading demo registrations" />;
  if (error || !me?.user?.is_platform_admin) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Super Admin access required</div>
        <div className="text-[13px] mt-1">Only platform administrators can review live demo registration requests.</div>
      </div>
    );
  }

  const rows = data?.data ?? [];
  const pendingCount = data?.meta?.pendingCount ?? 0;
  const filtered = filter === 'all' ? rows : rows.filter((r) => r.status === filter);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Demo &amp; Free Trial Requests</h1>
          <p className="page-sub">
            {pendingCount} pending Super Admin approval · {rows.length} total requests submitted via Start Free Trial or Request Demo
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            className="btn btn-sm"
            disabled={isFetching}
            onClick={() => {
              void refetch();
              void refresh();
            }}
          >
            <RefreshCw size={13} className={isFetching ? 'animate-spin' : ''} /> Refresh
          </button>
          <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: 'var(--surface)' }}>
            {(['pending', 'approved', 'rejected', 'all'] as const).map((tab) => {
              const active = filter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className="px-3 py-1.5 rounded-md text-[12.5px] font-semibold capitalize transition-colors"
                  style={{
                    background: active ? 'var(--violet)' : 'transparent',
                    color: active ? 'var(--on-violet)' : 'var(--ink-soft)',
                  }}
                >
                  {tab}{tab === 'pending' ? ` (${pendingCount})` : ''}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card empty">
          <UserCheck size={28} className="mx-auto mb-2" style={{ color: 'var(--ink-muted)' }} />
          <div className="serif text-[22px]">No {filter === 'all' ? '' : `${filter} `}requests</div>
          <div className="text-[13px] mt-1">
            When visitors submit Start Free Trial or Request Demo from the login page, their requests appear here for your approval.
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((reg) => (
            <div key={reg.id} className="card card-pad">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <Avatar name={reg.full_name} size={38} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-[15.5px] font-semibold">{reg.full_name}</span>
                      <Badge
                        value={reg.status === 'approved' ? 'active' : reg.status === 'rejected' ? 'danger' : 'warning'}
                        label={reg.status === 'pending' ? 'Pending Approval' : reg.status}
                      />
                      <span
                        className={`badge ${
                          String(reg.focus_area ?? '').toLowerCase().includes('trial')
                            ? 'badge-info'
                            : 'badge'
                        }`}
                      >
                        {String(reg.focus_area ?? '').toLowerCase().includes('trial') ? 'Free Trial' : 'Demo Request'}
                      </span>
                      {reg.requested_plan ? (
                        <span className="badge badge-brand">
                          {titleCase(reg.requested_plan)} · {titleCase(reg.billing_cycle || 'annual')}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[12.5px] muted mt-0.5 flex items-center gap-2 flex-wrap">
                      <span className="mono">{reg.email}</span>
                      {reg.phone ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="mono">{reg.phone}</span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <span>{reg.company_name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="mono">{reg.team_size} reps</span>
                    </div>

                    <div className="mt-2 text-[13px]" style={{ color: 'var(--ink-soft)' }}>
                      <strong>Focus:</strong> {reg.focus_area ?? 'Pipeline & CRM'}
                      {reg.notes ? <span className="ml-2">· “{reg.notes}”</span> : null}
                    </div>

                    <div className="mt-1.5 text-[11.5px] muted">
                      Submitted {fmtDateTime(reg.created_at)}
                      {reg.status === 'approved' && reg.assigned_tenant_name ? (
                        <span> · Assigned to {reg.assigned_tenant_name} ({reg.assigned_role_name ?? 'Member'}) by {reg.reviewed_by_name ?? 'Admin'}</span>
                      ) : null}
                      {reg.status === 'rejected' && reg.rejection_reason ? (
                        <span> · Reason: {reg.rejection_reason}</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {reg.status === 'pending' ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openApprove(reg)}
                    >
                      <Check size={14} /> Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => {
                        setRejectTarget(reg);
                        setRejectReason('');
                      }}
                    >
                      <X size={14} /> Reject
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Approve Modal */}
      <Modal
        open={Boolean(approveTarget)}
        title={`Approve ${approveTarget?.full_name ?? ''}`}
        onClose={() => setApproveTarget(null)}
        width={500}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setApproveTarget(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={approve.isPending || (provisionWorkspace && !workspaceName.trim())}
              onClick={() => approve.mutate()}
            >
              {approve.isPending ? 'Provisioning…' : 'Confirm Approval'}
            </button>
          </>
        }
      >
        {approveTarget ? (
          <div className="space-y-4">
            <div className="rounded-xl p-3.5 text-[13px]" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
              <div className="font-semibold">{approveTarget.company_name}</div>
              <div className="muted mono text-[12px] mt-0.5">
                {approveTarget.email} · {approveTarget.team_size}
                {approveTarget.requested_plan ? ` · ${titleCase(approveTarget.requested_plan)} (${titleCase(approveTarget.billing_cycle || 'annual')})` : ''}
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-[13px] font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={provisionWorkspace}
                onChange={(e) => setProvisionWorkspace(e.target.checked)}
              />
              Create a dedicated workspace for {approveTarget.company_name}
            </label>

            {provisionWorkspace ? (
              <div>
                <label className="label">New workspace name</label>
                <input
                  className="input"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                />
                <div className="hint">Provisions an isolated 14-day trial workspace and assigns this user as Tenant Admin.</div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label">Assign workspace</label>
                  <select
                    className="select"
                    value={selectedTenantId}
                    onChange={(e) => {
                      const tid = e.target.value;
                      setSelectedTenantId(tid);
                      const firstRole = allRoles.find((r) => r.tenant_id === tid)?.id ?? '';
                      setSelectedRoleId(firstRole);
                    }}
                  >
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Assign role</label>
                  <select
                    className="select"
                    value={selectedRoleId}
                    onChange={(e) => setSelectedRoleId(e.target.value)}
                  >
                    {availableRoles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Reject Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        title={`Reject ${rejectTarget?.full_name ?? ''}`}
        onClose={() => setRejectTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setRejectTarget(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={reject.isPending}
              onClick={() => reject.mutate()}
            >
              {reject.isPending ? 'Rejecting…' : 'Reject Request'}
            </button>
          </>
        }
      >
        <p className="text-[13px] muted mb-2">
          Optional note explaining why {rejectTarget?.company_name} was rejected:
        </p>
        <textarea
          className="textarea"
          placeholder="e.g., Duplicate request or invalid corporate domain..."
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
        />
      </Modal>
    </div>
  );
}
