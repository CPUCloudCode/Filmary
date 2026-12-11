'use client';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import type { Session, StaffIdentity } from '@filmary/contracts';
import { api, ApiError } from '@filmary/ui/api';
import { Dialog } from '@filmary/ui';
import { PortalLinksProvider, type PortalApp } from './links';
import { useAccent } from './theme';

const anonymous: Session = { user: null, csrfToken: null, roles: [] };
type Toast = { id: number; text: string; kind: 'success' | 'error' };
type RunOptions = {
  method?: string;
  success?: string;
  /** Receives the response body (undefined for 204). */
  done?: (data: unknown) => void;
};
interface PortalContext {
  session: Session;
  /** False until the BFF answered; pages that need an account wait for it. */
  ready: boolean;
  busy: boolean;
  /** Mutating request with CSRF token, query refresh and a toast. Resolves to success. */
  run: (path: string, body?: unknown, options?: RunOptions) => Promise<boolean>;
  toast: (text: string, kind?: Toast['kind']) => void;
}
const Context = createContext<PortalContext | null>(null);

export const staffRoleNames = [
  'admin',
  'moderator',
  'developer',
  'support',
  'community_expert',
  'editor',
];
export const isStaffSession = (session: Session) =>
  session.roles.some((role) => staffRoleNames.includes(role));

function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['session'],
    queryFn: () => api<Session>('/auth/session'),
    staleTime: 30000,
  });
  const session = query.data ?? anonymous;
  useAccent(session.user?.accent);
  const [busy, setBusy] = useState(false);
  const [verification, setVerification] = useState(false);
  const busyRef = useRef(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list.slice(-2), { id, text, kind }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4500);
  }, []);
  const run = useCallback(
    async (path: string, body?: unknown, options: RunOptions = {}) => {
      if (busyRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      try {
        const data = await api<unknown>(
          path,
          {
            method: options.method ?? 'POST',
            ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          },
          session.csrfToken,
        );
        await Promise.all([
          client.invalidateQueries({ queryKey: ['support'] }),
          client.invalidateQueries({ queryKey: ['staff'] }),
        ]);
        if (options.success) toast(options.success);
        options.done?.(data);
        return true;
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 428) {
          setVerification(true);
          return false;
        }
        toast(
          failure instanceof Error ? failure.message : 'Die Anfrage ist fehlgeschlagen.',
          'error',
        );
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [client, session.csrfToken, toast],
  );
  const value = useMemo(
    () => ({ session, ready: !query.isPending, busy, run, toast }),
    [session, query.isPending, busy, run, toast],
  );
  return (
    <Context.Provider value={value}>
      {children}
      <Dialog
        open={verification}
        onOpenChange={setVerification}
        title="Identität bestätigen"
        description="Bestätige deinen zweiten Faktor bei Keycloak. Führe die Aktion danach erneut aus."
      >
        {verification && (
          <div className="sp-form-foot">
            <button
              type="button"
              className="sp-btn sp-btn-ghost"
              onClick={() => setVerification(false)}
            >
              Abbrechen
            </button>
            <a
              className="sp-btn sp-btn-primary"
              href={
                '/api/auth/staff-verify?returnTo=' + encodeURIComponent(window.location.pathname)
              }
            >
              Zu Keycloak
            </a>
          </div>
        )}
      </Dialog>
      <div className="sp-toasts" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={'sp-toast sp-toast-' + t.kind}
            role={t.kind === 'error' ? 'alert' : 'status'}
          >
            {t.kind === 'error' ? <CircleAlert size={17} /> : <CircleCheck size={17} />}
            <span>{t.text}</span>
            <button
              type="button"
              aria-label="Hinweis schließen"
              onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))}
            >
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}

export function PortalProviders({
  children,
  appOrigin,
  supportOrigin,
  app = 'support',
}: {
  children: ReactNode;
  appOrigin: string;
  supportOrigin: string;
  app?: PortalApp;
}) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 15000 } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <PortalLinksProvider appOrigin={appOrigin} supportOrigin={supportOrigin} app={app}>
        <SessionProvider>{children}</SessionProvider>
      </PortalLinksProvider>
    </QueryClientProvider>
  );
}

export function useSupport() {
  const context = useContext(Context);
  if (!context) throw new Error('PortalProviders fehlt.');
  return context;
}
/** Optional variant for components that also render inside the Filmary app. */
export function useOptionalSupport() {
  return useContext(Context);
}

const StaffContext = createContext<StaffIdentity | null>(null);
export function StaffIdentityProvider({
  identity,
  children,
}: {
  identity: StaffIdentity;
  children: ReactNode;
}) {
  return <StaffContext.Provider value={identity}>{children}</StaffContext.Provider>;
}
export function useStaff() {
  const identity = useContext(StaffContext);
  if (!identity) throw new Error('Staff-Kontext fehlt.');
  return identity;
}
export function useOptionalStaff() {
  return useContext(StaffContext);
}
