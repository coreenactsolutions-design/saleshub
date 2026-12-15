import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { DataTable } from '@/components/crud/DataTable';
import { inr, inrShort } from '@/lib/format';

export default function Invoices() {
  const navigate = useNavigate();
  const { can, me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [docType, setDocType] = useState('');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({ account_id: '', doc_type: 'tax_invoice', place_of_supply: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['invoices', status, docType, q],
    queryFn: () => api<{ data: any[]; meta: any }>(`/invoices${qs({ status, doc_type: docType, q, pageSize: 50 })}`),
  });

  const { data: accounts } = useQuery({
    queryKey: ['ref', 'accounts'],
    queryFn: () => api<{ data: any[] }>('/accounts?pageSize=200'),
  });

  const create = useMutation({
    mutationFn: () => api<{ data: any }>('/invoices', {
      method: 'POST',
      body: { ...form, items: [] },
    }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      setModal(false);
      push('Draft created — add line items');
      navigate(`/invoices/${res.data.id}`);
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const rows = data?.data ?? [];
  const meta = data?.meta ?? {};

  return (
    <div>
      <div className="page-head">
        <div className="flex items-center gap-3.5 min-w-0">
          <CompanyLogoMark
            logoUrl={resolveCompanyLogoUrl(me?.tenant?.settings)}
            name={me?.tenant?.legal_name || me?.tenant?.name}
            initials={me?.tenant?.logo_initials}
            brandColor={me?.tenant?.brand_color}
            height={30}
          />
          <div className="min-w-0">
            <h1 className="page-title">Invoices & GST</h1>
            <p className="page-sub">
              {meta.total ?? 0} documents · {inrShort(meta.sum_total ?? 0)} billed · {inrShort(meta.sum_balance ?? 0)} outstanding
            </p>
          </div>
        </div>
        {can('invoices:write') ? (
          <button className="btn btn-primary btn-sm" onClick={() => setModal(true)}>
            <Plus size={14} /> New document
          </button>
        ) : null}
      </div>

      <div className="card">
        <div className="toolbar px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <input className="input search-input" placeholder="Search invoice number or customer…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" style={{ width: 'auto' }} value={docType} onChange={(e) => setDocType(e.target.value)}>
            <option value="">All document types</option>
            <option value="tax_invoice">Tax invoice</option>
            <option value="proforma">Proforma</option>
            <option value="credit_note">Credit note</option>
          </select>
          <select className="select" style={{ width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {['draft', 'issued', 'partially_paid', 'paid', 'overdue', 'cancelled', 'void'].map((s) => (
              <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
            ))}
          </select>
          <div className="ml-auto flex gap-2">
            <button className="btn btn-sm" onClick={() => navigate('/finance')}>Ageing & GST summary</button>
          </div>
        </div>

        <DataTable
          loading={isLoading}
          rows={rows}
          onRowClick={(row) => navigate(`/invoices/${row.id}`)}
          columns={[
            { key: 'code', label: 'Document', type: 'sub', subKey: 'account_name' },
            { key: 'doc_type', label: 'Type', type: 'badge' },
            { key: 'invoice_date', label: 'Date', type: 'date' },
            { key: 'due_date', label: 'Due', type: 'date' },
            { key: 'taxable_value', label: 'Taxable', type: 'money', align: 'right' },
            { key: 'total', label: 'Total', type: 'money', align: 'right' },
            { key: 'balance', label: 'Balance', type: 'money', align: 'right' },
            { key: 'status', label: 'Status', type: 'badge' },
          ]}
          emptyTitle="No invoices yet"
          emptyBody="Raise a document from an approved quotation, or create one directly."
        />
      </div>

      <Modal
        open={modal}
        title="New invoice document"
        onClose={() => setModal(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setModal(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={!form.account_id || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? 'Creating…' : 'Create draft'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Customer account</label>
            <select className="select" value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })}>
              <option value="">Select account…</option>
              {(accounts?.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.legal_name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Document type</label>
            <select className="select" value={form.doc_type} onChange={(e) => setForm({ ...form, doc_type: e.target.value })}>
              <option value="tax_invoice">Tax invoice (statutory)</option>
              <option value="proforma">Proforma invoice (not a tax document)</option>
            </select>
          </div>
          <div>
            <label className="label">Place of supply (state code)</label>
            <input className="input" placeholder="Leave blank to use the customer's state" value={form.place_of_supply}
                   onChange={(e) => setForm({ ...form, place_of_supply: e.target.value })} />
          </div>
          <p className="hint">
            Draft tax invoices receive a provisional code (<span className="mono">DRF-INV-*</span>) until issued, when a gapless FY statutory GST number is assigned. Interstate supply uses IGST.
          </p>
        </div>
      </Modal>
    </div>
  );
}
