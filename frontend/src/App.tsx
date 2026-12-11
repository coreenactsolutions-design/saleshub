import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { AppShell } from '@/components/layout/AppShell';
import { Spinner } from '@/components/ui/Primitives';

import Landing from '@/pages/marketing/Landing';
import PipelinePage from '@/pages/marketing/PipelinePage';
import CapabilitiesPage from '@/pages/marketing/CapabilitiesPage';
import ImpactPage from '@/pages/marketing/ImpactPage';
import DemoPage from '@/pages/marketing/DemoPage';
import Login from '@/pages/auth/Login';
import Register from '@/pages/auth/Register';
import Signup from '@/pages/auth/Signup';
import Dashboard from '@/pages/workspace/Dashboard';
import Activities from '@/pages/workspace/Activities';
import FloCommandCentre from '@/pages/ai/FloCommandCentre';

import Leads from '@/pages/crm/Leads';
import Accounts from '@/pages/crm/Accounts';
import AccountDetail from '@/pages/crm/AccountDetail';
import Contacts from '@/pages/crm/Contacts';
import Opportunities from '@/pages/crm/Opportunities';

import Products from '@/pages/commercial/Products';
import Quotations from '@/pages/commercial/Quotations';
import QuotationDetail from '@/pages/commercial/QuotationDetail';
import SalesOrders from '@/pages/commercial/SalesOrders';
import Contracts from '@/pages/commercial/Contracts';

import Invoices from '@/pages/finance/Invoices';
import InvoiceDetail from '@/pages/finance/InvoiceDetail';
import Payments from '@/pages/finance/Payments';
import Finance from '@/pages/finance/Finance';

import Projects from '@/pages/delivery/Projects';
import ProjectDetail from '@/pages/delivery/ProjectDetail';

import Tickets from '@/pages/support/Tickets';
import TicketDetail from '@/pages/support/TicketDetail';

import Campaigns from '@/pages/growth/Campaigns';
import Partners from '@/pages/growth/Partners';
import DealRegistrations from '@/pages/growth/DealRegistrations';

import Approvals from '@/pages/automation/Approvals';
import Workflows from '@/pages/automation/Workflows';

import Reports from '@/pages/insights/Reports';
import Portal from '@/pages/insights/Portal';

import AdminUsers from '@/pages/admin/AdminUsers';
import AdminRegistrations from '@/pages/admin/AdminRegistrations';
import AdminRoles from '@/pages/admin/AdminRoles';
import AdminTenants from '@/pages/admin/AdminTenants';
import AdminAudit from '@/pages/admin/AdminAudit';
import AdminSettings from '@/pages/admin/AdminSettings';

function Protected({ children }: { children: React.ReactNode }) {
  const { me, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="p-10"><Spinner label="Loading workspace" /></div>;
  if (!me) {
    if (location.pathname === '/') return <Landing />;
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function Guarded({ permission, children }: { permission: string; children: React.ReactNode }) {
  const { can } = useAuth();
  if (!can(permission)) {
    return (
      <div className="card empty">
        <div className="serif text-[22px]">You do not have access to this area</div>
        <div className="text-[13px] mt-1">Ask your workspace administrator for the required permission.</div>
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/welcome" element={<Landing />} />
      <Route path="/explore/pipeline" element={<PipelinePage />} />
      <Route path="/explore/capabilities" element={<CapabilitiesPage />} />
      <Route path="/explore/impact" element={<ImpactPage />} />
      <Route path="/explore/demo" element={<DemoPage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/register" element={<Register />} />
      <Route
        element={
          <Protected>
            <AppShell />
          </Protected>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="/flo" element={<Guarded permission="ai:read"><FloCommandCentre /></Guarded>} />
        <Route path="/activities" element={<Guarded permission="activities:read"><Activities /></Guarded>} />

        <Route path="/leads" element={<Guarded permission="leads:read"><Leads /></Guarded>} />
        <Route path="/accounts" element={<Guarded permission="accounts:read"><Accounts /></Guarded>} />
        <Route path="/accounts/:id" element={<Guarded permission="accounts:read"><AccountDetail /></Guarded>} />
        <Route path="/contacts" element={<Guarded permission="contacts:read"><Contacts /></Guarded>} />
        <Route path="/opportunities" element={<Guarded permission="opportunities:read"><Opportunities /></Guarded>} />

        <Route path="/products" element={<Guarded permission="products:read"><Products /></Guarded>} />
        <Route path="/quotations" element={<Guarded permission="quotations:read"><Quotations /></Guarded>} />
        <Route path="/quotations/:id" element={<Guarded permission="quotations:read"><QuotationDetail /></Guarded>} />
        <Route path="/sales-orders" element={<Guarded permission="orders:read"><SalesOrders /></Guarded>} />
        <Route path="/contracts" element={<Guarded permission="contracts:read"><Contracts /></Guarded>} />

        <Route path="/invoices" element={<Guarded permission="invoices:read"><Invoices /></Guarded>} />
        <Route path="/invoices/:id" element={<Guarded permission="invoices:read"><InvoiceDetail /></Guarded>} />
        <Route path="/payments" element={<Guarded permission="payments:read"><Payments /></Guarded>} />
        <Route path="/finance" element={<Guarded permission="invoices:read"><Finance /></Guarded>} />

        <Route path="/projects" element={<Guarded permission="projects:read"><Projects /></Guarded>} />
        <Route path="/projects/:id" element={<Guarded permission="projects:read"><ProjectDetail /></Guarded>} />

        <Route path="/tickets" element={<Guarded permission="tickets:read"><Tickets /></Guarded>} />
        <Route path="/tickets/:id" element={<Guarded permission="tickets:read"><TicketDetail /></Guarded>} />

        <Route path="/campaigns" element={<Guarded permission="campaigns:read"><Campaigns /></Guarded>} />
        <Route path="/partners" element={<Guarded permission="partners:read"><Partners /></Guarded>} />
        <Route path="/deal-registrations" element={<Guarded permission="partners:read"><DealRegistrations /></Guarded>} />

        <Route path="/approvals" element={<Guarded permission="approvals:read"><Approvals /></Guarded>} />
        <Route path="/workflows" element={<Guarded permission="workflows:read"><Workflows /></Guarded>} />

        <Route path="/reports" element={<Guarded permission="reports:read"><Reports /></Guarded>} />
        <Route path="/portal" element={<Guarded permission="portal:read"><Portal /></Guarded>} />

        <Route path="/admin/registrations" element={<Guarded permission="tenants:read"><AdminRegistrations /></Guarded>} />
        <Route path="/admin/users" element={<Guarded permission="users:read"><AdminUsers /></Guarded>} />
        <Route path="/admin/roles" element={<Guarded permission="roles:read"><AdminRoles /></Guarded>} />
        <Route path="/admin/tenants" element={<Guarded permission="tenants:read"><AdminTenants /></Guarded>} />
        <Route path="/admin/audit" element={<Guarded permission="audit:read"><AdminAudit /></Guarded>} />
        <Route path="/admin/settings" element={<Guarded permission="tenants:write"><AdminSettings /></Guarded>} />

        <Route path="*" element={<div className="card empty"><div className="serif text-[22px]">Page not found</div></div>} />
      </Route>
    </Routes>
  );
}
