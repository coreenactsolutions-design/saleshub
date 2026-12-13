import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export type PlanCode = 'starter' | 'growth' | 'professional' | 'enterprise';
export type BillingCycle = 'annual' | 'monthly';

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

export interface PricingPlan {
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
  mrr: number;
  seats: number;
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

export interface PricingAddon {
  id?: string;
  code: string;
  name: string;
  priceLabel: string;
  billingType: 'monthly' | 'one_time' | 'usage' | 'custom';
  description: string;
  sortOrder: number;
  isActive: boolean;
}

export interface PricingFaq {
  question: string;
  answer: string;
}

export interface PricingCatalog {
  currency: string;
  startingPrice: number;
  trialDays: number;
  gstNote: string;
  addonsNote: string;
  plans: PricingPlan[];
  addons: PricingAddon[];
  faqs: PricingFaq[];
}

export const FALLBACK_PRICING_CATALOG: PricingCatalog = {
  currency: 'INR',
  startingPrice: 399,
  trialDays: 14,
  gstNote:
    'Prices exclude applicable GST. Annual billing is payable upfront. Feature availability and usage limits are subject to plan terms.',
  addonsNote:
    'Third-party messaging, telephony and AI consumption charges are separately disclosed and billed as applicable.',
  plans: [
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
      aiMonthlyCredits: 10000,
      aiMonthlyTokenLimit: 10_000_000,
      aiAgentsEnabled: true,
      ctaLabel: 'Contact sales',
      sortOrder: 4,
      isActive: true,
    },
  ],
  addons: [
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
  ],
  faqs: [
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
  ],
};

export function formatRupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function usePublicPricing() {
  return useQuery<PricingCatalog>({
    queryKey: ['public-pricing'],
    queryFn: async () => {
      const res = await api<{ data: PricingCatalog }>('/public/pricing');
      return res.data;
    },
    placeholderData: FALLBACK_PRICING_CATALOG,
    staleTime: 60_000,
    retry: 1,
  });
}
