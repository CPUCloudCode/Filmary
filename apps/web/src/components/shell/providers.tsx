'use client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { parseAppShell, type Locale, type Session } from '@taleshelf/contracts';
import { I18nProvider } from '../../i18n';
import { api } from '@taleshelf/ui/api';
import { applyAccent } from '../../lib/accent';
import { ToastProvider } from '../shared/feedback/toast';
import { ConfirmProvider } from '../shared/feedback/confirm';
import { EditorProvider } from '../library/editor/list-editor';
import { BookEditorProvider } from '../books/book-editor-host';
const SessionContext = createContext<{ session: Session; loading: boolean; error: string | null }>({
  session: { user: null, csrfToken: null, roles: [] },
  loading: true,
  error: null,
});
function SessionProvider({ children, locale }: { children: ReactNode; locale: Locale }) {
  const query = useQuery({
    queryKey: ['session'],
    queryFn: () => api<Session>('/auth/session'),
    staleTime: 60000,
    retry: 1,
    // Back in the tab or app: a sign-out elsewhere (or an expired session) shows right away.
    refetchOnWindowFocus: true,
  });
  const accent = query.isSuccess ? (query.data.user?.accent ?? null) : undefined;
  useEffect(() => {
    // The profile colour is an account setting; signed-out pages use the default.
    if (accent !== undefined) applyAccent(accent);
  }, [accent]);
  return (
    <SessionContext.Provider
      value={{
        session: query.data ?? { user: null, csrfToken: null, roles: [] },
        loading: query.isPending,
        error: query.error?.message ?? null,
      }}
    >
      <I18nProvider locale={locale} timeZone={query.data?.user?.timezone}>
        {children}
      </I18nProvider>
    </SessionContext.Provider>
  );
}
export function Providers({ children, locale }: { children: ReactNode; locale: Locale }) {
  const [client] = useState(
    () =>
      new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  );
  useEffect(() => {
    // Installable app with an offline page; the worker caches no personal data (public/sw.js).
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    if (parseAppShell(navigator.userAgent)) {
      // Native shells bring their own offline page. Android's WebView also sends worker
      // fetches without the app's user agent, so pages would render as the website.
      void navigator.serviceWorker.getRegistrations().then(async (registrations) => {
        if (!registrations.length) return;
        await Promise.all(registrations.map((registration) => registration.unregister()));
        const keys = await caches.keys().catch(() => [] as string[]);
        await Promise.all(
          keys
            .filter((key) => /^(taleshelf|filmary)-static-/.test(key))
            .map((key) => caches.delete(key)),
        );
        // This page came through the worker; load it once more as the app.
        if (!document.documentElement.dataset.shell) window.location.reload();
      });
      return;
    }
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }, []);
  return (
    <QueryClientProvider client={client}>
      <SessionProvider locale={locale}>
        <ToastProvider>
          <ConfirmProvider>
            <EditorProvider>
              <BookEditorProvider>{children}</BookEditorProvider>
            </EditorProvider>
          </ConfirmProvider>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
export const useSession = () => useContext(SessionContext);
