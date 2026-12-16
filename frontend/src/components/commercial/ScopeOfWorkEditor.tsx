import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Layers,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { QuotationContentMaster, ScopeOfWorkItem } from '@/lib/proposalTemplates';

interface Props {
  items: ScopeOfWorkItem[];
  onChange: (next: ScopeOfWorkItem[]) => void;
  disabled?: boolean;
  masters?: QuotationContentMaster[];
  onDirty?: () => void;
}

const DEFAULT_NEW_ROW = (index: number): ScopeOfWorkItem => ({
  id: `sow-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  phase: `${index + 1}. Phase`,
  activity: '',
  description: '',
  sub_description: '',
  responsible_party: 'Vendor Implementation Team',
  duration: '1 Week',
  deliverable: '',
  dependencies: '',
  remarks: '',
  sort_order: index,
});

export function ScopeOfWorkEditor({ items, onChange, disabled, masters = [], onDirty }: Props) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [selectedMasterId, setSelectedMasterId] = useState('');

  const commit = (next: ScopeOfWorkItem[]) => {
    onChange(next.map((it, idx) => ({ ...it, sort_order: idx })));
    onDirty?.();
  };

  const updateRow = (idx: number, patch: Partial<ScopeOfWorkItem>) => {
    commit(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const moveRow = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const copy = [...items];
    const [picked] = copy.splice(idx, 1);
    copy.splice(target, 0, picked);
    commit(copy);
  };

  const duplicateRow = (idx: number) => {
    const src = items[idx];
    const clone: ScopeOfWorkItem = {
      ...src,
      id: `sow-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      activity: src.activity ? `${src.activity} (Copy)` : '',
    };
    const copy = [...items];
    copy.splice(idx + 1, 0, clone);
    commit(copy);
    setExpandedIds((prev) => ({ ...prev, [clone.id]: true }));
  };

  const addRow = () => {
    const row = DEFAULT_NEW_ROW(items.length);
    commit([...items, row]);
    setExpandedIds((prev) => ({ ...prev, [row.id]: true }));
  };

  const insertMaster = (mode: 'replace' | 'append') => {
    const m = masters.find((x) => x.id === selectedMasterId);
    if (!m || !Array.isArray(m.scope_items)) return;
    const cloned = m.scope_items.map((it, idx) => ({
      ...it,
      id: `sow-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      sort_order: mode === 'append' ? items.length + idx : idx,
    }));
    commit(mode === 'replace' ? cloned : [...items, ...cloned]);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allExpanded = items.length > 0 && items.every((it) => expandedIds[it.id]);
  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      items.forEach((it) => {
        next[it.id] = true;
      });
      setExpandedIds(next);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers size={14} style={{ color: 'var(--brand)' }} />
          <span className="text-[12.5px] font-semibold">
            Structured Scope of Work ({items.length} {items.length === 1 ? 'phase/activity' : 'phases & activities'})
          </span>
          {items.length > 0 ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm text-[11.5px]"
              onClick={toggleExpandAll}
            >
              {allExpanded ? 'Collapse details' : 'Expand all activity details'}
            </button>
          ) : null}
        </div>

        {!disabled ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {masters.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <select
                  className="select"
                  style={{ height: 30, fontSize: 12, minWidth: 200 }}
                  value={selectedMasterId}
                  onChange={(e) => setSelectedMasterId(e.target.value)}
                >
                  <option value="">Insert from Scope Master…</option>
                  {masters.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title} ({m.scope_items?.length ?? 0} phases)
                    </option>
                  ))}
                </select>
                {selectedMasterId ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => insertMaster('replace')}
                      title="Replace current Scope of Work rows with selected master"
                    >
                      <Sparkles size={12} /> Replace
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => insertMaster('append')}
                      title="Append master phases after existing rows"
                    >
                      Append
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
            <button type="button" className="btn btn-sm" onClick={addRow}>
              <Plus size={13} /> Add phase / activity
            </button>
          </div>
        ) : null}
      </div>

      {items.length === 0 ? (
        <div className="rounded-[10px] px-4 py-6 text-center" style={{ border: '1px dashed var(--line-strong)', background: 'var(--surface-2)' }}>
          <div className="text-[13px] font-medium">No structured Scope of Work phases yet</div>
          <div className="text-[12px] muted mt-1">
            Add phases manually or insert a pre-built template from the Scope of Work Master above.
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((row, idx) => {
            const isExpanded = Boolean(expandedIds[row.id]);
            return (
              <div
                key={row.id || idx}
                className="rounded-[10px] overflow-hidden"
                style={{ border: '1px solid var(--line)', background: 'var(--surface)' }}
              >
                <div
                  className="grid grid-cols-1 md:grid-cols-[28px_150px_1.3fr_1fr_110px_1fr_auto] gap-2 items-center px-3 py-2"
                  style={{ background: isExpanded ? 'var(--surface-2)' : 'transparent' }}
                >
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-icon"
                    onClick={() => toggleExpand(row.id)}
                    title={isExpanded ? 'Hide detailed fields' : 'Show description, dependencies & remarks'}
                  >
                    {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>

                  <div>
                    <div className="text-[10px] uppercase tracking-wider muted mb-0.5 md:hidden">Phase</div>
                    <input
                      className="input"
                      style={{ height: 30, fontSize: 12, fontWeight: 600 }}
                      value={row.phase}
                      placeholder="1. Discovery"
                      disabled={disabled}
                      onChange={(e) => updateRow(idx, { phase: e.target.value })}
                    />
                  </div>

                  <div>
                    <div className="text-[10px] uppercase tracking-wider muted mb-0.5 md:hidden">Activity</div>
                    <input
                      className="input"
                      style={{ height: 30, fontSize: 12 }}
                      value={row.activity}
                      placeholder="Activity title (e.g. Requirement workshops)"
                      disabled={disabled}
                      onChange={(e) => updateRow(idx, { activity: e.target.value })}
                    />
                  </div>

                  <div>
                    <div className="text-[10px] uppercase tracking-wider muted mb-0.5 md:hidden">Responsible party</div>
                    <input
                      className="input"
                      style={{ height: 30, fontSize: 12 }}
                      value={row.responsible_party}
                      placeholder="Responsible party"
                      disabled={disabled}
                      onChange={(e) => updateRow(idx, { responsible_party: e.target.value })}
                    />
                  </div>

                  <div>
                    <div className="text-[10px] uppercase tracking-wider muted mb-0.5 md:hidden">Duration</div>
                    <input
                      className="input"
                      style={{ height: 30, fontSize: 12 }}
                      value={row.duration}
                      placeholder="1-2 Weeks"
                      disabled={disabled}
                      onChange={(e) => updateRow(idx, { duration: e.target.value })}
                    />
                  </div>

                  <div>
                    <div className="text-[10px] uppercase tracking-wider muted mb-0.5 md:hidden">Deliverable</div>
                    <input
                      className="input"
                      style={{ height: 30, fontSize: 12 }}
                      value={row.deliverable}
                      placeholder="Deliverable output"
                      disabled={disabled}
                      onChange={(e) => updateRow(idx, { deliverable: e.target.value })}
                    />
                  </div>

                  <div className="flex items-center gap-0.5 justify-end">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm text-[11px]"
                      onClick={() => toggleExpand(row.id)}
                    >
                      {isExpanded ? 'Hide' : 'Details'}
                    </button>
                    {!disabled ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-icon"
                          disabled={idx === 0}
                          onClick={() => moveRow(idx, -1)}
                          title="Move up"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-icon"
                          disabled={idx === items.length - 1}
                          onClick={() => moveRow(idx, 1)}
                          title="Move down"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-icon"
                          onClick={() => duplicateRow(idx)}
                          title="Duplicate row"
                        >
                          <Copy size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-icon"
                          style={{ color: 'var(--danger)' }}
                          onClick={() => commit(items.filter((_, i) => i !== idx))}
                          title="Remove activity"
                        >
                          <Trash2 size={12} />
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                {isExpanded ? (
                  <div
                    className="grid grid-cols-1 md:grid-cols-2 gap-3 px-4 py-3"
                    style={{ borderTop: '1px solid var(--line)', background: 'var(--surface-2)' }}
                  >
                    <div>
                      <label className="label text-[11px]">Description</label>
                      <textarea
                        className="textarea text-[12px]"
                        rows={2}
                        value={row.description}
                        placeholder="Detailed activity description and execution scope…"
                        disabled={disabled}
                        onChange={(e) => updateRow(idx, { description: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label text-[11px]">Sub-description</label>
                      <textarea
                        className="textarea text-[12px]"
                        rows={2}
                        value={row.sub_description}
                        placeholder="Sub-tasks, workshops, modules covered…"
                        disabled={disabled}
                        onChange={(e) => updateRow(idx, { sub_description: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label text-[11px]">Dependencies</label>
                      <input
                        className="input text-[12px]"
                        style={{ height: 32 }}
                        value={row.dependencies}
                        placeholder="Prerequisites or prior milestone sign-offs…"
                        disabled={disabled}
                        onChange={(e) => updateRow(idx, { dependencies: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label text-[11px]">Remarks</label>
                      <input
                        className="input text-[12px]"
                        style={{ height: 32 }}
                        value={row.remarks}
                        placeholder="Notes, assumptions, or acceptance criteria…"
                        disabled={disabled}
                        onChange={(e) => updateRow(idx, { remarks: e.target.value })}
                      />
                    </div>
                  </div>
                ) : (row.description || row.dependencies || row.remarks) ? (
                  <div
                    className="px-4 py-1.5 text-[11.5px] muted flex flex-wrap gap-x-4 gap-y-0.5 cursor-pointer"
                    style={{ borderTop: '1px solid var(--line-soft, var(--line))' }}
                    onClick={() => toggleExpand(row.id)}
                  >
                    {row.description ? <span className="truncate max-w-[520px]">{row.description}</span> : null}
                    {row.dependencies ? <span><strong>Dep:</strong> {row.dependencies}</span> : null}
                    {row.remarks ? <span><strong>Remarks:</strong> {row.remarks}</span> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
