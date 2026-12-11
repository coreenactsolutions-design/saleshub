-- =====================================================================
-- Flo360 - enterprise CRM & commercial operations platform
-- Core schema. Multi-tenant: every business table carries tenant_id.
-- =====================================================================
-- gen_random_uuid() is built into PostgreSQL 13+, so no extension is required.

-- ---------------------------------------------------------------------
-- PLATFORM / IDENTITY (global, not tenant scoped)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenants (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code              text NOT NULL UNIQUE,
  name              text NOT NULL,
  legal_name        text,
  mode              text NOT NULL DEFAULT 'saas' CHECK (mode IN ('internal','saas')),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','trial')),
  plan              text NOT NULL DEFAULT 'growth',
  gstin             text,
  pan               text,
  state_code        text DEFAULT '29',
  address_line1     text,
  city              text,
  state             text,
  pincode           text,
  currency          text NOT NULL DEFAULT 'INR',
  logo_initials     text,
  brand_color       text DEFAULT '#4f46e5',
  settings          jsonb NOT NULL DEFAULT '{}'::jsonb,
  trial_ends_on     date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             text NOT NULL UNIQUE,
  full_name         text NOT NULL,
  password_hash     text NOT NULL,
  phone             text,
  avatar_initials   text,
  is_platform_admin boolean NOT NULL DEFAULT false,
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  last_login_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,
  code        text NOT NULL,
  name        text NOT NULL,
  description text,
  permissions text[] NOT NULL DEFAULT '{}',
  is_system   boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS tenant_users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id     uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  title       text,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','disabled')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_tenant_users_tenant ON tenant_users(tenant_id);

CREATE TABLE IF NOT EXISTS subscriptions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan           text NOT NULL,
  modules        text[] NOT NULL DEFAULT '{}',
  seats          int NOT NULL DEFAULT 10,
  seats_used     int NOT NULL DEFAULT 0,
  status         text NOT NULL DEFAULT 'active',
  mrr            numeric(12,2) NOT NULL DEFAULT 0,
  started_on     date NOT NULL DEFAULT CURRENT_DATE,
  renews_on      date,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- SHARED TENANT UTILITIES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sequences (
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name       text NOT NULL,
  prefix     text NOT NULL,
  next_value bigint NOT NULL DEFAULT 1,
  padding    int NOT NULL DEFAULT 5,
  PRIMARY KEY (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         bigserial PRIMARY KEY,
  tenant_id  uuid,
  user_id    uuid,
  user_name  text,
  entity     text NOT NULL,
  entity_id  text,
  action     text NOT NULL,
  summary    text,
  changes    jsonb,
  ip         text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_log(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL,
  user_id    uuid,
  title      text NOT NULL,
  body       text,
  kind       text NOT NULL DEFAULT 'info',
  link       text,
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- SALES CRM
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code              text NOT NULL,
  legal_name        text NOT NULL,
  trading_name      text,
  industry          text,
  sub_industry      text,
  website           text,
  gstin             text,
  pan               text,
  phone             text,
  email             text,
  registered_office text,
  billing_address   text,
  shipping_address  text,
  state_code        text DEFAULT '29',
  city              text,
  state             text,
  pincode           text,
  turnover_band     text,
  employee_count    int,
  owner_id          uuid REFERENCES users(id),
  parent_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
  credit_terms_days int NOT NULL DEFAULT 30,
  credit_limit      numeric(14,2) NOT NULL DEFAULT 0,
  classification    text DEFAULT 'standard' CHECK (classification IN ('strategic','enterprise','standard','smb')),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','prospect','inactive','churned')),
  health_score      int DEFAULT 70,
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS contacts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  account_id        uuid REFERENCES accounts(id) ON DELETE CASCADE,
  first_name        text NOT NULL,
  middle_name       text,
  last_name         text,
  designation       text,
  department        text,
  email             text,
  phone             text,
  mobile            text,
  decision_maker    boolean NOT NULL DEFAULT false,
  reports_to_id     uuid REFERENCES contacts(id) ON DELETE SET NULL,
  preferred_channel text DEFAULT 'email',
  owner_id          uuid REFERENCES users(id),
  consent_email     boolean NOT NULL DEFAULT true,
  consent_whatsapp  boolean NOT NULL DEFAULT true,
  status            text NOT NULL DEFAULT 'active',
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contacts_account ON contacts(account_id);

CREATE TABLE IF NOT EXISTS leads (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code             text NOT NULL,
  subject          text NOT NULL,
  contact_name     text NOT NULL,
  company_name     text,
  email            text,
  phone            text,
  designation      text,
  website          text,
  industry         text,
  company_size     text,
  source           text NOT NULL DEFAULT 'website',
  channel          text,
  campaign_id      uuid,
  partner_id       uuid,
  product_interest text[] NOT NULL DEFAULT '{}',
  estimated_value  numeric(14,2) NOT NULL DEFAULT 0,
  requirement      text,
  budget_confirmed boolean NOT NULL DEFAULT false,
  authority        text,
  timeline         text,
  score            int NOT NULL DEFAULT 0,
  owner_id         uuid REFERENCES users(id),
  team             text,
  territory        text,
  status           text NOT NULL DEFAULT 'new'
                   CHECK (status IN ('new','assigned','contacted','qualified','disqualified','converted')),
  disqualify_reason text,
  next_follow_up   date,
  last_activity_at timestamptz,
  converted_account_id uuid,
  converted_contact_id uuid,
  converted_opportunity_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS opportunities (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code              text NOT NULL,
  name              text NOT NULL,
  account_id        uuid REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id        uuid REFERENCES contacts(id) ON DELETE SET NULL,
  lead_id           uuid REFERENCES leads(id) ON DELETE SET NULL,
  owner_id          uuid REFERENCES users(id),
  stage             text NOT NULL DEFAULT 'qualification'
                    CHECK (stage IN ('qualification','discovery','proposal','negotiation','won','lost')),
  probability       int NOT NULL DEFAULT 20,
  amount            numeric(14,2) NOT NULL DEFAULT 0,
  currency          text NOT NULL DEFAULT 'INR',
  expected_close_on date,
  closed_on         date,
  lost_reason       text,
  source            text,
  product_interest  text[] NOT NULL DEFAULT '{}',
  competitors       text,
  next_step         text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_opps_stage ON opportunities(tenant_id, stage);

CREATE TABLE IF NOT EXISTS activities (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type        text NOT NULL DEFAULT 'task' CHECK (type IN ('task','call','meeting','email','note','demo','follow_up')),
  subject     text NOT NULL,
  notes       text,
  due_at      timestamptz,
  completed_at timestamptz,
  priority    text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  owner_id    uuid REFERENCES users(id),
  account_id  uuid REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id  uuid REFERENCES contacts(id) ON DELETE SET NULL,
  lead_id     uuid REFERENCES leads(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES opportunities(id) ON DELETE CASCADE,
  ticket_id   uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activities_owner ON activities(tenant_id, owner_id, status);

-- ---------------------------------------------------------------------
-- PRODUCTS, PRICING, COMMERCIAL
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS products (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code          text NOT NULL,
  name          text NOT NULL,
  type          text NOT NULL DEFAULT 'software' CHECK (type IN ('software','service','bundle','hardware','subscription')),
  category      text,
  description   text,
  hsn_sac       text,
  uom           text DEFAULT 'NOS',
  list_price    numeric(14,2) NOT NULL DEFAULT 0,
  cost_price    numeric(14,2) NOT NULL DEFAULT 0,
  gst_rate      numeric(5,2) NOT NULL DEFAULT 18,
  billing_model text NOT NULL DEFAULT 'one_time' CHECK (billing_model IN ('one_time','annual','monthly','milestone','per_user')),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS price_lists (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  currency    text NOT NULL DEFAULT 'INR',
  valid_from  date,
  valid_to    date,
  is_default  boolean NOT NULL DEFAULT false,
  status      text NOT NULL DEFAULT 'active',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS price_list_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  price_list_id uuid NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price         numeric(14,2) NOT NULL,
  discount_pct  numeric(5,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS quotations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code             text NOT NULL,
  title            text NOT NULL,
  account_id       uuid REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id       uuid REFERENCES contacts(id) ON DELETE SET NULL,
  opportunity_id   uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  owner_id         uuid REFERENCES users(id),
  status           text NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft','sent','approved','rejected','expired','accepted')),
  valid_until      date,
  place_of_supply  text DEFAULT '29',
  subtotal         numeric(14,2) NOT NULL DEFAULT 0,
  discount_total   numeric(14,2) NOT NULL DEFAULT 0,
  taxable_value    numeric(14,2) NOT NULL DEFAULT 0,
  cgst             numeric(14,2) NOT NULL DEFAULT 0,
  sgst             numeric(14,2) NOT NULL DEFAULT 0,
  igst             numeric(14,2) NOT NULL DEFAULT 0,
  total            numeric(14,2) NOT NULL DEFAULT 0,
  advance_pct      numeric(5,2) NOT NULL DEFAULT 100,
  terms            text,
  notes            text,
  approved_by      uuid REFERENCES users(id),
  approved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  quotation_id  uuid NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  product_id    uuid REFERENCES products(id) ON DELETE SET NULL,
  description   text NOT NULL,
  hsn_sac       text,
  quantity      numeric(12,2) NOT NULL DEFAULT 1,
  unit_price    numeric(14,2) NOT NULL DEFAULT 0,
  discount_pct  numeric(5,2) NOT NULL DEFAULT 0,
  gst_rate      numeric(5,2) NOT NULL DEFAULT 18,
  line_total    numeric(14,2) NOT NULL DEFAULT 0,
  sort_order    int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sales_orders (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code           text NOT NULL,
  account_id     uuid REFERENCES accounts(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  quotation_id   uuid REFERENCES quotations(id) ON DELETE SET NULL,
  owner_id       uuid REFERENCES users(id),
  status         text NOT NULL DEFAULT 'confirmed'
                 CHECK (status IN ('draft','confirmed','in_progress','delivered','cancelled')),
  order_date     date NOT NULL DEFAULT CURRENT_DATE,
  expected_delivery date,
  amount         numeric(14,2) NOT NULL DEFAULT 0,
  billing_plan   text NOT NULL DEFAULT '100_advance',
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS contracts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code           text NOT NULL,
  account_id     uuid REFERENCES accounts(id) ON DELETE CASCADE,
  type           text NOT NULL DEFAULT 'amc' CHECK (type IN ('amc','warranty','support','license','msa')),
  start_on       date NOT NULL DEFAULT CURRENT_DATE,
  end_on         date,
  value          numeric(14,2) NOT NULL DEFAULT 0,
  billing_frequency text DEFAULT 'annual',
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','expired','renewed','cancelled')),
  renewal_notice_days int NOT NULL DEFAULT 30,
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

-- ---------------------------------------------------------------------
-- FINANCE (GST compliant)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code            text NOT NULL,
  doc_type        text NOT NULL DEFAULT 'tax_invoice' CHECK (doc_type IN ('proforma','tax_invoice','credit_note')),
  account_id      uuid REFERENCES accounts(id) ON DELETE CASCADE,
  sales_order_id  uuid REFERENCES sales_orders(id) ON DELETE SET NULL,
  quotation_id    uuid REFERENCES quotations(id) ON DELETE SET NULL,
  project_id      uuid,
  invoice_date    date NOT NULL DEFAULT CURRENT_DATE,
  due_date        date,
  place_of_supply text DEFAULT '29',
  is_interstate   boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','issued','partially_paid','paid','overdue','cancelled','void')),
  subtotal        numeric(14,2) NOT NULL DEFAULT 0,
  discount_total  numeric(14,2) NOT NULL DEFAULT 0,
  taxable_value   numeric(14,2) NOT NULL DEFAULT 0,
  cgst            numeric(14,2) NOT NULL DEFAULT 0,
  sgst            numeric(14,2) NOT NULL DEFAULT 0,
  igst            numeric(14,2) NOT NULL DEFAULT 0,
  round_off       numeric(14,2) NOT NULL DEFAULT 0,
  total           numeric(14,2) NOT NULL DEFAULT 0,
  amount_paid     numeric(14,2) NOT NULL DEFAULT 0,
  balance         numeric(14,2) NOT NULL DEFAULT 0,
  notes           text,
  created_by      uuid REFERENCES users(id),
  issued_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_invoices_account ON invoices(tenant_id, account_id);

CREATE TABLE IF NOT EXISTS invoice_items (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_id   uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id   uuid REFERENCES products(id) ON DELETE SET NULL,
  description  text NOT NULL,
  hsn_sac      text,
  quantity     numeric(12,2) NOT NULL DEFAULT 1,
  unit_price   numeric(14,2) NOT NULL DEFAULT 0,
  discount_pct numeric(5,2) NOT NULL DEFAULT 0,
  gst_rate     numeric(5,2) NOT NULL DEFAULT 18,
  line_total   numeric(14,2) NOT NULL DEFAULT 0,
  sort_order   int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code         text NOT NULL,
  account_id   uuid REFERENCES accounts(id) ON DELETE CASCADE,
  amount       numeric(14,2) NOT NULL,
  unallocated  numeric(14,2) NOT NULL DEFAULT 0,
  mode         text NOT NULL DEFAULT 'neft' CHECK (mode IN ('upi','neft','rtgs','cheque','cash','card','razorpay')),
  reference    text,
  received_on  date NOT NULL DEFAULT CURRENT_DATE,
  status       text NOT NULL DEFAULT 'received' CHECK (status IN ('received','cleared','bounced')),
  notes        text,
  created_by   uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  payment_id  uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  invoice_id  uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount      numeric(14,2) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- DELIVERY
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS projects (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code           text NOT NULL,
  name           text NOT NULL,
  account_id     uuid REFERENCES accounts(id) ON DELETE CASCADE,
  sales_order_id uuid REFERENCES sales_orders(id) ON DELETE SET NULL,
  manager_id     uuid REFERENCES users(id),
  type           text NOT NULL DEFAULT 'implementation'
                 CHECK (type IN ('implementation','license','support','internal')),
  status         text NOT NULL DEFAULT 'planning'
                 CHECK (status IN ('planning','in_progress','on_hold','uat','completed','cancelled')),
  start_on       date NOT NULL DEFAULT CURRENT_DATE,
  due_on         date,
  completed_on   date,
  budget         numeric(14,2) NOT NULL DEFAULT 0,
  spent          numeric(14,2) NOT NULL DEFAULT 0,
  progress       int NOT NULL DEFAULT 0,
  health         text NOT NULL DEFAULT 'green' CHECK (health IN ('green','amber','red')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS project_milestones (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id    uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name          text NOT NULL,
  phase         text NOT NULL DEFAULT 'advance'
                CHECK (phase IN ('advance','frd','development','uat','go_live','support')),
  due_on        date,
  completed_on  date,
  amount        numeric(14,2) NOT NULL DEFAULT 0,
  invoice_pct   numeric(5,2) NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','done','blocked')),
  sort_order    int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS project_tasks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id   uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title        text NOT NULL,
  assignee_id  uuid REFERENCES users(id),
  status       text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','review','done')),
  priority     text NOT NULL DEFAULT 'medium',
  due_on       date,
  estimate_hrs numeric(6,2) DEFAULT 0,
  logged_hrs   numeric(6,2) DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- CUSTOMER SERVICE
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tickets (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code           text NOT NULL,
  subject        text NOT NULL,
  description    text,
  account_id     uuid REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id     uuid REFERENCES contacts(id) ON DELETE SET NULL,
  project_id     uuid REFERENCES projects(id) ON DELETE SET NULL,
  contract_id    uuid REFERENCES contracts(id) ON DELETE SET NULL,
  owner_id       uuid REFERENCES users(id),
  priority       text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
  severity       text NOT NULL DEFAULT 'sev3' CHECK (severity IN ('sev1','sev2','sev3','sev4')),
  category       text NOT NULL DEFAULT 'incident'
                 CHECK (category IN ('incident','request','change_request','bug','question')),
  billing_type   text NOT NULL DEFAULT 'amc' CHECK (billing_type IN ('amc','warranty','chargeable','internal')),
  status         text NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open','in_progress','pending_customer','resolved','closed','reopened')),
  sla_response_mins int NOT NULL DEFAULT 240,
  sla_resolve_mins  int NOT NULL DEFAULT 2880,
  first_response_at timestamptz,
  resolved_at    timestamptz,
  sla_breached   boolean NOT NULL DEFAULT false,
  csat           int,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS ticket_comments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ticket_id  uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id  uuid REFERENCES users(id),
  author_name text,
  body       text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- MARKETING
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS campaigns (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name         text NOT NULL,
  type         text NOT NULL DEFAULT 'email' CHECK (type IN ('email','whatsapp','webinar','event','content','ads')),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','running','completed','paused')),
  channel      text,
  audience     text,
  start_on     date,
  end_on       date,
  budget       numeric(14,2) NOT NULL DEFAULT 0,
  spend        numeric(14,2) NOT NULL DEFAULT 0,
  sent         int NOT NULL DEFAULT 0,
  opened       int NOT NULL DEFAULT 0,
  clicked      int NOT NULL DEFAULT 0,
  leads_created int NOT NULL DEFAULT 0,
  revenue      numeric(14,2) NOT NULL DEFAULT 0,
  owner_id     uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS campaign_members (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id  uuid REFERENCES contacts(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','opened','clicked','bounced','converted')),
  added_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- PARTNERS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS partners (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code          text NOT NULL,
  name          text NOT NULL,
  type          text NOT NULL DEFAULT 'reseller' CHECK (type IN ('reseller','referral','si','distributor','technology')),
  tier          text NOT NULL DEFAULT 'silver' CHECK (tier IN ('platinum','gold','silver')),
  contact_name  text,
  email         text,
  phone         text,
  region        text,
  commission_pct numeric(5,2) NOT NULL DEFAULT 10,
  status        text NOT NULL DEFAULT 'active',
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS deal_registrations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code           text NOT NULL,
  partner_id     uuid REFERENCES partners(id) ON DELETE CASCADE,
  account_name   text NOT NULL,
  opportunity_id uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  deal_value     numeric(14,2) NOT NULL DEFAULT 0,
  status         text NOT NULL DEFAULT 'submitted'
                 CHECK (status IN ('submitted','approved','rejected','won','lost')),
  commission_pct numeric(5,2) NOT NULL DEFAULT 10,
  commission_amount numeric(14,2) NOT NULL DEFAULT 0,
  registered_on  date NOT NULL DEFAULT CURRENT_DATE,
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

-- ---------------------------------------------------------------------
-- AUTOMATION / APPROVALS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS workflows (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  entity      text NOT NULL,
  trigger     text NOT NULL DEFAULT 'on_create'
              CHECK (trigger IN ('on_create','on_update','on_status_change','scheduled','manual')),
  condition   text,
  action      text NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  runs        int NOT NULL DEFAULT 0,
  last_run_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS approvals (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity        text NOT NULL,
  entity_id     uuid NOT NULL,
  entity_code   text,
  title         text NOT NULL,
  amount        numeric(14,2) NOT NULL DEFAULT 0,
  requested_by  uuid REFERENCES users(id),
  approver_id   uuid REFERENCES users(id),
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','approved','rejected','cancelled')),
  stage         text NOT NULL DEFAULT 'manager',
  comments      text,
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- DOCUMENTS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity      text NOT NULL,
  entity_id   uuid,
  name        text NOT NULL,
  kind        text DEFAULT 'attachment',
  size_kb     int DEFAULT 0,
  url         text,
  uploaded_by uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- PORTAL ACCESS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS portal_users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  account_id  uuid REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id  uuid REFERENCES contacts(id) ON DELETE CASCADE,
  email       text NOT NULL,
  name        text NOT NULL,
  status      text NOT NULL DEFAULT 'active',
  last_seen_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- DEMO REGISTRATIONS (awaiting Super Admin approval)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS demo_registrations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name          text NOT NULL,
  email              text NOT NULL,
  phone              text,
  company_name       text NOT NULL,
  team_size          text NOT NULL DEFAULT '25-100',
  requested_plan     text NOT NULL DEFAULT 'growth',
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
ALTER TABLE demo_registrations ADD COLUMN IF NOT EXISTS requested_plan text NOT NULL DEFAULT 'growth';
CREATE INDEX IF NOT EXISTS idx_demo_registrations_status ON demo_registrations(status, created_at DESC);

-- ---------------------------------------------------------------------
-- PLAN CHANGE REQUESTS (tenant request -> Super Admin approval)
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- FLO AI INTELLIGENCE LAYER (tenant-isolated, RBAC-audited)
-- ---------------------------------------------------------------------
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
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('user','assistant','system')),
  content         text NOT NULL,
  citations       jsonb NOT NULL DEFAULT '[]'::jsonb,
  suggested_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  model           text,
  tokens_used     int NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_messages_conv ON ai_messages(conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS ai_actions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_key       text NOT NULL CHECK (agent_key IN ('lead','sales','marketing','support','project','finance','renewal','management','copilot')),
  action_type     text NOT NULL CHECK (action_type IN ('create_task','assign_lead','draft_followup','escalate_ticket','create_campaign_draft','create_renewal_reminder','flag_collection_followup')),
  title           text NOT NULL,
  rationale       text NOT NULL,
  confidence      int NOT NULL DEFAULT 80 CHECK (confidence BETWEEN 0 AND 100),
  source_ref      text,
  entity_type     text,
  entity_id       uuid,
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','executed','rejected','failed')),
  proposed_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     timestamptz,
  execution_result jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_actions_tenant_status ON ai_actions(tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id           uuid REFERENCES users(id) ON DELETE SET NULL,
  feature           text NOT NULL,
  agent_key         text,
  model             text NOT NULL,
  prompt_tokens     int NOT NULL DEFAULT 0,
  completion_tokens int NOT NULL DEFAULT 0,
  total_tokens      int NOT NULL DEFAULT 0,
  estimated_cost_inr numeric(12,4) NOT NULL DEFAULT 0,
  latency_ms        int NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','error','quota_blocked')),
  error_message     text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_tenant_date ON ai_usage_logs(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_knowledge_docs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title       text NOT NULL,
  category    text NOT NULL DEFAULT 'product' CHECK (category IN ('product','pricing','support','policy','playbook')),
  content     text NOT NULL,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_knowledge_tenant ON ai_knowledge_docs(tenant_id, category, updated_at DESC);

