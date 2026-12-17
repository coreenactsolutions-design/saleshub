import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowLeftRight, CheckCircle2, Download, Eye, History, Plus,
  RotateCcw, Settings2, Sparkles, Trash2, UserCheck, Users, Zap,
} from 'lucide-react';
import { api, apiBase, qs, tokenStore } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime, titleCase } from '@/lib/format';
import { Avatar, Badge, EmptyState, KpiCard, Modal, Progress, Spinner, useToast } from '@/components/ui/Primitives';
import { ProductivityNav } from '@/components/productivity/ProductivityNav';

interface Props {
  initialTab?: 'allocate' | 'transfer' | 'rules' | 'capacity' | 'batches';
}

export default function LeadAllocationHub({ initialTab = 'allocate' }: Props) {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'allocate' | 'transfer' | 'rules' | 'capacity' | 'batches'>(initialTab);

  // Filters & Selection
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [unassignedOnly, setUnassignedOnly] = useState(initialTab === 'allocate');
  const [q, setQ] = useState('');
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [selectAllMatching, setSelectAllMatching] = useState(false);

  // Operation Controls
  const [method, setMethod] = useState<'manual' | 'equal' | 'round_robin' | 'weighted' | 'capacity'>('equal');
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [reassignOpenTasks, setReassignOpenTasks] = useState(true);
  const [createFollowUpTask, setCreateFollowUpTask] = useState(true);
  const [respectCapacity, setRespectCapacity] = useState(true);

  // Preview & Batch Results
  const [previewData, setPreviewData] = useState<any>(null);
  const [batchResult, setBatchResult] = useState<any>(null);
  const [selectedBatchDetail, setSelectedBatchDetail] = useState<any>(null);

  // Rule Modal
  const [ruleOpen, setRuleOpen] = useState(false);
  const [newRule, setNewRule] = useState({
    name: '',
    description: '',
    priority: 15,
    allocation_method: 'round_robin',
    match_sources: '',
    match_territories: '',
    match_products: '',
    assignee_ids: [] as string[],
    respect_capacity: true,
    create_followup_task: true,
    followup_sla_hours: 24,
  });

  // Capacity Edit Map
  const [capEdits, setCapEdits] = useState<Record<string, { weight: number; max_active_leads: number; is_available: boolean }>>({});

  const { data: leadsRes, isLoading: leadsLoading } = useQuery({
    queryKey: ['alloc-leads', statusFilter, sourceFilter, ownerFilter, unassignedOnly, q],
    queryFn: () =>
      api<{ data: any[]; meta: { total: number } }>(
        `/leads${qs({
          status: statusFilter,
          source: sourceFilter,
          owner_id: unassignedOnly ? undefined : ownerFilter,
          q,
          pageSize: 100,
        })}`,
      ),
  });

  const { data: capacityRes, isLoading: capLoading } = useQuery({
    queryKey: ['lead-allocation-capacity'],
    queryFn: () => api<{ data: any[] }>('/lead-allocation/capacity'),
  });

  const { data: rulesRes, isLoading: rulesLoading } = useQuery({
    queryKey: ['lead-allocation-rules'],
    enabled: tab === 'rules',
    queryFn: () => api<{ data: any[] }>('/lead-allocation/rules'),
  });

  const { data: batchesRes, isLoading: batchesLoading } = useQuery({
    queryKey: ['lead-allocation-batches'],
    enabled: tab === 'batches',
    queryFn: () => api<{ data: any[] }>('/leads/allocation-batches'),
  });

  const { data: transfersRes, isLoading: transfersLoading } = useQuery({
    queryKey: ['lead-transfers'],
    enabled: tab === 'transfer',
    queryFn: () => api<{ data: any[] }>('/leads/transfers'),
  });

  const allLeads = (leadsRes?.data ?? []).filter((l) => (unassignedOnly ? !l.owner_id : true));
  const capacityList = capacityRes?.data ?? [];
  const activeEmployees = capacityList.filter((c) => c.membership_status === 'active' && c.user_active);

  const currentFiltersPayload = {
    status: statusFilter !== 'all' ? statusFilter : undefined,
    source: sourceFilter !== 'all' ? sourceFilter : undefined,
    owner_id: !unassignedOnly && ownerFilter !== 'all' ? ownerFilter : undefined,
    unassigned_only: unassignedOnly || undefined,
    q: q.trim() || undefined,
  };

  const toggleLead = (id: string) => {
    setSelectAllMatching(false);
    setSelectedLeadIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleAssignee = (uid: string) => {
    if (method === 'manual') {
      setSelectedAssignees([uid]);
      return;
    }
    setSelectedAssignees((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  };

  const runPreview = useMutation({
    mutationFn: () =>
      api<{ data: any }>('/leads/allocation/preview', {
        method: 'POST',
        body: {
          mode: tab === 'transfer' ? 'transfer' : 'assign',
          method,
          leadIds: selectAllMatching ? undefined : selectedLeadIds,
          filters: selectAllMatching ? currentFiltersPayload : undefined,
          assigneeIds: selectedAssignees,
          respectCapacity,
        },
      }),
    onSuccess: (res) => setPreviewData(res.data),
    onError: (err: any) => toast.push(err?.message ?? 'Preview failed', 'error'),
  });

  const executeBulk = useMutation({
    mutationFn: () => {
      const endpoint = tab === 'transfer' ? '/leads/bulk-transfer' : '/leads/bulk-assign';
      const idempotencyKey = `${tab}-${Date.now()}-${selectedLeadIds.length}-${method}`;
      return api<{ data: any }>(endpoint, {
        method: 'POST',
        body: {
          method,
          leadIds: selectAllMatching ? undefined : selectedLeadIds,
          filters: selectAllMatching ? currentFiltersPayload : undefined,
          assigneeIds: selectedAssignees,
          respectCapacity,
          reason: reason.trim() || (tab === 'transfer' ? 'Workload & territory rebalancing' : 'Bulk lead allocation'),
          notes: notes.trim() || undefined,
          reassignOpenTasks,
          createFollowUpTask,
          confirmCount: selectAllMatching ? previewData?.totalMatched : undefined,
          idempotencyKey,
        },
      });
    },
    onSuccess: (res) => {
      setPreviewData(null);
      setBatchResult(res.data);
      setSelectedLeadIds([]);
      setSelectAllMatching(false);
      toast.push(
        `Processed ${res.data.batch.success_count}/${res.data.batch.total_count} leads (Batch ${res.data.batch.code})`,
        'success',
      );
      qc.invalidateQueries({ queryKey: ['alloc-leads'] });
      qc.invalidateQueries({ queryKey: ['lead-allocation-capacity'] });
      qc.invalidateQueries({ queryKey: ['lead-allocation-batches'] });
      qc.invalidateQueries({ queryKey: ['lead-transfers'] });
      qc.invalidateQueries({ queryKey: ['leads'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Bulk operation failed', 'error'),
  });

  const autoAllocate = useMutation({
    mutationFn: () => api<{ data: any }>('/leads/auto-allocate', { method: 'POST', body: {} }),
    onSuccess: (res) => {
      toast.push(
        res.data.allocated > 0
          ? `Auto-allocated ${res.data.allocated} lead(s) via active rules (${res.data.batchCode})`
          : res.data.message ?? 'No unallocated leads matched active rules',
        'success',
      );
      qc.invalidateQueries({ queryKey: ['alloc-leads'] });
      qc.invalidateQueries({ queryKey: ['lead-allocation-capacity'] });
      qc.invalidateQueries({ queryKey: ['lead-allocation-batches'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Auto-allocation failed', 'error'),
  });

  const createRule = useMutation({
    mutationFn: () =>
      api('/lead-allocation/rules', {
        method: 'POST',
        body: {
          name: newRule.name,
          description: newRule.description || null,
          priority: Number(newRule.priority) || 50,
          allocation_method: newRule.allocation_method,
          match_sources: newRule.match_sources.split(',').map((s) => s.trim()).filter(Boolean),
          match_territories: newRule.match_territories.split(',').map((s) => s.trim()).filter(Boolean),
          match_products: newRule.match_products.split(',').map((s) => s.trim()).filter(Boolean),
          assignee_ids: newRule.assignee_ids,
          respect_capacity: newRule.respect_capacity,
          create_followup_task: newRule.create_followup_task,
          followup_sla_hours: Number(newRule.followup_sla_hours) || 24,
        },
      }),
    onSuccess: () => {
      toast.push('Allocation rule saved', 'success');
      setRuleOpen(false);
      setNewRule({
        name: '', description: '', priority: 15, allocation_method: 'round_robin',
        match_sources: '', match_territories: '', match_products: '',
        assignee_ids: [], respect_capacity: true, create_followup_task: true, followup_sla_hours: 24,
      });
      qc.invalidateQueries({ queryKey: ['lead-allocation-rules'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Could not save rule', 'error'),
  });

  const deleteRule = useMutation({
    mutationFn: (id: string) => api(`/lead-allocation/rules/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.push('Rule deleted', 'info');
      qc.invalidateQueries({ queryKey: ['lead-allocation-rules'] });
    },
  });

  const saveWeights = useMutation({
    mutationFn: () => {
      const items = capacityList.map((c) => {
        const ed = capEdits[c.user_id];
        return {
          user_id: c.user_id,
          weight: ed?.weight ?? Number(c.weight),
          max_active_leads: ed?.max_active_leads ?? Number(c.max_active_leads),
          is_available: ed?.is_available ?? Boolean(c.is_available),
          skills: c.skills ?? [],
          territories: c.territories ?? [],
          team: c.team ?? 'Sales',
        };
      });
      return api('/lead-allocation/weights', { method: 'PUT', body: { items } });
    },
    onSuccess: () => {
      toast.push('Employee weights, capacities & availability saved', 'success');
      setCapEdits({});
      qc.invalidateQueries({ queryKey: ['lead-allocation-capacity'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to update weights', 'error'),
  });

  const decideTransfer = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) =>
      api(`/leads/transfers/${id}/decide`, { method: 'POST', body: { decision } }),
    onSuccess: () => {
      toast.push('Transfer decision recorded', 'success');
      qc.invalidateQueries({ queryKey: ['lead-transfers'] });
      qc.invalidateQueries({ queryKey: ['alloc-leads'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Transfer decision failed', 'error'),
  });

  const rollbackTransfer = useMutation({
    mutationFn: (id: string) =>
      api(`/leads/transfers/${id}/rollback`, {
        method: 'POST',
        body: { reason: 'Authorized ownership rollback from Lead Transfer workspace' },
      }),
    onSuccess: () => {
      toast.push('Transfer rolled back via new ownership transaction (history preserved)', 'success');
      qc.invalidateQueries({ queryKey: ['lead-transfers'] });
      qc.invalidateQueries({ queryKey: ['alloc-leads'] });
      qc.invalidateQueries({ queryKey: ['lead-allocation-capacity'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Rollback failed', 'error'),
  });

  const downloadBatchCsv = async (batchId: string, code: string) => {
    try {
      const token = tokenStore.get();
      const res = await fetch(`${apiBase}/leads/allocation-batches/${batchId}/export.csv`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) throw new Error('CSV download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${code}-results.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.push(err?.message ?? 'Could not export CSV', 'error');
    }
  };

  const openBatchDetails = async (batchId: string) => {
    try {
      const res = await api<{ data: any }>(`/leads/allocation-batches/${batchId}`);
      setSelectedBatchDetail(res.data);
    } catch (err: any) {
      toast.push(err?.message ?? 'Could not load batch details', 'error');
    }
  };

  const canBulkAssign = can('leads:bulk_assign');
  const canBulkTransfer = can('leads:bulk_transfer');
  const canRules = can('leads:rules');

  const unallocatedCount = (leadsRes?.data ?? []).filter((l) => !l.owner_id && !['converted', 'disqualified'].includes(l.status)).length;
  const totalActiveLeads = capacityList.reduce((s, c) => s + Number(c.active_leads || 0), 0);
  const totalCapacity = capacityList.filter((c) => c.is_eligible).reduce((s, c) => s + Number(c.max_active_leads || 0), 0);

  return (
    <div className="space-y-4">
      <ProductivityNav />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">
            {tab === 'transfer'
              ? 'Lead Transfer & Ownership Governance'
              : tab === 'rules'
              ? 'Auto Allocation Rules'
              : tab === 'batches'
              ? 'Allocation History & Batch Audit'
              : tab === 'capacity'
              ? 'Rep Weights & Lead Capacity'
              : 'Lead Allocation & Distribution Engine'}
          </h1>
          <p className="muted text-[13px] mt-0.5">
            Single, bulk, and rule-based lead assignment & transfer with live preview, capacity protection, append-only ownership history, and rollback.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can('leads:assign') && (
            <button className="btn btn-secondary" disabled={autoAllocate.isPending} onClick={() => autoAllocate.mutate()}>
              <Zap size={14} /> {autoAllocate.isPending ? 'Running Rules…' : 'Auto-Allocate Unassigned'}
            </button>
          )}
          {canRules && (
            <button className="btn btn-primary" onClick={() => setRuleOpen(true)}>
              <Plus size={14} /> New Allocation Rule
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Unallocated Leads" value={unallocatedCount} icon={<AlertTriangle size={16} />} tone={unallocatedCount > 0 ? 'warning' : 'success'} />
        <KpiCard label="Active Assigned Leads" value={totalActiveLeads} icon={<UserCheck size={16} />} />
        <KpiCard label="Eligible Reps" value={capacityList.filter((c) => c.is_eligible).length} sub={`of ${capacityList.length} team members`} icon={<Users size={16} />} tone="info" />
        <KpiCard label="Team Lead Capacity" value={`${totalActiveLeads} / ${totalCapacity}`} sub={totalCapacity ? `${Math.round((totalActiveLeads / totalCapacity) * 100)}% utilized` : '—'} icon={<Settings2 size={16} />} />
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { id: 'allocate', label: 'Single & Bulk Allocation', icon: UserCheck },
          { id: 'transfer', label: 'Lead Transfer & Rollback', icon: ArrowLeftRight },
          { id: 'rules', label: 'Automation Rules', icon: Sparkles },
          { id: 'capacity', label: 'Weights & Capacity', icon: Settings2 },
          { id: 'batches', label: 'Batch Audit & CSV', icon: History },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              className={`btn btn-sm ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setTab(t.id as any);
                if (t.id === 'transfer') setUnassignedOnly(false);
              }}
            >
              <Icon size={13} /> {t.label}
            </button>
          );
        })}
      </div>

      {/* ALLOCATE / TRANSFER WORKBENCH */}
      {(tab === 'allocate' || tab === 'transfer') && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          {/* Left 2 cols: Lead Selection & Filters */}
          <div className="xl:col-span-2 space-y-3">
            <div className="card card-pad space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                <input className="input" placeholder="Search leads…" value={q} onChange={(e) => setQ(e.target.value)} />
                <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All statuses</option>
                  <option value="new">New</option>
                  <option value="assigned">Assigned</option>
                  <option value="contacted">Contacted</option>
                  <option value="qualified">Qualified</option>
                </select>
                <select className="select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                  <option value="all">All sources</option>
                  <option value="website">Website</option>
                  <option value="campaign">Campaign</option>
                  <option value="referral">Referral</option>
                  <option value="partner">Partner</option>
                  <option value="outbound">Outbound</option>
                  <option value="inbound_call">Inbound Call</option>
                </select>
                <select className="select" value={ownerFilter} disabled={unassignedOnly} onChange={(e) => setOwnerFilter(e.target.value)}>
                  <option value="all">All current owners</option>
                  {capacityList.map((u) => <option key={u.user_id} value={u.user_id}>{u.full_name}</option>)}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={unassignedOnly} onChange={(e) => { setUnassignedOnly(e.target.checked); setSelectedLeadIds([]); setSelectAllMatching(false); }} />
                    <span>Show unassigned only</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={selectAllMatching}
                      onChange={(e) => {
                        setSelectAllMatching(e.target.checked);
                        if (e.target.checked) setSelectedLeadIds(allLeads.map((l) => l.id));
                        else setSelectedLeadIds([]);
                      }}
                    />
                    <span>Select all matching filters ({allLeads.length})</span>
                  </label>
                </div>
                <span className="mono muted">{selectAllMatching ? `${allLeads.length} matched (filter mode)` : `${selectedLeadIds.length} selected`}</span>
              </div>
            </div>

            <div className="card overflow-hidden">
              {leadsLoading ? <Spinner label="Loading leads" /> : allLeads.length === 0 ? (
                <EmptyState title="No leads match your filters" body="Clear the unassigned filter or adjust status/source filters." />
              ) : (
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: 36 }}>
                          <input
                            type="checkbox"
                            checked={allLeads.length > 0 && selectedLeadIds.length === allLeads.length}
                            onChange={(e) => {
                              setSelectAllMatching(false);
                              setSelectedLeadIds(e.target.checked ? allLeads.map((l) => l.id) : []);
                            }}
                          />
                        </th>
                        <th>Lead</th>
                        <th>Source / Territory</th>
                        <th>Current Owner</th>
                        <th>Status</th>
                        <th>Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allLeads.map((l) => (
                        <tr key={l.id}>
                          <td>
                            <input
                              type="checkbox"
                              checked={selectAllMatching || selectedLeadIds.includes(l.id)}
                              onChange={() => toggleLead(l.id)}
                            />
                          </td>
                          <td>
                            <div className="mono text-[11.5px] muted">{l.code}</div>
                            <div className="font-medium text-[13px]">{l.subject}</div>
                            <div className="text-[11.5px] muted">{l.company_name ?? l.contact_name}</div>
                          </td>
                          <td className="text-[12.5px]">
                            <div>{titleCase(l.source)}</div>
                            <div className="muted text-[11.5px]">{l.territory ?? 'Unassigned region'}</div>
                          </td>
                          <td className="text-[12.5px]">{l.owner_name ?? <span className="muted">Unallocated</span>}</td>
                          <td><Badge value={l.status} /></td>
                          <td className="mono">{l.score ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Right col: Distribution Config & Preview */}
          <div className="card card-pad space-y-4 h-fit">
            <div className="font-semibold text-[15px]">
              {tab === 'transfer' ? 'Transfer Policy & Target Pool' : 'Distribution Method & Assignees'}
            </div>

            <div>
              <label className="label">Allocation / Distribution Method</label>
              <select
                className="select"
                value={method}
                onChange={(e) => {
                  const m = e.target.value as any;
                  setMethod(m);
                  if (m === 'manual' && selectedAssignees.length > 1) setSelectedAssignees([selectedAssignees[0]]);
                }}
              >
                <option value="manual">Manual Assignment (Single Employee)</option>
                <option value="equal">Equal Distribution</option>
                <option value="round_robin">Round Robin (Sequential)</option>
                <option value="weighted">Weighted Distribution</option>
                <option value="capacity">Capacity-Based Distribution</option>
              </select>
            </div>

            <div>
              <label className="label">Target Employee(s) ({selectedAssignees.length} selected)</label>
              <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                {activeEmployees.map((emp) => {
                  const checked = selectedAssignees.includes(emp.user_id);
                  return (
                    <label
                      key={emp.user_id}
                      className={`flex items-center justify-between gap-2 p-2 rounded-lg cursor-pointer text-[12.5px] ${!emp.is_available ? 'opacity-50' : ''}`}
                      style={{ border: `1px solid ${checked ? 'var(--ink)' : 'var(--line)'}`, background: checked ? 'var(--surface-3)' : 'var(--surface)' }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type={method === 'manual' ? 'radio' : 'checkbox'}
                          name="assignee-pool"
                          disabled={!emp.is_available}
                          checked={checked}
                          onChange={() => toggleAssignee(emp.user_id)}
                        />
                        <div className="truncate">
                          <div className="font-medium truncate">{emp.full_name}</div>
                          <div className="text-[11px] muted">
                            Wt {emp.weight} · {emp.active_leads}/{emp.max_active_leads} leads {!emp.is_available ? '· Unavailable' : ''}
                          </div>
                        </div>
                      </div>
                      <span className="mono text-[11px] muted shrink-0">{emp.remaining_capacity} free</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="label">{tab === 'transfer' ? 'Transfer Reason (Mandatory) *' : 'Allocation Reason / Note'}</label>
              <input
                className="input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={tab === 'transfer' ? 'e.g. Territory handover / employee leave' : 'e.g. Q3 campaign lead routing'}
              />
            </div>

            <div className="space-y-2 text-[12.5px]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={respectCapacity} onChange={(e) => setRespectCapacity(e.target.checked)} />
                <span>Enforce max active lead capacity caps</span>
              </label>
              {tab === 'transfer' && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={reassignOpenTasks} onChange={(e) => setReassignOpenTasks(e.target.checked)} />
                  <span>Reassign open follow-up tasks (completed tasks & history remain unchanged)</span>
                </label>
              )}
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={createFollowUpTask} onChange={(e) => setCreateFollowUpTask(e.target.checked)} />
                <span>Create 24h follow-up task for each lead</span>
              </label>
            </div>

            {(tab === 'transfer' ? canBulkTransfer : canBulkAssign) ? (
              <button
                className="btn btn-primary w-full justify-center"
                disabled={(!selectAllMatching && selectedLeadIds.length === 0) || selectedAssignees.length === 0 || runPreview.isPending}
                onClick={() => runPreview.mutate()}
              >
                <Eye size={14} /> {runPreview.isPending ? 'Computing Preview…' : `Preview ${tab === 'transfer' ? 'Transfer' : 'Allocation'}`}
              </button>
            ) : (
              <div className="p-3 rounded-lg text-[12px] muted" style={{ background: 'var(--surface-3)' }}>
                Your role does not have bulk {tab === 'transfer' ? 'transfer' : 'allocation'} permission. Ask a Sales Manager or Administrator.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TRANSFER HISTORY & ROLLBACK TABLE (shown below Transfer Workbench) */}
      {tab === 'transfer' && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 font-semibold text-[14px]" style={{ borderBottom: '1px solid var(--line)' }}>
            Transfer History, Approvals & Authorized Rollback
          </div>
          {transfersLoading ? <Spinner /> : (transfersRes?.data ?? []).length === 0 ? (
            <EmptyState title="No lead transfers recorded yet" body="All single and bulk transfers appear here with reason, task handover counts, and rollback controls." />
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Transfer</th>
                    <th>Lead</th>
                    <th>Ownership Move</th>
                    <th>Reason</th>
                    <th>Tasks Moved</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(transfersRes?.data ?? []).map((tr: any) => (
                    <tr key={tr.id}>
                      <td className="mono text-[12px] font-medium">{tr.code}</td>
                      <td>
                        <div className="mono text-[11.5px] muted">{tr.lead_code}</div>
                        <div className="text-[13px] font-medium">{tr.lead_subject}</div>
                      </td>
                      <td className="text-[12.5px]">
                        {tr.from_owner_name ?? 'Unassigned'} → <strong>{tr.to_owner_name}</strong>
                      </td>
                      <td className="text-[12.5px] max-w-[220px] truncate">{tr.reason}</td>
                      <td className="mono">{tr.tasks_reassigned ?? 0}</td>
                      <td><Badge value={tr.status} /></td>
                      <td className="mono text-[12px] muted">{dateTime(tr.created_at)}</td>
                      <td className="text-right">
                        <div className="inline-flex gap-1">
                          {tr.status === 'pending' && can('leads:transfer') && (
                            <>
                              <button className="btn btn-primary btn-sm" onClick={() => decideTransfer.mutate({ id: tr.id, decision: 'approve' })}>Approve</button>
                              <button className="btn btn-ghost btn-sm" onClick={() => decideTransfer.mutate({ id: tr.id, decision: 'reject' })}>Reject</button>
                            </>
                          )}
                          {tr.status === 'executed' && tr.from_owner_id && !tr.rollback_of_id && can('leads:transfer') && (
                            <button className="btn btn-secondary btn-sm" onClick={() => rollbackTransfer.mutate(tr.id)}>
                              <RotateCcw size={12} /> Rollback
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* AUTOMATION RULES TAB */}
      {tab === 'rules' && (
        <div className="card overflow-hidden">
          {rulesLoading ? <Spinner /> : (rulesRes?.data ?? []).length === 0 ? (
            <EmptyState title="No lead allocation rules configured" body="Create rules by source, territory, product interest, or capacity." />
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Priority</th>
                    <th>Rule Name</th>
                    <th>Method</th>
                    <th>Criteria</th>
                    <th>Follow-up SLA</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(rulesRes?.data ?? []).map((r: any) => (
                    <tr key={r.id}>
                      <td className="mono font-semibold">#{r.priority}</td>
                      <td>
                        <div className="font-medium">{r.name}</div>
                        {r.description && <div className="text-[12px] muted">{r.description}</div>}
                      </td>
                      <td><Badge value={r.allocation_method} /></td>
                      <td className="text-[12px] muted">
                        {r.match_sources?.length ? <div>Sources: {r.match_sources.join(', ')}</div> : null}
                        {r.match_territories?.length ? <div>Territories: {r.match_territories.join(', ')}</div> : null}
                        {r.match_products?.length ? <div>Products: {r.match_products.join(', ')}</div> : null}
                        {!r.match_sources?.length && !r.match_territories?.length && !r.match_products?.length && <span>All leads (fallback)</span>}
                      </td>
                      <td className="mono text-[12px]">{r.create_followup_task ? `${r.followup_sla_hours}h SLA` : 'No auto task'}</td>
                      <td><Badge value={r.is_active ? 'active' : 'paused'} /></td>
                      <td className="text-right">
                        {canRules && (
                          <button className="btn btn-ghost btn-sm" onClick={() => deleteRule.mutate(r.id)}>
                            <Trash2 size={13} />
                          </button>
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

      {/* WEIGHTS & CAPACITY TAB */}
      {tab === 'capacity' && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="font-semibold text-[14px]">Employee Allocation Weights, Max Capacity & Availability</div>
            {canRules && (
              <button className="btn btn-primary btn-sm" disabled={saveWeights.isPending} onClick={() => saveWeights.mutate()}>
                {saveWeights.isPending ? 'Saving…' : 'Save Capacity Matrix'}
              </button>
            )}
          </div>
          {capLoading ? <Spinner /> : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Role / Team</th>
                    <th>Weight (1–100)</th>
                    <th>Max Active Leads</th>
                    <th>Current Utilization</th>
                    <th>Available</th>
                  </tr>
                </thead>
                <tbody>
                  {capacityList.map((c: any) => {
                    const ed = capEdits[c.user_id] ?? {
                      weight: Number(c.weight),
                      max_active_leads: Number(c.max_active_leads),
                      is_available: Boolean(c.is_available),
                    };
                    return (
                      <tr key={c.user_id}>
                        <td>
                          <div className="flex items-center gap-2">
                            <Avatar name={c.full_name} size={26} />
                            <div>
                              <div className="font-medium text-[13px]">{c.full_name}</div>
                              <div className="text-[11.5px] muted">{c.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="text-[12.5px]">{c.role_name} · {c.team}</td>
                        <td style={{ width: 120 }}>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            disabled={!canRules}
                            className="input py-1 mono"
                            value={ed.weight}
                            onChange={(e) => setCapEdits({ ...capEdits, [c.user_id]: { ...ed, weight: Number(e.target.value) } })}
                          />
                        </td>
                        <td style={{ width: 140 }}>
                          <input
                            type="number"
                            min={1}
                            max={500}
                            disabled={!canRules}
                            className="input py-1 mono"
                            value={ed.max_active_leads}
                            onChange={(e) => setCapEdits({ ...capEdits, [c.user_id]: { ...ed, max_active_leads: Number(e.target.value) } })}
                          />
                        </td>
                        <td style={{ minWidth: 160 }}>
                          <div className="text-[11.5px] mono mb-1">{c.active_leads} / {ed.max_active_leads} active leads</div>
                          <Progress value={Math.min(100, Math.round((Number(c.active_leads) / Math.max(1, ed.max_active_leads)) * 100))} />
                        </td>
                        <td>
                          <label className="flex items-center gap-2 text-[12.5px]">
                            <input
                              type="checkbox"
                              disabled={!canRules}
                              checked={ed.is_available}
                              onChange={(e) => setCapEdits({ ...capEdits, [c.user_id]: { ...ed, is_available: e.target.checked } })}
                            />
                            <span>{ed.is_available ? 'Available' : 'Out / Paused'}</span>
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* BATCH HISTORY TAB */}
      {tab === 'batches' && (
        <div className="card overflow-hidden">
          {batchesLoading ? <Spinner /> : (batchesRes?.data ?? []).length === 0 ? (
            <EmptyState title="No bulk batches executed yet" body="Every bulk allocation, bulk transfer, or auto-allocation sweep is audited here with CSV export." />
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Batch Code</th>
                    <th>Operation</th>
                    <th>Method</th>
                    <th>Processed</th>
                    <th>By</th>
                    <th>Status</th>
                    <th>Timestamp</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(batchesRes?.data ?? []).map((b: any) => (
                    <tr key={b.id}>
                      <td className="mono font-medium">{b.code}</td>
                      <td><Badge value={b.operation} /></td>
                      <td><Badge value={b.method} /></td>
                      <td className="mono text-[12.5px]">
                        <span style={{ color: 'var(--success)' }}>{b.success_count} ok</span> · {b.skipped_count} skip · {b.failed_count} fail
                      </td>
                      <td>{b.created_by_name}</td>
                      <td><Badge value={b.status} /></td>
                      <td className="mono text-[12px] muted">{dateTime(b.created_at)}</td>
                      <td className="text-right">
                        <div className="inline-flex gap-1">
                          <button className="btn btn-secondary btn-sm" onClick={() => openBatchDetails(b.id)}>Details</button>
                          <button className="btn btn-ghost btn-sm" onClick={() => downloadBatchCsv(b.id, b.code)}>
                            <Download size={13} /> CSV
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PREVIEW MODAL */}
      <Modal
        open={Boolean(previewData)}
        title={`Allocation Preview — ${previewData?.plannedCount ?? 0} of ${previewData?.totalMatched ?? 0} Leads Ready`}
        width={760}
        onClose={() => setPreviewData(null)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setPreviewData(null)}>Back</button>
            <button
              className="btn btn-primary"
              disabled={(previewData?.plannedCount ?? 0) === 0 || executeBulk.isPending}
              onClick={() => executeBulk.mutate()}
            >
              <CheckCircle2 size={14} /> {executeBulk.isPending ? 'Executing…' : `Confirm & Execute (${previewData?.plannedCount ?? 0} Leads)`}
            </button>
          </>
        }
      >
        {previewData && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <div className="text-[11.5px] muted">Matched Leads</div>
                <div className="mono text-[20px] font-semibold">{previewData.totalMatched}</div>
              </div>
              <div className="p-3 rounded-xl" style={{ background: 'var(--success-soft)' }}>
                <div className="text-[11.5px]" style={{ color: 'var(--success)' }}>Will Be Assigned</div>
                <div className="mono text-[20px] font-semibold" style={{ color: 'var(--success)' }}>{previewData.plannedCount}</div>
              </div>
              <div className="p-3 rounded-xl" style={{ background: 'var(--warning-soft)' }}>
                <div className="text-[11.5px]" style={{ color: 'var(--warning)' }}>Skipped / Ineligible</div>
                <div className="mono text-[20px] font-semibold" style={{ color: 'var(--warning)' }}>{previewData.skippedCount}</div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-[13px] mb-2">Projected Employee Capacity Impact</div>
              <div className="space-y-2">
                {(previewData.capacitySummary ?? []).map((c: any) => (
                  <div key={c.userId} className="flex items-center justify-between gap-3 text-[12.5px]">
                    <span className="w-[160px] truncate font-medium">{c.fullName}</span>
                    <span className="mono muted w-[130px]">{c.beforeActive} → <strong>{c.afterActive}</strong> / {c.maxActiveLeads} (+{c.added})</span>
                    <div className="flex-1"><Progress value={c.utilizationPct} tone={c.utilizationPct >= 90 ? 'red' : 'green'} /></div>
                  </div>
                ))}
              </div>
            </div>

            <div className="max-h-[220px] overflow-y-auto rounded-xl" style={{ border: '1px solid var(--line)' }}>
              <table className="table">
                <thead>
                  <tr><th>Lead</th><th>Current</th><th>Proposed</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {(previewData.items ?? []).slice(0, 60).map((it: any) => (
                    <tr key={it.leadId}>
                      <td className="text-[12px]"><span className="mono muted">{it.leadCode}</span> {it.leadSubject}</td>
                      <td className="text-[12px] muted">{it.fromOwnerName ?? 'Unassigned'}</td>
                      <td className="text-[12px] font-medium">{it.toOwnerName ?? '—'}</td>
                      <td className="text-[12px]">
                        {it.status === 'planned' ? <Badge value="active" label="Ready" /> : <span style={{ color: 'var(--warning)' }}>{it.reason}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* BATCH RESULTS MODAL */}
      <Modal
        open={Boolean(batchResult || selectedBatchDetail)}
        title={`Batch Results: ${(batchResult ?? selectedBatchDetail)?.batch?.code ?? ''}`}
        width={740}
        onClose={() => { setBatchResult(null); setSelectedBatchDetail(null); }}
        footer={
          <>
            {(batchResult ?? selectedBatchDetail)?.batch && (
              <button
                className="btn btn-secondary"
                onClick={() => {
                  const b = (batchResult ?? selectedBatchDetail).batch;
                  downloadBatchCsv(b.id, b.code);
                }}
              >
                <Download size={14} /> Download CSV Results
              </button>
            )}
            <button className="btn btn-primary" onClick={() => { setBatchResult(null); setSelectedBatchDetail(null); }}>Done</button>
          </>
        }
      >
        {(batchResult ?? selectedBatchDetail) && (
          <div className="space-y-3">
            <div className="text-[13px] muted">
              Processed <strong>{(batchResult ?? selectedBatchDetail).batch.total_count}</strong> leads —{' '}
              <span style={{ color: 'var(--success)' }}><strong>{(batchResult ?? selectedBatchDetail).batch.success_count}</strong> succeeded</span>,{' '}
              <strong>{(batchResult ?? selectedBatchDetail).batch.skipped_count}</strong> skipped,{' '}
              <strong>{(batchResult ?? selectedBatchDetail).batch.failed_count}</strong> failed.
            </div>
            <div className="max-h-[320px] overflow-y-auto rounded-xl" style={{ border: '1px solid var(--line)' }}>
              <table className="table">
                <thead>
                  <tr><th>Lead</th><th>Previous</th><th>New Owner</th><th>Status</th><th>Detail</th></tr>
                </thead>
                <tbody>
                  {((batchResult ?? selectedBatchDetail).items ?? []).map((it: any) => (
                    <tr key={it.id}>
                      <td className="text-[12px]"><span className="mono muted">{it.lead_code}</span> {it.lead_subject}</td>
                      <td className="text-[12px] muted">{it.from_owner_name ?? 'Unassigned'}</td>
                      <td className="text-[12px] font-medium">{it.to_owner_name ?? '—'}</td>
                      <td><Badge value={it.status === 'success' ? 'completed' : it.status} /></td>
                      <td className="text-[12px] muted">{it.reason ?? (it.tasks_reassigned ? `${it.tasks_reassigned} open task(s) moved` : 'Assigned')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* NEW ALLOCATION RULE MODAL */}
      <Modal
        open={ruleOpen}
        title="Create Lead Allocation Rule"
        width={600}
        onClose={() => setRuleOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setRuleOpen(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={!newRule.name.trim() || createRule.isPending} onClick={() => createRule.mutate()}>
              Save Rule
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <label className="label">Rule Name *</label>
            <input className="input" value={newRule.name} onChange={(e) => setNewRule({ ...newRule, name: e.target.value })} placeholder="e.g. South Region Website ERP Leads" />
          </div>
          <div>
            <label className="label">Priority (lower runs first)</label>
            <input type="number" className="input" value={newRule.priority} onChange={(e) => setNewRule({ ...newRule, priority: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label">Distribution Method</label>
            <select className="select" value={newRule.allocation_method} onChange={(e) => setNewRule({ ...newRule, allocation_method: e.target.value })}>
              <option value="round_robin">Round Robin</option>
              <option value="equal">Equal</option>
              <option value="weighted">Weighted</option>
              <option value="capacity">Capacity-Based</option>
            </select>
          </div>
          <div>
            <label className="label">Lead Sources (comma separated)</label>
            <input className="input" value={newRule.match_sources} onChange={(e) => setNewRule({ ...newRule, match_sources: e.target.value })} placeholder="website, campaign" />
          </div>
          <div>
            <label className="label">Territories (comma separated)</label>
            <input className="input" value={newRule.match_territories} onChange={(e) => setNewRule({ ...newRule, match_territories: e.target.value })} placeholder="South, West" />
          </div>
          <div>
            <label className="label">Product Interest (comma separated)</label>
            <input className="input" value={newRule.match_products} onChange={(e) => setNewRule({ ...newRule, match_products: e.target.value })} placeholder="ERP, POS" />
          </div>
          <div>
            <label className="label">Follow-up SLA (hours)</label>
            <input type="number" className="input" value={newRule.followup_sla_hours} onChange={(e) => setNewRule({ ...newRule, followup_sla_hours: Number(e.target.value) })} />
          </div>
          <div className="md:col-span-2">
            <label className="label">Restrict to Specific Employees (leave unchecked for all eligible reps)</label>
            <div className="flex flex-wrap gap-2">
              {activeEmployees.map((u) => {
                const picked = newRule.assignee_ids.includes(u.user_id);
                return (
                  <label key={u.user_id} className="inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1 rounded-lg cursor-pointer" style={{ border: '1px solid var(--line)' }}>
                    <input
                      type="checkbox"
                      checked={picked}
                      onChange={(e) =>
                        setNewRule({
                          ...newRule,
                          assignee_ids: e.target.checked
                            ? [...newRule.assignee_ids, u.user_id]
                            : newRule.assignee_ids.filter((x) => x !== u.user_id),
                        })
                      }
                    />
                    {u.full_name}
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
