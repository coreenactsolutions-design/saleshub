import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, CheckCircle2,
  Eye, Play, ShieldCheck,
} from 'lucide-react';
import { googleSheetsApi } from '@/lib/googleSheetsApi';
import { Badge, useToast } from '@/components/ui/Primitives';
import { ConfirmMutationModal } from './GoogleSignInButton';

function SpreadsheetWorksheetPicker({
  spreadsheetId,
  setSpreadsheetId,
  setSpreadsheetTitle,
  worksheetTitle,
  setWorksheetTitle,
  allowNewWorksheet = false,
  createNewWorksheet = false,
  setCreateNewWorksheet,
}: {
  spreadsheetId: string;
  setSpreadsheetId: (id: string) => void;
  setSpreadsheetTitle: (t: string) => void;
  worksheetTitle: string;
  setWorksheetTitle: (t: string) => void;
  allowNewWorksheet?: boolean;
  createNewWorksheet?: boolean;
  setCreateNewWorksheet?: (v: boolean) => void;
}) {
  const { data: sheetsRes } = useQuery({
    queryKey: ['google-sheets', 'spreadsheets-picker'],
    queryFn: () => googleSheetsApi.spreadsheets({ live: true }),
  });
  const spreadsheets = sheetsRes?.data ?? [];

  const { data: wsRes } = useQuery({
    queryKey: ['google-sheets', 'worksheets-picker', spreadsheetId],
    enabled: Boolean(spreadsheetId),
    queryFn: () => googleSheetsApi.worksheets(spreadsheetId),
  });
  const worksheets = wsRes?.data ?? [];

  useEffect(() => {
    if (spreadsheetId && worksheets.length > 0 && !worksheetTitle && !createNewWorksheet) {
      setWorksheetTitle(worksheets[0].title);
    }
  }, [spreadsheetId, worksheets, worksheetTitle, createNewWorksheet, setWorksheetTitle]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
      <div>
        <label className="label">Google Spreadsheet</label>
        <select
          className="select"
          value={spreadsheetId}
          onChange={(e) => {
            const id = e.target.value;
            setSpreadsheetId(id);
            const found = spreadsheets.find((s) => s.spreadsheet_id === id);
            setSpreadsheetTitle(found?.title ?? id);
            setWorksheetTitle('');
          }}
        >
          <option value="">Select a Google Spreadsheet…</option>
          {spreadsheets.map((s) => (
            <option key={s.spreadsheet_id} value={s.spreadsheet_id}>
              {s.title}
            </option>
          ))}
        </select>
      </div>
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="label" style={{ marginBottom: 0 }}>Worksheet Tab</label>
          {allowNewWorksheet && setCreateNewWorksheet ? (
            <label className="inline-flex items-center gap-1.5 text-[11.5px] muted cursor-pointer">
              <input
                type="checkbox"
                checked={createNewWorksheet}
                onChange={(e) => {
                  setCreateNewWorksheet(e.target.checked);
                  if (e.target.checked) setWorksheetTitle('');
                }}
              />
              Create new tab
            </label>
          ) : null}
        </div>
        {createNewWorksheet ? (
          <input
            className="input"
            placeholder="New worksheet name (e.g., FLO360_Leads_Export)"
            value={worksheetTitle}
            onChange={(e) => setWorksheetTitle(e.target.value)}
          />
        ) : (
          <select
            className="select"
            value={worksheetTitle}
            onChange={(e) => setWorksheetTitle(e.target.value)}
            disabled={!spreadsheetId}
          >
            <option value="">Select worksheet…</option>
            {worksheets.map((w: any) => (
              <option key={w.title} value={w.title}>
                {w.title} ({w.row_count} rows)
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

/* =====================================================================
   IMPORT DATA: Google Sheets -> FLO360
   ===================================================================== */
export function GoogleImportSection() {
  const [sp] = useSearchParams();
  const qc = useQueryClient();
  const { push } = useToast();
  const navigate = useNavigate();

  const [spreadsheetId, setSpreadsheetId] = useState(sp.get('sheet') ?? '');
  const [spreadsheetTitle, setSpreadsheetTitle] = useState('');
  const [worksheetTitle, setWorksheetTitle] = useState(sp.get('tab') ?? '');
  const [entityType, setEntityType] = useState('leads');
  const [approvalPolicy, setApprovalPolicy] = useState('updates_and_sensitive');
  const [mappings, setMappings] = useState<any[]>([]);
  const [previewData, setPreviewData] = useState<any | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [execResult, setExecResult] = useState<any | null>(null);

  const { data: entitiesRes } = useQuery({
    queryKey: ['google-sheets', 'entities'],
    queryFn: () => googleSheetsApi.entities(),
  });
  const importableEntities = useMemo(
    () => (entitiesRes?.data ?? []).filter((e) => !e.exportOnly),
    [entitiesRes],
  );
  const activeSpec = importableEntities.find((e) => e.key === entityType);

  const runPreview = useMutation({
    mutationFn: () =>
      googleSheetsApi.importPreview({
        spreadsheet_id: spreadsheetId,
        spreadsheet_title: spreadsheetTitle || spreadsheetId,
        worksheet_title: worksheetTitle,
        entity_type: entityType,
        approval_policy: approvalPolicy,
        mappings: mappings.length ? mappings : undefined,
      }),
    onSuccess: (res) => {
      setPreviewData(res.data);
      setMappings(res.data.suggested_mappings ?? []);
      setExecResult(null);
      push(`Previewed ${res.data.counts.total_rows} rows from "${worksheetTitle}"`);
    },
    onError: (e: any) => push(e.message ?? 'Import preview failed', 'error'),
  });

  const runExecute = useMutation({
    mutationFn: () =>
      googleSheetsApi.importExecute({
        spreadsheet_id: spreadsheetId,
        spreadsheet_title: spreadsheetTitle || spreadsheetId,
        worksheet_title: worksheetTitle,
        entity_type: entityType,
        approval_policy: approvalPolicy,
        mappings: mappings.length ? mappings : undefined,
        idempotency_key: `imp-${spreadsheetId}-${worksheetTitle}-${Date.now()}`,
      }),
    onSuccess: (res) => {
      setConfirmOpen(false);
      setExecResult(res.data);
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      if (res.data.requires_approval) {
        push(`Import staged for approval (${res.data.job.code})`, 'info');
      } else {
        push(`Import completed (${res.data.job.code})`);
      }
    },
    onError: (e: any) => {
      setConfirmOpen(false);
      push(e.message ?? 'Import execution failed', 'error');
    },
  });

  return (
    <div className="space-y-5">
      <div className="card card-pad space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <div className="font-semibold text-[15px] flex items-center gap-2">
              <ArrowDownToLine size={16} /> Import Data: Google Sheets → FLO360
            </div>
            <div className="text-[12.5px] muted">
              Select a spreadsheet &amp; worksheet, inspect mapped columns, validate mandatory fields &amp; duplicates, and stage or commit safely.
            </div>
          </div>
        </div>

        <SpreadsheetWorksheetPicker
          spreadsheetId={spreadsheetId}
          setSpreadsheetId={setSpreadsheetId}
          setSpreadsheetTitle={setSpreadsheetTitle}
          worksheetTitle={worksheetTitle}
          setWorksheetTitle={setWorksheetTitle}
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div>
            <label className="label">Target FLO360 Entity</label>
            <select
              className="select"
              value={entityType}
              onChange={(e) => { setEntityType(e.target.value); setMappings([]); setPreviewData(null); }}
            >
              {importableEntities.map((e) => (
                <option key={e.key} value={e.key}>{e.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Approval Control Policy</label>
            <select
              className="select"
              value={approvalPolicy}
              onChange={(e) => setApprovalPolicy(e.target.value)}
            >
              <option value="always_require">Always require approval</option>
              <option value="updates_and_sensitive">Approve updates &amp; sensitive fields (Recommended)</option>
              <option value="sensitive_only">Approve sensitive fields only</option>
              <option value="auto_low_risk">Auto-approve low-risk creates</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              className="btn btn-primary w-full"
              disabled={!spreadsheetId || !worksheetTitle || runPreview.isPending}
              onClick={() => runPreview.mutate()}
            >
              <Eye size={14} /> {runPreview.isPending ? 'Analyzing Worksheet…' : 'Preview & Validate Rows'}
            </button>
          </div>
        </div>
      </div>

      {previewData ? (
        <div className="space-y-4">
          {/* Summary KPI strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="card card-pad">
              <div className="text-[11.5px] muted">New Records</div>
              <div className="kpi-value mono mt-1" style={{ color: 'var(--success)' }}>{previewData.counts.create}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11.5px] muted">Updates</div>
              <div className="kpi-value mono mt-1" style={{ color: 'var(--info)' }}>{previewData.counts.update}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11.5px] muted">Skipped</div>
              <div className="kpi-value mono mt-1 muted">{previewData.counts.skip}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11.5px] muted">Rejected</div>
              <div className="kpi-value mono mt-1" style={{ color: 'var(--danger)' }}>{previewData.counts.reject}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11.5px] muted">Approval Gate</div>
              <div className="mt-2">
                <Badge value={previewData.approval_required ? 'pending_approval' : 'approved'} label={previewData.approval_required ? 'Approval Required' : 'Direct Commit'} />
              </div>
            </div>
          </div>

          {previewData.approval_required ? (
            <div
              className="card px-4 py-3 flex items-center gap-2.5 text-[12.5px]"
              style={{ background: 'var(--warning-soft)', color: 'var(--warning)', borderColor: 'transparent' }}
            >
              <ShieldCheck size={16} className="shrink-0" />
              <span><strong>Approval safeguard active:</strong> {previewData.approval_reason}</span>
            </div>
          ) : null}

          {/* Column mapping editor */}
          <div className="card card-pad space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="font-semibold text-[14px]">Column Mapping ({mappings.length} mapped)</div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => runPreview.mutate()}
                disabled={runPreview.isPending}
              >
                Re-Validate with Current Mapping
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(activeSpec?.fields ?? []).filter((f: any) => !f.readonly).map((f: any) => {
                const current = mappings.find((m) => m.flo360_field === f.field);
                return (
                  <div
                    key={f.field}
                    className="p-2.5 rounded-xl flex flex-col gap-1.5"
                    style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-semibold">
                        {f.label} {f.required ? <span style={{ color: 'var(--danger)' }}>*</span> : null}
                      </span>
                      <span className="badge text-[10px]">{f.defaultSourceOfTruth}</span>
                    </div>
                    <select
                      className="select"
                      style={{ height: 32, fontSize: 12 }}
                      value={current?.sheet_column ?? ''}
                      onChange={(e) => {
                        const col = e.target.value;
                        setMappings((prev) => {
                          const without = prev.filter((m) => m.flo360_field !== f.field);
                          if (!col) return without;
                          return [
                            ...without,
                            {
                              sheet_column: col,
                              flo360_field: f.field,
                              field_label: f.label,
                              data_type: f.type,
                              is_required: Boolean(f.required),
                              is_sensitive: Boolean(f.sensitive),
                              sync_direction: 'two_way',
                              source_of_truth: f.defaultSourceOfTruth,
                            },
                          ];
                        });
                      }}
                    >
                      <option value="">— Do not import —</option>
                      {(previewData.headers ?? []).map((h: string) => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Preview rows table */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="font-semibold text-[14px]">Row Validation &amp; Duplicate Preview</div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={previewData.counts.create + previewData.counts.update === 0}
                onClick={() => setConfirmOpen(true)}
              >
                <Play size={13} /> {previewData.approval_required ? 'Submit for Approval' : 'Execute Import'}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr style={{ background: 'var(--surface-3)', borderBottom: '1px solid var(--line)' }}>
                    <th className="py-2.5 px-3.5">Row</th>
                    <th className="py-2.5 px-3.5">Action</th>
                    <th className="py-2.5 px-3.5">Matched FLO360 Record</th>
                    <th className="py-2.5 px-3.5">Mapped Changes / Validation Diagnostics</th>
                  </tr>
                </thead>
                <tbody>
                  {(previewData.rows ?? []).slice(0, 40).map((r: any) => (
                    <tr key={r.row_number} style={{ borderBottom: '1px solid var(--line)' }}>
                      <td className="py-2 px-3.5 mono muted">#{r.row_number}</td>
                      <td className="py-2 px-3.5">
                        <Badge
                          value={
                            r.action === 'create' ? 'approved' :
                            r.action === 'update' ? 'info' :
                            r.action === 'reject' ? 'rejected' : 'inactive'
                          }
                          label={r.action}
                        />
                      </td>
                      <td className="py-2 px-3.5 mono text-[12px]">{r.flo360_record_code ?? 'New record'}</td>
                      <td className="py-2 px-3.5">
                        {r.errors?.length ? (
                          <div className="space-y-0.5" style={{ color: 'var(--danger)' }}>
                            {r.errors.map((e: any, idx: number) => (
                              <div key={idx} className="text-[12px]">• {e.field}: {e.message}</div>
                            ))}
                          </div>
                        ) : r.action === 'skip' ? (
                          <span className="muted text-[12px]">{r.reason ?? 'No changes'}</span>
                        ) : (
                          <div className="text-[12px] mono truncate max-w-xl">
                            {Object.entries(r.proposed_values ?? {})
                              .map(([k, v]) => `${k}=${String(v)}`)
                              .join(' · ')}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {execResult ? (
        <div className="card card-pad flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--success)' }}>
          <div className="flex items-center gap-2.5">
            <CheckCircle2 size={18} style={{ color: 'var(--success)' }} />
            <div>
              <div className="font-semibold text-[14px]">
                {execResult.requires_approval
                  ? `Staged for Approval — Job ${execResult.job.code}`
                  : `Import Complete — Job ${execResult.job.code}`}
              </div>
              <div className="text-[12.5px] muted">
                Created: {execResult.job.created_count} · Updated: {execResult.job.updated_count} · Skipped: {execResult.job.skipped_count} · Rejected: {execResult.job.rejected_count} · Pending Approval: {execResult.job.pending_approval_count}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => navigate(execResult.requires_approval ? '/integrations/google-sheets/approvals' : '/integrations/google-sheets/history')}
          >
            {execResult.requires_approval ? 'Open Approval Queue' : 'View Sync History'}
          </button>
        </div>
      ) : null}

      <ConfirmMutationModal
        open={confirmOpen}
        title={previewData?.approval_required ? 'Submit Import for Approval?' : 'Confirm Google Sheets Import'}
        description={
          previewData?.approval_required
            ? 'This batch will be staged in the Approval Queue and no FLO360 records will be mutated until an authorized reviewer approves it.'
            : 'This will immediately create and/or update FLO360 records from the selected Google worksheet with full audit logging and rollback snapshots.'
        }
        details={[
          { label: 'Worksheet', value: `${spreadsheetTitle || spreadsheetId} → ${worksheetTitle}` },
          { label: 'Entity', value: previewData?.entity_label },
          { label: 'New Records', value: previewData?.counts?.create ?? 0 },
          { label: 'Updated Records', value: previewData?.counts?.update ?? 0 },
          { label: 'Rejected (Not Applied)', value: previewData?.counts?.reject ?? 0 },
        ]}
        confirmLabel={previewData?.approval_required ? 'Stage for Approval' : 'Execute Import'}
        pending={runExecute.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => runExecute.mutate()}
      />
    </div>
  );
}

/* =====================================================================
   EXPORT DATA: FLO360 -> Google Sheets
   ===================================================================== */
export function GoogleExportSection() {
  const qc = useQueryClient();
  const { push } = useToast();
  const navigate = useNavigate();

  const [spreadsheetId, setSpreadsheetId] = useState('');
  const [spreadsheetTitle, setSpreadsheetTitle] = useState('');
  const [worksheetTitle, setWorksheetTitle] = useState('');
  const [createNewWorksheet, setCreateNewWorksheet] = useState(false);
  const [entityType, setEntityType] = useState('leads');
  const [filterStatus, setFilterStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedCols, setSelectedCols] = useState<string[]>([]);
  const [writeMode, setWriteMode] = useState<'replace' | 'append'>('replace');
  const [previewData, setPreviewData] = useState<any | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [execResult, setExecResult] = useState<any | null>(null);

  const { data: entitiesRes } = useQuery({
    queryKey: ['google-sheets', 'entities'],
    queryFn: () => googleSheetsApi.entities(),
  });
  const entities = entitiesRes?.data ?? [];
  const activeSpec = entities.find((e) => e.key === entityType);

  useEffect(() => {
    if (activeSpec) {
      setSelectedCols(activeSpec.fields.filter((f: any) => !f.restricted).map((f: any) => f.field));
      setPreviewData(null);
    }
  }, [entityType, activeSpec?.key]);

  const runPreview = useMutation({
    mutationFn: () =>
      googleSheetsApi.exportPreview({
        spreadsheet_id: spreadsheetId || 'preview-placeholder-id',
        spreadsheet_title: spreadsheetTitle,
        worksheet_title: worksheetTitle || 'FLO360_Export',
        entity_type: entityType,
        columns: selectedCols,
        filter_status: filterStatus,
        search: search || undefined,
        write_mode: writeMode,
      }),
    onSuccess: (res) => {
      setPreviewData(res.data);
      setExecResult(null);
    },
    onError: (e: any) => push(e.message ?? 'Export preview failed', 'error'),
  });

  const runExecute = useMutation({
    mutationFn: () =>
      googleSheetsApi.exportExecute({
        spreadsheet_id: spreadsheetId,
        spreadsheet_title: spreadsheetTitle || spreadsheetId,
        worksheet_title: worksheetTitle,
        create_new_worksheet: createNewWorksheet,
        entity_type: entityType,
        columns: selectedCols,
        filter_status: filterStatus,
        search: search || undefined,
        write_mode: writeMode,
        idempotency_key: `exp-${spreadsheetId}-${worksheetTitle}-${Date.now()}`,
      }),
    onSuccess: (res) => {
      setConfirmOpen(false);
      setExecResult(res.data);
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push(`Exported ${res.data.exported_count} records to Google Sheets (${res.data.job.code})`);
    },
    onError: (e: any) => {
      setConfirmOpen(false);
      push(e.message ?? 'Export failed', 'error');
    },
  });

  return (
    <div className="space-y-5">
      <div className="card card-pad space-y-4">
        <div>
          <div className="font-semibold text-[15px] flex items-center gap-2">
            <ArrowUpFromLine size={16} /> Export Data: FLO360 → Google Sheets
          </div>
          <div className="text-[12.5px] muted">
            Export records with stable FLO360 IDs so future two-way syncs never duplicate rows. Restricted fields are automatically protected.
          </div>
        </div>

        <SpreadsheetWorksheetPicker
          spreadsheetId={spreadsheetId}
          setSpreadsheetId={setSpreadsheetId}
          setSpreadsheetTitle={setSpreadsheetTitle}
          worksheetTitle={worksheetTitle}
          setWorksheetTitle={setWorksheetTitle}
          allowNewWorksheet
          createNewWorksheet={createNewWorksheet}
          setCreateNewWorksheet={setCreateNewWorksheet}
        />

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
          <div>
            <label className="label">FLO360 Dataset</label>
            <select className="select" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
              {entities.map((e) => (
                <option key={e.key} value={e.key}>{e.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Search Filter</label>
            <input className="input" placeholder="Optional keyword…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <label className="label">Write Mode</label>
            <select className="select" value={writeMode} onChange={(e) => setWriteMode(e.target.value as any)}>
              <option value="replace">Replace worksheet rows</option>
              <option value="append">Append to bottom</option>
            </select>
          </div>
          <div className="flex items-end">
            <button type="button" className="btn btn-primary w-full" onClick={() => runPreview.mutate()} disabled={runPreview.isPending}>
              <Eye size={14} /> {runPreview.isPending ? 'Preparing…' : 'Preview Export'}
            </button>
          </div>
        </div>

        {activeSpec ? (
          <div>
            <div className="label">Select Export Columns (flo360_id is always prepended automatically)</div>
            <div className="flex flex-wrap gap-2">
              {activeSpec.fields.map((f: any) => {
                const checked = selectedCols.includes(f.field);
                return (
                  <label
                    key={f.field}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] cursor-pointer"
                    style={{
                      background: f.restricted ? 'var(--danger-soft)' : checked ? 'var(--surface-3)' : 'transparent',
                      border: '1px solid var(--line)',
                      opacity: f.restricted ? 0.65 : 1,
                    }}
                    title={f.restricted ? 'Restricted field protected from export by tenant policy' : f.label}
                  >
                    <input
                      type="checkbox"
                      disabled={f.restricted}
                      checked={checked && !f.restricted}
                      onChange={(e) => {
                        setSelectedCols((prev) =>
                          e.target.checked ? [...prev, f.field] : prev.filter((c) => c !== f.field),
                        );
                      }}
                    />
                    <span>{f.label}</span>
                    {f.restricted ? <span className="text-[10px] font-semibold">Restricted</span> : null}
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {previewData ? (
        <div className="card overflow-hidden">
          <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div>
              <div className="font-semibold text-[14px]">
                Ready to export {previewData.total_records} {previewData.entity_label} records
              </div>
              {previewData.restricted_fields_stripped?.length > 0 ? (
                <div className="text-[12px] muted">
                  Protected restricted fields excluded: {previewData.restricted_fields_stripped.join(', ')}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!spreadsheetId || !worksheetTitle || previewData.total_records === 0}
              onClick={() => setConfirmOpen(true)}
            >
              <ArrowUpFromLine size={13} /> Export to Google Sheets
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr style={{ background: 'var(--surface-3)', borderBottom: '1px solid var(--line)' }}>
                  {(previewData.headers ?? []).map((h: string) => (
                    <th key={h} className="py-2 px-3 font-semibold whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(previewData.sample_rows ?? []).map((row: string[], idx: number) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--line)' }}>
                    {row.map((cell, ci) => (
                      <td key={ci} className="py-1.5 px-3 whitespace-nowrap max-w-[180px] truncate mono">
                        {cell || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {execResult ? (
        <div className="card card-pad flex items-center justify-between gap-3" style={{ borderColor: 'var(--success)' }}>
          <div className="flex items-center gap-2.5">
            <CheckCircle2 size={18} style={{ color: 'var(--success)' }} />
            <div>
              <div className="font-semibold text-[14px]">Export Completed ({execResult.job.code})</div>
              <div className="text-[12.5px] muted">
                Wrote {execResult.exported_count} records to {worksheetTitle} {execResult.updated_range ? `(${execResult.updated_range})` : ''}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/integrations/google-sheets/history')}>
            View History
          </button>
        </div>
      ) : null}

      <ConfirmMutationModal
        open={confirmOpen}
        title="Confirm Write to Google Sheets?"
        description={
          writeMode === 'replace'
            ? `This will overwrite the contents of worksheet "${worksheetTitle}" in "${spreadsheetTitle || spreadsheetId}" with ${previewData?.total_records ?? 0} FLO360 records.`
            : `This will append ${previewData?.total_records ?? 0} FLO360 records to worksheet "${worksheetTitle}" in "${spreadsheetTitle || spreadsheetId}".`
        }
        details={[
          { label: 'Destination Spreadsheet', value: spreadsheetTitle || spreadsheetId },
          { label: 'Destination Worksheet', value: `${worksheetTitle}${createNewWorksheet ? ' (New Tab)' : ''}` },
          { label: 'Record Count', value: previewData?.total_records ?? 0 },
          { label: 'Write Mode', value: writeMode === 'replace' ? 'Clear & Replace' : 'Append Rows' },
        ]}
        confirmLabel="Confirm & Write to Sheets"
        pending={runExecute.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => runExecute.mutate()}
      />
    </div>
  );
}

/* =====================================================================
   TWO-WAY SYNC: Controlled Bidirectional Sync
   ===================================================================== */
export function GoogleTwoWaySyncSection() {
  const qc = useQueryClient();
  const { push } = useToast();
  const navigate = useNavigate();

  const [configId, setConfigId] = useState('');
  const [spreadsheetId, setSpreadsheetId] = useState('');
  const [spreadsheetTitle, setSpreadsheetTitle] = useState('');
  const [worksheetTitle, setWorksheetTitle] = useState('');
  const [entityType, setEntityType] = useState('leads');
  const [conflictPolicy, setConflictPolicy] = useState('field_level');
  const [approvalPolicy, setApprovalPolicy] = useState('updates_and_sensitive');
  const [previewData, setPreviewData] = useState<any | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [execResult, setExecResult] = useState<any | null>(null);

  const { data: configsRes } = useQuery({
    queryKey: ['google-sheets', 'configurations'],
    queryFn: () => googleSheetsApi.configurations(),
  });
  const { data: entitiesRes } = useQuery({
    queryKey: ['google-sheets', 'entities'],
    queryFn: () => googleSheetsApi.entities(),
  });

  const configs = configsRes?.data ?? [];
  const syncableEntities = (entitiesRes?.data ?? []).filter((e) => !e.exportOnly);

  const selectConfig = (id: string) => {
    setConfigId(id);
    const cfg = configs.find((c) => c.id === id);
    if (cfg) {
      setSpreadsheetId(cfg.spreadsheet_id);
      setSpreadsheetTitle(cfg.spreadsheet_title);
      setWorksheetTitle(cfg.worksheet_title);
      setEntityType(cfg.entity_type);
      setConflictPolicy(cfg.conflict_policy);
      setApprovalPolicy(cfg.approval_policy);
      setPreviewData(null);
    }
  };

  const runPreview = useMutation({
    mutationFn: () =>
      googleSheetsApi.syncPreview({
        configuration_id: configId || undefined,
        spreadsheet_id: spreadsheetId,
        spreadsheet_title: spreadsheetTitle || spreadsheetId,
        worksheet_title: worksheetTitle,
        entity_type: entityType,
        conflict_policy: conflictPolicy,
        approval_policy: approvalPolicy,
      }),
    onSuccess: (res) => {
      setPreviewData(res.data);
      setExecResult(null);
      push('3-way checkpoint diff complete');
    },
    onError: (e: any) => push(e.message ?? 'Two-way sync preview failed', 'error'),
  });

  const runExecute = useMutation({
    mutationFn: () =>
      googleSheetsApi.syncExecute({
        configuration_id: configId || undefined,
        spreadsheet_id: spreadsheetId,
        spreadsheet_title: spreadsheetTitle || spreadsheetId,
        worksheet_title: worksheetTitle,
        entity_type: entityType,
        conflict_policy: conflictPolicy,
        approval_policy: approvalPolicy,
        idempotency_key: `sync-${spreadsheetId}-${worksheetTitle}-${Date.now()}`,
      }),
    onSuccess: (res) => {
      setConfirmOpen(false);
      setExecResult(res.data);
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push(`Two-way sync job ${res.data.job.code} executed (${res.data.job.status})`);
    },
    onError: (e: any) => {
      setConfirmOpen(false);
      push(e.message ?? 'Two-way sync failed', 'error');
    },
  });

  return (
    <div className="space-y-5">
      <div className="card card-pad space-y-4">
        <div>
          <div className="font-semibold text-[15px] flex items-center gap-2">
            <ArrowLeftRight size={16} /> Two-Way Synchronization
          </div>
          <div className="text-[12.5px] muted">
            Compares FLO360 records, Google Sheets rows, and last-synced hash checkpoints to prevent loops, respect field-level source of truth, and isolate conflicts.
          </div>
        </div>

        {configs.length > 0 ? (
          <div>
            <label className="label">Load Saved Sync Configuration (Optional)</label>
            <select className="select" value={configId} onChange={(e) => selectConfig(e.target.value)}>
              <option value="">Ad-hoc spreadsheet &amp; worksheet selection…</option>
              {configs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.entity_type} · {c.spreadsheet_title} → {c.worksheet_title})
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <SpreadsheetWorksheetPicker
          spreadsheetId={spreadsheetId}
          setSpreadsheetId={setSpreadsheetId}
          setSpreadsheetTitle={setSpreadsheetTitle}
          worksheetTitle={worksheetTitle}
          setWorksheetTitle={setWorksheetTitle}
        />

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
          <div>
            <label className="label">Entity</label>
            <select className="select" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
              {syncableEntities.map((e) => (
                <option key={e.key} value={e.key}>{e.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Conflict Policy</label>
            <select className="select" value={conflictPolicy} onChange={(e) => setConflictPolicy(e.target.value)}>
              <option value="field_level">Field-level source of truth (Recommended)</option>
              <option value="manual">Manual resolution for all conflicts</option>
              <option value="flo360_wins">FLO360 takes precedence</option>
              <option value="sheets_wins">Google Sheets takes precedence</option>
            </select>
          </div>
          <div>
            <label className="label">Approval Policy</label>
            <select className="select" value={approvalPolicy} onChange={(e) => setApprovalPolicy(e.target.value)}>
              <option value="updates_and_sensitive">Approve updates &amp; sensitive fields</option>
              <option value="always_require">Always require approval</option>
              <option value="sensitive_only">Approve sensitive fields only</option>
              <option value="auto_low_risk">Auto-approve low-risk rules</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              className="btn btn-primary w-full"
              disabled={!spreadsheetId || !worksheetTitle || runPreview.isPending}
              onClick={() => runPreview.mutate()}
            >
              <Eye size={14} /> {runPreview.isPending ? 'Computing Diff…' : 'Preview 3-Way Diff'}
            </button>
          </div>
        </div>
      </div>

      {previewData ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="card card-pad">
              <div className="text-[11px] muted">Create in FLO360</div>
              <div className="kpi-value mono mt-1" style={{ color: 'var(--success)' }}>{previewData.counts.create_in_flo360}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11px] muted">Update in FLO360</div>
              <div className="kpi-value mono mt-1" style={{ color: 'var(--info)' }}>{previewData.counts.update_in_flo360}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11px] muted">Push to Sheets</div>
              <div className="kpi-value mono mt-1">{previewData.counts.export_to_sheets}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11px] muted">Conflicts Detected</div>
              <div className="kpi-value mono mt-1" style={{ color: 'var(--danger)' }}>{previewData.counts.conflicts}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11px] muted">In Sync (Skipped)</div>
              <div className="kpi-value mono mt-1 muted">{previewData.counts.skipped}</div>
            </div>
            <div className="card card-pad">
              <div className="text-[11px] muted">Rejected</div>
              <div className="kpi-value mono mt-1" style={{ color: 'var(--warning)' }}>{previewData.counts.rejected}</div>
            </div>
          </div>

          {previewData.conflicts?.length > 0 ? (
            <div className="card overflow-hidden">
              <div className="px-5 py-3 flex items-center gap-2" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                <AlertTriangle size={15} />
                <span className="font-semibold text-[13px]">
                  {previewData.conflicts.length} Conflict(s) Detected — will NOT be silently overwritten; they will be queued in Conflict Resolution.
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr style={{ background: 'var(--surface-3)', borderBottom: '1px solid var(--line)' }}>
                      <th className="py-2 px-3.5">Record</th>
                      <th className="py-2 px-3.5">Field</th>
                      <th className="py-2 px-3.5">FLO360 Value</th>
                      <th className="py-2 px-3.5">Google Sheets Value</th>
                      <th className="py-2 px-3.5">Recommended</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.conflicts.map((c: any, idx: number) => (
                      <tr key={idx} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td className="py-2 px-3.5 mono font-medium">{c.flo360_record_code ?? c.flo360_record_id?.slice(0, 8)}</td>
                        <td className="py-2 px-3.5 font-medium">{c.field_label}</td>
                        <td className="py-2 px-3.5 mono">{c.flo360_value || '—'}</td>
                        <td className="py-2 px-3.5 mono">{c.sheet_value || '—'}</td>
                        <td className="py-2 px-3.5"><Badge value="warning" label={c.recommended_resolution} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="card card-pad flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13px]">
              <strong>Ready to synchronize.</strong>{' '}
              {previewData.approval_required
                ? `Inbound changes will be staged for approval (${previewData.approval_reason}).`
                : 'Authorized updates will execute transactionally with checkpoint hashes.'}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setConfirmOpen(true)}
            >
              <ArrowLeftRight size={14} /> Execute Two-Way Sync
            </button>
          </div>
        </div>
      ) : null}

      {execResult ? (
        <div className="card card-pad flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--success)' }}>
          <div className="flex items-center gap-2.5">
            <CheckCircle2 size={18} style={{ color: 'var(--success)' }} />
            <div>
              <div className="font-semibold text-[14px]">Two-Way Sync Job {execResult.job.code} ({execResult.job.status})</div>
              <div className="text-[12.5px] muted">
                Created: {execResult.job.created_count} · Updated: {execResult.job.updated_count} · Exported to Sheets: {execResult.job.exported_count} · Conflicts Queued: {execResult.conflicts_created} · Pending Approval: {execResult.job.pending_approval_count}
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            {execResult.conflicts_created > 0 ? (
              <button type="button" className="btn btn-sm" onClick={() => navigate('/integrations/google-sheets/conflicts')}>
                Resolve Conflicts ({execResult.conflicts_created})
              </button>
            ) : null}
            {execResult.approval ? (
              <button type="button" className="btn btn-sm" onClick={() => navigate('/integrations/google-sheets/approvals')}>
                Review Approval
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <ConfirmMutationModal
        open={confirmOpen}
        title="Confirm Two-Way Synchronization?"
        description="This operation will synchronize changes between FLO360 and Google Sheets. Conflicts are never silently overwritten and will be routed to the Conflict Resolution queue."
        details={[
          { label: 'Spreadsheet & Worksheet', value: `${spreadsheetTitle || spreadsheetId} → ${worksheetTitle}` },
          { label: 'Inbound (Sheets → FLO360)', value: `${previewData?.counts?.create_in_flo360 ?? 0} creates, ${previewData?.counts?.update_in_flo360 ?? 0} updates` },
          { label: 'Outbound (FLO360 → Sheets)', value: `${previewData?.counts?.export_to_sheets ?? 0} row updates/appends` },
          { label: 'Conflicts Queued', value: previewData?.counts?.conflicts ?? 0 },
          { label: 'Approval Gate', value: previewData?.approval_required ? 'Inbound staged for Approval Queue' : 'Low-risk auto-apply' },
        ]}
        confirmLabel="Confirm Two-Way Sync"
        pending={runExecute.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => runExecute.mutate()}
      />
    </div>
  );
}
