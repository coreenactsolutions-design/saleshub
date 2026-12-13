import { Router } from 'express';
import { asyncHandler, badRequest, conflict, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { nextCode } from '../core/numbering';
import { recordAudit } from '../core/audit';

const router = Router();
router.use(authenticate);
router.use(['/projects'], requireModule('delivery'));

router.use(
  '/projects',
  createResourceRouter({
    name: 'projects',
    table: 'projects',
    permission: 'projects',
    codeSeq: 'project',
    fields: {
      name: 'text', account_id: 'uuid', sales_order_id: 'uuid', manager_id: 'uuid',
      type: 'text', status: 'text', start_on: 'date', due_on: 'date', completed_on: 'date',
      budget: 'money', spent: 'money', progress: 'number', health: 'text',
    },
    searchColumns: ['code', 'name'],
    filterColumns: ['status', 'type', 'health', 'account_id', 'manager_id'],
    sortable: ['created_at', 'due_on', 'budget', 'progress'],
    defaultSort: 'created_at desc',
    select: `t.*, a.legal_name AS account_name, u.full_name AS manager_name,
             (SELECT COUNT(*)::int FROM project_milestones m WHERE m.project_id = t.id) AS milestone_count,
             (SELECT COUNT(*)::int FROM project_milestones m WHERE m.project_id = t.id AND m.status = 'done') AS milestones_done,
             (SELECT COUNT(*)::int FROM project_tasks k WHERE k.project_id = t.id AND k.status <> 'done') AS open_tasks`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.manager_id',
    skipDetail: true,
  }),
);

const DEFAULT_PHASES = [
  { name: 'Advance / Kick-off', phase: 'advance', pct: 30 },
  { name: 'FRD sign-off', phase: 'frd', pct: 20 },
  { name: 'Development complete', phase: 'development', pct: 25 },
  { name: 'UAT sign-off', phase: 'uat', pct: 15 },
  { name: 'Go-live', phase: 'go_live', pct: 10 },
];

router.post(
  '/projects/:id/milestones/seed',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const project = await one<any>('SELECT * FROM projects WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!project) throw notFound();
    const existing = await one<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM project_milestones WHERE tenant_id = $1 AND project_id = $2',
      [req.ctx.tenantId, project.id],
    );
    if (Number(existing?.count ?? 0) > 0) throw conflict('This project already has a milestone plan');
    await withTransaction(async (client) => {
      let i = 0;
      for (const phase of DEFAULT_PHASES) {
        await client.query(
          `INSERT INTO project_milestones (tenant_id, project_id, name, phase, due_on, amount, invoice_pct, status, sort_order)
           VALUES ($1,$2,$3,$4, CURRENT_DATE + ($5::int * 21), $6, $7, 'pending', $8)`,
          [
            req.ctx.tenantId, project.id, phase.name, phase.phase, ++i,
            Math.round(Number(project.budget) * (phase.pct / 100)), phase.pct, i,
          ],
        );
      }
      await recordAudit(
        { tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'projects', entityId: project.id, action: 'seed_milestones',
          summary: `Seeded standard implementation milestones for ${project.code}` },
        client,
      );
    });
    res.status(201).json({ data: { ok: true } });
  }),
);

router.get(
  '/projects/:id',
  requirePermission('projects:read'),
  asyncHandler(async (req, res) => {
    const project = await one(
      `SELECT p.*, a.legal_name AS account_name, u.full_name AS manager_name
         FROM projects p LEFT JOIN accounts a ON a.id = p.account_id
         LEFT JOIN users u ON u.id = p.manager_id
        WHERE p.tenant_id = $1 AND p.id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!project) throw notFound();
    const [milestones, tasks, tickets, invoices] = await Promise.all([
      query('SELECT * FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 ORDER BY sort_order', [req.ctx.tenantId, req.params.id]),
      query(`SELECT t.*, u.full_name AS assignee_name FROM project_tasks t
              LEFT JOIN users u ON u.id = t.assignee_id
             WHERE t.tenant_id = $1 AND t.project_id = $2 ORDER BY t.due_on NULLS LAST`, [req.ctx.tenantId, req.params.id]),
      query('SELECT * FROM tickets WHERE tenant_id = $1 AND project_id = $2 ORDER BY created_at DESC LIMIT 20', [req.ctx.tenantId, req.params.id]),
      query('SELECT * FROM invoices WHERE tenant_id = $1 AND project_id = $2 ORDER BY invoice_date DESC', [req.ctx.tenantId, req.params.id]),
    ]);
    res.json({ data: { ...project, milestones, tasks, tickets, invoices } });
  }),
);

router.post(
  '/projects/:id/milestones',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    if (!b.name) throw badRequest('Milestone name is required');
    const proj = await one('SELECT id FROM projects WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!proj) throw notFound('Project not found');
    const row = await one(
      `INSERT INTO project_milestones (tenant_id, project_id, name, phase, due_on, amount, invoice_pct, status, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, COALESCE((SELECT MAX(sort_order)+1 FROM project_milestones WHERE tenant_id = $1 AND project_id = $2),1))
       RETURNING *`,
      [req.ctx.tenantId, req.params.id, b.name, b.phase ?? 'development', b.due_on ?? null,
       b.amount ?? 0, b.invoice_pct ?? 0, b.status ?? 'pending'],
    );
    res.status(201).json({ data: row });
  }),
);

router.patch(
  '/projects/:id/milestones/:milestoneId',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const statusProvided = b.status !== undefined;
    const row = await one(
      `UPDATE project_milestones SET
          status = COALESCE($4, status),
          completed_on = CASE
            WHEN $4 = 'done' THEN COALESCE($5::date, CURRENT_DATE)
            WHEN $4 IS NOT NULL AND $4 <> 'done' THEN NULL
            ELSE completed_on
          END,
          amount = COALESCE($6, amount),
          due_on = COALESCE($7, due_on)
        WHERE tenant_id = $1 AND project_id = $2 AND id = $3 RETURNING *`,
      [req.ctx.tenantId, req.params.id, req.params.milestoneId, b.status ?? null, b.completed_on ?? null,
       b.amount ?? null, b.due_on ?? null],
    );
    if (!row) throw notFound();
    if (statusProvided) {
      await query(
        `UPDATE projects SET progress = LEAST(100, ROUND(
            100.0 * (SELECT COUNT(*) FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 AND status = 'done')
                  / GREATEST(1,(SELECT COUNT(*) FROM project_milestones WHERE tenant_id = $1 AND project_id = $2))))::int,
           updated_at = now()
         WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, req.params.id],
      );
    }
    res.json({ data: row });
  }),
);

router.post(
  '/projects/:id/tasks',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    if (!b.title) throw badRequest('Task title is required');
    const proj = await one('SELECT id FROM projects WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.id,
    ]);
    if (!proj) throw notFound('Project not found');
    const row = await one(
      `INSERT INTO project_tasks (tenant_id, project_id, title, assignee_id, status, priority, due_on, estimate_hrs)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [req.ctx.tenantId, req.params.id, b.title, b.assignee_id ?? null, b.status ?? 'todo',
       b.priority ?? 'medium', b.due_on ?? null, b.estimate_hrs ?? 0],
    );
    res.status(201).json({ data: row });
  }),
);

router.patch(
  '/projects/:id/tasks/:taskId',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const row = await one(
      `UPDATE project_tasks SET status = COALESCE($4, status), logged_hrs = COALESCE($5, logged_hrs),
              assignee_id = COALESCE($6, assignee_id)
        WHERE tenant_id = $1 AND project_id = $2 AND id = $3 RETURNING *`,
      [req.ctx.tenantId, req.params.id, req.params.taskId, b.status ?? null, b.logged_hrs ?? null, b.assignee_id ?? null],
    );
    if (!row) throw notFound();
    res.json({ data: row });
  }),
);

export default router;
