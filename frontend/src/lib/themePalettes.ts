export type PaletteId = 'azure' | 'midnight' | 'forest';

export type SwatchRole = 'primary' | 'deep' | 'accent2' | 'accent3' | 'accent4' | 'canvas';

export interface PaletteSwatch {
  key: SwatchRole;
  name: string;
  roleLabel: string;
  hex: string;
}

export type PaletteOverrides = Partial<Record<PaletteId, Partial<Record<SwatchRole, string>>>>;

export interface PaletteDefinition {
  id: PaletteId;
  name: string;
  description: string;
  primaryHex: string;
  swatches: PaletteSwatch[];
  chartColors: [string, string, string, string, string];
  chartColorsDark: [string, string, string, string, string];
  heroGradient: string;
  /** Color of active stage dot / text mappings */
  stageColors: {
    won: string;
    active: string;
    approval: string;
    lost: string;
    default: string;
  };
  stageColorsDark: {
    won: string;
    active: string;
    approval: string;
    lost: string;
    default: string;
  };
  /** Preview mini-card surface colors (light mode) */
  preview: {
    canvas: string;
    sidebar: string;
    card: string;
    primary: string;
    accent: string;
  };
}

export const DEFAULT_PALETTE_ID: PaletteId = 'azure';

export const THEME_PALETTES: Record<PaletteId, PaletteDefinition> = {
  azure: {
    id: 'azure',
    name: 'Sky Azure',
    description: 'Vibrant sky azure hero with warm amber, meadow green, and orchid accents.',
    primaryHex: '#0A88FA',
    swatches: [
      { key: 'primary', name: 'Azure Blue', roleLabel: 'Primary & Hero', hex: '#0A88FA' },
      { key: 'accent2', name: 'Warm Amber', roleLabel: 'Card 2 & Active', hex: '#FFA426' },
      { key: 'accent3', name: 'Meadow Green', roleLabel: 'Card 3 & Won', hex: '#72C55A' },
      { key: 'accent4', name: 'Orchid Magenta', roleLabel: 'Card 4 & Approval', hex: '#C800F5' },
    ],
    chartColors: ['#0A88FA', '#FFA426', '#72C55A', '#C800F5', '#94A3B8'],
    chartColorsDark: ['#38A5FF', '#FFB44D', '#7ED467', '#D95BFF', '#64748B'],
    heroGradient: 'linear-gradient(135deg, #18B2FF 0%, #0080FF 100%)',
    stageColors: {
      won: '#3E9A28',
      active: '#D97706',
      approval: '#A100C7',
      lost: '#E5584A',
      default: '#0A88FA',
    },
    stageColorsDark: {
      won: '#7ED467',
      active: '#FFC26E',
      approval: '#E68FFF',
      lost: '#FF7D70',
      default: '#38A5FF',
    },
    preview: {
      canvas: '#F4F8FC',
      sidebar: '#FFFFFF',
      card: '#FFFFFF',
      primary: '#0A88FA',
      accent: '#FFA426',
    },
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight & Isotonic',
    description: 'Cheviot cream, Pacific sky, Neptune ocean blue, Midnight navy, and Isotonic lime.',
    primaryHex: '#11425D',
    swatches: [
      { key: 'canvas', name: 'Cheviot', roleLabel: 'Canvas & Sidebar', hex: '#F6F2E8' },
      { key: 'accent4', name: 'Grape Mist', roleLabel: 'Card 4 & Borders', hex: '#C5C0C9' },
      { key: 'accent2', name: 'Pacific Panorama', roleLabel: 'Card 2 & Glow', hex: '#C0D6EA' },
      { key: 'accent3', name: 'Isotonic Water', roleLabel: 'Card 3 & Highlight', hex: '#DDFF55' },
      { key: 'primary', name: "Neptune's Wrath", roleLabel: 'Primary & Buttons', hex: '#11425D' },
      { key: 'deep', name: 'Midnight Dreams', roleLabel: 'Deep Hero & Ink', hex: '#002233' },
    ],
    chartColors: ['#11425D', '#5D8FB4', '#9EB814', '#8C8196', '#002233'],
    chartColorsDark: ['#DDFF55', '#7CB8DE', '#C5C0C9', '#4A9EC2', '#8BB6CE'],
    heroGradient: 'linear-gradient(135deg, #11425D 0%, #002233 100%)',
    stageColors: {
      won: '#11425D',
      active: '#5B7000',
      approval: '#6D6278',
      lost: '#B83A2D',
      default: '#1E5B7D',
    },
    stageColorsDark: {
      won: '#DDFF55',
      active: '#C0D6EA',
      approval: '#C5C0C9',
      lost: '#FF8577',
      default: '#76BBE0',
    },
    preview: {
      canvas: '#F6F2E8',
      sidebar: '#FCFBF7',
      card: '#FFFFFF',
      primary: '#11425D',
      accent: '#DDFF55',
    },
  },
  forest: {
    id: 'forest',
    name: 'Forest & Terracotta',
    description: 'Deep Forest teal, Golden Hour amber, Terracotta Clay coral, and Warm Sand.',
    primaryHex: '#0F3D3A',
    swatches: [
      { key: 'primary', name: 'Deep Forest', roleLabel: 'Primary & Hero', hex: '#0F3D3A' },
      { key: 'accent2', name: 'Golden Hour', roleLabel: 'Card 2 & Active', hex: '#F4B13B' },
      { key: 'accent3', name: 'Terracotta Clay', roleLabel: 'Card 3 & Coral', hex: '#E0745E' },
      { key: 'canvas', name: 'Warm Sand', roleLabel: 'Canvas & Sidebar', hex: '#F2E6D6' },
    ],
    chartColors: ['#0F3D3A', '#F4B13B', '#E0745E', '#3D7D78', '#A6907A'],
    chartColorsDark: ['#49C4BA', '#F8C15C', '#EC8D78', '#7CC9C2', '#B5A18D'],
    heroGradient: 'linear-gradient(135deg, #165954 0%, #0F3D3A 100%)',
    stageColors: {
      won: '#0F3D3A',
      active: '#B9780E',
      approval: '#BF4E38',
      lost: '#A33227',
      default: '#2B6E68',
    },
    stageColorsDark: {
      won: '#49C4BA',
      active: '#F8C15C',
      approval: '#EC8D78',
      lost: '#FF8475',
      default: '#7CC9C2',
    },
    preview: {
      canvas: '#F2E6D6',
      sidebar: '#FCF8F2',
      card: '#FFFFFF',
      primary: '#0F3D3A',
      accent: '#F4B13B',
    },
  },
};

export const PALETTE_LIST: PaletteDefinition[] = [
  THEME_PALETTES.azure,
  THEME_PALETTES.midnight,
  THEME_PALETTES.forest,
];

const MANAGED_CSS_VARS = [
  '--azure',
  '--azure-light',
  '--azure-deep',
  '--azure-soft',
  '--amber',
  '--amber-soft',
  '--amber-ink',
  '--meadow',
  '--meadow-soft',
  '--meadow-ink',
  '--orchid',
  '--orchid-soft',
  '--orchid-ink',
  '--hero-gradient',
  '--hero-shadow',
  '--on-hero',
  '--hero-icon-bg',
  '--hero-icon-fg',
  '--hero-pill-bg',
  '--hero-pill-fg',
  '--hero-pill-alt-bg',
  '--hero-pill-alt-fg',
  '--kpi-2-bg',
  '--kpi-2-fg',
  '--kpi-2-ink',
  '--kpi-3-bg',
  '--kpi-3-fg',
  '--kpi-3-ink',
  '--kpi-4-bg',
  '--kpi-4-fg',
  '--kpi-4-ink',
  '--main-bg',
  '--paper',
  '--violet',
  '--on-violet',
  '--brand',
  '--brand-strong',
  '--brand-soft',
  '--accent-sky',
  '--accent-sky-card',
  '--accent-sky-strong',
  '--accent-lime',
  '--accent-lime-soft',
  '--accent-amber',
  '--surface-2',
  '--surface-3',
  '--sidebar',
  '--sidebar-hover',
  '--sidebar-ink',
  '--sidebar-line',
  '--line',
  '--info',
  '--info-soft',
  '--ink',
  '--ink-soft',
] as const;

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

export function normalizePaletteId(value: unknown): PaletteId {
  if (value === 'midnight' || value === 'forest' || value === 'azure') return value;
  return DEFAULT_PALETTE_ID;
}

export function sanitizePaletteOverrides(raw: unknown): PaletteOverrides {
  if (!raw || typeof raw !== 'object') return {};
  const out: PaletteOverrides = {};
  const roles: SwatchRole[] = ['primary', 'deep', 'accent2', 'accent3', 'accent4', 'canvas'];
  for (const id of ['azure', 'midnight', 'forest'] as PaletteId[]) {
    const entry = (raw as Record<string, any>)[id];
    if (!entry || typeof entry !== 'object') continue;
    const cleanEntry: Partial<Record<SwatchRole, string>> = {};
    for (const role of roles) {
      const hex = normalizeHex(entry[role]);
      if (hex) cleanEntry[role] = hex;
    }
    if (Object.keys(cleanEntry).length > 0) {
      out[id] = cleanEntry;
    }
  }
  return out;
}

/* --------------------- Small pure color utilities --------------------- */

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex) ?? '#0A88FA';
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function mixHex(a: string, b: string, weightB: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(ar + (br - ar) * w, ag + (bg - ag) * w, ab + (bb - ab) * w);
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastInk(bgHex: string, darkInk = '#0F172A', lightInk = '#FFFFFF'): string {
  const lum = relativeLuminance(bgHex);
  return lum > 0.48 ? darkInk : lightInk;
}

/** Ensures text rendered on a white/light surface stays legible even for bright swatches like lime or yellow. */
function legibleOnLight(hex: string): string {
  const lum = relativeLuminance(hex);
  if (lum > 0.52) return mixHex(hex, '#0F172A', 0.62);
  if (lum > 0.34) return mixHex(hex, '#0F172A', 0.36);
  return hex;
}

/** Ensures text rendered on a dark surface stays bright and readable. */
function legibleOnDark(hex: string): string {
  const lum = relativeLuminance(hex);
  if (lum < 0.22) return mixHex(hex, '#FFFFFF', 0.55);
  if (lum < 0.35) return mixHex(hex, '#FFFFFF', 0.28);
  return hex;
}

export function hasPaletteOverrides(id: PaletteId, overrides?: PaletteOverrides): boolean {
  const entry = overrides?.[id];
  return Boolean(entry && Object.keys(entry).length > 0);
}

export function getPaletteDefinition(id: unknown, overrides?: PaletteOverrides): PaletteDefinition {
  const paletteId = normalizePaletteId(id);
  const base = THEME_PALETTES[paletteId];
  const entry = overrides?.[paletteId];
  if (!entry || Object.keys(entry).length === 0) return base;

  const swatches = base.swatches.map((sw) => ({
    ...sw,
    hex: entry[sw.key] ?? sw.hex,
  }));

  const byKey = (key: SwatchRole): string | undefined => swatches.find((s) => s.key === key)?.hex;
  const primary = byKey('primary') ?? base.primaryHex;
  const deep = byKey('deep');
  const accent2 = byKey('accent2');
  const accent3 = byKey('accent3');
  const accent4 = byKey('accent4');
  const canvas = byKey('canvas');

  const chartColors: [string, string, string, string, string] = [...base.chartColors] as [
    string,
    string,
    string,
    string,
    string,
  ];
  const chartColorsDark: [string, string, string, string, string] = [...base.chartColorsDark] as [
    string,
    string,
    string,
    string,
    string,
  ];

  if (entry.primary) {
    chartColors[0] = primary;
    chartColorsDark[0] = legibleOnDark(primary);
  }
  if (entry.accent2 && accent2) {
    chartColors[1] = relativeLuminance(accent2) > 0.68 ? mixHex(accent2, '#0F172A', 0.3) : accent2;
    chartColorsDark[1] = legibleOnDark(accent2);
  }
  if (entry.accent3 && accent3) {
    chartColors[2] = relativeLuminance(accent3) > 0.68 ? mixHex(accent3, '#0F172A', 0.35) : accent3;
    chartColorsDark[2] = legibleOnDark(accent3);
  }
  if (entry.accent4 && accent4) {
    chartColors[3] = relativeLuminance(accent4) > 0.68 ? mixHex(accent4, '#0F172A', 0.28) : accent4;
    chartColorsDark[3] = legibleOnDark(accent4);
  }
  if (entry.deep && deep) {
    chartColors[4] = deep;
    chartColorsDark[4] = legibleOnDark(deep);
  }

  const gradStart = entry.primary
    ? paletteId === 'azure'
      ? mixHex(primary, '#FFFFFF', 0.16)
      : mixHex(primary, '#FFFFFF', 0.08)
    : paletteId === 'azure'
      ? '#18B2FF'
      : primary;
  const gradEnd = entry.deep && deep ? deep : mixHex(primary, '#000000', paletteId === 'azure' ? 0.12 : 0.32);

  return {
    ...base,
    primaryHex: primary,
    swatches,
    chartColors,
    chartColorsDark,
    heroGradient: `linear-gradient(135deg, ${gradStart} 0%, ${gradEnd} 100%)`,
    stageColors: {
      ...base.stageColors,
      ...(entry.primary ? { default: legibleOnLight(primary) } : {}),
      ...(entry.accent2 && accent2 ? { active: legibleOnLight(accent2) } : {}),
      ...(entry.accent3 && accent3 ? { won: legibleOnLight(accent3) } : {}),
      ...(entry.accent4 && accent4 ? { approval: legibleOnLight(accent4) } : {}),
    },
    stageColorsDark: {
      ...base.stageColorsDark,
      ...(entry.primary ? { default: legibleOnDark(primary) } : {}),
      ...(entry.accent2 && accent2 ? { active: legibleOnDark(accent2) } : {}),
      ...(entry.accent3 && accent3 ? { won: legibleOnDark(accent3) } : {}),
      ...(entry.accent4 && accent4 ? { approval: legibleOnDark(accent4) } : {}),
    },
    preview: {
      canvas: canvas ?? base.preview.canvas,
      sidebar: canvas ? mixHex(canvas, '#FFFFFF', 0.52) : base.preview.sidebar,
      card: base.preview.card,
      primary,
      accent: paletteId === 'midnight' ? (accent3 ?? base.preview.accent) : (accent2 ?? base.preview.accent),
    },
  };
}

export function getPaletteChartColors(
  id: unknown,
  theme: 'light' | 'dark',
  overrides?: PaletteOverrides,
): [string, string, string, string, string] {
  const def = getPaletteDefinition(id, overrides);
  return theme === 'dark' ? def.chartColorsDark : def.chartColors;
}

/**
 * Applies custom color overrides for the active palette onto `document.documentElement`.
 * When no overrides exist for the active palette, clears all managed inline CSS properties
 * so the hand-tuned defaults in `index.css` stay active.
 */
export function applyPaletteCssVars(
  id: PaletteId,
  theme: 'light' | 'dark',
  overrides?: PaletteOverrides,
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const prop of MANAGED_CSS_VARS) {
    root.style.removeProperty(prop);
  }

  const entry = overrides?.[id];
  if (!entry || Object.keys(entry).length === 0) return;

  const def = getPaletteDefinition(id, overrides);
  const byKey = (k: SwatchRole) => def.swatches.find((s) => s.key === k)?.hex;
  const primary = byKey('primary') ?? def.primaryHex;
  const deep = byKey('deep');
  const accent2 = byKey('accent2');
  const accent3 = byKey('accent3');
  const accent4 = byKey('accent4');
  const canvas = byKey('canvas');
  const isDark = theme === 'dark';

  const set = (k: string, v: string) => root.style.setProperty(k, v);

  if (entry.primary || entry.deep) {
    const gradStart = isDark ? mixHex(primary, '#000000', 0.14) : mixHex(primary, '#FFFFFF', 0.14);
    const gradEnd = deep ? deep : mixHex(primary, '#000000', isDark ? 0.36 : 0.24);
    const onHero = contrastInk(mixHex(gradStart, gradEnd, 0.5), deep ?? '#0F172A', '#FFFFFF');

    set('--hero-gradient', `linear-gradient(135deg, ${gradStart} 0%, ${gradEnd} 100%)`);
    set('--hero-shadow', `0 14px 32px -12px ${rgba(gradEnd, 0.44)}`);
    set('--on-hero', onHero);

    if (isDark) {
      const brightBrand = legibleOnDark(primary);
      set('--brand', brightBrand);
      set('--brand-strong', mixHex(brightBrand, '#FFFFFF', 0.18));
      set('--brand-soft', rgba(brightBrand, 0.16));
      set('--violet', brightBrand);
      set('--on-violet', contrastInk(brightBrand, '#07141F', '#FFFFFF'));
      set('--azure', brightBrand);
      set('--azure-light', mixHex(brightBrand, '#FFFFFF', 0.15));
      set('--azure-deep', primary);
      set('--azure-soft', rgba(brightBrand, 0.16));
      set('--accent-sky', brightBrand);
      set('--accent-sky-card', rgba(brightBrand, 0.14));
      set('--accent-sky-strong', mixHex(brightBrand, '#FFFFFF', 0.22));
      set('--info', brightBrand);
      set('--info-soft', rgba(brightBrand, 0.16));
    } else {
      set('--brand', primary);
      set('--brand-strong', deep ?? mixHex(primary, '#000000', 0.22));
      set('--brand-soft', mixHex(primary, '#FFFFFF', 0.88));
      set('--violet', primary);
      set('--on-violet', contrastInk(primary, deep ?? '#0F172A', '#FFFFFF'));
      set('--azure', primary);
      set('--azure-light', mixHex(primary, '#FFFFFF', 0.16));
      set('--azure-deep', deep ?? mixHex(primary, '#000000', 0.18));
      set('--azure-soft', mixHex(primary, '#FFFFFF', 0.88));
      set('--accent-sky', primary);
      set('--accent-sky-card', mixHex(primary, '#FFFFFF', 0.88));
      set('--accent-sky-strong', deep ?? mixHex(primary, '#000000', 0.22));
      set('--info', primary);
      set('--info-soft', mixHex(primary, '#FFFFFF', 0.88));
      set('--hero-pill-bg', primary);
      set('--hero-pill-fg', contrastInk(primary, deep ?? '#0F172A', '#FFFFFF'));
      set('--hero-pill-alt-bg', mixHex(primary, '#FFFFFF', 0.18));
      set('--hero-pill-alt-fg', contrastInk(mixHex(primary, '#FFFFFF', 0.18), deep ?? '#0F172A', '#FFFFFF'));
      if (id === 'azure') {
        set('--hero-icon-bg', '#FFFFFF');
        set('--hero-icon-fg', deep ?? mixHex(primary, '#000000', 0.12));
      } else {
        set('--sidebar-ink', primary);
      }
    }
  }

  if (entry.deep && deep && !isDark) {
    set('--ink', deep);
    set('--ink-soft', mixHex(deep, '#FFFFFF', 0.22));
  }

  if (entry.accent2 && accent2) {
    set('--kpi-2-bg', accent2);
    set('--kpi-2-fg', contrastInk(accent2, deep ?? '#0F172A', '#FFFFFF'));
    set('--kpi-2-ink', isDark ? legibleOnDark(accent2) : legibleOnLight(accent2));
    set('--amber', accent2);
    set('--amber-soft', isDark ? rgba(accent2, 0.16) : mixHex(accent2, '#FFFFFF', 0.86));
    set('--amber-ink', isDark ? legibleOnDark(accent2) : legibleOnLight(accent2));
    set('--accent-amber', isDark ? legibleOnDark(accent2) : legibleOnLight(accent2));
    if (id === 'forest' && !isDark) {
      set('--hero-icon-bg', accent2);
      set('--hero-icon-fg', contrastInk(accent2, primary, '#FFFFFF'));
    }
  }

  if (entry.accent3 && accent3) {
    set('--kpi-3-bg', accent3);
    set('--kpi-3-fg', contrastInk(accent3, deep ?? '#0F172A', '#FFFFFF'));
    set('--kpi-3-ink', isDark ? legibleOnDark(accent3) : legibleOnLight(accent3));
    set('--meadow', accent3);
    set('--meadow-soft', isDark ? rgba(accent3, 0.15) : mixHex(accent3, '#FFFFFF', 0.85));
    set('--meadow-ink', isDark ? legibleOnDark(accent3) : legibleOnLight(accent3));
    set('--accent-lime', isDark ? legibleOnDark(accent3) : legibleOnLight(accent3));
    set('--accent-lime-soft', isDark ? rgba(accent3, 0.15) : mixHex(accent3, '#FFFFFF', 0.85));
    if (id === 'midnight') {
      set('--hero-icon-bg', accent3);
      set('--hero-icon-fg', contrastInk(accent3, deep ?? '#002233', '#FFFFFF'));
      set('--hero-pill-alt-bg', accent3);
      set('--hero-pill-alt-fg', contrastInk(accent3, deep ?? '#002233', '#FFFFFF'));
    }
    if (id === 'forest') {
      set('--hero-pill-alt-bg', accent3);
      set('--hero-pill-alt-fg', contrastInk(accent3, '#0F172A', '#FFFFFF'));
    }
  }

  if (entry.accent4 && accent4) {
    set('--kpi-4-bg', accent4);
    set('--kpi-4-fg', contrastInk(accent4, deep ?? '#0F172A', '#FFFFFF'));
    set('--kpi-4-ink', isDark ? legibleOnDark(accent4) : legibleOnLight(accent4));
    set('--orchid', accent4);
    set('--orchid-soft', isDark ? rgba(accent4, 0.16) : mixHex(accent4, '#FFFFFF', 0.86));
    set('--orchid-ink', isDark ? legibleOnDark(accent4) : legibleOnLight(accent4));
  }

  if (entry.canvas && canvas && !isDark) {
    set('--paper', canvas);
    set('--surface-2', canvas);
    set('--surface-3', mixHex(canvas, '#0F172A', 0.05));
    set('--sidebar', mixHex(canvas, '#FFFFFF', 0.56));
    set('--sidebar-hover', mixHex(canvas, '#0F172A', 0.045));
    set('--sidebar-line', mixHex(canvas, '#0F172A', 0.11));
    set('--line', mixHex(canvas, '#0F172A', 0.11));
    set(
      '--main-bg',
      `radial-gradient(920px 320px at 84% -60px, ${rgba(accent2 ?? primary, 0.24)} 0%, rgba(255,255,255,0) 70%), ${canvas}`,
    );
  }
}
