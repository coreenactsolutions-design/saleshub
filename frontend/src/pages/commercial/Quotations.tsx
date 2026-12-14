import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { FileText, Plus } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Badge, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { DataTable } from '@/components/crud/DataTable';
import { FieldInput } from '@/components/crud/FormFields';
import { fmtDate, inr, inrShort } from '@/lib/format';

export default function Quotations() {
  const navigate = useNavigate();
  const { can, me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({
    title: '',
    opportunity_id: '',
    account_id: '',
    place_of_supply: '29',
    advance_pct: 100,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['quotations', status, q],
    queryFn: () => api<{ data: any[]; meta: any }>(`/quotations${qs({ status, q, pageSize: 50 })}`),
  });

  const create = useMutation({
    mutationFn: () => api<{ data: any }>('/quotations', {
      method: 'POST',
      body: { ...form, items: [] },
    }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['quotations'] });
      setModal(false);
      push('Quotation created — add line items');
      navigate(`/quotations/${res.data.id}`);
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  const { data: accounts } = useQuery({
    queryKey: ['ref', 'accounts'],
    queryFn: () => api<{ data: any[] }>('/accounts?pageSize=200'),
  });

  const { data: opportunities } = useQuery({
    queryKey: ['ref', 'opportunities'],
    queryFn: () => api<{ data: any[] }>('/opportunities?pageSize=200'),
  });

  const rows = data?.data ?? [];
  const total = rows.reduce((s, r) => s + Number(r.total), 0);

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
            <h1 className="page-title">Quotations</h1>
            <p className="page-sub">{rows.length} documents · {inrShort(total)} quoted in this view</p>
          </div>
        </div>
        {can('quotations:write') ? (
          <button className="btn btn-primary btn-sm" onClick={() => setModal(true)}>
            <Plus size={14} /> New quotation
          </button>
        ) : null}
      </div>

      <div className="card">
        <div className="toolbar px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <input className="input search-input" placeholder="Search by number or title…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" style={{ width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {['draft', 'sent', 'approved', 'rejected', 'accepted', 'expired', 'reversed'].map((s) => (
              <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>
            ))}
          </select>
        </div>
        <DataTable
          loading={isLoading}
          rows={rows}
          onRowClick={(row) => navigate(`/quotations/${row.id}`)}
          columns={[
            { key: 'code', label: 'Quotation', type: 'sub', subKey: 'display_account_name' },
            { key: 'title', label: 'Title' },
            { key: 'status', label: 'Status', type: 'badge' },
            { key: 'total', label: 'Value', type: 'money', align: 'right' },
            { key: 'advance_pct', label: 'Advance %', type: 'num', align: 'right' },
            { key: 'valid_until', label: 'Valid until', type: 'date' },
            { key: 'owner_name', label: 'Owner' },
          ]}
          emptyTitle="No quotations yet"
          emptyBody="Build a quotation from the catalogue; GST is calculated server-side."
          emptyAction={
            can('quotations:write') ? (
              <button className="btn btn-primary btn-sm" onClick={() => setModal(true)}><FileText size={14} /> Create quotation</button>
            ) : undefined
          }
        />
      </div>

      <Modal
        open={modal}
        title="New quotation"
        onClose={() => setModal(false)}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setModal(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={!form.title || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? 'Creating…' : 'Create draft'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Title</label>
            <FieldInput field={{ name: 'title', label: 'Title', type: 'text' }} value={form.title} onChange={(v) => setForm({ ...form, title: v })} />
          </div>
          <div>
            <label className="label">Opportunity (deal)</label>
            <select
              className="select"
              value={form.opportunity_id}
              onChange={(e) => {
                const oppId = e.target.value;
                const opp = (opportunities?.data ?? []).find((o) => o.id === oppId);
                setForm({
                  ...form,
                  opportunity_id: oppId,
                  account_id: opp?.account_id ?? form.account_id,
                  title: form.title || (opp ? `${opp.name} Quotation` : ''),
                });
              }}
            >
              <option value="">Select opportunity…</option>
              {(opportunities?.data ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code ? `${o.code} · ` : ''}{o.name}{o.prospect_name ? ` (${o.prospect_name})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Customer account (optional)</label>
            <select className="select" value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })}>
              <option value="">Auto-created when quotation is submitted…</option>
              {(accounts?.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.legal_name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Place of supply (state code)</label>
              <input className="input" value={form.place_of_supply} onChange={(e) => setForm({ ...form, place_of_supply: e.target.value })} />
            </div>
            <div>
              <label className="label">Advance %</label>
              <input className="input" type="number" value={form.advance_pct} onChange={(e) => setForm({ ...form, advance_pct: Number(e.target.value) })} />
            </div>
          </div>
          <p className="hint">
            Line items are added on the quotation page. If no customer account exists yet, one will be created automatically when you submit this quotation.
          </p>
        </div>
      </Modal>
    </div>
  );
}
