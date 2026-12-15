# Flo360 (Peoplehub) — Functional Process Flows & Visual Architecture

Comprehensive, code-verified process documentation covering every operational lifecycle in **Flo360** (`Peoplehub`), from tenant onboarding and lead intake to GST order-to-cash, project delivery, SLA support, `flo` AI agents, and Google Sheets two-way sync.

---

## Contents

1. [End-to-End Customer & Revenue Lifecycle](#1-end-to-end-customer--revenue-lifecycle)
2. [Multi-Tenant Architecture, Auth & RBAC Request Pipeline](#2-multi-tenant-architecture-auth--rbac-request-pipeline)
3. [Growth, Campaigns, Partners & Lead Intake](#3-growth-campaigns-partners--lead-intake)
4. [Lead Scoring, Allocation Engine, Transfers & Conversion](#4-lead-scoring-allocation-engine-transfers--conversion)
5. [Opportunity Pipeline, Quotation Builder & Approval Governance](#5-opportunity-pipeline-quotation-builder--approval-governance)
6. [Order-to-Cash, Server-Side GST Engine & Collections](#6-order-to-cash-server-side-gst-engine--collections)
7. [Implementation Delivery & Support SLA Desk](#7-implementation-delivery--support-sla-desk)
8. [Productivity Hub, Universal Timeline & Dashboard Pop-Card UX](#8-productivity-hub-universal-timeline--dashboard-pop-card-ux)
9. [flo AI Intelligence & Approval-Gated Agent Loop](#9-flo-ai-intelligence--approval-gated-agent-loop)
10. [Google Sheets Two-Way Sync Engine](#10-google-sheets-two-way-sync-engine)
11. [Customer Portal Preview & Governance Backbone](#11-customer-portal-preview--governance-backbone)

---

## 1. End-to-End Customer & Revenue Lifecycle

Flo360 runs the complete B2B revenue and service lifecycle on one tenant-isolated record model:
**Campaign / Partner / Lead → Opportunity → Quotation → Sales Order → Proforma / GST Tax Invoice → Receipt & Payment Allocation → Implementation Project → Support Ticket & AMC Renewal.**

![End-to-End Customer & Revenue Lifecycle](diagrams/01-master-customer-lifecycle.svg)

### Master Lifecycle Flow

```mermaid
flowchart LR
    A[Lead Intake<br/>Manual / Excel 500 / Sheets / Partner] --> B[BANT Auto-Score &<br/>5-Method Allocation]
    B --> C{Qualification Gate}
    C -- Disqualify w/ Reason --> X[Disqualified Lead]
    C -- Convert<br/>(requires product_interest) --> D[Contact + Opportunity<br/>stage: qualification 20%]
    D --> E[Quotation Draft<br/>Server-Side GST]
    E --> F[Send & Approval Gate<br/>POST /quotations/:id/send]
    F --> G[Approved Quotation<br/>Direct Edits Locked]
    G --> H[Sales Order<br/>status: confirmed]
    H --> I[Invoice Draft<br/>Proforma or Tax Invoice]
    H --> J[Implementation Project<br/>5 Weighted Milestones]
    I --> K[Issue Statutory Invoice<br/>CGST+SGST or IGST]
    K --> L[Payment Receipt &<br/>Multi-Invoice Allocation]
    J --> M[Go-Live & Support Desk<br/>SLA Clocks + AMC Renewals]
```

### Key Cross-Stage Invariant: Deferred Customer Account Materialization

Implemented in `backend/src/core/customerLifecycle.ts` (`ensureCustomerAccountForDeal`):

- **Converting a lead (`POST /leads/:id/convert`) does NOT create a Customer (`accounts`) record.** It creates a `contacts` record (`decision_maker = true`) and an `opportunities` record (`stage = 'qualification'`, `probability = 20`), leaving `account_id = NULL`.
- **An active Customer (`accounts`) is materialized and back-linked only upon commercial commitment**, specifically on one of three triggers:
  1. `quotation_submitted` (`POST /quotations/:id/send`)
  2. `quotation_approved` (`POST /quotations/:id/approve` or `POST /approvals/:id/decide`)
  3. `deal_won` (`PATCH /opportunities/:id/stage` to `won`)
- When triggered, `ensureCustomerAccountForDeal` matches an existing account by company/GSTIN or inserts a new `accounts` row (`status = 'active'`) and back-links `account_id` across the quotation, opportunity, contact, lead, activities, and tasks inside the same database transaction.
- Manual creation via `POST /accounts` requires a `source_quotation_id` in `sent`/`approved`/`accepted` status or a `source_opportunity_id` in `won` status.

---

## 2. Multi-Tenant Architecture, Auth & RBAC Request Pipeline

![Multi-Tenant Architecture, Auth & Request Security Pipeline](diagrams/02-architecture-and-tenancy.svg)

### 2.1 Self-Service Onboarding & Tenant Provisioning Flow

```mermaid
sequenceDiagram
    actor Prospect
    participant UI as Signup / Demo Page
    participant Auth as /api/v1/auth
    participant DB as PostgreSQL / PGlite
    actor PlatformAdmin as Super Admin

    Prospect->>UI: Submit workspace + plan + password
    UI->>Auth: POST /auth/signup or /auth/register-demo
    Auth->>DB: Insert demo_registrations (status = 'pending')
    Auth->>DB: Notify all is_platform_admin users + SMTP mail
    Auth-->>UI: 201 Created (requiresApproval: true)

    PlatformAdmin->>Auth: POST /admin/registrations/:id/approve
    Note over Auth,DB: Single ACID Transaction
    Auth->>DB: Create tenants row (plan, 14-day trial_ends_on)
    Auth->>DB: Seed 11 default roles + permission sets
    Auth->>DB: Create subscriptions row (modules, seats)
    Auth->>DB: Create users + tenant_users (admin role)
    Auth->>DB: Mark demo_registrations = 'approved'
    Auth-->>PlatformAdmin: Provisioned tenant summary
```

### 2.2 Sign-In, Workspace Switching & Session Security

| Flow | Endpoint | Exact Behavior |
| --- | --- | --- |
| **Standard Login** | `POST /auth/login` | Validates `bcrypt` hash, verifies user `status = 'active'` and non-suspended tenant memberships, logs `user_sessions` (device, browser, OS, IP), records `audit_log`, and returns JWT `{ sub, tenantId, sid, tv }` plus accessible workspaces. |
| **Demo Login** | `POST /auth/demo-login` | Enabled when `DEMO_MODE=true`. Signs into seeded persona without password and logs `demo_login` audit event. |
| **Workspace Switch** | `POST /auth/switch-tenant` | Re-loads context (`loadContext`), updates `user_sessions.tenant_id`, and issues a fresh JWT bound to the new `tenantId`. |
| **Platform Admin Switch** | `X-Tenant-Id` header | Honored **only** when `users.is_platform_admin = true`; non-admin callers with `X-Tenant-Id` are strictly restricted to their JWT `tenantId`. |
| **Password Change / Reset** | `POST /auth/change-password`, `/forgot-password`, `/reset-password` | Generates 6-digit SHA-256 hashed 15-minute reset codes, increments `users.token_version`, and marks other `user_sessions.is_revoked = true` to immediately invalidate old JWTs. |

### 2.3 Runtime Guard Stack (Every Protected Route)

1. **`authenticate`**: Extracts `Bearer <JWT>`, verifies signature, confirms `user_sessions.is_revoked = false` and `token_version` match, resolves tenant (`X-Tenant-Id` for platform admins only), checks `tenant.status <> 'suspended'`, and populates `req.ctx`.
2. **`requireModule(module)` / `requirePlanFeature(feature)`**: Enforces SaaS subscription entitlements, 14-day trial expiration, seat caps, and plan feature flags (`google_sheets_sync`, `ai_agents`, etc.).
3. **`requirePermission('module:action')`**: Evaluates wildcard RBAC (`'*'`, `'module:*'`, or exact `'module:action'`). Unauthorized calls immediately return `403 Forbidden`.

---

## 3. Growth, Campaigns, Partners & Lead Intake

### 3.1 Marketing Campaigns & Attribution

- Campaigns (`POST /campaigns`, types: `email`, `whatsapp`, `webinar`, `event`, `content`, `ads`) track `budget`, `actual_spend`, audience segment, impressions/clicks, and attributed opportunities/revenue (`ROI` analytics in Reports).
- `ai` Marketing Agent can propose `create_campaign_draft` actions that stage a `draft` campaign upon human approval.

### 3.2 Partner Network & Deal Registration Flow

```mermaid
flowchart LR
    P[Partner Record<br/>Tier + Default Commission %] --> DR[Register Deal<br/>POST /deal-registrations]
    DR --> Calc[Auto-Compute Commission<br/>deal_value * commission_pct / 100]
    Calc --> Decide{POST /deal-registrations/:id/decide<br/>perm: partners:approve}
    Decide -- approved --> Appr[Protected Deal Reg]
    Decide -- rejected --> Rej[Rejected]
    Appr --> Won[won → Included in<br/>/partners/commissions/summary]
    Appr --> Lost[lost]
```

### 3.3 Multi-Channel Lead Intake

- **Single Lead (`POST /leads`)**: Assigns `LD-XXXX` code via `nextCode`, runs deterministic `scoreLead()`, sets initial status (`new` or `assigned` if owner chosen).
- **Excel / CSV Bulk Upload (`POST /leads/bulk`)**: Parses `.xlsx`/`.csv` via `xlsx` (up to **500 rows** per batch), downloads standardized template via `GET /leads/template.xlsx`, auto-maps column aliases (e.g., `Company` / `company_name`, `Mobile` / `phone`), validates fields, and inserts in batch.
- **Google Sheets Sync Import**: Pulls mapped worksheet rows with duplicate detection and approval gating (see [Section 10](#10-google-sheets-two-way-sync-engine)).

---

## 4. Lead Scoring, Allocation Engine, Transfers & Conversion

![Lead Intake, Scoring, Allocation Engine & Conversion Flow](diagrams/03-lead-allocation-and-conversion.svg)

### 4.1 Deterministic Lead Scoring (`scoreLead`)

Every lead starts at **20 base points** (capped at **100**):

| Signal | Points | Condition |
| --- | --- | --- |
| Base Score | `+20` | Always applied |
| Work Email | `+10` | Non-empty `email` |
| Phone Number | `+10` | Non-empty `phone` |
| Estimated Deal Value | `+15` or `+8` | `+15` if `estimated_value > ₹5,00,000`; else `+8` if `> ₹1,00,000` |
| Budget Confirmed | `+15` | `budget_confirmed === true` |
| Decision Authority | `+15` | Non-empty `authority` |
| Purchase Timeline | `+10` | Non-empty `timeline` |
| Product Interest | `+5` | Non-empty `product_interest` |

### 4.2 Five-Method Lead Allocation & Transfer Engine (`core/allocation.ts`)

1. **Eligibility & Exclusions**: Leads in `converted` or `disqualified` status are excluded unless explicitly overridden. Candidate owners are filtered by active membership, `lead_allocation_weights.is_available` (including Out-of-Office status), skills/territory/team, and `max_active_leads` capacity.
2. **Five Deterministic Allocation Methods**:
   - **`manual`**: Direct assignment to specified owner(s).
   - **`equal`**: Assigns to eligible user with lowest current active lead count.
   - **`round_robin`**: Rotates strictly across eligible users using persisted cursor state.
   - **`weighted`**: Assigns to the rep with the largest positive deficit between target weight ratio and current lead share.
   - **`capacity`**: Assigns to the rep with the highest remaining capacity (`max_active_leads - active_count`).
3. **Rule Matching (`lead_allocation_rules`)**: Evaluates lead `source`, `product_interest`, `territory`, `industry`, and `working_hours` in priority order before falling back to pool allocation.
4. **Batch Idempotency, History & Transfers**:
   - Allocation runs create `lead_allocation_batches` (with idempotency protection), update `lead_assignments` (`is_current`), append to `lead_ownership_history`, and optionally reassign open linked tasks.
   - Transfers (`lead_transfer_requests`) support both direct execution and manager approval, plus rollback capability.

### 4.3 Lead Status Transitions & Conversion Gating

```mermaid
stateDiagram-v2
    [*] --> new
    new --> assigned: Owner assigned
    new --> contacted: Any activity logged
    assigned --> contacted: Any activity logged
    contacted --> qualified: BANT / qualification updated
    new --> disqualified: POST /leads/:id/disqualify\n(reason >= 3 chars)
    assigned --> disqualified: POST /leads/:id/disqualify
    contacted --> disqualified: POST /leads/:id/disqualify
    qualified --> disqualified: POST /leads/:id/disqualify
    qualified --> converted: POST /leads/:id/convert\n(product_interest required)
    contacted --> converted: POST /leads/:id/convert\n(product_interest required)
    assigned --> converted: POST /leads/:id/convert\n(product_interest required)
```

- **Conversion Guard (`POST /leads/:id/convert`)**: Rejects (`400`) if `product_interest` is blank, and rejects (`409`) if the lead is already `converted` or `disqualified`. Inside `withTransaction`, it creates a `contacts` row (`decision_maker = true`) + an `opportunities` row (`stage = 'qualification'`, `probability = 20`) and sets lead `status = 'converted'`.

---

## 5. Opportunity Pipeline, Quotation Builder & Approval Governance

### 5.1 Opportunity Stage & Win/Loss Flow

| Stage | Default Probability | Governance & Side Effects |
| --- | --- | --- |
| `qualification` | `20%` | Initial stage created from lead conversion. |
| `discovery` | `35%` | Needs analysis, discovery calls, timeline intelligence. |
| `proposal` | `55%` | Commercial quotations drafted/sent from here. |
| `negotiation` | `75%` | Pricing/terms review and approval cycles. |
| `won` | `100%` | **Locks deal (`409` on further stage edits)**; triggers `ensureCustomerAccountForDeal('deal_won')` to activate & link Customer account. |
| `lost` | `0%` | Requires mandatory `lostReason`; logged in audit trail. |

### 5.2 Quotation Lifecycle & Downstream Locks

```mermaid
sequenceDiagram
    actor Rep as Sales Rep
    participant API as Commercial API
    participant GST as core/gst.ts
    participant LC as customerLifecycle.ts
    participant Appr as Approvals Engine
    actor Approver as Manager / Approver

    Rep->>API: POST /quotations (account/opp, items, place_of_supply)
    API->>GST: Calculate line totals, CGST/SGST or IGST, round_off
    API-->>Rep: Quotation created (status = 'draft')

    Rep->>API: POST /quotations/:id/send
    API->>LC: ensureCustomerAccountForDeal('quotation_submitted')
    API->>Appr: Insert pending approval for first quotations:approve user
    API-->>Rep: status = 'sent'

    Approver->>Appr: POST /approvals/:id/decide (approved | rejected)
    alt Approved
        Appr->>LC: ensureCustomerAccountForDeal('quotation_approved')
        Appr-->>Approver: status = 'approved' (Direct edits LOCKED)
    else Rejected
        Appr-->>Approver: status = 'rejected'
    end

    Note over Rep,Appr: Exception Path (Edit / Reverse / Delete on locked quote)
    Rep->>API: POST /quotations/:id/request-action (edit | reverse | delete)
    API->>API: assertQuotationDownstreamClear() (no active SO / non-void Invoice)
    API->>Appr: Queue approval request
    Approver->>Appr: Approve → executes applyQuotationEdit / reverseQuotation / deleteQuotation
```

- **Downstream Protection (`assertQuotationDownstreamClear`)**: Once a quotation is converted to an active `sales_orders` record or linked to a non-void `invoices` record, editing, reversing, or deleting the quotation is blocked (`409 Conflict`).
- **Order Conversion (`POST /quotations/:id/convert-to-order`)**: Requires quotation `status = 'approved'`, sets quotation `status = 'accepted'`, and creates a `confirmed` Sales Order (`SO-XXXX`).

---

## 6. Order-to-Cash, Server-Side GST Engine & Collections

![Order-to-Cash, Quotation Governance & Server-Side GST Engine](diagrams/04-order-to-cash-gst-engine.svg)

### 6.1 Server-Side GST Calculation Rules (`backend/src/core/gst.ts`)

All commercial totals are computed server-side inside database transactions (client-submitted totals are ignored):

1. **Line Taxable Value**: $\text{taxable} = \text{quantity} \times \text{unit\_price} \times \left(1 - \frac{\text{discount\_pct}}{100}\right)$
2. **Place of Supply Determination**:
   - `interstate = (place_of_supply !== tenant.state_code)`
   - **Intra-State (`interstate = false`)**: Tax is split 50/50 into **CGST** and **SGST** ($\text{tax}/2$ each, rounded to 2 decimals).
   - **Inter-State (`interstate = true`)**: Full tax is posted as **IGST** (`cgst = 0`, `sgst = 0`).
3. **Rupee Round-Off**: `grand_total = Math.round(rawTotal)` with `round_off = grand_total - rawTotal` stored explicitly on the header.

### 6.2 Invoicing, Proforma Conversion, Receipts & Credit Notes

```mermaid
stateDiagram-v2
    [*] --> Proforma_Draft: doc_type='proforma'
    [*] --> TaxInv_Draft: doc_type='tax_invoice'

    Proforma_Draft --> TaxInv_Draft: POST /invoices/:id/convert-to-tax-invoice\n(voids proforma)
    Proforma_Draft --> Proforma_Issued: POST /invoices/:id/issue
    Proforma_Issued --> TaxInv_Draft: POST /invoices/:id/convert-to-tax-invoice\n(voids proforma)

    TaxInv_Draft --> Issued: POST /invoices/:id/issue\n(requires >=1 item; sets balance)
    Issued --> Partially_Paid: POST /payments or /allocate\n(0 < balance < total)
    Partially_Paid --> Paid: Balance <= 0.01
    Issued --> Paid: Full Payment Allocated

    TaxInv_Draft --> Void: Reverse / Void
    Issued --> Cancelled: Approved reverseInvoice()\n(releases allocations + creates Credit Note)
```

### 6.3 Transactional Payment Allocation & Finance Reports

- **Creating a Receipt (`POST /payments`)**: Validates `amount > 0` and account ownership, generates `PAY-XXXX` via locked `sequences`, inserts `payments` with `unallocated = amount - sum(allocations)`.
- **Allocating to Invoices (`POST /payments/:id/allocate` or inline in `POST /payments`)**:
  - Locks each target `invoices` row (`FOR UPDATE`).
  - Rejects `draft`, `void`, `cancelled`, or `paid` invoices, cross-account allocations, or amounts exceeding `invoice.balance`.
  - Updates `invoices.amount_paid`, `invoices.balance`, and status (`partially_paid` vs `paid`).
  - Receipts with existing allocations cannot be deleted (`409 Conflict`).
- **Invoice Reversal (`core/financeActions.ts` → `reverseInvoice`)**:
  - Releases all `payment_allocations` back to each receipt's `payments.unallocated` balance.
  - For an issued `tax_invoice`, automatically creates and issues a **`credit_note`** copying every line item and sets the original invoice to `cancelled`.
  - For a `draft` or `proforma`, sets status to `void`.
- **Finance Analytics**:
  - `GET /finance/aging`: Buckets open receivables per account into `Current`, `1–30d`, `31–60d`, `61–90d`, and `90+d`.
  - `GET /finance/gst-summary`: Aggregates monthly `taxable_value`, `cgst`, `sgst`, `igst`, and `total` over the last 12 months for non-draft/non-void `tax_invoice` documents.

---

## 7. Implementation Delivery & Support SLA Desk

![Project Delivery, Support SLA Desk & Productivity Pop-Card Flow](diagrams/06-delivery-support-and-productivity.svg)

### 7.1 Implementation Projects (`backend/src/modules/delivery.ts`)

1. **Creation**: Spawned manually (`POST /projects`) or directly from a Sales Order (`POST /sales-orders/:id/create-project`) with `type = 'implementation'`, `status = 'planning'`, and `budget = SO.total`.
2. **Standard 5-Phase Milestone Plan (`POST /projects/:id/milestones/seed`)**:
   - `Advance / Kick-off` — **30%**
   - `FRD sign-off` — **20%**
   - `Development complete` — **25%**
   - `UAT sign-off` — **15%**
   - `Go-live` — **10%**
3. **Automatic Progress Rollup**: Completing a milestone sums the weights of completed milestones (`0–100%`) and writes `projects.progress` automatically. Linked project tasks track `estimate_hrs` and `logged_hrs`.

### 7.2 Support Tickets & Priority SLA Matrix (`backend/src/modules/support.ts`)

| Priority | First Response Target | Resolution Target | Billing Types Supported |
| --- | --- | --- | --- |
| `critical` | `30 minutes` | `240 minutes` (4 hrs) | `amc`, `warranty`, `chargeable`, `internal` |
| `high` | `120 minutes` (2 hrs) | `480 minutes` (8 hrs) | `amc`, `warranty`, `chargeable`, `internal` |
| `medium` | `240 minutes` (4 hrs) | `2,880 minutes` (48 hrs) | `amc`, `warranty`, `chargeable`, `internal` |
| `low` | `480 minutes` (8 hrs) | `5,760 minutes` (96 hrs) | `amc`, `warranty`, `chargeable`, `internal` |

```mermaid
flowchart LR
    T0[Ticket Created<br/>open] --> C1{Comment Posted}
    C1 -- is_internal = true --> Int[Internal Staff Note<br/>SLA clock keeps running]
    C1 -- is_internal = false --> Pub[First Public Reply<br/>Sets first_response_at]
    Pub --> Res[POST /tickets/:id/resolve<br/>Computes sla_breached + CSAT 1..5]
    Res --> Cls[POST /tickets/:id/close]
    Cls --> Reo[POST /tickets/:id/reopen]
```

---

## 8. Productivity Hub, Universal Timeline & Dashboard Pop-Card UX

### 8.1 Tasks & Activities

- **Tasks (`backend/src/modules/tasks.ts`)**: Supports statuses (`open`, `in_progress`, `waiting`, `blocked`, `completed`, `cancelled`), `source_origin` (`user`, `ai`, `system`), multi-assignees (`task_assignees`), checklists, comments, attachments, task dependencies, status history, reminders, recurrence rules (`task_recurrence_rules`), templates, and AI meeting-notes-to-tasks extraction.
- **Activities (`backend/src/modules/activities.ts`)**: Logs `call`, `meeting`, `email`, `whatsapp`, `demo`, `site_visit`, `follow_up`, `note`, `document_shared`, and `system_event` with visibility (`private`, `team`, `tenant`, `customer`), participants, outcomes, optional auto-creation of a linked follow-up task, and automatic lead advancement (`new` / `assigned` → `contacted`).

### 8.2 Universal Record Timeline (`GET /records/:entity/:id/timeline`)

Aggregates chronological events for any Lead, Account, Opportunity, Project, or Ticket from 8 sources:
`activities` + `tasks` + `lead_ownership_history` + `quotations` + `invoices` + `payments` + `project_milestones` + `ticket_comments` + `audit_log`.

### 8.3 Dashboard Activity Pop-Card-First → Route Flow (`Dashboard.tsx`)

Implemented across `frontend/src/pages/workspace/Dashboard.tsx`, `ActivityHub.tsx`, and `TasksHub.tsx` so users inspect activity context before navigating away from the Workspace Dashboard:

```mermaid
sequenceDiagram
    actor User
    participant Dash as Workspace Dashboard
    participant Modal as Preview Pop Card Modal
    participant API as /api/v1/activities or /tasks
    participant Hub as ActivityHub / TasksHub

    alt Click Activity Heatmap Card or Day Cell
        User->>Dash: Click Activity card / heatmap cell
        Dash->>Modal: Open Activity Pop Card (selected date or list)
        User->>Modal: Click specific activity row
        Modal->>API: GET /activities/:id
        API-->>Modal: Full activity summary, outcome, participants, notes
    else Click "Activities due" Task Row
        User->>Dash: Click due task item
        Dash->>Modal: Open Due Item Pop Card
        Modal->>API: GET /tasks/:id
        API-->>Modal: Task priority, status, due date, linked CRM record
    end

    alt User stays on Dashboard
        User->>Modal: Close modal (remains on Dashboard)
    else User chooses to navigate
        User->>Modal: Click "Open in Activities" or "Open in Tasks"
        Modal->>Hub: Route to /activities?id=... or /tasks?id=...
        Hub-->>User: Opens full Hub with target record drawer expanded
    end
```

---

## 9. `flo` AI Intelligence & Approval-Gated Agent Loop

![flo AI Intelligence Loop & Google Sheets Two-Way Sync Engine](diagrams/05-ai-intelligence-and-sync.svg)

### 9.1 Architecture & Security Guardrails (`backend/src/ai/*`)

- **Dual Provider Gateway (`ai/gateway.ts`)**: Routes structured JSON requests to **Groq** (`openai/gpt-oss-120b` default) or **Gemini** (`@google/genai`), with automatic deterministic rule-based fallbacks when an LLM key is unconfigured.
- **Quota & Plan Enforcement**: Validates `aiMonthlyCredits`, `aiMonthlyTokenLimit`, and trial status per tenant, logging every call in `ai_usage_logs`.
- **Prompt-Injection Defense**: All CRM record data is RBAC-filtered for the active user (excluding other users' private remarks) and wrapped in `<CRM_DATA_BEGIN>...</CRM_DATA_END>` boundaries with strict anti-injection system instructions.

### 9.2 Ten Specialist Agents & Control Matrix (`backend/src/ai/agents.ts`)

| Agent Key | Pillar | Read Gate | Allowed Queued Actions |
| --- | --- | --- | --- |
| `lead` | Lead Intelligence | `leads:read` | `assign_lead`, `create_task`, `draft_followup` |
| `sales` | Sales Copilot | `opportunities:read` | `draft_followup`, `create_task` |
| `task` | Tasks & Work Mgmt | `tasks:read` | `create_task`, `draft_followup` |
| `customer` | Customer 360 | `accounts:read` | `create_task`, `draft_followup` |
| `marketing` | Marketing Assistant | `campaigns:read` | `create_campaign_draft`, `create_task` |
| `project` | Project Delivery | `projects:read` | `create_task` |
| `support` | Customer Support | `tickets:read` | `escalate_ticket`, `draft_followup`, `create_task` |
| `finance` | Finance & Collections | `invoices:read` | `flag_collection_followup`, `draft_followup`, `create_task` |
| `renewal` | Retention & Renewals | `contracts:read` | `create_renewal_reminder`, `draft_followup`, `create_task` |
| `management` | Forecasting & BI | `dashboard:read` | `create_task` |

### 9.3 Approval-Gated Execution & Workday Loop

```mermaid
flowchart TD
    E[Event Hook: emitIntelligenceEvent<br/>or 15-min Scheduled Reconciliation] --> R[recommendationEngine.ts<br/>Dedupes against open tasks]
    R --> W[Workday Feed: ai_recommendations]
    W --> U{User Decision}
    U -- Accept / Modify --> T[Creates CRM Task<br/>source_origin = 'ai']
    U -- Snooze / Dismiss --> F[Records ai_recommendation_feedback]

    AG[Run Specialist Agent] --> Q[Stages Proposals in ai_actions<br/>status = 'pending']
    Q --> H{Human Reviewer<br/>perm: ai:approve + target perm}
    H -- Approve --> EX[Executes Mutation Transactionally:<br/>assign_lead / escalate_ticket /<br/>create_campaign_draft / create_task]
    H -- Reject --> RJ[Marks ai_actions = 'rejected']
```

> **Hard Safety Boundary**: `flo` AI agents have **zero delete tools**, cannot alter commercial/invoice monetary totals, and cannot operate across tenant boundaries.

---

## 10. Google Sheets Two-Way Sync Engine

Implemented in `backend/src/integrations/googleSyncEngine.ts` and `backend/src/modules/googleSheets.ts` (plan feature: `google_sheets_sync`).

### Sync Pipeline Stages

```mermaid
flowchart LR
    C[1. Client GIS OAuth<br/>POST /integrations/google/connect] --> D[2. Discover/Create<br/>Spreadsheets & Worksheets]
    D --> M[3. Map Columns & Keys<br/>source_of_truth per field]
    M --> P[4. Dry-Run Preview<br/>/import|export|sync/preview]
    P --> G{5. Approval Policy Gate}
    G -- Auto-approved --> X[6. Execute Batch<br/>Idempotent + Retry]
    G -- Pending --> AP[google_sync_approvals<br/>/approvals/:id/approve]
    AP --> X
    X --> CF{7. Field Hash Conflict?}
    CF -- Resolved by Policy --> Done[Job Completed<br/>Logs & Row Audit]
    CF -- manual policy --> Q[google_sync_conflicts<br/>keep_flo360 | use_sheets | custom]
    Done -. Undo .-> RB[POST /sync/jobs/:id/rollback<br/>or /retry]
```

- **Approval Policies**: `always_require`, `updates_and_sensitive`, `sensitive_only`, `auto_low_risk`. Global hard safeguard: `allow_auto_deletions` is always forced `false`.
- **Conflict Policies**: `flo360_wins`, `sheets_wins`, `field_level` (honors each field mapping's `source_of_truth`), or `manual` (pauses conflicting field in `google_sync_conflicts`).
- **Scheduling**: `google_sync_schedules` (`manual`, `hourly`, `daily`, `weekly`, `custom`) checked continuously by the background scheduler (`runDueSyncSchedules`).

---

## 11. Customer Portal Preview & Governance Backbone

### 11.1 Customer Portal (`backend/src/modules/portal.ts`)

- Staff can preview the exact customer-facing view for any account (`GET /portal/:accountId`), surfacing non-draft `invoices`, `tickets`, `projects`, `contracts`, active `contacts`, and shared `documents`.
- Portal-initiated support tickets (`POST /portal/:accountId/tickets`) automatically assign a ticket code (`TK-XXXX`), default to `category = 'request'`, `billing_type = 'amc'`, `status = 'open'`, and write to `audit_log`.

### 11.2 Audit, Notifications & UI Verification Reference

- **Append-Only Audit Trail (`core/audit.ts`)**: Every state transition, approval decision, login, workspace switch, AI execution, and sync job writes an immutable record to `audit_log`.
- **Workspace Screenshots**: See [`docs/screenshots/`](screenshots) (`01-dashboard.png`, `02-leads.png`, `03-pipeline-board.png`, `04-quotations.png`, `05-invoices.png`, `06-gst-ageing.png`, `07-projects.png`, `08-support.png`, `10-admin-users.png`, `11-customer-portal.png`).
- **Related Technical Docs**: [`ARCHITECTURE.md`](ARCHITECTURE.md), [`DATABASE.md`](DATABASE.md), and [`API.md`](API.md).
