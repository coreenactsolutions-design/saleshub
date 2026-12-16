import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { FileText, Plus } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Modal, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { DataTable } from '@/components/crud/DataTable';
import { FieldInput } from '@/components/crud/FormFields';
import { inrShort } from '@/lib/format';
import {
  DOCUMENT_TYPE_LABELS,
  type DocumentType,
  PROPOSAL_CATEGORY_OPTIONS,
  type ProposalCategory,
} from '@/lib/proposalTemplates';

export default function Quotations() {
  const navigate = useNavigate();
  const { can, me } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState<{
    title: string;
    opportunity_id: string;
    account_id: string;
    place_of_supply: string;
    advance_pct: number;
    document_type: DocumentType;
    proposal_category: ProposalCategory;
  }>({
    title: '',
    opportunity_id: '',
    account_id: '',
    place_of_supply: '29',
    advance_pct: 100,
    document_type: 'combined',
    proposal_category: 'erp_implementation',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['quotations', status, docTypeFilter, q],
    queryFn: () =>
      api<{ data: any[]; meta: any }>(
        `/quotations${qs({ status, document_type: docTypeFilter, q, pageSize: 50 })}`,
      ),
  });

  const create = useMutation({
    mutationFn: () =>
      api<{ data: any }>('/quotations', {
        method: 'POST',
        body: { ...form, items: [] },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['quotations'] });
      setModal(false);
      push(`${DOCUMENT_TYPE_LABELS[form.document_type]} created — configure sections & pricing`);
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

  const rows = (data?.data ?? []).map((r) => ({
    ...r,
    format_label:
      DOCUMENT_TYPE_LABELS[(r.document_type as DocumentType) ?? 'commercial_quotation'] ??
      'Commercial Quotation',
    title_with_link: r.linked_proposal_code
      ? `${r.title} (Linked to ${r.linked_proposal_code})`
      : r.linked_commercial_count > 0
        ? `${r.title} (${r.linked_commercial_count} linked quote)`
        : r.title,
  }));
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
            <h1 className="page-title">Quotations &amp; Proposals</h1>
            <p className="page-sub">
              {rows.length} documents · {inrShort(total)} quoted in this view
            </p>
          </div>
        </div>
        {can('quotations:write') ? (
          <button className="btn btn-primary btn-sm" onClick={() => setModal(true)}>
            <Plus size={14} /> New quotation / proposal
          </button>
        ) : null}
      </div>

      <div className="card">
        <div className="toolbar px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <input
            className="input search-input"
            placeholder="Search by number or title…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select
            className="select"
            style={{ width: 'auto' }}
            value={docTypeFilter}
            onChange={(e) => setDocTypeFilter(e.target.value)}
          >
            <option value="">All formats</option>
            <option value="commercial_quotation">Commercial Quotation</option>
            <option value="technical_proposal">Technical Proposal</option>
            <option value="combined">Combined Proposal &amp; Quotation</option>
          </select>
          <select
            className="select"
            style={{ width: 'auto' }}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            {['draft', 'sent', 'approved', 'rejected', 'accepted', 'expired', 'reversed'].map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </div>
        <DataTable
          loading={isLoading}
          rows={rows}
          onRowClick={(row) => navigate(`/quotations/${row.id}`)}
          columns={[
            { key: 'code', label: 'Document', type: 'sub', subKey: 'display_account_name' },
            { key: 'title_with_link', label: 'Title' },
            { key: 'format_label', label: 'Format' },
            { key: 'status', label: 'Status', type: 'badge' },
            { key: 'total', label: 'Value', type: 'money', align: 'right' },
            { key: 'advance_pct', label: 'Advance %', type: 'num', align: 'right' },
            { key: 'valid_until', label: 'Valid until', type: 'date' },
            { key: 'owner_name', label: 'Owner' },
          ]}
          emptyTitle="No quotations or proposals yet"
          emptyBody="Create a Commercial Quotation, Technical Proposal, or Combined Proposal & Quotation using reusable content masters."
          emptyAction={
            can('quotations:write') ? (
              <button className="btn btn-primary btn-sm" onClick={() => setModal(true)}>
                <FileText size={14} /> Create quotation / proposal
              </button>
            ) : undefined
          }
        />
      </div>

      <Modal
        open={modal}
        title="New quotation / proposal"
        onClose={() => setModal(false)}
        width={600}
        footer={
          <>
            <button className="btn btn-sm" onClick={() => setModal(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!form.title || create.isPending}
              onClick={() => create.mutate()}
            >
              {create.isPending ? 'Creating…' : 'Create draft'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="label">Document format</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    value: 'commercial_quotation',
                    title: 'Commercial Quotation',
                    desc: 'Pricing, payment terms, GST & commercial conditions',
                  },
                  {
                    value: 'technical_proposal',
                    title: 'Technical Proposal',
                    desc: 'Scope, methodology, deliverables & timelines first',
                  },
                  {
                    value: 'combined',
                    title: 'Combined Proposal',
                    desc: 'Complete technical scope + commercial quotation',
                  },
                ] as const
              ).map((opt) => {
                const active = form.document_type === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setForm({ ...form, document_type: opt.value })}
                    className="text-left p-2.5 rounded-[9px] transition-colors"
                    style={{
                      border: `1.5px solid ${active ? 'var(--brand)' : 'var(--line)'}`,
                      background: active ? 'var(--brand-soft)' : 'var(--surface-2)',
                    }}
                  >
                    <div className="text-[12.5px] font-semibold" style={{ color: active ? 'var(--brand)' : 'var(--ink)' }}>
                      {opt.title}
                    </div>
                    <div className="text-[11px] muted mt-0.5 leading-snug">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="label">Proposal / Quotation title</label>
              <FieldInput
                field={{ name: 'title', label: 'Title', type: 'text' }}
                value={form.title}
                onChange={(v) => setForm({ ...form, title: v })}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="label">Solution structure preset</label>
              <select
                className="select"
                value={form.proposal_category}
                onChange={(e) => setForm({ ...form, proposal_category: e.target.value as ProposalCategory })}
              >
                {PROPOSAL_CATEGORY_OPTIONS.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label} — {c.hint}
                  </option>
                ))}
              </select>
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
                    title:
                      form.title ||
                      (opp
                        ? `${opp.name} ${form.document_type === 'technical_proposal' ? 'Proposal' : 'Quotation'}`
                        : ''),
                  });
                }}
              >
                <option value="">Select opportunity…</option>
                {(opportunities?.data ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code ? `${o.code} · ` : ''}
                    {o.name}
                    {o.prospect_name ? ` (${o.prospect_name})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label">Customer account (optional)</label>
              <select
                className="select"
                value={form.account_id}
                onChange={(e) => setForm({ ...form, account_id: e.target.value })}
              >
                <option value="">Auto-created on submission…</option>
                {(accounts?.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.legal_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label">Place of supply (state code)</label>
              <input
                className="input"
                value={form.place_of_supply}
                onChange={(e) => setForm({ ...form, place_of_supply: e.target.value })}
              />
            </div>

            <div>
              <label className="label">Advance %</label>
              <input
                className="input"
                type="number"
                value={form.advance_pct}
                onChange={(e) => setForm({ ...form, advance_pct: Number(e.target.value) })}
              />
            </div>
          </div>

          <p className="hint">
            You can customize enabled sections, edit Scope of Work phases, insert Content Masters, and attach or switch between Technical, Commercial, and Combined formats inside the builder.
          </p>
        </div>
      </Modal>
    </div>
  );
}
