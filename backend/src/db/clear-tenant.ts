import { pool, withTransaction, type DbRunner } from './index';

export const TENANT_DATA_TABLES = [
  'google_sync_errors',
  'google_sync_logs',
  'google_sync_conflicts',
  'google_sync_approvals',
  'google_external_record_mappings',
  'google_sync_records',
  'google_sync_jobs',
  'google_sync_schedules',
  'google_field_mappings',
  'google_sync_configurations',
  'google_worksheets',
  'google_spreadsheets',
  'user_support_requests',
  'plan_change_requests',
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
  'task_reminders',
  'task_status_history',
  'task_dependencies',
  'task_attachments',
  'task_comments',
  'task_checklists',
  'task_assignees',
  'tasks',
  'task_recurrence_rules',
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
  'quotation_content_masters',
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

export interface ClearTenantResult {
  totalDeleted: number;
  byTable: Record<string, number>;
}

export async function clearTenantDataWithClient(
  client: DbRunner,
  tenantId: string,
): Promise<ClearTenantResult> {
  let totalDeleted = 0;
  const byTable: Record<string, number> = {};

  for (const table of TENANT_DATA_TABLES) {
    const existsRes = await client.query<{ tbl: string | null }>(
      'SELECT to_regclass($1) AS tbl',
      [`public.${table}`],
    );
    if (!existsRes.rows[0]?.tbl) continue;

    const del = await client.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [tenantId]);
    const count = del.rowCount ?? 0;
    if (count > 0) {
      byTable[table] = count;
      totalDeleted += count;
    }
  }

  return { totalDeleted, byTable };
}

export async function clearTenantEntries(codeOrName: string) {
  return withTransaction(async (client) => {
    const trimmed = codeOrName.trim();
    const res = await client.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM tenants
        WHERE upper(code) = upper($1)
           OR lower(trim(name)) = lower($1)
           OR lower(trim(name)) = lower($1 || 's')
        LIMIT 1`,
      [trimmed],
    );
    const tenant = res.rows[0];
    if (!tenant) {
      throw new Error(`Tenant "${codeOrName}" not found`);
    }

    const result = await clearTenantDataWithClient(client, tenant.id);
    return { ...tenant, ...result };
  });
}

if (require.main === module) {
  const target = process.argv[2] ?? 'COR';
  clearTenantEntries(target)
    .then((t) => {
      console.log(
        `[db] Cleared ${t.totalDeleted} business entries from tenant ${t.name} (${t.code})`,
      );
      return pool.end();
    })
    .catch((err) => {
      console.error('[db] failed to clear tenant entries:', err);
      process.exit(1);
    });
}
