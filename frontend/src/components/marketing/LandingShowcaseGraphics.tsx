import { Check, FileText, Mail, Phone, TrendingUp, User } from 'lucide-react';
import { inrShort } from '@/lib/format';

export interface ShowcaseMetrics {
  totalLeads: number;
  activeDeals: number;
  weightedPipeline: number;
  gstInvoicesIssued: number;
  slaAdherencePct: number;
}

/**
 * Hero laptop + overlapping smartphone device mockup displaying Flo360 CRM screens.
 */
export function HeroDeviceShowcase({ metrics }: { metrics: ShowcaseMetrics }) {
  const leadsCount = metrics.totalLeads > 0 ? metrics.totalLeads : 148;
  const dealsCount = metrics.activeDeals > 0 ? metrics.activeDeals : 42;
  const pipelineAmt = metrics.weightedPipeline > 0 ? inrShort(metrics.weightedPipeline) : '₹48.6L';

  const deals = [
    { name: 'Aster Manufacturing — ERP Rollout', stage: 'Proposal', prob: '65%', val: '₹14.5L', owner: 'PM' },
    { name: 'BrightPath Logistics — Multi-Branch', stage: 'Negotiation', prob: '80%', val: '₹9.2L', owner: 'AN' },
    { name: 'Kaveri MedTech — GST Billing Suite', stage: 'Qualified', prob: '45%', val: '₹8.7L', owner: 'SR' },
    { name: 'Indus ColdChain — SLA Portal', stage: 'Closed Won', prob: '100%', val: '₹16.2L', owner: 'DK' },
  ];

  return (
    <div className="relative mx-auto w-full max-w-[540px] pt-2 pb-4 select-none">
      {/* Laptop Frame */}
      <div className="relative mr-6 sm:mr-12">
        <div
          className="rounded-t-[16px] p-[9px] sm:p-[11px] shadow-2xl"
          style={{
            background: 'linear-gradient(145deg, #1b1e23 0%, #0f1114 100%)',
            border: '1px solid #2e333b',
          }}
        >
          {/* Webcam dot */}
          <div className="mx-auto mb-1.5 h-1.5 w-1.5 rounded-full bg-[#39404a]" />

          {/* Laptop Screen */}
          <div className="overflow-hidden rounded-[6px] bg-white text-[#232b34] border border-[#dce6ed]">
            {/* App Top Bar */}
            <div className="flex items-center justify-between px-3 py-2 bg-[#232b35] text-white text-[10px]">
              <div className="flex items-center gap-2.5">
                <span className="font-bold tracking-tight text-[#94d13d]">Flo360</span>
                <span className="text-white/40">|</span>
                <span className="text-white/90 font-medium">Opportunities &amp; Pipeline</span>
              </div>
              <div className="flex items-center gap-2 text-[9px] text-white/75">
                <span className="hidden sm:inline">Weighted: <strong className="text-white">{pipelineAmt}</strong></span>
                <span className="h-4 w-4 rounded-full bg-[#3a8fd2] text-[8px] font-bold grid place-items-center text-white">RD</span>
              </div>
            </div>

            {/* Inner Workspace Split */}
            <div className="grid grid-cols-[92px_1fr] min-h-[218px] sm:min-h-[246px]">
              {/* Dark mini sidebar */}
              <div className="bg-[#f4f8fb] border-r border-[#e4edf3] p-2.5 space-y-1.5 text-[9.5px] text-[#52606d]">
                <div className="font-semibold text-[#232b35] bg-white rounded px-2 py-1 shadow-xs border border-[#e3ecf2]">
                  Sales Board
                </div>
                <div className="px-2 py-0.5">Leads ({leadsCount})</div>
                <div className="px-2 py-0.5">Quotations</div>
                <div className="px-2 py-0.5">GST Invoices</div>
                <div className="px-2 py-0.5">Projects</div>
                <div className="px-2 py-0.5">SLA Portal</div>
                <div className="mt-4 pt-2 border-t border-[#e4edf3] px-1">
                  <div className="text-[8px] uppercase tracking-wider text-[#8492a0]">Active Deals</div>
                  <div className="text-[13px] font-bold text-[#2b8cbe] tabular-nums">{dealsCount}</div>
                </div>
              </div>

              {/* Right Content: KPIs + Opportunity List */}
              <div className="p-3 bg-white">
                <div className="flex items-center justify-between mb-2.5">
                  <div className="text-[11px] font-semibold text-[#242c35]">Active Revenue Funnel</div>
                  <span className="text-[9px] font-semibold text-[#669d23]">+14% this quarter</span>
                </div>

                {/* Mini summary bars */}
                <div className="grid grid-cols-3 gap-2 mb-3">
                  <div className="rounded bg-[#f5f9fc] border border-[#e5eef5] px-2 py-1.5">
                    <div className="text-[8px] text-[#6d7c8a]">Pipeline</div>
                    <div className="text-[11px] font-bold text-[#242c35] tabular-nums">{pipelineAmt}</div>
                  </div>
                  <div className="rounded bg-[#f5f9fc] border border-[#e5eef5] px-2 py-1.5">
                    <div className="text-[8px] text-[#6d7c8a]">Win Rate</div>
                    <div className="text-[11px] font-bold text-[#2b8cbe] tabular-nums">28.4%</div>
                  </div>
                  <div className="rounded bg-[#f5f9fc] border border-[#e5eef5] px-2 py-1.5">
                    <div className="text-[8px] text-[#6d7c8a]">SLA Health</div>
                    <div className="text-[11px] font-bold text-[#5f9620] tabular-nums">{metrics.slaAdherencePct}%</div>
                  </div>
                </div>

                {/* Table rows */}
                <div className="border border-[#e7eff5] rounded overflow-hidden">
                  <div className="grid grid-cols-[1.6fr_0.8fr_0.55fr_0.6fr] bg-[#f7fafc] px-2.5 py-1 text-[8px] font-semibold text-[#6f7e8c] border-b border-[#e7eff5]">
                    <span>Account / Opportunity</span>
                    <span>Stage</span>
                    <span className="text-right">Prob</span>
                    <span className="text-right">Value</span>
                  </div>
                  {deals.map((d) => (
                    <div
                      key={d.name}
                      className="grid grid-cols-[1.6fr_0.8fr_0.55fr_0.6fr] items-center px-2.5 py-1.5 text-[9px] border-b last:border-b-0 border-[#eff4f8]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="h-4 w-4 rounded-full bg-[#e6f2fa] text-[#2881b5] text-[7.5px] font-bold grid place-items-center shrink-0">
                          {d.owner}
                        </span>
                        <span className="truncate font-medium text-[#2c353e]">{d.name}</span>
                      </div>
                      <span className="text-[#4a5a68] truncate">{d.stage}</span>
                      <span className="text-right tabular-nums text-[#2b8cbe] font-semibold">{d.prob}</span>
                      <span className="text-right tabular-nums font-semibold text-[#232b35]">{d.val}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Laptop Base Hinge & Lip */}
        <div className="relative mx-auto h-3 w-[108%] -ml-[4%] rounded-b-[12px] bg-gradient-to-b from-[#d9dfe4] via-[#c7cfd6] to-[#9fa8b2] shadow-md flex justify-center">
          <div className="h-1 w-16 rounded-b-md bg-[#8d96a0]" />
        </div>
      </div>

      {/* Overlapping Smartphone Mockup on Bottom Right */}
      <div
        className="absolute right-0 bottom-0 w-[132px] sm:w-[152px] rounded-[22px] p-[6px] shadow-2xl"
        style={{
          background: 'linear-gradient(155deg, #22262c 0%, #0f1115 100%)',
          border: '1px solid #3c424c',
        }}
      >
        <div className="mx-auto mb-1 h-1 w-8 rounded-full bg-[#363c46]" />
        <div className="overflow-hidden rounded-[16px] bg-white text-[#232b34] border border-[#dce6ed]">
          <div className="bg-[#232b35] text-white px-2.5 py-2 flex items-center justify-between text-[9px]">
            <span className="font-bold text-[#94d13d]">Flo360</span>
            <span className="text-[8px] text-white/75">Lead Card</span>
          </div>
          <div className="p-2.5 space-y-2">
            <div>
              <div className="text-[10px] font-bold text-[#222a32] leading-tight">Aster Manufacturing</div>
              <div className="text-[8px] text-[#6d7c8a]">Priya Menon · Proposal</div>
            </div>
            <div className="rounded bg-[#f1f8fd] border border-[#dcecf7] p-2">
              <div className="flex items-center justify-between text-[8px] text-[#596875]">
                <span>Deal Value</span>
                <span className="font-bold text-[#2b8cbe]">₹14.5L</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#dcecf7] overflow-hidden">
                <div className="h-full w-[72%] rounded-full bg-[#8bc53f]" />
              </div>
            </div>
            <div className="space-y-1 text-[8px] text-[#4b5966]">
              <div className="flex items-center gap-1.5">
                <Phone size={9} className="text-[#2b8cbe]" />
                <span>Follow-up call 4:00 PM</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Mail size={9} className="text-[#2b8cbe]" />
                <span>GST Quote QT-2048 sent</span>
              </div>
              <div className="flex items-center gap-1.5">
                <FileText size={9} className="text-[#8bc53f]" />
                <span>Approved for Delivery</span>
              </div>
            </div>
            <div className="pt-1">
              <div className="w-full rounded bg-[#8bc53f] py-1 text-center text-[8.5px] font-semibold text-white">
                Convert to Invoice
              </div>
            </div>
          </div>
        </div>
        <div className="mx-auto mt-1.5 h-2.5 w-2.5 rounded-full border border-[#444b57]" />
      </div>
    </div>
  );
}

/**
 * Minimalist friendly standing person illustration for the "Sound familiar?" centerpiece.
 */
export function PainPointCharacterIllustration() {
  return (
    <svg
      viewBox="0 0 180 260"
      className="w-32 sm:w-36 h-auto mx-auto select-none"
      aria-hidden="true"
    >
      {/* Subtle floor shadow */}
      <ellipse cx="90" cy="246" rx="42" ry="7" fill="#dce6ec" />
      {/* Shoes */}
      <ellipse cx="75" cy="242" rx="11" ry="5" fill="#4f4842" />
      <ellipse cx="105" cy="242" rx="11" ry="5" fill="#4f4842" />
      {/* Trousers */}
      <path d="M68 152 L88 152 L83 238 L69 238 Z" fill="#9c8a72" />
      <path d="M92 152 L112 152 L111 238 L97 238 Z" fill="#8f7d66" />
      {/* Belt */}
      <rect x="66" y="146" width="48" height="7" rx="2" fill="#4a4038" />
      {/* Torso / Shirt */}
      <path d="M60 88 C60 80 120 80 120 88 L116 148 L64 148 Z" fill="#4a4846" />
      {/* Rolled sleeves / Arms */}
      <path d="M60 90 L44 128 L55 133 L66 105 Z" fill="#4a4846" />
      <path d="M120 90 L136 128 L125 133 L114 105 Z" fill="#4a4846" />
      {/* Forearms */}
      <path d="M45 129 L58 152 L66 148 L54 127 Z" fill="#f0c8a8" />
      <path d="M135 129 L122 152 L114 148 L126 127 Z" fill="#f0c8a8" />
      {/* Neck */}
      <rect x="83" y="69" width="14" height="14" rx="4" fill="#e9bea0" />
      {/* Head */}
      <circle cx="90" cy="49" r="23" fill="#f3cbb0" />
      {/* Hair */}
      <path
        d="M67 45 C67 24 113 22 113 45 C107 34 95 33 88 33 C78 33 72 38 67 45 Z"
        fill="#6b4b35"
      />
      {/* Facial details */}
      <circle cx="82" cy="48" r="2.1" fill="#3a2f2a" />
      <circle cx="98" cy="48" r="2.1" fill="#3a2f2a" />
      <path d="M84 58 Q90 61 96 58" stroke="#8a5f49" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Clean vector studio portrait avatars for testimonials (no broken external URLs).
 */
export function CustomerAvatarIllustration({ variant }: { variant: 'raghav' | 'kavita' }) {
  if (variant === 'raghav') {
    return (
      <svg viewBox="0 0 140 140" className="w-full h-full" aria-hidden="true">
        <defs>
          <linearGradient id="avatarBgR" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#d9e8f2" />
            <stop offset="100%" stopColor="#bfd6e6" />
          </linearGradient>
        </defs>
        <rect width="140" height="140" fill="url(#avatarBgR)" />
        {/* Shoulders / Jacket */}
        <path d="M22 140 C26 105 48 94 70 94 C92 94 114 105 118 140 Z" fill="#2f3c48" />
        <path d="M56 95 L70 118 L84 95 Z" fill="#ffffff" />
        {/* Neck */}
        <rect x="61" y="76" width="18" height="22" rx="8" fill="#d9a585" />
        {/* Face */}
        <ellipse cx="70" cy="56" rx="22" ry="26" fill="#e5b394" />
        {/* Hair */}
        <path d="M47 52 C46 28 94 26 93 52 C88 38 78 36 70 36 C60 36 52 41 47 52 Z" fill="#2b2420" />
        {/* Glasses */}
        <rect x="55" y="50" width="12" height="9" rx="2.5" fill="none" stroke="#2c353d" strokeWidth="1.8" />
        <rect x="73" y="50" width="12" height="9" rx="2.5" fill="none" stroke="#2c353d" strokeWidth="1.8" />
        <line x1="67" y1="54" x2="73" y2="54" stroke="#2c353d" strokeWidth="1.8" />
        <circle cx="61" cy="54.5" r="1.6" fill="#2b2420" />
        <circle cx="79" cy="54.5" r="1.6" fill="#2b2420" />
        <path d="M62 67 Q70 72 78 67" stroke="#995f46" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 140 140" className="w-full h-full" aria-hidden="true">
      <defs>
        <linearGradient id="avatarBgK" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e2edf4" />
          <stop offset="100%" stopColor="#c7dbe8" />
        </linearGradient>
      </defs>
      <rect width="140" height="140" fill="url(#avatarBgK)" />
      {/* Back Hair */}
      <ellipse cx="70" cy="64" rx="31" ry="34" fill="#3a2822" />
      {/* Shoulders */}
      <path d="M24 140 C28 106 48 96 70 96 C92 96 112 106 116 140 Z" fill="#334a5e" />
      <path d="M58 97 L70 116 L82 97 Z" fill="#edf4f8" />
      {/* Neck */}
      <rect x="62" y="76" width="16" height="22" rx="7" fill="#dfb091" />
      {/* Face */}
      <ellipse cx="70" cy="56" rx="21" ry="25" fill="#eabca0" />
      {/* Front Hair */}
      <path d="M48 50 C48 28 92 28 92 50 C85 38 75 37 64 40 C55 42 51 45 48 50 Z" fill="#3a2822" />
      <circle cx="62" cy="54" r="1.8" fill="#2c221e" />
      <circle cx="78" cy="54" r="1.8" fill="#2c221e" />
      <path d="M62 66 Q70 72 78 66" stroke="#a4614d" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Monochrome customer logo row matching the reference page's partner strip.
 */
export function ClientLogoStrip() {
  const logos = [
    { name: 'Veritas Group', style: 'tracking-wide font-semibold text-[14px]' },
    { name: 'NIMBUS', style: 'bg-[#2c333a] text-white px-2.5 py-1 text-[11px] font-bold tracking-widest' },
    { name: 'Aster Precision', style: 'font-serif italic text-[16px] font-semibold' },
    { name: 'KAVERI', style: 'font-serif tracking-[0.14em] text-[15px] font-bold text-[#3c6089]' },
    { name: 'IndusChain', style: 'font-bold tracking-tight text-[14px] text-[#3e648c]' },
    { name: 'coreenact', style: 'font-bold tracking-tight text-[15px] text-[#45505b]' },
    { name: 'brightpath', style: 'font-extrabold tracking-tighter text-[16px] text-[#d97706]' },
  ];

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-8 sm:gap-x-11 gap-y-4">
      {logos.map((logo) => (
        <span key={logo.name} className={`select-none opacity-85 ${logo.style}`}>
          {logo.name}
        </span>
      ))}
    </div>
  );
}

/**
 * Card 1 Illustration: Connected contact nodes along a sales workflow path.
 */
export function SalesFunnelNodesGraphic() {
  return (
    <div className="mx-auto my-5 grid place-items-center">
      <div className="h-28 w-28 rounded-full bg-[#e9f4fb] grid place-items-center">
        <svg viewBox="0 0 120 110" className="w-24 h-24" aria-hidden="true">
          <path
            d="M36 28 H78 C90 28 90 54 78 54 H42 C30 54 30 82 42 82 H82"
            fill="none"
            stroke="#2f93cc"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {/* Node 1 */}
          <circle cx="32" cy="28" r="12" fill="#e9f4fb" stroke="#2f93cc" strokeWidth="2.8" />
          <circle cx="32" cy="25" r="3.5" fill="#2f93cc" />
          <path d="M25 35 C25 31 39 31 39 35" stroke="#2f93cc" strokeWidth="2" fill="none" strokeLinecap="round" />

          {/* Node 2 */}
          <circle cx="88" cy="54" r="12" fill="#e9f4fb" stroke="#2f93cc" strokeWidth="2.8" />
          <circle cx="88" cy="51" r="3.5" fill="#2f93cc" />
          <path d="M81 61 C81 57 95 57 95 61" stroke="#2f93cc" strokeWidth="2" fill="none" strokeLinecap="round" />

          {/* Node 3 */}
          <circle cx="86" cy="82" r="12" fill="#e9f4fb" stroke="#2f93cc" strokeWidth="2.8" />
          <circle cx="86" cy="79" r="3.5" fill="#2f93cc" />
          <path d="M79 89 C79 85 93 85 93 89" stroke="#2f93cc" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
}

/**
 * Card 2 Illustration: Miniature Sales Dashboard UI screen.
 */
export function SalesDashboardMiniGraphic() {
  const bars = [26, 44, 38, 62, 54, 78, 88];
  return (
    <div className="mx-auto my-5 w-full max-w-[260px] rounded-md border border-[#d6e2ea] bg-white shadow-sm overflow-hidden text-left select-none">
      <div className="flex items-center justify-between px-2.5 py-1.5 bg-[#f4f8fb] border-b border-[#e2ecf3] text-[8.5px] font-semibold text-[#33404d]">
        <span>Sales Dashboard</span>
        <span className="inline-flex items-center gap-1 text-[#2b8cbe]">
          <TrendingUp size={9} /> Target 112%
        </span>
      </div>
      <div className="p-2.5 space-y-2">
        <div className="grid grid-cols-3 gap-1.5 text-[7.5px]">
          <div className="rounded bg-[#f7fafc] border border-[#e7eff5] px-1.5 py-1">
            <div className="text-[#788794]">Revenue</div>
            <div className="font-bold text-[#222b33] tabular-nums">₹64.2L</div>
          </div>
          <div className="rounded bg-[#f7fafc] border border-[#e7eff5] px-1.5 py-1">
            <div className="text-[#788794]">Target</div>
            <div className="font-bold text-[#2b8cbe] tabular-nums">₹58.0L</div>
          </div>
          <div className="rounded bg-[#f7fafc] border border-[#e7eff5] px-1.5 py-1">
            <div className="text-[#788794]">Deals</div>
            <div className="font-bold text-[#5e961f] tabular-nums">42 won</div>
          </div>
        </div>
        <div className="flex items-end gap-1.5 h-14 px-2 pt-2 pb-1 rounded bg-[#fafcfe] border border-[#ecf2f7]">
          {bars.map((h, i) => (
            <div
              key={i}
              className="flex-1 rounded-t-xs"
              style={{
                height: `${h}%`,
                background: i >= 5 ? '#8cc63f' : '#4a9cd4',
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Card 3 Illustration: Miniature Quotation & Estimate Builder UI screen.
 */
export function QuotationEstimateMiniGraphic() {
  return (
    <div className="mx-auto my-5 w-full max-w-[260px] rounded-md border border-[#d6e2ea] bg-white shadow-sm overflow-hidden text-left select-none">
      <div className="flex items-center justify-between px-2.5 py-1.5 bg-[#232b35] text-white text-[8.5px]">
        <span className="font-semibold">Quotation #QT-2048</span>
        <span className="text-[#94d13d] font-medium">CGST + SGST</span>
      </div>
      <div className="p-2.5 space-y-1.5 text-[8px]">
        <div className="grid grid-cols-[1.5fr_0.5fr_0.7fr] font-semibold text-[#6a7885] border-b border-[#edf2f6] pb-1">
          <span>Line Item</span>
          <span className="text-right">GST</span>
          <span className="text-right">Amount</span>
        </div>
        <div className="grid grid-cols-[1.5fr_0.5fr_0.7fr] text-[#2c353e]">
          <span className="truncate">Enterprise CRM Licenses</span>
          <span className="text-right tabular-nums">18%</span>
          <span className="text-right tabular-nums font-semibold">₹3,20,000</span>
        </div>
        <div className="grid grid-cols-[1.5fr_0.5fr_0.7fr] text-[#2c353e]">
          <span className="truncate">Implementation &amp; Data Sync</span>
          <span className="text-right tabular-nums">18%</span>
          <span className="text-right tabular-nums font-semibold">₹1,00,000</span>
        </div>
        <div className="flex items-center justify-between pt-1.5 border-t border-[#e2ecf3] font-bold text-[8.5px] text-[#232b35]">
          <span>Total Incl. GST</span>
          <span className="tabular-nums text-[#2b8cbe]">₹4,95,600</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Card 4 Illustration: Soft blue circle halo with golden-yellow approval checkmark.
 */
export function ApprovalCheckmarkGraphic() {
  return (
    <div className="mx-auto my-5 grid place-items-center">
      <div className="h-28 w-28 rounded-full bg-[#EEF5FF] grid place-items-center">
        <div className="h-14 w-14 rounded-full border-[4px] border-[#0062D1] grid place-items-center bg-white">
          <Check size={28} strokeWidth={3} className="text-[#0062D1]" />
        </div>
      </div>
    </div>
  );
}

export function DefaultAvatarChip() {
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#e5f1f8] text-[#2b8cbe]">
      <User size={13} />
    </span>
  );
}
