import { PoolClient } from 'pg';
import { query, DbRunner, pool } from '../db';
import { nextCode } from '../core/numbering';
import { getEntitySpec } from './googleEntityRegistry';

export interface Flo360Record {
  id: string;
  code: string | null;
  updated_at: string | null;
  fields: Record<string, unknown>;
}

function getRunner(client?: PoolClient): DbRunner {
  return client ?? pool;
}

function toIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const s = String(val);
  return s || null;
}

function toDateOnly(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

export async function listEntityRecords(
  tenantId: string,
  entityType: string,
  opts: { filterStatus?: string; search?: string; limit?: number } = {},
  client?: PoolClient,
): Promise<Flo360Record[]> {
  const runner = getRunner(client);
  const limit = Math.min(1000, Math.max(1, opts.limit ?? 500));
  const searchLike = opts.search?.trim() ? `%${opts.search.trim().toLowerCase()}%` : null;
  const status = opts.filterStatus && opts.filterStatus !== 'all' ? opts.filterStatus : null;

  switch (entityType) {
    case 'leads': {
      const res = await runner.query<any>(
        `SELECT l.id, l.code, l.subject, l.contact_name, l.company_name, l.email, l.phone,
                l.designation, l.source, l.channel, l.industry, l.territory,
                l.estimated_value, l.requirement, l.score, l.status, l.next_follow_up,
                l.updated_at, u.email AS owner_email
           FROM leads l
           LEFT JOIN users u ON u.id = l.owner_id
          WHERE l.tenant_id = $1
            AND ($2::text IS NULL OR l.status = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(l.subject,'') || ' ' || COALESCE(l.contact_name,'') || ' ' || COALESCE(l.company_name,'') || ' ' || COALESCE(l.email,'')) LIKE $3)
          ORDER BY l.created_at DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        updated_at: toIso(r.updated_at),
        fields: {
          code: r.code ?? '',
          subject: r.subject ?? '',
          contact_name: r.contact_name ?? '',
          company_name: r.company_name ?? '',
          email: r.email ?? '',
          phone: r.phone ?? '',
          designation: r.designation ?? '',
          source: r.source ?? '',
          channel: r.channel ?? '',
          industry: r.industry ?? '',
          territory: r.territory ?? '',
          estimated_value: Number(r.estimated_value ?? 0),
          requirement: r.requirement ?? '',
          score: Number(r.score ?? 0),
          status: r.status ?? 'new',
          owner_email: r.owner_email ?? '',
          next_follow_up: toDateOnly(r.next_follow_up),
        },
      }));
    }

    case 'accounts': {
      const res = await runner.query<any>(
        `SELECT id, code, legal_name, trading_name, industry, website, gstin, pan, email, phone,
                city, state, pincode, classification, status, credit_limit, credit_terms_days,
                notes, updated_at
           FROM accounts
          WHERE tenant_id = $1
            AND ($2::text IS NULL OR status = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(legal_name,'') || ' ' || COALESCE(code,'') || ' ' || COALESCE(email,'')) LIKE $3)
          ORDER BY created_at DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        updated_at: toIso(r.updated_at),
        fields: {
          code: r.code ?? '',
          legal_name: r.legal_name ?? '',
          trading_name: r.trading_name ?? '',
          industry: r.industry ?? '',
          website: r.website ?? '',
          gstin: r.gstin ?? '',
          pan: r.pan ?? '',
          email: r.email ?? '',
          phone: r.phone ?? '',
          city: r.city ?? '',
          state: r.state ?? '',
          pincode: r.pincode ?? '',
          classification: r.classification ?? 'standard',
          status: r.status ?? 'active',
          credit_limit: Number(r.credit_limit ?? 0),
          credit_terms_days: Number(r.credit_terms_days ?? 30),
          notes: r.notes ?? '',
        },
      }));
    }

    case 'contacts': {
      const res = await runner.query<any>(
        `SELECT c.id, c.first_name, c.last_name, c.designation, c.department, c.email,
                c.phone, c.mobile, c.decision_maker, c.status, c.updated_at, a.code AS account_code
           FROM contacts c
           LEFT JOIN accounts a ON a.id = c.account_id
          WHERE c.tenant_id = $1
            AND ($2::text IS NULL OR c.status = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'') || ' ' || COALESCE(c.email,'')) LIKE $3)
          ORDER BY c.created_at DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.email ?? r.id.slice(0, 8),
        updated_at: toIso(r.updated_at),
        fields: {
          first_name: r.first_name ?? '',
          last_name: r.last_name ?? '',
          designation: r.designation ?? '',
          department: r.department ?? '',
          email: r.email ?? '',
          phone: r.phone ?? '',
          mobile: r.mobile ?? '',
          decision_maker: Boolean(r.decision_maker),
          account_code: r.account_code ?? '',
          status: r.status ?? 'active',
        },
      }));
    }

    case 'opportunities': {
      const res = await runner.query<any>(
        `SELECT o.id, o.code, o.name, o.stage, o.probability, o.amount, o.expected_close_on,
                o.source, o.competitors, o.next_step, o.updated_at,
                u.email AS owner_email, a.code AS account_code
           FROM opportunities o
           LEFT JOIN users u ON u.id = o.owner_id
           LEFT JOIN accounts a ON a.id = o.account_id
          WHERE o.tenant_id = $1
            AND ($2::text IS NULL OR o.stage = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(o.name,'') || ' ' || COALESCE(o.code,'')) LIKE $3)
          ORDER BY o.created_at DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        updated_at: toIso(r.updated_at),
        fields: {
          code: r.code ?? '',
          name: r.name ?? '',
          stage: r.stage ?? 'qualification',
          probability: Number(r.probability ?? 20),
          amount: Number(r.amount ?? 0),
          expected_close_on: toDateOnly(r.expected_close_on),
          source: r.source ?? '',
          competitors: r.competitors ?? '',
          next_step: r.next_step ?? '',
          owner_email: r.owner_email ?? '',
          account_code: r.account_code ?? '',
        },
      }));
    }

    case 'products': {
      const res = await runner.query<any>(
        `SELECT id, code, name, type, category, description, hsn_sac, uom,
                list_price, cost_price, gst_rate, billing_model, is_active, updated_at
           FROM products
          WHERE tenant_id = $1
            AND ($2::text IS NULL OR type = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(code,'') || ' ' || COALESCE(name,'') || ' ' || COALESCE(category,'')) LIKE $3)
          ORDER BY created_at DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        updated_at: toIso(r.updated_at),
        fields: {
          code: r.code ?? '',
          name: r.name ?? '',
          type: r.type ?? 'software',
          category: r.category ?? '',
          description: r.description ?? '',
          hsn_sac: r.hsn_sac ?? '',
          uom: r.uom ?? 'NOS',
          list_price: Number(r.list_price ?? 0),
          cost_price: Number(r.cost_price ?? 0),
          gst_rate: Number(r.gst_rate ?? 18),
          billing_model: r.billing_model ?? 'one_time',
          is_active: Boolean(r.is_active),
        },
      }));
    }

    case 'sales_targets': {
      const res = await runner.query<any>(
        `SELECT u.id, u.email, u.full_name, u.preferences, u.updated_at,
                tu.employee_code, tu.department,
                law.team, law.max_active_leads, law.weight
           FROM tenant_users tu
           JOIN users u ON u.id = tu.user_id
           LEFT JOIN lead_allocation_weights law ON law.tenant_id = tu.tenant_id AND law.user_id = tu.user_id
          WHERE tu.tenant_id = $1 AND tu.status <> 'disabled'
            AND ($2::text IS NULL OR LOWER(COALESCE(u.full_name,'') || ' ' || COALESCE(u.email,'') || ' ' || COALESCE(tu.employee_code,'')) LIKE $2)
          ORDER BY u.full_name ASC
          LIMIT $3`,
        [tenantId, searchLike, limit],
      );
      return res.rows.map((r) => {
        const targets = (r.preferences?.sales_targets?.[tenantId] ?? r.preferences?.sales_targets ?? {}) as Record<string, any>;
        return {
          id: r.id,
          code: r.employee_code ?? r.email,
          updated_at: toIso(r.updated_at),
          fields: {
            email: r.email ?? '',
            full_name: r.full_name ?? '',
            employee_code: r.employee_code ?? '',
            department: r.department ?? '',
            team: r.team ?? '',
            monthly_target_inr: Number(targets.monthly_target_inr ?? 0),
            quarterly_target_inr: Number(targets.quarterly_target_inr ?? 0),
            max_active_leads: Number(r.max_active_leads ?? 30),
            weight: Number(r.weight ?? 10),
          },
        };
      });
    }

    case 'tasks': {
      const res = await runner.query<any>(
        `SELECT t.id, t.code, t.title, t.description, t.category, t.priority, t.status,
                t.due_date, t.estimated_hours, t.progress_pct, t.updated_at, u.email AS owner_email
           FROM tasks t
           LEFT JOIN users u ON u.id = t.owner_id
          WHERE t.tenant_id = $1 AND t.is_template = false
            AND ($2::text IS NULL OR t.status = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(t.code,'') || ' ' || COALESCE(t.title,'')) LIKE $3)
          ORDER BY t.created_at DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        updated_at: toIso(r.updated_at),
        fields: {
          code: r.code ?? '',
          title: r.title ?? '',
          description: r.description ?? '',
          category: r.category ?? 'sales',
          priority: r.priority ?? 'normal',
          status: r.status ?? 'open',
          due_date: toDateOnly(r.due_date),
          estimated_hours: Number(r.estimated_hours ?? 0),
          progress_pct: Number(r.progress_pct ?? 0),
          owner_email: r.owner_email ?? '',
        },
      }));
    }

    case 'activities': {
      const res = await runner.query<any>(
        `SELECT id, code, type, subject, notes, due_at, duration_mins, priority,
                status, outcome, next_action, updated_at
           FROM activities
          WHERE tenant_id = $1
            AND ($2::text IS NULL OR status = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(subject,'') || ' ' || COALESCE(code,'')) LIKE $3)
          ORDER BY created_at DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code ?? r.id.slice(0, 8),
        updated_at: toIso(r.updated_at),
        fields: {
          code: r.code ?? '',
          type: r.type ?? 'call',
          subject: r.subject ?? '',
          notes: r.notes ?? '',
          due_at: toDateOnly(r.due_at),
          duration_mins: Number(r.duration_mins ?? 0),
          priority: r.priority ?? 'medium',
          status: r.status ?? 'open',
          outcome: r.outcome ?? '',
          next_action: r.next_action ?? '',
        },
      }));
    }

    case 'projects': {
      const res = await runner.query<any>(
        `SELECT id, code, name, type, status, start_on, due_on, budget, spent, progress, health, updated_at
           FROM projects
          WHERE tenant_id = $1
            AND ($2::text IS NULL OR status = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(code,'') || ' ' || COALESCE(name,'')) LIKE $3)
          ORDER BY created_at DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        updated_at: toIso(r.updated_at),
        fields: {
          code: r.code ?? '',
          name: r.name ?? '',
          type: r.type ?? 'implementation',
          status: r.status ?? 'planning',
          start_on: toDateOnly(r.start_on),
          due_on: toDateOnly(r.due_on),
          budget: Number(r.budget ?? 0),
          spent: Number(r.spent ?? 0),
          progress: Number(r.progress ?? 0),
          health: r.health ?? 'green',
        },
      }));
    }

    case 'invoices': {
      const res = await runner.query<any>(
        `SELECT id, code, kind, status, issue_date, due_date, subtotal, tax_total, total, balance_due, updated_at
           FROM invoices
          WHERE tenant_id = $1
            AND ($2::text IS NULL OR status = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(code,'')) LIKE $3)
          ORDER BY issue_date DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        updated_at: toIso(r.updated_at),
        fields: {
          code: r.code ?? '',
          kind: r.kind ?? 'tax_invoice',
          status: r.status ?? 'draft',
          issue_date: toDateOnly(r.issue_date),
          due_date: toDateOnly(r.due_date),
          subtotal: Number(r.subtotal ?? 0),
          tax_total: Number(r.tax_total ?? 0),
          total: Number(r.total ?? 0),
          balance_due: Number(r.balance_due ?? 0),
        },
      }));
    }

    case 'payments': {
      const res = await runner.query<any>(
        `SELECT id, code, received_on, amount, mode, reference, status, created_at
           FROM payments
          WHERE tenant_id = $1
            AND ($2::text IS NULL OR status = $2)
            AND ($3::text IS NULL OR LOWER(COALESCE(code,'') || ' ' || COALESCE(reference,'')) LIKE $3)
          ORDER BY received_on DESC
          LIMIT $4`,
        [tenantId, status, searchLike, limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        code: r.code,
        updated_at: toIso(r.created_at),
        fields: {
          code: r.code ?? '',
          received_on: toDateOnly(r.received_on),
          amount: Number(r.amount ?? 0),
          mode: r.mode ?? 'neft',
          reference: r.reference ?? '',
          status: r.status ?? 'received',
        },
      }));
    }

    default:
      return [];
  }
}

async function resolveUserIdByEmail(
  tenantId: string,
  email: unknown,
  client: PoolClient,
): Promise<string | null> {
  if (!email || typeof email !== 'string') return null;
  const res = await client.query<{ id: string }>(
    `SELECT u.id
       FROM users u
       JOIN tenant_users tu ON tu.user_id = u.id
      WHERE tu.tenant_id = $1 AND LOWER(u.email) = LOWER($2)
      LIMIT 1`,
    [tenantId, email.trim()],
  );
  return res.rows[0]?.id ?? null;
}

async function resolveAccountIdByCode(
  tenantId: string,
  accountCode: unknown,
  client: PoolClient,
): Promise<string | null> {
  if (!accountCode || typeof accountCode !== 'string') return null;
  const res = await client.query<{ id: string }>(
    `SELECT id FROM accounts WHERE tenant_id = $1 AND LOWER(code) = LOWER($2) LIMIT 1`,
    [tenantId, accountCode.trim()],
  );
  return res.rows[0]?.id ?? null;
}

export async function createEntityRecord(
  tenantId: string,
  actorUserId: string,
  entityType: string,
  values: Record<string, unknown>,
  client: PoolClient,
): Promise<{ id: string; code: string | null }> {
  const spec = getEntitySpec(entityType);
  if (!spec || spec.exportOnly) {
    throw new Error(`Entity "${entityType}" does not allow creation via Google Sheets.`);
  }

  switch (entityType) {
    case 'leads': {
      const code = String(values.code || (await nextCode(tenantId, 'lead', client)));
      const ownerId = (await resolveUserIdByEmail(tenantId, values.owner_email, client)) ?? actorUserId;
      const res = await client.query<{ id: string; code: string }>(
        `INSERT INTO leads (
           tenant_id, code, subject, contact_name, company_name, email, phone, designation,
           source, channel, industry, territory, estimated_value, requirement, score, status,
           owner_id, next_follow_up
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         RETURNING id, code`,
        [
          tenantId,
          code,
          String(values.subject),
          String(values.contact_name),
          values.company_name ?? null,
          values.email ?? null,
          values.phone ?? null,
          values.designation ?? null,
          values.source ?? 'google_sheets',
          values.channel ?? null,
          values.industry ?? null,
          values.territory ?? null,
          Number(values.estimated_value ?? 0),
          values.requirement ?? null,
          Number(values.score ?? 0),
          values.status ?? 'new',
          ownerId,
          values.next_follow_up ?? null,
        ],
      );
      return res.rows[0];
    }

    case 'accounts': {
      const code = String(values.code || (await nextCode(tenantId, 'account', client)));
      const res = await client.query<{ id: string; code: string }>(
        `INSERT INTO accounts (
           tenant_id, code, legal_name, trading_name, industry, website, gstin, pan, email, phone,
           city, state, pincode, classification, status, credit_limit, credit_terms_days, notes, owner_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
         RETURNING id, code`,
        [
          tenantId,
          code,
          String(values.legal_name),
          values.trading_name ?? null,
          values.industry ?? null,
          values.website ?? null,
          values.gstin ?? null,
          values.pan ?? null,
          values.email ?? null,
          values.phone ?? null,
          values.city ?? null,
          values.state ?? null,
          values.pincode ?? null,
          values.classification ?? 'standard',
          values.status ?? 'active',
          Number(values.credit_limit ?? 0),
          Number(values.credit_terms_days ?? 30),
          values.notes ?? null,
          actorUserId,
        ],
      );
      return res.rows[0];
    }

    case 'contacts': {
      const accountId = await resolveAccountIdByCode(tenantId, values.account_code, client);
      const res = await client.query<{ id: string; email: string | null }>(
        `INSERT INTO contacts (
           tenant_id, account_id, first_name, last_name, designation, department,
           email, phone, mobile, decision_maker, status, owner_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING id, email`,
        [
          tenantId,
          accountId,
          String(values.first_name),
          values.last_name ?? null,
          values.designation ?? null,
          values.department ?? null,
          values.email ?? null,
          values.phone ?? null,
          values.mobile ?? null,
          Boolean(values.decision_maker ?? false),
          values.status ?? 'active',
          actorUserId,
        ],
      );
      return { id: res.rows[0].id, code: res.rows[0].email ?? res.rows[0].id.slice(0, 8) };
    }

    case 'opportunities': {
      const code = String(values.code || (await nextCode(tenantId, 'opportunity', client)));
      const ownerId = (await resolveUserIdByEmail(tenantId, values.owner_email, client)) ?? actorUserId;
      const accountId = await resolveAccountIdByCode(tenantId, values.account_code, client);
      const res = await client.query<{ id: string; code: string }>(
        `INSERT INTO opportunities (
           tenant_id, code, name, account_id, owner_id, stage, probability, amount,
           expected_close_on, source, competitors, next_step
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING id, code`,
        [
          tenantId,
          code,
          String(values.name),
          accountId,
          ownerId,
          values.stage ?? 'qualification',
          Number(values.probability ?? 20),
          Number(values.amount ?? 0),
          values.expected_close_on ?? null,
          values.source ?? 'google_sheets',
          values.competitors ?? null,
          values.next_step ?? null,
        ],
      );
      return res.rows[0];
    }

    case 'products': {
      const code = String(values.code || (await nextCode(tenantId, 'product', client)));
      const res = await client.query<{ id: string; code: string }>(
        `INSERT INTO products (
           tenant_id, code, name, type, category, description, hsn_sac, uom,
           list_price, cost_price, gst_rate, billing_model, is_active
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id, code`,
        [
          tenantId,
          code,
          String(values.name),
          values.type ?? 'software',
          values.category ?? null,
          values.description ?? null,
          values.hsn_sac ?? null,
          values.uom ?? 'NOS',
          Number(values.list_price ?? 0),
          Number(values.cost_price ?? 0),
          Number(values.gst_rate ?? 18),
          values.billing_model ?? 'one_time',
          values.is_active !== undefined ? Boolean(values.is_active) : true,
        ],
      );
      return res.rows[0];
    }

    case 'tasks': {
      const code = String(values.code || (await nextCode(tenantId, 'task', client)));
      const ownerId = (await resolveUserIdByEmail(tenantId, values.owner_email, client)) ?? actorUserId;
      const res = await client.query<{ id: string; code: string }>(
        `INSERT INTO tasks (
           tenant_id, code, title, description, category, priority, status, due_date,
           estimated_hours, progress_pct, owner_id, created_by, source_origin
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'system')
         RETURNING id, code`,
        [
          tenantId,
          code,
          String(values.title),
          values.description ?? null,
          values.category ?? 'sales',
          values.priority ?? 'normal',
          values.status ?? 'open',
          values.due_date ?? null,
          Number(values.estimated_hours ?? 0),
          Number(values.progress_pct ?? 0),
          ownerId,
          actorUserId,
        ],
      );
      return res.rows[0];
    }

    case 'activities': {
      const code = String(values.code || (await nextCode(tenantId, 'activity', client)));
      const res = await client.query<{ id: string; code: string }>(
        `INSERT INTO activities (
           tenant_id, code, type, subject, notes, due_at, duration_mins, priority,
           status, outcome, next_action, owner_id, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id, code`,
        [
          tenantId,
          code,
          values.type ?? 'call',
          String(values.subject),
          values.notes ?? null,
          values.due_at ?? null,
          Number(values.duration_mins ?? 0),
          values.priority ?? 'medium',
          values.status ?? 'open',
          values.outcome ?? null,
          values.next_action ?? null,
          actorUserId,
          actorUserId,
        ],
      );
      return res.rows[0];
    }

    case 'projects': {
      const code = String(values.code || (await nextCode(tenantId, 'project', client)));
      const res = await client.query<{ id: string; code: string }>(
        `INSERT INTO projects (
           tenant_id, code, name, type, status, start_on, due_on, budget, progress, health, manager_id
         ) VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, CURRENT_DATE),$7,$8,$9,$10,$11)
         RETURNING id, code`,
        [
          tenantId,
          code,
          String(values.name),
          values.type ?? 'implementation',
          values.status ?? 'planning',
          values.start_on ?? null,
          values.due_on ?? null,
          Number(values.budget ?? 0),
          Number(values.progress ?? 0),
          values.health ?? 'green',
          actorUserId,
        ],
      );
      return res.rows[0];
    }

    case 'sales_targets':
      throw new Error('New employees must be onboarded in Admin → Users; Google Sheets can update targets for existing employees.');

    default:
      throw new Error(`Unsupported entity creation: ${entityType}`);
  }
}

const ALLOWED_UPDATE_COLS: Record<string, string[]> = {
  leads: [
    'subject', 'contact_name', 'company_name', 'email', 'phone', 'designation',
    'source', 'channel', 'industry', 'territory', 'estimated_value', 'requirement',
    'score', 'status', 'next_follow_up',
  ],
  accounts: [
    'legal_name', 'trading_name', 'industry', 'website', 'gstin', 'pan', 'email', 'phone',
    'city', 'state', 'pincode', 'classification', 'status', 'credit_limit',
    'credit_terms_days', 'notes',
  ],
  contacts: [
    'first_name', 'last_name', 'designation', 'department', 'email', 'phone',
    'mobile', 'decision_maker', 'status',
  ],
  opportunities: [
    'name', 'stage', 'probability', 'amount', 'expected_close_on', 'source',
    'competitors', 'next_step',
  ],
  products: [
    'name', 'type', 'category', 'description', 'hsn_sac', 'uom',
    'list_price', 'cost_price', 'gst_rate', 'billing_model', 'is_active',
  ],
  tasks: [
    'title', 'description', 'category', 'priority', 'status', 'due_date',
    'estimated_hours', 'progress_pct',
  ],
  activities: [
    'type', 'subject', 'notes', 'due_at', 'duration_mins', 'priority',
    'status', 'outcome', 'next_action',
  ],
  projects: [
    'name', 'type', 'status', 'start_on', 'due_on', 'budget', 'progress', 'health',
  ],
};

export async function updateEntityRecord(
  tenantId: string,
  entityType: string,
  recordId: string,
  values: Record<string, unknown>,
  client: PoolClient,
): Promise<boolean> {
  const spec = getEntitySpec(entityType);
  if (!spec || spec.exportOnly) {
    throw new Error(`Entity "${entityType}" is read-only and cannot be updated from Google Sheets.`);
  }

  if (entityType === 'sales_targets') {
    const check = await client.query<{ user_id: string; preferences: any }>(
      `SELECT tu.user_id, u.preferences
         FROM tenant_users tu
         JOIN users u ON u.id = tu.user_id
        WHERE tu.tenant_id = $1 AND tu.user_id = $2`,
      [tenantId, recordId],
    );
    if (!check.rows[0]) return false;

    if (values.employee_code !== undefined || values.department !== undefined) {
      await client.query(
        `UPDATE tenant_users
            SET employee_code = COALESCE($3, employee_code),
                department = COALESCE($4, department)
          WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, recordId, values.employee_code ?? null, values.department ?? null],
      );
    }

    if (values.monthly_target_inr !== undefined || values.quarterly_target_inr !== undefined) {
      const prefs = { ...(check.rows[0].preferences ?? {}) };
      const allTargets = { ...(prefs.sales_targets ?? {}) };
      const prevTenantTargets = { ...(allTargets[tenantId] ?? {}) };
      if (values.monthly_target_inr !== undefined) {
        prevTenantTargets.monthly_target_inr = Number(values.monthly_target_inr);
      }
      if (values.quarterly_target_inr !== undefined) {
        prevTenantTargets.quarterly_target_inr = Number(values.quarterly_target_inr);
      }
      allTargets[tenantId] = prevTenantTargets;
      prefs.sales_targets = allTargets;
      await client.query(`UPDATE users SET preferences = $2, updated_at = now() WHERE id = $1`, [
        recordId,
        JSON.stringify(prefs),
      ]);
    }

    if (values.team !== undefined || values.max_active_leads !== undefined || values.weight !== undefined) {
      await client.query(
        `INSERT INTO lead_allocation_weights (tenant_id, user_id, team, max_active_leads, weight)
         VALUES ($1, $2, $3, COALESCE($4, 30), COALESCE($5, 10))
         ON CONFLICT (tenant_id, user_id)
         DO UPDATE SET
           team = COALESCE($3, lead_allocation_weights.team),
           max_active_leads = COALESCE($4, lead_allocation_weights.max_active_leads),
           weight = COALESCE($5, lead_allocation_weights.weight),
           updated_at = now()`,
        [
          tenantId,
          recordId,
          values.team ?? null,
          values.max_active_leads !== undefined ? Number(values.max_active_leads) : null,
          values.weight !== undefined ? Number(values.weight) : null,
        ],
      );
    }
    return true;
  }

  const allowedCols = ALLOWED_UPDATE_COLS[entityType] ?? [];
  const sets: string[] = [];
  const params: unknown[] = [tenantId, recordId];

  for (const col of allowedCols) {
    if (values[col] !== undefined) {
      params.push(values[col]);
      sets.push(`${col} = $${params.length}`);
    }
  }

  if (values.owner_email !== undefined && ['leads', 'opportunities', 'tasks'].includes(entityType)) {
    const ownerId = await resolveUserIdByEmail(tenantId, values.owner_email, client);
    if (ownerId) {
      params.push(ownerId);
      sets.push(`owner_id = $${params.length}`);
    }
  }

  if (values.account_code !== undefined && ['contacts', 'opportunities'].includes(entityType)) {
    const accountId = await resolveAccountIdByCode(tenantId, values.account_code, client);
    if (accountId) {
      params.push(accountId);
      sets.push(`account_id = $${params.length}`);
    }
  }

  if (sets.length === 0) return true;
  sets.push('updated_at = now()');

  const res = await client.query(
    `UPDATE ${spec.table} SET ${sets.join(', ')} WHERE tenant_id = $1 AND id = $2`,
    params,
  );
  return (res.rowCount ?? 0) > 0;
}

export async function getEntityRecordById(
  tenantId: string,
  entityType: string,
  recordId: string,
  client?: PoolClient,
): Promise<Flo360Record | null> {
  const rows = await listEntityRecords(tenantId, entityType, { limit: 1000 }, client);
  return rows.find((r) => r.id === recordId) ?? null;
}

export async function findMatchingRecord(
  records: Flo360Record[],
  sheetFlo360Id: string | undefined,
  candidateValues: Record<string, unknown>,
  matchKeys: string[],
): Promise<Flo360Record | null> {
  if (sheetFlo360Id && sheetFlo360Id.trim()) {
    const byId = records.find((r) => r.id === sheetFlo360Id.trim());
    if (byId) return byId;
  }
  for (const key of matchKeys) {
    const rawVal = candidateValues[key];
    if (rawVal === undefined || rawVal === null || String(rawVal).trim() === '') continue;
    const normTarget = String(rawVal).trim().toLowerCase();
    const matched = records.find((r) => {
      const fv = r.fields[key];
      return fv !== undefined && fv !== null && String(fv).trim().toLowerCase() === normTarget;
    });
    if (matched) return matched;
  }
  return null;
}

export async function countTenantConnectionsAndStats(tenantId: string) {
  const [conn, sheets, configs, jobs, pendingApprovals, openConflicts, openErrors, activeSchedules] =
    await Promise.all([
      query<any>(
        `SELECT id, google_email, google_name, avatar_url, scopes, status, is_primary,
                token_expires_at, last_synced_at, last_verified_at, created_at, updated_at,
                (encrypted_refresh_token IS NOT NULL AND encrypted_refresh_token <> '') AS has_refresh_token
           FROM google_connections
          WHERE tenant_id = $1
          ORDER BY is_primary DESC, updated_at DESC`,
        [tenantId],
      ),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM google_spreadsheets WHERE tenant_id = $1 AND status = 'active'`, [tenantId]),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM google_sync_configurations WHERE tenant_id = $1 AND status = 'active'`, [tenantId]),
      query<any>(
        `SELECT id, code, job_type, direction, entity_type, spreadsheet_title, worksheet_title,
                status, created_count, updated_count, exported_count, skipped_count,
                rejected_count, conflict_count, pending_approval_count, completed_at, created_at
           FROM google_sync_jobs
          WHERE tenant_id = $1
          ORDER BY created_at DESC
          LIMIT 10`,
        [tenantId],
      ),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM google_sync_approvals WHERE tenant_id = $1 AND status = 'pending'`, [tenantId]),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM google_sync_conflicts WHERE tenant_id = $1 AND status = 'open'`, [tenantId]),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM google_sync_errors WHERE tenant_id = $1 AND resolved_at IS NULL`, [tenantId]),
      query<{ c: number }>(`SELECT COUNT(*)::int AS c FROM google_sync_schedules WHERE tenant_id = $1 AND status = 'active'`, [tenantId]),
    ]);

  return {
    connections: conn,
    spreadsheetCount: sheets[0]?.c ?? 0,
    activeConfigCount: configs[0]?.c ?? 0,
    recentJobs: jobs,
    pendingApprovalsCount: pendingApprovals[0]?.c ?? 0,
    openConflictsCount: openConflicts[0]?.c ?? 0,
    openErrorsCount: openErrors[0]?.c ?? 0,
    activeSchedulesCount: activeSchedules[0]?.c ?? 0,
  };
}
