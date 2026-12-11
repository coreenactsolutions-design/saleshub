import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, Mail, Phone, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Spinner, Avatar, KpiCard } from '@/components/ui/Primitives';
import { fmtDate, inr, inrShort, titleCase } from '@/lib/format';

const TABS = ['Overview', 'Contacts', 'Opportunities', 'Invoices', 'Projects', 'Support', 'Contracts'] as const;

export default function AccountDetail() {
  const { id } = useParams();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Overview');
  const { data, isLoading, error } = useQuery({
    queryKey: ['account-360', id],
    queryFn: () => api<{ data: any }>(`/accounts/${id}/360`),
  });

  if (isLoading) return <Spinner />;
  if (error || !data?.data?.account) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Account could not be loaded</div>
        <div className="text-[13px] muted mt-1">{(error as any)?.message ?? 'This account was not found in the active workspace.'}</div>
        <div className="mt-4"><Link to="/accounts" className="btn btn-sm"><ArrowLeft size={13} /> Back to accounts</Link></div>
      </div>
    );
  }
  const d = {
    ...data.data,
    contacts: Array.isArray(data.data.contacts) ? data.data.contacts : [],
    opportunities: Array.isArray(data.data.opportunities) ? data.data.opportunities : [],
    invoices: Array.isArray(data.data.invoices) ? data.data.invoices : [],
    projects: Array.isArray(data.data.projects) ? data.data.projects : [],
    tickets: Array.isArray(data.data.tickets) ? data.data.tickets : [],
    contracts: Array.isArray(data.data.contracts) ? data.data.contracts : [],
    activities: Array.isArray(data.data.activities) ? data.data.activities : [],
  };
  const a = d.account;
  const openBalance = (d.invoices ?? [])
    .filter((i: any) => ['issued', 'partially_paid', 'overdue'].includes(i.status))
    .reduce((s: number, i: any) => s + Number(i.balance), 0);

  return (
    <div>
      <div className="page-head">
        <div>
          <Link to="/accounts" className="breadcrumb"><ArrowLeft size={12} /> Accounts</Link>
          <h1 className="page-title">{a.legal_name}</h1>
          <p className="page-sub">
            {a.code} · {a.industry ?? 'Industry not set'} · {a.city ?? ''}{a.state ? `, ${a.state}` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          <Badge value={a.status} />
          <Badge value={a.classification} />
          <Link to="/invoices" className="btn btn-sm">Raise invoice</Link>
        </div>
      </div>

      <div className="grid mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        <KpiCard label="Lifetime revenue" value={inrShort(d.lifetime_revenue)} sub={`${d.invoices.length} documents`} icon={<Building2 size={16} />} />
        <KpiCard label="Outstanding" value={inrShort(openBalance)} sub="Open invoices" tone={openBalance ? 'warning' : 'success'} />
        <KpiCard label="Open pipeline" value={inrShort((d.opportunities ?? []).filter((o: any) => !['won', 'lost'].includes(o.stage)).reduce((s: number, o: any) => s + Number(o.amount), 0))} sub={`${d.opportunities.length} opportunities`} tone="info" />
        <KpiCard label="Support load" value={d.tickets.filter((t: any) => !['resolved', 'closed'].includes(t.status)).length} sub={`${d.tickets.length} tickets all time`} tone={d.tickets.some((t: any) => t.sla_breached) ? 'danger' : 'success'} />
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 320px' }}>
        <div className="card">
          <div className="tabs px-4 pt-2">
            {TABS.map((t) => (
              <div key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{t}</div>
            ))}
          </div>
          <div className="p-4">
            {tab === 'Overview' ? (
              <div className="grid gap-6" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <dl className="kv">
                  <dt>Legal name</dt><dd>{a.legal_name}</dd>
                  <dt>Trading name</dt><dd>{a.trading_name ?? '—'}</dd>
                  <dt>GSTIN</dt><dd className="mono">{a.gstin ?? '—'}</dd>
                  <dt>PAN</dt><dd className="mono">{a.pan ?? '—'}</dd>
                  <dt>Industry</dt><dd>{a.industry ?? '—'}</dd>
                  <dt>Employees</dt><dd>{a.employee_count ?? '—'}</dd>
                  <dt>Turnover band</dt><dd>{a.turnover_band ?? '—'}</dd>
                  <dt>Owner</dt><dd>{a.owner_id ? 'Assigned' : 'Unassigned'}</dd>
                </dl>
                <dl className="kv">
                  <dt>Billing address</dt><dd>{a.billing_address ?? '—'}</dd>
                  <dt>City / State</dt><dd>{a.city ?? '—'} · {a.state ?? '—'}</dd>
                  <dt>PIN</dt><dd>{a.pincode ?? '—'}</dd>
                  <dt>Credit terms</dt><dd>{a.credit_terms_days} days</dd>
                  <dt>Credit limit</dt><dd>{inr(a.credit_limit)}</dd>
                  <dt>Health score</dt><dd>{a.health_score}/100</dd>
                  <dt>Website</dt><dd>{a.website ?? '—'}</dd>
                  <dt>Email</dt><dd>{a.email ?? '—'}</dd>
                </dl>
              </div>
            ) : null}

            {tab === 'Contacts' ? (
              <div className="space-y-2">
                {d.contacts.map((c: any) => (
                  <div key={c.id} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                    <Avatar name={`${c.first_name} ${c.last_name ?? ''}`} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">
                        {c.first_name} {c.last_name} {c.decision_maker ? <span className="badge badge-brand ml-1">Decision maker</span> : null}
                      </div>
                      <div className="text-[11.5px] muted">{c.designation ?? '—'} · {c.department ?? '—'}</div>
                    </div>
                    <div className="text-[11.5px] muted text-right">
                      <div className="flex items-center gap-1 justify-end"><Mail size={11} /> {c.email ?? '—'}</div>
                      <div className="flex items-center gap-1 justify-end"><Phone size={11} /> {c.mobile ?? c.phone ?? '—'}</div>
                    </div>
                  </div>
                ))}
                {!d.contacts.length ? <div className="muted text-[13px] py-6 text-center">No contacts recorded.</div> : null}
              </div>
            ) : null}

            {tab === 'Opportunities' ? (
              <div className="space-y-2">
                {d.opportunities.map((o: any) => (
                  <div key={o.id} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{o.name}</div>
                      <div className="text-[11.5px] muted">{o.code} · {o.next_step ?? 'No next step'}</div>
                    </div>
                    <Badge value={o.stage} />
                    <span className="mono text-[13px]">{inr(o.amount)}</span>
                  </div>
                ))}
                {!d.opportunities.length ? <div className="muted text-[13px] py-6 text-center">No opportunities yet.</div> : null}
              </div>
            ) : null}

            {tab === 'Invoices' ? (
              <div className="space-y-2">
                {d.invoices.map((i: any) => (
                  <Link key={i.id} to={`/invoices/${i.id}`} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium mono">{i.code}</div>
                      <div className="text-[11.5px] muted">{fmtDate(i.invoice_date)} · due {fmtDate(i.due_date)}</div>
                    </div>
                    <Badge value={i.status} />
                    <div className="text-right">
                      <div className="mono text-[13px]">{inr(i.total)}</div>
                      <div className="text-[11px] muted">bal {inr(i.balance)}</div>
                    </div>
                  </Link>
                ))}
                {!d.invoices.length ? <div className="muted text-[13px] py-6 text-center">No invoices yet.</div> : null}
              </div>
            ) : null}

            {tab === 'Projects' ? (
              <div className="space-y-2">
                {d.projects.map((p: any) => (
                  <Link key={p.id} to={`/projects/${p.id}`} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{p.name}</div>
                      <div className="text-[11.5px] muted">{p.code} · due {fmtDate(p.due_on)}</div>
                    </div>
                    <Badge value={p.health} />
                    <Badge value={p.status} />
                    <span className="mono text-[12.5px]">{p.progress}%</span>
                  </Link>
                ))}
                {!d.projects.length ? <div className="muted text-[13px] py-6 text-center">No projects yet.</div> : null}
              </div>
            ) : null}

            {tab === 'Support' ? (
              <div className="space-y-2">
                {d.tickets.map((t: any) => (
                  <Link key={t.id} to={`/tickets/${t.id}`} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{t.subject}</div>
                      <div className="text-[11.5px] muted">{t.code} · {titleCase(t.category)} · {titleCase(t.billing_type)}</div>
                    </div>
                    <Badge value={t.priority} />
                    <Badge value={t.status} />
                  </Link>
                ))}
                {!d.tickets.length ? <div className="muted text-[13px] py-6 text-center">No tickets raised.</div> : null}
              </div>
            ) : null}

            {tab === 'Contracts' ? (
              <div className="space-y-2">
                {d.contracts.map((c: any) => (
                  <div key={c.id} className="flex items-center gap-3 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                    <ShieldCheck size={15} style={{ color: 'var(--ink-muted)' }} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium mono">{c.code} · {titleCase(c.type)}</div>
                      <div className="text-[11.5px] muted">{fmtDate(c.start_on)} → {fmtDate(c.end_on)}</div>
                    </div>
                    <Badge value={c.status} />
                    <span className="mono text-[12.5px]">{inr(c.value)}</span>
                  </div>
                ))}
                {!d.contracts.length ? <div className="muted text-[13px] py-6 text-center">No contracts.</div> : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="card card-pad h-fit">
          <div className="text-[12px] uppercase tracking-wider muted mb-3">Timeline</div>
          <div className="timeline">
            {(d.activities ?? []).map((act: any) => (
              <div className="timeline-item" key={act.id}>
                <div className="text-[12.8px]">{act.subject}</div>
                <div className="text-[11px] muted mt-0.5">{titleCase(act.type)} · {fmtDate(act.due_at ?? act.created_at)}</div>
              </div>
            ))}
            {!d.activities?.length ? <div className="text-[12.5px] muted">No activity logged yet.</div> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
