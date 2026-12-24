import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Router } from 'express';
import { config } from '../config';
import { one, query } from '../db';
import { ApiError, asyncHandler, badRequest, unauthorized } from '../core/http';
import { nextCode } from '../core/numbering';
import { recordAudit } from '../core/audit';

/**
 * Customer portal authentication.
 *
 * Portal users are external customer contacts (rows in `portal_users`, scoped to one tenant and
 * one account). They sign in with email + password and receive a short-lived JWT with
 * `type: 'portal'`. Staff auth (`authenticate`) explicitly rejects portal tokens, and the portal
 * middleware below only accepts portal tokens — the two session types never mix.
 */

export interface PortalContext {
  portalUserId: string;
  name: string;
  email: string;
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  accountId: string;
  accountName: string;
  contactId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      portal?: PortalContext;
    }
  }
}

export interface PortalTokenPayload {
  sub: string;
  tenantId: string;
  accountId: string;
  type: 'portal';
  tv?: number;
  jti?: string;
}

const PORTAL_TOKEN_TTL = '8h';
const PORTAL_TOKEN_TTL_SECONDS = 8 * 60 * 60;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 30;

export function signPortalToken(payload: PortalTokenPayload): string {
  return jwt.sign({ ...payload, jti: payload.jti ?? crypto.randomUUID() }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: PORTAL_TOKEN_TTL,
  } as jwt.SignOptions);
}

export function verifyPortalToken(token: string): PortalTokenPayload {
  const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as any;
  if (!decoded || decoded.type !== 'portal') {
    throw unauthorized('This is not a customer portal session.');
  }
  return decoded as PortalTokenPayload;
}

export async function authenticatePortal(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw unauthorized('Portal sign-in required.');
    let decoded: PortalTokenPayload;
    try {
      decoded = verifyPortalToken(token);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw unauthorized('Your portal session has expired. Please sign in again.');
    }

    const row = await one<{
      id: string; name: string; email: string; status: string; token_version: number;
      tenant_id: string; account_id: string | null; contact_id: string | null;
      tenant_code: string; tenant_name: string; account_name: string | null;
      tenant_status: string;
    }>(
      `SELECT p.id, p.name, p.email, p.status, p.token_version,
              p.tenant_id, p.account_id, p.contact_id,
              t.code AS tenant_code, t.name AS tenant_name, t.status AS tenant_status,
              a.legal_name AS account_name
         FROM portal_users p
         JOIN tenants t ON t.id = p.tenant_id
         LEFT JOIN accounts a ON a.id = p.account_id AND a.tenant_id = p.tenant_id
        WHERE p.id = $1 AND p.tenant_id = $2`,
      [decoded.sub, decoded.tenantId],
    );
    if (!row || row.status !== 'active') throw unauthorized('Your portal access has been disabled.');
    if (row.tenant_status === 'suspended') throw unauthorized('This workspace is currently unavailable.');
    if (!row.account_id || !row.account_name) throw unauthorized('Your portal account is not linked to a customer account.');
    if (Number(row.token_version ?? 1) !== Number(decoded.tv ?? 1)) {
      throw unauthorized('Your portal session is no longer valid. Please sign in again.');
    }
    if (decoded.accountId !== row.account_id) throw unauthorized('Your portal session is no longer valid. Please sign in again.');

    req.portal = {
      portalUserId: row.id,
      name: row.name,
      email: row.email,
      tenantId: row.tenant_id,
      tenantCode: row.tenant_code,
      tenantName: row.tenant_name,
      accountId: row.account_id,
      accountName: row.account_name,
      contactId: row.contact_id,
    };
    next();
  } catch (err) {
    next(err);
  }
}

const router = Router();

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const cleanEmail = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!cleanEmail || !password) throw badRequest('Email and password are required');

    const user = await one<{
      id: string; tenant_id: string; account_id: string | null; email: string; name: string;
      status: string; password_hash: string | null; token_version: number;
      failed_login_attempts: number; locked_until: string | null;
    }>(
      `SELECT id, tenant_id, account_id, email, name, status, password_hash, token_version,
              COALESCE(failed_login_attempts, 0) AS failed_login_attempts, locked_until::text AS locked_until
         FROM portal_users
        WHERE lower(trim(email)) = $1
        ORDER BY (status = 'active') DESC, created_at DESC
        LIMIT 1`,
      [cleanEmail],
    );

    if (!user) throw unauthorized('That email and password combination does not match our records.');
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      throw unauthorized('This portal account is temporarily locked due to repeated failed sign-in attempts. Please try again later.');
    }
    if (user.status !== 'active') throw unauthorized('Your portal access has been disabled.');
    if (!user.password_hash) {
      throw unauthorized('This portal account has not been activated yet. Please contact your account manager.');
    }
    if (!user.account_id) throw unauthorized('Your portal account is not linked to a customer account.');

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      const nextAttempts = Number(user.failed_login_attempts ?? 0) + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      await query(
        `UPDATE portal_users
            SET failed_login_attempts = $2,
                locked_until = CASE WHEN $3::boolean THEN now() + ($4 || ' minutes')::interval ELSE locked_until END
          WHERE id = $1`,
        [user.id, nextAttempts, shouldLock, String(LOCK_MINUTES)],
      ).catch(() => undefined);
      if (shouldLock) {
        throw unauthorized('Portal account locked after repeated failed sign-in attempts. Please try again later.');
      }
      throw unauthorized('That email and password combination does not match our records.');
    }

    await query(
      `UPDATE portal_users
          SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now(), last_seen_at = now()
        WHERE id = $1`,
      [user.id],
    ).catch(() => undefined);

    const token = signPortalToken({
      sub: user.id,
      tenantId: user.tenant_id,
      accountId: user.account_id,
      type: 'portal',
      tv: Number(user.token_version ?? 1),
    });

    const account = await one<{ legal_name: string }>('SELECT legal_name FROM accounts WHERE id = $1 AND tenant_id = $2', [
      user.account_id, user.tenant_id,
    ]);

    await recordAudit({
      tenantId: user.tenant_id,
      userName: user.name,
      entity: 'portal_users',
      entityId: user.id,
      action: 'login',
      summary: `Portal sign-in by ${user.email}`,
      ip: req.ip,
    }).catch(() => undefined);

    res.json({
      data: {
        token,
        expiresInSec: PORTAL_TOKEN_TTL_SECONDS,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          accountId: user.account_id,
          accountName: account?.legal_name ?? '',
        },
      },
    });
  }),
);

router.post(
  '/logout',
  authenticatePortal,
  asyncHandler(async (req, res) => {
    const p = req.portal!;
    // Bump the token version so every outstanding portal token for this user stops working.
    await query('UPDATE portal_users SET token_version = token_version + 1 WHERE id = $1 AND tenant_id = $2', [
      p.portalUserId, p.tenantId,
    ]);
    res.json({ data: { ok: true } });
  }),
);

router.get(
  '/me',
  authenticatePortal,
  asyncHandler(async (req, res) => {
    const p = req.portal!;
    const tenant = await one<{ name: string; legal_name: string | null; brand_color: string | null; logo_initials: string | null }>(
      'SELECT name, legal_name, brand_color, logo_initials FROM tenants WHERE id = $1',
      [p.tenantId],
    );
    res.json({
      data: {
        user: { id: p.portalUserId, name: p.name, email: p.email },
        account: { id: p.accountId, name: p.accountName },
        tenant: {
          name: tenant?.name ?? p.tenantName,
          legal_name: tenant?.legal_name ?? null,
          brand_color: tenant?.brand_color ?? null,
          logo_initials: tenant?.logo_initials ?? null,
        },
      },
    });
  }),
);

router.get(
  '/me/account',
  authenticatePortal,
  asyncHandler(async (req, res) => {
    const p = req.portal!;
    const t = p.tenantId;
    const accountId = p.accountId;
    const account = await one('SELECT * FROM accounts WHERE tenant_id = $1 AND id = $2', [t, accountId]);
    if (!account) throw unauthorized('Your portal account is no longer available.');
    const [invoices, quotations, tickets, projects, contracts, contacts, documents] = await Promise.all([
      query(
        `SELECT id, code, doc_type, invoice_date, due_date, total, amount_paid, balance, status
           FROM invoices WHERE tenant_id = $1 AND account_id = $2 AND status <> 'draft'
          ORDER BY invoice_date DESC`,
        [t, accountId],
      ),
      query(
        `SELECT id, code, title, document_type, proposal_category, status, total, valid_until, created_at
           FROM quotations WHERE tenant_id = $1 AND account_id = $2 AND status IN ('sent','approved','accepted')
          ORDER BY created_at DESC`,
        [t, accountId],
      ),
      query(
        `SELECT id, code, subject, status, priority, created_at, resolved_at
           FROM tickets WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC`,
        [t, accountId],
      ),
      query(
        `SELECT id, code, name, status, progress, start_on, due_on FROM projects
          WHERE tenant_id = $1 AND account_id = $2 ORDER BY created_at DESC`,
        [t, accountId],
      ),
      query(
        `SELECT id, code, type, start_on, end_on, status, value FROM contracts
          WHERE tenant_id = $1 AND account_id = $2 ORDER BY end_on DESC`,
        [t, accountId],
      ),
      query(
        `SELECT id, first_name || ' ' || COALESCE(last_name,'') AS name, designation, email, phone
           FROM contacts WHERE tenant_id = $1 AND account_id = $2 AND status = 'active'`,
        [t, accountId],
      ),
      query(
        `SELECT id, name, kind, created_at FROM documents WHERE tenant_id = $1 AND entity = 'accounts' AND entity_id = $2`,
        [t, accountId],
      ),
    ]);
    res.json({ data: { account, invoices, quotations, tickets, projects, contracts, contacts, documents } });
  }),
);

router.post(
  '/me/tickets',
  authenticatePortal,
  asyncHandler(async (req, res) => {
    const p = req.portal!;
    const subject = String(req.body?.subject ?? '').trim();
    const description = req.body?.description ? String(req.body.description).slice(0, 4000) : null;
    const priority = ['low', 'medium', 'high', 'critical'].includes(String(req.body?.priority))
      ? String(req.body.priority)
      : 'medium';
    if (!subject) throw badRequest('A subject is required');
    if (subject.length > 200) throw badRequest('Subject is too long');
    const code = await nextCode(p.tenantId, 'ticket');
    const row = await one(
      `INSERT INTO tickets (tenant_id, code, subject, description, account_id, priority, category, billing_type, status)
       VALUES ($1,$2,$3,$4,$5,$6,'request','amc','open') RETURNING *`,
      [p.tenantId, code, subject, description, p.accountId, priority],
    );
    await recordAudit({
      tenantId: p.tenantId,
      userName: p.name,
      entity: 'tickets',
      entityId: row!.id,
      action: 'create',
      summary: `Portal request ${code} raised by ${p.email}`,
      ip: req.ip,
    });
    res.status(201).json({ data: row });
  }),
);

export default router;
