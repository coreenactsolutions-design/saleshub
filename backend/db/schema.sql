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
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                  text NOT NULL UNIQUE,
  full_name              text NOT NULL,
  password_hash          text NOT NULL,
  phone                  text,
  mobile                 text,
  address                text,
  date_of_birth          date,
  bio                    text,
  avatar_initials        text,
  avatar_url             text,
  mfa_enabled            boolean NOT NULL DEFAULT false,
  mfa_method             text NOT NULL DEFAULT 'email',
  mfa_secret             text,
  mfa_backup_codes_hash  jsonb NOT NULL DEFAULT '[]'::jsonb,
  recovery_email         text,
  recovery_phone         text,
  password_changed_at    timestamptz,
  token_version          int NOT NULL DEFAULT 1,
  preferences            jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_platform_admin      boolean NOT NULL DEFAULT false,
  status                 text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  last_login_at          timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now()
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
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id              uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  title                text,
  employee_code        text,
  department           text,
  reporting_manager_id uuid REFERENCES users(id) ON DELETE SET NULL,
  joining_date         date,
  employment_status    text NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active','probation','on_leave','notice','inactive')),
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','disabled')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_tenant_users_tenant ON tenant_users(tenant_id);

CREATE TABLE IF NOT EXISTS user_sessions (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id               uuid REFERENCES tenants(id) ON DELETE SET NULL,
  device_name             text NOT NULL DEFAULT 'Web Browser',
  browser                 text,
  os                      text,
  user_agent              text,
  ip_address              text,
  refresh_token_hash      text,
  prev_refresh_token_hash text,
  refresh_rotated_at      timestamptz,
  token_version           int NOT NULL DEFAULT 1,
  is_revoked              boolean NOT NULL DEFAULT false,
  revoked_at              timestamptz,
  last_seen_at            timestamptz NOT NULL DEFAULT now(),
  expires_at              timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, is_revoked, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_refresh_hash ON user_sessions(refresh_token_hash) WHERE refresh_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_user_sessions_prev_refresh_hash ON user_sessions(prev_refresh_token_hash) WHERE prev_refresh_token_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_api_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  token_prefix text NOT NULL,
  token_hash   text NOT NULL,
  scopes       text[] NOT NULL DEFAULT '{}',
  last_used_at timestamptz,
  expires_at   timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_api_tokens_user ON user_api_tokens(tenant_id, user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_connected_apps (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider       text NOT NULL,
  account_hint   text,
  status         text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('connected','disconnected','error')),
  scopes         text[] NOT NULL DEFAULT '{}',
  config         jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at timestamptz,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, provider)
);

CREATE TABLE IF NOT EXISTS user_support_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject     text NOT NULL,
  category    text NOT NULL DEFAULT 'account',
  priority    text NOT NULL DEFAULT 'normal',
  description text NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','resolved','closed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_support_requests_user ON user_support_requests(tenant_id, user_id, created_at DESC);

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
  partner_share_pct numeric(5,2) NOT NULL DEFAULT 0,
  partner_share_notes text,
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
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code                 text NOT NULL,
  name                 text NOT NULL,
  account_id           uuid REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id           uuid REFERENCES contacts(id) ON DELETE SET NULL,
  lead_id              uuid REFERENCES leads(id) ON DELETE SET NULL,
  owner_id             uuid REFERENCES users(id),
  stage                text NOT NULL DEFAULT 'new_opportunity'
                       CHECK (stage IN (
                         'new_opportunity','qualification','discovery','requirement_analysis',
                         'solution_mapping','demo_presentation','proposal','negotiation',
                         'final_approval','won','lost'
                       )),
  opportunity_status   text NOT NULL DEFAULT 'open'
                       CHECK (opportunity_status IN ('open','on_hold','closed_won','closed_lost')),
  activity_status      text NOT NULL DEFAULT 'follow_up_pending',
  probability          int NOT NULL DEFAULT 5,
  amount               numeric(14,2) NOT NULL DEFAULT 0,
  license_value        numeric(14,2) NOT NULL DEFAULT 0,
  implementation_value numeric(14,2) NOT NULL DEFAULT 0,
  currency             text NOT NULL DEFAULT 'INR',
  erp_product          text,
  opportunity_type     text DEFAULT 'new_implementation',
  industry             text,
  existing_erp         text,
  decision_maker       text,
  next_follow_up       date,
  expected_close_on    date,
  closed_on            date,
  lost_reason          text,
  hold_reason          text,
  proposal_doc_ref     text,
  proposal_doc_name    text,
  proposal_doc_url     text,
  closure_doc_type     text,
  po_reference         text,
  signed_agreement_ref text,
  closure_doc_name     text,
  closure_doc_url      text,
  source               text,
  partner_id           uuid,
  partner_share_pct    numeric(5,2) NOT NULL DEFAULT 0,
  partner_share_notes  text,
  product_interest     text[] NOT NULL DEFAULT '{}',
  competitors          text,
  next_step            text,
  remarks              text,
  remarks_updated_at   timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_opps_stage ON opportunities(tenant_id, stage);
CREATE INDEX IF NOT EXISTS idx_opps_status ON opportunities(tenant_id, opportunity_status);

CREATE TABLE IF NOT EXISTS activities (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code            text,
  type            text NOT NULL DEFAULT 'call' CHECK (type IN ('task','call','meeting','email','whatsapp','demo','site_visit','follow_up','note','document_shared','system_event')),
  channel         text DEFAULT 'phone',
  direction       text NOT NULL DEFAULT 'outgoing' CHECK (direction IN ('incoming','outgoing','internal')),
  subject         text NOT NULL,
  notes           text,
  due_at          timestamptz,
  completed_at    timestamptz,
  duration_mins   int DEFAULT 0,
  priority        text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  outcome         text,
  disposition     text,
  next_action     text,
  next_follow_up_at timestamptz,
  visibility      text NOT NULL DEFAULT 'tenant' CHECK (visibility IN ('private','team','tenant','customer')),
  location        text,
  meeting_url     text,
  owner_id        uuid REFERENCES users(id),
  created_by      uuid REFERENCES users(id),
  account_id      uuid REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id      uuid REFERENCES contacts(id) ON DELETE SET NULL,
  lead_id         uuid REFERENCES leads(id) ON DELETE CASCADE,
  opportunity_id  uuid REFERENCES opportunities(id) ON DELETE CASCADE,
  project_id      uuid,
  ticket_id       uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activities_owner ON activities(tenant_id, owner_id, status);
CREATE INDEX IF NOT EXISTS idx_activities_lead ON activities(tenant_id, lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_account ON activities(tenant_id, account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_due ON activities(tenant_id, due_at);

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
                   CHECK (status IN ('draft','sent','approved','rejected','expired','accepted','reversed')),
  valid_until      date,
  place_of_supply  text DEFAULT '29',
  subtotal         numeric(14,2) NOT NULL DEFAULT 0,
  discount_total   numeric(14,2) NOT NULL DEFAULT 0,
  taxable_value    numeric(14,2) NOT NULL DEFAULT 0,
  cgst             numeric(14,2) NOT NULL DEFAULT 0,
  sgst             numeric(14,2) NOT NULL DEFAULT 0,
  igst             numeric(14,2) NOT NULL DEFAULT 0,
  total            numeric(14,2) NOT NULL DEFAULT 0,
  advance_pct         numeric(5,2) NOT NULL DEFAULT 100,
  terms               text,
  notes               text,
  document_type       text NOT NULL DEFAULT 'commercial_quotation'
                      CHECK (document_type IN ('commercial_quotation','technical_proposal','combined')),
  proposal_category   text NOT NULL DEFAULT 'standard',
  sections_config     jsonb NOT NULL DEFAULT '[]'::jsonb,
  scope_items         jsonb NOT NULL DEFAULT '[]'::jsonb,
  linked_proposal_id  uuid REFERENCES quotations(id) ON DELETE SET NULL,
  approved_by         uuid REFERENCES users(id),
  approved_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS quotation_content_masters (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  master_type text NOT NULL CHECK (master_type IN (
    'scope_of_work','deliverables','implementation_methodology',
    'assumptions','exclusions','payment_terms','support_sla',
    'terms_conditions','customer_responsibilities',
    'introduction','solution_overview','functional_coverage','project_timeline'
  )),
  title       text NOT NULL,
  category    text NOT NULL DEFAULT 'general',
  summary     text,
  content     text NOT NULL DEFAULT '',
  scope_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_default  boolean NOT NULL DEFAULT false,
  is_active   boolean NOT NULL DEFAULT true,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_qcm_tenant_type ON quotation_content_masters(tenant_id, master_type, is_active);
CREATE INDEX IF NOT EXISTS idx_quotations_linked_proposal ON quotations(tenant_id, linked_proposal_id);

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
  partner_id     uuid,
  partner_share_pct numeric(5,2) NOT NULL DEFAULT 0,
  partner_share_notes text,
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
  notes             text,
  parent_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  adjustment_type   text CHECK (adjustment_type IN ('full_reversal','partial_return','price_adjustment','discount_adjustment')),
  created_by        uuid REFERENCES users(id),
  issued_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_invoices_account ON invoices(tenant_id, account_id);
CREATE INDEX IF NOT EXISTS idx_invoices_parent ON invoices(tenant_id, parent_invoice_id);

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
  status       text NOT NULL DEFAULT 'received' CHECK (status IN ('received','cleared','bounced','reversed')),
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
  partner_id     uuid,
  partner_share_pct numeric(5,2) NOT NULL DEFAULT 0,
  partner_share_notes text,
  progress       int NOT NULL DEFAULT 0,
  health         text NOT NULL DEFAULT 'green' CHECK (health IN ('green','amber','red')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS project_milestones (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id           uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  phase                text NOT NULL DEFAULT 'advance'
                       CHECK (phase IN ('advance','frd','development','uat','go_live','support')),
  due_on               date,
  completed_on         date,
  amount               numeric(14,2) NOT NULL DEFAULT 0,
  invoice_pct          numeric(5,2) NOT NULL DEFAULT 0,
  partner_share_pct    numeric(5,2) NOT NULL DEFAULT 0,
  partner_share_amount numeric(14,2) NOT NULL DEFAULT 0,
  company_share_amount numeric(14,2) NOT NULL DEFAULT 0,
  partner_payout_status text NOT NULL DEFAULT 'pending'
                       CHECK (partner_payout_status IN ('pending','due','approved','paid')),
  partner_paid_on      date,
  partner_payout_ref   text,
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','done','blocked')),
  sort_order           int NOT NULL DEFAULT 0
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
  action_type   text NOT NULL DEFAULT 'approve'
                CHECK (action_type IN ('approve','edit','reverse','delete')),
  title         text NOT NULL,
  amount        numeric(14,2) NOT NULL DEFAULT 0,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_by  uuid REFERENCES users(id),
  approver_id   uuid REFERENCES users(id),
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','approved','rejected','cancelled')),
  stage         text NOT NULL DEFAULT 'manager',
  level         int NOT NULL DEFAULT 1,
  total_levels  int NOT NULL DEFAULT 1,
  escalate_after timestamptz,
  reminded_at   timestamptz,
  escalated_at  timestamptz,
  delegated_from uuid REFERENCES users(id),
  rule_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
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
  password_hash text,
  token_version int NOT NULL DEFAULT 1,
  must_change_password boolean NOT NULL DEFAULT false,
  failed_login_attempts int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  last_seen_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_users_tenant_email ON portal_users (tenant_id, lower(email));
CREATE INDEX IF NOT EXISTS idx_portal_users_account ON portal_users (tenant_id, account_id);

-- ---------------------------------------------------------------------
-- LOGIN EMAIL CHANGE (6-digit code sent to the new address)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_change_codes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  new_email     text NOT NULL,
  code_hash     text NOT NULL,
  requested_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  attempts      int NOT NULL DEFAULT 0,
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_email_change_codes_user ON email_change_codes (user_id, created_at DESC);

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
  agent_key       text NOT NULL CHECK (agent_key IN ('lead','sales','task','customer','marketing','support','project','finance','renewal','management','copilot')),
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

-- ---------------------------------------------------------------------
-- CONSOLIDATED TASKS, ACTIVITIES & LEAD ALLOCATION MODULE
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS task_recurrence_rules (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title             text NOT NULL,
  description       text,
  category          text NOT NULL DEFAULT 'sales' CHECK (category IN ('sales','customer','project','support','finance','marketing','internal')),
  task_type         text DEFAULT 'follow_up',
  priority          text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  frequency         text NOT NULL DEFAULT 'weekly' CHECK (frequency IN ('daily','weekly','biweekly','monthly','quarterly')),
  interval_count    int NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
  day_of_week       int,
  day_of_month      int,
  timezone          text NOT NULL DEFAULT 'Asia/Kolkata',
  owner_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewer_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  estimated_hours   numeric(8,2) DEFAULT 1,
  checklist_template jsonb NOT NULL DEFAULT '[]'::jsonb,
  lead_id           uuid REFERENCES leads(id) ON DELETE SET NULL,
  account_id        uuid REFERENCES accounts(id) ON DELETE SET NULL,
  opportunity_id    uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  project_id        uuid REFERENCES projects(id) ON DELETE SET NULL,
  ticket_id         uuid REFERENCES tickets(id) ON DELETE SET NULL,
  next_run_at       timestamptz NOT NULL DEFAULT now(),
  last_run_at       timestamptz,
  is_active         boolean NOT NULL DEFAULT true,
  created_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_recurrence_tenant ON task_recurrence_rules(tenant_id, is_active, next_run_at);

CREATE TABLE IF NOT EXISTS tasks (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code              text NOT NULL,
  title             text NOT NULL,
  description       text,
  category          text NOT NULL DEFAULT 'sales' CHECK (category IN ('sales','customer','project','support','finance','marketing','internal')),
  task_type         text DEFAULT 'general',
  priority          text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting','blocked','completed','cancelled')),
  start_date        timestamptz,
  due_date          timestamptz,
  completed_at      timestamptz,
  cancelled_at      timestamptz,
  created_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  owner_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewer_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  estimated_hours   numeric(8,2) DEFAULT 0,
  actual_hours      numeric(8,2) DEFAULT 0,
  progress_pct      int NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  completion_notes  text,
  outcome           text,
  is_template       boolean NOT NULL DEFAULT false,
  recurrence_rule_id uuid REFERENCES task_recurrence_rules(id) ON DELETE SET NULL,
  source_activity_id uuid REFERENCES activities(id) ON DELETE SET NULL,
  lead_id           uuid REFERENCES leads(id) ON DELETE SET NULL,
  account_id        uuid REFERENCES accounts(id) ON DELETE SET NULL,
  contact_id        uuid REFERENCES contacts(id) ON DELETE SET NULL,
  opportunity_id    uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  project_id        uuid REFERENCES projects(id) ON DELETE SET NULL,
  ticket_id         uuid REFERENCES tickets(id) ON DELETE SET NULL,
  escalated_at      timestamptz,
  source_origin     text NOT NULL DEFAULT 'user' CHECK (source_origin IN ('user','system','ai')),
  ai_recommendation_id uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_status_due ON tasks(tenant_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_owner ON tasks(tenant_id, owner_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_lead ON tasks(tenant_id, lead_id);
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_account ON tasks(tenant_id, account_id);
CREATE INDEX IF NOT EXISTS idx_tasks_tenant_opp ON tasks(tenant_id, opportunity_id);

CREATE TABLE IF NOT EXISTS task_assignees (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id     uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'assignee' CHECK (role IN ('assignee','owner','reviewer','watcher')),
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_task_assignees_user ON task_assignees(tenant_id, user_id);

CREATE TABLE IF NOT EXISTS task_checklists (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id      uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title        text NOT NULL,
  is_done      boolean NOT NULL DEFAULT false,
  assignee_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  due_date     timestamptz,
  sort_order   int NOT NULL DEFAULT 0,
  completed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_checklists_task ON task_checklists(tenant_id, task_id, sort_order);

CREATE TABLE IF NOT EXISTS task_comments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id     uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  author_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  author_name text NOT NULL,
  body        text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_comments_task ON task_comments(tenant_id, task_id, created_at ASC);

CREATE TABLE IF NOT EXISTS task_attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id     uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  file_name   text NOT NULL,
  file_url    text NOT NULL,
  mime_type   text,
  size_kb     int DEFAULT 0,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_attachments_task ON task_attachments(tenant_id, task_id);

CREATE TABLE IF NOT EXISTS task_dependencies (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id             uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  predecessor_task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  dependency_type     text NOT NULL DEFAULT 'finish_to_start' CHECK (dependency_type IN ('finish_to_start','start_to_start','blocks')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, predecessor_task_id),
  CHECK (task_id <> predecessor_task_id)
);

CREATE TABLE IF NOT EXISTS task_status_history (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id      uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  from_status  text,
  to_status    text NOT NULL,
  changed_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  changed_by_name text,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_status_history_task ON task_status_history(tenant_id, task_id, created_at DESC);

CREATE TABLE IF NOT EXISTS task_reminders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  task_id         uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id         uuid REFERENCES users(id) ON DELETE CASCADE,
  remind_at       timestamptz NOT NULL,
  channel         text NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app','email','whatsapp')),
  escalation_level int NOT NULL DEFAULT 0,
  sent_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_reminders_due ON task_reminders(tenant_id, remind_at) WHERE sent_at IS NULL;

-- Activity Child Tables
CREATE TABLE IF NOT EXISTS activity_participants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  contact_id  uuid REFERENCES contacts(id) ON DELETE SET NULL,
  name        text NOT NULL,
  email       text,
  role        text NOT NULL DEFAULT 'attendee' CHECK (role IN ('organizer','attendee','optional','customer')),
  rsvp_status text NOT NULL DEFAULT 'accepted' CHECK (rsvp_status IN ('invited','accepted','declined','tentative')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_participants_act ON activity_participants(tenant_id, activity_id);

CREATE TABLE IF NOT EXISTS activity_attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  file_name   text NOT NULL,
  file_url    text NOT NULL,
  mime_type   text,
  size_kb     int DEFAULT 0,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_attachments_act ON activity_attachments(tenant_id, activity_id);

CREATE TABLE IF NOT EXISTS activity_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN ('lead','account','contact','opportunity','project','ticket','quotation','invoice')),
  entity_id   uuid NOT NULL,
  entity_label text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (activity_id, entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_activity_links_entity ON activity_links(tenant_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS activity_comments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  author_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  author_name text NOT NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_comments_act ON activity_comments(tenant_id, activity_id, created_at ASC);

CREATE TABLE IF NOT EXISTS activity_outcomes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  activity_id    uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  outcome        text NOT NULL,
  disposition    text,
  sentiment      text CHECK (sentiment IN ('positive','neutral','negative')),
  next_action    text,
  follow_up_date timestamptz,
  recorded_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_outcomes_act ON activity_outcomes(tenant_id, activity_id);

-- Lead Allocation & Transfer Tables
CREATE TABLE IF NOT EXISTS lead_allocation_rules (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  description          text,
  priority             int NOT NULL DEFAULT 100,
  is_active            boolean NOT NULL DEFAULT true,
  allocation_method    text NOT NULL DEFAULT 'round_robin' CHECK (allocation_method IN ('manual','equal','round_robin','weighted','capacity')),
  match_sources        text[] NOT NULL DEFAULT '{}',
  match_products       text[] NOT NULL DEFAULT '{}',
  match_territories    text[] NOT NULL DEFAULT '{}',
  match_industries     text[] NOT NULL DEFAULT '{}',
  match_teams          text[] NOT NULL DEFAULT '{}',
  required_skills      text[] NOT NULL DEFAULT '{}',
  assignee_ids         uuid[] NOT NULL DEFAULT '{}',
  working_hours_only   boolean NOT NULL DEFAULT false,
  respect_capacity     boolean NOT NULL DEFAULT true,
  create_followup_task boolean NOT NULL DEFAULT true,
  followup_sla_hours   int NOT NULL DEFAULT 24,
  rr_cursor            int NOT NULL DEFAULT 0,
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_alloc_rules_tenant ON lead_allocation_rules(tenant_id, is_active, priority ASC);

CREATE TABLE IF NOT EXISTS lead_allocation_weights (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weight               int NOT NULL DEFAULT 10 CHECK (weight BETWEEN 1 AND 100),
  max_active_leads     int NOT NULL DEFAULT 30 CHECK (max_active_leads >= 1),
  is_available         boolean NOT NULL DEFAULT true,
  skills               text[] NOT NULL DEFAULT '{}',
  territories          text[] NOT NULL DEFAULT '{}',
  team                 text,
  working_hours_start  text NOT NULL DEFAULT '09:00',
  working_hours_end    text NOT NULL DEFAULT '18:30',
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS lead_allocation_batches (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code                 text NOT NULL,
  operation            text NOT NULL CHECK (operation IN ('bulk_assign','bulk_transfer','auto_allocate','rollback')),
  method               text NOT NULL DEFAULT 'manual' CHECK (method IN ('manual','equal','round_robin','weighted','capacity','rule')),
  idempotency_key      text,
  filter_snapshot      jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason               text,
  reassign_open_tasks  boolean NOT NULL DEFAULT false,
  total_count          int NOT NULL DEFAULT 0,
  success_count        int NOT NULL DEFAULT 0,
  failed_count         int NOT NULL DEFAULT 0,
  skipped_count        int NOT NULL DEFAULT 0,
  status               text NOT NULL DEFAULT 'completed' CHECK (status IN ('processing','completed','partial','failed')),
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by_name      text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  completed_at         timestamptz,
  UNIQUE (tenant_id, code)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_alloc_batches_idem ON lead_allocation_batches(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lead_alloc_batches_tenant ON lead_allocation_batches(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lead_allocation_batch_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  batch_id       uuid NOT NULL REFERENCES lead_allocation_batches(id) ON DELETE CASCADE,
  lead_id        uuid REFERENCES leads(id) ON DELETE SET NULL,
  lead_code      text,
  lead_subject   text,
  from_owner_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  to_owner_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  status         text NOT NULL CHECK (status IN ('success','failed','skipped')),
  reason         text,
  tasks_reassigned int NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_alloc_batch_items_batch ON lead_allocation_batch_items(tenant_id, batch_id);

CREATE TABLE IF NOT EXISTS lead_assignments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id           uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  owner_id          uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  previous_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_by_name  text,
  assignment_type   text NOT NULL DEFAULT 'manual' CHECK (assignment_type IN ('manual','equal','round_robin','weighted','capacity','auto_rule','transfer','rollback')),
  rule_id           uuid REFERENCES lead_allocation_rules(id) ON DELETE SET NULL,
  batch_id          uuid REFERENCES lead_allocation_batches(id) ON DELETE SET NULL,
  reason            text,
  notes             text,
  follow_up_deadline timestamptz,
  is_current        boolean NOT NULL DEFAULT true,
  assigned_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_assignments_lead ON lead_assignments(tenant_id, lead_id, assigned_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_assignments_owner ON lead_assignments(tenant_id, owner_id, is_current);

CREATE TABLE IF NOT EXISTS lead_transfer_requests (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code                 text NOT NULL,
  lead_id              uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_owner_id        uuid REFERENCES users(id) ON DELETE SET NULL,
  to_owner_id          uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  requested_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  requested_by_name    text,
  reason               text NOT NULL,
  notes                text,
  reassign_open_tasks  boolean NOT NULL DEFAULT true,
  tasks_reassigned     int NOT NULL DEFAULT 0,
  status               text NOT NULL DEFAULT 'executed' CHECK (status IN ('pending','approved','executed','rejected','rolled_back')),
  approved_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at          timestamptz,
  executed_at          timestamptz,
  rollback_of_id       uuid REFERENCES lead_transfer_requests(id) ON DELETE SET NULL,
  batch_id             uuid REFERENCES lead_allocation_batches(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_lead_transfers_tenant ON lead_transfer_requests(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_transfers_lead ON lead_transfer_requests(tenant_id, lead_id);

CREATE TABLE IF NOT EXISTS lead_ownership_history (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id          uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  from_owner_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  from_owner_name  text,
  to_owner_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  to_owner_name    text,
  action           text NOT NULL CHECK (action IN ('assign','bulk_assign','auto_allocate','transfer','bulk_transfer','rollback')),
  method           text,
  reason           text,
  notes            text,
  actor_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name       text,
  batch_id         uuid REFERENCES lead_allocation_batches(id) ON DELETE SET NULL,
  transfer_id      uuid REFERENCES lead_transfer_requests(id) ON DELETE SET NULL,
  tasks_reassigned int NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_ownership_history_lead ON lead_ownership_history(tenant_id, lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lead_allocation_logs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id     uuid REFERENCES leads(id) ON DELETE SET NULL,
  rule_id     uuid REFERENCES lead_allocation_rules(id) ON DELETE SET NULL,
  batch_id    uuid REFERENCES lead_allocation_batches(id) ON DELETE SET NULL,
  event_type  text NOT NULL,
  outcome     text NOT NULL DEFAULT 'ok',
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_alloc_logs_tenant ON lead_allocation_logs(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS productivity_settings (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 uuid NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  timezone                  text NOT NULL DEFAULT 'Asia/Kolkata',
  reassign_open_tasks_policy text NOT NULL DEFAULT 'optional' CHECK (reassign_open_tasks_policy IN ('always','optional','never')),
  require_transfer_approval boolean NOT NULL DEFAULT false,
  allow_rep_single_assign   boolean NOT NULL DEFAULT true,
  neglected_lead_days       int NOT NULL DEFAULT 5,
  overdue_escalation_hours  int NOT NULL DEFAULT 24,
  outlook_sync_config       jsonb NOT NULL DEFAULT '{"enabled":false,"provider":"microsoft_365","sync_direction":"two_way","calendar_name":"FLO360 CRM","last_synced_at":null}'::jsonb,
  notification_prefs        jsonb NOT NULL DEFAULT '{"task_assigned":["in_app","email"],"task_overdue":["in_app","email"],"lead_assigned":["in_app","whatsapp"],"lead_transferred":["in_app","email"],"meeting_reminder":["in_app"],"escalation":["in_app","email"]}'::jsonb,
  updated_by                uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at                timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS productivity_automation_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  workflow_id     uuid REFERENCES workflows(id) ON DELETE SET NULL,
  trigger_key     text NOT NULL,
  idempotency_key text,
  entity_type     text,
  entity_id       uuid,
  status          text NOT NULL DEFAULT 'executed' CHECK (status IN ('executed','skipped','failed')),
  result_summary  text,
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_prod_auto_runs_idem ON productivity_automation_runs(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_prod_auto_runs_tenant ON productivity_automation_runs(tenant_id, created_at DESC);

-- ---------------------------------------------------------------------
-- FLO360 CONSOLIDATED AI INTELLIGENCE & WORK MANAGEMENT ENTITIES
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ai_recommendations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  assigned_user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  module              text NOT NULL CHECK (module IN ('tasks','leads','opportunities','accounts','projects','support','finance','marketing','contracts')),
  recommendation_type text NOT NULL CHECK (recommendation_type IN (
    'create_task','update_task','schedule_followup','request_info','prepare_proposal',
    'arrange_meeting','escalate_issue','reassess_qualification','update_forecast','renewal_or_collection'
  )),
  priority            text NOT NULL DEFAULT 'medium' CHECK (priority IN ('urgent','high','medium','low')),
  title               text NOT NULL,
  summary             text NOT NULL,
  rationale           text NOT NULL,
  suggested_action    text NOT NULL,
  source_type         text NOT NULL DEFAULT 'crm_context',
  source_ref          text,
  source_record_ids   jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence            jsonb NOT NULL DEFAULT '[]'::jsonb,
  entity_type         text,
  entity_id           uuid,
  entity_label        text,
  confidence          int NOT NULL DEFAULT 82 CHECK (confidence BETWEEN 0 AND 100),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','modified','dismissed','snoozed','expired')),
  snooze_until        timestamptz,
  expires_at          timestamptz,
  dedupe_key          text NOT NULL,
  linked_task_id      uuid REFERENCES tasks(id) ON DELETE SET NULL,
  action_payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  decided_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_rec_tenant_user_status ON ai_recommendations(tenant_id, assigned_user_id, status, priority);
CREATE INDEX IF NOT EXISTS idx_ai_rec_tenant_dedupe ON ai_recommendations(tenant_id, dedupe_key);
CREATE INDEX IF NOT EXISTS idx_ai_rec_entity ON ai_recommendations(tenant_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS ai_timeline_analysis (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type            text NOT NULL CHECK (entity_type IN ('lead','opportunity','account')),
  entity_id              uuid NOT NULL,
  customer_intent        text NOT NULL DEFAULT 'evaluating' CHECK (customer_intent IN ('interested','evaluating','postponing','not_interested','unclear')),
  sentiment              text NOT NULL DEFAULT 'neutral' CHECK (sentiment IN ('positive','neutral','negative','uncertain')),
  summary                text NOT NULL,
  requirements           jsonb NOT NULL DEFAULT '[]'::jsonb,
  commercials            jsonb NOT NULL DEFAULT '{}'::jsonb,
  stakeholders           jsonb NOT NULL DEFAULT '[]'::jsonb,
  objections             jsonb NOT NULL DEFAULT '[]'::jsonb,
  commitments            jsonb NOT NULL DEFAULT '[]'::jsonb,
  risks                  jsonb NOT NULL DEFAULT '[]'::jsonb,
  contradictions         jsonb NOT NULL DEFAULT '[]'::jsonb,
  epistemic_breakdown    jsonb NOT NULL DEFAULT '{"facts":[],"customer_statements":[],"estimates":[],"assumptions":[],"unknowns":[]}'::jsonb,
  recommended_next_action text,
  source_event_count     int NOT NULL DEFAULT 0,
  source_refs            jsonb NOT NULL DEFAULT '[]'::jsonb,
  analyzed_by_model      text NOT NULL DEFAULT 'flo-heuristic-v1',
  analyzed_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_ai_timeline_entity ON ai_timeline_analysis(tenant_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS ai_customer_insights (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  account_id               uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  health_score             int NOT NULL DEFAULT 70 CHECK (health_score BETWEEN 0 AND 100),
  satisfaction_tier        text NOT NULL DEFAULT 'stable' CHECK (satisfaction_tier IN ('advocate','satisfied','stable','watch','at_risk')),
  sentiment                text NOT NULL DEFAULT 'neutral' CHECK (sentiment IN ('positive','neutral','negative','uncertain')),
  renewal_risk             text NOT NULL DEFAULT 'low' CHECK (renewal_risk IN ('low','medium','high')),
  commercial_footprint     jsonb NOT NULL DEFAULT '{}'::jsonb,
  cross_sell_opportunities jsonb NOT NULL DEFAULT '[]'::jsonb,
  key_risks                jsonb NOT NULL DEFAULT '[]'::jsonb,
  recommended_actions      jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary                  text NOT NULL,
  methodology              jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_refs              jsonb NOT NULL DEFAULT '[]'::jsonb,
  computed_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_ai_customer_insights_tenant ON ai_customer_insights(tenant_id, renewal_risk, health_score);

CREATE TABLE IF NOT EXISTS ai_extracted_commitments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type     text NOT NULL CHECK (entity_type IN ('lead','opportunity','account','project','ticket')),
  entity_id       uuid NOT NULL,
  entity_label    text,
  owner_id        uuid REFERENCES users(id) ON DELETE SET NULL,
  committed_by    text NOT NULL DEFAULT 'customer' CHECK (committed_by IN ('customer','internal')),
  commitment_type text NOT NULL DEFAULT 'response' CHECK (commitment_type IN ('document','meeting','approval','response','payment','delivery')),
  description     text NOT NULL,
  due_date        timestamptz,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','fulfilled','overdue','cancelled')),
  source_type     text NOT NULL DEFAULT 'activity',
  source_id       uuid,
  source_snippet  text,
  dedupe_hash     text NOT NULL,
  confidence      int NOT NULL DEFAULT 80 CHECK (confidence BETWEEN 0 AND 100),
  detected_at     timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, dedupe_hash)
);
CREATE INDEX IF NOT EXISTS idx_ai_commitments_tenant_owner ON ai_extracted_commitments(tenant_id, owner_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_ai_commitments_entity ON ai_extracted_commitments(tenant_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS ai_lead_scores (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id                    uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  lead_score                 int NOT NULL DEFAULT 50 CHECK (lead_score BETWEEN 0 AND 100),
  conversion_probability     int NOT NULL DEFAULT 35 CHECK (conversion_probability BETWEEN 0 AND 100),
  qualification_completeness int NOT NULL DEFAULT 40 CHECK (qualification_completeness BETWEEN 0 AND 100),
  buying_intent              text NOT NULL DEFAULT 'evaluating' CHECK (buying_intent IN ('high','medium','low','interested','evaluating','postponing','not_interested')),
  requirement_summary        text,
  decision_maker_info        text,
  budget_status              text,
  competitor_info            text,
  recommended_next_action    text,
  methodology                jsonb NOT NULL DEFAULT '[]'::jsonb,
  signals                    jsonb NOT NULL DEFAULT '[]'::jsonb,
  missing_fields             jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_duplicate               boolean NOT NULL DEFAULT false,
  source_refs                jsonb NOT NULL DEFAULT '[]'::jsonb,
  computed_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, lead_id)
);
CREATE INDEX IF NOT EXISTS idx_ai_lead_scores_tenant ON ai_lead_scores(tenant_id, conversion_probability DESC);

CREATE TABLE IF NOT EXISTS ai_opportunity_predictions (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  opportunity_id            uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  win_probability           int NOT NULL DEFAULT 40 CHECK (win_probability BETWEEN 0 AND 100),
  deal_health               text NOT NULL DEFAULT 'healthy' CHECK (deal_health IN ('healthy','watch','at_risk','critical')),
  commercial_risk           text NOT NULL DEFAULT 'low' CHECK (commercial_risk IN ('low','medium','high')),
  expected_closure_risk     text,
  stakeholder_engagement    text,
  budget_negotiation_status text,
  competitor_positioning    text,
  recommended_next_action   text,
  methodology               jsonb NOT NULL DEFAULT '[]'::jsonb,
  risk_factors              jsonb NOT NULL DEFAULT '[]'::jsonb,
  positive_signals          jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_refs               jsonb NOT NULL DEFAULT '[]'::jsonb,
  computed_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, opportunity_id)
);
CREATE INDEX IF NOT EXISTS idx_ai_opp_pred_tenant ON ai_opportunity_predictions(tenant_id, deal_health, win_probability DESC);

CREATE TABLE IF NOT EXISTS ai_recommendation_feedback (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recommendation_id uuid NOT NULL REFERENCES ai_recommendations(id) ON DELETE CASCADE,
  user_id           uuid REFERENCES users(id) ON DELETE SET NULL,
  decision          text NOT NULL CHECK (decision IN ('accept','modify','dismiss','snooze','helpful','not_helpful')),
  rating            int CHECK (rating BETWEEN 1 AND 5),
  correction_notes  text,
  modified_payload  jsonb,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_rec_feedback_rec ON ai_recommendation_feedback(tenant_id, recommendation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_agent_execution_logs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_key        text NOT NULL,
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  trigger_source   text NOT NULL DEFAULT 'manual' CHECK (trigger_source IN ('manual','event','scheduled')),
  status           text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','blocked','failed')),
  focus_prompt     text,
  summary          text,
  actions_proposed int NOT NULL DEFAULT 0,
  actions_executed int NOT NULL DEFAULT 0,
  findings_count   int NOT NULL DEFAULT 0,
  source_refs      jsonb NOT NULL DEFAULT '[]'::jsonb,
  model            text,
  tokens_used      int NOT NULL DEFAULT 0,
  latency_ms       int NOT NULL DEFAULT 0,
  error_message    text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_agent_exec_tenant ON ai_agent_execution_logs(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_analysis_history (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type   text NOT NULL,
  entity_id     uuid,
  analysis_type text NOT NULL CHECK (analysis_type IN ('timeline','lead_score','opportunity_prediction','customer_360','recommendation_refresh','reconciliation')),
  trigger_event text NOT NULL DEFAULT 'manual',
  triggered_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  summary       text NOT NULL,
  snapshot      jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_refs   jsonb NOT NULL DEFAULT '[]'::jsonb,
  model         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_analysis_hist_entity ON ai_analysis_history(tenant_id, entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS mfa_email_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mfa_email_codes_user ON mfa_email_codes(user_id, expires_at DESC);

-- ---------------------------------------------------------------------
-- INTEGRATION HUB: GOOGLE SHEETS TWO-WAY SYNCHRONIZATION
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS google_connections (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id                 uuid REFERENCES users(id) ON DELETE SET NULL,
  google_email            text NOT NULL,
  google_name             text,
  google_sub              text,
  avatar_url              text,
  scopes                  text[] NOT NULL DEFAULT '{}',
  encrypted_access_token  text,
  encrypted_refresh_token text,
  token_iv                text,
  token_tag               text,
  token_expires_at        timestamptz,
  status                  text NOT NULL DEFAULT 'connected'
                          CHECK (status IN ('connected','pending_auth','expired','revoked','disconnected')),
  is_primary              boolean NOT NULL DEFAULT true,
  last_synced_at          timestamptz,
  last_verified_at        timestamptz,
  metadata                jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, google_email)
);
CREATE INDEX IF NOT EXISTS idx_google_connections_tenant ON google_connections(tenant_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS google_spreadsheets (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  connection_id     uuid REFERENCES google_connections(id) ON DELETE SET NULL,
  spreadsheet_id    text NOT NULL,
  title             text NOT NULL,
  url               text,
  owner_email       text,
  drive_modified_at timestamptz,
  is_pinned         boolean NOT NULL DEFAULT false,
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived','disconnected')),
  last_synced_at    timestamptz,
  created_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, spreadsheet_id)
);
CREATE INDEX IF NOT EXISTS idx_google_spreadsheets_tenant ON google_spreadsheets(tenant_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS google_worksheets (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  spreadsheet_ref_id uuid REFERENCES google_spreadsheets(id) ON DELETE CASCADE,
  spreadsheet_id     text NOT NULL,
  sheet_id           int NOT NULL DEFAULT 0,
  title              text NOT NULL,
  row_count          int NOT NULL DEFAULT 0,
  column_count       int NOT NULL DEFAULT 0,
  headers            jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_fetched_at    timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, spreadsheet_id, title)
);
CREATE INDEX IF NOT EXISTS idx_google_worksheets_sheet ON google_worksheets(tenant_id, spreadsheet_id);

CREATE TABLE IF NOT EXISTS google_sync_configurations (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                      text NOT NULL,
  connection_id             uuid REFERENCES google_connections(id) ON DELETE SET NULL,
  spreadsheet_id            text NOT NULL,
  spreadsheet_title         text NOT NULL,
  worksheet_title           text NOT NULL,
  entity_type               text NOT NULL,
  direction                 text NOT NULL DEFAULT 'two_way' CHECK (direction IN ('import','export','two_way')),
  execution_mode            text NOT NULL DEFAULT 'manual' CHECK (execution_mode IN ('manual','scheduled')),
  approval_policy           text NOT NULL DEFAULT 'updates_and_sensitive'
                            CHECK (approval_policy IN ('always_require','updates_and_sensitive','sensitive_only','auto_low_risk')),
  conflict_policy           text NOT NULL DEFAULT 'field_level'
                            CHECK (conflict_policy IN ('flo360_wins','sheets_wins','field_level','manual')),
  match_keys                text[] NOT NULL DEFAULT ARRAY['code','email'],
  allow_deletions           boolean NOT NULL DEFAULT false,
  include_restricted_fields boolean NOT NULL DEFAULT false,
  filter_config             jsonb NOT NULL DEFAULT '{}'::jsonb,
  checkpoint_token          text,
  last_sync_cursor          jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at            timestamptz,
  status                    text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','disabled')),
  created_by                uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_google_sync_configs_tenant ON google_sync_configurations(tenant_id, entity_type, status);

CREATE TABLE IF NOT EXISTS google_field_mappings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  configuration_id uuid NOT NULL REFERENCES google_sync_configurations(id) ON DELETE CASCADE,
  entity_type      text NOT NULL,
  sheet_column     text NOT NULL,
  flo360_field     text NOT NULL,
  field_label      text,
  data_type        text NOT NULL DEFAULT 'string',
  is_required      boolean NOT NULL DEFAULT false,
  is_sensitive     boolean NOT NULL DEFAULT false,
  is_key_field     boolean NOT NULL DEFAULT false,
  sync_direction   text NOT NULL DEFAULT 'two_way' CHECK (sync_direction IN ('import','export','two_way')),
  source_of_truth  text NOT NULL DEFAULT 'configurable' CHECK (source_of_truth IN ('flo360','sheets','configurable')),
  default_value    text,
  transform_rule   text,
  column_order     int NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (configuration_id, flo360_field)
);
CREATE INDEX IF NOT EXISTS idx_google_field_mappings_cfg ON google_field_mappings(tenant_id, configuration_id, column_order);

CREATE TABLE IF NOT EXISTS google_sync_schedules (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  configuration_id     uuid NOT NULL REFERENCES google_sync_configurations(id) ON DELETE CASCADE,
  direction            text NOT NULL DEFAULT 'two_way' CHECK (direction IN ('import','export','two_way')),
  frequency            text NOT NULL DEFAULT 'daily' CHECK (frequency IN ('manual','hourly','daily','weekly','custom')),
  cron_expression      text,
  interval_minutes     int NOT NULL DEFAULT 1440,
  timezone             text NOT NULL DEFAULT 'Asia/Kolkata',
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','disabled')),
  notify_on_failure    boolean NOT NULL DEFAULT true,
  notify_emails        text[] NOT NULL DEFAULT '{}',
  last_run_at          timestamptz,
  last_run_status      text,
  next_run_at          timestamptz,
  consecutive_failures int NOT NULL DEFAULT 0,
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_google_sync_schedules_due ON google_sync_schedules(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_google_sync_schedules_tenant ON google_sync_schedules(tenant_id, configuration_id);

CREATE TABLE IF NOT EXISTS google_sync_jobs (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code                   text NOT NULL,
  configuration_id       uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
  schedule_id            uuid REFERENCES google_sync_schedules(id) ON DELETE SET NULL,
  connection_id          uuid REFERENCES google_connections(id) ON DELETE SET NULL,
  job_type               text NOT NULL CHECK (job_type IN ('import','export','two_way','retry','rollback')),
  direction              text NOT NULL CHECK (direction IN ('import','export','two_way')),
  entity_type            text NOT NULL,
  spreadsheet_id         text NOT NULL,
  spreadsheet_title      text,
  worksheet_title        text NOT NULL,
  trigger_source         text NOT NULL DEFAULT 'manual' CHECK (trigger_source IN ('manual','scheduled','approval','retry','rollback')),
  idempotency_key        text,
  correlation_id         text NOT NULL,
  status                 text NOT NULL DEFAULT 'preview'
                         CHECK (status IN ('preview','pending_approval','queued','running','completed','partial','failed','cancelled','rolled_back')),
  total_rows             int NOT NULL DEFAULT 0,
  created_count          int NOT NULL DEFAULT 0,
  updated_count          int NOT NULL DEFAULT 0,
  skipped_count          int NOT NULL DEFAULT 0,
  rejected_count         int NOT NULL DEFAULT 0,
  pending_approval_count int NOT NULL DEFAULT 0,
  conflict_count         int NOT NULL DEFAULT 0,
  exported_count         int NOT NULL DEFAULT 0,
  summary                jsonb NOT NULL DEFAULT '{}'::jsonb,
  checkpoint_before      jsonb NOT NULL DEFAULT '{}'::jsonb,
  checkpoint_after       jsonb NOT NULL DEFAULT '{}'::jsonb,
  initiated_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  initiated_by_name      text,
  started_at             timestamptz,
  completed_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_google_sync_jobs_idem ON google_sync_jobs(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_google_sync_jobs_tenant ON google_sync_jobs(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS google_sync_records (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_id             uuid NOT NULL REFERENCES google_sync_jobs(id) ON DELETE CASCADE,
  configuration_id   uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
  entity_type        text NOT NULL,
  direction          text NOT NULL CHECK (direction IN ('import','export','two_way')),
  row_number         int,
  external_row_key   text,
  flo360_record_id   uuid,
  flo360_record_code text,
  action             text NOT NULL CHECK (action IN ('create','update','export','skip','reject','conflict','delete','pending_approval')),
  status             text NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','applied','skipped','rejected','failed','pending_approval','conflict','rolled_back')),
  before_snapshot    jsonb,
  after_snapshot     jsonb,
  sheet_row_data     jsonb,
  validation_errors  jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_message      text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_google_sync_records_job ON google_sync_records(tenant_id, job_id, status);

CREATE TABLE IF NOT EXISTS google_external_record_mappings (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  configuration_id        uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
  entity_type             text NOT NULL,
  flo360_record_id        uuid NOT NULL,
  flo360_record_code      text,
  spreadsheet_id          text NOT NULL,
  worksheet_title         text NOT NULL,
  external_row_key        text NOT NULL,
  sheet_row_number        int,
  last_flo360_hash        text,
  last_sheet_hash         text,
  last_synced_snapshot    jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_flo360_updated_at  timestamptz,
  last_sheet_updated_at   timestamptz,
  last_synced_at          timestamptz NOT NULL DEFAULT now(),
  is_deleted              boolean NOT NULL DEFAULT false,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, entity_type, flo360_record_id, spreadsheet_id, worksheet_title)
);
CREATE INDEX IF NOT EXISTS idx_google_ext_map_lookup ON google_external_record_mappings(tenant_id, spreadsheet_id, worksheet_title, entity_type);

CREATE TABLE IF NOT EXISTS google_sync_approvals (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_id            uuid NOT NULL REFERENCES google_sync_jobs(id) ON DELETE CASCADE,
  configuration_id  uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
  entity_type       text NOT NULL,
  direction         text NOT NULL CHECK (direction IN ('import','export','two_way')),
  summary           text NOT NULL,
  reason            text NOT NULL,
  risk_level        text NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low','medium','high','sensitive')),
  changes_preview   jsonb NOT NULL DEFAULT '[]'::jsonb,
  counts            jsonb NOT NULL DEFAULT '{}'::jsonb,
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','executed','failed')),
  requested_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  requested_by_name text,
  reviewed_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by_name  text,
  reviewed_at       timestamptz,
  decision_notes    text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_google_sync_approvals_tenant ON google_sync_approvals(tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS google_sync_conflicts (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_id                 uuid REFERENCES google_sync_jobs(id) ON DELETE SET NULL,
  configuration_id       uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
  entity_type            text NOT NULL,
  flo360_record_id       uuid,
  flo360_record_code     text,
  external_row_key       text,
  sheet_row_number       int,
  field_name             text NOT NULL,
  field_label            text,
  previous_synced_value  text,
  flo360_value           text,
  sheet_value            text,
  flo360_modified_at     timestamptz,
  sheet_modified_at      timestamptz,
  modification_source    text NOT NULL DEFAULT 'both',
  recommended_resolution text NOT NULL DEFAULT 'keep_flo360' CHECK (recommended_resolution IN ('keep_flo360','use_sheets','manual')),
  policy_hint            text,
  status                 text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','ignored')),
  resolved_action        text,
  resolved_value         text,
  resolved_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_by_name       text,
  resolved_at            timestamptz,
  resolution_notes       text,
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_google_sync_conflicts_tenant ON google_sync_conflicts(tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS google_sync_logs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_id           uuid REFERENCES google_sync_jobs(id) ON DELETE CASCADE,
  configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
  correlation_id   text NOT NULL,
  level            text NOT NULL DEFAULT 'info' CHECK (level IN ('info','warn','error')),
  event_type       text NOT NULL,
  message          text NOT NULL,
  actor_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name       text,
  details          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_google_sync_logs_tenant ON google_sync_logs(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS google_sync_errors (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_id           uuid REFERENCES google_sync_jobs(id) ON DELETE SET NULL,
  configuration_id uuid REFERENCES google_sync_configurations(id) ON DELETE SET NULL,
  record_id        uuid REFERENCES google_sync_records(id) ON DELETE SET NULL,
  correlation_id   text NOT NULL,
  error_code       text NOT NULL,
  error_category   text NOT NULL DEFAULT 'unknown'
                   CHECK (error_category IN ('auth','quota','validation','conflict','permission','network','schema','unknown')),
  message          text NOT NULL,
  row_number       int,
  field_name       text,
  payload          jsonb NOT NULL DEFAULT '{}'::jsonb,
  retryable        boolean NOT NULL DEFAULT true,
  retry_count      int NOT NULL DEFAULT 0,
  resolved_at      timestamptz,
  resolved_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_google_sync_errors_tenant ON google_sync_errors(tenant_id, resolved_at, created_at DESC);

-- ---------------------------------------------------------------------
-- COMMERCIAL PRICING CATALOG (Super Admin editable, PostgreSQL-backed)
-- ---------------------------------------------------------------------
ALTER TABLE demo_registrations ADD COLUMN IF NOT EXISTS billing_cycle text NOT NULL DEFAULT 'annual';
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_cycle text NOT NULL DEFAULT 'annual';

CREATE TABLE IF NOT EXISTS saas_plans (
  code                   text PRIMARY KEY,
  name                   text NOT NULL,
  short_name             text NOT NULL,
  tagline                text NOT NULL,
  badge_text             text,
  is_popular             boolean NOT NULL DEFAULT false,
  is_custom              boolean NOT NULL DEFAULT false,
  currency               text NOT NULL DEFAULT 'INR',
  annual_price_per_user  int NOT NULL DEFAULT 0,
  monthly_price_per_user int NOT NULL DEFAULT 0,
  annual_total_per_user  int NOT NULL DEFAULT 0,
  default_seats          int NOT NULL DEFAULT 5,
  max_users              int NOT NULL DEFAULT 5,
  trial_days             int NOT NULL DEFAULT 14,
  modules                text[] NOT NULL DEFAULT '{}',
  features               text[] NOT NULL DEFAULT '{}',
  feature_flags          jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_tier                text NOT NULL DEFAULT 'Standard',
  ai_monthly_credits     int NOT NULL DEFAULT 0,
  ai_monthly_token_limit int NOT NULL DEFAULT 0,
  ai_agents_enabled      boolean NOT NULL DEFAULT false,
  cta_label              text NOT NULL DEFAULT 'Start free trial',
  sort_order             int NOT NULL DEFAULT 0,
  is_active              boolean NOT NULL DEFAULT true,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS saas_addons (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  name         text NOT NULL,
  price_label  text NOT NULL,
  billing_type text NOT NULL DEFAULT 'monthly' CHECK (billing_type IN ('monthly','one_time','usage','custom')),
  description  text,
  sort_order   int NOT NULL DEFAULT 0,
  is_active    boolean NOT NULL DEFAULT true,
  updated_at   timestamptz NOT NULL DEFAULT now()
);


