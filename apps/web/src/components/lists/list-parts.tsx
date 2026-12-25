'use client';
import Link from 'next/link';
import { BadgeCheck, Bookmark, ChevronRight, MessageSquare } from 'lucide-react';
import type {
  PublishedListHomeReason,
  PublishedListProgress,
  PublishedListProposalSummary,
  PublishedListSummary,
  PublishedListTitle,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { bookHref, mediaHref } from '../../lib/links';
import { year } from '../../lib/format';
import { BookCover } from '../books/books';
import { RouteStatus } from '../routes/route-view';
import { PosterImage } from '../shared/media/media';

export const listHref = (id: string) => '/lists/' + id;
export const proposalHref = (id: string) => '/lists/proposals/' + id;

/** Address, name and year of a title, whether film, series or book. */
export const titleHref = (item: PublishedListTitle) =>
  item.kind === 'media' ? mediaHref(item.media) : bookHref(item.book);
export const titleName = (item: PublishedListTitle) =>
  item.kind === 'media' ? item.media.title : item.book.title;
export function useTitleSub() {
  const { typeLabel } = useI18n();
  return (item: PublishedListTitle) =>
    item.kind === 'media'
      ? [typeLabel(item.media.type), year(item.media.releaseDate)].filter(Boolean).join(' · ')
      : [item.book.authors[0], item.book.year].filter(Boolean).join(' · ');
}
export function TitleCover({ item, small = false }: { item: PublishedListTitle; small?: boolean }) {
  return item.kind === 'media' ? (
    <PosterImage
      path={item.media.posterPath}
      title={item.media.title}
      type={item.media.type}
      size={small ? 'w92' : 'w185'}
    />
  ) : (
    <BookCover src={item.book.coverUrl} title={item.book.title} size={small ? 'S' : 'M'} />
  );
}

/** "31 films, 4 series": only what the list contains. */
export function useCountsText() {
  const { tp } = useI18n();
  return ({ movies, shows, books }: PublishedListSummary['counts']) =>
    [
      movies ? tp('plist.movies', movies) : null,
      shows ? tp('plist.shows', shows) : null,
      books ? tp('plist.books', books) : null,
    ]
      .filter(Boolean)
      .join(', ');
}
/** Full marks only for a finished list, and a first title never shows as 0 %. */
export const percentOf = (done: number, total: number) =>
  !total || !done
    ? 0
    : done >= total
      ? 100
      : Math.min(99, Math.max(1, Math.round((done / total) * 100)));

/** Films and series are seen, books are read, a mix of both is done. */
export const doneWord = ({ movies, shows, books }: PublishedListSummary['counts']) =>
  !books ? 'seen' : movies + shows ? 'done' : 'read';

export function ListProgressBar({
  progress,
  total,
}: {
  progress: PublishedListProgress;
  total: number;
}) {
  const share = (value: number) => (total ? (value / total) * 100 : 0) + '%';
  return (
    <span
      className={'plist-bar' + (total > 0 && progress.done >= total ? ' is-done' : '')}
      aria-hidden="true"
    >
      <span className="is-seen" style={{ width: share(progress.done) }} />
      <span className="is-started" style={{ width: share(progress.started) }} />
    </span>
  );
}

export function PublishedListCard({
  list,
  reason,
}: {
  list: PublishedListSummary;
  /** Why it is suggested, on the home page. */
  reason?: PublishedListHomeReason;
}) {
  const { t, tp, f } = useI18n();
  const counts = useCountsText();
  const { progress } = list;
  return (
    <Link href={listHref(list.id)} className="plist-card">
      <span className="plist-covers" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <span key={index}>{list.covers[index] && <TitleCover item={list.covers[index]} />}</span>
        ))}
      </span>
      <span className="plist-card-body">
        {reason && <span className="plist-reason">{t(`plist.reason.${reason}`)}</span>}
        <strong lang={list.textLanguage}>{list.title}</strong>
        <span className="plist-meta">
          {list.kind === 'OFFICIAL' ? (
            <span className="plist-official">
              <BadgeCheck size={14} aria-hidden="true" /> {t('plist.official')}
            </span>
          ) : (
            <span>
              {t('search.listBy', { name: list.author?.displayName ?? t('forum.anonymous') })}
            </span>
          )}
          <span>{counts(list.counts)}</span>
        </span>
        {list.tags.length > 0 && (
          <span className="plist-card-tags">
            {list.tags.map((tag) => t(`plist.tag.${tag}`)).join(' · ')}
          </span>
        )}
        {progress && (
          <span className="plist-card-progress">
            <ListProgressBar progress={progress} total={list.count} />
            <span>
              {t(`plist.percent.${doneWord(list.counts)}`, {
                percent: percentOf(progress.done, list.count),
              })}
            </span>
          </span>
        )}
        <span className="plist-card-foot">
          <span>{tp('plist.points', list.score)}</span>
          <span>
            <MessageSquare size={13} aria-hidden="true" /> {f.number(list.commentCount)}
            <span className="sr-only"> {t('forum.commentsTitle')}</span>
          </span>
          {list.saved && reason !== 'SAVED' && (
            <span className="plist-saved">
              <Bookmark size={13} fill="currentColor" aria-hidden="true" /> {t('plist.saved')}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
export function PublishedListSkeletons({ count }: { count: number }) {
  return (
    <div className="plist-cards" aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="skeleton plist-skeleton" />
      ))}
    </div>
  );
}

export function useProposalKind() {
  const { t } = useI18n();
  return (item: Pick<PublishedListProposalSummary, 'kind' | 'change' | 'promotion'>) =>
    t(
      item.promotion
        ? 'plist.kind.promotion'
        : item.kind === 'OFFICIAL'
          ? item.change
            ? 'plist.kind.officialChange'
            : 'plist.kind.officialNew'
          : item.change
            ? 'plist.kind.communityChange'
            : 'plist.kind.communityNew',
    );
}
/** Own proposals with their status, or the review queue with authors and approvals. */
export function ProposalList({
  items,
  queue = false,
}: {
  items: PublishedListProposalSummary[];
  queue?: boolean;
}) {
  const { t, tp, f } = useI18n();
  const kindOf = useProposalKind();
  return (
    <ul className="route-proposals">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={proposalHref(item.id)} className="route-proposal">
            <span className="route-proposal-main">
              <strong>{item.title}</strong>
              <span className="route-card-meta">
                {[
                  kindOf(item),
                  tp('common.titles', item.count),
                  queue
                    ? t('routes.by', { name: item.author?.displayName ?? t('forum.anonymous') })
                    : null,
                  f.relative(item.submittedAt),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {!queue && item.decisionReason && (
                <span className="route-proposal-reason">{item.decisionReason}</span>
              )}
            </span>
            {queue ? (
              <span className="route-card-meta">
                {tp('routes.approvals', item.approvals.admins + item.approvals.moderators)}
              </span>
            ) : (
              <RouteStatus status={item.status} />
            )}
            <ChevronRight className="route-card-arrow" size={17} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
