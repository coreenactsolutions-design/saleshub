import { pool, withTransaction } from './index';

const TENANT_DATA_TABLES = [
  'productivity_automation_runs',
  'productivity_settings',
  'lead_allocation_logs',
  'lead_ownership_history',
  'lead_transfer_requests',
  'lead_assignments',
  'lead_allocation_batch_items',
  'lead_allocation_batches',
  'lead_allocation_weights',
  'lead_allocation_rules',
  'activity_outcomes',
  'activity_comments',
  'activity_links',
  'activity_attachments',
  'activity_participants',
  'task_reminders',
  'task_status_history',
  'task_dependencies',
  'task_attachments',
  'task_comments',
  'task_checklists',
  'task_assignees',
  'tasks',
  'task_recurrence_rules',
  'ai_analysis_history',
  'ai_agent_execution_logs',
  'ai_recommendation_feedback',
  'ai_opportunity_predictions',
  'ai_lead_scores',
  'ai_extracted_commitments',
  'ai_customer_insights',
  'ai_timeline_analysis',
  'ai_recommendations',
  'ai_messages',
  'ai_conversations',
  'ai_actions',
  'ai_usage_logs',
  'ai_knowledge_docs',
  'portal_users',
  'documents',
  'approvals',
  'workflows',
  'deal_registrations',
  'partners',
  'campaign_members',
  'campaigns',
  'ticket_comments',
  'tickets',
  'project_tasks',
  'project_milestones',
  'projects',
  'payment_allocations',
  'payments',
  'invoice_items',
  'invoices',
  'contracts',
  'sales_orders',
  'quotation_items',
  'quotations',
  'price_list_items',
  'price_lists',
  'products',
  'activities',
  'opportunities',
  'leads',
  'contacts',
  'accounts',
  'notifications',
  'audit_log',
  'sequences',
] as const;

export async function clearTenantEntries(codeOrName: string) {
  return withTransaction(async (client) => {
    const res = await client.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM tenants
        WHERE upper(code) = upper($1) OR lower(name) = lower($1)
        LIMIT 1`,
      [codeOrName.trim()],
    );
    const tenant = res.rows[0];
    if (!tenant) {
      throw new Error(`Tenant "${codeOrName}" not found`);
    }

    for (const table of TENANT_DATA_TABLES) {
      await client.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [tenant.id]);
    }
    return tenant;
  });
}

if (require.main === module) {
  const target = process.argv[2] ?? 'COR';
  clearTenantEntries(target)
    .then((t) => {
      console.log(`[db] Cleared all business entries from tenant ${t.name} (${t.code})`);
      return pool.end();
    })
    .catch((err) => {
      console.error('[db] failed to clear tenant entries:', err);
      process.exit(1);
    });
}
