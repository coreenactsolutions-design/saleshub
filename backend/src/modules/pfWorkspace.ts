import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, notFound } from '../core/http';
import { one, query } from '../db';
import { recordAudit } from '../core/audit';
import { ensurePfWorkspaceTenantInitialized, seedEdgetechWorkspaceExtras } from '../db/pfWorkspaceSchema';

const router = Router();

/**
 * Canonical embedded business process flows for each module (Sections 2.A – 2.P).
 */
export const EMBEDDED_FLOWS: Record<string, Array<{ code: string; label: string }>> = {
  lead: [
    { code: 'new', label: 'New Lead' },
    { code: 'contacted', label: 'Contacted' },
    { code: 'qualification', label: 'Qualification' },
    { code: 'duplicate_check', label: 'Duplicate Verification' },
    { code: 'qualified', label: 'Qualified' },
    { code: 'converted', label: 'Opportunity Created' },
  ],
  project: [
    { code: 'new_enquiry', label: 'Registration' },
    { code: 'duplicate_check', label: 'Duplicate Check' },
    { code: 'manager_approval', label: 'Manager Approval' },
    { code: 'assigned', label: 'Ownership Assignment' },
    { code: 'active', label: 'Active Project' },
    { code: 'execution', label: 'Execution' },
    { code: 'closed', label: 'Closure' },
  ],
  opportunity: [
    { code: 'qualification', label: 'Qualify' },
    { code: 'requirement_analysis', label: 'Develop' },
    { code: 'quotation_submitted', label: 'Propose' },
    { code: 'commercial_negotiation', label: 'Negotiate' },
    { code: 'order_won', label: 'Won / Lost' },
  ],
  customer_po: [
    { code: 'received', label: 'PO Received' },
    { code: 'duplicate_check', label: 'Duplicate Check' },
    { code: 'comparison', label: 'Quotation Comparison' },
    { code: 'deviation_review', label: 'Deviation Review' },
    { code: 'verified', label: 'Approved' },
    { code: 'so_created', label: 'Sales Order Created' },
  ],
  sales_order: [
    { code: 'order_released', label: 'Approved PO' },
    { code: 'bc_synced', label: 'BC Sales Order' },
    { code: 'procurement', label: 'Procurement' },
    { code: 'production', label: 'Production' },
    { code: 'dispatch', label: 'Dispatch' },
    { code: 'installation', label: 'Installation' },
    { code: 'invoiced', label: 'Invoicing' },
    { code: 'collected', label: 'Collection' },
  ],
  procurement: [
    { code: 'material_req', label: 'Material Requirement' },
    { code: 'requisition', label: 'Purchase Requisition' },
    { code: 'approval', label: 'Approval' },
    { code: 'purchase_order', label: 'Purchase Order' },
    { code: 'vendor_confirmation', label: 'Vendor Confirmation' },
    { code: 'goods_receipt', label: 'Goods Receipt' },
    { code: 'quality_check', label: 'Quality Check' },
  ],
  inventory: [
    { code: 'availability_check', label: 'Availability Check' },
    { code: 'reserved', label: 'Reservation' },
    { code: 'procurement_if_short', label: 'Procurement if Short' },
    { code: 'material_allocation', label: 'Material Allocation' },
    { code: 'issued', label: 'Issued to Production' },
  ],
  production: [
    { code: 'order_released', label: 'Production Planning' },
    { code: 'material_check', label: 'Material Availability' },
    { code: 'released', label: 'Production Release' },
    { code: 'manufacturing', label: 'Manufacturing' },
    { code: 'quality_inspection', label: 'Quality Inspection' },
    { code: 'ready_for_dispatch', label: 'Ready for Dispatch' },
  ],
  dispatch: [
    { code: 'scheduled', label: 'Material Ready' },
    { code: 'quality_cleared', label: 'Quality Clearance' },
    { code: 'payment_clearance', label: 'Payment Clearance' },
    { code: 'approved', label: 'Dispatch Approval' },
    { code: 'dispatched', label: 'Dispatched' },
    { code: 'delivered', label: 'Delivered' },
  ],
  invoice: [
    { code: 'eligible', label: 'Billing Eligibility' },
    { code: 'pending', label: 'BC Invoice Posting' },
    { code: 'synced', label: 'Invoice Sync' },
    { code: 'partially_paid', label: 'Payment Tracking' },
    { code: 'paid', label: 'Settlement' },
  ],
  closure: [
    { code: 'installation_completed', label: 'Installation Completed' },
    { code: 'warranty_active', label: 'Warranty Active' },
    { code: 'handover', label: 'Customer Handover' },
    { code: 'closed', label: 'Closed' },
  ],
};

async function ensureReady(tenantId: string, tenantCode?: string) {
  const existing = await one<{ id: string }>('SELECT id FROM edg_escalation_rules WHERE tenant_id = $1 LIMIT 1', [tenantId]);
  if (!existing) {
    if (tenantCode === 'EDG') {
      await seedEdgetechWorkspaceExtras({ query } as any, tenantId);
    } else {
      await ensurePfWorkspaceTenantInitialized({ query } as any, tenantId);
    }
  }
}

/* =====================================================================
 * 1. ALL 16 DRILL-DOWN DASHBOARD CARDS (Section 6)
 * ===================================================================== */
router.get('/dashboard-cards', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureReady(tid, req.ctx.tenantCode);

  const zone = typeof req.query.zone === 'string' && req.query.zone.trim() ? req.query.zone.trim().toUpperCase() : '';
  const owner = typeof req.query.owner === 'string' && req.query.owner.trim() ? `%${req.query.owner.trim().toLowerCase()}%` : '';

  const [
    leads, projects, dupes, opps, quotes, pos, orders, procOpen, shortages,
    execs, dispatches, installs, invoices, milestones, amcs, syncFails,
  ] = await Promise.all([
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_leads WHERE tenant_id=$1 ${zone ? 'AND upper(zone_code)=$2' : ''}`, zone ? [tid, zone] : [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_projects WHERE tenant_id=$1 ${zone ? 'AND upper(zone_code)=$2' : ''}`, zone ? [tid, zone] : [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_duplicate_matches WHERE tenant_id=$1 AND status='pending'`, [tid]),
    one<{ c: number; v: number }>(`SELECT COUNT(*)::int AS c, COALESCE(SUM(estimated_value),0)::float AS v FROM edg_opportunities WHERE tenant_id=$1 AND closure_status IS NULL ${zone ? 'AND upper(zone_code)=$2' : ''} ${owner ? `AND lower(owner_name) LIKE $${zone ? 3 : 2}` : ''}`, [tid, ...(zone ? [zone] : []), ...(owner ? [owner] : [])]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_approvals WHERE tenant_id=$1 AND status='pending'`, [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_customer_pos WHERE tenant_id=$1`, [tid]),
    one<{ c: number; v: number }>(`SELECT COUNT(*)::int AS c, COALESCE(SUM(order_value),0)::float AS v FROM edg_sales_orders WHERE tenant_id=$1 ${zone ? 'AND upper(zone_code)=$2' : ''}`, zone ? [tid, zone] : [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_purchase_orders WHERE tenant_id=$1 AND status NOT IN ('received','closed')`, [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_inventory_reservations WHERE tenant_id=$1 AND shortage_qty > 0`, [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_order_executions WHERE tenant_id=$1 AND (delay_reason IS NOT NULL OR stage NOT IN ('ready_for_dispatch','completed'))`, [tid]),
    one<{ c: number; h: number }>(`SELECT COUNT(*)::int AS c, COUNT(*) FILTER (WHERE dispatch_hold = true)::int AS h FROM edg_dispatches WHERE tenant_id=$1 AND status NOT IN ('delivered')`, [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_installations WHERE tenant_id=$1 AND stage NOT IN ('signed_off')`, [tid]),
    one<{ c: number; amt: number }>(`SELECT COUNT(*)::int AS c, COALESCE(SUM(outstanding_amount),0)::float AS amt FROM edg_invoices WHERE tenant_id=$1 AND status NOT IN ('paid')`, [tid]),
    one<{ due: number; ov: number; ov_amt: number }>(`SELECT COUNT(*) FILTER (WHERE status IN ('due','partially_paid','upcoming'))::int AS due, COUNT(*) FILTER (WHERE status='overdue')::int AS ov, COALESCE(SUM(GREATEST(0, amount_due - amount_received)) FILTER (WHERE status='overdue'),0)::float AS ov_amt FROM edg_bc_payment_milestones WHERE tenant_id=$1`, [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_amc_contracts WHERE tenant_id=$1`, [tid]),
    one<{ c: number }>(`SELECT COUNT(*)::int AS c FROM edg_bc_sync_queue WHERE tenant_id=$1 AND sync_status='failed'`, [tid]),
  ]);

  const cards = [
    { key: 'total_leads', label: 'Total Leads', value: leads?.c ?? 0, sub: 'Stage 1 & 2 funnel', to: '/project-flow/leads', tone: 'neutral' },
    { key: 'active_projects', label: 'Active Projects', value: projects?.c ?? 0, sub: 'Centralized Project Master', to: '/project-flow/projects', tone: 'brand' },
    { key: 'duplicate_projects', label: 'Duplicate Projects', value: dupes?.c ?? 0, sub: 'Verification queue', to: '/project-flow/boq-intelligence', tone: (dupes?.c ?? 0) > 0 ? 'warning' : 'success' },
    { key: 'open_opportunities', label: 'Open Opportunities', value: opps?.c ?? 0, amount: opps?.v ?? 0, sub: 'Active pipeline value', to: '/project-flow/opportunities', tone: 'brand' },
    { key: 'pending_quotations', label: 'Pending Approvals', value: quotes?.c ?? 0, sub: 'Quotation / commercial', to: '/project-flow/approvals', tone: (quotes?.c ?? 0) > 0 ? 'warning' : 'success' },
    { key: 'order_booking', label: 'Order Booking', value: orders?.c ?? 0, amount: orders?.v ?? 0, sub: `${pos?.c ?? 0} Customer POs`, to: '/project-flow/sales-orders', tone: 'success' },
    { key: 'procurement_pending', label: 'Procurement Pending', value: procOpen?.c ?? 0, sub: 'BC Purchase Orders', to: '/project-flow/procurement', tone: (procOpen?.c ?? 0) > 0 ? 'warning' : 'neutral' },
    { key: 'material_shortage', label: 'Material Shortage', value: shortages?.c ?? 0, sub: 'Inventory gap alerts', to: '/project-flow/inventory', tone: (shortages?.c ?? 0) > 0 ? 'danger' : 'success' },
    { key: 'production_delayed', label: 'Production Active / Risk', value: execs?.c ?? 0, sub: 'Manufacturing & FAT', to: '/project-flow/execution', tone: (execs?.c ?? 0) > 0 ? 'warning' : 'success' },
    { key: 'dispatch_pending', label: 'Dispatch Pending', value: dispatches?.c ?? 0, sub: `${dispatches?.h ?? 0} on payment hold`, to: '/project-flow/dispatch', tone: (dispatches?.h ?? 0) > 0 ? 'danger' : 'neutral' },
    { key: 'installation_pending', label: 'Installation Pending', value: installs?.c ?? 0, sub: 'Site & commissioning', to: '/project-flow/installation', tone: 'neutral' },
    { key: 'invoice_pending', label: 'Invoice Outstanding', value: invoices?.c ?? 0, amount: invoices?.amt ?? 0, sub: 'Posted & pending BC', to: '/project-flow/invoices', tone: 'warning' },
    { key: 'payment_due', label: 'Payment Milestones Due', value: milestones?.due ?? 0, sub: 'BC collection schedule', to: '/project-flow/escalations', tone: 'neutral' },
    { key: 'overdue_payments', label: 'Overdue Payments', value: milestones?.ov ?? 0, amount: milestones?.ov_amt ?? 0, sub: 'Escalation active', to: '/project-flow/escalations', tone: (milestones?.ov ?? 0) > 0 ? 'danger' : 'success' },
    { key: 'amc_renewal', label: 'AMC Contracts', value: amcs?.c ?? 0, sub: 'Renewal pipeline', to: '/project-flow/amc', tone: 'brand' },
    { key: 'erp_sync_failed', label: 'ERP Sync Failed', value: syncFails?.c ?? 0, sub: 'D365 BC error queue', to: '/project-flow/d365-bc', tone: (syncFails?.c ?? 0) > 0 ? 'danger' : 'success' },
  ];

  res.json({ data: { cards, filter: { zone: zone || null } } });
}));

/* =====================================================================
 * 2. UNIFIED 12-TAB TRANSACTION WORKSPACE (Sections 2, 3, 4, 5, 8)
 * ===================================================================== */
function buildFlowSteps(entityType: string, currentStage: string) {
  const flow = EMBEDDED_FLOWS[entityType] ?? [{ code: currentStage, label: currentStage }];
  const norm = (currentStage || '').toLowerCase();
  let curIdx = flow.findIndex((s) => s.code === norm);
  if (curIdx === -1) curIdx = 0;
  return flow.map((s, idx) => ({
    ...s,
    state: idx < curIdx ? 'completed' : idx === curIdx ? 'current' : 'pending',
    index: idx,
  }));
}

async function loadTransactionCore(tenantId: string, entityType: string, id: string) {
  switch (entityType) {
    case 'lead': {
      const r = await one<any>('SELECT * FROM edg_leads WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      return {
        row: r,
        projectId: r.linked_project_id,
        header: {
          txn_id: r.lead_code, doc_no: r.lead_code, title: r.lead_name,
          customer_name: r.company_name, zone_code: r.zone_code, owner_name: r.owner_name,
          current_stage: r.status || 'new', approval_status: r.qualification_status || 'Pending',
          erp_ref: null, sync_status: 'crm_only', created_at: r.created_at, updated_at: r.updated_at,
          value: Number(r.estimated_value || 0),
        },
        fields: [
          ['Lead ID', r.lead_code], ['Lead Name', r.lead_name], ['Customer Name', r.company_name],
          ['Contact Person', r.contact_person], ['Designation', r.designation], ['Mobile', r.mobile],
          ['Email', r.email], ['Industry', r.industry], ['Lead Source', r.lead_source],
          ['Zone', r.zone_code], ['Territory', r.territory], ['Sales Owner', r.owner_name],
          ['Estimated Value', r.estimated_value], ['Expected Closure', r.expected_req_date],
          ['Next Follow-Up', r.next_follow_up_date], ['Priority', r.priority],
          ['Qualification Status', r.qualification_status], ['Product Interest', (r.product_interest || []).join(', ')],
        ],
        lineItems: [],
      };
    }
    case 'project': {
      const r = await one<any>('SELECT * FROM edg_projects WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      return {
        row: r,
        projectId: r.id,
        header: {
          txn_id: r.project_code, doc_no: r.project_code, title: r.project_name,
          customer_name: r.end_customer_name, zone_code: r.zone_code, owner_name: r.primary_owner_name || 'Unassigned',
          current_stage: r.lifecycle_stage || r.status || 'active', approval_status: r.is_locked ? 'Locked / Approved' : 'Active',
          erp_ref: r.bc_project_id || null, sync_status: 'synced', created_at: r.created_at, updated_at: r.updated_at,
          value: Number(r.estimated_value || 0),
        },
        fields: [
          ['Project ID', r.project_code], ['Project Name', r.project_name], ['End Customer', r.end_customer_name],
          ['Disclosure Status', r.disclosure_status], ['Location', r.location], ['Industry', r.industry],
          ['Zone', r.zone_code], ['Project Owner', r.primary_owner_name], ['Estimated Value', r.estimated_value],
          ['Project Type', r.project_type], ['Phase', r.phase], ['Duplicate Check', r.duplicate_verified ? 'Verified' : 'Pending'],
          ['Ownership Lock', r.is_locked ? 'Locked' : 'Open'], ['Remarks', r.remarks],
        ],
        lineItems: [],
      };
    }
    case 'opportunity': {
      const r = await one<any>('SELECT * FROM edg_opportunities WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      const weighted = Math.round(Number(r.estimated_value || 0) * (Number(r.probability_pct || 0) / 100));
      return {
        row: r,
        projectId: r.project_id,
        header: {
          txn_id: r.opp_code, doc_no: r.opp_code, title: r.opportunity_name,
          customer_name: r.customer_name, zone_code: r.zone_code, owner_name: r.owner_name,
          current_stage: r.stage, approval_status: r.closure_status || 'Open',
          erp_ref: null, sync_status: 'crm_only', created_at: r.created_at, updated_at: r.updated_at,
          value: Number(r.estimated_value || 0),
        },
        fields: [
          ['Opportunity ID', r.opp_code], ['Opportunity Name', r.opportunity_name], ['Customer', r.customer_name],
          ['Sales Owner', r.owner_name], ['Zone', r.zone_code], ['Product Category', r.product_category],
          ['Opportunity Value', r.estimated_value], ['Win Probability', `${r.probability_pct}%`],
          ['Weighted Value', weighted], ['Expected Order Date', r.expected_order_date],
          ['Competitor', r.competitor_details], ['Decision Maker', r.decision_maker],
          ['Risk Level', r.risk_level], ['Next Action', r.next_action], ['Win/Loss Reason', r.win_loss_reason],
        ],
        lineItems: [],
      };
    }
    case 'customer_po': {
      const r = await one<any>('SELECT * FROM edg_customer_pos WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      return {
        row: r,
        projectId: r.project_id,
        header: {
          txn_id: r.po_number, doc_no: r.po_number, title: `Customer PO · ${r.customer_name}`,
          customer_name: r.customer_name, zone_code: '—', owner_name: r.deviation_approved_by || 'Pending Review',
          current_stage: r.status || 'received', approval_status: r.has_deviation ? (r.deviation_approved_by ? 'Deviation Approved' : 'Pending Approval') : 'Compliant',
          erp_ref: null, sync_status: r.status === 'verified' ? 'ready_for_bc' : 'pending', created_at: r.created_at, updated_at: r.updated_at,
          value: Number(r.po_value || 0),
        },
        fields: [
          ['Customer PO Number', r.po_number], ['PO Date', r.po_date], ['Customer', r.customer_name],
          ['Quotation Value', r.quoted_value], ['PO Value', r.po_value],
          ['Variance', Number(r.po_value || 0) - Number(r.quoted_value || 0)],
          ['Financial Year', r.financial_year || '2026-27'],
          ['Payment Terms', r.payment_terms], ['Delivery Schedule', r.delivery_schedule],
          ['Warranty Terms', r.warranty_terms], ['LD Clause', r.ld_clause],
          ['Retention Amount', r.retention_amount], ['Has Deviation', r.has_deviation ? 'Yes' : 'No'],
          ['Deviation Approved By', r.deviation_approved_by], ['Attachment', r.attachment_name],
        ],
        lineItems: Array.isArray(r.comparison_matrix) ? r.comparison_matrix : [],
      };
    }
    case 'procurement': {
      const r = await one<any>('SELECT * FROM edg_purchase_orders WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      return {
        row: r,
        projectId: r.project_id,
        header: {
          txn_id: r.po_no, doc_no: r.po_no, title: `${r.item_description} (${r.vendor_name})`,
          customer_name: r.vendor_name, zone_code: 'BC', owner_name: 'Procurement',
          current_stage: r.stage, approval_status: r.status,
          erp_ref: r.bc_ref || r.po_no, sync_status: r.sync_status, created_at: r.created_at, updated_at: r.updated_at,
          value: Number(r.ordered_qty || 0) * Number(r.unit_cost || 0),
        },
        fields: [
          ['Purchase Order No.', r.po_no], ['Sales Order Ref', r.so_number], ['Vendor BC No.', r.vendor_bc_no],
          ['Vendor', r.vendor_name], ['Item Code', r.item_code], ['Description', r.item_description],
          ['Required Qty', r.required_qty], ['Ordered Qty', r.ordered_qty], ['Received Qty', r.received_qty],
          ['Pending Qty', r.pending_qty], ['Unit Cost', r.unit_cost], ['Expected Delivery', r.expected_delivery],
          ['Actual Receipt', r.actual_receipt_date], ['Delay Reason', r.delay_reason],
        ],
        lineItems: [{ item_code: r.item_code, description: r.item_description, qty: r.ordered_qty, received: r.received_qty, pending: r.pending_qty, unit_price: r.unit_cost }],
      };
    }
    case 'inventory': {
      const r = await one<any>('SELECT * FROM edg_inventory_reservations WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      return {
        row: r,
        projectId: r.project_id,
        header: {
          txn_id: r.reservation_no, doc_no: r.reservation_no, title: r.item_description,
          customer_name: r.so_number || 'Stock Pool', zone_code: r.location_code, owner_name: 'Stores / Inventory',
          current_stage: r.stage, approval_status: Number(r.shortage_qty) > 0 ? 'Shortage Alert' : 'Allocated',
          erp_ref: r.item_no, sync_status: 'synced', created_at: r.created_at, updated_at: r.last_synced_at,
          value: 0,
        },
        fields: [
          ['Reservation No.', r.reservation_no], ['BC Item Number', r.item_no], ['Description', r.item_description],
          ['Warehouse Location', r.location_code], ['Sales Order', r.so_number], ['Available Qty', r.available_qty],
          ['Reserved Qty', r.reserved_qty], ['Required Qty', r.required_qty], ['Shortage Qty', r.shortage_qty],
          ['Incoming Qty', r.incoming_qty], ['Serial / Lot No.', r.serial_lot_no], ['Last Synced', r.last_synced_at],
        ],
        lineItems: [],
      };
    }
    case 'production': {
      const r = await one<any>('SELECT * FROM edg_order_executions WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      return {
        row: r,
        projectId: r.project_id,
        header: {
          txn_id: r.production_order_no || r.so_number, doc_no: r.so_number, title: `Production · ${r.so_number}`,
          customer_name: 'D365 BC Production', zone_code: 'PUNE-MAIN', owner_name: r.responsible_dept,
          current_stage: r.stage, approval_status: `${r.progress_pct}% Complete`,
          erp_ref: r.production_order_no, sync_status: 'synced', created_at: r.created_at, updated_at: r.updated_at,
          value: 0,
        },
        fields: [
          ['Sales Order No.', r.so_number], ['Production Order No.', r.production_order_no], ['BOM Reference', r.bom_ref],
          ['Material Planning', r.material_planning_status], ['Procurement Status', r.procurement_status],
          ['Manufacturing Status', r.manufacturing_status], ['Progress %', `${r.progress_pct}%`],
          ['Planned Start', r.planned_start], ['Planned Completion', r.planned_completion],
          ['Actual Completion', r.actual_completion], ['Revised Delivery', r.revised_delivery_date],
          ['Delay Reason', r.delay_reason], ['Responsible Dept', r.responsible_dept],
        ],
        lineItems: [],
      };
    }
    case 'dispatch': {
      const r = await one<any>('SELECT * FROM edg_dispatches WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      return {
        row: r,
        projectId: null,
        soNumber: r.so_number,
        header: {
          txn_id: r.dispatch_no, doc_no: r.dispatch_no, title: `Dispatch · ${r.so_number}`,
          customer_name: r.transporter || 'Logistics', zone_code: 'DISPATCH', owner_name: 'Logistics & Finance',
          current_stage: r.status, approval_status: r.dispatch_hold ? 'PAYMENT HOLD' : (r.hold_override_by ? `Override by ${r.hold_override_by}` : 'Cleared'),
          erp_ref: r.delivery_challan || r.eway_bill_ref, sync_status: 'synced', created_at: r.created_at, updated_at: r.created_at,
          value: 0,
          dispatch_hold: r.dispatch_hold,
        },
        fields: [
          ['Dispatch ID', r.dispatch_no], ['Sales Order', r.so_number], ['Delivery Challan', r.delivery_challan],
          ['Dispatch Date', r.dispatch_date], ['Transporter', r.transporter], ['Vehicle No.', r.vehicle_no],
          ['LR Number', r.lr_number], ['E-Way Bill', r.eway_bill_ref], ['Quantity', r.dispatch_qty],
          ['Delivery Address', r.delivery_address], ['Expected Delivery', r.expected_delivery],
          ['Payment Clearance', r.payment_clearance_status], ['Dispatch Hold', r.dispatch_hold ? 'YES — Blocked' : 'No'],
          ['Hold Override By', r.hold_override_by], ['Override Reason', r.hold_override_reason], ['POD Reference', r.pod_ref],
        ],
        lineItems: [],
      };
    }
    case 'invoice': {
      const r = await one<any>('SELECT * FROM edg_invoices WHERE id=$1 AND tenant_id=$2', [id, tenantId]);
      if (!r) return null;
      return {
        row: r,
        projectId: r.project_id,
        header: {
          txn_id: r.invoice_no, doc_no: r.invoice_no, title: `${r.invoice_type} · ${r.customer_name}`,
          customer_name: r.customer_name, zone_code: 'FIN', owner_name: r.collection_owner || 'Finance',
          current_stage: r.status, approval_status: r.status,
          erp_ref: r.invoice_no, sync_status: 'synced', created_at: r.created_at, updated_at: r.updated_at,
          value: Number(r.total_amount || 0),
          read_only_erp: true,
        },
        fields: [
          ['BC Invoice No.', r.invoice_no], ['Invoice Type', r.invoice_type], ['Invoice Date', r.invoice_date],
          ['Sales Order', r.so_number], ['Customer', r.customer_name], ['Taxable Value', r.invoice_value],
          ['GST Amount', r.gst_amount], ['Invoice Total', r.total_amount], ['Payment Received', r.payment_received],
          ['Retention Amount', r.retention_amount], ['TDS Amount', r.tds_amount], ['Credit Note', r.credit_note_amount],
          ['Outstanding Amount', r.outstanding_amount], ['Due Date', r.due_date], ['Collection Owner', r.collection_owner],
        ],
        lineItems: [],
      };
    }
    case 'closure': {
      const r = await one<any>(
        `SELECT c.*, p.project_code, p.project_name, p.end_customer_name, p.zone_code
           FROM edg_project_closures c
           LEFT JOIN edg_projects p ON p.id = c.project_id
          WHERE c.id=$1 AND c.tenant_id=$2`,
        [id, tenantId],
      );
      if (!r) return null;
      return {
        row: r,
        projectId: r.project_id,
        header: {
          txn_id: r.project_code || id.slice(0, 8), doc_no: r.project_code || 'CLOSURE', title: r.project_name || 'Project Closure',
          customer_name: r.end_customer_name || '—', zone_code: r.zone_code || '—', owner_name: 'PMO & Finance',
          current_stage: r.closure_status, approval_status: r.commercial_status,
          erp_ref: r.project_code, sync_status: 'synced', created_at: r.created_at, updated_at: r.updated_at,
          value: Number(r.final_order_value || 0),
        },
        fields: [
          ['Project Code', r.project_code], ['Final Order Value', r.final_order_value],
          ['Final Invoiced', r.final_invoiced_value], ['Final Received', r.final_payment_received],
          ['Outstanding', r.outstanding_amount], ['Operational Status', r.operational_status],
          ['Commercial Status', r.commercial_status], ['Installation Done', r.installation_completed ? 'Yes' : 'No'],
          ['Customer Accepted', r.customer_accepted ? 'Yes' : 'No'], ['Warranty Active', r.warranty_active ? 'Yes' : 'No'],
          ['AMC Opportunity', r.amc_opportunity ? 'Yes' : 'No'], ['Final Margin %', `${r.final_margin_pct}%`],
          ['Closure Remarks', r.closure_remarks],
        ],
        lineItems: [],
      };
    }
    default:
      return null;
  }
}

router.get('/transactions/:entityType/:id', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const { entityType, id } = req.params;
  await ensureReady(tid, req.ctx.tenantCode);

  const core = await loadTransactionCore(tid, entityType, id);
  if (!core) throw notFound('Transaction not found.');

  const projectId = core.projectId as string | null;
  const [
    project, comments, documents, approvals, milestones, erpSync, auditLogs,
    relatedOpps, relatedPos, relatedOrders, relatedProc, relatedInv, relatedBills,
  ] = await Promise.all([
    projectId ? one<any>('SELECT id, project_code, project_name, end_customer_name, zone_code FROM edg_projects WHERE id=$1 AND tenant_id=$2', [projectId, tid]) : Promise.resolve(null),
    query<any>('SELECT * FROM edg_transaction_comments WHERE tenant_id=$1 AND (entity_id=$2 OR ($3::uuid IS NOT NULL AND project_id=$3)) ORDER BY created_at DESC LIMIT 40', [tid, id, projectId]),
    query<any>('SELECT * FROM edg_transaction_documents WHERE tenant_id=$1 AND (entity_id=$2 OR ($3::uuid IS NOT NULL AND project_id=$3)) ORDER BY created_at DESC LIMIT 40', [tid, id, projectId]),
    query<any>('SELECT * FROM edg_approvals WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 20', [tid]),
    query<any>('SELECT * FROM edg_bc_payment_milestones WHERE tenant_id=$1 ORDER BY due_date ASC NULLS LAST', [tid]),
    query<any>('SELECT * FROM edg_bc_sync_queue WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 20', [tid]),
    query<any>('SELECT * FROM audit_log WHERE tenant_id=$1 AND entity_id::text=$2 ORDER BY created_at DESC LIMIT 25', [tid, id]),
    projectId ? query<any>('SELECT id, opp_code, opportunity_name, stage FROM edg_opportunities WHERE tenant_id=$1 AND project_id=$2', [tid, projectId]) : Promise.resolve([]),
    projectId ? query<any>('SELECT id, po_number, status FROM edg_customer_pos WHERE tenant_id=$1 AND project_id=$2', [tid, projectId]) : Promise.resolve([]),
    projectId ? query<any>('SELECT id, so_number, stage FROM edg_order_executions WHERE tenant_id=$1 AND project_id=$2', [tid, projectId]) : Promise.resolve([]),
    projectId ? query<any>('SELECT id, po_no, vendor_name, status FROM edg_purchase_orders WHERE tenant_id=$1 AND project_id=$2', [tid, projectId]) : Promise.resolve([]),
    projectId ? query<any>('SELECT id, reservation_no, item_no, shortage_qty FROM edg_inventory_reservations WHERE tenant_id=$1 AND project_id=$2', [tid, projectId]) : Promise.resolve([]),
    projectId ? query<any>('SELECT id, invoice_no, status, total_amount FROM edg_invoices WHERE tenant_id=$1 AND project_id=$2', [tid, projectId]) : Promise.resolve([]),
  ]);

  const related_records = [
    ...(project ? [{ entity_type: 'project', id: project.id, ref: project.project_code, label: project.project_name, status: 'Master Project' }] : []),
    ...relatedOpps.map((o) => ({ entity_type: 'opportunity', id: o.id, ref: o.opp_code, label: o.opportunity_name, status: o.stage })),
    ...relatedPos.map((p) => ({ entity_type: 'customer_po', id: p.id, ref: p.po_number, label: 'Customer Purchase Order', status: p.status })),
    ...relatedOrders.map((s) => ({ entity_type: 'production', id: s.id, ref: s.so_number, label: 'Production & Execution', status: s.stage })),
    ...relatedProc.map((p) => ({ entity_type: 'procurement', id: p.id, ref: p.po_no, label: `Vendor PO · ${p.vendor_name}`, status: p.status })),
    ...relatedInv.map((i) => ({ entity_type: 'inventory', id: i.id, ref: i.reservation_no, label: `Inventory · ${i.item_no}`, status: Number(i.shortage_qty) > 0 ? 'shortage' : 'reserved' })),
    ...relatedBills.map((b) => ({ entity_type: 'invoice', id: b.id, ref: b.invoice_no, label: 'BC Posted Invoice', status: b.status })),
  ];

  const notifications = milestones
    .filter((m) => m.alert_level !== 'none' && !m.alert_acknowledged)
    .map((m) => ({
      id: m.id,
      level: m.alert_level,
      title: `${m.so_number} · ${m.milestone_label}`,
      detail: `${m.customer_name} — Status: ${m.status}`,
      due_date: m.due_date,
    }));

  res.json({
    data: {
      entity_type: entityType,
      id,
      header: {
        ...core.header,
        project_code: project?.project_code ?? null,
        project_id: project?.id ?? null,
      },
      process_flow: buildFlowSteps(entityType, core.header.current_stage),
      fields: core.fields.map(([label, value]) => ({ label, value: value ?? '—' })),
      line_items: core.lineItems,
      related_records,
      documents,
      approvals,
      payment_milestones: milestones,
      activities: comments,
      notifications,
      erp_sync: erpSync.slice(0, 12),
      audit_history: auditLogs,
    },
  });
}));

router.post('/transactions/:entityType/:id/advance', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const { entityType, id } = req.params;
  const body = z.object({
    target_stage: z.string().trim().min(1),
    override_reason: z.string().max(400).optional(),
  }).parse(req.body);

  // Enforce Section L Dispatch Payment Hold rule!
  if (entityType === 'dispatch' && (body.target_stage === 'dispatched' || body.target_stage === 'delivered')) {
    const d = await one<any>('SELECT * FROM edg_dispatches WHERE id=$1 AND tenant_id=$2', [id, tid]);
    if (!d) throw notFound('Dispatch not found.');
    if (d.dispatch_hold && !d.hold_override_by) {
      if (!body.override_reason || body.override_reason.trim().length < 5) {
        throw badRequest('Dispatch is blocked by a mandatory pre-dispatch payment hold. Clear payment or provide an authorized override reason.');
      }
      await query(
        `UPDATE edg_dispatches SET status=$3, dispatch_hold=false, hold_override_by=$4, hold_override_reason=$5 WHERE id=$1 AND tenant_id=$2`,
        [id, tid, body.target_stage, req.ctx.userName, body.override_reason.trim()],
      );
    } else {
      await query('UPDATE edg_dispatches SET status=$3 WHERE id=$1 AND tenant_id=$2', [id, tid, body.target_stage]);
    }
  } else if (entityType === 'lead') {
    await query('UPDATE edg_leads SET status=$3, updated_at=now() WHERE id=$1 AND tenant_id=$2', [id, tid, body.target_stage]);
  } else if (entityType === 'opportunity') {
    await query('UPDATE edg_opportunities SET stage=$3, updated_at=now() WHERE id=$1 AND tenant_id=$2', [id, tid, body.target_stage]);
  } else if (entityType === 'procurement') {
    await query('UPDATE edg_purchase_orders SET stage=$3, updated_at=now() WHERE id=$1 AND tenant_id=$2', [id, tid, body.target_stage]);
  } else if (entityType === 'inventory') {
    await query('UPDATE edg_inventory_reservations SET stage=$3 WHERE id=$1 AND tenant_id=$2', [id, tid, body.target_stage]);
  } else if (entityType === 'production') {
    await query('UPDATE edg_order_executions SET stage=$3, updated_at=now() WHERE id=$1 AND tenant_id=$2', [id, tid, body.target_stage]);
  } else if (entityType === 'closure') {
    await query('UPDATE edg_project_closures SET closure_status=$3, updated_at=now() WHERE id=$1 AND tenant_id=$2', [id, tid, body.target_stage]);
  } else if (entityType === 'customer_po') {
    await query('UPDATE edg_customer_pos SET status=$3, updated_at=now() WHERE id=$1 AND tenant_id=$2', [id, tid, body.target_stage]);
  } else {
    throw badRequest('Stage transition is controlled in D365 Business Central for this entity.');
  }

  await query(
    `INSERT INTO edg_transaction_comments (tenant_id, entity_type, entity_id, author_name, entry_type, message)
     VALUES ($1,$2,$3,$4,'status_change',$5)`,
    [tid, entityType, id, req.ctx.userName, `Moved stage to "${body.target_stage.replace(/_/g, ' ')}"${body.override_reason ? ` (Override: ${body.override_reason})` : ''}`],
  );
  await recordAudit({
    tenantId: tid, userId: req.ctx.userId, userName: req.ctx.userName,
    entity: `pf_${entityType}`, entityId: id, action: 'stage_advance',
    summary: `Advanced ${entityType} to ${body.target_stage}`,
  });
  res.json({ data: { entity_type: entityType, id, stage: body.target_stage } });
}));

router.post('/transactions/:entityType/:id/comments', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const body = z.object({
    entry_type: z.enum(['comment', 'call', 'meeting', 'follow_up', 'escalation']).default('comment'),
    message: z.string().trim().min(2).max(2000),
    next_follow_up: z.string().optional().nullable(),
    project_id: z.string().uuid().optional().nullable(),
  }).parse(req.body);
  const row = await one(
    `INSERT INTO edg_transaction_comments (tenant_id, entity_type, entity_id, project_id, author_name, entry_type, message, next_follow_up)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [tid, req.params.entityType, req.params.id, body.project_id ?? null, req.ctx.userName, body.entry_type, body.message, body.next_follow_up || null],
  );
  res.status(201).json({ data: row });
}));

router.post('/transactions/:entityType/:id/documents', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const body = z.object({
    doc_name: z.string().trim().min(2).max(200),
    doc_type: z.string().trim().default('supporting_doc'),
    version: z.string().trim().default('v1.0'),
    file_size_label: z.string().trim().max(40).optional(),
    project_id: z.string().uuid().optional().nullable(),
  }).parse(req.body);
  const row = await one(
    `INSERT INTO edg_transaction_documents (tenant_id, entity_type, entity_id, project_id, doc_name, doc_type, version, file_size_label, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [tid, req.params.entityType, req.params.id, body.project_id ?? null, body.doc_name, body.doc_type, body.version, body.file_size_label ?? '—', req.ctx.userName],
  );
  res.status(201).json({ data: row });
}));

/* =====================================================================
 * 3. PROCUREMENT POs (Section I — BC -> CRM Visibility)
 * ===================================================================== */
router.get('/procurement', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureReady(tid, req.ctx.tenantCode);
  const rows = await query(
    `SELECT po.*, p.project_code, p.project_name
       FROM edg_purchase_orders po
       LEFT JOIN edg_projects p ON p.id = po.project_id
      WHERE po.tenant_id = $1
      ORDER BY po.created_at DESC`,
    [tid],
  );
  res.json({ data: rows });
}));

router.post('/procurement', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const body = z.object({
    so_number: z.string().trim().optional().nullable(),
    vendor_bc_no: z.string().trim().min(2),
    vendor_name: z.string().trim().min(2),
    item_code: z.string().trim().min(2),
    item_description: z.string().trim().min(2),
    required_qty: z.number().min(0),
    ordered_qty: z.number().positive(),
    unit_cost: z.number().min(0).default(0),
    expected_delivery: z.string().optional().nullable(),
  }).parse(req.body);

  const poNo = `BC-PO-${new Date().getUTCFullYear()}-${String(Math.floor(1000 + Math.random() * 8999))}`;
  const row = await one(
    `INSERT INTO edg_purchase_orders (
       tenant_id, po_no, so_number, vendor_bc_no, vendor_name, item_code, item_description,
       required_qty, ordered_qty, received_qty, pending_qty, unit_cost, expected_delivery, stage, status, bc_ref, sync_status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$9,$10,$11,'purchase_order','open',$2,'synced')
     RETURNING *`,
    [tid, poNo, body.so_number ?? null, body.vendor_bc_no, body.vendor_name, body.item_code, body.item_description, body.required_qty, body.ordered_qty, body.unit_cost, body.expected_delivery || null],
  );
  res.status(201).json({ data: row });
}));

/* =====================================================================
 * 4. INVENTORY & MATERIAL RESERVATIONS (Section J — BC -> CRM)
 * ===================================================================== */
router.get('/inventory', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureReady(tid, req.ctx.tenantCode);
  const rows = await query(
    `SELECT r.*, p.project_code, p.project_name
       FROM edg_inventory_reservations r
       LEFT JOIN edg_projects p ON p.id = r.project_id
      WHERE r.tenant_id = $1
      ORDER BY r.shortage_qty DESC, r.created_at DESC`,
    [tid],
  );
  res.json({ data: rows });
}));

router.post('/inventory/reserve', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const body = z.object({
    item_no: z.string().trim().min(2),
    item_description: z.string().trim().min(2),
    location_code: z.string().trim().default('PUNE-MAIN'),
    so_number: z.string().trim().optional().nullable(),
    available_qty: z.number().min(0),
    required_qty: z.number().positive(),
    incoming_qty: z.number().min(0).default(0),
  }).parse(req.body);

  const reserved = Math.min(body.available_qty, body.required_qty);
  const shortage = Math.max(0, body.required_qty - body.available_qty);
  const resNo = `RSV-${new Date().getUTCFullYear()}-${String(Math.floor(100 + Math.random() * 899))}`;
  const row = await one(
    `INSERT INTO edg_inventory_reservations (
       tenant_id, reservation_no, item_no, item_description, location_code, so_number,
       available_qty, reserved_qty, required_qty, shortage_qty, incoming_qty, stage, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING *`,
    [
      tid, resNo, body.item_no, body.item_description, body.location_code, body.so_number ?? null,
      body.available_qty, reserved, body.required_qty, shortage, body.incoming_qty,
      shortage > 0 ? 'procurement_if_short' : 'material_allocation',
      shortage > 0 ? 'shortage' : 'reserved',
    ],
  );
  res.status(201).json({ data: row });
}));

/* =====================================================================
 * 5. DISPATCH PAYMENT-HOLD OVERRIDE (Section L)
 * ===================================================================== */
router.post('/dispatches/:id/release-hold', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const body = z.object({ reason: z.string().trim().min(5).max(400) }).parse(req.body);
  const upd = await one(
    `UPDATE edg_dispatches
        SET dispatch_hold = false,
            payment_clearance_status = 'override_approved',
            hold_override_by = $3,
            hold_override_reason = $4
      WHERE id = $1 AND tenant_id = $2 RETURNING *`,
    [req.params.id, tid, req.ctx.userName, body.reason],
  );
  if (!upd) throw notFound('Dispatch record not found.');
  await recordAudit({
    tenantId: tid, userId: req.ctx.userId, userName: req.ctx.userName,
    entity: 'edg_dispatch', entityId: req.params.id, action: 'payment_hold_override',
    summary: `Released payment hold: ${body.reason}`,
  });
  res.json({ data: upd });
}));

/* =====================================================================
 * 6. CONFIGURABLE NOTIFICATION MATRIX (Section O)
 * ===================================================================== */
router.get('/escalation-rules', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  await ensureReady(tid, req.ctx.tenantCode);
  const [rules, milestones] = await Promise.all([
    query('SELECT * FROM edg_escalation_rules WHERE tenant_id = $1 ORDER BY sort_order ASC', [tid]),
    query('SELECT * FROM edg_bc_payment_milestones WHERE tenant_id = $1 ORDER BY due_date ASC NULLS LAST', [tid]),
  ]);
  res.json({ data: { rules, milestones } });
}));

router.patch('/escalation-rules/:id', asyncHandler(async (req, res) => {
  const tid = req.ctx.tenantId;
  const body = z.object({
    enabled: z.boolean().optional(),
    days_offset: z.number().int().min(-90).max(180).optional(),
    recipient_role: z.string().trim().min(2).max(120).optional(),
  }).parse(req.body);
  const upd = await one(
    `UPDATE edg_escalation_rules
        SET enabled = COALESCE($3, enabled),
            days_offset = COALESCE($4, days_offset),
            recipient_role = COALESCE($5, recipient_role),
            updated_at = now()
      WHERE id = $1 AND tenant_id = $2 RETURNING *`,
    [req.params.id, tid, body.enabled ?? null, body.days_offset ?? null, body.recipient_role ?? null],
  );
  if (!upd) throw notFound('Escalation rule not found.');
  res.json({ data: upd });
}));

export default router;
