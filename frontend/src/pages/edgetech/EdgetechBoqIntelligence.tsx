import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, CheckCircle2, Cpu, FileSpreadsheet, Fingerprint, GitCompare,
  Lock, ShieldAlert, SlidersHorizontal, Upload, XCircle,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { statusBadgeTone, toneBadgeClass } from '@/lib/edgetech';

export default function EdgetechBoqIntelligence() {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<'alerts' | 'upload' | 'library' | 'config'>('alerts');
  const [selectedMatch, setSelectedMatch] = useState<any | null>(null);
  const [decision, setDecision] = useState('confirmed_duplicate');
  const [remarks, setRemarks] = useState('');

  // Upload state
  const [fileName, setFileName] = useState('New_Tender_BOQ.xlsx');
  const [fileType, setFileType] = useState('xlsx');
  const [fileBase64, setFileBase64] = useState<string | null>(null);
  const [rawText, setRawText] = useState(
    'Drawing No: DWG-ABC-2026-01\nLocation: Pune\nEnd Customer: Not Disclosed\n4 Air Handling Units 5,000 CFM 75 mm WC 15 HP motor Tag AHU-01 GI',
  );
  const [drawingNo, setDrawingNo] = useState('DWG-ABC-2026-01');
  const [location, setLocation] = useState('Pune');
  const [projectName, setProjectName] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [uploadResult, setUploadResult] = useState<any | null>(null);

  const { data: meta } = useQuery({ queryKey: ['edg-meta'], queryFn: () => api<{ data: any }>('/edgetech/meta') });
  const { data: dupsData, isLoading: dupsLoading } = useQuery({
    queryKey: ['edg-duplicates'],
    queryFn: () => api<{ data: any[] }>('/edgetech/duplicates'),
  });
  const { data: boqsData, isLoading: boqsLoading } = useQuery({
    queryKey: ['edg-boqs'],
    queryFn: () => api<{ data: any[] }>('/edgetech/boqs'),
  });
  const { data: cfgData } = useQuery({
    queryKey: ['edg-boq-config'],
    queryFn: () => api<{ data: any }>('/edgetech/boqs/config'),
  });

  const [weightsDraft, setWeightsDraft] = useState<Record<string, number> | null>(null);

  const uploadMut = useMutation({
    mutationFn: (payload: any) => api<{ data: any }>('/edgetech/boqs/upload', { method: 'POST', body: payload }),
    onSuccess: (res) => {
      setUploadResult(res.data);
      qc.invalidateQueries({ queryKey: ['edg-boqs'] });
      qc.invalidateQueries({ queryKey: ['edg-duplicates'] });
      qc.invalidateQueries({ queryKey: ['edgetech-dashboard'] });
      const found = res.data.matches?.length ?? 0;
      toast.push(
        found > 0 ? `Potential Duplicate Alert (${found} match)` : 'BOQ processed & fingerprinted',
        found > 0 ? 'info' : 'success',
      );
    },
    onError: (err: any) => toast.push(err.message, 'error'),
  });

  const reviewMut = useMutation({
    mutationFn: ({ id, decision: dec, remarks: rem }: { id: string; decision: string; remarks: string }) =>
      api(`/edgetech/duplicates/${id}/review`, { method: 'POST', body: { decision: dec, remarks: rem } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-duplicates'] });
      qc.invalidateQueries({ queryKey: ['edg-boqs'] });
      qc.invalidateQueries({ queryKey: ['edg-projects'] });
      qc.invalidateQueries({ queryKey: ['edgetech-dashboard'] });
      setSelectedMatch(null);
      setRemarks('');
      toast.push('Verification decision logged with audit trail', 'success');
    },
    onError: (err: any) => toast.push(err.message, 'error'),
  });

  const saveConfigMut = useMutation({
    mutationFn: (weights: Record<string, number>) =>
      api('/edgetech/boqs/config', { method: 'PUT', body: { weights } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['edg-boq-config'] });
      toast.push('Matching weights saved', 'success');
    },
    onError: (err: any) => toast.push(err.message, 'error'),
  });

  const onFilePick = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const ext = file.name.split('.').pop()?.toLowerCase() ?? 'xlsx';
    setFileType(ext);
    const reader = new FileReader();
    reader.onload = () => setFileBase64(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const dups = dupsData?.data ?? [];
  const boqs = boqsData?.data ?? [];
  const zones = meta?.data?.zones ?? [];
  const weights = weightsDraft ?? cfgData?.data?.weights ?? {};
  const weightSum = Object.values(weights).reduce((s: number, v: any) => s + Number(v || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Cpu size={20} style={{ color: 'var(--brand)' }} />
            AI BOQ Intelligence & Duplicate Detection
          </h1>
          <p className="text-[13px] muted mt-0.5">
            3-layer fingerprinting (File · Content · Technical) with 11-parameter cross-zone duplicate detection
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'alerts', label: `Duplicate Alerts (${dups.length})`, icon: <ShieldAlert size={14} /> },
            { id: 'upload', label: 'Upload & Analyze BOQ', icon: <Upload size={14} /> },
            { id: 'library', label: `BOQ Library (${boqs.length})`, icon: <FileSpreadsheet size={14} /> },
            { id: 'config', label: 'AI Weights', icon: <SlidersHorizontal size={14} /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`btn btn-sm ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* DUPLICATE ALERTS TAB */}
      {tab === 'alerts' ? (
        dupsLoading ? <Spinner label="Scanning cross-zone alerts…" /> : (
          <div className="space-y-4">
            {dups.length === 0 ? (
              <div className="card p-10 text-center muted">No potential duplicate BOQs detected yet.</div>
            ) : dups.map((dm) => (
              <div key={dm.id} className="card p-5 border-l-4" style={{ borderLeftColor: dm.similarity_score >= 90 ? 'var(--danger)' : dm.similarity_score >= 75 ? 'var(--warning)' : 'var(--brand)' }}>
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: dm.similarity_score >= 90 ? 'var(--danger)' : 'var(--warning)' }}>
                        {dm.cross_zone ? 'Cross-Zone Project Match Detected' : 'Duplicate BOQ Alert'}
                      </span>
                      <span className={toneBadgeClass(statusBadgeTone(dm.status))}>{dm.status.replace(/_/g, ' ')}</span>
                      <span className={toneBadgeClass(dm.evidence_strength === 'strong' ? 'info' : 'neutral')}>
                        {dm.evidence_strength} evidence
                      </span>
                    </div>
                    <h2 className="text-[16px] font-bold">
                      {dm.source_boq_no} ({dm.source_file_name}) ↔ {dm.candidate_project_code ?? dm.candidate_boq_no} ({dm.candidate_project_name ?? 'Historical BOQ'})
                    </h2>
                    <p className="text-[13px] mt-1.5" style={{ color: 'var(--ink-soft)' }}>
                      {dm.ai_explanation}
                    </p>
                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
                      <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                        <div className="muted text-[10.5px] uppercase">Existing Owner</div>
                        <div className="font-semibold mt-0.5">{dm.candidate_owner_name ?? 'Unassigned'}</div>
                      </div>
                      <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                        <div className="muted text-[10.5px] uppercase">Zones</div>
                        <div className="font-semibold mt-0.5">{dm.candidate_zone_name ?? '—'} ↔ {dm.source_zone_name ?? '—'}</div>
                      </div>
                      <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                        <div className="muted text-[10.5px] uppercase">Existing Status</div>
                        <div className="font-semibold mt-0.5">{dm.candidate_project_status ?? 'Active'}</div>
                      </div>
                      <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                        <div className="muted text-[10.5px] uppercase">Commercial Access</div>
                        <div className="font-semibold mt-0.5 flex items-center gap-1"><Lock size={11} /> Restricted</div>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {(dm.matching_evidence ?? []).slice(0, 6).map((e: string, idx: number) => (
                        <span key={idx} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
                          <CheckCircle2 size={11} /> {e}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0">
                    <div className="text-right">
                      <div className="text-[11px] uppercase tracking-wider muted">Similarity Score</div>
                      <div className="text-4xl font-extrabold font-mono" style={{ color: dm.similarity_score >= 90 ? 'var(--danger)' : 'var(--warning)' }}>
                        {dm.similarity_score}%
                      </div>
                      <div className="text-[11px] font-medium" style={{ color: 'var(--ink-soft)' }}>
                        {dm.similarity_score >= 90 ? 'Hold quotation' : dm.similarity_score >= 75 ? 'Manager review' : 'For review'}
                      </div>
                    </div>
                    <button
                      onClick={() => { setSelectedMatch(dm); setDecision('confirmed_duplicate'); setRemarks(dm.review_remarks || ''); }}
                      className="btn btn-primary btn-sm"
                    >
                      <GitCompare size={14} /> Side-by-Side Review
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* UPLOAD & ANALYZE TAB */}
      {tab === 'upload' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="card p-5 lg:col-span-7 space-y-4">
            <h2 className="text-[15px] font-bold">Upload BOQ / RFQ for AI Extraction & Check</h2>
            <p className="text-[12.5px] muted">
              Supports Excel (XLS, XLSX), CSV, PDF, Word, and pasted technical schedules. Every BOQ generates File, Content, and Technical fingerprints and scans all historical BOQs across every sales zone.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[12px] font-medium">Attach BOQ File (optional)</span>
                <input type="file" accept=".xlsx,.xls,.csv,.pdf,.doc,.docx,.txt" onChange={(e) => onFilePick(e.target.files?.[0])} className="input mt-1 text-[12px]" />
              </label>
              <label className="block">
                <span className="text-[12px] font-medium">Submitting Sales Zone</span>
                <select className="input mt-1" value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                  <option value="">Select Zone…</option>
                  {zones.map((z: any) => <option key={z.id} value={z.id}>{z.name}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-[12px] font-medium">Drawing Reference No.</span>
                <input className="input mt-1" value={drawingNo} onChange={(e) => setDrawingNo(e.target.value)} placeholder="e.g. DWG-ABC-2026-01" />
              </label>
              <label className="block">
                <span className="text-[12px] font-medium">Project Location</span>
                <input className="input mt-1" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Pune" />
              </label>
              <label className="block sm:col-span-2">
                <span className="text-[12px] font-medium">Project Name (leave blank if confidential / undisclosed)</span>
                <input className="input mt-1" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="Optional — technical matching runs even without name" />
              </label>
            </div>
            <label className="block">
              <span className="text-[12px] font-medium">Technical Specification / BOQ Text (extracted or pasted)</span>
              <textarea className="input mt-1 font-mono text-[12px]" rows={5} value={rawText} onChange={(e) => setRawText(e.target.value)} />
            </label>
            <button
              className="btn btn-primary"
              disabled={uploadMut.isPending}
              onClick={() => uploadMut.mutate({
                file_name: fileName, file_type: fileType, file_base64: fileBase64,
                raw_text: rawText, drawing_no: drawingNo, location,
                project_name: projectName || undefined, zone_id: zoneId || undefined,
              })}
            >
              <Cpu size={15} /> {uploadMut.isPending ? 'Analyzing & Checking Duplicates…' : 'Run AI Extraction & Duplicate Check'}
            </button>
          </div>

          <div className="card p-5 lg:col-span-5">
            <h2 className="text-[15px] font-bold mb-3">Latest Analysis Result</h2>
            {!uploadResult ? (
              <div className="text-[13px] muted py-10 text-center">
                Upload a BOQ or click <strong>Run AI Extraction</strong> to inspect generated fingerprints and cross-zone duplicate matches.
              </div>
            ) : (
              <div className="space-y-3 text-[12.5px]">
                <div className="flex items-center justify-between">
                  <span className="font-bold">{uploadResult.boq?.boq_no}</span>
                  <span className={toneBadgeClass(statusBadgeTone(uploadResult.boq?.status))}>{uploadResult.boq?.status?.replace(/_/g, ' ')}</span>
                </div>
                <div className="space-y-1.5 font-mono text-[10.5px] p-3 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                  <div><Fingerprint size={11} className="inline mr-1" /><strong>File:</strong> {uploadResult.boq?.file_hash?.slice(0, 24)}…</div>
                  <div><Fingerprint size={11} className="inline mr-1" /><strong>Content:</strong> {uploadResult.boq?.content_hash?.slice(0, 24)}…</div>
                  <div><Fingerprint size={11} className="inline mr-1" /><strong>Technical:</strong> {uploadResult.boq?.technical_hash?.slice(0, 24)}…</div>
                </div>
                <div>
                  <div className="font-semibold mb-1">Extracted Line Items ({uploadResult.items?.length ?? 0})</div>
                  {(uploadResult.items ?? []).map((it: any, idx: number) => (
                    <div key={idx} className="p-2 rounded border mb-1.5" style={{ borderColor: 'var(--line)' }}>
                      <div className="font-semibold">{it.quantity}× {it.standardized_type} {it.tag_no ? `(${it.tag_no})` : ''}</div>
                      <div className="muted text-[11px]">{it.capacity_cfm ? `${it.capacity_cfm} CFM` : ''} {it.static_pressure_mmwc ? `· ${it.static_pressure_mmwc} mm WC` : ''} {it.motor_hp ? `· ${it.motor_hp} HP` : ''}</div>
                    </div>
                  ))}
                </div>
                {(uploadResult.matches?.length ?? 0) > 0 ? (
                  <div className="p-3 rounded-xl" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
                    <div className="font-bold flex items-center gap-1.5"><AlertTriangle size={14} /> {uploadResult.matches.length} Potential Duplicate(s) Found!</div>
                    <button onClick={() => setTab('alerts')} className="mt-2 btn btn-sm btn-primary">Review Alerts →</button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
                    No duplicate matches ≥ 50% similarity detected.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* BOQ LIBRARY & REVISIONS TAB */}
      {tab === 'library' ? (
        boqsLoading ? <Spinner label="Loading BOQ library…" /> : (
          <div className="card overflow-x-auto">
            <table className="table w-full text-[13px]">
              <thead>
                <tr>
                  <th>BOQ No.</th>
                  <th>Rev</th>
                  <th>File</th>
                  <th>Zone</th>
                  <th>Drawing / Location</th>
                  <th>Technical Hash</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {boqs.map((b) => (
                  <tr key={b.id}>
                    <td className="font-mono font-semibold">{b.boq_no}</td>
                    <td><span className={toneBadgeClass(b.is_current ? 'info' : 'neutral')}>{b.revision}{b.is_current ? ' · Current' : ''}</span></td>
                    <td>
                      <div className="font-medium">{b.file_name}</div>
                      <div className="text-[11px] muted">{b.project_code ?? 'Unlinked'} · {b.uploaded_by_name}</div>
                    </td>
                    <td>{b.zone_name ?? '—'}</td>
                    <td>
                      <div>{b.drawing_no ?? '—'}</div>
                      <div className="text-[11px] muted">{b.location_extracted ?? 'Undisclosed'}</div>
                    </td>
                    <td className="font-mono text-[11px] muted">{b.technical_hash?.slice(0, 14)}…</td>
                    <td><span className={toneBadgeClass(statusBadgeTone(b.status))}>{b.status.replace(/_/g, ' ')}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {/* AI CONFIGURATION TAB */}
      {tab === 'config' ? (
        <div className="card p-5 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-bold">Configurable 11-Parameter Duplicate Matching Weights</h2>
              <p className="text-[12px] muted">Total weight must equal 100%. Currently: <strong>{weightSum}%</strong></p>
            </div>
            <button
              className="btn btn-primary btn-sm"
              disabled={Math.abs(weightSum - 100) > 1 || saveConfigMut.isPending}
              onClick={() => saveConfigMut.mutate(weights)}
            >
              Save Weights
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(weights).map(([k, v]) => (
              <label key={k} className="p-3 rounded-xl flex items-center justify-between gap-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                <span className="text-[12.5px] font-medium capitalize">{k.replace(/_/g, ' ')}</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  className="input w-20 text-right font-mono"
                  value={Number(v)}
                  onChange={(e) => setWeightsDraft({ ...weights, [k]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <div>
            <h3 className="text-[13px] font-bold mb-2">Terminology Normalization Dictionary</h3>
            <div className="flex flex-wrap gap-2">
              {(cfgData?.data?.terminology ?? []).map((r: any, idx: number) => (
                <span key={idx} className="px-2.5 py-1 rounded-lg text-[11.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                  <strong>{r.uploaded}</strong> → {r.standardized}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* SIDE-BY-SIDE COMPARISON & VERIFICATION MODAL */}
      <Modal
        open={Boolean(selectedMatch)}
        onClose={() => setSelectedMatch(null)}
        title={selectedMatch ? `BOQ Comparison · ${selectedMatch.candidate_boq_no} vs ${selectedMatch.source_boq_no}` : ''}
      >
        {selectedMatch ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
              <div>
                <div className="text-[12px] font-semibold">{selectedMatch.candidate_project_code} · {selectedMatch.candidate_project_name}</div>
                <div className="text-[11px] muted">Owner: {selectedMatch.candidate_owner_name} ({selectedMatch.candidate_zone_name})</div>
              </div>
              <div className="text-2xl font-extrabold font-mono" style={{ color: selectedMatch.similarity_score >= 90 ? 'var(--danger)' : 'var(--warning)' }}>
                {selectedMatch.similarity_score}%
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="table w-full text-[12.5px]">
                <thead>
                  <tr>
                    <th>Parameter</th>
                    <th>Existing ({selectedMatch.candidate_boq_no})</th>
                    <th>New ({selectedMatch.source_boq_no})</th>
                    <th>Match</th>
                  </tr>
                </thead>
                <tbody>
                  {(selectedMatch.line_item_diff?.rows ?? []).map((r: any, idx: number) => (
                    <tr key={idx}>
                      <td className="font-semibold">{r.parameter}</td>
                      <td>{r.existing}</td>
                      <td>{r.incoming}</td>
                      <td>
                        <span className={toneBadgeClass(r.status === 'match' ? 'success' : r.status === 'changed' ? 'warning' : 'neutral')}>
                          {r.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedMatch.conflicting_evidence?.length || selectedMatch.missing_info?.length ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11.5px]">
                <div className="p-2.5 rounded-lg" style={{ background: 'var(--warning-soft)' }}>
                  <div className="font-bold mb-1">Missing Information (not penalized)</div>
                  {(selectedMatch.missing_info ?? []).map((m: string, i: number) => <div key={i}>• {m}</div>)}
                </div>
                <div className="p-2.5 rounded-lg" style={{ background: 'var(--danger-soft)' }}>
                  <div className="font-bold mb-1">Conflicting Evidence</div>
                  {(selectedMatch.conflicting_evidence ?? []).length
                    ? selectedMatch.conflicting_evidence.map((c: string, i: number) => <div key={i}>• {c}</div>)
                    : <div>None flagged</div>}
                </div>
              </div>
            ) : null}

            <div className="pt-2 border-t space-y-3" style={{ borderColor: 'var(--line)' }}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-medium">Manager Verification Decision</span>
                  <select className="input mt-1" value={decision} onChange={(e) => setDecision(e.target.value)}>
                    <option value="confirmed_duplicate">Confirm Duplicate & Link Enquiry</option>
                    <option value="separate_approved">Approve Separate Contractor Quotation</option>
                    <option value="rejected">Reject Match (Approve New Project)</option>
                    <option value="info_requested">Request Additional Information</option>
                    <option value="escalated">Escalate Ownership Dispute to NSH</option>
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="text-[12px] font-medium">Mandatory Decision Remarks *</span>
                <textarea className="input mt-1" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Provide justification for audit history…" />
              </label>
              <div className="flex justify-end gap-2">
                <button className="btn btn-secondary btn-sm" onClick={() => setSelectedMatch(null)}>Cancel</button>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={!remarks.trim() || reviewMut.isPending}
                  onClick={() => reviewMut.mutate({ id: selectedMatch.id, decision, remarks })}
                >
                  {decision === 'rejected' ? <XCircle size={14} /> : <CheckCircle2 size={14} />}
                  Record Decision
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
