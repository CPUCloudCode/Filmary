import { describe, expect, it } from 'vitest';
import {
  accentProps,
  contrast,
  customAccentVars,
  customTypeColor,
  typeColorValue,
} from '../../apps/web/src/lib/community-accent.js';
import { communityAccent, communityAccentOf } from '../../packages/contracts/src/index.js';

const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const surfaces = { d: '#17181d', l: '#ffffff' };

describe('own community colours', () => {
  it.each(['#ffe600', '#0a1a3c', '#808080', '#2f9e8f', '#ff00ff', '#000000', '#ffffff'])(
    'stays readable in both themes: %s',
    (value) => {
      const vars = customAccentVars(value);
      for (const theme of ['d', 'l'] as const) {
        // Accent text on the card surface.
        expect(
          contrast(rgb(vars['--ca-text-' + theme]!), rgb(surfaces[theme])),
        ).toBeGreaterThanOrEqual(4.5);
        // Button label on the button colour.
        expect(
          contrast(rgb(vars['--ca-on-' + theme]!), rgb(vars['--ca-strong-' + theme]!)),
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('keeps palette names and marks own colours', () => {
    expect(accentProps('blue')).toEqual({ 'data-accent': 'blue' });
    expect(accentProps(undefined)).toEqual({});
    const custom = accentProps('#2f9e8f');
    expect(custom['data-accent']).toBe('custom');
    expect(Object.keys(custom.style ?? {})).toContain('--ca-text-d');
  });

  it('accepts palette names and #rrggbb only', () => {
    expect(communityAccent.parse('violet')).toBe('violet');
    expect(communityAccent.parse('#2F9E8F')).toBe('#2f9e8f');
    for (const bad of ['#fff', 'teal', '#2f9e8g', 'url(x)', '#2f9e8f;color:red'])
      expect(communityAccent.safeParse(bad).success).toBe(false);
    expect(communityAccentOf('#12AB34')).toBe('#12ab34');
    expect(communityAccentOf('nonsense')).toBe('violet');
  });

  it('keeps own media type colours visible on both surfaces', () => {
    for (const value of ['#ffe600', '#0a1a3c', '#17181d', '#ffffff']) {
      const match = customTypeColor(value).match(/^light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)$/);
      expect(match).not.toBeNull();
      expect(contrast(rgb(match![1]!), rgb(surfaces.l))).toBeGreaterThanOrEqual(3);
      expect(contrast(rgb(match![2]!), rgb(surfaces.d))).toBeGreaterThanOrEqual(3);
    }
    expect(typeColorValue('accent')).toBe('var(--accent)');
    expect(typeColorValue('cyan')).toBe('var(--pal-cyan)');
  });
});
