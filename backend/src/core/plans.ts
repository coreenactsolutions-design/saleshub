import type { RequestHandler } from 'express';
import { one, query } from '../db';
import { ApiError } from './http';
import type { AuthContext } from '../middleware/auth';

export type PlanCode = 'starter' | 'growth' | 'professional' | 'enterprise';

export interface PlanFeatureFlags {
  multi_pipeline: boolean;
  advanced_lead_allocation: boolean;
  custom_workflows: boolean;
  google_sheets_sync: boolean;
  google_sheets_advanced: boolean;
  ai_recommendations: boolean;
  ai_assistant: boolean;
  predictive_lead_scoring: boolean;
  opportunity_insights: boolean;
  sales_forecasting: boolean;
  custom_dashboards: boolean;
  api_access: boolean;
  audit_logs: boolean;
  multi_branch: boolean;
  priority_support: boolean;
}

export type PlanFeatureKey = keyof PlanFeatureFlags;

export interface SaasPlan {
  code: PlanCode;
  name: string;
  shortName: string;
  tagline: string;
  badgeText: string | null;
  isPopular: boolean;
  isCustom: boolean;
  currency: string;
  annualPricePerUser: number;
  monthlyPricePerUser: number;
  annualTotalPerUser: number;
  /** Backwards-compatible monthly base MRR (annual price * default seats, or custom reference). */
  mrr: number;
  /** Default seat allocation provisioned for new workspaces on this plan. */
  seats: number;
  /** Maximum active users permitted by this plan (enforced server-side). */
  maxUsers: number;
  trialDays: number;
  modules: string[];
  features: string[];
  featureFlags: PlanFeatureFlags;
  aiTier: string;
  aiMonthlyCredits: number;
  aiMonthlyTokenLimit: number;
  aiAgentsEnabled: boolean;
  ctaLabel: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt?: string;
}

export interface SaasAddon {
  id?: string;
  code: string;
  name: string;
  priceLabel: string;
  billingType: 'monthly' | 'one_time' | 'usage' | 'custom';
  description: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt?: string;
}

export interface PricingFaq {
  question: string;
  answer: string;
}

export const PRICING_GST_NOTE =
  'Prices exclude applicable GST. Annual billing is payable upfront. Feature availability and usage limits are subject to plan terms.';

export const PRICING_ADDONS_NOTE =
  'Third-party messaging, telephony and AI consumption charges are separately disclosed and billed as applicable.';

export const PRICING_FAQS: PricingFaq[] = [
  {
    question: 'Can I try Flo360 before purchasing?',
    answer:
      'Yes. You can start a 14-day free trial with access to Professional features, subject to trial usage limits. No credit card is required to begin.',
  },
  {
    question: 'Can I change my plan later?',
    answer:
      'Yes. You can upgrade your plan anytime as your team grows, and changes take effect smoothly without losing leads, pipeline history, or GST records.',
  },
  {
    question: 'Is pricing per user?',
    answer:
      'Yes. All standard subscription plans (Starter, Growth, and Professional) are priced per user per month. Annual billing is payable upfront.',
  },
  {
    question: 'Are there any setup charges?',
    answer:
      'Standard self-onboarding is completely free. Optional data migration, custom workflow development, and dedicated onboarding services are available as add-ons.',
  },
  {
    question: 'Does Flo360 support Indian businesses?',
    answer:
      'Yes. Flo360 is built for Indian commercial workflows with GST-compliant billing (CGST/SGST/IGST), INR currency formatting, HSN/SAC rate cards, and Indian sales team hierarchies.',
  },
  {
    question: 'Does Flo360 include AI?',
    answer:
      'Yes. AI lead and task recommendations plus opportunity insights are included from the Growth plan onward. The full AI sales assistant, predictive lead scoring, and AI agents are available in Professional and Enterprise plans, subject to monthly AI usage allowances.',
  },
  {
    question: 'Can we get customised enterprise pricing?',
    answer:
      'Yes. Contact our sales team for custom multi-branch licensing, volume pricing, custom AI usage allowances, dedicated onboarding, and SLA-based support.',
  },
];

export const DEFAULT_SAAS_PLANS: SaasPlan[] = [
  {
    code: 'starter',
    name: 'Flo360 Starter',
    shortName: 'Starter',
    tagline: 'Everything you need to organise your sales.',
    badgeText: null,
    isPopular: false,
    isCustom: false,
    currency: 'INR',
    annualPricePerUser: 399,
    monthlyPricePerUser: 499,
    annualTotalPerUser: 4788,
    mrr: 1995,
    seats: 5,
    maxUsers: 5,
    trialDays: 14,
    modules: ['sales', 'commercial', 'finance'],
    features: [
      'Lead & contact management',
      'Account management',
      'Single sales pipeline',
      'Tasks and activities',
      'Single & bulk lead allocation',
      'Lead transfer',
      'Basic dashboards and reports',
      'Import & export',
      'Standard user permissions',
      'Email notifications',
    ],
    featureFlags: {
      multi_pipeline: false,
      advanced_lead_allocation: false,
      custom_workflows: false,
      google_sheets_sync: false,
      google_sheets_advanced: false,
      ai_recommendations: false,
      ai_assistant: false,
      predictive_lead_scoring: false,
      opportunity_insights: false,
      sales_forecasting: false,
      custom_dashboards: false,
      api_access: false,
      audit_logs: false,
      multi_branch: false,
      priority_support: false,
    },
    aiTier: 'Standard',
    aiMonthlyCredits: 0,
    aiMonthlyTokenLimit: 0,
    aiAgentsEnabled: false,
    ctaLabel: 'Start free trial',
    sortOrder: 1,
    isActive: true,
  },
  {
    code: 'growth',
    name: 'Flo360 Growth',
    shortName: 'Growth',
    tagline: 'Automate sales and improve team productivity.',
    badgeText: 'Most popular',
    isPopular: true,
    isCustom: false,
    currency: 'INR',
    annualPricePerUser: 799,
    monthlyPricePerUser: 999,
    annualTotalPerUser: 9588,
    mrr: 19975,
    seats: 25,
    maxUsers: 25,
    trialDays: 14,
    modules: ['sales', 'commercial', 'finance', 'delivery', 'support', 'analytics', 'automation'],
    features: [
      'Everything in Starter',
      'Multiple sales pipelines',
      'Advanced lead allocation',
      'Custom fields and workflows',
      'Automated follow-up reminders',
      'Team performance dashboards',
      'Advanced sales reports',
      'Google Sheets two-way sync',
      'AI lead and task recommendations',
      'Opportunity insights',
      'Activity timeline and history',
      'Advanced role permissions',
    ],
    featureFlags: {
      multi_pipeline: true,
      advanced_lead_allocation: true,
      custom_workflows: true,
      google_sheets_sync: true,
      google_sheets_advanced: false,
      ai_recommendations: true,
      ai_assistant: false,
      predictive_lead_scoring: false,
      opportunity_insights: true,
      sales_forecasting: false,
      custom_dashboards: false,
      api_access: false,
      audit_logs: false,
      multi_branch: false,
      priority_support: false,
    },
    aiTier: 'Growth AI',
    aiMonthlyCredits: 500,
    aiMonthlyTokenLimit: 500_000,
    aiAgentsEnabled: false,
    ctaLabel: 'Start free trial',
    sortOrder: 2,
    isActive: true,
  },
  {
    code: 'professional',
    name: 'Flo360 Professional',
    shortName: 'Professional',
    tagline: 'Advanced intelligence for ambitious sales teams.',
    badgeText: null,
    isPopular: false,
    isCustom: false,
    currency: 'INR',
    annualPricePerUser: 1299,
    monthlyPricePerUser: 1599,
    annualTotalPerUser: 15588,
    mrr: 64950,
    seats: 50,
    maxUsers: 50,
    trialDays: 14,
    modules: ['sales', 'commercial', 'finance', 'delivery', 'support', 'marketing', 'analytics', 'automation', 'portal'],
    features: [
      'Everything in Growth',
      'AI sales assistant',
      'Predictive lead scoring',
      'AI opportunity analysis',
      'AI-generated follow-up suggestions',
      'Sales forecasting',
      'Advanced workflow automation',
      'Custom dashboards',
      'Advanced API access',
      'Advanced Google Sheets controls',
      'Audit logs',
      'Priority support',
    ],
    featureFlags: {
      multi_pipeline: true,
      advanced_lead_allocation: true,
      custom_workflows: true,
      google_sheets_sync: true,
      google_sheets_advanced: true,
      ai_recommendations: true,
      ai_assistant: true,
      predictive_lead_scoring: true,
      opportunity_insights: true,
      sales_forecasting: true,
      custom_dashboards: true,
      api_access: true,
      audit_logs: true,
      multi_branch: false,
      priority_support: true,
    },
    aiTier: 'Professional AI',
    aiMonthlyCredits: 2500,
    aiMonthlyTokenLimit: 2_500_000,
    aiAgentsEnabled: true,
    ctaLabel: 'Start free trial',
    sortOrder: 3,
    isActive: true,
  },
  {
    code: 'enterprise',
    name: 'Flo360 Enterprise',
    shortName: 'Enterprise',
    tagline: 'For organisations with complex sales operations, multiple teams and custom integration requirements.',
    badgeText: null,
    isPopular: false,
    isCustom: true,
    currency: 'INR',
    annualPricePerUser: 0,
    monthlyPricePerUser: 0,
    annualTotalPerUser: 0,
    mrr: 0,
    seats: 100,
    maxUsers: 500,
    trialDays: 14,
    modules: ['sales', 'commercial', 'finance', 'delivery', 'support', 'marketing', 'partners', 'analytics', 'automation', 'portal'],
    features: [
      'Multi-branch and territory management',
      'Advanced approval workflows',
      'Custom API and integrations',
      'Dedicated onboarding and migration',
      'Custom AI usage allowances',
      'SLA-based support',
    ],
    featureFlags: {
      multi_pipeline: true,
      advanced_lead_allocation: true,
      custom_workflows: true,
      google_sheets_sync: true,
      google_sheets_advanced: true,
      ai_recommendations: true,
      ai_assistant: true,
      predictive_lead_scoring: true,
      opportunity_insights: true,
      sales_forecasting: true,
      custom_dashboards: true,
      api_access: true,
      audit_logs: true,
      multi_branch: true,
      priority_support: true,
    },
    aiTier: 'Enterprise AI',
    aiMonthlyCredits: 10_000,
    aiMonthlyTokenLimit: 10_000_000,
    aiAgentsEnabled: true,
    ctaLabel: 'Contact sales',
    sortOrder: 4,
    isActive: true,
  },
];

export const DEFAULT_SAAS_ADDONS: SaasAddon[] = [
  {
    code: 'whatsapp_business',
    name: 'WhatsApp Business integration',
    priceLabel: 'From ₹499/month',
    billingType: 'monthly',
    description: 'Official WhatsApp Business messaging templates, delivery tracking, and CRM timeline sync.',
    sortOrder: 1,
    isActive: true,
  },
  {
    code: 'ai_credit_pack',
    name: 'Additional AI credit pack',
    priceLabel: 'From ₹499/month',
    billingType: 'monthly',
    description: 'Top-up monthly AI allowances for high-volume lead scoring, copilot drafts, and agent runs.',
    sortOrder: 2,
    isActive: true,
  },
  {
    code: 'data_migration',
    name: 'Data migration',
    priceLabel: 'From ₹5,000',
    billingType: 'one_time',
    description: 'Assisted import, deduplication, and field mapping from Zoho, Freshsales, Tally, or spreadsheets.',
    sortOrder: 3,
    isActive: true,
  },
  {
    code: 'custom_workflow_dev',
    name: 'Custom workflow development',
    priceLabel: 'From ₹7,500',
    billingType: 'one_time',
    description: 'Bespoke approval chains, GST billing triggers, and automated territory assignment rules.',
    sortOrder: 4,
    isActive: true,
  },
  {
    code: 'dedicated_onboarding',
    name: 'Dedicated onboarding',
    priceLabel: '₹5,000–₹15,000',
    billingType: 'one_time',
    description: 'Hands-on implementation workshop, admin training, and 7-day go-live rollout support.',
    sortOrder: 5,
    isActive: true,
  },
  {
    code: 'sms_telephony',
    name: 'SMS and telephony',
    priceLabel: 'Usage-based',
    billingType: 'usage',
    description: 'Click-to-call, call logging, and transactional SMS alerts billed on actual consumption.',
    sortOrder: 6,
    isActive: true,
  },
  {
    code: 'custom_integrations',
    name: 'Custom integrations',
    priceLabel: 'Quotation',
    billingType: 'custom',
    description: 'Tailored ERP, accounting, webhook, and multi-system API integrations scoped to your stack.',
    sortOrder: 7,
    isActive: true,
  },
];

// Export synchronous catalog for compatibility with sync helpers and tests
export const SAAS_PLANS: SaasPlan[] = DEFAULT_SAAS_PLANS;

export function getPlanSpec(code?: string): SaasPlan {
  return DEFAULT_SAAS_PLANS.find((p) => p.code === code) ?? DEFAULT_SAAS_PLANS[1];
}

function mergeFeatureFlags(code: string, raw: unknown): PlanFeatureFlags {
  const base = getPlanSpec(code).featureFlags;
  if (!raw || typeof raw !== 'object') return { ...base };
  const merged: Record<string, boolean> = { ...base };
  for (const key of Object.keys(base) as PlanFeatureKey[]) {
    if (typeof (raw as Record<string, unknown>)[key] === 'boolean') {
      merged[key] = Boolean((raw as Record<string, unknown>)[key]);
    }
  }
  return merged as unknown as PlanFeatureFlags;
}

function mapDbPlanRow(row: any): SaasPlan {
  const fallback = getPlanSpec(row.code);
  const annualPrice = Number(row.annual_price_per_user ?? fallback.annualPricePerUser);
  const monthlyPrice = Number(row.monthly_price_per_user ?? fallback.monthlyPricePerUser);
  const annualTotal = Number(row.annual_total_per_user ?? annualPrice * 12);
  const defaultSeats = Number(row.default_seats ?? fallback.seats);
  const maxUsers = Number(row.max_users ?? fallback.maxUsers);
  const isCustom = Boolean(row.is_custom);
  return {
    code: row.code as PlanCode,
    name: String(row.name ?? fallback.name),
    shortName: String(row.short_name ?? fallback.shortName),
    tagline: String(row.tagline ?? fallback.tagline),
    badgeText: row.badge_text ?? null,
    isPopular: Boolean(row.is_popular),
    isCustom,
    currency: String(row.currency ?? 'INR'),
    annualPricePerUser: annualPrice,
    monthlyPricePerUser: monthlyPrice,
    annualTotalPerUser: annualTotal,
    mrr: isCustom ? 0 : annualPrice * defaultSeats,
    seats: defaultSeats,
    maxUsers,
    trialDays: Number(row.trial_days ?? 14),
    modules: Array.isArray(row.modules) ? row.modules : fallback.modules,
    features: Array.isArray(row.features) ? row.features : fallback.features,
    featureFlags: mergeFeatureFlags(row.code, row.feature_flags),
    aiTier: String(row.ai_tier ?? fallback.aiTier),
    aiMonthlyCredits: Number(row.ai_monthly_credits ?? fallback.aiMonthlyCredits),
    aiMonthlyTokenLimit: Number(row.ai_monthly_token_limit ?? fallback.aiMonthlyTokenLimit),
    aiAgentsEnabled: Boolean(row.ai_agents_enabled),
    ctaLabel: String(row.cta_label ?? fallback.ctaLabel),
    sortOrder: Number(row.sort_order ?? fallback.sortOrder),
    isActive: row.is_active !== false,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
  };
}

function mapDbAddonRow(row: any): SaasAddon {
  return {
    id: row.id,
    code: String(row.code),
    name: String(row.name),
    priceLabel: String(row.price_label),
    billingType: (row.billing_type || 'monthly') as SaasAddon['billingType'],
    description: String(row.description ?? ''),
    sortOrder: Number(row.sort_order ?? 0),
    isActive: row.is_active !== false,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
  };
}

export async function listDbPlans(includeInactive = false): Promise<SaasPlan[]> {
  try {
    const rows = await query(
      `SELECT * FROM saas_plans ${includeInactive ? '' : 'WHERE is_active = true'} ORDER BY sort_order ASC, code ASC`,
    );
    if (rows.length > 0) return rows.map(mapDbPlanRow);
  } catch {
    // fallback if called before migration
  }
  return DEFAULT_SAAS_PLANS;
}

export interface QueryRunner {
  query: (text: string, params?: any[]) => Promise<{ rows: any[] }>;
}

async function runOne<T extends Record<string, any> = any>(
  sql: string,
  params: any[],
  runner?: QueryRunner,
): Promise<T | null> {
  if (runner) {
    const res = await runner.query(sql, params);
    return (res.rows[0] as T) ?? null;
  }
  return one<T>(sql, params);
}

export async function getDbPlanSpec(code?: string, runner?: QueryRunner): Promise<SaasPlan> {
  const target = code || 'growth';
  try {
    const row = await runOne('SELECT * FROM saas_plans WHERE code = $1 LIMIT 1', [target], runner);
    if (row) return mapDbPlanRow(row);
    const fallbackRow = await runOne("SELECT * FROM saas_plans WHERE code = 'growth' LIMIT 1", [], runner);
    if (fallbackRow) return mapDbPlanRow(fallbackRow);
  } catch {
    // fallback
  }
  return getPlanSpec(target);
}

export async function listDbAddons(includeInactive = false): Promise<SaasAddon[]> {
  try {
    const rows = await query(
      `SELECT * FROM saas_addons ${includeInactive ? '' : 'WHERE is_active = true'} ORDER BY sort_order ASC, name ASC`,
    );
    if (rows.length > 0) return rows.map(mapDbAddonRow);
  } catch {
    // fallback
  }
  return DEFAULT_SAAS_ADDONS;
}

export interface TenantEffectiveEntitlements {
  tenantMode: 'internal' | 'saas';
  assignedPlanCode: PlanCode;
  effectivePlanCode: PlanCode;
  plan: SaasPlan;
  isTrialing: boolean;
  trialExpired: boolean;
  trialEndsOn: string | null;
  seatLimit: number;
  seatsUsed: number;
  featureFlags: PlanFeatureFlags;
  aiMonthlyCredits: number;
  aiMonthlyTokenLimit: number;
  aiAgentsEnabled: boolean;
}

export async function getTenantEffectiveEntitlements(
  tenantId: string,
  knownMode?: string,
  runner?: QueryRunner,
): Promise<TenantEffectiveEntitlements> {
  const row = await runOne<{
    mode: string;
    plan: string;
    status: string;
    trial_ends_on: string | null;
    sub_plan: string | null;
    sub_status: string | null;
    seats: number | null;
    seats_used: number | null;
  }>(
    `SELECT t.mode, t.plan, t.status, t.trial_ends_on::text AS trial_ends_on,
            s.plan AS sub_plan, s.status AS sub_status, s.seats, s.seats_used
       FROM tenants t
       LEFT JOIN subscriptions s ON s.tenant_id = t.id
      WHERE t.id = $1
      LIMIT 1`,
    [tenantId],
    runner,
  );

  const mode = (row?.mode ?? knownMode ?? 'saas') as 'internal' | 'saas';
  const assignedPlanCode = (row?.sub_plan ?? row?.plan ?? 'growth') as PlanCode;

  if (mode === 'internal') {
    const enterprise = await getDbPlanSpec('enterprise', runner);
    return {
      tenantMode: 'internal',
      assignedPlanCode,
      effectivePlanCode: 'enterprise',
      plan: enterprise,
      isTrialing: false,
      trialExpired: false,
      trialEndsOn: null,
      seatLimit: Math.max(Number(row?.seats ?? 500), enterprise.maxUsers),
      seatsUsed: Number(row?.seats_used ?? 0),
      featureFlags: enterprise.featureFlags,
      aiMonthlyCredits: enterprise.aiMonthlyCredits,
      aiMonthlyTokenLimit: enterprise.aiMonthlyTokenLimit,
      aiAgentsEnabled: true,
    };
  }

  const trialEndsOn = row?.trial_ends_on ?? null;
  const isTrialStatus = row?.status === 'trial' || row?.sub_status === 'trialing';
  let isTrialing = false;
  let trialExpired = false;

  if (isTrialStatus) {
    if (trialEndsOn) {
      const endDate = new Date(`${trialEndsOn}T23:59:59.999Z`);
      if (!Number.isNaN(endDate.getTime()) && endDate.getTime() < Date.now()) {
        trialExpired = true;
      } else {
        isTrialing = true;
      }
    } else {
      isTrialing = true;
    }
  }

  // Per Flo360 pricing terms: 14-day free trial provides access to Professional features, subject to trial usage limits.
  const effectivePlanCode: PlanCode = isTrialing && assignedPlanCode !== 'enterprise'
    ? 'professional'
    : assignedPlanCode;

  const assignedPlan = await getDbPlanSpec(assignedPlanCode, runner);
  const effectivePlan =
    effectivePlanCode === assignedPlanCode ? assignedPlan : await getDbPlanSpec(effectivePlanCode, runner);

  const subSeats = row?.seats !== null && row?.seats !== undefined ? Number(row.seats) : assignedPlan.seats;
  // Respect live Super Admin maxUsers cap while allowing explicit enterprise overrides above default
  const seatLimit = assignedPlan.isCustom
    ? Math.max(subSeats, assignedPlan.seats)
    : Math.min(subSeats, assignedPlan.maxUsers);

  return {
    tenantMode: 'saas',
    assignedPlanCode: assignedPlan.code,
    effectivePlanCode: effectivePlan.code,
    plan: effectivePlan,
    isTrialing,
    trialExpired,
    trialEndsOn,
    seatLimit: Math.max(1, seatLimit),
    seatsUsed: Number(row?.seats_used ?? 0),
    featureFlags: effectivePlan.featureFlags,
    aiMonthlyCredits: effectivePlan.aiMonthlyCredits,
    aiMonthlyTokenLimit: effectivePlan.aiMonthlyTokenLimit,
    aiAgentsEnabled: effectivePlan.aiAgentsEnabled,
  };
}

const FEATURE_UPGRADE_HINTS: Record<PlanFeatureKey, { label: string; minPlan: string }> = {
  multi_pipeline: { label: 'Multiple sales pipelines', minPlan: 'Flo360 Growth' },
  advanced_lead_allocation: { label: 'Advanced lead allocation', minPlan: 'Flo360 Growth' },
  custom_workflows: { label: 'Custom fields and workflows', minPlan: 'Flo360 Growth' },
  google_sheets_sync: { label: 'Google Sheets two-way sync', minPlan: 'Flo360 Growth' },
  google_sheets_advanced: { label: 'Advanced Google Sheets controls', minPlan: 'Flo360 Professional' },
  ai_recommendations: { label: 'AI lead and task recommendations', minPlan: 'Flo360 Growth' },
  ai_assistant: { label: 'AI sales assistant & agents', minPlan: 'Flo360 Professional' },
  predictive_lead_scoring: { label: 'Predictive lead scoring', minPlan: 'Flo360 Professional' },
  opportunity_insights: { label: 'Opportunity insights', minPlan: 'Flo360 Growth' },
  sales_forecasting: { label: 'Sales forecasting', minPlan: 'Flo360 Professional' },
  custom_dashboards: { label: 'Custom dashboards', minPlan: 'Flo360 Professional' },
  api_access: { label: 'Advanced API access', minPlan: 'Flo360 Professional' },
  audit_logs: { label: 'Audit logs', minPlan: 'Flo360 Professional' },
  multi_branch: { label: 'Multi-branch & territory management', minPlan: 'Flo360 Enterprise' },
  priority_support: { label: 'Priority support', minPlan: 'Flo360 Professional' },
};

export async function assertTenantPlanFeature(
  ctx: AuthContext,
  feature: PlanFeatureKey,
  customMessage?: string,
): Promise<TenantEffectiveEntitlements> {
  const ent = await getTenantEffectiveEntitlements(ctx.tenantId, ctx.tenantMode);
  if (ent.tenantMode === 'internal') return ent;

  if (ent.trialExpired) {
    throw new ApiError(
      403,
      'Your 14-day Flo360 free trial has ended. Choose a subscription plan in Settings → Billing to continue.',
      'trial_expired',
      { feature, plan: ent.assignedPlanCode, trialEndsOn: ent.trialEndsOn },
    );
  }

  if (!ent.featureFlags[feature]) {
    const hint = FEATURE_UPGRADE_HINTS[feature];
    throw new ApiError(
      403,
      customMessage ??
        `${hint.label} requires ${hint.minPlan} or higher. Your workspace is currently on ${ent.plan.name}.`,
      'plan_feature_locked',
      { feature, currentPlan: ent.assignedPlanCode, requiredPlan: hint.minPlan },
    );
  }

  return ent;
}

export function requirePlanFeature(feature: PlanFeatureKey, customMessage?: string): RequestHandler {
  return async (req, _res, next) => {
    try {
      await assertTenantPlanFeature(req.ctx, feature, customMessage);
      next();
    } catch (err) {
      next(err);
    }
  };
}
