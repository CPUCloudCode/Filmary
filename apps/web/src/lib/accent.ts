'use client';
import type { AccentColor, UserAccent } from '@taleshelf/contracts';
import { accentStorageKey as key, accentVarsStorageKey as varsKey } from './appearance-boot';
import { customAccentVars } from './community-accent';

export const accents: AccentColor[] = [
  'violet',
  'blue',
  'cyan',
  'green',
  'amber',
  'orange',
  'red',
  'pink',
];
/** Variables an own colour sets on the root (also by the boot script); cleared for palette colours. */
const customVarNames = Object.keys(customAccentVars('#7c6cff'));
export function applyAccent(accent: UserAccent | null) {
  const root = document.documentElement;
  for (const name of customVarNames) root.style.removeProperty(name);
  const custom = accent?.startsWith('#') ? customAccentVars(accent) : null;
  if (custom) {
    for (const [name, value] of Object.entries(custom)) root.style.setProperty(name, value);
    root.dataset.accent = 'custom';
  } else if (!accent || accent === 'violet') delete root.dataset.accent;
  else root.dataset.accent = accent;
  try {
    if (!accent || accent === 'violet') localStorage.removeItem(key);
    else localStorage.setItem(key, accent);
    if (custom) localStorage.setItem(varsKey, JSON.stringify(custom));
    else localStorage.removeItem(varsKey);
  } catch {
    /* Only a faster first paint; the account setting is the source of truth. */
  }
}
