import type { CSSProperties } from 'react';
import type { CommunityAccent, TypeColor } from '@taleshelf/contracts';

type Rgb = [number, number, number];
const hex = (value: string): Rgb => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
];
const toHex = (rgb: Rgb) =>
  '#' + rgb.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('');
const mix = (a: Rgb, b: Rgb, amount: number): Rgb =>
  a.map((part, index) => part + (b[index]! - part) * amount) as Rgb;
function luminance([r, g, b]: Rgb) {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
/** WCAG contrast ratio of two colours. */
export function contrast(a: Rgb, b: Rgb) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}
/** Moves a colour towards `target` in small steps until it reaches `ratio` against `against`. */
function until(color: Rgb, target: Rgb, against: Rgb, ratio: number) {
  let current = color;
  for (let step = 0; step < 20 && contrast(current, against) < ratio; step++)
    current = mix(current, target, 0.08);
  return current;
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const INK: Rgb = [17, 19, 24];
/** Card surfaces of both themes (see --surface in globals.css). */
const SURFACE = { dark: hex('#17181d'), light: hex('#ffffff') };

/**
 * Theme variants of an own colour: accent text ≥ 4.5:1 on the card surface, buttons with a
 * label colour that reaches 4.5:1, plus soft fills and lines.
 */
export function customAccentVars(value: string) {
  const base = hex(value);
  const vars: Record<string, string> = {};
  for (const theme of ['dark', 'light'] as const) {
    const surface = SURFACE[theme];
    const text = until(base, theme === 'dark' ? WHITE : BLACK, surface, 4.5);
    let strong = base;
    let label = contrast(WHITE, base) >= 4.5 ? WHITE : contrast(INK, base) >= 4.5 ? INK : null;
    if (!label) {
      strong = until(base, BLACK, WHITE, 4.5);
      label = WHITE;
    }
    const hover = mix(strong, label === WHITE ? BLACK : WHITE, 0.1);
    const [r, g, b] = base.map(Math.round);
    const [tr, tg, tb] = text.map(Math.round);
    const key = theme === 'dark' ? 'd' : 'l';
    vars['--ca-text-' + key] = toHex(text);
    vars['--ca-strong-' + key] = toHex(strong);
    vars['--ca-hover-' + key] = toHex(hover);
    vars['--ca-on-' + key] = toHex(label);
    vars['--ca-soft-' + key] = `rgb(${r} ${g} ${b} / ${theme === 'dark' ? 0.16 : 0.1})`;
    vars['--ca-line-' + key] = `rgb(${tr} ${tg} ${tb} / ${theme === 'dark' ? 0.45 : 0.35})`;
  }
  return vars;
}

/**
 * A media type colour of one's own: graphics and icons in the type colour need ≥ 3:1 on the card
 * surface, so each theme gets a variant; `light-dark()` follows the element's colour scheme.
 */
export function customTypeColor(value: string) {
  const base = hex(value);
  const dark = until(base, WHITE, SURFACE.dark, 3);
  const light = until(base, BLACK, SURFACE.light, 3);
  return `light-dark(${toHex(light)}, ${toHex(dark)})`;
}

/** CSS value of a media type colour: the profile accent, a palette entry or a readable own colour. */
export function typeColorValue(color: TypeColor) {
  if (color === 'accent') return 'var(--accent)';
  if (color.startsWith('#')) return customTypeColor(color);
  return `var(--pal-${color})`;
}

/** Props that colour an element with a profile or community accent: a palette name or an own colour. */
export function accentProps(accent: CommunityAccent | null | undefined): {
  'data-accent'?: string;
  style?: CSSProperties;
} {
  if (!accent) return {};
  if (!accent.startsWith('#')) return { 'data-accent': accent };
  return { 'data-accent': 'custom', style: customAccentVars(accent) as CSSProperties };
}
