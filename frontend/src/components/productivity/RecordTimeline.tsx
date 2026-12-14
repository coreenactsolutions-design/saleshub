import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, ArrowLeftRight, CheckSquare, FileText, Mail, MessageSquare,
  Phone, Plus, ShieldCheck, Sparkles, Video, Calendar, Filter,
} from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { Badge, EmptyState, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { FollowUpEmailModal, type FollowUpEmailEntityType } from '@/components/ai/FollowUpEmailModal';

interface Props {
  entity: 'leads' | 'accounts' | 'contacts' | 'opportunities' | 'projects' | 'tickets';
  recordId: string;
  compact?: boolean;
}

const KIND_ICON: Record<string, any> = {
  call: Phone,
  meeting: Video,
  demo: Video,
  email: Mail,
  whatsapp: MessageSquare,
  task: CheckSquare,
  ownership: ArrowLeftRight,
  commercial: FileText,
  finance: FileText,
  milestone: Calendar,
  system_event: ShieldCheck,
};

export function RecordTimeline({ entity, recordId, compact = false }: Props) {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();

  const [typeFilter, setTypeFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [logOpen, setLogOpen] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailFocus, setEmailFocus] = useState<'auto' | 'last_remark' | 'full_timeline'>('auto');

  const emailEntityType: FollowUpEmailEntityType | null =
    entity === 'leads'
      ? 'lead'
      : entity === 'opportunities'
        ? 'opportunity'
        : entity === 'accounts'
          ? 'account'
          : null;

  const [form, setForm] = useState({
    type: 'call',
    channel: 'phone',
    direction: 'outgoing',
    subject: '',
    notes: '',
    outcome: '',
    next_action: '',
    next_follow_up_at: '',
    duration_mins: 15,
    status: 'done',
    visibility: 'tenant',
    create_followup_task: false,
  });

  const { data: teamRes } = useQuery({
    queryKey: ['team'],
    queryFn: () => api<{ data: any[] }>('/team'),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['record-timeline', entity, recordId, typeFilter, channelFilter, ownerFilter],
    enabled: Boolean(recordId),
    queryFn: () =>
      api<{ data: any[]; meta: { total: number } }>(
        `/records/${entity}/${recordId}/timeline${qs({
          type: typeFilter,
          channel: channelFilter,
          owner_id: ownerFilter,
        })}`,
      ),
  });

  const logActivity = useMutation({
    mutationFn: () => {
      const fkMap: Record<Props['entity'], string> = {
        leads: 'lead_id',
        accounts: 'account_id',
        contacts: 'contact_id',
        opportunities: 'opportunity_id',
        projects: 'project_id',
        tickets: 'ticket_id',
      };
      return api('/activities', {
        method: 'POST',
        body: {
          ...form,
          [fkMap[entity]]: recordId,
          next_follow_up_at: form.next_follow_up_at ? new Date(form.next_follow_up_at).toISOString() : null,
        },
      });
    },
    onSuccess: () => {
      toast.push('Activity logged to timeline', 'success');
      setLogOpen(false);
      setForm({
        type: 'call', channel: 'phone', direction: 'outgoing', subject: '', notes: '',
        outcome: '', next_action: '', next_follow_up_at: '', duration_mins: 15,
        status: 'done', visibility: 'tenant', create_followup_task: false,
      });
      qc.invalidateQueries({ queryKey: ['record-timeline', entity, recordId] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['ai'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Could not log activity', 'error'),
  });

  const items = data?.data ?? [];
  const team = teamRes?.data ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[12px] font-medium muted">
            <Filter size={13} /> Timeline ({items.length})
          </span>
          <select className="select text-[12px] py-1" style={{ width: 'auto' }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="all">All event types</option>
            <option value="activity">Activities</option>
            <option value="call">Calls</option>
            <option value="meeting">Meetings</option>
            <option value="email">Emails</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="task">Tasks</option>
            <option value="ownership">Ownership changes</option>
            <option value="commercial">Quotations</option>
            <option value="finance">Invoices & Payments</option>
            <option value="milestone">Milestones</option>
            <option value="system_event">System events</option>
          </select>
          <select className="select text-[12px] py-1" style={{ width: 'auto' }} value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)}>
            <option value="all">All channels</option>
            <option value="phone">Phone</option>
            <option value="email">Email</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="teams">Teams / Video</option>
            <option value="task">Tasks</option>
            <option value="system">System</option>
          </select>
          {!compact && (
            <select className="select text-[12px] py-1" style={{ width: 'auto' }} value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
              <option value="all">All owners</option>
              {team.map((u) => (
                <option key={u.id} value={u.id}>{u.full_name}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {emailEntityType && can('ai:use') ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setEmailFocus('auto');
                setEmailModalOpen(true);
              }}
            >
              <Sparkles size={13} style={{ color: 'var(--accent-sky-strong)' }} /> AI Follow-up Email
            </button>
          ) : null}
          {can('activities:write') && (
            <button className="btn btn-primary btn-sm" onClick={() => setLogOpen(true)}>
              <Plus size={13} /> Log Interaction
            </button>
          )}
        </div>
      </div>

      {isLoading ? (
        <Spinner label="Loading timeline" />
      ) : items.length === 0 ? (
        <EmptyState
          title="No timeline events yet"
          body="Calls, meetings, emails, WhatsApp messages, tasks, and ownership changes appear here chronologically."
        />
      ) : (
        <div className="space-y-2">
          {items.map((it, idx) => {
            const Icon = KIND_ICON[it.subtype] ?? KIND_ICON[it.kind] ?? Activity;
            return (
              <div
                key={it.id}
                className="flex items-start gap-3 p-3 rounded-xl"
                style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
              >
                <div
                  className="grid place-items-center rounded-lg shrink-0 mt-0.5"
                  style={{ width: 30, height: 30, background: 'var(--surface-3)', color: 'var(--ink)' }}
                >
                  <Icon size={14} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-[13px]">{it.title}</div>
                    <div className="text-[11.5px] muted mono">{dateTime(it.timestamp)}</div>
                  </div>
                  {it.description && (
                    <div className="text-[12.5px] muted mt-1 whitespace-pre-wrap">{it.description}</div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11.5px] muted">
                      <Badge value={it.subtype} />
                      {it.status && <Badge value={it.status} />}
                      {it.channel && <span className="mono">{it.channel}</span>}
                      {it.owner_name && <span>by {it.owner_name}</span>}
                    </div>
                    {idx === 0 && emailEntityType && can('ai:use') ? (
                      <button
                        type="button"
                        className="text-[11.5px] font-medium inline-flex items-center gap-1 hover:underline"
                        style={{ color: 'var(--accent-sky-strong)' }}
                        onClick={() => {
                          setEmailFocus('last_remark');
                          setEmailModalOpen(true);
                        }}
                      >
                        <Mail size={12} /> Draft email from latest remark
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={logOpen}
        title="Log Interaction on Timeline"
        onClose={() => setLogOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setLogOpen(false)}>Cancel</button>
            <button
              className="btn btn-primary"
              disabled={!form.subject.trim() || logActivity.isPending}
              onClick={() => logActivity.mutate()}
            >
              {logActivity.isPending ? 'Saving…' : 'Save Interaction'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="label">Activity Type</label>
            <select className="select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="call">Call</option>
              <option value="meeting">Meeting</option>
              <option value="email">Email</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="demo">Product Demo</option>
              <option value="site_visit">Site Visit</option>
              <option value="follow_up">Follow-up</option>
              <option value="note">Note</option>
              <option value="document_shared">Document Shared</option>
            </select>
          </div>
          <div>
            <label className="label">Direction</label>
            <select className="select" value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}>
              <option value="outgoing">Outgoing</option>
              <option value="incoming">Incoming</option>
              <option value="internal">Internal</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="label">Subject *</label>
            <input className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. Discovery call regarding ERP rollout" />
          </div>
          <div className="md:col-span-2">
            <label className="label">Notes / Discussion Summary</label>
            <textarea className="textarea" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <div>
            <label className="label">Outcome</label>
            <input className="input" value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })} placeholder="e.g. Qualified, requested quote" />
          </div>
          <div>
            <label className="label">Duration (mins)</label>
            <input type="number" className="input" value={form.duration_mins} onChange={(e) => setForm({ ...form, duration_mins: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label">Next Action</label>
            <input className="input" value={form.next_action} onChange={(e) => setForm({ ...form, next_action: e.target.value })} placeholder="e.g. Send revised GST proposal" />
          </div>
          <div>
            <label className="label">Follow-up Date</label>
            <input type="datetime-local" className="input" value={form.next_follow_up_at} onChange={(e) => setForm({ ...form, next_follow_up_at: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <label className="flex items-center gap-2 text-[13px] cursor-pointer">
              <input
                type="checkbox"
                checked={form.create_followup_task}
                onChange={(e) => setForm({ ...form, create_followup_task: e.target.checked })}
              />
              <span>Automatically create a linked Follow-up Task for this next action</span>
            </label>
          </div>
        </div>
      </Modal>

      {emailEntityType ? (
        <FollowUpEmailModal
          open={emailModalOpen}
          onClose={() => setEmailModalOpen(false)}
          entityType={emailEntityType}
          entityId={recordId}
          initialFocus={emailFocus}
        />
      ) : null}
    </div>
  );
}
