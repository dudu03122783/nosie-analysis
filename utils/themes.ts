/**
 * 9 UI themes from awesome-design-md-jp DESIGN.md specs
 * (same tokens as QS2 v2.1.0/v2.2.0). Default: renoveru (chai's pick).
 * CSS variables live in index.css html[data-theme="..."] blocks;
 * this file carries the canvas palette + switcher options.
 * NOTE: spectrogram colormap (utils/colorMap.ts) is NOT themed -
 * classic blue scale in every theme, per chai's rule.
 */
export type ThemeName =
  | 'kokuyo' | 'hakuhodo' | 'kagome' | 'kurkkufields' | 'meiji'
  | 'wacom' | 'yakult' | 'raksul' | 'renoveru';

export const DEFAULT_THEME: ThemeName = 'renoveru';
export const THEME_STORAGE_KEY = 'noise-lab-theme';

export const THEME_OPTIONS: Array<{ value: ThemeName; label: string }> = [
  { value: 'kokuyo', label: 'KOKUYO' },
  { value: 'hakuhodo', label: '博報堂' },
  { value: 'kagome', label: 'カゴメ' },
  { value: 'kurkkufields', label: 'KURKKU FIELDS' },
  { value: 'meiji', label: 'Meiji' },
  { value: 'wacom', label: 'Wacom' },
  { value: 'yakult', label: 'Yakult' },
  { value: 'raksul', label: 'RAKSUL' },
  { value: 'renoveru', label: 'リノベる（默认）' },
];

export function isThemeName(v: string | null): v is ThemeName {
  return !!v && THEME_OPTIONS.some((o) => o.value === v);
}

export interface CanvasPalette {
  ink: string;      // primary labels
  muted: string;    // axis labels
  grid: string;     // gridlines
  accent: string;   // spectrum line
  accentFill: string; // spectrum area fill (top)
  accentFill2: string; // spectrum area fill (bottom)
  maxLine: string;  // maximum envelope
  peakDot: string;
}

const pal = (ink: string, muted: string, grid: string, accent: string): CanvasPalette => ({
  ink, muted, grid, accent,
  accentFill: accent + '59',   // ~35% alpha hex
  accentFill2: accent + '14',  // ~8%
  maxLine: muted + '99',
  peakDot: '#ffffff',
});

export const CANVAS_PALETTES: Record<ThemeName, CanvasPalette> = {
  kokuyo:       pal('#313131', '#7a7a7a', '#e3e3e3', '#1f7fa8'),
  hakuhodo:     pal('#1a1a23', '#99999d', '#e5e5e6', '#ff1a1a'),
  kagome:       pal('#333333', '#909090', '#e7e7e7', '#ee1d23'),
  kurkkufields: pal('#000000', '#949490', '#dcdedd', '#829a2a'),
  meiji:        pal('#06171f', '#59636b', '#cfdae3', '#d90000'),
  wacom:        pal('#000000', '#808285', '#e4e5e9', '#0086b8'),
  yakult:       pal('#323232', '#6e6e6e', '#e0e0e0', '#e60039'),
  raksul:       pal('#222222', '#636363', '#dddddd', '#0264bf'),
  renoveru:     pal('#000000', '#666666', '#eaeaea', '#e6842c'),
};

/** hex #rrggbb -> rgba() string, for ambient canvas. */
export function hexA(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
