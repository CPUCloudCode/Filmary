'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import {
  Bookmark,
  Check,
  Eye,
  Film,
  Heart,
  Loader2,
  Pencil,
  Play,
  Plus,
  Trash2,
  Tv,
} from 'lucide-react';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@taleshelf/ui';
import type { LibraryIndexItem, MediaCard, TrackingStatus } from '@taleshelf/contracts';
import {
  communityPercent,
  scoreTone,
  statusOrder,
  statusTone,
  tmdbImage,
  year,
  type ImageSize,
} from '../../../lib/format';
import { loginHref, useActions, useLibraryIndex } from '../../../lib/hooks';
import { useMediaPending } from '../../../lib/pending';
import { useI18n } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { useEditor } from '../../library/editor/list-editor';
import { useToast } from '../feedback/toast';
import { mediaHref } from '../../../lib/links';

export function Avatar({
  name,
  size = 'md',
  src,
}: {
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  src?: string | null;
}) {
  const [failed, setFailed] = useState(false);
  const letter = (name.trim()[0] ?? '?').toUpperCase();
  // Stable hue per name keeps avatars distinguishable without an uploaded picture.
  const hue = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  if (src && !failed)
    return (
      <span className={'avatar avatar-' + size + ' has-image'} aria-hidden="true">
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
      </span>
    );
  return (
    <span
      className={'avatar avatar-' + size}
      style={{ '--avatar-hue': String(hue) } as React.CSSProperties}
      aria-hidden="true"
    >
      {letter}
    </span>
  );
}
export function PosterImage({
  path,
  title,
  type,
  size = 'w342',
  priority = false,
}: {
  path: string | null;
  title: string;
  type: 'MOVIE' | 'TV';
  size?: ImageSize;
  priority?: boolean;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const src = tmdbImage(path, size);
  if (!src || failed)
    return (
      <span className="poster-fallback" role="img" aria-label={t('card.noPoster', { title })}>
        {type === 'MOVIE' ? (
          <Film size={22} strokeWidth={1.6} />
        ) : (
          <Tv size={22} strokeWidth={1.6} />
        )}
        <span>{title}</span>
      </span>
    );
  return (
    <img
      src={src}
      alt=""
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
export function StatusDot({ status, label }: { status: TrackingStatus; label?: boolean }) {
  const { status: statusLabel } = useI18n();
  return (
    <span className={'status-dot tone-' + statusTone[status]}>{label && statusLabel(status)}</span>
  );
}
export function CommunityScore({ value }: { value: number | null }) {
  const { t } = useI18n();
  const percent = communityPercent(value);
  if (percent === null) return null;
  return (
    <span className={'community-score score-' + scoreTone(percent)} title={t('detail.community')}>
      {percent}%
    </span>
  );
}
/**
 * Sets a status from a quick action. "Planned" for a title that is already further along may
 * contradict recorded viewings, so it opens the editor, which offers the reset to unseen.
 */
function useQuickStatus(media: MediaCard, entry: LibraryIndexItem | undefined) {
  const { t, status: statusLabel, error } = useI18n();
  const actions = useActions();
  const editor = useEditor();
  const toast = useToast();
  return async (status: TrackingStatus) => {
    if (status === 'PLANNING' && entry?.status && entry.status !== 'PLANNING') {
      editor.open(media, { status });
      return;
    }
    try {
      await actions.patch(media.id, { status });
      toast(t('toast.statusSet', { title: media.title, status: statusLabel(status, media.type) }));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
}
/** Quick list action used on cards and detail pages. */
export function StatusMenu({
  media,
  entry,
  trigger,
  align = 'end',
}: {
  media: MediaCard;
  entry: LibraryIndexItem | undefined;
  trigger: ReactNode;
  align?: 'start' | 'end';
}) {
  const { t, status: statusLabel, error } = useI18n();
  const actions = useActions();
  const editor = useEditor();
  const toast = useToast();
  // A second click while a slow save (e.g. completing a long series) runs would race it.
  const pending = useMediaPending(media.id);
  const setStatus = useQuickStatus(media, entry);
  async function run(task: () => Promise<unknown>, message: string) {
    try {
      await task();
      toast(message);
    } catch (failure) {
      toast(error(failure), 'error');
    }
  }
  return (
    <Menu>
      <MenuTrigger asChild>{trigger}</MenuTrigger>
      <MenuContent align={align}>
        <MenuLabel>{entry?.status ? t('menu.changeStatus') : t('menu.addTo')}</MenuLabel>
        <MenuRadioGroup
          value={entry?.status ?? ''}
          onValueChange={(value) => void setStatus(value as TrackingStatus)}
        >
          {statusOrder.map((status) => (
            <MenuRadioItem key={status} value={status} disabled={pending}>
              <StatusDot status={status} />
              {statusLabel(status, media.type)}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem
          disabled={pending}
          onSelect={() =>
            void run(
              // A heart never puts a title on a list by itself.
              () => actions.patch(media.id, { favorite: !entry?.favorite }),
              entry?.favorite ? t('toast.favRemoved') : t('toast.favAdded', { title: media.title }),
            )
          }
        >
          <Heart size={15} fill={entry?.favorite ? 'currentColor' : 'none'} />
          {entry?.favorite ? t('menu.favOff') : t('menu.favOn')}
        </MenuItem>
        <MenuItem onSelect={() => editor.open(media)}>
          <Pencil size={15} /> {entry?.status ? t('menu.editEntry') : t('menu.addDetails')}
        </MenuItem>
        {entry && (
          <MenuItem
            className="menu-danger"
            disabled={pending}
            onSelect={() =>
              void run(() => actions.remove(media.id), t('toast.removed', { title: media.title }))
            }
          >
            <Trash2 size={15} /> {t('menu.removeEntry')}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}
function QuickAdd({ media, entry }: { media: MediaCard; entry: LibraryIndexItem | undefined }) {
  const { session } = useSession();
  const { t, status } = useI18n();
  const editor = useEditor();
  const actions = useActions();
  const toast = useToast();
  const { error } = useI18n();
  const pending = useMediaPending(media.id);
  if (!session.user)
    return (
      <a
        className="card-quick"
        href={loginHref(mediaHref(media))}
        aria-label={t('card.loginToSave', { title: media.title })}
      >
        <Plus size={16} />
      </a>
    );
  if (!entry?.status)
    return (
      <button
        type="button"
        className="card-quick"
        aria-label={t('card.add', { title: media.title })}
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => {
          if (session.user?.quickAdd)
            void actions
              .patch(media.id, { status: 'PLANNING' })
              .then(() => toast(t('toast.planned', { title: media.title })))
              .catch((failure: unknown) => toast(error(failure), 'error'));
          else editor.open(media);
        }}
      >
        {pending ? <Loader2 size={15} className="spin" /> : <Plus size={16} />}
      </button>
    );
  return (
    <StatusMenu
      media={media}
      entry={entry}
      trigger={
        <button
          type="button"
          className={
            'card-quick' + (entry?.status ? ' is-saved tone-' + statusTone[entry.status] : '')
          }
          aria-label={
            entry?.status
              ? t('card.change', { title: media.title, status: status(entry.status, media.type) })
              : t('card.add', { title: media.title })
          }
          aria-busy={pending || undefined}
        >
          {pending ? (
            <Loader2 size={15} className="spin" />
          ) : entry?.status ? (
            <Check size={15} strokeWidth={2.6} />
          ) : (
            <Plus size={16} strokeWidth={2.4} />
          )}
        </button>
      }
    />
  );
}
/**
 * Hover shortcuts on a poster (pointer devices): planned, watching (series), seen and the
 * editor. The current status is pressed; pressing it again opens the editor.
 */
function CardActions({ media, entry }: { media: MediaCard; entry: LibraryIndexItem | undefined }) {
  const { session } = useSession();
  const { t, status: statusLabel } = useI18n();
  const editor = useEditor();
  const pending = useMediaPending(media.id);
  const setStatus = useQuickStatus(media, entry);
  if (!session.user) return null;
  const choices: { status: TrackingStatus; icon: ReactNode }[] = [
    { status: 'PLANNING', icon: <Bookmark size={15} /> },
    ...(media.type === 'TV' ? [{ status: 'WATCHING' as const, icon: <Play size={14} /> }] : []),
    { status: 'COMPLETED', icon: <Eye size={15} /> },
  ];
  return (
    <div className="card-actions" role="group" aria-label={t('card.quick', { title: media.title })}>
      {choices.map(({ status, icon }) => {
        const label = statusLabel(status, media.type);
        const on = entry?.status === status;
        return (
          <button
            key={status}
            type="button"
            className={'card-action tone-' + statusTone[status] + (on ? ' is-on' : '')}
            aria-pressed={on}
            aria-label={t('card.quickStatus', { status: label, title: media.title })}
            title={label}
            disabled={pending}
            onClick={() => (on ? editor.open(media) : void setStatus(status))}
          >
            {icon}
          </button>
        );
      })}
      <button
        type="button"
        className="card-action"
        aria-label={t('card.quickEdit', { title: media.title })}
        title={t('card.quickEditShort')}
        onClick={() => editor.open(media)}
      >
        <Pencil size={14} />
      </button>
    </div>
  );
}
export function MediaCardView({
  media,
  entry,
  priority = false,
  rank,
}: {
  media: MediaCard;
  entry?: LibraryIndexItem;
  priority?: boolean;
  rank?: number;
}) {
  const { t, tp, f, typeLabel, production, status } = useI18n();
  const [side, setSide] = useState<'right' | 'left'>('right');
  const details = [
    typeLabel(media.type),
    media.type === 'MOVIE'
      ? f.runtime(media.runtimeMinutes)
      : media.episodeCount
        ? tp('common.episodes', media.episodeCount)
        : null,
    production(media.productionStatus),
  ].filter(Boolean);
  return (
    <article
      className="card"
      onMouseEnter={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        setSide(rect.right + 320 > window.innerWidth ? 'left' : 'right');
      }}
    >
      <div className="card-cover">
        <Link href={mediaHref(media)} tabIndex={-1} aria-hidden="true" className="card-cover-link">
          <PosterImage
            path={media.posterPath}
            title={media.title}
            type={media.type}
            priority={priority}
          />
        </Link>
        {rank !== undefined && <span className="card-rank">#{rank}</span>}
        {entry?.status && (
          <span
            className={'card-status tone-' + statusTone[entry.status]}
            title={status(entry.status, media.type)}
          />
        )}
        {entry?.favorite && (
          <span className="card-heart" aria-label={t('common.favorite')}>
            <Heart size={12} fill="currentColor" />
          </span>
        )}
        <CardActions media={media} entry={entry} />
        <QuickAdd media={media} entry={entry} />
      </div>
      <h3 className="card-title">
        <Link href={mediaHref(media)}>{media.title}</Link>
      </h3>
      <p className="card-meta">
        {[year(media.releaseDate), media.genres[0]].filter(Boolean).join(' · ') ||
          typeLabel(media.type)}
      </p>
      <div className={'card-pop pop-' + side} aria-hidden="true">
        <div className="pop-head">
          <span>{year(media.releaseDate) ?? t('common.dateOpen')}</span>
          <CommunityScore value={media.communityRating} />
        </div>
        <p className="pop-details">{details.join(' · ')}</p>
        {media.genres.length > 0 && (
          <div className="pop-genres">
            {media.genres.slice(0, 3).map((genre) => (
              <span key={genre}>{genre}</span>
            ))}
          </div>
        )}
        {media.overview && <p className="pop-overview">{media.overview}</p>}
      </div>
    </article>
  );
}
export function MediaGrid({
  items,
  variant = 'auto',
  ranked = false,
  offset = 0,
}: {
  items: MediaCard[];
  variant?: 'auto' | 'row';
  ranked?: boolean;
  offset?: number;
}) {
  const { map } = useLibraryIndex();
  return (
    <div className={'media-grid' + (variant === 'row' ? ' media-grid-row' : '')}>
      {items.map((media, index) => (
        <MediaCardView
          key={media.id}
          media={media}
          entry={map.get(media.id)}
          priority={index < 6 && offset === 0}
          rank={ranked ? offset + index + 1 : undefined}
        />
      ))}
    </div>
  );
}
export function SkeletonGrid({
  count = 12,
  variant = 'auto',
}: {
  count?: number;
  variant?: 'auto' | 'row';
}) {
  return (
    <div className={'media-grid' + (variant === 'row' ? ' media-grid-row' : '')} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="card card-skeleton">
          <div className="card-cover skeleton" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
      ))}
    </div>
  );
}
export function Section({
  title,
  href,
  hrefLabel,
  children,
  id,
}: {
  title: string;
  href?: string;
  hrefLabel?: string;
  children: ReactNode;
  id?: string;
}) {
  const { t } = useI18n();
  const headingId = id ?? 'section-' + title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return (
    <section className="section" aria-labelledby={headingId}>
      <header className="section-head">
        <h2 id={headingId}>{title}</h2>
        {href && (
          <Link href={href} className="section-link">
            {hrefLabel ?? t('common.showAll')}
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}
