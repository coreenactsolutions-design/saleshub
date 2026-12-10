import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { AppShell } from './components/AppShell';
import { Spinner } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Leads from './pages/Leads';
import Accounts from './pages/Accounts';
import AccountDetail from './pages/AccountDetail';
import Opportunities from './pages/Opportunities';
import Quotations from './pages/Quotations';
import QuotationDetail from './pages/QuotationDetail';
import Invoices from './pages/Invoices';
import InvoiceDetail from './pages/InvoiceDetail';
import Finance from './pages/Finance';
import Projects from './pages/Projects';
import ProjectDetail from './pages/ProjectDetail';
import Tickets from './pages/Tickets';
import TicketDetail from './pages/TicketDetail';
import Reports from './pages/Reports';
import Approvals from './pages/Approvals';
import Portal from './pages/Portal';
import Products from './pages/Products';
import {
  Activities, Campaigns, Contacts, Contracts, DealRegistrations,
  Partners, Payments, SalesOrders, Workflows,
} from './pages/simple';
import { AdminAudit, AdminRoles, AdminSettings, AdminTenants, AdminUsers } from './pages/admin';

function Protected({ children }: { children: React.ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <div className="p-10"><Spinner label="Loading workspace" /></div>;
  if (!me) return <Navigate to="/login" replace />;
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
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <Protected>
            <AppShell />
          </Protected>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="/leads" element={<Guarded permission="leads:read"><Leads /></Guarded>} />
        <Route path="/accounts" element={<Guarded permission="accounts:read"><Accounts /></Guarded>} />
        <Route path="/accounts/:id" element={<Guarded permission="accounts:read"><AccountDetail /></Guarded>} />
        <Route path="/contacts" element={<Guarded permission="contacts:read"><Contacts /></Guarded>} />
        <Route path="/opportunities" element={<Guarded permission="opportunities:read"><Opportunities /></Guarded>} />
        <Route path="/activities" element={<Guarded permission="activities:read"><Activities /></Guarded>} />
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
