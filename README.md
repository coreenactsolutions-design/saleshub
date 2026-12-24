# Peoplehub

**Enterprise CRM, sales automation and commercial operations platform.**
Built by Coreenact Solutions. Product name: **Peoplehub**.

Peoplehub runs the full customer lifecycle on one record model — lead → opportunity →
quotation → sales order → GST invoice → receipt → implementation project → support ticket —
for Coreenact's own business **and** for external SaaS customers, from the same codebase.

```
React 19 + TypeScript + Vite   ·   Node + Express + TypeScript   ·   PostgreSQL 16   ·   Docker Compose
```

---

## 1. Run it

### Option A — Docker Compose (recommended)

```bash
cp .env.example .env          # then edit JWT_SECRET
docker compose up --build
```

| Service | URL |
| --- | --- |
| Web app | http://localhost:8080 |
| API | http://localhost:4000/api/v1 |
| Postgres | localhost:5432 (peoplehub / peoplehub) |

Create the schema and demo data once the containers are healthy:

```bash
docker compose exec api node dist/db/migrate.js
docker compose exec api node dist/db/seed.js
```

### Option B — local development

Requirements: Node 20+, PostgreSQL 14+.

```bash
cp .env.example .env                     # point PGPASSWORD / DATABASE_URL at your Postgres (or leave blank for embedded PGlite)
npm run install:all
npm run db:migrate                       # create schema
npm run db:seed                          # seed 3 workspaces with data
npm run dev:api                          # API on :3000
npm run dev:web                          # web on :5173 (proxies /api to :3000)
```

Reset everything: `npm run db:reset` (drops the schema, re-creates, re-seeds).

> On a low-memory machine, compile once and run the compiled scripts instead of the TS runner:
> `npm run build -w backend && node backend/dist/db/migrate.js && node backend/dist/db/seed.js`,
> then `node backend/dist/server.js`.

### Demo sign-ins

Every seeded account uses the password **`Peoplehub@123`**. The login screen also has
one-click demo personas, and `http://localhost:5173/login?demo=<email>` signs straight in.

| Email | Persona | What you see |
| --- | --- | --- |
| `shalv@coreenact.com` | Platform administrator, internal CRM | Everything, all tenants, platform admin |
| `priya.menon@coreenact.in` | Sales director | Pipeline, forecasts, approvals, partner network |
| `neha.kulkarni@coreenact.in` | Sales representative | Own leads, accounts, opportunities, quotations |
| `kavita.iyer@coreenact.in` | Finance manager | GST invoices, receipts, ageing, collections |
| `sameer.khan@coreenact.in` | Delivery manager | Projects, milestones, tasks, escalations |
| `ananya.das@coreenact.in` | Support agent | Tickets, SLA, AMC cover (no billing access) |
| `owner@nimbusretail.in` | SaaS tenant admin | Nimbus Retail workspace only — a separate tenant |

Three workspaces are seeded: **Coreenact Solutions** (internal, 11 users, full data),
**Nimbus Retail** and **Arclight Logistics** (SaaS tenants with their own users, customers,
products and documents).

---

## 2. What is implemented

Fifteen functional domains, all backed by real APIs and real data — no mock screens.

**Workspace** — role-aware dashboard (pipeline, revenue vs collections, lead sources, tasks,
audit feed, SLA load), global command search (⌘K) across leads/accounts/opportunities/invoices/
tickets/projects, notifications, saved filters per list, light/dark themes.

**Sales CRM** — leads with source attribution, scoring, territory, owner assignment,
mandatory-reason disqualification and one-click conversion; accounts with GST identity, credit
terms, parent/child structure and a 360° customer view; contacts with decision-maker flags and
consent; opportunities with stages, probability, product interest and a drag-and-drop kanban.

**Commercial** — product catalogue with HSN/SAC and GST rates, price lists, quotations with a
line-item editor, server-side GST calculation, approval workflow, conversion to sales orders and
invoices, contracts and AMC with renewal windows.

**Finance** — proforma and statutory tax invoices, intra-state (CGST+SGST) vs inter-state (IGST)
automatically applied, rupee round-off, credit terms, issuing, proforma → tax invoice conversion,
receipts with transactional allocation to invoices, ageing buckets, GST summary by period.

**Delivery** — projects with the Advance → FRD → Development → UAT → Go-live milestone plan,
milestone completion driving progress, tasks, budget vs spend, health, linked tickets and invoices.

**Support** — tickets with priority-based SLA targets, first-response and resolution clocks, breach
detection, conversation thread with internal notes, AMC/warranty/chargeable/internal billing types,
agent SLA summary.

**Marketing** — campaigns with spend, engagement, attributed revenue and ROI.

**Partners** — partner tiers and commissions, deal registration with approval and commission
calculation, commission summary by partner.

**Automation** — workflow catalogue (trigger, condition, action, run count, enable/disable) and a
working approval engine that gates quotations.

**Analytics** — executive, sales, revenue, forecast, delivery, support and marketing reports.

**Customer portal** — a live preview of exactly what a customer sees (invoices, tickets, projects,
contracts, contacts) plus portal-initiated support requests.

**Administration** — users and roles with a full permission matrix, tenant provisioning
(workspace + roles + subscription + first admin), module entitlements, audit log, workspace
settings (legal identity, GSTIN, branding).

### Deliberately out of scope in this build

Documented so nobody mistakes them for bugs:

- Email/WhatsApp delivery, payment-gateway capture and Microsoft 365 sync are modelled in the data
  (consent flags, campaign channels, payment modes) but not wired to live providers — they need
  credentials and are isolated behind integration modules.
- Customer portal sign-in is built: staff create portal logins from the Portal page (or
  `POST /portal/accounts/:accountId/users`), and customers sign in at `/portal/login`
  (`/api/v1/portal-auth/*`). Portal sessions are isolated from staff sessions. Seeded portal
  users use the password **`Portal@123`**. Portal logins are not wired to email delivery — the
  account manager shares the initial password.
- Tenant isolation is enforced in the data-access layer; the optional `db/rls.sql` adds
  PostgreSQL row-level security for defence in depth (see §6).
- Migration tooling from a legacy system (the spec's §11) is not included.

---

## 3. Architecture at a glance

```
frontend/                 React 19 + TS + Vite + TanStack Query + Recharts + Tailwind
  public/                 static assets & favicons
  src/components/
    layout/               AppShell, ApiBanner, ErrorBoundary
    crud/                 ResourcePage, DataTable, RecordDrawer, FormFields
    ui/                   Primitives, Charts
  src/pages/              domain-grouped screens (auth, workspace, crm, commercial,
                          finance, delivery, support, growth, automation, insights, admin)
  src/lib/                api client, auth context, resources config, formatting

backend/                  Node + Express + TypeScript + PostgreSQL
  db/                     schema.sql (idempotent), rls.sql (optional row-level security)
  src/core/               permissions, GST engine, numbering, audit, resource engine
  src/middleware/         JWT auth + tenant context, permission guards
  src/modules/            index router + auth, dashboard, crm, commercial, finance,
                          delivery, support, marketing, partners, automation, admin,
                          reports, portal
  src/db/                 pool & PGlite fallback, transactions, migrate, seed
  tests/                  unit tests (GST & permissions)
```

**Modular monolith.** One deployable API, strict domain folders, a shared resource engine for
CRUD-heavy entities and hand-written services for anything with business rules (conversion,
pricing, posting, approvals).

**Multi-tenant.** A shared application with a hard tenant boundary: every business table carries
`tenant_id`, every query is scoped by the authenticated membership, and `X-Tenant-Id` is honoured
only for platform administrators. Tenant provisioning creates the workspace, its role set, a
subscription with module entitlements and the first admin membership in one transaction.

**Security.** JWT sessions carrying user + tenant; every protected route re-validates membership,
tenant status, permissions and record scope server-side. The frontend hides what you cannot do, but
the API is the authority — a support agent calling `POST /invoices` gets a 403 (verified in the
smoke tests). Passwords are bcrypt-hashed; the audit log is append-only.

**Financial integrity.** All money is computed server-side (`src/core/gst.ts`). Document numbering
is concurrency-safe (`sequences` row locked inside the transaction). Invoicing, payment allocation
and conversion flows run in transactions, so an invoice can never be half-posted.

---

## 4. API

Base path `/api/v1`. Bearer token from `POST /auth/login`.

```bash
TOKEN=$(curl -s -X POST localhost:4000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"shalv@coreenact.com","password":"Peoplehub@123"}' | jq -r .data.token)

curl -s localhost:4000/api/v1/dashboard -H "Authorization: Bearer $TOKEN"
curl -s "localhost:4000/api/v1/leads?status=qualified&page=1&pageSize=25" -H "Authorization: Bearer $TOKEN"
curl -s localhost:4000/api/v1/invoices -H "Authorization: Bearer $TOKEN"
```

List endpoints share one contract:

```
GET /:resource?q=&page=&pageSize=&sort=&dir=&status=&owner=me&from=&to=
-> { "data": [...], "meta": { "page": 1, "pageSize": 25, "total": 137 } }
```

Business endpoints worth knowing:

| Endpoint | Purpose |
| --- | --- |
| `POST /leads/:id/convert` | Creates account + contact + opportunity; blocked without product interest |
| `POST /leads/:id/disqualify` | Requires a reason |
| `PATCH /opportunities/:id/stage` | Stage move with probability, win/loss audit |
| `POST /quotations/:id/send` | Sends and raises an approval request |
| `POST /quotations/:id/approve` | Approval-gated; locks the document |
| `POST /quotations/:id/convert-to-order` | Approved quotation → sales order |
| `POST /invoices/from-quotation/:id` | Drafts an invoice with the quotation's lines |
| `POST /invoices/:id/issue` | Draft → issued, sets the receivable |
| `POST /invoices/:id/convert-to-tax-invoice` | Proforma → statutory invoice |
| `POST /payments` | Receipt + allocations, updates invoice balances transactionally |
| `POST /projects/:id/milestones/seed` | Standard implementation plan |
| `POST /tickets/:id/resolve` | Resolution with SLA breach calculation |
| `GET /finance/aging`, `/finance/gst-summary` | Receivables ageing, GST liability by period |
| `POST /admin/tenants` | Provision a tenant (roles, subscription, first admin) |

Full catalogue: [`docs/API.md`](docs/API.md).

---

## 5. Testing

```bash
cd backend && npm test
```

Covers the GST engine (intra/interstate, discounts, mixed rates, round-off) and the permission
engine (wildcards, default role boundaries). The API itself was smoke-tested end to end:
auth, all list endpoints, lead conversion, quotation → approval → order, quotation → invoice →
issue → payment allocation, tenant isolation between workspaces, and 403 enforcement.

---

## 6. Troubleshooting

**`Unexpected token 'T', "The page c"... is not valid JSON`** (or `Unexpected token '<'`)

The web app asked for `/api/v1/...` and got a web page back instead of JSON, so it is not
reaching the API. In order of likelihood:

1. The API is not running. Start it (`npm run dev:api`, or `docker compose up api`) and reload —
   `curl http://localhost:4000/api/v1/health` should return `{"status":"ok"}`.
2. You opened the SPA from a static host or `vite preview` that does not proxy `/api`. Either use
   the dev server (`npm run dev:web`, which proxies to :4000) or set `VITE_API_URL` to the API's
   absolute URL before building, e.g. `VITE_API_URL=http://localhost:4000/api/v1`.
3. In Docker, the `web` container proxies to `http://api:4000`. If the api service is unhealthy,
   nginx answers with an HTML 502 — check `docker compose logs api`.

Since this build, the app detects that case and shows a red banner naming the API base it tried,
with a Retry button, instead of failing silently.

**`Login failed` / 401 immediately after signing in**
The JWT is signed with `JWT_SECRET`; changing it (or `docker compose down` without a fixed secret)
invalidates existing tokens. Sign in again.

**CORS error in the browser console**
Add the SPA's origin to `WEB_ORIGIN` or `CORS_ORIGINS` in `.env`. Outside `NODE_ENV=production`
any `localhost` port is accepted automatically.

**`vite build` fails with a WebAssembly out-of-memory error**
The build needs roughly 1.5 GB free. Close other Node processes, or run
`NODE_OPTIONS=--max-old-space-size=2048 npm run build -w frontend`.

**Port 5432 or 4000 already in use**
Change the published port in `docker-compose.yml`, or stop the local Postgres/API instance.

## 7. Production hardening checklist

- Rotate `JWT_SECRET`, disable `DEMO_MODE`, remove seeded demo users.
- Apply `backend/db/rls.sql` and run the API as a non-superuser role to enforce tenant isolation
  inside PostgreSQL as well as in the application layer.
- Put the API behind TLS; move tokens to httpOnly cookies or short-lived access + refresh tokens.
- Point `DATABASE_URL` at a managed Postgres with PITR backups; run `pg_dump` per tenant if you
  split databases per tenant.
- Add Redis + BullMQ for the scheduled workflows (renewal reminders, overdue chasing) that are
  currently catalogue-only.
- Wire the email, WhatsApp and payment providers behind the existing integration modules.

---

## 8. Docs

| File | Contents |
| --- | --- |
| [`docs/PROCESS_FLOWS.md`](docs/PROCESS_FLOWS.md) | End-to-end functional process flows with SVG graphics & Mermaid diagrams |
| [`docs/Flo360_Process_Flows_Presentation.pptx`](docs/Flo360_Process_Flows_Presentation.pptx) | 12-slide widescreen PowerPoint deck with embedded diagrams & speaker notes |
| [`docs/Flo360_Process_Flows_Presentation.html`](docs/Flo360_Process_Flows_Presentation.html) | Self-contained interactive HTML5 presentation with Print-to-PDF export |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Tenancy, auth, request lifecycle, financial posting, GST, automation |
| [`docs/DATABASE.md`](docs/DATABASE.md) | Every table, relationships, conventions |
| [`docs/API.md`](docs/API.md) | Endpoint catalogue with request/response shapes |
| [`docs/screenshots/`](docs/screenshots) | The running app, plus the offline-API banner |

---

© Coreenact Solutions. Internal build — not for redistribution.
