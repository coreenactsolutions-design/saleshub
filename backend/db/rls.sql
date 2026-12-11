-- Optional hardening: enforce tenant isolation inside PostgreSQL.
--
-- Apply once per database, then run the API as a NON-superuser role (superusers and
-- table owners bypass RLS unless FORCE is set, which is why FORCE is used below).
--
--   psql "$DATABASE_URL" -f backend/db/rls.sql
--
-- The API sets `app.tenant_id` on every request transaction; policies compare against it.
-- Rows with a NULL setting are invisible, so a forgotten context fails closed.

CREATE OR REPLACE FUNCTION current_tenant() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'accounts','contacts','leads','opportunities','activities',
    'products','price_lists','price_list_items','quotations','quotation_items',
    'sales_orders','contracts','invoices','invoice_items','payments','payment_allocations',
    'projects','project_milestones','project_tasks','tickets','ticket_comments',
    'campaigns','campaign_members','partners','deal_registrations',
    'workflows','approvals','documents','portal_users','notifications','sequences',
    'ai_conversations','ai_messages','ai_actions','ai_usage_logs','ai_knowledge_docs'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant())',
      t
    );
  END LOOP;
END $$;
