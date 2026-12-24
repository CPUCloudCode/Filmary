'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Film,
  History,
  List as ListIcon,
  Loader2,
  Search,
  Tv,
  UserRound,
  Users,
} from 'lucide-react';
import { Dialog } from '@taleshelf/ui';
import type { QuickCommunity, QuickSearch, QuickSearchScope } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { communityPercent, tmdbImage, year } from '../../../lib/format';
import { useI18n, type MessageKey } from '../../../i18n';
import { startNavigationProgress } from '../../shell/navigation-progress';
import { useSession } from '../../shell/providers';
import { jumpLinks } from '../../shell/site-links';
import { listHref } from '../../lists/list-parts';
import { bookHref, mediaHref } from '../../../lib/links';
import { ChannelAvatar } from '../../community/channel-avatar';
import { VerifiedIcon } from '../../profile/verified-badge';

export function useDebounced<T>(value: T, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

type Kind = 'movie' | 'tv' | 'person' | 'book' | 'list' | 'member' | 'community';
type Group = Exclude<QuickSearchScope, 'all'>;
/** One result row, whatever it is. */
type PaletteItem = {
  key: string;
  href: string;
  title: string;
  meta: string;
  image: string | null;
  kind: Kind;
  score?: number | null;
  verified?: boolean;
  channel?: QuickCommunity;
};
const groups: Group[] = ['titles', 'people', 'books', 'lists', 'members', 'communities'];
const groupKeys: Record<Group, MessageKey> = {
  titles: 'palette.groupTitles',
  people: 'palette.groupPeople',
  books: 'palette.groupBooks',
  lists: 'palette.groupLists',
  members: 'palette.groupMembers',
  communities: 'palette.groupCommunities',
};
const scopeKeys: Record<QuickSearchScope, MessageKey> = {
  all: 'palette.scopeAll',
  ...groupKeys,
};
/** "Show all" for a group: the full search page that has more of it. */
function moreHref(group: Group | 'all', q: string) {
  const query = encodeURIComponent(q);
  return {
    all: '/search?q=' + query,
    titles: '/search?q=' + query,
    people: '/search?type=person&q=' + query,
    books: '/books?q=' + query,
    lists: '/search?type=lists&q=' + query,
    members: '/search?type=user&q=' + query,
    communities: '/community/channels?q=' + query,
  }[group];
}
/** "@name" searches members, "c/name" communities, without TMDB. */
function prefixScope(term: string): QuickSearchScope | null {
  if (term.startsWith('@')) return 'members';
  if (/^c\//i.test(term)) return 'communities';
  return null;
}

/** Recently opened results, kept on this device only (per account), newest first. */
const RECENT_MAX = 6;
function useRecent(owner: string) {
  const storageKey = 'taleshelf.palette.recent.' + owner;
  const [items, setItems] = useState<PaletteItem[]>([]);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      setItems(
        Array.isArray(parsed)
          ? parsed
              .filter(
                (item): item is PaletteItem =>
                  !!item &&
                  typeof item.key === 'string' &&
                  typeof item.href === 'string' &&
                  item.href.startsWith('/') &&
                  typeof item.title === 'string',
              )
              .slice(0, RECENT_MAX)
          : [],
      );
    } catch {
      setItems([]);
    }
  }, [storageKey]);
  const save = (next: PaletteItem[]) => {
    setItems(next);
    try {
      if (next.length) window.localStorage.setItem(storageKey, JSON.stringify(next));
      else window.localStorage.removeItem(storageKey);
    } catch {
      // Private mode or full storage: the list just is not kept.
    }
  };
  return {
    items,
    remember: (item: PaletteItem) =>
      save([item, ...items.filter((entry) => entry.key !== item.key)].slice(0, RECENT_MAX)),
    clear: () => save([]),
  };
}

function Thumb({ item }: { item: PaletteItem }) {
  if (item.kind === 'community' && item.channel)
    return (
      <span className="palette-thumb is-square">
        <ChannelAvatar channel={item.channel} size="sm" />
      </span>
    );
  const round = item.kind === 'person' || item.kind === 'member';
  const Icon =
    item.kind === 'movie'
      ? Film
      : item.kind === 'tv'
        ? Tv
        : item.kind === 'book'
          ? BookOpen
          : item.kind === 'list'
            ? ListIcon
            : item.kind === 'community'
              ? Users
              : UserRound;
  return (
    <span className={'palette-thumb' + (round ? ' is-round' : '')}>
      {item.image ? (
        <img
          src={item.image}
          alt=""
          width={round ? 40 : 34}
          height={round ? 40 : 51}
          loading="lazy"
        />
      ) : (
        <Icon size={16} />
      )}
    </span>
  );
}

export function SearchPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
}) {
  const router = useRouter();
  const { t, tp, typeLabel, department, locale, error: describe } = useI18n();
  const { session } = useSession();
  const listId = useId();
  const [term, setTerm] = useState('');
  const [scope, setScope] = useState<QuickSearchScope>('all');
  const [active, setActive] = useState(0);
  const recent = useRecent(session.user?.id ?? 'guest');
  const trimmed = term.trim();
  const debounced = useDebounced(trimmed);
  const effective = prefixScope(debounced) ?? scope;
  const enabled = open && debounced.replace(/^@|^c\//i, '').length >= 2;
  const query = useQuery({
    queryKey: ['quick-search', locale, effective, debounced],
    enabled,
    staleTime: 5 * 60000,
    // Keep the previous results on screen while the next term loads, so the list does not jump.
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      api<QuickSearch>('/search/quick?' + new URLSearchParams({ q: debounced, scope: effective }), {
        signal,
      }),
  });
  const data = enabled ? query.data : undefined;

  const sections = useMemo(() => {
    if (!data) return [] as { group: Group; items: PaletteItem[] }[];
    const byGroup: Record<Group, PaletteItem[]> = {
      titles: data.titles.map((item) => ({
        key: 'media:' + item.id,
        href: mediaHref(item),
        title: item.title,
        meta: [typeLabel(item.type), year(item.releaseDate), item.genres[0]]
          .filter(Boolean)
          .join(' · '),
        image: tmdbImage(item.posterPath, 'w92'),
        kind: item.type === 'MOVIE' ? 'movie' : 'tv',
        score: communityPercent(item.communityRating),
      })),
      people: data.people.map((person) => ({
        key: 'person:' + person.id,
        href: '/person/' + person.id,
        title: person.name,
        meta: [
          person.department ? department(person.department) : '',
          ...person.knownFor.slice(0, 2),
        ]
          .filter(Boolean)
          .join(' · '),
        image: tmdbImage(person.profilePath, 'w92'),
        kind: 'person',
      })),
      books: data.books.map((book) => ({
        key: 'book:' + book.id,
        href: bookHref({ id: book.id, title: book.title }),
        title: book.title,
        meta: [t('palette.book'), book.author, book.year].filter(Boolean).join(' · '),
        image: book.coverUrl,
        kind: 'book',
      })),
      lists: data.lists.map((list) => ({
        key: 'list:' + list.id,
        href: listHref(list.id),
        title: list.title,
        meta: [
          list.official
            ? t('plist.officialLong')
            : t('search.listBy', { name: list.author ?? t('forum.anonymous') }),
          tp('common.titles', list.count),
        ].join(' · '),
        image: !list.cover
          ? null
          : list.cover.kind === 'media'
            ? tmdbImage(list.cover.media.posterPath, 'w92')
            : list.cover.book.coverUrl,
        kind: 'list',
      })),
      members: data.members.map((member) => ({
        key: 'member:' + member.username,
        href: '/u/' + member.username,
        title: member.displayName,
        meta: '@' + member.username,
        image: member.avatarUrl,
        kind: 'member',
        verified: member.verified,
      })),
      communities: data.communities.map((channel) => ({
        key: 'community:' + channel.slug,
        href: '/community/c/' + channel.slug,
        title: channel.name,
        meta: 'c/' + channel.slug + ' · ' + tp('palette.members', channel.memberCount),
        image: channel.image,
        kind: 'community',
        channel,
      })),
    };
    // A searched name leads with people (TMDB ranked a person first), otherwise with titles.
    const order: Group[] =
      data.lead === 'people' ? ['people', ...groups.filter((group) => group !== 'people')] : groups;
    return order
      .map((group) => ({ group, items: byGroup[group] }))
      .filter((section) => section.items.length);
  }, [data, typeLabel, department, t, tp]);
  // Keyboard order follows the reading order: the main column first, then the side column.
  const items = sections.flatMap((section) => section.items);
  const indexOf = new Map(items.map((item, index) => [item.key, index]));
  const lead = data?.lead === 'people' ? 'people' : 'titles';
  const main = sections.find((section) => section.group === lead);
  const side = sections.filter((section) => section.group !== lead);
  const split = effective === 'all' && !!main && side.length > 0;

  useEffect(() => setActive(0), [debounced, effective]);
  // The list scrolls on short windows: keep the keyboard selection visible.
  useEffect(() => {
    document.getElementById(listId + '-option-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);
  useEffect(() => {
    if (!open) {
      setTerm('');
      setScope('all');
    }
  }, [open]);

  function go(href: string, item?: PaletteItem) {
    if (item) recent.remember({ ...item, channel: item.channel });
    onOpenChange(false);
    startNavigationProgress();
    router.push(href);
  }
  const showing = enabled && !!data && debounced === trimmed ? items : [];
  const recentShown = !enabled ? recent.items : [];
  const navigable = enabled ? showing : recentShown;
  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && navigable.length) {
      event.preventDefault();
      setActive((value) => (value + 1) % navigable.length);
    } else if (event.key === 'ArrowUp' && navigable.length) {
      event.preventDefault();
      setActive((value) => (value - 1 + navigable.length) % navigable.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = navigable[active];
      if (item) go(item.href, item);
      else if (trimmed) go(moreHref(effective, trimmed.replace(/^@|^c\//i, '')));
    }
  }
  const optionId = (index: number) => listId + '-option-' + index;
  const row = (item: PaletteItem, index: number) => (
    <li
      key={item.key}
      id={optionId(index)}
      role="option"
      aria-selected={index === active}
      className={'palette-option is-' + item.kind}
      onMouseEnter={() => setActive(index)}
      onClick={() => go(item.href, item)}
    >
      <Thumb item={item} />
      <span className="palette-text">
        <strong>
          <span className="palette-title">{item.title}</span>
          {item.verified && <VerifiedIcon />}
        </strong>
        <span>{item.meta}</span>
      </span>
      {item.score != null && <span className="palette-score">{item.score}%</span>}
    </li>
  );
  const section = ({ group, items: list }: { group: Group; items: PaletteItem[] }) => (
    <section key={group} className="palette-group" role="presentation">
      <header className="palette-group-head">
        <h3 id={listId + '-' + group}>{t(groupKeys[group])}</h3>
        {effective === 'all' ? (
          <button type="button" className="palette-more" onClick={() => setScope(group)}>
            {t('palette.more')}
          </button>
        ) : null}
      </header>
      <ul role="group" aria-labelledby={listId + '-' + group}>
        {list.map((item) => row(item, indexOf.get(item.key)!))}
      </ul>
    </section>
  );
  const plain = debounced.replace(/^@|^c\//i, '');

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('palette.title')}
      description={t('palette.description')}
      hideHeader
      className={'palette' + (enabled ? ' has-results' : '')}
    >
      <div className="palette-input">
        <Search size={19} aria-hidden="true" />
        <input
          autoFocus
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('palette.placeholder')}
          maxLength={120}
          role="combobox"
          aria-label={t('nav.search')}
          aria-expanded={navigable.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={navigable.length ? optionId(active) : undefined}
        />
        {query.isFetching && enabled && (
          <Loader2 size={17} className="spin" aria-label={t('common.loading')} />
        )}
      </div>
      <div className="palette-scopes" role="group" aria-label={t('palette.scope')}>
        {(['all', ...groups] as QuickSearchScope[]).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={effective === item}
            disabled={!!prefixScope(debounced) && item !== effective}
            onClick={() => setScope(item)}
          >
            {t(scopeKeys[item])}
          </button>
        ))}
      </div>
      {enabled ? (
        <div className="palette-body">
          {query.error && !data ? (
            <p className="palette-empty" role="alert">
              {describe(query.error)}
            </p>
          ) : !data ? (
            <div className="palette-loading" aria-hidden="true">
              {Array.from({ length: 5 }, (_, index) => (
                <span key={index} className="skeleton" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <p className="palette-empty">
              {data.tmdb === 'unconfigured' && (effective === 'titles' || effective === 'people')
                ? t('palette.notConfigured')
                : t('palette.none', { q: plain })}
            </p>
          ) : (
            <div
              id={listId}
              role="listbox"
              aria-label={t('palette.results')}
              className={'palette-results' + (split ? ' is-split' : '')}
            >
              {split ? (
                <>
                  <div className="palette-column is-main" role="presentation">
                    {section(main!)}
                  </div>
                  <div className="palette-column" role="presentation">
                    {side.map(section)}
                  </div>
                </>
              ) : (
                <div className="palette-column" role="presentation">
                  {sections.map(section)}
                </div>
              )}
            </div>
          )}
          {data && data.tmdb === 'unavailable' && (
            <p className="palette-note" role="status">
              {t('palette.tmdbUnavailable')}
            </p>
          )}
        </div>
      ) : (
        <div className="palette-body palette-hints">
          {recentShown.length > 0 && (
            <section className="palette-group">
              <header className="palette-group-head">
                <h3 id={listId + '-recent'}>
                  <History size={13} aria-hidden="true" /> {t('palette.recent')}
                </h3>
                <button type="button" className="palette-more" onClick={recent.clear}>
                  {t('palette.recentClear')}
                </button>
              </header>
              <ul id={listId} role="listbox" aria-labelledby={listId + '-recent'}>
                {recentShown.map((item, index) => (
                  <Fragment key={item.key}>{row(item, index)}</Fragment>
                ))}
              </ul>
            </section>
          )}
          <section className="palette-group">
            <header className="palette-group-head">
              <h3>{t('palette.jump')}</h3>
            </header>
            <div className="palette-shortcuts">
              {jumpLinks
                .filter((link) => !link.account || session.user)
                .map((link) => (
                  <Link key={link.href} href={link.href} onClick={() => onOpenChange(false)}>
                    <link.icon size={16} aria-hidden="true" /> {t(link.key)}
                  </Link>
                ))}
            </div>
          </section>
          <p className="palette-tip">{t('palette.tip')}</p>
        </div>
      )}
      <div className="palette-footer">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> {t('palette.select')} · <kbd>Enter</kbd> {t('palette.open')} · <kbd>Esc</kbd>{' '}
          {t('palette.close')}
        </span>
        {plain.length >= 2 && (
          <Link href={moreHref(effective, plain)} onClick={() => onOpenChange(false)}>
            {effective === 'all'
              ? t('palette.all')
              : t('palette.allIn', { group: t(scopeKeys[effective]) })}{' '}
            <ArrowRight size={14} />
          </Link>
        )}
      </div>
    </Dialog>
  );
}
