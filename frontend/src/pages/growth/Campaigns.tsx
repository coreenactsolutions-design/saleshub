import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';
import { Badge, useToast } from '@/components/ui/Primitives';
import { titleCase } from '@/lib/format';

function CampaignAudiencePanel({ record }: { record: any }) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const detail = useQuery({
    queryKey: ['campaign', record.id],
    queryFn: () => api<{ data: any }>(`/campaigns/${record.id}`),
  });

  const contactsRes = useQuery({
    queryKey: ['ref', 'contacts'],
    enabled: can('campaigns:write'),
    queryFn: () => api<{ data: any[] }>('/contacts?pageSize=100'),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['campaign', record.id] });
    qc.invalidateQueries({ queryKey: ['campaigns'] });
  };

  const enroll = useMutation({
    mutationFn: () =>
      api<{ data: { added: number; skipped_no_consent: number; skipped_duplicate: number } }>(
        `/campaigns/${record.id}/members`,
        { method: 'POST', body: { contactIds: selectedIds } },
      ),
    onSuccess: (res) => {
      refresh();
      setSelectedIds([]);
      const d = res.data;
      const notes = [`${d.added} enrolled`];
      if (d.skipped_no_consent) notes.push(`${d.skipped_no_consent} skipped (missing consent)`);
      if (d.skipped_duplicate) notes.push(`${d.skipped_duplicate} already enrolled`);
      push(notes.join(' · '));
    },
    onError: (e: any) => push(e.message ?? 'Could not enroll contacts', 'error'),
  });

  const dispatch = useMutation({
    mutationFn: () => api<{ data: { dispatched: number } }>(`/campaigns/${record.id}/dispatch`, { method: 'POST', body: {} }),
    onSuccess: (res) => {
      refresh();
      const count = res.data?.dispatched ?? 0;
      push(count > 0 ? `Dispatched ${count} queued member(s)` : 'No queued members to dispatch', count > 0 ? 'success' : 'info');
    },
    onError: (e: any) => push(e.message ?? 'Could not dispatch campaign', 'error'),
  });

  const camp = detail.data?.data;
  const members: any[] = camp?.members ?? [];
  const enrolledIds = new Set(members.map((m) => m.contact_id));
  const queuedCount = members.filter((m) => m.status === 'queued').length;
  const contacts = (contactsRes.data?.data ?? []).filter((c) => !enrolledIds.has(c.id));

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-4">
      <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
        <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
          <div className="text-[12px] uppercase tracking-wider muted flex items-center gap-1.5">
            <Users size={13} /> Audience &amp; Dispatch
          </div>
          {can('campaigns:write') && queuedCount > 0 ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={dispatch.isPending}
              onClick={() => dispatch.mutate()}
            >
              <Send size={13} /> {dispatch.isPending ? 'Dispatching…' : `Dispatch queued (${queuedCount})`}
            </button>
          ) : null}
        </div>
        <div className="text-[12.5px] muted mb-3">
          Enrolled: <span className="mono font-medium">{members.length}</span> · Queued:{' '}
          <span className="mono font-medium">{queuedCount}</span> · Channel: {titleCase(record.type)}
          {(record.type === 'email' || record.type === 'whatsapp') ? ' (opt-in consent enforced)' : ''}
        </div>

        {can('campaigns:write') ? (
          <div className="space-y-2">
            <div className="text-[12px] font-medium">Enroll contacts</div>
            {contacts.length === 0 ? (
              <div className="text-[12px] muted">All workspace contacts are already enrolled or none exist yet.</div>
            ) : (
              <>
                <div className="max-h-40 overflow-y-auto rounded-lg border p-2 space-y-1" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
                  {contacts.map((c) => {
                    const missingConsent =
                      (record.type === 'email' && !c.consent_email) ||
                      (record.type === 'whatsapp' && !c.consent_whatsapp);
                    return (
                      <label key={c.id} className="flex items-center justify-between gap-2 text-[12px] py-1 cursor-pointer">
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(c.id)}
                            onChange={() => toggleId(c.id)}
                            style={{ accentColor: 'var(--brand)' }}
                          />
                          <span className="truncate font-medium">
                            {c.full_name || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email}
                          </span>
                          <span className="muted truncate">{c.email ?? c.phone ?? ''}</span>
                        </span>
                        {missingConsent ? (
                          <span className="badge badge-warning">No consent</span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!selectedIds.length || enroll.isPending}
                  onClick={() => enroll.mutate()}
                >
                  {enroll.isPending ? 'Enrolling…' : `Enroll selected (${selectedIds.length})`}
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>

      {members.length > 0 ? (
        <div className="card card-pad" style={{ background: 'var(--surface-2)' }}>
          <div className="text-[12px] uppercase tracking-wider muted mb-2">Enrolled members</div>
          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {members.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-2 text-[12.5px] py-1" style={{ borderBottom: '1px solid var(--line)' }}>
                <div className="min-w-0">
                  <div className="font-medium truncate">{m.contact_name}</div>
                  <div className="text-[11px] muted truncate">{m.email ?? m.phone ?? '—'}</div>
                </div>
                <Badge value={m.status} />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Campaigns() {
  return (
    <ResourcePage
      config={RESOURCES.campaigns}
      renderDrawerExtra={(record) => (record?.id ? <CampaignAudiencePanel record={record} /> : null)}
    />
  );
}
