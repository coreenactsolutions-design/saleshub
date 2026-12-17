import { Router } from 'express';
import { asyncHandler, badRequest, conflict, notFound } from '../core/http';
import { one, query, withTransaction } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { createResourceRouter } from '../core/resource';
import { recordAudit } from '../core/audit';
import {
  computeMilestoneSplit,
  DEFAULT_IMPLEMENTATION_MILESTONES,
  divideValueIntoMilestones,
  normalizeMilestonePhase,
  resolveTenantPartner,
  roundMoney,
  VALID_PAYOUT_STATUSES,
  validateMoney,
  validatePct,
} from '../core/partnerSplit';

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
      partner_id: 'uuid', partner_share_pct: 'number', partner_share_notes: 'text',
      type: 'text', status: 'text', start_on: 'date', due_on: 'date', completed_on: 'date',
      budget: 'money', spent: 'money', progress: 'number', health: 'text',
    },
    searchColumns: ['code', 'name'],
    filterColumns: ['status', 'type', 'health', 'account_id', 'manager_id', 'partner_id'],
    sortable: ['created_at', 'due_on', 'budget', 'progress'],
    defaultSort: 'created_at desc',
    select: `t.*, a.legal_name AS account_name, u.full_name AS manager_name,
             pt.name AS partner_name,
             ROUND(t.budget * t.partner_share_pct / 100.0, 2)::float AS partner_share_total,
             (SELECT COUNT(*)::int FROM project_milestones m WHERE m.project_id = t.id) AS milestone_count,
             (SELECT COUNT(*)::int FROM project_milestones m WHERE m.project_id = t.id AND m.status = 'done') AS milestones_done,
             (SELECT COUNT(*)::int FROM project_tasks k WHERE k.project_id = t.id AND k.status <> 'done') AS open_tasks`,
    joins: 'LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.manager_id LEFT JOIN partners pt ON pt.id = t.partner_id',
    skipDetail: true,
    beforeCreate: async (data, ctx, client) => {
      if (data.partner_id) {
        const resolved = await resolveTenantPartner(client, ctx.tenantId, data.partner_id, data.partner_share_pct);
        data.partner_id = resolved.partnerId;
        data.partner_share_pct = resolved.partnerSharePct;
      } else {
        data.partner_share_pct = data.partner_share_pct !== undefined ? validatePct(data.partner_share_pct, 'Partner share %') : 0;
      }
      return data;
    },
    beforeUpdate: async (data, existing, ctx, client) => {
      if (data.partner_id !== undefined) {
        if (data.partner_id) {
          const shareInput = data.partner_share_pct !== undefined ? data.partner_share_pct : existing.partner_share_pct || undefined;
          const resolved = await resolveTenantPartner(client, ctx.tenantId, data.partner_id, shareInput);
          data.partner_id = resolved.partnerId;
          data.partner_share_pct = resolved.partnerSharePct;
        } else {
          data.partner_id = null;
          data.partner_share_pct = 0;
        }
      } else if (data.partner_share_pct !== undefined) {
        data.partner_share_pct = validatePct(data.partner_share_pct, 'Partner share %');
      }
      return data;
    },
  }),
);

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
    const plan = divideValueIntoMilestones(
      Number(project.budget ?? 0),
      DEFAULT_IMPLEMENTATION_MILESTONES.map((p) => ({
        name: p.name,
        phase: p.phase,
        invoice_pct: p.invoice_pct,
      })),
      Number(project.partner_share_pct ?? 0),
      Boolean(project.partner_id),
    );
    const createdRows: any[] = [];
    await withTransaction(async (client) => {
      for (const m of plan) {
        const ms = await client.query(
          `INSERT INTO project_milestones
             (tenant_id, project_id, name, phase, due_on, amount, invoice_pct,
              partner_share_pct, partner_share_amount, company_share_amount, partner_payout_status, status, sort_order)
           VALUES ($1,$2,$3,$4, CURRENT_DATE + ($5::int * 21), $6,$7,$8,$9,$10,'pending','pending',$5)
           RETURNING *`,
          [
            req.ctx.tenantId, project.id, m.name, m.phase, m.sort_order,
            m.amount, m.invoice_pct, m.partner_share_pct, m.partner_share_amount,
            m.company_share_amount,
          ],
        );
        createdRows.push(ms.rows[0]);
      }
      await recordAudit(
        {
          tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
          entity: 'projects', entityId: project.id, action: 'seed_milestones',
          summary: `Seeded standard implementation milestones for ${project.code}`,
        },
        client,
      );
    });
    res.status(201).json({ data: { ok: true, milestones: createdRows } });
  }),
);

/**
 * Divide (or update) a project's final value into percentage-based milestones,
 * automatically computing each milestone's Partner Share ₹ and Company Share ₹.
 */
router.put(
  '/projects/:id/milestones/plan',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    if (!Array.isArray(b.milestones) || b.milestones.length === 0) {
      throw badRequest('Provide at least one milestone to divide the project value');
    }

    const result = await withTransaction(async (client) => {
      const pRes = await client.query<any>(
        'SELECT * FROM projects WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const project = pRes.rows[0];
      if (!project) throw notFound('Project not found');

      const finalValue =
        b.final_value !== undefined && b.final_value !== ''
          ? validateMoney(b.final_value, 'Project final value')
          : b.budget !== undefined && b.budget !== ''
            ? validateMoney(b.budget, 'Project final value')
            : roundMoney(Number(project.budget ?? 0));

      const partnerInput = b.partner_id !== undefined ? b.partner_id : project.partner_id;
      const shareInput = b.partner_share_pct !== undefined ? b.partner_share_pct : project.partner_share_pct;
      const resolvedPartner = await resolveTenantPartner(client, req.ctx.tenantId, partnerInput, shareInput);
      const partnerNotes =
        b.partner_share_notes !== undefined
          ? (String(b.partner_share_notes ?? '').trim() || null)
          : (project.partner_share_notes ?? null);

      const computedPlan = divideValueIntoMilestones(
        finalValue,
        b.milestones,
        resolvedPartner.partnerSharePct,
        Boolean(resolvedPartner.partnerId),
      );

      await client.query(
        `UPDATE projects
            SET budget = $3,
                partner_id = $4,
                partner_share_pct = $5,
                partner_share_notes = $6,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [
          req.ctx.tenantId,
          project.id,
          finalValue,
          resolvedPartner.partnerId,
          resolvedPartner.partnerSharePct,
          partnerNotes,
        ],
      );

      const existingRes = await client.query<any>(
        'SELECT * FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 ORDER BY sort_order',
        [req.ctx.tenantId, project.id],
      );
      const existingById = new Map<string, any>(existingRes.rows.map((r) => [r.id, r]));
      const keptIds = new Set<string>();

      for (const row of computedPlan) {
        if (row.id && existingById.has(row.id)) {
          keptIds.add(row.id);
        }
      }

      // Guard against deleting milestones that already have partner payouts marked paid
      for (const old of existingRes.rows) {
        if (!keptIds.has(old.id)) {
          if (old.partner_payout_status === 'paid') {
            throw conflict(`Milestone "${old.name}" already has a paid partner payout and cannot be removed`);
          }
          await client.query(
            'DELETE FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 AND id = $3',
            [req.ctx.tenantId, project.id, old.id],
          );
        }
      }

      const savedMilestones: any[] = [];
      for (const item of computedPlan) {
        if (item.id && existingById.has(item.id)) {
          const old = existingById.get(item.id);
          const nextPayoutStatus =
            old.partner_payout_status === 'paid' || old.partner_payout_status === 'approved'
              ? old.partner_payout_status
              : old.status === 'done' && item.partner_share_amount > 0
                ? 'due'
                : 'pending';
          const up = await client.query(
            `UPDATE project_milestones
                SET name = $4,
                    phase = $5,
                    due_on = $6,
                    amount = $7,
                    invoice_pct = $8,
                    partner_share_pct = $9,
                    partner_share_amount = $10,
                    company_share_amount = $11,
                    partner_payout_status = $12,
                    sort_order = $13
              WHERE tenant_id = $1 AND project_id = $2 AND id = $3
              RETURNING *`,
            [
              req.ctx.tenantId,
              project.id,
              item.id,
              item.name,
              item.phase,
              item.due_on,
              item.amount,
              item.invoice_pct,
              item.partner_share_pct,
              item.partner_share_amount,
              item.company_share_amount,
              nextPayoutStatus,
              item.sort_order,
            ],
          );
          savedMilestones.push(up.rows[0]);
        } else {
          const ins = await client.query(
            `INSERT INTO project_milestones
               (tenant_id, project_id, name, phase, due_on, amount, invoice_pct,
                partner_share_pct, partner_share_amount, company_share_amount, partner_payout_status, status, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending','pending',$11)
             RETURNING *`,
            [
              req.ctx.tenantId,
              project.id,
              item.name,
              item.phase,
              item.due_on,
              item.amount,
              item.invoice_pct,
              item.partner_share_pct,
              item.partner_share_amount,
              item.company_share_amount,
              item.sort_order,
            ],
          );
          savedMilestones.push(ins.rows[0]);
        }
      }

      // Sync project completion progress
      await client.query(
        `UPDATE projects SET progress = LEAST(100, ROUND(
            100.0 * (SELECT COUNT(*) FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 AND status = 'done')
                  / GREATEST(1,(SELECT COUNT(*) FROM project_milestones WHERE tenant_id = $1 AND project_id = $2))))::int,
            updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, project.id],
      );

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'projects',
          entityId: project.id,
          action: 'update_milestone_plan',
          summary: `Divided final value (${finalValue}) of ${project.code} into ${savedMilestones.length} milestone(s)${resolvedPartner.partnerName ? ` with ${resolvedPartner.partnerName} (${resolvedPartner.partnerSharePct}%)` : ''}`,
          changes: {
            final_value: finalValue,
            partner_id: resolvedPartner.partnerId,
            partner_share_pct: resolvedPartner.partnerSharePct,
            milestone_count: savedMilestones.length,
          },
        },
        client,
      );

      return {
        final_value: finalValue,
        partner_id: resolvedPartner.partnerId,
        partner_name: resolvedPartner.partnerName,
        partner_share_pct: resolvedPartner.partnerSharePct,
        milestones: savedMilestones,
      };
    });

    res.json({ data: result });
  }),
);

/**
 * Update a project's implementation partner, share %, or final project value
 * and optionally recalculate all unpaid milestones cleanly.
 */
router.patch(
  '/projects/:id/partner-split',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    const result = await withTransaction(async (client) => {
      const pRes = await client.query<any>(
        'SELECT * FROM projects WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [req.ctx.tenantId, req.params.id],
      );
      const project = pRes.rows[0];
      if (!project) throw notFound('Project not found');

      const finalValue =
        b.final_value !== undefined && b.final_value !== ''
          ? validateMoney(b.final_value, 'Project final value')
          : b.budget !== undefined && b.budget !== ''
            ? validateMoney(b.budget, 'Project final value')
            : roundMoney(Number(project.budget ?? 0));

      const partnerInput = b.partner_id !== undefined ? b.partner_id : project.partner_id;
      const shareInput = b.partner_share_pct !== undefined ? b.partner_share_pct : project.partner_share_pct;
      const resolvedPartner = await resolveTenantPartner(client, req.ctx.tenantId, partnerInput, shareInput);
      const partnerNotes =
        b.partner_share_notes !== undefined
          ? (String(b.partner_share_notes ?? '').trim() || null)
          : (project.partner_share_notes ?? null);

      await client.query(
        `UPDATE projects
            SET budget = $3,
                partner_id = $4,
                partner_share_pct = $5,
                partner_share_notes = $6,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [
          req.ctx.tenantId,
          project.id,
          finalValue,
          resolvedPartner.partnerId,
          resolvedPartner.partnerSharePct,
          partnerNotes,
        ],
      );

      let recalculated = 0;
      if (b.recalculate_milestones !== false) {
        const msRes = await client.query<any>(
          'SELECT * FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 ORDER BY sort_order',
          [req.ctx.tenantId, project.id],
        );
        const pctSum = msRes.rows.reduce((s, r) => s + Number(r.invoice_pct ?? 0), 0);
        const exact100 = Math.abs(pctSum - 100) <= 0.01;
        let running = 0;
        for (let i = 0; i < msRes.rows.length; i++) {
          const m = msRes.rows[i];
          const isLast = i === msRes.rows.length - 1;
          const pct = Number(m.invoice_pct ?? 0);
          const nextAmount =
            pct > 0
              ? (isLast && exact100 ? roundMoney(Math.max(0, finalValue - running)) : roundMoney((finalValue * pct) / 100))
              : roundMoney(Number(m.amount ?? 0));
          running = roundMoney(running + nextAmount);
          if (m.partner_payout_status === 'paid') continue;

          const effectivePct = resolvedPartner.partnerId ? resolvedPartner.partnerSharePct : 0;
          const split = computeMilestoneSplit(nextAmount, effectivePct);
          const nextPayoutStatus =
            m.partner_payout_status === 'approved'
              ? 'approved'
              : m.status === 'done' && split.partnerShareAmount > 0
                ? 'due'
                : 'pending';
          await client.query(
            `UPDATE project_milestones
                SET amount = $4,
                    partner_share_pct = $5,
                    partner_share_amount = $6,
                    company_share_amount = $7,
                    partner_payout_status = $8
              WHERE tenant_id = $1 AND project_id = $2 AND id = $3`,
            [
              req.ctx.tenantId,
              project.id,
              m.id,
              split.amount,
              split.partnerSharePct,
              split.partnerShareAmount,
              split.companyShareAmount,
              nextPayoutStatus,
            ],
          );
          recalculated += 1;
        }
      }

      await recordAudit(
        {
          tenantId: req.ctx.tenantId,
          userId: req.ctx.userId,
          userName: req.ctx.userName,
          entity: 'projects',
          entityId: project.id,
          action: 'update_partner_split',
          summary: `Updated ${project.code} final value (${finalValue}) & partner split (${resolvedPartner.partnerName ?? 'None'} ${resolvedPartner.partnerSharePct}%)`,
        },
        client,
      );

      return {
        final_value: finalValue,
        partner_id: resolvedPartner.partnerId,
        partner_name: resolvedPartner.partnerName,
        partner_share_pct: resolvedPartner.partnerSharePct,
        recalculated_milestones: recalculated,
      };
    });

    res.json({ data: result });
  }),
);

router.get(
  '/projects/:id',
  requirePermission('projects:read'),
  asyncHandler(async (req, res) => {
    const project = await one<any>(
      `SELECT p.*, a.legal_name AS account_name, u.full_name AS manager_name,
              pt.name AS partner_name, pt.contact_name AS partner_contact,
              pt.email AS partner_email, pt.phone AS partner_phone,
              so.code AS sales_order_code, so.amount AS sales_order_amount
         FROM projects p
         LEFT JOIN accounts a ON a.id = p.account_id
         LEFT JOIN users u ON u.id = p.manager_id
         LEFT JOIN partners pt ON pt.id = p.partner_id
         LEFT JOIN sales_orders so ON so.id = p.sales_order_id
        WHERE p.tenant_id = $1 AND p.id = $2`,
      [req.ctx.tenantId, req.params.id],
    );
    if (!project) throw notFound();
    const [milestones, tasks, tickets, invoices] = await Promise.all([
      query<any>('SELECT * FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 ORDER BY sort_order', [req.ctx.tenantId, req.params.id]),
      query(`SELECT t.*, u.full_name AS assignee_name FROM project_tasks t
              LEFT JOIN users u ON u.id = t.assignee_id
             WHERE t.tenant_id = $1 AND t.project_id = $2 ORDER BY t.due_on NULLS LAST`, [req.ctx.tenantId, req.params.id]),
      query('SELECT * FROM tickets WHERE tenant_id = $1 AND project_id = $2 ORDER BY created_at DESC LIMIT 20', [req.ctx.tenantId, req.params.id]),
      query('SELECT * FROM invoices WHERE tenant_id = $1 AND project_id = $2 ORDER BY invoice_date DESC', [req.ctx.tenantId, req.params.id]),
    ]);

    const finalValue = roundMoney(Number(project.budget ?? 0));
    const partnerSharePct = roundMoney(Number(project.partner_share_pct ?? 0));
    const allocatedPct = roundMoney(milestones.reduce((s, m) => s + Number(m.invoice_pct ?? 0), 0));
    const milestoneTotal = roundMoney(milestones.reduce((s, m) => s + Number(m.amount ?? 0), 0));
    const partnerTotal = milestones.length
      ? roundMoney(milestones.reduce((s, m) => s + Number(m.partner_share_amount ?? 0), 0))
      : project.partner_id
        ? roundMoney((finalValue * partnerSharePct) / 100)
        : 0;
    const companyTotal = milestones.length
      ? roundMoney(milestones.reduce((s, m) => s + Number(m.company_share_amount ?? (Number(m.amount ?? 0) - Number(m.partner_share_amount ?? 0))), 0))
      : roundMoney(finalValue - partnerTotal);
    const partnerDue = roundMoney(
      milestones
        .filter((m) => m.partner_payout_status === 'due' || m.partner_payout_status === 'approved')
        .reduce((s, m) => s + Number(m.partner_share_amount ?? 0), 0),
    );
    const partnerPaid = roundMoney(
      milestones
        .filter((m) => m.partner_payout_status === 'paid')
        .reduce((s, m) => s + Number(m.partner_share_amount ?? 0), 0),
    );
    const partnerPending = roundMoney(
      milestones
        .filter((m) => m.partner_payout_status === 'pending')
        .reduce((s, m) => s + Number(m.partner_share_amount ?? 0), 0),
    );

    res.json({
      data: {
        ...project,
        milestones,
        tasks,
        tickets,
        invoices,
        partner_summary: {
          final_value: finalValue,
          partner_share_pct: partnerSharePct,
          company_share_pct: roundMoney(100 - partnerSharePct),
          allocated_pct: allocatedPct,
          milestone_total: milestoneTotal,
          partner_total: partnerTotal,
          company_total: companyTotal,
          partner_due: partnerDue,
          partner_paid: partnerPaid,
          partner_pending: partnerPending,
        },
      },
    });
  }),
);

router.post(
  '/projects/:id/milestones',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    const b = req.body ?? {};
    if (!b.name || !String(b.name).trim()) throw badRequest('Milestone name is required');
    const proj = await one<any>(
      'SELECT id, budget, partner_id, partner_share_pct FROM projects WHERE tenant_id = $1 AND id = $2',
      [req.ctx.tenantId, req.params.id],
    );
    if (!proj) throw notFound('Project not found');

    const budget = roundMoney(Number(proj.budget ?? 0));
    const hasPct = b.invoice_pct !== undefined && b.invoice_pct !== null && String(b.invoice_pct) !== '' && Number(b.invoice_pct) > 0;
    const hasAmount = b.amount !== undefined && b.amount !== null && String(b.amount) !== '' && Number(b.amount) > 0;

    let invoicePct = hasPct ? validatePct(b.invoice_pct, 'Milestone %') : 0;
    let amount = hasAmount ? validateMoney(b.amount, 'Milestone amount') : 0;

    if (hasPct && !hasAmount && budget > 0) {
      amount = roundMoney((budget * invoicePct) / 100);
    } else if (hasAmount && !hasPct && budget > 0) {
      invoicePct = roundMoney(Math.min(100, (amount / budget) * 100));
    }

    const partnerSharePct = proj.partner_id
      ? b.partner_share_pct !== undefined && b.partner_share_pct !== null && String(b.partner_share_pct) !== ''
        ? validatePct(b.partner_share_pct, 'Partner share %')
        : roundMoney(Number(proj.partner_share_pct ?? 0))
      : 0;
    const split = computeMilestoneSplit(amount, partnerSharePct);
    const phase = normalizeMilestonePhase(b.phase);
    const status = ['pending', 'in_progress', 'done', 'blocked'].includes(String(b.status ?? ''))
      ? String(b.status)
      : 'pending';
    const payoutStatus = status === 'done' && split.partnerShareAmount > 0 ? 'due' : 'pending';

    const row = await one(
      `INSERT INTO project_milestones
         (tenant_id, project_id, name, phase, due_on, amount, invoice_pct,
          partner_share_pct, partner_share_amount, company_share_amount, partner_payout_status, status, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
         COALESCE((SELECT MAX(sort_order)+1 FROM project_milestones WHERE tenant_id = $1 AND project_id = $2),1))
       RETURNING *`,
      [
        req.ctx.tenantId, req.params.id, String(b.name).trim(), phase, b.due_on || null,
        split.amount, invoicePct, split.partnerSharePct, split.partnerShareAmount,
        split.companyShareAmount, payoutStatus, status,
      ],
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

    const updated = await withTransaction(async (client) => {
      const existingRes = await client.query<any>(
        `SELECT m.*, p.budget AS project_budget, p.partner_id AS project_partner_id, p.partner_share_pct AS project_partner_share_pct
           FROM project_milestones m
           JOIN projects p ON p.id = m.project_id
          WHERE m.tenant_id = $1 AND m.project_id = $2 AND m.id = $3 FOR UPDATE OF m`,
        [req.ctx.tenantId, req.params.id, req.params.milestoneId],
      );
      const cur = existingRes.rows[0];
      if (!cur) throw notFound();

      const nextStatus = statusProvided ? String(b.status) : cur.status;
      if (!['pending', 'in_progress', 'done', 'blocked'].includes(nextStatus)) {
        throw badRequest('Invalid milestone status');
      }

      const projectBudget = roundMoney(Number(cur.project_budget ?? 0));
      let nextInvoicePct =
        b.invoice_pct !== undefined && b.invoice_pct !== null && String(b.invoice_pct) !== ''
          ? validatePct(b.invoice_pct, 'Milestone %')
          : roundMoney(Number(cur.invoice_pct ?? 0));

      let nextAmount =
        b.amount !== undefined && b.amount !== null && String(b.amount) !== ''
          ? validateMoney(b.amount, 'Milestone amount')
          : b.invoice_pct !== undefined && projectBudget > 0
            ? roundMoney((projectBudget * nextInvoicePct) / 100)
            : roundMoney(Number(cur.amount ?? 0));

      if (b.amount !== undefined && b.invoice_pct === undefined && projectBudget > 0) {
        nextInvoicePct = roundMoney(Math.min(100, (nextAmount / projectBudget) * 100));
      }

      const nextPartnerPct =
        b.partner_share_pct !== undefined && b.partner_share_pct !== null && String(b.partner_share_pct) !== ''
          ? validatePct(b.partner_share_pct, 'Partner share %')
          : roundMoney(Number(cur.partner_share_pct ?? 0));

      const split = computeMilestoneSplit(nextAmount, nextPartnerPct);

      let nextPayoutStatus = cur.partner_payout_status ?? 'pending';
      if (b.partner_payout_status !== undefined) {
        const requested = String(b.partner_payout_status).trim().toLowerCase();
        if (!(VALID_PAYOUT_STATUSES as readonly string[]).includes(requested)) {
          throw badRequest('Invalid partner_payout_status');
        }
        nextPayoutStatus = requested;
      } else if (statusProvided) {
        if (nextStatus === 'done' && split.partnerShareAmount > 0 && nextPayoutStatus === 'pending') {
          nextPayoutStatus = 'due';
        } else if (nextStatus !== 'done' && nextPayoutStatus === 'due') {
          nextPayoutStatus = 'pending';
        }
      }

      const nextPaidOn =
        nextPayoutStatus === 'paid'
          ? (b.partner_paid_on ? String(b.partner_paid_on).slice(0, 10) : (cur.partner_paid_on ?? new Date().toISOString().slice(0, 10)))
          : (b.partner_payout_status !== undefined ? null : cur.partner_paid_on);

      const nextPayoutRef =
        b.partner_payout_ref !== undefined
          ? (String(b.partner_payout_ref ?? '').trim() || null)
          : cur.partner_payout_ref;

      const rowRes = await client.query(
        `UPDATE project_milestones
            SET name = COALESCE($4, name),
                phase = COALESCE($5, phase),
                status = $6,
                completed_on = CASE
                  WHEN $6 = 'done' THEN COALESCE($7::date, completed_on, CURRENT_DATE)
                  ELSE NULL
                END,
                amount = $8,
                invoice_pct = $9,
                due_on = COALESCE($10, due_on),
                partner_share_pct = $11,
                partner_share_amount = $12,
                company_share_amount = $13,
                partner_payout_status = $14,
                partner_paid_on = $15,
                partner_payout_ref = $16
          WHERE tenant_id = $1 AND project_id = $2 AND id = $3
          RETURNING *`,
        [
          req.ctx.tenantId,
          req.params.id,
          req.params.milestoneId,
          b.name !== undefined ? String(b.name).trim() || cur.name : null,
          b.phase !== undefined ? normalizeMilestonePhase(b.phase) : null,
          nextStatus,
          b.completed_on ?? null,
          split.amount,
          nextInvoicePct,
          b.due_on ?? null,
          split.partnerSharePct,
          split.partnerShareAmount,
          split.companyShareAmount,
          nextPayoutStatus,
          nextPaidOn,
          nextPayoutRef,
        ],
      );

      if (statusProvided) {
        await client.query(
          `UPDATE projects SET progress = LEAST(100, ROUND(
              100.0 * (SELECT COUNT(*) FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 AND status = 'done')
                    / GREATEST(1,(SELECT COUNT(*) FROM project_milestones WHERE tenant_id = $1 AND project_id = $2))))::int,
             updated_at = now()
           WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, req.params.id],
        );
      }

      if (b.partner_payout_status !== undefined && b.partner_payout_status !== cur.partner_payout_status) {
        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity: 'project_milestones',
            entityId: cur.id,
            action: `partner_payout_${nextPayoutStatus}`,
            summary: `Partner payout for milestone "${cur.name}" marked ${nextPayoutStatus} (${split.partnerShareAmount})${nextPayoutRef ? ` · Ref: ${nextPayoutRef}` : ''}`,
          },
          client,
        );
      }

      return rowRes.rows[0];
    });

    res.json({ data: updated });
  }),
);

router.delete(
  '/projects/:id/milestones/:milestoneId',
  requirePermission('projects:write'),
  asyncHandler(async (req, res) => {
    await withTransaction(async (client) => {
      const mRes = await client.query<any>(
        'SELECT id, name, partner_payout_status FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 AND id = $3 FOR UPDATE',
        [req.ctx.tenantId, req.params.id, req.params.milestoneId],
      );
      const ms = mRes.rows[0];
      if (!ms) throw notFound();
      if (ms.partner_payout_status === 'paid') {
        throw conflict('Milestones with a paid partner payout cannot be deleted');
      }
      await client.query(
        'DELETE FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 AND id = $3',
        [req.ctx.tenantId, req.params.id, req.params.milestoneId],
      );
      await client.query(
        `UPDATE projects SET progress = LEAST(100, ROUND(
            100.0 * (SELECT COUNT(*) FROM project_milestones WHERE tenant_id = $1 AND project_id = $2 AND status = 'done')
                  / GREATEST(1,(SELECT COUNT(*) FROM project_milestones WHERE tenant_id = $1 AND project_id = $2))))::int,
           updated_at = now()
         WHERE tenant_id = $1 AND id = $2`,
        [req.ctx.tenantId, req.params.id],
      );
    });
    res.status(204).send();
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
