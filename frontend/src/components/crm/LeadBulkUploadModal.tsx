import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { api } from '@/lib/api';
import { inr } from '@/lib/format';
import { Modal, useToast } from '@/components/ui/Primitives';

interface LeadFieldDef {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
}

const LEAD_FIELDS: LeadFieldDef[] = [
  { key: 'subject', label: 'Subject', required: true, aliases: ['subject', 'lead subject', 'title', 'opportunity', 'deal', 'enquiry'] },
  { key: 'contact_name', label: 'Contact Name', required: true, aliases: ['contact name', 'contact', 'full name', 'name', 'person'] },
  { key: 'company_name', label: 'Company', aliases: ['company', 'company name', 'organization', 'account', 'firm'] },
  { key: 'email', label: 'Email', aliases: ['email', 'email address', 'work email', 'e-mail'] },
  { key: 'phone', label: 'Phone', aliases: ['phone', 'mobile', 'phone number', 'contact number', 'tel'] },
  { key: 'designation', label: 'Designation', aliases: ['designation', 'role', 'job title', 'position'] },
  { key: 'industry', label: 'Industry', aliases: ['industry', 'sector', 'vertical'] },
  { key: 'source', label: 'Source', aliases: ['source', 'lead source', 'channel', 'origin'] },
  { key: 'estimated_value', label: 'Estimated Value', aliases: ['estimated value', 'value', 'amount', 'deal value', 'budget'] },
  { key: 'product_interest', label: 'Product Interest', aliases: ['product interest', 'products', 'product', 'interest'] },
  { key: 'timeline', label: 'Timeline', aliases: ['timeline', 'timeframe', 'expected timeline'] },
  { key: 'territory', label: 'Territory', aliases: ['territory', 'region', 'state', 'location', 'city'] },
  { key: 'next_follow_up', label: 'Next Follow-up', aliases: ['next follow up', 'follow up', 'followup', 'next follow-up', 'date'] },
  { key: 'owner_email', label: 'Owner Email / Name', aliases: ['owner', 'owner email', 'owner name', 'assigned to', 'assignee'] },
  { key: 'requirement', label: 'Requirement / Notes', aliases: ['requirement', 'notes', 'description', 'comments', 'summary'] },
];

function normHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

function autoMapHeaders(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const normalized = headers.map((h) => ({ raw: h, norm: normHeader(h) }));
  for (const field of LEAD_FIELDS) {
    const exact = normalized.find((h) => h.norm === normHeader(field.key) || field.aliases.includes(h.norm));
    if (exact) {
      mapping[field.key] = exact.raw;
      continue;
    }
    const partial = normalized.find((h) =>
      field.aliases.some((a) => h.norm.includes(a) || a.includes(h.norm)),
    );
    if (partial) mapping[field.key] = partial.raw;
  }
  return mapping;
}

function formatCellDate(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'number' && val > 25569 && val < 80000) {
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

export function downloadLeadExcelTemplate() {
  const sampleRows = [
    {
      Subject: 'CRM Suite Rollout - 120 Seats',
      'Contact Name': 'Rohan Kulkarni',
      Company: 'Veritas Precision Pvt Ltd',
      Email: 'rohan.k@veritasprecision.in',
      Phone: '+91 98201 44510',
      Designation: 'VP Operations',
      Industry: 'Manufacturing',
      Source: 'website',
      'Estimated Value': 850000,
      'Product Interest': 'Flo360 Enterprise, Field Service',
      Timeline: '30_days',
      Territory: 'Maharashtra',
      'Next Follow-up': new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10),
      Requirement: 'Multi-plant sales pipeline + GST billing integration',
    },
    {
      Subject: 'Annual Billing & Portal Upgrade',
      'Contact Name': 'Meera Nair',
      Company: 'Kaveri Health Systems',
      Email: 'meera.nair@kaverihealth.in',
      Phone: '+91 98450 21890',
      Designation: 'Head of IT',
      Industry: 'Healthcare',
      Source: 'referral',
      'Estimated Value': 520000,
      'Product Interest': 'Flo360 Growth',
      Timeline: 'this_quarter',
      Territory: 'Karnataka',
      'Next Follow-up': new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10),
      Requirement: 'Customer self-service portal and automated renewals',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Leads');
  XLSX.writeFile(wb, 'flo360-leads-template.xlsx');
}

export function LeadBulkUploadModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { push } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState<string>('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState<string>('');
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [defaultOwnerId, setDefaultOwnerId] = useState<string>('');
  const [dragActive, setDragActive] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const { data: teamRes } = useQuery({
    queryKey: ['ref', 'team'],
    enabled: open,
    queryFn: () => api<{ data: any[] }>('/team'),
  });
  const team = teamRes?.data ?? [];

  const loadSheet = (wb: XLSX.WorkBook, sheetName: string) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    if (!rows.length) {
      setParseError(`Sheet "${sheetName}" has no data rows.`);
      setHeaders([]);
      setRawRows([]);
      return;
    }
    const cols = Object.keys(rows[0]).filter((c) => !c.startsWith('__EMPTY'));
    setParseError(null);
    setActiveSheet(sheetName);
    setHeaders(cols);
    setRawRows(rows.slice(0, 500));
    setMapping(autoMapHeaders(cols));
  };

  const handleFile = async (file: File) => {
    setParseError(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      if (!wb.SheetNames.length) {
        setParseError('No worksheets found in this file.');
        return;
      }
      setFileName(file.name);
      setWorkbook(wb);
      setSheetNames(wb.SheetNames);
      loadSheet(wb, wb.SheetNames[0]);
    } catch (err: any) {
      setParseError(err?.message ?? 'Could not read Excel file. Make sure it is a valid .xlsx, .xls, or .csv file.');
    }
  };

  const resetFile = () => {
    setFileName('');
    setWorkbook(null);
    setSheetNames([]);
    setActiveSheet('');
    setHeaders([]);
    setRawRows([]);
    setMapping({});
    setParseError(null);
  };

  const mappedRows = useMemo(() => {
    return rawRows.map((raw, idx) => {
      const getVal = (fieldKey: string) => {
        const col = mapping[fieldKey];
        return col ? raw[col] : '';
      };
      const subject = String(getVal('subject') ?? '').trim();
      const contact_name = String(getVal('contact_name') ?? '').trim();
      const company_name = String(getVal('company_name') ?? '').trim();
      const email = String(getVal('email') ?? '').trim();
      const phone = String(getVal('phone') ?? '').trim();
      const designation = String(getVal('designation') ?? '').trim();
      const industry = String(getVal('industry') ?? '').trim();
      const source = String(getVal('source') ?? '').trim() || 'website';
      const estimatedRaw = getVal('estimated_value');
      const estimated_value = Number(String(estimatedRaw ?? 0).replace(/[^0-9.-]/g, '')) || 0;
      const product_interest = String(getVal('product_interest') ?? '').trim();
      const timeline = String(getVal('timeline') ?? '').trim();
      const territory = String(getVal('territory') ?? '').trim();
      const next_follow_up = formatCellDate(getVal('next_follow_up'));
      const owner_email = String(getVal('owner_email') ?? '').trim();
      const requirement = String(getVal('requirement') ?? '').trim();

      const valid = Boolean(subject && contact_name);
      return {
        _rowNum: idx + 1,
        _valid: valid,
        subject,
        contact_name,
        company_name,
        email,
        phone,
        designation,
        industry,
        source,
        estimated_value,
        product_interest,
        timeline,
        territory,
        next_follow_up,
        owner_email,
        requirement,
      };
    });
  }, [rawRows, mapping]);

  const validRows = useMemo(() => mappedRows.filter((r) => r._valid), [mappedRows]);
  const invalidCount = mappedRows.length - validRows.length;

  const upload = useMutation({
    mutationFn: () =>
      api<{ data: { inserted: number; skipped: number } }>('/leads/bulk', {
        method: 'POST',
        body: {
          rows: validRows.map(({ _rowNum, _valid, ...rest }) => rest),
          defaultOwnerId: defaultOwnerId || null,
        },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      push(`Imported ${res.data.inserted} lead${res.data.inserted === 1 ? '' : 's'} from Excel`);
      resetFile();
      onClose();
    },
    onError: (e: any) => push(e.message ?? 'Bulk upload failed', 'error'),
  });

  return (
    <Modal
      open={open}
      title="Bulk import leads from Excel"
      onClose={onClose}
      width={780}
      footer={
        <>
          <button className="btn btn-sm" onClick={downloadLeadExcelTemplate} type="button">
            <Download size={14} /> Download template (.xlsx)
          </button>
          <div className="ml-auto flex gap-2">
            <button className="btn btn-sm" onClick={onClose} type="button">Cancel</button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!validRows.length || upload.isPending}
              onClick={() => upload.mutate()}
              type="button"
            >
              <Upload size={14} />
              {upload.isPending
                ? 'Importing…'
                : `Import ${validRows.length} lead${validRows.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </>
      }
    >
      <div className="space-y-4">
        {!fileName ? (
          <div
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            onClick={() => inputRef.current?.click()}
            className="rounded-2xl p-8 text-center cursor-pointer transition-colors"
            style={{
              border: `2px dashed ${dragActive ? 'var(--accent-sky-strong)' : 'var(--line-strong)'}`,
              background: dragActive ? 'var(--brand-soft)' : 'var(--surface-3)',
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = '';
              }}
            />
            <div className="mx-auto w-11 h-11 rounded-2xl grid place-items-center mb-3" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
              <FileSpreadsheet size={20} style={{ color: 'var(--ink)' }} />
            </div>
            <div className="text-[14.5px] font-semibold">Drop your Excel or CSV file here, or click to browse</div>
            <p className="text-[12.5px] muted mt-1">
              Supports <span className="mono">.xlsx</span>, <span className="mono">.xls</span>, and <span className="mono">.csv</span> up to 500 leads per batch.
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
            <div className="flex items-center gap-2.5 min-w-0">
              <FileSpreadsheet size={18} style={{ color: 'var(--success)' }} />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold truncate">{fileName}</div>
                <div className="text-[11.5px] muted">
                  {rawRows.length} rows detected · {validRows.length} ready
                  {invalidCount > 0 ? ` · ${invalidCount} missing Subject or Contact` : ''}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {sheetNames.length > 1 && workbook ? (
                <select
                  className="select"
                  style={{ height: 32, width: 'auto', fontSize: 12 }}
                  value={activeSheet}
                  onChange={(e) => loadSheet(workbook, e.target.value)}
                >
                  {sheetNames.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              ) : null}
              <button className="btn btn-ghost btn-icon btn-sm" onClick={resetFile} title="Choose another file">
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {parseError ? (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
            <AlertCircle size={15} /> {parseError}
          </div>
        ) : null}

        {headers.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 p-3.5 rounded-xl" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
              <div className="sm:col-span-2 md:col-span-3 flex items-center justify-between gap-2 pb-1">
                <div className="text-[12px] font-semibold">Column mapping</div>
                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] muted">Default owner:</span>
                  <select
                    className="select"
                    style={{ height: 30, width: 'auto', fontSize: 12 }}
                    value={defaultOwnerId}
                    onChange={(e) => setDefaultOwnerId(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {team.map((m) => (
                      <option key={m.id} value={m.id}>{m.full_name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {LEAD_FIELDS.slice(0, 9).map((f) => (
                <div key={f.key}>
                  <label className="text-[11px] font-medium muted block mb-1">
                    {f.label}{f.required ? ' *' : ''}
                  </label>
                  <select
                    className="select"
                    style={{ height: 32, fontSize: 12 }}
                    value={mapping[f.key] ?? ''}
                    onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))}
                  >
                    <option value="">— Skip —</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-[12.5px] font-semibold">Preview (first {Math.min(8, mappedRows.length)} rows)</div>
                <div className="flex items-center gap-2 text-[12px]">
                  <span className="inline-flex items-center gap-1" style={{ color: 'var(--success)' }}>
                    <CheckCircle2 size={13} /> {validRows.length} valid
                  </span>
                  {invalidCount > 0 ? (
                    <span className="inline-flex items-center gap-1" style={{ color: 'var(--danger)' }}>
                      <AlertCircle size={13} /> {invalidCount} skipped
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="table-wrap" style={{ border: '1px solid var(--line)', maxHeight: 240 }}>
                <table className="data compact">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Subject</th>
                      <th>Contact</th>
                      <th>Company</th>
                      <th>Email</th>
                      <th style={{ textAlign: 'right' }}>Value</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mappedRows.slice(0, 8).map((r) => (
                      <tr key={r._rowNum}>
                        <td className="mono muted">{r._rowNum}</td>
                        <td className="font-medium">{r.subject || <span style={{ color: 'var(--danger)' }}>Missing</span>}</td>
                        <td>{r.contact_name || <span style={{ color: 'var(--danger)' }}>Missing</span>}</td>
                        <td className="muted">{r.company_name || '—'}</td>
                        <td className="muted">{r.email || '—'}</td>
                        <td className="num mono">{r.estimated_value ? inr(r.estimated_value) : '—'}</td>
                        <td>
                          {r._valid ? (
                            <span className="badge badge-success">Ready</span>
                          ) : (
                            <span className="badge badge-danger">Skipped</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
