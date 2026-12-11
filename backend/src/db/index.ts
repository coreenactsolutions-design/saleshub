import fs from 'fs';
import path from 'path';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { config } from '../config';

export interface DbRunner {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
}

interface PGliteTxLike {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number; fields?: any[] }>;
}

interface PGliteLike extends PGliteTxLike {
  waitReady: Promise<void>;
  exec(sql: string): Promise<unknown>;
  transaction<T>(fn: (tx: PGliteTxLike) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Avoid TypeScript's CommonJS emit turning dynamic ESM import() into require()
const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<any>;

let pgPool: Pool | null = null;
let pglite: PGliteLike | null = null;
let dbMode: 'postgres' | 'pglite' | 'uninitialized' = 'uninitialized';
let initPromise: Promise<void> | null = null;
let lastInitError: string | null = null;

function normalizeParams(params?: unknown[]): unknown[] | undefined {
  if (!params || params.length === 0) return undefined;
  return params.map((v) => (v === undefined ? null : v));
}

function wrapPgliteRunner(runner: PGliteTxLike): PoolClient {
  const clientLike = {
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      const res = await runner.query<T>(text, normalizeParams(params));
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
        command: '',
        oid: 0,
        fields: (res.fields ?? []) as any,
      };
    },
    release: () => undefined,
  };
  return clientLike as unknown as PoolClient;
}

function loadSchemaSql(): string {
  const candidates = [
    path.resolve(__dirname, '../../db/schema.sql'),
    path.resolve(__dirname, '../db/schema.sql'),
    path.resolve(process.cwd(), 'db/schema.sql'),
    path.resolve(process.cwd(), 'backend/db/schema.sql'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      return fs.readFileSync(file, 'utf8');
    }
  }
  try {
    // Generated at build time into dist/db/schema.json so Vercel NFT always bundles the schema
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const bundled = require('./schema.json');
    if (bundled?.sql) return bundled.sql;
  } catch {
    // ignore if running unbuilt without schema.json
  }
  throw new Error('Could not locate db/schema.sql');
}

async function loadPgliteCtor(): Promise<any> {
  try {
    // Static require + require.resolve hints allow bundlers / Vercel NFT to trace
    // @electric-sql/pglite AND its binary WASM/data files into /var/task/node_modules.
    fs.existsSync(require.resolve('@electric-sql/pglite/pglite.data'));
    fs.existsSync(require.resolve('@electric-sql/pglite/pglite.wasm'));
    fs.existsSync(require.resolve('@electric-sql/pglite/initdb.wasm'));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@electric-sql/pglite');
    if (mod?.PGlite) return mod.PGlite;
  } catch {
    // Fall back to dynamic ESM import if needed
  }
  const mod = await dynamicImport('@electric-sql/pglite');
  return mod.PGlite;
}

async function initPglite(): Promise<void> {
  console.log('[db] booting embedded PGlite database');
  const PGlite = await loadPgliteCtor();
  const instance: PGliteLike = new PGlite();
  await instance.waitReady;

  await instance.exec(loadSchemaSql());

  const { seedAll } = await import('./seed');
  await instance.transaction(async (tx) => {
    const client = wrapPgliteRunner(tx);
    await seedAll(client, { truncate: false });
  });

  pglite = instance;
  dbMode = 'pglite';
  lastInitError = null;
  console.log('[db] embedded PGlite ready with demo seed');
}

export function shouldUseSsl(target: string): boolean {
  const explicit = (process.env.DB_SSL ?? config.pg.ssl).toLowerCase();
  if (explicit === 'false' || explicit === 'disable' || explicit === '0') return false;
  if (explicit === 'true' || explicit === 'require' || explicit === '1') return true;
  if (target.includes('sslmode=disable')) return false;
  return !/(localhost|127\.0\.0\.1|^\/)/i.test(target);
}

export const dbUsesSsl = shouldUseSsl(config.databaseUrl || config.pg.host);

function parseValidDatabaseUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^postgres(?:ql)?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname || parsed.hostname === 'base') return null;
    return trimmed;
  } catch {
    return null;
  }
}

async function bootstrapExternalPostgres(candidate: Pool): Promise<void> {
  const check = await candidate.query<{ tbl: string | null }>(
    "SELECT to_regclass('public.tenants') AS tbl",
  );
  if (!check.rows[0]?.tbl) {
    console.log('[db] initializing Flo360 schema on external PostgreSQL...');
    await candidate.query(loadSchemaSql());
  } else {
    await candidate.query(`
      CREATE TABLE IF NOT EXISTS demo_registrations (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        full_name          text NOT NULL,
        email              text NOT NULL,
        phone              text,
        company_name       text NOT NULL,
        team_size          text NOT NULL DEFAULT '25-100',
        focus_area         text,
        notes              text,
        password_hash      text NOT NULL,
        status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
        assigned_tenant_id uuid REFERENCES tenants(id) ON DELETE SET NULL,
        assigned_role_id   uuid REFERENCES roles(id) ON DELETE SET NULL,
        reviewed_by        uuid REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at        timestamptz,
        rejection_reason   text,
        created_user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at         timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_demo_registrations_status ON demo_registrations(status, created_at DESC);
    `);
  }
  const count = await candidate.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM tenants');
  if ((count.rows[0]?.c ?? 0) === 0) {
    console.log('[db] seeding initial demo workspaces on external PostgreSQL...');
    const { seedAll } = await import('./seed');
    await seedAll(candidate, { truncate: false });
  }
}

export async function ensureDbReady(): Promise<void> {
  if (dbMode !== 'uninitialized') return;
  if (!initPromise) {
    initPromise = (async () => {
      const validUrl = parseValidDatabaseUrl(config.databaseUrl);
      const hasPgPassword = Boolean(config.pg.password);
      const bareHost = !validUrl && config.databaseUrl.trim() && !/\s/.test(config.databaseUrl.trim())
        ? config.databaseUrl.trim()
        : '';

      if (validUrl || hasPgPassword) {
        const effectiveHost = config.pg.host || bareHost;
        const sslTarget = validUrl ?? effectiveHost;
        const maxPool = Number(process.env.DB_POOL_MAX ?? (process.env.VERCEL ? 2 : 5));
        const idleMs = process.env.VERCEL ? 10_000 : 30_000;
        const primaryConfig = validUrl
          ? {
              connectionString: validUrl,
              ssl: shouldUseSsl(sslTarget) ? { rejectUnauthorized: false } : undefined,
              max: maxPool,
              idleTimeoutMillis: idleMs,
              connectionTimeoutMillis: 10_000,
            }
          : {
              host: effectiveHost,
              port: config.pg.port,
              database: config.pg.database,
              user: config.pg.user,
              password: config.pg.password,
              ssl: shouldUseSsl(sslTarget) ? { rejectUnauthorized: false } : undefined,
              max: maxPool,
              idleTimeoutMillis: idleMs,
              connectionTimeoutMillis: 10_000,
            };

        const poolCandidates = [primaryConfig];

        // Supabase direct hosts (db.<ref>.supabase.co) are IPv6-only by default.
        // If configured with the direct host on an IPv4-only network, fall back to the IPv4 Transaction Pooler (port 6543).
        if (validUrl && validUrl.includes('db.nqaqptzvbrjvugortgof.supabase.co')) {
          try {
            const parsed = new URL(validUrl);
            if (parsed.hostname === 'db.nqaqptzvbrjvugortgof.supabase.co') {
              parsed.hostname = 'aws-1-ap-northeast-1.pooler.supabase.com';
              parsed.port = '6543';
              if (parsed.username === 'postgres') {
                parsed.username = 'postgres.nqaqptzvbrjvugortgof';
              }
              poolCandidates.push({
                connectionString: parsed.toString(),
                ssl: { rejectUnauthorized: false },
                max: maxPool,
                idleTimeoutMillis: idleMs,
                connectionTimeoutMillis: 10_000,
              });
            }
          } catch {
            // ignore malformed URL fallback
          }
        } else if (
          !validUrl &&
          effectiveHost === 'db.nqaqptzvbrjvugortgof.supabase.co' &&
          hasPgPassword
        ) {
          poolCandidates.push({
            host: 'aws-1-ap-northeast-1.pooler.supabase.com',
            port: 6543,
            database: config.pg.database,
            user:
              config.pg.user === 'postgres'
                ? 'postgres.nqaqptzvbrjvugortgof'
                : config.pg.user,
            password: config.pg.password,
            ssl: { rejectUnauthorized: false },
            max: maxPool,
            idleTimeoutMillis: idleMs,
            connectionTimeoutMillis: 10_000,
          });
        }

        for (const poolConfig of poolCandidates) {
          const candidate = new Pool(poolConfig);
          candidate.on('error', (err) => {
            console.error('[db] idle client error', err.message);
          });
          try {
            await candidate.query('SELECT 1');
            await bootstrapExternalPostgres(candidate);
            pgPool = candidate;
            dbMode = 'postgres';
            lastInitError = null;
            console.log('[db] connected to PostgreSQL');
            return;
          } catch (err: any) {
            console.log('[db] external PostgreSQL unavailable, trying next candidate or embedded PGlite:', err?.message ?? err);
            await candidate.end().catch(() => undefined);
          }
        }
      }
      await initPglite();
    })().catch((err: any) => {
      lastInitError = err?.message ?? String(err);
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

export function getDbMode(): 'postgres' | 'pglite' | 'uninitialized' {
  return dbMode;
}

export function getDbStatus() {
  return {
    mode: dbMode,
    initializing: dbMode === 'uninitialized' && Boolean(initPromise),
    lastError: lastInitError,
  };
}

export const pool = {
  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    await ensureDbReady();
    if (pgPool) {
      return pgPool.query<T>(text, params as never[]);
    }
    const res = await pglite!.query<T>(text, normalizeParams(params));
    return {
      rows: res.rows,
      rowCount: res.affectedRows ?? res.rows.length,
      command: '',
      oid: 0,
      fields: (res.fields ?? []) as any,
    };
  },
  async end(): Promise<void> {
    if (pgPool) {
      await pgPool.end();
      pgPool = null;
    }
    if (pglite) {
      await pglite.close();
      pglite = null;
    }
    dbMode = 'uninitialized';
    initPromise = null;
  },
};

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await pool.query<T>(text, params);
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
 * Runs a callback inside a transaction. Used for every write that touches
 * more than one row, and for all financial posting (invoices, payments,
 * allocation) so partial writes are impossible.
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureDbReady();
  if (pgPool) {
    const client = await pgPool.connect();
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
  return pglite!.transaction(async (tx) => {
    const client = wrapPgliteRunner(tx);
    return fn(client);
  });
}

export type Tx = PoolClient;
export type { PoolClient };
