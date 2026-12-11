import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, ArrowRightLeft, Ban, FileSpreadsheet, History, Sparkles, UserCheck, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { LeadBulkUploadModal } from '@/components/crm/LeadBulkUploadModal';
import { RecordTimeline } from '@/components/productivity/RecordTimeline';
import { EntityIntelligencePanel } from '@/components/ai/EntityIntelligencePanel';
import { Badge, useToast } from '@/components/ui/Primitives';
import { fmtDateTime, titleCase } from '@/lib/format';

function LeadActions({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [drawerTab, setDrawerTab] = useState<'actions' | 'intelligence' | 'timeline' | 'history'>('actions');
  const [reason, setReason] = useState('');
  const [owner, setOwner] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [reassignOpenTasks, setReassignOpenTasks] = useState(true);

  const { data: team } = useQuery({
    queryKey: ['ref', 'team'],
    queryFn: () => api<{ data: any[] }>('/team'),
  });

  const { data: historyRes } = useQuery({
    queryKey: ['lead-history', record.id],
    enabled: drawerTab === 'history',
    queryFn: () => api<{ data: { history: any[]; assignments: any[]; transfers: any[] } }>(`/leads/${record.id}/assignment-history`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['leads'] });
    qc.invalidateQueries({ queryKey: ['lead-history', record.id] });
    qc.invalidateQueries({ queryKey: ['record-timeline', 'leads', record.id] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const convert = useMutation({
    mutationFn: () => api(`/leads/${record.id}/convert`, { method: 'POST', body: {} }),
    onSuccess: () => { refresh(); push('Lead converted — account, contact and opportunity created'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const disqualify = useMutation({
    mutationFn: () => api(`/leads/${record.id}/disqualify`, { method: 'POST', body: { reason } }),
    onSuccess: () => { refresh(); push('Lead disqualified'); setReason(''); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const assign = useMutation({
    mutationFn: () => api(`/leads/${record.id}/assign`, { method: 'POST', body: { ownerId: owner } }),
    onSuccess: () => { refresh(); push('Lead assigned & ownership history recorded'); setOwner(''); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const transfer = useMutation({
    mutationFn: () =>
      api(`/leads/${record.id}/transfer`, {
        method: 'POST',
        body: {
          toOwnerId: transferTo,
          reason: transferReason,
          reassignOpenTasks,
        },
      }),
    onSuccess: (res: any) => {
      refresh();
      const status = res?.data?.status;
      if (status === 'pending_approval') {
        push('Transfer request submitted for manager approval', 'info');
      } else {
        const moved = res?.data?.tasksReassigned ?? 0;
        push(`Lead transferred (${moved} open follow-up task(s) reassigned; historical activities preserved)`);
      }
      setTransferTo('');
      setTransferReason('');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const closed = ['converted', 'disqualified'].includes(record.status);
  const ownershipHistory = historyRes?.data?.history ?? [];

  return (
    <div className="space-y-3">
      <div className="tabs">
        <button type="button" className={`tab ${drawerTab === 'actions' ? 'active' : ''}`} onClick={() => setDrawerTab('actions')}>
          Actions & Transfer
        </button>
        {can('ai:read') ? (
          <button type="button" className={`tab ${drawerTab === 'intelligence' ? 'active' : ''}`} onClick={() => setDrawerTab('intelligence')}>
            <Sparkles size={12} className="inline mr-1" /> AI Intelligence
          </button>
        ) : null}
        <button type="button" className={`tab ${drawerTab === 'timeline' ? 'active' : ''}`} onClick={() => setDrawerTab('timeline')}>
          Timeline
        </button>
        <button type="button" className={`tab ${drawerTab === 'history' ? 'active' : ''}`} onClick={() => setDrawerTab('history')}>
          <History size={12} className="inline mr-1" /> Ownership History
        </button>
      </div>

      {drawerTab === 'actions' ? (
        <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
          <div className="text-[12px] uppercase tracking-wider muted mb-3">Lead actions</div>

          {closed ? (
            <div className="text-[13px] muted">
              {record.status === 'converted'
                ? 'This lead is converted. Ownership transfers are locked; the account, contact and opportunity are linked on the record.'
                : `Disqualified: ${record.disqualify_reason ?? 'no reason recorded'}`}
            </div>
          ) : (
            <div className="space-y-4">
              {can('leads:write') ? (
                <div>
                  <button className="btn btn-primary btn-sm w-full" onClick={() => convert.mutate()} disabled={convert.isPending}>
                    <ArrowRightLeft size={14} /> {convert.isPending ? 'Converting…' : 'Convert to opportunity'}
                  </button>
                  <div className="hint">
                    Product interest: {(record.product_interest ?? []).length
                      ? record.product_interest.join(', ')
                      : 'none captured — add at least one product before converting.'}
                  </div>
                </div>
              ) : null}

              {can('leads:assign') ? (
                <div>
                  <label className="label">Assign owner</label>
                  <div className="flex gap-2">
                    <select className="select" value={owner} onChange={(e) => setOwner(e.target.value)}>
                      <option value="">Select a teammate…</option>
                      {(team?.data ?? []).map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} · {t.role_name}</option>
                      ))}
                    </select>
                    <button className="btn btn-sm" disabled={!owner || assign.isPending} onClick={() => assign.mutate()}>
                      <UserCheck size={14} /> Assign
                    </button>
                  </div>
                </div>
              ) : null}

              {can('leads:transfer') ? (
                <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
                  <div className="flex items-center justify-between">
                    <label className="label mb-0">Transfer lead ownership</label>
                    <Link to="/leads/transfer" className="text-[11px] font-medium" style={{ color: 'var(--brand)' }}>
                      Bulk transfer →
                    </Link>
                  </div>
                  <select className="select" value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
                    <option value="">Transfer to employee…</option>
                    {(team?.data ?? [])
                      .filter((t) => t.id !== record.owner_id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} · {t.role_name}</option>
                      ))}
                  </select>
                  <input
                    className="input"
                    placeholder="Transfer reason (mandatory, e.g. Territory change or leave coverage)"
                    value={transferReason}
                    onChange={(e) => setTransferReason(e.target.value)}
                  />
                  <label className="flex items-center gap-2 text-[12px] muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reassignOpenTasks}
                      onChange={(e) => setReassignOpenTasks(e.target.checked)}
                    />
                    Reassign open follow-up tasks (historical activities stay with original owner)
                  </label>
                  <button
                    className="btn btn-sm w-full"
                    disabled={!transferTo || transferReason.trim().length < 3 || transfer.isPending}
                    onClick={() => transfer.mutate()}
                  >
                    <ArrowLeftRight size={14} /> {transfer.isPending ? 'Transferring…' : 'Transfer lead'}
                  </button>
                </div>
              ) : null}

              {can('leads:write') ? (
                <div className="pt-3" style={{ borderTop: '1px solid var(--line)' }}>
                  <label className="label">Disqualify (reason is mandatory)</label>
                  <div className="flex gap-2">
                    <input
                      className="input"
                      placeholder="e.g. No budget this fiscal"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <button
                      className="btn btn-sm"
                      style={{ color: 'var(--danger)' }}
                      disabled={reason.trim().length < 3 || disqualify.isPending}
                      onClick={() => disqualify.mutate()}
                    >
                      <Ban size={14} /> Disqualify
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {drawerTab === 'intelligence' ? (
        <EntityIntelligencePanel entityType="lead" entityId={record.id} />
      ) : null}

      {drawerTab === 'timeline' ? (
        <RecordTimeline entity="leads" recordId={record.id} compact />
      ) : null}

      {drawerTab === 'history' ? (
        <div className="card card-pad space-y-2.5" style={{ background: 'var(--surface-2)' }}>
          <div className="text-[12px] uppercase tracking-wider muted">Append-only ownership audit</div>
          {ownershipHistory.length === 0 ? (
            <div className="text-[12.5px] muted py-4 text-center">No ownership transitions recorded yet.</div>
          ) : (
            ownershipHistory.map((h: any) => (
              <div key={h.id} className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                <div className="flex items-center justify-between gap-2">
                  <Badge value={h.action} label={titleCase(h.action)} />
                  <span className="text-[11px] muted">{fmtDateTime(h.created_at)}</span>
                </div>
                <div className="text-[12.5px] font-medium mt-1">
                  {h.from_owner_name ?? 'Unassigned'} → {h.to_owner_name ?? 'Unassigned'}
                </div>
                {h.reason ? <div className="text-[11.5px] muted mt-0.5">{h.reason}</div> : null}
                <div className="text-[11px] muted mt-0.5">
                  By {h.actor_name ?? 'System'}{h.tasks_reassigned ? ` · ${h.tasks_reassigned} open task(s) moved` : ''}
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export default function Leads() {
  const { can } = useAuth();
  const [bulkOpen, setBulkOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const isMine = searchParams.get('mine') === '1';

  return (
    <>
      <ResourcePage
        config={RESOURCES.leads}
        title={isMine ? 'My Leads' : undefined}
        subtitle={isMine ? 'Leads assigned to you, prioritised for qualification and follow-up.' : undefined}
        extraQuery={isMine ? { mine: '1' } : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isMine ? (
              <Link to="/leads" className="btn btn-sm">All Leads</Link>
            ) : (
              <Link to="/leads?mine=1" className="btn btn-sm">My Leads</Link>
            )}
            {can('leads:bulk_assign') || can('leads:assign') ? (
              <Link to="/leads/allocation" className="btn btn-sm">
                <Users size={14} /> Bulk Allocate
              </Link>
            ) : null}
            {can('leads:transfer') || can('leads:bulk_transfer') ? (
              <Link to="/leads/transfer" className="btn btn-sm">
                <ArrowLeftRight size={14} /> Lead Transfer
              </Link>
            ) : null}
            {can('leads:write') ? (
              <button className="btn btn-sm" onClick={() => setBulkOpen(true)}>
                <FileSpreadsheet size={14} /> Import Excel
              </button>
            ) : null}
          </div>
        }
        renderDrawerExtra={(record) => (record?.id ? <LeadActions record={record} /> : null)}
      />
      <LeadBulkUploadModal open={bulkOpen} onClose={() => setBulkOpen(false)} />
    </>
  );
}
