import { Router } from 'express';
import { asyncHandler, badRequest, conflict, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { nextCode } from '../core/numbering';
import { recordAudit, notify } from '../core/audit';

const router = Router();
router.use(authenticate);
router.use(['/tickets', '/support'], requireModule('support'));

const SLA_MINUTES: Record<string, { response: number; resolve: number }> = {
  critical: { response: 30, resolve: 240 },
  high: { response: 120, resolve: 480 },
  medium: { response: 240, resolve: 2880 },
  low: { response: 480, resolve: 5760 },
};

router.use(
  '/tickets',
  createResourceRouter({
    name: 'tickets',
    table: 'tickets',
    permission: 'tickets',
    codeSeq: 'ticket',
    fields: {
      subject: 'text', description: 'text', account_id: 'uuid', contact_id: 'uuid',
      project_id: 'uuid', contract_id: 'uuid', owner_id: 'uuid', priority: 'text',
      severity: 'text', category: 'text', billing_type: 'text', status: 'text',
      sla_response_mins: 'number', sla_resolve_mins: 'number', csat: 'number',
    },
    searchColumns: ['code', 'subject', 'description'],
    filterColumns: ['status', 'priority', 'category', 'billing_type', 'account_id', 'owner_id'],
    sortable: ['created_at', 'updated_at', 'priority'],
    defaultSort: 'created_at desc',
    select: `t.*, a.legal_name AS account_name, u.full_name AS owner_name,
             CASE WHEN t.status NOT IN ('resolved','closed')
                   AND now() > t.created_at + (t.sla_resolve_mins || ' minutes')::interval
                  THEN 'breached'
                  WHEN t.sla_breached THEN 'breached'
                  ELSE 'within_sla' END AS sla_state,
             EXTRACT(EPOCH FROM (now() - t.created_at))/3600 AS age_hours`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.owner_id',
    skipDetail: true,
    beforeCreate: async (data) => {
      const priority = String(data.priority ?? 'medium');
      const sla = SLA_MINUTES[priority] ?? SLA_MINUTES.medium;
      if (!data.sla_response_mins) data.sla_response_mins = sla.response;
      if (!data.sla_resolve_mins) data.sla_resolve_mins = sla.resolve;
      if (!data.owner_id) data.owner_id = null;
      return data;
    },
  }),
);

router.get(
  '/tickets/:id',
  requirePermission('tickets:read'),
  asyncHandler(async (req, res) => {
    const ticket = await one(
      `SELECT t.*, a.legal_name AS account_name, u.full_name AS owner_name,
              NULLIF(TRIM(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), '') AS contact_name,
              c.email AS contact_email
         FROM tickets t
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN users u ON u.id = t.owner_id
         LEFT JOIN contacts c ON c.id = t.contact_id
        WHERE t.tenant_id = $1 AND t.id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!ticket) throw notFound();
    const comments = await query(
      `SELECT * FROM ticket_comments WHERE tenant_id = $1 AND ticket_id = $2 ORDER BY created_at`,
      [req.ctx.tenantId, req.params.id],
    );
    res.json({ data: { ...ticket, comments } });
  }),
);

router.post(
  '/tickets/:id/comments',
  requirePermission('tickets:write'),
  asyncHandler(async (req, res) => {
    const { body, isInternal } = req.body ?? {};
    if (!body) throw badRequest('A comment body is required');
    const row = await withTransaction(async (client) => {
      const ticket = await client.query('SELECT * FROM tickets WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      if (!ticket.rows[0]) throw notFound();
      const c = await client.query(
        `INSERT INTO ticket_comments (tenant_id, ticket_id, author_id, author_name, body, is_internal)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [req.ctx.tenantId, req.params.id, req.ctx.userId, req.ctx.userName, body, Boolean(isInternal)],
      );
      if (!ticket.rows[0].first_response_at) {
        const responseMins =
          (Date.now() - new Date(ticket.rows[0].created_at).getTime()) / 60000;
        await client.query(
          `UPDATE tickets SET first_response_at = now(),
                  sla_breached = CASE WHEN $3 > sla_response_mins THEN true ELSE sla_breached END,
                  status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END,
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, req.params.id, Math.round(responseMins)],
        );
      }
      return c.rows[0];
    });
    res.status(201).json({ data: row });
  }),
);

router.post(
  '/tickets/:id/resolve',
  requirePermission('tickets:write'),
  asyncHandler(async (req, res) => {
    const { resolution, csat } = req.body ?? {};
    if (!resolution) throw badRequest('A resolution summary is required');
    let validCsat: number | null = null;
    if (csat !== undefined && csat !== null && csat !== '') {
      const n = Number(csat);
      if (!Number.isInteger(n) || n < 1 || n > 5) {
        throw badRequest('CSAT rating must be an integer between 1 and 5');
      }
      validCsat = n;
    }
    const row = await withTransaction(async (client) => {
      const t = await client.query('SELECT * FROM tickets WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [
        req.ctx.tenantId, req.params.id,
      ]);
      const ticket = t.rows[0];
      if (!ticket) throw notFound();
      if (ticket.status === 'closed') throw conflict('This ticket is already closed');
      const resolveMins = (Date.now() - new Date(ticket.created_at).getTime()) / 60000;
      const resolveBreached = resolveMins > ticket.sla_resolve_mins;
      const effectiveBreached = Boolean(ticket.sla_breached) || resolveBreached;
      await client.query(
        `UPDATE tickets
            SET status = 'resolved',
                resolved_at = now(),
                sla_breached = (COALESCE(sla_breached, false) OR $3),
                csat = COALESCE($4, csat),
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, req.params.id, resolveBreached, validCsat],
      );
      await client.query(
        `INSERT INTO ticket_comments (tenant_id, ticket_id, author_id, author_name, body, is_internal)
         VALUES ($1,$2,$3,$4,$5,false)`,
        [req.ctx.tenantId, ticket.id, req.ctx.userId, req.ctx.userName, `Resolved: ${resolution}`],
      );
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'tickets', entityId: ticket.id, action: 'resolve',
          summary: `Resolved ${ticket.code}${effectiveBreached ? ' (SLA breached)' : ' within SLA'}` },
        client,
      );
      return { ok: true, sla_breached: effectiveBreached, resolution_minutes: Math.round(resolveMins) };
    });
    res.json({ data: row });
  }),
);

router.post(
  '/tickets/:id/close',
  requirePermission('tickets:write'),
  asyncHandler(async (req, res) => {
    const ticket = await one<any>('SELECT * FROM tickets WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!ticket) throw notFound();
    if (ticket.status === 'closed') throw conflict('Ticket is already closed');
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE tickets
            SET status = 'closed',
                resolved_at = COALESCE(resolved_at, now()),
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, ticket.id],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'tickets',
          entityId: ticket.id,
          action: 'close',
          summary: `Closed ticket ${ticket.code}`,
        },
        client,
      );
    });
    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/tickets/:id/reopen',
  requirePermission('tickets:write'),
  asyncHandler(async (req, res) => {
    const reason = String(req.body?.reason ?? 'Reopened for follow-up').trim();
    const ticket = await one<any>('SELECT * FROM tickets WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!ticket) throw notFound();
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE tickets SET status = 'in_progress', resolved_at = NULL, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, ticket.id],
      );
      await client.query(
        `INSERT INTO ticket_comments (tenant_id, ticket_id, author_id, author_name, body, is_internal)
         VALUES ($1,$2,$3,$4,$5,true)`,
        [req.ctx.tenantId, ticket.id, req.ctx.userId, req.ctx.userName, `Reopened: ${reason}`],
      );
      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'tickets',
          entityId: ticket.id,
          action: 'reopen',
          summary: `Reopened ticket ${ticket.code}: ${reason}`,
        },
        client,
      );
    });
    res.json({ data: { ok: true } });
  }),
);

router.get(
  '/support/sla-summary',
  requirePermission('tickets:read'),
  asyncHandler(async (req, res) => {
    const [byPriority, byBilling, agents] = await Promise.all([
      query(
        `SELECT priority, COUNT(*)::int AS open, 
                COUNT(*) FILTER (WHERE now() > created_at + (sla_resolve_mins || ' minutes')::interval)::int AS breaching
           FROM tickets WHERE tenant_id = $1 AND status NOT IN ('resolved','closed') GROUP BY priority`,
        [req.ctx.tenantId],
      ),
      query(
        `SELECT billing_type, COUNT(*)::int AS count FROM tickets WHERE tenant_id = $1 GROUP BY billing_type`,
        [req.ctx.tenantId],
      ),
      query(
        `SELECT u.full_name AS agent, COUNT(*)::int AS open,
                ROUND(AVG(EXTRACT(EPOCH FROM (COALESCE(t.resolved_at, now()) - t.created_at))/3600)::numeric,1)::float AS avg_hours,
                COUNT(*) FILTER (WHERE t.sla_breached)::int AS breached
           FROM tickets t LEFT JOIN users u ON u.id = t.owner_id
          WHERE t.tenant_id = $1 GROUP BY u.full_name ORDER BY open DESC`,
        [req.ctx.tenantId],
      ),
    ]);
    res.json({ data: { by_priority: byPriority, by_billing: byBilling, agents } });
  }),
);

export default router;
