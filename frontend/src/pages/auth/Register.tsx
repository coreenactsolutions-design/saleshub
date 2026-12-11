import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Building2, CheckCircle2, Lock, Mail, Phone, ShieldCheck, User,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ApiBanner } from '@/components/layout/ApiBanner';

export default function Register() {
  const { me } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [teamSize, setTeamSize] = useState('25-100');
  const [focusArea, setFocusArea] = useState('Pipeline & Excel Import');
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<any | null>(null);

  if (me) return <Navigate to="/" replace />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !companyName.trim()) {
      setError('Full name and company name are required.');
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
      const res = await api<{ data: any }>('/auth/register-demo', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          companyName: companyName.trim(),
          teamSize,
          focusArea,
          password,
          notes: notes.trim(),
        },
      });
      setCreated(res.data);
    } catch (err: any) {
      setError(err?.message ?? 'Could not submit registration. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      {/* Left Brand & Approval Process Showcase */}
      <div className="login-art">
        <div className="grid-lines" />
        <div className="relative">
          <Link to="/welcome" className="inline-flex items-center gap-2.5">
            <div className="brand-mark">F</div>
            <div>
              <div className="text-[17px] font-semibold text-white leading-tight">Flo360</div>
              <div className="text-[11.5px]" style={{ color: '#94a3b8' }}>Enterprise Sales CRM</div>
            </div>
          </Link>
        </div>

        <div className="relative max-w-[460px]">
          <h1 className="serif text-[38px] leading-[1.08] text-white" style={{ textWrap: 'balance' }}>
            Register for your live Flo360 demo workspace.
          </h1>
          <p className="mt-4 text-[14.5px] leading-relaxed" style={{ color: '#c4c9d4' }}>
            Submit your details once. Your registration goes straight to our Super Admin team for approval and workspace role assignment.
          </p>

          <div className="mt-8 space-y-3">
            {[
              { step: '01', title: 'Submit registration details', desc: 'Choose your credentials, company, and preferred CRM workflow.', color: '#b9e458', fg: '#1a2d08' },
              { step: '02', title: 'Super Admin review & workspace assignment', desc: 'An administrator approves your request and assigns workspace permissions.', color: '#8ab4f8', fg: '#111316' },
              { step: '03', title: 'Sign in & explore live CRM', desc: 'Access leads, Kanban pipeline, GST invoices, and SLA delivery boards.', color: '#f6cc46', fg: '#3a2a00' },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-2xl p-3.5 flex items-start gap-3"
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
              >
                <span
                  className="px-2 py-0.5 rounded-md text-[11px] font-bold mono shrink-0"
                  style={{ background: item.color, color: item.fg }}
                >
                  {item.step}
                </span>
                <div>
                  <div className="text-[13.5px] font-semibold text-white">{item.title}</div>
                  <div className="text-[12px] mt-0.5" style={{ color: '#9ca3af' }}>{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-[11.5px]" style={{ color: '#7c8089' }}>
          Multi-tenant CRM · Approval-gated workspace provisioning
        </div>
      </div>

      {/* Right Registration Card */}
      <div className="flex items-center justify-center px-4 sm:px-6 py-8" style={{ background: 'var(--surface-2)' }}>
        <div className="w-full max-w-[490px] card card-pad flo-enter">
          <div className="lg:hidden flex items-center gap-2 mb-5">
            <div className="brand-mark">F</div>
            <div className="text-[17px] font-bold">Flo360</div>
          </div>

          <ApiBanner />

          <Link to="/welcome" className="inline-flex items-center gap-1.5 text-[12.5px] muted hover:underline mb-4">
            <ArrowLeft size={13} /> Back to Flo360 overview
          </Link>

          {created ? (
            <div className="py-3 flo-enter">
              <div
                className="w-12 h-12 rounded-2xl grid place-items-center mb-4"
                style={{ background: '#b9e458', color: '#1a2d08' }}
              >
                <CheckCircle2 size={24} />
              </div>
              <h2 className="text-[24px] font-bold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
                Registration sent for Super Admin approval
              </h2>
              <p className="text-[13.5px] mt-2 leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                Thanks, <strong>{created.full_name}</strong>. Your registration details have been delivered to the Super Admin review queue. Once approved, you can sign in with <strong>{created.email}</strong> and your chosen password.
              </p>

              <div
                className="mt-5 rounded-2xl p-4 space-y-2 text-[13px]"
                style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
              >
                <div className="flex justify-between gap-2">
                  <span className="muted">Applicant</span>
                  <span className="font-semibold">{created.full_name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="muted">Work email</span>
                  <span className="mono">{created.email}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="muted">Company</span>
                  <span className="font-medium">{created.company_name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="muted">Team size</span>
                  <span className="mono">{created.team_size} seats</span>
                </div>
                <div className="flex justify-between gap-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
                  <span className="muted">Approval status</span>
                  <span className="badge badge-warning">Pending Super Admin Approval</span>
                </div>
              </div>

              <div className="mt-6 flex items-center gap-3 flex-wrap">
                <Link to="/login" className="btn btn-primary">
                  Go to Sign In <ArrowRight size={14} />
                </Link>
                <Link to="/welcome" className="btn">
                  Back to Overview
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 text-[12px] font-semibold" style={{ color: 'var(--accent-sky-strong)' }}>
                <ShieldCheck size={14} /> Live Demo Access Request
              </div>
              <h2 className="text-[24px] font-bold tracking-[-0.02em] mt-1" style={{ fontFamily: 'var(--display)' }}>
                Register for Flo360 Demo
              </h2>
              <p className="text-[13px] muted mt-1">
                Complete your profile to submit your workspace registration for Super Admin approval.
              </p>

              <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="reg-name">Full name</label>
                    <div className="relative">
                      <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        id="reg-name"
                        className="input pl-9"
                        placeholder="Priya Menon"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="reg-email">Work email</label>
                    <div className="relative">
                      <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        id="reg-email"
                        type="email"
                        className="input pl-9"
                        placeholder="priya@company.in"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="reg-company">Company name</label>
                    <div className="relative">
                      <Building2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        id="reg-company"
                        className="input pl-9"
                        placeholder="Veritas Precision Pvt Ltd"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="reg-phone">Phone / Mobile</label>
                    <div className="relative">
                      <Phone size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                      <input
                        id="reg-phone"
                        className="input pl-9"
                        placeholder="+91 98765 43210"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="reg-seats">Sales team size</label>
                    <select id="reg-seats" className="select" value={teamSize} onChange={(e) => setTeamSize(e.target.value)}>
                      <option value="1-25">1 – 25 reps</option>
                      <option value="25-100">25 – 100 reps</option>
                      <option value="100-500">100 – 500 reps</option>
                      <option value="500+">500+ reps</option>
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="reg-focus">Primary focus</label>
                    <select id="reg-focus" className="select" value={focusArea} onChange={(e) => setFocusArea(e.target.value)}>
                      <option value="Pipeline & Excel Import">Pipeline &amp; Excel Import</option>
                      <option value="GST Quotes & Invoices">GST Quotes &amp; Invoices</option>
                      <option value="Delivery & SLA Portal">Delivery &amp; SLA Portal</option>
                      <option value="Full Commercial Suite">Full Commercial Suite</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="label" htmlFor="reg-password">Create password (min 6 characters)</label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--ink-muted)' }} />
                    <input
                      id="reg-password"
                      type="password"
                      className="input pl-9"
                      placeholder="Choose a password for your account"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                </div>

                <div>
                  <label className="label" htmlFor="reg-notes">Use case or team notes (optional)</label>
                  <textarea
                    id="reg-notes"
                    className="textarea"
                    style={{ minHeight: 68 }}
                    placeholder="Tell the Super Admin what workflows you want to evaluate..."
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

              <div className="mt-4 pt-4 flex items-center justify-between text-[12.5px]" style={{ borderTop: '1px solid var(--line)' }}>
                <span className="muted">Already approved?</span>
                <Link to="/login" className="font-semibold hover:underline" style={{ color: 'var(--ink)' }}>
                  Sign in with workspace credentials →
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
