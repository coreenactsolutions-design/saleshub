import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { Modal } from '@/components/ui/Primitives';
import { inr, titleCase } from '@/lib/format';

export interface MilestonePlanRow {
  id?: string;
  name: string;
  phase: string;
  invoice_pct: number;
  due_on?: string | null;
  partner_share_pct?: number | null;
  status?: string;
  partner_payout_status?: string;
}

export interface MilestonePlanSubmitPayload {
  name?: string;
  final_value: number;
  partner_id: string | null;
  partner_share_pct: number;
  partner_share_notes: string | null;
  milestones: Array<{
    id?: string;
    name: string;
    phase: string;
    invoice_pct: number;
    due_on: string | null;
    partner_share_pct: number | null;
  }>;
}

const PHASES = ['advance', 'frd', 'development', 'uat', 'go_live', 'support'] as const;

const PRESETS: Record<string, Array<{ name: string; phase: string; invoice_pct: number }>> = {
  standard: [
    { name: 'Kick-off & Advance', phase: 'advance', invoice_pct: 30 },
    { name: 'FRD & Blueprint Sign-off', phase: 'frd', invoice_pct: 20 },
    { name: 'Core Build & Configuration', phase: 'development', invoice_pct: 25 },
    { name: 'UAT Sign-off', phase: 'uat', invoice_pct: 15 },
    { name: 'Go-live & Handover', phase: 'go_live', invoice_pct: 10 },
  ],
  three: [
    { name: 'Kick-off & Design', phase: 'advance', invoice_pct: 40 },
    { name: 'Build & UAT Delivery', phase: 'development', invoice_pct: 40 },
    { name: 'Go-live & Hypercare', phase: 'go_live', invoice_pct: 20 },
  ],
  four: [
    { name: 'Phase 1 · Advance & Kick-off', phase: 'advance', invoice_pct: 25 },
    { name: 'Phase 2 · Blueprint & FRD', phase: 'frd', invoice_pct: 25 },
    { name: 'Phase 3 · Build & UAT', phase: 'uat', invoice_pct: 25 },
    { name: 'Phase 4 · Go-live & Closure', phase: 'go_live', invoice_pct: 25 },
  ],
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function defaultDateOffset(days: number): string {
  const d = new Date(Date.now() + days * 86400_000);
  return d.toISOString().slice(0, 10);
}

function computePreview(
  finalValue: number,
  rows: MilestonePlanRow[],
  defaultPartnerPct: number,
  hasPartner: boolean,
) {
  const totalPct = round2(rows.reduce((s, r) => s + (Number(r.invoice_pct) || 0), 0));
  const exactTotal = Math.abs(totalPct - 100) < 0.005;
  let running = 0;

  return rows.map((row, idx) => {
    const pct = Math.max(0, Number(row.invoice_pct) || 0);
    let amount = round2((finalValue * pct) / 100);
    if (exactTotal && idx === rows.length - 1) {
      amount = round2(Math.max(0, finalValue - running));
    }
    running = round2(running + amount);

    const effPartnerPct = hasPartner
      ? Math.max(0, Math.min(100, Number(row.partner_share_pct ?? defaultPartnerPct) || 0))
      : 0;
    const partnerAmt = hasPartner ? round2((amount * effPartnerPct) / 100) : 0;
    const companyAmt = round2(Math.max(0, amount - partnerAmt));

    return {
      ...row,
      amount,
      effPartnerPct,
      partnerAmt,
      companyAmt,
    };
  });
}

export function MilestonePlanModal({
  open,
  title,
  submitLabel,
  isPending,
  showProjectName = false,
  initialProjectName = '',
  initialFinalValue,
  initialPartnerId,
  initialPartnerSharePct,
  initialPartnerNotes = '',
  initialMilestones,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  submitLabel: string;
  isPending: boolean;
  showProjectName?: boolean;
  initialProjectName?: string;
  initialFinalValue: number;
  initialPartnerId?: string | null;
  initialPartnerSharePct?: number | null;
  initialPartnerNotes?: string | null;
  initialMilestones?: MilestonePlanRow[];
  onClose: () => void;
  onSubmit: (payload: MilestonePlanSubmitPayload) => void;
}) {
  const [projectName, setProjectName] = useState(initialProjectName);
  const [finalValue, setFinalValue] = useState(String(initialFinalValue || 0));
  const [partnerId, setPartnerId] = useState(initialPartnerId ?? '');
  const [partnerSharePct, setPartnerSharePct] = useState(String(initialPartnerSharePct ?? 0));
  const [partnerNotes, setPartnerNotes] = useState(initialPartnerNotes ?? '');
  const [rows, setRows] = useState<MilestonePlanRow[]>([]);

  const { data: partnersRes } = useQuery({
    queryKey: ['ref', 'partners'],
    enabled: open,
    queryFn: () => api<{ data: any[] }>('/partners?pageSize=200'),
  });
  const partners = partnersRes?.data ?? [];

  useEffect(() => {
    if (!open) return;
    setProjectName(initialProjectName);
    setFinalValue(String(Number(initialFinalValue) || 0));
    setPartnerId(initialPartnerId ?? '');
    setPartnerSharePct(String(Number(initialPartnerSharePct) || 0));
    setPartnerNotes(initialPartnerNotes ?? '');
    if (initialMilestones && initialMilestones.length > 0) {
      setRows(
        initialMilestones.map((m) => ({
          id: m.id,
          name: m.name,
          phase: m.phase === 'golive' ? 'go_live' : (m.phase || 'development'),
          invoice_pct: Number(m.invoice_pct) || 0,
          due_on: m.due_on ? String(m.due_on).slice(0, 10) : '',
          partner_share_pct: m.partner_share_pct ?? null,
          status: m.status,
          partner_payout_status: m.partner_payout_status,
        })),
      );
    } else {
      setRows(
        PRESETS.standard.map((p, i) => ({
          ...p,
          due_on: defaultDateOffset((i + 1) * 21),
          partner_share_pct: null,
        })),
      );
    }
  }, [
    open,
    initialProjectName,
    initialFinalValue,
    initialPartnerId,
    initialPartnerSharePct,
    initialPartnerNotes,
    initialMilestones,
  ]);

  const numericFinal = Math.max(0, Number(finalValue) || 0);
  const numericPartnerPct = partnerId ? Math.max(0, Math.min(100, Number(partnerSharePct) || 0)) : 0;
  const companyPct = round2(100 - numericPartnerPct);

  const previewRows = useMemo(
    () => computePreview(numericFinal, rows, numericPartnerPct, Boolean(partnerId)),
    [numericFinal, rows, numericPartnerPct, partnerId],
  );

  const totalPct = round2(rows.reduce((s, r) => s + (Number(r.invoice_pct) || 0), 0));
  const totalAmount = round2(previewRows.reduce((s, r) => s + r.amount, 0));
  const totalPartner = round2(previewRows.reduce((s, r) => s + r.partnerAmt, 0));
  const totalCompany = round2(previewRows.reduce((s, r) => s + r.companyAmt, 0));

  const pctValid = rows.length > 0 && totalPct > 0 && totalPct <= 100.01;
  const namesValid = rows.every((r) => r.name.trim().length > 0);
  const projectNameValid = !showProjectName || projectName.trim().length > 0;
  const canSubmit = pctValid && namesValid && projectNameValid && !isPending;

  const applyPreset = (key: keyof typeof PRESETS) => {
    const lockedPaid = rows.filter((r) => r.partner_payout_status === 'paid');
    if (lockedPaid.length > 0) {
      const paidPct = lockedPaid.reduce((s, r) => s + (Number(r.invoice_pct) || 0), 0);
      const rem = Math.max(0, round2(100 - paidPct));
      const tpl = PRESETS[key];
      const tplSum = tpl.reduce((s, p) => s + p.invoice_pct, 0) || 100;
      const added = tpl.map((p, i) => ({
        ...p,
        invoice_pct: round2((p.invoice_pct / tplSum) * rem),
        due_on: defaultDateOffset((lockedPaid.length + i + 1) * 21),
        partner_share_pct: null,
      }));
      setRows([...lockedPaid, ...added]);
      return;
    }
    setRows(
      PRESETS[key].map((p, i) => ({
        ...p,
        due_on: defaultDateOffset((i + 1) * 21),
        partner_share_pct: null,
      })),
    );
  };

  const autoBalanceTo100 = () => {
    if (!rows.length) return;
    const paidSum = rows
      .filter((r) => r.partner_payout_status === 'paid')
      .reduce((s, r) => s + (Number(r.invoice_pct) || 0), 0);
    const editableIndices = rows
      .map((r, i) => (r.partner_payout_status === 'paid' ? -1 : i))
      .filter((i) => i >= 0);
    if (!editableIndices.length) return;
    const targetEditable = Math.max(0, round2(100 - paidSum));
    const currentEditable = editableIndices.reduce((s, i) => s + (Number(rows[i].invoice_pct) || 0), 0);

    const next = [...rows];
    let assigned = 0;
    editableIndices.forEach((idx, pos) => {
      const isLast = pos === editableIndices.length - 1;
      const val = isLast
        ? round2(Math.max(0, targetEditable - assigned))
        : currentEditable > 0
          ? round2(((Number(rows[idx].invoice_pct) || 0) / currentEditable) * targetEditable)
          : round2(targetEditable / editableIndices.length);
      assigned = round2(assigned + val);
      next[idx] = { ...next[idx], invoice_pct: val };
    });
    setRows(next);
  };

  const handlePartnerChange = (nextPartnerId: string) => {
    setPartnerId(nextPartnerId);
    if (!nextPartnerId) {
      setPartnerSharePct('0');
      return;
    }
    const found = partners.find((p) => p.id === nextPartnerId);
    if (found && Number(partnerSharePct || 0) === 0 && Number(found.commission_pct || 0) > 0) {
      setPartnerSharePct(String(found.commission_pct));
    }
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSubmit({
      ...(showProjectName ? { name: projectName.trim() } : {}),
      final_value: numericFinal,
      partner_id: partnerId || null,
      partner_share_pct: numericPartnerPct,
      partner_share_notes: partnerNotes.trim() || null,
      milestones: rows.map((r) => ({
        ...(r.id ? { id: r.id } : {}),
        name: r.name.trim(),
        phase: r.phase || 'development',
        invoice_pct: Number(r.invoice_pct) || 0,
        due_on: r.due_on || null,
        partner_share_pct:
          r.partner_share_pct !== undefined && r.partner_share_pct !== null && String(r.partner_share_pct) !== ''
            ? Number(r.partner_share_pct)
            : null,
      })),
    });
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={() => !isPending && onClose()}
      width={860}
      footer={
        <>
          <button type="button" className="btn btn-sm" disabled={isPending} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!canSubmit}
            onClick={handleSubmit}
          >
            {isPending ? 'Saving…' : submitLabel}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {showProjectName ? (
          <div>
            <label className="label">Project name</label>
            <input
              className="input"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="e.g. Acme Corp — ERP Implementation"
            />
          </div>
        ) : null}

        {/* Final value & partner split controls */}
        <div className="p-3.5 rounded-xl space-y-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
          <div className="flex items-center gap-1.5 text-[11.5px] uppercase tracking-wider muted font-semibold">
            <Users size={13} /> Final Value &amp; Partner Implementation Split
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">Project Final Value (₹)</label>
              <input
                className="input mono"
                type="number"
                min={0}
                step="any"
                value={finalValue}
                onChange={(e) => setFinalValue(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Implementation Partner</label>
              <select
                className="select"
                value={partnerId}
                onChange={(e) => handlePartnerChange(e.target.value)}
              >
                <option value="">In-house delivery (no partner)</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.commission_pct ?? 0}% default)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Partner Share (%)</label>
              <div className="flex items-center gap-2">
                <input
                  className="input mono"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  disabled={!partnerId}
                  value={partnerId ? partnerSharePct : '0'}
                  onChange={(e) => setPartnerSharePct(e.target.value)}
                />
                <span className="text-[11.5px] muted whitespace-nowrap mono">
                  You: {companyPct}%
                </span>
              </div>
            </div>
          </div>

          {/* Visual revenue split strip */}
          <div className="space-y-1.5">
            <div className="h-2 w-full rounded-full overflow-hidden flex" style={{ background: 'var(--surface-3)' }}>
              {numericPartnerPct > 0 ? (
                <div style={{ width: `${numericPartnerPct}%`, background: 'var(--brand)' }} />
              ) : null}
              <div style={{ width: `${companyPct}%`, background: 'var(--success)' }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span>
                Partner implementation share ({numericPartnerPct}%):{' '}
                <strong className="mono" style={{ color: 'var(--brand)' }}>{inr(totalPartner)}</strong>
              </span>
              <span>
                Company retained ({companyPct}%):{' '}
                <strong className="mono" style={{ color: 'var(--success)' }}>{inr(totalCompany)}</strong>
              </span>
            </div>
          </div>

          {partnerId ? (
            <div>
              <label className="label">Partner implementation scope / remarks (optional)</label>
              <input
                className="input"
                value={partnerNotes}
                onChange={(e) => setPartnerNotes(e.target.value)}
                placeholder="e.g. Data migration, module configuration & UAT training"
              />
            </div>
          ) : null}
        </div>

        {/* Milestone % Division section */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold">Milestone Division (% of Final Value)</div>
              <div className="text-[11.5px] muted">
                Divide the won order value into implementation milestones. Each milestone automatically splits Partner &amp; Company shares.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className="btn btn-sm" onClick={() => applyPreset('standard')}>5-Stage</button>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset('three')}>3-Stage</button>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset('four')}>4 × 25%</button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const remaining = Math.max(0, round2(100 - totalPct));
                  setRows((prev) => [
                    ...prev,
                    {
                      name: `Milestone ${prev.length + 1}`,
                      phase: 'development',
                      invoice_pct: remaining,
                      due_on: defaultDateOffset((prev.length + 1) * 21),
                      partner_share_pct: null,
                    },
                  ]);
                }}
              >
                <Plus size={13} /> Add row
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl" style={{ border: '1px solid var(--line)' }}>
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                  <th className="py-2 px-2.5 font-semibold">Milestone</th>
                  <th className="py-2 px-2 font-semibold w-[125px]">Phase</th>
                  <th className="py-2 px-2 font-semibold w-[80px] text-right">% Value</th>
                  <th className="py-2 px-2 font-semibold w-[130px]">Due date</th>
                  <th className="py-2 px-2 font-semibold text-right">Milestone ₹</th>
                  <th className="py-2 px-2 font-semibold text-right">Partner ₹</th>
                  <th className="py-2 px-2 font-semibold text-right">Company ₹</th>
                  <th className="py-2 px-1.5 w-[34px]" />
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, idx) => {
                  const isPaid = row.partner_payout_status === 'paid';
                  return (
                    <tr key={row.id ?? `new-${idx}`} style={{ borderBottom: '1px solid var(--line)' }}>
                      <td className="py-1.5 px-2">
                        <input
                          className="input h-8 text-[12px]"
                          value={row.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, name: val } : r)));
                          }}
                          placeholder="Milestone title"
                        />
                      </td>
                      <td className="py-1.5 px-1.5">
                        <select
                          className="select h-8 text-[12px]"
                          value={row.phase}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, phase: val } : r)));
                          }}
                        >
                          {PHASES.map((ph) => (
                            <option key={ph} value={ph}>{titleCase(ph)}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1.5 px-1.5">
                        <input
                          className="input h-8 text-[12px] text-right mono"
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          disabled={isPaid}
                          value={row.invoice_pct}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, invoice_pct: val } : r)));
                          }}
                        />
                      </td>
                      <td className="py-1.5 px-1.5">
                        <input
                          className="input h-8 text-[12px]"
                          type="date"
                          value={row.due_on ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, due_on: val } : r)));
                          }}
                        />
                      </td>
                      <td className="py-1.5 px-2 text-right mono font-medium whitespace-nowrap">
                        {inr(row.amount)}
                      </td>
                      <td className="py-1.5 px-2 text-right mono whitespace-nowrap" style={{ color: 'var(--brand)' }}>
                        {inr(row.partnerAmt)}
                      </td>
                      <td className="py-1.5 px-2 text-right mono whitespace-nowrap" style={{ color: 'var(--success)' }}>
                        {inr(row.companyAmt)}
                      </td>
                      <td className="py-1.5 px-1 text-center">
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm"
                          disabled={isPaid || rows.length <= 1}
                          title={isPaid ? 'Paid partner milestone cannot be removed' : 'Remove milestone'}
                          onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={13} style={{ color: isPaid ? 'var(--ink-muted)' : 'var(--danger)' }} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: 'var(--surface-2)' }}>
                  <td colSpan={2} className="py-2 px-2.5 font-semibold">
                    Total ({rows.length} milestones)
                  </td>
                  <td
                    className="py-2 px-2 text-right mono font-semibold"
                    style={{
                      color:
                        Math.abs(totalPct - 100) < 0.01
                          ? 'var(--success)'
                          : totalPct > 100.01
                            ? 'var(--danger)'
                            : 'var(--warning)',
                    }}
                  >
                    {totalPct}%
                  </td>
                  <td className="py-2 px-2">
                    {Math.abs(totalPct - 100) >= 0.01 ? (
                      <button
                        type="button"
                        className="text-[11px] font-medium underline"
                        style={{ color: 'var(--brand)' }}
                        onClick={autoBalanceTo100}
                      >
                        Balance to 100%
                      </button>
                    ) : (
                      <span className="text-[11px]" style={{ color: 'var(--success)' }}>100% allocated</span>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right mono font-semibold whitespace-nowrap">{inr(totalAmount)}</td>
                  <td className="py-2 px-2 text-right mono font-semibold whitespace-nowrap" style={{ color: 'var(--brand)' }}>
                    {inr(totalPartner)}
                  </td>
                  <td className="py-2 px-2 text-right mono font-semibold whitespace-nowrap" style={{ color: 'var(--success)' }}>
                    {inr(totalCompany)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          {totalPct > 100.01 ? (
            <div className="text-[12px]" style={{ color: 'var(--danger)' }}>
              Total milestone percentage ({totalPct}%) exceeds 100%. Reduce percentages or click “Balance to 100%”.
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
