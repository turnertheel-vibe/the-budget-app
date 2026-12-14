/**
 * Design tokens — Apple Human Interface Guidelines structure, Turner brand.
 *
 * Colors live in theme.ts (presets + derived tokens). This module holds the
 * structural system the Apple-design pass (Dec 14, 2026) applies on top of
 * that brand: the iOS type scale, an 8pt spacing rhythm, a small radius
 * ladder, hairline separators, 44pt minimum tap targets, and spring-like
 * press motion. Screens should take values from here instead of inventing
 * per-screen numbers, so the same element looks the same everywhere.
 *
 * Type: Apple's scale (Large Title 34 → Caption 11). The app sets no
 * fontFamily, so text renders in the platform system font — SF Pro on
 * iPhone — and these sizes/weights/tracking are Apple's own for that font.
 * Amounts always add tabular figures (see `tabular` below): money columns
 * line up digit by digit.
 */
import type { TextStyle } from 'react-native';
import { Platform } from 'react-native';

/** iOS type scale. Weight + tracking follow Apple's spec for each style. */
export const type = {
  largeTitle: { fontSize: 34, fontWeight: '700', lineHeight: 41, letterSpacing: -0.4 },
  title1: { fontSize: 28, fontWeight: '700', lineHeight: 34, letterSpacing: -0.4 },
  title2: { fontSize: 22, fontWeight: '700', lineHeight: 28, letterSpacing: -0.3 },
  title3: { fontSize: 20, fontWeight: '600', lineHeight: 25, letterSpacing: -0.2 },
  headline: { fontSize: 17, fontWeight: '600', lineHeight: 22, letterSpacing: -0.2 },
  body: { fontSize: 17, fontWeight: '400', lineHeight: 22, letterSpacing: -0.2 },
  callout: { fontSize: 16, fontWeight: '400', lineHeight: 21, letterSpacing: -0.2 },
  subhead: { fontSize: 15, fontWeight: '400', lineHeight: 20, letterSpacing: -0.2 },
  footnote: { fontSize: 13, fontWeight: '400', lineHeight: 18, letterSpacing: -0.1 },
  caption: { fontSize: 12, fontWeight: '400', lineHeight: 16, letterSpacing: 0 },
  caption2: { fontSize: 11, fontWeight: '500', lineHeight: 13, letterSpacing: 0.1 },
} as const satisfies Record<string, TextStyle>;

/** Tabular figures for every amount, so columns of money align. */
export const tabular: TextStyle = { fontVariant: ['tabular-nums'] };

/** 8pt spacing rhythm (4 for hairline-adjacent nudges). */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Screen horizontal margin — Apple's grouped-inset standard on compact width. */
export const screenMargin = 16;

/** Radius ladder. Concentric where nested (seg thumb = track − padding). */
export const radius = {
  card: 20,
  hero: 24,
  button: 14,
  input: 14,
  menu: 16,
  smallButton: 10,
  band: 12,
  segTrack: 10,
  segThumb: 7,
  chip: 999,
  tag: 6,
} as const;

/** Apple hairline separator. 0.5 renders as one physical pixel on retina. */
export const hairline = 0.5;

/** Minimum tap target (HIG). Visuals may be smaller; hitSlop makes up the rest. */
export const minTarget = 44;

/**
 * Whether the user asked the OS/browser for reduced motion. On web this is
 * the prefers-reduced-motion media query; native has no cheap sync check,
 * so animations there stay short and subtle instead.
 */
export const reducedMotion: boolean =
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Spring-ish press feedback: a filled control settles to this scale. */
export const pressScale = 0.97;

/** Bar-fill animation duration (ms) — quick ease-out, never bouncy. */
export const barDuration = 450;
