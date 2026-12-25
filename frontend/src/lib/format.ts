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
  approved: 'success', rejected: 'danger', sent: 'info', accepted: 'success', expired: 'neutral', reversed: 'danger',
  // leads & transfers
  new: 'brand', assigned: 'info', contacted: 'info', qualified: 'success', disqualified: 'danger', converted: 'success',
  partial: 'warning', rolled_back: 'warning', pending_approval: 'warning',
  available: 'success', busy: 'warning', on_leave: 'danger', offline: 'neutral',
  // tasks
  waiting: 'warning', normal: 'info', urgent: 'danger',
  // opportunities (10-stage ERP pipeline + status + activity status)
  new_opportunity: 'neutral', qualification: 'neutral', discovery: 'info',
  requirement_analysis: 'info', solution_mapping: 'info', demo_presentation: 'brand',
  proposal: 'brand', negotiation: 'warning', final_approval: 'warning',
  won: 'success', lost: 'danger',
  closed_won: 'success', closed_lost: 'danger',
  not_started: 'neutral', follow_up_pending: 'warning', call_completed: 'info',
  meeting_scheduled: 'info', demo_scheduled: 'brand', awaiting_customer: 'warning',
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

const GST_STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '35': 'Andaman & Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh',
};

export const gstStateLabel = (code?: string | null, fallbackState?: string | null) => {
  if (!code && !fallbackState) return '—';
  const norm = code ? code.padStart(2, '0') : '';
  const mapped = norm ? GST_STATES[norm] : undefined;
  const name = mapped ?? fallbackState ?? '';
  if (norm && name) return `${norm} — ${name}`;
  return norm || name || '—';
};

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function wordsBelowThousand(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${wordsBelowThousand(n % 100)}` : ''}`;
}

function intToIndianWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${intToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${wordsBelowThousand(lakh)} Lakh`);
  if (thousand) parts.push(`${wordsBelowThousand(thousand)} Thousand`);
  if (rest) parts.push(wordsBelowThousand(rest));
  return parts.join(' ');
}

export const inrWords = (value: number | string | null | undefined) => {
  const raw = Number(value ?? 0);
  if (!Number.isFinite(raw) || raw < 0) return 'INR Zero Only';
  const whole = Math.floor(raw + 1e-6);
  const paise = Math.round((raw - whole) * 100);
  const rupeePart = `INR ${intToIndianWords(whole)}`;
  if (paise > 0) return `${rupeePart} and ${wordsBelowThousand(paise)} Paise Only`;
  return `${rupeePart} Only`;
};

