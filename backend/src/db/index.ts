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
      ALTER TABLE demo_registrations ADD COLUMN IF NOT EXISTS requested_plan text NOT NULL DEFAULT 'growth';

      CREATE TABLE IF NOT EXISTS plan_change_requests (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        requested_by     uuid REFERENCES users(id) ON DELETE SET NULL,
        current_plan     text NOT NULL,
        requested_plan   text NOT NULL,
        requested_seats  int NOT NULL,
        notes            text,
        status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
        reviewed_by      uuid REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at      timestamptz,
        rejection_reason text,
        created_at       timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_plan_change_requests_status ON plan_change_requests(status, created_at DESC);

      CREATE TABLE IF NOT EXISTS ai_conversations (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title       text NOT NULL DEFAULT 'New conversation',
        module      text NOT NULL DEFAULT 'command_centre',
        entity_type text,
        entity_id   uuid,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_conversations_user ON ai_conversations(tenant_id, user_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS ai_messages (
        id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        conversation_id   uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        role              text NOT NULL CHECK (role IN ('user','assistant','system')),
        content           text NOT NULL,
        citations         jsonb NOT NULL DEFAULT '[]'::jsonb,
        suggested_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
        model             text,
        tokens_used       int NOT NULL DEFAULT 0,
        created_at        timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_messages_conv ON ai_messages(conversation_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS ai_actions (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        agent_key        text NOT NULL CHECK (agent_key IN ('lead','sales','marketing','support','project','finance','renewal','management','copilot')),
        action_type      text NOT NULL CHECK (action_type IN ('create_task','assign_lead','draft_followup','escalate_ticket','create_campaign_draft','create_renewal_reminder','flag_collection_followup')),
        title            text NOT NULL,
        rationale        text NOT NULL,
        confidence       int NOT NULL DEFAULT 80 CHECK (confidence BETWEEN 0 AND 100),
        source_ref       text,
        entity_type      text,
        entity_id        uuid,
        payload          jsonb NOT NULL DEFAULT '{}'::jsonb,
        status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','executed','rejected','failed')),
        proposed_by      uuid REFERENCES users(id) ON DELETE SET NULL,
        reviewed_by      uuid REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at      timestamptz,
        execution_result jsonb,
        created_at       timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_actions_tenant_status ON ai_actions(tenant_id, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id            uuid REFERENCES users(id) ON DELETE SET NULL,
        feature            text NOT NULL,
        agent_key          text,
        model              text NOT NULL,
        prompt_tokens      int NOT NULL DEFAULT 0,
        completion_tokens  int NOT NULL DEFAULT 0,
        total_tokens       int NOT NULL DEFAULT 0,
        estimated_cost_inr numeric(12,4) NOT NULL DEFAULT 0,
        latency_ms         int NOT NULL DEFAULT 0,
        status             text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','error','quota_blocked')),
        error_message      text,
        created_at         timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_usage_tenant_date ON ai_usage_logs(tenant_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS ai_knowledge_docs (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        title      text NOT NULL,
        category   text NOT NULL DEFAULT 'product' CHECK (category IN ('product','pricing','support','policy','playbook')),
        content    text NOT NULL,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_knowledge_tenant ON ai_knowledge_docs(tenant_id, category, updated_at DESC);

      -- Backfill flo AI permissions onto pre-existing system roles on upgraded external databases
      UPDATE roles
         SET permissions = array_cat(permissions, ARRAY['ai:read','ai:use'])
       WHERE is_system = true
         AND code IN ('sales_rep','sales_manager','sales_director','finance_manager','project_manager','support_agent','marketing_manager','partner_manager','analyst')
         AND NOT ('ai:read' = ANY(permissions));

      UPDATE roles
         SET permissions = array_append(permissions, 'ai:approve')
       WHERE is_system = true
         AND code IN ('sales_manager','sales_director','finance_manager','project_manager','marketing_manager')
         AND NOT ('ai:approve' = ANY(permissions));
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
