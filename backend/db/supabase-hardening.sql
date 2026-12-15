-- =====================================================================
-- Hardening for hosted Postgres (Supabase, Neon, RDS, ...).
--
-- Supabase exposes the `public` schema through PostgREST. Flo360 owns its
-- own authentication and connects as the `postgres` role, which bypasses RLS —
-- but the `anon` and `authenticated` API roles must not be able to read CRM
-- data straight from the REST endpoint.
--
-- This enables row-level security on every Flo360 table with NO policies
-- (deny everything for API roles) and revokes their table privileges.
-- The application is unaffected because it connects as the owner.
--
--   psql "$DATABASE_URL" -f backend/db/supabase-hardening.sql
-- =====================================================================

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
    'tenants','users','roles','tenant_users','subscriptions','audit_log','demo_registrations',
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
    'user_sessions','user_api_tokens','user_connected_apps','user_support_requests','password_reset_tokens','mfa_email_codes',
    'plan_change_requests','saas_plans',
    'google_connections','google_spreadsheets','google_worksheets','google_sync_configurations',
    'google_field_mappings','google_sync_schedules','google_sync_jobs','google_sync_records',
    'google_external_record_mappings','google_sync_approvals','google_sync_conflicts',
    'google_sync_logs','google_sync_errors'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      -- Revoking is best-effort: roles may not exist outside Supabase.
      BEGIN
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
      EXCEPTION WHEN undefined_object THEN NULL;
      END;
    END IF;
  END LOOP;
END $$;

-- Keep the app's own role working even if it is not the table owner.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    EXECUTE 'GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres';
    EXECUTE 'GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres';
  END IF;
END $$;
