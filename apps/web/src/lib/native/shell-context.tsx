'use client';
import { createContext, useContext, type ReactNode } from 'react';
import type { AppShell } from '@taleshelf/contracts';

/**
 * The native shell (Taleshelf app on Android, iOS or the desktop) this page runs in, parsed on the
 * server from the user agent so the first render already has the app layout (no footer flash).
 */
const AppShellContext = createContext<AppShell | null>(null);

export function AppShellProvider({
  shell,
  children,
}: {
  shell: AppShell | null;
  children: ReactNode;
}) {
  return <AppShellContext.Provider value={shell}>{children}</AppShellContext.Provider>;
}

export const useAppShell = () => useContext(AppShellContext);
