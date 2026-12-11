import { MODULE_ENTITLEMENTS } from './permissions';

export interface SaasPlan {
  code: 'starter' | 'growth' | 'enterprise';
  name: string;
  tagline: string;
  mrr: number;
  seats: number;
  modules: string[];
  aiTier: 'Basic AI' | 'Growth AI' | 'Enterprise AI';
  aiMonthlyTokenLimit: number;
  aiAgentsEnabled: boolean;
  aiSummary: string;
}

export const SAAS_PLANS: SaasPlan[] = [
  {
    code: 'starter',
    name: 'Starter',
    tagline: 'Core CRM, quotations, GST billing & basic flo AI assistant for small sales teams.',
    mrr: 4999,
    seats: 5,
    modules: ['sales', 'commercial', 'finance'],
    aiTier: 'Basic AI',
    aiMonthlyTokenLimit: 250_000,
    aiAgentsEnabled: false,
    aiSummary: 'Ask flo assistant, email & WhatsApp drafts, lead scoring summaries.',
  },
  {
    code: 'growth',
    name: 'Growth',
    tagline: 'Adds delivery projects, SLA support desk, BI reporting & flo AI copilots.',
    mrr: 14999,
    seats: 25,
    modules: ['sales', 'commercial', 'finance', 'delivery', 'support', 'analytics'],
    aiTier: 'Growth AI',
    aiMonthlyTokenLimit: 1_500_000,
    aiAgentsEnabled: true,
    aiSummary: 'All module copilots, predictive forecasting, ticket triage & AI agents.',
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    tagline: 'Full AI operating platform: all 8 AI agents, automation, portal & high-volume usage.',
    mrr: 39999,
    seats: 100,
    modules: [...MODULE_ENTITLEMENTS],
    aiTier: 'Enterprise AI',
    aiMonthlyTokenLimit: 10_000_000,
    aiAgentsEnabled: true,
    aiSummary: 'Full 8-agent suite, custom knowledge base, ROI analytics & high-volume quota.',
  },
];

export function getPlanSpec(code?: string): SaasPlan {
  return SAAS_PLANS.find((p) => p.code === code) ?? SAAS_PLANS[1];
}
