import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Check, FileSpreadsheet, Layers, Receipt, ShieldCheck, Users,
} from 'lucide-react';
import { MarketingLayout } from '@/components/marketing/MarketingLayout';
import { useAuth } from '@/lib/auth';
import { inr } from '@/lib/format';

type ModuleKey = 'excel' | 'gst' | 'delivery' | 'rbac';

const MODULES: Array<{ key: ModuleKey; num: string; label: string; title: string; subtitle: string }> = [
  {
    key: 'excel',
    num: '01.',
    label: 'Excel Lead Ingestion',
    title: 'Bulk Excel & CSV lead capture with automated BANT scoring',
    subtitle: 'Drop spreadsheets up to 500 rows, auto-map columns, validate duplicates, and score leads in one atomic transaction.',
  },
  {
    key: 'gst',
    num: '02.',
    label: 'GST Quotations & Billing',
    title: 'Multi-tier quotes to CGST, SGST, and IGST tax invoices',
    subtitle: 'Automatically determine intra-state vs inter-state GST splits, lock discount approvals, and reconcile partial payments.',
  },
  {
    key: 'delivery',
    num: '03.',
    label: 'Delivery & SLA Portal',
    title: 'Closed deals convert into milestone-tracked delivery projects',
    subtitle: 'Carry over account notes, contract terms, and UAT checklists while exposing live ticket SLAs to client stakeholders.',
  },
  {
    key: 'rbac',
    num: '04.',
    label: 'Multi-Tenant RBAC',
    title: 'Isolated branch workspaces with fine-grained role controls',
    subtitle: 'Run domestic sales, regional distribution, and partner channels side by side with strict tenant and permission boundaries.',
  },
];

const EXCEL_ROWS = [
  { rawName: 'Aarav Mehta', company: 'Vanguard Infra', state: 'Maharashtra', val: '₹12,40,000', score: 91 },
  { rawName: 'Sneha Rao', company: 'Kaveri MedTech', state: 'Karnataka', val: '₹8,75,000', score: 84 },
  { rawName: 'Devansh Kapoor', company: 'Indus ColdChain', state: 'Gujarat', val: '₹16,20,000', score: 94 },
];

const MILESTONES = [
  { id: 'kickoff', step: '01', name: 'Workspace Kick-off', sla: 'Day 1', health: 'Completed', notes: 'Buyer GSTIN, contacts, and signed SOW transferred automatically from won deal.' },
  { id: 'migration', step: '02', name: 'Excel & Master Import', sla: 'Day 3', health: 'Completed', notes: 'Historical accounts, HSN product catalogue, and opening receivables reconciled.' },
  { id: 'uat', step: '03', name: 'UAT & Approval Sign-off', sla: 'Day 7', health: 'In Review', notes: 'Branch managers validate discount approval matrix and tax invoice templates.' },
  { id: 'golive', step: '04', name: 'Production Go-Live', sla: 'Day 10', health: 'Scheduled', notes: 'Customer portal credentials issued with SLA response timers active.' },
];

const ROLES_MATRIX = [
  { role: 'Platform Admin', leads: 'Full Import + Config', quotes: 'Approve Any Discount', invoices: 'Void & Credit Notes', tenants: 'Cross-Branch Switch' },
  { role: 'Sales Director', leads: 'All Territory Leads', quotes: 'Approve <= 18% Disc.', invoices: 'Read Receivables', tenants: 'Assigned Workspace' },
  { role: 'Finance Controller', leads: 'Read Account Billing', quotes: 'Verify Tax & HSN', invoices: 'Issue & Reconcile', tenants: 'Assigned Workspace' },
  { role: 'Support Lead', leads: 'Portal Contacts Only', quotes: 'Read Contract Tier', invoices: 'SLA Entitlement', tenants: 'Customer Portal' },
];

export default function CapabilitiesPage() {
  const { me } = useAuth();
  const [activeTab, setActiveTab] = useState<ModuleKey>('excel');
  const [importPass, setImportPass] = useState<number>(1);
  const [gstMode, setGstMode] = useState<'intra' | 'inter'>('intra');
  const [activeMilestone, setActiveMilestone] = useState<string>('uat');
  const [activeTenant, setActiveTenant] = useState<string>('Coreenact Internal CRM');

  const currentModule = MODULES.find((m) => m.key === activeTab) ?? MODULES[0];
  const baseAmount = 420000;
  const cgst = gstMode === 'intra' ? Math.round(baseAmount * 0.09) : 0;
  const sgst = gstMode === 'intra' ? Math.round(baseAmount * 0.09) : 0;
  const igst = gstMode === 'inter' ? Math.round(baseAmount * 0.18) : 0;
  const totalAmount = baseAmount + cgst + sgst + igst;
  const milestoneObj = MILESTONES.find((m) => m.id === activeMilestone) ?? MILESTONES[2];

  return (
    <MarketingLayout>
      {/* Page Header */}
      <section className="max-w-[1320px] mx-auto px-4 sm:px-8 pt-10 pb-8 flo-enter">
        <Link
          to="/welcome"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium mb-6 hover:underline underline-offset-4"
          style={{ color: 'var(--ink-soft)' }}
        >
          <ArrowLeft size={14} /> Back to overview
        </Link>

        <div className="max-w-[760px]">
          <div className="text-[13px] font-medium mb-3" style={{ color: 'var(--ink-soft)' }}>
            Platform Architecture · Interactive Feature Explorer
          </div>
          <h1
            className="font-bold tracking-tight leading-[1.06]"
            style={{
              fontFamily: 'var(--display)',
              fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)',
              textWrap: 'balance',
            }}
          >
            Built from lead capture to GST tax reconciliation.
          </h1>
          <p className="mt-4 text-[16px] leading-relaxed max-w-[58ch]" style={{ color: 'var(--ink-soft)' }}>
            Select any module below to explore live animated workflows for bulk Excel ingestion, automated tax calculations, project delivery milestones, and multi-tenant role security.
          </p>
        </div>

        {/* Module Selector Tabs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-8">
          {MODULES.map((mod) => {
            const active = mod.key === activeTab;
            return (
              <button
                key={mod.key}
                type="button"
                onClick={() => setActiveTab(mod.key)}
                className="text-left p-4 rounded-2xl transition-all duration-200 hover:-translate-y-0.5"
                style={{
                  background: active ? '#212327' : 'var(--surface)',
                  color: active ? '#ffffff' : 'var(--ink)',
                  border: `1px solid ${active ? '#212327' : 'var(--line)'}`,
                  boxShadow: active ? 'var(--shadow)' : 'var(--shadow-sm)',
                }}
              >
                <div className="text-[12px] font-semibold mono" style={{ color: active ? '#b9e458' : 'var(--accent-sky-strong)' }}>
                  {mod.num}
                </div>
                <div className="text-[14.5px] font-semibold mt-1 whitespace-nowrap truncate" style={{ fontFamily: 'var(--display)' }}>
                  {mod.label}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Interactive Module Showcase with Animated Graphics */}
      <section className="max-w-[1320px] mx-auto px-4 sm:px-8 pb-10">
        <div key={activeTab} className="card card-pad flo-enter">
          <div className="flex items-start justify-between gap-6 flex-wrap pb-6" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="max-w-[680px]">
              <div className="text-[12.5px] font-semibold mono" style={{ color: 'var(--accent-sky-strong)' }}>
                {currentModule.num} {currentModule.label}
              </div>
              <h2 className="text-[24px] font-bold tracking-tight mt-1" style={{ fontFamily: 'var(--display)' }}>
                {currentModule.title}
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                {currentModule.subtitle}
              </p>
            </div>
            <Link
              to={me ? (activeTab === 'excel' ? '/leads' : activeTab === 'gst' ? '/invoices' : activeTab === 'delivery' ? '/projects' : '/admin/roles') : '/login?demo=shalv@coreenact.in'}
              className="btn btn-primary shrink-0"
            >
              Open Live Module <ArrowRight size={14} />
            </Link>
          </div>

          {/* MODULE 1: Animated Excel Lead Ingestion Diagram */}
          {activeTab === 'excel' ? (
            <div className="pt-6">
              <div className="flex items-center justify-between gap-4 flex-wrap mb-5">
                <div className="text-[13px] font-semibold">Live Spreadsheet-to-CRM Ingestion Diagram</div>
                <button
                  type="button"
                  onClick={() => setImportPass((p) => p + 1)}
                  className="btn btn-sm"
                >
                  Replay Mapping Animation
                </button>
              </div>

              <div key={importPass} className="grid grid-cols-1 lg:grid-cols-[1fr_140px_1.15fr] gap-4 items-center">
                {/* Left: Source Excel Sheet */}
                <div className="rounded-2xl p-4" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div className="flex items-center gap-2 text-[13px] font-semibold">
                      <FileSpreadsheet size={16} style={{ color: 'var(--success)' }} />
                      q2_inbound_prospects.xlsx
                    </div>
                    <span className="text-[11.5px] mono muted">500 rows max</span>
                  </div>
                  <div className="space-y-2">
                    {EXCEL_ROWS.map((row, idx) => (
                      <div
                        key={row.company}
                        className="rounded-xl p-3 flex items-center justify-between gap-2 text-[12px] flo-enter"
                        style={{
                          background: 'var(--surface)',
                          border: '1px solid var(--line)',
                          animationDelay: `${idx * 90}ms`,
                        }}
                      >
                        <div>
                          <div className="font-semibold">{row.company}</div>
                          <div className="muted">{row.rawName} · {row.state}</div>
                        </div>
                        <div className="mono font-semibold">{row.val}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Center: Animated Packet Flow Stream */}
                <div className="flex lg:flex-col items-center justify-center gap-2 py-2">
                  <div className="relative w-28 h-12 rounded-xl overflow-hidden flex items-center px-3" style={{ background: '#212327' }}>
                    <div className="w-full h-[2px]" style={{ background: 'rgba(255,255,255,0.16)' }} />
                    <span
                      className="flo-packet absolute left-2 w-7 h-5 rounded-md grid place-items-center text-[10px] font-bold mono"
                      style={{ background: '#b9e458', color: '#1a2d08' }}
                    >
                      XLS
                    </span>
                    <span
                      className="flo-packet absolute left-2 w-7 h-5 rounded-md grid place-items-center text-[10px] font-bold mono"
                      style={{ background: '#8ab4f8', color: '#111316', animationDelay: '1.35s' }}
                    >
                      BANT
                    </span>
                  </div>
                  <div className="text-[11px] mono muted text-center">Auto-mapping &amp; scoring</div>
                </div>

                {/* Right: Scored Flo360 Lead Cards */}
                <div className="rounded-2xl p-4" style={{ background: 'var(--accent-sky-card)', border: '1px solid color-mix(in srgb, #4e80e6 25%, transparent)' }}>
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3" style={{ borderBottom: '1px solid rgba(30,32,36,0.12)' }}>
                    <div className="flex items-center gap-2 text-[13px] font-semibold">
                      <Layers size={16} />
                      Scored Leads Ready in Flo360
                    </div>
                    <span className="delta-pill">100% mapped</span>
                  </div>
                  <div className="space-y-2.5">
                    {EXCEL_ROWS.map((row, idx) => (
                      <div
                        key={row.company}
                        className="rounded-xl p-3 flo-enter"
                        style={{
                          background: 'var(--surface)',
                          border: '1px solid var(--line)',
                          animationDelay: `${220 + idx * 110}ms`,
                        }}
                      >
                        <div className="flex items-center justify-between text-[12.5px]">
                          <span className="font-semibold">{row.company}</span>
                          <span className="mono font-bold" style={{ color: 'var(--success)' }}>Score {row.score}/100</span>
                        </div>
                        <div className="mt-2 h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}>
                          <div
                            className="h-full rounded-full flo-bar-grow"
                            style={{
                              width: `${row.score}%`,
                              background: row.score >= 90 ? '#b9e458' : '#8ab4f8',
                              transformOrigin: 'left center',
                              animationDelay: `${300 + idx * 100}ms`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* MODULE 2: Interactive Live GST Tax Split Diagram */}
          {activeTab === 'gst' ? (
            <div className="pt-6 grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-6 items-stretch">
              <div className="rounded-2xl p-5 flex flex-col justify-between" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
                <div>
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 text-[14px] font-semibold">
                      <Receipt size={16} /> Interactive Supply State Switcher
                    </div>
                    <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: 'var(--surface)' }}>
                      <button
                        type="button"
                        onClick={() => setGstMode('intra')}
                        className="px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors"
                        style={{
                          background: gstMode === 'intra' ? '#212327' : 'transparent',
                          color: gstMode === 'intra' ? '#ffffff' : 'var(--ink-soft)',
                        }}
                      >
                        Intra-State (MH → MH)
                      </button>
                      <button
                        type="button"
                        onClick={() => setGstMode('inter')}
                        className="px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors"
                        style={{
                          background: gstMode === 'inter' ? '#212327' : 'transparent',
                          color: gstMode === 'inter' ? '#ffffff' : 'var(--ink-soft)',
                        }}
                      >
                        Inter-State (KA → MH)
                      </button>
                    </div>
                  </div>

                  {/* Animated Tax Breakdown Stack */}
                  <div key={gstMode} className="mt-6 space-y-3 flo-enter">
                    <div className="text-[12.5px] muted">Tax Composition on {inr(baseAmount)} Taxable Supply (HSN 998314)</div>
                    <div className="h-9 rounded-xl overflow-hidden flex p-1 gap-1" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                      <div className="h-full rounded-lg flex items-center px-3 text-[11.5px] font-semibold text-white" style={{ width: '84.7%', background: '#212327' }}>
                        Base 84.7%
                      </div>
                      {gstMode === 'intra' ? (
                        <>
                          <div className="h-full rounded-lg flex items-center justify-center text-[10.5px] font-bold" style={{ width: '7.65%', background: '#8ab4f8', color: '#111316' }}>
                            CGST
                          </div>
                          <div className="h-full rounded-lg flex items-center justify-center text-[10.5px] font-bold" style={{ width: '7.65%', background: '#b9e458', color: '#1a2d08' }}>
                            SGST
                          </div>
                        </>
                      ) : (
                        <div className="h-full rounded-lg flex items-center justify-center text-[11px] font-bold" style={{ width: '15.3%', background: '#f6cc46', color: '#3a2a00' }}>
                          IGST 18%
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-6 pt-4 grid grid-cols-3 gap-3 text-[12.5px]" style={{ borderTop: '1px solid var(--line)' }}>
                  <div>
                    <div className="muted">Taxable Base</div>
                    <div className="mono font-semibold mt-0.5">{inr(baseAmount)}</div>
                  </div>
                  <div>
                    <div className="muted">{gstMode === 'intra' ? 'CGST + SGST (9%+9%)' : 'IGST (18%)'}</div>
                    <div className="mono font-semibold mt-0.5">{inr(gstMode === 'intra' ? cgst + sgst : igst)}</div>
                  </div>
                  <div>
                    <div className="muted">Invoice Total</div>
                    <div className="mono font-bold mt-0.5">{inr(totalAmount)}</div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl p-5 flex flex-col justify-between" style={{ background: '#212327', color: '#f8fafc' }}>
                <div>
                  <div className="text-[12px] font-semibold" style={{ color: '#b9e458' }}>Automated Ledger Output</div>
                  <div className="text-[19px] font-bold mt-1" style={{ fontFamily: 'var(--display)' }}>
                    INV-2026-0412 · {gstMode === 'intra' ? 'Intra-State Tax Split' : 'Inter-State Tax Split'}
                  </div>
                  <div className="mt-5 space-y-2.5 text-[13px]">
                    <div className="flex justify-between py-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                      <span style={{ color: '#cbd5e1' }}>Annual Enterprise CRM License (120 seats)</span>
                      <span className="mono font-semibold">{inr(baseAmount)}</span>
                    </div>
                    {gstMode === 'intra' ? (
                      <>
                        <div className="flex justify-between py-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                          <span style={{ color: '#8ab4f8' }}>CGST @ 9.0%</span>
                          <span className="mono font-semibold">{inr(cgst)}</span>
                        </div>
                        <div className="flex justify-between py-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                          <span style={{ color: '#b9e458' }}>SGST @ 9.0%</span>
                          <span className="mono font-semibold">{inr(sgst)}</span>
                        </div>
                      </>
                    ) : (
                      <div className="flex justify-between py-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                        <span style={{ color: '#f6cc46' }}>IGST @ 18.0%</span>
                        <span className="mono font-semibold">{inr(igst)}</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="mt-6 flex items-center justify-between pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.14)' }}>
                  <span className="text-[12.5px]" style={{ color: '#9ca3af' }}>Net Payable Amount</span>
                  <span className="text-[24px] font-bold mono" style={{ color: '#b9e458', fontFamily: 'var(--display)' }}>
                    {inr(totalAmount)}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          {/* MODULE 3: Animated Milestone Timeline & SLA Graphic */}
          {activeTab === 'delivery' ? (
            <div className="pt-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
                {MILESTONES.map((m) => {
                  const sel = m.id === activeMilestone;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMilestone(m.id)}
                      className="p-4 rounded-2xl text-left transition-transform duration-150 hover:-translate-y-0.5"
                      style={{
                        background: sel ? 'var(--accent-sky-card)' : 'var(--surface-3)',
                        border: `1px solid ${sel ? '#4e80e6' : 'var(--line)'}`,
                      }}
                    >
                      <div className="flex items-center justify-between text-[11.5px] mono muted">
                        <span>Phase {m.step}</span>
                        <span>{m.sla}</span>
                      </div>
                      <div className="text-[14.5px] font-semibold mt-1" style={{ fontFamily: 'var(--display)' }}>{m.name}</div>
                      <div className="text-[12px] mt-1 font-medium" style={{ color: 'var(--ink-soft)' }}>{m.health}</div>
                    </button>
                  );
                })}
              </div>

              <div key={milestoneObj.id} className="rounded-2xl p-5 flex items-center justify-between gap-6 flex-wrap flo-enter" style={{ background: '#212327', color: '#f8fafc' }}>
                <div className="max-w-[660px]">
                  <div className="flex items-center gap-2 text-[12px] font-semibold" style={{ color: '#b9e458' }}>
                    <ShieldCheck size={15} /> Milestone {milestoneObj.step} · Target {milestoneObj.sla} · {milestoneObj.health}
                  </div>
                  <div className="text-[20px] font-bold mt-1.5" style={{ fontFamily: 'var(--display)' }}>
                    {milestoneObj.name}
                  </div>
                  <p className="mt-1.5 text-[13.5px]" style={{ color: '#cbd5e1' }}>
                    {milestoneObj.notes}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-[11.5px]" style={{ color: '#9ca3af' }}>Portal SLA Compliance</div>
                    <div className="text-[26px] font-bold mono" style={{ color: '#b9e458', fontFamily: 'var(--display)' }}>98.4%</div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* MODULE 4: Multi-Tenant RBAC Matrix */}
          {activeTab === 'rbac' ? (
            <div className="pt-6">
              <div className="flex items-center justify-between gap-4 flex-wrap mb-4">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                  <Users size={16} /> Select Tenant Workspace Scope
                </div>
                <div className="flex items-center gap-1.5 p-1 rounded-xl" style={{ background: 'var(--surface-3)' }}>
                  {['Coreenact Internal CRM', 'Distribution North', 'Partner Channel'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setActiveTenant(t)}
                      className="px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap"
                      style={{
                        background: activeTenant === t ? '#212327' : 'transparent',
                        color: activeTenant === t ? '#ffffff' : 'var(--ink-soft)',
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div key={activeTenant} className="table-wrap border rounded-2xl flo-enter" style={{ borderColor: 'var(--line)' }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Role ({activeTenant})</th>
                      <th>Leads &amp; Excel Import</th>
                      <th>Quotations &amp; Discounts</th>
                      <th>GST Invoices</th>
                      <th>Workspace Access</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ROLES_MATRIX.map((r) => (
                      <tr key={r.role}>
                        <td className="cell-strong">{r.role}</td>
                        <td>{r.leads}</td>
                        <td>{r.quotes}</td>
                        <td>{r.invoices}</td>
                        <td className="mono text-[12px]">{r.tenants}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Comparison Matrix */}
      <section className="max-w-[1320px] mx-auto px-4 sm:px-8 pb-10">
        <div className="card card-pad">
          <h2 className="text-[20px] font-bold tracking-tight mb-4" style={{ fontFamily: 'var(--display)' }}>
            Why Teams Replace Disconnected Tools with Flo360
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl p-5" style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}>
              <div className="text-[14px] font-semibold mb-3">Disconnected Spreadsheets &amp; Point Tools</div>
              <ul className="space-y-2 text-[13.5px]" style={{ color: 'var(--ink-soft)' }}>
                <li>Manual Friday Excel consolidation across branch managers</li>
                <li>Re-keying customer GSTIN and line items from quotes to accounting</li>
                <li>Delivery teams blind to promises made during sales negotiation</li>
              </ul>
            </div>
            <div className="rounded-2xl p-5" style={{ background: 'var(--accent-sky-card)', border: '1px solid color-mix(in srgb, #4e80e6 25%, transparent)' }}>
              <div className="text-[14px] font-semibold mb-3">Flo360 Unified Commercial Flow</div>
              <ul className="space-y-2 text-[13.5px]">
                <li className="flex items-center gap-2"><Check size={15} style={{ color: 'var(--success)' }} /> 500-row Excel upload with instant mapping &amp; lead scoring</li>
                <li className="flex items-center gap-2"><Check size={15} style={{ color: 'var(--success)' }} /> Automated CGST/SGST/IGST billing with live ageing buckets</li>
                <li className="flex items-center gap-2"><Check size={15} style={{ color: 'var(--success)' }} /> Shared milestone, UAT, and SLA support portal on close</li>
              </ul>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between gap-4 flex-wrap pt-4" style={{ borderTop: '1px solid var(--line)' }}>
            <span className="text-[13px] muted">Next: Measure real revenue lift across manufacturing, distribution, and services cohorts.</span>
            <Link to="/explore/impact" className="btn btn-primary">
              View Impact &amp; ROI <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
