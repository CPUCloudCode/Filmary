'use client';
import { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
const key = 'filmary-theme';
const accentKey = 'filmary-support-accent';

/**
 * Runs in <head> before React hydrates, so the page never flashes the wrong theme.
 * Same storage key as the Filmary app; the support origin keeps its own copy. Settings saved
 * before the rename to Filmary (`reelio-…` keys) are moved over once.
 */
export const portalBootScript =
  "(function(){var d=document.documentElement;try{for(var i=localStorage.length-1;i>=0;i--){var k=localStorage.key(i);if(k&&/^reelio[-:]/.test(k)){var n='filmary'+k.slice(6);if(localStorage.getItem(n)===null)localStorage.setItem(n,localStorage.getItem(k));localStorage.removeItem(k);}}var s=localStorage.getItem('" +
  key +
  "');d.dataset.theme=s==='light'||s==='dark'?s:(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');var a=localStorage.getItem('" +
  accentKey +
  "');if(a&&/^[a-z]{3,10}$/.test(a))d.dataset.accent=a;}catch(e){d.dataset.theme='dark';}})();";

function resolve(preference: ThemePreference): 'light' | 'dark' {
  if (preference !== 'system') return preference;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
function read(): ThemePreference {
  try {
    const value = localStorage.getItem(key);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}
const listeners = new Set<(value: ThemePreference) => void>();
export function useTheme() {
  const [preference, setPreference] = useState<ThemePreference>('system');
  const [resolved, setResolved] = useState<'light' | 'dark'>('dark');
  useEffect(() => {
    const sync = (value: ThemePreference) => {
      setPreference(value);
      setResolved(resolve(value));
    };
    sync(read());
    listeners.add(sync);
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      if (read() !== 'system') return;
      document.documentElement.dataset.theme = resolve('system');
      sync('system');
    };
    media.addEventListener('change', onChange);
    return () => {
      listeners.delete(sync);
      media.removeEventListener('change', onChange);
    };
  }, []);
  function set(value: ThemePreference) {
    try {
      if (value === 'system') localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* Without storage the choice lasts for this page view. */
    }
    document.documentElement.dataset.theme = resolve(value);
    listeners.forEach((listener) => listener(value));
  }
  return { preference, resolved, set };
}
/** Adopt the signed-in member's Filmary accent colour, remembered for the next visit. */
export function useAccent(accent: string | undefined) {
  useEffect(() => {
    if (!accent || !/^[a-z]{3,10}$/.test(accent)) return;
    document.documentElement.dataset.accent = accent;
    try {
      localStorage.setItem(accentKey, accent);
    } catch {
      /* optional */
    }
  }, [accent]);
}
export const themeLabels: Record<ThemePreference, string> = {
  system: 'Wie System',
  light: 'Hell',
  dark: 'Dunkel',
};
