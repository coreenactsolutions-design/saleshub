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
  exec?(sql: string): Promise<unknown>;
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
      const normalized = normalizeParams(params);
      if (!normalized && typeof runner.exec === 'function' && text.includes(';')) {
        const results = (await runner.exec(text)) as Array<{
          rows: T[];
          affectedRows?: number;
          fields?: any[];
        }>;
        const last = results[results.length - 1] ?? { rows: [] };
        return {
          rows: last.rows ?? [],
          rowCount: last.affectedRows ?? last.rows?.length ?? 0,
          command: '',
          oid: 0,
          fields: (last.fields ?? []) as any,
        };
      }
      const res = await runner.query<T>(text, normalized);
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
  let requireErr: unknown;
  try {
    // Static CJS require lets Node and bundlers/Vercel NFT resolve @electric-sql/pglite
    // directly to its CommonJS entry (dist/index.cjs) without needing dist/index.js.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@electric-sql/pglite');
    if (mod?.PGlite) return mod.PGlite;
    if (mod?.default?.PGlite) return mod.default.PGlite;
  } catch (err) {
    requireErr = err;
  }
  try {
    const mod = await dynamicImport('@electric-sql/pglite');
    if (mod?.PGlite) return mod.PGlite;
    if (mod?.default?.PGlite) return mod.default.PGlite;
  } catch (importErr) {
    if (requireErr) throw requireErr;
    throw importErr;
  }
  throw requireErr ?? new Error('Unable to load PGlite constructor from @electric-sql/pglite');
}

async function resolvePgliteOptions(): Promise<Record<string, unknown>> {
  const requiredAssets = ['pglite.data', 'pglite.wasm', 'initdb.wasm'] as const;

  // If the binary assets are present next to @electric-sql/pglite's resolved entry,
  // PGlite can load them natively without extra options.
  try {
    const pkgDistDir = path.dirname(require.resolve('@electric-sql/pglite'));
    if (requiredAssets.every((file) => fs.existsSync(path.join(pkgDistDir, file)))) {
      return {};
    }
  } catch {
    // Fall through to check bundled asset directories below.
  }

  // On serverless platforms (e.g. Vercel NFT) where only dist/index.cjs is traced into
  // node_modules, load the pre-bundled WASM and FS data files from dist/db/pglite-assets.
  const candidateDirs = [
    path.resolve(__dirname, 'pglite-assets'),
    path.resolve(__dirname, '../../dist/db/pglite-assets'),
    path.resolve(process.cwd(), 'dist/db/pglite-assets'),
    path.resolve(process.cwd(), 'backend/dist/db/pglite-assets'),
  ];

  for (const dir of candidateDirs) {
    const dataPath = path.join(dir, 'pglite.data');
    const wasmPath = path.join(dir, 'pglite.wasm');
    const initdbPath = path.join(dir, 'initdb.wasm');
    if (fs.existsSync(dataPath) && fs.existsSync(wasmPath) && fs.existsSync(initdbPath)) {
      const wasmBytes = new Uint8Array(fs.readFileSync(wasmPath));
      const initdbBytes = new Uint8Array(fs.readFileSync(initdbPath));
      const dataBytes = new Uint8Array(fs.readFileSync(dataPath));
      const wasmApi = (globalThis as unknown as {
        WebAssembly: { compile(bytes: Uint8Array): Promise<unknown> };
      }).WebAssembly;
      const [pgliteWasmModule, initdbWasmModule] = await Promise.all([
        wasmApi.compile(wasmBytes),
        wasmApi.compile(initdbBytes),
      ]);
      const fsBundle = new Blob([dataBytes]);
      return { pgliteWasmModule, initdbWasmModule, fsBundle };
    }
  }

  return {};
}

function resolvePgliteDataDir(): string | undefined {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
    return undefined;
  }
  const explicit = process.env.PGLITE_DATA_DIR?.trim();
  const candidates = [
    explicit || null,
    process.env.VERCEL ? '/tmp/flo360-pglite' : path.resolve(__dirname, '../../.pglite-data'),
    '/tmp/flo360-pglite',
  ].filter(Boolean) as string[];

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // try next candidate
    }
  }
  return undefined;
}

async function initPglite(): Promise<void> {
  const PGlite = await loadPgliteCtor();
  const baseOptions = await resolvePgliteOptions();
  const dataDir = resolvePgliteDataDir();

  let instance: PGliteLike;
  if (dataDir) {
    try {
      console.log(`[db] booting persistent embedded PGlite database at ${dataDir}`);
      instance = new PGlite({ ...baseOptions, dataDir, relaxedDurability: true });
      await instance.waitReady;
    } catch (err: any) {
      console.warn('[db] persistent PGlite directory unavailable, falling back to in-memory PGlite:', err?.message ?? err);
      instance = new PGlite(baseOptions);
      await instance.waitReady;
    }
  } else {
    console.log('[db] booting in-memory embedded PGlite database');
    instance = new PGlite(baseOptions);
    await instance.waitReady;
  }

  const pgliteExecRunner = {
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      if (!params || params.length === 0) {
        const results = (await instance.exec(text)) as Array<{
          rows: T[];
          affectedRows?: number;
          fields?: any[];
        }>;
        const last = results[results.length - 1] ?? { rows: [] };
        return {
          rows: last.rows ?? [],
          rowCount: last.affectedRows ?? last.rows?.length ?? 0,
          command: '',
          oid: 0,
          fields: (last.fields ?? []) as any,
        };
      }
      return wrapPgliteRunner(instance).query<T>(text, params);
    },
  };

  const check = await instance.query<{ tbl: string | null }>("SELECT to_regclass('public.tenants') AS tbl");
  if (!check.rows[0]?.tbl) {
    await instance.exec(loadSchemaSql());
  } else {
    await applySchemaUpgrades(pgliteExecRunner);
  }

  const count = await instance.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM tenants');
  const seededFresh = (count.rows[0]?.c ?? 0) === 0;
  const { ensureEdgetechTenantSeeded } = await import('./edgetechSchemaAndSeed');
  const { ensureRbacSchemaAndSeed } = await import('./rbacSchema');
  if (seededFresh) {
    const { seedAll } = await import('./seed');
    // One transaction for the whole bootstrap: ~2400 statements without a per-statement commit.
    await instance.transaction(async (tx) => {
      const client = wrapPgliteRunner(tx);
      await seedAll(client, { truncate: false });
      await ensurePricingCatalogSeeded(client);
      await ensureEdgetechTenantSeeded(client);
      await ensureRbacSchemaAndSeed(client);
    });
  } else {
    await instance.transaction(async (tx) => {
      const client = wrapPgliteRunner(tx);
      await ensurePricingCatalogSeeded(client);
      await ensureEdgetechTenantSeeded(client);
      await ensureRbacSchemaAndSeed(client);
    });
  }

  pglite = instance;
  dbMode = 'pglite';
  lastInitError = null;
  console.log('[db] embedded PGlite ready');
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
  const startedAt = Date.now();
  const lap = (label: string) => console.log(`[db] ${label}: ${Date.now() - startedAt} ms`);
  const check = await candidate.query<{ tbl: string | null }>(
    "SELECT to_regclass('public.tenants') AS tbl",
  );
  if (!check.rows[0]?.tbl) {
    console.log('[db] initializing Flo360 schema on external PostgreSQL...');
    await candidate.query(loadSchemaSql());
  }
  lap('schema ready');

  // Everything below runs in ONE transaction: a fresh bootstrap issues ~2700 statements and
  // autocommitting each one (with a WAL flush per statement) is what makes first boot slow.
  const client = await candidate.connect();
  try {
    await client.query('BEGIN');
    if (check.rows[0]?.tbl) {
      await applySchemaUpgrades(client);
    }
    const count = await client.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM tenants');
    if ((count.rows[0]?.c ?? 0) === 0) {
      console.log('[db] seeding initial demo workspaces on external PostgreSQL...');
      const { seedAll } = await import('./seed');
      await seedAll(client, { truncate: false });
    }
    lap('demo seed');
    await ensurePricingCatalogSeeded(client);
    lap('pricing catalog');
    const { ensureEdgetechTenantSeeded } = await import('./edgetechSchemaAndSeed');
    await ensureEdgetechTenantSeeded(client);
    lap('edgetech seed');
    const { ensureRbacSchemaAndSeed } = await import('./rbacSchema');
    await ensureRbacSchemaAndSeed(client);
    lap('rbac seed');
    await client.query('COMMIT');
    lap('commit');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function ensurePricingCatalogSeeded(
  candidate: { query: (sql: string, params?: any[]) => Promise<any> },
): Promise<void> {
  const { DEFAULT_SAAS_PLANS, DEFAULT_SAAS_ADDONS } = await import('../core/plans');
  for (const plan of DEFAULT_SAAS_PLANS) {
    await candidate.query(
      `INSERT INTO saas_plans
         (code, name, short_name, tagline, badge_text, is_popular, is_custom, currency,
          annual_price_per_user, monthly_price_per_user, annual_total_per_user,
          default_seats, max_users, trial_days, modules, features, feature_flags,
          ai_tier, ai_monthly_credits, ai_monthly_token_limit, ai_agents_enabled,
          cta_label, sort_order, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20,$21,$22,$23,$24)
       ON CONFLICT (code) DO NOTHING`,
      [
        plan.code,
        plan.name,
        plan.shortName,
        plan.tagline,
        plan.badgeText,
        plan.isPopular,
        plan.isCustom,
        plan.currency,
        plan.annualPricePerUser,
        plan.monthlyPricePerUser,
        plan.annualTotalPerUser,
        plan.seats,
        plan.maxUsers,
        plan.trialDays,
        plan.modules,
        plan.features,
        JSON.stringify(plan.featureFlags),
        plan.aiTier,
        plan.aiMonthlyCredits,
        plan.aiMonthlyTokenLimit,
        plan.aiAgentsEnabled,
        plan.ctaLabel,
        plan.sortOrder,
        plan.isActive,
      ],
    );
  }
  for (const addon of DEFAULT_SAAS_ADDONS) {
    await candidate.query(
      `INSERT INTO saas_addons (code, name, price_label, billing_type, description, sort_order, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (code) DO NOTHING`,
      [
        addon.code,
        addon.name,
        addon.priceLabel,
        addon.billingType,
        addon.description,
        addon.sortOrder,
        addon.isActive,
      ],
    );
  }
}

/**
 * Bump this string whenever DDL is added/changed inside applySchemaUpgrades. The block below is
 * skipped once this version has been applied, so every boot does not re-run ~2000 lines of DDL.
 */
const SCHEMA_UPGRADE_VERSION = '2026-12-24.1';

export async function applySchemaUpgrades(candidate: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<void> {
  await candidate.query(
    `CREATE TABLE IF NOT EXISTS app_meta (key text PRIMARY KEY, value text, updated_at timestamptz NOT NULL DEFAULT now())`,
  );
  const applied = await candidate.query(`SELECT value FROM app_meta WHERE key = 'schema_upgrade_version'`);
  if (applied?.rows?.[0]?.value === SCHEMA_UPGRADE_VERSION) return;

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

      -- Expand activities table for Consolidated Tasks, Activities & Lead Allocation module
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS code text;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS channel text DEFAULT 'phone';
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'outgoing';
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS duration_mins int DEFAULT 0;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS outcome text;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS disposition text;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS next_action text;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS next_follow_up_at timestamptz;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'tenant';
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS location text;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS meeting_url text;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS project_id uuid;
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id);
      ALTER TABLE activities ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
      ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_type_check;
      ALTER TABLE activities ADD CONSTRAINT activities_type_check CHECK (type IN ('task','call','meeting','email','whatsapp','demo','site_visit','follow_up','note','document_shared','system_event'));
      ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_priority_check;
      ALTER TABLE activities ADD CONSTRAINT activities_priority_check CHECK (priority IN ('low','medium','high','urgent'));
      CREATE INDEX IF NOT EXISTS idx_activities_lead ON activities(tenant_id, lead_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_activities_account ON activities(tenant_id, account_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_activities_due ON activities(tenant_id, due_at);

      CREATE TABLE IF NOT EXISTS task_recurrence_rules (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        title text NOT NULL, description text,
        category text NOT NULL DEFAULT 'sales', task_type text DEFAULT 'follow_up',
        priority text NOT NULL DEFAULT 'normal', frequency text NOT NULL DEFAULT 'weekly',
        interval_count int NOT NULL DEFAULT 1, day_of_week int, day_of_month int,
        timezone text NOT NULL DEFAULT 'Asia/Kolkata',
        owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
        reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
        estimated_hours numeric(8,2) DEFAULT 1,
        checklist_template jsonb NOT NULL DEFAULT '[]'::jsonb,
        lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
        account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
        opportunity_id uuid REFERENCES opportunities(id) ON DELETE SET NULL,
        project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
        ticket_id uuid REFERENCES tickets(id) ON DELETE SET NULL,
        next_run_at timestamptz NOT NULL DEFAULT now(), last_run_at timestamptz,
        is_active boolean NOT NULL DEFAULT true,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        code text NOT NULL, title text NOT NULL, description text,
        category text NOT NULL DEFAULT 'sales', task_type text DEFAULT 'general',
        priority text NOT NULL DEFAULT 'normal', status text NOT NULL DEFAULT 'open',
        start_date timestamptz, due_date timestamptz, completed_at timestamptz, cancelled_at timestamptz,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
        reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
        estimated_hours numeric(8,2) DEFAULT 0, actual_hours numeric(8,2) DEFAULT 0,
        progress_pct int NOT NULL DEFAULT 0, completion_notes text, outcome text,
        is_template boolean NOT NULL DEFAULT false,
        recurrence_rule_id uuid REFERENCES task_recurrence_rules(id) ON DELETE SET NULL,
        source_activity_id uuid REFERENCES activities(id) ON DELETE SET NULL,
        lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
        account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
        opportunity_id uuid REFERENCES opportunities(id) ON DELETE SET NULL,
        project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
        ticket_id uuid REFERENCES tickets(id) ON DELETE SET NULL,
        escalated_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, code)
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_tenant_status_due ON tasks(tenant_id, status, due_date);
      CREATE INDEX IF NOT EXISTS idx_tasks_tenant_owner ON tasks(tenant_id, owner_id, status);
      CREATE TABLE IF NOT EXISTS task_assignees (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role text NOT NULL DEFAULT 'assignee',
        assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
        assigned_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (task_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS task_checklists (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        title text NOT NULL, is_done boolean NOT NULL DEFAULT false,
        assignee_id uuid REFERENCES users(id) ON DELETE SET NULL,
        due_date timestamptz, sort_order int NOT NULL DEFAULT 0,
        completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS task_comments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        author_id uuid REFERENCES users(id) ON DELETE SET NULL,
        author_name text NOT NULL, body text NOT NULL,
        is_internal boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS task_attachments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        file_name text NOT NULL, file_url text NOT NULL, mime_type text, size_kb int DEFAULT 0,
        uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS task_dependencies (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        predecessor_task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        dependency_type text NOT NULL DEFAULT 'finish_to_start',
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (task_id, predecessor_task_id)
      );
      CREATE TABLE IF NOT EXISTS task_status_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        from_status text, to_status text NOT NULL,
        changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
        changed_by_name text, note text, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS task_reminders (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        user_id uuid REFERENCES users(id) ON DELETE CASCADE,
        remind_at timestamptz NOT NULL, channel text NOT NULL DEFAULT 'in_app',
        escalation_level int NOT NULL DEFAULT 0, sent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS activity_participants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
        name text NOT NULL, email text, role text NOT NULL DEFAULT 'attendee',
        rsvp_status text NOT NULL DEFAULT 'accepted', created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS activity_attachments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        file_name text NOT NULL, file_url text NOT NULL, mime_type text, size_kb int DEFAULT 0,
        uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS activity_links (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        entity_type text NOT NULL, entity_id uuid NOT NULL, entity_label text,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (activity_id, entity_type, entity_id)
      );
      CREATE TABLE IF NOT EXISTS activity_comments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        author_id uuid REFERENCES users(id) ON DELETE SET NULL,
        author_name text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS activity_outcomes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        outcome text NOT NULL, disposition text, sentiment text,
        next_action text, follow_up_date timestamptz,
        recorded_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS lead_allocation_rules (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        name text NOT NULL, description text, priority int NOT NULL DEFAULT 100,
        is_active boolean NOT NULL DEFAULT true, allocation_method text NOT NULL DEFAULT 'round_robin',
        match_sources text[] NOT NULL DEFAULT '{}', match_products text[] NOT NULL DEFAULT '{}',
        match_territories text[] NOT NULL DEFAULT '{}', match_industries text[] NOT NULL DEFAULT '{}',
        match_teams text[] NOT NULL DEFAULT '{}', required_skills text[] NOT NULL DEFAULT '{}',
        assignee_ids uuid[] NOT NULL DEFAULT '{}', working_hours_only boolean NOT NULL DEFAULT false,
        respect_capacity boolean NOT NULL DEFAULT true, create_followup_task boolean NOT NULL DEFAULT true,
        followup_sla_hours int NOT NULL DEFAULT 24, rr_cursor int NOT NULL DEFAULT 0,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS lead_allocation_weights (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        weight int NOT NULL DEFAULT 10, max_active_leads int NOT NULL DEFAULT 30,
        is_available boolean NOT NULL DEFAULT true, skills text[] NOT NULL DEFAULT '{}',
        territories text[] NOT NULL DEFAULT '{}', team text,
        working_hours_start text NOT NULL DEFAULT '09:00', working_hours_end text NOT NULL DEFAULT '18:30',
        updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (tenant_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS lead_allocation_batches (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        code text NOT NULL, operation text NOT NULL, method text NOT NULL DEFAULT 'manual',
        idempotency_key text, filter_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
        reason text, reassign_open_tasks boolean NOT NULL DEFAULT false,
        total_count int NOT NULL DEFAULT 0, success_count int NOT NULL DEFAULT 0,
        failed_count int NOT NULL DEFAULT 0, skipped_count int NOT NULL DEFAULT 0,
        status text NOT NULL DEFAULT 'completed',
        created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_by_name text,
        created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
        UNIQUE (tenant_id, code)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_alloc_batches_idem ON lead_allocation_batches(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
      CREATE TABLE IF NOT EXISTS lead_allocation_batch_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        batch_id uuid NOT NULL REFERENCES lead_allocation_batches(id) ON DELETE CASCADE,
        lead_id uuid REFERENCES leads(id) ON DELETE SET NULL, lead_code text, lead_subject text,
        from_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
        to_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
        status text NOT NULL, reason text, tasks_reassigned int NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS lead_assignments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        lead_id uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        previous_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
        assigned_by uuid REFERENCES users(id) ON DELETE SET NULL, assigned_by_name text,
        assignment_type text NOT NULL DEFAULT 'manual',
        rule_id uuid REFERENCES lead_allocation_rules(id) ON DELETE SET NULL,
        batch_id uuid REFERENCES lead_allocation_batches(id) ON DELETE SET NULL,
        reason text, notes text, follow_up_deadline timestamptz,
        is_current boolean NOT NULL DEFAULT true, assigned_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS lead_transfer_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        code text NOT NULL, lead_id uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        from_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
        to_owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        requested_by uuid REFERENCES users(id) ON DELETE SET NULL, requested_by_name text,
        reason text NOT NULL, notes text, reassign_open_tasks boolean NOT NULL DEFAULT true,
        tasks_reassigned int NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'executed',
        approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
        approved_at timestamptz, executed_at timestamptz,
        rollback_of_id uuid REFERENCES lead_transfer_requests(id) ON DELETE SET NULL,
        batch_id uuid REFERENCES lead_allocation_batches(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (tenant_id, code)
      );
      CREATE TABLE IF NOT EXISTS lead_ownership_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        lead_id uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        from_owner_id uuid REFERENCES users(id) ON DELETE SET NULL, from_owner_name text,
        to_owner_id uuid REFERENCES users(id) ON DELETE SET NULL, to_owner_name text,
        action text NOT NULL, method text, reason text, notes text,
        actor_id uuid REFERENCES users(id) ON DELETE SET NULL, actor_name text,
        batch_id uuid REFERENCES lead_allocation_batches(id) ON DELETE SET NULL,
        transfer_id uuid REFERENCES lead_transfer_requests(id) ON DELETE SET NULL,
        tasks_reassigned int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS lead_allocation_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
        rule_id uuid REFERENCES lead_allocation_rules(id) ON DELETE SET NULL,
        batch_id uuid REFERENCES lead_allocation_batches(id) ON DELETE SET NULL,
        event_type text NOT NULL, outcome text NOT NULL DEFAULT 'ok',
        actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
        details jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS productivity_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
        timezone text NOT NULL DEFAULT 'Asia/Kolkata',
        reassign_open_tasks_policy text NOT NULL DEFAULT 'optional',
        require_transfer_approval boolean NOT NULL DEFAULT false,
        allow_rep_single_assign boolean NOT NULL DEFAULT true,
        neglected_lead_days int NOT NULL DEFAULT 5,
        overdue_escalation_hours int NOT NULL DEFAULT 24,
        outlook_sync_config jsonb NOT NULL DEFAULT '{"enabled":false,"provider":"microsoft_365","sync_direction":"two_way","calendar_name":"FLO360 CRM","last_synced_at":null}'::jsonb,
        notification_prefs jsonb NOT NULL DEFAULT '{"task_assigned":["in_app","email"],"task_overdue":["in_app","email"],"lead_assigned":["in_app","whatsapp"],"lead_transferred":["in_app","email"],"meeting_reminder":["in_app"],"escalation":["in_app","email"]}'::jsonb,
        updated_by uuid REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS productivity_automation_runs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        workflow_id uuid REFERENCES workflows(id) ON DELETE SET NULL,
        trigger_key text NOT NULL, idempotency_key text,
        entity_type text, entity_id uuid, status text NOT NULL DEFAULT 'executed',
        result_summary text, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_prod_auto_runs_idem ON productivity_automation_runs(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

      -- Backfill task & lead allocation permissions onto pre-existing system roles
      UPDATE roles
         SET permissions = array_cat(permissions, ARRAY['tasks:read','tasks:write','tasks:assign'])
       WHERE is_system = true
         AND code IN ('sales_rep','finance_manager','project_manager','support_agent','marketing_manager','partner_manager')
         AND NOT ('tasks:read' = ANY(permissions));

      UPDATE roles
         SET permissions = array_cat(permissions, ARRAY['tasks:*','leads:*'])
       WHERE is_system = true
         AND code IN ('sales_manager','sales_director')
         AND NOT ('tasks:*' = ANY(permissions));

      UPDATE roles
         SET permissions = array_cat(permissions, ARRAY['tasks:read','tasks:view_all','activities:read'])
       WHERE is_system = true
         AND code = 'analyst'
         AND NOT ('tasks:read' = ANY(permissions));

      UPDATE roles
         SET permissions = array_append(permissions, 'tasks:view_team')
       WHERE is_system = true
         AND code IN ('project_manager','marketing_manager')
         AND NOT ('tasks:view_team' = ANY(permissions));

      -- Flo360 Consolidated AI Intelligence & Work Management upgrades
      ALTER TABLE tasks ADD COLUMN IF NOT EXISTS source_origin text NOT NULL DEFAULT 'user';
      ALTER TABLE tasks ADD COLUMN IF NOT EXISTS ai_recommendation_id uuid;
      ALTER TABLE ai_actions DROP CONSTRAINT IF EXISTS ai_actions_agent_key_check;
      ALTER TABLE ai_actions ADD CONSTRAINT ai_actions_agent_key_check CHECK (agent_key IN ('lead','sales','task','customer','marketing','support','project','finance','renewal','management','copilot'));

      CREATE TABLE IF NOT EXISTS ai_recommendations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        assigned_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        module text NOT NULL,
        recommendation_type text NOT NULL,
        priority text NOT NULL DEFAULT 'medium',
        title text NOT NULL,
        summary text NOT NULL,
        rationale text NOT NULL,
        suggested_action text NOT NULL,
        source_type text NOT NULL DEFAULT 'crm_context',
        source_ref text,
        source_record_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
        entity_type text,
        entity_id uuid,
        entity_label text,
        confidence int NOT NULL DEFAULT 82,
        status text NOT NULL DEFAULT 'pending',
        snooze_until timestamptz,
        expires_at timestamptz,
        dedupe_key text NOT NULL,
        linked_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
        action_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
        decided_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_ai_rec_tenant_user_status ON ai_recommendations(tenant_id, assigned_user_id, status, priority);
      CREATE INDEX IF NOT EXISTS idx_ai_rec_tenant_dedupe ON ai_recommendations(tenant_id, dedupe_key);
      CREATE INDEX IF NOT EXISTS idx_ai_rec_entity ON ai_recommendations(tenant_id, entity_type, entity_id);

      CREATE TABLE IF NOT EXISTS ai_timeline_analysis (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        entity_type text NOT NULL,
        entity_id uuid NOT NULL,
        customer_intent text NOT NULL DEFAULT 'evaluating',
        sentiment text NOT NULL DEFAULT 'neutral',
        summary text NOT NULL,
        requirements jsonb NOT NULL DEFAULT '[]'::jsonb,
        commercials jsonb NOT NULL DEFAULT '{}'::jsonb,
        stakeholders jsonb NOT NULL DEFAULT '[]'::jsonb,
        objections jsonb NOT NULL DEFAULT '[]'::jsonb,
        commitments jsonb NOT NULL DEFAULT '[]'::jsonb,
        risks jsonb NOT NULL DEFAULT '[]'::jsonb,
        contradictions jsonb NOT NULL DEFAULT '[]'::jsonb,
        epistemic_breakdown jsonb NOT NULL DEFAULT '{"facts":[],"customer_statements":[],"estimates":[],"assumptions":[],"unknowns":[]}'::jsonb,
        recommended_next_action text,
        source_event_count int NOT NULL DEFAULT 0,
        source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
        analyzed_by_model text NOT NULL DEFAULT 'flo-heuristic-v1',
        analyzed_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, entity_type, entity_id)
      );

      CREATE TABLE IF NOT EXISTS ai_customer_insights (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        health_score int NOT NULL DEFAULT 70,
        satisfaction_tier text NOT NULL DEFAULT 'stable',
        sentiment text NOT NULL DEFAULT 'neutral',
        renewal_risk text NOT NULL DEFAULT 'low',
        commercial_footprint jsonb NOT NULL DEFAULT '{}'::jsonb,
        cross_sell_opportunities jsonb NOT NULL DEFAULT '[]'::jsonb,
        key_risks jsonb NOT NULL DEFAULT '[]'::jsonb,
        recommended_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
        summary text NOT NULL,
        methodology jsonb NOT NULL DEFAULT '[]'::jsonb,
        source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
        computed_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, account_id)
      );

      CREATE TABLE IF NOT EXISTS ai_extracted_commitments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        entity_type text NOT NULL,
        entity_id uuid NOT NULL,
        entity_label text,
        owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
        committed_by text NOT NULL DEFAULT 'customer',
        commitment_type text NOT NULL DEFAULT 'response',
        description text NOT NULL,
        due_date timestamptz,
        status text NOT NULL DEFAULT 'open',
        source_type text NOT NULL DEFAULT 'activity',
        source_id uuid,
        source_snippet text,
        dedupe_hash text NOT NULL,
        confidence int NOT NULL DEFAULT 80,
        detected_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, dedupe_hash)
      );

      CREATE TABLE IF NOT EXISTS ai_lead_scores (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        lead_id uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        lead_score int NOT NULL DEFAULT 50,
        conversion_probability int NOT NULL DEFAULT 35,
        qualification_completeness int NOT NULL DEFAULT 40,
        buying_intent text NOT NULL DEFAULT 'evaluating',
        requirement_summary text,
        decision_maker_info text,
        budget_status text,
        competitor_info text,
        recommended_next_action text,
        methodology jsonb NOT NULL DEFAULT '[]'::jsonb,
        signals jsonb NOT NULL DEFAULT '[]'::jsonb,
        missing_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
        is_duplicate boolean NOT NULL DEFAULT false,
        source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
        computed_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, lead_id)
      );

      CREATE TABLE IF NOT EXISTS ai_opportunity_predictions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
        win_probability int NOT NULL DEFAULT 40,
        deal_health text NOT NULL DEFAULT 'healthy',
        commercial_risk text NOT NULL DEFAULT 'low',
        expected_closure_risk text,
        stakeholder_engagement text,
        budget_negotiation_status text,
        competitor_positioning text,
        recommended_next_action text,
        methodology jsonb NOT NULL DEFAULT '[]'::jsonb,
        risk_factors jsonb NOT NULL DEFAULT '[]'::jsonb,
        positive_signals jsonb NOT NULL DEFAULT '[]'::jsonb,
        source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
        computed_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, opportunity_id)
      );

      CREATE TABLE IF NOT EXISTS ai_recommendation_feedback (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        recommendation_id uuid NOT NULL REFERENCES ai_recommendations(id) ON DELETE CASCADE,
        user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        decision text NOT NULL,
        rating int,
        correction_notes text,
        modified_payload jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS ai_agent_execution_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        agent_key text NOT NULL,
        user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        trigger_source text NOT NULL DEFAULT 'manual',
        status text NOT NULL DEFAULT 'ok',
        focus_prompt text,
        summary text,
        actions_proposed int NOT NULL DEFAULT 0,
        actions_executed int NOT NULL DEFAULT 0,
        findings_count int NOT NULL DEFAULT 0,
        source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
        model text,
        tokens_used int NOT NULL DEFAULT 0,
        latency_ms int NOT NULL DEFAULT 0,
        error_message text,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS ai_analysis_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        entity_type text NOT NULL,
        entity_id uuid,
        analysis_type text NOT NULL,
        trigger_event text NOT NULL DEFAULT 'manual',
        triggered_by uuid REFERENCES users(id) ON DELETE SET NULL,
        summary text NOT NULL,
        snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
        source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
        model text,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      -- Flo360 Global User Profile, Sessions, Security, Work Info & Integrations
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS address text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth date;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_method text NOT NULL DEFAULT 'email';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_backup_codes_hash jsonb NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_email text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_phone text;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version int NOT NULL DEFAULT 1;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

      ALTER TABLE tenant_users ADD COLUMN IF NOT EXISTS employee_code text;
      ALTER TABLE tenant_users ADD COLUMN IF NOT EXISTS department text;
      ALTER TABLE tenant_users ADD COLUMN IF NOT EXISTS reporting_manager_id uuid REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE tenant_users ADD COLUMN IF NOT EXISTS joining_date date;
      ALTER TABLE tenant_users ADD COLUMN IF NOT EXISTS employment_status text NOT NULL DEFAULT 'active';

      CREATE TABLE IF NOT EXISTS user_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tenant_id uuid REFERENCES tenants(id) ON DELETE SET NULL,
        device_name text NOT NULL DEFAULT 'Web Browser',
        browser text,
        os text,
        user_agent text,
        ip_address text,
        refresh_token_hash text,
        prev_refresh_token_hash text,
        refresh_rotated_at timestamptz,
        token_version int NOT NULL DEFAULT 1,
        is_revoked boolean NOT NULL DEFAULT false,
        revoked_at timestamptz,
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS refresh_token_hash text;
      ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS prev_refresh_token_hash text;
      ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS refresh_rotated_at timestamptz;
      ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS token_version int NOT NULL DEFAULT 1;
      CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, is_revoked, last_seen_at DESC);
      CREATE INDEX IF NOT EXISTS idx_user_sessions_refresh_hash ON user_sessions(refresh_token_hash) WHERE refresh_token_hash IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_user_sessions_prev_refresh_hash ON user_sessions(prev_refresh_token_hash) WHERE prev_refresh_token_hash IS NOT NULL;

      CREATE TABLE IF NOT EXISTS user_api_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name text NOT NULL,
        token_prefix text NOT NULL,
        token_hash text NOT NULL,
        scopes text[] NOT NULL DEFAULT '{}',
        last_used_at timestamptz,
        expires_at timestamptz,
        revoked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_user_api_tokens_user ON user_api_tokens(tenant_id, user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS user_connected_apps (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider text NOT NULL,
        account_hint text,
        status text NOT NULL DEFAULT 'disconnected',
        scopes text[] NOT NULL DEFAULT '{}',
        config jsonb NOT NULL DEFAULT '{}'::jsonb,
        last_synced_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, user_id, provider)
      );

      CREATE TABLE IF NOT EXISTS user_support_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        subject text NOT NULL,
        category text NOT NULL DEFAULT 'account',
        priority text NOT NULL DEFAULT 'normal',
        description text NOT NULL,
        status text NOT NULL DEFAULT 'open',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_user_support_requests_user ON user_support_requests(tenant_id, user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash  text NOT NULL,
        expires_at  timestamptz NOT NULL,
        used_at     timestamptz,
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id, expires_at DESC);

      CREATE TABLE IF NOT EXISTS mfa_email_codes (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_hash   text NOT NULL,
        attempts    int NOT NULL DEFAULT 0,
        expires_at  timestamptz NOT NULL,
        used_at     timestamptz,
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE mfa_email_codes ADD COLUMN IF NOT EXISTS attempts int NOT NULL DEFAULT 0;
      CREATE INDEX IF NOT EXISTS idx_mfa_email_codes_user ON mfa_email_codes(user_id, expires_at DESC);

      UPDATE tenants
         SET settings = COALESCE(settings, '{}'::jsonb) || '{"logo_url":"/assets/aistudio/coreenact-logo_bfc38e0e.png"}'::jsonb
       WHERE (settings->>'logo_url') IS NULL
         AND COALESCE(settings->>'hide_company_logo', 'false') <> 'true';

      -- Quotation & Invoice Edit / Reverse / Delete approval workflow upgrades
      ALTER TABLE quotations DROP CONSTRAINT IF EXISTS quotations_status_check;
      ALTER TABLE quotations ADD CONSTRAINT quotations_status_check
        CHECK (status IN ('draft','sent','approved','rejected','expired','accepted','reversed'));

      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS action_type text NOT NULL DEFAULT 'approve';
      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS level int NOT NULL DEFAULT 1;
      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS total_levels int NOT NULL DEFAULT 1;
      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS escalate_after timestamptz;
      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS escalated_at timestamptz;
      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS delegated_from uuid REFERENCES users(id);
      ALTER TABLE approvals ADD COLUMN IF NOT EXISTS rule_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE approvals DROP CONSTRAINT IF EXISTS approvals_action_type_check;
      ALTER TABLE approvals ADD CONSTRAINT approvals_action_type_check
        CHECK (action_type IN ('approve','edit','reverse','delete'));

      -- Partial credit notes & payment reversal schema upgrades
      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS parent_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL;
      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS adjustment_type text;
      ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_adjustment_type_check;
      ALTER TABLE invoices ADD CONSTRAINT invoices_adjustment_type_check
        CHECK (adjustment_type IS NULL OR adjustment_type IN ('full_reversal','partial_return','price_adjustment','discount_adjustment'));
      CREATE INDEX IF NOT EXISTS idx_invoices_parent ON invoices(tenant_id, parent_invoice_id);

      ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
      ALTER TABLE payments ADD CONSTRAINT payments_status_check
        CHECK (status IN ('received','cleared','bounced','reversed'));

      UPDATE roles
         SET permissions = array_append(permissions, 'quotations:reverse')
       WHERE is_system = true
         AND code IN ('sales_manager', 'sales_director')
         AND NOT ('quotations:reverse' = ANY(permissions));

      UPDATE roles
         SET permissions = array_append(permissions, 'quotations:delete')
       WHERE is_system = true
         AND code IN ('sales_manager', 'sales_director')
         AND NOT ('quotations:delete' = ANY(permissions));

      UPDATE roles
         SET permissions = array_append(permissions, 'opportunities:reopen')
       WHERE is_system = true
         AND code IN ('sales_manager', 'sales_director')
         AND NOT ('opportunities:reopen' = ANY(permissions));

      UPDATE roles
         SET permissions = array_append(permissions, 'opportunities:delete')
       WHERE is_system = true
         AND code IN ('sales_manager', 'sales_director')
         AND NOT ('opportunities:delete' = ANY(permissions));

      UPDATE roles
         SET permissions = array_remove(permissions, 'opportunities:*')
       WHERE is_system = true
         AND code = 'sales_rep'
         AND 'opportunities:*' = ANY(permissions);

      UPDATE roles
         SET permissions = array_append(permissions, 'opportunities:read')
       WHERE is_system = true
         AND code = 'sales_rep'
         AND NOT ('opportunities:read' = ANY(permissions));

      UPDATE roles
         SET permissions = array_append(permissions, 'opportunities:write')
       WHERE is_system = true
         AND code = 'sales_rep'
         AND NOT ('opportunities:write' = ANY(permissions));

      -- Integration Hub: Google Sheets Two-Way Synchronization tables
      CREATE TABLE IF NOT EXISTS google_connections (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        google_email text NOT NULL,
        google_name text,
        google_sub text,
        avatar_url text,
        scopes text[] NOT NULL DEFAULT '{}',
        encrypted_access_token text,
        encrypted_refresh_token text,
        token_iv text,
        token_tag text,
        token_expires_at timestamptz,
        status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','pending_auth','expired','revoked','disconnected')),
        is_primary boolean NOT NULL DEFAULT true,
        last_synced_at timestamptz,
        last_verified_at timestamptz,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, google_email)
      );
      ALTER TABLE google_connections DROP CONSTRAINT IF EXISTS google_connections_status_check;
      ALTER TABLE google_connections ADD CONSTRAINT google_connections_status_check
        CHECK (status IN ('connected','pending_auth','expired','revoked','disconnected'));
      CREATE INDEX IF NOT EXISTS idx_google_connections_tenant ON google_connections(tenant_id, status, updated_at DESC);

      CREATE TABLE IF NOT EXISTS google_spreadsheets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        connection_id uuid REFERENCES google_connections(id) ON DELETE SET NULL,
        spreadsheet_id text NOT NULL,
        title text NOT NULL,
        url text,
        owner_email text,
        drive_modified_at timestamptz,
        is_pinned boolean NOT NULL DEFAULT false,
        status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived','disconnected')),
        last_synced_at timestamptz,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, spreadsheet_id)
      );
      CREATE INDEX IF NOT EXISTS idx_google_spreadsheets_tenant ON google_spreadsheets(tenant_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS google_worksheets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        spreadsheet_ref_id uuid REFERENCES google_spreadsheets(id) ON DELETE CASCADE,
        spreadsheet_id text NOT NULL,
        sheet_id int NOT NULL DEFAULT 0,
        title text NOT NULL,
        row_count int NOT NULL DEFAULT 0,
        column_count int NOT NULL DEFAULT 0,
        headers jsonb NOT NULL DEFAULT '[]'::jsonb,
        last_fetched_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, spreadsheet_id, title)
      );
      CREATE INDEX IF NOT EXISTS idx_google_worksheets_sheet ON google_worksheets(tenant_id, spreadsheet_id);

      CREATE TABLE IF NOT EXISTS google_sync_configurations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        name text NOT NULL,
        connection_id uuid REFERENCES google_connections(id) ON DELETE SET NULL,
        spreadsheet_id text NOT NULL,
        spreadsheet_title text NOT NULL,
        worksheet_title text NOT NULL,
        entity_type text NOT NULL,
        direction text NOT NULL DEFAULT 'two_way' CHECK (direction IN ('import','export','two_way')),
        execution_mode text NOT NULL DEFAULT 'manual' CHECK (execution_mode IN ('manual','scheduled')),
        approval_policy text NOT NULL DEFAULT 'updates_and_sensitive'
          CHECK (approval_policy IN ('always_require','updates_and_sensitive','sensitive_only','auto_low_risk')),
        conflict_policy text NOT NULL DEFAULT 'field_level'
          CHECK (conflict_policy IN ('flo360_wins','sheets_wins','field_level','manual')),
        match_keys text[] NOT NULL DEFAULT ARRAY['code','email'],
        allow_deletions boolean NOT NULL DEFAULT false,
        include_restricted_fields boolean NOT NULL DEFAULT false,
        filter_config jsonb NOT NULL DEFAULT '{}'::jsonb,
        checkpoint_token text,
        last_sync_cursor jsonb NOT NULL DEFAULT '{}'::jsonb,
        last_synced_at timestamptz,
        status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','disabled')),
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_google_sync_configs_tenant ON google_sync_configurations(tenant_id, entity_type, status);

      CREATE TABLE IF NOT EXISTS google_field_mappings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        configuration_id uuid NOT NULL REFERENCES google_sync_configurations(id) ON DELETE CASCADE,
        entity_type text NOT NULL,
        sheet_column text NOT NULL,
        flo360_field text NOT NULL,
        field_label text,
        data_type text NOT NULL DEFAULT 'string',
        is_required boolean NOT NULL DEFAULT false,
        is_sensitive boolean NOT NULL DEFAULT false,
        is_key_field boolean NOT NULL DEFAULT false,
        sync_direction text NOT NULL DEFAULT 'two_way' CHECK (sync_direction IN ('import','export','two_way')),
        source_of_truth text NOT NULL DEFAULT 'configurable' CHECK (source_of_truth IN ('flo360','sheets','configurable')),
        default_value text,
        transform_rule text,
        column_order int NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (configuration_id, flo360_field)
      );
      CREATE INDEX IF NOT EXISTS idx_google_field_mappings_cfg ON google_field_mappings(tenant_id, configuration_id, column_order);

      CREATE TABLE IF NOT EXISTS google_sync_schedules (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        configuration_id uuid NOT NULL REFERENCES google_sync_configurations(id) ON DELETE CASCADE,
        direction text NOT NULL DEFAULT 'two_way' CHECK (direction IN ('import','export','two_way')),
        frequency text NOT NULL DEFAULT 'daily' CHECK (frequency IN ('manual','hourly','daily','weekly','custom')),
        cron_expression text,
        interval_minutes int NOT NULL DEFAULT 1440,
        timezone text NOT NULL DEFAULT 'Asia/Kolkata',
        status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','disabled')),
        notify_on_failure boolean NOT NULL DEFAULT true,
        notify_emails text[] NOT NULL DEFAULT '{}',
        last_run_at timestamptz,
        last_run_status text,
        next_run_at timestamptz,
        consecutive_failures int NOT NULL DEFAULT 0,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_google_sync_schedules_due ON google_sync_schedules(status, next_run_at);
      CREATE INDEX IF NOT EXISTS idx_google_sync_schedules_tenant ON google_sync_schedules(tenant_id, configuration_id);

      CREATE TABLE IF NOT EXISTS google_sync_jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        code text NOT NULL,
        configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
        schedule_id uuid REFERENCES google_sync_schedules(id) ON DELETE SET NULL,
        connection_id uuid REFERENCES google_connections(id) ON DELETE SET NULL,
        job_type text NOT NULL CHECK (job_type IN ('import','export','two_way','retry','rollback')),
        direction text NOT NULL CHECK (direction IN ('import','export','two_way')),
        entity_type text NOT NULL,
        spreadsheet_id text NOT NULL,
        spreadsheet_title text,
        worksheet_title text NOT NULL,
        trigger_source text NOT NULL DEFAULT 'manual' CHECK (trigger_source IN ('manual','scheduled','approval','retry','rollback')),
        idempotency_key text,
        correlation_id text NOT NULL,
        status text NOT NULL DEFAULT 'preview'
          CHECK (status IN ('preview','pending_approval','queued','running','completed','partial','failed','cancelled','rolled_back')),
        total_rows int NOT NULL DEFAULT 0,
        created_count int NOT NULL DEFAULT 0,
        updated_count int NOT NULL DEFAULT 0,
        skipped_count int NOT NULL DEFAULT 0,
        rejected_count int NOT NULL DEFAULT 0,
        pending_approval_count int NOT NULL DEFAULT 0,
        conflict_count int NOT NULL DEFAULT 0,
        exported_count int NOT NULL DEFAULT 0,
        summary jsonb NOT NULL DEFAULT '{}'::jsonb,
        checkpoint_before jsonb NOT NULL DEFAULT '{}'::jsonb,
        checkpoint_after jsonb NOT NULL DEFAULT '{}'::jsonb,
        initiated_by uuid REFERENCES users(id) ON DELETE SET NULL,
        initiated_by_name text,
        started_at timestamptz,
        completed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, code)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_google_sync_jobs_idem ON google_sync_jobs(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_google_sync_jobs_tenant ON google_sync_jobs(tenant_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS google_sync_records (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        job_id uuid NOT NULL REFERENCES google_sync_jobs(id) ON DELETE CASCADE,
        configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
        entity_type text NOT NULL,
        direction text NOT NULL CHECK (direction IN ('import','export','two_way')),
        row_number int,
        external_row_key text,
        flo360_record_id uuid,
        flo360_record_code text,
        action text NOT NULL CHECK (action IN ('create','update','export','skip','reject','conflict','delete','pending_approval')),
        status text NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending','applied','skipped','rejected','failed','pending_approval','conflict','rolled_back')),
        before_snapshot jsonb,
        after_snapshot jsonb,
        sheet_row_data jsonb,
        validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
        error_message text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_google_sync_records_job ON google_sync_records(tenant_id, job_id, status);

      CREATE TABLE IF NOT EXISTS google_external_record_mappings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
        entity_type text NOT NULL,
        flo360_record_id uuid NOT NULL,
        flo360_record_code text,
        spreadsheet_id text NOT NULL,
        worksheet_title text NOT NULL,
        external_row_key text NOT NULL,
        sheet_row_number int,
        last_flo360_hash text,
        last_sheet_hash text,
        last_synced_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
        last_flo360_updated_at timestamptz,
        last_sheet_updated_at timestamptz,
        last_synced_at timestamptz NOT NULL DEFAULT now(),
        is_deleted boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, entity_type, flo360_record_id, spreadsheet_id, worksheet_title)
      );
      CREATE INDEX IF NOT EXISTS idx_google_ext_map_lookup ON google_external_record_mappings(tenant_id, spreadsheet_id, worksheet_title, entity_type);

      CREATE TABLE IF NOT EXISTS google_sync_approvals (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        job_id uuid NOT NULL REFERENCES google_sync_jobs(id) ON DELETE CASCADE,
        configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
        entity_type text NOT NULL,
        direction text NOT NULL CHECK (direction IN ('import','export','two_way')),
        summary text NOT NULL,
        reason text NOT NULL,
        risk_level text NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low','medium','high','sensitive')),
        changes_preview jsonb NOT NULL DEFAULT '[]'::jsonb,
        counts jsonb NOT NULL DEFAULT '{}'::jsonb,
        status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','executed','failed')),
        requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
        requested_by_name text,
        reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
        reviewed_by_name text,
        reviewed_at timestamptz,
        decision_notes text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_google_sync_approvals_tenant ON google_sync_approvals(tenant_id, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS google_sync_conflicts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        job_id uuid REFERENCES google_sync_jobs(id) ON DELETE SET NULL,
        configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
        entity_type text NOT NULL,
        flo360_record_id uuid,
        flo360_record_code text,
        external_row_key text,
        sheet_row_number int,
        field_name text NOT NULL,
        field_label text,
        previous_synced_value text,
        flo360_value text,
        sheet_value text,
        flo360_modified_at timestamptz,
        sheet_modified_at timestamptz,
        modification_source text NOT NULL DEFAULT 'both',
        recommended_resolution text NOT NULL DEFAULT 'keep_flo360' CHECK (recommended_resolution IN ('keep_flo360','use_sheets','manual')),
        policy_hint text,
        status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','ignored')),
        resolved_action text,
        resolved_value text,
        resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
        resolved_by_name text,
        resolved_at timestamptz,
        resolution_notes text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_google_sync_conflicts_tenant ON google_sync_conflicts(tenant_id, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS google_sync_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        job_id uuid REFERENCES google_sync_jobs(id) ON DELETE CASCADE,
        configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
        correlation_id text NOT NULL,
        level text NOT NULL DEFAULT 'info' CHECK (level IN ('info','warn','error')),
        event_type text NOT NULL,
        message text NOT NULL,
        actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
        actor_name text,
        details jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_google_sync_logs_tenant ON google_sync_logs(tenant_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS google_sync_errors (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        job_id uuid REFERENCES google_sync_jobs(id) ON DELETE SET NULL,
        configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
        record_id uuid REFERENCES google_sync_records(id) ON DELETE SET NULL,
        correlation_id text NOT NULL,
        error_code text NOT NULL,
        error_category text NOT NULL DEFAULT 'unknown'
          CHECK (error_category IN ('auth','quota','validation','conflict','permission','network','schema','unknown')),
        message text NOT NULL,
        row_number int,
        field_name text,
        payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        retryable boolean NOT NULL DEFAULT true,
        retry_count int NOT NULL DEFAULT 0,
        resolved_at timestamptz,
        resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_google_sync_errors_tenant ON google_sync_errors(tenant_id, resolved_at, created_at DESC);

      -- Backfill Integration Hub permissions on pre-existing system roles
      UPDATE roles
         SET permissions = array_cat(permissions, ARRAY['integrations:read','integrations:sync'])
       WHERE is_system = true
         AND code IN ('sales_rep','support_agent','partner_manager')
         AND NOT ('integrations:read' = ANY(permissions));

      UPDATE roles
         SET permissions = array_cat(permissions, ARRAY['integrations:read','integrations:write','integrations:sync','integrations:approve'])
       WHERE is_system = true
         AND code IN ('sales_manager','sales_director','finance_manager','project_manager','marketing_manager')
         AND NOT ('integrations:read' = ANY(permissions));

      UPDATE roles
         SET permissions = array_append(permissions, 'integrations:read')
       WHERE is_system = true
         AND code = 'analyst'
         AND NOT ('integrations:read' = ANY(permissions));

      -- Commercial Pricing Catalog (Super Admin editable without code deployment)
      ALTER TABLE demo_registrations ADD COLUMN IF NOT EXISTS billing_cycle text NOT NULL DEFAULT 'annual';
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_cycle text NOT NULL DEFAULT 'annual';

      CREATE TABLE IF NOT EXISTS saas_plans (
        code                   text PRIMARY KEY,
        name                   text NOT NULL,
        short_name             text NOT NULL,
        tagline                text NOT NULL,
        badge_text             text,
        is_popular             boolean NOT NULL DEFAULT false,
        is_custom              boolean NOT NULL DEFAULT false,
        currency               text NOT NULL DEFAULT 'INR',
        annual_price_per_user  int NOT NULL DEFAULT 0,
        monthly_price_per_user int NOT NULL DEFAULT 0,
        annual_total_per_user  int NOT NULL DEFAULT 0,
        default_seats          int NOT NULL DEFAULT 5,
        max_users              int NOT NULL DEFAULT 5,
        trial_days             int NOT NULL DEFAULT 14,
        modules                text[] NOT NULL DEFAULT '{}',
        features               text[] NOT NULL DEFAULT '{}',
        feature_flags          jsonb NOT NULL DEFAULT '{}'::jsonb,
        ai_tier                text NOT NULL DEFAULT 'Standard',
        ai_monthly_credits     int NOT NULL DEFAULT 0,
        ai_monthly_token_limit int NOT NULL DEFAULT 0,
        ai_agents_enabled      boolean NOT NULL DEFAULT false,
        cta_label              text NOT NULL DEFAULT 'Start free trial',
        sort_order             int NOT NULL DEFAULT 0,
        is_active              boolean NOT NULL DEFAULT true,
        updated_at             timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS saas_addons (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code         text NOT NULL UNIQUE,
        name         text NOT NULL,
        price_label  text NOT NULL,
        billing_type text NOT NULL DEFAULT 'monthly' CHECK (billing_type IN ('monthly','one_time','usage','custom')),
        description  text,
        sort_order   int NOT NULL DEFAULT 0,
        is_active    boolean NOT NULL DEFAULT true,
        updated_at   timestamptz NOT NULL DEFAULT now()
      );

      -- Section-based Commercial & Technical Proposal Quotation Upgrades
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS document_type text NOT NULL DEFAULT 'commercial_quotation';
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS proposal_category text NOT NULL DEFAULT 'standard';
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS sections_config jsonb NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS scope_items jsonb NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS linked_proposal_id uuid REFERENCES quotations(id) ON DELETE SET NULL;
      ALTER TABLE quotations DROP CONSTRAINT IF EXISTS quotations_document_type_check;
      ALTER TABLE quotations ADD CONSTRAINT quotations_document_type_check
        CHECK (document_type IN ('commercial_quotation','technical_proposal','combined'));
      CREATE INDEX IF NOT EXISTS idx_quotations_linked_proposal ON quotations(tenant_id, linked_proposal_id);

      CREATE TABLE IF NOT EXISTS quotation_content_masters (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        master_type text NOT NULL CHECK (master_type IN (
          'scope_of_work','deliverables','implementation_methodology',
          'assumptions','exclusions','payment_terms','support_sla',
          'terms_conditions','customer_responsibilities',
          'introduction','solution_overview','functional_coverage','project_timeline'
        )),
        title       text NOT NULL,
        category    text NOT NULL DEFAULT 'general',
        summary     text,
        content     text NOT NULL DEFAULT '',
        scope_items jsonb NOT NULL DEFAULT '[]'::jsonb,
        is_default  boolean NOT NULL DEFAULT false,
        is_active   boolean NOT NULL DEFAULT true,
        created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_qcm_tenant_type ON quotation_content_masters(tenant_id, master_type, is_active);
    `);

  // Idempotently migrate primary platform admin email to shalv@coreenact.com
  await candidate.query(`
    UPDATE users
       SET email = 'shalv@coreenact.com'
     WHERE lower(email) = 'shalv@coreenact.in'
       AND NOT EXISTS (
         SELECT 1 FROM users WHERE lower(email) = 'shalv@coreenact.com'
       )
  `);

  // Idempotently seed commercial pricing plans and add-ons (never overwrites Super Admin edits)
  await ensurePricingCatalogSeeded(candidate);

  // Idempotently provision Coreenact Solutions (COR) Google Sheets connectivity with shalv.kumar@byteeit.com
  const corTenant = await candidate.query(
    `SELECT id, settings FROM tenants WHERE code = 'COR' LIMIT 1`,
  );
  const corId: string | undefined = corTenant.rows[0]?.id;
  if (corId) {
    const ownerRes = await candidate.query(
      `SELECT u.id
         FROM users u
         JOIN tenant_users tu ON tu.user_id = u.id
        WHERE tu.tenant_id = $1
        ORDER BY (lower(u.email) = 'shalv@coreenact.com') DESC, tu.created_at ASC
        LIMIT 1`,
      [corId],
    );
    const ownerId: string | null = ownerRes.rows[0]?.id ?? null;
    const connectedCheck = await candidate.query(
      `SELECT id FROM google_connections WHERE tenant_id = $1 AND status = 'connected' LIMIT 1`,
      [corId],
    );
    const shouldBePrimary = (connectedCheck.rows?.length ?? 0) === 0;

    await candidate.query(
      `INSERT INTO google_connections (
         tenant_id, user_id, google_email, google_name, scopes, status, is_primary, metadata
       ) VALUES (
         $1, $2, 'shalv.kumar@byteeit.com', 'Shalv Kumar (Coreenact Solutions)',
         ARRAY[
           'https://www.googleapis.com/auth/spreadsheets',
           'https://www.googleapis.com/auth/drive.metadata.readonly'
         ],
         'pending_auth', $3, $4::jsonb
       )
       ON CONFLICT (tenant_id, google_email) DO NOTHING`,
      [
        corId,
        ownerId,
        shouldBePrimary,
        JSON.stringify({
          provider: 'google_workspace',
          workspace: 'Coreenact Solutions',
          configured_sync_email: 'shalv.kumar@byteeit.com',
          awaiting_oauth_consent: true,
        }),
      ],
    );

    const existingGoogleSettings = corTenant.rows[0]?.settings?.google_sheets;
    if (!existingGoogleSettings) {
      await candidate.query(
        `UPDATE tenants
            SET settings = jsonb_set(
                  COALESCE(settings, '{}'::jsonb),
                  '{google_sheets}',
                  $2::jsonb,
                  true
                ),
                updated_at = now()
          WHERE id = $1`,
        [
          corId,
          JSON.stringify({
            configured_sync_email: 'shalv.kumar@byteeit.com',
            failure_notification_emails: ['shalv.kumar@byteeit.com'],
          }),
        ],
      );
    }
  }

  // One-time idempotent purge of all business data from the Coreenact Solutions (COR) tenant
  // on pre-existing PostgreSQL databases. Tracked in tenants.settings.migrations so newly added
  // records are never cleared on subsequent restarts.
  const corTargets = await candidate.query(
    `SELECT id, code, name, settings
       FROM tenants
      WHERE upper(code) = 'COR'
         OR lower(trim(name)) IN ('coreenact solution', 'coreenact solutions')`,
  );
  for (const t of corTargets.rows ?? []) {
    const alreadyCleared = t.settings?.migrations?.cor_data_cleared_2026_12_14 === true;
    if (!alreadyCleared) {
      const { clearTenantDataWithClient } = await import('./clear-tenant');
      const result = await clearTenantDataWithClient(candidate as DbRunner, t.id);
      await candidate.query(
        `UPDATE tenants
            SET settings = jsonb_set(
                  COALESCE(settings, '{}'::jsonb),
                  '{migrations}',
                  COALESCE(settings->'migrations', '{}'::jsonb) || '{"cor_data_cleared_2026_12_14": true}'::jsonb,
                  true
                ),
                updated_at = now()
          WHERE id = $1`,
        [t.id],
      );
      console.log(
        `[db] One-time purge cleared ${result.totalDeleted} business records from tenant ${t.name} (${t.code})`,
      );
    }
  }

  // One-time idempotent cleanup of predefined demo non-admin users and unused predefined
  // system roles on pre-existing PostgreSQL databases so users & roles are created by admins.
  const predefinedSeedEmails = [
    'priya.menon@coreenact.in',
    'arjun.nair@coreenact.in',
    'neha.kulkarni@coreenact.in',
    'rohit.verma@coreenact.in',
    'kavita.iyer@coreenact.in',
    'sameer.khan@coreenact.in',
    'ananya.das@coreenact.in',
    'vikram.shah@coreenact.in',
    'meera.pillai@coreenact.in',
    'analyst@coreenact.in',
    'sales@nimbusretail.in',
    'finance@nimbusretail.in',
    'support@nimbusretail.in',
    'sales@arclight.in',
    'accounts@arclight.in',
  ];
  const predefinedOperationalRoleCodes = [
    'sales_director',
    'sales_manager',
    'sales_rep',
    'finance_manager',
    'project_manager',
    'support_agent',
    'marketing_manager',
    'partner_manager',
    'analyst',
  ];
  const allTenants = await candidate.query(
    `SELECT id, code, name, mode, settings FROM tenants`,
  );
  for (const t of allTenants.rows ?? []) {
    const alreadyCleaned = t.settings?.migrations?.remove_predefined_users_roles_2026_12_15 === true;
    if (alreadyCleaned) continue;

    // 1. Remove predefined demo non-admin memberships for this tenant
    await candidate.query(
      `DELETE FROM tenant_users tu
        USING users u
        WHERE tu.user_id = u.id
          AND tu.tenant_id = $1
          AND u.is_platform_admin = false
          AND lower(u.email) = ANY($2::text[])`,
      [t.id, predefinedSeedEmails],
    );

    // 2. Remove unused predefined operational system roles (and mismatched admin role)
    const unusedRoleCodes = [
      ...predefinedOperationalRoleCodes,
      t.mode === 'internal' ? 'tenant_admin' : 'platform_admin',
    ];
    await candidate.query(
      `DELETE FROM roles r
        WHERE r.tenant_id = $1
          AND r.is_system = true
          AND r.code = ANY($2::text[])
          AND NOT EXISTS (
            SELECT 1 FROM tenant_users tu WHERE tu.role_id = r.id
          )`,
      [t.id, unusedRoleCodes],
    );

    // 3. Re-sync active seat count
    await candidate.query(
      `UPDATE subscriptions
          SET seats_used = (
            SELECT COUNT(*)::int
              FROM tenant_users tu
             WHERE tu.tenant_id = $1 AND tu.status <> 'disabled'
          )
        WHERE tenant_id = $1`,
      [t.id],
    );

    await candidate.query(
      `UPDATE tenants
          SET settings = jsonb_set(
                COALESCE(settings, '{}'::jsonb),
                '{migrations}',
                COALESCE(settings->'migrations', '{}'::jsonb) || '{"remove_predefined_users_roles_2026_12_15": true}'::jsonb,
                true
              ),
              updated_at = now()
        WHERE id = $1`,
      [t.id],
    );
  }

  // Clean up orphaned predefined seed user rows (if no remaining tenant memberships or FK references)
  const orphanCandidates = await candidate.query(
    `SELECT u.id
       FROM users u
      WHERE u.is_platform_admin = false
        AND lower(u.email) = ANY($1::text[])
        AND NOT EXISTS (SELECT 1 FROM tenant_users tu WHERE tu.user_id = u.id)`,
    [predefinedSeedEmails],
  );
  for (const row of orphanCandidates.rows ?? []) {
    try {
      await candidate.query('DELETE FROM users WHERE id = $1', [row.id]);
    } catch (err: any) {
      if (err?.code !== '23503') throw err;
    }
  }

  // ERP Sales Cycle 10-Stage + On Hold + Closed Lost Opportunity Upgrades
  await candidate.query(`
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS opportunity_status text NOT NULL DEFAULT 'open';
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS activity_status text NOT NULL DEFAULT 'follow_up_pending';
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS license_value numeric(14,2) NOT NULL DEFAULT 0;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS implementation_value numeric(14,2) NOT NULL DEFAULT 0;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS erp_product text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS opportunity_type text DEFAULT 'new_implementation';
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS industry text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS existing_erp text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS decision_maker text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS next_follow_up date;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS hold_reason text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS proposal_doc_ref text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS proposal_doc_name text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS proposal_doc_url text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS closure_doc_type text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS po_reference text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS signed_agreement_ref text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS closure_doc_name text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS closure_doc_url text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS remarks text;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS remarks_updated_at timestamptz;

    ALTER TABLE opportunities DROP CONSTRAINT IF EXISTS opportunities_stage_check;
    ALTER TABLE opportunities ADD CONSTRAINT opportunities_stage_check CHECK (
      stage IN (
        'new_opportunity','qualification','discovery','requirement_analysis',
        'solution_mapping','demo_presentation','proposal','negotiation',
        'final_approval','won','lost'
      )
    );
    ALTER TABLE opportunities DROP CONSTRAINT IF EXISTS opportunities_opportunity_status_check;
    ALTER TABLE opportunities ADD CONSTRAINT opportunities_opportunity_status_check CHECK (
      opportunity_status IN ('open','on_hold','closed_won','closed_lost')
    );

    UPDATE opportunities
       SET opportunity_status = CASE
         WHEN stage = 'won' THEN 'closed_won'
         WHEN stage = 'lost' THEN 'closed_lost'
         ELSE COALESCE(NULLIF(opportunity_status, ''), 'open')
       END;

    -- Partner implementation sharing & milestone revenue split upgrades
    ALTER TABLE leads ADD COLUMN IF NOT EXISTS partner_id uuid;
    ALTER TABLE leads ADD COLUMN IF NOT EXISTS partner_share_pct numeric(5,2) NOT NULL DEFAULT 0;
    ALTER TABLE leads ADD COLUMN IF NOT EXISTS partner_share_notes text;

    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS partner_id uuid;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS partner_share_pct numeric(5,2) NOT NULL DEFAULT 0;
    ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS partner_share_notes text;

    ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS partner_id uuid;
    ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS partner_share_pct numeric(5,2) NOT NULL DEFAULT 0;
    ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS partner_share_notes text;

    ALTER TABLE projects ADD COLUMN IF NOT EXISTS partner_id uuid;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS partner_share_pct numeric(5,2) NOT NULL DEFAULT 0;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS partner_share_notes text;

    ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS partner_share_pct numeric(5,2) NOT NULL DEFAULT 0;
    ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS partner_share_amount numeric(14,2) NOT NULL DEFAULT 0;
    ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS company_share_amount numeric(14,2) NOT NULL DEFAULT 0;
    ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS partner_payout_status text NOT NULL DEFAULT 'pending';
    ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS partner_paid_on date;
    ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS partner_payout_ref text;

    ALTER TABLE project_milestones DROP CONSTRAINT IF EXISTS project_milestones_partner_payout_status_check;
    ALTER TABLE project_milestones ADD CONSTRAINT project_milestones_partner_payout_status_check
      CHECK (partner_payout_status IN ('pending','due','approved','paid'));

    UPDATE project_milestones
       SET company_share_amount = ROUND(amount - partner_share_amount, 2)
     WHERE company_share_amount = 0 AND amount > 0;

    ALTER TABLE portal_users ADD COLUMN IF NOT EXISTS password_hash text;
    ALTER TABLE portal_users ADD COLUMN IF NOT EXISTS token_version int NOT NULL DEFAULT 1;
    ALTER TABLE portal_users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
    ALTER TABLE portal_users ADD COLUMN IF NOT EXISTS failed_login_attempts int NOT NULL DEFAULT 0;
    ALTER TABLE portal_users ADD COLUMN IF NOT EXISTS locked_until timestamptz;
    ALTER TABLE portal_users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_users_tenant_email ON portal_users (tenant_id, lower(email));
    CREATE INDEX IF NOT EXISTS idx_portal_users_account ON portal_users (tenant_id, account_id);

    CREATE TABLE IF NOT EXISTS email_change_codes (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      new_email     text NOT NULL,
      code_hash     text NOT NULL,
      requested_by  uuid REFERENCES users(id) ON DELETE SET NULL,
      attempts      int NOT NULL DEFAULT 0,
      expires_at    timestamptz NOT NULL,
      used_at       timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_email_change_codes_user ON email_change_codes (user_id, created_at DESC);
  `);
  await candidate.query(
    `INSERT INTO app_meta (key, value) VALUES ('schema_upgrade_version', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [SCHEMA_UPGRADE_VERSION],
  );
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

        // Optional Supabase transaction-pooler fallback, driven entirely by env:
        // when SUPABASE_POOLER_HOST is set, also try the pooler host (IPv4) with the project-ref username.
        const poolerHost = (process.env.SUPABASE_POOLER_HOST ?? '').trim();
        if (poolerHost) {
          const poolerPort = Number(process.env.SUPABASE_POOLER_PORT ?? 6543);
          const poolerUser = (process.env.SUPABASE_POOLER_USER ?? '').trim() || config.pg.user;
          poolCandidates.push({
            host: poolerHost,
            port: poolerPort,
            database: config.pg.database,
            user: poolerUser,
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
 * DbRunner adapter around the row-array `query` helper, for the lazy tenant-initialisation
 * functions that expect pg-style `{ rows }` results.
 */
export const dbRunner: DbRunner = {
  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    const rows = await query<T>(text, params ?? []);
    return { rows, rowCount: rows.length, command: '', oid: 0, fields: [] } as unknown as QueryResult<T>;
  },
};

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
