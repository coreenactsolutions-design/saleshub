import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Trophy, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { Badge, useToast } from '@/components/ui/Primitives';
import { inr } from '@/lib/format';

function DealDecisionPanel({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [comments, setComments] = useState('');

  const decide = useMutation({
    mutationFn: (decision: 'approved' | 'rejected' | 'won' | 'lost') =>
      api(`/deal-registrations/${record.id}/decide`, {
        method: 'POST',
        body: { decision, comments: comments.trim() || undefined },
      }),
    onSuccess: (_res, decision) => {
      qc.invalidateQueries({ queryKey: ['deal-registrations'] });
      qc.invalidateQueries({ queryKey: ['partners'] });
      setComments('');
      push(`Deal registration marked ${decision}`);
    },
    onError: (e: any) => push(e.message ?? 'Could not update decision', 'error'),
  });

  if (!can('partners:approve')) return null;

  return (
    <div className="card card-pad space-y-3" style={{ background: 'var(--surface-2)' }}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[12px] uppercase tracking-wider muted">Partner deal decision</div>
        <Badge value={record.status} />
      </div>
      <div className="text-[12.5px] muted">
        Estimated commission: <span className="mono font-medium">{inr(record.commission_amount ?? 0)}</span>
      </div>
      <div>
        <label className="label">Comments (optional)</label>
        <input
          className="input"
          value={comments}
          onChange={(e) => setComments(e.target.value)}
          placeholder="Channel protection confirmed / reason…"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={decide.isPending || record.status === 'approved'}
          onClick={() => decide.mutate('approved')}
        >
          <Check size={13} /> Approve
        </button>
        <button
          type="button"
          className="btn btn-sm"
          style={{ color: 'var(--danger)' }}
          disabled={decide.isPending || record.status === 'rejected'}
          onClick={() => decide.mutate('rejected')}
        >
          <X size={13} /> Reject
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={decide.isPending || record.status === 'won'}
          onClick={() => decide.mutate('won')}
        >
          <Trophy size={13} /> Mark won
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={decide.isPending || record.status === 'lost'}
          onClick={() => decide.mutate('lost')}
        >
          Mark lost
        </button>
      </div>
    </div>
  );
}

export default function DealRegistrations() {
  return (
    <ResourcePage
      config={RESOURCES['deal-registrations']}
      renderDrawerExtra={(record) => (record?.id ? <DealDecisionPanel record={record} /> : null)}
    />
  );
}
