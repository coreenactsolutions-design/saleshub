import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Check, Copy, ExternalLink, Mail, RefreshCw, Send, Sparkles,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, titleCase } from '@/lib/format';
import { Modal, Spinner, useToast } from '@/components/ui/Primitives';

export type FollowUpEmailEntityType = 'lead' | 'opportunity' | 'account';
type FocusMode = 'auto' | 'last_remark' | 'full_timeline';
type ToneMode = 'professional' | 'warm' | 'concise' | 'executive';

interface FollowUpEmailDraft {
  entityType: FollowUpEmailEntityType;
  entityId: string;
  entityLabel: string;
  recipientName: string;
  recipientEmail: string | null;
  companyName: string | null;
  subject: string;
  body: string;
  suggestedFollowUpDate: string | null;
  suggestedNextAction: string;
  keyCallToAction: string;
  groundedPoints: string[];
  lastRemark: {
    id: string;
    date: string;
    channel: string;
    subject: string;
    notes: string;
    outcome: string | null;
    nextAction: string | null;
    authorName: string | null;
  } | null;
  timelineEventCount: number;
  focusUsed: FocusMode;
  toneUsed: ToneMode;
  smtpConfigured: boolean;
  model: string;
  provider: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  entityType: FollowUpEmailEntityType;
  entityId: string | null;
  entityTitle?: string;
  initialFocus?: FocusMode;
  overrideRemark?: string;
}

export function FollowUpEmailModal({
  open,
  onClose,
  entityType,
  entityId,
  entityTitle,
  initialFocus = 'auto',
  overrideRemark,
}: Props) {
  const { can } = useAuth();
  const { push } = useToast();
  const qc = useQueryClient();

  const [focus, setFocus] = useState<FocusMode>(initialFocus);
  const [tone, setTone] = useState<ToneMode>('professional');
  const [instructions, setInstructions] = useState('');
  const [draft, setDraft] = useState<FollowUpEmailDraft | null>(null);
  const [toEmail, setToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [createTask, setCreateTask] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const generateDraft = useMutation({
    mutationFn: (opts?: { focus?: FocusMode; tone?: ToneMode; instructions?: string }) => {
      setErrorMsg(null);
      return api<{ data: FollowUpEmailDraft }>('/ai/follow-up-email', {
        method: 'POST',
        body: {
          entityType,
          entityId,
          focus: opts?.focus ?? focus,
          tone: opts?.tone ?? tone,
          instructions: (opts?.instructions ?? instructions).trim() || undefined,
          overrideRemark: overrideRemark?.trim() || undefined,
        },
      });
    },
    onSuccess: (res) => {
      const d = res.data;
      setDraft(d);
      setToEmail(d.recipientEmail ?? '');
      setSubject(d.subject);
      setBody(d.body);
      setNextFollowUpDate(d.suggestedFollowUpDate ?? '');
      setErrorMsg(null);
    },
    onError: (err: any) => {
      setErrorMsg(err?.message ?? 'Could not generate follow-up email draft.');
    },
  });

  const saveOrSend = useMutation({
    mutationFn: (sendViaSmtp: boolean) =>
      api<{ data: { sent: boolean; task?: { code: string } | null; followUpUpdated: boolean } }>(
        '/ai/follow-up-email/log',
        {
          method: 'POST',
          body: {
            entityType,
            entityId,
            toEmail: toEmail.trim() || null,
            subject: subject.trim(),
            body: body.trim(),
            sendViaSmtp,
            nextFollowUpDate: nextFollowUpDate || null,
            createFollowUpTask: createTask,
          },
        },
      ),
    onSuccess: (res) => {
      const { sent, task, followUpUpdated } = res.data;
      const entityPlural =
        entityType === 'lead' ? 'leads' : entityType === 'opportunity' ? 'opportunities' : 'accounts';
      qc.invalidateQueries({ queryKey: ['record-timeline', entityPlural, entityId] });
      qc.invalidateQueries({ queryKey: ['ai'] });
      qc.invalidateQueries({ queryKey: [entityPlural] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });

      const extras = [
        followUpUpdated && nextFollowUpDate ? `follow-up set to ${fmtDate(nextFollowUpDate)}` : null,
        task?.code ? `task ${task.code} created` : null,
      ].filter(Boolean);
      const base = sent ? 'Follow-up email sent and logged to timeline' : 'Follow-up email logged to timeline';
      push(extras.length ? `${base} (${extras.join(', ')})` : base);
      onClose();
    },
    onError: (err: any) => {
      push(err?.message ?? 'Could not save follow-up email', 'error');
    },
  });

  useEffect(() => {
    if (!open || !entityId) return;
    setFocus(initialFocus);
    setTone('professional');
    setInstructions('');
    setDraft(null);
    setToEmail('');
    setSubject('');
    setBody('');
    setNextFollowUpDate('');
    setCreateTask(false);
    setCopied(false);
    setErrorMsg(null);
    generateDraft.mutate({ focus: initialFocus, tone: 'professional', instructions: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entityId, entityType, overrideRemark]);

  const handleCopy = async () => {
    const fullText = `Subject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      push('Email subject and body copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      push('Could not access clipboard', 'error');
    }
  };

  const mailtoHref = `mailto:${encodeURIComponent(toEmail.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const canSubmit = Boolean(subject.trim().length >= 2 && body.trim().length >= 5 && !saveOrSend.isPending);

  return (
    <Modal
      open={open}
      title={entityTitle ? `AI follow-up email — ${entityTitle}` : 'AI follow-up email'}
      onClose={() => !saveOrSend.isPending && onClose()}
      width={680}
      footer={
        <div className="flex items-center justify-between gap-2 w-full flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              className="btn btn-sm"
              disabled={!body.trim()}
              onClick={handleCopy}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy email'}
            </button>
            {body.trim() ? (
              <a
                href={mailtoHref}
                className="btn btn-sm"
              >
                <ExternalLink size={13} /> Open mail app
              </a>
            ) : null}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={saveOrSend.isPending}
              onClick={onClose}
            >
              Close
            </button>
            {can('activities:write') ? (
              <button
                type="button"
                className={draft?.smtpConfigured ? 'btn btn-sm' : 'btn btn-primary btn-sm'}
                disabled={!canSubmit}
                onClick={() => saveOrSend.mutate(false)}
              >
                <Mail size={13} />
                {saveOrSend.isPending ? 'Saving…' : 'Log to timeline'}
              </button>
            ) : null}
            {draft?.smtpConfigured && can('activities:write') ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!canSubmit || !toEmail.trim()}
                onClick={() => saveOrSend.mutate(true)}
              >
                <Send size={13} />
                {saveOrSend.isPending ? 'Sending…' : 'Send & log'}
              </button>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Controls: Focus + Tone + Custom Guidance */}
        <div
          className="rounded-xl p-3 space-y-2.5"
          style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="label">Context source</label>
              <select
                className="select"
                value={focus}
                onChange={(e) => {
                  const nextFocus = e.target.value as FocusMode;
                  setFocus(nextFocus);
                  generateDraft.mutate({ focus: nextFocus });
                }}
                disabled={generateDraft.isPending}
              >
                <option value="auto">Auto (last remark + timeline)</option>
                <option value="last_remark">Last remark updated</option>
                <option value="full_timeline">Full timeline synthesis</option>
              </select>
            </div>
            <div>
              <label className="label">Tone</label>
              <select
                className="select"
                value={tone}
                onChange={(e) => {
                  const nextTone = e.target.value as ToneMode;
                  setTone(nextTone);
                  generateDraft.mutate({ tone: nextTone });
                }}
                disabled={generateDraft.isPending}
              >
                <option value="professional">Professional</option>
                <option value="warm">Warm & conversational</option>
                <option value="concise">Short & direct</option>
                <option value="executive">Executive / ROI-focused</option>
              </select>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              className="input flex-1"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Optional guidance (e.g. propose Thursday 3 PM demo, mention revised GST quote)…"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !generateDraft.isPending) {
                  e.preventDefault();
                  generateDraft.mutate({});
                }
              }}
            />
            <button
              type="button"
              className="btn btn-sm shrink-0"
              disabled={generateDraft.isPending}
              onClick={() => generateDraft.mutate({})}
            >
              <RefreshCw size={13} className={generateDraft.isPending ? 'animate-spin' : ''} />
              {generateDraft.isPending ? 'Drafting…' : 'Regenerate'}
            </button>
          </div>
        </div>

        {/* Last Remark Context Strip */}
        {draft?.lastRemark ? (
          <div
            className="rounded-xl px-3.5 py-2.5 text-[12px]"
            style={{
              background: 'var(--surface-2)',
              border: '1px solid var(--line)',
              borderLeft: '3px solid var(--accent-sky-strong)',
            }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                Based on last remark · {titleCase(draft.lastRemark.channel)}
                {draft.lastRemark.date ? ` (${fmtDate(draft.lastRemark.date)})` : ''}
              </span>
              <span className="muted mono text-[11px]">
                {draft.timelineEventCount} timeline event{draft.timelineEventCount === 1 ? '' : 's'} analysed
              </span>
            </div>
            <div className="mt-1 muted leading-snug">
              <strong style={{ color: 'var(--ink-soft)' }}>{draft.lastRemark.subject}</strong>
              {draft.lastRemark.notes ? ` — ${draft.lastRemark.notes.slice(0, 220)}${draft.lastRemark.notes.length > 220 ? '…' : ''}` : ''}
            </div>
            {draft.lastRemark.nextAction ? (
              <div className="mt-1 text-[11.5px]" style={{ color: 'var(--accent-sky-strong)' }}>
                Logged next action: {draft.lastRemark.nextAction}
              </div>
            ) : null}
          </div>
        ) : draft ? (
          <div className="text-[12px] muted px-1">
            No timeline remarks logged yet — drafted from the {entityType} profile and requirement details.
          </div>
        ) : null}

        {/* Loading / Error / Composer */}
        {generateDraft.isPending && !draft ? (
          <div className="py-8">
            <Spinner label="Drafting follow-up email from timeline & last remark" />
          </div>
        ) : errorMsg ? (
          <div
            className="rounded-xl p-4 space-y-2"
            style={{
              background: 'color-mix(in srgb, var(--danger) 8%, var(--surface))',
              border: '1px solid color-mix(in srgb, var(--danger) 28%, var(--line))',
            }}
          >
            <div className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--danger)' }}>
              <AlertTriangle size={14} /> Could not draft email
            </div>
            <p className="text-[12.5px] muted">{errorMsg}</p>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => generateDraft.mutate({})}
            >
              <RefreshCw size={12} /> Try again
            </button>
          </div>
        ) : draft ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">To</label>
                <input
                  type="email"
                  className="input"
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="recipient@company.com"
                />
              </div>
              <div>
                <label className="label">Next follow-up date (optional)</label>
                <input
                  type="date"
                  className="input"
                  value={nextFollowUpDate}
                  onChange={(e) => setNextFollowUpDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="label">Subject</label>
              <input
                className="input"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Email subject line"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="label mb-0">Email body</label>
                <span className="text-[11px] muted flex items-center gap-1">
                  <Sparkles size={11} style={{ color: 'var(--accent-sky-strong)' }} />
                  Drafted by flo AI
                </span>
              </div>
              <textarea
                className="textarea leading-relaxed"
                rows={9}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>

            {draft.groundedPoints.length > 0 ? (
              <div className="text-[11.5px] muted space-y-1 pt-1">
                <div className="font-medium" style={{ color: 'var(--ink-soft)' }}>
                  Grounded in timeline & remarks:
                </div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {draft.groundedPoints.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {can('tasks:write') ? (
              <label className="flex items-center gap-2 text-[12.5px] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={createTask}
                  onChange={(e) => setCreateTask(e.target.checked)}
                />
                <span>Also create a follow-up reminder task when logging this email</span>
              </label>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
