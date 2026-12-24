import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, AlertOctagon, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Award, BadgeIndianRupee, BarChart3, Bell, BellRing, Briefcase,
  Building2, Calculator, Calendar, CheckCircle2, CheckSquare, ChevronDown, ChevronRight, ChevronsUpDown,
  ClipboardCheck, ClipboardList, Clock, CreditCard, Database, FileCheck2, FileSpreadsheet, FileStack, FileText, FolderKanban, GitBranch, GitCompare, Globe, Handshake,
  Headphones, HelpCircle, History, Kanban, KeyRound, Laptop, Layers, LayoutGrid, LayoutList,
  Link2, ListChecks, LogOut, Mail, Megaphone, Menu, MessageSquare, Moon, Package, Palette,
  PhoneCall, Plug, Plus, Presentation, RefreshCw, Search, Settings, Shield, ShieldCheck, SlidersHorizontal,
  Sparkles, StickyNote, Sun, Target, TrendingUp, Truck, User, UserCheck, UserPlus, Users, Video, Wind, Workflow, Wrench, X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth, canWith } from '@/lib/auth';
import { inrShort, relative } from '@/lib/format';
import { Avatar, Modal, useToast } from '@/components/ui/Primitives';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { ForcedPasswordChangeModal } from '@/components/rbac/ForcedPasswordChangeModal';
import { ApiBanner } from './ApiBanner';
import { ErrorBoundary } from './ErrorBoundary';

const FloCopilotDrawer = lazy(() =>
  import('@/components/ai/FloCopilotDrawer').then((m) => ({ default: m.FloCopilotDrawer })),
);

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  permission: string;
  anyPermissions?: string[];
  module?: string;
  superAdminOnly?: boolean;
  badgeKey?: 'pending_registrations';
  step?: string;
}

interface NavSubgroup {
  key: string;
  label: string;
  icon: React.ReactNode;
  items: NavItem[];
}

interface NavGroup {
  key: string;
  label: string;
  icon: React.ReactNode;
  items?: NavItem[];
  subgroups?: NavSubgroup[];
  flowChain?: boolean;
}

const PROJECT_FLOW_NAV: NavGroup[] = [
  {
    key: 'pf_overview',
    label: 'Project Flow',
    icon: <Wind size={16} />,
    items: [
      { to: '/', label: 'Dashboard', icon: <LayoutGrid size={15} />, permission: 'dashboard:read' },
    ],
  },
  {
    key: 'pf_presales',
    label: '1. CRM · Pre-Sales',
    icon: <Target size={16} />,
    flowChain: true,
    items: [
      { step: '01', to: '/project-flow/leads', label: 'Lead Management', icon: <Target size={14} />, permission: 'dashboard:read' },
      { step: '02', to: '/project-flow/projects', label: 'Project Registration', icon: <Building2 size={14} />, permission: 'dashboard:read' },
      { step: '03', to: '/project-flow/allocation', label: 'Duplicate & Assign', icon: <UserCheck size={14} />, permission: 'dashboard:read' },
      { step: '04', to: '/project-flow/opportunities', label: 'Opportunities', icon: <Layers size={14} />, permission: 'dashboard:read' },
      { step: '05', to: '/project-flow/enquiries', label: 'Enquiry / RFQ', icon: <ClipboardList size={14} />, permission: 'dashboard:read' },
      { step: '06', to: '/project-flow/boq-intelligence', label: 'AI BOQ Intelligence', icon: <FileSpreadsheet size={14} />, permission: 'dashboard:read' },
    ],
  },
  {
    key: 'pf_commercial',
    label: '2. CRM · Commercial',
    icon: <FileText size={16} />,
    flowChain: true,
    items: [
      { step: '07', to: '/project-flow/technical', label: 'Technical Evaluation', icon: <ClipboardCheck size={14} />, permission: 'dashboard:read' },
      { step: '08', to: '/project-flow/costing', label: 'Costing & Margins', icon: <Calculator size={14} />, permission: 'dashboard:read' },
      { step: '09', to: '/project-flow/quotations', label: 'Quotations', icon: <FileText size={14} />, permission: 'dashboard:read' },
      { step: '10', to: '/project-flow/approvals', label: 'Approvals', icon: <ShieldCheck size={14} />, permission: 'dashboard:read' },
      { step: '11', to: '/project-flow/activities', label: 'Sales Activities', icon: <Activity size={14} />, permission: 'activities:read' },
      { step: '12', to: '/project-flow/purchase-orders', label: 'Customer PO', icon: <FileCheck2 size={14} />, permission: 'dashboard:read' },
    ],
  },
  {
    key: 'pf_integration',
    label: '3. Integration Layer',
    icon: <ArrowLeftRight size={16} />,
    flowChain: true,
    items: [
      { step: '13', to: '/project-flow/d365-bc', label: 'D365 Business Central', icon: <ArrowLeftRight size={14} />, permission: 'dashboard:read' },
    ],
  },
  {
    key: 'pf_execution',
    label: '4. D365 BC · Execution',
    icon: <Truck size={16} />,
    flowChain: true,
    items: [
      { step: '14', to: '/project-flow/sales-orders', label: 'Sales Orders', icon: <Briefcase size={14} />, permission: 'dashboard:read' },
      { step: '15', to: '/project-flow/procurement', label: 'Procurement & POs', icon: <Package size={14} />, permission: 'dashboard:read' },
      { step: '16', to: '/project-flow/inventory', label: 'Inventory & Stock', icon: <Layers size={14} />, permission: 'dashboard:read' },
      { step: '17', to: '/project-flow/execution', label: 'Production / Execution', icon: <FolderKanban size={14} />, permission: 'dashboard:read' },
      { step: '18', to: '/project-flow/dispatch', label: 'Quality & Dispatch', icon: <Truck size={14} />, permission: 'dashboard:read' },
      { step: '19', to: '/project-flow/installation', label: 'Install & Comm.', icon: <Wrench size={14} />, permission: 'dashboard:read' },
      { step: '20', to: '/project-flow/invoices', label: 'Invoice & Collection', icon: <BadgeIndianRupee size={14} />, permission: 'dashboard:read' },
    ],
  },
  {
    key: 'pf_post_sales',
    label: '5. Closure, Alerts & AMC',
    icon: <CheckCircle2 size={16} />,
    flowChain: true,
    items: [
      { step: '21', to: '/project-flow/escalations', label: 'Payment Alerts', icon: <BellRing size={14} />, permission: 'dashboard:read' },
      { step: '22', to: '/project-flow/closures', label: 'Project Closure', icon: <CheckCircle2 size={14} />, permission: 'dashboard:read' },
      { step: '23', to: '/project-flow/service', label: 'Warranty & Service', icon: <Headphones size={14} />, permission: 'dashboard:read' },
      { step: '24', to: '/project-flow/amc', label: 'AMC Management', icon: <RefreshCw size={14} />, permission: 'dashboard:read' },
    ],
  },
  {
    key: 'pf_bi_admin',
    label: 'Targets & BI',
    icon: <BarChart3 size={16} />,
    items: [
      { to: '/project-flow/targets', label: 'Sales Target & Incentives', icon: <Award size={15} />, permission: 'dashboard:read' },
      { to: '/project-flow/reports', label: 'Reports & Analytics', icon: <BarChart3 size={15} />, permission: 'dashboard:read' },
    ],
  },
  {
    key: 'pf_masters',
    label: 'Masters',
    icon: <Database size={16} />,
    items: [
      { to: '/project-flow/masters', label: 'Masters', icon: <Database size={15} />, permission: 'dashboard:read' },
      { to: '/project-flow/team', label: 'Edgetech Team Master', icon: <Users size={15} />, permission: 'dashboard:read' },
      { to: '/project-flow/acceptance-test', label: 'E2E Acceptance (32)', icon: <CheckCircle2 size={15} />, permission: 'dashboard:read' },
    ],
  },
  {
    key: 'pf_admin',
    label: 'Administration',
    icon: <Settings size={16} />,
    items: [
      { to: '/admin/users', label: 'Users', icon: <Users size={15} />, permission: 'users:read' },
      { to: '/admin/hierarchy', label: 'Org Hierarchy', icon: <GitBranch size={15} />, permission: 'users:read' },
      { to: '/admin/roles', label: 'Roles & Access', icon: <Shield size={15} />, permission: 'roles:read' },
      { to: '/admin/audit', label: 'Audit Log', icon: <History size={15} />, permission: 'audit:read' },
      { to: '/admin/settings', label: 'Settings', icon: <Settings size={15} />, permission: 'tenants:write' },
      { to: '/admin/tenants', label: 'Tenants', icon: <Building2 size={15} />, permission: 'tenants:read', superAdminOnly: true },
      { to: '/admin/pricing', label: 'Pricing', icon: <CreditCard size={15} />, permission: 'tenants:write', superAdminOnly: true },
    ],
  },
];

const NAV: NavGroup[] = [
  {
    key: 'my_workspace',
    label: 'My Workspace',
    icon: <LayoutGrid size={16} />,
    items: [
      { to: '/', label: 'My Dashboard', icon: <LayoutGrid size={15} />, permission: 'dashboard:read' },
      { to: '/leads?mine=1', label: 'My Leads', icon: <Target size={15} />, permission: 'leads:read', module: 'sales' },
      { to: '/opportunities?mine=1', label: 'My Opportunities', icon: <Layers size={15} />, permission: 'opportunities:read', module: 'sales' },
      { to: '/ai/recommendations', label: 'AI Recommendations', icon: <Sparkles size={15} />, permission: 'ai:read' },
      { to: '/flo', label: 'AI Command Centre', icon: <Sparkles size={15} />, permission: 'ai:read' },
      {
        to: '/team-dashboard',
        label: 'Team Dashboard',
        icon: <Users size={15} />,
        permission: 'dashboard:read',
        anyPermissions: ['tasks:view_team', 'tasks:view_all', 'audit:read'],
      },
    ],
  },
  {
    key: 'tasks_activities',
    label: 'Tasks & Activities',
    icon: <CheckSquare size={16} />,
    subgroups: [
      {
        key: 'ta_workspace',
        label: 'WORKSPACE',
        icon: <Briefcase size={13} />,
        items: [
          { to: '/tasks', label: 'Overview', icon: <LayoutList size={15} />, permission: 'tasks:read' },
          { to: '/tasks/my', label: 'My Tasks', icon: <CheckSquare size={15} />, permission: 'tasks:read' },
          {
            to: '/tasks/team',
            label: 'Team Tasks',
            icon: <Users size={15} />,
            permission: 'tasks:read',
            anyPermissions: ['tasks:view_team', 'tasks:view_all'],
          },
          { to: '/tasks/assigned-by-me', label: 'Assigned by Me', icon: <UserPlus size={15} />, permission: 'tasks:assign' },
        ],
      },
      {
        key: 'ta_task_management',
        label: 'TASK MANAGEMENT',
        icon: <ListChecks size={13} />,
        items: [
          { to: '/tasks/all', label: 'All Tasks', icon: <ListChecks size={15} />, permission: 'tasks:read' },
          { to: '/tasks/board', label: 'Task Board', icon: <Kanban size={15} />, permission: 'tasks:read' },
          { to: '/tasks/calendar', label: 'Task Calendar', icon: <Calendar size={15} />, permission: 'tasks:read' },
          { to: '/tasks/recurring', label: 'Recurring Tasks', icon: <RefreshCw size={15} />, permission: 'tasks:read' },
          {
            to: '/tasks/templates',
            label: 'Task Templates',
            icon: <FileStack size={15} />,
            permission: 'tasks:read',
            anyPermissions: ['tasks:view_all', 'workflows:write', 'tenants:write'],
          },
        ],
      },
      {
        key: 'ta_activity_management',
        label: 'ACTIVITY MANAGEMENT',
        icon: <Activity size={13} />,
        items: [
          { to: '/activities', label: 'All Activities', icon: <Activity size={15} />, permission: 'activities:read' },
          { to: '/activities/calls', label: 'Calls', icon: <PhoneCall size={15} />, permission: 'activities:read' },
          { to: '/activities/meetings', label: 'Meetings', icon: <Video size={15} />, permission: 'activities:read' },
          { to: '/activities/emails', label: 'Emails', icon: <Mail size={15} />, permission: 'activities:read' },
          { to: '/activities/whatsapp', label: 'WhatsApp', icon: <MessageSquare size={15} />, permission: 'activities:read' },
          { to: '/activities/notes-documents', label: 'Notes & Documents', icon: <StickyNote size={15} />, permission: 'activities:read' },
        ],
      },
      {
        key: 'ta_lead_operations',
        label: 'LEAD OPERATIONS',
        icon: <UserCheck size={13} />,
        items: [
          {
            to: '/leads/allocation',
            label: 'Lead Allocation',
            icon: <UserCheck size={15} />,
            permission: 'leads:read',
            anyPermissions: ['leads:assign', 'leads:bulk_assign'],
            module: 'sales',
          },
          {
            to: '/leads/transfer',
            label: 'Lead Transfer',
            icon: <ArrowLeftRight size={15} />,
            permission: 'leads:read',
            anyPermissions: ['leads:transfer', 'leads:bulk_transfer'],
            module: 'sales',
          },
          {
            to: '/leads/allocation-rules',
            label: 'Auto Allocation Rules',
            icon: <SlidersHorizontal size={15} />,
            permission: 'leads:read',
            anyPermissions: ['leads:rules', 'tenants:write'],
            module: 'sales',
          },
          {
            to: '/leads/allocation-history',
            label: 'Allocation History',
            icon: <History size={15} />,
            permission: 'leads:read',
            anyPermissions: ['leads:bulk_assign', 'leads:transfer', 'leads:bulk_transfer', 'leads:rules'],
            module: 'sales',
          },
        ],
      },
      {
        key: 'ta_analytics_config',
        label: 'ANALYTICS & CONFIGURATION',
        icon: <BarChart3 size={13} />,
        items: [
          { to: '/tasks/reports', label: 'Reports & Analytics', icon: <BarChart3 size={15} />, permission: 'reports:read' },
          {
            to: '/tasks/reminders',
            label: 'Reminders & Escalations',
            icon: <BellRing size={15} />,
            permission: 'tasks:read',
            anyPermissions: ['workflows:read', 'tasks:view_team', 'tasks:view_all'],
          },
          {
            to: '/tasks/settings',
            label: 'Settings',
            icon: <Settings size={15} />,
            permission: 'tasks:read',
            anyPermissions: ['tasks:view_all', 'workflows:write', 'tenants:write'],
          },
        ],
      },
    ],
  },
  {
    key: 'customers_sales',
    label: 'Customers & Sales',
    icon: <Target size={16} />,
    items: [
      { to: '/leads', label: 'Leads', icon: <Target size={15} />, permission: 'leads:read', module: 'sales' },
      { to: '/accounts', label: 'Customers', icon: <Building2 size={15} />, permission: 'accounts:read', module: 'sales' },
      { to: '/contacts', label: 'Contacts', icon: <Users size={15} />, permission: 'contacts:read', module: 'sales' },
      { to: '/opportunities', label: 'Pipeline', icon: <Layers size={15} />, permission: 'opportunities:read', module: 'sales' },
    ],
  },
  {
    key: 'commercial',
    label: 'Commercial',
    icon: <Package size={16} />,
    items: [
      { to: '/products', label: 'Products', icon: <Package size={15} />, permission: 'products:read', module: 'commercial' },
      { to: '/quotations', label: 'Quotations & Proposals', icon: <FileText size={15} />, permission: 'quotations:read', module: 'commercial' },
      { to: '/content-masters', label: 'Content Masters', icon: <FileStack size={15} />, permission: 'quotations:read', module: 'commercial' },
      { to: '/sales-orders', label: 'Sales orders', icon: <ClipboardList size={15} />, permission: 'orders:read', module: 'commercial' },
      { to: '/contracts', label: 'Contracts & AMC', icon: <ShieldCheck size={15} />, permission: 'contracts:read', module: 'commercial' },
    ],
  },
  {
    key: 'finance',
    label: 'Finance',
    icon: <BadgeIndianRupee size={16} />,
    items: [
      { to: '/invoices', label: 'Invoices', icon: <BadgeIndianRupee size={15} />, permission: 'invoices:read', module: 'finance' },
      { to: '/payments', label: 'Payments', icon: <CreditCard size={15} />, permission: 'payments:read', module: 'finance' },
      { to: '/finance', label: 'GST & ageing', icon: <BarChart3 size={15} />, permission: 'invoices:read', module: 'finance' },
    ],
  },
  {
    key: 'delivery_support',
    label: 'Delivery & Support',
    icon: <FolderKanban size={16} />,
    items: [
      { to: '/projects', label: 'Projects', icon: <FolderKanban size={15} />, permission: 'projects:read', module: 'delivery' },
      { to: '/tickets', label: 'Support', icon: <Headphones size={15} />, permission: 'tickets:read', module: 'support' },
    ],
  },
  {
    key: 'growth_automation',
    label: 'Growth & Automation',
    icon: <TrendingUp size={16} />,
    items: [
      { to: '/campaigns', label: 'Campaigns', icon: <Megaphone size={15} />, permission: 'campaigns:read', module: 'marketing' },
      { to: '/partners', label: 'Partners', icon: <Handshake size={15} />, permission: 'partners:read', module: 'partners' },
      { to: '/approvals', label: 'Approvals', icon: <CheckSquare size={15} />, permission: 'approvals:read', module: 'automation' },
      { to: '/workflows', label: 'Workflows', icon: <Workflow size={15} />, permission: 'workflows:read', module: 'automation' },
    ],
  },
  {
    key: 'integration_hub',
    label: 'Integration Hub',
    icon: <Plug size={16} />,
    subgroups: [
      {
        key: 'ig_google_sheets',
        label: 'GOOGLE SHEETS',
        icon: <FileSpreadsheet size={13} />,
        items: [
          { to: '/integrations/google-sheets', label: 'Overview', icon: <LayoutGrid size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/connections', label: 'Google Account Connections', icon: <Link2 size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/spreadsheets', label: 'Connected Spreadsheets', icon: <FileSpreadsheet size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/import', label: 'Import Data', icon: <ArrowDownToLine size={15} />, permission: 'integrations:sync' },
          { to: '/integrations/google-sheets/export', label: 'Export Data', icon: <ArrowUpFromLine size={15} />, permission: 'integrations:sync' },
          { to: '/integrations/google-sheets/two-way-sync', label: 'Two-Way Sync', icon: <ArrowLeftRight size={15} />, permission: 'integrations:sync' },
          { to: '/integrations/google-sheets/field-mapping', label: 'Field Mapping', icon: <SlidersHorizontal size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/schedules', label: 'Sync Schedules', icon: <Clock size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/approvals', label: 'Approval Queue', icon: <ShieldCheck size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/conflicts', label: 'Conflict Resolution', icon: <GitCompare size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/history', label: 'Sync History', icon: <History size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/errors', label: 'Error Logs', icon: <AlertOctagon size={15} />, permission: 'integrations:read' },
          { to: '/integrations/google-sheets/settings', label: 'Integration Settings', icon: <Settings size={15} />, permission: 'integrations:read' },
        ],
      },
    ],
  },
  {
    key: 'insights_admin',
    label: 'Insights & Admin',
    icon: <ShieldCheck size={16} />,
    items: [
      { to: '/reports', label: 'Reports & BI', icon: <BarChart3 size={15} />, permission: 'reports:read', module: 'analytics' },
      { to: '/presentation', label: 'Process Presentation', icon: <Presentation size={15} />, permission: 'dashboard:read' },
      { to: '/portal', label: 'Customer portal', icon: <Globe size={15} />, permission: 'portal:read', module: 'portal' },
      { to: '/admin/registrations', label: 'Demo & Free Trial Requests', icon: <UserCheck size={15} />, permission: 'tenants:read', superAdminOnly: true, badgeKey: 'pending_registrations' },
      { to: '/admin/users', label: 'Users', icon: <Users size={15} />, permission: 'users:read' },
      { to: '/admin/hierarchy', label: 'Org Hierarchy', icon: <GitBranch size={15} />, permission: 'users:read' },
      { to: '/admin/roles', label: 'Roles & Access', icon: <ShieldCheck size={15} />, permission: 'roles:read' },
      { to: '/admin/tenants', label: 'Tenants', icon: <Building2 size={15} />, permission: 'tenants:read', superAdminOnly: true },
      { to: '/admin/pricing', label: 'Pricing & plans', icon: <BadgeIndianRupee size={15} />, permission: 'tenants:write', superAdminOnly: true },
      { to: '/admin/audit', label: 'Audit log', icon: <Activity size={15} />, permission: 'audit:read' },
      { to: '/admin/settings', label: 'Settings', icon: <Settings size={15} />, permission: 'tenants:write' },
    ],
  },
];

function flattenGroupItems(group: NavGroup): NavItem[] {
  if (group.subgroups?.length) return group.subgroups.flatMap((s) => s.items);
  return group.items ?? [];
}

const LEAD_SUBROUTES = ['/leads/allocation', '/leads/transfer', '/leads/allocation-rules', '/leads/allocation-history'];

function isNavItemActive(itemTo: string, pathname: string, search: string): boolean {
  const currentFull = `${pathname}${search}`;
  if (itemTo.includes('?')) return currentFull === itemTo;
  if (itemTo === '/') return pathname === '/';
  if (itemTo === '/leads') {
    const isLeadSubroute = LEAD_SUBROUTES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    return (pathname === '/leads' || (pathname.startsWith('/leads/') && !isLeadSubroute)) && !search.includes('mine=1');
  }
  if (itemTo === '/opportunities') {
    return (pathname === '/opportunities' || pathname.startsWith('/opportunities/')) && !search.includes('mine=1');
  }
  if (itemTo === '/partners') {
    return (
      pathname === '/partners' ||
      pathname.startsWith('/partners/') ||
      pathname === '/deal-registrations' ||
      pathname.startsWith('/deal-registrations/')
    );
  }
  if (itemTo === '/tasks' || itemTo === '/activities' || itemTo === '/integrations/google-sheets') {
    return pathname === itemTo;
  }
  return pathname === itemTo || pathname.startsWith(`${itemTo}/`);
}

function CommandPalette({ open, onClose, navGroups }: { open: boolean; onClose: () => void; navGroups: NavGroup[] }) {
  const [q, setQ] = useState('');
  const [cursor, setCursor] = useState(0);
  const { me } = useAuth();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  const navMatches = useMemo(() => {
    const allowed = navGroups.flatMap((g) => flattenGroupItems(g)).filter((i) => {
      const hasPerm =
        canWith(me?.permissions ?? [], i.permission) &&
        (!i.anyPermissions?.length || i.anyPermissions.some((p) => canWith(me?.permissions ?? [], p)));
      const hasMod =
        !i.module ||
        me?.tenant?.mode === 'internal' ||
        !me?.entitlements?.length ||
        me.entitlements.includes(i.module);
      const isAdminOk = !i.superAdminOnly || Boolean(me?.user?.is_platform_admin);
      return hasPerm && hasMod && isAdminOk;
    });
    if (!q) return allowed.slice(0, 6);
    return allowed.filter((i) => i.label.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
  }, [q, me, navGroups]);

  const { data: records } = useQuery({
    queryKey: ['global-search', q],
    enabled: open && q.trim().length > 1,
    queryFn: () => api<{ data: any[] }>(`/search?q=${encodeURIComponent(q)}`),
  });

  useEffect(() => {
    if (open) {
      setQ('');
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  if (!open) return null;

  const results = records?.data ?? [];
  const go = (path: string) => { navigate(path); onClose(); };

  return (
    <div className="command-backdrop" onClick={onClose}>
      <div className="command" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4" style={{ borderBottom: '1px solid var(--line)' }}>
          <Search size={16} style={{ color: 'var(--ink-muted)' }} />
          <input
            ref={inputRef}
            value={q}
            placeholder="Search customers, deals, leads, invoices or jump to a page…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              const total = navMatches.length + results.length;
              if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(total - 1, c + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter') {
                const item = navMatches[cursor];
                if (item) return go(item.to);
                const rec = results[cursor - navMatches.length];
                if (rec) return go(rec.href);
              }
            }}
          />
          <button className="btn btn-ghost btn-sm" onClick={onClose}>Esc</button>
        </div>
        <div className="command-results">
          {navMatches.length ? (
            <div className="px-3 pt-2 pb-1 text-[10.5px] uppercase tracking-wider muted">Go to</div>
          ) : null}
          {navMatches.map((item, i) => (
            <div
              key={item.to}
              className={`command-row ${cursor === i ? 'sel' : ''}`}
              onMouseEnter={() => setCursor(i)}
              onClick={() => go(item.to)}
            >
              <span style={{ color: 'var(--ink-muted)' }}>{item.icon}</span>
              {item.label}
            </div>
          ))}
          {results.length ? (
            <div className="px-3 pt-3 pb-1 text-[10.5px] uppercase tracking-wider muted">Records</div>
          ) : null}
          {results.map((r, i) => (
            <div
              key={`${r.type}-${r.id}`}
              className={`command-row ${cursor === navMatches.length + i ? 'sel' : ''}`}
              onMouseEnter={() => setCursor(navMatches.length + i)}
              onClick={() => go(r.href)}
            >
              <span className="badge">{r.type}</span>
              <span className="flex-1 truncate">{r.title}</span>
              <span className="text-[11px] muted">{r.code ?? r.subtitle}</span>
            </div>
          ))}
          {q.length > 1 && !results.length && !navMatches.length ? (
            <div className="px-4 py-6 text-center muted text-[13px]">No matches for “{q}”</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function NotificationsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const { data } = useQuery({
    queryKey: ['notifications'],
    enabled: open,
    refetchOnMount: 'always',
    queryFn: () => api<{ data: any[] }>('/dashboard/notifications'),
  });
  if (!open) return null;
  const rows = data?.data ?? [];
  const markRead = async (n: any) => {
    if (!n.read_at) {
      await api(`/dashboard/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
      qc.invalidateQueries({ queryKey: ['notifications'] });
      void refresh();
    }
    if (n.link) {
      navigate(n.link);
      onClose();
    }
  };
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        className="card fixed z-50"
        style={{ top: 72, right: 12, width: 'min(360px, calc(100vw - 24px))', maxHeight: '70vh', overflow: 'auto', boxShadow: 'var(--shadow-lg)' }}
      >
        <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="font-semibold text-[13.5px]">Notifications</div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}><X size={14} /></button>
        </div>
        {rows.length === 0 ? (
          <div className="px-4 py-8 text-center muted text-[13px]">You are all caught up.</div>
        ) : (
          rows.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => void markRead(n)}
              className="w-full text-left px-4 py-3 block transition-colors hover:bg-black/5"
              style={{ borderBottom: '1px solid var(--line)', opacity: n.read_at ? 0.65 : 1 }}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className="mt-1.5 dot"
                  style={{
                    color: n.kind === 'danger' ? 'var(--danger)' : n.kind === 'warning' ? 'var(--warning)' :
                           n.kind === 'success' ? 'var(--success)' : 'var(--accent-sky-strong)',
                  }}
                />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium">{n.title}</div>
                  <div className="text-[12px] muted mt-0.5">{n.body}</div>
                  <div className="text-[11px] muted mt-1">{relative(n.created_at)}</div>
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </>
  );
}

function PriorityAssignModal({ open, onClose, team }: { open: boolean; onClose: () => void; team: any[] }) {
  const qc = useQueryClient();
  const { push } = useToast();
  const [oppId, setOppId] = useState('');
  const [ownerId, setOwnerId] = useState('');

  const { data: opps } = useQuery({
    queryKey: ['priority-opps-assign'],
    enabled: open,
    queryFn: () => api<{ data: any[] }>('/opportunities?pageSize=12&sort=amount&dir=desc'),
  });

  const openOpps = (opps?.data ?? []).filter((o) => o.stage !== 'won' && o.stage !== 'lost');

  useEffect(() => {
    if (open && openOpps.length && !oppId) setOppId(openOpps[0].id);
    if (open && team.length && !ownerId) setOwnerId(team[0].id);
  }, [open, openOpps, team, oppId, ownerId]);

  const assign = useMutation({
    mutationFn: () => api(`/opportunities/${oppId}`, { method: 'PATCH', body: { owner_id: ownerId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      push('Priority deal assigned');
      onClose();
    },
    onError: (e: any) => push(e.message, 'error'),
  });

  return (
    <Modal
      open={open}
      title="Assign priority deal"
      onClose={onClose}
      width={460}
      footer={
        <>
          <button className="btn btn-sm" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary btn-sm"
            disabled={!oppId || !ownerId || assign.isPending}
            onClick={() => assign.mutate()}
          >
            {assign.isPending ? 'Assigning…' : 'Assign manager'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label">Pipeline deal</label>
          <select className="select" value={oppId} onChange={(e) => setOppId(e.target.value)}>
            {openOpps.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} · {inrShort(o.amount)} ({o.owner_name ?? 'Unassigned'})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Assign manager</label>
          <select className="select" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            {team.map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name} · {m.title ?? m.role_name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </Modal>
  );
}

function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { push } = useToast();
  const { updateAccessToken } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const submit = useMutation({
    mutationFn: () =>
      api<{ data: { ok: boolean; token?: string; access_token?: string; expires_in?: number } }>('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      }),
    onSuccess: (res) => {
      const nextToken = res.data?.access_token ?? res.data?.token;
      if (nextToken) updateAccessToken(nextToken, res.data?.expires_in);
      push('Password updated');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onClose();
    },
    onError: (e: any) => push(e.message ?? 'Could not update password', 'error'),
  });

  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;
  const canSubmit = currentPassword.length > 0 && newPassword.length >= 8 && newPassword === confirmPassword && !submit.isPending;

  return (
    <Modal
      open={open}
      title="Change password"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-sm" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary btn-sm" disabled={!canSubmit} onClick={() => submit.mutate()}>
            {submit.isPending ? 'Updating…' : 'Update password'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="label">Current password</label>
          <input className="input" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        </div>
        <div>
          <label className="label">New password</label>
          <input className="input" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Minimum 8 characters" />
        </div>
        <div>
          <label className="label">Confirm new password</label>
          <input className="input" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          {mismatch ? <div className="hint" style={{ color: 'var(--danger)' }}>Passwords do not match.</div> : null}
        </div>
      </div>
    </Modal>
  );
}

export function AppShell() {
  const { me, theme, toggleTheme, logout, switchTenant } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1024px)').matches : false,
  );
  const syncedCollapseRef = useRef(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [altStyle, setAltStyle] = useState<'soft' | 'vivid' | 'plain'>(() => {
    try {
      const saved = localStorage.getItem('flo360.altStyle');
      if (saved === 'vivid' || saved === 'plain' || saved === 'soft') return saved;
    } catch { /* ignore */ }
    return 'soft';
  });
  useEffect(() => {
    document.documentElement.dataset.altStyle = altStyle;
    try { localStorage.setItem('flo360.altStyle', altStyle); } catch { /* ignore */ }
  }, [altStyle]);
  const cycleAltStyle = () => {
    setAltStyle((prev) => (prev === 'soft' ? 'vivid' : prev === 'vivid' ? 'plain' : 'soft'));
  };
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [sidebarProfileOpen, setSidebarProfileOpen] = useState(false);
  const [tenantMenu, setTenantMenu] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const { data: teamRes } = useQuery({
    queryKey: ['ref', 'team'],
    enabled: assignOpen,
    staleTime: 5 * 60_000,
    queryFn: () => api<{ data: any[] }>('/team'),
  });
  const team = teamRes?.data ?? [];

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
      if (!e.matches) setMobileNavOpen(false);
    };
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!syncedCollapseRef.current && me?.user) {
      syncedCollapseRef.current = true;
      if (me.user.preferences?.appearance?.sidebar_collapsed_default) {
        setCollapsed(true);
      }
    }
  }, [me?.user]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setNotifOpen(false);
    setUserMenu(false);
    setSidebarProfileOpen(false);
    setTenantMenu(false);
    setMobileNavOpen(false);
  }, [location.pathname, location.search]);

  const hasEntitlement = (moduleKey?: string) => {
    if (!moduleKey) return true;
    if (me?.tenant?.mode === 'internal') return true;
    if (!me?.entitlements?.length) return true;
    return me.entitlements.includes(moduleKey);
  };

  const canSeeItem = (i: NavItem) => {
    if (i.superAdminOnly) return Boolean(me?.user?.is_platform_admin);
    return (
      canWith(me?.permissions ?? [], i.permission) &&
      (!i.anyPermissions?.length || i.anyPermissions.some((p) => canWith(me?.permissions ?? [], p))) &&
      hasEntitlement(i.module)
    );
  };

  const isProjectFlowTenant =
    me?.tenant?.code === 'EDG' ||
    Boolean(me?.entitlements?.includes('project_flow')) ||
    Boolean(me?.tenant?.settings?.features?.project_flow) ||
    Boolean(me?.tenant?.settings?.features?.edgetech_suite);

  const isProjectFlowOnly =
    isProjectFlowTenant &&
    (me?.tenant?.code === 'EDG' ||
      (Array.isArray(me?.entitlements) && me.entitlements.length === 1 && me.entitlements[0] === 'project_flow'));

  const activeNav = isProjectFlowOnly
    ? PROJECT_FLOW_NAV
    : isProjectFlowTenant
      ? [NAV[0], ...PROJECT_FLOW_NAV.filter((g) => g.key !== 'pf_overview' && g.key !== 'pf_admin'), ...NAV.slice(1)]
      : NAV;

  const groups = activeNav
    .map((g) => {
      if (g.subgroups) {
        const subgroups = g.subgroups
          .map((sg) => ({ ...sg, items: sg.items.filter(canSeeItem) }))
          .filter((sg) => sg.items.length > 0);
        return { ...g, subgroups };
      }
      return { ...g, items: (g.items ?? []).filter(canSeeItem) };
    })
    .filter((g) => flattenGroupItems(g).length > 0);

  // All sidebar module groups collapsed by default for standard tenants;
  // Project Flow-only tenants open the sequential process-flow groups automatically.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const flowInitTenantRef = useRef<string | null>(null);
  useEffect(() => {
    const tid = me?.tenant?.id ?? null;
    if (isProjectFlowOnly && tid && flowInitTenantRef.current !== tid) {
      flowInitTenantRef.current = tid;
      setOpenGroups((prev) => ({
        ...prev,
        pf_overview: true,
        pf_presales: true,
        pf_commercial: true,
        pf_integration: true,
        pf_execution: true,
        pf_post_sales: true,
        pf_masters: true,
      }));
    }
  }, [isProjectFlowOnly, me?.tenant?.id]);
  const [openSubgroups, setOpenSubgroups] = useState<Record<string, boolean>>({
    ta_workspace: true,
    ta_task_management: true,
    ta_activity_management: true,
    ta_lead_operations: true,
    ta_analytics_config: true,
    ig_google_sheets: true,
  });

  // Automatically expand the active group/subgroup when navigating directly to a page
  useEffect(() => {
    for (const group of groups) {
      const groupItems = flattenGroupItems(group);
      const hasActive = groupItems.some((item) => isNavItemActive(item.to, location.pathname, location.search));
      if (hasActive) {
        setOpenGroups((prev) => (prev[group.key] ? prev : { ...prev, [group.key]: true }));
        if (group.subgroups) {
          for (const sg of group.subgroups) {
            if (sg.items.some((item) => isNavItemActive(item.to, location.pathname, location.search))) {
              setOpenSubgroups((prev) => (prev[sg.key] ? prev : { ...prev, [sg.key]: true }));
            }
          }
        }
      }
    }
  }, [location.pathname, location.search]);

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSubgroup = (key: string) => {
    setOpenSubgroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const currentFull = `${location.pathname}${location.search}`;
  const allNavItems = activeNav.flatMap((g) => flattenGroupItems(g));
  const pageName = location.pathname.startsWith('/profile')
    ? 'User Profile'
    : location.pathname.startsWith('/deal-registrations')
      ? 'Deal Registrations'
      : allNavItems.find((i) => i.to === currentFull || i.to === location.pathname)?.label ??
        allNavItems.find((i) => isNavItemActive(i.to, location.pathname, location.search))?.label ??
        (isProjectFlowOnly ? 'Project Flow' : 'Flo360');

  const isSidebarCollapsed = !isMobile && collapsed;

  return (
    <div className="shell" data-collapsed={isSidebarCollapsed} data-mobile-open={mobileNavOpen}>
      {mobileNavOpen ? <div className="sidebar-backdrop" onClick={() => setMobileNavOpen(false)} /> : null}
      <aside className="sidebar" aria-label="Workspace navigation">
        <div className="sidebar-brand">
          <div className="min-w-0 flex-1 flex items-center">
            <BrandLogo height={isSidebarCollapsed ? 32 : 30} iconOnly={isSidebarCollapsed} />
          </div>
          {!isSidebarCollapsed ? (
            <button
              className="btn btn-ghost btn-icon btn-sm"
              style={{ width: 28, height: 28 }}
              onClick={() => setTenantMenu((s) => !s)}
              title="Switch workspace"
            >
              <ChevronsUpDown size={14} />
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm sidebar-mobile-close"
            style={{ width: 28, height: 28 }}
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          >
            <X size={16} />
          </button>
        </div>

        {tenantMenu ? (
          <div className="px-3 pb-2 relative">
            <div className="fixed inset-0 z-40" onClick={() => setTenantMenu(false)} />
            <div className="card relative z-50 p-1.5" style={{ boxShadow: 'var(--shadow-lg)' }}>
              <div className="px-2.5 py-1 text-[10.5px] uppercase tracking-wider muted">Workspaces</div>
              {(me?.tenants ?? []).map((t) => (
                <button
                  key={t.id}
                  className="w-full text-left px-2.5 py-2 rounded-lg text-[12.5px] flex items-center gap-2"
                  style={{ background: t.id === me?.tenant?.id ? 'var(--surface-3)' : 'transparent', color: 'var(--ink)' }}
                  onClick={() => { if (t.id !== me?.tenant?.id) void switchTenant(t.id); setTenantMenu(false); }}
                >
                  <span
                    className="grid place-items-center rounded-md text-[10px] font-bold"
                    style={{ width: 20, height: 20, background: 'var(--violet)', color: 'var(--on-violet)' }}
                  >
                    {(t.name ?? '?').slice(0, 2).toUpperCase()}
                  </span>
                  <span className="flex-1 truncate font-medium">{t.name}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <nav className="flex-1 overflow-y-auto px-1 pb-3">
          {groups.map((group) => {
            const groupItems = flattenGroupItems(group);
            const groupHasActive = groupItems.some((item) =>
              isNavItemActive(item.to, location.pathname, location.search),
            );
            const groupBadgeCount = groupItems.reduce(
              (sum, item) => sum + (item.badgeKey ? Number(me?.[item.badgeKey] ?? 0) : 0),
              0,
            );
            const isOpen = isSidebarCollapsed ? false : Boolean(openGroups[group.key]);

            const renderNavLink = (item: NavItem) => {
              const badgeCount = item.badgeKey ? Number(me?.[item.badgeKey] ?? 0) : 0;
              const active = isNavItemActive(item.to, location.pathname, location.search);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileNavOpen(false)}
                  className={() => `nav-item ${active ? 'active' : ''}`}
                >
                  {item.step ? <span className="nav-step-num">{item.step}</span> : null}
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                  {badgeCount > 0 ? <span className="count">{badgeCount}</span> : null}
                </NavLink>
              );
            };

            if (isSidebarCollapsed) {
              return (
                <div className="nav-group" key={group.key}>
                  <button
                    type="button"
                    className={`nav-group-toggle relative ${groupHasActive ? 'has-active' : ''}`}
                    onClick={() => {
                      setCollapsed(false);
                      setOpenGroups((prev) => ({ ...prev, [group.key]: true }));
                    }}
                    title={groupBadgeCount > 0 ? `${group.label} (${groupBadgeCount} pending)` : group.label}
                  >
                    <span className="nav-group-icon">{group.icon}</span>
                    {groupBadgeCount > 0 ? (
                      <span
                        className="absolute top-1 right-1 grid place-items-center rounded-full text-[9px] font-bold text-white"
                        style={{ minWidth: 15, height: 15, padding: '0 3px', background: 'var(--danger)' }}
                      >
                        {groupBadgeCount > 9 ? '9+' : groupBadgeCount}
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            }

            return (
              <div className="nav-group" key={group.key}>
                <button
                  type="button"
                  className={`nav-group-toggle ${groupHasActive ? 'has-active' : ''}`}
                  onClick={() => toggleGroup(group.key)}
                  aria-expanded={isOpen}
                >
                  <span className="nav-group-icon">{group.icon}</span>
                  <span className="nav-group-title truncate">{group.label}</span>
                  {groupBadgeCount > 0 ? (
                    <span
                      className="count mr-1"
                      style={{ background: 'var(--danger)', color: '#ffffff' }}
                    >
                      {groupBadgeCount}
                    </span>
                  ) : null}
                  <span className="nav-group-chevron">
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </span>
                </button>

                {isOpen ? (
                  group.subgroups ? (
                    <div className="nav-subgroups">
                      {group.subgroups.map((sg) => {
                        const sgOpen = Boolean(openSubgroups[sg.key]);
                        const sgHasActive = sg.items.some((item) =>
                          isNavItemActive(item.to, location.pathname, location.search),
                        );
                        return (
                          <div className="nav-subgroup" key={sg.key}>
                            <button
                              type="button"
                              className={`nav-subgroup-toggle ${sgHasActive ? 'has-active' : ''}`}
                              onClick={() => toggleSubgroup(sg.key)}
                              aria-expanded={sgOpen}
                            >
                              <span className="nav-subgroup-icon">{sg.icon}</span>
                              <span className="truncate">{sg.label}</span>
                              <span className="nav-group-chevron">
                                {sgOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                              </span>
                            </button>
                            {sgOpen ? <div className="nav-subgroup-items">{sg.items.map(renderNavLink)}</div> : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className={group.flowChain ? 'nav-group-items nav-flow-items' : 'nav-group-items'}>
                      {(group.items ?? []).map(renderNavLink)}
                    </div>
                  )
                ) : null}
              </div>
            );
          })}

          {me?.user?.is_platform_admin ? (
            <div className="nav-group pt-1 mt-1" style={{ borderTop: '1px solid var(--line)' }}>
              {isSidebarCollapsed ? (
                <NavLink
                  to="/admin/registrations"
                  onClick={() => setMobileNavOpen(false)}
                  className={() =>
                    `nav-group-toggle relative ${isNavItemActive('/admin/registrations', location.pathname, location.search) ? 'has-active' : ''}`
                  }
                  title={
                    (me?.pending_registrations ?? 0) > 0
                      ? `Demo & Free Trial Requests (${me.pending_registrations} pending)`
                      : 'Demo & Free Trial Requests'
                  }
                >
                  <span className="nav-group-icon"><UserCheck size={16} /></span>
                  {(me?.pending_registrations ?? 0) > 0 ? (
                    <span
                      className="absolute top-1 right-1 grid place-items-center rounded-full text-[9px] font-bold text-white"
                      style={{ minWidth: 15, height: 15, padding: '0 3px', background: 'var(--danger)' }}
                    >
                      {(me.pending_registrations ?? 0) > 9 ? '9+' : me.pending_registrations}
                    </span>
                  ) : null}
                </NavLink>
              ) : (
                <NavLink
                  to="/admin/registrations"
                  onClick={() => setMobileNavOpen(false)}
                  className={() =>
                    `nav-item ${isNavItemActive('/admin/registrations', location.pathname, location.search) ? 'active' : ''}`
                  }
                >
                  <UserCheck size={15} />
                  <span className="truncate font-medium">Demo &amp; Free Trial</span>
                  {(me?.pending_registrations ?? 0) > 0 ? (
                    <span
                      className="count"
                      style={
                        isNavItemActive('/admin/registrations', location.pathname, location.search)
                          ? undefined
                          : { background: 'var(--danger)', color: '#ffffff' }
                      }
                    >
                      {me.pending_registrations}
                    </span>
                  ) : null}
                </NavLink>
              )}
            </div>
          ) : null}
        </nav>

        <div className="sidebar-footer space-y-2.5 relative">
          {!isSidebarCollapsed && !isProjectFlowOnly ? (
            <div className="sidebar-callout">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13.5px] font-semibold leading-snug" style={{ fontFamily: 'var(--display)', color: 'var(--on-hero)' }}>
                  Priority deal
                </div>
                <button
                  type="button"
                  className="sidebar-callout-btn px-2.5 py-1 rounded-lg text-[11.5px] font-semibold transition-opacity hover:opacity-90"
                  onClick={() => { setMobileNavOpen(false); setAssignOpen(true); }}
                >
                  Assign
                </button>
              </div>
              <p className="text-[11.5px] mt-1 leading-snug opacity-80" style={{ color: 'var(--on-hero)' }}>
                Assign a manager to active pipeline deals.
              </p>
            </div>
          ) : !isSidebarCollapsed && isProjectFlowOnly ? (
            <div className="sidebar-callout">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13.5px] font-semibold leading-snug" style={{ fontFamily: 'var(--display)', color: 'var(--on-hero)' }}>
                  AI BOQ Parser
                </div>
                <button
                  type="button"
                  className="sidebar-callout-btn px-2.5 py-1 rounded-lg text-[11.5px] font-semibold transition-opacity hover:opacity-90"
                  onClick={() => { setMobileNavOpen(false); navigate('/project-flow/boq-intelligence'); }}
                >
                  Open
                </button>
              </div>
              <p className="text-[11.5px] mt-1 leading-snug opacity-80" style={{ color: 'var(--on-hero)' }}>
                Extract specs &amp; verify duplicate projects.
              </p>
            </div>
          ) : null}

          {sidebarProfileOpen && !isSidebarCollapsed ? (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setSidebarProfileOpen(false)} />
              <div
                className="card absolute left-3 right-3 z-50 p-1.5"
                style={{ bottom: 'calc(100% + 4px)', boxShadow: 'var(--shadow-lg)', maxHeight: '72vh', overflowY: 'auto' }}
              >
                <div className="px-2.5 py-2 mb-1" style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={me?.user?.name} src={me?.user?.avatar_url} size={32} />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold truncate">{me?.user?.name}</div>
                      <div className="text-[11px] muted truncate">{me?.user?.role_name} · {me?.tenant?.name}</div>
                    </div>
                  </div>
                </div>
                {[
                  { label: 'My Profile', to: '/profile', icon: <User size={14} /> },
                  { label: 'Personal Information', to: '/profile/personal', icon: <Mail size={14} /> },
                  { label: 'Work Information', to: '/profile/work', icon: <Briefcase size={14} /> },
                  { label: 'Security & Password', to: '/profile/security', icon: <Shield size={14} /> },
                  { label: 'Devices & Sessions', to: '/profile/sessions', icon: <Laptop size={14} /> },
                  { label: 'Notification Preferences', to: '/profile/notifications', icon: <Bell size={14} /> },
                  { label: 'Appearance & Preferences', to: '/profile/appearance', icon: <Palette size={14} /> },
                  { label: 'Language & Time Zone', to: '/profile/locale', icon: <Globe size={14} /> },
                  { label: 'Workspace & Organization', to: '/profile/workspace', icon: <Building2 size={14} /> },
                  { label: 'Connected Applications', to: '/profile/integrations', icon: <Link2 size={14} /> },
                  { label: 'Login & Activity History', to: '/profile/activity', icon: <Activity size={14} /> },
                  { label: 'Help & Support', to: '/profile/support', icon: <HelpCircle size={14} /> },
                ].map((link) => (
                  <button
                    key={link.to}
                    type="button"
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12.5px] flex items-center gap-2 hover:bg-black/5"
                    onClick={() => {
                      setSidebarProfileOpen(false);
                      setMobileNavOpen(false);
                      navigate(link.to);
                    }}
                  >
                    <span style={{ color: 'var(--ink-muted)' }}>{link.icon}</span>
                    <span className="truncate">{link.label}</span>
                  </button>
                ))}
                <div className="mt-1 pt-1" style={{ borderTop: '1px solid var(--line)' }}>
                  <button
                    type="button"
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12.5px] flex items-center gap-2 hover:bg-black/5"
                    style={{ color: 'var(--danger)' }}
                    onClick={logout}
                  >
                    <LogOut size={14} /> Sign Out
                  </button>
                </div>
              </div>
            </>
          ) : null}

          <button
            type="button"
            className={`sidebar-profile-trigger ${location.pathname.startsWith('/profile') ? 'active' : ''}`}
            onClick={() => {
              if (isSidebarCollapsed) {
                navigate('/profile');
              } else {
                setSidebarProfileOpen((v) => !v);
              }
            }}
            title="User Profile · Account & preferences"
          >
            <Avatar name={me?.user?.name} src={me?.user?.avatar_url} size={34} />
            {!isSidebarCollapsed ? (
              <>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold truncate">{me?.user?.name ?? 'User Profile'}</div>
                  <div className="text-[11px] muted truncate">Account &amp; preferences</div>
                </div>
                <ChevronsUpDown size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
              </>
            ) : null}
          </button>
        </div>
      </aside>

      <div className="main">
        <div className="topbar-wrap">
          <header className="topbar">
            <button
              className="btn btn-ghost btn-icon btn-sm shrink-0"
              onClick={() => {
                if (isMobile) setMobileNavOpen((o) => !o);
                else setCollapsed((c) => !c);
              }}
              aria-label="Toggle navigation"
              aria-expanded={isMobile ? mobileNavOpen : !collapsed}
            >
              <Menu size={16} />
            </button>

            <button
              className="flex items-center gap-1.5 sm:gap-2 px-1.5 sm:px-2 h-8 sm:h-9 rounded-xl text-[12.5px] sm:text-[13px] flex-1 min-w-0 max-w-[440px] overflow-hidden"
              style={{ color: 'var(--ink-muted)' }}
              onClick={() => setPaletteOpen(true)}
              aria-label="Search customer, lead or deal"
            >
              <Search size={14} className="shrink-0 sm:w-[15px] sm:h-[15px]" />
              <span className="truncate text-left hidden sm:inline">Search customer, lead or deal…</span>
              <span className="truncate text-left sm:hidden">Search</span>
              <kbd
                className="ml-auto text-[10.5px] px-1.5 py-0.5 rounded-md hidden md:inline-block shrink-0"
                style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
              >
                ⌘K
              </kbd>
            </button>

            <div className="ml-auto flex items-center gap-0.5 sm:gap-1.5 shrink-0">
              <span className="hidden xl:inline-block text-[12px] muted px-2 whitespace-nowrap">
                {me?.tenant?.name} · {pageName}
              </span>

              <button
                type="button"
                className="btn btn-ghost btn-sm shrink-0 gap-1.5 px-2.5"
                onClick={cycleAltStyle}
                title={`List & card colour mode: ${altStyle} (click to switch)`}
                aria-label="Switch list and card colour alternative"
              >
                <Palette size={14} style={{ color: altStyle === 'plain' ? 'var(--ink-muted)' : 'var(--brand)' }} />
                <span className="hidden md:inline text-[11.5px] font-semibold capitalize">{altStyle}</span>
              </button>

              <button className="btn btn-ghost btn-icon btn-sm shrink-0" onClick={toggleTheme} aria-label="Toggle theme">
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              </button>

              <div className="relative shrink-0">
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setNotifOpen((o) => !o)} aria-label="Notifications">
                  <Bell size={15} />
                  {me?.unread_notifications ? (
                    <span
                      className="absolute -top-0.5 -right-0.5 grid place-items-center rounded-full text-[9px] font-bold text-white"
                      style={{ width: 15, height: 15, background: 'var(--danger)' }}
                    >
                      {me.unread_notifications > 9 ? '9+' : me.unread_notifications}
                    </span>
                  ) : null}
                </button>
                <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} />
              </div>

              <div className="relative shrink-0">
                <button
                  className="flex items-center justify-center gap-1 sm:gap-1.5 w-8 h-8 sm:w-auto sm:h-auto p-0 sm:pl-1 sm:pr-1.5 sm:py-1 rounded-xl hover:bg-black/5"
                  onClick={() => setUserMenu((s) => !s)}
                  aria-label="Open account menu"
                >
                  <Avatar name={me?.user?.name} src={me?.user?.avatar_url} size={28} />
                  <ChevronsUpDown size={13} style={{ color: 'var(--ink-muted)' }} className="hidden sm:block" />
                </button>
                {userMenu ? (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setUserMenu(false)} />
                    <div className="card absolute right-0 z-50 mt-1 p-1.5" style={{ width: 'min(260px, calc(100vw - 24px))', boxShadow: 'var(--shadow-lg)' }}>
                      <div className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--line)' }}>
                        <div className="text-[13px] font-semibold">{me?.user?.name}</div>
                        <div className="text-[11.5px] muted">{me?.user?.email}</div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <span className="badge badge-info">{me?.user?.role_name}</span>
                          {me?.user?.is_platform_admin ? <span className="badge badge-brand">Platform admin</span> : null}
                        </div>
                      </div>
                      <div className="px-3 py-2 text-[11.5px] muted">
                        Workspace · {me?.tenant?.name}
                      </div>
                      <button
                        className="w-full text-left px-3 py-2 rounded-lg text-[13px] flex items-center gap-2 hover:bg-black/5"
                        onClick={() => { setUserMenu(false); navigate('/profile'); }}
                      >
                        <User size={14} /> My Profile &amp; Account
                      </button>
                      <button
                        className="w-full text-left px-3 py-2 rounded-lg text-[13px] flex items-center gap-2 hover:bg-black/5"
                        onClick={() => { setUserMenu(false); navigate('/profile/security'); }}
                      >
                        <Shield size={14} /> Security &amp; Sessions
                      </button>
                      <button
                        className="w-full text-left px-3 py-2 rounded-lg text-[13px] flex items-center gap-2 hover:bg-black/5"
                        onClick={() => { setUserMenu(false); navigate('/presentation'); }}
                      >
                        <Presentation size={14} /> Process Presentation &amp; Export
                      </button>
                      <button
                        className="w-full text-left px-3 py-2 rounded-lg text-[13px] flex items-center gap-2 hover:bg-black/5"
                        onClick={() => { setUserMenu(false); setPasswordOpen(true); }}
                      >
                        <KeyRound size={14} /> Change password
                      </button>
                      <button
                        className="w-full text-left px-3 py-2 rounded-lg text-[13px] flex items-center gap-2 hover:bg-black/5"
                        style={{ color: 'var(--danger)' }}
                        onClick={logout}
                      >
                        <LogOut size={14} /> Sign out
                      </button>
                    </div>
                  </>
                ) : null}
              </div>

              {canWith(me?.permissions ?? [], 'ai:use') ? (
                <button
                  type="button"
                  className="btn btn-sm whitespace-nowrap shrink-0 w-8 h-8 p-0 sm:w-auto sm:px-3"
                  onClick={() => setCopilotOpen(true)}
                  title="Open contextual flo Copilot for this page"
                  aria-label="Ask flo Copilot"
                >
                  <Sparkles size={14} style={{ color: 'var(--accent-sky-strong)' }} />
                  <span className="hidden sm:inline">Ask flo</span>
                </button>
              ) : null}

              <button
                className="btn btn-primary btn-sm whitespace-nowrap shrink-0 w-8 h-8 p-0 sm:w-auto sm:px-3"
                onClick={() => navigate(isProjectFlowOnly ? '/project-flow/leads' : '/opportunities')}
                aria-label={isProjectFlowOnly ? 'New lead' : 'Add deal'}
              >
                <Plus size={14} />
                <span className="hidden sm:inline">{isProjectFlowOnly ? 'New lead' : 'Add deal'}</span>
              </button>
            </div>
          </header>
        </div>

        <main className="page">
          <ApiBanner compact />
          {me?.user?.is_platform_admin &&
          (me?.pending_registrations ?? 0) > 0 &&
          !location.pathname.startsWith('/admin/registrations') ? (
            <div
              className="card mb-4 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap"
              style={{
                background: 'color-mix(in srgb, var(--warning) 10%, var(--surface))',
                borderColor: 'color-mix(in srgb, var(--warning) 35%, var(--line))',
              }}
            >
              <div className="text-[12.5px]">
                <span className="font-semibold" style={{ color: 'var(--warning)' }}>
                  {me.pending_registrations} PENDING TRIAL / DEMO {me.pending_registrations === 1 ? 'REQUEST' : 'REQUESTS'}
                </span>
                {' · '}
                New workspace trial or demo access requests are waiting for your approval.
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => navigate('/admin/registrations')}>
                Review requests
              </button>
            </div>
          ) : null}
          {me?.tenant?.mode === 'saas' && me?.tenant?.status === 'trial' ? (
            <div
              className="card mb-4 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap"
              style={{ background: 'var(--brand-soft)', borderColor: 'color-mix(in srgb, var(--brand) 30%, var(--line))' }}
            >
              <div className="text-[12.5px]">
                <span className="font-semibold" style={{ color: 'var(--brand)' }}>
                  {me.subscription?.plan ? `${me.subscription.plan.toUpperCase()} TRIAL` : 'FREE TRIAL'}
                </span>
                {' · '}
                {me.tenant.trial_ends_on
                  ? `Trial active until ${new Date(me.tenant.trial_ends_on).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`
                  : '14-day SaaS trial active'}
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => navigate('/admin/settings')}>
                Manage plan
              </button>
            </div>
          ) : null}
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} navGroups={activeNav} />
      <PriorityAssignModal open={assignOpen} onClose={() => setAssignOpen(false)} team={team} />
      <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      <ForcedPasswordChangeModal />
      {copilotOpen ? (
        <Suspense fallback={null}>
          <FloCopilotDrawer open={copilotOpen} onClose={() => setCopilotOpen(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}
