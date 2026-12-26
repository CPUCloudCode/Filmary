'use client';
import type { CSSProperties, ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@taleshelf/ui/api';
import type { ProfileShelf, PublishedListTitle, ShelfBoardKind } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { tmdbImage, year } from '../../lib/format';
import { bookCoverAt } from '../../lib/links';
import { BookCover } from '../books/books';
import { titleHref, titleName } from '../lists/list-parts';
import { PosterImage } from '../shared/media/media';
import { useSession } from '../shell/providers';

export function useShelf(username: string, enabled = true) {
  const { locale } = useI18n();
  const { session, loading } = useSession();
  return useQuery({
    queryKey: ['shelf', username, session.user?.id ?? null, locale],
    enabled: enabled && !loading,
    queryFn: () => api<ProfileShelf>('/users/' + username + '/shelf'),
  });
}

/** What a place shows, the same for films, series and books. */
export function shelfTitle(title: PublishedListTitle) {
  return {
    name: titleName(title),
    href: titleHref(title),
    sub:
      title.kind === 'media'
        ? (year(title.media.releaseDate) ?? '')
        : [title.book.authors[0], title.book.year].filter(Boolean).join(' · '),
  };
}
function ShelfCover({ title, large = false }: { title: PublishedListTitle; large?: boolean }) {
  return title.kind === 'media' ? (
    <PosterImage
      path={title.media.posterPath}
      title={title.media.title}
      type={title.media.type}
      size={large ? 'w500' : 'w342'}
    />
  ) : (
    <BookCover src={title.book.coverUrl} title={title.book.title} size={large ? 'L' : 'M'} />
  );
}

/** Cover as `--cover`, for spines, backs and the light around a title. */
export function coverStyle(title: PublishedListTitle) {
  // The size the front loads on the board, so it costs no further request.
  const image =
    title.kind === 'media'
      ? tmdbImage(title.media.posterPath, 'w342')
      : bookCoverAt(title.book.coverUrl, 'M');
  return { '--cover': image ? `url("${image}")` : 'none' } as CSSProperties;
}

/**
 * A title as a thing with depth: a case for films, a thicker box for series, a book with its
 * pages. The cover also colours the spine. `children` is the back.
 */
export function ShelfObject({
  kind,
  title,
  large = false,
  turned = false,
  children,
}: {
  kind: ShelfBoardKind;
  title: PublishedListTitle;
  large?: boolean;
  turned?: boolean;
  children?: ReactNode;
}) {
  return (
    <span
      className={'shelf-object is-' + kind.toLowerCase() + (turned ? ' is-turned' : '')}
      style={coverStyle(title)}
    >
      <span className="shelf-face is-front" aria-hidden="true">
        <ShelfCover title={title} large={large} />
      </span>
      <span className="shelf-face is-spine" aria-hidden="true" />
      <span className="shelf-face is-edge" aria-hidden="true" />
      {children}
    </span>
  );
}
