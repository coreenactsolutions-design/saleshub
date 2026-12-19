import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { Badge, EmptyState, Progress, Spinner } from '@/components/ui/Primitives';
import { fmtDate, fmtDateTime, inr, num, titleCase } from '@/lib/format';
import type { Column } from '@/lib/resources';

interface Props {
  columns: Column[];
  rows: any[];
  loading?: boolean;
  onRowClick?: (row: any) => void;
  sort?: string;
  dir?: 'asc' | 'desc';
  onSort?: (key: string) => void;
  emptyTitle?: string;
  emptyBody?: string;
  emptyAction?: React.ReactNode;
  selectedIds?: string[];
  onToggleSelect?: (row: any) => void;
  onToggleSelectAll?: (selectableRows: any[], checked: boolean) => void;
  isRowSelectable?: (row: any) => boolean;
  rowActionsLabel?: string;
  renderRowActions?: (row: any) => React.ReactNode;
}

function cellValue(row: any, col: Column) {
  if (col.render) return col.render(row);
  const raw = row[col.key];
  switch (col.type) {
    case 'money':
      return <span className="mono">{inr(raw)}</span>;
    case 'num':
      return <span className="mono">{raw === null || raw === undefined ? '—' : num(raw)}</span>;
    case 'date':
      return <span className="muted">{fmtDate(raw)}</span>;
    case 'datetime':
      return <span className="muted">{fmtDateTime(raw)}</span>;
    case 'badge':
      return raw === null || raw === undefined ? <span className="muted">—</span> : <Badge value={String(raw)} />;
    case 'tags':
      return Array.isArray(raw) && raw.length
        ? <span className="flex flex-wrap gap-1">{raw.slice(0, 2).map((t: string) => <span key={t} className="badge">{t}</span>)}</span>
        : <span className="muted">—</span>;
    case 'progress':
      return <Progress value={Number(raw) || 0} />;
    case 'sub':
      return (
        <div>
          <div className="cell-strong">{raw ?? '—'}</div>
          {col.subKey ? <div className="cell-sub">{row[col.subKey] ?? '—'}</div> : null}
        </div>
      );
    case 'owner':
      return <span>{raw ?? 'Unassigned'}</span>;
    default: {
      if (raw === null || raw === undefined || raw === '') return <span className="muted">—</span>;
      if (typeof raw === 'boolean') return <Badge value={String(raw)} />;
      return <span>{titleCase(String(raw)) === String(raw) ? String(raw) : titleCase(String(raw))}</span>;
    }
  }
}

export function DataTable({
  columns, rows, loading, onRowClick, sort, dir, onSort, emptyTitle, emptyBody, emptyAction,
  selectedIds, onToggleSelect, onToggleSelectAll, isRowSelectable, rowActionsLabel, renderRowActions,
}: Props) {
  if (loading) return <Spinner />;
  if (!rows.length) {
    return <EmptyState title={emptyTitle ?? 'Nothing here yet'} body={emptyBody} action={emptyAction} />;
  }

  const selectable = Boolean(onToggleSelect);
  const selectableRows = selectable ? rows.filter((r) => (isRowSelectable ? isRowSelectable(r) : true)) : [];
  const selectedSet = new Set(selectedIds ?? []);
  const allSelected = selectableRows.length > 0 && selectableRows.every((r) => selectedSet.has(r.id));

  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            {selectable ? (
              <th style={{ width: 38 }} onClick={(e) => e.stopPropagation()}>
                {onToggleSelectAll ? (
                  <input
                    type="checkbox"
                    aria-label="Select all visible rows"
                    checked={allSelected}
                    disabled={selectableRows.length === 0}
                    onChange={(e) => onToggleSelectAll(selectableRows, e.target.checked)}
                  />
                ) : null}
              </th>
            ) : null}
            {columns.map((col) => (
              <th
                key={col.key}
                className={onSort ? 'sortable' : ''}
                style={{ textAlign: col.align === 'right' ? 'right' : 'left', width: col.width }}
                onClick={() => onSort?.(col.key)}
              >
                <span className="inline-flex items-center gap-1">
                  {col.label}
                  {onSort && sort === col.key
                    ? dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />
                    : onSort ? <ChevronsUpDown size={11} style={{ opacity: 0.35 }} /> : null}
                </span>
              </th>
            ))}
            {renderRowActions ? <th style={{ textAlign: 'right', width: '1%' }}>{rowActionsLabel ?? ''}</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const canSelect = selectable && (isRowSelectable ? isRowSelectable(row) : true);
            const checked = selectedSet.has(row.id);
            return (
              <tr key={row.id} onClick={() => onRowClick?.(row)}>
                {selectable ? (
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.subject ?? row.name ?? row.code ?? 'row'}`}
                      checked={checked}
                      disabled={!canSelect}
                      onChange={() => canSelect && onToggleSelect?.(row)}
                    />
                  </td>
                ) : null}
                {columns.map((col) => (
                  <td key={col.key} className={col.align === 'right' ? 'num' : ''}>
                    {cellValue(row, col)}
                  </td>
                ))}
                {renderRowActions ? (
                  <td className="num" onClick={(e) => e.stopPropagation()}>
                    {renderRowActions(row)}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
