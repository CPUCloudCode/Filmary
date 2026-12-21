'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, PenLine } from 'lucide-react';
import { useT } from './i18n';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@taleshelf/ui';
import { staffAreaLabels, type StaffArea, type StaffPresence } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { PortalLink } from './links';
import { useSupport } from './session';
import { Avatar, cx } from './ui';

const UUID = '[0-9a-f-]{36}';
function locate(path: string) {
  const area = (/^\/([a-z]+)/.exec(path)?.[1] ?? 'overview') as StaffArea;
  return {
    area: area in staffAreaLabels ? area : ('overview' as StaffArea),
    ticketId: new RegExp('^/(?:tickets|reports)/(' + UUID + ')').exec(path)?.[1] ?? null,
    ideaId: new RegExp('^/ideas/(' + UUID + ')').exec(path)?.[1] ?? null,
  };
}

interface PresenceContext {
  /** Everybody else with the panel open. */
  others: StaffPresence[];
  setTyping: (typing: boolean) => void;
}
const Context = createContext<PresenceContext | null>(null);
export const useOptionalPresence = () => useContext(Context);

/**
 * Heartbeat of this staff panel (every 15 s, on navigation, typing and tab changes) and the
 * shared list of who else is working right now (refreshed every 10 s).
 */
export function PresenceProvider({ children }: { children: ReactNode }) {
  const { session } = useSupport();
  const client = useQueryClient();
  const { area, ticketId, ideaId } = locate(usePathname() ?? '/');
  const [typing, setTyping] = useState(false);
  useEffect(() => setTyping(false), [ticketId]);
  const query = useQuery({
    queryKey: ['staff', 'presence'],
    queryFn: () => api<StaffPresence[]>('/staff/presence'),
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
  });
  const csrf = session.csrfToken;
  const beat = useCallback(async () => {
    const list = await api<StaffPresence[]>(
      '/staff/presence',
      {
        method: 'PUT',
        body: JSON.stringify({
          area,
          ticketId,
          ideaId,
          typing,
          idle: document.visibilityState === 'hidden',
        }),
      },
      csrf,
    ).catch(() => null);
    if (list) client.setQueryData(['staff', 'presence'], list);
  }, [area, ticketId, ideaId, typing, csrf, client]);
  useEffect(() => {
    void beat();
    const timer = window.setInterval(() => void beat(), 15000);
    const visibility = () => void beat();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [beat]);
  useEffect(() => {
    if (!csrf) return;
    // Leave immediately when the tab closes instead of waiting for the entry to expire.
    const leave = () =>
      void fetch('/api/staff/presence', {
        method: 'DELETE',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'x-csrf-token': csrf },
      }).catch(() => undefined);
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [csrf]);
  const me = session.user?.id;
  const others = useMemo(() => (query.data ?? []).filter((p) => p.userId !== me), [query.data, me]);
  return <Context.Provider value={{ others, setTyping }}>{children}</Context.Provider>;
}

function where(p: StaffPresence, t: (s: string, v?: Record<string, string>) => string) {
  if (p.typing) return t('antwortet auf ein Ticket');
  if (p.ticketId) return p.area === 'reports' ? t('prüft eine Meldung') : t('sieht ein Ticket an');
  if (p.ideaId) return t('sieht eine Idee an');
  return t('in {area}', { area: t(staffAreaLabels[p.area]) });
}
function hrefOf(p: StaffPresence) {
  if (p.ticketId)
    return (p.area === 'reports' ? '/staff/reports/' : '/staff/tickets/') + p.ticketId;
  if (p.ideaId) return '/staff/ideas/' + p.ideaId;
  return p.area === 'overview' ? '/staff' : '/staff/' + p.area;
}

/** Avatar stack in the top bar; opens a list of who is working where. */
export function PresenceStack() {
  const presence = useOptionalPresence();
  const t = useT();
  const others = presence?.others ?? [];
  if (!others.length)
    return (
      <span className="sp-presence-solo" title={t('Gerade ist niemand sonst im Panel')}>
        <i className="sp-online-dot" aria-hidden="true" /> {t('Nur du')}
      </span>
    );
  const shown = others.slice(0, 4);
  return (
    <Menu>
      <MenuTrigger
        className="sp-presence-stack"
        aria-label={
          others.length === 1
            ? t('1 Person gerade im Panel')
            : t('{count} Personen gerade im Panel', { count: others.length })
        }
      >
        {shown.map((p) => (
          <span key={p.userId} className={cx('sp-presence-avatar', p.idle && 'is-idle')}>
            <Avatar name={p.displayName} src={p.avatarUrl} size={28} />
          </span>
        ))}
        {others.length > shown.length && (
          <span className="sp-presence-more">+{others.length - shown.length}</span>
        )}
      </MenuTrigger>
      <MenuContent className="sp-presence-menu">
        <MenuLabel>{t('Gerade im Panel')}</MenuLabel>
        {others.map((p) => (
          <MenuItem key={p.userId} asChild>
            <PortalLink href={hrefOf(p)}>
              <span className={cx('sp-presence-avatar', p.idle && 'is-idle')}>
                <Avatar name={p.displayName} src={p.avatarUrl} size={28} />
              </span>
              <span className="sp-presence-text">
                <strong>{p.displayName}</strong>
                <small>
                  {p.idle ? t('abwesend') + ' · ' : ''}
                  {where(p, t)}
                </small>
              </span>
            </PortalLink>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

/** Small viewer avatars for list rows. */
export function useViewersOf() {
  const presence = useOptionalPresence();
  return useCallback(
    (key: { ticketId?: string; ideaId?: string }) =>
      (presence?.others ?? []).filter(
        (p) =>
          (key.ticketId && p.ticketId === key.ticketId) || (key.ideaId && p.ideaId === key.ideaId),
      ),
    [presence],
  );
}
export function Viewers({ people }: { people: StaffPresence[] }) {
  const t = useT();
  if (!people.length) return null;
  return (
    <span
      className="sp-viewers"
      title={t('{names} gerade hier', {
        names: people
          .map((p) => p.displayName + (p.typing ? ' (' + t('schreibt') + ')' : ''))
          .join(', '),
      })}
    >
      {people.some((p) => p.typing) ? <PenLine size={12} /> : <Eye size={12} />}
      {people.slice(0, 3).map((p) => (
        <Avatar key={p.userId} name={p.displayName} src={p.avatarUrl} size={18} />
      ))}
    </span>
  );
}

/** Banner on a ticket or idea that someone else is looking at or replying to. */
export function CoworkerBanner({ ticketId, ideaId }: { ticketId?: string; ideaId?: string }) {
  const viewersOf = useViewersOf();
  const t = useT();
  const people = viewersOf({ ticketId, ideaId });
  if (!people.length) return null;
  const writing = people.filter((p) => p.typing);
  const names = (list: StaffPresence[]) =>
    list.length === 1
      ? list[0]!.displayName
      : list
          .slice(0, -1)
          .map((p) => p.displayName)
          .join(', ') +
        ' ' +
        t('und') +
        ' ' +
        list.at(-1)!.displayName;
  return (
    <div className={cx('sp-coworkers', writing.length > 0 && 'is-typing')} role="status">
      <span className="sp-coworker-avatars">
        {people.slice(0, 3).map((p) => (
          <Avatar key={p.userId} name={p.displayName} src={p.avatarUrl} size={26} />
        ))}
      </span>
      <span>
        {writing.length ? (
          <>
            <strong>{names(writing)}</strong>{' '}
            {writing.length === 1
              ? t('schreibt gerade eine Antwort')
              : t('schreiben gerade eine Antwort')}
            <span className="sp-typing" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </>
        ) : (
          <>
            <strong>{names(people)}</strong>{' '}
            {people.length === 1
              ? t('sieht sich das gerade auch an.')
              : t('sehen sich das gerade auch an.')}
          </>
        )}
      </span>
    </div>
  );
}

/** Team members online now; used on the overview page. */
export function OnlineTeam() {
  const presence = useOptionalPresence();
  const { session } = useSupport();
  const t = useT();
  const others = presence?.others ?? [];
  return (
    <div className="sp-card sp-online-list">
      <div className="sp-online-row is-me">
        <span className="sp-presence-avatar">
          <Avatar name={session.user?.displayName ?? '?'} src={session.user?.avatarUrl} size={30} />
        </span>
        <span className="sp-presence-text">
          <strong>{t('Du')}</strong>
          <small>{t('online')}</small>
        </span>
      </div>
      {others.map((p) => (
        <PortalLink key={p.userId} href={hrefOf(p)} className="sp-online-row">
          <span className={cx('sp-presence-avatar', p.idle && 'is-idle')}>
            <Avatar name={p.displayName} src={p.avatarUrl} size={30} />
          </span>
          <span className="sp-presence-text">
            <strong>{p.displayName}</strong>
            <small>
              {p.idle ? t('abwesend') + ' · ' : ''}
              {where(p, t)}
            </small>
          </span>
        </PortalLink>
      ))}
      {!others.length && (
        <p className="sp-muted sp-small sp-online-empty">
          {t('Gerade ist niemand sonst aus dem Team im Panel.')}
        </p>
      )}
    </div>
  );
}
