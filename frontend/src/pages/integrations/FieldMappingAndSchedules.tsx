import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Pause, Play, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import { googleSheetsApi } from '@/lib/googleSheetsApi';
import { fmtDateTime } from '@/lib/format';
import { Badge, EmptyState, Modal, Spinner, useToast } from '@/components/ui/Primitives';

/* =====================================================================
   FIELD MAPPING STUDIO & REUSABLE SYNC CONFIGURATIONS
   ===================================================================== */
export function GoogleFieldMappingSection() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [selectedConfigId, setSelectedConfigId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  // Create form state
  const [name, setName] = useState('');
  const [entityType, setEntityType] = useState('leads');
  const [spreadsheetId, setSpreadsheetId] = useState('');
  const [spreadsheetTitle, setSpreadsheetTitle] = useState('');
  const [worksheetTitle, setWorksheetTitle] = useState('Sheet1');
  const [direction, setDirection] = useState<'import' | 'export' | 'two_way'>('two_way');
  const [approvalPolicy, setApprovalPolicy] = useState('updates_and_sensitive');
  const [conflictPolicy, setConflictPolicy] = useState('field_level');

  // Mapping rows state
  const [rows, setRows] = useState<any[]>([]);

  const { data: configsRes, isLoading } = useQuery({
    queryKey: ['google-sheets', 'configurations'],
    queryFn: () => googleSheetsApi.configurations(),
  });
  const { data: entitiesRes } = useQuery({
    queryKey: ['google-sheets', 'entities'],
    queryFn: () => googleSheetsApi.entities(),
  });
  const { data: sheetsRes } = useQuery({
    queryKey: ['google-sheets', 'spreadsheets-cached'],
    queryFn: () => googleSheetsApi.spreadsheets({ live: false }),
  });

  const configs = configsRes?.data ?? [];
  const entities = entitiesRes?.data ?? [];
  const spreadsheets = sheetsRes?.data ?? [];

  useEffect(() => {
    if (!selectedConfigId && configs.length > 0) {
      setSelectedConfigId(configs[0].id);
    }
  }, [configs, selectedConfigId]);

  const { data: mappingRes, isLoading: loadingMap } = useQuery({
    queryKey: ['google-sheets', 'mappings', selectedConfigId],
    enabled: Boolean(selectedConfigId),
    queryFn: () => googleSheetsApi.getMappings(selectedConfigId),
  });

  const selectedConfig = configs.find((c) => c.id === selectedConfigId);
  const activeEntitySpec = entities.find((e) => e.key === selectedConfig?.entity_type);

  useEffect(() => {
    if (!selectedConfig || !activeEntitySpec) return;
    const saved = mappingRes?.data ?? [];
    if (saved.length > 0) {
      setRows(saved);
    } else {
      // Pre-populate recommended defaults from entity spec
      setRows(
        activeEntitySpec.fields
          .filter((f: any) => !f.restricted)
          .map((f: any, idx: number) => ({
            sheet_column: f.label,
            flo360_field: f.field,
            field_label: f.label,
            data_type: f.type,
            is_required: Boolean(f.required),
            is_sensitive: Boolean(f.sensitive),
            is_key_field: Boolean(f.matchable && activeEntitySpec.defaultMatchKeys?.includes(f.field)),
            sync_direction: f.readonly || activeEntitySpec.exportOnly ? 'export' : 'two_way',
            source_of_truth: f.defaultSourceOfTruth,
            column_order: idx,
          })),
      );
    }
  }, [mappingRes, selectedConfig?.id, activeEntitySpec?.key]);

  const createConfig = useMutation({
    mutationFn: () => {
      const spec = entities.find((e) => e.key === entityType);
      const defaultMappings = (spec?.fields ?? [])
        .filter((f: any) => !f.restricted)
        .map((f: any, idx: number) => ({
          sheet_column: f.label,
          flo360_field: f.field,
          field_label: f.label,
          data_type: f.type,
          is_required: Boolean(f.required),
          is_sensitive: Boolean(f.sensitive),
          is_key_field: Boolean(f.matchable && spec?.defaultMatchKeys?.includes(f.field)),
          sync_direction: f.readonly || spec?.exportOnly ? 'export' : direction,
          source_of_truth: f.defaultSourceOfTruth,
          column_order: idx,
        }));
      return googleSheetsApi.createConfiguration({
        name,
        spreadsheet_id: spreadsheetId,
        spreadsheet_title: spreadsheetTitle || spreadsheetId,
        worksheet_title: worksheetTitle,
        entity_type: entityType,
        direction,
        approval_policy: approvalPolicy,
        conflict_policy: conflictPolicy,
        match_keys: spec?.defaultMatchKeys ?? ['code', 'email'],
        mappings: defaultMappings,
      });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      setCreateOpen(false);
      setName('');
      setSelectedConfigId(res.data.id);
      push(`Saved sync configuration "${res.data.name}"`);
    },
    onError: (e: any) => push(e.message ?? 'Could not create configuration', 'error'),
  });

  const saveMappings = useMutation({
    mutationFn: () => googleSheetsApi.saveMappings(selectedConfigId, rows),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets', 'mappings', selectedConfigId] });
      qc.invalidateQueries({ queryKey: ['google-sheets', 'configurations'] });
      push('Field-level mappings and source-of-truth rules saved');
    },
    onError: (e: any) => push(e.message ?? 'Could not save mappings', 'error'),
  });

  const deleteConfig = useMutation({
    mutationFn: (id: string) => googleSheetsApi.deleteConfiguration(id),
    onSuccess: () => {
      setSelectedConfigId('');
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Sync configuration deleted');
    },
    onError: (e: any) => push(e.message ?? 'Delete failed', 'error'),
  });

  return (
    <div className="space-y-4">
      <div className="card card-pad flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-[15px] flex items-center gap-2">
            <SlidersHorizontal size={16} /> Reusable Field Mapping &amp; Source-of-Truth Studio
          </div>
          <div className="text-[12.5px] muted">
            Configure column-to-field mappings, duplicate match keys, and per-field authority (FLO360 vs Google Sheets vs Configurable).
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
          <Plus size={14} /> New Sync Configuration
        </button>
      </div>

      {isLoading ? (
        <Spinner label="Loading configurations" />
      ) : configs.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No saved sync configurations yet"
            body="Create a reusable sync configuration linking a Google Spreadsheet worksheet to a FLO360 business entity with field-level authority rules."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> Create First Configuration
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="card lg:col-span-4 overflow-hidden">
            <div className="px-4 py-3 font-semibold text-[13.5px]" style={{ borderBottom: '1px solid var(--line)' }}>
              Saved Configurations ({configs.length})
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              {configs.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setSelectedConfigId(c.id)}
                  className="px-4 py-3 cursor-pointer flex items-start justify-between gap-2 transition-colors"
                  style={{ background: selectedConfigId === c.id ? 'var(--surface-3)' : 'transparent' }}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[13.5px] truncate">{c.name}</div>
                    <div className="text-[11.5px] muted truncate">
                      {c.entity_type} · {c.spreadsheet_title} → {c.worksheet_title}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      <span className="badge">{c.direction}</span>
                      <span className="badge badge-info">{c.conflict_policy}</span>
                      <span className="badge">{c.mapping_count} fields</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm shrink-0"
                    title="Delete configuration"
                    onClick={(e) => { e.stopPropagation(); deleteConfig.mutate(c.id); }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="card lg:col-span-8 overflow-hidden">
            {selectedConfig ? (
              <>
                <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div>
                    <div className="font-semibold text-[14.5px]">{selectedConfig.name}</div>
                    <div className="text-[12px] muted">
                      Policy: {selectedConfig.approval_policy} · Conflict: {selectedConfig.conflict_policy} · Match Keys: {(selectedConfig.match_keys ?? []).join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={saveMappings.isPending}
                    onClick={() => saveMappings.mutate()}
                  >
                    <Save size={13} /> {saveMappings.isPending ? 'Saving…' : 'Save Field Mappings'}
                  </button>
                </div>

                {loadingMap ? (
                  <Spinner label="Loading field mappings" />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12.5px]">
                      <thead>
                        <tr style={{ background: 'var(--surface-3)', borderBottom: '1px solid var(--line)' }}>
                          <th className="py-2.5 px-3">FLO360 Field</th>
                          <th className="py-2.5 px-3">Google Sheet Column</th>
                          <th className="py-2.5 px-3">Direction</th>
                          <th className="py-2.5 px-3">Source of Truth</th>
                          <th className="py-2.5 px-3">Key</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, idx) => (
                          <tr key={r.flo360_field} style={{ borderBottom: '1px solid var(--line)' }}>
                            <td className="py-2 px-3">
                              <div className="font-medium flex items-center gap-1.5">
                                {r.field_label ?? r.flo360_field}
                                {r.is_required ? <span style={{ color: 'var(--danger)' }}>*</span> : null}
                                {r.is_sensitive ? <span className="badge badge-warning text-[10px]">Sensitive</span> : null}
                              </div>
                              <div className="text-[11px] mono muted">{r.flo360_field} ({r.data_type})</div>
                            </td>
                            <td className="py-2 px-3">
                              <input
                                className="input"
                                style={{ height: 32, fontSize: 12 }}
                                value={r.sheet_column}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setRows((prev) => prev.map((it, i) => (i === idx ? { ...it, sheet_column: v } : it)));
                                }}
                              />
                            </td>
                            <td className="py-2 px-3">
                              <select
                                className="select"
                                style={{ height: 32, fontSize: 12 }}
                                value={r.sync_direction}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setRows((prev) => prev.map((it, i) => (i === idx ? { ...it, sync_direction: v } : it)));
                                }}
                              >
                                <option value="two_way">Two-Way</option>
                                <option value="import">Import Only</option>
                                <option value="export">Export Only</option>
                              </select>
                            </td>
                            <td className="py-2 px-3">
                              <select
                                className="select"
                                style={{ height: 32, fontSize: 12 }}
                                value={r.source_of_truth}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setRows((prev) => prev.map((it, i) => (i === idx ? { ...it, source_of_truth: v } : it)));
                                }}
                              >
                                <option value="flo360">FLO360</option>
                                <option value="configurable">Configurable</option>
                                <option value="sheets">Google Sheets</option>
                              </select>
                            </td>
                            <td className="py-2 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(r.is_key_field)}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setRows((prev) => prev.map((it, i) => (i === idx ? { ...it, is_key_field: checked } : it)));
                                }}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      <Modal
        open={createOpen}
        title="New Reusable Sync Configuration"
        onClose={() => setCreateOpen(false)}
        width={560}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!name.trim() || !spreadsheetId.trim() || !worksheetTitle.trim() || createConfig.isPending}
              onClick={() => createConfig.mutate()}
            >
              {createConfig.isPending ? 'Saving…' : 'Create Configuration'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="label">Configuration Name</label>
            <input className="input" placeholder="e.g., Enterprise Leads Two-Way Sync" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">FLO360 Entity</label>
              <select className="select" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
                {entities.map((e) => (
                  <option key={e.key} value={e.key}>{e.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Direction</label>
              <select className="select" value={direction} onChange={(e) => setDirection(e.target.value as any)}>
                <option value="two_way">Two-Way Sync</option>
                <option value="import">Import Only (Sheets → FLO360)</option>
                <option value="export">Export Only (FLO360 → Sheets)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">Spreadsheet</label>
            {spreadsheets.length > 0 ? (
              <select
                className="select"
                value={spreadsheetId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSpreadsheetId(id);
                  const found = spreadsheets.find((s) => s.spreadsheet_id === id);
                  setSpreadsheetTitle(found?.title ?? id);
                }}
              >
                <option value="">Select discovered spreadsheet…</option>
                {spreadsheets.map((s) => (
                  <option key={s.spreadsheet_id} value={s.spreadsheet_id}>{s.title}</option>
                ))}
              </select>
            ) : (
              <input
                className="input"
                placeholder="Paste Google Spreadsheet ID"
                value={spreadsheetId}
                onChange={(e) => { setSpreadsheetId(e.target.value); setSpreadsheetTitle(e.target.value); }}
              />
            )}
          </div>
          <div>
            <label className="label">Worksheet Name</label>
            <input className="input" value={worksheetTitle} onChange={(e) => setWorksheetTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Approval Policy</label>
              <select className="select" value={approvalPolicy} onChange={(e) => setApprovalPolicy(e.target.value)}>
                <option value="updates_and_sensitive">Updates &amp; sensitive</option>
                <option value="always_require">Always require approval</option>
                <option value="sensitive_only">Sensitive fields only</option>
                <option value="auto_low_risk">Auto-approve low-risk</option>
              </select>
            </div>
            <div>
              <label className="label">Conflict Policy</label>
              <select className="select" value={conflictPolicy} onChange={(e) => setConflictPolicy(e.target.value)}>
                <option value="field_level">Field-level source of truth</option>
                <option value="manual">Manual resolution</option>
                <option value="flo360_wins">FLO360 wins</option>
                <option value="sheets_wins">Google Sheets wins</option>
              </select>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* =====================================================================
   SYNC SCHEDULES
   ===================================================================== */
export function GoogleSchedulesSection() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [open, setOpen] = useState(false);
  const [configurationId, setConfigurationId] = useState('');
  const [direction, setDirection] = useState<'import' | 'export' | 'two_way'>('two_way');
  const [frequency, setFrequency] = useState<'manual' | 'hourly' | 'daily' | 'weekly' | 'custom'>('daily');
  const [intervalMinutes, setIntervalMinutes] = useState(1440);
  const [cronExpression, setCronExpression] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [notifyOnFailure, setNotifyOnFailure] = useState(true);

  const { data: schedRes, isLoading } = useQuery({
    queryKey: ['google-sheets', 'schedules'],
    queryFn: () => googleSheetsApi.schedules(),
  });
  const { data: configsRes } = useQuery({
    queryKey: ['google-sheets', 'configurations'],
    queryFn: () => googleSheetsApi.configurations(),
  });

  const schedules = schedRes?.data ?? [];
  const configs = configsRes?.data ?? [];

  const createSched = useMutation({
    mutationFn: () =>
      googleSheetsApi.createSchedule({
        configuration_id: configurationId,
        direction,
        frequency,
        interval_minutes: frequency === 'hourly' ? 60 : frequency === 'daily' ? 1440 : frequency === 'weekly' ? 10080 : intervalMinutes,
        cron_expression: frequency === 'custom' ? cronExpression : null,
        timezone,
        notify_on_failure: notifyOnFailure,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      setOpen(false);
      push('Sync schedule created');
    },
    onError: (e: any) => push(e.message ?? 'Could not create schedule', 'error'),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => googleSheetsApi.updateSchedule(id, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Schedule updated');
    },
    onError: (e: any) => push(e.message ?? 'Update failed', 'error'),
  });

  const removeSched = useMutation({
    mutationFn: (id: string) => googleSheetsApi.deleteSchedule(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['google-sheets'] });
      push('Schedule deleted');
    },
  });

  return (
    <div className="space-y-4">
      <div className="card card-pad flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-[15px] flex items-center gap-2">
            <Clock size={16} /> Scheduled Synchronization
          </div>
          <div className="text-[12.5px] muted">
            Configure separate import, export, or two-way background jobs with timezone support, pause/resume controls, and failure alerts.
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)} disabled={configs.length === 0}>
          <Plus size={14} /> New Sync Schedule
        </button>
      </div>

      <div className="card overflow-hidden">
        {isLoading ? (
          <Spinner label="Loading sync schedules" />
        ) : schedules.length === 0 ? (
          <EmptyState
            title="No scheduled sync jobs"
            body={
              configs.length === 0
                ? 'First create a reusable sync configuration in Field Mapping, then attach an hourly, daily, weekly, or custom schedule.'
                : 'Add a background schedule to automate exports, imports, or two-way syncs.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr style={{ background: 'var(--surface-3)', borderBottom: '1px solid var(--line)' }}>
                  <th className="py-2.5 px-4">Configuration</th>
                  <th className="py-2.5 px-4">Direction</th>
                  <th className="py-2.5 px-4">Cadence &amp; Timezone</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Last Run / Next Run</th>
                  <th className="py-2.5 px-4 text-right">Controls</th>
                </tr>
              </thead>
              <tbody>
                {schedules.map((s) => (
                  <tr key={s.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="py-3 px-4">
                      <div className="font-semibold">{s.config_name}</div>
                      <div className="text-[11.5px] muted">{s.entity_type} · {s.spreadsheet_title} → {s.worksheet_title}</div>
                    </td>
                    <td className="py-3 px-4"><span className="badge">{s.direction}</span></td>
                    <td className="py-3 px-4">
                      <div className="font-medium capitalize">{s.frequency}{s.cron_expression ? ` (${s.cron_expression})` : ''}</div>
                      <div className="text-[11.5px] muted">{s.timezone} · Alert on failure: {s.notify_on_failure ? 'Yes' : 'No'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <Badge value={s.status === 'active' ? 'active' : s.status === 'paused' ? 'paused' : 'inactive'} label={s.status} />
                      {s.consecutive_failures > 0 ? (
                        <div className="text-[11px] mt-1" style={{ color: 'var(--danger)' }}>{s.consecutive_failures} consecutive failure(s)</div>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 text-[12px]">
                      <div>Last: {s.last_run_at ? `${fmtDateTime(s.last_run_at)} (${s.last_run_status})` : 'Never'}</div>
                      <div className="muted">Next: {s.next_run_at ? fmtDateTime(s.next_run_at) : 'Paused / Manual'}</div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {s.status === 'active' ? (
                          <button type="button" className="btn btn-sm" onClick={() => updateStatus.mutate({ id: s.id, status: 'paused' })}>
                            <Pause size={12} /> Pause
                          </button>
                        ) : (
                          <button type="button" className="btn btn-sm" onClick={() => updateStatus.mutate({ id: s.id, status: 'active' })}>
                            <Play size={12} /> Resume
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm"
                          onClick={() => removeSched.mutate(s.id)}
                          title="Delete schedule"
                        >
                          <Trash2 size={13} />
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

      <Modal
        open={open}
        title="Create Scheduled Synchronization"
        onClose={() => setOpen(false)}
        width={520}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!configurationId || createSched.isPending}
              onClick={() => createSched.mutate()}
            >
              {createSched.isPending ? 'Saving…' : 'Create Schedule'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="label">Sync Configuration</label>
            <select className="select" value={configurationId} onChange={(e) => setConfigurationId(e.target.value)}>
              <option value="">Select configuration…</option>
              {configs.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.entity_type})</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Schedule Direction</label>
              <select className="select" value={direction} onChange={(e) => setDirection(e.target.value as any)}>
                <option value="two_way">Two-Way Sync</option>
                <option value="import">Import Only</option>
                <option value="export">Export Only</option>
              </select>
            </div>
            <div>
              <label className="label">Frequency</label>
              <select className="select" value={frequency} onChange={(e) => setFrequency(e.target.value as any)}>
                <option value="hourly">Hourly</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="custom">Custom Interval / Cron</option>
                <option value="manual">Manual Only</option>
              </select>
            </div>
          </div>
          {frequency === 'custom' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Interval (Minutes)</label>
                <input
                  className="input"
                  type="number"
                  min={15}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="label">Cron Expression (Optional)</label>
                <input className="input mono" placeholder="0 */4 * * *" value={cronExpression} onChange={(e) => setCronExpression(e.target.value)} />
              </div>
            </div>
          ) : null}
          <div>
            <label className="label">Timezone</label>
            <select className="select" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="UTC">UTC</option>
              <option value="America/New_York">America/New_York (EST)</option>
              <option value="Europe/London">Europe/London (GMT)</option>
              <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
            </select>
          </div>
          <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
            <input type="checkbox" checked={notifyOnFailure} onChange={(e) => setNotifyOnFailure(e.target.checked)} />
            Send workspace notifications on scheduled sync failure
          </label>
        </div>
      </Modal>
    </div>
  );
}
