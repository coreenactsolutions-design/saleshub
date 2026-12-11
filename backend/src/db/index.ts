import { Pool, PoolClient, QueryResultRow } from 'pg';
import { config } from '../config';

/**
 * Decide whether the connection must use TLS.
 *
 *   DB_SSL=true|false        explicit override, wins over everything
 *   ?sslmode=require|...     taken from the URL
 *   known managed hosts      supabase, neon, render, railway, azure, rds
 *
 * Managed Postgres (Supabase included) refuses unencrypted connections, so this
 * has to be right before the first query.
 */
export function resolveSsl(databaseUrl: string): false | { rejectUnauthorized: boolean } {
  const explicit = process.env.DB_SSL;
  if (explicit === 'false') return false;
  if (explicit === 'true') return { rejectUnauthorized: false };

  const sslmode = /[?&]sslmode=([a-z-]+)/i.exec(databaseUrl)?.[1]?.toLowerCase();
  if (sslmode === 'disable') return false;
  if (sslmode && ['require', 'prefer', 'verify-ca', 'verify-full'].includes(sslmode)) {
    // verify-full would need the provider's CA on disk; the pool falls back to
    // encrypt-without-verification, which is what every managed provider expects.
    return { rejectUnauthorized: sslmode === 'verify-full' };
  }

  if (/supabase\.(co|com)|neon\.tech|render\.com|railway\.app|azure\.com|amazonaws\.com/i.test(databaseUrl)) {
    return { rejectUnauthorized: false };
  }
  return false;
}

const ssl = resolveSsl(config.databaseUrl);

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: Number(process.env.DB_POOL_MAX ?? 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS ?? 10_000),
  keepAlive: true,
  ssl: ssl || undefined,
});

export const dbUsesSsl = Boolean(ssl);

pool.on('error', (err) => {
  console.error('[db] idle client error', err.message);
});

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await pool.query<T>(text, params as never[]);
  return res.rows;
}

export async function one<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/**
 * Runs a callback inside a transaction. Used for every write that touches more
 * than one row, and for all financial posting (invoices, payments, allocation)
 * so partial writes are impossible.
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export type Tx = PoolClient;
export type { PoolClient };
