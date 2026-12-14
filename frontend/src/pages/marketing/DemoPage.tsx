import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Calendar, Check } from 'lucide-react';
import { MarketingLayout } from '@/components/marketing/MarketingLayout';
import { LaunchTimelineGraphic } from '@/components/marketing/LandingBlueprintGraphics';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';

const FOCUS_TRACKS = [
  {
    id: 'pipeline',
    label: 'Pipeline & Excel Import',
    day1: 'Map your existing .xlsx lead sheets into scored Flo360 prospects',
    day3: 'Configure territory routing and weighted Kanban stage probabilities',
    day7: 'Launch rep daily activity heatmaps and stale-deal escalations',
  },
  {
    id: 'gst',
    label: 'GST Quotes & Invoices',
    day1: 'Upload HSN/SAC product rate cards and multi-tier discount tiers',
    day3: 'Enable approval matrix and intra-state / inter-state GST tax splits',
    day7: 'Issue live CGST/SGST/IGST tax invoices with partial payment ageing',
  },
  {
    id: 'delivery',
    label: 'Delivery & SLA Portal',
    day1: 'Define post-sale implementation templates and milestone gates',
    day3: 'Link won deals directly to UAT checklists and ticket SLA timers',
    day7: 'Open customer portal login for real-time project & ticket visibility',
  },
];

export default function DemoPage() {
  const { theme } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedPlan = searchParams.get('plan') || 'growth';
  const isEnterprise = requestedPlan === 'enterprise';
  const [focusId, setFocusId] = useState<string>('pipeline');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [teamSize, setTeamSize] = useState(isEnterprise ? '100-500' : '25-100');
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const track = FOCUS_TRACKS.find((f) => f.id === focusId) ?? FOCUS_TRACKS[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !company.trim()) {
      setError('Please enter your full name and company name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid work email address.');
      return;
    }
    if (password.length < 6) {
      setError('Please choose a password with at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/register-demo', {
        method: 'POST',
        body: {
          fullName: name.trim(),
          email: email.trim(),
          companyName: company.trim(),
          teamSize,
          focusArea: isEnterprise ? `Enterprise: ${track.label}` : track.label,
          plan: requestedPlan,
          password,
          notes: notes.trim(),
        },
      });
      setSubmitted(true);
    } catch (err: any) {
      setError(err?.message ?? 'Could not submit registration.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <MarketingLayout>
      {/* Header */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 pt-6 pb-6 flo-enter">
        <Link
          to="/welcome"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium mb-6 hover:underline underline-offset-4"
          style={{ color: 'var(--ink-soft)' }}
        >
          <ArrowLeft size={14} /> Back to overview
        </Link>

        <div className="max-w-[780px]">
          <div className="text-[13px] font-medium mb-3" style={{ color: 'var(--ink-soft)' }}>
            Guided Rollout · Tailored Walkthrough · Custom Sandbox Booking
          </div>
          <h1
            className="font-bold tracking-tight leading-[1.06]"
            style={{
              fontFamily: 'var(--display)',
              fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)',
              textWrap: 'balance',
            }}
          >
            Go live with Flo360 in 7 structured days.
          </h1>
          <p className="mt-4 text-[16px] leading-relaxed max-w-[58ch]" style={{ color: 'var(--ink-soft)' }}>
            Select your team’s primary priority to preview the 7-day onboarding blueprint and schedule a tailored walkthrough configured for your workflow.
          </p>
        </div>
      </section>

      {/* Main Split: Animated 7-Day Blueprint + Validated Form */}
      <section className="max-w-[1520px] mx-auto px-3 sm:px-5 pb-8 flo-enter-delay-1">
        <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-6 items-stretch">
          {/* Left Column: Animated Onboarding Timeline */}
          <div className="flex flex-col">
            <div className="card card-pad h-full">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-[18px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                    7-Day Guided Rollout Blueprint
                  </h2>
                  <p className="text-[12.5px] muted mt-0.5">Choose your priority focus to inspect implementation milestones</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 p-1 rounded-xl mt-4 overflow-x-auto" style={{ background: 'var(--surface-3)' }}>
                {FOCUS_TRACKS.map((t) => {
                  const active = t.id === focusId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setFocusId(t.id)}
                      className="px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0"
                      style={{
                        background: active ? '#0062D1' : 'transparent',
                        color: active ? '#ffffff' : 'var(--ink-soft)',
                      }}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* Interactive 7-Day Geometric Blueprint Schematic */}
              <div key={focusId} className="flo-enter">
                <LaunchTimelineGraphic
                  isDark={theme === 'dark'}
                  phases={[
                    {
                      day: 'Day 01',
                      span: 'D1 – D2',
                      title: 'Migration & Mapping',
                      detail: track.day1,
                      deliverable: 'Templates imported',
                    },
                    {
                      day: 'Day 03',
                      span: 'D3 – D5',
                      title: 'Workflow Calibration',
                      detail: track.day3,
                      deliverable: 'Rules verified',
                    },
                    {
                      day: 'Day 07',
                      span: 'D6 – D7',
                      title: 'Live Workspace Launch',
                      detail: track.day7,
                      deliverable: 'Team active',
                    },
                  ]}
                />
              </div>
            </div>
          </div>

          {/* Right Column: Validated Walkthrough Form */}
          <div className="card card-pad">
            {submitted ? (
              <div className="py-4 flo-enter">
                <div className="w-11 h-11 rounded-2xl grid place-items-center mb-4" style={{ background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0' }}>
                  <Check size={20} />
                </div>
                <h2 className="text-[22px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                  Registration submitted for {company}
                </h2>
                <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                  Thanks, {name}. Your registration for <strong>{teamSize} reps</strong> focused on <strong>{track.label}</strong> has been sent to our Super Admin for approval. Once approved, sign in with <strong>{email}</strong>.
                </p>
                <div className="mt-6 flex items-center gap-3 flex-wrap">
                  <Link to="/login" className="btn btn-primary">
                    Sign In Once Approved <ArrowRight size={14} />
                  </Link>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setSubmitted(false);
                      setName('');
                      setEmail('');
                      setCompany('');
                      setPassword('');
                      setNotes('');
                    }}
                  >
                    Submit another request
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-2 text-[12.5px] font-semibold muted mb-1">
                  <Calendar size={14} /> {isEnterprise ? 'Flo360 Enterprise Sales' : 'Book a Guided Walkthrough'}
                </div>
                <h2 className="text-[22px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                  {isEnterprise ? 'Request customised Enterprise pricing' : 'Request a tailored sandbox'}
                </h2>
                <p className="mt-1.5 text-[13.5px]" style={{ color: 'var(--ink-soft)' }}>
                  {isEnterprise
                    ? 'Tell us about your branches, territories, custom integrations, and AI usage needs. Our team will prepare a tailored commercial quotation.'
                    : 'Share your team details and we will prepare a workspace pre-loaded with your Excel template and GST state codes.'}
                </p>

                <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                  <div>
                    <label className="label" htmlFor="demo-name">Full name</label>
                    <input
                      id="demo-name"
                      className="input"
                      placeholder="Priya Menon"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="demo-email">Work email</label>
                    <input
                      id="demo-email"
                      type="email"
                      className="input"
                      placeholder="priya@company.in"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="label" htmlFor="demo-company">Company name</label>
                      <input
                        id="demo-company"
                        className="input"
                        placeholder="Veritas Precision Pvt Ltd"
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="demo-seats">Sales team size</label>
                      <select
                        id="demo-seats"
                        className="select"
                        value={teamSize}
                        onChange={(e) => setTeamSize(e.target.value)}
                      >
                        <option value="1-25">1 – 25 reps</option>
                        <option value="25-100">25 – 100 reps</option>
                        <option value="100-500">100 – 500 reps</option>
                        <option value="500+">500+ reps</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="demo-password">Create password (min 6 chars)</label>
                    <input
                      id="demo-password"
                      type="password"
                      className="input"
                      placeholder="Choose a password for your account"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="demo-notes">Current tools or workflow goals (optional)</label>
                    <textarea
                      id="demo-notes"
                      className="textarea"
                      placeholder="e.g., Migrating 4 branch Excel trackers and automating IGST invoices..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </div>

                  {error ? (
                    <div className="rounded-xl px-3.5 py-2 text-[12.5px]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                      {error}
                    </div>
                  ) : null}

                  <button type="submit" className="btn btn-primary w-full h-11" disabled={busy}>
                    {busy ? 'Submitting for approval…' : 'Submit Registration for Approval'} <ArrowRight size={15} />
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
