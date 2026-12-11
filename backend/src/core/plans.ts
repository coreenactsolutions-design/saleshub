import { MODULE_ENTITLEMENTS } from './permissions';

export interface SaasPlan {
  code: 'starter' | 'growth' | 'enterprise';
  name: string;
  tagline: string;
  mrr: number;
  seats: number;
  modules: string[];
}

export const SAAS_PLANS: SaasPlan[] = [
  {
    code: 'starter',
    name: 'Starter',
    tagline: 'Core CRM, quotations & GST billing for small sales teams.',
    mrr: 4999,
    seats: 5,
    modules: ['sales', 'commercial', 'finance'],
  },
  {
    code: 'growth',
    name: 'Growth',
    tagline: 'Adds delivery projects, SLA support desk & BI reporting.',
    mrr: 14999,
    seats: 25,
    modules: ['sales', 'commercial', 'finance', 'delivery', 'support', 'analytics'],
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    tagline: 'Full platform: campaigns, partners, automation & customer portal.',
    mrr: 39999,
    seats: 100,
    modules: [...MODULE_ENTITLEMENTS],
  },
];

export function getPlanSpec(code?: string): SaasPlan {
  return SAAS_PLANS.find((p) => p.code === code) ?? SAAS_PLANS[1];
}
