import { Request, Router } from 'express';
import { PoolClient } from 'pg';
import { one, query, withTransaction } from '../db';
import { ApiError, asyncHandler, badRequest, conflict, notFound, paginate } from './http';
import { can } from './permissions';
import { nextCode } from './numbering';
import { recordAudit } from './audit';
import type { AuthContext } from '../middleware/auth';

export type FieldType = 'text' | 'number' | 'money' | 'date' | 'bool' | 'array' | 'uuid' | 'json';

export interface ResourceConfig {
  /** URL segment, e.g. "leads" */
  name: string;
  /** physical table */
  table: string;
  /** audit entity name (defaults to name) */
  entity?: string;
  /** permission module key, e.g. "leads" */
  permission: string;
  fields: Record<string, FieldType>;
  searchColumns: string[];
  filterColumns?: string[];
  sortable?: string[];
  defaultSort?: string;
  /** select list, always aliased t */
  select?: string;
  joins?: string;
  /** extra AND clause appended to every list/detail query */
  baseWhere?: string;
  /** sequence name for auto code generation */
  codeSeq?: string;
  /** fields never returned to the client */
  hidden?: string[];
  /** omit generic GET /:id when a custom detail route provides richer data */
  skipDetail?: boolean;
  beforeCreate?: (data: Record<string, unknown>, ctx: AuthContext, client: PoolClient) => Promise<Record<string, unknown> | void>;
  beforeUpdate?: (data: Record<string, unknown>, existing: Record<string, any>, ctx: AuthContext, client: PoolClient) => Promise<Record<string, unknown> | void>;
  afterWrite?: (row: Record<string, any>, ctx: AuthContext, action: 'create' | 'update', client: PoolClient) => Promise<void>;
}

function coerce(value: unknown, type: FieldType, field: string): unknown {
  if (value === '' || value === undefined) return null;
  if (value === null) return null;
  switch (type) {
    case 'number':
    case 'money': {
      const n = Number(value);
      if (!Number.isFinite(n)) throw badRequest(`"${field}" must be a number`);
      return n;
    }
    case 'bool':
      return value === true || value === 'true' || value === 1 || value === '1';
    case 'array':
      if (Array.isArray(value)) return value;
      if (typeof value === 'string') return value.split(',').map((s) => s.trim()).filter(Boolean);
      return [];
    case 'uuid': {
      const str = String(value);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str)) {
        throw badRequest(`"${field}" must be a valid record id`);
      }
      return str;
    }
    case 'json':
      return typeof value === 'string' ? JSON.parse(value) : value;
    case 'date':
      return value;
    default:
      return typeof value === 'string' ? value : value;
  }
}

export function sanitise(
  body: Record<string, unknown>,
  cfg: ResourceConfig,
  mode: 'create' | 'update',
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body ?? {})) {
    const type = cfg.fields[key];
    if (!type) continue;
    out[key] = coerce(value, type, key);
  }
  if (mode === 'create') {
    for (const [key, type] of Object.entries(cfg.fields)) {
      if (!(key in out) && type === 'array') out[key] = [];
    }
  }
  return out;
}

const quote = (id: string) => `"${id}"`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createResourceRouter(cfg: ResourceConfig): Router {
  const router = Router();
  const entity = cfg.entity ?? cfg.name;
  const select = cfg.select ?? 't.*';
  const joins = cfg.joins ?? '';
  const sortable = cfg.sortable ?? ['created_at', 'updated_at'];
  const defaultSort = cfg.defaultSort ?? 'created_at desc';

  const buildFilters = (req: Request) => {
    const params: unknown[] = [req.ctx.tenantId];
    const clauses: string[] = ['t.tenant_id = $1'];
    if (cfg.baseWhere) clauses.push(cfg.baseWhere);

    const search = String(req.query.q ?? req.query.search ?? '').trim();
    if (search && cfg.searchColumns.length) {
      params.push(`%${search}%`);
      const idx = params.length;
      clauses.push(
        `(${cfg.searchColumns.map((c) => `t.${quote(c)}::text ILIKE $${idx}`).join(' OR ')})`,
      );
    }

    for (const col of cfg.filterColumns ?? []) {
      const raw = req.query[col];
      if (raw === undefined || raw === '' || raw === 'all') continue;
      if (String(raw).includes(',')) {
        const values = String(raw).split(',').filter(Boolean);
        params.push(values);
        clauses.push(`t.${quote(col)}::text = ANY($${params.length})`);
      } else {
        params.push(String(raw));
        clauses.push(`t.${quote(col)}::text = $${params.length}`);
      }
    }

    const from = req.query.from ? String(req.query.from) : null;
    const to = req.query.to ? String(req.query.to) : null;
    const dateCol = String(req.query.dateField ?? 'created_at');
    const safeDateCol = sortable.includes(dateCol) || dateCol === 'created_at' ? dateCol : 'created_at';
    if (from) {
      params.push(from);
      clauses.push(`t.${quote(safeDateCol)} >= $${params.length}`);
    }
    if (to) {
      params.push(to);
      clauses.push(`t.${quote(safeDateCol)} <= $${params.length}`);
    }

    if (req.query.owner === 'me' || req.query.mine === '1' || req.query.mine === 'true') {
      params.push(req.ctx.userId);
      clauses.push(`t.owner_id = $${params.length}`);
    }
    return { where: clauses.join(' AND '), params };
  };

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      if (!can(req.ctx.permissions, `${cfg.permission}:read`)) {
        throw new ApiError(403, `Missing permission: ${cfg.permission}:read`, 'forbidden');
      }
      const { page, pageSize, offset } = paginate(req.query as Record<string, unknown>);
      const { where, params } = buildFilters(req);
      const sortRaw = String(req.query.sort ?? '');
      const sort = sortable.includes(sortRaw) ? sortRaw : defaultSort.split(' ')[0];
      const dir = String(req.query.dir ?? (defaultSort.split(' ')[1] ?? 'desc')).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

      let rows: unknown[];
      let total: number;
      if (offset === 0) {
        rows = await query(
          `SELECT ${select} FROM ${cfg.table} t ${joins} WHERE ${where}
           ORDER BY t.${quote(sort)} ${dir} NULLS LAST
           LIMIT ${pageSize} OFFSET ${offset}`,
          params,
        );
        if (rows.length < pageSize) {
          total = rows.length;
        } else {
          const countRow = await one<{ count: string }>(
            `SELECT COUNT(*)::text AS count FROM ${cfg.table} t ${joins} WHERE ${where}`,
            params,
          );
          total = Number(countRow?.count ?? rows.length);
        }
      } else {
        const [countRow, pagedRows] = await Promise.all([
          one<{ count: string }>(
            `SELECT COUNT(*)::text AS count FROM ${cfg.table} t ${joins} WHERE ${where}`,
            params,
          ),
          query(
            `SELECT ${select} FROM ${cfg.table} t ${joins} WHERE ${where}
             ORDER BY t.${quote(sort)} ${dir} NULLS LAST
             LIMIT ${pageSize} OFFSET ${offset}`,
            params,
          ),
        ]);
        rows = pagedRows;
        total = Number(countRow?.count ?? 0);
      }
      res.json({
        data: rows,
        meta: { page, pageSize, total },
      });
    }),
  );

  router.get(
    '/export',
    asyncHandler(async (req, res) => {
      if (!can(req.ctx.permissions, `${cfg.permission}:read`)) {
        throw new ApiError(403, `Missing permission: ${cfg.permission}:read`, 'forbidden');
      }
      const { where, params } = buildFilters(req);
      const rows = await query(
        `SELECT ${select} FROM ${cfg.table} t ${joins} WHERE ${where} ORDER BY t.${defaultSort} LIMIT 5000`,
        params,
      );
      const cols = Object.keys(rows[0] ?? {});
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const csv = [cols.join(','), ...rows.map((r: any) => cols.map((c) => esc(r[c])).join(','))].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${cfg.name}-export.csv"`);
      res.send(csv);
    }),
  );

  if (!cfg.skipDetail) {
    router.get(
      '/:id',
      asyncHandler(async (req, res, next) => {
        if (!UUID_RE.test(req.params.id)) return next();
        if (!can(req.ctx.permissions, `${cfg.permission}:read`)) {
          throw new ApiError(403, `Missing permission: ${cfg.permission}:read`, 'forbidden');
        }
        const row = await one(
          `SELECT ${select} FROM ${cfg.table} t ${joins}
           WHERE t.tenant_id = $1 AND t.id = $2 ${cfg.baseWhere ? `AND ${cfg.baseWhere}` : ''}`,
          [req.ctx.tenantId, req.params.id],
        );
        if (!row) throw notFound();
        res.json({ data: row });
      }),
    );
  }

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      if (!can(req.ctx.permissions, `${cfg.permission}:write`)) {
        throw new ApiError(403, `Missing permission: ${cfg.permission}:write`, 'forbidden');
      }
      const data = sanitise(req.body, cfg, 'create');
      const created = await withTransaction(async (client) => {
        if (cfg.codeSeq) data.code = await nextCode(req.ctx.tenantId, cfg.codeSeq, client);
        if (cfg.beforeCreate) {
          const patch = await cfg.beforeCreate(data, req.ctx, client);
          if (patch) Object.assign(data, patch);
        }
        const cols = ['tenant_id', ...Object.keys(data)];
        const values = [req.ctx.tenantId, ...Object.values(data)];
        const placeholders = cols.map((_, i) => `$${i + 1}`);
        const inserted = await client.query(
          `INSERT INTO ${cfg.table} (${cols.map(quote).join(',')})
           VALUES (${placeholders.join(',')}) RETURNING *`,
          values,
        );
        const row = inserted.rows[0];
        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity,
            entityId: row.id,
            action: 'create',
            summary: `Created ${entity} ${row.code ?? row.name ?? row.id}`,
            changes: data,
            ip: req.ip,
          },
          client,
        );
        if (cfg.afterWrite) await cfg.afterWrite(row, req.ctx, 'create', client);
        return row;
      });
      res.status(201).json({ data: created });
    }),
  );

  router.patch(
    '/:id',
    asyncHandler(async (req, res, next) => {
      if (!UUID_RE.test(req.params.id)) return next();
      if (!can(req.ctx.permissions, `${cfg.permission}:write`)) {
        throw new ApiError(403, `Missing permission: ${cfg.permission}:write`, 'forbidden');
      }
      const data = sanitise(req.body, cfg, 'update');
      if (Object.keys(data).length === 0) throw badRequest('No valid fields supplied');
      const updated = await withTransaction(async (client) => {
        const existing = await client.query(
          `SELECT * FROM ${cfg.table} WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
          [req.ctx.tenantId, req.params.id],
        );
        if (!existing.rows[0]) throw notFound();
        if (cfg.beforeUpdate) {
          const patch = await cfg.beforeUpdate(data, existing.rows[0], req.ctx, client);
          if (patch) Object.assign(data, patch);
        }
        const keys = Object.keys(data);
        const sets = keys.map((k, i) => `${quote(k)} = $${i + 3}`);
        const values = [req.ctx.tenantId, req.params.id, ...Object.values(data)];
        const res2 = await client.query(
          `UPDATE ${cfg.table} SET ${sets.join(', ')}
           WHERE tenant_id = $1 AND id = $2 RETURNING *`,
          values,
        );
        const row = res2.rows[0];
        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity,
            entityId: row.id,
            action: 'update',
            summary: `Updated ${entity} ${row.code ?? row.name ?? row.id}`,
            changes: data,
            ip: req.ip,
          },
          client,
        );
        if (cfg.afterWrite) await cfg.afterWrite(row, req.ctx, 'update', client);
        return row;
      });
      res.json({ data: updated });
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res, next) => {
      if (!UUID_RE.test(req.params.id)) return next();
      if (!can(req.ctx.permissions, `${cfg.permission}:delete`)) {
        throw new ApiError(403, `Missing permission: ${cfg.permission}:delete`, 'forbidden');
      }
      await withTransaction(async (client) => {
        const existing = await client.query(
          `SELECT * FROM ${cfg.table} WHERE tenant_id = $1 AND id = $2`,
          [req.ctx.tenantId, req.params.id],
        );
        if (!existing.rows[0]) throw notFound();
        try {
          await client.query(`DELETE FROM ${cfg.table} WHERE tenant_id = $1 AND id = $2`, [
            req.ctx.tenantId,
            req.params.id,
          ]);
        } catch (err: any) {
          if (err.code === '23503') {
            throw conflict('This record is referenced by other records and cannot be deleted.');
          }
          throw err;
        }
        await recordAudit(
          {
            tenantId: req.ctx.tenantId,
            userId: req.ctx.userId,
            userName: req.ctx.userName,
            entity,
            entityId: req.params.id,
            action: 'delete',
            summary: `Deleted ${entity} ${existing.rows[0].code ?? existing.rows[0].name ?? req.params.id}`,
            ip: req.ip,
          },
          client,
        );
      });
      res.status(204).send();
    }),
  );

  return router;
}
