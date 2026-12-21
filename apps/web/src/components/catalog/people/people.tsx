'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Building2, Heart, Library, Loader2, Tv, UserRound, VenetianMask } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import {
  characterFavoriteId,
  parseCharacterFavoriteId,
  type Credit,
  type EntityRef,
  type FavoriteKind,
  type PersonPreview,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { ageOn, tmdbImage } from '../../../lib/format';
import { loginHref, useActions, useFavorites } from '../../../lib/hooks';
import { useI18n } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { useToast } from '../../shared/feedback/toast';

/** Hover card with a short person preview; loads lazily after a short delay. */
function PersonPopover({ id, open, place }: { id: number; open: boolean; place: string }) {
  const { t, f, department } = useI18n();
  const query = useQuery({
    queryKey: ['person-preview', id],
    enabled: open,
    staleTime: 3600000,
    queryFn: () => api<PersonPreview>('/people/' + id + '/preview'),
  });
  if (!open) return null;
  const person = query.data;
  const image = tmdbImage(person?.profilePath, 'w185');
  return (
    <div className={'person-pop ' + place} aria-hidden="true">
      {!person ? (
        <div className="person-pop-loading">
          {query.isError ? t('common.notAvailable') : <Loader2 size={18} className="spin" />}
        </div>
      ) : (
        <>
          <div className="person-pop-head">
            <span className="person-pop-photo">
              {image ? <img src={image} alt="" /> : <UserRound size={22} />}
            </span>
            <span>
              <strong>{person.name}</strong>
              <span>{department(person.department)}</span>
              {person.birthday && (
                <span>
                  {f.date(person.birthday)}
                  {' · '}
                  {t('person.age', { age: ageOn(person.birthday, person.deathday) })}
                  {person.deathday ? ' †' : ''}
                </span>
              )}
            </span>
          </div>
          {person.biography && <p className="person-pop-bio">{person.biography}</p>}
          {person.knownFor.length > 0 && (
            <p className="person-pop-known">
              <span>{t('person.knownFor')}</span> {person.knownFor.join(' · ')}
            </p>
          )}
        </>
      )}
    </div>
  );
}
function useHover() {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState('below start');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const handlers = {
    onMouseEnter(event: React.MouseEvent<HTMLElement>) {
      if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
      const rect = event.currentTarget.getBoundingClientRect();
      setPlace(
        (rect.bottom + 300 > window.innerHeight ? 'above' : 'below') +
          ' ' +
          (rect.left + 330 > window.innerWidth ? 'end' : 'start'),
      );
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setOpen(true), 350);
    },
    onMouseLeave() {
      window.clearTimeout(timer.current);
      setOpen(false);
    },
  };
  return { open, place, handlers };
}
export function PersonLink({ person, children }: { person: EntityRef; children?: ReactNode }) {
  const { open, place, handlers } = useHover();
  return (
    <span className="hover-anchor" {...handlers}>
      <Link href={'/person/' + person.id} className="entity-link">
        {children ?? person.name}
      </Link>
      <PersonPopover id={person.id} open={open} place={place} />
    </span>
  );
}
export function CompanyLink({ entity, kind }: { entity: EntityRef; kind: 'COMPANY' | 'NETWORK' }) {
  return (
    <Link
      href={(kind === 'COMPANY' ? '/company/' : '/network/') + entity.id}
      className="entity-link"
    >
      {entity.name}
    </Link>
  );
}
/**
 * A cast or crew card. With `mediaId` (cast only), signed-in members can save the role as a
 * favourite character, independently of the actor.
 */
export function CreditCard({ credit, mediaId }: { credit: Credit; mediaId?: string }) {
  const { tp } = useI18n();
  const { session } = useSession();
  const { open, place, handlers } = useHover();
  const image = tmdbImage(credit.profilePath, 'w185');
  const character = mediaId && session.user && credit.role.trim() ? mediaId : null;
  return (
    <li className="credit-item" {...handlers}>
      {character && <CharacterFavoriteButton mediaId={character} credit={credit} />}
      <Link href={'/person/' + credit.id} className={'credit' + (character ? ' has-fav' : '')}>
        <span className="credit-photo">
          {image ? (
            <img src={image} alt="" loading="lazy" />
          ) : (
            <UserRound size={20} aria-hidden="true" />
          )}
        </span>
        <span className="credit-text">
          <strong>{credit.name}</strong>
          {credit.role && <span>{credit.role}</span>}
          {credit.episodes ? (
            <span className="credit-episodes">{tp('common.episodes', credit.episodes)}</span>
          ) : null}
        </span>
      </Link>
      <PersonPopover id={credit.id} open={open} place={place} />
    </li>
  );
}
function CharacterFavoriteButton({ mediaId, credit }: { mediaId: string; credit: Credit }) {
  const { t, error } = useI18n();
  const favorites = useFavorites();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const id = characterFavoriteId(mediaId, credit.id);
  const on = favorites.has('CHARACTER', id);
  const name = credit.role.trim();
  const label = t(on ? 'fav.characterRemove' : 'fav.characterAdd', { name });
  return (
    <button
      type="button"
      className={'credit-fav' + (on ? ' is-on' : '')}
      aria-pressed={on}
      aria-label={label}
      title={label}
      disabled={busy || favorites.query.isPending}
      onClick={() => {
        setBusy(true);
        actions
          .favorite('CHARACTER', id, !on)
          .then(() => toast(t(on ? 'toast.favEntityRemoved' : 'toast.favEntity', { name })))
          .catch((failure: unknown) => toast(error(failure), 'error'))
          .finally(() => setBusy(false));
      }}
    >
      <Heart size={14} fill={on ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  );
}
export function EntityAvatar({
  kind,
  path,
  name,
}: {
  kind: FavoriteKind;
  path: string | null;
  name: string;
}) {
  // Author pictures and series covers are Taleshelf or Hardcover URLs; the rest are TMDB paths.
  const image =
    kind === 'AUTHOR' || kind === 'BOOK_SERIES'
      ? path
      : tmdbImage(path, kind === 'PERSON' || kind === 'CHARACTER' ? 'w185' : 'w154');
  const Icon =
    kind === 'CHARACTER'
      ? VenetianMask
      : kind === 'BOOK_SERIES'
        ? Library
        : kind === 'PERSON' || kind === 'AUTHOR'
          ? UserRound
          : kind === 'NETWORK'
            ? Tv
            : Building2;
  return (
    <span className={'entity-avatar entity-' + kind.toLowerCase()}>
      {image ? <img src={image} alt="" loading="lazy" /> : <Icon size={20} aria-label={name} />}
    </span>
  );
}
/** Where a favourite person, character (its title), studio, network or author lives. */
export function favoriteHref(item: { kind: FavoriteKind; externalId: string }) {
  if (item.kind === 'CHARACTER') {
    const ref = parseCharacterFavoriteId(item.externalId);
    return ref ? '/media/' + ref.mediaId + '?tab=cast' : '/';
  }
  const base = {
    PERSON: '/person/',
    COMPANY: '/company/',
    NETWORK: '/network/',
    AUTHOR: '/books/authors/',
    BOOK_SERIES: '/books/series/',
  }[item.kind];
  return base + item.externalId;
}
export function FavoriteEntityButton({
  kind,
  id,
  name,
}: {
  kind: FavoriteKind;
  id: number | string;
  name: string;
}) {
  const { session } = useSession();
  const { t, error } = useI18n();
  const favorites = useFavorites();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const path = usePathname();
  const on = favorites.has(kind, id);
  if (!session.user)
    return (
      <Button asChild variant="secondary">
        <a href={loginHref(path)}>
          <Heart size={16} /> {t('person.favAdd')}
        </a>
      </Button>
    );
  return (
    <Button
      variant="secondary"
      className={'favorite-button' + (on ? ' is-on' : '')}
      aria-pressed={on}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        actions
          .favorite(kind, id, !on)
          .then(() => toast(t(on ? 'toast.favEntityRemoved' : 'toast.favEntity', { name })))
          .catch((failure: unknown) => toast(error(failure), 'error'))
          .finally(() => setBusy(false));
      }}
    >
      <Heart size={16} fill={on ? 'currentColor' : 'none'} />
      {on ? t('person.favRemove') : t('person.favAdd')}
    </Button>
  );
}
