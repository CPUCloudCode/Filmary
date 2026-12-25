'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  Check,
  ExternalLink,
  Flag,
  GitPullRequestArrow,
  ListChecks,
  MessageSquare,
  Pencil,
  Route,
  Trash2,
  X,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { api, ApiError } from '@taleshelf/ui/api';
import type { ForumPostDetail, PublishedListDetail, PublishedListItem } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { loginHref, useLibraryIndex } from '../../lib/hooks';
import { routeFromListHref } from '../../lib/route-draft';
import { BookCardView } from '../books/books';
import { useSession } from '../shell/providers';
import { useRun } from '../circles/circle-search';
import {
  SaveToggle,
  ShareButton,
  useForum,
  UserLink,
  VoteControl,
} from '../community/forum-shared';
import { Comments, ReportDialog } from '../community/forum-thread';
import { useConfirm } from '../shared/feedback/confirm';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { MediaCardView } from '../shared/media/media';
import {
  doneWord,
  listHref,
  ListProgressBar,
  percentOf,
  proposalHref,
  titleHref,
  useCountsText,
} from './list-parts';
import { ListTags } from './list-tags';
import { useBulkTrack, useListWrite } from './use-lists';

const LISTS = '/search?type=lists';

/** Own progress with the two actions for everything that is still open. */
function ProgressPanel({ list }: { list: PublishedListDetail }) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const { run: track, progress: running } = useBulkTrack();
  if (!list.progress || !session.user)
    return (
      <p className="notice">
        <a href={loginHref(listHref(list.id))}>{t('plist.loginProgress')}</a>
      </p>
    );
  const { done } = list.progress;
  const word = doneWord(list.counts);
  const total = list.items.length;
  const untracked = list.items.filter((item) => item.state === null);
  const unseen = list.items.filter((item) => item.state !== 'DONE');
  const start = (items: PublishedListItem[], status: 'PLANNING' | 'COMPLETED') =>
    void run(
      () => track(items, status),
      tp(status === 'PLANNING' ? 'plist.planned' : 'plist.marked', items.length),
    );
  return (
    <section className="plist-progress" aria-label={t('plist.progress')}>
      <div className="plist-progress-head">
        <strong>{t(`plist.percent.${word}`, { percent: percentOf(done, total) })}</strong>
        <span>{t('plist.doneOf', { done, total })}</span>
      </div>
      <ListProgressBar progress={list.progress} total={total} />
      <div className="plist-progress-foot" aria-live="polite">
        {running ? (
          <span>{t('plist.running', { done: running.done, total: running.total })}</span>
        ) : unseen.length ? (
          <>
            {untracked.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => start(untracked, 'PLANNING')}
              >
                <Bookmark size={15} aria-hidden="true" /> {tp('plist.planRest', untracked.length)}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                if (
                  await confirm({
                    message: tp('plist.markConfirm', unseen.length),
                    action: t(`plist.markAll.${word}`),
                  })
                )
                  start(unseen, 'COMPLETED');
              }}
            >
              <ListChecks size={15} aria-hidden="true" /> {t(`plist.markAll.${word}`)}
            </Button>
          </>
        ) : (
          <span className="plist-complete">
            <Check size={15} aria-hidden="true" /> {t('plist.complete')}
          </span>
        )}
      </div>
    </section>
  );
}

const filters = ['all', 'open', 'done'] as const;
function Titles({ list }: { list: PublishedListDetail }) {
  const { t } = useI18n();
  const { map } = useLibraryIndex();
  const word = doneWord(list.counts);
  const [filter, setFilter] = useState<(typeof filters)[number]>('all');
  const rows = list.items
    .map((item, index) => ({ item, position: index + 1 }))
    .filter(({ item }) => filter === 'all' || (item.state === 'DONE') === (filter === 'done'));
  return (
    <section className="plist-titles" aria-labelledby="plist-titles-title">
      <div className="plist-titles-head">
        <h2 id="plist-titles-title">{t('plist.titles')}</h2>
        {list.progress && (
          <div className="segmented small" role="group" aria-label={t('plist.filter')}>
            {filters.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {t(value === 'done' ? `plist.done.${word}` : `plist.filter.${value}`)}
              </button>
            ))}
          </div>
        )}
      </div>
      {rows.length ? (
        <ul className="media-grid plist-grid">
          {rows.map(({ item, position }, index) => (
            <li key={titleHref(item)}>
              {item.kind === 'media' ? (
                <MediaCardView
                  media={item.media}
                  entry={map.get(item.media.id)}
                  priority={index < 6}
                  rank={list.ranked ? position : undefined}
                />
              ) : (
                <BookCardView
                  book={{
                    bookId: item.book.id,
                    title: item.book.title,
                    authors: item.book.authors,
                    coverUrl: item.book.coverUrl,
                    firstPublishedYear: item.book.year,
                  }}
                  priority={index < 6}
                  rank={list.ranked ? position : undefined}
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t(filter === 'done' ? 'plist.noneDone' : 'plist.noneOpen')}</p>
      )}
    </section>
  );
}

function ArchiveButton({ list }: { list: PublishedListDetail }) {
  const { t } = useI18n();
  const write = useListWrite();
  const { busy, run } = useRun();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <>
      <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
        <X size={15} aria-hidden="true" /> {t('plist.archive')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('plist.archiveTitle')}
        description={t('plist.archiveText')}
        size="sm"
        closeLabel={t('common.close')}
      >
        <form
          className="party-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () => write('/' + list.id + '/archive', 'POST', { reason }),
              t('plist.archived'),
            ).then((ok) => ok && setOpen(false));
          }}
        >
          <label className="field">
            <span className="field-label">{t('routes.reason')}</span>
            <textarea
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="button-row end">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="danger" disabled={busy || reason.trim().length < 5}>
              {t('plist.archive')}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

function ListActions({ list }: { list: PublishedListDetail }) {
  const { t } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const write = useListWrite();
  const { busy, run } = useRun();
  const published = list.status === 'PUBLISHED';
  if (!list.canPropose && !list.canArchive && !(list.mine && published)) return null;
  return (
    <div className="button-row">
      {list.openProposalId ? (
        <Button asChild size="sm" variant="secondary">
          <Link href={proposalHref(list.openProposalId)}>
            <GitPullRequestArrow size={15} aria-hidden="true" /> {t('plist.toProposal')}
          </Link>
        </Button>
      ) : (
        list.canPropose && (
          <Button asChild size="sm" variant="secondary">
            <Link href={'/lists/new?list=' + list.id}>
              {list.mine ? (
                <Pencil size={15} aria-hidden="true" />
              ) : (
                <GitPullRequestArrow size={15} aria-hidden="true" />
              )}{' '}
              {t(list.mine ? 'common.edit' : 'routes.suggestChange')}
            </Link>
          </Button>
        )
      )}
      {list.canPromote && !list.openProposalId && (
        <Button asChild size="sm" variant="secondary">
          <Link href={'/lists/new?kind=official&list=' + list.id}>
            <BadgeCheck size={15} aria-hidden="true" /> {t('plist.promote')}
          </Link>
        </Button>
      )}
      {list.mine && published && (
        <Button
          size="sm"
          variant="danger"
          disabled={busy}
          onClick={async () => {
            if (await confirm({ message: t('plist.withdrawConfirm'), action: t('plist.withdraw') }))
              void run(() => write('/' + list.id, 'DELETE'), t('plist.withdrawn')).then(
                (ok) => ok && router.push(LISTS),
              );
          }}
        >
          <Trash2 size={15} aria-hidden="true" /> {t('plist.withdraw')}
        </Button>
      )}
      {list.canArchive && !list.mine && <ArchiveButton list={list} />}
    </div>
  );
}

export function PublishedListPage({ id }: { id: string }) {
  const { t, tp, f, locale } = useI18n();
  const { session, loading } = useSession();
  const send = useForum();
  const write = useListWrite();
  const counts = useCountsText();
  const [reporting, setReporting] = useState(false);
  const query = useQuery({
    queryKey: ['published-list', 'detail', id, session.user?.id ?? null, locale],
    enabled: !loading,
    placeholderData: (previous) => previous,
    retry: (count, failure) => !(failure instanceof ApiError && failure.status < 500) && count < 2,
    queryFn: () => api<PublishedListDetail>('/public-lists/' + encodeURIComponent(id)),
  });
  const list = query.data;
  // Votes and comments live on the list's thread in the community.
  const post = useQuery({
    queryKey: ['forum', 'post', list?.postId, session.user?.id ?? null, false],
    enabled: !!list?.postId,
    placeholderData: (previous) => previous,
    queryFn: () => api<ForumPostDetail>('/community/posts/' + list!.postId),
  }).data;
  const back = (
    <Link href={LISTS} className="thread-back">
      <ArrowLeft size={15} aria-hidden="true" /> {t('plist.all')}
    </Link>
  );
  if (!list)
    return (
      <div className="container page">
        {back}
        {query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState icon={ListChecks} title={t('plist.notFound')}>
            <p>{t('plist.notFoundText')}</p>
          </EmptyState>
        ) : query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <div className="skeleton skeleton-block" />
        )}
      </div>
    );
  return (
    <div className="container page plist-page">
      {back}
      <header className="plist-head">
        <div className="plist-head-main">
          <h1 lang={list.textLanguage}>{list.title}</h1>
          <p className="route-byline">
            {list.kind === 'OFFICIAL' ? (
              <span className="plist-official">
                <BadgeCheck size={16} aria-hidden="true" /> {t('plist.officialLong')}
              </span>
            ) : (
              <UserLink user={list.author} />
            )}
            <span>{counts(list.counts)}</span>
            <time dateTime={list.changedAt}>
              {t('lists.updated', { date: f.date(list.changedAt) ?? '' })}
            </time>
          </p>
          {list.description && <p className="route-description">{list.description}</p>}
          <ListTags tags={list.tags} />
          {list.sourceUrl && (
            <a
              href={list.sourceUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-link plist-source"
            >
              {t('routes.sourceLink', { host: new URL(list.sourceUrl).host.replace(/^www\./, '') })}{' '}
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
          {!list.texts[locale] && list.canPropose && !list.openProposalId && (
            <p className="plist-untranslated">
              {t('plist.untranslated', { language: f.language(locale) ?? '' })}{' '}
              <Link href={'/lists/new?list=' + list.id + '&lang=' + locale} className="text-link">
                {t('plist.addTranslation')}
              </Link>
            </p>
          )}
          {list.status === 'ARCHIVED' && <p className="notice">{t('plist.takenDown')}</p>}
          <ListActions list={list} />
        </div>
        <ProgressPanel list={list} />
      </header>
      {post && (
        <div className="plist-engage">
          <VoteControl
            score={post.score}
            myVote={post.myVote}
            disabled={!session.user || list.mine}
            vote={(value) =>
              send<{ score: number }>('/posts/' + post.id + '/vote', 'PUT', { value })
            }
          />
          <a href="#comments" className="forum-action">
            <MessageSquare size={15} aria-hidden="true" /> {tp('forum.comments', post.commentCount)}
          </a>
          {session.user && (
            <SaveToggle
              saved={list.saved}
              save={(next) => write('/' + id + '/save', next ? 'PUT' : 'DELETE')}
              savedToast="plist.savedToast"
              unsavedToast="plist.unsavedToast"
            />
          )}
          {session.user && list.counts.movies + list.counts.shows > 1 && (
            <Link href={routeFromListHref({ own: false, id: list.id })} className="forum-action">
              <Route size={15} aria-hidden="true" /> {t('routes.fromList')}
            </Link>
          )}
          <ShareButton href={listHref(id)} />
          {session.user && !list.mine && (
            <button type="button" className="forum-action" onClick={() => setReporting(true)}>
              <Flag size={15} aria-hidden="true" /> {t('forum.report')}
            </button>
          )}
          <ReportDialog open={reporting} onOpenChange={setReporting} path={'/posts/' + post.id} />
        </div>
      )}
      <Titles list={list} />
      {post && <Comments post={post} base={listHref(id)} />}
    </div>
  );
}
