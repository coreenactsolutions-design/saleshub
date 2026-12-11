import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Ban, FileSpreadsheet, UserCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { LeadBulkUploadModal } from '@/components/crm/LeadBulkUploadModal';
import { useToast } from '@/components/ui/Primitives';

function LeadActions({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [owner, setOwner] = useState('');

  const { data: team } = useQuery({
    queryKey: ['ref', 'team'],
    queryFn: () => api<{ data: any[] }>('/team'),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['leads'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const convert = useMutation({
    mutationFn: () => api(`/leads/${record.id}/convert`, { method: 'POST', body: {} }),
    onSuccess: () => { refresh(); push('Lead converted — account, contact and opportunity created'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const disqualify = useMutation({
    mutationFn: () => api(`/leads/${record.id}/disqualify`, { method: 'POST', body: { reason } }),
    onSuccess: () => { refresh(); push('Lead disqualified'); setReason(''); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const assign = useMutation({
    mutationFn: () => api(`/leads/${record.id}/assign`, { method: 'POST', body: { ownerId: owner } }),
    onSuccess: () => { refresh(); push('Lead reassigned'); },
    onError: (e: any) => push(e.message, 'error'),
  });

  const closed = ['converted', 'disqualified'].includes(record.status);

  return (
    <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
      <div className="text-[12px] uppercase tracking-wider muted mb-3">Lead actions</div>

      {closed ? (
        <div className="text-[13px] muted">
          {record.status === 'converted'
            ? 'This lead is converted. The account, contact and opportunity are linked on the record.'
            : `Disqualified: ${record.disqualify_reason ?? 'no reason recorded'}`}
        </div>
      ) : (
        <div className="space-y-4">
          {can('leads:write') ? (
            <div>
              <button className="btn btn-primary btn-sm w-full" onClick={() => convert.mutate()} disabled={convert.isPending}>
                <ArrowRightLeft size={14} /> {convert.isPending ? 'Converting…' : 'Convert to opportunity'}
              </button>
              <div className="hint">
                Product interest: {(record.product_interest ?? []).length
                  ? record.product_interest.join(', ')
                  : 'none captured — add at least one product before converting.'}
              </div>
            </div>
          ) : null}

          {can('leads:assign') ? (
            <div>
              <label className="label">Reassign owner</label>
              <div className="flex gap-2">
                <select className="select" value={owner} onChange={(e) => setOwner(e.target.value)}>
                  <option value="">Select a teammate…</option>
                  {(team?.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>{t.full_name} · {t.role_name}</option>
                  ))}
                </select>
                <button className="btn btn-sm" disabled={!owner || assign.isPending} onClick={() => assign.mutate()}>
                  <UserCheck size={14} /> Assign
                </button>
              </div>
            </div>
          ) : null}

          {can('leads:write') ? (
            <div>
              <label className="label">Disqualify (reason is mandatory)</label>
              <div className="flex gap-2">
                <input
                  className="input"
                  placeholder="e.g. No budget this fiscal"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <button
                  className="btn btn-sm"
                  style={{ color: 'var(--danger)' }}
                  disabled={reason.trim().length < 3 || disqualify.isPending}
                  onClick={() => disqualify.mutate()}
                >
                  <Ban size={14} /> Disqualify
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default function Leads() {
  const { can } = useAuth();
  const [bulkOpen, setBulkOpen] = useState(false);

  return (
    <>
      <ResourcePage
        config={RESOURCES.leads}
        actions={
          can('leads:write') ? (
            <button className="btn btn-sm" onClick={() => setBulkOpen(true)}>
              <FileSpreadsheet size={14} /> Import Excel
            </button>
          ) : null
        }
        renderDrawerExtra={(record) => (record?.id ? <LeadActions record={record} /> : null)}
      />
      <LeadBulkUploadModal open={bulkOpen} onClose={() => setBulkOpen(false)} />
    </>
  );
}
