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
    await applySchemaUpgrades(candidate);
  }
  const count = await candidate.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM tenants');
  if ((count.rows[0]?.c ?? 0) === 0) {
    console.log('[db] seeding initial demo workspaces on external PostgreSQL...');
    const { seedAll } = await import('./seed');
    await seedAll(candidate, { truncate: false });
  }
}

export async function applySchemaUpgrades(candidate: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<void> {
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
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_method text NOT NULL DEFAULT 'totp';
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
        is_revoked boolean NOT NULL DEFAULT false,
        revoked_at timestamptz,
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, is_revoked, last_seen_at DESC);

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
      ALTER TABLE approvals DROP CONSTRAINT IF EXISTS approvals_action_type_check;
      ALTER TABLE approvals ADD CONSTRAINT approvals_action_type_check
        CHECK (action_type IN ('approve','edit','reverse','delete'));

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
    `);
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
