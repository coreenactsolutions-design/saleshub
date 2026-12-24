import { useEffect, useState, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';

export const COMPANY_DEFAULT_LOGO = '/assets/aistudio/coreenact-logo_bfc38e0e.webp';

export function resolveCompanyLogoUrl(settings?: Record<string, any> | null): string | null {
  if (settings && typeof settings === 'object') {
    if (settings.hide_company_logo === true) return null;
    const raw = typeof settings.logo_url === 'string' ? settings.logo_url.trim() : '';
    if (raw) return raw;
  }
  return COMPANY_DEFAULT_LOGO;
}

const SAFE_HEX_RE = /^#[0-9a-f]{6}$/i;

export function resolveBrandColor(raw?: string | null): string {
  if (raw && SAFE_HEX_RE.test(raw.trim())) return raw.trim();
  return '#2563eb';
}

export function contrastOnHex(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.64 ? '#111827' : '#ffffff';
}

export interface CompanyLogoMarkProps {
  logoUrl?: string | null;
  name?: string | null;
  initials?: string | null;
  brandColor?: string | null;
  height?: number;
  /** Set true on pure white print/paper cards so the logo sits directly without an extra plate. */
  onWhiteSurface?: boolean;
  className?: string;
}

export function CompanyLogoMark({
  logoUrl,
  name,
  initials,
  brandColor,
  height = 36,
  onWhiteSurface = false,
  className = '',
}: CompanyLogoMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanUrl = typeof logoUrl === 'string' && logoUrl.trim() ? logoUrl.trim() : null;

  useEffect(() => {
    setImgFailed(false);
  }, [cleanUrl]);

  const resolvedColor = resolveBrandColor(brandColor);
  const ink = contrastOnHex(resolvedColor);
  const displayName = name?.trim() || 'Workspace';
  const monogram = (initials || displayName.slice(0, 2)).toUpperCase().slice(0, 3);

  if (cleanUrl && !imgFailed) {
    const img = (
      <img
        src={cleanUrl}
        alt={displayName}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        style={{ height, width: 'auto', maxWidth: 210, objectFit: 'contain', display: 'block' }}
      />
    );
    if (onWhiteSurface) {
      return <div className={`inline-flex items-center shrink-0 ${className}`}>{img}</div>;
    }
    return (
      <div
        className={`inline-flex items-center shrink-0 rounded-[10px] px-2.5 py-1.5 bg-white border border-[#e2e5ea] shadow-sm ${className}`}
      >
        {img}
      </div>
    );
  }

  const boxSize = Math.max(32, Math.min(48, height));
  return (
    <div
      className={`grid place-items-center rounded-[10px] font-bold shrink-0 ${className}`}
      style={{
        width: boxSize,
        height: boxSize,
        background: resolvedColor,
        color: ink,
        fontSize: Math.max(12, Math.round(boxSize * 0.36)),
        fontFamily: 'var(--display)',
        letterSpacing: '-0.02em',
      }}
      aria-hidden="true"
    >
      {monogram}
    </div>
  );
}

export interface BrandedReportHeaderProps {
  title: string;
  subtitle?: string;
  scopeLabel?: string;
  actions?: ReactNode;
  onPrint?: () => void;
  printLabel?: string;
}

export function BrandedReportHeader({
  title,
  subtitle,
  scopeLabel,
  actions,
  onPrint,
  printLabel = 'Print report',
}: BrandedReportHeaderProps) {
  const { me } = useAuth();
  const tenant = me?.tenant;
  const settings = (tenant?.settings && typeof tenant.settings === 'object' ? tenant.settings : {}) as Record<string, any>;
  const brandColor = resolveBrandColor(tenant?.brand_color);
  const legalName = tenant?.legal_name || tenant?.name || 'Workspace';
  const logoUrl = resolveCompanyLogoUrl(settings);
  const tagline = settings.invoice_tagline || null;
  const cityState = [tenant?.city, tenant?.state].filter(Boolean).join(', ');
  const metaParts = [
    tagline,
    tenant?.gstin ? `GSTIN ${tenant.gstin}` : null,
    cityState || null,
  ].filter(Boolean) as string[];

  return (
    <div className="card overflow-hidden mb-4 report-letterhead">
      <div style={{ height: 4, background: brandColor }} />
      <div className="p-4 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3.5 min-w-0 flex-1">
          <CompanyLogoMark
            logoUrl={logoUrl}
            name={legalName}
            initials={tenant?.logo_initials}
            brandColor={brandColor}
            height={34}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <span className="text-[12.5px] font-semibold tracking-tight">{legalName}</span>
              {metaParts.length > 0 ? (
                <span className="text-[11.5px] muted truncate">{metaParts.join(' · ')}</span>
              ) : null}
            </div>
            <h1 className="page-title mt-0.5">{title}</h1>
            <p className="page-sub">
              {[
                subtitle,
                scopeLabel ? `Scope: ${scopeLabel}` : null,
                `Generated ${fmtDate(new Date().toISOString())}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>

        {(actions || onPrint) ? (
          <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
            {actions}
            {onPrint ? (
              <button type="button" className="btn btn-sm whitespace-nowrap" onClick={onPrint}>
                <Printer size={14} /> {printLabel}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
