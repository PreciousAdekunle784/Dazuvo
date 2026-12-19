/** Appearance preferences (Settings → Appearance), shared by the server and the browser. */
export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];
export const DENSITIES = ['comfortable', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];

export const THEME_COOKIE = 'dz_theme';
export const DENSITY_COOKIE = 'dz_density';

export const asTheme = (v: unknown): Theme => (THEMES.includes(v as Theme) ? (v as Theme) : 'light');
export const asDensity = (v: unknown): Density => (DENSITIES.includes(v as Density) ? (v as Density) : 'comfortable');
