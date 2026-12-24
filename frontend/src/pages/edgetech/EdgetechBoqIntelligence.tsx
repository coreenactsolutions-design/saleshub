import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  GitCompare,
  History,
  Settings,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';

const WEIGHT_LABELS: Record<string, string> = {
  drawing_ref: 'Drawing reference',
  equipment_specs: 'Equipment specifications',
  airflow_capacity: 'Airflow capacity',
  static_pressure: 'Static pressure',
  motor_rating: 'Motor rating',
  equipment_qty: 'Equipment quantity',
  equipment_tags: 'Equipment tag numbers',
  line_item_similarity: 'BOQ line-item similarity',
  project_location: 'Project location',
  tender_rfq_ref: 'Tender / RFQ reference',
  customer_project_alias: 'Customer & project aliases',
};

export default function EdgetechBoqIntelligence() {
  const qc = useQueryClient();
  const { push } = useToast();
  const [tab, setTab] = useState<'alerts' | 'upload' | 'library' | 'revisions' | 'config'>('alerts');
  const [selectedMatch, setSelectedMatch] = useState<any>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');

  // Upload state
  const [fileName, setFileName] = useState('Industrial_Project_Requirement.xlsx');
  const [fileFormat, setFileFormat] = useState('xlsx');
  const [fileBase64, setFileBase64] = useState<string | undefined>(undefined);
  const [zoneCode, setZoneCode] = useState('WEST');
  const [projectName, setProjectName] = useState('');
  const [location, setLocation] = useState('Pune');
  const [drawingNo, setDrawingNo] = useState('DWG-HVAC-125');
  const [rawText, setRawText] = useState(
    '4x Air Handling Unit, 5000 CFM, 75 mm WC, 15 HP motor, Tag AHU-01, GI casing\n8x Fire Damper, 5000 CFM, 25 mm WC, 0.5 HP, Tag FCD-01, GI',
  );
  const [parentBoqId, setParentBoqId] = useState('');
  const [revision, setRevision] = useState('R00');
  const [lastResult, setLastResult] = useState<any>(null);

  // Editing line item
  const [editingItem, setEditingItem] = useState<any>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['edgetech-boqs'],
    queryFn: () => api<{ data: { boqs: any[]; matches: any[]; projects: any[] } }>('/edgetech/boqs'),
  });

  const { data: configRes } = useQuery({
    queryKey: ['edgetech-ai-config'],
    queryFn: () => api<{ data: any }>('/edgetech/ai-config'),
  });

  const [draftWeights, setDraftWeights] = useState<Record<string, number> | null>(null);
  const weights = draftWeights ?? configRes?.data?.weights ?? {};
  const weightSum = Object.values(weights).reduce((s: number, v: any) => s + Number(v || 0), 0);

  const uploadMut = useMutation({
    mutationFn: () =>
      api<{ data: any }>('/edgetech/boqs/upload', {
        method: 'POST',
        body: {
          file_name: fileName,
          file_format: fileFormat,
          file_base64: fileBase64,
          raw_text: rawText,
          zone_code: zoneCode,
          project_name: projectName || null,
          project_location: location || null,
          drawing_number: drawingNo || null,
          parent_boq_id: parentBoqId || null,
          revision,
        },
      }),
    onSuccess: (res) => {
      setLastResult(res.data);
      qc.invalidateQueries({ queryKey: ['edgetech-boqs'] });
      qc.invalidateQueries({ queryKey: ['edgetech-dashboards'] });
      push(
        res.data?.matches?.length
          ? `BOQ scanned — ${res.data.matches.length} potential duplicate match(es) detected!`
          : `BOQ ${res.data?.boq?.boq_code} processed and fingerprinted cleanly.`,
      );
      if (res.data?.matches?.length) setTab('alerts');
    },
    onError: (e: any) => push(e.message ?? 'BOQ scan failed', 'error'),
  });

  const reviewMut = useMutation({
    mutationFn: (decision: string) =>
      api(`/edgetech/duplicate-matches/${selectedMatch.id}/review`, {
        method: 'POST',
        body: { decision, remarks: reviewRemarks },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-boqs'] });
      qc.invalidateQueries({ queryKey: ['edgetech-dashboards'] });
      push('Duplicate verification decision recorded with audit trail.');
      setSelectedMatch(null);
      setReviewRemarks('');
    },
    onError: (e: any) => push(e.message ?? 'Decision failed', 'error'),
  });

  const saveItemMut = useMutation({
    mutationFn: () =>
      api(`/edgetech/boqs/line-items/${editingItem.id}`, {
        method: 'PATCH',
        body: {
          equipment_type: editingItem.equipment_type,
          equipment_tag: editingItem.equipment_tag,
          quantity: Number(editingItem.quantity),
          airflow_cfm: editingItem.airflow_cfm ? Number(editingItem.airflow_cfm) : null,
          static_pressure_mmwc: editingItem.static_pressure_mmwc ? Number(editingItem.static_pressure_mmwc) : null,
          motor_rating_hp: editingItem.motor_rating_hp ? Number(editingItem.motor_rating_hp) : null,
          moc: editingItem.moc,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-boqs'] });
      setEditingItem(null);
      push('Extracted technical data updated.');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const saveConfigMut = useMutation({
    mutationFn: () =>
      api('/edgetech/ai-config', {
        method: 'PUT',
        body: {
          weights,
          thresholds: configRes?.data?.thresholds ?? { very_high: 90, high: 75, possible: 50 },
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edgetech-ai-config'] });
      setDraftWeights(null);
      push('AI matching weights updated.');
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const ext = file.name.split('.').pop()?.toLowerCase() || 'xlsx';
    setFileFormat(ext);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setFileBase64(base64);
    };
    reader.readAsDataURL(file);
  };

  if (isLoading) {
    return (
      <div className="p-10 flex items-center justify-center">
        <Spinner label="Loading AI BOQ Intelligence…" />
      </div>
    );
  }

  const boqs = data?.data?.boqs ?? [];
  const matches = data?.data?.matches ?? [];
  const pendingMatches = matches.filter((m) => m.status === 'pending');

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">AI BOQ Intelligence</h1>
          <p className="text-[13px] muted">
            Upload BOQs, extract technical HVAC specs, generate 3-tier fingerprints, and detect cross-zone duplicate projects.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('upload')}>
          <Upload size={14} /> Upload &amp; Analyze BOQ
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--line)' }}>
        {[
          { key: 'alerts', label: `Duplicate Alerts (${pendingMatches.length})`, icon: <ShieldAlert size={14} /> },
          { key: 'upload', label: 'Upload BOQ', icon: <Upload size={14} /> },
          { key: 'library', label: `BOQ Library (${boqs.length})`, icon: <FileSpreadsheet size={14} /> },
          { key: 'revisions', label: 'Revision History', icon: <History size={14} /> },
          { key: 'config', label: 'AI Matching Weights', icon: <Settings size={14} /> },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as any)}
            className={`btn btn-sm ${tab === t.key ? 'btn-primary' : ''}`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: DUPLICATE ALERTS & SIDE-BY-SIDE COMPARISON */}
      {tab === 'alerts' && (
        <div className="space-y-4">
          {matches.length === 0 ? (
            <div className="card empty">No duplicate BOQ matches detected yet. Upload a BOQ to run cross-zone analysis.</div>
          ) : (
            matches.map((m) => (
              <div key={m.id} className="card p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="badge"
                        style={{
                          background: m.severity === 'very_high' ? 'var(--danger-soft)' : m.severity === 'high' ? 'var(--warning-soft)' : 'var(--info-soft)',
                          color: m.severity === 'very_high' ? 'var(--danger)' : m.severity === 'high' ? 'var(--warning)' : 'var(--info)',
                        }}
                      >
                        <AlertTriangle size={12} /> Potential Duplicate BOQ
                      </span>
                      {m.source_zone !== m.matched_zone ? (
                        <span className="badge">Cross-zone: {m.source_zone} ↔ {m.matched_zone}</span>
                      ) : null}
                      <span className="badge">Evidence: {m.evidence_strength}</span>
                      <span className="badge">{m.status.replace(/_/g, ' ')}</span>
                    </div>
                    <h2 className="text-[17px] font-bold">
                      {m.source_boq_code} ({m.source_file_name}) ↔ {m.matched_boq_code} ({m.project_code || 'Unlinked'})
                    </h2>
                    <p className="text-[12.5px] muted max-w-3xl">{m.ai_explanation}</p>
                  </div>
                  <div className="text-left lg:text-right shrink-0">
                    <div className="text-[11px] uppercase tracking-wider muted font-semibold">Technical similarity</div>
                    <div
                      className="text-[36px] font-extrabold leading-none mt-1"
                      style={{ color: m.similarity_score >= 90 ? 'var(--danger)' : m.similarity_score >= 75 ? 'var(--warning)' : 'var(--brand)' }}
                    >
                      {m.similarity_score}%
                    </div>
                    <div className="text-[11px] muted mt-1">
                      {m.similarity_score >= 90 ? 'Hold independent quote' : m.similarity_score >= 75 ? 'Mandatory manager review' : 'Review advised'}
                    </div>
                  </div>
                </div>

                {/* Existing Project Summary + Matching / Changed / Missing */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-[12.5px]">
                  <div className="p-3.5 rounded-xl space-y-1.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                    <div className="text-[11px] uppercase tracking-wider muted font-semibold">Existing Project Details</div>
                    <div><span className="muted">Project ID:</span> <strong>{m.project_code ?? '—'}</strong></div>
                    <div><span className="muted">Project:</span> <strong>{m.project_name ?? 'Confidential'}</strong></div>
                    <div><span className="muted">Assigned to:</span> <strong>{m.primary_owner_name ?? '—'}</strong></div>
                    <div><span className="muted">Zone:</span> <strong>{m.project_zone ?? m.matched_zone}</strong></div>
                    <div><span className="muted">Status:</span> <strong>{m.project_status?.replace(/_/g, ' ') ?? '—'}</strong></div>
                    <div className="text-[11px] muted pt-1">Commercial pricing remains restricted to authorized owners.</div>
                  </div>

                  <div className="p-3.5 rounded-xl space-y-1.5" style={{ background: 'var(--success-soft)', border: '1px solid var(--line)' }}>
                    <div className="text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--success)' }}>Matching Evidence</div>
                    {(m.matching_evidence ?? []).slice(0, 6).map((ev: string) => (
                      <div key={ev} className="flex items-start gap-1.5">
                        <CheckCircle2 size={13} className="shrink-0 mt-0.5" style={{ color: 'var(--success)' }} />
                        <span>{ev}</span>
                      </div>
                    ))}
                  </div>

                  <div className="p-3.5 rounded-xl space-y-1.5" style={{ background: 'var(--warning-soft)', border: '1px solid var(--line)' }}>
                    <div className="text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--warning)' }}>Changes &amp; Missing Info</div>
                    {(m.conflicting_evidence ?? []).map((ev: string) => (
                      <div key={ev} className="font-medium">• Changed: {ev}</div>
                    ))}
                    {(m.missing_evidence ?? []).map((ev: string) => (
                      <div key={ev} className="muted">• Unknown: {ev}</div>
                    ))}
                    <div className="text-[11px] muted pt-1">Missing info is never treated as a mismatch.</div>
                  </div>
                </div>

                {/* Side-by-Side Comparison Table */}
                <div className="overflow-x-auto rounded-xl" style={{ border: '1px solid var(--line)' }}>
                  <table className="w-full text-[12.5px]">
                    <thead>
                      <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                        <th className="text-left px-3.5 py-2 font-semibold">Parameter</th>
                        <th className="text-left px-3.5 py-2 font-semibold">Existing ({m.matched_boq_code})</th>
                        <th className="text-left px-3.5 py-2 font-semibold">New ({m.source_boq_code})</th>
                        <th className="text-left px-3.5 py-2 font-semibold">Comparison</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(m.diff_rows ?? []).map((row: any) => (
                        <tr key={row.parameter} style={{ borderBottom: '1px solid var(--line)' }}>
                          <td className="px-3.5 py-2 font-medium">{row.parameter}</td>
                          <td className="px-3.5 py-2">{row.existingValue}</td>
                          <td className="px-3.5 py-2">{row.newValue}</td>
                          <td className="px-3.5 py-2">
                            <span
                              className="badge"
                              style={{
                                background: row.status === 'match' ? 'var(--success-soft)' : row.status === 'changed' ? 'var(--warning-soft)' : 'var(--surface-3)',
                                color: row.status === 'match' ? 'var(--success)' : row.status === 'changed' ? 'var(--warning)' : 'var(--ink-muted)',
                              }}
                            >
                              {row.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-[12px] muted">
                    {m.reviewer_name ? `Reviewed by ${m.reviewer_name}: "${m.review_remarks}"` : 'Action required: Manager verification before releasing independent quotation.'}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setSelectedMatch(m);
                      setReviewRemarks('');
                    }}
                  >
                    <GitCompare size={14} /> Verify / Decide Match
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: UPLOAD & SCAN BOQ */}
      {tab === 'upload' && (
        <div className="card p-5 space-y-4">
          <div>
            <h2 className="text-[16px] font-bold flex items-center gap-2">
              <Sparkles size={16} style={{ color: 'var(--brand)' }} /> Upload BOQ for AI Extraction &amp; 3-Tier Fingerprinting
            </h2>
            <p className="text-[12.5px] muted mt-0.5">
              Supports Excel (XLS/XLSX), CSV, PDF, Word (DOC/DOCX), scanned images, and pasted equipment schedules. Automatically normalizes CMH→CFM, kW→HP, Pa→mm WC.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="label">Upload BOQ File (optional)</label>
              <input className="input" type="file" accept=".xlsx,.xls,.csv,.pdf,.doc,.docx,.txt,.png,.jpg" onChange={handleFileChange} />
            </div>
            <div>
              <label className="label">File Name</label>
              <input className="input" value={fileName} onChange={(e) => setFileName(e.target.value)} />
            </div>
            <div>
              <label className="label">Sales Zone</label>
              <select className="select" value={zoneCode} onChange={(e) => setZoneCode(e.target.value)}>
                {['NORTH', 'WEST', 'SOUTH', 'EAST', 'CENTRAL'].map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Project Name (leave blank if undisclosed)</label>
              <input className="input" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="e.g. Undisclosed Plant Expansion" />
            </div>
            <div>
              <label className="label">Project Location</label>
              <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div>
              <label className="label">Drawing Number (optional)</label>
              <input className="input" value={drawingNo} onChange={(e) => setDrawingNo(e.target.value)} />
            </div>
            <div>
              <label className="label">Link as Revision Of (optional)</label>
              <select className="select" value={parentBoqId} onChange={(e) => setParentBoqId(e.target.value)}>
                <option value="">New BOQ document</option>
                {boqs.filter((b) => !b.parent_boq_id).map((b) => (
                  <option key={b.id} value={b.id}>{b.boq_code} · {b.file_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Revision</label>
              <select className="select" value={revision} onChange={(e) => setRevision(e.target.value)}>
                {['R00', 'R01', 'R02', 'R03', 'R04'].map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Technical Specification / Equipment Schedule Text (for OCR/text extraction or test scenario)</label>
            <textarea
              className="input min-h-[110px]"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste equipment lines e.g. 4x Air Handling Unit, 5000 CFM, 75 mm WC, 15 HP motor, Tag AHU-01"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11.5px] muted">
              Generates exact file SHA-256, normalized content hash, and unit-normalized technical fingerprint.
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={uploadMut.isPending}
              onClick={() => uploadMut.mutate()}
            >
              {uploadMut.isPending ? 'Extracting & comparing…' : 'Run AI Extraction & Duplicate Check'}
            </button>
          </div>

          {lastResult ? (
            <div className="p-4 rounded-xl text-[12.5px] space-y-1.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
              <div className="font-semibold">Latest Scan: {lastResult.boq?.boq_code} · Status: {lastResult.boq?.processing_status}</div>
              <div>Extracted items: <strong>{lastResult.items?.length ?? 0}</strong> · Max similarity: <strong>{lastResult.max_score ?? 0}%</strong></div>
              <div className="font-mono text-[10.5px] muted truncate">File FP: {lastResult.fingerprints?.fileFingerprint}</div>
              <div className="font-mono text-[10.5px] muted truncate">Content FP: {lastResult.fingerprints?.contentFingerprint}</div>
              <div className="font-mono text-[10.5px] muted truncate">Technical FP: {lastResult.fingerprints?.technicalFingerprint}</div>
            </div>
          ) : null}
        </div>
      )}

      {/* TAB 3: BOQ LIBRARY & LINE ITEM CORRECTION */}
      {tab === 'library' && (
        <div className="space-y-3">
          {boqs.map((b) => (
            <div key={b.id} className="card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[14px]">{b.boq_code}</span>
                    <span className="badge">{b.revision}</span>
                    <span className="badge">{b.zone_code}</span>
                    <span className="badge">{b.processing_status.replace(/_/g, ' ')}</span>
                    {b.is_latest ? <span className="badge" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>Current</span> : null}
                  </div>
                  <div className="text-[12.5px] muted mt-0.5">
                    {b.file_name} · Uploaded by {b.uploaded_by_name} · Project: {b.project_code || 'Unlinked'} · Drawing: {b.drawing_number || 'Not disclosed'}
                  </div>
                </div>
                <div className="text-right font-mono text-[10.5px] muted">
                  <div>File: {String(b.file_fingerprint).slice(0, 12)}…</div>
                  <div>Tech: {String(b.technical_fingerprint).slice(0, 12)}…</div>
                </div>
              </div>

              {(b.line_items ?? []).length > 0 && (
                <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--line)' }}>
                  <table className="w-full text-[12px]">
                    <thead>
                      <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                        <th className="text-left px-3 py-1.5">Tag</th>
                        <th className="text-left px-3 py-1.5">Standardized Equipment</th>
                        <th className="text-left px-3 py-1.5">Qty</th>
                        <th className="text-left px-3 py-1.5">Airflow (CFM)</th>
                        <th className="text-left px-3 py-1.5">Pressure (mmWC)</th>
                        <th className="text-left px-3 py-1.5">Motor (HP)</th>
                        <th className="text-left px-3 py-1.5">MOC</th>
                        <th className="text-right px-3 py-1.5">Edit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.line_items.map((it: any) => (
                        <tr key={it.id} style={{ borderBottom: '1px solid var(--line)' }}>
                          <td className="px-3 py-1.5 font-mono">{it.equipment_tag || '—'}</td>
                          <td className="px-3 py-1.5 font-medium">{it.normalized_type}</td>
                          <td className="px-3 py-1.5">{it.quantity}</td>
                          <td className="px-3 py-1.5">{it.airflow_cfm ?? '—'}</td>
                          <td className="px-3 py-1.5">{it.static_pressure_mmwc ?? '—'}</td>
                          <td className="px-3 py-1.5">{it.motor_rating_hp ?? '—'}</td>
                          <td className="px-3 py-1.5">{it.moc || '—'}</td>
                          <td className="px-3 py-1.5 text-right">
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingItem({ ...it })}>
                              Correct
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: REVISION HISTORY */}
      {tab === 'revisions' && (
        <div className="card p-5 space-y-3">
          <h2 className="font-semibold text-[15px]">BOQ Revision Chain (R00 → Final)</h2>
          <p className="text-[12.5px] muted">Original BOQs are never overwritten; every revision preserves lineage for costing and quote impact reviews.</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-2">
            {boqs
              .filter((b) => b.project_code === 'PRJ-000125' && b.zone_code === 'NORTH')
              .sort((a, b) => a.revision.localeCompare(b.revision))
              .map((rev) => (
                <div
                  key={rev.id}
                  className="p-4 rounded-xl"
                  style={{
                    background: rev.is_latest ? 'var(--brand-soft)' : 'var(--surface-2)',
                    border: `1px solid ${rev.is_latest ? 'var(--brand)' : 'var(--line)'}`,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-[16px]">{rev.revision}</span>
                    {rev.is_latest ? <span className="badge">Current</span> : null}
                  </div>
                  <div className="text-[12.5px] font-semibold mt-1 truncate">{rev.file_name}</div>
                  <div className="text-[11.5px] muted mt-0.5">{rev.boq_code} · {rev.line_items?.length ?? 0} extracted item(s)</div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* TAB 5: AI CONFIGURATION & WEIGHTS */}
      {tab === 'config' && (
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-[15px]">Configurable 11-Parameter Duplicate Detection Weights</h2>
              <p className="text-[12.5px] muted">Weights must total exactly 100%. Algorithm version: {configRes?.data?.algorithm_version}</p>
            </div>
            <span
              className="badge"
              style={{
                background: Math.round(weightSum) === 100 ? 'var(--success-soft)' : 'var(--danger-soft)',
                color: Math.round(weightSum) === 100 ? 'var(--success)' : 'var(--danger)',
              }}
            >
              Total: {weightSum}%
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(WEIGHT_LABELS).map(([k, label]) => (
              <div key={k} className="p-3 rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <label className="label">{label} (%)</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={100}
                  value={weights[k] ?? 0}
                  onChange={(e) => setDraftWeights({ ...weights, [k]: Number(e.target.value) })}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            {draftWeights ? <button type="button" className="btn btn-sm" onClick={() => setDraftWeights(null)}>Reset</button> : null}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={Math.round(weightSum) !== 100 || saveConfigMut.isPending}
              onClick={() => saveConfigMut.mutate()}
            >
              Save Matching Weights
            </button>
          </div>
        </div>
      )}

      {/* Manager Verification Modal */}
      <Modal
        open={Boolean(selectedMatch)}
        title={`Verify Match: ${selectedMatch?.source_boq_code ?? ''} ↔ ${selectedMatch?.matched_boq_code ?? ''}`}
        onClose={() => setSelectedMatch(null)}
        width={520}
      >
        <div className="space-y-4">
          <div className="text-[13px] muted">
            Similarity score: <strong>{selectedMatch?.similarity_score}%</strong> · Evidence strength: <strong>{selectedMatch?.evidence_strength}</strong>.
            Mandatory decision remarks are stored permanently in the audit log.
          </div>
          <div>
            <label className="label">Mandatory verification remarks</label>
            <textarea
              className="input min-h-[90px]"
              value={reviewRemarks}
              onChange={(e) => setReviewRemarks(e.target.value)}
              placeholder="Document why this is confirmed duplicate, rejected, linked, or escalated..."
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[
              { key: 'confirmed_duplicate', label: 'Confirm Duplicate', cls: 'btn-primary' },
              { key: 'merged', label: 'Merge with Project', cls: '' },
              { key: 'linked', label: 'Link Enquiry to Project', cls: '' },
              { key: 'register_separate', label: 'Register Separate Project', cls: '' },
              { key: 'rejected', label: 'Reject Match', cls: '' },
              { key: 'new_approved', label: 'Approve Separate', cls: '' },
              { key: 'info_requested', label: 'Request More Info', cls: '' },
              { key: 'escalated', label: 'Escalate to NSH', cls: '' },
            ].map((act) => (
              <button
                key={act.key}
                type="button"
                className={`btn btn-sm ${act.cls}`}
                disabled={reviewRemarks.trim().length < 3 || reviewMut.isPending}
                onClick={() => reviewMut.mutate(act.key)}
              >
                {act.label}
              </button>
            ))}
          </div>
        </div>
      </Modal>

      {/* Manual Extraction Correction Modal */}
      <Modal
        open={Boolean(editingItem)}
        title="Correct Extracted BOQ Technical Data"
        onClose={() => setEditingItem(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setEditingItem(null)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => saveItemMut.mutate()}>Save Correction</button>
          </>
        }
      >
        {editingItem && (
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Equipment Type</label><input className="input" value={editingItem.equipment_type} onChange={(e) => setEditingItem({ ...editingItem, equipment_type: e.target.value })} /></div>
            <div><label className="label">Tag Number</label><input className="input" value={editingItem.equipment_tag ?? ''} onChange={(e) => setEditingItem({ ...editingItem, equipment_tag: e.target.value })} /></div>
            <div><label className="label">Quantity</label><input className="input" type="number" value={editingItem.quantity} onChange={(e) => setEditingItem({ ...editingItem, quantity: e.target.value })} /></div>
            <div><label className="label">Airflow (CFM)</label><input className="input" type="number" value={editingItem.airflow_cfm ?? ''} onChange={(e) => setEditingItem({ ...editingItem, airflow_cfm: e.target.value })} /></div>
            <div><label className="label">Static Pressure (mmWC)</label><input className="input" type="number" value={editingItem.static_pressure_mmwc ?? ''} onChange={(e) => setEditingItem({ ...editingItem, static_pressure_mmwc: e.target.value })} /></div>
            <div><label className="label">Motor Rating (HP)</label><input className="input" type="number" value={editingItem.motor_rating_hp ?? ''} onChange={(e) => setEditingItem({ ...editingItem, motor_rating_hp: e.target.value })} /></div>
            <div className="col-span-2"><label className="label">Material of Construction (MOC)</label><input className="input" value={editingItem.moc ?? ''} onChange={(e) => setEditingItem({ ...editingItem, moc: e.target.value })} /></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
