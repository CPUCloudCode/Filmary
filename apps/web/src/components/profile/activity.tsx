'use client';
import Link from 'next/link';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Activity as ActivityIcon, SmilePlus } from 'lucide-react';
import { Button, Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import {
  activityReactionEmoji,
  activityReactions,
  type ActivityItem,
  type ActivityPage,
  type ActivityReactionKey,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { statusTone } from '../../lib/format';
import { useI18n, type MessageKey } from '../../i18n';
import type { Translate } from '../../i18n/core';
import { Avatar, PosterImage } from '../shared/media/media';
import { ErrorState } from '../shared/feedback/states';
import { mediaHref } from '../../lib/links';

function code(season: number, number: number) {
  return 'S' + season + ' · E' + number;
}
/** Sentence without the person's name; "{title}" marks where the linked title goes. */
function sentence(item: ActivityItem, t: Translate) {
  if (item.kind === 'STATUS' && item.status)
    return t(('activity.status.' + item.status) as MessageKey);
  const watch = item.watch;
  // Grouped runs carry a range and no single episode.
  if (watch?.range) {
    const { first, last } = watch.range;
    const span =
      first.season === last.season
        ? code(first.season, first.number) + '–' + last.number
        : code(first.season, first.number) + ' – ' + code(last.season, last.number);
    return t('activity.episodes', { range: span, count: watch.range.count });
  }
  if (!watch?.episode) return t('activity.movie');
  return t('activity.episode', { code: code(watch.episode.season, watch.episode.number) });
}
/** Applies one own reaction change to an item (optimistic update before the server answers). */
function toggled(item: ActivityItem, reaction: ActivityReactionKey, on: boolean, me: string) {
  const current = item.reactions.find((entry) => entry.reaction === reaction);
  if (!!current?.mine === on) return item;
  const rest = item.reactions.filter((entry) => entry.reaction !== reaction);
  const count = (current?.count ?? 0) + (on ? 1 : -1);
  const names = on
    ? [me, ...(current?.names ?? [])].slice(0, 5)
    : (current?.names ?? []).filter((name) => name !== me);
  const next = count > 0 ? [...rest, { reaction, count, mine: on, names }] : rest;
  return {
    ...item,
    reactions: activityReactions.flatMap(
      (key) => next.filter((entry) => entry.reaction === key) as typeof next,
    ),
  };
}

/** Emoji reactions under an activity item: counts for everyone, toggles for other people's items. */
function Reactions({ item }: { item: ActivityItem }) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const me = session.user;
  const canReact = !!me && me.username !== item.user.username;
  const label = (reaction: ActivityReactionKey) => t(('react.' + reaction) as MessageKey);
  const react = async (reaction: ActivityReactionKey, on: boolean) => {
    if (!me) return;
    setOpen(false);
    const update = (on: boolean) =>
      client.setQueriesData<InfiniteData<ActivityPage>>({ queryKey: ['activity'] }, (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                items: page.items.map((entry) =>
                  entry.kind === item.kind && entry.id === item.id
                    ? toggled(entry, reaction, on, me.displayName)
                    : entry,
                ),
              })),
            }
          : data,
      );
    update(on);
    try {
      await api<void>(
        '/activity/reactions',
        {
          method: 'PUT',
          body: JSON.stringify({ kind: item.kind, id: item.id, reaction, on }),
        },
        session.csrfToken,
      );
    } catch (failure) {
      update(!on);
      toast(error(failure), 'error');
    }
  };
  if (!item.reactions.length && !canReact) return null;
  return (
    <div className="reactions" aria-label={t('react.label')} role="group">
      {item.reactions.map((entry) => {
        const who =
          entry.names.join(', ') +
          (entry.count > entry.names.length
            ? ' ' + t('react.more', { count: entry.count - entry.names.length })
            : '');
        const text = label(entry.reaction) + ': ' + who;
        return canReact ? (
          <button
            key={entry.reaction}
            type="button"
            className={'reaction' + (entry.mine ? ' is-mine' : '')}
            aria-pressed={entry.mine}
            title={text}
            aria-label={text}
            onClick={() => void react(entry.reaction, !entry.mine)}
          >
            <span aria-hidden="true">{activityReactionEmoji[entry.reaction]}</span>
            {entry.count}
          </button>
        ) : (
          <span key={entry.reaction} className="reaction is-static" title={text}>
            <span aria-hidden="true">{activityReactionEmoji[entry.reaction]}</span>
            {entry.count}
            <span className="sr-only">{text}</span>
          </span>
        );
      })}
      {canReact && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className="reaction is-add" aria-label={t('react.add')}>
              <SmilePlus size={15} aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              side="top"
              align="start"
              sideOffset={6}
              collisionPadding={12}
              className="reaction-picker"
              aria-label={t('react.add')}
            >
              {activityReactions.map((reaction) => {
                const mine = !!item.reactions.find((entry) => entry.reaction === reaction)?.mine;
                return (
                  <button
                    key={reaction}
                    type="button"
                    className={mine ? 'is-mine' : undefined}
                    aria-pressed={mine}
                    aria-label={label(reaction)}
                    title={label(reaction)}
                    onClick={() => void react(reaction, !mine)}
                  >
                    {activityReactionEmoji[reaction]}
                  </button>
                );
              })}
            </PopoverContent>
          </PopoverPortal>
        </Popover>
      )}
    </div>
  );
}

function ActivityRow({ item, showUser }: { item: ActivityItem; showUser: boolean }) {
  const { t, f } = useI18n();
  const [before, after = ''] = sentence(item, t).split('{title}');
  return (
    <li className={'activity-row' + (item.kind === 'STATUS' ? ' is-status' : '')}>
      <Link
        href={mediaHref(item.media)}
        className="activity-poster"
        tabIndex={-1}
        aria-hidden="true"
      >
        <PosterImage
          path={item.media.posterPath}
          title={item.media.title}
          type={item.media.type}
          size="w92"
        />
      </Link>
      <div className="activity-body">
        <p className="activity-text">
          {showUser && (
            <Link href={'/u/' + item.user.username} className="activity-user">
              <Avatar name={item.user.displayName} src={item.user.avatarUrl} size="xs" />
              {item.user.displayName}
            </Link>
          )}{' '}
          {item.status && (
            <span className={'status-dot tone-' + statusTone[item.status]} aria-hidden="true" />
          )}{' '}
          {before}
          <Link href={mediaHref(item.media)} className="activity-title">
            {item.media.title}
          </Link>
          {after}
        </p>
        <time dateTime={item.at} title={new Date(item.at).toLocaleString()}>
          {f.relative(item.at)}
        </time>
        <Reactions item={item} />
      </div>
    </li>
  );
}
export function ActivityFeed({
  source,
  queryKey,
  empty,
  showUser = true,
}: {
  /** API path returning an ActivityPage; "before" is appended for older pages. */
  source: string;
  queryKey: unknown[];
  empty: ReactNode;
  showUser?: boolean;
}) {
  const { t } = useI18n();
  const query = useInfiniteQuery({
    queryKey: ['activity', ...queryKey],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api<ActivityPage>(
        source +
          (pageParam
            ? (source.includes('?') ? '&' : '?') + 'before=' + encodeURIComponent(pageParam)
            : ''),
      ),
    getNextPageParam: (last) => last.next ?? undefined,
  });
  if (query.isPending)
    return (
      <div className="activity-feed">
        <ul className="activity-list" aria-busy="true">
          {Array.from({ length: 4 }, (_, index) => (
            <li key={index} className="activity-row skeleton activity-skeleton" />
          ))}
        </ul>
      </div>
    );
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data.pages.flatMap((page) => page.items);
  if (!items.length)
    return (
      <div className="inline-empty activity-empty">
        <ActivityIcon size={18} />
        <div>{empty}</div>
      </div>
    );
  return (
    <div className="activity-feed">
      <ul className="activity-list">
        {items.map((item) => (
          <ActivityRow key={item.kind + item.id} item={item} showUser={showUser} />
        ))}
      </ul>
      {query.hasNextPage && (
        <div className="load-more">
          <Button
            variant="secondary"
            onClick={() => void query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
          >
            {query.isFetchingNextPage ? t('common.loading') : t('common.loadOlder')}
          </Button>
        </div>
      )}
    </div>
  );
}
