export const inr = (value: number | string | null | undefined, decimals = 0) => {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  }).format(Number.isFinite(n) ? n : 0);
};

/** Indian short form: ₹4.2L, ₹1.35Cr */
export const inrShort = (value: number | string | null | undefined) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '₹0';
  const abs = Math.abs(n);
  if (abs >= 1e7) return `₹${(n / 1e7).toFixed(abs >= 1e8 ? 0 : 2)}Cr`;
  if (abs >= 1e5) return `₹${(n / 1e5).toFixed(abs >= 1e6 ? 0 : 1)}L`;
  if (abs >= 1e3) return `₹${(n / 1e3).toFixed(0)}K`;
  return `₹${Math.round(n)}`;
};

export const num = (value: number | string | null | undefined) =>
  new Intl.NumberFormat('en-IN').format(Number(value ?? 0));

export const fmtDate = (value?: string | null) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const fmtDateTime = (value?: string | null) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
};

export const date = fmtDate;
export const dateTime = fmtDateTime;

export const relative = (value?: string | null) => {
  if (!value) return '—';
  const d = new Date(value).getTime();
  if (Number.isNaN(d)) return '—';
  const diff = Date.now() - d;
  const mins = Math.round(diff / 60000);
  if (Math.abs(mins) < 1) return 'just now';
  if (Math.abs(mins) < 60) return mins > 0 ? `${mins}m ago` : `in ${-mins}m`;
  const hrs = Math.round(mins / 60);
  if (Math.abs(hrs) < 24) return hrs > 0 ? `${hrs}h ago` : `in ${-hrs}h`;
  const days = Math.round(hrs / 24);
  if (Math.abs(days) < 30) return days > 0 ? `${days}d ago` : `in ${-days}d`;
  return fmtDate(value);
};

export const initials = (name?: string | null) =>
  (name ?? '?')
    .split(' ')
    .filter(Boolean)
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

export const titleCase = (value?: string | null) =>
  (value ?? '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand';

const TONES: Record<string, Tone> = {
  // generic
  active: 'success', inactive: 'neutral', draft: 'neutral', pending: 'warning',
  approved: 'success', rejected: 'danger', sent: 'info', accepted: 'success', expired: 'neutral',
  // leads & transfers
  new: 'brand', assigned: 'info', contacted: 'info', qualified: 'success', disqualified: 'danger', converted: 'success',
  partial: 'warning', rolled_back: 'warning', pending_approval: 'warning',
  available: 'success', busy: 'warning', on_leave: 'danger', offline: 'neutral',
  // tasks
  waiting: 'warning', normal: 'info', urgent: 'danger',
  // opportunities
  qualification: 'neutral', discovery: 'info', proposal: 'brand', negotiation: 'warning', won: 'success', lost: 'danger',
  // invoices
  issued: 'info', partially_paid: 'warning', paid: 'success', overdue: 'danger', void: 'neutral', cancelled: 'neutral',
  // projects
  planning: 'neutral', in_progress: 'info', on_hold: 'warning', uat: 'brand', completed: 'success',
  green: 'success', amber: 'warning', red: 'danger',
  // tickets
  open: 'brand', pending_customer: 'warning', resolved: 'success', closed: 'neutral', reopened: 'danger',
  low: 'neutral', medium: 'info', high: 'warning', critical: 'danger',
  // misc
  scheduled: 'info', running: 'brand', paused: 'warning', submitted: 'warning', done: 'success',
  todo: 'neutral', review: 'brand', blocked: 'danger', renewed: 'success',
  won_deal: 'success', breached: 'danger', within_sla: 'success', amc: 'brand', warranty: 'info', chargeable: 'warning', internal: 'neutral',
};

export const tone = (status?: string | null): Tone => TONES[(status ?? '').toLowerCase()] ?? 'neutral';

export const badgeClass = (status?: string | null) => {
  const t = tone(status);
  return t === 'neutral' ? 'badge' : `badge badge-${t}`;
};
