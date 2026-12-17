import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, FolderKanban, Handshake, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { Badge, Spinner, useToast } from '@/components/ui/Primitives';
import { fmtDate, inr, inrShort } from '@/lib/format';

function PartnerImplementationPanel({ partner }: { partner: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'milestones' | 'projects' | 'leads'>('milestones');
  const [payingId, setPayingId] = useState<string | null>(null);
  const [payRef, setPayRef] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['partner-implementation', partner.id],
    queryFn: () => api<{ data: any }>(`/partners/${partner.id}/implementation-summary`),
  });

  const updatePayout = useMutation({
    mutationFn: ({
      projectId,
      milestoneId,
      status,
      ref,
    }: {
      projectId: string;
      milestoneId: string;
      status: 'approved' | 'paid';
      ref?: string;
    }) =>
      api(`/projects/${projectId}/milestones/${milestoneId}`, {
        method: 'PATCH',
        body: {
          partner_payout_status: status,
          ...(ref ? { partner_payout_ref: ref } : {}),
        },
      }),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['partner-implementation', partner.id] });
      qc.invalidateQueries({ queryKey: ['partners'] });
      qc.invalidateQueries({ queryKey: ['project', vars.projectId] });
      setPayingId(null);
      setPayRef('');
      push(vars.status === 'paid' ? 'Partner milestone payout recorded as Paid' : 'Partner payout approved');
    },
    onError: (e: any) => push(e.message ?? 'Could not update payout status', 'error'),
  });

  if (isLoading) return <Spinner label="Loading partner implementation ledger…" />;
  const summary = data?.data;
  if (!summary) return null;

  const { totals, leads = [], projects = [], milestones = [] } = summary;

  return (
    <div className="space-y-3">
      <div className="card card-pad space-y-3" style={{ background: 'var(--surface-2)' }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] uppercase tracking-wider muted font-semibold">
            <Handshake size={13} /> Implementation Sharing &amp; Payout Ledger
          </div>
          <span className="text-[11.5px] muted mono">Default {partner.commission_pct ?? 0}%</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
          <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <span className="muted block text-[11px]">Shared Leads</span>
            <strong className="mono text-[15px]">{totals?.shared_leads ?? 0}</strong>
          </div>
          <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <span className="muted block text-[11px]">Allocated Share</span>
            <strong className="mono text-[15px]" style={{ color: 'var(--brand)' }}>
              {inrShort(totals?.partner_allocated ?? 0)}
            </strong>
          </div>
          <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <span className="muted block text-[11px]">Due / Approved</span>
            <strong className="mono text-[15px]" style={{ color: 'var(--warning)' }}>
              {inrShort(totals?.partner_due ?? 0)}
            </strong>
          </div>
          <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
            <span className="muted block text-[11px]">Paid</span>
            <strong className="mono text-[15px]" style={{ color: 'var(--success)' }}>
              {inrShort(totals?.partner_paid ?? 0)}
            </strong>
          </div>
        </div>

        <div className="tabs">
          <button type="button" className={`tab ${tab === 'milestones' ? 'active' : ''}`} onClick={() => setTab('milestones')}>
            <Wallet size={12} className="inline mr-1" /> Milestones ({milestones.length})
          </button>
          <button type="button" className={`tab ${tab === 'projects' ? 'active' : ''}`} onClick={() => setTab('projects')}>
            <FolderKanban size={12} className="inline mr-1" /> Projects ({projects.length})
          </button>
          <button type="button" className={`tab ${tab === 'leads' ? 'active' : ''}`} onClick={() => setTab('leads')}>
            Leads ({leads.length})
          </button>
        </div>

        {tab === 'milestones' ? (
          milestones.length === 0 ? (
            <div className="text-[12.5px] muted py-4 text-center">
              No milestone splits assigned yet. Share a lead and divide the won project into milestones.
            </div>
          ) : (
            <div className="space-y-2">
              {milestones.map((m: any) => {
                const payoutStatus = m.partner_payout_status ?? 'pending';
                const isPaying = payingId === m.id;
                return (
                  <div key={m.id} className="p-2.5 rounded-lg space-y-2" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[12.8px] font-semibold truncate">{m.name}</div>
                        <div className="text-[11px] muted">
                          <Link to={`/projects/${m.project_id}`} className="underline" style={{ color: 'var(--ink)' }}>
                            {m.project_code} · {m.project_name}
                          </Link>
                          {' · '}{m.invoice_pct}% of value · {m.partner_share_pct}% split
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="mono text-[12.5px] font-semibold" style={{ color: 'var(--brand)' }}>
                          {inr(m.partner_share_amount)}
                        </div>
                        <div className="text-[10.5px] muted mono">of {inr(m.amount)}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <Badge value={m.status} label={`Delivery: ${m.status}`} />
                        <Badge value={payoutStatus} label={`Payout: ${payoutStatus}`} />
                        {m.partner_payout_ref ? <span className="muted mono">Ref: {m.partner_payout_ref}</span> : null}
                      </div>
                      {can('projects:write') && payoutStatus !== 'paid' ? (
                        <div className="flex items-center gap-1.5">
                          {payoutStatus === 'due' ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={updatePayout.isPending}
                              onClick={() =>
                                updatePayout.mutate({
                                  projectId: m.project_id,
                                  milestoneId: m.id,
                                  status: 'approved',
                                })
                              }
                            >
                              Approve
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setPayingId(isPaying ? null : m.id);
                              setPayRef('');
                            }}
                          >
                            <CheckCircle2 size={12} /> Mark paid
                          </button>
                        </div>
                      ) : null}
                    </div>
                    {isPaying ? (
                      <div className="flex gap-2 pt-1.5" style={{ borderTop: '1px solid var(--line)' }}>
                        <input
                          className="input h-8 text-[12px]"
                          placeholder="UTR / Payout reference (optional)"
                          value={payRef}
                          onChange={(e) => setPayRef(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm shrink-0"
                          disabled={updatePayout.isPending}
                          onClick={() =>
                            updatePayout.mutate({
                              projectId: m.project_id,
                              milestoneId: m.id,
                              status: 'paid',
                              ref: payRef.trim() || undefined,
                            })
                          }
                        >
                          Confirm paid
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )
        ) : null}

        {tab === 'projects' ? (
          projects.length === 0 ? (
            <div className="text-[12.5px] muted py-4 text-center">No implementation projects linked to this partner yet.</div>
          ) : (
            <div className="space-y-2">
              {projects.map((pr: any) => (
                <Link
                  key={pr.id}
                  to={`/projects/${pr.id}`}
                  className="block p-2.5 rounded-lg hover:opacity-90"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12.8px] font-semibold truncate">{pr.name}</div>
                      <div className="text-[11px] muted">
                        {pr.code} · {pr.account_name ?? 'Account'} · {pr.partner_share_pct}% split · {pr.milestone_count} milestones
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="mono text-[12.5px] font-semibold">{inr(pr.budget)}</div>
                      <div className="mono text-[11px]" style={{ color: 'var(--brand)' }}>
                        Share {inrShort(pr.milestone_partner_total)}
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )
        ) : null}

        {tab === 'leads' ? (
          leads.length === 0 ? (
            <div className="text-[12.5px] muted py-4 text-center">No leads shared with this partner yet.</div>
          ) : (
            <div className="space-y-2">
              {leads.map((l: any) => (
                <Link
                  key={l.id}
                  to={`/leads/${l.id}`}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                >
                  <div className="min-w-0">
                    <div className="text-[12.8px] font-semibold truncate flex items-center gap-1">
                      {l.subject} <ExternalLink size={11} className="opacity-60" />
                    </div>
                    <div className="text-[11px] muted">
                      {l.company_name ?? l.contact_name} · {fmtDate(l.created_at)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="mono text-[12px] font-semibold" style={{ color: 'var(--brand)' }}>
                      {l.partner_share_pct}% split
                    </div>
                    <div className="mono text-[11px] muted">{inrShort(l.estimated_value)}</div>
                  </div>
                </Link>
              ))}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

export default function Partners() {
  return (
    <ResourcePage
      config={RESOURCES.partners}
      toolbarExtra={
        <Link className="btn btn-sm" to="/deal-registrations">
          Deal registrations
        </Link>
      }
      renderDrawerExtra={(record) => (record?.id ? <PartnerImplementationPanel partner={record} /> : null)}
    />
  );
}
