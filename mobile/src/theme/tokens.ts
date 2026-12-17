/**
 * Design tokens.
 *
 * NOTE: `Design System tokens` are a cross-team dependency (due 10:00 AM per the
 * Day-1 plan). These values are a local stand-in that mirrors the existing web
 * frontend palette so the app is visually consistent today. When the shared
 * package is published, replace this module with the published token import —
 * nothing else in the app reads raw hex values, so the swap is isolated to
 * this file and `src/theme/index.ts`.
 */

const darkPalette = {
  background: '#0B1020',
  surface: '#141A2E',
  surfaceElevated: '#1B2239',
  surfaceMuted: '#222A45',
  border: '#2A3352',
  borderStrong: '#3A4570',

  brand: '#7C3AED',
  brandAlt: '#4F46E5',
  accent: '#22D3EE',

  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  info: '#60A5FA',

  textPrimary: '#F1F3F9',
  textSecondary: '#A8B0C8',
  textMuted: '#6F7897',
  textInverse: '#0B1020',
  /** Text/icons drawn on a `brand` fill (primary buttons). #7C3AED: 5.7:1 */
  textOnBrand: '#FFFFFF',

  overlay: 'rgba(11, 16, 32, 0.72)',
} as const;

/**
 * Light theme mirror of the dark palette. Contrast pairs were chosen to keep
 * body text at or above WCAG AA on the matching surface:
 *   textPrimary/#FFFFFF  16.1:1
 *   textSecondary/#FFFFFF 10.3:1
 *   textMuted/#FFFFFF      4.8:1
 *   brand/#FFFFFF          5.9:1
 */
const lightPalette = {
  background: '#F5F6FB',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EDEFF6',
  border: '#D9DEEA',
  borderStrong: '#BCC4D6',

  brand: '#6D28D9',
  brandAlt: '#4338CA',
  accent: '#0E7490',

  success: '#047857',
  warning: '#B45309',
  danger: '#B91C1C',
  info: '#1D4ED8',

  textPrimary: '#111827',
  textSecondary: '#374151',
  textMuted: '#6B7280',
  textInverse: '#FFFFFF',
  /** Text/icons drawn on a `brand` fill (primary buttons). #6D28D9: 7.1:1 */
  textOnBrand: '#FFFFFF',

  overlay: 'rgba(17, 24, 39, 0.55)',
} as const;

export type Palette = {
  [Key in keyof typeof darkPalette]: string;
};

export type ThemeMode = 'light' | 'dark';

/** Backwards-compatible export: screens that have not adopted `useTheme` keep
 *  the original dark look. */
export const palette: Palette = darkPalette;

export const palettes: Record<ThemeMode, Palette> = {
  dark: darkPalette,
  light: lightPalette,
};

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  subtitle: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  mono: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
} as const;

/** Minimum touch target — the web module already enforces 44px in e2e. */
export const hitSlop = { top: 8, bottom: 8, left: 8, right: 8 } as const;
export const minTouchTarget = 44;

/** Debounce window mandated by the spec for every search field. */
export const SEARCH_DEBOUNCE_MS = 300;

/** Fraction of list length that triggers the next page fetch. */
export const INFINITE_SCROLL_THRESHOLD = 0.8;

/** Forum page size used by the paginated `useForumThreads` hook. */
export const FORUM_PAGE_SIZE = 15;

export const theme = {
  palette,
  spacing,
  radii,
  typography,
} as const;

export type Theme = typeof theme;
