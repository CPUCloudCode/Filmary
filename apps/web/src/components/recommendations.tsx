'use client';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ArrowRight, BookmarkPlus, Check, Gift, Loader2, Users } from 'lucide-react';
import { Button } from '@filmary/ui';
import type {
  LibraryEntry,
  MediaNetworkPage,
  RecommendationItem,
  RecommendationPage,
} from '@filmary/contracts';
import { api } from '../lib/api';
import { statusTone } from '../lib/format';
import { useActions } from '../lib/hooks';
import { useScore } from '../lib/score';
import { useI18n } from '../i18n';
import { Avatar, PosterImage } from './media';
import { useSession } from './providers';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from './states';
import { useToast } from './toast';
import { mediaHref } from '../lib/links';

export function useRecommendations(mediaId?: string, enabled = true) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['recommendations', session.user?.id ?? null, mediaId ?? 'all'],
    enabled: enabled && !!session.user,
    queryFn: () =>
      api<RecommendationPage>('/me/recommendations' + (mediaId ? '?media=' + mediaId : '')),
  });
}

/** Plan and dismiss actions of one recommended title. */
function useRecommendationActions(item: RecommendationItem) {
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
        '/me/recommendations/' + item.media.id + '/dismiss',
        { method: 'POST' },
        session.csrfToken,
      );
      await refresh();
      toast(t('reco.dismissed'));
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

function RecommendationCard({ item }: { item: RecommendationItem }) {
  const { t, status } = useI18n();
  const { busy, plan, dismiss } = useRecommendationActions(item);
  const note = item.senders.find((sender) => sender.message);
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
          <Button
            size="sm"
            variant="ghost"
            disabled={!!busy}
            onClick={() => void dismiss()}
            title={t('reco.doneHint')}
          >
            {t('reco.done')}
          </Button>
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

/** /recommendations: every open title friends sent. */
export function RecommendationsPage() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const query = useRecommendations();
  if (!session.user && !loading)
    return (
      <div className="container page narrow">
        <LoginPrompt title={t('reco.title')} text={t('reco.login')} returnTo="/recommendations" />
      </div>
    );
  return (
    <div className="container page">
      <PageHeader title={t('reco.title')} description={t('reco.intro')} />
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : !query.data.items.length ? (
        <EmptyState icon={Gift} title={t('reco.empty')}>
          <p>{t('reco.emptyText')}</p>
        </EmptyState>
      ) : (
        <ul className="reco-list">
          {query.data.items.map((item) => (
            <RecommendationCard key={item.media.id} item={item} />
          ))}
        </ul>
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
