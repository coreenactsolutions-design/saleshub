import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { AppShell } from '@/components/layout/AppShell';
import { Spinner } from '@/components/ui/Primitives';

const PricingPage = lazy(() => import('@/pages/marketing/PricingPage'));
const Login = lazy(() => import('@/pages/auth/Login'));
const Register = lazy(() => import('@/pages/auth/Register'));
const Signup = lazy(() => import('@/pages/auth/Signup'));
const Dashboard = lazy(() => import('@/pages/workspace/Dashboard'));
const FloCommandCentre = lazy(() => import('@/pages/ai/FloCommandCentre'));
const AiRecommendationsPage = lazy(() => import('@/pages/ai/AiRecommendationsPage'));
const TeamDashboardPage = lazy(() => import('@/pages/ai/TeamDashboardPage'));
const TasksHub = lazy(() => import('@/pages/productivity/TasksHub'));
const CalendarScheduling = lazy(() => import('@/pages/productivity/CalendarScheduling'));
const ActivityHub = lazy(() => import('@/pages/productivity/ActivityHub'));
const LeadAllocationHub = lazy(() => import('@/pages/productivity/LeadAllocationHub'));
const ProductivityReportsAndSettings = lazy(() => import('@/pages/productivity/ProductivityReportsAndSettings'));

const Leads = lazy(() => import('@/pages/crm/Leads'));
const Accounts = lazy(() => import('@/pages/crm/Accounts'));
const AccountDetail = lazy(() => import('@/pages/crm/AccountDetail'));
const Contacts = lazy(() => import('@/pages/crm/Contacts'));
const Opportunities = lazy(() => import('@/pages/crm/Opportunities'));

const Products = lazy(() => import('@/pages/commercial/Products'));
const Quotations = lazy(() => import('@/pages/commercial/Quotations'));
const QuotationDetail = lazy(() => import('@/pages/commercial/QuotationDetail'));
const ContentMasters = lazy(() => import('@/pages/commercial/ContentMasters'));
const SalesOrders = lazy(() => import('@/pages/commercial/SalesOrders'));
const Contracts = lazy(() => import('@/pages/commercial/Contracts'));

const Invoices = lazy(() => import('@/pages/finance/Invoices'));
const InvoiceDetail = lazy(() => import('@/pages/finance/InvoiceDetail'));
const InvoicePrint = lazy(() => import('@/pages/finance/InvoicePrint'));
const Payments = lazy(() => import('@/pages/finance/Payments'));
const Finance = lazy(() => import('@/pages/finance/Finance'));

const Projects = lazy(() => import('@/pages/delivery/Projects'));
const ProjectDetail = lazy(() => import('@/pages/delivery/ProjectDetail'));

const Tickets = lazy(() => import('@/pages/support/Tickets'));
const TicketDetail = lazy(() => import('@/pages/support/TicketDetail'));

const Campaigns = lazy(() => import('@/pages/growth/Campaigns'));
const Partners = lazy(() => import('@/pages/growth/Partners'));
const DealRegistrations = lazy(() => import('@/pages/growth/DealRegistrations'));

const Approvals = lazy(() => import('@/pages/automation/Approvals'));
const Workflows = lazy(() => import('@/pages/automation/Workflows'));

const Reports = lazy(() => import('@/pages/insights/Reports'));
const Portal = lazy(() => import('@/pages/insights/Portal'));
const PortalLogin = lazy(() => import('@/pages/portal/PortalLogin'));
const PresentationDeck = lazy(() => import('@/pages/insights/PresentationDeck'));

const UserMasterPage = lazy(() => import('@/pages/admin/UserMasterPage'));
const UserProfileDetailPage = lazy(() => import('@/pages/admin/UserProfileDetailPage'));
const RbacMatrixPage = lazy(() => import('@/pages/admin/RbacMatrixPage'));
const ReportingHierarchyPage = lazy(() => import('@/pages/admin/ReportingHierarchyPage'));
const AdminRegistrations = lazy(() => import('@/pages/admin/AdminRegistrations'));
const AdminTenants = lazy(() => import('@/pages/admin/AdminTenants'));
const AdminPricing = lazy(() => import('@/pages/admin/AdminPricing'));
const AdminAudit = lazy(() => import('@/pages/admin/AdminAudit'));
const AdminSettings = lazy(() => import('@/pages/admin/AdminSettings'));
const UserProfile = lazy(() => import('@/pages/profile/UserProfile'));
const GoogleSheetsHub = lazy(() => import('@/pages/integrations/GoogleSheetsHub'));
const EdgetechCommandHub = lazy(() => import('@/pages/edgetech/EdgetechCommandHub'));
const EdgetechBoqIntelligence = lazy(() => import('@/pages/edgetech/EdgetechBoqIntelligence'));
const EdgetechProjectsAndZones = lazy(() => import('@/pages/edgetech/EdgetechProjectsAndZones'));
const EdgetechCommercialOps = lazy(() => import('@/pages/edgetech/EdgetechCommercialOps'));
const EdgetechTeamMaster = lazy(() => import('@/pages/edgetech/EdgetechTeamMaster'));
const EdgetechAcceptanceTracker = lazy(() => import('@/pages/edgetech/EdgetechAcceptanceTracker'));
const ProjectFlowLeadsPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowPreSales').then((m) => ({ default: m.ProjectFlowLeadsPage })),
);
const ProjectFlowOpportunitiesPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowPreSales').then((m) => ({ default: m.ProjectFlowOpportunitiesPage })),
);
const ProjectFlowPurchaseOrdersPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowFulfillment').then((m) => ({ default: m.ProjectFlowPurchaseOrdersPage })),
);
const ProjectFlowExecutionPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowFulfillment').then((m) => ({ default: m.ProjectFlowExecutionPage })),
);
const ProjectFlowQualityDispatchPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowFulfillment').then((m) => ({ default: m.ProjectFlowQualityDispatchPage })),
);
const ProjectFlowInvoicesPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowFulfillment').then((m) => ({ default: m.ProjectFlowInvoicesPage })),
);
const ProjectFlowClosuresPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowFulfillment').then((m) => ({ default: m.ProjectFlowClosuresPage })),
);
const ProjectFlowTargetsPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowAdminBi').then((m) => ({ default: m.ProjectFlowTargetsPage })),
);
const ProjectFlowReportsPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowAdminBi').then((m) => ({ default: m.ProjectFlowReportsPage })),
);
const ProjectFlowMastersHub = lazy(() => import('@/pages/edgetech/ProjectFlowMastersHub'));
const D365BcIntegrationHub = lazy(() => import('@/pages/edgetech/D365BcIntegrationHub'));
const ProjectFlowProcurementPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowSupplyChain').then((m) => ({ default: m.ProjectFlowProcurementPage })),
);
const ProjectFlowInventoryPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowSupplyChain').then((m) => ({ default: m.ProjectFlowInventoryPage })),
);
const ProjectFlowEscalationsPage = lazy(() =>
  import('@/pages/edgetech/ProjectFlowSupplyChain').then((m) => ({ default: m.ProjectFlowEscalationsPage })),
);

function RouteFallback() {
  return (
    <div className="min-h-[40vh] w-full flex items-center justify-center p-8">
      <Spinner label="Loading module…" />
    </div>
  );
}

function Protected({ children }: { children: React.ReactNode }) {
  const { me, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center p-10" style={{ background: 'var(--surface-2)' }}>
        <Spinner label="Restoring workspace session…" />
      </div>
    );
  }
  if (!me) {
    if (location.pathname === '/') {
      return <Navigate to="/login" replace />;
    }
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to="/login" state={{ from }} replace />;
  }
  return <>{children}</>;
}

function Guarded({
  permission,
  anyPermissions,
  module: moduleKey,
  superAdminOnly,
  children,
}: {
  permission: string;
  anyPermissions?: string[];
  module?: string;
  superAdminOnly?: boolean;
  children: React.ReactNode;
}) {
  const { can, me } = useAuth();
  if (superAdminOnly) {
    if (!me?.user?.is_platform_admin) {
      return (
        <div className="card empty">
          <div className="serif text-[22px]">Super Admin access required</div>
          <div className="text-[13px] mt-1">Only platform administrators can review demo and free trial requests.</div>
        </div>
      );
    }
    return <>{children}</>;
  }
  const hasModule =
    !moduleKey ||
    me?.tenant?.mode === 'internal' ||
    !me?.entitlements?.length ||
    me.entitlements.includes(moduleKey);
  if (!hasModule) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Module not enabled on current plan</div>
        <div className="text-[13px] mt-1">Ask your workspace administrator to upgrade your plan to unlock the {moduleKey} module.</div>
      </div>
    );
  }
  const allowed = anyPermissions?.length
    ? can(permission) && anyPermissions.some((p) => can(p))
    : can(permission);
  if (!allowed) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">You do not have access to this area</div>
        <div className="text-[13px] mt-1">Ask your workspace administrator for the required permission.</div>
      </div>
    );
  }
  return <>{children}</>;
}

function ProjectFlowOnly({ children }: { children: React.ReactNode }) {
  const { me } = useAuth();
  const hasProjectFlow =
    me?.tenant?.code === 'EDG' ||
    Boolean(me?.entitlements?.includes('project_flow')) ||
    Boolean(me?.tenant?.settings?.features?.project_flow) ||
    Boolean(me?.tenant?.settings?.features?.edgetech_suite);
  if (!hasProjectFlow) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">Module not enabled for this workspace</div>
        <div className="text-[13px] mt-1">Enable the Project Flow module for this tenant to access this workspace.</div>
      </div>
    );
  }
  return <>{children}</>;
}

function HomeRoute() {
  const { me } = useAuth();
  const isProjectFlowOnly =
    (me?.tenant?.code === 'EDG' ||
      Boolean(me?.entitlements?.includes('project_flow')) ||
      Boolean(me?.tenant?.settings?.features?.project_flow) ||
      Boolean(me?.tenant?.settings?.features?.edgetech_suite)) &&
    (me?.tenant?.code === 'EDG' ||
      (Array.isArray(me?.entitlements) && me.entitlements.length === 1 && me.entitlements[0] === 'project_flow'));
  if (isProjectFlowOnly) {
    return <EdgetechCommandHub />;
  }
  return <Dashboard />;
}

export default function App() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/welcome" element={<Navigate to="/login" replace />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/presentation" element={<PresentationDeck />} />
        <Route path="/explore/*" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/register" element={<Register />} />
        <Route path="/portal" element={<Navigate to="/portal/login" replace />} />
        <Route path="/portal/login" element={<PortalLogin />} />
        <Route
          path="/invoices/:id/print"
          element={
            <Protected>
              <Guarded permission="invoices:read" module="finance">
                <InvoicePrint />
              </Guarded>
            </Protected>
          }
        />
        <Route
          element={
            <Protected>
              <AppShell />
            </Protected>
          }
        >
          <Route index element={<HomeRoute />} />
          <Route path="/flo" element={<Guarded permission="ai:read"><FloCommandCentre /></Guarded>} />
          <Route path="/ai/recommendations" element={<Guarded permission="ai:read"><AiRecommendationsPage /></Guarded>} />
          <Route path="/team-dashboard" element={<Guarded permission="dashboard:read"><TeamDashboardPage /></Guarded>} />

          <Route path="/tasks" element={<Guarded permission="tasks:read"><TasksHub key="tasks-overview" initialMode="overview" /></Guarded>} />
          <Route path="/tasks/my" element={<Guarded permission="tasks:read"><TasksHub key="tasks-my" initialMode="my" /></Guarded>} />
          <Route path="/tasks/team" element={<Guarded permission="tasks:read" anyPermissions={['tasks:view_team', 'tasks:view_all']}><TasksHub key="tasks-team" initialMode="team" /></Guarded>} />
          <Route path="/tasks/assigned-by-me" element={<Guarded permission="tasks:assign"><TasksHub key="tasks-assigned" initialMode="assigned_by_me" /></Guarded>} />
          <Route path="/tasks/all" element={<Guarded permission="tasks:read"><TasksHub key="tasks-all" initialMode="all" /></Guarded>} />
          <Route path="/tasks/board" element={<Guarded permission="tasks:read"><TasksHub key="tasks-board" initialMode="board" /></Guarded>} />
          <Route path="/tasks/recurring" element={<Guarded permission="tasks:read"><TasksHub key="tasks-recurring" initialMode="recurring" /></Guarded>} />
          <Route path="/tasks/templates" element={<Guarded permission="tasks:read" anyPermissions={['tasks:view_all', 'workflows:write', 'tenants:write']}><TasksHub key="tasks-templates" initialMode="templates" /></Guarded>} />
          <Route path="/tasks/calendar" element={<Guarded permission="tasks:read"><CalendarScheduling /></Guarded>} />
          <Route path="/tasks/reminders" element={<Guarded permission="tasks:read" anyPermissions={['workflows:read', 'tasks:view_team', 'tasks:view_all']}><ProductivityReportsAndSettings key="prod-reminders" section="automation" /></Guarded>} />
          <Route path="/tasks/automation" element={<Guarded permission="workflows:read"><ProductivityReportsAndSettings key="prod-auto" section="automation" /></Guarded>} />
          <Route path="/tasks/reports" element={<Guarded permission="reports:read"><ProductivityReportsAndSettings key="prod-reports" section="reports" /></Guarded>} />
          <Route path="/tasks/settings" element={<Guarded permission="tasks:read" anyPermissions={['tasks:view_all', 'workflows:write', 'tenants:write']}><ProductivityReportsAndSettings key="prod-settings" section="settings" /></Guarded>} />

          <Route path="/activities" element={<Guarded permission="activities:read"><ActivityHub key="act-all" initialGroup="all" /></Guarded>} />
          <Route path="/activities/calls" element={<Guarded permission="activities:read"><ActivityHub key="act-calls" initialType="call" /></Guarded>} />
          <Route path="/activities/meetings" element={<Guarded permission="activities:read"><ActivityHub key="act-meetings" initialGroup="meetings" /></Guarded>} />
          <Route path="/activities/emails" element={<Guarded permission="activities:read"><ActivityHub key="act-emails" initialType="email" /></Guarded>} />
          <Route path="/activities/whatsapp" element={<Guarded permission="activities:read"><ActivityHub key="act-whatsapp" initialType="whatsapp" /></Guarded>} />
          <Route path="/activities/notes-documents" element={<Guarded permission="activities:read"><ActivityHub key="act-notes" initialGroup="notes_documents" /></Guarded>} />
          <Route path="/activities/calls-meetings" element={<Guarded permission="activities:read"><ActivityHub key="act-calls-meetings" initialGroup="calls_meetings" /></Guarded>} />
          <Route path="/activities/:id" element={<Guarded permission="activities:read"><ActivityHub key="act-detail" initialGroup="all" /></Guarded>} />

          <Route path="/leads" element={<Guarded permission="leads:read" module="sales"><Leads /></Guarded>} />
          <Route path="/leads/allocation" element={<Guarded permission="leads:read" anyPermissions={['leads:assign', 'leads:bulk_assign']} module="sales"><LeadAllocationHub key="lead-alloc" initialTab="allocate" /></Guarded>} />
          <Route path="/leads/transfer" element={<Guarded permission="leads:read" anyPermissions={['leads:transfer', 'leads:bulk_transfer']} module="sales"><LeadAllocationHub key="lead-transfer" initialTab="transfer" /></Guarded>} />
          <Route path="/leads/allocation-rules" element={<Guarded permission="leads:read" anyPermissions={['leads:rules', 'tenants:write']} module="sales"><LeadAllocationHub key="lead-rules" initialTab="rules" /></Guarded>} />
          <Route path="/leads/allocation-history" element={<Guarded permission="leads:read" anyPermissions={['leads:bulk_assign', 'leads:transfer', 'leads:bulk_transfer', 'leads:rules']} module="sales"><LeadAllocationHub key="lead-history" initialTab="batches" /></Guarded>} />
          <Route path="/leads/:id" element={<Guarded permission="leads:read" module="sales"><Leads /></Guarded>} />
          <Route path="/accounts" element={<Guarded permission="accounts:read" module="sales"><Accounts /></Guarded>} />
          <Route path="/accounts/:id" element={<Guarded permission="accounts:read" module="sales"><AccountDetail /></Guarded>} />
          <Route path="/contacts" element={<Guarded permission="contacts:read" module="sales"><Contacts /></Guarded>} />
          <Route path="/opportunities" element={<Guarded permission="opportunities:read" module="sales"><Opportunities /></Guarded>} />
          <Route path="/opportunities/:id" element={<Guarded permission="opportunities:read" module="sales"><Opportunities /></Guarded>} />

          <Route path="/products" element={<Guarded permission="products:read" module="commercial"><Products /></Guarded>} />
          <Route path="/quotations" element={<Guarded permission="quotations:read" module="commercial"><Quotations /></Guarded>} />
          <Route path="/quotations/:id" element={<Guarded permission="quotations:read" module="commercial"><QuotationDetail /></Guarded>} />
          <Route path="/content-masters" element={<Guarded permission="quotations:read" module="commercial"><ContentMasters /></Guarded>} />
          <Route path="/sales-orders" element={<Guarded permission="orders:read" module="commercial"><SalesOrders /></Guarded>} />
          <Route path="/contracts" element={<Guarded permission="contracts:read" module="commercial"><Contracts /></Guarded>} />

          <Route path="/invoices" element={<Guarded permission="invoices:read" module="finance"><Invoices /></Guarded>} />
          <Route path="/invoices/:id" element={<Guarded permission="invoices:read" module="finance"><InvoiceDetail /></Guarded>} />
          <Route path="/payments" element={<Guarded permission="payments:read" module="finance"><Payments /></Guarded>} />
          <Route path="/finance" element={<Guarded permission="invoices:read" module="finance"><Finance /></Guarded>} />

          <Route path="/projects" element={<Guarded permission="projects:read" module="delivery"><Projects /></Guarded>} />
          <Route path="/projects/:id" element={<Guarded permission="projects:read" module="delivery"><ProjectDetail /></Guarded>} />

          <Route path="/tickets" element={<Guarded permission="tickets:read" module="support"><Tickets /></Guarded>} />
          <Route path="/tickets/:id" element={<Guarded permission="tickets:read" module="support"><TicketDetail /></Guarded>} />

          <Route path="/campaigns" element={<Guarded permission="campaigns:read" module="marketing"><Campaigns /></Guarded>} />
          <Route path="/partners" element={<Guarded permission="partners:read" module="partners"><Partners /></Guarded>} />
          <Route path="/deal-registrations" element={<Guarded permission="partners:read" module="partners"><DealRegistrations /></Guarded>} />

          <Route path="/approvals" element={<Guarded permission="approvals:read" module="automation"><Approvals /></Guarded>} />
          <Route path="/workflows" element={<Guarded permission="workflows:read" module="automation"><Workflows /></Guarded>} />

          <Route path="/reports" element={<Guarded permission="reports:read" module="analytics"><Reports /></Guarded>} />
          <Route path="/portal" element={<Guarded permission="portal:read" module="portal"><Portal /></Guarded>} />

          <Route path="/admin/registrations" element={<Guarded permission="tenants:read" superAdminOnly><AdminRegistrations /></Guarded>} />
          <Route path="/admin/users" element={<Guarded permission="users:read"><UserMasterPage /></Guarded>} />
          <Route path="/admin/users/:userId" element={<Guarded permission="users:read"><UserProfileDetailPage /></Guarded>} />
          <Route path="/admin/roles" element={<Guarded permission="roles:read"><RbacMatrixPage /></Guarded>} />
          <Route path="/admin/rbac-matrix" element={<Guarded permission="roles:read"><RbacMatrixPage /></Guarded>} />
          <Route path="/admin/hierarchy" element={<Guarded permission="users:read"><ReportingHierarchyPage /></Guarded>} />
          <Route path="/admin/tenants" element={<Guarded permission="tenants:read" superAdminOnly><AdminTenants /></Guarded>} />
          <Route path="/admin/pricing" element={<Guarded permission="tenants:write"><AdminPricing /></Guarded>} />
          <Route path="/admin/audit" element={<Guarded permission="audit:read"><AdminAudit /></Guarded>} />
          <Route path="/admin/settings" element={<Guarded permission="tenants:write"><AdminSettings /></Guarded>} />

          <Route path="/integrations/google-sheets" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-overview" section="overview" /></Guarded>} />
          <Route path="/integrations/google-sheets/connections" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-connections" section="connections" /></Guarded>} />
          <Route path="/integrations/google-sheets/spreadsheets" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-spreadsheets" section="spreadsheets" /></Guarded>} />
          <Route path="/integrations/google-sheets/import" element={<Guarded permission="integrations:sync"><GoogleSheetsHub key="gs-import" section="import" /></Guarded>} />
          <Route path="/integrations/google-sheets/export" element={<Guarded permission="integrations:sync"><GoogleSheetsHub key="gs-export" section="export" /></Guarded>} />
          <Route path="/integrations/google-sheets/two-way-sync" element={<Guarded permission="integrations:sync"><GoogleSheetsHub key="gs-two-way" section="two_way" /></Guarded>} />
          <Route path="/integrations/google-sheets/field-mapping" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-mapping" section="field_mapping" /></Guarded>} />
          <Route path="/integrations/google-sheets/schedules" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-schedules" section="schedules" /></Guarded>} />
          <Route path="/integrations/google-sheets/approvals" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-approvals" section="approvals" /></Guarded>} />
          <Route path="/integrations/google-sheets/conflicts" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-conflicts" section="conflicts" /></Guarded>} />
          <Route path="/integrations/google-sheets/history" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-history" section="history" /></Guarded>} />
          <Route path="/integrations/google-sheets/errors" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-errors" section="errors" /></Guarded>} />
          <Route path="/integrations/google-sheets/settings" element={<Guarded permission="integrations:read"><GoogleSheetsHub key="gs-settings" section="settings" /></Guarded>} />

          <Route path="/project-flow" element={<ProjectFlowOnly><EdgetechCommandHub /></ProjectFlowOnly>} />
          <Route path="/project-flow/leads" element={<ProjectFlowOnly><ProjectFlowLeadsPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/enquiries" element={<ProjectFlowOnly><EdgetechProjectsAndZones key="pf-enq" initialTab="enquiries" /></ProjectFlowOnly>} />
          <Route path="/project-flow/boq-intelligence" element={<ProjectFlowOnly><EdgetechBoqIntelligence /></ProjectFlowOnly>} />
          <Route path="/project-flow/projects" element={<ProjectFlowOnly><EdgetechProjectsAndZones key="pf-prj" initialTab="projects" /></ProjectFlowOnly>} />
          <Route path="/project-flow/allocation" element={<ProjectFlowOnly><EdgetechProjectsAndZones key="pf-zones" initialTab="zones" /></ProjectFlowOnly>} />
          <Route path="/project-flow/opportunities" element={<ProjectFlowOnly><ProjectFlowOpportunitiesPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/technical" element={<ProjectFlowOnly><EdgetechCommercialOps key="pf-tech" initialSection="commercial" initialTab="tech" /></ProjectFlowOnly>} />
          <Route path="/project-flow/costing" element={<ProjectFlowOnly><EdgetechCommercialOps key="pf-cost" initialSection="commercial" initialTab="costing" /></ProjectFlowOnly>} />
          <Route path="/project-flow/quotations" element={<ProjectFlowOnly><EdgetechCommercialOps key="pf-quotes" initialSection="commercial" initialTab="quotes" /></ProjectFlowOnly>} />
          <Route path="/project-flow/approvals" element={<ProjectFlowOnly><EdgetechCommercialOps key="pf-approvals" initialSection="commercial" initialTab="approvals" /></ProjectFlowOnly>} />
          <Route path="/project-flow/activities" element={<ProjectFlowOnly><Guarded permission="activities:read"><ActivityHub key="pf-act-all" initialGroup="all" /></Guarded></ProjectFlowOnly>} />
          <Route path="/project-flow/purchase-orders" element={<ProjectFlowOnly><ProjectFlowPurchaseOrdersPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/sales-orders" element={<ProjectFlowOnly><EdgetechCommercialOps key="pf-so" initialSection="operations" initialTab="erp" /></ProjectFlowOnly>} />
          <Route path="/project-flow/procurement" element={<ProjectFlowOnly><ProjectFlowProcurementPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/inventory" element={<ProjectFlowOnly><ProjectFlowInventoryPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/execution" element={<ProjectFlowOnly><ProjectFlowExecutionPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/dispatch" element={<ProjectFlowOnly><ProjectFlowQualityDispatchPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/installation" element={<ProjectFlowOnly><ProjectFlowExecutionPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/invoices" element={<ProjectFlowOnly><ProjectFlowInvoicesPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/escalations" element={<ProjectFlowOnly><ProjectFlowEscalationsPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/service" element={<ProjectFlowOnly><EdgetechCommercialOps key="pf-service" initialSection="operations" initialTab="service" /></ProjectFlowOnly>} />
          <Route path="/project-flow/amc" element={<ProjectFlowOnly><EdgetechCommercialOps key="pf-amc" initialSection="operations" initialTab="service" /></ProjectFlowOnly>} />
          <Route path="/project-flow/closures" element={<ProjectFlowOnly><ProjectFlowClosuresPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/targets" element={<ProjectFlowOnly><ProjectFlowTargetsPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/reports" element={<ProjectFlowOnly><ProjectFlowReportsPage /></ProjectFlowOnly>} />
          <Route path="/project-flow/d365-bc" element={<ProjectFlowOnly><D365BcIntegrationHub /></ProjectFlowOnly>} />
          <Route path="/project-flow/masters" element={<ProjectFlowOnly><ProjectFlowMastersHub /></ProjectFlowOnly>} />
          <Route path="/project-flow/team" element={<ProjectFlowOnly><EdgetechTeamMaster /></ProjectFlowOnly>} />
          <Route path="/project-flow/acceptance-test" element={<ProjectFlowOnly><EdgetechAcceptanceTracker /></ProjectFlowOnly>} />

          <Route path="/edgetech" element={<ProjectFlowOnly><EdgetechCommandHub /></ProjectFlowOnly>} />
          <Route path="/edgetech/boq-intelligence" element={<ProjectFlowOnly><EdgetechBoqIntelligence /></ProjectFlowOnly>} />
          <Route path="/edgetech/projects" element={<ProjectFlowOnly><EdgetechProjectsAndZones /></ProjectFlowOnly>} />
          <Route path="/edgetech/commercial" element={<ProjectFlowOnly><EdgetechCommercialOps key="edg-comm" initialSection="commercial" /></ProjectFlowOnly>} />
          <Route path="/edgetech/operations" element={<ProjectFlowOnly><EdgetechCommercialOps key="edg-ops" initialSection="operations" /></ProjectFlowOnly>} />

          <Route path="/profile" element={<UserProfile />} />
          <Route path="/profile/:section" element={<UserProfile />} />

          <Route path="/dashboard" element={<Navigate to="/" replace />} />
          <Route path="/ai" element={<Navigate to="/flo" replace />} />
          <Route path="/pipeline" element={<Navigate to="/opportunities" replace />} />
          <Route path="/customers" element={<Navigate to="/accounts" replace />} />
          <Route path="/support" element={<Navigate to="/tickets" replace />} />
          <Route path="/users" element={<Navigate to="/admin/users" replace />} />
          <Route path="/settings" element={<Navigate to="/admin/settings" replace />} />
          <Route path="/google-sheets" element={<Navigate to="/integrations/google-sheets" replace />} />

          <Route
            path="*"
            element={
              <div className="card empty">
                <div className="serif text-[22px]">Page not found</div>
                <div className="text-[13px] muted mt-1">The page you requested does not exist or has moved.</div>
                <div className="mt-4">
                  <Link to="/" className="btn btn-primary btn-sm">Back to Dashboard</Link>
                </div>
              </div>
            }
          />
        </Route>
      </Routes>
    </Suspense>
  );
}
