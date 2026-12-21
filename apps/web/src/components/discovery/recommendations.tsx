'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ArrowRight, BookmarkPlus, Check, Gift, Lightbulb, Loader2, Users, X } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type {
  LibraryEntry,
  MediaNetworkPage,
  RecommendationFriend,
  RecommendationItem,
  RecommendationPage,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { statusTone } from '../../lib/format';
import { useActions } from '../../lib/hooks';
import { useScore } from '../../lib/score';
import { useI18n } from '../../i18n';
import { Avatar, PosterImage } from '../shared/media/media';
import { useSession } from '../shell/providers';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';
import { mediaHref } from '../../lib/links';

export function useRecommendations(mediaId?: string, enabled = true, from?: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['recommendations', session.user?.id ?? null, mediaId ?? 'all', from ?? 'everyone'],
    enabled: enabled && !!session.user,
    queryFn: () => {
      const params = new URLSearchParams();
      if (mediaId) params.set('media', mediaId);
      if (from) params.set('from', from);
      const search = params.toString();
      return api<RecommendationPage>('/me/recommendations' + (search ? '?' + search : ''));
    },
  });
}

/**
 * Plan and dismiss actions of one recommended title. With `from` dismissing only removes that
 * friend's recommendation; others of the same title stay.
 */
function useRecommendationActions(item: RecommendationItem, from?: RecommendationFriend['user']) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState<'plan' | 'done' | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['recommendations'] });
  const plan = async () => {
    setBusy('plan');
    try {
      await actions.patch(item.media.id, { status: 'PLANNING' });
      await refresh();
      toast(t('toast.planned', { title: item.media.title }));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  };
  const dismiss = async () => {
    setBusy('done');
    try {
      await api<void>(
        '/me/recommendations/' +
          item.media.id +
          '/dismiss' +
          (from ? '?from=' + encodeURIComponent(from.username) : ''),
        { method: 'POST' },
        session.csrfToken,
      );
      await refresh();
      toast(from ? t('reco.removed') : t('reco.dismissed'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  };
  return { busy, plan, dismiss };
}

function Senders({ item }: { item: RecommendationItem }) {
  const { t, tp } = useI18n();
  const [first, ...others] = item.senders;
  return (
    <p className="reco-from">
      <span className="reco-avatars" aria-hidden="true">
        {item.senders.slice(0, 3).map((sender) => (
          <Avatar
            key={sender.user.username}
            name={sender.user.displayName}
            src={sender.user.avatarUrl}
            size="xs"
          />
        ))}
      </span>
      {others.length
        ? tp('reco.fromMany', others.length, { name: first!.user.displayName })
        : t('reco.from', { name: first!.user.displayName })}
    </p>
  );
}

/** One recommended title; inside a friend's group (`from`) it shows and removes their part only. */
function RecommendationCard({
  item,
  from,
}: {
  item: RecommendationItem;
  from?: RecommendationFriend['user'];
}) {
  const { t, status } = useI18n();
  const { busy, plan, dismiss } = useRecommendationActions(item, from);
  const note = from
    ? item.senders.find((sender) => sender.user.username === from.username && sender.message)
    : item.senders.find((sender) => sender.message);
  return (
    <li className="reco-card">
      <Link href={mediaHref(item.media)} className="reco-poster" tabIndex={-1}>
        <PosterImage
          path={item.media.posterPath}
          title={item.media.title}
          type={item.media.type}
          size="w154"
        />
      </Link>
      <div className="reco-body">
        <Link href={mediaHref(item.media)} className="reco-title">
          {item.media.title}
        </Link>
        <Senders item={item} />
        {note && (
          <q className="reco-note" title={note.user.displayName}>
            {note.message}
          </q>
        )}
        <div className="reco-actions">
          {item.status ? (
            <span className={'chip chip-soft tone-' + statusTone[item.status]}>
              <Check size={13} aria-hidden="true" /> {status(item.status, item.media.type)}
            </span>
          ) : (
            <Button size="sm" disabled={!!busy} onClick={() => void plan()}>
              {busy === 'plan' ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <BookmarkPlus size={14} />
              )}{' '}
              {t('quickPlan.label')}
            </Button>
          )}
          {from ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={!!busy}
              onClick={() => void dismiss()}
              title={t('reco.removeHint', { name: from.displayName })}
            >
              <X size={14} aria-hidden="true" /> {t('reco.remove')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              disabled={!!busy}
              onClick={() => void dismiss()}
              title={t('reco.doneHint')}
            >
              {t('reco.done')}
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

/** Home panel: the newest titles friends sent, with a link to all of them. */
export function HomeRecommendations() {
  const { t, tp } = useI18n();
  const query = useRecommendations();
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="panel reco-panel" aria-labelledby="home-reco-title">
      <div className="panel-head">
        <h2 id="home-reco-title">
          <Gift size={17} aria-hidden="true" /> {t('reco.title')}
        </h2>
        <Link href="/recommendations" className="section-link">
          {tp('reco.all', query.data!.total)} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <ul className="reco-list is-compact">
        {items.slice(0, 3).map((item) => (
          <RecommendationCard key={item.media.id} item={item} />
        ))}
      </ul>
    </section>
  );
}

/** Sub-navigation of "For you": own suggestions and what friends recommended. */
export function ForYouTabs({ active }: { active: 'suggestions' | 'friends' }) {
  const { t } = useI18n();
  const query = useRecommendations();
  const total = query.data?.total ?? 0;
  return (
    <nav className="segmented foryou-tabs" aria-label={t('reco.tabs')}>
      <Link href="/for-you" aria-current={active === 'suggestions' ? 'page' : undefined}>
        <Lightbulb size={14} aria-hidden="true" /> {t('reco.tabSuggestions')}
      </Link>
      <Link href="/recommendations" aria-current={active === 'friends' ? 'page' : undefined}>
        <Gift size={14} aria-hidden="true" /> {t('fy.fromFriends')}
        {total > 0 && <span className="foryou-tab-count">{total}</span>}
      </Link>
    </nav>
  );
}

type RecoView = 'newest' | 'friends';

/** Removes everything one friend recommended, after a confirmation. */
function useDismissFriend() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (friend: RecommendationFriend) => {
    const ok = await confirm({
      message: t('reco.clearConfirm', { name: friend.user.displayName }),
      action: t('reco.clear'),
    });
    if (!ok) return false;
    setBusy(friend.user.username);
    try {
      await api<void>(
        '/me/recommendations/from/' + encodeURIComponent(friend.user.username) + '/dismiss',
        { method: 'POST' },
        session.csrfToken,
      );
      await client.invalidateQueries({ queryKey: ['recommendations'] });
      toast(t('reco.cleared', { name: friend.user.displayName }));
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

function FriendHead({
  friend,
  busy,
  onClear,
}: {
  friend: RecommendationFriend;
  busy: boolean;
  onClear: () => void;
}) {
  const { t, tp } = useI18n();
  return (
    <div className="reco-friend-head">
      <h2>
        <Avatar name={friend.user.displayName} src={friend.user.avatarUrl} size="sm" />
        <span>
          <Link href={'/u/' + friend.user.username}>{friend.user.displayName}</Link>
          <small>{tp('reco.friendCount', friend.count)}</small>
        </span>
      </h2>
      <Button size="sm" variant="ghost" disabled={busy} onClick={onClear}>
        {busy ? <Loader2 size={14} className="spin" /> : <X size={14} aria-hidden="true" />}{' '}
        {t('reco.clear')}
      </Button>
    </div>
  );
}

/** /recommendations: every open title friends recommended, newest first or per friend. */
export function RecommendationsPage() {
  const { t, tp } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const from = params.get('from') ?? undefined;
  const view: RecoView = params.get('view') === 'friends' ? 'friends' : 'newest';
  const query = useRecommendations(undefined, true, from);
  const overall = useRecommendations();
  const clear = useDismissFriend();
  const navigate = (next: { from?: string | null; view?: RecoView }) => {
    const search = new URLSearchParams(params.toString());
    if (next.from !== undefined) {
      if (next.from) search.set('from', next.from);
      else search.delete('from');
    }
    if (next.view) {
      if (next.view === 'friends') search.set('view', 'friends');
      else search.delete('view');
    }
    const value = search.toString();
    router.replace(path + (value ? '?' + value : ''), { scroll: false });
  };
  if (!session.user && !loading)
    return (
      <div className="container page narrow">
        <LoginPrompt title={t('reco.title')} text={t('reco.login')} returnTo="/recommendations" />
      </div>
    );
  const data = query.data;
  const friends = data?.friends ?? [];
  const selected = from ? friends.find((friend) => friend.user.username === from) : undefined;
  const everyone = overall.data?.total;
  return (
    <div className="container page">
      <PageHeader title={t('reco.title')} description={t('reco.intro')} />
      <ForYouTabs active="friends" />
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <div className="skeleton skeleton-block" />
      ) : !friends.length ? (
        <EmptyState icon={Gift} title={t('reco.empty')}>
          <p>{t('reco.emptyText')}</p>
        </EmptyState>
      ) : (
        <>
          <div className="reco-toolbar">
            <div className="chip-picker reco-friends" role="group" aria-label={t('reco.byFriend')}>
              <button
                type="button"
                className="chip"
                aria-pressed={!from}
                onClick={() => navigate({ from: null })}
              >
                {t('reco.everyone')}
                {everyone !== undefined && <span className="reco-chip-count">{everyone}</span>}
              </button>
              {friends.map((friend) => (
                <button
                  key={friend.user.username}
                  type="button"
                  className="chip reco-friend-chip"
                  aria-pressed={from === friend.user.username}
                  onClick={() =>
                    navigate({ from: from === friend.user.username ? null : friend.user.username })
                  }
                >
                  <Avatar name={friend.user.displayName} src={friend.user.avatarUrl} size="xs" />
                  {friend.user.displayName}
                  <span className="reco-chip-count">{friend.count}</span>
                </button>
              ))}
            </div>
            {!from && (
              <div className="segmented" role="group" aria-label={t('reco.viewLabel')}>
                <button
                  type="button"
                  aria-pressed={view === 'newest'}
                  onClick={() => navigate({ view: 'newest' })}
                >
                  {t('reco.viewNewest')}
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'friends'}
                  onClick={() => navigate({ view: 'friends' })}
                >
                  <Users size={14} aria-hidden="true" /> {t('reco.viewFriends')}
                </button>
              </div>
            )}
          </div>
          {from ? (
            selected ? (
              <section className="reco-group" aria-label={selected.user.displayName}>
                <FriendHead
                  friend={selected}
                  busy={clear.busy === selected.user.username}
                  onClear={() =>
                    void clear.run(selected).then((done) => done && navigate({ from: null }))
                  }
                />
                <ul className="reco-list">
                  {data.items.map((item) => (
                    <RecommendationCard key={item.media.id} item={item} from={selected.user} />
                  ))}
                </ul>
              </section>
            ) : (
              <EmptyState icon={Gift} title={t('reco.friendEmpty')}>
                <Button variant="secondary" size="sm" onClick={() => navigate({ from: null })}>
                  {t('reco.showEveryone')}
                </Button>
              </EmptyState>
            )
          ) : view === 'friends' ? (
            friends.map((friend) => {
              const items = data.items.filter((item) =>
                item.senders.some((sender) => sender.user.username === friend.user.username),
              );
              return (
                <section
                  key={friend.user.username}
                  className="reco-group"
                  aria-label={friend.user.displayName}
                >
                  <FriendHead
                    friend={friend}
                    busy={clear.busy === friend.user.username}
                    onClear={() => void clear.run(friend)}
                  />
                  <ul className="reco-list">
                    {items.map((item) => (
                      <RecommendationCard key={item.media.id} item={item} from={friend.user} />
                    ))}
                  </ul>
                  {friend.count > items.length && (
                    <button
                      type="button"
                      className="section-link reco-more"
                      onClick={() => navigate({ from: friend.user.username })}
                    >
                      {tp('reco.allFrom', friend.count, { name: friend.user.displayName })}{' '}
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </section>
              );
            })
          ) : (
            <ul className="reco-list">
              {data.items.map((item) => (
                <RecommendationCard key={item.media.id} item={item} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Title page: who recommended it, which friends have it on their lists and whether the people
 * you want to watch it with plan it too.
 */
export function TitleSocial({
  mediaId,
  type,
  onOpenNetwork,
}: {
  mediaId: string;
  type: 'MOVIE' | 'TV';
  onOpenNetwork: () => void;
}) {
  const { t, tp, status } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const signedIn = !!session.user;
  const recommendations = useRecommendations(mediaId, signedIn);
  const network = useQuery({
    queryKey: ['reviews', 'network-strip', mediaId, session.user?.id],
    enabled: signedIn,
    queryFn: () => api<MediaNetworkPage>('/reviews/network/' + mediaId + '?scope=friends'),
  });
  const entry = useQuery({
    queryKey: ['entry', mediaId, session.user?.id],
    enabled: signedIn,
    queryFn: () => api<LibraryEntry | null>('/library/' + mediaId),
  });
  const reco = recommendations.data?.items[0];
  const friends = network.data?.items ?? [];
  const companions = entry.data?.companions;
  const companionNames = companions
    ? [...companions.friends.map((friend) => friend.displayName), ...companions.names]
    : [];
  const planned = new Set(['PLANNING', 'WATCHING', 'REWATCHING', 'ON_HOLD']);
  // Companions who have the title on their own open list as well.
  const together = friends.filter(
    (friend) =>
      planned.has(friend.status) &&
      !!companions?.friends.some((item) => item.username === friend.user.username),
  );
  const { busy, dismiss } = useRecommendationActions(
    reco ?? {
      media: { id: mediaId } as RecommendationItem['media'],
      senders: [],
      latestAt: '',
      status: null,
    },
  );
  if (!signedIn || (!reco && !friends.length && !companionNames.length)) return null;
  return (
    <div className="title-social">
      {reco && (
        <div className="title-reco">
          <Gift size={18} aria-hidden="true" />
          <div>
            <Senders item={reco} />
            {reco.senders
              .filter((sender) => sender.message)
              .slice(0, 2)
              .map((sender) => (
                <q key={sender.user.username} className="reco-note">
                  {sender.message}
                </q>
              ))}
          </div>
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void dismiss()}>
            {t('reco.done')}
          </Button>
        </div>
      )}
      {friends.length > 0 && (
        <button type="button" className="title-friends" onClick={onOpenNetwork}>
          <span className="title-friend-avatars">
            {friends.slice(0, 6).map((friend) => (
              <span
                key={friend.user.username}
                className="title-friend"
                title={
                  friend.user.displayName +
                  ' · ' +
                  status(friend.status, type) +
                  (friend.rating !== null ? ' · ' + score.show(friend.rating) : '')
                }
              >
                <Avatar name={friend.user.displayName} src={friend.user.avatarUrl} size="sm" />
                <span className={'status-dot tone-' + statusTone[friend.status]} />
              </span>
            ))}
          </span>
          <span>
            {friends.length > 1
              ? tp('social.friendsHave', friends.length - 1, {
                  name: friends[0]!.user.displayName,
                })
              : t('social.friendHas', {
                  name: friends[0]!.user.displayName,
                  status: status(friends[0]!.status, type),
                })}
          </span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      )}
      {companionNames.length > 0 && (
        <p className="title-together">
          <Users size={15} aria-hidden="true" />
          {together.length
            ? t('social.togetherMatch', {
                names: together.map((friend) => friend.user.displayName).join(', '),
              })
            : t('social.together', { names: companionNames.join(', ') })}
        </p>
      )}
    </div>
  );
}
