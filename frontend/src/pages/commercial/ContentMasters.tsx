import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Check,
  Copy,
  Layers,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { CompanyLogoMark, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { ScopeOfWorkEditor } from '@/components/commercial/ScopeOfWorkEditor';
import {
  MASTER_TYPE_CATALOG,
  type MasterType,
  type QuotationContentMaster,
  type ScopeOfWorkItem,
} from '@/lib/proposalTemplates';

const CATEGORY_LABELS: Record<string, string> = {
  general: 'General / Standard',
  erp_implementation: 'ERP Implementation',
  amc_renewal: 'AMC & Managed Support',
  consulting: 'Advisory & Consulting',
  service_agreement: 'Service Agreement',
};

export default function ContentMasters() {
  const { me, can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const canWrite = can('quotations:write');

  const [activeType, setActiveType] = useState<MasterType>('scope_of_work');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [editing, setEditing] = useState<{
    id?: string;
    master_type: MasterType;
    title: string;
    category: string;
    summary: string;
    content: string;
    scope_items: ScopeOfWorkItem[];
    is_default: boolean;
    is_active: boolean;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuotationContentMaster | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['quotation-masters'],
    queryFn: () => api<{ data: QuotationContentMaster[] }>('/quotation-masters'),
  });

  const allMasters = data?.data ?? [];

  const countsByType = useMemo(() => {
    const map: Record<string, number> = {};
    allMasters.forEach((m) => {
      map[m.master_type] = (map[m.master_type] ?? 0) + 1;
    });
    return map;
  }, [allMasters]);

  const activeMeta = MASTER_TYPE_CATALOG.find((m) => m.type === activeType) ?? MASTER_TYPE_CATALOG[0];

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return allMasters.filter((m) => {
      if (m.master_type !== activeType) return false;
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (!needle) return true;
      return (
        m.title.toLowerCase().includes(needle) ||
        (m.summary ?? '').toLowerCase().includes(needle) ||
        (m.content ?? '').toLowerCase().includes(needle)
      );
    });
  }, [allMasters, activeType, categoryFilter, search]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['quotation-masters'] });
  };

  const saveMaster = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error('Nothing to save');
      const payload = {
        master_type: editing.master_type,
        title: editing.title.trim(),
        category: editing.category,
        summary: editing.summary.trim() || null,
        content: editing.content,
        scope_items: editing.master_type === 'scope_of_work' ? editing.scope_items : [],
        is_default: editing.is_default,
        is_active: editing.is_active,
      };
      if (editing.id) {
        return api(`/quotation-masters/${editing.id}`, { method: 'PATCH', body: payload });
      }
      return api('/quotation-masters', { method: 'POST', body: payload });
    },
    onSuccess: () => {
      invalidate();
      push(editing?.id ? 'Master template updated' : 'Master template created');
      setEditing(null);
    },
    onError: (e: any) => push(e.message ?? 'Could not save master template', 'error'),
  });

  const setDefault = useMutation({
    mutationFn: (m: QuotationContentMaster) =>
      api(`/quotation-masters/${m.id}`, { method: 'PATCH', body: { is_default: true } }),
    onSuccess: () => {
      invalidate();
      push('Default master updated');
    },
    onError: (e: any) => push(e.message ?? 'Could not set default', 'error'),
  });

  const duplicateMaster = useMutation({
    mutationFn: (m: QuotationContentMaster) =>
      api('/quotation-masters', {
        method: 'POST',
        body: {
          master_type: m.master_type,
          title: `${m.title} (Copy)`,
          category: m.category,
          summary: m.summary,
          content: m.content,
          scope_items: Array.isArray(m.scope_items) ? m.scope_items : [],
          is_default: false,
          is_active: true,
        },
      }),
    onSuccess: () => {
      invalidate();
      push('Master template duplicated');
    },
    onError: (e: any) => push(e.message ?? 'Could not duplicate template', 'error'),
  });

  const deleteMaster = useMutation({
    mutationFn: (id: string) => api(`/quotation-masters/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidate();
      push('Master template deleted');
      setDeleteTarget(null);
    },
    onError: (e: any) => push(e.message ?? 'Could not delete template', 'error'),
  });

  const openCreate = () => {
    setEditing({
      master_type: activeType,
      title: '',
      category: 'erp_implementation',
      summary: '',
      content: '',
      scope_items: [],
      is_default: false,
      is_active: true,
    });
  };

  const openEdit = (m: QuotationContentMaster) => {
    setEditing({
      id: m.id,
      master_type: m.master_type,
      title: m.title,
      category: m.category || 'general',
      summary: m.summary ?? '',
      content: m.content ?? '',
      scope_items: Array.isArray(m.scope_items) ? m.scope_items : [],
      is_default: Boolean(m.is_default),
      is_active: m.is_active !== false,
    });
  };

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
            <h1 className="page-title">Proposal Content Masters</h1>
            <p className="page-sub">
              Reusable commercial &amp; technical content blocks inserted directly into draft quotations and proposals
            </p>
          </div>
        </div>
        {canWrite ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            <Plus size={14} /> New {activeMeta.shortLabel} template
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)] gap-4 items-start">
        <aside className="card p-2 space-y-1">
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider muted">
            9 Reusable Masters
          </div>
          {MASTER_TYPE_CATALOG.map((mt) => {
            const active = mt.type === activeType;
            const cnt = countsByType[mt.type] ?? 0;
            return (
              <button
                key={mt.type}
                type="button"
                onClick={() => setActiveType(mt.type)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[8px] text-left text-[12.5px] transition-colors"
                style={
                  active
                    ? { background: 'var(--brand-soft)', color: 'var(--brand)', fontWeight: 600 }
                    : { color: 'var(--ink)' }
                }
              >
                <span className="truncate">{mt.label}</span>
                <span
                  className="text-[11px] mono px-1.5 py-0.5 rounded-[6px]"
                  style={{ background: active ? 'var(--surface)' : 'var(--surface-2)', color: 'var(--ink-muted)' }}
                >
                  {cnt}
                </span>
              </button>
            );
          })}
        </aside>

        <div className="space-y-3 min-w-0">
          <div className="card card-pad">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <BookOpen size={15} style={{ color: 'var(--brand)' }} />
                  <h2 className="text-[15px] font-semibold">{activeMeta.label}</h2>
                </div>
                <p className="text-[12.5px] muted mt-0.5">{activeMeta.description}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 muted" />
                  <input
                    className="input"
                    style={{ height: 32, paddingLeft: 28, width: 200, fontSize: 12.5 }}
                    placeholder="Search templates…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select
                  className="select"
                  style={{ height: 32, width: 'auto', fontSize: 12.5 }}
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="all">All categories</option>
                  {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </div>
            </div>

            {isLoading ? (
              <Spinner label="Loading content masters" />
            ) : filtered.length === 0 ? (
              <div className="empty py-8">
                <div className="text-[14px] font-medium">No templates match this filter</div>
                <div className="text-[12.5px] muted mt-1">
                  Create a reusable {activeMeta.shortLabel} template to speed up proposal drafting.
                </div>
                {canWrite ? (
                  <button type="button" className="btn btn-primary btn-sm mt-3" onClick={openCreate}>
                    <Plus size={13} /> Create {activeMeta.shortLabel} template
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                {filtered.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-[10px] p-4"
                    style={{ border: '1px solid var(--line)', background: 'var(--surface-2)' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-semibold">{m.title}</span>
                          {m.is_default ? (
                            <span className="badge badge-brand inline-flex items-center gap-1">
                              <Star size={10} /> Default
                            </span>
                          ) : null}
                          <span className="badge">{CATEGORY_LABELS[m.category] ?? m.category}</span>
                          {!m.is_active ? <span className="badge badge-warning">Inactive</span> : null}
                        </div>
                        {m.summary ? <div className="text-[12.5px] muted mt-1">{m.summary}</div> : null}
                      </div>

                      {canWrite ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!m.is_default ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={setDefault.isPending}
                              onClick={() => setDefault.mutate(m)}
                            >
                              <Check size={12} /> Set default
                            </button>
                          ) : null}
                          <button type="button" className="btn btn-sm" onClick={() => openEdit(m)}>
                            <Pencil size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={duplicateMaster.isPending}
                            onClick={() => duplicateMaster.mutate(m)}
                          >
                            <Copy size={12} /> Duplicate
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ color: 'var(--danger)' }}
                            onClick={() => setDeleteTarget(m)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {m.content ? (
                      <div
                        className="mt-3 rounded-[8px] px-3 py-2 text-[12.5px] whitespace-pre-line"
                        style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                      >
                        {m.content}
                      </div>
                    ) : null}

                    {m.master_type === 'scope_of_work' && Array.isArray(m.scope_items) && m.scope_items.length > 0 ? (
                      <div className="mt-3">
                        <div className="flex items-center gap-1.5 text-[11.5px] font-semibold muted mb-1.5">
                          <Layers size={12} /> {m.scope_items.length} structured phases &amp; activities
                        </div>
                        <div className="table-wrap rounded-[8px]" style={{ border: '1px solid var(--line)', background: 'var(--surface)' }}>
                          <table className="data compact">
                            <thead>
                              <tr>
                                <th>Phase</th>
                                <th>Activity</th>
                                <th>Responsible</th>
                                <th>Duration</th>
                                <th>Deliverable</th>
                              </tr>
                            </thead>
                            <tbody>
                              {m.scope_items.map((row, i) => (
                                <tr key={row.id || i} style={{ cursor: 'default' }}>
                                  <td className="font-medium whitespace-nowrap">{row.phase}</td>
                                  <td>{row.activity}</td>
                                  <td className="muted">{row.responsible_party || '—'}</td>
                                  <td className="mono whitespace-nowrap">{row.duration || '—'}</td>
                                  <td>{row.deliverable || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Create / Edit Master Modal */}
      <Modal
        open={Boolean(editing)}
        title={
          editing?.id
            ? `Edit ${MASTER_TYPE_CATALOG.find((x) => x.type === editing.master_type)?.label ?? 'Master'}`
            : `New ${MASTER_TYPE_CATALOG.find((x) => x.type === editing?.master_type)?.label ?? 'Master'}`
        }
        onClose={() => !saveMaster.isPending && setEditing(null)}
        width={editing?.master_type === 'scope_of_work' ? 980 : 680}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={saveMaster.isPending} onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saveMaster.isPending || !editing?.title.trim()}
              onClick={() => saveMaster.mutate()}
            >
              {saveMaster.isPending ? 'Saving…' : editing?.id ? 'Save changes' : 'Create template'}
            </button>
          </>
        }
      >
        {editing ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Template title</label>
                <input
                  className="input"
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  placeholder="e.g. ERP Implementation — 6-Phase Standard"
                />
              </div>
              <div>
                <label className="label">Business category</label>
                <select
                  className="select"
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="label">Short summary (shown when selecting template)</label>
                <input
                  className="input"
                  value={editing.summary}
                  onChange={(e) => setEditing({ ...editing, summary: e.target.value })}
                  placeholder="One-line overview for sales reps…"
                />
              </div>
            </div>

            <div>
              <label className="label">
                {editing.master_type === 'scope_of_work' ? 'Scope overview narrative' : 'Standard content text'}
              </label>
              <textarea
                className="textarea"
                rows={editing.master_type === 'scope_of_work' ? 3 : 7}
                value={editing.content}
                onChange={(e) => setEditing({ ...editing, content: e.target.value })}
                placeholder="Write reusable bullets, clauses, or narrative…"
              />
            </div>

            {editing.master_type === 'scope_of_work' ? (
              <ScopeOfWorkEditor
                items={editing.scope_items}
                onChange={(next) => setEditing({ ...editing, scope_items: next })}
              />
            ) : null}

            <div className="flex flex-wrap items-center gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.is_default}
                  onChange={(e) => setEditing({ ...editing, is_default: e.target.checked })}
                />
                Default template for {MASTER_TYPE_CATALOG.find((x) => x.type === editing.master_type)?.shortLabel}
              </label>
              <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.is_active}
                  onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
                />
                Active and selectable in Quotation Builder
              </label>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Delete confirmation modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.title ?? ''}"?`}
        onClose={() => !deleteMaster.isPending && setDeleteTarget(null)}
        width={420}
        footer={
          <>
            <button type="button" className="btn btn-sm" disabled={deleteMaster.isPending} onClick={() => setDeleteTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={deleteMaster.isPending}
              onClick={() => deleteTarget && deleteMaster.mutate(deleteTarget.id)}
            >
              {deleteMaster.isPending ? 'Deleting…' : 'Delete template'}
            </button>
          </>
        }
      >
        <p className="text-[13px] muted">
          Existing quotations that already copied this content will keep their snapshot unchanged.
        </p>
      </Modal>
    </div>
  );
}
