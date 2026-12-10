# Peoplehub — database

PostgreSQL 16. One schema (`public`), `uuid` primary keys (`gen_random_uuid()`, built in since PG13),
`timestamptz` timestamps, `numeric(14,2)` for money, `text` + `CHECK` for enumerations, `text[]` for
multi-value fields (product interest, permissions, entitlements).

Every business table carries `tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE`, and
every unique business key is scoped: `UNIQUE (tenant_id, code)`.

## Platform tables (not tenant-scoped)

| Table | Purpose |
| --- | --- |
| `tenants` | Workspace: code, legal name, mode (`internal`/`saas`), plan, GSTIN, PAN, state code, branding, settings JSONB |
| `users` | Global identity: email, bcrypt hash, platform-admin flag, last login |
| `roles` | Permission set per tenant (`permissions text[]`), system roles flagged |
| `tenant_users` | Membership: user ↔ tenant ↔ role, title, status |
| `subscriptions` | Plan, module entitlements, seats, MRR, renewal date |
| `audit_log` | Append-only trail: tenant, user, entity, action, summary, changes JSONB, IP |
| `notifications` | Per-user or broadcast messages with read state |

## Sales

| Table | Notes |
| --- | --- |
| `accounts` | GSTIN, PAN, billing/shipping, credit terms and limit, classification, health score, parent account |
| `contacts` | First/middle/last, designation, decision-maker flag, reports-to, channel preference, consent flags |
| `leads` | Source, channel, campaign/partner link, product interest array, BANT fields, score, owner, territory, status, disqualify reason, conversion links |
| `opportunities` | Stage, probability, amount, expected close, product interest, competitors, next step, lost reason |
| `activities` | Task/call/meeting/email/demo/follow-up, due date, priority, status, polymorphic links (account, contact, lead, opportunity, ticket) |

## Commercial

| Table | Notes |
| --- | --- |
| `products` | Type, category, HSN/SAC, list/cost price, GST rate, billing model |
| `price_lists`, `price_list_items` | Dated price books with per-product overrides |
| `quotations`, `quotation_items` | Full tax breakdown per document; line-level HSN, qty, rate, discount, GST |
| `sales_orders` | Confirmed commitments with billing plan (`100_advance`, `milestone`, `net_30`) |
| `contracts` | AMC / warranty / support / licence / MSA with renewal notice window |

## Finance

| Table | Notes |
| --- | --- |
| `invoices` | `doc_type` (`proforma`/`tax_invoice`/`credit_note`), place of supply, interstate flag, full tax breakdown, paid/balance, lifecycle status |
| `invoice_items` | Line detail incl. HSN/SAC and GST rate |
| `payments` | Receipt with mode, reference, unallocated balance |
| `payment_allocations` | Payment ↔ invoice with amount — the subledger that keeps balances honest |

## Delivery and service

| Table | Notes |
| --- | --- |
| `projects` | Type, status, budget, spend, progress, health, links to account/order |
| `project_milestones` | Phase (`advance`, `frd`, `development`, `uat`, `go_live`, `support`), amount, invoice %, status |
| `project_tasks` | Assignee, status, estimate/logged hours |
| `tickets` | Priority, severity, category, billing type, SLA targets, first response, resolution, breach flag, CSAT |
| `ticket_comments` | Conversation with internal-note flag |

## Growth

| Table | Notes |
| --- | --- |
| `campaigns` | Type, channel, audience, budget/spend, sent/opened/clicked, leads created, attributed revenue |
| `campaign_members` | Contact ↔ campaign with engagement status |
| `partners` | Type, tier, region, commission % |
| `deal_registrations` | Partner deal with value, commission %, status, approval trail |

## Automation and platform extras

| Table | Notes |
| --- | --- |
| `workflows` | Entity, trigger, condition, action, active flag, run counter |
| `approvals` | Entity + entity_id, amount, requester, approver, status, decision comment |
| `documents` | Attachment metadata linked to any entity |
| `portal_users` | Customer-portal identities per account/contact |
| `sequences` | Per-tenant document numbering (`PK tenant_id + name`) |

## Relationship highlights

```
tenants 1─n tenant_users n─1 users          tenants 1─n roles
accounts 1─n contacts         accounts 1─n opportunities 1─n quotations 1─n quotation_items
quotations 1─1 sales_orders   quotations 1─n invoices 1─n invoice_items
invoices n─n payments  (payment_allocations)
accounts 1─n projects 1─n project_milestones / project_tasks
accounts 1─n tickets 1─n ticket_comments
partners 1─n deal_registrations n─1 opportunities
```

## Indexes worth knowing

`leads(tenant_id, status)`, `opportunities(tenant_id, stage)`, `invoices(tenant_id, account_id)`,
`contacts(account_id)`, `activities(tenant_id, owner_id, status)`, `audit_log(tenant_id, created_at DESC)`,
`tenant_users(tenant_id)`.

## Migrations

`backend/db/schema.sql` is idempotent (`CREATE TABLE IF NOT EXISTS`) and is applied by
`npm run db:migrate`. `--reset` drops and recreates the schema. For a production rollout, split future
changes into numbered migration files and track them in a `schema_migrations` table.
