import { PoolClient } from 'pg';
import { pool, withTransaction } from '../db';
import { notify, recordAudit } from './audit';
import { forbidden } from './http';

export interface QuotationApprovalPolicy {
  level2MinDiscountPct: number;
  level2MinTotal: number;
  reminderAfterHours: number;
  escalateAfterHours: number;
}

export const DEFAULT_QUOTATION_APPROVAL_POLICY: QuotationApprovalPolicy = {
  level2MinDiscountPct: 15,
  level2MinTotal: 1_000_000,
  reminderAfterHours: 12,
  escalateAfterHours: 24,
};

export async function getQuotationApprovalPolicy(
  tenantId: string,
  client?: PoolClient,
): Promise<QuotationApprovalPolicy> {
  const run = client ? client.query.bind(client) : pool.query.bind(pool);
  const res = await run<{ settings: any }>('SELECT settings FROM tenants WHERE id = $1', [tenantId]);
  const stored = res.rows[0]?.settings?.quotation_approval ?? {};
  return {
    level2MinDiscountPct: Math.max(0, Math.min(100, Number(stored.level2MinDiscountPct ?? DEFAULT_QUOTATION_APPROVAL_POLICY.level2MinDiscountPct))),
    level2MinTotal: Math.max(0, Number(stored.level2MinTotal ?? DEFAULT_QUOTATION_APPROVAL_POLICY.level2MinTotal)),
    reminderAfterHours: Math.max(1, Number(stored.reminderAfterHours ?? DEFAULT_QUOTATION_APPROVAL_POLICY.reminderAfterHours)),
    escalateAfterHours: Math.max(1, Number(stored.escalateAfterHours ?? DEFAULT_QUOTATION_APPROVAL_POLICY.escalateAfterHours)),
  };
}

export function isUserCurrentlyOoo(preferences: any, todayIso = new Date().toISOString().slice(0, 10)): boolean {
  const avail = preferences?.availability;
  if (!avail || avail.ooo_enabled !== true) return false;
  const start = avail.ooo_start ? String(avail.ooo_start).slice(0, 10) : null;
  const end = avail.ooo_end ? String(avail.ooo_end).slice(0, 10) : null;
  if (start && todayIso < start) return false;
  if (end && todayIso > end) return false;
  return true;
}

export interface SelectedApprover {
  approverId: string | null;
  delegatedFrom: string | null;
  approverName: string | null;
}

export async function selectEligibleApprover(opts: {
  tenantId: string;
  permission: string;
  excludeUserIds?: (string | null | undefined)[];
  preferredStage?: 'manager' | 'director' | 'finance' | 'escalated';
  client?: PoolClient;
}): Promise<SelectedApprover> {
  const run = opts.client ? opts.client.query.bind(opts.client) : pool.query.bind(pool);
  const excluded = new Set(
    (opts.excludeUserIds ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const [mod] = opts.permission.split(':');
  const modWildcard = `${mod}:*`;

  const candidatesRes = await run<{
    user_id: string;
    full_name: string;
    role_code: string;
    preferences: any;
  }>(
    `SELECT tu.user_id, u.full_name, r.code AS role_code, u.preferences
       FROM tenant_users tu
       JOIN roles r ON r.id = tu.role_id
       JOIN users u ON u.id = tu.user_id
      WHERE tu.tenant_id = $1
        AND tu.status = 'active'
        AND u.status = 'active'
        AND ('*' = ANY(r.permissions) OR $2 = ANY(r.permissions) OR $3 = ANY(r.permissions))`,
    [opts.tenantId, opts.permission, modWildcard],
  );

  const stageOrder: Record<string, string[]> = {
    manager: ['sales_manager', 'sales_director', 'tenant_admin', 'platform_admin', 'finance_manager'],
    director: ['sales_director', 'finance_manager', 'tenant_admin', 'platform_admin', 'sales_manager'],
    finance: ['finance_manager', 'tenant_admin', 'platform_admin', 'sales_director'],
    escalated: ['sales_director', 'tenant_admin', 'platform_admin', 'finance_manager', 'sales_manager'],
  };
  const priorityList = stageOrder[opts.preferredStage ?? 'manager'] ?? stageOrder.manager;

  const eligible = candidatesRes.rows
    .filter((c) => !excluded.has(c.user_id))
    .sort((a, b) => {
      const ia = priorityList.indexOf(a.role_code);
      const ib = priorityList.indexOf(b.role_code);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

  if (eligible.length === 0) {
    return { approverId: null, delegatedFrom: null, approverName: null };
  }

  const byId = new Map(eligible.map((c) => [c.user_id, c]));
  const todayIso = new Date().toISOString().slice(0, 10);

  for (const cand of eligible) {
    if (!isUserCurrentlyOoo(cand.preferences, todayIso)) {
      return { approverId: cand.user_id, delegatedFrom: null, approverName: cand.full_name };
    }
    const delegateId = cand.preferences?.availability?.delegate_user_id;
    if (typeof delegateId === 'string' && !excluded.has(delegateId)) {
      const del = byId.get(delegateId);
      if (del && !isUserCurrentlyOoo(del.preferences, todayIso)) {
        return {
          approverId: del.user_id,
          delegatedFrom: cand.user_id,
          approverName: del.full_name,
        };
      }
    }
  }

  // Every eligible approver is marked OOO; fallback to highest-priority non-excluded approver
  return {
    approverId: eligible[0].user_id,
    delegatedFrom: null,
    approverName: eligible[0].full_name,
  };
}

export function assertNotSelfApproval(
  actorUserId: string,
  requestedBy?: string | null,
  ownerId?: string | null,
  actionLabel = 'approve or reject',
) {
  if ((requestedBy && requestedBy === actorUserId) || (ownerId && ownerId === actorUserId)) {
    throw forbidden(`Self-approval is not permitted: you cannot ${actionLabel} your own quotation or request.`);
  }
}

export async function evaluateQuotationApprovalRules(
  tenantId: string,
  quotationId: string,
  quotationTotal: number,
  client: PoolClient,
) {
  const [policy, discRes] = await Promise.all([
    getQuotationApprovalPolicy(tenantId, client),
    client.query<{ max_disc: string | null }>(
      `SELECT COALESCE(MAX(discount_pct), 0)::text AS max_disc
         FROM quotation_items
        WHERE tenant_id = $1 AND quotation_id = $2`,
      [tenantId, quotationId],
    ),
  ]);

  const maxDiscountPct = Number(discRes.rows[0]?.max_disc ?? 0);
  const total = Number(quotationTotal ?? 0);
  const triggers: string[] = [];

  if (maxDiscountPct > policy.level2MinDiscountPct) {
    triggers.push(`Max line discount ${maxDiscountPct}% exceeds ${policy.level2MinDiscountPct}% threshold`);
  }
  if (total >= policy.level2MinTotal) {
    triggers.push(`Deal value ₹${total.toLocaleString('en-IN')} meets/exceeds ₹${policy.level2MinTotal.toLocaleString('en-IN')} director threshold`);
  }

  const totalLevels = triggers.length > 0 ? 2 : 1;
  return {
    totalLevels,
    maxDiscountPct,
    total,
    triggers,
    policy,
  };
}

export async function processApprovalEscalations(targetTenantId?: string): Promise<{
  reminded: number;
  escalated: number;
}> {
  let reminded = 0;
  let escalated = 0;

  await withTransaction(async (client) => {
    const pendingRes = await client.query<{
      id: string;
      tenant_id: string;
      entity: string;
      entity_id: string;
      entity_code: string | null;
      action_type: string;
      title: string;
      amount: string;
      requested_by: string | null;
      approver_id: string | null;
      stage: string;
      level: number;
      total_levels: number;
      escalate_after: string | null;
      reminded_at: string | null;
      escalated_at: string | null;
      created_at: string;
    }>(
      `SELECT id, tenant_id, entity, entity_id, entity_code, action_type, title, amount,
              requested_by, approver_id, stage, level, total_levels,
              escalate_after, reminded_at, escalated_at, created_at
         FROM approvals
        WHERE status = 'pending'
          AND ($1::uuid IS NULL OR tenant_id = $1)
        FOR UPDATE`,
      [targetTenantId ?? null],
    );

    const policyCache = new Map<string, QuotationApprovalPolicy>();

    for (const ap of pendingRes.rows) {
      let policy = policyCache.get(ap.tenant_id);
      if (!policy) {
        policy = await getQuotationApprovalPolicy(ap.tenant_id, client);
        policyCache.set(ap.tenant_id, policy);
      }

      const nowMs = Date.now();
      const createdMs = new Date(ap.created_at).getTime();
      const reminderCutoff = createdMs + policy.reminderAfterHours * 3_600_000;

      if (!ap.reminded_at && ap.approver_id && nowMs >= reminderCutoff) {
        await client.query(`UPDATE approvals SET reminded_at = now() WHERE id = $1`, [ap.id]);
        await notify(
          ap.tenant_id,
          ap.approver_id,
          `Reminder: ${ap.title}`,
          `Approval has been waiting over ${policy.reminderAfterHours}h.`,
          ap.entity === 'quotations' ? `/quotations/${ap.entity_id}` : '/approvals',
          'warning',
          client,
        );
        reminded++;
      }

      if (!ap.escalated_at && ap.escalate_after && nowMs >= new Date(ap.escalate_after).getTime()) {
        let ownerId: string | null = null;
        if (ap.entity === 'quotations') {
          const qOwner = await client.query<{ owner_id: string | null }>(
            'SELECT owner_id FROM quotations WHERE tenant_id = $1 AND id = $2',
            [ap.tenant_id, ap.entity_id],
          );
          ownerId = qOwner.rows[0]?.owner_id ?? null;
        }
        const perm = ap.entity === 'invoices' ? 'invoices:approve' : 'quotations:approve';
        const nextApprover = await selectEligibleApprover({
          tenantId: ap.tenant_id,
          permission: perm,
          excludeUserIds: [ap.approver_id, ap.requested_by, ownerId],
          preferredStage: 'escalated',
          client,
        });

        const nextDeadline = new Date(nowMs + policy.escalateAfterHours * 3_600_000).toISOString();
        if (nextApprover.approverId) {
          await client.query(
            `UPDATE approvals
                SET approver_id = $2,
                    delegated_from = COALESCE(delegated_from, $3),
                    escalated_at = now(),
                    stage = 'escalated',
                    escalate_after = $4
              WHERE id = $1`,
            [ap.id, nextApprover.approverId, ap.approver_id, nextDeadline],
          );
          await notify(
            ap.tenant_id,
            nextApprover.approverId,
            `Escalated approval: ${ap.title}`,
            `Auto-escalated after timeout (level ${ap.level}/${ap.total_levels}).`,
            ap.entity === 'quotations' ? `/quotations/${ap.entity_id}` : '/approvals',
            'danger',
            client,
          );
        } else {
          await client.query(
            `UPDATE approvals SET escalated_at = now(), escalate_after = $2 WHERE id = $1`,
            [ap.id, nextDeadline],
          );
        }

        if (ap.requested_by) {
          await notify(
            ap.tenant_id,
            ap.requested_by,
            `Approval escalated: ${ap.entity_code ?? ap.title}`,
            nextApprover.approverName
              ? `Reassigned to ${nextApprover.approverName} after approval SLA timeout.`
              : `Escalated after approval SLA timeout.`,
            '/approvals',
            'info',
            client,
          );
        }

        await recordAudit(
          {
            tenantId: ap.tenant_id,
            entity: 'approvals',
            entityId: ap.id,
            action: 'escalate',
            summary: `Auto-escalated ${ap.title}${nextApprover.approverName ? ` to ${nextApprover.approverName}` : ''}`,
            changes: {
              previous_approver: ap.approver_id,
              new_approver: nextApprover.approverId,
              level: ap.level,
            },
          },
          client,
        );
        escalated++;
      }
    }
  });

  return { reminded, escalated };
}
