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
    <div className="min-h-screen flex flex-col overflow-x-clip" style={{ background: 'var(--surface-2)', color: 'var(--ink)' }}>
      {/* Top Bar Contract: 3 zones — Wordmark | 4 concise single-line nav links | 1 primary CTA */}
      <div className="sticky top-0 z-40 px-2.5 sm:px-5 pt-2 w-full">
        <header
          className="w-full min-w-0 max-w-[1520px] mx-auto flex items-center justify-between gap-2 sm:gap-6 lg:gap-8 px-2.5 sm:px-5 h-14 sm:h-16 rounded-2xl"
          style={{ background: 'var(--surface)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-sm)' }}
        >
          <Link
            to="/welcome"
            className="flex items-center min-w-0 shrink"
            aria-label="Flo360 home"
          >
            <BrandLogo height={24} className="sm:hidden max-w-full" />
            <BrandLogo height={30} className="hidden sm:block" />
          </Link>

          <nav
            aria-label="Primary marketing navigation"
            className="hidden md:flex items-center gap-6 lg:gap-7 text-[13.5px] font-medium"
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className="transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
                style={({ isActive }) => ({
                  color: isActive ? 'var(--ink)' : 'var(--ink-soft)',
                  fontWeight: isActive ? 650 : 500,
                  textDecorationLine: isActive ? 'underline' : undefined,
                  textUnderlineOffset: '6px',
                })}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              to={me ? '/' : '/login'}
              className="btn btn-primary btn-sm whitespace-nowrap shrink-0 px-2.5 sm:px-3"
            >
              <span className="hidden sm:inline">{me ? 'Open Workspace' : 'Launch Workspace'}</span>
              <span className="sm:hidden">{me ? 'Workspace' : 'Launch'}</span>
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm md:hidden shrink-0"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Toggle navigation menu"
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </header>

        {menuOpen ? (
          <nav
            aria-label="Mobile marketing navigation"
            className="md:hidden max-w-[1520px] mx-auto mt-2 p-2 rounded-2xl flex flex-col gap-1"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-lg)' }}
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMenuOpen(false)}
                className="px-3 py-2.5 rounded-xl text-[13.5px] transition-colors"
                style={({ isActive }) => ({
                  background: isActive ? 'var(--surface-3)' : 'transparent',
                  color: isActive ? 'var(--ink)' : 'var(--ink-soft)',
                  fontWeight: isActive ? 650 : 500,
                })}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        ) : null}
      </div>

      <main className="flex-1">{children}</main>

      {/* Quiet Footer */}
      <footer className="max-w-[1520px] w-full mx-auto px-3 sm:px-5 py-6 mt-4" style={{ borderTop: '1px solid var(--line)' }}>
        <div className="flex items-center justify-between gap-4 flex-wrap text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
          <Link to="/welcome" className="flex items-center gap-2.5 font-semibold" style={{ color: 'var(--ink)', fontFamily: 'var(--display)' }}>
            <BrandLogo height={22} />
            <span className="muted font-normal">· Enterprise Sales &amp; Commercial Operations</span>
          </Link>
          <div className="flex items-center gap-6 flex-wrap">
            <Link to="/explore/pipeline" className="hover:underline">Pipeline</Link>
            <Link to="/explore/capabilities" className="hover:underline">Capabilities</Link>
            <Link to="/pricing" className="hover:underline">Pricing</Link>
            <Link to="/explore/impact" className="hover:underline">Impact</Link>
            <Link to="/explore/demo" className="hover:underline">Request Demo</Link>
            <Link to="/login" className="hover:underline">Sign in</Link>
          </div>
          <div>© {new Date().getFullYear()} Flo360. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
}
