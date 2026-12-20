export type PaletteId = 'azure' | 'midnight' | 'forest';

export interface PaletteSwatch {
  name: string;
  hex: string;
}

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
      { name: 'Azure Blue', hex: '#0A88FA' },
      { name: 'Warm Amber', hex: '#FFA426' },
      { name: 'Meadow Green', hex: '#72C55A' },
      { name: 'Orchid Magenta', hex: '#C800F5' },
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
      { name: 'Cheviot', hex: '#F6F2E8' },
      { name: 'Grape Mist', hex: '#C5C0C9' },
      { name: 'Pacific Panorama', hex: '#C0D6EA' },
      { name: 'Isotonic Water', hex: '#DDFF55' },
      { name: "Neptune's Wrath", hex: '#11425D' },
      { name: 'Midnight Dreams', hex: '#002233' },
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
      { name: 'Deep Forest', hex: '#0F3D3A' },
      { name: 'Golden Hour', hex: '#F4B13B' },
      { name: 'Terracotta Clay', hex: '#E0745E' },
      { name: 'Warm Sand', hex: '#F2E6D6' },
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

export function normalizePaletteId(value: unknown): PaletteId {
  if (value === 'midnight' || value === 'forest' || value === 'azure') return value;
  return DEFAULT_PALETTE_ID;
}

export function getPaletteDefinition(id: unknown): PaletteDefinition {
  return THEME_PALETTES[normalizePaletteId(id)];
}

export function getPaletteChartColors(id: unknown, theme: 'light' | 'dark'): [string, string, string, string, string] {
  const def = getPaletteDefinition(id);
  return theme === 'dark' ? def.chartColorsDark : def.chartColors;
}
