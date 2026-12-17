import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Calendar, CheckCircle2, Clock, Download, MapPin, Plus, Video,
} from 'lucide-react';
import { api, apiBase, qs, tokenStore } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { Badge, EmptyState, Modal, Spinner, useToast } from '@/components/ui/Primitives';
import { ProductivityNav } from '@/components/productivity/ProductivityNav';

export default function CalendarScheduling() {
  const { can, me } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();

  const [scope, setScope] = useState<'team' | 'personal' | 'tasks' | 'activities'>('team');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [conflicts, setConflicts] = useState<any[] | null>(null);

  const [meeting, setMeeting] = useState({
    type: 'meeting',
    channel: 'teams',
    subject: '',
    due_at: new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 16),
    duration_mins: 45,
    owner_id: me?.user.id ?? '',
    location: '',
    meeting_url: 'https://teams.microsoft.com/l/meetup-join/flo360',
    notes: '',
    participantName: '',
    participantEmail: '',
    create_followup_task: true,
  });

  const { data: teamRes } = useQuery({ queryKey: ['team'], queryFn: () => api<{ data: any[] }>('/team') });
  const { data: calRes, isLoading } = useQuery({
    queryKey: ['tasks-calendar', scope, ownerFilter],
    queryFn: () =>
      api<{ data: { timezone: string; events: any[] } }>(
        `/tasks/calendar${qs({
          scope,
          owner_id: ownerFilter,
          from: new Date(Date.now() - 7 * 86400_000).toISOString(),
          to: new Date(Date.now() + 45 * 86400_000).toISOString(),
        })}`,
      ),
  });

  const checkConflicts = useMutation({
    mutationFn: () =>
      api<{ data: { hasConflicts: boolean; conflicts: any[] } }>('/tasks/calendar/check-conflicts', {
        method: 'POST',
        body: {
          start_at: new Date(meeting.due_at).toISOString(),
          duration_mins: Number(meeting.duration_mins) || 30,
          user_ids: [meeting.owner_id || me?.user.id],
        },
      }),
    onSuccess: (res) => {
      setConflicts(res.data.conflicts ?? []);
      if (res.data.hasConflicts) {
        toast.push(`${res.data.conflicts.length} scheduling conflict(s) detected`, 'error');
      } else {
        toast.push('Slot is free — no conflicts detected', 'success');
      }
    },
    onError: (err: any) => toast.push(err?.message ?? 'Conflict check failed', 'error'),
  });

  const createMeeting = useMutation({
    mutationFn: () =>
      api('/activities', {
        method: 'POST',
        body: {
          type: meeting.type,
          channel: meeting.channel,
          direction: 'outgoing',
          subject: meeting.subject,
          due_at: new Date(meeting.due_at).toISOString(),
          duration_mins: Number(meeting.duration_mins) || 30,
          owner_id: meeting.owner_id || undefined,
          location: meeting.location || null,
          meeting_url: meeting.meeting_url || null,
          notes: meeting.notes || null,
          status: 'open',
          participants: meeting.participantName.trim()
            ? [{ name: meeting.participantName.trim(), email: meeting.participantEmail.trim() || null, role: 'customer' }]
            : [],
          create_followup_task: meeting.create_followup_task,
          next_action: `Post-meeting recap for ${meeting.subject}`,
          next_follow_up_at: new Date(new Date(meeting.due_at).getTime() + 86400_000).toISOString(),
        },
      }),
    onSuccess: () => {
      toast.push('Meeting scheduled on calendar', 'success');
      setScheduleOpen(false);
      setConflicts(null);
      setMeeting({ ...meeting, subject: '', notes: '', participantName: '', participantEmail: '' });
      qc.invalidateQueries({ queryKey: ['tasks-calendar'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: any) => toast.push(err?.message ?? 'Failed to schedule meeting', 'error'),
  });

  const downloadIcs = async () => {
    try {
      const token = tokenStore.get();
      const res = await fetch(`${apiBase}/tasks/calendar.ics`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Calendar export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'flo360-schedule.ics';
      a.click();
      URL.revokeObjectURL(url);
      toast.push('Downloaded Outlook / M365 .ics calendar feed', 'success');
    } catch (err: any) {
      toast.push(err?.message ?? 'Could not export calendar', 'error');
    }
  };

  const events = calRes?.data?.events ?? [];
  const timezone = calRes?.data?.timezone ?? 'Asia/Kolkata';
  const team = teamRes?.data ?? [];

  // Group events by calendar date
  const grouped = events.reduce<Record<string, any[]>>((acc, ev) => {
    const key = new Date(ev.start_at).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
    (acc[key] ??= []).push(ev);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      <ProductivityNav />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Calendar & Scheduling</h1>
          <p className="muted text-[13px] mt-0.5">
            Unified personal & team schedule in <strong className="mono">{timezone}</strong> with conflict detection and Microsoft Outlook / M365 `.ics` calendar export.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-secondary" onClick={downloadIcs}>
            <Download size={14} /> Export Outlook (.ics)
          </button>
          {can('activities:write') && (
            <button className="btn btn-primary" onClick={() => setScheduleOpen(true)}>
              <Plus size={14} /> Schedule Meeting / Demo
            </button>
          )}
        </div>
      </div>

      <div className="card card-pad flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'team', label: 'Team Calendar' },
            { id: 'personal', label: 'My Calendar' },
            { id: 'tasks', label: 'Tasks Only' },
            { id: 'activities', label: 'Meetings & Calls Only' },
          ].map((tab) => (
            <button
              key={tab.id}
              className={`btn btn-sm ${scope === tab.id ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setScope(tab.id as any)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {scope !== 'personal' && (
          <select className="select" style={{ width: 'auto' }} value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
            <option value="all">All team members</option>
            {team.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </select>
        )}
      </div>

      {isLoading ? (
        <Spinner label="Loading calendar schedule" />
      ) : events.length === 0 ? (
        <EmptyState
          title="No upcoming scheduled items"
          body="Schedule a meeting, product demo, or create tasks with due dates to populate your calendar."
        />
      ) : (
        <div className="space-y-4">
          {Object.entries(grouped).map(([dayLabel, dayEvents]) => (
            <div key={dayLabel} className="card overflow-hidden">
              <div className="px-4 py-2.5 font-semibold text-[13px] flex items-center justify-between" style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
                <span className="inline-flex items-center gap-2"><Calendar size={14} /> {dayLabel}</span>
                <span className="mono text-[12px] muted">{dayEvents.length} item(s)</span>
              </div>
              <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {dayEvents.map((ev) => (
                  <div key={`${ev.source}-${ev.id}`} className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge value={ev.source === 'task' ? 'task' : ev.category} />
                        <span className="font-medium text-[14px]">{ev.title}</span>
                        {ev.code && <span className="mono text-[11.5px] muted">{ev.code}</span>}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 mt-1 text-[12px] muted">
                        <span className="inline-flex items-center gap-1 mono"><Clock size={12} /> {dateTime(ev.start_at)}</span>
                        {ev.owner_name && <span>Owner: {ev.owner_name}</span>}
                        {ev.account_name && <span>Account: {ev.account_name}</span>}
                        {ev.location && <span className="inline-flex items-center gap-1"><MapPin size={12} /> {ev.location}</span>}
                        {ev.meeting_url && (
                          <a href={ev.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline" style={{ color: 'var(--ink)' }}>
                            <Video size={12} /> Join Link
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge value={ev.priority} />
                      <Badge value={ev.status} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={scheduleOpen}
        title="Schedule Meeting / Product Demo"
        width={620}
        onClose={() => { setScheduleOpen(false); setConflicts(null); }}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => checkConflicts.mutate()} disabled={checkConflicts.isPending}>
              {checkConflicts.isPending ? 'Checking…' : 'Check Conflicts'}
            </button>
            <button className="btn btn-primary" disabled={!meeting.subject.trim() || createMeeting.isPending} onClick={() => createMeeting.mutate()}>
              {createMeeting.isPending ? 'Scheduling…' : 'Schedule Meeting'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <label className="label">Meeting Subject *</label>
            <input className="input" value={meeting.subject} onChange={(e) => setMeeting({ ...meeting, subject: e.target.value })} placeholder="e.g. Executive ERP Product Demo" />
          </div>
          <div>
            <label className="label">Event Type</label>
            <select className="select" value={meeting.type} onChange={(e) => setMeeting({ ...meeting, type: e.target.value })}>
              <option value="meeting">Meeting</option>
              <option value="demo">Product Demo</option>
              <option value="call">Scheduled Call</option>
              <option value="site_visit">Site Visit</option>
            </select>
          </div>
          <div>
            <label className="label">Host / Owner</label>
            <select className="select" value={meeting.owner_id} onChange={(e) => setMeeting({ ...meeting, owner_id: e.target.value })}>
              {team.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Date & Time ({timezone})</label>
            <input type="datetime-local" className="input" value={meeting.due_at} onChange={(e) => setMeeting({ ...meeting, due_at: e.target.value })} />
          </div>
          <div>
            <label className="label">Duration (mins)</label>
            <input type="number" className="input" value={meeting.duration_mins} onChange={(e) => setMeeting({ ...meeting, duration_mins: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label">Online Meeting URL</label>
            <input className="input" value={meeting.meeting_url} onChange={(e) => setMeeting({ ...meeting, meeting_url: e.target.value })} placeholder="https://teams.microsoft.com/..." />
          </div>
          <div>
            <label className="label">Location (Optional)</label>
            <input className="input" value={meeting.location} onChange={(e) => setMeeting({ ...meeting, location: e.target.value })} placeholder="Conference Room / Client Plant" />
          </div>
          <div>
            <label className="label">External Participant Name</label>
            <input className="input" value={meeting.participantName} onChange={(e) => setMeeting({ ...meeting, participantName: e.target.value })} placeholder="Customer contact name" />
          </div>
          <div>
            <label className="label">External Participant Email</label>
            <input type="email" className="input" value={meeting.participantEmail} onChange={(e) => setMeeting({ ...meeting, participantEmail: e.target.value })} placeholder="contact@company.in" />
          </div>
          <div className="md:col-span-2">
            <label className="label">Agenda / Notes</label>
            <textarea className="textarea" rows={2} value={meeting.notes} onChange={(e) => setMeeting({ ...meeting, notes: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <label className="flex items-center gap-2 text-[13px] cursor-pointer">
              <input type="checkbox" checked={meeting.create_followup_task} onChange={(e) => setMeeting({ ...meeting, create_followup_task: e.target.checked })} />
              <span>Auto-create post-meeting follow-up task</span>
            </label>
          </div>
          {conflicts !== null && (
            <div className="md:col-span-2 p-3 rounded-xl text-[12.5px]" style={{ background: conflicts.length ? 'var(--danger-soft)' : 'var(--success-soft)', color: conflicts.length ? 'var(--danger)' : 'var(--success)' }}>
              {conflicts.length ? (
                <div className="space-y-1">
                  <div className="font-semibold flex items-center gap-1.5"><AlertTriangle size={14} /> {conflicts.length} Overlapping Event(s)</div>
                  {conflicts.map((c) => <div key={c.id}>• {c.subject} ({dateTime(c.due_at)})</div>)}
                </div>
              ) : (
                <div className="font-medium flex items-center gap-1.5"><CheckCircle2 size={14} /> No scheduling conflicts for this time slot.</div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
