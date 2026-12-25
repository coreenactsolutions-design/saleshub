/**
 * Dedicated database schema for Edgetech Air Systems process.
 * Strictly tenant-scoped (tenant_id) and applied only for Edgetech Air Systems (code = 'EDG').
 */
export async function ensureEdgetechSchema(candidate: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<void> {
  await candidate.query(`
    CREATE TABLE IF NOT EXISTS edg_zones (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      code text NOT NULL,
      name text NOT NULL,
      regional_manager_id uuid REFERENCES users(id) ON DELETE SET NULL,
      states_covered text[] NOT NULL DEFAULT '{}',
      branch_office text,
      product_responsibility text[] NOT NULL DEFAULT '{}',
      annual_target numeric(16,2) NOT NULL DEFAULT 0,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    );

    CREATE TABLE IF NOT EXISTS edg_territories (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      country text NOT NULL DEFAULT 'India',
      state text NOT NULL,
      city text NOT NULL,
      district text,
      industrial_area text,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      assigned_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_customers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      code text NOT NULL,
      company_name text NOT NULL,
      category text NOT NULL DEFAULT 'direct_customer',
      gstin text,
      pan text,
      industry text,
      billing_address text,
      shipping_address text,
      city text,
      state text,
      website text,
      contact_person text,
      contact_email text,
      contact_mobile text,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      assigned_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      credit_terms text NOT NULL DEFAULT '30 Days',
      classification text NOT NULL DEFAULT 'B',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    );

    CREATE TABLE IF NOT EXISTS edg_projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_code text NOT NULL,
      project_name text NOT NULL,
      end_customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      end_customer_name text,
      disclosure_status text NOT NULL DEFAULT 'disclosed',
      location text,
      city text,
      state text,
      industry text,
      project_type text NOT NULL DEFAULT 'Greenfield',
      project_phase text NOT NULL DEFAULT 'Enquiry',
      estimated_value numeric(16,2) NOT NULL DEFAULT 0,
      primary_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      supporting_team jsonb NOT NULL DEFAULT '[]'::jsonb,
      status text NOT NULL DEFAULT 'pending_verification',
      duplicate_verified boolean NOT NULL DEFAULT false,
      ownership_confirmed boolean NOT NULL DEFAULT false,
      created_by uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, project_code)
    );
    CREATE INDEX IF NOT EXISTS idx_edg_projects_tenant ON edg_projects(tenant_id, status);

    CREATE TABLE IF NOT EXISTS edg_project_aliases (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      alias_name text NOT NULL,
      source text DEFAULT 'manual',
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_project_intermediaries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      customer_id uuid NOT NULL REFERENCES edg_customers(id) ON DELETE CASCADE,
      role text NOT NULL DEFAULT 'dealer',
      notes text,
      linked_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (project_id, customer_id, role)
    );

    CREATE TABLE IF NOT EXISTS edg_boqs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      boq_no text NOT NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      enquiry_id uuid,
      parent_boq_id uuid REFERENCES edg_boqs(id) ON DELETE SET NULL,
      revision text NOT NULL DEFAULT 'R00',
      is_current boolean NOT NULL DEFAULT true,
      file_name text NOT NULL,
      file_type text NOT NULL DEFAULT 'xlsx',
      file_size int NOT NULL DEFAULT 0,
      file_hash text NOT NULL,
      content_hash text NOT NULL,
      technical_hash text NOT NULL,
      drawing_no text,
      tender_no text,
      rfq_no text,
      project_name_extracted text,
      end_customer_extracted text,
      consultant_extracted text,
      contractor_extracted text,
      location_extracted text,
      document_date date,
      raw_text text,
      extracted_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'uploaded',
      processing_error text,
      confidence_score int NOT NULL DEFAULT 0,
      uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, boq_no)
    );
    CREATE INDEX IF NOT EXISTS idx_edg_boqs_tenant_hash ON edg_boqs(tenant_id, file_hash, content_hash, technical_hash);

    CREATE TABLE IF NOT EXISTS edg_boq_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      boq_id uuid NOT NULL REFERENCES edg_boqs(id) ON DELETE CASCADE,
      line_no int NOT NULL DEFAULT 1,
      equipment_type text NOT NULL,
      standardized_type text NOT NULL,
      model text,
      tag_no text,
      description text,
      quantity numeric(12,2) NOT NULL DEFAULT 1,
      capacity text,
      capacity_cfm numeric(14,2),
      static_pressure text,
      static_pressure_mmwc numeric(12,2),
      motor_rating text,
      motor_hp numeric(12,2),
      motor_speed text,
      electrical_rating text,
      moc text,
      efficiency text,
      dimensions text,
      noise_level text,
      temperature text,
      humidity text,
      accessories text,
      standards text,
      raw_json jsonb NOT NULL DEFAULT '{}'::jsonb
    );
    CREATE INDEX IF NOT EXISTS idx_edg_boq_items_boq ON edg_boq_items(boq_id);

    CREATE TABLE IF NOT EXISTS edg_enquiries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      enquiry_no text NOT NULL,
      enquiry_date date NOT NULL DEFAULT CURRENT_DATE,
      sales_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      enquiring_customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      enquiring_company_name text NOT NULL,
      intermediary_type text DEFAULT 'direct_customer',
      contact_person text NOT NULL,
      contact_email text,
      contact_mobile text,
      project_name text,
      end_customer_name text,
      disclosure_status text NOT NULL DEFAULT 'disclosed',
      project_location text,
      product_category text NOT NULL DEFAULT 'Air Handling Units',
      source text NOT NULL DEFAULT 'direct_calling',
      estimated_value numeric(16,2) NOT NULL DEFAULT 0,
      expected_closure_date date,
      next_follow_up_at date,
      requirement text NOT NULL,
      boq_id uuid REFERENCES edg_boqs(id) ON DELETE SET NULL,
      linked_project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      status text NOT NULL DEFAULT 'new',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, enquiry_no)
    );

    CREATE TABLE IF NOT EXISTS edg_duplicate_config (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
      weights jsonb NOT NULL,
      thresholds jsonb NOT NULL,
      terminology jsonb NOT NULL DEFAULT '[]'::jsonb,
      algorithm_version text NOT NULL DEFAULT 'v1.0',
      updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_duplicate_matches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      source_boq_id uuid NOT NULL REFERENCES edg_boqs(id) ON DELETE CASCADE,
      source_enquiry_id uuid REFERENCES edg_enquiries(id) ON DELETE SET NULL,
      candidate_boq_id uuid NOT NULL REFERENCES edg_boqs(id) ON DELETE CASCADE,
      candidate_project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      similarity_score int NOT NULL DEFAULT 0,
      band text NOT NULL DEFAULT 'low',
      evidence_strength text NOT NULL DEFAULT 'moderate',
      cross_zone boolean NOT NULL DEFAULT false,
      parameter_scores jsonb NOT NULL DEFAULT '[]'::jsonb,
      matching_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
      conflicting_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
      missing_info jsonb NOT NULL DEFAULT '[]'::jsonb,
      line_item_diff jsonb NOT NULL DEFAULT '{}'::jsonb,
      ai_explanation text,
      status text NOT NULL DEFAULT 'pending',
      reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
      review_remarks text,
      reviewed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_edg_dup_matches_tenant_status ON edg_duplicate_matches(tenant_id, status, similarity_score DESC);

    CREATE TABLE IF NOT EXISTS edg_ownership_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      request_no text NOT NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE CASCADE,
      enquiry_id uuid REFERENCES edg_enquiries(id) ON DELETE SET NULL,
      request_type text NOT NULL DEFAULT 'reassignment',
      from_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      to_owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
      reason text NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
      decision_remarks text,
      decided_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, request_no)
    );

    CREATE TABLE IF NOT EXISTS edg_opportunities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      opportunity_no text NOT NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      enquiry_id uuid REFERENCES edg_enquiries(id) ON DELETE SET NULL,
      customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      intermediary_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      product_category text NOT NULL DEFAULT 'Air Handling Units',
      stage text NOT NULL DEFAULT 'new_enquiry',
      probability int NOT NULL DEFAULT 10,
      estimated_value numeric(16,2) NOT NULL DEFAULT 0,
      expected_closure_date date,
      competitor text,
      technical_status text NOT NULL DEFAULT 'pending',
      commercial_status text NOT NULL DEFAULT 'pending',
      next_action text,
      remarks text,
      win_loss_reason text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, opportunity_no)
    );

    CREATE TABLE IF NOT EXISTS edg_technical_evaluations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      eval_no text NOT NULL,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      opportunity_id uuid REFERENCES edg_opportunities(id) ON DELETE SET NULL,
      boq_id uuid REFERENCES edg_boqs(id) ON DELETE SET NULL,
      assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
      status text NOT NULL DEFAULT 'pending',
      compliance_matrix jsonb NOT NULL DEFAULT '[]'::jsonb,
      deviations jsonb NOT NULL DEFAULT '[]'::jsonb,
      drawings_ref text,
      delivery_weeks int DEFAULT 8,
      remarks text,
      approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, eval_no)
    );

    CREATE TABLE IF NOT EXISTS edg_costings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      costing_no text NOT NULL,
      version text NOT NULL DEFAULT 'V1',
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      opportunity_id uuid REFERENCES edg_opportunities(id) ON DELETE SET NULL,
      boq_id uuid REFERENCES edg_boqs(id) ON DELETE SET NULL,
      raw_material numeric(16,2) NOT NULL DEFAULT 0,
      bought_out numeric(16,2) NOT NULL DEFAULT 0,
      motor_cost numeric(16,2) NOT NULL DEFAULT 0,
      electrical_cost numeric(16,2) NOT NULL DEFAULT 0,
      labour numeric(16,2) NOT NULL DEFAULT 0,
      overhead numeric(16,2) NOT NULL DEFAULT 0,
      engineering_cost numeric(16,2) NOT NULL DEFAULT 0,
      quality_cost numeric(16,2) NOT NULL DEFAULT 0,
      packing numeric(16,2) NOT NULL DEFAULT 0,
      freight numeric(16,2) NOT NULL DEFAULT 0,
      installation numeric(16,2) NOT NULL DEFAULT 0,
      commissioning numeric(16,2) NOT NULL DEFAULT 0,
      warranty_provision numeric(16,2) NOT NULL DEFAULT 0,
      other_expenses numeric(16,2) NOT NULL DEFAULT 0,
      total_cost numeric(16,2) NOT NULL DEFAULT 0,
      target_margin_pct numeric(6,2) NOT NULL DEFAULT 20,
      min_margin_pct numeric(6,2) NOT NULL DEFAULT 15,
      recommended_price numeric(16,2) NOT NULL DEFAULT 0,
      discount_pct numeric(6,2) NOT NULL DEFAULT 0,
      final_price_before_gst numeric(16,2) NOT NULL DEFAULT 0,
      gst_pct numeric(5,2) NOT NULL DEFAULT 18,
      final_price_with_gst numeric(16,2) NOT NULL DEFAULT 0,
      effective_margin_pct numeric(6,2) NOT NULL DEFAULT 20,
      status text NOT NULL DEFAULT 'draft',
      created_by uuid REFERENCES users(id) ON DELETE SET NULL,
      approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
      remarks text,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, costing_no)
    );

    CREATE TABLE IF NOT EXISTS edg_quotations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      quotation_no text NOT NULL,
      revision text NOT NULL DEFAULT 'R01',
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      enquiry_id uuid REFERENCES edg_enquiries(id) ON DELETE SET NULL,
      opportunity_id uuid REFERENCES edg_opportunities(id) ON DELETE SET NULL,
      boq_id uuid REFERENCES edg_boqs(id) ON DELETE SET NULL,
      costing_id uuid REFERENCES edg_costings(id) ON DELETE SET NULL,
      customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      intermediary_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      quotation_type text NOT NULL DEFAULT 'commercial',
      subtotal numeric(16,2) NOT NULL DEFAULT 0,
      discount_amount numeric(16,2) NOT NULL DEFAULT 0,
      freight_charges numeric(16,2) NOT NULL DEFAULT 0,
      installation_charges numeric(16,2) NOT NULL DEFAULT 0,
      gst_amount numeric(16,2) NOT NULL DEFAULT 0,
      total_amount numeric(16,2) NOT NULL DEFAULT 0,
      gross_margin_pct numeric(6,2) NOT NULL DEFAULT 0,
      payment_terms text DEFAULT '30% Advance, 60% Before Dispatch, 10% Commissioning',
      delivery_terms text DEFAULT '8-10 Weeks Ex-Works',
      warranty_terms text DEFAULT '12 Months from Commissioning / 18 Months from Dispatch',
      validity_days int NOT NULL DEFAULT 30,
      line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
      gate_checks jsonb NOT NULL DEFAULT '{}'::jsonb,
      separate_quotation_approved boolean NOT NULL DEFAULT false,
      status text NOT NULL DEFAULT 'draft',
      created_by uuid REFERENCES users(id) ON DELETE SET NULL,
      approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
      submitted_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, quotation_no)
    );

    CREATE TABLE IF NOT EXISTS edg_approvals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      approval_no text NOT NULL,
      approval_type text NOT NULL,
      entity_type text NOT NULL,
      entity_id uuid NOT NULL,
      title text NOT NULL,
      description text,
      approver_role text NOT NULL,
      level int NOT NULL DEFAULT 1,
      requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
      status text NOT NULL DEFAULT 'pending',
      remarks text,
      rejection_reason text,
      decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
      decided_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, approval_no)
    );

    CREATE TABLE IF NOT EXISTS edg_activities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      opportunity_id uuid REFERENCES edg_opportunities(id) ON DELETE SET NULL,
      owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      activity_type text NOT NULL DEFAULT 'telephone_call',
      activity_date timestamptz NOT NULL DEFAULT now(),
      details text NOT NULL,
      outcome text,
      next_action text,
      next_follow_up_at date,
      feedback text,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_sales_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      so_no text NOT NULL,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      quotation_id uuid REFERENCES edg_quotations(id) ON DELETE SET NULL,
      customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      customer_po_no text NOT NULL,
      customer_po_date date NOT NULL DEFAULT CURRENT_DATE,
      order_value numeric(16,2) NOT NULL DEFAULT 0,
      gst_amount numeric(16,2) NOT NULL DEFAULT 0,
      total_value numeric(16,2) NOT NULL DEFAULT 0,
      delivery_schedule text,
      payment_terms text,
      advance_amount numeric(16,2) NOT NULL DEFAULT 0,
      installation_required boolean NOT NULL DEFAULT true,
      warranty_terms text,
      special_instructions text,
      po_verification jsonb NOT NULL DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'pending_verification',
      erp_order_ref text,
      owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, so_no)
    );

    CREATE TABLE IF NOT EXISTS edg_erp_sync_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      sales_order_id uuid REFERENCES edg_sales_orders(id) ON DELETE CASCADE,
      tx_ref text NOT NULL,
      entity_type text NOT NULL DEFAULT 'sales_order',
      direction text NOT NULL DEFAULT 'outbound',
      erp_status text NOT NULL DEFAULT 'pending',
      erp_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
      error_message text,
      retry_count int NOT NULL DEFAULT 0,
      last_attempt_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, tx_ref)
    );

    CREATE TABLE IF NOT EXISTS edg_installations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      install_no text NOT NULL,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      sales_order_id uuid REFERENCES edg_sales_orders(id) ON DELETE SET NULL,
      customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      site_location text,
      equipment_summary text,
      installation_team text,
      planned_date date,
      actual_date date,
      commissioning_date date,
      site_readiness text NOT NULL DEFAULT 'pending',
      checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
      customer_accepted boolean NOT NULL DEFAULT false,
      pending_issues text,
      status text NOT NULL DEFAULT 'pending_dispatch',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, install_no)
    );

    CREATE TABLE IF NOT EXISTS edg_installed_assets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      asset_no text NOT NULL,
      customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      category text NOT NULL,
      model text NOT NULL,
      serial_no text NOT NULL,
      installation_date date,
      commissioning_date date,
      warranty_start date,
      warranty_end date,
      amc_status text NOT NULL DEFAULT 'active',
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, asset_no)
    );

    CREATE TABLE IF NOT EXISTS edg_service_tickets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      ticket_no text NOT NULL,
      asset_id uuid REFERENCES edg_installed_assets(id) ON DELETE SET NULL,
      customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      complaint text NOT NULL,
      priority text NOT NULL DEFAULT 'medium',
      assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
      visit_date date,
      spares_required text,
      warranty_covered boolean NOT NULL DEFAULT true,
      billable boolean NOT NULL DEFAULT false,
      resolution text,
      status text NOT NULL DEFAULT 'open',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, ticket_no)
    );

    CREATE TABLE IF NOT EXISTS edg_amc_contracts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      contract_no text NOT NULL,
      customer_id uuid REFERENCES edg_customers(id) ON DELETE SET NULL,
      project_id uuid REFERENCES edg_projects(id) ON DELETE SET NULL,
      value numeric(16,2) NOT NULL DEFAULT 0,
      start_date date NOT NULL,
      end_date date NOT NULL,
      coverage text,
      pm_schedule jsonb NOT NULL DEFAULT '[]'::jsonb,
      renewal_status text NOT NULL DEFAULT 'active',
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, contract_no)
    );

    CREATE TABLE IF NOT EXISTS edg_sales_targets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      fiscal_year text NOT NULL DEFAULT '2026-27',
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      product_category text NOT NULL DEFAULT 'All Products',
      target_amount numeric(16,2) NOT NULL DEFAULT 0,
      achieved_amount numeric(16,2) NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_sales_contributions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      project_id uuid NOT NULL REFERENCES edg_projects(id) ON DELETE CASCADE,
      sales_order_id uuid REFERENCES edg_sales_orders(id) ON DELETE SET NULL,
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      zone_id uuid REFERENCES edg_zones(id) ON DELETE SET NULL,
      contribution_role text NOT NULL DEFAULT 'primary_owner',
      share_pct numeric(5,2) NOT NULL DEFAULT 0,
      credit_amount numeric(16,2) NOT NULL DEFAULT 0,
      approved boolean NOT NULL DEFAULT false,
      approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS edg_audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
      actor_name text,
      action text NOT NULL,
      entity_type text NOT NULL,
      entity_id uuid,
      details jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_edg_audit_tenant ON edg_audit_logs(tenant_id, created_at DESC);
  `);
}
