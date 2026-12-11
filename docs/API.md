# Peoplehub — API

Base URL `/api/v1`. JSON in, JSON out. Authenticate with `Authorization: Bearer <jwt>`.

Errors always look the same:

```json
{ "error": { "code": "forbidden", "message": "Missing permission: invoices:write" } }
```

Codes: `bad_request` 400 · `unauthorized` 401 · `forbidden` 403 · `not_found` 404 · `conflict` 409 ·
`internal_error` 500.

## Conventions

```
GET /:resource?q=&page=1&pageSize=25&sort=created_at&dir=desc&status=&owner=me&from=&to=
→ { "data": [...], "meta": { "page": 1, "pageSize": 25, "total": 137 } }

GET /:resource/export?...   → text/csv
GET /:resource/:id          → { "data": {...} }
POST /:resource             → 201 { "data": {...} }
PATCH /:resource/:id        → { "data": {...} }
DELETE /:resource/:id       → 204
```

## Auth

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/auth/login` | `{ email, password }` → `{ token, user, tenant, tenants }` |
| POST | `/auth/demo-login` | `{ email }`, only when `DEMO_MODE=true` |
| GET | `/auth/me` | user, tenant, subscription, permissions, entitlements, tenant list |
| POST | `/auth/switch-tenant` | `{ tenantId }` → new token |
| POST | `/auth/change-password` | `{ currentPassword, newPassword }` |

## Workspace

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/dashboard` | headline KPIs, pipeline, revenue, lead sources, tasks, audit feed, notifications |
| GET | `/dashboard/notifications` | last 30 |
| POST | `/dashboard/notifications/:id/read` | mark read |
| GET | `/search?q=` | global search across permitted entities |
| GET | `/team` | workspace members (for owner pickers) |

## Sales CRM

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST/PATCH/DELETE | `/leads`, `/leads/:id` | scored on create |
| POST | `/leads/:id/assign` | `{ ownerId }` — notifies the new owner |
| POST | `/leads/:id/disqualify` | `{ reason }` mandatory |
| POST | `/leads/:id/convert` | `{ accountId?, accountName?, amount?, opportunityName? }`; 400 without product interest |
| GET/POST/PATCH/DELETE | `/accounts`, `/accounts/:id` | |
| GET | `/accounts/:id/360` | account + contacts, opportunities, invoices, projects, tickets, contracts, activities, lifetime revenue |
| GET/POST/PATCH/DELETE | `/contacts`, `/contacts/:id` | |
| GET/POST/PATCH/DELETE | `/opportunities`, `/opportunities/:id` | |
| GET | `/opportunities/board` | grouped by stage with values |
| PATCH | `/opportunities/:id/stage` | `{ stage, lostReason?, amount?, expectedCloseOn? }` |
| GET/POST/PATCH/DELETE | `/activities`, `/activities/:id` | |
| POST | `/activities/:id/complete` | |
| GET | `/activities/calendar?from=&to=` | |

## Commercial

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST/PATCH/DELETE | `/products`, `/products/:id` | |
| GET/POST/PATCH/DELETE | `/price-lists`, `/price-lists/:id` | |
| GET/POST | `/price-lists/:id/items` | |
| GET | `/quotations` | list with totals |
| GET | `/quotations/:id` | document + items + supplier |
| POST | `/quotations` | `{ title, account_id, place_of_supply, items: [...] }` — totals computed server-side |
| PATCH | `/quotations/:id` | header fields and/or `items` (replace all lines); recalculates |
| POST | `/quotations/:id/send` | draft → sent, raises an approval |
| POST | `/quotations/:id/approve` | needs `quotations:approve` |
| POST | `/quotations/:id/convert-to-order` | approved only |
| GET/POST/PATCH/DELETE | `/sales-orders`, `/sales-orders/:id` | |
| GET/POST/PATCH/DELETE | `/contracts`, `/contracts/:id` | |
| GET | `/contracts/renewals/upcoming` | inside the notice window |
| GET | `/gst-states` | state code list |

Quotation line shape:

```json
{ "product_id": "uuid|null", "description": "Coreenact ERP — Professional",
  "hsn_sac": "998314", "quantity": 10, "unit_price": 18000,
  "discount_pct": 5, "gst_rate": 18 }
```

## Finance

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/invoices` | filters `status`, `doc_type`, `account_id`, `q`, `overdue=true`; meta carries summed total and balance |
| GET | `/invoices/:id` | document + items + payments + supplier |
| POST | `/invoices` | `{ account_id, doc_type, place_of_supply?, items: [...] }` |
| POST | `/invoices/:id/issue` | draft → issued, sets receivable |
| POST | `/invoices/:id/convert-to-tax-invoice` | voids the proforma, raises a tax invoice |
| POST | `/invoices/from-quotation/:quotationId` | `{ doc_type? }` |
| GET | `/payments` | receipts with allocation counts |
| POST | `/payments` | `{ account_id, amount, mode, reference, received_on?, allocations: [{ invoiceId, amount }] }` |
| POST | `/payments/:id/allocate` | `{ invoiceId, amount }` for unapplied cash |
| GET | `/finance/aging` | buckets 0–30 / 31–60 / 61–90 / 90+ per customer |
| GET | `/finance/gst-summary` | taxable value, CGST/SGST/IGST by month |
| GET | `/finance/collections` | recent receipts + invoices due in 15 days |

## Delivery

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST/PATCH/DELETE | `/projects`, `/projects/:id` | |
| GET | `/projects/:id` | project + milestones + tasks + tickets + invoices |
| POST | `/projects/:id/milestones/seed` | Advance → FRD → Development → UAT → Go-live |
| POST | `/projects/:id/milestones` | custom milestone |
| PATCH | `/projects/:id/milestones/:milestoneId` | completing one recalculates project progress |
| POST | `/projects/:id/tasks` | |
| PATCH | `/projects/:id/tasks/:taskId` | status, logged hours, assignee |

## Support

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST/PATCH/DELETE | `/tickets`, `/tickets/:id` | SLA targets set from priority on create |
| GET | `/tickets/:id` | ticket + comments |
| POST | `/tickets/:id/comments` | `{ body, isInternal }`; first reply starts the response clock |
| POST | `/tickets/:id/resolve` | `{ resolution, csat? }` → breach calculation |
| GET | `/support/sla-summary` | open/breaching by priority, load by agent |

## Growth

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST/PATCH/DELETE | `/campaigns`, `/campaigns/:id` | list carries ROI and open rate |
| GET | `/campaigns/:id` | members + attributed leads |
| POST | `/campaigns/:id/members` | `{ contactIds: [] }` |
| GET/POST/PATCH/DELETE | `/partners`, `/partners/:id` | |
| GET/POST/PATCH/DELETE | `/deal-registrations`, `/deal-registrations/:id` | commission auto-calculated |
| POST | `/deal-registrations/:id/decide` | `{ decision, comments? }` |
| GET | `/partners/commissions/summary` | pipeline, won value, commission due |

## Automation

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST/PATCH/DELETE | `/workflows`, `/workflows/:id` | |
| POST | `/workflows/:id/toggle` | enable/disable |
| GET | `/approvals` | pending first |
| POST | `/approvals/:id/decide` | `{ decision: approved\|rejected, comments? }` — flips the gated entity |

## Reports

`/reports/executive`, `/reports/sales`, `/reports/revenue`, `/reports/forecast`, `/reports/projects`,
`/reports/support`, `/reports/marketing` — all need `reports:read`.

## Portal

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/portal/accounts` | accounts with portal users and open invoices |
| GET | `/portal/:accountId` | customer-facing invoices, tickets, projects, contracts, contacts, documents |
| POST | `/portal/:accountId/tickets` | `{ subject, description, priority? }` |

## Administration

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST | `/admin/users` | membership list, invite |
| PATCH/DELETE | `/admin/users/:userId` | role, title, status; removal |
| GET/POST | `/admin/roles` | role catalogue + module/action matrix |
| PATCH | `/admin/roles/:id` | tenant-owned roles only |
| GET/POST | `/admin/tenants` | platform admin only |
| PATCH/DELETE | `/admin/tenants/:id` | status, plan, module entitlements; permanent SaaS tenant removal |
| POST | `/admin/tenants/:id/login` | platform admin direct sign-in to any active tenant |
| GET/PATCH | `/admin/settings` | legal identity, GSTIN, branding |
| GET | `/admin/audit` | last 200 entries, filter by entity or text |
| GET | `/health` | liveness + database check |

## flo AI Intelligence Layer

All endpoints require authentication, strict tenant scoping, and `ai:*` permissions.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/ai/command-centre` | role-aware KPIs, deterministic predictive scoring, live recommendations, agent catalog & quota |
| POST | `/ai/ask` | `{ message, conversationId?, module?, entityId? }` — Ask flo Q&A grounded in authorized live CRM data |
| GET | `/ai/conversations`, `/ai/conversations/:id` | user's saved Ask flo sessions and messages |
| POST | `/ai/copilot` | `{ module, task, entityId?, instructions? }` — contextual drafting, summaries, triage & status reports |
| POST | `/ai/agents/:agentKey/run` | run one of 8 agents (`lead`, `sales`, `marketing`, `support`, `project`, `finance`, `renewal`, `management`) |
| GET | `/ai/actions` | list AI-proposed CRM actions (`?status=pending\|executed\|rejected`) |
| POST | `/ai/actions/:id/approve` | requires `ai:approve` + target module write permission; executes real CRM mutation and records audit log |
| POST | `/ai/actions/:id/reject` | requires `ai:approve`; declines pending AI action |
| GET | `/ai/analytics` | 30-day AI adoption, request/token metering, cost estimate, approval rate & control matrix |
| GET/POST/DELETE | `/ai/knowledge`, `/ai/knowledge/:id` | tenant-scoped company knowledge base used by flo for support and sales grounding |

