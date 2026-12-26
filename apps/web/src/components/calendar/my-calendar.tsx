'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CalendarPlus,
  CalendarX,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  ExternalLink,
  MoveRight,
  PartyPopper,
  Pencil,
  Plus,
  Search,
  Ticket,
  Tv,
  Vote,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { DateTimeField } from '../shared/forms/fields';
import type {
  CalendarMine,
  CalendarMineEvent,
  LibraryEntry,
  LibraryPage,
  MediaCard,
  WatchPartyItem,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { episodeCode, todayIso } from '../../lib/format';
import { useSeasonLabel } from '../parties/party-season';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar, PosterImage } from '../shared/media/media';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import {
  PartyCard,
  PartyDialog,
  PartyEditDialog,
  ProposeDialog,
  eveningOf,
  localInput,
  useCancelParty,
  useFixDate,
  usePartyActions,
  useVote,
} from '../parties/parties';
import { useConfirm } from '../shared/feedback/confirm';
import { mediaHref } from '../../lib/links';

const DAY = 86_400_000;
const addDays = (day: string, days: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);
/** Monday (ISO weekday 1) on or before the day. */
const weekStart = (day: string) => {
  const weekday = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;
  return addDays(day, -weekday);
};
const shiftMonth = (month: string, by: number) => {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
};
/** The visible grid of a month: whole weeks from Monday to Sunday. */
function gridOf(month: string) {
  const first = month + '-01';
  const last = addDays(shiftMonth(month, 1) + '-01', -1);
  const from = weekStart(first);
  const to = addDays(weekStart(last), 6);
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return { from, to, days };
}
/** The same wall-clock time on another local day (drag and drop keeps the time). */
function sameTimeOn(at: string, day: string) {
  const time = localInput(new Date(at)).slice(11);
  return new Date(day + 'T' + time + ':00').toISOString();
}

type Menu = { x: number; y: number; label: string; items: MenuEntry[] };
type MenuEntry =
  | {
      label: string;
      icon: LucideIcon;
      onSelect: () => void;
      danger?: boolean;
      pressed?: boolean;
    }
  | 'separator';

/**
 * A small context menu at the pointer (or the focused element when opened with the keyboard).
 * Arrow keys move, Escape and clicks outside close it; focus returns to where it came from.
 */
function ContextMenu({ menu, onClose }: { menu: Menu; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: menu.x, top: menu.y });
  // Remembered before the first item takes focus, so closing returns focus to the opener.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setPosition({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - box.height - 8)),
    });
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [menu]);
  useEffect(() => {
    const away = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    // A smooth scroll that is still settling when the menu opens must not close it right away.
    const opened = performance.now();
    const scrolled = () => {
      if (performance.now() - opened > 300) onClose();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', onClose);
      opener?.focus?.();
    };
  }, [onClose, opener]);
  const move = (by: number) => {
    const items = [
      ...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(index + by + items.length) % items.length]?.focus();
  };
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={menu.label}
      className="mycal-menu"
      style={position}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || event.key === 'Tab') {
          event.preventDefault();
          onClose();
        } else if (event.key === 'ArrowDown') {
          event.preventDefault();
          move(1);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          move(-1);
        }
      }}
    >
      <p className="mycal-menu-title">{menu.label}</p>
      {menu.items.map((item, index) =>
        item === 'separator' ? (
          <div key={'s' + index} role="separator" className="mycal-menu-sep" />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={(item.danger ? 'is-danger' : '') + (item.pressed ? ' is-pressed' : '')}
            aria-current={item.pressed || undefined}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            <item.icon size={15} aria-hidden="true" />
            {item.label}
            {item.pressed && <Check size={14} className="mycal-menu-check" aria-hidden="true" />}
          </button>
        ),
      )}
    </div>
  );
}

/** Menu position: the pointer, or below the element for the keyboard (Menu key, Shift+F10). */
function menuPoint(event: React.MouseEvent) {
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY };
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: box.left + 8, y: box.bottom + 4 };
}

/** Own titles to put on a day: watchlist and what is being watched, searchable. */
function PickTitleDialog({
  open,
  onOpenChange,
  title,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  onPick: (media: MediaCard) => void;
}) {
  const { t, status } = useI18n();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  const query = useQuery({
    queryKey: ['library', 'cal-pick', term],
    enabled: open,
    queryFn: () =>
      api<LibraryPage>(
        '/library?' +
          new URLSearchParams({ ...(term ? { q: term } : {}), pageSize: '40', sort: 'priority' }),
      ),
  });
  const items = (query.data?.items ?? []).filter(
    (entry) => entry.status && entry.status !== 'COMPLETED' && entry.status !== 'DROPPED',
  );
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={t('mycal.pickHint')}
      closeLabel={t('common.close')}
    >
      <div className="mycal-pick">
        <label className="search-field">
          <Search size={15} aria-hidden="true" />
          <input
            className="mycal-pick-search"
            type="search"
            value={q}
            autoFocus
            placeholder={t('mycal.pickSearch')}
            aria-label={t('mycal.pickSearch')}
            onChange={(event) => setQ(event.target.value)}
          />
        </label>
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !query.data ? (
          <div className="skeleton skeleton-block" />
        ) : !items.length ? (
          <p className="muted small">{t('mycal.pickEmpty')}</p>
        ) : (
          <ul className="mycal-pick-list">
            {items.map((entry: LibraryEntry) => (
              <li key={entry.mediaId}>
                <button type="button" onClick={() => onPick(entry.media)}>
                  <span className="mycal-pick-poster">
                    <PosterImage
                      path={entry.media.posterPath}
                      title={entry.media.title}
                      type={entry.media.type}
                      size="w92"
                    />
                  </span>
                  <span>
                    <strong>{entry.media.title}</strong>
                    <small>{status(entry.status!, entry.media.type)}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** Own plan: pick another day and time (keyboard and touch alternative to dragging). */
function MoveDialog({
  event,
  onOpenChange,
  onSave,
}: {
  event: Extract<CalendarMineEvent, { kind: 'PLAN' }> | null;
  onOpenChange: (open: boolean) => void;
  onSave: (mediaId: string, at: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if ((event?.id ?? null) !== openedFor) {
    setOpenedFor(event?.id ?? null);
    if (event) setWhen(localInput(new Date(event.at)));
  }
  return (
    <Dialog
      open={!!event}
      onOpenChange={onOpenChange}
      title={t('mycal.moveTitle')}
      description={event?.media.title}
      size="sm"
      closeLabel={t('common.close')}
    >
      <form
        className="party-form"
        onSubmit={(submit) => {
          submit.preventDefault();
          if (!event || !when) return;
          setBusy(true);
          void onSave(event.media.id, new Date(when).toISOString()).finally(() => {
            setBusy(false);
            onOpenChange(false);
          });
        }}
      >
        <div className="field">
          <span className="field-label">{t('mycal.when')}</span>
          <DateTimeField
            ariaLabel={t('mycal.when')}
            value={when}
            required
            autoFocus
            onValueChange={setWhen}
          />
        </div>
        <div className="button-row end">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !when}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Up to three faces of the people at an invitation, then a count. */
function Faces({ party }: { party: WatchPartyItem }) {
  const people = [party.host, ...party.guests.map((guest) => guest.user)];
  const total = people.length + party.guestNames.length + party.invitees.length;
  return (
    <span className="mycal-faces" aria-hidden="true">
      {people.slice(0, 3).map((person) => (
        <Avatar key={person.username} name={person.displayName} src={person.avatarUrl} size="xs" />
      ))}
      {total > 3 && <span className="mycal-faces-more">+{total - 3}</span>}
    </span>
  );
}

const kindIcon: Record<CalendarMineEvent['kind'], LucideIcon> = {
  EPISODE: Tv,
  RELEASE: Clapperboard,
  PLAN: CalendarClock,
  PARTY: PartyPopper,
  OPTION: Vote,
};
type PartyEvent = Extract<CalendarMineEvent, { kind: 'PARTY' | 'OPTION' }>;
const partyOf = (event: CalendarMineEvent) =>
  event.kind === 'PARTY' || event.kind === 'OPTION' ? event.party : null;
/** Own plans move freely; dated invitations move (host) or get a new date suggested (guest). */
const movable = (event: CalendarMineEvent) =>
  event.kind === 'PLAN' ||
  (event.kind === 'PARTY' &&
    !event.party.cancelled &&
    (event.party.isHost || event.party.myResponse !== 'NO'));

/** One entry in a day cell; plans can be dragged, everything has a context menu. */
function EventChip({
  event,
  time,
  onMenu,
  onDragStart,
  onDragEnd,
}: {
  event: CalendarMineEvent;
  time: Intl.DateTimeFormat;
  onMenu: (event: CalendarMineEvent, at: { x: number; y: number }) => void;
  onDragStart: (event: CalendarMineEvent) => void;
  onDragEnd: () => void;
}) {
  const { t } = useI18n();
  const seasonLabel = useSeasonLabel();
  const party = partyOf(event);
  const media = party ? party.media : (event as Exclude<CalendarMineEvent, PartyEvent>).media;
  const option =
    event.kind === 'OPTION' ? party?.options.find((item) => item.id === event.optionId) : null;
  const yes = option?.votes.filter((vote) => vote.response === 'YES').length ?? 0;
  const Icon =
    event.kind === 'OPTION' ? Vote : party?.kind === 'CINEMA' ? Ticket : kindIcon[event.kind];
  const href = party
    ? '/parties#party-' + party.id
    : mediaHref(media) + (event.kind === 'EPISODE' ? '?tab=episodes' : '');
  const state = party
    ? party.isHost
      ? ' is-host'
      : ' is-' + (party.myResponse ?? 'pending').toLowerCase()
    : '';
  const detail =
    event.kind === 'EPISODE'
      ? episodeCode(event.season, event.number)
      : event.kind === 'RELEASE'
        ? t(('mycal.release.' + event.release) as MessageKey)
        : party
          ? seasonLabel(party.season)
          : null;
  const label = [
    event.at ? time.format(new Date(event.at)) : null,
    media.title,
    detail,
    option ? t('mycal.optionLabel') : null,
    option
      ? t('party.pollVoters', {
          yes,
          maybe: option.votes.filter((vote) => vote.response === 'MAYBE').length,
          no: option.votes.filter((vote) => vote.response === 'NO').length,
        })
      : null,
    option?.mine ? t(('party.vote.' + option.mine) as MessageKey) : null,
    party
      ? party.isHost
        ? t('mycal.yourInvite')
        : t('mycal.from', { name: party.host.displayName }) +
          (option
            ? ''
            : ' · ' + t(('party.response.' + (party.myResponse ?? 'PENDING')) as MessageKey))
      : null,
    event.kind === 'PLAN' ? t('mycal.legend.PLAN') : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <li
      className={
        'mycal-event is-' +
        event.kind.toLowerCase() +
        state +
        (event.kind === 'EPISODE' && event.seen ? ' is-seen' : '')
      }
    >
      <Link
        href={href}
        aria-label={label}
        title={label}
        draggable={movable(event)}
        onDragStart={(drag) => {
          drag.dataTransfer.effectAllowed = 'move';
          drag.dataTransfer.setData('text/plain', event.id);
          onDragStart(event);
        }}
        onDragEnd={onDragEnd}
        onContextMenu={(click) => {
          click.preventDefault();
          click.stopPropagation();
          onMenu(event, menuPoint(click));
        }}
      >
        <Icon size={12} aria-hidden="true" className="mycal-event-icon" />
        {event.at && event.kind !== 'EPISODE' && (
          <time dateTime={event.at}>{time.format(new Date(event.at))}</time>
        )}
        <span className="mycal-event-title">{media.title}</span>
        {detail && <span className="mycal-event-detail">{detail}</span>}
        {option ? (
          <span className="mycal-event-votes" aria-hidden="true">
            <Check size={10} /> {yes}
          </span>
        ) : (
          party && <Faces party={party} />
        )}
        {party && !party.isHost && (option ? !option.mine : party.myResponse === 'PENDING') && (
          <span className="mycal-event-badge">?</span>
        )}
      </Link>
    </li>
  );
}

const MAX_PER_DAY = 3;

/**
 * "My calendar": a month grid with episodes and film starts of own titles, own plans and
 * invitations. Plans move by drag and drop; right-click opens actions (answer, suggest a new
 * date, move, invite friends). Narrow screens get an agenda list of the same month.
 */
export function MyCalendar() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const actions = usePartyActions();
  const cancelParty = useCancelParty();
  const fixDate = useFixDate();
  const vote = useVote();
  const confirm = useConfirm();
  const [month, setMonth] = useState(() => todayIso().slice(0, 7));
  const grid = useMemo(() => gridOf(month), [month]);
  const key = useMemo(() => ['cal-mine', grid.from, grid.to] as const, [grid]);
  const query = useQuery({
    queryKey: key,
    enabled: !!session.user,
    queryFn: () =>
      api<CalendarMine>('/calendar/mine?' + new URLSearchParams({ from: grid.from, to: grid.to })),
  });
  const today = query.data?.today ?? todayIso();
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarMineEvent[]>();
    for (const event of query.data?.events ?? [])
      map.set(event.day, [...(map.get(event.day) ?? []), event]);
    return map;
  }, [query.data]);
  const time = useMemo(() => f.pattern({ hour: '2-digit', minute: '2-digit' }), [f]);
  const weekday = useMemo(() => f.pattern({ weekday: 'short', timeZone: 'UTC' }), [f]);
  const monthName = useMemo(
    () => f.pattern({ month: 'long', year: 'numeric', timeZone: 'UTC' }),
    [f],
  );
  const dayName = useMemo(
    () => f.pattern({ weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }),
    [f],
  );

  const [menu, setMenu] = useState<Menu | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [dragging, setDragging] = useState<CalendarMineEvent | null>(null);
  const [dropDay, setDropDay] = useState<string | null>(null);
  const [moving, setMoving] = useState<Extract<CalendarMineEvent, { kind: 'PLAN' }> | null>(null);
  const [proposing, setProposing] = useState<WatchPartyItem | null>(null);
  const [editing, setEditing] = useState<WatchPartyItem | null>(null);
  const [inviting, setInviting] = useState<{ media: MediaCard; day: string } | null>(null);
  const [picking, setPicking] = useState<{ day: string; mode: 'plan' | 'invite' } | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);

  /** Saves a plan; the calendar moves the entry right away and rolls back on errors. */
  const savePlan = useCallback(
    async (mediaId: string, at: string | null, media?: MediaCard) => {
      const previous = client.getQueryData<CalendarMine>(key);
      if (previous)
        client.setQueryData<CalendarMine>(key, {
          ...previous,
          events: at
            ? previous.events.some((event) => event.id === 'plan-' + mediaId)
              ? previous.events.map((event) =>
                  event.id === 'plan-' + mediaId && event.kind === 'PLAN'
                    ? { ...event, at, day: localInput(new Date(at)).slice(0, 10) }
                    : event,
                )
              : media
                ? [
                    ...previous.events,
                    {
                      kind: 'PLAN',
                      id: 'plan-' + mediaId,
                      at,
                      day: localInput(new Date(at)).slice(0, 10),
                      media,
                    },
                  ]
                : previous.events
            : previous.events.filter((event) => event.id !== 'plan-' + mediaId),
        });
      try {
        await api<LibraryEntry>(
          '/library/' + mediaId + '/plan',
          { method: 'PUT', body: JSON.stringify({ plannedAt: at }) },
          session.csrfToken,
        );
        toast(at ? t('mycal.planned', { date: f.dateTime(at) ?? '' }) : t('mycal.unplanned'));
      } catch (failure) {
        if (previous) client.setQueryData(key, previous);
        toast(error(failure), 'error');
      } finally {
        await Promise.all([
          client.invalidateQueries({ queryKey: ['cal-mine'] }),
          client.invalidateQueries({ queryKey: ['entry', mediaId] }),
          client.invalidateQueries({ queryKey: ['library'] }),
        ]);
      }
    },
    [client, key, session.csrfToken, toast, t, f, error],
  );
  const answer = async (party: WatchPartyItem, response: 'YES' | 'MAYBE' | 'NO') => {
    try {
      await actions.respond(party.id, { response });
      toast(t(('party.answered.' + response) as MessageKey));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
  const planOn = (media: MediaCard, day: string, at?: string | null) =>
    void savePlan(media.id, at ?? new Date(eveningOf(day)).toISOString(), media);

  const eventMenu = (event: CalendarMineEvent, at: { x: number; y: number }) => {
    const items: MenuEntry[] = [];
    if (event.kind === 'OPTION') {
      const party = event.party;
      const option = party.options.find((item) => item.id === event.optionId);
      if (party.isHost)
        items.push(
          {
            label: t('mycal.action.fix'),
            icon: Check,
            onSelect: () => void fixDate(party, event.at),
          },
          { label: t('mycal.action.edit'), icon: Pencil, onSelect: () => setEditing(party) },
        );
      else
        items.push(
          ...(['YES', 'MAYBE', 'NO'] as const).map((response) => ({
            label: t(('party.vote.' + response) as MessageKey),
            icon: response === 'YES' ? Check : response === 'MAYBE' ? CircleHelp : X,
            pressed: option?.mine === response,
            onSelect: () => void vote(party, event.optionId, response),
          })),
        );
      items.push('separator', {
        label: t('mycal.action.openParty'),
        icon: ExternalLink,
        onSelect: () => router.push('/parties#party-' + party.id),
      });
    } else if (event.kind === 'PARTY') {
      const party = event.party;
      if (party.isHost) {
        items.push(
          { label: t('mycal.action.edit'), icon: Pencil, onSelect: () => setEditing(party) },
          {
            label: t('mycal.action.cancel'),
            icon: CalendarX,
            danger: true,
            onSelect: () => void cancelParty(party),
          },
        );
      } else {
        items.push(
          ...(['YES', 'MAYBE', 'NO'] as const).map((response) => ({
            label: t(('party.answer.' + response) as MessageKey),
            icon: response === 'YES' ? Check : response === 'MAYBE' ? CircleHelp : X,
            pressed: party.myResponse === response,
            onSelect: () => void answer(party, response),
          })),
          {
            label: t('mycal.action.propose'),
            icon: CalendarPlus,
            onSelect: () => setProposing(party),
          },
        );
      }
      items.push('separator', {
        label: t('mycal.action.openParty'),
        icon: ExternalLink,
        onSelect: () => router.push('/parties#party-' + party.id),
      });
    } else {
      if (event.kind === 'PLAN') {
        items.push(
          { label: t('mycal.action.move'), icon: MoveRight, onSelect: () => setMoving(event) },
          {
            label: t('mycal.action.invite'),
            icon: PartyPopper,
            onSelect: () => setInviting({ media: event.media, day: event.day }),
          },
          {
            label: t('mycal.action.unplan'),
            icon: CalendarX,
            danger: true,
            onSelect: () => void savePlan(event.media.id, null),
          },
        );
      } else {
        items.push(
          {
            label: t('mycal.action.planThis'),
            icon: CalendarClock,
            onSelect: () => planOn(event.media, event.day, event.at),
          },
          {
            label: t('mycal.action.invite'),
            icon: PartyPopper,
            onSelect: () => setInviting({ media: event.media, day: event.day }),
          },
        );
      }
      items.push('separator', {
        label: t('mycal.action.open'),
        icon: ExternalLink,
        onSelect: () => router.push(mediaHref(event.media)),
      });
    }
    const title = (partyOf(event)?.media ?? (event as { media: MediaCard }).media).title;
    setMenu({ ...at, label: title, items });
  };
  const dayMenu = (day: string, at: { x: number; y: number }) =>
    setMenu({
      ...at,
      label: dayName.format(new Date(day + 'T00:00:00Z')),
      items: [
        {
          label: t('mycal.action.planHere'),
          icon: CalendarClock,
          onSelect: () => setPicking({ day, mode: 'plan' }),
        },
        {
          label: t('mycal.action.inviteHere'),
          icon: PartyPopper,
          onSelect: () => setPicking({ day, mode: 'invite' }),
        },
      ],
    });
  /**
   * Dropping an invitation asks first: the host moves it for everyone (guests are notified), a
   * guest suggests the new day to the host.
   */
  const moveParty = async (party: WatchPartyItem, at: string) => {
    const date = f.dateTime(at) ?? '';
    const host = party.isHost;
    const ok = await confirm({
      message: host
        ? t('mycal.moveQuestion', { date })
        : t('mycal.proposeQuestion', { date, name: party.host.displayName }),
      action: t(host ? 'mycal.moveAction' : 'mycal.proposeAction'),
    });
    if (!ok) return;
    try {
      if (host) await actions.update(party.id, { startsAt: at });
      else await actions.respond(party.id, { proposedAt: at });
      toast(t(host ? 'mycal.partyMoved' : 'party.proposed'));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
  /** Plans may go anywhere; invitations only to today or later. */
  const accepts = (day: string) =>
    !!dragging && (dragging.kind === 'PLAN' || (dragging.kind === 'PARTY' && day >= today));
  const drop = (day: string) => {
    setDropDay(null);
    const event = dragging;
    setDragging(null);
    if (!event || event.day === day || !accepts(day)) return;
    if (event.kind === 'PLAN') void savePlan(event.media.id, sameTimeOn(event.at, day));
    else if (event.kind === 'PARTY') void moveParty(event.party, sameTimeOn(event.at, day));
  };

  const chip = (event: CalendarMineEvent) => (
    <EventChip
      key={event.id}
      event={event}
      time={time}
      onMenu={eventMenu}
      onDragStart={setDragging}
      onDragEnd={() => {
        setDragging(null);
        setDropDay(null);
      }}
    />
  );
  const weekdays = gridOf('2024-01').days.slice(0, 7);
  const agenda = grid.days.filter((day) => day.startsWith(month) && byDay.has(day));
  const undated = query.data?.undated ?? [];

  return (
    <section className="mycal" aria-labelledby="mycal-title">
      <div className="calendar-section-head">
        <div>
          <h2 id="mycal-title">{t('mycal.title')}</h2>
          <p className="muted small">{t('mycal.intro')}</p>
        </div>
        <div className="mycal-nav">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('mycal.prev')}
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft size={17} />
          </Button>
          <strong className="mycal-month" aria-live="polite">
            {monthName.format(new Date(month + '-01T00:00:00Z'))}
          </strong>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('mycal.next')}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={17} />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={month === today.slice(0, 7)}
            onClick={() => setMonth(today.slice(0, 7))}
          >
            {t('mycal.today')}
          </Button>
        </div>
      </div>
      <ul className="mycal-legend" aria-label={t('mycal.legend')}>
        {(['EPISODE', 'RELEASE', 'PLAN', 'PARTY', 'OPTION'] as const).map((kind) => {
          const Icon = kindIcon[kind];
          return (
            <li key={kind} className={'is-' + kind.toLowerCase()}>
              <Icon size={12} aria-hidden="true" /> {t(('mycal.legend.' + kind) as MessageKey)}
            </li>
          );
        })}
      </ul>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <div
            className={'mycal-grid' + (query.isPending ? ' is-loading' : '')}
            role="grid"
            aria-label={monthName.format(new Date(month + '-01T00:00:00Z'))}
            aria-busy={query.isPending || undefined}
          >
            <div className="mycal-row mycal-head" role="row">
              {weekdays.map((day) => (
                <span key={day} role="columnheader">
                  {weekday.format(new Date(day + 'T00:00:00Z'))}
                </span>
              ))}
            </div>
            {Array.from({ length: grid.days.length / 7 }, (_, week) => (
              <div key={week} className="mycal-row" role="row">
                {grid.days.slice(week * 7, week * 7 + 7).map((day) => {
                  const events = byDay.get(day) ?? [];
                  const shown =
                    events.length > MAX_PER_DAY + 1 ? events.slice(0, MAX_PER_DAY) : events;
                  return (
                    <div
                      key={day}
                      role="gridcell"
                      data-day={day}
                      aria-label={dayName.format(new Date(day + 'T00:00:00Z'))}
                      className={
                        'mycal-day' +
                        (day.startsWith(month) ? '' : ' is-outside') +
                        (day === today ? ' is-today' : '') +
                        (day < today ? ' is-past' : '') +
                        (dropDay === day ? ' is-drop' : '')
                      }
                      onContextMenu={(click) => {
                        click.preventDefault();
                        dayMenu(day, menuPoint(click));
                      }}
                      onDragOver={(over) => {
                        if (!accepts(day)) return;
                        over.preventDefault();
                        over.dataTransfer.dropEffect = 'move';
                        if (dropDay !== day) setDropDay(day);
                      }}
                      onDragLeave={(leave) => {
                        if (!leave.currentTarget.contains(leave.relatedTarget as Node))
                          setDropDay((current) => (current === day ? null : current));
                      }}
                      onDrop={(dropped) => {
                        dropped.preventDefault();
                        drop(day);
                      }}
                    >
                      <div className="mycal-day-head">
                        <span className="mycal-day-number">{Number(day.slice(8))}</span>
                        <button
                          type="button"
                          className="mycal-day-add"
                          aria-label={t('mycal.addOn', {
                            date: dayName.format(new Date(day + 'T00:00:00Z')),
                          })}
                          onClick={(click) => {
                            const box = click.currentTarget.getBoundingClientRect();
                            dayMenu(day, { x: box.left, y: box.bottom + 4 });
                          }}
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                      {events.length > 0 && <ul>{shown.map(chip)}</ul>}
                      {shown.length < events.length && (
                        <button
                          type="button"
                          className="mycal-more"
                          onClick={() => setOpenDay(day)}
                        >
                          {t('mycal.more', { count: events.length - shown.length })}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="mycal-agenda">
            {query.isPending ? (
              <div className="skeleton skeleton-block" />
            ) : agenda.length ? (
              <ol>
                {agenda.map((day) => (
                  <li key={day} className={day === today ? 'is-today' : undefined}>
                    <h3>{dayName.format(new Date(day + 'T00:00:00Z'))}</h3>
                    <ul>{byDay.get(day)!.map(chip)}</ul>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted small">{t('mycal.emptyMonth')}</p>
            )}
          </div>
        </>
      )}
      {undated.length > 0 && (
        <section className="mycal-undated" aria-labelledby="mycal-undated-title">
          <h3 id="mycal-undated-title">
            <CalendarPlus size={15} aria-hidden="true" /> {t('mycal.undated')}
          </h3>
          <p className="muted small">{t('mycal.undatedHint')}</p>
          <ul className="party-list">
            {undated.map((party) => (
              <PartyCard key={party.id} party={party} />
            ))}
          </ul>
        </section>
      )}

      {menu && <ContextMenu menu={menu} onClose={closeMenu} />}
      <Dialog
        open={!!openDay}
        onOpenChange={(open) => !open && setOpenDay(null)}
        title={openDay ? dayName.format(new Date(openDay + 'T00:00:00Z')) : ''}
        size="sm"
        closeLabel={t('common.close')}
      >
        <ul className="mycal-day-list">{openDay && (byDay.get(openDay) ?? []).map(chip)}</ul>
      </Dialog>
      <MoveDialog
        event={moving}
        onOpenChange={(open) => !open && setMoving(null)}
        onSave={(mediaId, at) => savePlan(mediaId, at)}
      />
      {proposing && (
        <ProposeDialog
          party={proposing}
          open
          onOpenChange={(open) => !open && setProposing(null)}
        />
      )}
      {editing && (
        <PartyEditDialog party={editing} open onOpenChange={(open) => !open && setEditing(null)} />
      )}
      {inviting && (
        <PartyDialog
          media={inviting.media}
          day={inviting.day}
          open
          onOpenChange={(open) => !open && setInviting(null)}
        />
      )}
      <PickTitleDialog
        open={!!picking}
        onOpenChange={(open) => !open && setPicking(null)}
        title={
          picking
            ? t(picking.mode === 'plan' ? 'mycal.pickTitle' : 'mycal.pickInvite', {
                date: dayName.format(new Date(picking.day + 'T00:00:00Z')),
              })
            : ''
        }
        onPick={(media) => {
          const target = picking;
          setPicking(null);
          if (!target) return;
          if (target.mode === 'plan') planOn(media, target.day);
          else setInviting({ media, day: target.day });
        }}
      />
    </section>
  );
}
