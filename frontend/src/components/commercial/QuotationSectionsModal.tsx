import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CheckSquare, RotateCcw, Square } from 'lucide-react';
import { Modal } from '@/components/ui/Primitives';
import {
  applySectionPreset,
  type DocumentType,
  normalizeSections,
  type ProposalSection,
} from '@/lib/proposalTemplates';

interface Props {
  open: boolean;
  sections: ProposalSection[];
  documentType: DocumentType;
  onClose: () => void;
  onApply: (nextSections: ProposalSection[]) => void;
}

export function QuotationSectionsModal({ open, sections, documentType, onClose, onApply }: Props) {
  const [draft, setDraft] = useState<ProposalSection[]>([]);

  useEffect(() => {
    if (open) {
      setDraft(normalizeSections(sections, documentType));
    }
  }, [open, sections, documentType]);

  const selectedCount = draft.filter((s) => s.enabled).length;

  const toggle = (key: string) => {
    setDraft((prev) => prev.map((s) => (s.key === key ? { ...s, enabled: !s.enabled } : s)));
  };

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.length) return;
    setDraft((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next.map((s, i) => ({ ...s, order: i }));
    });
  };

  const applyPreset = (preset: 'erp' | 'commercial' | 'technical' | 'combined' | 'amc') => {
    setDraft((prev) => applySectionPreset(preset, prev));
  };

  return (
    <Modal
      open={open}
      title="Configure quotation sections"
      onClose={onClose}
      width={720}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-[12.5px] muted">Selected sections</span>
            <span
              className="mono font-bold text-[18px] px-2.5 py-0.5 rounded-[8px]"
              style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}
            >
              {selectedCount}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={selectedCount === 0}
              onClick={() => {
                onApply(draft.map((s, i) => ({ ...s, order: i })));
                onClose();
              }}
            >
              Use selected structure
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="text-[12px] muted">
            Include, remove, rename, or reorder sections. Changes remain editable while in Draft status.
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider muted mr-1">Presets:</span>
            <button type="button" className="btn btn-sm" onClick={() => applyPreset('erp')}>
              ERP (10)
            </button>
            <button type="button" className="btn btn-sm" onClick={() => applyPreset('commercial')}>
              Commercial
            </button>
            <button type="button" className="btn btn-sm" onClick={() => applyPreset('technical')}>
              Technical
            </button>
            <button type="button" className="btn btn-sm" onClick={() => applyPreset('combined')}>
              Combined (All)
            </button>
            <button type="button" className="btn btn-sm" onClick={() => applyPreset('amc')}>
              AMC
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title="Reset to saved structure"
              onClick={() => setDraft(normalizeSections(sections, documentType))}
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>

        <div className="space-y-1.5 max-h-[430px] overflow-y-auto pr-1">
          {draft.map((sec, idx) => (
            <div
              key={sec.key}
              className="flex items-center justify-between gap-3 px-3 py-2 rounded-[9px] transition-colors"
              style={{
                border: `1px solid ${sec.enabled ? 'var(--line-strong, var(--line))' : 'var(--line)'}`,
                background: sec.enabled ? 'var(--surface)' : 'var(--surface-2)',
                opacity: sec.enabled ? 1 : 0.72,
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  onClick={() => toggle(sec.key)}
                  aria-label={sec.enabled ? `Exclude ${sec.title}` : `Include ${sec.title}`}
                >
                  {sec.enabled ? (
                    <CheckSquare size={16} style={{ color: 'var(--brand)' }} />
                  ) : (
                    <Square size={16} className="muted" />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <input
                    className="input"
                    style={{ height: 28, fontSize: 13, fontWeight: 600, paddingLeft: 8, paddingRight: 8 }}
                    value={sec.title}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev.map((s) => (s.key === sec.key ? { ...s, title: e.target.value } : s)),
                      )
                    }
                  />
                  <div className="text-[11px] muted mt-0.5 px-1">Source: {sec.data_source}</div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className={`badge ${sec.mandatory ? 'badge-brand' : ''}`}>
                  {sec.mandatory ? 'Mandatory' : 'Optional'}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-icon"
                    disabled={idx === 0}
                    onClick={() => move(idx, -1)}
                    title="Move section up"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-icon"
                    disabled={idx === draft.length - 1}
                    onClick={() => move(idx, 1)}
                    title="Move section down"
                  >
                    <ArrowDown size={13} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
