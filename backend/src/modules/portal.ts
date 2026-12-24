import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { asyncHandler, badRequest, conflict, notFound } from '../core/http';
import { one, query } from '../db';
import { authenticate, requireModule, requirePermission } from '../middleware/auth';
import { nextCode } from '../core/numbering';
import { recordAudit } from '../core/audit';
import { generateSecureTempPassword } from '../core/rbacEngine';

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


/* =====================================================================
 * PORTAL USER MANAGEMENT (staff) — creates the logins customers use at
 * POST /api/v1/portal-auth/login.
 * ===================================================================== */
router.get(
  '/accounts/:accountId/users',
  requirePermission('portal:read'),
  asyncHandler(async (req, res) => {
    if (!UUID_RE.test(req.params.accountId)) throw badRequest('Invalid account ID');
    const rows = await query(
      `SELECT p.id, p.name, p.email, p.status, p.contact_id, p.last_login_at, p.last_seen_at, p.created_at,
              (p.password_hash IS NOT NULL) AS has_password
         FROM portal_users p
        WHERE p.tenant_id = $1 AND p.account_id = $2
        ORDER BY p.created_at ASC`,
      [req.ctx.tenantId, req.params.accountId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/accounts/:accountId/users',
  requirePermission('portal:write'),
  asyncHandler(async (req, res) => {
    if (!UUID_RE.test(req.params.accountId)) throw badRequest('Invalid account ID');
    const account = await one('SELECT id FROM accounts WHERE tenant_id = $1 AND id = $2', [
      req.ctx.tenantId, req.params.accountId,
    ]);
    if (!account) throw notFound('Account not found');

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const name = String(req.body?.name ?? '').trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('A valid email is required');
    if (!name) throw badRequest('A name is required');

    const existing = await one(
      'SELECT id FROM portal_users WHERE tenant_id = $1 AND lower(email) = $2',
      [req.ctx.tenantId, email],
    );
    if (existing) throw conflict('A portal user with this email already exists in this workspace.');

    const suppliedPassword = req.body?.password ? String(req.body.password) : '';
    if (suppliedPassword && suppliedPassword.length < 8) {
      throw badRequest('Password must be at least 8 characters');
    }
    const initialPassword = suppliedPassword || generateSecureTempPassword(14);
    const passwordHash = await bcrypt.hash(initialPassword, 10);

    const contactId = req.body?.contactId && UUID_RE.test(String(req.body.contactId)) ? String(req.body.contactId) : null;

    const row = await one(
      `INSERT INTO portal_users (tenant_id, account_id, contact_id, email, name, status, password_hash, must_change_password)
       VALUES ($1,$2,$3,$4,$5,'active',$6,$7) RETURNING id, name, email, status, created_at`,
      [req.ctx.tenantId, req.params.accountId, contactId, email, name, passwordHash, !suppliedPassword],
    );

    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'portal_users', entityId: row!.id, action: 'create',
      summary: `Created portal user ${email} for account`,
      ip: req.ip,
    });

    res.status(201).json({ data: { ...row, initial_password: suppliedPassword ? undefined : initialPassword } });
  }),
);

router.post(
  '/accounts/:accountId/users/:userId/reset-password',
  requirePermission('portal:write'),
  asyncHandler(async (req, res) => {
    if (!UUID_RE.test(req.params.accountId) || !UUID_RE.test(req.params.userId)) throw badRequest('Invalid ID');
    const target = await one<{ id: string; email: string }>(
      'SELECT id, email FROM portal_users WHERE tenant_id = $1 AND account_id = $2 AND id = $3',
      [req.ctx.tenantId, req.params.accountId, req.params.userId],
    );
    if (!target) throw notFound('Portal user not found');

    const supplied = req.body?.password ? String(req.body.password) : '';
    if (supplied && supplied.length < 8) throw badRequest('Password must be at least 8 characters');
    const newPassword = supplied || generateSecureTempPassword(14);
    const hash = await bcrypt.hash(newPassword, 10);

    await query(
      `UPDATE portal_users
          SET password_hash = $2, must_change_password = $3,
              failed_login_attempts = 0, locked_until = NULL,
              token_version = COALESCE(token_version, 1) + 1
        WHERE tenant_id = $1 AND id = $4`,
      [req.ctx.tenantId, hash, !supplied, target.id],
    );

    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'portal_users', entityId: target.id, action: 'update',
      summary: `Reset portal password for ${target.email}`,
      ip: req.ip,
    });

    res.json({ data: { id: target.id, password: supplied ? undefined : newPassword } });
  }),
);

router.patch(
  '/accounts/:accountId/users/:userId',
  requirePermission('portal:write'),
  asyncHandler(async (req, res) => {
    if (!UUID_RE.test(req.params.accountId) || !UUID_RE.test(req.params.userId)) throw badRequest('Invalid ID');
    const status = req.body?.status;
    if (status !== undefined && !['active', 'disabled'].includes(String(status))) {
      throw badRequest('Status must be active or disabled');
    }
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : undefined;
    if (name !== undefined && !name) throw badRequest('Name cannot be empty');

    const updated = await one(
      `UPDATE portal_users
          SET status = COALESCE($4, status),
              name = COALESCE($5, name),
              token_version = CASE WHEN $4 = 'disabled' THEN COALESCE(token_version, 1) + 1 ELSE token_version END
        WHERE tenant_id = $1 AND account_id = $2 AND id = $3
        RETURNING id, name, email, status, created_at`,
      [req.ctx.tenantId, req.params.accountId, req.params.userId, status ?? null, name ?? null],
    );
    if (!updated) throw notFound('Portal user not found');
    res.json({ data: updated });
  }),
);

router.delete(
  '/accounts/:accountId/users/:userId',
  requirePermission('portal:write'),
  asyncHandler(async (req, res) => {
    if (!UUID_RE.test(req.params.accountId) || !UUID_RE.test(req.params.userId)) throw badRequest('Invalid ID');
    const deleted = await one<{ id: string; email: string }>(
      `DELETE FROM portal_users WHERE tenant_id = $1 AND account_id = $2 AND id = $3 RETURNING id, email`,
      [req.ctx.tenantId, req.params.accountId, req.params.userId],
    );
    if (!deleted) throw notFound('Portal user not found');
    await recordAudit({
      tenantId: req.ctx.tenantId, userId: req.ctx.userId, userName: req.ctx.userName,
      entity: 'portal_users', entityId: deleted.id, action: 'delete',
      summary: `Removed portal user ${deleted.email}`,
      ip: req.ip,
    });
    res.status(204).send();
  }),
);

export default router;
