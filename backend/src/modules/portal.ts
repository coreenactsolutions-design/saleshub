import { Router } from 'express';
import { asyncHandler, badRequest, notFound } from '../core/http';
import { one, query } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { nextCode } from '../core/numbering';
import { recordAudit } from '../core/audit';

/**
 * Customer portal data. In this build the portal is served to staff as a
 * preview of exactly what a customer sees; production adds portal-user login
 * (portal_users table is provisioned for it).
 */
const router = Router();
router.use(authenticate);
router.use(requireModule('portal'));

router.get(
  '/accounts',
  requirePermission('portal:read'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT a.id, a.code, a.legal_name, a.status,
              (SELECT COUNT(*)::int FROM portal_users p WHERE p.account_id = a.id) AS portal_users,
              (SELECT COUNT(*)::int FROM invoices i WHERE i.account_id = a.id AND i.status IN ('issued','partially_paid','overdue')) AS open_invoices
         FROM accounts a WHERE a.tenant_id = $1 ORDER BY a.legal_name`,
      [req.ctx.tenantId],
    );
    res.json({ data: rows });
  }),
);

router.get(
  '/:accountId',
  requirePermission('portal:read'),
  asyncHandler(async (req, res) => {
    const t = req.ctx.tenantId;
    const account = await one('SELECT * FROM accounts WHERE tenant_id = $1 AND id = $2', [t, req.params.accountId]);
    if (!account) throw notFound();
    const [invoices, quotations, tickets, projects, contracts, contacts, documents] = await Promise.all([
      query(
        `SELECT id, code, doc_type, invoice_date, due_date, total, amount_paid, balance, status
           FROM invoices WHERE tenant_id = $1 AND account_id = $2 AND status <> 'draft'
          ORDER BY invoice_date DESC`,
        [t, req.params.accountId],
      ),
      query(
        `SELECT id, code, title, document_type, proposal_category, status, total, valid_until, created_at
           FROM quotations WHERE tenant_id = $1 AND account_id = $2 AND status IN ('sent','approved','accepted')
          ORDER BY created_at DESC`,
        [t, req.params.accountId],
      ),
      query(
        `SELECT id, code, subject, status, priority, created_at, resolved_at
           FROM tickets WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC`,
        [t, req.params.accountId],
      ),
      query(
        `SELECT id, code, name, status, progress, start_on, due_on FROM projects
          WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC`,
        [t, req.params.accountId],
      ),
      query(
        `SELECT id, code, type, start_on, end_on, status, value FROM contracts
          WHERE tenant_id = $1 AND account_id = $2 ORDER BY end_on DESC`,
        [t, req.params.accountId],
      ),
      query(
        `SELECT id, first_name || ' ' || COALESCE(last_name,'') AS name, designation, email, phone
           FROM contacts WHERE tenant_id = $1 AND account_id = $2 AND status = 'active'`,
        [t, req.params.accountId],
      ),
      query(
        `SELECT id, name, kind, created_at FROM documents WHERE tenant_id = $1 AND entity = 'accounts' AND entity_id = $2`,
        [t, req.params.accountId],
      ),
    ]);
    res.json({ data: { account, invoices, quotations, tickets, projects, contracts, contacts, documents } });
  }),
);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.post(
  '/:accountId/tickets',
  requirePermission('portal:write'),
  asyncHandler(async (req, res) => {
    const { subject, description, priority } = req.body ?? {};
    if (!subject) throw badRequest('A subject is required');
    if (!UUID_RE.test(req.params.accountId)) throw badRequest('Invalid account ID');
    const account = await one('SELECT id FROM accounts WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.accountId,
    ]);
    if (!account) throw notFound('Account not found');
    const code = await nextCode(req.ctx.tenantId, 'ticket');
    const row = await one(
      `INSERT INTO tickets (tenant_id, code, subject, description, account_id, priority, category, billing_type, status)
       VALUES ($1,$2,$3,$4,$5,$6,'request','amc','open') RETURNING *`,
      [req.ctx.tenantId, code, subject, description ?? null, req.params.accountId, priority ?? 'medium'],
    );
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'tickets', entityId: row!.id, action: 'create',
      summary: `Portal request ${code} raised for account`,
    });
    res.status(201).json({ data: row });
  }),
);

export default router;
