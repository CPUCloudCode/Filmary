'use client';
import type { CSSProperties } from 'react';

/** Colours a circle can take; existing status tones, so every theme keeps its contrast. */
const tones = [
  'var(--st-watching)',
  'var(--st-planning)',
  'var(--st-completed)',
  'var(--st-rewatching)',
  'var(--st-paused)',
  'var(--vis-friends)',
] as const;

/** A stable colour per circle (from its id), so a circle looks the same in the list and inside. */
export function circleTone(id: string): CSSProperties {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return { '--circle-tone': tones[hash % tones.length] } as CSSProperties;
}

/** Monogram of the circle name in its colour. */
export function CircleBadge({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('')
    .toUpperCase();
  return (
    <span className={'circle-badge' + (size === 'lg' ? ' is-large' : '')} aria-hidden="true">
      {letters || '·'}
    </span>
  );
}
