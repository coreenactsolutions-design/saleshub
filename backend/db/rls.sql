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
    'products','price_lists','price_list_items','quotations','quotation_items','quotation_content_masters',
    'sales_orders','contracts','invoices','invoice_items','payments','payment_allocations',
    'projects','project_milestones','project_tasks','tickets','ticket_comments',
    'campaigns','campaign_members','partners','deal_registrations',
    'workflows','approvals','documents','portal_users','notifications','sequences',
    'ai_conversations','ai_messages','ai_actions','ai_usage_logs','ai_knowledge_docs',
    'task_recurrence_rules','tasks','task_assignees','task_checklists','task_comments',
    'task_attachments','task_dependencies','task_status_history','task_reminders',
    'activity_participants','activity_attachments','activity_links','activity_comments','activity_outcomes',
    'lead_allocation_rules','lead_allocation_weights','lead_allocation_batches','lead_allocation_batch_items',
    'lead_assignments','lead_transfer_requests','lead_ownership_history','lead_allocation_logs',
    'productivity_settings','productivity_automation_runs',
    'ai_recommendations','ai_timeline_analysis','ai_customer_insights','ai_extracted_commitments',
    'ai_lead_scores','ai_opportunity_predictions','ai_recommendation_feedback',
    'ai_agent_execution_logs','ai_analysis_history',
    'google_connections','google_spreadsheets','google_worksheets','google_sync_configurations',
    'google_field_mappings','google_sync_schedules','google_sync_jobs','google_sync_records',
    'google_external_record_mappings','google_sync_approvals','google_sync_conflicts',
    'google_sync_logs','google_sync_errors'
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
