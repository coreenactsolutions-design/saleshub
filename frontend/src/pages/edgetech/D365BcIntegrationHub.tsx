import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Database,
  RefreshCw,
  Send,
  ShieldCheck,
  Wifi,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api';
import { inr, inrShort, relative } from '@/lib/format';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';

type BcTab = 'overview' | 'masters' | 'queue' | 'milestones';

const DIRECTION_LABEL: Record<string, string> = {
  bc_to_crm: 'BC → CRM',
  crm_to_bc: 'CRM → BC',
  bidirectional: 'BC ↔ CRM',
};

function StatusBadge({ status }: { status?: string }) {
  const s = (status || 'idle').toLowerCase();
  let cls = 'badge-neutral';
  if (['synced', 'passed', 'approved', 'paid', 'connected', 'sandbox_ready', 'active'].includes(s)) cls = 'badge-success';
  else if (['awaiting_approval', 'pending', 'partially_paid', 'warning', 'reminder', 'retrying', 'validating'].includes(s)) cls = 'badge-warning';
  else if (['failed', 'rejected', 'overdue', 'critical', 'error'].includes(s)) cls = 'badge-danger';
  return <span className={`badge ${cls}`}>{s.replace(/_/g, ' ')}</span>;
}

export default function D365BcIntegrationHub() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [tab, setTab] = useState<BcTab>('overview');
  const [masterFilter, setMasterFilter] = useState<string>('customer');
  const [queueFilter, setQueueFilter] = useState<string>('');
  const [pushPoOpen, setPushPoOpen] = useState(false);
  const [selectedTxn, setSelectedTxn] = useState<any>(null);
  const [decisionRemarks, setDecisionRemarks] = useState('');

  const { data: overviewRes, isLoading } = useQuery({
    queryKey: ['d365-bc-overview'],
    queryFn: () => api<{ data: any }>('/project-flow/d365-bc/overview'),
  });

  const { data: mastersRes } = useQuery({
    queryKey: ['d365-bc-masters', masterFilter],
    queryFn: () => api<{ data: { mappings: any[]; records: any[] } }>(`/project-flow/d365-bc/masters?entity_type=${encodeURIComponent(masterFilter)}`),
    enabled: tab === 'masters',
  });

  const { data: queueRes } = useQuery({
    queryKey: ['d365-bc-queue', queueFilter],
    queryFn: () => api<{ data: any[] }>(`/project-flow/d365-bc/queue${queueFilter ? `?status=${encodeURIComponent(queueFilter)}` : ''}`),
    enabled: tab === 'queue',
  });

  const { data: milestonesRes } = useQuery({
    queryKey: ['d365-bc-milestones'],
    queryFn: () => api<{ data: any[] }>('/project-flow/d365-bc/milestones'),
    enabled: tab === 'milestones' || tab === 'overview',
  });

  const { data: posRes } = useQuery({
    queryKey: ['pf-pos-for-bc'],
    queryFn: () => api<{ data: any[] }>('/project-flow/purchase-orders'),
    enabled: pushPoOpen,
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['d365-bc-overview'] });
    qc.invalidateQueries({ queryKey: ['d365-bc-masters'] });
    qc.invalidateQueries({ queryKey: ['d365-bc-queue'] });
    qc.invalidateQueries({ queryKey: ['d365-bc-milestones'] });
  };

  const testConnMut = useMutation({
    mutationFn: () => api<{ data: any }>('/project-flow/d365-bc/connection/test', { method: 'POST', body: '{}' }),
    onSuccess: (res) => { push(res.data?.message || 'Connection checked.'); invalidateAll(); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const pullUpdatesMut = useMutation({
    mutationFn: () => api<{ data: any }>('/project-flow/d365-bc/queue/pull-updates', { method: 'POST', body: '{}' }),
    onSuccess: (res) => {
      push(`Pulled D365 BC updates — ${res.data?.milestones_refreshed ?? 0} milestones refreshed.`);
      invalidateAll();
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const syncMasterMut = useMutation({
    mutationFn: (entityType: string) => api<{ data: any }>(`/project-flow/d365-bc/masters/${entityType}/sync`, { method: 'POST', body: '{}' }),
    onSuccess: (res) => {
      push(`Synced ${res.data?.mapping?.display_name}: ${res.data?.mapping?.record_count ?? 0} records (${res.data?.transaction?.txn_id}).`);
      invalidateAll();
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const pushPoMut = useMutation({
    mutationFn: (poId: string) => api<{ data: any }>(`/project-flow/d365-bc/queue/push-po/${poId}`, { method: 'POST', body: '{}' }),
    onSuccess: (res) => {
      push(`Queued PO for D365 BC (${res.data?.txn_id}).`);
      setPushPoOpen(false);
      setTab('queue');
      invalidateAll();
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const validateMut = useMutation({
    mutationFn: (id: string) => api<{ data: any }>(`/project-flow/d365-bc/queue/${id}/validate`, { method: 'POST', body: '{}' }),
    onSuccess: () => { push('Validation check updated.'); invalidateAll(); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const approveMut = useMutation({
    mutationFn: ({ id, decision, remarks }: { id: string; decision: 'approve' | 'reject'; remarks?: string }) =>
      api<{ data: any }>(`/project-flow/d365-bc/queue/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ decision, remarks }),
      }),
    onSuccess: (res) => {
      push(`Transaction ${res.data?.txn_id}: ${res.data?.sync_status}${res.data?.bc_document_no ? ` (${res.data.bc_document_no})` : ''}.`);
      setSelectedTxn(null);
      setDecisionRemarks('');
      invalidateAll();
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const retryMut = useMutation({
    mutationFn: (id: string) => api<{ data: any }>(`/project-flow/d365-bc/queue/${id}/retry`, { method: 'POST', body: '{}' }),
    onSuccess: (res) => { push(`Retry succeeded (${res.data?.bc_document_no}).`); invalidateAll(); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const ackAlertMut = useMutation({
    mutationFn: (id: string) => api<{ data: any }>(`/project-flow/d365-bc/milestones/${id}/acknowledge`, { method: 'POST', body: '{}' }),
    onSuccess: () => { push('Collection alert acknowledged.'); invalidateAll(); },
    onError: (e: any) => push(e.message, 'error'),
  });

  if (isLoading) return <div className="p-8"><Spinner label="Loading D365 Business Central hub…" /></div>;

  const ov = overviewRes?.data;
  const conn = ov?.connection;
  const summary = ov?.summary ?? {};
  const lanes = ov?.lifecycle_lanes ?? {};
  const alerts: any[] = ov?.alerts ?? [];
  const mappings: any[] = mastersRes?.data?.mappings ?? ov?.mappings ?? [];
  const masterRecords: any[] = mastersRes?.data?.records ?? [];
  const queueRows: any[] = queueRes?.data ?? [];
  const milestones: any[] = milestonesRes?.data ?? [];
  const pos: any[] = posRes?.data ?? [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="serif text-[26px] leading-tight">Microsoft Dynamics 365 Business Central</h1>
            <span className={`badge ${conn?.effective_mode === 'live' ? 'badge-success' : 'badge-warning'}`}>
              {conn?.effective_mode === 'live' ? 'Live API v2.0' : 'Sandbox Engine'}
            </span>
          </div>
          <p className="text-[13px] muted mt-1">
            Bi-directional API integration between Coreenact CRM and D365 Business Central ({conn?.company_name}) — managing project ownership in CRM and finance, procurement, production, invoicing &amp; accounting in D365 BC.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" className="btn btn-sm" onClick={() => testConnMut.mutate()} disabled={testConnMut.isPending}>
            <Wifi size={14} /> {testConnMut.isPending ? 'Testing…' : 'Test Connection'}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => pullUpdatesMut.mutate()} disabled={pullUpdatesMut.isPending}>
            <RefreshCw size={14} className={pullUpdatesMut.isPending ? 'animate-spin' : ''} /> Pull BC Updates
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setPushPoOpen(true)}>
            <Send size={14} /> Push PO to D365 BC
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="card p-3.5">
          <div className="text-[11.5px] muted">Master Entities</div>
          <div className="text-[22px] font-semibold mt-0.5">{summary.enabled_mappings ?? 0}/{summary.total_mappings ?? 0}</div>
          <div className="text-[11px] muted mt-0.5">Synced from D365 BC</div>
        </div>
        <div className="card p-3.5">
          <div className="text-[11.5px] muted">Synced Transactions</div>
          <div className="text-[22px] font-semibold mt-0.5">{summary.synced_txns ?? 0}</div>
          <div className="text-[11px] muted mt-0.5">Verified Transaction IDs</div>
        </div>
        <div className="card p-3.5">
          <div className="text-[11.5px] muted">Awaiting Approval</div>
          <div className="text-[22px] font-semibold mt-0.5" style={{ color: summary.pending_approval ? 'var(--warning)' : undefined }}>
            {summary.pending_approval ?? 0}
          </div>
          <div className="text-[11px] muted mt-0.5">Validation / PO gate</div>
        </div>
        <div className="card p-3.5">
          <div className="text-[11.5px] muted">Failed / Retry</div>
          <div className="text-[22px] font-semibold mt-0.5" style={{ color: summary.failed_txns ? 'var(--danger)' : undefined }}>
            {summary.failed_txns ?? 0}
          </div>
          <div className="text-[11px] muted mt-0.5">Manual retry queue</div>
        </div>
        <div className="card p-3.5">
          <div className="text-[11.5px] muted">Collection Alerts</div>
          <div className="text-[22px] font-semibold mt-0.5" style={{ color: summary.active_collection_alerts ? 'var(--danger)' : undefined }}>
            {summary.active_collection_alerts ?? 0}
          </div>
          <div className="text-[11px] muted mt-0.5">{inrShort(summary.total_overdue_amount ?? 0)} due / overdue</div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 border-b" style={{ borderColor: 'var(--line)' }}>
        {([
          { id: 'overview', label: 'Integration Scope & Status', icon: <ArrowLeftRight size={14} /> },
          { id: 'masters', label: 'Master Data Sync', icon: <Database size={14} /> },
          { id: 'queue', label: 'API Queue & Approvals', icon: <ShieldCheck size={14} /> },
          { id: 'milestones', label: 'Payment Milestones & Alerts', icon: <AlertTriangle size={14} /> },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className="px-3.5 py-2.5 text-[13px] font-medium flex items-center gap-1.5 border-b-2 transition-colors"
            style={{
              borderColor: tab === t.id ? 'var(--brand)' : 'transparent',
              color: tab === t.id ? 'var(--ink)' : 'var(--ink-muted)',
            }}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW & 4-LANE END-TO-END FLOW */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <div>
                <h2 className="text-[15px] font-semibold">End-to-End Business Process Flow</h2>
                <p className="text-[12.5px] muted">Coreenact CRM owns pre-sales through Customer PO and post-order AMC; D365 Business Central owns execution, inventory, invoicing &amp; accounting.</p>
              </div>
              <div className="text-[11.5px] muted">
                Host: <span className="font-mono">{conn?.api_host}</span> · Env: <strong>{conn?.environment_name}</strong> · API {conn?.api_version}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-3">
              {/* Lane 1 */}
              <div className="rounded-xl p-4 border" style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}>
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--brand)' }}>1. Coreenact CRM</div>
                <div className="text-[12px] muted mt-1.5 leading-relaxed">
                  Lead → Project Registration → Duplicate Check → Opportunity → RFQ → BOQ → Costing → Quotation → Negotiation → Customer PO
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t text-[12px]" style={{ borderColor: 'var(--line)' }}>
                  <div><span className="muted">Leads</span><div className="font-semibold text-[15px]">{lanes.crm_presales?.leads ?? 0}</div></div>
                  <div><span className="muted">Projects</span><div className="font-semibold text-[15px]">{lanes.crm_presales?.projects ?? 0}</div></div>
                  <div><span className="muted">Opps</span><div className="font-semibold text-[15px]">{lanes.crm_presales?.opportunities ?? 0}</div></div>
                  <div><span className="muted">Customer POs</span><div className="font-semibold text-[15px]">{lanes.crm_presales?.customer_pos ?? 0}</div></div>
                </div>
              </div>

              {/* Lane 2 */}
              <div className="rounded-xl p-4 border" style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}>
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--warning)' }}>2. Integration Layer</div>
                <div className="text-[12px] muted mt-1.5 leading-relaxed flex items-center gap-1 flex-wrap">
                  Validation <ArrowRight size={11} /> Approval <ArrowRight size={11} /> API Sync <ArrowRight size={11} /> Transaction ID
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t text-[12px]" style={{ borderColor: 'var(--line)' }}>
                  <div><span className="muted">Queued</span><div className="font-semibold text-[15px]">{lanes.integration_layer?.queued ?? 0}</div></div>
                  <div><span className="muted">Val. Failed</span><div className="font-semibold text-[15px]">{lanes.integration_layer?.validation_failed ?? 0}</div></div>
                  <div><span className="muted">Approvals</span><div className="font-semibold text-[15px]">{lanes.integration_layer?.awaiting_approval ?? 0}</div></div>
                  <div><span className="muted">Synced</span><div className="font-semibold text-[15px]">{lanes.integration_layer?.synced ?? 0}</div></div>
                </div>
              </div>

              {/* Lane 3 */}
              <div className="rounded-xl p-4 border" style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}>
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--success)' }}>3. D365 Business Central</div>
                <div className="text-[12px] muted mt-1.5 leading-relaxed">
                  Sales Order → Procurement → Inventory → Production → Dispatch → Installation → Invoice → Payment
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t text-[12px]" style={{ borderColor: 'var(--line)' }}>
                  <div><span className="muted">Sales Orders</span><div className="font-semibold text-[15px]">{lanes.d365_bc?.sales_orders ?? 0}</div></div>
                  <div><span className="muted">Invoices</span><div className="font-semibold text-[15px]">{lanes.d365_bc?.invoices ?? 0}</div></div>
                  <div className="col-span-2"><span className="muted">Masters Synced</span><div className="font-semibold text-[15px]">{lanes.d365_bc?.masters_synced ?? 0} records</div></div>
                </div>
              </div>

              {/* Lane 4 */}
              <div className="rounded-xl p-4 border" style={{ borderColor: 'var(--line)', background: 'var(--surface-2)' }}>
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent-sky-strong)' }}>4. CRM Live Feedback</div>
                <div className="text-[12px] muted mt-1.5 leading-relaxed">
                  Live Order Status → Payment Milestones → Collection Alerts → Project Closure → AMC
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t text-[12px]" style={{ borderColor: 'var(--line)' }}>
                  <div><span className="muted">Milestones</span><div className="font-semibold text-[15px]">{lanes.crm_feedback?.milestones ?? 0}</div></div>
                  <div><span className="muted">Paid</span><div className="font-semibold text-[15px]">{lanes.crm_feedback?.paid_milestones ?? 0}</div></div>
                  <div className="col-span-2"><span className="muted">Active Alerts</span><div className="font-semibold text-[15px]" style={{ color: alerts.length ? 'var(--danger)' : undefined }}>{lanes.crm_feedback?.overdue_alerts ?? 0}</div></div>
                </div>
              </div>
            </div>
          </div>

          {/* Connection Security Note + Active Collection Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold">Connector Health &amp; Credentials</h3>
                <StatusBadge status={conn?.last_ping_status} />
              </div>
              <div className="grid grid-cols-2 gap-2 text-[12.5px]">
                <div><span className="muted">Environment</span><div className="font-medium">{conn?.environment_name}</div></div>
                <div><span className="muted">Auto-Sync Interval</span><div className="font-medium">Every {conn?.sync_interval_minutes ?? 15} mins</div></div>
                <div><span className="muted">Last Ping</span><div className="font-medium">{conn?.last_ping_at ? relative(conn.last_ping_at) : 'Not tested yet'}</div></div>
                <div><span className="muted">Last Sync</span><div className="font-medium">{conn?.last_full_sync_at ? relative(conn.last_full_sync_at) : '—'}</div></div>
                <div><span className="muted">Live API Credentials</span><div className="font-medium">{conn?.live_env_configured ? 'Configured on server' : 'Not set (Sandbox active)'}</div></div>
                <div><span className="muted">Inbound Webhook HMAC</span><div className="font-medium">{conn?.webhook_secret_configured ? 'Secret active' : 'Secret not set'}</div></div>
              </div>
              <div className="text-[11.5px] muted pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
                For security, D365 Business Central OAuth2 keys and webhook signing secrets are managed strictly via server environment variables (<span className="font-mono">D365_BC_*</span>) and never entered in or exposed to the browser.
              </div>
            </div>

            <div className="card p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[14px] font-semibold">Active Collection Alerts (BC → CRM)</h3>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTab('milestones')}>View all</button>
              </div>
              {alerts.length === 0 ? (
                <div className="text-[13px] muted py-6 text-center">No active overdue collection alerts.</div>
              ) : (
                <div className="space-y-2.5">
                  {alerts.map((a) => (
                    <div key={a.id} className="rounded-lg border p-3 flex items-center justify-between gap-3" style={{ borderColor: 'var(--line)' }}>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold truncate">{a.customer_name} · {a.so_number}</div>
                        <div className="text-[12px] muted">{a.milestone_label} · Due {a.due_date || '—'} · Balance {inr(Math.max(0, Number(a.amount_due) - Number(a.amount_received)))}</div>
                      </div>
                      <button type="button" className="btn btn-sm shrink-0" onClick={() => ackAlertMut.mutate(a.id)}>
                        Acknowledge
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MASTER DATA SYNC (Section 3) */}
      {tab === 'masters' && (
        <div className="space-y-4">
          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
              <div>
                <h2 className="text-[14.5px] font-semibold">Master Data Synchronization Matrix</h2>
                <p className="text-[12px] muted">System of record and direction per entity as defined in the D365 Business Central integration scope.</p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Master</th>
                    <th>System of Record</th>
                    <th>Sync Direction</th>
                    <th>D365 BC API Endpoint</th>
                    <th>Records</th>
                    <th>Last Sync</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {mappings.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <button type="button" className="font-medium hover:underline text-left" onClick={() => setMasterFilter(m.entity_type)}>
                          {m.display_name}
                        </button>
                      </td>
                      <td>{m.system_of_record}</td>
                      <td><span className="badge badge-neutral">{DIRECTION_LABEL[m.sync_direction] || m.sync_direction}</span></td>
                      <td className="font-mono text-[11.5px] muted">{m.bc_endpoint}</td>
                      <td className="font-medium">{m.record_count}</td>
                      <td className="text-[12px] muted">{m.last_synced_at ? relative(m.last_synced_at) : '—'}</td>
                      <td><StatusBadge status={m.last_sync_status} /></td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={syncMasterMut.isPending}
                          onClick={() => syncMasterMut.mutate(m.entity_type)}
                        >
                          <RefreshCw size={12} /> Sync
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Drill-down synced records */}
          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b flex items-center justify-between flex-wrap gap-2" style={{ borderColor: 'var(--line)' }}>
              <h3 className="text-[14px] font-semibold capitalize">Synced {masterFilter.replace(/_/g, ' ')} Records</h3>
              <div className="flex items-center gap-1.5 flex-wrap">
                {['customer', 'vendor', 'item', 'inventory', 'payment_term', 'location'].map((et) => (
                  <button
                    key={et}
                    type="button"
                    className={`btn btn-sm ${masterFilter === et ? 'btn-primary' : ''}`}
                    onClick={() => setMasterFilter(et)}
                  >
                    {et.replace(/_/g, ' ')}
                  </button>
                ))}
              </div>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>BC No.</th>
                    <th>Display Name</th>
                    <th>Category</th>
                    <th>Details</th>
                    <th>Last Synced</th>
                  </tr>
                </thead>
                <tbody>
                  {masterRecords.length === 0 ? (
                    <tr><td colSpan={5} className="text-center py-6 muted">No records cached for this entity yet. Click Sync above to pull from D365 BC.</td></tr>
                  ) : masterRecords.map((r) => (
                    <tr key={r.id}>
                      <td className="font-mono text-[12px] font-semibold">{r.bc_no}</td>
                      <td className="font-medium">{r.display_name}</td>
                      <td>{r.category || '—'}</td>
                      <td className="text-[12px] muted">
                        {Object.entries(r.metadata || {}).slice(0, 4).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ')}
                      </td>
                      <td className="text-[12px] muted">{relative(r.last_synced_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: INTEGRATION LAYER QUEUE */}
      {tab === 'queue' && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center justify-between flex-wrap gap-2" style={{ borderColor: 'var(--line)' }}>
            <div>
              <h2 className="text-[14.5px] font-semibold">Validation → Approval → API Sync → Transaction ID</h2>
              <p className="text-[12px] muted">Every CRM ↔ D365 Business Central transaction is validated, approved when deviations exist, and logged with a traceable Transaction ID.</p>
            </div>
            <div className="flex items-center gap-2">
              <select className="input input-sm" value={queueFilter} onChange={(e) => setQueueFilter(e.target.value)}>
                <option value="">All statuses</option>
                <option value="awaiting_approval">Awaiting Approval</option>
                <option value="synced">Synced</option>
                <option value="failed">Failed</option>
                <option value="rejected">Rejected</option>
              </select>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setPushPoOpen(true)}>
                <Send size={13} /> Push PO
              </button>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Transaction ID</th>
                  <th>Direction</th>
                  <th>Entity / Source Ref</th>
                  <th>BC Document No.</th>
                  <th>Validation</th>
                  <th>Approval</th>
                  <th>Sync Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {queueRows.length === 0 ? (
                  <tr><td colSpan={8} className="text-center py-6 muted">No integration transactions found.</td></tr>
                ) : queueRows.map((q) => (
                  <tr key={q.id}>
                    <td className="font-mono text-[12px] font-semibold">{q.txn_id}</td>
                    <td><span className="badge badge-neutral">{DIRECTION_LABEL[q.direction] || q.direction}</span></td>
                    <td>
                      <div className="font-medium text-[13px]">{q.source_ref}</div>
                      <div className="text-[11px] muted">{q.entity_type.replace(/_/g, ' ')}</div>
                    </td>
                    <td className="font-mono text-[12px]">{q.bc_document_no || '—'}</td>
                    <td>
                      <StatusBadge status={q.validation_status} />
                      {Array.isArray(q.validation_errors) && q.validation_errors.length > 0 ? (
                        <div className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>
                          {q.validation_errors[0]}
                        </div>
                      ) : null}
                    </td>
                    <td><StatusBadge status={q.approval_status} /></td>
                    <td>
                      <StatusBadge status={q.sync_status} />
                      {q.error_message ? <div className="text-[11px] mt-1 max-w-[220px]" style={{ color: 'var(--danger)' }}>{q.error_message}</div> : null}
                    </td>
                    <td className="text-right space-x-1.5 whitespace-nowrap">
                      {q.validation_status === 'failed' && q.sync_status !== 'synced' ? (
                        <button type="button" className="btn btn-sm" onClick={() => validateMut.mutate(q.id)}>Re-validate</button>
                      ) : null}
                      {q.approval_status === 'pending' ? (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setSelectedTxn(q)}>Review</button>
                      ) : null}
                      {q.sync_status === 'failed' ? (
                        <button type="button" className="btn btn-sm" onClick={() => retryMut.mutate(q.id)}>Retry ({q.retry_count})</button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PAYMENT MILESTONES & COLLECTION ALERTS */}
      {tab === 'milestones' && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center justify-between flex-wrap gap-2" style={{ borderColor: 'var(--line)' }}>
            <div>
              <h2 className="text-[14.5px] font-semibold">Live Order Payment Milestones &amp; Collection Alerts</h2>
              <p className="text-[12px] muted">Synchronized from D365 Business Central sales invoices and payment receipts.</p>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => pullUpdatesMut.mutate()} disabled={pullUpdatesMut.isPending}>
              <RefreshCw size={13} /> Refresh from D365 BC
            </button>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>SO Number</th>
                  <th>BC Invoice No.</th>
                  <th>Customer</th>
                  <th>Milestone</th>
                  <th className="text-right">Due</th>
                  <th className="text-right">Received</th>
                  <th>Due Date</th>
                  <th>Status</th>
                  <th className="text-right">Alert</th>
                </tr>
              </thead>
              <tbody>
                {milestones.map((m) => (
                  <tr key={m.id}>
                    <td className="font-mono text-[12px] font-semibold">{m.so_number}</td>
                    <td className="font-mono text-[12px]">{m.bc_invoice_no || 'Pending'}</td>
                    <td className="font-medium">{m.customer_name}</td>
                    <td>{m.milestone_label}</td>
                    <td className="text-right">{inr(m.amount_due)}</td>
                    <td className="text-right">{inr(m.amount_received)}</td>
                    <td className="text-[12px] muted">{m.due_date || '—'}</td>
                    <td><StatusBadge status={m.status} /></td>
                    <td className="text-right">
                      {m.alert_level !== 'none' && !m.alert_acknowledged ? (
                        <button type="button" className="btn btn-sm" onClick={() => ackAlertMut.mutate(m.id)}>Acknowledge</button>
                      ) : m.alert_acknowledged ? (
                        <span className="text-[12px] muted">Acknowledged</span>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Push Customer PO Modal */}
      <Modal open={pushPoOpen} onClose={() => setPushPoOpen(false)} title="Push Customer PO to D365 Business Central">
        <div className="space-y-3">
          <p className="text-[13px] muted">Select a Customer PO to validate against quotation terms and queue for D365 BC Sales Order creation.</p>
          {pos.length === 0 ? (
            <div className="text-[13px] muted py-4 text-center">No Customer POs found yet.</div>
          ) : (
            <div className="space-y-2 max-h-[320px] overflow-y-auto">
              {pos.map((po) => (
                <div key={po.id} className="rounded-lg border p-3 flex items-center justify-between gap-3" style={{ borderColor: 'var(--line)' }}>
                  <div className="min-w-0">
                    <div className="font-semibold text-[13px]">{po.po_number} · {po.customer_name}</div>
                    <div className="text-[12px] muted">
                      Value: {inr(po.po_value)} · Status: {po.status}
                      {po.has_deviation ? ' · Commercial deviation flagged' : ''}
                    </div>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm shrink-0" disabled={pushPoMut.isPending} onClick={() => pushPoMut.mutate(po.id)}>
                    Queue Sync
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      {/* Approve / Reject Sync Transaction Modal */}
      <Modal open={Boolean(selectedTxn)} onClose={() => setSelectedTxn(null)} title={`Review ${selectedTxn?.txn_id ?? ''}`}>
        {selectedTxn ? (
          <div className="space-y-3">
            <div className="text-[13px]">
              <strong>Source Ref:</strong> {selectedTxn.source_ref} · <strong>Direction:</strong> {DIRECTION_LABEL[selectedTxn.direction] || selectedTxn.direction}
            </div>
            {Array.isArray(selectedTxn.validation_errors) && selectedTxn.validation_errors.length > 0 ? (
              <div className="rounded-lg p-3 border text-[12.5px] space-y-1" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
                <div className="font-semibold">Validation Findings:</div>
                {selectedTxn.validation_errors.map((err: string, idx: number) => (
                  <div key={idx}>• {err}</div>
                ))}
              </div>
            ) : (
              <div className="text-[12.5px] flex items-center gap-1.5" style={{ color: 'var(--success)' }}>
                <CheckCircle2 size={14} /> All pre-sync validation checks passed.
              </div>
            )}
            <div>
              <label className="text-[12px] font-medium block mb-1">Approval / Override Remarks</label>
              <textarea
                className="input w-full"
                rows={3}
                placeholder="Document commercial deviation approval or sync instruction…"
                value={decisionRemarks}
                onChange={(e) => setDecisionRemarks(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="btn btn-sm"
                disabled={approveMut.isPending}
                onClick={() => approveMut.mutate({ id: selectedTxn.id, decision: 'reject', remarks: decisionRemarks })}
              >
                <XCircle size={14} /> Reject
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={approveMut.isPending}
                onClick={() => approveMut.mutate({ id: selectedTxn.id, decision: 'approve', remarks: decisionRemarks })}
              >
                <CheckCircle2 size={14} /> Approve &amp; Sync to D365 BC
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
