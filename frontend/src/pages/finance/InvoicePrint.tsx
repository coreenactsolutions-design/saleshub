import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Printer, Settings } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { InvoicePrintSheet } from '@/components/finance/InvoicePrintSheet';
import { Spinner } from '@/components/ui/Primitives';

const COPY_OPTIONS = [
  'Original for Recipient',
  'Duplicate for Transporter',
  'Triplicate for Supplier',
  'Office Copy',
];

export default function InvoicePrint() {
  const { id } = useParams();
  const { can } = useAuth();
  const [copyLabel, setCopyLabel] = useState<string | undefined>(undefined);
  const [showHsnSummary, setShowHsnSummary] = useState(true);
  const [showBankDetails, setShowBankDetails] = useState(true);
  const [showPayments, setShowPayments] = useState(true);

  const { data, isLoading, error } = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api<{ data: any }>(`/invoices/${id}`),
  });

  const inv = data?.data;

  useEffect(() => {
    if (!inv) return;
    const prev = document.title;
    const supplierName = inv.supplier?.legal_name || inv.supplier?.name || 'Flo360';
    document.title = `${inv.code} — ${supplierName}`;
    return () => {
      document.title = prev;
    };
  }, [inv]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ background: 'var(--paper)' }}>
        <Spinner label="Preparing invoice print view" />
      </div>
    );
  }

  if (error || !inv) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ background: 'var(--paper)' }}>
        <div className="card empty max-w-md w-full" style={{ background: 'var(--surface)', color: 'var(--ink)' }}>
          <div className="serif text-[22px]">Invoice could not be loaded</div>
          <div className="text-[13px] mt-1" style={{ color: 'var(--ink-3)' }}>
            {(error as any)?.message ?? 'This invoice was not found in the active workspace.'}
          </div>
          <div className="mt-4">
            <Link to="/invoices" className="btn btn-sm">
              <ArrowLeft size={13} /> Back to invoices
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const effectiveCopy =
    copyLabel !== undefined
      ? copyLabel
      : inv.doc_type === 'proforma'
        ? 'Non-Statutory Commercial Proforma'
        : COPY_OPTIONS[0];

  return (
    <div className="min-h-screen pb-12" style={{ background: 'var(--paper)', color: 'var(--ink)' }}>
      {/* Screen-only print toolbar */}
      <div
        className="no-print sticky top-0 z-30 border-b backdrop-blur"
        style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
      >
        <div className="max-w-[920px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={`/invoices/${id}`}
              className="btn btn-sm whitespace-nowrap shrink-0"
              style={{ background: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--line)' }}
            >
              <ArrowLeft size={14} /> Back to invoice
            </Link>
            <div className="min-w-0 hidden sm:block">
              <div className="text-[13px] font-semibold truncate">{inv.code}</div>
              <div className="text-[11.5px] truncate" style={{ color: 'var(--ink-3)' }}>
                {inv.supplier?.legal_name || inv.supplier?.name || 'Workspace'} · A4 print layout
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {inv.doc_type !== 'proforma' ? (
              <select
                aria-label="Invoice copy label"
                className="select whitespace-nowrap"
                style={{
                  width: 'auto',
                  height: 32,
                  fontSize: 12.5,
                  background: '#ffffff',
                  color: '#111827',
                  borderColor: '#d4d4ce',
                }}
                value={effectiveCopy}
                onChange={(e) => setCopyLabel(e.target.value)}
              >
                {COPY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            ) : null}

            <label className="inline-flex items-center gap-1.5 text-[12px] text-[#374151] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showHsnSummary}
                onChange={(e) => setShowHsnSummary(e.target.checked)}
              />
              HSN summary
            </label>

            <label className="inline-flex items-center gap-1.5 text-[12px] text-[#374151] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showBankDetails}
                onChange={(e) => setShowBankDetails(e.target.checked)}
              />
              Bank details
            </label>

            <label className="inline-flex items-center gap-1.5 text-[12px] text-[#374151] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showPayments}
                onChange={(e) => setShowPayments(e.target.checked)}
              />
              Payments
            </label>

            {can('tenants:write') ? (
              <Link
                to="/admin/settings"
                className="btn btn-sm whitespace-nowrap shrink-0"
                style={{ background: '#ffffff', color: '#111827', borderColor: '#d4d4ce' }}
                title="Edit workspace branding and bank details"
              >
                <Settings size={13} /> Branding
              </Link>
            ) : null}

            <button
              type="button"
              className="btn btn-primary btn-sm whitespace-nowrap shrink-0"
              style={{ background: 'var(--violet)', borderColor: 'var(--violet)', color: 'var(--on-violet)' }}
              onClick={() => window.print()}
            >
              <Printer size={14} /> Print / Save PDF
            </button>
          </div>
        </div>
      </div>

      {/* Printable A4 sheet */}
      <div className="px-3 sm:px-6 pt-6 print:p-0">
        <InvoicePrintSheet
          invoice={inv}
          copyLabel={effectiveCopy}
          showHsnSummary={showHsnSummary}
          showBankDetails={showBankDetails}
          showPayments={showPayments}
        />
      </div>
    </div>
  );
}
