import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, BadgeIndianRupee, BarChart3, Bell, Building2, CalendarCheck, CheckSquare,
  ChevronsUpDown, ClipboardList, CreditCard, FileText, FolderKanban, Gauge, Handshake,
  Headphones, Layers, LifeBuoy, LogOut, Megaphone, Menu, Moon, Package, PanelLeftClose,
  PanelLeftOpen, Search, Settings, ShieldCheck, Sun, Target, Ticket, Users, Workflow, X, Globe,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth, canWith } from '@/lib/auth';
import { fmtDateTime, initials, relative } from '@/lib/format';
import { ApiBanner } from './ApiBanner';
import { ErrorBoundary } from './ErrorBoundary';

interface NavItem { to: string; label: string; icon: React.ReactNode; permission: string; }
interface NavGroup { label: string; items: NavItem[]; }

const NAV: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: <Gauge size={16} />, permission: 'dashboard:read' },
      { to: '/activities', label: 'Activities', icon: <CalendarCheck size={16} />, permission: 'activities:read' },
    ],
  },
  {
    label: 'Sales CRM',
    items: [
      { to: '/leads', label: 'Leads', icon: <Target size={16} />, permission: 'leads:read' },
      { to: '/accounts', label: 'Accounts', icon: <Building2 size={16} />, permission: 'accounts:read' },
      { to: '/contacts', label: 'Contacts', icon: <Users size={16} />, permission: 'contacts:read' },
      { to: '/opportunities', label: 'Opportunities', icon: <Layers size={16} />, permission: 'opportunities:read' },
    ],
  },
  {
    label: 'Commercial',
    items: [
      { to: '/products', label: 'Products', icon: <Package size={16} />, permission: 'products:read' },
      { to: '/quotations', label: 'Quotations', icon: <FileText size={16} />, permission: 'quotations:read' },
      { to: '/sales-orders', label: 'Sales orders', icon: <ClipboardList size={16} />, permission: 'orders:read' },
      { to: '/contracts', label: 'Contracts & AMC', icon: <ShieldCheck size={16} />, permission: 'contracts:read' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { to: '/invoices', label: 'Invoices', icon: <BadgeIndianRupee size={16} />, permission: 'invoices:read' },
      { to: '/payments', label: 'Payments', icon: <CreditCard size={16} />, permission: 'payments:read' },
      { to: '/finance', label: 'GST & ageing', icon: <BarChart3 size={16} />, permission: 'invoices:read' },
    ],
  },
  {
    label: 'Delivery & support',
    items: [
      { to: '/projects', label: 'Projects', icon: <FolderKanban size={16} />, permission: 'projects:read' },
      { to: '/tickets', label: 'Support', icon: <Headphones size={16} />, permission: 'tickets:read' },
    ],
  },
  {
    label: 'Growth',
    items: [
      { to: '/campaigns', label: 'Campaigns', icon: <Megaphone size={16} />, permission: 'campaigns:read' },
      { to: '/partners', label: 'Partners', icon: <Handshake size={16} />, permission: 'partners:read' },
    ],
  },
  {
    label: 'Automation',
    items: [
      { to: '/approvals', label: 'Approvals', icon: <CheckSquare size={16} />, permission: 'approvals:read' },
      { to: '/workflows', label: 'Workflows', icon: <Workflow size={16} />, permission: 'workflows:read' },
    ],
  },
  {
    label: 'Insight',
    items: [
      { to: '/reports', label: 'Reports & BI', icon: <BarChart3 size={16} />, permission: 'reports:read' },
      { to: '/portal', label: 'Customer portal', icon: <Globe size={16} />, permission: 'portal:read' },
    ],
  },
  {
    label: 'Administration',
    items: [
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
            placeholder="Search leads, accounts, invoices, tickets or jump to a page…"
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
        style={{ top: 58, right: 20, width: 360, maxHeight: '70vh', overflow: 'auto', boxShadow: 'var(--shadow-lg)' }}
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
                           n.kind === 'success' ? 'var(--success)' : 'var(--info)',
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

export function AppShell() {
  const { me, can, logout, theme, toggleTheme, switchTenant } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [tenantMenu, setTenantMenu] = useState(false);
  const location = useLocation();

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

  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => canWith(me?.permissions ?? [], i.permission)),
  })).filter((g) => g.items.length);

  const pageName = NAV.flatMap((g) => g.items).find((i) => i.to === location.pathname)?.label ?? 'Peoplehub';

  return (
    <div className="shell" data-collapsed={collapsed}>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark">P</div>
          <div className="brand-text min-w-0">
            <div className="text-[15px] font-semibold text-white leading-tight">Peoplehub</div>
            <div className="text-[11px]" style={{ color: 'var(--sidebar-muted)' }}>Enterprise CRM</div>
          </div>
        </div>

        <div className="px-3 pb-2 relative">
          <button
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left"
            style={{ background: 'rgba(255,255,255,.05)' }}
            onClick={() => setTenantMenu((s) => !s)}
          >
            <span
              className="grid place-items-center rounded-md text-[11px] font-bold"
              style={{ width: 24, height: 24, background: me?.tenant?.brand_color ?? '#4f46e5', color: '#fff', flex: 'none' }}
            >
              {me?.tenant?.logo_initials ?? 'PH'}
            </span>
            <span className="min-w-0 flex-1 nav-item" style={{ padding: 0, background: 'none' }}>
              <span className="truncate text-[12.5px] text-white">{me?.tenant?.name ?? 'Workspace'}</span>
            </span>
            <ChevronsUpDown size={13} style={{ color: 'var(--sidebar-muted)' }} />
          </button>
          {tenantMenu ? (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setTenantMenu(false)} />
              <div className="card absolute left-3 right-3 z-50 mt-1 p-1" style={{ boxShadow: 'var(--shadow-lg)' }}>
                <div className="px-2.5 py-1.5 text-[10.5px] uppercase tracking-wider muted">Workspaces</div>
                {(me?.tenants ?? []).map((t) => (
                  <button
                    key={t.id}
                    className="w-full text-left px-2.5 py-2 rounded-md text-[12.5px] flex items-center gap-2"
                    style={{ background: t.id === me?.tenant?.id ? 'var(--surface-3)' : 'transparent' }}
                    onClick={() => { if (t.id !== me?.tenant?.id) void switchTenant(t.id); }}
                  >
                    <span className="grid place-items-center rounded text-[10px] font-bold"
                          style={{ width: 20, height: 20, background: t.brand_color ?? '#4f46e5', color: '#fff' }}>
                      {(t.name ?? '?').slice(0, 2).toUpperCase()}
                    </span>
                    <span className="flex-1 truncate">{t.name}</span>
                    {t.mode === 'internal' ? <span className="badge badge-brand">Internal</span> : null}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <nav className="flex-1 overflow-y-auto pb-4">
          {groups.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-label">{group.label}</div>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="nav-item w-full" onClick={() => setCollapsed((c) => !c)}>
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            <span>{collapsed ? 'Expand' : 'Collapse'}</span>
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setCollapsed((c) => !c)} aria-label="Toggle navigation">
            <Menu size={17} />
          </button>
          <div className="text-[13.5px] font-medium">{pageName}</div>

          <button
            className="ml-auto flex items-center gap-2 px-3 h-9 rounded-lg text-[13px]"
            style={{ background: 'var(--surface-3)', color: 'var(--ink-muted)', minWidth: 240 }}
            onClick={() => setPaletteOpen(true)}
          >
            <Search size={14} />
            <span className="flex-1 text-left">Search everything…</span>
            <kbd className="text-[10.5px] px-1.5 py-0.5 rounded"
                 style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>⌘K</kbd>
          </button>

          <button className="btn btn-ghost btn-icon btn-sm" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          <div className="relative">
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setNotifOpen((o) => !o)} aria-label="Notifications">
              <Bell size={16} />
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
            <button className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg" onClick={() => setUserMenu((s) => !s)}>
              <span className="grid place-items-center rounded-full text-[11px] font-semibold"
                    style={{ width: 28, height: 28, background: 'var(--brand-soft)', color: 'var(--brand)' }}>
                {initials(me?.user?.name)}
              </span>
              <ChevronsUpDown size={13} style={{ color: 'var(--ink-muted)' }} />
            </button>
            {userMenu ? (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setUserMenu(false)} />
                <div className="card absolute right-0 z-50 mt-1 p-1" style={{ width: 260, boxShadow: 'var(--shadow-lg)' }}>
                  <div className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--line)' }}>
                    <div className="text-[13px] font-semibold">{me?.user?.name}</div>
                    <div className="text-[11.5px] muted">{me?.user?.email}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <span className="badge badge-brand">{me?.user?.role_name}</span>
                      {me?.user?.is_platform_admin ? <span className="badge badge-info">Platform admin</span> : null}
                    </div>
                  </div>
                  <div className="px-3 py-2 text-[11.5px] muted">
                    Workspace · {me?.tenant?.name} ({me?.tenant?.mode === 'internal' ? 'internal' : 'SaaS'})
                  </div>
                  <button
                    className="w-full text-left px-3 py-2 rounded-md text-[13px] flex items-center gap-2"
                    style={{ color: 'var(--danger)' }}
                    onClick={logout}
                  >
                    <LogOut size={14} /> Sign out
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </header>

        <main className="page">
          <ApiBanner compact />
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
