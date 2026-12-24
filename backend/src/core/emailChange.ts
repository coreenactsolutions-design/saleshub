import crypto from 'crypto';
import { config } from '../config';
import { one, query, withTransaction } from '../db';
import { badRequest, conflict } from './http';
import { isSmtpConfigured, sendEmailChangeCodeEmail } from './mailer';
import { recordAudit } from './audit';

/**
 * Login-email change with e-mail verification.
 *
 * The change only takes effect after the 6-digit code sent to the NEW address is confirmed.
 * Works for self-service (profile) and for admin/HR edits in the User Master.
 */

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface EmailChangeActor {
  tenantId: string | null;
  userId: string;
  userName: string;
  ip?: string | null;
}

export function normaliseEmail(raw: unknown): string {
  const email = String(raw ?? '').trim().toLowerCase();
  if (!email) throw badRequest('The new email is required');
  if (email.length > 254 || !EMAIL_RE.test(email)) throw badRequest('Enter a valid email address');
  return email;
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  const shown = local.slice(0, Math.min(2, local.length));
  return `${shown}${'*'.repeat(Math.max(2, local.length - shown.length))}@${domain}`;
}

async function assertEmailAvailable(email: string, forUserId: string) {
  const taken = await one<{ id: string }>(
    'SELECT id FROM users WHERE lower(trim(email)) = $1 AND id <> $2',
    [email, forUserId],
  );
  if (taken) throw conflict('That email is already used by another account.');
}

/**
 * Step 1 — validate the new address, store a hashed 6-digit code and email it to the new address.
 */
export async function requestEmailChange(params: {
  userId: string;
  newEmail: unknown;
  actor: EmailChangeActor;
}) {
  const { userId, actor } = params;
  const newEmail = normaliseEmail(params.newEmail);

  const target = await one<{ id: string; email: string; full_name: string }>(
    'SELECT id, email, full_name FROM users WHERE id = $1',
    [userId],
  );
  if (!target) throw badRequest('User not found');
  if (target.email.trim().toLowerCase() === newEmail) {
    throw badRequest('That is already the email on this account.');
  }
  await assertEmailAvailable(newEmail, userId);

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');

  await withTransaction(async (client) => {
    await client.query(
      'UPDATE email_change_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
      [userId],
    );
    await client.query(
      `INSERT INTO email_change_codes (user_id, new_email, code_hash, requested_by, expires_at)
       VALUES ($1, $2, $3, $4, now() + ($5 || ' minutes')::interval)`,
      [userId, newEmail, codeHash, actor.userId, String(CODE_TTL_MINUTES)],
    );
  });

  const emailSent = await sendEmailChangeCodeEmail({
    to: newEmail,
    fullName: target.full_name,
    code,
  });

  return {
    new_email: newEmail,
    delivery_email_masked: maskEmail(newEmail),
    expires_in_minutes: CODE_TTL_MINUTES,
    emailSent,
    ...(config.demoMode && !isSmtpConfigured() ? { demo_email_change_code: code } : {}),
  };
}

/**
 * Step 2 — confirm the code; only then is `users.email` (and the profile copy) updated.
 */
export async function confirmEmailChange(params: {
  userId: string;
  code: unknown;
  actor: EmailChangeActor;
}) {
  const { userId, actor } = params;
  const code = String(params.code ?? '').trim();
  if (!/^\d{6}$/.test(code)) throw badRequest('Enter the 6-digit code sent to the new email.');

  const row = await one<{
    id: string; new_email: string; code_hash: string; attempts: number; expired: boolean;
  }>(
    `SELECT id, new_email, code_hash, COALESCE(attempts, 0) AS attempts,
            (expires_at <= now()) AS expired
       FROM email_change_codes
      WHERE user_id = $1 AND used_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1`,
    [userId],
  );
  if (!row) throw badRequest('Request a verification code first.');
  if (row.expired) throw badRequest('This verification code has expired. Please request a new one.');
  if (Number(row.attempts) >= MAX_ATTEMPTS) {
    throw badRequest('Too many incorrect attempts. Please request a new verification code.');
  }

  const submittedHash = crypto.createHash('sha256').update(code).digest('hex');
  const expected = Buffer.from(row.code_hash, 'hex');
  const submitted = Buffer.from(submittedHash, 'hex');
  const matches = expected.length === submitted.length && crypto.timingSafeEqual(expected, submitted);

  if (!matches) {
    await query('UPDATE email_change_codes SET attempts = COALESCE(attempts, 0) + 1 WHERE id = $1', [row.id]);
    throw badRequest('Incorrect verification code.');
  }

  const previousEmail = await withTransaction(async (client) => {
    const userRow = await client.query<{ email: string }>(
      'SELECT email FROM users WHERE id = $1 FOR UPDATE',
      [userId],
    );
    if (!userRow.rows[0]) throw badRequest('User not found');
    const duplicate = await client.query<{ id: string }>(
      'SELECT id FROM users WHERE lower(trim(email)) = $1 AND id <> $2',
      [row.new_email, userId],
    );
    if (duplicate.rows.length) throw conflict('That email is already used by another account.');

    await client.query('UPDATE users SET email = $2 WHERE id = $1', [userId, row.new_email]);
    await client.query('UPDATE user_profiles SET official_email = $2 WHERE user_id = $1', [userId, row.new_email]);
    await client.query('UPDATE email_change_codes SET used_at = now() WHERE id = $1', [row.id]);
    return userRow.rows[0].email;
  });

  await recordAudit({
    tenantId: actor.tenantId,
    userId: actor.userId,
    userName: actor.userName,
    entity: 'users',
    entityId: userId,
    action: 'update',
    summary: `Login email changed from ${previousEmail} to ${row.new_email}`,
    changes: { email: { from: previousEmail, to: row.new_email } },
    ip: actor.ip ?? null,
  });

  return { id: userId, email: row.new_email };
}
