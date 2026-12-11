export const BRAND_LOGO_SRC = '/assets/aistudio/CRM_Logo_f0e2ef51.png';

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
    'brand-logo-img shrink-0',
    inverted ? 'brand-logo-inverted' : '',
    iconOnly ? 'object-cover object-left rounded-full' : 'object-contain',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <img
      src={BRAND_LOGO_SRC}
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
