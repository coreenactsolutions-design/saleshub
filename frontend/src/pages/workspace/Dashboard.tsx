import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpRight, BadgeIndianRupee, CalendarClock, CircleDollarSign,
  FolderKanban, Headphones, Target, TrendingUp, Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { KpiCard, Badge, Spinner, Avatar } from '@/components/ui/Primitives';
import { DonutChart, PipelineChart, RevenueChart } from '@/components/ui/Charts';
import { fmtDateTime, inrShort, relative, titleCase } from '@/lib/format';

export default function Dashboard() {
  const { me, can } = useAuth();
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<{ data: any }>('/dashboard'),
  });

  if (isLoading || !data) return <Spinner label="Assembling your workspace" />;
  const d = data.data;
  const h = d.headline;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = (me?.user?.name ?? '').split(' ')[0];

  const pipelineTotal = (d.pipeline ?? []).reduce((s: number, p: any) => s + Number(p.value), 0);
  const wonValue = (d.pipeline ?? []).find((p: any) => p.stage === 'won')?.value ?? 0;

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="breadcrumb">{me?.tenant?.name} · {titleCase(me?.user?.role_name)}</div>
          <h1 className="page-title">{greeting}, {firstName}</h1>
          <p className="page-sub">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            {' · '}{h.open_leads} open leads, {h.open_opportunities} live opportunities
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/leads" className="btn btn-sm">Work the pipeline</Link>
          <Link to="/reports" className="btn btn-primary btn-sm">
            Open reports <ArrowUpRight size={14} />
          </Link>
        </div>
      </div>

      <div className="grid mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(168px, 1fr))' }}>
        <KpiCard label="Open pipeline" value={inrShort(h.pipeline_value)} sub={`${h.open_opportunities} opportunities`} icon={<Target size={17} />} onClick={() => navigate('/opportunities')} />
        <KpiCard label="Won this month" value={inrShort(h.won_this_month)} sub={`${h.won_count_month} deals closed`} icon={<TrendingUp size={17} />} tone="success" />
        <KpiCard label="Billed this month" value={inrShort(h.billed_this_month)} sub="GST documents issued" icon={<BadgeIndianRupee size={17} />} tone="info" onClick={() => navigate('/invoices')} />
        <KpiCard label="Receivables" value={inrShort(h.receivables)} sub="Outstanding across invoices" icon={<CircleDollarSign size={17} />} tone={h.receivables > 0 ? 'warning' : 'success'} onClick={() => navigate('/finance')} />
        <KpiCard label="Open tickets" value={h.open_tickets} sub={`${h.sla_breaches} breaching SLA`} icon={<Headphones size={17} />} tone={h.sla_breaches ? 'danger' : 'success'} onClick={() => navigate('/tickets')} />
        <KpiCard label="Active projects" value={h.active_projects} sub={`${h.active_accounts} active accounts`} icon={<FolderKanban size={17} />} onClick={() => navigate('/projects')} />
      </div>

      <div className="grid gap-4 mb-4" style={{ gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)' }}>
        <div className="card card-pad">
          <div className="flex items-start justify-between mb-2">
            <div>
              <div className="text-[14px] font-semibold">Revenue vs collections</div>
              <div className="text-[12px] muted">Last 12 months of GST invoices</div>
            </div>
            <span className="badge badge-success">{inrShort(wonValue)} won</span>
          </div>
          <RevenueChart data={d.revenue ?? []} />
        </div>
        <div className="card card-pad">
          <div className="text-[14px] font-semibold">Pipeline by stage</div>
          <div className="text-[12px] muted mb-1">{inrShort(pipelineTotal)} total in flight</div>
          <PipelineChart data={d.pipeline ?? []} />
        </div>
      </div>

      <div className="grid gap-4" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.1fr)' }}>
        <div className="card card-pad">
          <div className="flex items-center justify-between mb-3">
            <div className="text-[14px] font-semibold">Tasks due</div>
            <Link to="/activities" className="text-[12px]" style={{ color: 'var(--brand)' }}>All activities</Link>
          </div>
          {d.my_tasks?.length ? (
            <div className="space-y-2">
              {d.my_tasks.map((t: any) => (
                <div key={t.id} className="flex items-start gap-2.5 py-2" style={{ borderBottom: '1px solid var(--line)' }}>
                  <span className="mt-1.5 dot" style={{ color: t.priority === 'high' ? 'var(--danger)' : t.priority === 'medium' ? 'var(--warning)' : 'var(--info)' }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium truncate">{t.subject}</div>
                    <div className="text-[11.5px] muted truncate">
                      {t.account_name ?? t.opportunity_name ?? titleCase(t.type)}
                    </div>
                  </div>
                  <div className="text-[11px] muted whitespace-nowrap flex items-center gap-1">
                    <CalendarClock size={11} /> {t.due_at ? relative(t.due_at) : '—'}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[13px] muted py-6 text-center">No open tasks. Clean slate.</div>
          )}
        </div>

        <div className="card card-pad">
          <div className="text-[14px] font-semibold mb-1">Lead sources</div>
          <div className="text-[12px] muted">Where demand is coming from</div>
          <DonutChart
            data={(d.leads_by_source ?? []).map((s: any) => ({ name: titleCase(s.source), value: s.count }))}
            height={230}
          />
        </div>

        <div className="card card-pad">
          <div className="flex items-center justify-between mb-3">
            <div className="text-[14px] font-semibold">Recent activity</div>
            <Link to="/admin/audit" className="text-[12px]" style={{ color: 'var(--brand)' }}>Audit log</Link>
          </div>
          <div className="timeline">
            {(d.recent_activity ?? []).slice(0, 7).map((a: any) => (
              <div className="timeline-item" key={a.id}>
                <div className="text-[12.8px]">{a.summary ?? `${titleCase(a.action)} ${a.entity}`}</div>
                <div className="text-[11px] muted mt-0.5">
                  {a.user_name ?? 'System'} · {fmtDateTime(a.created_at)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 mt-4" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
        <div className="card card-pad">
          <div className="text-[14px] font-semibold mb-3">Support load</div>
          <div className="space-y-2.5">
            {(d.tickets_by_priority ?? []).map((t: any) => (
              <div key={t.priority} className="flex items-center gap-3">
                <Badge value={t.priority} />
                <div style={{ flex: 1, height: 6, background: 'var(--surface-3)', borderRadius: 999 }}>
                  <div
                    style={{
                      width: `${Math.min(100, (t.count / Math.max(1, ...(d.tickets_by_priority ?? []).map((x: any) => x.count))) * 100)}%`,
                      height: '100%', borderRadius: 999,
                      background: t.priority === 'critical' ? 'var(--danger)' : t.priority === 'high' ? 'var(--warning)' : 'var(--brand)',
                    }}
                  />
                </div>
                <span className="text-[12px] mono muted">{t.count}</span>
              </div>
            ))}
            {!d.tickets_by_priority?.length ? <div className="text-[13px] muted">No open tickets.</div> : null}
          </div>
          {h.sla_breaches ? (
            <div className="mt-4 flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--danger)' }}>
              <AlertTriangle size={14} /> {h.sla_breaches} ticket(s) breaching SLA — escalate today.
            </div>
          ) : null}
        </div>

        <div className="card card-pad">
          <div className="flex items-center justify-between mb-3">
            <div className="text-[14px] font-semibold">Project health</div>
            <Link to="/projects" className="text-[12px]" style={{ color: 'var(--brand)' }}>All projects</Link>
          </div>
          <div className="flex items-center gap-6">
            {(d.project_health ?? []).map((p: any) => (
              <div key={p.health} className="flex items-center gap-2">
                <span className="dot" style={{ color: p.health === 'red' ? 'var(--danger)' : p.health === 'amber' ? 'var(--warning)' : 'var(--success)' }} />
                <span className="text-[13px]">{titleCase(p.health)}</span>
                <span className="mono text-[13px] font-semibold">{p.count}</span>
              </div>
            ))}
            {!d.project_health?.length ? <div className="text-[13px] muted">No live projects.</div> : null}
          </div>
          <div className="mt-5">
            <div className="text-[12px] muted mb-2">Team in this workspace</div>
            <div className="flex items-center gap-1.5">
              {(me?.tenants ?? []).length ? <Users size={13} style={{ color: 'var(--ink-muted)' }} /> : null}
              <span className="text-[12.5px]">
                {me?.subscription?.seats_used ?? 0} of {me?.subscription?.seats ?? 0} seats used
              </span>
              <span className="badge badge-brand ml-auto">{me?.subscription?.plan ?? '—'} plan</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
