import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { api, apiBlob, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Column, ResourceConfig } from '@/lib/resources';
import { DataTable } from './DataTable';
import { RecordDrawer } from './RecordDrawer';
import { useToast } from '@/components/ui/Primitives';

export interface ResourceRenderHelpers {
  loading: boolean;
  onRowClick: (row: any) => void;
  openCreate: () => void;
  sort?: string;
  dir: 'asc' | 'desc';
  onSort: (key: string) => void;
  emptyTitle: string;
  emptyBody: string;
}

interface Props {
  config: ResourceConfig;
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  columns?: Column[];
  hideCreate?: boolean;
  emptyBody?: string;
  onOpenRecord?: (row: any) => void;
  extraQuery?: Record<string, unknown>;
  pageSize?: number;
  toolbarExtra?: React.ReactNode;
  children?: (rows: any[], helpers: ResourceRenderHelpers) => React.ReactNode;
  renderRowExtra?: (row: any) => React.ReactNode;
  renderDrawerExtra?: (record: any) => React.ReactNode;
  initialRecordId?: string;
  onCloseDeepLink?: () => void;
}

export function ResourcePage({
  config, title, subtitle, actions, columns, hideCreate, emptyBody: emptyBodyOverride, onOpenRecord,
  extraQuery, pageSize = 25, toolbarExtra, children, renderRowExtra, renderDrawerExtra, initialRecordId, onCloseDeepLink,
}: Props) {
  const { can } = useAuth();
  const { push } = useToast();
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const trimmed = q.trim();
    if (!trimmed) {
      setDebouncedQ('');
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQ(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<string | undefined>(config.defaultSort?.key);
  const [dir, setDir] = useState<'asc' | 'desc'>(config.defaultSort?.dir ?? 'desc');
  const [showFilters, setShowFilters] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);

  const openedDeepLink = useRef<string | null>(null);

  const deepLinkRecord = useQuery({
    queryKey: [config.key, 'detail', initialRecordId],
    enabled: Boolean(initialRecordId),
    retry: false,
    queryFn: () => api<{ data: any }>(`${config.endpoint}/${initialRecordId}`),
  });

  useEffect(() => {
    if (!initialRecordId) {
      openedDeepLink.current = null;
      return;
    }
    if (deepLinkRecord.isError) {
      openedDeepLink.current = initialRecordId;
      push(`${config.singular} record not found or inaccessible`, 'error');
      onCloseDeepLink?.();
      return;
    }
    if (deepLinkRecord.data?.data && openedDeepLink.current !== initialRecordId) {
      openedDeepLink.current = initialRecordId;
      setSelected(deepLinkRecord.data.data);
      setDrawerOpen(true);
    }
  }, [initialRecordId, deepLinkRecord.data, deepLinkRecord.isError, config.singular, onCloseDeepLink, push]);

  const params = { q: debouncedQ, page, pageSize, sort, dir, ...filters, ...extraQuery };

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [config.key, params],
    placeholderData: keepPreviousData,
    queryFn: () => api<{ data: any[]; meta: { total: number; page: number; pageSize: number } }>(
      `${config.endpoint}${qs(params)}`,
    ),
  });

  const rows = data?.data ?? [];
  const total = data?.meta?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const cols = columns ?? config.columns;

  const onSort = (key: string) => {
    if (sort === key) setDir(dir === 'asc' ? 'desc' : 'asc');
    else { setSort(key); setDir('asc'); }
  };

  const exportCsv = async () => {
    try {
      const blob = await apiBlob(`${config.endpoint}/export${qs(params)}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${config.key}-export.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      push(err?.message ?? 'Could not export CSV', 'error');
    }
  };

  const activeFilters = useMemo(() => Object.values(filters).filter(Boolean).length, [filters]);
  const handleRowClick = (row: any) => {
    if (onOpenRecord) onOpenRecord(row);
    else { setSelected(row); setDrawerOpen(true); }
  };
  const openCreate = () => { setSelected(null); setDrawerOpen(true); };
  const emptyTitle = `No ${config.title.toLowerCase()} yet`;
  const emptyBody = emptyBodyOverride ?? (
    !hideCreate && can(`${config.permission}:write`)
      ? `Create your first ${config.singular.toLowerCase()} to get started.`
      : 'Nothing has been recorded here yet.'
  );

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{title ?? config.title}</h1>
          <p className="page-sub">{subtitle ?? config.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {actions}
          {can(`${config.permission}:read`) ? (
            <button className="btn btn-sm" onClick={exportCsv} title="Export current view to CSV">
              <Download size={14} /> Export
            </button>
          ) : null}
          {!hideCreate && can(`${config.permission}:write`) ? (
            <button
              className="btn btn-primary btn-sm"
              onClick={openCreate}
            >
              <Plus size={14} /> {config.createLabel ?? `New ${config.singular.toLowerCase()}`}
            </button>
          ) : null}
        </div>
      </div>

      <div className="card">
        <div className="toolbar px-3 sm:px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="relative w-full sm:w-auto flex-1 sm:flex-initial">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
            <input
              className="input search-input pl-9"
              placeholder={config.searchPlaceholder ?? `Search ${config.title.toLowerCase()}…`}
              value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
            />
          </div>
          {config.filters?.length ? (
            <button
              className="btn btn-sm"
              onClick={() => setShowFilters((s) => !s)}
              style={activeFilters ? { borderColor: 'var(--brand)', color: 'var(--brand)' } : undefined}
            >
              <SlidersHorizontal size={14} /> Filters{activeFilters ? ` · ${activeFilters}` : ''}
            </button>
          ) : null}
          {toolbarExtra}
          <div className="ml-auto text-[12px] muted mono">
            {isFetching ? 'Updating…' : `${total.toLocaleString('en-IN')} records`}
          </div>
        </div>

        {showFilters && config.filters?.length ? (
          <div className="toolbar px-3 sm:px-4 py-3" style={{ borderBottom: '1px solid var(--line)', background: 'var(--surface-2)' }}>
            {config.filters.map((f) => (
              <select
                key={f.key}
                className="select w-full sm:w-auto sm:min-w-[150px]"
                value={filters[f.key] ?? ''}
                onChange={(e) => {
                  setFilters((prev) => ({ ...prev, [f.key]: e.target.value }));
                  setPage(1);
                }}
              >
                <option value="">All {f.label.toLowerCase()}</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            ))}
            <button className="btn btn-ghost btn-sm" onClick={() => setFilters({})}>Clear</button>
          </div>
        ) : null}

        {children ? children(rows, {
          loading: isLoading,
          onRowClick: handleRowClick,
          openCreate,
          sort,
          dir,
          onSort,
          emptyTitle,
          emptyBody,
        }) : (
          <DataTable
            columns={cols}
            rows={rows}
            loading={isLoading}
            onRowClick={handleRowClick}
            sort={sort}
            dir={dir}
            onSort={onSort}
            emptyTitle={emptyTitle}
            emptyBody={emptyBody}
            emptyAction={
              !hideCreate && can(`${config.permission}:write`) ? (
                <button className="btn btn-primary btn-sm" onClick={openCreate}>
                  <Plus size={14} /> {config.createLabel ?? 'Create'}
                </button>
              ) : undefined
            }
          />
        )}

        {renderRowExtra ? <div>{rows.map((r) => <div key={r.id}>{renderRowExtra(r)}</div>)}</div> : null}

        {total > pageSize ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="text-[12px] muted">
              Page {page} of {pages} · showing {rows.length} of {total}
            </div>
            <div className="flex gap-1.5">
              <button className="btn btn-sm btn-icon" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft size={15} />
              </button>
              <button className="btn btn-sm btn-icon" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <RecordDrawer
        config={config}
        record={selected}
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          if (initialRecordId) onCloseDeepLink?.();
        }}
        onSaved={(row) => setSelected(row)}
        extra={renderDrawerExtra ? renderDrawerExtra(selected) : undefined}
      />
    </div>
  );
}
