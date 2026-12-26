'use client';
import Link from 'next/link';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AtSign,
  Ban,
  BadgeCheck,
  Bell,
  Check,
  CheckCheck,
  CornerDownRight,
  MessageSquare,
  Settings2,
  Trash2,
  Tv,
  GitPullRequestArrow,
  Layers,
  ListOrdered,
  ListPlus,
  CalendarClock,
  DoorOpen,
  PartyPopper,
  Send,
  SmilePlus,
  UserCheck,
  UserPlus,
  Users,
  UsersRound,
  X,
  Route,
  Clapperboard,
} from 'lucide-react';
import { Button, Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import {
  appOnlyNotificationTypes,
  notificationTypes,
  type FriendItem,
  type NotificationCount,
  type NotificationItem,
  type NotificationPage,
  type NotificationPreferences,
  type NotificationSettings,
  type NotificationType,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useActions } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from './providers';
import { useLiveNotices } from './live-notices';
import { Avatar, PosterImage } from '../shared/media/media';
import { ProviderLogo } from '../planning/streaming';
import { usePartyTitle } from '../parties/party-season';
import { useToast } from '../shared/feedback/toast';
import { DigestControls } from '../account/daily-digest';
import { isOfficialSlug } from '../../lib/community';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from '../shared/feedback/states';
import { useConfirm } from '../shared/feedback/confirm';
import { mediaHref } from '../../lib/links';
import { viewingDateText } from '../library/editor/watch-label';

/* ---------- data ---------- */

export function useNotificationCount() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['notification-count', session.user?.id ?? null],
    enabled: !!session.user,
    staleTime: 20_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: () => api<NotificationCount>('/me/notifications/count'),
  });
}
function useNotificationFeed(enabled = true) {
  const { session } = useSession();
  return useInfiniteQuery({
    queryKey: ['notifications', session.user?.id ?? null],
    enabled: enabled && !!session.user,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<NotificationPage>(
        '/me/notifications' + (pageParam ? '?before=' + encodeURIComponent(pageParam) : ''),
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
}
function useFriendRequests(enabled = true) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['friends', session.user?.id ?? null],
    enabled: enabled && !!session.user,
    queryFn: () => api<{ items: FriendItem[] }>('/me/friends'),
  });
}
/**
 * Marks what was shown as read without refetching the list right away, so new items keep their
 * highlight while they are on screen; only the counter updates.
 */
function useMarkSeen() {
  const { session } = useSession();
  const client = useQueryClient();
  const csrf = session.csrfToken;
  return useCallback(
    (ids: string[]) => {
      if (!ids.length || !csrf) return;
      void api<void>(
        '/me/notifications/read',
        { method: 'POST', body: JSON.stringify({ ids: ids.slice(0, 100) }) },
        csrf,
      ).then(() => client.invalidateQueries({ queryKey: ['notification-count'] }));
    },
    [client, csrf],
  );
}

const typeIcon: Record<NotificationType, typeof Bell> = {
  FRIEND_REQUEST: UserPlus,
  FRIEND_ACCEPTED: Users,
  FOLLOW: UserCheck,
  POST_REPLY: MessageSquare,
  COMMENT_REPLY: CornerDownRight,
  MENTION: AtSign,
  NOW_STREAMING: Tv,
  SEASON_COMPLETE: Layers,
  DAILY_EPISODES: CalendarClock,
  ACTIVITY_REACTION: SmilePlus,
  COMMUNITY_REQUEST: DoorOpen,
  COMMUNITY_ACCEPTED: Users,
  SHARED: Send,
  WATCH_PARTY: PartyPopper,
  BOOK_PROPOSAL: GitPullRequestArrow,
  COMMUNITY_BAN: Ban,
  WATCH_CIRCLE: UsersRound,
  WATCH_TAG: Clapperboard,
  SHARED_LIST: ListPlus,
  VERIFICATION: BadgeCheck,
  ROUTE_PROPOSAL: Route,
  LIST_PROPOSAL: ListOrdered,
};

/* ---------- one notification ---------- */

function useFriendAnswer() {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const answer = (user: { username: string; displayName: string }, accept: boolean) => {
    setBusy(user.username);
    void actions
      .friendship(user.username, accept ? 'accept' : 'remove')
      .then(() =>
        toast(
          accept ? t('notif.acceptedToast', { name: user.displayName }) : t('notif.declinedToast'),
        ),
      )
      .catch((failure: unknown) => toast(error(failure), 'error'))
      .finally(() => setBusy(null));
  };
  return { busy, answer };
}

/**
 * A friend noted the person on a film viewing: take it over into the own diary with the same
 * date. Nothing is written into the person's diary before they choose to.
 */
function JoinWatch({ item }: { item: NotificationItem }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const watch = item.watch;
  if (!watch) return null;
  if (watch.joined)
    return (
      <span className="notif-state is-done">
        <Check size={13} aria-hidden="true" /> {t('notif.watchJoined')}
      </span>
    );
  if (!watch.joinable) return null;
  return (
    <div className="notif-actions">
      <Button
        size="sm"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void actions
            .joinWatch(watch.id)
            .then(async () => {
              toast(t('notif.watchJoinedToast', { title: item.media?.title ?? '' }));
              await client.invalidateQueries({ queryKey: ['notifications'] });
            })
            .catch((failure: unknown) => toast(error(failure), 'error'))
            .finally(() => setBusy(false));
        }}
      >
        <Check size={15} /> {t('notif.watchJoin')}
      </Button>
    </div>
  );
}

/** Removes one notification from every loaded page right away; the server call follows. */
function DeleteNotification({ item }: { item: NotificationItem }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const client = useQueryClient();
  const toast = useToast();
  const remove = () => {
    client.setQueriesData<InfiniteData<NotificationPage>>(
      { queryKey: ['notifications'] },
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.filter((entry) => entry.id !== item.id),
          })),
        },
    );
    void actions.deleteNotifications([item.id]).catch((failure: unknown) => {
      toast(error(failure), 'error');
      void client.invalidateQueries({ queryKey: ['notifications'] });
    });
  };
  return (
    <button
      type="button"
      className="icon-button small notif-delete"
      aria-label={t('notif.delete')}
      data-tip={t('notif.delete')}
      onClick={remove}
    >
      <X size={15} />
    </button>
  );
}

function NotificationRow({
  item,
  onNavigate,
  requestsAbove = false,
}: {
  item: NotificationItem;
  onNavigate?: () => void;
  /** The bell panel answers open requests in its own section above the list. */
  requestsAbove?: boolean;
}) {
  const { t, tp, f } = useI18n();
  const partyTitle = usePartyTitle();
  const { busy, answer } = useFriendAnswer();
  const Icon = typeIcon[item.type];
  if (!item.actor) return <SystemNotice item={item} onNavigate={onNavigate} />;
  const actor = item.actor;
  const href = '/u/' + actor.username;
  return (
    <li className={'notif' + (item.read ? '' : ' is-unread')}>
      <Link
        href={href}
        className="notif-avatar"
        onClick={onNavigate}
        tabIndex={-1}
        aria-hidden="true"
      >
        <Avatar name={actor.displayName} src={actor.avatarUrl} />
        <span className={'notif-type type-' + item.type.toLowerCase()}>
          <Icon size={11} strokeWidth={2.6} />
        </span>
      </Link>
      <div className="notif-body">
        <p>
          <Link href={href} onClick={onNavigate}>
            <strong>{actor.displayName}</strong>
          </Link>{' '}
          {item.circle
            ? t(('notif.circle.' + item.circle.event) as MessageKey)
            : item.list
              ? t(('notif.list.' + item.list.event) as MessageKey)
              : item.route
                ? t(('notif.route.' + item.route.event) as MessageKey)
                : item.publishedList
                  ? t(('notif.publishedList.' + item.publishedList.event) as MessageKey)
                  : item.proposal
                    ? t(('notif.proposal.' + item.proposal.event) as MessageKey)
                    : item.party
                      ? t(
                          ('notif.party.' +
                            (item.party.event === 'RESPONSE'
                              ? 'RESPONSE_' + (item.party.response ?? 'YES')
                              : item.party.event)) as MessageKey,
                        )
                      : item.shared
                        ? t(('notif.shared.' + item.shared.kind) as MessageKey)
                        : item.type === 'ACTIVITY_REACTION'
                          ? item.reactions && item.reactions > 1
                            ? tp('notif.reactedMany', item.reactions - 1, {
                                title: item.media?.title ?? '',
                              })
                            : t('notif.reacted', { title: item.media?.title ?? '' })
                          : item.community
                            ? t(('notif.' + item.type) as MessageKey, {
                                community: 'c/' + item.community.slug,
                              })
                            : t(('notif.' + item.type) as MessageKey)}
        </p>
        {item.party && item.media && (
          <Link
            href={'/parties#party-' + item.party.id}
            className="notif-target notif-shared"
            onClick={onNavigate}
          >
            <span className="notif-shared-poster" aria-hidden="true">
              <PosterImage
                path={item.media.posterPath}
                title={item.media.title}
                type={item.media.type}
                size="w92"
              />
            </span>
            <span>
              <strong>{partyTitle(item.media.title, item.party.season)}</strong>
              <small>
                {item.party.event === 'PROPOSAL' && item.party.proposedAt
                  ? t('notif.party.proposedDate', { date: f.dateTime(item.party.proposedAt) ?? '' })
                  : item.party.startsAt
                    ? f.dateTime(item.party.startsAt)
                    : t('party.noDate')}
              </small>
            </span>
          </Link>
        )}
        {item.watch && item.media && (
          <Link
            href={mediaHref(item.media)}
            className="notif-target notif-shared"
            onClick={onNavigate}
          >
            <span className="notif-shared-poster" aria-hidden="true">
              <PosterImage
                path={item.media.posterPath}
                title={item.media.title}
                type={item.media.type}
                size="w92"
              />
            </span>
            <span>
              <strong>{item.media.title}</strong>
              <small>
                {item.watch.backfill ? t('wdate.unknown') : viewingDateText(item.watch, f)}
              </small>
            </span>
          </Link>
        )}
        {item.watch && <JoinWatch item={item} />}
        {item.circle && (
          <Link
            href={item.circle.event === 'INVITE' ? '/circles' : '/circles/' + item.circle.id}
            className="notif-target"
            onClick={onNavigate}
          >
            {item.circle.name}
          </Link>
        )}
        {item.list && (
          <Link
            href={'/library?list=' + item.list.id}
            className="notif-target"
            onClick={onNavigate}
          >
            {item.list.name}
          </Link>
        )}
        {item.publishedList && (
          <Link
            href={
              ['PUBLISHED', 'PROMOTED'].includes(item.publishedList.event) &&
              item.publishedList.listId
                ? '/lists/' + item.publishedList.listId
                : '/lists/proposals/' + item.publishedList.proposalId
            }
            className="notif-target"
            onClick={onNavigate}
          >
            {item.publishedList.title}
          </Link>
        )}
        {item.route && (
          <Link href={'/routes/' + item.route.id} className="notif-target" onClick={onNavigate}>
            {item.route.title}
          </Link>
        )}
        {item.proposal && (
          <Link
            href={'/books/proposals/' + item.proposal.id}
            className="notif-target"
            onClick={onNavigate}
          >
            {item.proposal.title}
          </Link>
        )}
        {item.shared && (
          <Link href={item.shared.href} className="notif-target notif-shared" onClick={onNavigate}>
            {item.shared.kind === 'media' && item.media && (
              <span className="notif-shared-poster" aria-hidden="true">
                <PosterImage
                  path={item.media.posterPath}
                  title={item.media.title}
                  type={item.media.type}
                  size="w92"
                />
              </span>
            )}
            <span>
              <strong>
                {item.shared.kind === 'community' &&
                isOfficialSlug(item.shared.href.split('/').pop() ?? '')
                  ? t(('forum.sys.' + item.shared.href.split('/').pop() + '.name') as MessageKey)
                  : item.shared.title}
              </strong>
              {item.shared.message && <q>{item.shared.message}</q>}
            </span>
          </Link>
        )}
        {item.type === 'ACTIVITY_REACTION' && item.media && (
          <Link href={mediaHref(item.media)} className="notif-target" onClick={onNavigate}>
            {item.media.title}
          </Link>
        )}
        {item.community && (
          <Link
            href={
              '/community/c/' +
              item.community.slug +
              (item.type === 'COMMUNITY_REQUEST' ? '?manage=requests' : '')
            }
            className="notif-target"
            onClick={onNavigate}
          >
            {item.type === 'COMMUNITY_REQUEST'
              ? t('notif.reviewRequests')
              : isOfficialSlug(item.community.slug)
                ? t(('forum.sys.' + item.community.slug + '.name') as MessageKey)
                : item.community.name}
          </Link>
        )}
        {item.target && (
          <Link
            href={
              '/community/c/' +
              item.target.community +
              '/' +
              item.target.postId +
              (item.target.commentId ? '?comment=' + item.target.commentId : '')
            }
            className={'notif-target' + (item.target.withheld ? ' is-withheld' : '')}
            onClick={onNavigate}
          >
            {item.target.withheld ? t('spoiler.hiddenThread') : item.target.title}
          </Link>
        )}
        <time dateTime={item.createdAt}>{f.relative(item.createdAt)}</time>
        {item.request === 'PENDING' && requestsAbove && (
          <span className="notif-state">{t('notif.requestsPendingAbove')}</span>
        )}
        {item.request === 'PENDING' && !requestsAbove && (
          <div className="notif-actions">
            <Button size="sm" disabled={busy !== null} onClick={() => answer(actor, true)}>
              <Check size={15} /> {t('notif.accept')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy !== null}
              onClick={() => answer(actor, false)}
            >
              {t('notif.decline')}
            </Button>
          </div>
        )}
        {item.request === 'ACCEPTED' && (
          <span className="notif-state is-done">
            <Check size={13} aria-hidden="true" /> {t('notif.accepted')}
          </span>
        )}
        {item.request === 'CLOSED' && <span className="notif-state">{t('notif.closed')}</span>}
      </div>
      <div className="notif-side">
        {!item.read && <span className="notif-dot" role="img" aria-label={t('notif.unread')} />}
        <DeleteNotification item={item} />
      </div>
    </li>
  );
}

/** System notice without a person, e.g. a tracked title newly in an own subscription. */
function SystemNotice({ item, onNavigate }: { item: NotificationItem; onNavigate?: () => void }) {
  const { t, tp, f } = useI18n();
  const partyTitle = usePartyTitle();
  const Icon = typeIcon[item.type];
  const communityName = item.community
    ? isOfficialSlug(item.community.slug)
      ? t(('forum.sys.' + item.community.slug + '.name') as MessageKey)
      : item.community.name
    : '';
  const href = item.verification
    ? '/verification'
    : item.proposal
      ? '/books/proposals/' + item.proposal.id
      : item.ban && item.community
        ? '/community/c/' + item.community.slug
        : item.party
          ? '/parties#party-' + item.party.id
          : item.digest
            ? '/calendar'
            : item.media
              ? mediaHref(item.media)
              : '/notifications';
  // Daily reminders name their day: "today" only while it is still that day.
  const sameDay =
    item.digest &&
    f.pattern({ dateStyle: 'short' }).format(new Date(item.createdAt)) ===
      f.pattern({ dateStyle: 'short' }).format(new Date());
  return (
    <li className={'notif is-system' + (item.read ? '' : ' is-unread')}>
      <Link
        href={href}
        className="notif-avatar notif-poster"
        onClick={onNavigate}
        tabIndex={-1}
        aria-hidden="true"
      >
        {item.media && (
          <PosterImage
            path={item.media.posterPath}
            title={item.media.title}
            type={item.media.type}
            size="w92"
          />
        )}
        <span className={'notif-type type-' + item.type.toLowerCase()}>
          <Icon size={11} strokeWidth={2.6} />
        </span>
      </Link>
      <div className="notif-body">
        <p>
          <Link href={href} onClick={onNavigate}>
            {item.verification
              ? t(('notif.verification.' + item.verification.event) as MessageKey)
              : item.ban
                ? item.ban.event === 'LIFTED'
                  ? t('notif.ban.LIFTED', { community: communityName })
                  : item.ban.until
                    ? t('notif.ban.BANNED', {
                        community: communityName,
                        date: f.dateTime(item.ban.until) ?? '',
                      })
                    : t('notif.ban.PERMANENT', { community: communityName })
                : item.proposal
                  ? t('notif.typeBOOK_PROPOSAL') + ' – ' + item.proposal.title
                  : item.party?.guestName && item.media
                    ? t(
                        ('notif.partyGuest.' +
                          (item.party.event === 'RESPONSE'
                            ? 'RESPONSE_' + (item.party.response ?? 'YES')
                            : item.party.event)) as MessageKey,
                        {
                          name: item.party.guestName,
                          title: partyTitle(item.media.title, item.party.season),
                        },
                      )
                    : item.party && item.media
                      ? t('notif.party.REMINDER', {
                          title: partyTitle(item.media.title, item.party.season),
                        })
                      : item.digest
                        ? sameDay
                          ? tp('digest.noticeToday', item.digest.episodes)
                          : tp('digest.noticeDay', item.digest.episodes, {
                              date: f
                                .pattern({ day: 'numeric', month: 'long' })
                                .format(new Date(item.createdAt)),
                            })
                        : item.media && item.provider
                          ? t('notif.nowStreaming', {
                              title: item.media.title,
                              provider: item.provider.name,
                            })
                          : item.media && item.season !== null
                            ? t('notif.seasonComplete', {
                                title: item.media.title,
                                season: item.season,
                              })
                            : t(('notif.type' + item.type) as MessageKey)}
          </Link>
        </p>
        {item.ban?.reason && (
          <span className="notif-digest">{t('notif.ban.reason', { reason: item.ban.reason })}</span>
        )}
        {item.digest && item.media && (
          <span className="notif-digest">
            {item.digest.series > 1
              ? tp('digest.noticeMore', item.digest.series - 1, { title: item.media.title })
              : item.media.title}
          </span>
        )}
        {item.party?.event === 'PROPOSAL' && item.party.proposedAt ? (
          <span className="notif-digest">
            {t('notif.party.proposedDate', { date: f.dateTime(item.party.proposedAt) ?? '' })}
          </span>
        ) : (
          item.party?.startsAt && (
            <span className="notif-digest">{f.dateTime(item.party.startsAt)}</span>
          )
        )}
        {item.provider && (
          <span className="notif-provider">
            <ProviderLogo provider={item.provider} size={20} />
            {item.provider.name}
          </span>
        )}
        <time dateTime={item.createdAt}>{f.relative(item.createdAt)}</time>
      </div>
      <div className="notif-side">
        {!item.read && <span className="notif-dot" role="img" aria-label={t('notif.unread')} />}
        <DeleteNotification item={item} />
      </div>
    </li>
  );
}

/* ---------- bell in the top bar ---------- */

export function NotificationBell() {
  const { t, tp } = useI18n();
  const count = useNotificationCount();
  useLiveNotices();
  const [open, setOpen] = useState(false);
  const feed = useNotificationFeed(open);
  const friendRequests = useFriendRequests(open && (count.data?.requests ?? 0) > 0);
  const { busy, answer } = useFriendAnswer();
  const client = useQueryClient();
  const markSeen = useMarkSeen();
  const actions = useActions();
  const seen = useRef(false);
  const unread = count.data?.unread ?? 0;
  const requests = count.data?.requests ?? 0;
  const badge = unread || requests;
  const items = feed.data?.pages[0]?.items.slice(0, 8) ?? [];
  const incoming = friendRequests.data?.items.filter((item) => item.state === 'INCOMING') ?? [];
  // Opening the panel counts as seeing what it shows.
  useEffect(() => {
    if (!open || seen.current || !feed.data) return;
    seen.current = true;
    markSeen(items.filter((item) => !item.read).map((item) => item.id));
  }, [open, feed.data, items, markSeen]);
  const change = (next: boolean) => {
    setOpen(next);
    if (!next) {
      seen.current = false;
      void client.invalidateQueries({ queryKey: ['notifications'] });
    }
  };
  const close = () => change(false);
  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={'icon-button notif-bell' + (badge ? ' has-badge' : '')}
          aria-label={
            t('notif.open') + (unread ? ' – ' + t('notif.unreadCount', { count: unread }) : '')
          }
        >
          <Bell size={18} />
          {badge > 0 && (
            <span key={badge} className="notif-badge" aria-hidden="true">
              {badge > 99 ? '99+' : badge}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          align="end"
          sideOffset={10}
          collisionPadding={12}
          className="notif-panel"
          aria-label={t('notif.title')}
        >
          <header className="notif-panel-head">
            <h2>{t('notif.title')}</h2>
            <div>
              {unread > 0 && (
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={t('notif.markAll')}
                  data-tip={t('notif.markAll')}
                  onClick={() => void actions.markNotificationsRead()}
                >
                  <CheckCheck size={17} />
                </button>
              )}
              <Link
                href="/settings?section=notifications"
                className="icon-button small"
                aria-label={t('notif.settings')}
                data-tip={t('notif.settings')}
                onClick={close}
              >
                <Settings2 size={17} />
              </Link>
            </div>
          </header>
          {requests > 0 && (
            <section className="notif-requests" aria-labelledby="notif-requests-title">
              <header className="notif-requests-head">
                <span className="notif-requests-icon" aria-hidden="true">
                  <UserPlus size={16} />
                </span>
                <span>
                  <strong id="notif-requests-title">{t('notif.requestsTitle')}</strong>
                  <span>{tp('notif.requestsPending', requests)}</span>
                </span>
                <Link href="/notifications" className="notif-requests-cta" onClick={close}>
                  {t('notif.requestsManage')}
                </Link>
              </header>
              {incoming.length > 0 && (
                <ul className="notif-request-list">
                  {incoming.slice(0, 3).map(({ user }) => (
                    <li key={user.username}>
                      <Link href={'/u/' + user.username} className="request-user" onClick={close}>
                        <Avatar name={user.displayName} src={user.avatarUrl} />
                        <span>
                          <strong>{user.displayName}</strong>
                          <span>@{user.username}</span>
                        </span>
                      </Link>
                      <div className="notif-actions">
                        <Button
                          size="sm"
                          disabled={busy !== null}
                          aria-label={t('notif.accept') + ': ' + user.displayName}
                          onClick={() => answer(user, true)}
                        >
                          <Check size={15} /> {t('notif.accept')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null}
                          aria-label={t('notif.decline') + ': ' + user.displayName}
                          onClick={() => answer(user, false)}
                        >
                          {t('notif.decline')}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {incoming.length > 3 && (
                <Link href="/notifications" className="notif-requests-more" onClick={close}>
                  {tp('notif.requestsMore', incoming.length - 3)}
                </Link>
              )}
            </section>
          )}
          <div className="notif-scroll">
            {feed.error ? (
              <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
            ) : !feed.data ? (
              <div className="notif-skeleton" aria-hidden="true">
                {[0, 1, 2].map((index) => (
                  <span key={index} className="skeleton" />
                ))}
              </div>
            ) : items.length ? (
              <ul className="notif-list">
                {items.map((item) => (
                  <NotificationRow
                    key={item.id}
                    item={item}
                    onNavigate={close}
                    requestsAbove={incoming.length > 0}
                  />
                ))}
              </ul>
            ) : (
              <div className="notif-empty">
                <Bell size={22} aria-hidden="true" />
                <strong>{t('notif.empty')}</strong>
                <span>{t('notif.emptyText')}</span>
              </div>
            )}
          </div>
          <Link href="/notifications" className="notif-panel-foot" onClick={close}>
            {t('notif.showAll')}
          </Link>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

/* ---------- full page ---------- */

function FriendRequests() {
  const { t } = useI18n();
  const query = useFriendRequests();
  const { busy, answer } = useFriendAnswer();
  const { error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const incoming = query.data?.items.filter((item) => item.state === 'INCOMING') ?? [];
  const outgoing = query.data?.items.filter((item) => item.state === 'OUTGOING') ?? [];
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <section className="panel notif-section" aria-labelledby="requests-title">
      <div className="panel-head">
        <h2 id="requests-title">
          {t('notif.requestsTitle')}{' '}
          {incoming.length > 0 && <span className="count">{incoming.length}</span>}
        </h2>
      </div>
      <p className="muted small notif-explain">{t('friends.explain')}</p>
      {!query.data ? (
        <div className="skeleton skeleton-block" />
      ) : incoming.length ? (
        <ul className="request-list">
          {incoming.map(({ user }) => (
            <li key={user.username}>
              <Link href={'/u/' + user.username} className="request-user">
                <Avatar name={user.displayName} src={user.avatarUrl} />
                <span>
                  <strong>{user.displayName}</strong>
                  <span>@{user.username}</span>
                </span>
              </Link>
              <div className="notif-actions">
                <Button size="sm" disabled={busy !== null} onClick={() => answer(user, true)}>
                  <Check size={15} /> {t('notif.accept')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => answer(user, false)}
                >
                  {t('notif.decline')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('notif.requestsEmpty')}</p>
      )}
      {outgoing.length > 0 && (
        <>
          <h3 className="notif-subhead">{t('notif.sentTitle')}</h3>
          <ul className="request-list is-sent">
            {outgoing.map(({ user }) => (
              <li key={user.username}>
                <Link href={'/u/' + user.username} className="request-user">
                  <Avatar name={user.displayName} src={user.avatarUrl} />
                  <span>
                    <strong>{user.displayName}</strong>
                    <span>{t('notif.sentHint')}</span>
                  </span>
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() =>
                    void actions
                      .friendship(user.username, 'remove')
                      .then(() => toast(t('notif.withdrawnToast')))
                      .catch((failure: unknown) => toast(error(failure), 'error'))
                  }
                >
                  {t('notif.withdraw')}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function NotificationHistory() {
  const { t } = useI18n();
  const feed = useNotificationFeed();
  const markSeen = useMarkSeen();
  const marked = useRef(new Set<string>());
  const items = feed.data?.pages.flatMap((page) => page.items) ?? [];
  // Visiting the page reads everything loaded so far.
  useEffect(() => {
    const fresh = items.filter((item) => !item.read && !marked.current.has(item.id));
    if (!fresh.length) return;
    fresh.forEach((item) => marked.current.add(item.id));
    markSeen(fresh.map((item) => item.id));
  }, [items, markSeen]);
  return (
    <section className="panel notif-section" aria-labelledby="history-title">
      <div className="panel-head">
        <h2 id="history-title">{t('notif.allTitle')}</h2>
      </div>
      {feed.error ? (
        <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
      ) : !feed.data ? (
        <div className="skeleton skeleton-block" />
      ) : items.length ? (
        <>
          <ul className="notif-list is-page">
            {items.map((item) => (
              <NotificationRow key={item.id} item={item} />
            ))}
          </ul>
          {feed.hasNextPage && (
            <div className="notif-more">
              <Button
                variant="secondary"
                size="sm"
                disabled={feed.isFetchingNextPage}
                onClick={() => void feed.fetchNextPage()}
              >
                {t('notif.loadMore')}
              </Button>
            </div>
          )}
        </>
      ) : (
        <EmptyState icon={Bell} title={t('notif.empty')} compact>
          <p>{t('notif.emptyText')}</p>
        </EmptyState>
      )}
    </section>
  );
}

export function NotificationsPage() {
  const { t, error } = useI18n();
  const { session, loading } = useSession();
  const actions = useActions();
  const count = useNotificationCount();
  const feed = useNotificationFeed();
  const confirm = useConfirm();
  const toast = useToast();
  const hasItems = !!feed.data?.pages[0]?.items.length;
  async function deleteAll() {
    if (!(await confirm({ message: t('notif.deleteAllQuestion'), action: t('notif.deleteAll') })))
      return;
    await actions
      .deleteNotifications()
      .then(() => toast(t('notif.deletedAll')))
      .catch((failure: unknown) => toast(error(failure), 'error'));
  }
  if (loading)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" />
      </div>
    );
  if (!session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('notif.title')}
          text={t('notif.pageDescription')}
          returnTo="/notifications"
        />
      </div>
    );
  return (
    <div className="container page notif-page">
      <PageHeader
        title={t('notif.title')}
        description={t('notif.pageDescription')}
        actions={
          <div className="button-row">
            {(count.data?.unread ?? 0) > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void actions.markNotificationsRead()}
              >
                <CheckCheck size={15} /> {t('notif.markAll')}
              </Button>
            )}
            {hasItems && (
              <Button variant="danger" size="sm" onClick={() => void deleteAll()}>
                <Trash2 size={15} /> {t('notif.deleteAll')}
              </Button>
            )}
            <Button asChild variant="ghost" size="sm">
              <Link href="/settings?section=notifications">
                <Settings2 size={15} /> {t('notif.settings')}
              </Link>
            </Button>
          </div>
        }
      />
      <div className="notif-layout">
        <FriendRequests />
        <NotificationHistory />
      </div>
    </div>
  );
}

/* ---------- settings ---------- */

export function NotificationSettingsSection() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const client = useQueryClient();
  const key = ['notification-settings', session.user?.id ?? null];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<NotificationPreferences>('/me/notifications/settings'),
  });
  const [busy, setBusy] = useState(false);
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data;
  const mailUsable = !!data?.mailAvailable && !!data.email;
  const toggle = (type: NotificationType, channel: 'app' | 'email', value: boolean) => {
    if (!data) return;
    const next: NotificationSettings = {
      ...data.settings,
      [type]: { ...data.settings[type], [channel]: value },
    };
    client.setQueryData<NotificationPreferences>(key, { ...data, settings: next });
    setBusy(true);
    void actions
      .notificationSettings(next)
      .then((saved) => {
        client.setQueryData(key, saved);
        toast(t('notif.saved'));
      })
      .catch((failure: unknown) => {
        client.setQueryData(key, data);
        toast(error(failure), 'error');
      })
      .finally(() => setBusy(false));
  };
  return (
    <section className="panel settings-section" aria-labelledby="notif-settings-title">
      <div className="settings-intro">
        <h2 id="notif-settings-title">{t('settings.notifications')}</h2>
        <p>{t('notif.settingsText')}</p>
      </div>
      {!data ? (
        <div className="skeleton skeleton-block" />
      ) : (
        <div className="settings-fields">
          <table className="notif-matrix">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">{t('notif.title')}</span>
                </th>
                <th scope="col">{t('notif.channelApp')}</th>
                <th scope="col">{t('notif.channelEmail')}</th>
              </tr>
            </thead>
            <tbody>
              {notificationTypes.map((type) => (
                <tr key={type}>
                  <th scope="row">
                    <strong>{t(('notif.type' + type) as MessageKey)}</strong>
                    <span>{t(('notif.hint' + type) as MessageKey)}</span>
                  </th>
                  {(['app', 'email'] as const).map((channel) => (
                    <td key={channel}>
                      <label className="switch-row is-bare">
                        <span className="sr-only">
                          {t(('notif.type' + type) as MessageKey)} –{' '}
                          {t(channel === 'app' ? 'notif.channelApp' : 'notif.channelEmail')}
                        </span>
                        <input
                          role="switch"
                          type="checkbox"
                          checked={
                            data.settings[type][channel] &&
                            (channel === 'app' ||
                              (mailUsable && !appOnlyNotificationTypes.includes(type)))
                          }
                          disabled={
                            busy ||
                            (channel === 'email' &&
                              (!mailUsable || appOnlyNotificationTypes.includes(type)))
                          }
                          title={
                            channel === 'email' && appOnlyNotificationTypes.includes(type)
                              ? t('notif.appOnly')
                              : undefined
                          }
                          onChange={(event) => toggle(type, channel, event.target.checked)}
                        />
                        <span className="switch-track" aria-hidden="true" />
                      </label>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="field-hint">
            {!data.mailAvailable
              ? t('notif.mailOff')
              : data.email
                ? t('notif.emailTo', { email: data.email })
                : t('notif.emailMissing')}
          </p>
          <DigestControls idPrefix="settings" hourOnly />
          <p className="field-hint">{t('notif.requestsAlways')}</p>
        </div>
      )}
    </section>
  );
}
