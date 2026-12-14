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
      className="min-h-screen flex flex-col bg-[#F6F8FB] text-[#090E1A] overflow-x-clip [&_img.brand-logo-img]:!filter-none"
      style={{ fontFamily: '"Plus Jakarta Sans", var(--font)' }}
    >
      {/* ServiceHub Sticky Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#E2E8F0]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 h-[72px] flex items-center justify-between gap-8">
          <Link
            to="/welcome"
            className="inline-flex items-center whitespace-nowrap shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0062D1]"
            aria-label="Flo360 home"
          >
            <BrandLogo height={30} />
          </Link>

          <nav
            aria-label="Primary marketing navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#334155]"
          >
            <Link
              to="/welcome"
              className="text-[#334155] hover:text-[#090E1A] hover:underline underline-offset-8 transition-colors whitespace-nowrap shrink-0"
            >
              Overview
            </Link>
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `transition-colors whitespace-nowrap shrink-0 underline-offset-8 ${
                    isActive
                      ? 'text-[#0062D1] font-semibold underline decoration-2'
                      : 'text-[#334155] hover:text-[#090E1A] hover:underline'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to={me ? '/' : '/login'}
              className="min-h-[40px] inline-flex items-center justify-center px-5 py-2 text-xs font-semibold text-white bg-[#090E1A] hover:bg-[#0062D1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0062D1] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span className="hidden sm:inline">{me ? 'Open Workspace' : 'Client Sign In'}</span>
              <span className="sm:hidden">{me ? 'Workspace' : 'Sign In'}</span>
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              className="md:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[#DCE3EE] text-[#090E1A] hover:bg-[#F6F8FB] cursor-pointer"
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {menuOpen ? (
          <nav
            aria-label="Mobile marketing navigation"
            className="md:hidden border-t border-[#E2E8F0] bg-white px-4 py-3 flex flex-col gap-1"
          >
            <Link
              to="/welcome"
              onClick={() => setMenuOpen(false)}
              className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-[#334155] hover:bg-[#F6F8FB]"
            >
              Overview
            </Link>
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                    isActive
                      ? 'bg-[#EEF5FF] text-[#0062D1] font-semibold'
                      : 'text-[#334155] hover:bg-[#F6F8FB]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        ) : null}
      </header>

      <main className="flex-1">{children}</main>

      {/* Quiet ServiceHub Footer */}
      <footer className="bg-white border-t border-[#E2E8F0]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#52627A]">
          <Link to="/welcome" className="flex flex-wrap items-center gap-3 text-[#090E1A]">
            <BrandLogo height={22} />
            <span aria-hidden="true" className="text-[#94A3B8]">·</span>
            <span className="text-[#52627A]">Unified CRM, GST Billing &amp; Service Operations</span>
            <span aria-hidden="true" className="text-[#94A3B8]">·</span>
            <span className="font-mono text-[#52627A]">coreenact.com</span>
          </Link>
          <div className="flex flex-wrap items-center gap-5">
            <Link to="/welcome" className="hover:text-[#090E1A] whitespace-nowrap shrink-0">Overview</Link>
            <Link to="/explore/pipeline" className="hover:text-[#090E1A] whitespace-nowrap shrink-0">Pipeline</Link>
            <Link to="/explore/capabilities" className="hover:text-[#090E1A] whitespace-nowrap shrink-0">Capabilities</Link>
            <Link to="/pricing" className="hover:text-[#090E1A] whitespace-nowrap shrink-0">Pricing</Link>
            <Link to="/explore/impact" className="hover:text-[#090E1A] whitespace-nowrap shrink-0">Impact</Link>
            <Link to="/explore/demo" className="hover:text-[#090E1A] whitespace-nowrap shrink-0">Request Demo</Link>
            <Link to={me ? '/' : '/login'} className="font-semibold text-[#0062D1] hover:underline whitespace-nowrap shrink-0">
              {me ? 'Open Workspace' : 'Client Sign In'}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
