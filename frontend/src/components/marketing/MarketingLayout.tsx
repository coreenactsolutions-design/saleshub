import { useEffect } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { BrandLogo } from '@/components/ui/BrandLogo';

const NAV_ITEMS = [
  { to: '/explore/pipeline', label: 'Pipeline' },
  { to: '/explore/capabilities', label: 'Capabilities' },
  { to: '/explore/impact', label: 'Impact' },
  { to: '/explore/demo', label: 'Request Demo' },
];

export function MarketingLayout({ children }: { children: React.ReactNode }) {
  const { me } = useAuth();
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--surface-2)', color: 'var(--ink)' }}>
      {/* Top Bar Contract: 3 zones — Wordmark | 4 concise single-line nav links | 1 primary CTA */}
      <div className="sticky top-0 z-40 px-3 sm:px-5 pt-2">
        <header
          className="max-w-[1520px] mx-auto flex items-center justify-between gap-8 px-4 sm:px-5 h-16 rounded-2xl"
          style={{ background: 'var(--surface)', border: '1px solid var(--line)', boxShadow: 'var(--shadow-sm)' }}
        >
          <Link
            to="/welcome"
            className="flex items-center shrink-0"
            aria-label="Flo360 home"
          >
            <BrandLogo height={32} />
          </Link>

          <nav
            aria-label="Primary marketing navigation"
            className="flex items-center gap-5 sm:gap-7 text-[13.5px] font-medium overflow-x-auto"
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

          <div className="flex items-center gap-3 shrink-0">
            <Link
              to={me ? '/' : '/login'}
              className="btn btn-primary btn-sm whitespace-nowrap shrink-0"
            >
              {me ? 'Open Workspace' : 'Launch Workspace'}
            </Link>
          </div>
        </header>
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
