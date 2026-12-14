import { PoolClient } from 'pg';
import { AuthContext } from '../middleware/auth';
import { badRequest } from './http';
import { nextCode } from './numbering';
import { notify, recordAudit } from './audit';
import { one } from '../db';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CustomerTrigger = 'quotation_submitted' | 'quotation_approved' | 'deal_won';

export interface CustomerNameSources {
  lead?: { company_name?: string | null; contact_name?: string | null } | null;
  opportunity?: { name?: string | null } | null;
  contact?: { first_name?: string | null; last_name?: string | null } | null;
  quotation?: { title?: string | null } | null;
}

/**
 * Pure helper to determine the Customer (account) legal name from deal context
 * when automatically promoting a prospect into a Customer on quotation submission
 * or deal win.
 */
export function resolveCustomerNameFromDeal(sources: CustomerNameSources): string {
  const leadCompany = sources.lead?.company_name?.trim();
  if (leadCompany) return leadCompany;

  const oppName = sources.opportunity?.name?.trim();
  if (oppName) return oppName;

  const contactFull = [sources.contact?.first_name, sources.contact?.last_name]
    .filter((p) => typeof p === 'string' && p.trim().length > 0)
    .join(' ')
    .trim();
  if (contactFull) return contactFull;

  const leadContact = sources.lead?.contact_name?.trim();
  if (leadContact) return leadContact;

  const quoteTitle = sources.quotation?.title?.trim();
  if (quoteTitle) return quoteTitle;

  return 'Customer Account';
}

export interface EnsureCustomerResult {
  accountId: string;
  created: boolean;
  account: any;
}

/**
 * Enforces the rule: a Customer (`accounts` record) is created automatically
 * only upon Quotation Submission (or direct Approval) or Deal Won, and then
 * linked across the quotation, opportunity, contact, lead, activities, and tasks.
 */
export async function ensureCustomerAccountForDeal(
  client: PoolClient,
  ctx: AuthContext,
  opts: {
    opportunityId?: string | null;
    quotationId?: string | null;
    trigger: CustomerTrigger;
  },
): Promise<EnsureCustomerResult> {
  const quotation = opts.quotationId
    ? (
        await client.query(
          'SELECT * FROM quotations WHERE tenant_id = $1 AND id = $2',
          [ctx.tenantId, opts.quotationId],
        )
      ).rows[0] ?? null
    : null;

  const resolvedOppId = opts.opportunityId ?? quotation?.opportunity_id ?? null;
  const opportunity = resolvedOppId
    ? (
        await client.query(
          'SELECT * FROM opportunities WHERE tenant_id = $1 AND id = $2',
          [ctx.tenantId, resolvedOppId],
        )
      ).rows[0] ?? null
    : null;

  const contactId: string | null = opportunity?.contact_id ?? quotation?.contact_id ?? null;
  const leadId: string | null = opportunity?.lead_id ?? null;

  const existingAccountId: string | null = opportunity?.account_id ?? quotation?.account_id ?? null;

  let account: any = null;
  let created = false;

  if (existingAccountId) {
    const accRes = await client.query(
      'SELECT * FROM accounts WHERE tenant_id = $1 AND id = $2',
      [ctx.tenantId, existingAccountId],
    );
    account = accRes.rows[0] ?? null;
    if (account && account.status === 'prospect') {
      const updated = await client.query(
        `UPDATE accounts SET status = 'active', updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [ctx.tenantId, account.id],
      );
      account = updated.rows[0] ?? account;
    }
  }

  if (!account) {
    const lead = leadId
      ? (
          await client.query(
            'SELECT * FROM leads WHERE tenant_id = $1 AND id = $2',
            [ctx.tenantId, leadId],
          )
        ).rows[0] ?? null
      : null;

    const contact = contactId
      ? (
          await client.query(
            'SELECT * FROM contacts WHERE tenant_id = $1 AND id = $2',
            [ctx.tenantId, contactId],
          )
        ).rows[0] ?? null
      : null;

    const legalName = resolveCustomerNameFromDeal({ lead, opportunity, contact, quotation });

    // Reuse an existing customer in the same tenant if the exact legal name already exists
    const existingByName = await client.query(
      `SELECT * FROM accounts
        WHERE tenant_id = $1 AND LOWER(TRIM(legal_name)) = LOWER(TRIM($2))
        LIMIT 1`,
      [ctx.tenantId, legalName],
    );

    if (existingByName.rows[0]) {
      account = existingByName.rows[0];
      if (account.status === 'prospect') {
        const activated = await client.query(
          `UPDATE accounts SET status = 'active', updated_at = now()
            WHERE tenant_id = $1 AND id = $2 RETURNING *`,
          [ctx.tenantId, account.id],
        );
        account = activated.rows[0] ?? account;
      }
    } else {
      const code = await nextCode(ctx.tenantId, 'account', client);
      const ownerId = opportunity?.owner_id ?? quotation?.owner_id ?? lead?.owner_id ?? ctx.userId;
      const inserted = await client.query(
        `INSERT INTO accounts (
           tenant_id, code, legal_name, trading_name, industry, website, phone, email,
           state_code, owner_id, status, classification
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'active','standard')
         RETURNING *`,
        [
          ctx.tenantId,
          code,
          legalName,
          lead?.company_name ?? null,
          lead?.industry ?? null,
          lead?.website ?? null,
          lead?.phone ?? contact?.phone ?? contact?.mobile ?? null,
          lead?.email ?? contact?.email ?? null,
          quotation?.place_of_supply ?? ctx.tenantStateCode,
          ownerId,
        ],
      );
      account = inserted.rows[0];
      created = true;

      const triggerLabel =
        opts.trigger === 'deal_won'
          ? 'deal won'
          : opts.trigger === 'quotation_approved'
            ? 'quotation approved'
            : 'quotation submitted';

      await recordAudit(
        {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          userName: ctx.userName,
          entity: 'accounts',
          entityId: account.id,
          action: 'auto_create',
          summary: `Auto-created customer ${account.code} (${account.legal_name}) on ${triggerLabel}`,
          changes: {
            trigger: opts.trigger,
            opportunityId: resolvedOppId,
            quotationId: quotation?.id ?? null,
          },
        },
        client,
      );

      await notify(
        ctx.tenantId,
        ownerId,
        'Customer account created',
        `${account.legal_name} (${account.code}) was automatically created on ${triggerLabel}`,
        `/accounts/${account.id}`,
        'success',
        client,
      );
    }
  }

  // Back-link related records so the customer 360 view is complete
  if (quotation && !quotation.account_id) {
    await client.query(
      `UPDATE quotations SET account_id = $3, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND account_id IS NULL`,
      [ctx.tenantId, quotation.id, account.id],
    );
  }

  if (opportunity) {
    if (!opportunity.account_id) {
      await client.query(
        `UPDATE opportunities SET account_id = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2 AND account_id IS NULL`,
        [ctx.tenantId, opportunity.id, account.id],
      );
    }
    await client.query(
      `UPDATE quotations SET account_id = $3, updated_at = now()
        WHERE tenant_id = $1 AND opportunity_id = $2 AND account_id IS NULL`,
      [ctx.tenantId, opportunity.id, account.id],
    );
    await client.query(
      `UPDATE activities SET account_id = $3
        WHERE tenant_id = $1 AND opportunity_id = $2 AND account_id IS NULL`,
      [ctx.tenantId, opportunity.id, account.id],
    );
    await client.query(
      `UPDATE tasks SET account_id = $3, updated_at = now()
        WHERE tenant_id = $1 AND opportunity_id = $2 AND account_id IS NULL`,
      [ctx.tenantId, opportunity.id, account.id],
    );
  }

  if (contactId) {
    await client.query(
      `UPDATE contacts SET account_id = $3, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND account_id IS NULL`,
      [ctx.tenantId, contactId, account.id],
    );
  }

  if (leadId) {
    await client.query(
      `UPDATE leads SET converted_account_id = $3, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 AND converted_account_id IS NULL`,
      [ctx.tenantId, leadId, account.id],
    );
  }

  return {
    accountId: account.id,
    created,
    account,
  };
}

/**
 * Validates direct POST /api/v1/accounts requests.
 * Customers cannot be created manually unless backed by a submitted/approved/accepted
 * quotation (`source_quotation_id`) or a won opportunity (`source_opportunity_id`).
 */
export async function assertCustomerCreationAllowed(
  tenantId: string,
  body: Record<string, unknown> | undefined,
): Promise<void> {
  const sourceQuotationId = String(body?.source_quotation_id ?? body?.sourceQuotationId ?? '').trim();
  const sourceOpportunityId = String(body?.source_opportunity_id ?? body?.sourceOpportunityId ?? '').trim();

  if (sourceQuotationId) {
    if (!UUID_RE.test(sourceQuotationId)) {
      throw badRequest('Invalid source quotation reference');
    }
    const q = await one<{ id: string; status: string }>(
      'SELECT id, status FROM quotations WHERE tenant_id = $1 AND id = $2',
      [tenantId, sourceQuotationId],
    );
    if (!q || !['sent', 'approved', 'accepted'].includes(q.status)) {
      throw badRequest(
        'Customer account can only be created once the linked quotation is submitted or approved.',
      );
    }
    return;
  }

  if (sourceOpportunityId) {
    if (!UUID_RE.test(sourceOpportunityId)) {
      throw badRequest('Invalid source opportunity reference');
    }
    const opp = await one<{ id: string; stage: string }>(
      'SELECT id, stage FROM opportunities WHERE tenant_id = $1 AND id = $2',
      [tenantId, sourceOpportunityId],
    );
    if (!opp || opp.stage !== 'won') {
      throw badRequest(
        'Customer account can only be created once the linked deal is marked Won.',
      );
    }
    return;
  }

  throw badRequest(
    'Customer account cannot be created until a quotation is submitted or a deal is marked Won.',
  );
}
