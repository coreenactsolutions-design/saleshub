export const BRAND_LOGO_SRC = '/assets/aistudio/CRM_Logo_f0e2ef51.webp';
export const BRAND_ICON_SRC = '/assets/aistudio/CRM_fav_f214e013.png';

export function BrandLogo({
  height = 30,
  iconOnly = false,
  inverted = false,
  className = '',
}: {
  height?: number;
  iconOnly?: boolean;
  inverted?: boolean;
  className?: string;
}) {
  const cls = [
    'brand-logo-img shrink-0 object-contain',
    inverted ? 'brand-logo-inverted' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <img
      src={iconOnly ? BRAND_ICON_SRC : BRAND_LOGO_SRC}
      alt="Flo360"
      className={cls}
      style={
        iconOnly
          ? { width: height, height }
          : { height, width: 'auto' }
      }
      draggable={false}
    />
  );
}
