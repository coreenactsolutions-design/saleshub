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

async function initPglite(): Promise<void> {
  console.warn('[db] PostgreSQL not connected — booting in-memory PGlite database');
  const { PGlite } = await dynamicImport('@electric-sql/pglite');
  const instance: PGliteLike = new PGlite();
  await instance.waitReady;

  const schemaFile = path.resolve(__dirname, '../../db/schema.sql');
  const schemaSql = fs.readFileSync(schemaFile, 'utf8');
  await instance.exec(schemaSql);

  const { seedAll } = await import('./seed');
  await instance.transaction(async (tx) => {
    const client = wrapPgliteRunner(tx);
    await seedAll(client, { truncate: false });
  });

  pglite = instance;
  dbMode = 'pglite';
  console.log('[db] in-memory PGlite ready with demo seed');
}

export async function ensureDbReady(): Promise<void> {
  if (dbMode !== 'uninitialized') return;
  if (!initPromise) {
    initPromise = (async () => {
      if (config.databaseUrl) {
        const candidate = new Pool({
          connectionString: config.databaseUrl,
          max: 10,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 2_500,
        });
        candidate.on('error', (err) => {
          console.error('[db] idle client error', err.message);
        });
        try {
          await candidate.query('SELECT 1');
          pgPool = candidate;
          dbMode = 'postgres';
          console.log('[db] connected to PostgreSQL');
          return;
        } catch (err: any) {
          console.warn('[db] PostgreSQL connection failed:', err?.message ?? err);
          await candidate.end().catch(() => undefined);
        }
      }
      await initPglite();
    })();
  }
  await initPromise;
}

export function getDbMode(): 'postgres' | 'pglite' | 'uninitialized' {
  return dbMode;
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
