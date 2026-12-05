'use client';
import { useEffect, useState } from 'react';
import { themeStorageKey as key } from './appearance-boot';

export type ThemePreference = 'system' | 'light' | 'dark';
function resolve(preference: ThemePreference) {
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
      if (read() === 'system') {
        document.documentElement.dataset.theme = resolve('system');
        sync('system');
      }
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
      /* Storage can be unavailable; the choice then lasts for this page view. */
    }
    document.documentElement.dataset.theme = resolve(value);
    listeners.forEach((listener) => listener(value));
  }
  return { preference, resolved, set };
}
