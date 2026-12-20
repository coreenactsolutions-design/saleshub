import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { BrandLogo } from '@/components/ui/BrandLogo';

const NAV_ITEMS = [
  { to: '/explore/pipeline', label: 'Pipeline' },
  { to: '/explore/capabilities', label: 'Capabilities' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/explore/impact', label: 'Impact' },
  { to: '/explore/demo', label: 'Request Demo' },
];

export function MarketingLayout({ children }: { children: React.ReactNode }) {
  const { me } = useAuth();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    setMenuOpen(false);
  }, [pathname]);

  return (
    <div
      className="min-h-screen flex flex-col overflow-x-clip"
      style={{ background: 'var(--paper)', color: 'var(--ink)', fontFamily: 'var(--font)' }}
    >
      {/* Editorial Sticky Header */}
      <header
        className="sticky top-0 z-40 backdrop-blur-sm border-b"
        style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 h-[72px] flex items-center justify-between gap-8">
          <Link
            to="/welcome"
            className="inline-flex items-center whitespace-nowrap shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{ outlineColor: 'var(--violet)' }}
            aria-label="Flo360 home"
          >
            <BrandLogo height={30} />
          </Link>

          <nav
            aria-label="Primary marketing navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
            style={{ color: 'var(--ink-soft)' }}
          >
            <Link
              to="/welcome"
              className="hover:underline underline-offset-8 transition-colors whitespace-nowrap shrink-0"
              style={{ color: 'var(--ink-soft)' }}
            >
              Overview
            </Link>
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `transition-colors whitespace-nowrap shrink-0 underline-offset-8 ${
                    isActive ? 'font-semibold underline decoration-2' : 'hover:underline'
                  }`
                }
                style={({ isActive }) => ({
                  color: isActive ? 'var(--violet)' : 'var(--ink-soft)',
                })}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to={me ? '/' : '/login'}
              className="min-h-[40px] inline-flex items-center justify-center px-5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0"
              style={{ background: 'var(--ink)', color: 'var(--paper)' }}
            >
              <span className="hidden sm:inline">{me ? 'Open Workspace' : 'Client Sign In'}</span>
              <span className="sm:hidden">{me ? 'Workspace' : 'Sign In'}</span>
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              className="md:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md border cursor-pointer"
              style={{ borderColor: 'var(--line)', color: 'var(--ink)' }}
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {menuOpen ? (
          <nav
            aria-label="Mobile marketing navigation"
            className="md:hidden border-t px-4 py-3 flex flex-col gap-1"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
          >
            <Link
              to="/welcome"
              onClick={() => setMenuOpen(false)}
              className="w-full text-left px-3 py-2.5 rounded-md text-sm font-medium"
              style={{ color: 'var(--ink-soft)' }}
            >
              Overview
            </Link>
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `w-full text-left px-3 py-2.5 rounded-md text-sm font-medium ${
                    isActive ? 'font-semibold' : ''
                  }`
                }
                style={({ isActive }) => ({
                  background: isActive ? 'var(--brand-soft)' : 'transparent',
                  color: isActive ? 'var(--brand-ink)' : 'var(--ink-soft)',
                })}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        ) : null}
      </header>

      <main className="flex-1">{children}</main>

      {/* Quiet Editorial Footer */}
      <footer
        className="border-t"
        style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
      >
        <div
          className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs"
          style={{ color: 'var(--ink-3)' }}
        >
          <Link to="/welcome" className="flex flex-wrap items-center gap-3" style={{ color: 'var(--ink)' }}>
            <BrandLogo height={22} />
            <span aria-hidden="true" style={{ color: 'var(--line-strong)' }}>·</span>
            <span style={{ color: 'var(--ink-3)' }}>Unified CRM, GST Billing &amp; Service Operations</span>
            <span aria-hidden="true" style={{ color: 'var(--line-strong)' }}>·</span>
            <span className="font-mono" style={{ color: 'var(--ink-3)' }}>coreenact.com</span>
          </Link>
          <div className="flex flex-wrap items-center gap-5">
            <Link to="/welcome" className="hover:underline whitespace-nowrap shrink-0">Overview</Link>
            <Link to="/explore/pipeline" className="hover:underline whitespace-nowrap shrink-0">Pipeline</Link>
            <Link to="/explore/capabilities" className="hover:underline whitespace-nowrap shrink-0">Capabilities</Link>
            <Link to="/pricing" className="hover:underline whitespace-nowrap shrink-0">Pricing</Link>
            <Link to="/explore/impact" className="hover:underline whitespace-nowrap shrink-0">Impact</Link>
            <Link to="/explore/demo" className="hover:underline whitespace-nowrap shrink-0">Request Demo</Link>
            <Link
              to={me ? '/' : '/login'}
              className="font-semibold hover:underline whitespace-nowrap shrink-0"
              style={{ color: 'var(--violet)' }}
            >
              {me ? 'Open Workspace' : 'Client Sign In'}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
