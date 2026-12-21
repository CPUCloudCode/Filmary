'use client';
import { useEffect } from 'react';
import type { ThemePreference } from '@taleshelf/ui/theme';
import { portalAccentKey } from './theme-boot';
export { useTheme, type ThemePreference } from '@taleshelf/ui/theme';

/** Adopt the signed-in member's Taleshelf accent colour, remembered for the next visit. */
export function useAccent(accent: string | undefined) {
  useEffect(() => {
    if (!accent || !/^[a-z]{3,10}$/.test(accent)) return;
    document.documentElement.dataset.accent = accent;
    try {
      localStorage.setItem(portalAccentKey, accent);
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
