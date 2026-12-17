import { badRequest } from './http';

export type MilestonePhase = 'advance' | 'frd' | 'development' | 'uat' | 'go_live' | 'support';
export type PartnerPayoutStatus = 'pending' | 'due' | 'approved' | 'paid';

export const VALID_MILESTONE_PHASES: readonly MilestonePhase[] = [
  'advance',
  'frd',
  'development',
  'uat',
  'go_live',
  'support',
];

export const VALID_PAYOUT_STATUSES: readonly PartnerPayoutStatus[] = [
  'pending',
  'due',
  'approved',
  'paid',
];

export const DEFAULT_IMPLEMENTATION_MILESTONES: Array<{
  name: string;
  phase: MilestonePhase;
  invoice_pct: number;
}> = [
  { name: 'Advance / Kick-off', phase: 'advance', invoice_pct: 30 },
  { name: 'FRD sign-off', phase: 'frd', invoice_pct: 20 },
  { name: 'Development complete', phase: 'development', invoice_pct: 25 },
  { name: 'UAT sign-off', phase: 'uat', invoice_pct: 15 },
  { name: 'Go-live', phase: 'go_live', invoice_pct: 10 },
];

export function roundMoney(val: number): number {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

export function validatePct(raw: unknown, fieldLabel = 'Percentage'): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw badRequest(`${fieldLabel} must be between 0 and 100`);
  }
  return roundMoney(n);
}

export function validateMoney(raw: unknown, fieldLabel = 'Amount'): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw badRequest(`${fieldLabel} must be a non-negative number`);
  }
  return roundMoney(n);
}

export function normalizeMilestonePhase(raw: unknown): MilestonePhase {
  const s = String(raw ?? 'development').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'golive') return 'go_live';
  if ((VALID_MILESTONE_PHASES as readonly string[]).includes(s)) {
    return s as MilestonePhase;
  }
  return 'development';
}

export function computeMilestoneSplit(amountRaw: number, partnerSharePctRaw: number) {
  const amount = roundMoney(Math.max(0, Number(amountRaw) || 0));
  const partnerSharePct = Math.min(100, Math.max(0, roundMoney(Number(partnerSharePctRaw) || 0)));
  const partnerShareAmount = roundMoney((amount * partnerSharePct) / 100);
  const companyShareAmount = roundMoney(amount - partnerShareAmount);
  return {
    amount,
    partnerSharePct,
    partnerShareAmount,
    companyShareAmount,
  };
}

export interface MilestonePlanRowInput {
  id?: string;
  name: string;
  phase?: string;
  due_on?: string | null;
  invoice_pct: number;
  partner_share_pct?: number | null;
  status?: string;
}

export interface ComputedMilestonePlanRow {
  id?: string;
  name: string;
  phase: MilestonePhase;
  due_on: string | null;
  invoice_pct: number;
  amount: number;
  partner_share_pct: number;
  partner_share_amount: number;
  company_share_amount: number;
  sort_order: number;
}

/**
 * Divides a final project value into milestone rows by percentage and calculates
 * each milestone's Partner Share and Company Share cleanly without rounding drift.
 */
export function divideValueIntoMilestones(
  finalValueRaw: number,
  rows: MilestonePlanRowInput[],
  defaultPartnerSharePctRaw: number,
  hasPartner: boolean,
): ComputedMilestonePlanRow[] {
  const finalValue = validateMoney(finalValueRaw, 'Project final value');
  if (!Array.isArray(rows) || rows.length === 0) {
    throw badRequest('At least one milestone is required');
  }
  const defaultPartnerPct = hasPartner
    ? validatePct(defaultPartnerSharePctRaw, 'Partner share %')
    : 0;

  let pctSum = 0;
  const parsed = rows.map((row, idx) => {
    const name = String(row?.name ?? '').trim();
    if (!name) throw badRequest(`Milestone #${idx + 1} requires a name`);
    const pct = validatePct(row.invoice_pct, `Milestone "${name}" %`);
    pctSum += pct;
    const pSharePct = !hasPartner
      ? 0
      : row.partner_share_pct !== undefined && row.partner_share_pct !== null && String(row.partner_share_pct) !== ''
        ? validatePct(row.partner_share_pct, `Milestone "${name}" partner share %`)
        : defaultPartnerPct;
    const dueOn = row.due_on && String(row.due_on).trim() ? String(row.due_on).trim().slice(0, 10) : null;
    return {
      id: row.id,
      name,
      phase: normalizeMilestonePhase(row.phase),
      due_on: dueOn,
      invoice_pct: pct,
      partner_share_pct: pSharePct,
    };
  });

  if (pctSum > 100.01) {
    throw badRequest(`Total milestone percentage (${roundMoney(pctSum)}%) cannot exceed 100%`);
  }

  const isExact100 = Math.abs(pctSum - 100) <= 0.01;
  let runningTotal = 0;

  return parsed.map((item, idx) => {
    const isLast = idx === parsed.length - 1;
    const rawAmount = isLast && isExact100
      ? roundMoney(Math.max(0, finalValue - runningTotal))
      : roundMoney((finalValue * item.invoice_pct) / 100);
    runningTotal = roundMoney(runningTotal + rawAmount);

    const split = computeMilestoneSplit(rawAmount, item.partner_share_pct);
    return {
      id: item.id,
      name: item.name,
      phase: item.phase,
      due_on: item.due_on,
      invoice_pct: item.invoice_pct,
      amount: split.amount,
      partner_share_pct: split.partnerSharePct,
      partner_share_amount: split.partnerShareAmount,
      company_share_amount: split.companyShareAmount,
      sort_order: idx + 1,
    };
  });
}

export async function resolveTenantPartner(
  runner: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> },
  tenantId: string,
  partnerIdRaw: unknown,
  explicitSharePct?: unknown,
): Promise<{ partnerId: string | null; partnerName: string | null; partnerSharePct: number }> {
  const partnerId = typeof partnerIdRaw === 'string' && partnerIdRaw.trim() ? partnerIdRaw.trim() : null;
  if (!partnerId) {
    return { partnerId: null, partnerName: null, partnerSharePct: 0 };
  }
  const res = await runner.query(
    'SELECT id, name, commission_pct FROM partners WHERE tenant_id = $1 AND id = $2',
    [tenantId, partnerId],
  );
  const partner = res.rows[0];
  if (!partner) {
    throw badRequest('Selected partner was not found in this workspace');
  }
  const hasExplicit =
    explicitSharePct !== undefined &&
    explicitSharePct !== null &&
    String(explicitSharePct).trim() !== '';
  const pct = hasExplicit
    ? validatePct(explicitSharePct, 'Partner share %')
    : validatePct(partner.commission_pct ?? 0, 'Partner share %');
  return {
    partnerId: partner.id,
    partnerName: partner.name,
    partnerSharePct: pct,
  };
}
