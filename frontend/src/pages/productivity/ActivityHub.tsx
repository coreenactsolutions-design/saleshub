import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity, CheckCircle2, Mail, MessageSquare, Phone, Plus, Video, FileText, MapPin, X,
} from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime, titleCase } from '@/lib/format';
import { Avatar, Badge, EmptyState, KpiCard, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { ProductivityNav } from '@/components/productivity/ProductivityNav';

interface Props {
  initialGroup?: 'all' | 'calls_meetings' | 'meetings' | 'notes_documents';
  initialType?: 'call' | 'meeting' | 'email' | 'whatsapp' | 'note' | 'document_shared';
}

const TYPES = [
  'call', 'meeting', 'email', 'whatsapp', 'demo', 'site_visit', 'follow_up', 'note', 'document_shared', 'system_event',
];

function defaultChannelForType(type?: string) {
  if (type === 'email') return 'email';
  if (type === 'whatsapp') return 'whatsapp';
  if (type === 'meeting') return 'teams';
  if (type === 'note' || type === 'document_shared') return 'internal';
  return 'phone';
}

export default function ActivityHub({ initialGroup = 'all', initialType }: Props) {
  const { can, me } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { id: routeId } = useParams<{ id?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlActivityId = routeId ?? searchParams.get('id');

  const [typeFilter, setTypeFilter] = useState(initialType ?? 'all');
  const [directionFilter, setDirectionFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [q, setQ] = useState('');

  const [logOpen, setLogOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(urlActivityId);

  useEffect(() => {
    if (urlActivityId) setSelectedId(urlActivityId);
  }, [urlActivityId]);

  const closeDetail = () => {
    setSelectedId(null);
    if (routeId) {
      navigate('/activities', { replace: true });
    } else if (searchParams.has('id')) {
      const next = new URLSearchParams(searchParams);
      next.delete('id');
      setSearchParams(next, { replace: true });
    }
  };
  const [commentText, setCommentText] = useState('');
  const [completeTarget, setCompleteTarget] = useState<any>(null);
  const [completeOutcome, setCompleteOutcome] = useState('Completed successfully');
  const [completeNextAction, setCompleteNextAction] = useState('');
  const [completeCreateTask, setCompleteCreateTask] = useState(false);

  const defaultType = initialType ?? (initialGroup === 'meetings' ? 'meeting' : initialGroup === 'notes_documents' ? 'note' : 'call');

  const [form, setForm] = useState({
    type: defaultType as string,
    channel: defaultChannelForType(defaultType),
    direction: 'outgoing',
    subject: '',
    notes: '',
    due_at: new Date().toISOString().slice(0, 16),
    duration_mins: 20,
    priority: 'medium',
    status: 'open',
    outcome: '',
    disposition: '',
    sentiment: 'positive',
    next_action: '',
    next_follow_up_at: '',
    visibility: 'tenant',
    location: '',
    meeting_url: '',
    owner_id: me?.user.id ?? '',
    lead_id: '',
    account_id: '',
    opportunity_id: '',
    create_followup_task: false,
  });

  const { data: teamRes } = useQuery({ queryKey: ['team'], queryFn: () => api<{ data: any[] }>('/team') });
  const { data: leadsRes } = useQuery({ queryKey: ['leads-act'], enabled: logOpen, queryFn: () => api<{ data: any[] }>('/leads?pageSize=50') });
  const { data: accountsRes } = useQuery({ queryKey: ['acc-act'], enabled: logOpen, queryFn: () => api<{ data: any[] }>('/accounts?pageSize=50') });

  const { data, isLoading } = useQuery({
    queryKey: ['activities', initialGroup, initialType, typeFilter, directionFilter, ownerFilter, statusFilter, q],
    queryFn: () =>
      api<{ data: any[]; meta: { total: number } }>(
        `/activities${qs({
          group: initialGroup !== 'all' ? initialGroup : undefined,
          type: typeFilter,
          direction: directionFilter,
          owner_id: ownerFilter,
          status: statusFilter,
          q,
          pageSize: 60,
        })}`,
      ),
  });

  const { data: detailRes, isLoading: detailLoading } = useQuery({
    queryKey: ['activity-detail', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => api<{ data: any }>(`/activities/${selectedId}`),
  });

  const createAct = useMutation({
    mutationFn: () =>
      api('/activities', {
        method: 'POST',
        body: {
          ...form,
          due_at: form.due_at ? new Date(form.due_at).toISOString() : undefined,
          next_follow_up_at: form.next_follow_up_at ? new Date(form.next_follow_up_at).toISOString() : null,
          owner_id: form.owner_id || undefined,
          lead_id: form.lead_id || null,
          account_id: form.account_id || null,
          opportunity_id: form.opportunity_id || null,
          location: form.location || null,
          meeting_url: form.meeting_url || null,
        },
      }),
    onSuccess: (res: any) => {
      toast.push(
        res?.followUpTask ? 'Activity logged & follow-up task created' : 'Activity logged',
        'success',
      );
      setLogOpen(false);
      setForm({ ...form, subject: '', notes: '', outcome: '', next_action: '', next_follow_up_at: '' });
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to log activity', 'error'),
  });

  const completeAct = useMutation({
    mutationFn: () =>
      api(`/activities/${completeTarget.id}/complete`, {
        method: 'POST',
        body: {
          outcome: completeOutcome,
          next_action: completeNextAction || undefined,
          create_followup_task: completeCreateTask,
        },
      }),
    onSuccess: () => {
      toast.push('Activity completed & outcome recorded', 'success');
      setCompleteTarget(null);
      setCompleteNextAction('');
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      if (selectedId) qc.invalidateQueries({ queryKey: ['activity-detail', selectedId] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to complete activity', 'error'),
  });

  const addComment = useMutation({
    mutationFn: () => api(`/activities/${selectedId}/comments`, { method: 'POST', body: { body: commentText } }),
    onSuccess: () => {
      setCommentText('');
      qc.invalidateQueries({ queryKey: ['activity-detail', selectedId] });
    },
  });

  const items = data?.data ?? [];
  const team = teamRes?.data ?? [];
  const callsCount = items.filter((a) => a.type === 'call').length;
  const meetingsCount = items.filter((a) => ['meeting', 'demo', 'site_visit'].includes(a.type)).length;
  const digitalCount = items.filter((a) => ['email', 'whatsapp', 'document_shared'].includes(a.type)).length;
  const doneCount = items.filter((a) => a.status === 'done').length;

  const iconFor = (type: string) => {
    if (type === 'call') return <Phone size={14} />;
    if (type === 'meeting' || type === 'demo') return <Video size={14} />;
    if (type === 'email') return <Mail size={14} />;
    if (type === 'whatsapp') return <MessageSquare size={14} />;
    if (type === 'site_visit') return <MapPin size={14} />;
    if (type === 'document_shared') return <FileText size={14} />;
    return <Activity size={14} />;
  };

  return (
    <div className="space-y-4">
      <ProductivityNav />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">
            {initialType === 'call'
              ? 'Calls'
              : initialType === 'email'
              ? 'Emails'
              : initialType === 'whatsapp'
              ? 'WhatsApp'
              : initialGroup === 'meetings' || initialType === 'meeting'
              ? 'Meetings & Demos'
              : initialGroup === 'notes_documents'
              ? 'Notes & Documents'
              : initialGroup === 'calls_meetings'
              ? 'Calls, Meetings & Demos'
              : 'All Activities'}
          </h1>
          <p className="muted text-[13px] mt-0.5">
            Track every call, meeting, email, WhatsApp message, demo, site visit, and shared commercial document across CRM records.
          </p>
        </div>
        {can('activities:write') && (
          <button className="btn btn-primary" onClick={() => setLogOpen(true)}>
            <Plus size={14} /> Log Activity
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Total Shown" value={items.length} icon={<Activity size={16} />} />
        <KpiCard label="Calls" value={callsCount} icon={<Phone size={16} />} tone="info" />
        <KpiCard label="Meetings / Demos" value={meetingsCount} icon={<Video size={16} />} tone="warning" />
        <KpiCard label="Completed" value={doneCount} sub={`${digitalCount} email / WhatsApp`} icon={<CheckCircle2 size={16} />} tone="success" />
      </div>

      <div className="card card-pad grid grid-cols-1 md:grid-cols-5 gap-2">
        <input className="input" placeholder="Search subject, notes, outcome…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="all">All types</option>
          {TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}
        </select>
        <select className="select" value={directionFilter} onChange={(e) => setDirectionFilter(e.target.value)}>
          <option value="all">All directions</option>
          <option value="outgoing">Outgoing</option>
          <option value="incoming">Incoming</option>
          <option value="internal">Internal</option>
        </select>
        <select className="select" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
          <option value="all">All owners</option>
          {team.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
        </select>
        <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="done">Done</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      <div className="card overflow-hidden">
        {isLoading ? (
          <Spinner label="Loading activities" />
        ) : items.length === 0 ? (
          <EmptyState
            title="No activities recorded yet"
            body="Log calls, meetings, WhatsApp updates, or product demos to build a complete customer interaction timeline."
            action={can('activities:write') ? <button className="btn btn-primary" onClick={() => setLogOpen(true)}><Plus size={14} /> Log Activity</button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Activity</th>
                  <th>Channel / Dir</th>
                  <th>Linked Record</th>
                  <th>Owner</th>
                  <th>Scheduled / Logged</th>
                  <th>Outcome / Next Action</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id} className="cursor-pointer" onClick={() => setSelectedId(a.id)}>
                    <td>
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5 muted">{iconFor(a.type)}</span>
                        <div>
                          <div className="font-medium text-[13.5px]">{a.subject}</div>
                          <div className="text-[11.5px] muted mono">{a.code ?? ''} · {titleCase(a.type)} · {a.duration_mins ?? 0}m</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="text-[12.5px]">{titleCase(a.channel)}</div>
                      <div className="text-[11.5px] muted">{titleCase(a.direction)} · {titleCase(a.visibility)}</div>
                    </td>
                    <td className="text-[12.5px]">
                      {a.lead_code ? <div>Lead {a.lead_code}</div> : null}
                      {a.account_name ? <div className="muted">{a.account_name}</div> : null}
                      {!a.lead_code && !a.account_name ? <span className="muted">—</span> : null}
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <Avatar name={a.owner_name} size={24} />
                        <span className="text-[12.5px]">{a.owner_name ?? '—'}</span>
                      </div>
                    </td>
                    <td className="mono text-[12px] muted">{dateTime(a.due_at ?? a.created_at)}</td>
                    <td className="text-[12.5px] max-w-[240px]">
                      {a.outcome && <div className="truncate">{a.outcome}</div>}
                      {a.next_action && <div className="text-[11.5px] muted truncate">Next: {a.next_action}</div>}
                      {!a.outcome && !a.next_action && <span className="muted">—</span>}
                    </td>
                    <td><Badge value={a.status} /></td>
                    <td className="text-right" onClick={(e) => e.stopPropagation()}>
                      {can('activities:write') && a.status === 'open' && (
                        <button className="btn btn-secondary btn-sm" onClick={() => setCompleteTarget(a)}>
                          Complete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Activity Detail Drawer */}
      {selectedId && (
        <>
          <div className="overlay" onClick={closeDetail} />
          <div className="drawer" style={{ width: 'min(560px, 95vw)' }}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
              <div>
                <div className="mono text-[12px] muted">{detailRes?.data?.code ?? 'Activity'}</div>
                <div className="font-semibold text-[16px]">{detailRes?.data?.subject ?? 'Loading…'}</div>
              </div>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={closeDetail}><X size={16} /></button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {detailLoading || !detailRes?.data ? <Spinner /> : (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Badge value={detailRes.data.type} />
                    <Badge value={detailRes.data.status} />
                    <Badge value={detailRes.data.direction} />
                    <Badge value={detailRes.data.visibility} />
                  </div>
                  {detailRes.data.notes && (
                    <div className="p-3 rounded-xl text-[13px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                      {detailRes.data.notes}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
                    <div><span className="muted">Owner:</span> <strong>{detailRes.data.owner_name ?? '—'}</strong></div>
                    <div><span className="muted">Duration:</span> <strong className="mono">{detailRes.data.duration_mins ?? 0} mins</strong></div>
                    <div><span className="muted">Outcome:</span> <strong>{detailRes.data.outcome ?? '—'}</strong></div>
                    <div><span className="muted">Next Action:</span> <strong>{detailRes.data.next_action ?? '—'}</strong></div>
                  </div>
                  {(detailRes.data.participants ?? []).length > 0 && (
                    <div>
                      <div className="font-semibold text-[13px] mb-1.5">Participants</div>
                      <div className="space-y-1">
                        {detailRes.data.participants.map((p: any) => (
                          <div key={p.id} className="text-[12.5px] flex justify-between p-2 rounded-lg" style={{ border: '1px solid var(--line)' }}>
                            <span>{p.name} {p.email ? `(${p.email})` : ''}</span>
                            <Badge value={p.role} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="space-y-2">
                    <div className="font-semibold text-[13px]">Comments</div>
                    {(detailRes.data.comments ?? []).map((c: any) => (
                      <div key={c.id} className="p-2.5 rounded-lg text-[12.5px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                        <div className="flex justify-between text-[11.5px] muted">
                          <span className="font-medium text-[var(--ink)]">{c.author_name}</span>
                          <span className="mono">{dateTime(c.created_at)}</span>
                        </div>
                        <div className="mt-1">{c.body}</div>
                      </div>
                    ))}
                    {can('activities:write') && (
                      <div className="flex gap-2">
                        <input className="input flex-1" placeholder="Add follow-up note…" value={commentText} onChange={(e) => setCommentText(e.target.value)} />
                        <button className="btn btn-primary btn-sm" disabled={!commentText.trim()} onClick={() => addComment.mutate()}>Post</button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* Log Activity Modal */}
      <Modal
        open={logOpen}
        title="Log CRM Activity"
        width={640}
        onClose={() => setLogOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setLogOpen(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={!form.subject.trim() || createAct.isPending} onClick={() => createAct.mutate()}>
              {createAct.isPending ? 'Saving…' : 'Save Activity'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="label">Activity Type</label>
            <select className="select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Channel</label>
            <select className="select" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>
              <option value="phone">Phone</option>
              <option value="email">Email</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="teams">Microsoft Teams</option>
              <option value="zoom">Zoom</option>
              <option value="in_person">In-Person</option>
              <option value="internal">Internal</option>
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
          <div>
            <label className="label">Visibility</label>
            <select className="select" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
              <option value="tenant">Workspace (Tenant)</option>
              <option value="team">Team</option>
              <option value="private">Private (Owner only)</option>
              <option value="customer">Customer-visible</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="label">Subject *</label>
            <input className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. WhatsApp pricing follow-up with CFO" />
          </div>
          <div>
            <label className="label">Date & Time</label>
            <input type="datetime-local" className="input" value={form.due_at} onChange={(e) => setForm({ ...form, due_at: e.target.value })} />
          </div>
          <div>
            <label className="label">Duration (mins)</label>
            <input type="number" className="input" value={form.duration_mins} onChange={(e) => setForm({ ...form, duration_mins: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label">Related Lead</label>
            <select className="select" value={form.lead_id} onChange={(e) => setForm({ ...form, lead_id: e.target.value })}>
              <option value="">None</option>
              {(leadsRes?.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.code} — {l.subject}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Related Account</label>
            <select className="select" value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })}>
              <option value="">None</option>
              {(accountsRes?.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.code} — {a.legal_name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Status</label>
            <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="open">Open / Scheduled</option>
              <option value="done">Completed</option>
            </select>
          </div>
          <div>
            <label className="label">Outcome / Disposition</label>
            <input className="input" value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })} placeholder="e.g. Requested revised quote" />
          </div>
          <div>
            <label className="label">Next Action</label>
            <input className="input" value={form.next_action} onChange={(e) => setForm({ ...form, next_action: e.target.value })} placeholder="e.g. Share GST commercial deck" />
          </div>
          <div>
            <label className="label">Next Follow-up Date</label>
            <input type="datetime-local" className="input" value={form.next_follow_up_at} onChange={(e) => setForm({ ...form, next_follow_up_at: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <label className="label">Notes</label>
            <textarea className="textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <label className="flex items-center gap-2 text-[13px] cursor-pointer">
              <input type="checkbox" checked={form.create_followup_task} onChange={(e) => setForm({ ...form, create_followup_task: e.target.checked })} />
              <span>Automatically create a linked Follow-up Task in Tasks & Activities</span>
            </label>
          </div>
        </div>
      </Modal>

      {/* Complete Activity Modal */}
      <Modal
        open={Boolean(completeTarget)}
        title={`Complete Activity: ${completeTarget?.subject ?? ''}`}
        onClose={() => setCompleteTarget(null)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setCompleteTarget(null)}>Cancel</button>
            <button className="btn btn-primary" disabled={completeAct.isPending} onClick={() => completeAct.mutate()}>
              Save & Complete
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">Interaction Outcome</label>
            <input className="input" value={completeOutcome} onChange={(e) => setCompleteOutcome(e.target.value)} />
          </div>
          <div>
            <label className="label">Next Action (Optional)</label>
            <input className="input" value={completeNextAction} onChange={(e) => setCompleteNextAction(e.target.value)} placeholder="e.g. Follow up after board meeting" />
          </div>
          <label className="flex items-center gap-2 text-[13px] cursor-pointer">
            <input type="checkbox" checked={completeCreateTask} onChange={(e) => setCompleteCreateTask(e.target.checked)} />
            <span>Create linked follow-up task</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
