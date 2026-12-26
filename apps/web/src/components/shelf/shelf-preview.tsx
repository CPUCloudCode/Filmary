'use client';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import type { PublicProfile } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { TitleCover, titleName } from '../lists/list-parts';
import { useShelf } from './shelf-parts';

/** The shelf in small on the profile overview: one board for everything, or one each when narrow. */
export function ShelfPreview({ profile }: { profile: PublicProfile }) {
  const { t } = useI18n();
  const { data } = useShelf(profile.username, profile.access.favorites);
  const boards = data?.boards.filter(({ items }) => items.length) ?? [];
  // An extra on top of the page: it stays away while loading and when there is nothing to see.
  if (!data || (!boards.length && !profile.isSelf)) return null;
  const base = '/u/' + profile.username + '/shelf';
  return (
    <section className="panel shelf-preview" aria-labelledby="shelf-preview-title">
      <div className="panel-head">
        <h2 id="shelf-preview-title">{t('shelf.previewTitle')}</h2>
        <Link href={base} className="section-link">
          {t(boards.length ? 'common.open' : 'shelf.previewStart')}
        </Link>
      </div>
      {boards.length ? (
        <div
          className="shelf-preview-boards"
          data-style={profile.shelfStyle}
          style={
            {
              '--groups': boards.length,
              '--titles': boards.reduce((sum, { items }) => sum + items.length, 0),
            } as CSSProperties
          }
        >
          {boards.map(({ kind, items }) => (
            <div key={kind}>
              <h3>{t(`shelf.board.${kind}`)}</h3>
              <ul>
                {items.map(({ id, title }) => (
                  <li key={id}>
                    <Link href={base + '?item=' + id} title={titleName(title)}>
                      <TitleCover item={title} />
                      <span className="sr-only">{titleName(title)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted small">{t('shelf.previewEmpty')}</p>
      )}
    </section>
  );
}
