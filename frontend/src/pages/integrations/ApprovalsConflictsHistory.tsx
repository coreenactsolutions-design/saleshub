import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2, Eye, Mail, RefreshCw, RotateCcw, Save, ShieldAlert, XCircle,
} from 'lucide-react';
import { googleSheetsApi } from '@/lib/googleSheetsApi';
import { fmtDateTime, relative } from '@/lib/format';
import { Badge, EmptyState, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { ConfirmMutationModal } from './GoogleSignInButton';

/* =====================================================================
   APPROVAL QUEUE
   ===================================================================== */
export function GoogleApprovalsSection() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [statusFilter, setStatusFilter] = useState<'pending' | 'all' | 'executed' | 'rejected'>('pending');
  const [inspectItem, setInspectItem] = useState<any | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{ item: any; action: 'approve' | 'reject' } | null>(null);
  const [notes, setNotes] = useState('');

  const { data: res, isLoading } = useQuery({
    queryKey: ['google-sheets', 'approvals', statusFilter],
    queryFn: () => googleSheetsApi.approvals({ status: statusFilter }),
  });
  const rows = res?.data ?? [];

  const decide = useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: 'approve' | 'reject'; note?: string }) =>
      action === 'approve'
        ? googleSheetsApi.approveRequest(id, note)
        : googleSheetsApi.rejectRequest(id, note),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push(vars.action === 'approve' ? 'Batch approved and executed' : 'Batch rejected');
      setDecisionTarget(null);
      setInspectItem(null);
      setNotes('');
    },
    onError: (e: any) => push(e.message ?? 'Could not process approval decision', 'error'),
  });

  return (
    <div className="space-y-5">
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold">Approval Queue</h2>
          <p className="text-[12.5px] muted mt-0.5">
            Staged imports, existing-record updates, and sensitive field changes require authorized review before applying.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(['pending', 'executed', 'rejected', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`btn btn-sm ${statusFilter === st ? 'btn-primary' : ''}`}
            >
              {st === 'all' ? 'All' : st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="card p-10"><Spinner label="Loading approval queue" /></div>
      ) : rows.length === 0 ? (
        <div className="card p-8">
          <EmptyState
            title={statusFilter === 'pending' ? 'No pending sync approvals' : 'No approval records found'}
            body="Batches staged under your approval policy will appear here for review before any database or spreadsheet writes occur."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((item) => {
            const counts = item.counts ?? {};
            const previewRows: any[] = Array.isArray(item.changes_preview) ? item.changes_preview : [];
            return (
              <div key={item.id} className="card p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[12px] font-semibold">{item.job_code ?? item.job_id?.slice(0, 8)}</span>
                      <Badge value={item.risk_level === 'high' || item.risk_level === 'sensitive' ? 'urgent' : item.risk_level} label={`${item.risk_level} risk`} />
                      <Badge value={item.status} />
                      <Badge value={item.direction} />
                      <Badge value={item.entity_type} />
                    </div>
                    <div className="text-[14.5px] font-semibold">{item.summary}</div>
                    <div className="text-[12.5px] muted">
                      {item.reason} · Sheet: <span className="font-medium" style={{ color: 'var(--ink)' }}>{item.spreadsheet_title ?? 'Spreadsheet'} / {item.worksheet_title ?? 'Tab'}</span>
                    </div>
                    <div className="text-[11.5px] muted">
                      Requested by {item.requested_by_name ?? 'User'} · {relative(item.created_at)}
                      {item.reviewed_by_name ? ` · Reviewed by ${item.reviewed_by_name} (${fmtDateTime(item.reviewed_at)})` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setInspectItem(item)}
                    >
                      <Eye size={14} /> Preview ({previewRows.length})
                    </button>
                    {item.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => { setNotes(''); setDecisionTarget({ item, action: 'reject' }); }}
                        >
                          <XCircle size={14} /> Reject
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => { setNotes(''); setDecisionTarget({ item, action: 'approve' }); }}
                        >
                          <CheckCircle2 size={14} /> Approve &amp; Execute
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
                  {[
                    { label: 'Creates', val: counts.create ?? counts.created ?? 0 },
                    { label: 'Updates', val: counts.update ?? counts.updated ?? 0 },
                    { label: 'Skipped', val: counts.skip ?? counts.skipped ?? 0 },
                    { label: 'Rejected', val: counts.reject ?? counts.rejected ?? 0 },
                    { label: 'Pending Rows', val: counts.pending_approval ?? previewRows.length },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-lg px-3 py-2" style={{ background: 'var(--surface-3)' }}>
                      <div className="text-[11px] muted">{stat.label}</div>
                      <div className="text-[15px] font-semibold">{stat.val}</div>
                    </div>
                  ))}
                </div>

                {item.decision_notes ? (
                  <div className="text-[12px] px-3 py-2 rounded-lg" style={{ background: 'var(--surface-3)' }}>
                    <span className="muted">Decision notes: </span>
                    {item.decision_notes}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Preview Diff Modal */}
      <Modal
        open={Boolean(inspectItem)}
        title={`Staged Changes · ${inspectItem?.job_code ?? ''}`}
        onClose={() => setInspectItem(null)}
        width={760}
        footer={
          inspectItem?.status === 'pending' ? (
            <>
              <button type="button" className="btn btn-sm" onClick={() => setInspectItem(null)}>Close</button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => { setNotes(''); setDecisionTarget({ item: inspectItem, action: 'reject' }); }}
              >
                Reject Batch
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => { setNotes(''); setDecisionTarget({ item: inspectItem, action: 'approve' }); }}
              >
                Approve &amp; Execute
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-sm" onClick={() => setInspectItem(null)}>Close</button>
          )
        }
      >
        {inspectItem ? (
          <div className="space-y-4">
            <div className="text-[13px]">{inspectItem.summary}</div>
            <div className="text-[12px] muted">{inspectItem.reason}</div>
            <div className="overflow-x-auto rounded-xl" style={{ border: '1px solid var(--line)' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Action</th>
                    <th>Record</th>
                    <th>Proposed Values</th>
                  </tr>
                </thead>
                <tbody>
                  {(inspectItem.changes_preview ?? []).slice(0, 50).map((row: any, idx: number) => (
                    <tr key={idx}>
                      <td className="font-mono text-[12px]">{row.row_number ?? idx + 2}</td>
                      <td>
                        <Badge value={row.action} />
                      </td>
                      <td className="text-[12px] font-mono">{row.flo360_record_code ?? row.external_row_key ?? 'New'}</td>
                      <td className="text-[11.5px] font-mono break-all">
                        {JSON.stringify(row.values ?? row.after_snapshot ?? row.sheet_row_data ?? {}).slice(0, 220)}
                      </td>
                    </tr>
                  ))}
                  {!(inspectItem.changes_preview ?? []).length ? (
                    <tr><td colSpan={4} className="text-center muted py-4">No row-level preview data attached.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Explicit Confirmation Modal for Approve / Reject */}
      <ConfirmMutationModal
        open={Boolean(decisionTarget)}
        title={decisionTarget?.action === 'approve' ? 'Approve & Execute Sync Batch' : 'Reject Staged Sync Batch'}
        description={
          decisionTarget?.action === 'approve'
            ? 'Approving will immediately apply all staged record creations and updates to FLO360 and record full audit snapshots for rollback.'
            : 'Rejecting will cancel all staged changes in this batch without modifying any FLO360 or Google Sheets records.'
        }
        tone={decisionTarget?.action === 'reject' ? 'danger' : 'primary'}
        confirmLabel={decisionTarget?.action === 'approve' ? 'Approve & Apply Changes' : 'Confirm Rejection'}
        pending={decide.isPending}
        details={
          decisionTarget
            ? [
                { label: 'Job Code', value: decisionTarget.item.job_code ?? decisionTarget.item.job_id?.slice(0, 8) },
                { label: 'Entity', value: decisionTarget.item.entity_type },
                { label: 'Risk Level', value: decisionTarget.item.risk_level },
                {
                  label: 'Decision Notes (optional)',
                  value: (
                    <input
                      className="input text-[12px]"
                      style={{ width: 220 }}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Add audit note…"
                    />
                  ),
                },
              ]
            : undefined
        }
        onCancel={() => setDecisionTarget(null)}
        onConfirm={() => {
          if (!decisionTarget) return;
          decide.mutate({
            id: decisionTarget.item.id,
            action: decisionTarget.action,
            note: notes.trim() || undefined,
          });
        }}
      />
    </div>
  );
}

/* =====================================================================
   CONFLICT RESOLUTION CENTER
   ===================================================================== */
export function GoogleConflictsSection() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [statusFilter, setStatusFilter] = useState<'open' | 'resolved' | 'ignored' | 'all'>('open');
  const [activeConflict, setActiveConflict] = useState<any | null>(null);
  const [resolution, setResolution] = useState<'keep_flo360' | 'use_sheets' | 'custom' | 'ignore'>('keep_flo360');
  const [customValue, setCustomValue] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const { data: res, isLoading } = useQuery({
    queryKey: ['google-sheets', 'conflicts', statusFilter],
    queryFn: () => googleSheetsApi.conflicts({ status: statusFilter }),
  });
  const conflicts = res?.data ?? [];

  const resolveMut = useMutation({
    mutationFn: () =>
      googleSheetsApi.resolveConflict(activeConflict.id, {
        resolution,
        custom_value: resolution === 'custom' ? customValue : undefined,
        notes: notes.trim() || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Conflict resolved and synced according to chosen authority');
      setConfirmOpen(false);
      setActiveConflict(null);
      setCustomValue('');
      setNotes('');
    },
    onError: (e: any) => push(e.message ?? 'Could not resolve conflict', 'error'),
  });

  const openResolveModal = (c: any) => {
    setActiveConflict(c);
    setResolution(c.recommended_resolution === 'use_sheets' ? 'use_sheets' : 'keep_flo360');
    setCustomValue(c.flo360_value ?? c.sheet_value ?? '');
    setNotes('');
  };

  return (
    <div className="space-y-5">
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold">Conflict Resolution</h2>
          <p className="text-[12.5px] muted mt-0.5">
            Conflicting modifications between FLO360 and Google Sheets are never silently overwritten. Inspect values, timestamps, and recommended authority.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(['open', 'resolved', 'ignored', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`btn btn-sm ${statusFilter === st ? 'btn-primary' : ''}`}
            >
              {st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="card p-10"><Spinner label="Loading conflicts" /></div>
      ) : conflicts.length === 0 ? (
        <div className="card p-8">
          <EmptyState
            title={statusFilter === 'open' ? 'No open synchronization conflicts' : 'No conflicts match this filter'}
            body="When both FLO360 and Google Sheets modify the same mapped field since the last checkpoint, conflicts are queued here for explicit resolution."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {conflicts.map((c) => (
            <div key={c.id} className="card p-5 space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge value={c.status === 'open' ? 'overdue' : c.status} label={c.status} />
                    <Badge value={c.entity_type} />
                    <span className="font-mono text-[12px] font-semibold">
                      {c.flo360_record_code ?? c.flo360_record_id?.slice(0, 8)} · Row {c.sheet_row_number ?? '—'}
                    </span>
                    <span className="text-[12px] muted">Field: <strong style={{ color: 'var(--ink)' }}>{c.field_label ?? c.field_name}</strong></span>
                  </div>
                  <div className="text-[12px] muted">
                    Source of modification: <strong>{c.modification_source}</strong> · Recommended:{' '}
                    <strong style={{ color: 'var(--accent)' }}>{c.recommended_resolution.replace('_', ' ')}</strong>
                    {c.policy_hint ? ` · ${c.policy_hint}` : ''}
                  </div>
                </div>
                {c.status === 'open' ? (
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => openResolveModal(c)}>
                    Resolve Conflict
                  </button>
                ) : (
                  <div className="text-right text-[12px] muted">
                    <div>Action: <strong>{c.resolved_action}</strong></div>
                    <div>By {c.resolved_by_name ?? 'Admin'} · {fmtDateTime(c.resolved_at)}</div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-xl p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                  <div className="text-[11px] uppercase tracking-wider muted">Previous Synced Value</div>
                  <div className="text-[13px] font-mono mt-1 break-all">{c.previous_synced_value ?? '—'}</div>
                </div>
                <div className="rounded-xl p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-wider muted">Current FLO360 Value</span>
                    <span className="text-[10.5px] muted">{c.flo360_modified_at ? fmtDateTime(c.flo360_modified_at) : ''}</span>
                  </div>
                  <div className="text-[13px] font-semibold font-mono mt-1 break-all">{c.flo360_value ?? '—'}</div>
                </div>
                <div className="rounded-xl p-3" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-wider muted">Current Google Sheets Value</span>
                    <span className="text-[10.5px] muted">{c.sheet_modified_at ? fmtDateTime(c.sheet_modified_at) : ''}</span>
                  </div>
                  <div className="text-[13px] font-semibold font-mono mt-1 break-all">{c.sheet_value ?? '—'}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Conflict Resolution Choice Modal */}
      <Modal
        open={Boolean(activeConflict) && !confirmOpen}
        title={`Resolve Field Conflict · ${activeConflict?.field_label ?? activeConflict?.field_name ?? ''}`}
        onClose={() => setActiveConflict(null)}
        width={560}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setActiveConflict(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={resolution === 'custom' && !customValue.trim()}
              onClick={() => setConfirmOpen(true)}
            >
              Review &amp; Apply Resolution
            </button>
          </>
        }
      >
        {activeConflict ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-[12.5px]">
              <div className="rounded-xl p-3" style={{ background: 'var(--surface-3)' }}>
                <div className="text-[11px] muted">FLO360 Value</div>
                <div className="font-mono font-semibold mt-1 break-all">{activeConflict.flo360_value ?? '—'}</div>
              </div>
              <div className="rounded-xl p-3" style={{ background: 'var(--surface-3)' }}>
                <div className="text-[11px] muted">Google Sheets Value</div>
                <div className="font-mono font-semibold mt-1 break-all">{activeConflict.sheet_value ?? '—'}</div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="label">Resolution Strategy</label>
              {[
                { key: 'keep_flo360', label: 'Keep FLO360 value (authoritative) & write back to Sheet' },
                { key: 'use_sheets', label: 'Accept Google Sheets value & update FLO360 record' },
                { key: 'custom', label: 'Provide a custom merged value' },
                { key: 'ignore', label: 'Ignore conflict (leave both systems unchanged)' },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl cursor-pointer text-[13px]"
                  style={{
                    border: `1px solid ${resolution === opt.key ? 'var(--accent)' : 'var(--line)'}`,
                    background: resolution === opt.key ? 'var(--surface-3)' : 'transparent',
                  }}
                >
                  <input
                    type="radio"
                    name="conflict-resolution"
                    checked={resolution === opt.key}
                    onChange={() => setResolution(opt.key as any)}
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            {resolution === 'custom' ? (
              <div>
                <label className="label">Custom Resolved Value</label>
                <input
                  className="input"
                  value={customValue}
                  onChange={(e) => setCustomValue(e.target.value)}
                  placeholder="Enter final value…"
                />
              </div>
            ) : null}

            <div>
              <label className="label">Audit Notes (optional)</label>
              <input
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason for choosing this value…"
              />
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmMutationModal
        open={confirmOpen && Boolean(activeConflict)}
        title="Confirm Conflict Resolution"
        description="This action will apply the chosen value, update the synchronization checkpoint hash, and record an immutable audit trail."
        confirmLabel="Apply Resolution"
        pending={resolveMut.isPending}
        details={
          activeConflict
            ? [
                { label: 'Record', value: `${activeConflict.entity_type} · ${activeConflict.flo360_record_code ?? activeConflict.flo360_record_id?.slice(0, 8)}` },
                { label: 'Field', value: activeConflict.field_label ?? activeConflict.field_name },
                { label: 'Action', value: resolution.replace('_', ' ') },
                {
                  label: 'Final Value',
                  value:
                    resolution === 'keep_flo360'
                      ? (activeConflict.flo360_value ?? '—')
                      : resolution === 'use_sheets'
                        ? (activeConflict.sheet_value ?? '—')
                        : resolution === 'custom'
                          ? customValue
                          : 'Unchanged (Ignored)',
                },
              ]
            : undefined
        }
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => resolveMut.mutate()}
      />
    </div>
  );
}

/* =====================================================================
   SYNC HISTORY & JOB DETAIL / RETRY / ROLLBACK
   ===================================================================== */
export function GoogleHistorySection() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [direction, setDirection] = useState('all');
  const [status, setStatus] = useState('all');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ job: any; type: 'retry' | 'rollback' } | null>(null);

  const { data: histRes, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['google-sheets', 'history', direction, status],
    queryFn: () => googleSheetsApi.history({ direction, status, pageSize: 50 }),
  });
  const jobs = histRes?.data ?? [];

  const { data: detailRes, isLoading: detailLoading } = useQuery({
    queryKey: ['google-sheets', 'job-detail', selectedJobId],
    enabled: Boolean(selectedJobId),
    queryFn: () => googleSheetsApi.jobDetail(selectedJobId!),
  });
  const detail = detailRes?.data;

  const retryMut = useMutation({
    mutationFn: (id: string) => googleSheetsApi.retryJob(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Retry executed for failed records');
      setConfirmAction(null);
    },
    onError: (e: any) => push(e.message ?? 'Retry failed', 'error'),
  });

  const rollbackMut = useMutation({
    mutationFn: (id: string) => googleSheetsApi.rollbackJob(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Compensating rollback completed for sync batch');
      setConfirmAction(null);
    },
    onError: (e: any) => push(e.message ?? 'Rollback failed', 'error'),
  });

  return (
    <div className="space-y-5">
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold">Synchronization History</h2>
          <p className="text-[12.5px] muted mt-0.5">
            Every import, export, and two-way sync batch with exact row counts, correlation IDs, failed-record retry, and snapshot rollback.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="select text-[12.5px]" style={{ width: 140 }} value={direction} onChange={(e) => setDirection(e.target.value)}>
            <option value="all">All directions</option>
            <option value="import">Import</option>
            <option value="export">Export</option>
            <option value="two_way">Two-Way</option>
          </select>
          <select className="select text-[12.5px]" style={{ width: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="completed">Completed</option>
            <option value="partial">Partial</option>
            <option value="pending_approval">Pending Approval</option>
            <option value="failed">Failed</option>
            <option value="rolled_back">Rolled Back</option>
          </select>
          <button type="button" className="btn btn-sm" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <div className="card overflow-x-auto">
        {isLoading ? (
          <div className="p-10"><Spinner label="Loading sync history" /></div>
        ) : jobs.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title="No synchronization jobs recorded yet"
              body="Run an import, export, or two-way sync to see complete batch telemetry and row-level audit trails here."
            />
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Job</th>
                <th>Direction / Entity</th>
                <th>Spreadsheet / Tab</th>
                <th>Status</th>
                <th>Counts (C / U / E / S / R / Conf / Pend)</th>
                <th>Initiated</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td>
                    <div className="font-mono text-[12px] font-semibold">{j.code}</div>
                    <div className="text-[11px] muted">{j.trigger_source}</div>
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <Badge value={j.direction} />
                      <Badge value={j.entity_type} />
                    </div>
                  </td>
                  <td>
                    <div className="text-[12.5px] font-medium truncate max-w-[200px]">{j.spreadsheet_title ?? j.spreadsheet_id}</div>
                    <div className="text-[11px] muted">{j.worksheet_title}</div>
                  </td>
                  <td>
                    <Badge value={j.status} />
                  </td>
                  <td className="font-mono text-[11.5px]">
                    {j.created_count} / {j.updated_count} / {j.exported_count} / {j.skipped_count} /{' '}
                    <span style={{ color: j.rejected_count > 0 ? 'var(--danger)' : undefined }}>{j.rejected_count}</span> /{' '}
                    <span style={{ color: j.conflict_count > 0 ? 'var(--warning)' : undefined }}>{j.conflict_count}</span> /{' '}
                    {j.pending_approval_count}
                  </td>
                  <td className="text-[12px]">
                    <div>{j.initiated_by_name ?? 'Scheduler'}</div>
                    <div className="text-[11px] muted">{fmtDateTime(j.created_at)}</div>
                  </td>
                  <td className="text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button type="button" className="btn btn-sm" onClick={() => setSelectedJobId(j.id)}>
                        <Eye size={13} /> Details
                      </button>
                      {(j.rejected_count > 0 || j.status === 'partial' || j.status === 'failed') ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          title="Retry failed records only"
                          onClick={() => setConfirmAction({ job: j, type: 'retry' })}
                        >
                          <RefreshCw size={13} />
                        </button>
                      ) : null}
                      {(j.status === 'completed' || j.status === 'partial') && (j.created_count > 0 || j.updated_count > 0) ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          title="Compensating rollback"
                          onClick={() => setConfirmAction({ job: j, type: 'rollback' })}
                        >
                          <RotateCcw size={13} />
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Job Detail Modal */}
      <Modal
        open={Boolean(selectedJobId)}
        title={`Sync Job Details · ${detail?.job?.code ?? ''}`}
        onClose={() => setSelectedJobId(null)}
        width={860}
        footer={<button type="button" className="btn btn-sm" onClick={() => setSelectedJobId(null)}>Close</button>}
      >
        {detailLoading || !detail ? (
          <div className="p-8"><Spinner label="Loading job records and logs" /></div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12px]">
              <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-3)' }}>
                <div className="muted">Correlation ID</div>
                <div className="font-mono text-[11px] truncate">{detail.job.correlation_id}</div>
              </div>
              <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-3)' }}>
                <div className="muted">Status</div>
                <div className="font-semibold">{detail.job.status}</div>
              </div>
              <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-3)' }}>
                <div className="muted">Total Rows</div>
                <div className="font-semibold">{detail.job.total_rows}</div>
              </div>
              <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-3)' }}>
                <div className="muted">Completed</div>
                <div className="font-semibold">{detail.job.completed_at ? fmtDateTime(detail.job.completed_at) : 'In progress'}</div>
              </div>
            </div>

            <div>
              <h4 className="text-[13px] font-semibold mb-2">Row-Level Records ({detail.records.length})</h4>
              <div className="overflow-x-auto rounded-xl max-h-[260px]" style={{ border: '1px solid var(--line)' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Action</th>
                      <th>Status</th>
                      <th>FLO360 Code</th>
                      <th>Error / Validation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.records.map((r: any) => (
                      <tr key={r.id}>
                        <td className="font-mono text-[12px]">{r.row_number ?? '—'}</td>
                        <td><Badge value={r.action} /></td>
                        <td><Badge value={r.status} /></td>
                        <td className="font-mono text-[12px]">{r.flo360_record_code ?? r.external_row_key ?? '—'}</td>
                        <td className="text-[12px]" style={{ color: r.error_message || r.validation_errors?.length ? 'var(--danger)' : 'var(--ink-muted)' }}>
                          {r.error_message ?? (Array.isArray(r.validation_errors) && r.validation_errors.length ? r.validation_errors.join('; ') : 'OK')}
                        </td>
                      </tr>
                    ))}
                    {detail.records.length === 0 ? (
                      <tr><td colSpan={5} className="text-center muted py-4">No row-level records recorded.</td></tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="text-[13px] font-semibold mb-2">Structured Execution Logs ({detail.logs.length})</h4>
              <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
                {detail.logs.map((l: any) => (
                  <div key={l.id} className="flex items-start gap-2.5 text-[12px] px-3 py-2 rounded-lg" style={{ background: 'var(--surface-3)' }}>
                    <Badge value={l.level === 'error' ? 'failed' : l.level === 'warn' ? 'warning' : 'active'} label={l.level} />
                    <span className="font-mono text-[11px] muted shrink-0">{fmtDateTime(l.created_at)}</span>
                    <span className="flex-1">{l.message}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmMutationModal
        open={Boolean(confirmAction)}
        title={confirmAction?.type === 'retry' ? 'Retry Failed Records' : 'Rollback Sync Batch'}
        description={
          confirmAction?.type === 'retry'
            ? 'Retries only records that previously failed or were rejected in this batch without repeating already applied rows.'
            : 'Performs a compensating rollback using saved before-snapshots for updated records in FLO360. This action is audited and requires approval authority.'
        }
        tone={confirmAction?.type === 'rollback' ? 'danger' : 'primary'}
        confirmLabel={confirmAction?.type === 'retry' ? 'Retry Failed Rows' : 'Confirm Rollback'}
        pending={retryMut.isPending || rollbackMut.isPending}
        details={
          confirmAction
            ? [
                { label: 'Job Code', value: confirmAction.job.code },
                { label: 'Entity', value: confirmAction.job.entity_type },
                { label: 'Created / Updated', value: `${confirmAction.job.created_count} / ${confirmAction.job.updated_count}` },
              ]
            : undefined
        }
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return;
          if (confirmAction.type === 'retry') retryMut.mutate(confirmAction.job.id);
          else rollbackMut.mutate(confirmAction.job.id);
        }}
      />
    </div>
  );
}

/* =====================================================================
   ERROR LOGS
   ===================================================================== */
export function GoogleErrorsSection() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [category, setCategory] = useState('all');
  const [onlyOpen, setOnlyOpen] = useState(true);

  const { data: res, isLoading } = useQuery({
    queryKey: ['google-sheets', 'errors', category, onlyOpen],
    queryFn: () => googleSheetsApi.errors({ category, resolved: onlyOpen ? 'false' : undefined }),
  });
  const errors = res?.data ?? [];

  const resolveMut = useMutation({
    mutationFn: (id: string) => googleSheetsApi.resolveError(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Error marked as resolved');
    },
    onError: (e: any) => push(e.message ?? 'Could not resolve error', 'error'),
  });

  return (
    <div className="space-y-5">
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold">Error Logs</h2>
          <p className="text-[12.5px] muted mt-0.5">
            Categorized synchronization failures (auth, quota, validation, conflict, permission, network, schema) with correlation IDs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="select text-[12.5px]" style={{ width: 160 }} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All categories</option>
            <option value="auth">Auth</option>
            <option value="quota">Quota</option>
            <option value="validation">Validation</option>
            <option value="conflict">Conflict</option>
            <option value="permission">Permission</option>
            <option value="network">Network</option>
            <option value="schema">Schema</option>
          </select>
          <label className="flex items-center gap-2 text-[12.5px] px-2.5 py-1.5 rounded-lg" style={{ background: 'var(--surface-3)' }}>
            <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
            Open only
          </label>
        </div>
      </div>

      <div className="card overflow-x-auto">
        {isLoading ? (
          <div className="p-10"><Spinner label="Loading error logs" /></div>
        ) : errors.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title="No synchronization errors"
              body="All recent validation checks, API requests, and sync batches completed cleanly."
            />
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Category / Code</th>
                <th>Job / Location</th>
                <th>Message</th>
                <th>Correlation ID</th>
                <th>Time</th>
                <th className="text-right">Status</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((e) => (
                <tr key={e.id}>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <Badge value={e.error_category === 'auth' || e.error_category === 'permission' ? 'failed' : 'warning'} label={e.error_category} />
                      {e.retryable ? <Badge value="pending" label="retryable" /> : null}
                    </div>
                    <div className="font-mono text-[11px] muted mt-0.5">{e.error_code}</div>
                  </td>
                  <td className="text-[12px]">
                    <div className="font-mono">{e.job_code ?? '—'}</div>
                    <div className="text-[11px] muted">
                      {e.row_number ? `Row ${e.row_number}` : 'Batch'}{e.field_name ? ` · ${e.field_name}` : ''}
                    </div>
                  </td>
                  <td className="text-[12.5px] max-w-[360px]">{e.message}</td>
                  <td className="font-mono text-[11px] muted">{e.correlation_id?.slice(0, 14)}…</td>
                  <td className="text-[11.5px] muted">{fmtDateTime(e.created_at)}</td>
                  <td className="text-right">
                    {e.resolved_at ? (
                      <Badge value="resolved" label="Resolved" />
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={resolveMut.isPending}
                        onClick={() => resolveMut.mutate(e.id)}
                      >
                        Mark Resolved
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* =====================================================================
   INTEGRATION SETTINGS
   ===================================================================== */
export function GoogleSettingsSection({
  status,
  onOpenChangeEmail,
}: {
  status?: any;
  onOpenChangeEmail?: () => void;
}) {
  const qc = useQueryClient();
  const { push } = useToast();
  const { data: res, isLoading } = useQuery({
    queryKey: ['google-sheets', 'settings'],
    queryFn: () => googleSheetsApi.settings(),
  });

  const [form, setForm] = useState<any>({
    default_approval_policy: 'updates_and_sensitive',
    default_conflict_policy: 'field_level',
    first_time_import_requires_confirmation: true,
    strip_restricted_fields_by_default: true,
    max_rows_per_batch: 500,
    rate_limit_max_retries: 4,
    default_timezone: 'Asia/Kolkata',
    oauth_client_id: '',
    scheduler_enabled: true,
    failure_notification_emails: [] as string[],
  });
  const [emailsInput, setEmailsInput] = useState('');

  useEffect(() => {
    if (res?.data) {
      setForm({
        ...res.data,
        oauth_client_id: res.data.oauth_client_id ?? '',
      });
      setEmailsInput((res.data.failure_notification_emails ?? []).join(', '));
    }
  }, [res?.data]);

  const saveMut = useMutation({
    mutationFn: () => {
      const emails = emailsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return googleSheetsApi.updateSettings({
        ...form,
        oauth_client_id: String(form.oauth_client_id ?? '').trim() || null,
        max_rows_per_batch: Number(form.max_rows_per_batch),
        rate_limit_max_retries: Number(form.rate_limit_max_retries),
        failure_notification_emails: emails,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Google Sheets integration settings saved');
    },
    onError: (e: any) => push(e.message ?? 'Could not save settings', 'error'),
  });

  if (isLoading) return <div className="card p-10"><Spinner label="Loading integration settings" /></div>;

  const activeEmail = status?.active_connection?.google_email ?? status?.configured_email ?? null;
  const isConnected = Boolean(status?.connected);

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="text-[14.5px] font-semibold">Active Google Sheets Sync Email</div>
          <div className="text-[12.5px] muted">
            {activeEmail && isConnected ? (
              <>
                Currently syncing with <strong className="font-mono" style={{ color: 'var(--ink)' }}>{activeEmail}</strong>. Switch to another Google email anytime without losing your field mappings.
              </>
            ) : activeEmail ? (
              <>
                Configured for <strong className="font-mono" style={{ color: 'var(--ink)' }}>{activeEmail}</strong> (awaiting Google OAuth authorization). Authorize this account or switch to another email anytime.
              </>
            ) : (
              'No Google account is currently connected for synchronization.'
            )}
          </div>
        </div>
        {onOpenChangeEmail ? (
          <button type="button" className="btn btn-sm btn-primary shrink-0" onClick={onOpenChangeEmail}>
            <Mail size={14} /> {activeEmail ? 'Change Sync Email' : 'Connect Google Email'}
          </button>
        ) : null}
      </div>

      <div className="card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <div>
            <h2 className="text-[16px] font-semibold">Google Sheets Integration Settings</h2>
            <p className="text-[12.5px] muted mt-0.5">
              Tenant-wide default governance, conflict policies, restricted-field protections, and rate-limit retry safeguards.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={saveMut.isPending}
            onClick={() => saveMut.mutate()}
          >
            <Save size={14} /> {saveMut.isPending ? 'Saving…' : 'Save Settings'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="label">Default Approval Policy</label>
            <select
              className="select"
              value={form.default_approval_policy}
              onChange={(e) => setForm({ ...form, default_approval_policy: e.target.value })}
            >
              <option value="always_require">Always require approval</option>
              <option value="updates_and_sensitive">Require for existing record updates &amp; sensitive fields</option>
              <option value="sensitive_only">Require for sensitive fields only</option>
              <option value="auto_low_risk">Auto-approve low-risk creates only</option>
            </select>
          </div>

          <div>
            <label className="label">Default Conflict Resolution Policy</label>
            <select
              className="select"
              value={form.default_conflict_policy}
              onChange={(e) => setForm({ ...form, default_conflict_policy: e.target.value })}
            >
              <option value="field_level">Field-level source of truth (Recommended)</option>
              <option value="flo360_wins">FLO360 takes precedence</option>
              <option value="sheets_wins">Google Sheets takes precedence</option>
              <option value="manual">Always queue for manual resolution</option>
            </select>
          </div>

          <div>
            <label className="label">Max Rows Per Sync Batch</label>
            <input
              type="number"
              min={25}
              max={2000}
              className="input"
              value={form.max_rows_per_batch}
              onChange={(e) => setForm({ ...form, max_rows_per_batch: Number(e.target.value) })}
            />
          </div>

          <div>
            <label className="label">Google API Rate-Limit Max Retries</label>
            <input
              type="number"
              min={1}
              max={6}
              className="input"
              value={form.rate_limit_max_retries}
              onChange={(e) => setForm({ ...form, rate_limit_max_retries: Number(e.target.value) })}
            />
          </div>

          <div>
            <label className="label">Default Schedule Timezone</label>
            <input
              className="input"
              value={form.default_timezone}
              onChange={(e) => setForm({ ...form, default_timezone: e.target.value })}
              placeholder="Asia/Kolkata"
            />
          </div>

          <div>
            <label className="label">Failure Notification Emails (comma-separated)</label>
            <input
              className="input"
              value={emailsInput}
              onChange={(e) => setEmailsInput(e.target.value)}
              placeholder="ops@company.com, admin@company.com"
            />
          </div>

          <div className="md:col-span-2">
            <label className="label">
              Google OAuth 2.0 Web Client ID (public, stored in PostgreSQL)
              {status?.oauth_client_id_source === 'env' && !form.oauth_client_id ? (
                <span className="ml-2 text-[11px] font-normal muted">· Currently using GOOGLE_CLIENT_ID env var</span>
              ) : null}
            </label>
            <input
              className="input font-mono text-[12.5px]"
              value={form.oauth_client_id ?? ''}
              onChange={(e) => setForm({ ...form, oauth_client_id: e.target.value })}
              placeholder="123456789012-abc123xyz.apps.googleusercontent.com"
              autoComplete="off"
            />
            <div className="text-[11.5px] muted mt-1">
              Authorized JavaScript origin for Google Cloud Console:{' '}
              <code className="font-mono" style={{ color: 'var(--ink)' }}>
                {typeof window !== 'undefined' ? window.location.origin : ''}
              </code>
              {' '}· Leave blank to inherit the server <code className="font-mono">GOOGLE_CLIENT_ID</code> environment variable.
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
          <label className="flex items-start gap-3 p-3 rounded-xl cursor-pointer" style={{ background: 'var(--surface-3)' }}>
            <input
              type="checkbox"
              className="mt-1"
              checked={Boolean(form.first_time_import_requires_confirmation)}
              onChange={(e) => setForm({ ...form, first_time_import_requires_confirmation: e.target.checked })}
            />
            <div>
              <div className="text-[13px] font-semibold">Require preview &amp; confirmation for first-time imports</div>
              <div className="text-[12px] muted">Prevents unreviewed bulk creation from newly connected worksheets.</div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3 rounded-xl cursor-pointer" style={{ background: 'var(--surface-3)' }}>
            <input
              type="checkbox"
              className="mt-1"
              checked={Boolean(form.strip_restricted_fields_by_default)}
              onChange={(e) => setForm({ ...form, strip_restricted_fields_by_default: e.target.checked })}
            />
            <div>
              <div className="text-[13px] font-semibold">Strip confidential &amp; restricted fields on export by default</div>
              <div className="text-[12px] muted">Blocks cost prices, tax identifiers, and sensitive finance columns unless explicitly authorized.</div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3 rounded-xl cursor-pointer" style={{ background: 'var(--surface-3)' }}>
            <input
              type="checkbox"
              className="mt-1"
              checked={Boolean(form.scheduler_enabled)}
              onChange={(e) => setForm({ ...form, scheduler_enabled: e.target.checked })}
            />
            <div>
              <div className="text-[13px] font-semibold">Enable background scheduled synchronization</div>
              <div className="text-[12px] muted">Allows active hourly, daily, weekly, and custom schedules to run automatically for this tenant.</div>
            </div>
          </label>
        </div>

        <div className="rounded-xl p-3.5 flex items-start gap-3" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
          <ShieldAlert size={18} className="shrink-0 mt-0.5" />
          <div className="text-[12.5px] leading-relaxed">
            <strong>Non-overridable Platform Safeguards:</strong> Posted invoices and payments remain export-only, OAuth access tokens are encrypted at rest with AES-256-GCM, and spreadsheet deletions never automatically delete FLO360 records.
          </div>
        </div>
      </div>
    </div>
  );
}
