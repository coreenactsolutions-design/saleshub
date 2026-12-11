import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, forbidden, notFound, paginate } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requirePermission } from '../middleware/auth';
import { recordAudit, notify } from '../core/audit';
import { nextCode } from '../core/numbering';
import { can } from '../core/permissions';
import { emitIntelligenceEvent } from '../ai/recommendationEngine';

const router = Router();
router.use(authenticate);

const ACTIVITY_TYPES = [
  'task', 'call', 'meeting', 'email', 'whatsapp', 'demo',
  'site_visit', 'follow_up', 'note', 'document_shared', 'system_event',
] as const;

const createActivitySchema = z.object({
  type: z.enum(ACTIVITY_TYPES).default('call'),
  channel: z.string().trim().max(40).optional().default('phone'),
  direction: z.enum(['incoming', 'outgoing', 'internal']).default('outgoing'),
  subject: z.string().trim().min(2, 'Subject must be at least 2 characters').max(240),
  notes: z.string().max(4000).optional().nullable(),
  due_at: z.string().optional().nullable(),
  duration_mins: z.coerce.number().int().min(0).max(1440).optional().default(15),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  status: z.enum(['open', 'done', 'cancelled']).default('open'),
  outcome: z.string().max(500).optional().nullable(),
  disposition: z.string().max(120).optional().nullable(),
  sentiment: z.enum(['positive', 'neutral', 'negative']).optional().nullable(),
  next_action: z.string().max(500).optional().nullable(),
  next_follow_up_at: z.string().optional().nullable(),
  visibility: z.enum(['private', 'team', 'tenant', 'customer']).default('tenant'),
  location: z.string().max(240).optional().nullable(),
  meeting_url: z.string().max(500).optional().nullable(),
  owner_id: z.string().uuid().optional().nullable(),
  account_id: z.string().uuid().optional().nullable(),
  contact_id: z.string().uuid().optional().nullable(),
  lead_id: z.string().uuid().optional().nullable(),
  opportunity_id: z.string().uuid().optional().nullable(),
  project_id: z.string().uuid().optional().nullable(),
  ticket_id: z.string().uuid().optional().nullable(),
  participants: z.array(z.object({
    user_id: z.string().uuid().optional().nullable(),
    contact_id: z.string().uuid().optional().nullable(),
    name: z.string().trim().min(1).max(160),
    email: z.string().email().optional().nullable(),
    role: z.enum(['organizer', 'attendee', 'optional', 'customer']).optional().default('attendee'),
  })).optional().default([]),
  attachments: z.array(z.object({
    file_name: z.string().trim().min(1).max(200),
    file_url: z.string().trim().min(1).max(1000),
    mime_type: z.string().optional().nullable(),
  })).optional().default([]),
  create_followup_task: z.boolean().optional().default(false),
});

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function validateTenantEntityLinks(tenantId: string, d: Record<string, any>) {
  const checks: Array<[string, string | null | undefined, string]> = [
    ['leads', d.lead_id, 'Lead'],
    ['accounts', d.account_id, 'Account'],
    ['contacts', d.contact_id, 'Contact'],
    ['opportunities', d.opportunity_id, 'Opportunity'],
    ['projects', d.project_id, 'Project'],
    ['tickets', d.ticket_id, 'Ticket'],
  ];
  for (const [table, id, label] of checks) {
    if (!id) continue;
    const row = await one(`SELECT id FROM ${table} WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
    if (!row) throw badRequest(`Linked ${label} does not exist in this workspace`);
  }
}

router.get(
  '/activities/calendar',
  requirePermission('activities:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT t.*, u.full_name AS owner_name, a.legal_name AS account_name, l.subject AS lead_subject
         FROM activities t
         LEFT JOIN users u ON u.id = t.owner_id
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN leads l ON l.id = t.lead_id
        WHERE t.tenant_id = $1
          AND t.due_at IS NOT NULL
          AND t.due_at >= $2::timestamptz AND t.due_at <= $3::timestamptz
          AND (t.visibility <> 'private' OR t.owner_id = $4 OR t.created_by = $4)
        ORDER BY t.due_at ASC`,
      [req.ctx.tenantId, req.query.from ?? '2000-01-01', req.query.to ?? '2100-01-01', req.ctx.userId],
    );
    res.json({ data: rows });
  }),
);

router.get(
  '/activities',
  requirePermission('activities:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const { page, pageSize, offset } = paginate(req.query as Record<string, unknown>);
    const params: unknown[] = [t];
    const isAdmin = can(req.ctx.permissions, 'tasks:view_all');
    const where: string[] = ['t.tenant_id = $1'];
    if (!isAdmin) {
      params.push(req.ctx.userId);
      where.push(`(t.visibility <> 'private' OR t.owner_id = $${params.length} OR t.created_by = $${params.length})`);
    }

    if (req.query.group === 'calls_meetings') {
      where.push(`t.type IN ('call','meeting','demo','site_visit')`);
    } else if (req.query.group === 'meetings') {
      where.push(`t.type IN ('meeting','demo','site_visit')`);
    } else if (req.query.group === 'notes_documents') {
      where.push(`t.type IN ('note','document_shared')`);
    }

    const eqFilters: Array<[string, string]> = [
      ['type', 't.type'],
      ['channel', 't.channel'],
      ['direction', 't.direction'],
      ['status', 't.status'],
      ['priority', 't.priority'],
      ['visibility', 't.visibility'],
      ['owner_id', 't.owner_id'],
      ['lead_id', 't.lead_id'],
      ['account_id', 't.account_id'],
      ['contact_id', 't.contact_id'],
      ['opportunity_id', 't.opportunity_id'],
      ['project_id', 't.project_id'],
      ['ticket_id', 't.ticket_id'],
    ];
    for (const [key, col] of eqFilters) {
      const val = req.query[key];
      if (val && String(val).trim()) {
        params.push(String(val).trim());
        where.push(`${col} = $${params.length}`);
      }
    }

    if (req.query.from) {
      params.push(String(req.query.from));
      where.push(`COALESCE(t.due_at, t.created_at) >= $${params.length}::timestamptz`);
    }
    if (req.query.to) {
      params.push(String(req.query.to));
      where.push(`COALESCE(t.due_at, t.created_at) <= $${params.length}::timestamptz`);
    }
    const q = String(req.query.q ?? '').trim();
    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      where.push(`(t.subject ILIKE ${p} OR COALESCE(t.notes,'') ILIKE ${p} OR COALESCE(t.outcome,'') ILIKE ${p} OR COALESCE(t.code,'') ILIKE ${p})`);
    }

    const whereSql = where.join(' AND ');
    const countRes = await one<{ total: number }>(`SELECT COUNT(*)::int AS total FROM activities t WHERE ${whereSql}`, params);

    const listParams = [...params, pageSize, offset];
    const rows = await query(
      `SELECT t.*,
              u.full_name AS owner_name,
              u.avatar_url AS owner_avatar_url,
              a.legal_name AS account_name,
              l.code AS lead_code, l.subject AS lead_subject,
              o.code AS opportunity_code, o.name AS opportunity_name,
              p.code AS project_code, p.name AS project_name,
              tk.code AS ticket_code, tk.subject AS ticket_subject,
              (SELECT COALESCE(json_agg(json_build_object('id', ap.id, 'name', ap.name, 'email', ap.email, 'role', ap.role)), '[]'::json)
                 FROM activity_participants ap WHERE ap.activity_id = t.id) AS participants,
              (SELECT COUNT(*)::int FROM activity_comments ac WHERE ac.activity_id = t.id) AS comment_count
         FROM activities t
         LEFT JOIN users u ON u.id = t.owner_id
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN leads l ON l.id = t.lead_id
         LEFT JOIN opportunities o ON o.id = t.opportunity_id
         LEFT JOIN projects p ON p.id = t.project_id
         LEFT JOIN tickets tk ON tk.id = t.ticket_id
        WHERE ${whereSql}
        ORDER BY COALESCE(t.due_at, t.created_at) DESC
        LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    res.json({ data: rows, meta: { total: countRes?.total ?? 0, page, pageSize } });
  }),
);

router.post(
  '/activities',
  requirePermission('activities:write'),
  asyncHandler(async (req, res) => {
    const parsed = createActivitySchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid activity payload');
    const d = parsed.data;
    if (d.meeting_url && !isSafeHttpUrl(d.meeting_url)) {
      throw badRequest('Meeting URL must start with http:// or https://');
    }
    for (const att of d.attachments) {
      if (!isSafeHttpUrl(att.file_url)) throw badRequest('Attachment URL must start with http:// or https://');
    }
    await validateTenantEntityLinks(req.ctx.tenantId, d);

    const ownerId = d.owner_id ?? req.ctx.userId;
    const ownerCheck = await one(
      `SELECT u.id FROM tenant_users tu JOIN users u ON u.id = tu.user_id
        WHERE tu.tenant_id = $1 AND u.id = $2 AND tu.status = 'active' AND u.status = 'active'`,
      [req.ctx.tenantId, ownerId],
    );
    if (!ownerCheck) throw badRequest('Activity owner must be an active employee in this workspace');

    const result = await withTransaction(async (client) => {
      const code = await nextCode(req.ctx.tenantId, 'activity', client);
      const completedAt = d.status === 'done' ? new Date().toISOString() : null;
      const actRes = await client.query<any>(
        `INSERT INTO activities
           (tenant_id, code, type, channel, direction, subject, notes, due_at, completed_at,
            duration_mins, priority, status, outcome, disposition, next_action, next_follow_up_at,
            visibility, location, meeting_url, owner_id, created_by,
            account_id, contact_id, lead_id, opportunity_id, project_id, ticket_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
         RETURNING *`,
        [
          req.ctx.tenantId, code, d.type, d.channel, d.direction, d.subject, d.notes ?? null,
          d.due_at ? new Date(d.due_at).toISOString() : new Date().toISOString(), completedAt,
          d.duration_mins ?? 15, d.priority, d.status, d.outcome ?? null, d.disposition ?? null,
          d.next_action ?? null, d.next_follow_up_at ? new Date(d.next_follow_up_at).toISOString() : null,
          d.visibility, d.location ?? null, d.meeting_url ?? null, ownerId, req.ctx.userId,
          d.account_id ?? null, d.contact_id ?? null, d.lead_id ?? null,
          d.opportunity_id ?? null, d.project_id ?? null, d.ticket_id ?? null,
        ],
      );
      const act = actRes.rows[0];

      // Insert validated activity_links for fast entity cross-referencing
      const linkPairs: Array<[string, string | null | undefined]> = [
        ['lead', d.lead_id], ['account', d.account_id], ['contact', d.contact_id],
        ['opportunity', d.opportunity_id], ['project', d.project_id], ['ticket', d.ticket_id],
      ];
      for (const [et, eid] of linkPairs) {
        if (!eid) continue;
        await client.query(
          `INSERT INTO activity_links (tenant_id, activity_id, entity_type, entity_id)
           VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, act.id, et, eid],
        );
      }

      for (const p of d.participants) {
        await client.query(
          `INSERT INTO activity_participants (tenant_id, activity_id, user_id, contact_id, name, email, role)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [req.ctx.tenantId, act.id, p.user_id ?? null, p.contact_id ?? null, p.name, p.email ?? null, p.role],
        );
      }
      for (const att of d.attachments) {
        await client.query(
          `INSERT INTO activity_attachments (tenant_id, activity_id, file_name, file_url, mime_type, uploaded_by)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [req.ctx.tenantId, act.id, att.file_name, att.file_url, att.mime_type ?? null, req.ctx.userId],
        );
      }
      if (d.outcome) {
        await client.query(
          `INSERT INTO activity_outcomes (tenant_id, activity_id, outcome, disposition, sentiment, next_action, follow_up_date, recorded_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            req.ctx.tenantId, act.id, d.outcome, d.disposition ?? null, d.sentiment ?? null,
            d.next_action ?? null, d.next_follow_up_at ? new Date(d.next_follow_up_at).toISOString() : null, req.ctx.userId,
          ],
        );
      }

      // Update lead status to contacted if a call/meeting/email/whatsapp/demo is logged against a new/assigned lead
      if (d.lead_id && ['call', 'meeting', 'email', 'whatsapp', 'demo', 'site_visit'].includes(d.type)) {
        await client.query(
          `UPDATE leads
              SET status = CASE WHEN status IN ('new','assigned') THEN 'contacted' ELSE status END,
                  next_follow_up = COALESCE($3::date, next_follow_up),
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, d.lead_id, d.next_follow_up_at ? d.next_follow_up_at.slice(0, 10) : null],
        );
      }

      // Optional auto-follow-up Task creation (interconnected but separate entity)
      let followUpTask: any = null;
      if (d.create_followup_task && (d.next_action || d.next_follow_up_at)) {
        const taskCode = await nextCode(req.ctx.tenantId, 'task', client);
        const tRes = await client.query<any>(
          `INSERT INTO tasks
             (tenant_id, code, title, description, category, task_type, priority, status,
              start_date, due_date, created_by, owner_id, source_activity_id, source_origin,
              lead_id, account_id, contact_id, opportunity_id, project_id, ticket_id)
           VALUES ($1,$2,$3,$4,$5,'follow_up',$6,'open',now(),$7,$8,$9,$10,'system',$11,$12,$13,$14,$15,$16)
           RETURNING *`,
          [
            req.ctx.tenantId, taskCode,
            d.next_action ? `Follow-up: ${d.next_action}` : `Follow-up after ${d.subject}`,
            `Automatically created from activity ${code} (${d.type}).`,
            d.ticket_id ? 'support' : d.project_id ? 'project' : 'sales',
            d.priority === 'medium' ? 'normal' : d.priority,
            d.next_follow_up_at ? new Date(d.next_follow_up_at).toISOString() : new Date(Date.now() + 2 * 86400_000).toISOString(),
            req.ctx.userId, ownerId, act.id,
            d.lead_id ?? null, d.account_id ?? null, d.contact_id ?? null,
            d.opportunity_id ?? null, d.project_id ?? null, d.ticket_id ?? null,
          ],
        );
        followUpTask = tRes.rows[0];
        await client.query(
          `INSERT INTO task_assignees (tenant_id, task_id, user_id, role, assigned_by)
           VALUES ($1,$2,$3,'owner',$4) ON CONFLICT DO NOTHING`,
          [req.ctx.tenantId, followUpTask.id, ownerId, req.ctx.userId],
        );
        await client.query(
          `INSERT INTO task_status_history (tenant_id, task_id, from_status, to_status, changed_by, changed_by_name, note)
           VALUES ($1,$2,NULL,'open',$3,$4,$5)`,
          [req.ctx.tenantId, followUpTask.id, req.ctx.userId, req.ctx.userName, `Created from activity ${code}`],
        );
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'activities', entityId: act.id, action: 'create',
          summary: `Logged ${d.type} activity ${code}: ${d.subject}`,
        },
        client,
      );
      return { activity: act, followUpTask };
    });

    const targetEntityType = d.opportunity_id ? 'opportunity' : d.lead_id ? 'lead' : d.account_id ? 'account' : 'activity';
    const targetEntityId = d.opportunity_id ?? d.lead_id ?? d.account_id ?? result.activity.id;
    emitIntelligenceEvent({
      tenantId: req.ctx.tenantId,
      event: `activity_${d.type}_logged`,
      entityType: targetEntityType,
      entityId: targetEntityId,
      actorId: req.ctx.userId,
    });

    res.status(201).json({ data: result.activity, followUpTask: result.followUpTask });
  }),
);

router.get(
  '/activities/:id',
  requirePermission('activities:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const act = await one<any>(
      `SELECT a.*, u.full_name AS owner_name, acc.legal_name AS account_name,
              l.code AS lead_code, l.subject AS lead_subject, o.name AS opportunity_name
         FROM activities a
         LEFT JOIN users u ON u.id = a.owner_id
         LEFT JOIN accounts acc ON acc.id = a.account_id
         LEFT JOIN leads l ON l.id = a.lead_id
         LEFT JOIN opportunities o ON o.id = a.opportunity_id
        WHERE a.tenant_id = $1 AND a.id = $2`,
      [t, req.params.id],
    );
    if (!act) throw notFound('Activity not found');
    if (act.visibility === 'private' && act.owner_id !== req.ctx.userId && act.created_by !== req.ctx.userId && !can(req.ctx.permissions, 'tasks:view_all')) {
      throw forbidden('This activity is private');
    }
    const [participants, attachments, comments, outcomes] = await Promise.all([
      query('SELECT * FROM activity_participants WHERE tenant_id = $1 AND activity_id = $2 ORDER BY created_at ASC', [t, act.id]),
      query('SELECT * FROM activity_attachments WHERE tenant_id = $1 AND activity_id = $2 ORDER BY created_at DESC', [t, act.id]),
      query('SELECT * FROM activity_comments WHERE tenant_id = $1 AND activity_id = $2 ORDER BY created_at ASC', [t, act.id]),
      query('SELECT * FROM activity_outcomes WHERE tenant_id = $1 AND activity_id = $2 ORDER BY created_at DESC', [t, act.id]),
    ]);
    res.json({ data: { ...act, participants, attachments, comments, outcomes } });
  }),
);

router.patch(
  '/activities/:id',
  requirePermission('activities:write'),
  asyncHandler(async (req, res) => {
    const parsed = createActivitySchema.partial().safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid activity update');
    const d = parsed.data;
    if (d.meeting_url && !isSafeHttpUrl(d.meeting_url)) throw badRequest('Invalid meeting URL');
    const existing = await one<any>('SELECT * FROM activities WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!existing) throw notFound('Activity not found');
    await validateTenantEntityLinks(req.ctx.tenantId, d);

    const updated = await one(
      `UPDATE activities
          SET type = COALESCE($3, type),
              channel = COALESCE($4, channel),
              direction = COALESCE($5, direction),
              subject = COALESCE($6, subject),
              notes = COALESCE($7, notes),
              due_at = COALESCE($8, due_at),
              duration_mins = COALESCE($9, duration_mins),
              priority = COALESCE($10, priority),
              status = COALESCE($11, status),
              outcome = COALESCE($12, outcome),
              disposition = COALESCE($13, disposition),
              next_action = COALESCE($14, next_action),
              next_follow_up_at = COALESCE($15, next_follow_up_at),
              visibility = COALESCE($16, visibility),
              location = COALESCE($17, location),
              meeting_url = COALESCE($18, meeting_url),
              completed_at = CASE WHEN $11 = 'done' THEN COALESCE(completed_at, now()) ELSE completed_at END,
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2
        RETURNING *`,
      [
        req.ctx.tenantId, existing.id, d.type ?? null, d.channel ?? null, d.direction ?? null,
        d.subject ?? null, d.notes ?? null, d.due_at ? new Date(d.due_at).toISOString() : null,
        d.duration_mins ?? null, d.priority ?? null, d.status ?? null, d.outcome ?? null,
        d.disposition ?? null, d.next_action ?? null,
        d.next_follow_up_at ? new Date(d.next_follow_up_at).toISOString() : null,
        d.visibility ?? null, d.location ?? null, d.meeting_url ?? null,
      ],
    );
    res.json({ data: updated });
  }),
);

router.post(
  '/activities/:id/complete',
  requirePermission('activities:write'),
  asyncHandler(async (req, res) => {
    const { outcome, disposition, sentiment, next_action, next_follow_up_at, create_followup_task } = req.body ?? {};
    const result = await withTransaction(async (client) => {
      const existingRes = await client.query<any>(
        'SELECT * FROM activities WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const act = existingRes.rows[0];
      if (!act) throw notFound('Activity not found');

      const upRes = await client.query<any>(
        `UPDATE activities
            SET status = 'done',
                completed_at = now(),
                outcome = COALESCE($3, outcome),
                disposition = COALESCE($4, disposition),
                next_action = COALESCE($5, next_action),
                next_follow_up_at = COALESCE($6, next_follow_up_at),
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING *`,
        [
          req.ctx.tenantId, act.id, outcome ?? null, disposition ?? null,
          next_action ?? null, next_follow_up_at ? new Date(next_follow_up_at).toISOString() : null,
        ],
      );
      if (outcome) {
        await client.query(
          `INSERT INTO activity_outcomes (tenant_id, activity_id, outcome, disposition, sentiment, next_action, follow_up_date, recorded_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            req.ctx.tenantId, act.id, String(outcome), disposition ?? null,
            ['positive', 'neutral', 'negative'].includes(sentiment) ? sentiment : null,
            next_action ?? null, next_follow_up_at ? new Date(next_follow_up_at).toISOString() : null, req.ctx.userId,
          ],
        );
      }
      if (create_followup_task && (next_action || next_follow_up_at)) {
        const taskCode = await nextCode(req.ctx.tenantId, 'task', client);
        await client.query(
          `INSERT INTO tasks
             (tenant_id, code, title, description, category, task_type, priority, status,
              start_date, due_date, created_by, owner_id, source_activity_id, source_origin,
              lead_id, account_id, contact_id, opportunity_id, project_id, ticket_id)
           VALUES ($1,$2,$3,$4,'sales','follow_up','normal','open',now(),$5,$6,$7,$8,'system',$9,$10,$11,$12,$13,$14)`,
          [
            req.ctx.tenantId, taskCode,
            next_action ? `Follow-up: ${next_action}` : `Follow-up after ${act.subject}`,
            `Generated upon completing activity ${act.code ?? act.id}`,
            next_follow_up_at ? new Date(next_follow_up_at).toISOString() : new Date(Date.now() + 2 * 86400_000).toISOString(),
            req.ctx.userId, act.owner_id ?? req.ctx.userId, act.id,
            act.lead_id, act.account_id, act.contact_id, act.opportunity_id, act.project_id, act.ticket_id,
          ],
        );
      }
      return upRes.rows[0];
    });
    emitIntelligenceEvent({
      tenantId: req.ctx.tenantId,
      event: 'activity_completed',
      entityType: result.opportunity_id ? 'opportunity' : result.lead_id ? 'lead' : result.account_id ? 'account' : 'activity',
      entityId: result.opportunity_id ?? result.lead_id ?? result.account_id ?? result.id,
      actorId: req.ctx.userId,
    });
    res.json({ data: result });
  }),
);

router.post(
  '/activities/:id/comments',
  requirePermission('activities:write'),
  asyncHandler(async (req, res) => {
    const body = String(req.body?.body ?? '').trim();
    if (!body) throw badRequest('Comment text is required');
    const act = await one('SELECT id FROM activities WHERE tenant_id = $1 AND id = $2', [req.ctx.tenantId, req.params.id]);
    if (!act) throw notFound('Activity not found');
    const comment = await one(
      `INSERT INTO activity_comments (tenant_id, activity_id, author_id, author_name, body)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.ctx.tenantId, req.params.id, req.ctx.userId, req.ctx.userName, body.slice(0, 2000)],
    );
    res.status(201).json({ data: comment });
  }),
);

router.delete(
  '/activities/:id',
  requirePermission('activities:delete'),
  asyncHandler(async (req, res) => {
    const deleted = await one('DELETE FROM activities WHERE tenant_id = $1 AND id = $2 RETURNING id', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!deleted) throw notFound('Activity not found');
    res.json({ data: { ok: true } });
  }),
);

/* =========================== UNIVERSAL CHRONOLOGICAL RECORD TIMELINE =========================== */
const TIMELINE_ENTITIES: Record<string, { table: string; fkCol: string; perm: string }> = {
  leads: { table: 'leads', fkCol: 'lead_id', perm: 'leads:read' },
  accounts: { table: 'accounts', fkCol: 'account_id', perm: 'accounts:read' },
  contacts: { table: 'contacts', fkCol: 'contact_id', perm: 'contacts:read' },
  opportunities: { table: 'opportunities', fkCol: 'opportunity_id', perm: 'opportunities:read' },
  projects: { table: 'projects', fkCol: 'project_id', perm: 'projects:read' },
  tickets: { table: 'tickets', fkCol: 'ticket_id', perm: 'tickets:read' },
};

router.get(
  '/records/:entity/:id/timeline',
  asyncHandler(async (req, res) => {
    const entity = String(req.params.entity).toLowerCase();
    const cfg = TIMELINE_ENTITIES[entity];
    if (!cfg) throw badRequest(`Unsupported timeline entity: ${entity}`);
    if (!can(req.ctx.permissions, cfg.perm)) throw forbidden(`Missing ${cfg.perm} permission`);

    const t = req.ctx.tenantId;
    const recordId = req.params.id;
    const record = await one(`SELECT id FROM ${cfg.table} WHERE tenant_id = $1 AND id = $2`, [t, recordId]);
    if (!record) throw notFound('Record not found in this workspace');

    const typeFilter = req.query.type ? String(req.query.type) : null;
    const channelFilter = req.query.channel ? String(req.query.channel) : null;
    const ownerFilter = req.query.owner_id ? String(req.query.owner_id) : null;
    const fromFilter = req.query.from ? new Date(String(req.query.from)).getTime() : null;
    const toFilter = req.query.to ? new Date(String(req.query.to)).getTime() : null;

    const items: Array<{
      id: string;
      kind: string;
      subtype: string;
      channel: string | null;
      title: string;
      description: string | null;
      status: string | null;
      owner_id: string | null;
      owner_name: string | null;
      timestamp: string;
      meta?: Record<string, unknown>;
    }> = [];

    const isAdmin = can(req.ctx.permissions, 'tasks:view_all');

    // 1. Activities
    if (can(req.ctx.permissions, 'activities:read')) {
      const actRows = await query<any>(
        `SELECT a.*, u.full_name AS owner_name
           FROM activities a LEFT JOIN users u ON u.id = a.owner_id
          WHERE a.tenant_id = $1 AND a.${cfg.fkCol} = $2
            AND (${isAdmin ? 'TRUE' : `(a.visibility <> 'private' OR a.owner_id = $3 OR a.created_by = $3)`})
          ORDER BY COALESCE(a.due_at, a.created_at) DESC LIMIT 100`,
        isAdmin ? [t, recordId] : [t, recordId, req.ctx.userId],
      );
      for (const a of actRows) {
        items.push({
          id: `act-${a.id}`,
          kind: 'activity',
          subtype: a.type,
          channel: a.channel ?? null,
          title: a.subject,
          description: [a.notes, a.outcome ? `Outcome: ${a.outcome}` : null].filter(Boolean).join(' • ') || null,
          status: a.status,
          owner_id: a.owner_id,
          owner_name: a.owner_name,
          timestamp: a.completed_at ?? a.due_at ?? a.created_at,
          meta: { code: a.code, direction: a.direction, duration_mins: a.duration_mins, visibility: a.visibility },
        });
      }
    }

    // 2. Tasks
    if (can(req.ctx.permissions, 'tasks:read')) {
      const taskRows = await query<any>(
        `SELECT tk.*, u.full_name AS owner_name
           FROM tasks tk LEFT JOIN users u ON u.id = tk.owner_id
          WHERE tk.tenant_id = $1 AND tk.${cfg.fkCol} = $2 AND tk.is_template = false
          ORDER BY tk.created_at DESC LIMIT 100`,
        [t, recordId],
      );
      for (const tk of taskRows) {
        items.push({
          id: `tsk-${tk.id}`,
          kind: 'task',
          subtype: tk.category,
          channel: 'task',
          title: `[${tk.code}] ${tk.title}`,
          description: tk.completion_notes ?? tk.description ?? null,
          status: tk.status,
          owner_id: tk.owner_id,
          owner_name: tk.owner_name,
          timestamp: tk.completed_at ?? tk.updated_at ?? tk.created_at,
          meta: { priority: tk.priority, progress_pct: tk.progress_pct, due_date: tk.due_date },
        });
      }
    }

    // 3. Lead ownership / transfer history
    if (entity === 'leads') {
      const histRows = await query<any>(
        `SELECT * FROM lead_ownership_history
          WHERE tenant_id = $1 AND lead_id = $2
          ORDER BY created_at DESC LIMIT 100`,
        [t, recordId],
      );
      for (const h of histRows) {
        items.push({
          id: `own-${h.id}`,
          kind: 'ownership',
          subtype: h.action,
          channel: 'system',
          title: h.from_owner_name
            ? `Ownership ${h.action}: ${h.from_owner_name} -> ${h.to_owner_name ?? 'Unassigned'}`
            : `Lead assigned to ${h.to_owner_name ?? 'Owner'} (${h.method ?? 'manual'})`,
          description: [h.reason, h.tasks_reassigned ? `${h.tasks_reassigned} open task(s) reassigned` : null].filter(Boolean).join(' • ') || null,
          status: 'recorded',
          owner_id: h.to_owner_id,
          owner_name: h.actor_name,
          timestamp: h.created_at,
          meta: { method: h.method, batch_id: h.batch_id, transfer_id: h.transfer_id },
        });
      }
    }

    // 4. Commercial / Finance / Delivery / Support milestones for Accounts & Opportunities & Projects & Tickets
    if (entity === 'accounts' || entity === 'opportunities') {
      const col = entity === 'accounts' ? 'account_id' : 'opportunity_id';
      if (can(req.ctx.permissions, 'quotations:read')) {
        const quotes = await query<any>(
          `SELECT q.id, q.code, q.title, q.status, q.total, q.owner_id, u.full_name AS owner_name, q.created_at
             FROM quotations q LEFT JOIN users u ON u.id = q.owner_id
            WHERE q.tenant_id = $1 AND q.${col} = $2 ORDER BY q.created_at DESC LIMIT 30`,
          [t, recordId],
        );
        for (const q of quotes) {
          items.push({
            id: `qt-${q.id}`,
            kind: 'commercial',
            subtype: 'quotation',
            channel: 'document',
            title: `Quotation ${q.code} — ${q.title}`,
            description: `Amount: ₹${Number(q.total).toLocaleString('en-IN')}`,
            status: q.status,
            owner_id: q.owner_id,
            owner_name: q.owner_name,
            timestamp: q.created_at,
          });
        }
      }
    }

    if (entity === 'accounts' && can(req.ctx.permissions, 'invoices:read')) {
      const invs = await query<any>(
        `SELECT id, code, status, total, balance, created_at FROM invoices
          WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC LIMIT 30`,
        [t, recordId],
      );
      for (const inv of invs) {
        items.push({
          id: `inv-${inv.id}`,
          kind: 'finance',
          subtype: 'invoice',
          channel: 'finance',
          title: `Invoice ${inv.code}`,
          description: `Total ₹${Number(inv.total).toLocaleString('en-IN')} | Balance ₹${Number(inv.balance).toLocaleString('en-IN')}`,
          status: inv.status,
          owner_id: null,
          owner_name: null,
          timestamp: inv.created_at,
        });
      }
      const pays = await query<any>(
        `SELECT id, code, mode, amount, received_on, created_at FROM payments
          WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC LIMIT 30`,
        [t, recordId],
      );
      for (const pay of pays) {
        items.push({
          id: `pay-${pay.id}`,
          kind: 'finance',
          subtype: 'payment',
          channel: 'finance',
          title: `Payment Receipt ${pay.code}`,
          description: `₹${Number(pay.amount).toLocaleString('en-IN')} via ${pay.mode}`,
          status: 'received',
          owner_id: null,
          owner_name: null,
          timestamp: pay.created_at,
        });
      }
    }

    if (entity === 'projects') {
      const milestones = await query<any>(
        `SELECT id, name, phase, status, due_on, completed_on, amount
           FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 ORDER BY sort_order ASC`,
        [t, recordId],
      );
      for (const m of milestones) {
        items.push({
          id: `ms-${m.id}`,
          kind: 'milestone',
          subtype: m.phase ?? 'milestone',
          channel: 'delivery',
          title: `Milestone: ${m.name}`,
          description: `Phase ${m.phase ?? 'delivery'} • Billing ₹${Number(m.amount ?? 0).toLocaleString('en-IN')}`,
          status: m.status,
          owner_id: null,
          owner_name: null,
          timestamp: m.completed_on ?? m.due_on ?? new Date().toISOString(),
        });
      }
    }

    if (entity === 'tickets') {
      const comments = await query<any>(
        `SELECT id, author_id, author_name, body, is_internal, created_at
           FROM ticket_comments WHERE tenant_id = $1 AND ticket_id = $2 ORDER BY created_at DESC`,
        [t, recordId],
      );
      for (const c of comments) {
        items.push({
          id: `tc-${c.id}`,
          kind: 'support',
          subtype: c.is_internal ? 'internal_note' : 'customer_reply',
          channel: 'support',
          title: c.is_internal ? 'Internal Support Note' : 'Ticket Reply',
          description: c.body,
          status: 'logged',
          owner_id: c.author_id,
          owner_name: c.author_name,
          timestamp: c.created_at,
        });
      }
    }

    // 5. System & Audit Events
    const audits = await query<any>(
      `SELECT id, user_id, user_name, action, summary, created_at
         FROM audit_log
        WHERE tenant_id = $1 AND entity = $2 AND entity_id = $3
        ORDER BY created_at DESC LIMIT 40`,
      [t, entity, recordId],
    );
    for (const a of audits) {
      items.push({
        id: `aud-${a.id}`,
        kind: 'system_event',
        subtype: a.action,
        channel: 'system',
        title: a.summary ?? `Record ${a.action}`,
        description: null,
        status: a.action,
        owner_id: a.user_id,
        owner_name: a.user_name,
        timestamp: a.created_at,
      });
    }

    // Apply timeline filters
    const filtered = items
      .filter((it) => {
        if (typeFilter && it.kind !== typeFilter && it.subtype !== typeFilter) return false;
        if (channelFilter && it.channel !== channelFilter) return false;
        if (ownerFilter && it.owner_id !== ownerFilter) return false;
        const ts = new Date(it.timestamp).getTime();
        if (fromFilter && !Number.isNaN(fromFilter) && ts < fromFilter) return false;
        if (toFilter && !Number.isNaN(toFilter) && ts > toFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    res.json({ data: filtered, meta: { total: filtered.length, entity, recordId } });
  }),
);

export default router;
