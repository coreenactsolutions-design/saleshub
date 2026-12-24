import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  Database,
  Edit3,
  GitBranch,
  History,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, EmptyState, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { ReasonConfirmModal } from '@/components/rbac/ReasonConfirmModal';
import { fmtDateTime } from '@/lib/format';

type ConsoleTab = 'roles' | 'master_matrix' | 'module_fields' | 'approvals' | 'pending' | 'masters' | 'audit';

const MASTER_ACTION_LABELS: Record<string, string> = {
  view: 'View',
  create: 'Create',
  edit: 'Edit',
  delete: 'Delete',
  activate: 'Activate',
  deactivate: 'Deact.',
  import: 'Import',
  export: 'Export',
  approve: 'Approve',
  reject: 'Reject',
  restore: 'Restore',
  view_history: 'History',
  manage_permissions: 'Perms',
};

export default function RbacMatrixPage() {
  const toast = useToast();
  const [tab, setTab] = useState<ConsoleTab>('roles');
  const [bootstrap, setBootstrap] = useState<any>(null);
  const [roles, setRoles] = useState<any[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  // Master matrix state
  const [masterMatrix, setMasterMatrix] = useState<Record<string, { actions: Record<string, boolean>; data_scope: string }>>({});
  const [masterDirty, setMasterDirty] = useState(false);

  // Module & field matrix state
  const [moduleMatrix, setModuleMatrix] = useState<Record<string, any>>({});
  const [fieldMatrix, setFieldMatrix] = useState<Record<string, Record<string, string>>>({});
  const [modDirty, setModDirty] = useState(false);

  // Role create/edit modal
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<any>(null);
  const [roleForm, setRoleForm] = useState({
    name: '',
    description: '',
    parent_role_id: '',
    data_scope: 'own',
    approval_authority: false,
    approval_limit: '0',
    status: 'active',
    effective_from: '',
    effective_until: '',
    reason: '',
  });

  // Clone role modal
  const [cloneModal, setCloneModal] = useState<any>(null);
  const [cloneName, setCloneName] = useState('');
  const [cloneReason, setCloneReason] = useState('');

  // Register new master modal
  const [regMasterOpen, setRegMasterOpen] = useState(false);
  const [regForm, setRegForm] = useState({ label: '', group_name: 'Custom Masters', description: '', reason: '' });

  // Approval rules
  const [approvalRules, setApprovalRules] = useState<any[]>([]);
  const [ruleMasterKey, setRuleMasterKey] = useState('customer_master');

  // Pending change requests
  const [requests, setRequests] = useState<any[]>([]);
  const [decisionTarget, setDecisionTarget] = useState<{ req: any; decision: 'approve' | 'reject' } | null>(null);

  // Master data manager
  const [masterTypeFilter, setMasterTypeFilter] = useState('department');
  const [masterRows, setMasterRows] = useState<any[]>([]);
  const [showDeletedMasters, setShowDeletedMasters] = useState(false);
  const [masterRecordModal, setMasterRecordModal] = useState(false);
  const [masterRecordForm, setMasterRecordForm] = useState({ id: '', code: '', name: '', parent_code: '', reason: '' });
  const [masterActionTarget, setMasterActionTarget] = useState<{ row: any; action: 'activate' | 'deactivate' | 'delete' | 'restore' } | null>(null);

  // Immutable audit trail
  const [auditRows, setAuditRows] = useState<any[]>([]);
  const [auditMasterFilter, setAuditMasterFilter] = useState('all');

  // Generic reason modal
  const [reasonModal, setReasonModal] = useState<{
    title: string;
    masterLabel: string;
    actionLabel: string;
    note?: string;
    diffs?: any[];
    onConfirm: (reason: string) => Promise<void>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCore = useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, rRes] = await Promise.all([
        api<{ data: any }>('/rbac/bootstrap'),
        api<{ data: any[] }>('/rbac/roles'),
      ]);
      setBootstrap(bRes.data);
      setRoles(rRes.data ?? []);
      setSelectedRoleId((prev) => prev || rRes.data?.[0]?.id || '');
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to load authorization console', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadRoleMatrices = useCallback(async (roleId: string) => {
    if (!roleId) return;
    try {
      const [mmRes, modRes] = await Promise.all([
        api<{ data: any }>(`/rbac/roles/${roleId}/master-matrix`),
        api<{ data: any }>(`/rbac/roles/${roleId}/matrix`),
      ]);
      setMasterMatrix(mmRes.data.matrix ?? {});
      setMasterDirty(false);
      setModuleMatrix(modRes.data.matrix ?? {});
      setFieldMatrix(modRes.data.fields ?? {});
      setModDirty(false);
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to load role matrix', 'error');
    }
  }, [toast]);

  const loadApprovals = useCallback(async () => {
    try {
      const [arRes, crRes] = await Promise.all([
        api<{ data: any[] }>('/rbac/approval-rules'),
        api<{ data: any[] }>('/rbac/change-requests?status=all'),
      ]);
      setApprovalRules(arRes.data ?? []);
      setRequests(crRes.data ?? []);
    } catch {
      // ignore if user lacks view permission
    }
  }, []);

  const loadMasters = useCallback(async () => {
    try {
      const res = await api<{ data: any[] }>(
        `/rbac/masters?type=${encodeURIComponent(masterTypeFilter)}&includeDeleted=${showDeletedMasters}`,
      );
      setMasterRows(res.data ?? []);
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to load masters', 'error');
    }
  }, [masterTypeFilter, showDeletedMasters, toast]);

  const loadAudit = useCallback(async () => {
    try {
      const res = await api<{ data: any[] }>(
        `/rbac/master-audit${auditMasterFilter !== 'all' ? `?masterKey=${auditMasterFilter}` : ''}`,
      );
      setAuditRows(res.data ?? []);
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to load audit trail', 'error');
    }
  }, [auditMasterFilter, toast]);

  useEffect(() => { void loadCore(); }, [loadCore]);
  useEffect(() => { if (selectedRoleId) void loadRoleMatrices(selectedRoleId); }, [selectedRoleId, loadRoleMatrices]);
  useEffect(() => { if (tab === 'approvals' || tab === 'pending') void loadApprovals(); }, [tab, loadApprovals]);
  useEffect(() => { if (tab === 'masters') void loadMasters(); }, [tab, loadMasters]);
  useEffect(() => { if (tab === 'audit') void loadAudit(); }, [tab, loadAudit]);

  const openCreateRole = () => {
    setEditingRole(null);
    setRoleForm({
      name: '',
      description: '',
      parent_role_id: '',
      data_scope: 'own',
      approval_authority: false,
      approval_limit: '0',
      status: 'active',
      effective_from: new Date().toISOString().slice(0, 10),
      effective_until: '',
      reason: '',
    });
    setRoleModalOpen(true);
  };

  const openEditRole = (r: any) => {
    setEditingRole(r);
    setRoleForm({
      name: r.name ?? '',
      description: r.description ?? '',
      parent_role_id: r.parent_role_id ?? '',
      data_scope: r.data_scope ?? 'own',
      approval_authority: Boolean(r.approval_authority),
      approval_limit: String(r.approval_limit ?? 0),
      status: r.status ?? 'active',
      effective_from: r.effective_from ? String(r.effective_from).slice(0, 10) : '',
      effective_until: r.effective_until ? String(r.effective_until).slice(0, 10) : '',
      reason: '',
    });
    setRoleModalOpen(true);
  };

  const saveRole = async () => {
    if (!roleForm.name.trim() || roleForm.reason.trim().length < 3) {
      toast.push('Role name and mandatory reason are required', 'error');
      return;
    }
    setBusy(true);
    try {
      if (editingRole) {
        await api(`/rbac/roles/${editingRole.id}`, { method: 'PATCH', body: roleForm });
        toast.push('Role updated');
      } else {
        const res = await api<{ data: any }>('/rbac/roles', { method: 'POST', body: roleForm });
        toast.push(`Created custom role ${res.data.role_code} (default-deny — assign permissions in matrix)`);
        setSelectedRoleId(res.data.id);
      }
      setRoleModalOpen(false);
      void loadCore();
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to save role', 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitCloneRole = async () => {
    if (!cloneModal || !cloneName.trim() || cloneReason.trim().length < 3) {
      toast.push('Enter new role name and mandatory reason', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ data: any }>(`/rbac/roles/${cloneModal.id}/clone`, {
        method: 'POST',
        body: { name: cloneName, reason: cloneReason },
      });
      toast.push(`Cloned into ${res.data.name}`);
      setCloneModal(null);
      setSelectedRoleId(res.data.id);
      void loadCore();
    } catch (err: any) {
      toast.push(err?.message ?? 'Clone failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleMasterAction = (masterKey: string, actionKey: string) => {
    setMasterMatrix((prev) => ({
      ...prev,
      [masterKey]: {
        ...prev[masterKey],
        data_scope: prev[masterKey]?.data_scope ?? 'own',
        actions: {
          ...(prev[masterKey]?.actions ?? {}),
          [actionKey]: !prev[masterKey]?.actions?.[actionKey],
        },
      },
    }));
    setMasterDirty(true);
  };

  const setMasterRowAll = (masterKey: string, allow: boolean) => {
    const actions = bootstrap?.master_actions ?? [];
    setMasterMatrix((prev) => ({
      ...prev,
      [masterKey]: {
        ...prev[masterKey],
        data_scope: prev[masterKey]?.data_scope ?? 'own',
        actions: Object.fromEntries(actions.map((a: string) => [a, allow])),
      },
    }));
    setMasterDirty(true);
  };

  const saveMasterMatrix = () => {
    const roleName = roles.find((r) => r.id === selectedRoleId)?.name ?? 'Role';
    setReasonModal({
      title: 'Authorize Permission Matrix Update',
      masterLabel: `Role Master · ${roleName}`,
      actionLabel: 'manage_permissions',
      note: 'All permission updates apply immediately and are logged in the immutable audit trail.',
      onConfirm: async (reason) => {
        setBusy(true);
        try {
          await api(`/rbac/roles/${selectedRoleId}/master-matrix`, {
            method: 'PUT',
            body: { matrix: masterMatrix, reason },
          });
          toast.push('Master authorization matrix saved');
          setMasterDirty(false);
          setReasonModal(null);
          void loadCore();
        } catch (err: any) {
          toast.push(err?.message ?? 'Failed to save matrix', 'error');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const saveModuleMatrix = () => {
    const roleName = roles.find((r) => r.id === selectedRoleId)?.name ?? 'Role';
    setReasonModal({
      title: 'Authorize Module & Field Matrix Update',
      masterLabel: `Module & Fields · ${roleName}`,
      actionLabel: 'manage_permissions',
      onConfirm: async (reason) => {
        setBusy(true);
        try {
          await api(`/rbac/roles/${selectedRoleId}/matrix`, {
            method: 'PUT',
            body: { matrix: moduleMatrix, fields: fieldMatrix, reason },
          });
          toast.push('Module & field permissions saved');
          setModDirty(false);
          setReasonModal(null);
        } catch (err: any) {
          toast.push(err?.message ?? 'Failed to save module matrix', 'error');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const saveRegisterMaster = async () => {
    if (!regForm.label.trim() || regForm.reason.trim().length < 3) {
      toast.push('Master name and mandatory reason are required', 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/rbac/master-registry', { method: 'POST', body: regForm });
      toast.push(`Registered "${regForm.label}" — now available in Authorization Matrix!`);
      setRegMasterOpen(false);
      setRegForm({ label: '', group_name: 'Custom Masters', description: '', reason: '' });
      await loadCore();
      if (selectedRoleId) void loadRoleMatrices(selectedRoleId);
    } catch (err: any) {
      toast.push(err?.message ?? 'Registration failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const getRuleFor = (masterKey: string, actionKey: string) =>
    approvalRules.find((r) => r.master_key === masterKey && r.action_key === actionKey) ?? {
      master_key: masterKey,
      action_key: actionKey,
      approval_required: false,
      approval_level: 1,
      approver_role_id: '',
      approver_user_id: '',
      reporting_manager_approval: false,
      escalation_hours: 24,
    };

  const updateRuleLocal = (actionKey: string, patch: Record<string, any>) => {
    setApprovalRules((prev) => {
      const idx = prev.findIndex((r) => r.master_key === ruleMasterKey && r.action_key === actionKey);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...patch };
        return next;
      }
      return [...prev, { ...getRuleFor(ruleMasterKey, actionKey), ...patch }];
    });
  };

  const saveApprovalRules = () => {
    const actions = ['create', 'edit', 'delete', 'activate', 'deactivate', 'restore'];
    const payload = actions.map((a) => getRuleFor(ruleMasterKey, a));
    setReasonModal({
      title: 'Authorize Approval Workflow Update',
      masterLabel: `Approval Matrix · ${ruleMasterKey.replace(/_/g, ' ')}`,
      actionLabel: 'edit',
      onConfirm: async (reason) => {
        setBusy(true);
        try {
          await api('/rbac/approval-rules', { method: 'PUT', body: { rules: payload, reason } });
          toast.push('Approval workflow rules saved');
          setReasonModal(null);
          void loadApprovals();
        } catch (err: any) {
          toast.push(err?.message ?? 'Failed to save rules', 'error');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const submitMasterRecord = async () => {
    if (!masterRecordForm.code.trim() || !masterRecordForm.name.trim() || masterRecordForm.reason.trim().length < 3) {
      toast.push('Code, name, and mandatory reason are required', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ data: any }>('/rbac/masters', {
        method: 'POST',
        body: {
          master_type: masterTypeFilter,
          code: masterRecordForm.code,
          name: masterRecordForm.name,
          parent_code: masterRecordForm.parent_code || null,
          reason: masterRecordForm.reason,
        },
      });
      if (res.data?.pending_approval) {
        toast.push('Submitted for maker-checker approval', 'info');
      } else {
        toast.push('Master record saved');
      }
      setMasterRecordModal(false);
      void loadMasters();
      void loadCore();
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to save master record', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmMasterRowAction = async (reason: string) => {
    if (!masterActionTarget) return;
    setBusy(true);
    try {
      const res = await api<{ data: any }>(`/rbac/masters/${masterActionTarget.row.id}/action`, {
        method: 'POST',
        body: { action: masterActionTarget.action, reason },
      });
      if (res.data?.pending_approval) {
        toast.push('Change queued for maker-checker approval', 'info');
      } else {
        toast.push(res.data?.message ?? 'Action completed');
      }
      setMasterActionTarget(null);
      void loadMasters();
      void loadCore();
    } catch (err: any) {
      toast.push(err?.message ?? 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmDecision = async (reason: string) => {
    if (!decisionTarget) return;
    setBusy(true);
    try {
      await api(`/rbac/change-requests/${decisionTarget.req.id}/decide`, {
        method: 'POST',
        body: { decision: decisionTarget.decision, reason },
      });
      toast.push(`Request ${decisionTarget.decision === 'approve' ? 'approved' : 'rejected'}`);
      setDecisionTarget(null);
      void loadApprovals();
      void loadCore();
    } catch (err: any) {
      toast.push(err?.message ?? 'Decision failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !bootstrap) return <Spinner label="Loading Dynamic Authorization Console…" />;

  const selectedRole = roles.find((r) => r.id === selectedRoleId);
  const masterActions: string[] = bootstrap?.master_actions ?? [];
  const dataScopes: string[] = bootstrap?.data_scopes ?? [];
  const fieldLevels: string[] = bootstrap?.field_levels ?? [];
  const masterRegistry: any[] = bootstrap?.master_registry ?? [];
  const pendingCount = requests.filter((r) => r.status === 'pending').length || bootstrap?.pending_change_requests || 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <ShieldCheck size={22} color="var(--brand)" /> Dynamic Master Authorization
          </h1>
          <p className="text-[13px] muted mt-0.5">
            Company-Admin-controlled custom roles, default-deny permissions, inheritance, maker-checker approvals, and immutable audit trail.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/admin/users" className="btn btn-secondary btn-sm"><Users size={14} /> User Master</Link>
          <Link to="/admin/hierarchy" className="btn btn-secondary btn-sm"><GitBranch size={14} /> Org Hierarchy</Link>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRegMasterOpen(true)}>
            <Database size={14} /> Register New Master
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreateRole}>
            <Plus size={14} /> Create Custom Role
          </button>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="card p-2 flex flex-wrap gap-1.5">
        {[
          { id: 'roles', label: 'Custom Roles', icon: <Shield size={14} /> },
          { id: 'master_matrix', label: 'Master Authorization Matrix', icon: <Lock size={14} /> },
          { id: 'module_fields', label: 'Module & Field Levels', icon: <Edit3 size={14} /> },
          { id: 'approvals', label: 'Approval Workflows', icon: <CheckCircle2 size={14} /> },
          { id: 'pending', label: `Pending Approvals${pendingCount ? ` (${pendingCount})` : ''}`, icon: <ShieldCheck size={14} /> },
          { id: 'masters', label: 'Masters Data', icon: <Database size={14} /> },
          { id: 'audit', label: 'Immutable Audit Trail', icon: <History size={14} /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as ConsoleTab)}
            className={`btn btn-sm ${tab === t.id ? 'btn-primary' : 'btn-ghost'}`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* 1. Custom Roles */}
      {tab === 'roles' && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <div className="font-semibold text-[14.5px]">Company Roles ({roles.length})</div>
              <div className="text-[12px] muted">No business roles or permissions are hardcoded. New custom roles start denied until explicitly granted.</div>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Code</th>
                  <th>Parent Inheritance</th>
                  <th>Data Scope</th>
                  <th>Approval Auth.</th>
                  <th>Users</th>
                  <th>Master Perms</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div className="font-semibold text-[13.5px]">{r.name}</div>
                      <div className="text-[11.5px] muted max-w-[260px] truncate">{r.description || '—'}</div>
                    </td>
                    <td className="font-mono text-[12px]">{r.role_code || r.code}</td>
                    <td className="text-[12.5px]">{r.parent_role_name || <span className="muted">None</span>}</td>
                    <td><Badge value="info" label={(r.data_scope || 'own').replace(/_/g, ' ')} /></td>
                    <td className="text-[12px]">{r.approval_authority ? `Yes (₹${Number(r.approval_limit || 0).toLocaleString('en-IN')})` : 'No'}</td>
                    <td className="tabular-nums font-semibold">{r.user_count ?? 0}</td>
                    <td className="tabular-nums">{r.master_allowed_count ?? 0}</td>
                    <td><Badge value={r.status === 'inactive' ? 'inactive' : 'active'} /></td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSelectedRoleId(r.id); setTab('master_matrix'); }}>
                          Matrix
                        </button>
                        <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Edit Role" onClick={() => openEditRole(r)}>
                          <Edit3 size={14} />
                        </button>
                        <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Clone Role" onClick={() => { setCloneModal(r); setCloneName(`${r.name} Copy`); setCloneReason(''); }}>
                          <Copy size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. Dynamic Master Authorization Matrix (All Registered Masters × 13 Independent Actions) */}
      {tab === 'master_matrix' && (
        <div className="card overflow-hidden">
          <div className="p-4 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="field-label">Configure Role</label>
                <select className="input w-auto min-w-[220px]" value={selectedRoleId} onChange={(e) => setSelectedRoleId(e.target.value)}>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} ({r.role_code || r.code})</option>
                  ))}
                </select>
              </div>
              {selectedRole?.parent_role_name && (
                <div className="text-[12px] muted pt-4">
                  Inherits from: <strong style={{ color: 'var(--ink)' }}>{selectedRole.parent_role_name}</strong>
                </div>
              )}
            </div>
            <button type="button" className="btn btn-primary btn-sm" disabled={!masterDirty || busy} onClick={saveMasterMatrix}>
              <Save size={14} /> Save Master Matrix
            </button>
          </div>

          <div className="table-wrap">
            <table className="data text-[12px]">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 min-w-[190px]">Master</th>
                  <th>Data Scope</th>
                  {masterActions.map((a) => (
                    <th key={a} className="text-center whitespace-nowrap px-1.5">{MASTER_ACTION_LABELS[a] ?? a}</th>
                  ))}
                  <th className="text-center">All</th>
                </tr>
              </thead>
              <tbody>
                {masterRegistry.map((reg) => {
                  const row = masterMatrix[reg.master_key] ?? { actions: {}, data_scope: 'own' };
                  const allOn = masterActions.every((a) => row.actions?.[a]);
                  return (
                    <tr key={reg.master_key}>
                      <td className="sticky left-0 z-10 font-semibold" style={{ background: 'inherit' }}>
                        <div>{reg.label}</div>
                        <div className="text-[10.5px] font-normal muted">{reg.group_name}</div>
                      </td>
                      <td>
                        <select
                          className="input text-[11.5px] py-1 px-2 w-auto"
                          value={row.data_scope}
                          onChange={(e) => {
                            const nextScope = e.target.value;
                            setMasterMatrix((prev) => ({
                              ...prev,
                              [reg.master_key]: { ...row, data_scope: nextScope },
                            }));
                            setMasterDirty(true);
                          }}
                        >
                          {dataScopes.map((s) => (
                            <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                          ))}
                        </select>
                      </td>
                      {masterActions.map((a) => (
                        <td key={a} className="text-center px-1">
                          <input
                            type="checkbox"
                            className="w-4 h-4 cursor-pointer accent-[var(--brand)]"
                            checked={Boolean(row.actions?.[a])}
                            onChange={() => toggleMasterAction(reg.master_key, a)}
                          />
                        </td>
                      ))}
                      <td className="text-center">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm text-[11px] px-2"
                          onClick={() => setMasterRowAll(reg.master_key, !allOn)}
                        >
                          {allOn ? 'None' : 'All'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Module & Field Level Permissions */}
      {tab === 'module_fields' && (
        <div className="space-y-4">
          <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <select className="input w-auto min-w-[220px]" value={selectedRoleId} onChange={(e) => setSelectedRoleId(e.target.value)}>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <button type="button" className="btn btn-primary btn-sm" disabled={!modDirty || busy} onClick={saveModuleMatrix}>
              <Save size={14} /> Save Module & Field Levels
            </button>
          </div>
          <div className="card overflow-hidden">
            <div className="table-wrap">
              <table className="data text-[12px]">
                <thead>
                  <tr>
                    <th className="min-w-[180px]">Module</th>
                    <th>Scope</th>
                    <th>Field-Level Access Controls (Sensitive fields highlighted)</th>
                  </tr>
                </thead>
                <tbody>
                  {(bootstrap?.modules ?? []).map((mod: any) => {
                    const mEntry = moduleMatrix[mod.module_key] ?? { actions: {}, data_scope: 'own', card_flags: {} };
                    const fEntry = fieldMatrix[mod.module_key] ?? {};
                    return (
                      <tr key={mod.module_key}>
                        <td>
                          <div className="font-semibold">{mod.label}</div>
                          <div className="text-[10.5px] muted">{mod.group_name}</div>
                        </td>
                        <td>
                          <select
                            className="input text-[11.5px] py-1 px-2 w-auto"
                            value={mEntry.data_scope ?? 'own'}
                            onChange={(e) => {
                              setModuleMatrix((prev) => ({
                                ...prev,
                                [mod.module_key]: { ...mEntry, data_scope: e.target.value },
                              }));
                              setModDirty(true);
                            }}
                          >
                            {dataScopes.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                          </select>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-2">
                            {(mod.fields ?? []).map((f: any) => (
                              <div key={f.key} className="flex items-center gap-1.5 rounded border px-2 py-1" style={{ borderColor: f.sensitive ? 'var(--warning)' : 'var(--line)' }}>
                                <span className="text-[11.5px] font-medium">{f.label}{f.sensitive ? ' *' : ''}</span>
                                <select
                                  className="text-[11px] bg-transparent outline-none font-semibold"
                                  value={fEntry[f.key] ?? 'visible'}
                                  onChange={(e) => {
                                    setFieldMatrix((prev) => ({
                                      ...prev,
                                      [mod.module_key]: { ...fEntry, [f.key]: e.target.value },
                                    }));
                                    setModDirty(true);
                                  }}
                                >
                                  {fieldLevels.map((lvl) => (
                                    <option key={lvl} value={lvl}>{lvl.replace(/_/g, ' ')}</option>
                                  ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. Configurable Approval Workflows */}
      {tab === 'approvals' && (
        <div className="card overflow-hidden">
          <div className="p-4 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <label className="field-label">Select Master</label>
              <select className="input w-auto min-w-[240px]" value={ruleMasterKey} onChange={(e) => setRuleMasterKey(e.target.value)}>
                {masterRegistry.map((m) => <option key={m.master_key} value={m.master_key}>{m.label}</option>)}
              </select>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={saveApprovalRules}>
              <Save size={14} /> Save Workflow Rules
            </button>
          </div>
          <div className="table-wrap">
            <table className="data text-[12.5px]">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Approval Required</th>
                  <th>Level</th>
                  <th>Approver Role</th>
                  <th>Approver User</th>
                  <th>Reporting Mgr</th>
                  <th>Escalation (hrs)</th>
                  <th>Mandatory Reason</th>
                </tr>
              </thead>
              <tbody>
                {['create', 'edit', 'delete', 'activate', 'deactivate', 'restore'].map((act) => {
                  const rule = getRuleFor(ruleMasterKey, act);
                  return (
                    <tr key={act}>
                      <td className="font-semibold capitalize">{act}</td>
                      <td>
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[var(--brand)] cursor-pointer"
                          checked={Boolean(rule.approval_required)}
                          onChange={(e) => updateRuleLocal(act, { approval_required: e.target.checked })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          className="input py-1 px-2 w-[64px] text-[12px]"
                          value={rule.approval_level ?? 1}
                          onChange={(e) => updateRuleLocal(act, { approval_level: Number(e.target.value) })}
                        />
                      </td>
                      <td>
                        <select
                          className="input py-1 px-2 text-[12px]"
                          value={rule.approver_role_id ?? ''}
                          onChange={(e) => updateRuleLocal(act, { approver_role_id: e.target.value || null })}
                        >
                          <option value="">Any authorized role</option>
                          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                      </td>
                      <td>
                        <select
                          className="input py-1 px-2 text-[12px]"
                          value={rule.approver_user_id ?? ''}
                          onChange={(e) => updateRuleLocal(act, { approver_user_id: e.target.value || null })}
                        >
                          <option value="">—</option>
                          {(bootstrap?.managers ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                        </select>
                      </td>
                      <td className="text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[var(--brand)] cursor-pointer"
                          checked={Boolean(rule.reporting_manager_approval)}
                          onChange={(e) => updateRuleLocal(act, { reporting_manager_approval: e.target.checked })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          className="input py-1 px-2 w-[76px] text-[12px]"
                          value={rule.escalation_hours ?? 24}
                          onChange={(e) => updateRuleLocal(act, { escalation_hours: Number(e.target.value) })}
                        />
                      </td>
                      <td><Badge value="active" label="Always Required" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. Pending Maker-Checker Change Requests */}
      {tab === 'pending' && (
        <div className="card overflow-hidden">
          {requests.length === 0 ? (
            <EmptyState title="No master change requests" body="When a master action requires approval, requests appear here with before/after comparison." />
          ) : (
            <div className="table-wrap">
              <table className="data text-[12.5px]">
                <thead>
                  <tr><th>Master</th><th>Action</th><th>Previous → Updated</th><th>Reason</th><th>Requested By</th><th>Status</th><th className="text-right">Decision</th></tr>
                </thead>
                <tbody>
                  {requests.map((cr) => (
                    <tr key={cr.id}>
                      <td className="font-semibold capitalize">{cr.master_name}</td>
                      <td className="capitalize">{cr.action_key}</td>
                      <td className="font-mono text-[11px] max-w-[260px]">
                        <div className="muted truncate">Prev: {cr.previous_value ? JSON.stringify(cr.previous_value) : '—'}</div>
                        <div className="font-semibold truncate" style={{ color: 'var(--brand)' }}>Next: {cr.updated_value ? JSON.stringify(cr.updated_value) : '—'}</div>
                      </td>
                      <td>{cr.reason}</td>
                      <td>
                        <div>{cr.requested_name}</div>
                        <div className="text-[11px] muted">{fmtDateTime(cr.created_at)}</div>
                      </td>
                      <td><Badge value={cr.status} /></td>
                      <td>
                        {cr.status === 'pending' ? (
                          <div className="flex justify-end gap-1">
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => setDecisionTarget({ req: cr, decision: 'approve' })}>
                              <CheckCircle2 size={13} /> Approve
                            </button>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => setDecisionTarget({ req: cr, decision: 'reject' })}>
                              <XCircle size={13} /> Reject
                            </button>
                          </div>
                        ) : (
                          <div className="text-right text-[11.5px] muted">{cr.approved_name || '—'}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 6. Masters Data Manager (Mandatory Reason + Soft Delete + Restore) */}
      {tab === 'masters' && (
        <div className="card overflow-hidden">
          <div className="p-4 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <select className="input w-auto min-w-[220px]" value={masterTypeFilter} onChange={(e) => setMasterTypeFilter(e.target.value)}>
                {masterRegistry.filter((m) => m.master_type).map((m) => (
                  <option key={m.master_type} value={m.master_type}>{m.label}</option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                <input type="checkbox" checked={showDeletedMasters} onChange={(e) => setShowDeletedMasters(e.target.checked)} />
                Show soft-deleted records
              </label>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setMasterRecordForm({ id: '', code: '', name: '', parent_code: '', reason: '' });
                setMasterRecordModal(true);
              }}
            >
              <Plus size={14} /> Add Master Record
            </button>
          </div>
          <div className="table-wrap">
            <table className="data text-[13px]">
              <thead>
                <tr><th>Code</th><th>Name</th><th>Parent</th><th>Status</th><th>Updated</th><th className="text-right">Actions</th></tr>
              </thead>
              <tbody>
                {masterRows.map((m) => (
                  <tr key={m.id} className={m.is_deleted ? 'opacity-60' : ''}>
                    <td className="font-mono font-semibold">{m.code}</td>
                    <td>{m.name}</td>
                    <td className="muted font-mono text-[12px]">{m.parent_code || '—'}</td>
                    <td>
                      {m.is_deleted ? <Badge value="danger" label="Soft Deleted" /> : <Badge value={m.is_active ? 'active' : 'inactive'} />}
                    </td>
                    <td className="text-[12px] muted tabular-nums">{m.updated_at ? fmtDateTime(m.updated_at) : '—'}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        {!m.is_deleted && (
                          <>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon btn-sm"
                              title="Edit Record"
                              onClick={() => {
                                setMasterRecordForm({ id: m.id, code: m.code, name: m.name, parent_code: m.parent_code ?? '', reason: '' });
                                setMasterRecordModal(true);
                              }}
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm text-[11.5px]"
                              onClick={() => setMasterActionTarget({ row: m, action: m.is_active ? 'deactivate' : 'activate' })}
                            >
                              {m.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon btn-sm"
                              title="Soft Delete"
                              onClick={() => setMasterActionTarget({ row: m, action: 'delete' })}
                            >
                              <Trash2 size={14} color="var(--danger)" />
                            </button>
                          </>
                        )}
                        {m.is_deleted && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMasterActionTarget({ row: m, action: 'restore' })}>
                            <RotateCcw size={13} /> Restore
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. Immutable Master Audit Trail */}
      {tab === 'audit' && (
        <div className="card overflow-hidden">
          <div className="p-4 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <div className="font-semibold text-[14.5px]">Immutable Master Audit Trail (Append-Only)</div>
              <div className="text-[12px] muted">Read-only record of every master modification, role assignment, approval decision, and mandatory reason.</div>
            </div>
            <select className="input w-auto min-w-[200px]" value={auditMasterFilter} onChange={(e) => setAuditMasterFilter(e.target.value)}>
              <option value="all">All Masters</option>
              {masterRegistry.map((m) => <option key={m.master_key} value={m.master_key}>{m.label}</option>)}
            </select>
          </div>
          <div className="table-wrap">
            <table className="data text-[12px]">
              <thead>
                <tr>
                  <th>Date & Time</th>
                  <th>Master</th>
                  <th>Action</th>
                  <th>Previous → Updated</th>
                  <th>Mandatory Reason</th>
                  <th>Modified By</th>
                  <th>Approval</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {auditRows.map((a) => (
                  <tr key={a.id}>
                    <td className="tabular-nums whitespace-nowrap">{fmtDateTime(a.created_at)}</td>
                    <td className="font-semibold">{a.master_name}</td>
                    <td className="capitalize">{a.action_key.replace(/_/g, ' ')}</td>
                    <td className="font-mono text-[11px] max-w-[240px]">
                      <div className="muted truncate">{a.previous_value ? JSON.stringify(a.previous_value) : '—'}</div>
                      <div className="truncate font-semibold" style={{ color: 'var(--brand)' }}>{a.updated_value ? JSON.stringify(a.updated_value) : '—'}</div>
                    </td>
                    <td className="max-w-[220px]">{a.reason}</td>
                    <td>
                      <div className="font-medium">{a.modified_by_name}</div>
                      <div className="text-[10.5px] muted">{a.user_role}</div>
                    </td>
                    <td>
                      <Badge value={a.approval_status} />
                      {a.approved_by_name && <div className="text-[10.5px] muted mt-0.5">{a.approved_by_name}</div>}
                    </td>
                    <td className="text-[11px] muted">{a.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modals */}
      <Modal
        open={roleModalOpen}
        title={editingRole ? `Edit Role · ${editingRole.name}` : 'Create Custom Role (Default-Deny)'}
        onClose={() => setRoleModalOpen(false)}
        width={580}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRoleModalOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={saveRole}>
              {busy ? 'Saving…' : editingRole ? 'Save Role' : 'Create Role'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="field-label">Role Name *</label>
            <input className="input" value={roleForm.name} onChange={(e) => setRoleForm((p) => ({ ...p, name: e.target.value }))} placeholder="e.g., Regional Sales Coordinator" />
          </div>
          <div className="sm:col-span-2">
            <label className="field-label">Description</label>
            <input className="input" value={roleForm.description} onChange={(e) => setRoleForm((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <div>
            <label className="field-label">Parent Role (Optional Inheritance)</label>
            <select className="input" value={roleForm.parent_role_id} onChange={(e) => setRoleForm((p) => ({ ...p, parent_role_id: e.target.value }))}>
              <option value="">None (standalone)</option>
              {roles.filter((r) => r.id !== editingRole?.id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label">Default Data Scope</label>
            <select className="input" value={roleForm.data_scope} onChange={(e) => setRoleForm((p) => ({ ...p, data_scope: e.target.value }))}>
              {dataScopes.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label">Effective From</label>
            <input className="input" type="date" value={roleForm.effective_from} onChange={(e) => setRoleForm((p) => ({ ...p, effective_from: e.target.value }))} />
          </div>
          <div>
            <label className="field-label">Effective Until (Optional)</label>
            <input className="input" type="date" value={roleForm.effective_until} onChange={(e) => setRoleForm((p) => ({ ...p, effective_until: e.target.value }))} />
          </div>
          <div className="flex items-center gap-2 pt-2">
            <input type="checkbox" checked={roleForm.approval_authority} onChange={(e) => setRoleForm((p) => ({ ...p, approval_authority: e.target.checked }))} />
            <span className="text-[13px]">Has Approval Authority</span>
          </div>
          <div>
            <label className="field-label">Status</label>
            <select className="input" value={roleForm.status} onChange={(e) => setRoleForm((p) => ({ ...p, status: e.target.value }))}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="field-label">Mandatory Reason *</label>
            <textarea className="input" rows={2} value={roleForm.reason} onChange={(e) => setRoleForm((p) => ({ ...p, reason: e.target.value }))} placeholder="Enter reason for creating/updating this role…" />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(cloneModal)}
        title={`Clone Role · ${cloneModal?.name ?? ''}`}
        onClose={() => setCloneModal(null)}
        width={440}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCloneModal(null)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={submitCloneRole}>Clone Role</button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="field-label">New Role Name *</label>
            <input className="input" value={cloneName} onChange={(e) => setCloneName(e.target.value)} />
          </div>
          <div>
            <label className="field-label">Mandatory Reason *</label>
            <input className="input" value={cloneReason} onChange={(e) => setCloneReason(e.target.value)} placeholder="Why are you cloning this role?" />
          </div>
        </div>
      </Modal>

      <Modal
        open={regMasterOpen}
        title="Register New Master in Authorization Matrix"
        onClose={() => setRegMasterOpen(false)}
        width={460}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRegMasterOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={saveRegisterMaster}>Register Master</button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="field-label">Master Display Name *</label>
            <input className="input" value={regForm.label} onChange={(e) => setRegForm((p) => ({ ...p, label: e.target.value }))} placeholder="e.g., Price List Master" />
          </div>
          <div>
            <label className="field-label">Group Name</label>
            <input className="input" value={regForm.group_name} onChange={(e) => setRegForm((p) => ({ ...p, group_name: e.target.value }))} />
          </div>
          <div>
            <label className="field-label">Description</label>
            <input className="input" value={regForm.description} onChange={(e) => setRegForm((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <div>
            <label className="field-label">Mandatory Reason *</label>
            <input className="input" value={regForm.reason} onChange={(e) => setRegForm((p) => ({ ...p, reason: e.target.value }))} placeholder="Reason for registering this master…" />
          </div>
        </div>
      </Modal>

      <Modal
        open={masterRecordModal}
        title={masterRecordForm.id ? `Edit ${masterTypeFilter.replace(/_/g, ' ')}` : `Add ${masterTypeFilter.replace(/_/g, ' ')}`}
        onClose={() => setMasterRecordModal(false)}
        width={460}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMasterRecordModal(false)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={submitMasterRecord}>Submit Change</button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="field-label">Code *</label>
            <input className="input font-mono" disabled={Boolean(masterRecordForm.id)} value={masterRecordForm.code} onChange={(e) => setMasterRecordForm((p) => ({ ...p, code: e.target.value }))} />
          </div>
          <div>
            <label className="field-label">Name *</label>
            <input className="input" value={masterRecordForm.name} onChange={(e) => setMasterRecordForm((p) => ({ ...p, name: e.target.value }))} />
          </div>
          <div>
            <label className="field-label">Parent Code (Optional)</label>
            <input className="input font-mono" value={masterRecordForm.parent_code} onChange={(e) => setMasterRecordForm((p) => ({ ...p, parent_code: e.target.value }))} />
          </div>
          <div>
            <label className="field-label">Mandatory Reason *</label>
            <textarea className="input" rows={2} value={masterRecordForm.reason} onChange={(e) => setMasterRecordForm((p) => ({ ...p, reason: e.target.value }))} placeholder="Explain this master modification…" />
          </div>
        </div>
      </Modal>

      <ReasonConfirmModal
        open={Boolean(masterActionTarget)}
        masterLabel={masterTypeFilter.replace(/_/g, ' ')}
        actionLabel={masterActionTarget?.action ?? ''}
        diffs={
          masterActionTarget
            ? [{ field: masterActionTarget.row.code, previous: masterActionTarget.row.name, updated: masterActionTarget.action }]
            : []
        }
        confirmTone={masterActionTarget?.action === 'delete' ? 'danger' : 'primary'}
        loading={busy}
        onClose={() => setMasterActionTarget(null)}
        onConfirm={confirmMasterRowAction}
      />

      <ReasonConfirmModal
        open={Boolean(decisionTarget)}
        title={`Maker-Checker Decision: ${decisionTarget?.decision?.toUpperCase() ?? ''}`}
        masterLabel={decisionTarget?.req?.master_name ?? ''}
        actionLabel={decisionTarget?.req?.action_key ?? ''}
        confirmTone={decisionTarget?.decision === 'reject' ? 'danger' : 'primary'}
        confirmLabel={decisionTarget?.decision === 'reject' ? 'Reject Change' : 'Approve & Apply'}
        loading={busy}
        onClose={() => setDecisionTarget(null)}
        onConfirm={confirmDecision}
      />

      <ReasonConfirmModal
        open={Boolean(reasonModal)}
        title={reasonModal?.title}
        masterLabel={reasonModal?.masterLabel ?? ''}
        actionLabel={reasonModal?.actionLabel ?? ''}
        note={reasonModal?.note}
        diffs={reasonModal?.diffs}
        loading={busy}
        onClose={() => setReasonModal(null)}
        onConfirm={(r) => { void reasonModal?.onConfirm(r); }}
      />
    </div>
  );
}
