import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, ArrowLeftRight, BadgeIndianRupee, BarChart3, Bell, Building2, Calendar,
  CheckSquare, ChevronsUpDown, ClipboardList, CreditCard, FileText, FolderKanban,
  Globe, Handshake, Headphones, Kanban, KeyRound, Layers, LayoutGrid, ListChecks,
  LogOut, Megaphone, Menu, Moon, Package, Plus, Search, Settings, ShieldCheck,
  Sparkles, Sun, Target, UserCheck, Users, Workflow, X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth, canWith } from '@/lib/auth';
import { inrShort, relative } from '@/lib/format';
import { Avatar, Modal, useToast } from '@/components/ui/Primitives';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { FloCopilotDrawer } from '@/components/ai/FloCopilotDrawer';
import { ApiBanner } from './ApiBanner';
import { ErrorBoundary } from './ErrorBoundary';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  permission: string;
  anyPermissions?: string[];
  module?: string;
  superAdminOnly?: boolean;
  badgeKey?: 'pending_registrations';
}
interface NavGroup { label: string; items: NavItem[]; }

const NAV: NavGroup[] = [
  {
    label: 'My Workspace',
    items: [
      { to: '/', label: 'My Dashboard', icon: <LayoutGrid size={16} />, permission: 'dashboard:read' },
      { to: '/tasks/my', label: 'My Tasks', icon: <ListChecks size={16} />, permission: 'tasks:read' },
      { to: '/leads?mine=1', label: 'My Leads', icon: <Target size={16} />, permission: 'leads:read', module: 'sales' },
      { to: '/opportunities?mine=1', label: 'My Opportunities', icon: <Layers size={16} />, permission: 'opportunities:read', module: 'sales' },
      { to: '/ai/recommendations', label: 'AI Recommendations', icon: <Sparkles size={16} />, permission: 'ai:read' },
      { to: '/flo', label: 'AI Command Centre', icon: <Sparkles size={16} />, permission: 'ai:read' },
      { to: '/tasks/calendar', label: 'My Calendar', icon: <Calendar size={16} />, permission: 'tasks:read' },
      {
        to: '/team-dashboard',
        label: 'Team Dashboard',
        icon: <Users size={16} />,
        permission: 'dashboard:read',
        anyPermissions: ['tasks:view_team', 'tasks:view_all', 'audit:read'],
      },
    ],
  },
  {
    label: 'Tasks & Activities',
    items: [
      { to: '/tasks', label: 'All Tasks', icon: <ListChecks size={16} />, permission: 'tasks:read' },
      { to: '/tasks/board', label: 'Task board', icon: <Kanban size={16} />, permission: 'tasks:read' },
      { to: '/activities', label: 'Activity timeline', icon: <Activity size={16} />, permission: 'activities:read' },
      { to: '/leads/allocation', label: 'Lead allocation', icon: <UserCheck size={16} />, permission: 'leads:read', module: 'sales' },
      { to: '/leads/transfer', label: 'Lead transfer', icon: <ArrowLeftRight size={16} />, permission: 'leads:read', module: 'sales' },
      { to: '/tasks/reports', label: 'Productivity BI', icon: <BarChart3 size={16} />, permission: 'reports:read' },
    ],
  },
  {
    label: 'Customers & Sales',
    items: [
      { to: '/leads', label: 'Leads', icon: <Target size={16} />, permission: 'leads:read', module: 'sales' },
      { to: '/accounts', label: 'Customers', icon: <Building2 size={16} />, permission: 'accounts:read', module: 'sales' },
      { to: '/contacts', label: 'Contacts', icon: <Users size={16} />, permission: 'contacts:read', module: 'sales' },
      { to: '/opportunities', label: 'Pipeline', icon: <Layers size={16} />, permission: 'opportunities:read', module: 'sales' },
    ],
  },
  {
    label: 'Commercial',
    items: [
      { to: '/products', label: 'Products', icon: <Package size={16} />, permission: 'products:read', module: 'commercial' },
      { to: '/quotations', label: 'Quotations', icon: <FileText size={16} />, permission: 'quotations:read', module: 'commercial' },
      { to: '/sales-orders', label: 'Sales orders', icon: <ClipboardList size={16} />, permission: 'orders:read', module: 'commercial' },
      { to: '/contracts', label: 'Contracts & AMC', icon: <ShieldCheck size={16} />, permission: 'contracts:read', module: 'commercial' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { to: '/invoices', label: 'Invoices', icon: <BadgeIndianRupee size={16} />, permission: 'invoices:read', module: 'finance' },
      { to: '/payments', label: 'Payments', icon: <CreditCard size={16} />, permission: 'payments:read', module: 'finance' },
      { to: '/finance', label: 'GST & ageing', icon: <BarChart3 size={16} />, permission: 'invoices:read', module: 'finance' },
    ],
  },
  {
    label: 'Delivery & Support',
    items: [
      { to: '/projects', label: 'Projects', icon: <FolderKanban size={16} />, permission: 'projects:read', module: 'delivery' },
      { to: '/tickets', label: 'Support', icon: <Headphones size={16} />, permission: 'tickets:read', module: 'support' },
    ],
  },
  {
    label: 'Growth & Automation',
    items: [
      { to: '/campaigns', label: 'Campaigns', icon: <Megaphone size={16} />, permission: 'campaigns:read', module: 'marketing' },
      { to: '/partners', label: 'Partners', icon: <Handshake size={16} />, permission: 'partners:read', module: 'partners' },
      { to: '/approvals', label: 'Approvals', icon: <CheckSquare size={16} />, permission: 'approvals:read', module: 'automation' },
      { to: '/workflows', label: 'Workflows', icon: <Workflow size={16} />, permission: 'workflows:read', module: 'automation' },
    ],
  },
  {
    label: 'Insights & Admin',
    items: [
      { to: '/reports', label: 'Reports & BI', icon: <BarChart3 size={16} />, permission: 'reports:read', module: 'analytics' },
      { to: '/portal', label: 'Customer portal', icon: <Globe size={16} />, permission: 'portal:read', module: 'portal' },
      { to: '/admin/registrations', label: 'Demo approvals', icon: <CheckSquare size={16} />, permission: 'tenants:read', superAdminOnly: true, badgeKey: 'pending_registrations' },
      { to: '/admin/users', label: 'Users', icon: <Users size={16} />, permission: 'users:read' },
      { to: '/admin/roles', label: 'Roles', icon: <ShieldCheck size={16} />, permission: 'roles:read' },
      { to: '/admin/tenants', label: 'Tenants', icon: <Building2 size={16} />, permission: 'tenants:read' },
      { to: '/admin/audit', label: 'Audit log', icon: <Activity size={16} />, permission: 'audit:read' },
      { to: '/admin/settings', label: 'Settings', icon: <Settings size={16} />, permission: 'tenants:write' },
    ],
  },
];

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [cursor, setCursor] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  const navMatches = useMemo(() => {
    const all = NAV.flatMap((g) => g.items);
    if (!q) return all.slice(0, 6);
    return all.filter((i) => i.label.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
  }, [q]);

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
  const { data } = useQuery({
    queryKey: ['notifications'],
    enabled: open,
    queryFn: () => api<{ data: any[] }>('/dashboard/notifications'),
  });
  if (!open) return null;
  const rows = data?.data ?? [];
  const markRead = async (n: any) => {
    if (!n.read_at) {
      await api(`/dashboard/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['me'] });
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
        style={{ top: 76, right: 24, width: 360, maxHeight: '70vh', overflow: 'auto', boxShadow: 'var(--shadow-lg)' }}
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
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const submit = useMutation({
    mutationFn: () =>
      api('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      }),
    onSuccess: () => {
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
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [tenantMenu, setTenantMenu] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const { data: teamRes } = useQuery({
    queryKey: ['ref', 'team'],
    queryFn: () => api<{ data: any[] }>('/team'),
  });
  const team = teamRes?.data ?? [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { setNotifOpen(false); setUserMenu(false); setTenantMenu(false); }, [location.pathname]);

  const hasEntitlement = (moduleKey?: string) => {
    if (!moduleKey) return true;
    if (me?.tenant?.mode === 'internal') return true;
    if (!me?.entitlements?.length) return true;
    return me.entitlements.includes(moduleKey);
  };

  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter(
      (i) =>
        canWith(me?.permissions ?? [], i.permission) &&
        (!i.anyPermissions?.length || i.anyPermissions.some((p) => canWith(me?.permissions ?? [], p))) &&
        hasEntitlement(i.module) &&
        (!i.superAdminOnly || Boolean(me?.user?.is_platform_admin)),
    ),
  })).filter((g) => g.items.length);

  const currentFull = `${location.pathname}${location.search}`;
  const pageName =
    NAV.flatMap((g) => g.items).find((i) => i.to === currentFull || i.to === location.pathname)?.label ?? 'Flo360';

  return (
    <div className="shell" data-collapsed={collapsed}>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="min-w-0 flex-1 flex items-center">
            <BrandLogo height={collapsed ? 32 : 30} iconOnly={collapsed} />
          </div>
          {!collapsed ? (
            <button
              className="btn btn-ghost btn-icon btn-sm"
              style={{ width: 28, height: 28 }}
              onClick={() => setTenantMenu((s) => !s)}
              title="Switch workspace"
            >
              <ChevronsUpDown size={14} />
            </button>
          ) : null}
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
                    style={{ width: 20, height: 20, background: '#212327', color: '#fff' }}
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
          {groups.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-label">{group.label}</div>
              {group.items.map((item) => {
                const badgeCount = item.badgeKey ? Number(me?.[item.badgeKey] ?? 0) : 0;
                const hasQuery = item.to.includes('?');
                const exactQueryMatch = hasQuery && currentFull === item.to;
                const basePathMatchWithoutMine = !hasQuery && location.pathname === item.to && !location.search.includes('mine=1');
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/' || item.to === '/tasks' || item.to === '/leads' || item.to === '/opportunities'}
                    className={({ isActive }) => {
                      const active = hasQuery
                        ? exactQueryMatch
                        : item.to === '/leads' || item.to === '/opportunities'
                          ? basePathMatchWithoutMine
                          : isActive;
                      return `nav-item ${active ? 'active' : ''}`;
                    }}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                    {badgeCount > 0 ? <span className="count">{badgeCount}</span> : null}
                  </NavLink>
                );
              })}
            </div>
          ))}

          {team.length > 0 && !collapsed ? (
            <div className="sidebar-members px-3 pt-4 pb-2">
              <div className="text-[12px] font-semibold px-2 pb-2" style={{ color: 'var(--ink)' }}>
                Members
              </div>
              <div className="space-y-1">
                {team.slice(0, 4).map((m) => (
                  <button
                    key={m.id}
                    className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left transition-colors hover:bg-black/5"
                    onClick={() => navigate('/opportunities')}
                    title={`${m.full_name} · ${m.title ?? m.role_name}`}
                  >
                    <Avatar name={m.full_name} size={28} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium truncate" style={{ color: 'var(--ink)' }}>
                        {m.full_name}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </nav>

        <div className="sidebar-footer space-y-2">
          <div className="sidebar-callout">
            <div className="text-[14px] font-semibold leading-snug" style={{ fontFamily: 'var(--display)' }}>
              Priority deal
            </div>
            <p className="text-[12px] mt-1.5 leading-relaxed" style={{ color: '#b4b8c2' }}>
              Active pipeline deals are ready for review. Assign a manager and continue.
            </p>
            <button
              className="mt-3 w-full h-9 rounded-xl text-[12.5px] font-semibold transition-opacity hover:opacity-90"
              style={{ background: '#ffffff', color: '#181a1e' }}
              onClick={() => setAssignOpen(true)}
            >
              Assign
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <div className="topbar-wrap">
          <header className="topbar">
            <button
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => setCollapsed((c) => !c)}
              aria-label="Toggle navigation"
            >
              <Menu size={16} />
            </button>

            <button
              className="flex items-center gap-2.5 px-2.5 h-9 rounded-xl text-[13px] flex-1 max-w-[440px]"
              style={{ color: 'var(--ink-muted)' }}
              onClick={() => setPaletteOpen(true)}
            >
              <Search size={15} />
              <span className="truncate text-left">Search customer, lead or deal…</span>
              <kbd
                className="ml-auto text-[10.5px] px-1.5 py-0.5 rounded-md hidden sm:inline-block"
                style={{ background: 'var(--surface-3)', border: '1px solid var(--line)' }}
              >
                ⌘K
              </kbd>
            </button>

            <div className="ml-auto flex items-center gap-1.5 shrink-0">
              <span className="hidden lg:inline-block text-[12px] muted px-2 whitespace-nowrap">
                {me?.tenant?.name} · {pageName}
              </span>

              <button className="btn btn-ghost btn-icon btn-sm" onClick={toggleTheme} aria-label="Toggle theme">
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              </button>

              <div className="relative">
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

              <div className="relative">
                <button className="flex items-center gap-1.5 pl-1 pr-1.5 py-1 rounded-xl hover:bg-black/5" onClick={() => setUserMenu((s) => !s)}>
                  <Avatar name={me?.user?.name} size={28} />
                  <ChevronsUpDown size={13} style={{ color: 'var(--ink-muted)' }} />
                </button>
                {userMenu ? (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setUserMenu(false)} />
                    <div className="card absolute right-0 z-50 mt-1 p-1.5" style={{ width: 260, boxShadow: 'var(--shadow-lg)' }}>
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
                  className="btn btn-sm whitespace-nowrap shrink-0 ml-1"
                  onClick={() => setCopilotOpen(true)}
                  title="Open contextual flo Copilot for this page"
                >
                  <Sparkles size={14} style={{ color: 'var(--accent-sky-strong)' }} /> Ask flo
                </button>
              ) : null}

              <button
                className="btn btn-primary btn-sm whitespace-nowrap shrink-0"
                onClick={() => navigate('/opportunities')}
              >
                <Plus size={14} /> Add deal
              </button>
            </div>
          </header>
        </div>

        <main className="page">
          <ApiBanner compact />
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

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <PriorityAssignModal open={assignOpen} onClose={() => setAssignOpen(false)} team={team} />
      <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      <FloCopilotDrawer open={copilotOpen} onClose={() => setCopilotOpen(false)} />
    </div>
  );
}
