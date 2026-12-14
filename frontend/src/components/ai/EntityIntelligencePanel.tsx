import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Check, Mail, RefreshCw, ShieldAlert, Sparkles,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Progress, Spinner, useToast } from '@/components/ui/Primitives';
import { FollowUpEmailModal } from '@/components/ai/FollowUpEmailModal';
import { fmtDate, inrShort, titleCase } from '@/lib/format';

interface Props {
  entityType: 'lead' | 'opportunity' | 'account';
  entityId: string;
}

function healthColor(val?: string) {
  if (!val) return 'var(--ink-soft)';
  const lower = val.toLowerCase();
  if (lower.includes('high') || lower.includes('risk') || lower.includes('critical') || lower.includes('negative')) return 'var(--danger)';
  if (lower.includes('medium') || lower.includes('watch') || lower.includes('amber')) return 'var(--warning)';
  if (lower.includes('healthy') || lower.includes('positive') || lower.includes('low') || lower.includes('advocate') || lower.includes('satisfied')) return 'var(--success)';
  return 'var(--ink-soft)';
}

export function EntityIntelligencePanel({ entityType, entityId }: Props) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const { push } = useToast();
  const [emailOpen, setEmailOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['ai', 'intelligence', entityType, entityId],
    enabled: Boolean(entityId),
    queryFn: () => api<{ data: any }>(`/ai/intelligence/${entityType}/${entityId}`),
  });

  const analyze = useMutation({
    mutationFn: (useLlm: boolean) =>
      api(`/ai/intelligence/${entityType}/${entityId}/analyze`, {
        method: 'POST',
        body: { useLlm },
      }),
    onSuccess: (_, useLlm) => {
      qc.invalidateQueries({ queryKey: ['ai', 'intelligence', entityType, entityId] });
      qc.invalidateQueries({ queryKey: ['ai', 'recommendations'] });
      push(useLlm ? 'Deep AI analysis completed' : 'Intelligence refreshed from live timeline');
    },
    onError: (e: any) => push(e.message ?? 'Analysis failed', 'error'),
  });

  const fulfillCommitment = useMutation({
    mutationFn: (id: string) =>
      api(`/ai/commitments/${id}`, { method: 'PATCH', body: { status: 'fulfilled' } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ai', 'intelligence', entityType, entityId] });
      push('Commitment marked fulfilled');
    },
    onError: (e: any) => push(e.message ?? 'Could not update commitment', 'error'),
  });

  if (isLoading) return <Spinner label="Analysing timeline & record signals" />;
  if (error || !data?.data) {
    return (
      <div className="card card-pad text-[12.5px] muted">
        AI intelligence could not be loaded for this record.
      </div>
    );
  }

  const d = data.data;
  const tl = d.timeline ?? {};
  const breakdown = tl.epistemicBreakdown ?? {};
  const commitments: any[] = Array.isArray(tl.commitments) ? tl.commitments : [];
  const objections: any[] = Array.isArray(tl.objections) ? tl.objections : [];
  const contradictions: any[] = Array.isArray(tl.contradictions) ? tl.contradictions : [];
  const sourceRefs: any[] = Array.isArray(tl.sourceRefs) ? tl.sourceRefs : [];
  const methodology: Array<{ factor: string; impact: string; evidence: string }> = Array.isArray(d.methodology) ? d.methodology : [];

  return (
    <div className="space-y-3.5">
      {/* Header Controls */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold">
          <Sparkles size={13} style={{ color: 'var(--accent-sky-strong)' }} />
          <span>flo AI {titleCase(entityType)} Intelligence</span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {can('ai:use') ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setEmailOpen(true)}
            >
              <Mail size={12} /> Draft email
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-sm"
            disabled={analyze.isPending}
            onClick={() => analyze.mutate(false)}
          >
            <RefreshCw size={12} className={analyze.isPending ? 'animate-spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={analyze.isPending}
            onClick={() => analyze.mutate(true)}
          >
            <Sparkles size={12} /> Deep AI
          </button>
        </div>
      </div>

      {/* ================= LEAD INTELLIGENCE CARD ================= */}
      {entityType === 'lead' && typeof d.leadScore === 'number' ? (
        <div className="card card-pad space-y-3" style={{ background: 'var(--surface-2)' }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Lead Score</div>
              <div className="text-[22px] font-bold mono mt-0.5">{d.leadScore}/100</div>
              <div className="mt-1.5">
                <Progress
                  value={d.leadScore}
                  tone={d.leadScore >= 70 ? 'green' : d.leadScore >= 45 ? 'amber' : 'red'}
                />
              </div>
              <div className="text-[11px] muted mt-1">
                Est. conversion: <strong className="mono">{d.conversionProbability ?? d.leadScore}%</strong>
                {d.isDuplicate ? <span style={{ color: 'var(--danger)' }}> · Duplicate flag</span> : null}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Qualification Completeness</div>
              <div className="text-[22px] font-bold mono mt-0.5">{d.qualificationCompleteness}%</div>
              <div className="text-[11.5px] muted mt-1">
                Intent: <strong style={{ color: 'var(--ink)' }}>{titleCase(d.buyingIntent ?? 'unclear')}</strong>
              </div>
              {Array.isArray(d.missingFields) && d.missingFields.length > 0 ? (
                <div className="text-[11px] muted mt-1">
                  Missing: {d.missingFields.slice(0, 3).join(', ')}
                </div>
              ) : null}
            </div>
          </div>

          <dl className="kv text-[12.5px] pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <dt>Requirement summary</dt>
            <dd>{d.requirementSummary || 'Not captured yet'}</dd>
            <dt>Decision-maker</dt>
            <dd>{d.decisionMakerInfo || 'Not identified'}</dd>
            <dt>Budget status</dt>
            <dd>{d.budgetStatus || 'Unconfirmed'}</dd>
            <dt>Competitor info</dt>
            <dd>{d.competitorInfo || 'None mentioned'}</dd>
            <dt>Recommended next action</dt>
            <dd className="font-medium" style={{ color: 'var(--ink)' }}>{d.recommendedNextAction}</dd>
          </dl>

          {methodology.length > 0 ? (
            <div className="pt-2 space-y-1 text-[11.5px]" style={{ borderTop: '1px solid var(--line)' }}>
              <div className="text-[11px] uppercase tracking-wider muted">Score methodology</div>
              {methodology.slice(0, 5).map((m, idx) => (
                <div key={idx} className="flex items-baseline justify-between gap-2">
                  <span className="muted">
                    <strong style={{ color: 'var(--ink-soft)' }}>{m.factor}</strong> — {m.evidence}
                  </span>
                  <span className="mono font-medium shrink-0">{m.impact}</span>
                </div>
              ))}
            </div>
          ) : null}

          {d.disclaimer ? (
            <div className="text-[11px] muted pt-2" style={{ borderTop: '1px solid var(--line)' }}>
              <strong>Advisory Notice:</strong> {d.disclaimer}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ================= OPPORTUNITY INTELLIGENCE CARD ================= */}
      {entityType === 'opportunity' && typeof d.winProbability === 'number' ? (
        <div className="card card-pad space-y-3" style={{ background: 'var(--surface-2)' }}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Win Prob.</div>
              <div className="text-[20px] font-bold mono mt-0.5">{d.winProbability}%</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Deal Health</div>
              <div className="text-[14px] font-semibold mt-1" style={{ color: healthColor(d.dealHealth) }}>
                {titleCase(d.dealHealth ?? 'watch')}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Commercial Risk</div>
              <div className="text-[14px] font-semibold mt-1" style={{ color: healthColor(d.commercialRisk) }}>
                {titleCase(d.commercialRisk ?? 'low')}
              </div>
            </div>
          </div>

          <dl className="kv text-[12.5px] pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <dt>Closure risk</dt>
            <dd>{d.expectedClosureRisk || 'On track'}</dd>
            <dt>Stakeholder engagement</dt>
            <dd>{d.stakeholderEngagement || 'Unknown'}</dd>
            <dt>Budget & negotiation</dt>
            <dd>{d.budgetNegotiationStatus || 'Not started'}</dd>
            <dt>Competitor positioning</dt>
            <dd>{d.competitorPositioning || 'No competitor noted'}</dd>
            <dt>Recommended next action</dt>
            <dd className="font-medium" style={{ color: 'var(--ink)' }}>{d.recommendedNextAction}</dd>
          </dl>

          {methodology.length > 0 ? (
            <div className="pt-2 space-y-1 text-[11.5px]" style={{ borderTop: '1px solid var(--line)' }}>
              <div className="text-[11px] uppercase tracking-wider muted">Prediction methodology</div>
              {methodology.slice(0, 5).map((m, idx) => (
                <div key={idx} className="flex items-baseline justify-between gap-2">
                  <span className="muted">
                    <strong style={{ color: 'var(--ink-soft)' }}>{m.factor}</strong> — {m.evidence}
                  </span>
                  <span className="mono font-medium shrink-0">{m.impact}</span>
                </div>
              ))}
            </div>
          ) : null}

          {d.disclaimer ? (
            <div className="text-[11px] muted pt-2" style={{ borderTop: '1px solid var(--line)' }}>
              <strong>Advisory Estimate:</strong> {d.disclaimer}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ================= CUSTOMER 360 ACCOUNT INTELLIGENCE CARD ================= */}
      {entityType === 'account' && typeof d.healthScore === 'number' ? (
        <div className="card card-pad space-y-3" style={{ background: 'var(--surface-2)' }}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Account Health</div>
              <div className="text-[20px] font-bold mono mt-0.5">{d.healthScore}/100</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Satisfaction</div>
              <div className="text-[14px] font-semibold mt-1" style={{ color: healthColor(d.satisfactionTier) }}>
                {titleCase(d.satisfactionTier ?? 'stable')}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider muted">Renewal Risk</div>
              <div className="text-[14px] font-semibold mt-1" style={{ color: healthColor(d.renewalRisk) }}>
                {titleCase(d.renewalRisk ?? 'low')}
              </div>
            </div>
          </div>

          {d.summary ? (
            <div className="text-[12.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
              {d.summary}
            </div>
          ) : null}

          {d.commercialFootprint ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-[11.5px]" style={{ borderTop: '1px solid var(--line)' }}>
              <div>
                <div className="muted">Lifetime billed</div>
                <div className="font-semibold mono">{inrShort(d.commercialFootprint.lifetimeBilled ?? 0)}</div>
              </div>
              <div>
                <div className="muted">Open pipeline</div>
                <div className="font-semibold mono">{inrShort(d.commercialFootprint.openPipeline ?? 0)}</div>
              </div>
              <div>
                <div className="muted">Overdue AR</div>
                <div className="font-semibold mono">{inrShort(d.commercialFootprint.overdueBalance ?? 0)}</div>
              </div>
              <div>
                <div className="muted">Open tickets</div>
                <div className="font-semibold mono">{d.commercialFootprint.openTickets ?? 0}</div>
              </div>
            </div>
          ) : null}

          {Array.isArray(d.crossSellOpportunities) && d.crossSellOpportunities.length > 0 ? (
            <div className="pt-2" style={{ borderTop: '1px solid var(--line)' }}>
              <div className="text-[11px] uppercase tracking-wider muted mb-1">Cross-sell & expansion signals</div>
              <ul className="space-y-1 text-[12px] list-disc pl-4">
                {d.crossSellOpportunities.map((item: string, idx: number) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {Array.isArray(d.recommendedActions) && d.recommendedActions.length > 0 ? (
            <div className="pt-2" style={{ borderTop: '1px solid var(--line)' }}>
              <div className="text-[11px] uppercase tracking-wider muted mb-1">Recommended account actions</div>
              <ul className="space-y-1 text-[12px] list-disc pl-4">
                {d.recommendedActions.map((item: string, idx: number) => (
                  <li key={idx} className="font-medium">{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ================= TIMELINE & REMARK INTELLIGENCE ================= */}
      <div className="card card-pad space-y-3" style={{ background: 'var(--surface-2)' }}>
        <div className="flex items-center justify-between gap-2">
          <div className="text-[12px] uppercase tracking-wider muted">Timeline & Remark Intelligence</div>
          <div className="text-[11.5px] muted">
            Sentiment: <strong style={{ color: healthColor(tl.sentiment) }}>{titleCase(tl.sentiment ?? 'neutral')}</strong>
            {tl.customerIntent ? ` · Intent: ${titleCase(tl.customerIntent)}` : ''}
          </div>
        </div>

        <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
          {tl.summary ?? 'No timeline remarks analysed yet. Log calls, meetings, or notes and click Refresh.'}
        </p>

        {/* Contradictions Alert */}
        {contradictions.length > 0 ? (
          <div className="p-3 rounded-xl space-y-1" style={{ background: 'color-mix(in srgb, var(--danger) 8%, var(--surface))', border: '1px solid color-mix(in srgb, var(--danger) 28%, var(--line))' }}>
            <div className="text-[11.5px] font-semibold flex items-center gap-1.5" style={{ color: 'var(--danger)' }}>
              <ShieldAlert size={13} /> Detected contradictions ({contradictions.length})
            </div>
            {contradictions.map((c: any, idx: number) => (
              <div key={idx} className="text-[12px] leading-snug">
                {typeof c === 'string' ? c : c.detail ?? c.description}
              </div>
            ))}
          </div>
        ) : null}

        {/* Objections */}
        {objections.length > 0 ? (
          <div className="pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="text-[11px] uppercase tracking-wider muted mb-1.5 flex items-center gap-1">
              <AlertTriangle size={12} style={{ color: 'var(--warning)' }} /> Objections & Risks ({objections.length})
            </div>
            <div className="space-y-1.5">
              {objections.map((o: any, idx: number) => (
                <div key={idx} className="text-[12px] p-2 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                  <span className="font-medium">{titleCase(o.category ?? o.type ?? 'Objection')}:</span>{' '}
                  <span className="muted">{typeof o === 'string' ? o : o.detail ?? o.summary}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Commitments */}
        {commitments.length > 0 ? (
          <div className="pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="text-[11px] uppercase tracking-wider muted mb-1.5">
              Extracted Commitments ({commitments.length})
            </div>
            <div className="space-y-1.5">
              {commitments.map((c: any, idx: number) => (
                <div
                  key={c.id ?? idx}
                  className="text-[12px] p-2 rounded-lg flex items-start justify-between gap-2"
                  style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] muted">
                      <strong style={{ color: 'var(--ink-soft)' }}>{titleCase(c.committedBy ?? c.committed_by ?? 'team')}</strong>
                      {c.commitmentType ? ` · ${titleCase(c.commitmentType)}` : ''}
                      {c.dueDate || c.due_date ? ` · Due ${fmtDate(c.dueDate ?? c.due_date)}` : ''}
                      {c.status ? ` · ${titleCase(c.status)}` : ''}
                    </div>
                    <div className="mt-0.5">{c.description}</div>
                  </div>
                  {c.id && c.status !== 'fulfilled' ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm shrink-0"
                      onClick={() => fulfillCommitment.mutate(c.id)}
                    >
                      <Check size={12} /> Done
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Epistemic Breakdown: Facts vs Statements vs Estimates vs Assumptions vs Unknowns */}
        {(breakdown.facts?.length || breakdown.customer_statements?.length || breakdown.unknowns?.length) ? (
          <div className="pt-2 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="text-[11px] uppercase tracking-wider muted">
              Evidence Separation (Facts vs. Statements vs. Unknowns)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px]">
              {breakdown.facts?.length ? (
                <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                  <div className="font-semibold mb-1">Verified Facts</div>
                  <ul className="space-y-0.5 muted list-disc pl-3.5">
                    {breakdown.facts.slice(0, 4).map((x: string, i: number) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              ) : null}
              {breakdown.customer_statements?.length ? (
                <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                  <div className="font-semibold mb-1">Customer Statements</div>
                  <ul className="space-y-0.5 muted list-disc pl-3.5">
                    {breakdown.customer_statements.slice(0, 4).map((x: string, i: number) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              ) : null}
              {breakdown.estimates?.length ? (
                <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                  <div className="font-semibold mb-1">Estimates</div>
                  <ul className="space-y-0.5 muted list-disc pl-3.5">
                    {breakdown.estimates.slice(0, 3).map((x: string, i: number) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              ) : null}
              {breakdown.unknowns?.length ? (
                <div className="p-2.5 rounded-lg" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                  <div className="font-semibold mb-1">Unknowns / Missing Info</div>
                  <ul className="space-y-0.5 muted list-disc pl-3.5">
                    {breakdown.unknowns.slice(0, 4).map((x: string, i: number) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {sourceRefs.length > 0 ? (
          <div className="pt-2 text-[11px] muted" style={{ borderTop: '1px solid var(--line)' }}>
            Grounded in {sourceRefs.length} CRM source record(s)
            {tl.analyzedAt ? ` · Last analysed ${fmtDate(tl.analyzedAt)}` : ''}
          </div>
        ) : null}
      </div>

      <FollowUpEmailModal
        open={emailOpen}
        onClose={() => setEmailOpen(false)}
        entityType={entityType}
        entityId={entityId}
      />
    </div>
  );
}
