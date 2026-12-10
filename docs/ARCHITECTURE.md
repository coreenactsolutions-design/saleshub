# Peoplehub — architecture

## 1. Shape of the system

Peoplehub is a **modular monolith**: a single Node/Express API and a single React SPA, organised by
business domain rather than by technical layer. One deployment serves both the internal Coreenact
workspace and every SaaS tenant.

```
Browser (React 19 SPA)
        │  fetch /api/v1/**  ·  Bearer JWT
        ▼
Express app
  middleware/authenticate      → verifies JWT, loads membership + role + permissions + tenant
  middleware/requirePermission → per-route permission guard
  modules/<domain>/routes      → business logic, validation, transactions
  core/                        → GST engine, numbering, audit, permissions, resource engine
        │  pg pool (max 10)
        ▼
PostgreSQL 16  — one database, tenant_id on every business table
```

Why not microservices: the domains share one customer record and one financial ledger. Cross-domain
operations (won opportunity → project + order + milestone invoice) must be transactional. A modular
monolith keeps those atomic and keeps the operational surface small.

## 2. Tenancy

Two operating models, one codebase:

| | Internal workspace | SaaS tenant |
| --- | --- | --- |
| Example | Coreenact Solutions | Nimbus Retail |
| Users | Employees | The customer's own users |
| Data | Coreenact's own pipeline, invoices, projects | The tenant's own records only |
| Billing | Not billed | Subscription + module entitlements |

**Isolation model.** Every business table has `tenant_id NOT NULL` and every query in the data layer
takes the tenant from the authenticated context — never from the request body. Cross-tenant reads are
only possible for a user flagged `is_platform_admin`, and only through the explicit
`X-Tenant-Id` header on the tenant administration endpoints.

**Provisioning** (`POST /admin/tenants`) runs in one transaction: create the tenant row, insert the
full default role set scoped to that tenant, create a subscription with module entitlements, create
or attach the first user, and add the owner membership.

**Entitlements.** `subscriptions.modules` lists the modules a tenant bought. The frontend uses them
for navigation, and they are available to the API for module-level gating.

**Path to database-per-tenant.** The spec calls for dedicated tenant databases. The application talks
to Postgres only through `src/db/index.ts`, and every query is already tenant-scoped, so the isolation
boundary can be moved down to one database per tenant by resolving a connection from the tenant
context in that module. `db/rls.sql` provides the intermediate step (row-level security enforced by
Postgres itself).

## 3. Identity, sessions, authorisation

- `POST /auth/login` verifies a bcrypt hash, returns a JWT (`sub` = user, `tenantId`) plus the user's
  memberships. Multi-workspace users switch with `POST /auth/switch-tenant`, which issues a new token.
- `authenticate` re-loads the membership, role, tenant status and subscription on **every** request.
  Nothing about permissions is trusted from the client.
- `requirePermission('invoices:write')` guards each route. Permissions are `module:action` strings
  with `*` and `module:*` wildcards.
- Eleven default roles ship with the product: platform admin, workspace admin, sales director, sales
  manager, sales rep, finance manager, delivery manager, support agent, marketing manager, partner
  manager, analyst. Roles are per-tenant rows, so a customer can edit or clone them.
- Record-level scope is applied in queries (`owner=me`, tenant predicate). Field-level masking is the
  next step on this axis.

## 4. Request lifecycle for a write

```
POST /api/v1/quotations/:id/approve
  → authenticate            membership, tenant active, permissions loaded
  → requirePermission       quotations:approve
  → withTransaction
      SELECT … FOR UPDATE   lock the quotation
      business rule check   status must be draft/sent
      UPDATE quotations     status=approved, approved_by, approved_at
      UPDATE approvals      close the pending request
      INSERT audit_log      who approved what, when
      INSERT notifications  notify the owner
    COMMIT
  → 200 { data: … }
```

Anything touching money or multiple rows follows this pattern. Partial writes are impossible.

## 5. Financial engine

**GST (`core/gst.ts`)** — the only place money is calculated:

- line: `gross = qty × rate`, `discount = gross × disc%`, `taxable = gross − discount`, `tax = taxable × gst%`
- intra-state: `CGST = SGST = tax / 2`; inter-state: `IGST = tax`
- document total is rounded to the nearest rupee; the difference is stored as `round_off`
- place of supply vs the supplier's state code decides intra/interstate (`isInterstate`)

Quotations and invoices store `subtotal`, `discount_total`, `taxable_value`, `cgst`, `sgst`, `igst`,
`round_off`, `total` — a full audit trail of how the number was produced.

**Numbering** (`core/numbering.ts`) — `sequences(tenant_id, name, prefix, next_value)` is upserted with
`ON CONFLICT … DO UPDATE … RETURNING` inside the caller's transaction. Two concurrent requests can
never receive the same document number.

**Posting** — invoices, receipts and allocations are written in one transaction; invoice
`amount_paid` and `balance` are derived at write time, and a payment allocation can never exceed the
outstanding balance.

**Document states** — `draft → issued → partially_paid → paid`, plus `overdue` (derived),
`void`, `cancelled`. A proforma is never a tax document; `convert-to-tax-invoice` voids the proforma
and raises a statutory invoice with a new number.

## 6. Business rules enforced server-side

| Rule | Where |
| --- | --- |
| A lead cannot convert without product interest | `POST /leads/:id/convert` |
| Disqualification needs a reason | `POST /leads/:id/disqualify` |
| Lost opportunities need a lost reason; won deals are locked | `PATCH /opportunities/:id/stage` |
| Only approved quotations become sales orders | `POST /quotations/:id/convert-to-order` |
| Approved quotations are locked against edits | `PATCH /quotations/:id` |
| Allocation cannot exceed an invoice balance | `POST /payments` |
| SLA targets derive from priority | tickets `beforeCreate` + `/resolve` |
| Deleting a referenced record is refused with a clear message | resource engine (FK 23503) |

## 7. Automation and approvals

`workflows` holds trigger → condition → action definitions with a run counter; the catalogue is
managed in the UI. `approvals` is a working engine: sending a quotation above the threshold creates a
pending approval for the first user whose role can approve, and deciding it flips the quotation state
in the same transaction. Scheduled workflows (renewal reminders, overdue chasing) are catalogue-only
until a queue worker is added — Redis + BullMQ is the intended transport.

## 8. Frontend architecture

- **Config-driven lists.** `src/lib/resources.ts` declares columns, fields, filters and permissions per
  entity; `ResourcePage` renders toolbar, table, pagination, CSV export and the record drawer from
  that config. New CRUD screens are a config entry, not a new component.
- **Hand-built screens** where the workflow is not generic: dashboard, opportunity kanban with
  drag-and-drop, quotation builder with live GST preview, invoice document view, project milestones,
  ticket thread, reports, admin and portal.
- **Server state** lives in TanStack Query with keys per resource; mutations invalidate the affected
  keys so lists and dashboards stay consistent.
- **Design system** in `src/index.css`: tokens for light/dark, then primitives (card, button, input,
  badge, table, drawer, modal, kanban, timeline) so screens stay visually consistent.
- **Permission-aware UI.** Navigation, actions and drawers check `can('module:action')`; the API
  enforces the same strings, so the UI can never grant more than the backend allows.

## 9. Failure behaviour

- `ApiError` carries status + machine code; the SPA surfaces the message inline and as a toast.
- Unique violations (409) and foreign-key violations (409 with a human message) are translated in the
  error middleware; unknown errors return a safe 500 without leaking internals.
- 401 from any call clears the token and redirects to `/login`.
- Every mutation writes an audit entry, so a failed business action is still traceable.
