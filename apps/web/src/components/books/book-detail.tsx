'use client';
import { CriteriaCompare } from '../library/editor/rating-criteria';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useId, useState, type ReactNode } from 'react';
import {
  Bookmark,
  BookOpen,
  BookPlus,
  Check,
  Clock,
  Eye,
  ExternalLink,
  Heart,
  ListPlus,
  Loader2,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  SearchX,
  Star,
  Users,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type {
  BookCommunityStats,
  BookDetail as Detail,
  BookEdition,
  BookFieldSource,
  BookFriendEntry,
  BookLibraryEntry,
  BookRelated,
  BookRelatedItem,
} from '@taleshelf/contracts';
import { ApiError, api } from '@taleshelf/ui/api';
import {
  bookLanguage,
  editionLanguages,
  entryInput,
  localizeBook,
  providerNames,
  type LocalizedCharacter,
  readingOrder,
  readingTone,
  useBookActions,
  type ReadingStatus,
} from '../../lib/books';
import { scoreTone } from '../../lib/format';
import { CharacterPortrait, SpoilerText, withoutSpoilers } from './contributions/book-fields';
import { characterGroup, sortCharacters, type CharacterGroup } from '../../lib/book-changes';
import { ChangeHistory } from './contributions/book-history';
import { SeriesSection, SimilarBooks } from './book-series';
import { BookAdaptations } from '../catalog/media-sources';
import { loginHref } from '../../lib/hooks';
import { bookHref, useCanonicalPath } from '../../lib/links';
import { useScore } from '../../lib/score';
import { useI18n, type MessageKey } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { useSession } from '../shell/providers';
import { Avatar } from '../shared/media/media';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { ScrollStrip } from '../shared/media/scroll-strip';
import {
  BookCover,
  BookEntryEditor,
  ReadingProgress,
  ReadingStatusDot,
  shownSource,
  useOwnEntry,
  useReadingLabel,
} from './books';
import { BookReviewsSection } from './book-community';
import { useBookHeart, useQuickBookStatus } from './book-actions';
import { ForumDiscussions } from '../community/forum-discussions';
import { MediaCommunities } from '../community/community-extras';
import { TitleLists } from '../lists/title-lists';
import type { ContributionTarget } from './contributions/book-proposals';
import { BookListDialog } from './book-shelf';
import { SharedExtrasButton } from '../library/shared-extras';

type Tab = 'overview' | 'characters' | 'editions' | 'reviews' | 'history';
/** "Quelle: Google Books" under a value; approved corrections are credited to the community. */
function Origin({ source }: { source: BookFieldSource | undefined }) {
  const { t } = useI18n();
  if (!source) return null;
  return (
    <span className="book-origin">
      {source === 'local'
        ? t('books.originLocal')
        : t('books.origin', { source: providerNames[source] })}
    </span>
  );
}
/** Characters with spoiler protection: names marked as spoilers stay hidden until opened. */
function Characters({
  characters,
  onPropose,
}: {
  characters: LocalizedCharacter[];
  onPropose: (() => void) | null;
}) {
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  const [filter, setFilter] = useState('');
  const [group, setGroup] = useState<CharacterGroup>('all');
  const hidden = characters.filter((item) => item.spoiler).length;
  const needle = filter.trim().toLocaleLowerCase();
  const sorted = sortCharacters(characters);
  // Role filters only appear once roles exist; empty groups are not offered.
  const counts = sorted.reduce<Record<string, number>>((all, item) => {
    if (revealed || !item.spoiler)
      all[characterGroup(item.role)] = (all[characterGroup(item.role)] ?? 0) + 1;
    return all;
  }, {});
  const groups = (['main', 'supporting', 'mentioned'] as const).filter((key) => counts[key]);
  const shown = sorted.filter(
    (item) =>
      (revealed || !item.spoiler) &&
      (group === 'all' || characterGroup(item.role) === group) &&
      (!needle ||
        [item.name, item.originalName ?? '', withoutSpoilers(item.description, '')]
          .join(' ')
          .toLocaleLowerCase()
          .includes(needle)),
  );
  return (
    <section className="book-characters" aria-labelledby="book-characters-title">
      <header className="book-section-head">
        <h2 id="book-characters-title">
          <Users size={18} aria-hidden="true" /> {t('books.characters')}
        </h2>
        {onPropose && (
          <Button variant="secondary" size="sm" onClick={onPropose}>
            <Plus size={15} /> {t('books.addCharacters')}
          </Button>
        )}
      </header>
      {groups.length > 1 && (
        <div className="segmented small character-groups" role="group">
          {(['all', ...groups] as CharacterGroup[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={group === key}
              onClick={() => setGroup(key)}
            >
              {t(('books.charGroup.' + key) as MessageKey)}
              {key !== 'all' && <span className="count">{counts[key]}</span>}
            </button>
          ))}
        </div>
      )}
      {characters.length > 12 && (
        <input
          type="search"
          className="book-character-filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder={t('books.filterCharacters')}
          aria-label={t('books.filterCharacters')}
        />
      )}
      {characters.length ? (
        <ul className="character-grid">
          {shown.map((item) => (
            <CharacterTile key={item.name} item={item} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={Users} title={t('books.noCharacters')} compact>
          <p>{t('books.noCharactersText')}</p>
        </EmptyState>
      )}
      {hidden > 0 && !revealed && (
        <button type="button" className="text-button" onClick={() => setRevealed(true)}>
          <Eye size={14} aria-hidden="true" /> {t('books.showSpoilerCharacters', { count: hidden })}
        </button>
      )}
    </section>
  );
}
/** One character: portrait beside name and role, long text shortened and opened in place. */
function CharacterTile({ item }: { item: LocalizedCharacter }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // Long descriptions start as a short preview; the rest opens in place.
  const long = withoutSpoilers(item.description, '').length > 160;
  const textId = useId();
  return (
    <li className={'character-tile' + (item.spoiler ? ' is-spoiler' : '')}>
      <CharacterPortrait
        className="character-tile-image"
        name={item.name}
        image={item.image ?? null}
      />
      <div className="character-tile-body">
        <div className="character-tile-head">
          <strong>{item.name}</strong>
          {item.originalName && <small className="muted">{item.originalName}</small>}
          <span className={'character-tile-role' + (item.role ? '' : ' is-unknown')}>
            {item.role
              ? t(('books.charRole.' + item.role) as MessageKey)
              : t('books.char.roleUnknown')}
          </span>
        </div>
        {item.description && (
          <div id={textId} className={'character-tile-text' + (long && !open ? ' is-clamped' : '')}>
            <SpoilerText text={item.description} />
          </div>
        )}
        {long && (
          <button
            type="button"
            className="text-button character-tile-more"
            aria-expanded={open}
            aria-controls={textId}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? t('detail.less') : t('detail.more')}
          </button>
        )}
      </div>
    </li>
  );
}
/** "Auf Liste": own book lists with a tick per list, plus creating a new one. */
function ListsButton({ bookId }: { bookId: string }) {
  const { t, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['book-membership', bookId],
    enabled: open,
    queryFn: () =>
      api<{ items: { id: string; name: string; visibility: string; contains: boolean }[] }>(
        '/books/' + bookId + '/lists',
      ),
  });
  async function toggle(id: string, contains: boolean) {
    setBusy(id);
    try {
      if (contains) await actions.removeFromList(id, bookId);
      else await actions.addToList(id, bookId);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <ListPlus size={15} /> {t('books.list.add')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('books.list.add')}
        size="sm"
        closeLabel={t('common.close')}
      >
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !query.data ? (
          <div className="skeleton skeleton-block" />
        ) : (
          <ul className="list-membership">
            {query.data.items.map((list) => (
              <li key={list.id}>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={list.contains}
                    disabled={busy === list.id}
                    onChange={() => void toggle(list.id, list.contains)}
                  />
                  {list.visibility === 'PRIVATE' && (
                    <Lock size={13} aria-label={t('lists.private')} />
                  )}
                  {list.name}
                </label>
              </li>
            ))}
            {!query.data.items.length && <li className="muted small">{t('books.list.none')}</li>}
          </ul>
        )}
        <div className="button-row end">
          <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
            <Plus size={14} /> {t('books.list.new')}
          </Button>
        </div>
      </Dialog>
      {creating && (
        <BookListDialog
          list={null}
          onClose={() => setCreating(false)}
          onSaved={(list) => void actions.addToList(list.id, bookId)}
        />
      )}
    </>
  );
}
/** Friends' avatars with their status, next to the reading state (like on film pages). */
function FriendsStrip({ friends, onOpen }: { friends: BookFriendEntry[]; onOpen: () => void }) {
  const { t, tp } = useI18n();
  const label = useReadingLabel();
  const score = useScore();
  if (!friends.length) return null;
  return (
    <button type="button" className="title-friends book-friends-strip" onClick={onOpen}>
      <span className="title-friend-avatars">
        {friends.slice(0, 6).map((friend) => (
          <span
            key={friend.user.username}
            className="title-friend"
            title={
              friend.user.displayName +
              ' · ' +
              (friend.status ? label(friend.status) : t('common.favorite')) +
              (friend.rating !== null ? ' · ' + score.show(friend.rating) : '')
            }
          >
            <Avatar name={friend.user.displayName} src={friend.user.avatarUrl} size="sm" />
            {friend.status && <span className={'status-dot tone-' + readingTone[friend.status]} />}
          </span>
        ))}
      </span>
      <span>
        {friends.length > 1
          ? tp('books.friendsHave', friends.length - 1, { name: friends[0]!.user.displayName })
          : t('books.friendHas', { name: friends[0]!.user.displayName })}
      </span>
    </button>
  );
}
/** Friends with this book, their status, score, progress and review. */
function FriendsSection({ friends }: { friends: BookFriendEntry[] }) {
  const { t } = useI18n();
  const score = useScore();
  if (!friends.length) return null;
  return (
    <section className="book-friends" id="book-friends" aria-labelledby="book-friends-title">
      <h3 id="book-friends-title">{t('books.friends')}</h3>
      <ul>
        {friends.map((friend) => (
          <li key={friend.user.username}>
            <Link href={'/u/' + friend.user.username} className="book-friend-user">
              <Avatar name={friend.user.displayName} src={friend.user.avatarUrl} size="sm" />
              <span>{friend.user.displayName}</span>
            </Link>
            {friend.status && <ReadingStatusDot status={friend.status} />}
            {friend.progressPercent !== null &&
              friend.status !== 'COMPLETED' &&
              friend.status !== 'PLANNING' && (
                <span className="muted small">{friend.progressPercent} %</span>
              )}
            {friend.favorite && (
              <Heart
                size={13}
                fill="currentColor"
                className="shelf-heart"
                aria-label={t('common.favorite')}
              />
            )}
            {friend.rating !== null && (
              <span className={'shelf-score score-' + scoreTone(friend.rating)}>
                {score.show(friend.rating)}
              </span>
            )}
            {friend.reviewId && (
              <Link href={'/books/reviews/' + friend.reviewId} className="text-link small">
                <MessageSquare size={13} aria-hidden="true" /> {t('books.friendReview')}
              </Link>
            )}
            <SharedExtrasButton
              extras={friend.shared}
              label={t('extras.showBy', { name: friend.user.displayName })}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
/** Taleshelf's own figures (from five readers on) and credited Hardcover aggregates. */
function CommunityFacts({ book, stats }: { book: Detail; stats: BookCommunityStats | undefined }) {
  const { t, f, locale } = useI18n();
  const score = useScore();
  const label = useReadingLabel();
  const external = book.provenance.externalStats.filter((item) => shownSource(item.provider));
  const total = stats?.statuses.reduce((sum, item) => sum + item.count, 0) ?? 0;
  return (
    <div className="book-community-facts">
      <h3>{t('books.taleshelfStats')}</h3>
      {!stats ? (
        <div className="skeleton skeleton-line" />
      ) : stats.available ? (
        <>
          <div className="book-score-row">
            {stats.weightedScore !== null ? (
              <span className={'book-score-big score-' + scoreTone(stats.weightedScore)}>
                {score.show(stats.weightedScore)}
                <small>{score.suffix}</small>
              </span>
            ) : (
              <span className="muted small">
                {t('books.fewRatings', { count: stats.threshold })}
              </span>
            )}
            <dl className="book-mini-facts">
              <div>
                <dt>{t('books.ratingsCount')}</dt>
                <dd>{f.number(stats.scored)}</dd>
              </div>
              <div>
                <dt>{t('books.readersCount')}</dt>
                <dd>{f.number(stats.readers)}</dd>
              </div>
              <div>
                <dt>{t('books.favoritesCount')}</dt>
                <dd>{f.number(stats.favorites)}</dd>
              </div>
              <div>
                <dt>{t('books.reviewsCount')}</dt>
                <dd>{f.number(stats.reviews)}</dd>
              </div>
            </dl>
          </div>
          {total > 0 && (
            <div
              className="book-status-bar"
              role="img"
              aria-label={stats.statuses
                .map((item) => label(item.status) + ': ' + item.count)
                .join(', ')}
            >
              {readingOrder
                .map((status) => stats.statuses.find((item) => item.status === status))
                .filter((item): item is NonNullable<typeof item> => !!item)
                .map((item) => (
                  <span
                    key={item.status}
                    className={'tone-' + readingTone[item.status]}
                    style={{ flexGrow: item.count }}
                    title={label(item.status) + ': ' + item.count}
                  />
                ))}
            </div>
          )}
        </>
      ) : (
        <p className="muted small">{t('books.communityHidden', { count: stats.threshold })}</p>
      )}
      {external.map((item) => (
        <p key={item.provider} className="book-external-stat">
          {item.rating !== null && (
            <span>
              <Star size={13} fill="currentColor" aria-hidden="true" />{' '}
              {new Intl.NumberFormat(intlLocales[locale], {
                minimumFractionDigits: 1,
                maximumFractionDigits: 2,
              }).format(item.rating)}{' '}
              / 5
            </span>
          )}
          {item.ratingsCount !== null && (
            <span>{t('books.externalRatings', { count: f.number(item.ratingsCount) })}</span>
          )}
          {item.readers !== null && (
            <span>{t('books.externalReaders', { count: f.number(item.readers) })}</span>
          )}
          <span className="muted">
            {item.url ? (
              <a href={item.url} target="_blank" rel="noreferrer">
                {t('books.externalCredit', { source: providerNames[item.provider] })}
              </a>
            ) : (
              t('books.externalCredit', { source: providerNames[item.provider] })
            )}
          </span>
        </p>
      ))}
    </div>
  );
}
/** A horizontal shelf of catalog books (series, author). */
function RelatedShelf({
  title,
  items,
  current,
  series,
}: {
  title: string;
  items: BookRelatedItem[];
  current: string;
  series?: boolean;
}) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <section className="book-related" aria-label={title}>
      <h3>{title}</h3>
      <ScrollStrip className="book-related-list" label={title}>
        {items.map((item) => (
          <li key={item.id} className={item.id === current ? 'is-current' : undefined}>
            <Link href={bookHref(item)} aria-current={item.id === current ? 'page' : undefined}>
              <span className="book-related-cover">
                <BookCover src={item.coverUrl} title={item.title} size="S" />
                {series && item.seriesPosition && (
                  <span className="book-card-rank">{item.seriesPosition}</span>
                )}
              </span>
              <span className="book-related-title">{item.title}</span>
              <span className="muted small">
                {item.id === current ? t('books.thisBook') : item.firstPublishedYear}
              </span>
            </Link>
          </li>
        ))}
      </ScrollStrip>
    </section>
  );
}
/** Linked sources with their age, plus the explicit sync action for signed-in readers. */
function SourcesPanel({ book }: { book: Detail }) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const actions = useBookActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const moderator = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const wait = book.provenance.refreshAvailableAt;
  const blocked = !moderator && !!wait && new Date(wait).getTime() > Date.now();
  // One line per provider: a provider may deliver the work and several editions as separate
  // records; the newest fetch date and the number of records summarise them.
  const sources = Object.values(
    book.provenance.sources
      .filter((item) => shownSource(item.provider))
      .reduce<Record<string, (typeof book.provenance.sources)[number] & { records: number }>>(
        (groups, item) => {
          const current = groups[item.provider];
          groups[item.provider] = current
            ? {
                ...current,
                url: current.url ?? item.url,
                fetchedAt: item.fetchedAt > current.fetchedAt ? item.fetchedAt : current.fetchedAt,
                records: current.records + 1,
              }
            : { ...item, records: 1 };
          return groups;
        },
        {},
      ),
  );
  return (
    <div className="book-sources">
      <h3>{t('books.sources')}</h3>
      {sources.length ? (
        <ul>
          {sources.map((item) => (
            <li key={item.provider}>
              {item.url ? (
                <a href={item.url} target="_blank" rel="noreferrer">
                  {providerNames[item.provider]} <ExternalLink size={12} aria-hidden="true" />
                </a>
              ) : (
                <span>{providerNames[item.provider]}</span>
              )}
              <span className="muted small">
                {t('books.fetchedAt', { date: f.date(item.fetchedAt.slice(0, 10)) ?? '' })}
                {item.records > 1 && ' · ' + t('books.sourceRecords', { count: item.records })}
                {item.expiresAt && ' · ' + t('books.expiresSoon')}
              </span>
            </li>
          ))}
        </ul>
      ) : book.provenance.providerUrl ? (
        <ul>
          <li>
            <a href={book.provenance.providerUrl} target="_blank" rel="noreferrer">
              Open Library <ExternalLink size={12} aria-hidden="true" />
            </a>
          </li>
        </ul>
      ) : (
        <p className="muted small">{t('books.noSources')}</p>
      )}
      {session.user && (
        <Button
          variant="secondary"
          size="sm"
          disabled={busy || blocked}
          title={blocked ? t('books.syncLater', { date: f.dateTime(wait!) ?? '' }) : undefined}
          onClick={() => {
            setBusy(true);
            void actions
              .sync(book.id)
              .then(() => toast(t('books.synced')))
              .catch((failure: unknown) => toast(error(failure), 'error'))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
          {busy ? t('books.syncing') : t('books.sync')}
        </Button>
      )}
      {session.user && (
        <p className="field-hint">
          {blocked ? t('books.syncLater', { date: f.dateTime(wait!) ?? '' }) : t('books.syncHint')}
        </p>
      )}
    </div>
  );
}
function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
function DetailSkeleton() {
  return (
    <div className="container page book-detail" aria-hidden="true">
      <div className="book-hero">
        <div className="book-hero-cover skeleton" />
        <div className="book-hero-info">
          <div className="skeleton skeleton-line short" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-block" />
        </div>
      </div>
    </div>
  );
}
/** Planned, reading and read as one-click choices next to the cover (like film quick actions). */
const panelStatuses: { status: ReadingStatus; icon: typeof Bookmark }[] = [
  { status: 'PLANNING', icon: Bookmark },
  { status: 'READING', icon: BookOpen },
  { status: 'COMPLETED', icon: Check },
];
/**
 * Personal reading state next to the cover: status in one click, quick progress, edit and the
 * heart. The heart never puts a book on the shelf; a pure favourite shows only the choices.
 */
function EntryPanel({
  book,
  entry,
  pending,
  onEdit,
}: {
  book: Detail;
  entry: BookLibraryEntry | null | undefined;
  pending: boolean;
  onEdit: (status?: ReadingStatus) => void;
}) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const label = useReadingLabel();
  const actions = useBookActions();
  const setQuickStatus = useQuickBookStatus();
  const toggleHeart = useBookHeart();
  const toast = useToast();
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  }
  if (!session.user)
    return (
      <div className="book-entry-panel">
        <Button asChild>
          <a href={loginHref(path)}>
            <Plus size={16} /> {t('books.addToShelf')}
          </a>
        </Button>
        <p className="field-hint">{t('books.loginText')}</p>
      </div>
    );
  if (pending) return <div className="book-entry-panel skeleton skeleton-block" />;
  const status = entry?.status ?? null;
  const quick = { bookId: book.id, title: book.title };
  const current = entry
    ? { bookId: book.id, status, favorite: entry.favorite, revision: entry.revision }
    : undefined;
  const heart = (
    <button
      type="button"
      className={'favorite-toggle' + (entry?.favorite ? ' is-on' : '')}
      aria-pressed={!!entry?.favorite}
      aria-label={t('common.favorite')}
      title={t('common.favorite')}
      disabled={busy}
      onClick={() => void run(() => toggleHeart(quick, !entry?.favorite))}
    >
      <Heart size={18} fill={entry?.favorite ? 'currentColor' : 'none'} />
    </button>
  );
  const choices = (
    <div className="book-status-choices" role="group" aria-label={t('bq.statusGroup')}>
      {panelStatuses.map(({ status: value, icon: Icon }) => {
        const on = status === value || (value === 'READING' && status === 'REREADING');
        return (
          <button
            key={value}
            type="button"
            className={'book-status-choice tone-' + readingTone[value] + (on ? ' is-on' : '')}
            aria-pressed={on}
            disabled={busy}
            onClick={() =>
              void run(() =>
                on ? Promise.resolve(onEdit()) : setQuickStatus(quick, value, current),
              )
            }
          >
            <Icon size={15} aria-hidden="true" /> {label(value)}
          </button>
        );
      })}
    </div>
  );
  if (!status)
    return (
      <div className="book-entry-panel">
        {choices}
        <div className="button-row">
          <Button variant="secondary" size="sm" onClick={() => onEdit()}>
            <Pencil size={14} /> {t('books.editShort')}
          </Button>
          {heart}
        </div>
        <p className="field-hint">
          {entry?.favorite ? t('bq.favoriteOnly') : t('books.privateDefault')}
        </p>
      </div>
    );
  const active = status === 'READING' || status === 'REREADING';
  const canStep = active && (entry!.totalPages === null || entry!.pagesRead < entry!.totalPages);
  async function step() {
    if (!entry) return;
    const next =
      entry.totalPages === null
        ? entry.pagesRead + 10
        : Math.min(entry.totalPages, entry.pagesRead + 10);
    try {
      await actions.saveEntry(book.id, { ...entryInput(entry), pagesRead: next });
    } catch (failure) {
      toast(error(failure), 'error');
    }
  }
  return (
    <div className="book-entry-panel has-entry">
      <div className="book-entry-state">
        <ReadingStatusDot status={status} />
        {entry!.rating !== null && (
          <span className={'shelf-score score-' + scoreTone(entry!.rating)}>
            {score.show(entry!.rating)} {score.suffix}
          </span>
        )}
      </div>
      {status !== 'PLANNING' && <ReadingProgress entry={entry!} />}
      {choices}
      <div className="button-row">
        {canStep && (
          <Button variant="secondary" size="sm" onClick={() => void run(step)} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
            {t('books.plusPages', { count: 10 })}
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={() => onEdit()}>
          <Pencil size={14} /> {t('books.editShort')}
        </Button>
        {heart}
      </div>
    </div>
  );
}
function EditionList({
  book,
  entry,
  onRead,
  onPropose,
}: {
  book: Detail;
  entry: BookLibraryEntry | null | undefined;
  onRead: (edition: BookEdition) => void;
  onPropose: (target: ContributionTarget) => void;
}) {
  const { t, locale } = useI18n();
  const { session } = useSession();
  const [page, setPage] = useState(1);
  // Page 1 comes with the detail; later pages repeat the work with the next editions.
  const later = useQuery({
    queryKey: ['book', book.id, page],
    enabled: page > 1,
    queryFn: () => api<Detail>('/books/' + book.id + '?page=' + page),
  });
  const data = page === 1 ? book : later.data;
  return (
    <section aria-labelledby="book-editions-title">
      <header className="book-section-head">
        <h2 id="book-editions-title">{t('books.editions')}</h2>
        {session.user && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onPropose({ kind: 'ADD_EDITION', book })}
          >
            <BookPlus size={15} /> {t('books.contrib.kind.ADD_EDITION')}
          </Button>
        )}
      </header>
      {later.error ? (
        <ErrorState error={later.error} onRetry={() => void later.refetch()} />
      ) : !data ? (
        <div className="skeleton skeleton-block" />
      ) : data.editions.length ? (
        <ul className="edition-list">
          {data.editions.map((edition) => {
            // The edition of the own entry shows the reading state instead of "read this".
            const mine = entry?.edition?.id === edition.id;
            return (
              <li key={edition.id} className={'edition-row' + (mine ? ' is-mine' : '')}>
                <span className="edition-cover">
                  <BookCover src={edition.coverUrl} title={edition.title} size="S" />
                </span>
                <div className="edition-main">
                  <h3>
                    {edition.title}
                    {mine && entry && (
                      <span className="chip edition-reading">
                        <BookOpen size={12} aria-hidden="true" />{' '}
                        {t(('books.readingEdition.' + entry.status) as MessageKey)}
                      </span>
                    )}
                  </h3>
                  <p className="edition-meta">
                    {[
                      bookLanguage(edition.language, intlLocales[locale]),
                      edition.publishers.join(', '),
                      edition.publishDate,
                      edition.pageCount ? t('books.pageCount', { count: edition.pageCount }) : null,
                      edition.format,
                    ]
                      .filter(Boolean)
                      .join(' · ') || t('books.noEditionData')}
                  </p>
                  {edition.isbns.length > 0 && (
                    <p className="edition-isbn">ISBN {edition.isbns.join(', ')}</p>
                  )}
                </div>
                {session.user && (
                  <div className="edition-actions">
                    <Button
                      variant={mine ? 'ghost' : 'secondary'}
                      size="sm"
                      onClick={() => onRead(edition)}
                    >
                      {mine ? <Pencil size={14} /> : <BookOpen size={14} />}{' '}
                      {t(
                        mine ? 'books.editEntry' : entry ? 'books.switchEdition' : 'books.readThis',
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onPropose({ kind: 'EDIT_EDITION', book, edition })}
                    >
                      {t('books.suggestFix')}
                    </Button>
                  </div>
                )}
                {edition.openLibraryId && (
                  <a
                    className="edition-source"
                    href={'https://openlibrary.org/books/' + edition.openLibraryId}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t('books.onOpenLibrary') + ': ' + edition.title}
                  >
                    <ExternalLink size={14} />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={BookOpen} title={t('books.noEditions')} compact>
          <p>{t('books.noEditionsText')}</p>
        </EmptyState>
      )}
      {(page > 1 || data?.nextEditionPage) && (
        <div className="pagination">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            {t('common.back')}
          </Button>
          <span className="muted">{page}</span>
          <Button
            variant="secondary"
            size="sm"
            disabled={!data?.nextEditionPage}
            onClick={() => setPage(page + 1)}
          >
            {t('common.next')}
          </Button>
        </div>
      )}
    </section>
  );
}
export function BookDetail({ id }: { id: string }) {
  const { t, f, locale } = useI18n();
  const { session } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const query = useQuery({
    queryKey: ['book', id, 1],
    queryFn: () => api<Detail>('/books/' + id),
    // A freshly imported book is completed from further sources in the background (DNB data,
    // German edition): look again a few times while its data is only seconds old.
    refetchInterval: (state) => {
      const updated = state.state.data?.metadataUpdatedAt;
      return updated && Date.now() - Date.parse(updated) < 20000 ? 4000 : false;
    },
  });
  const entry = useOwnEntry(id);
  useCanonicalPath(query.data ? bookHref(query.data) : null);
  const [editor, setEditor] = useState<{
    editionId: string | null;
    status?: ReadingStatus;
  } | null>(null);
  const propose = (target: ContributionTarget) =>
    router.push(
      '/books/' +
        id +
        '/edit' +
        (target.kind === 'EDIT_EDITION'
          ? '?tab=editions&edition=' + target.edition.id
          : target.kind === 'ADD_EDITION'
            ? '?tab=editions'
            : ''),
    );
  const [expanded, setExpanded] = useState(false);
  const community = useQuery({
    queryKey: ['book', id, 'community'],
    queryFn: () => api<BookCommunityStats>('/books/' + id + '/community'),
  });
  const friends = useQuery({
    queryKey: ['book', id, 'friends', session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<{ items: BookFriendEntry[] }>('/books/' + id + '/friends'),
  });
  const related = useQuery({
    queryKey: ['book', id, 'related'],
    queryFn: () => api<BookRelated>('/books/' + id + '/related'),
  });
  const requested = (params.get('tab') ?? 'overview') as Tab;
  const tab: Tab = ['overview', 'characters', 'editions', 'reviews', 'history'].includes(requested)
    ? requested
    : 'overview';
  const setTab = (value: Tab) =>
    router.replace(path + (value === 'overview' ? '' : '?tab=' + value), { scroll: false });
  if (query.isPending) return <DetailSkeleton />;
  if (query.error)
    return (
      <div className="container page">
        {query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState
            icon={SearchX}
            title={t('books.notFound')}
            action={
              <Button asChild variant="secondary">
                <Link href="/books">{t('books.findBooks')}</Link>
              </Button>
            }
          >
            <p>{t('books.notFoundText')}</p>
          </EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  const book = localizeBook(query.data, locale);
  // Like localized film titles: the reader's edition, else one in the UI language, else the work.
  const local = book.editions.find(
    (item) => item.language && editionLanguages[locale].includes(item.language),
  );
  const shown = entry.data?.edition ?? local ?? null;
  // Community translations fill in when no edition in the reader's language is known.
  const translation = book.translations[locale];
  const title = shown?.title ?? (translation?.title || book.title);
  const cover = shown?.coverUrl ?? book.coverUrl;
  const editionCount = book.editions.length + (book.nextEditionPage ? '+' : '');
  const kicker = [t('books.kind'), book.firstPublishedYear].filter(Boolean);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('detail.tabOverview') },
    {
      id: 'characters',
      label: t('books.characters') + (book.characters.length ? ' · ' + book.characters.length : ''),
    },
    { id: 'editions', label: t('books.editions') + ' · ' + editionCount },
    { id: 'reviews', label: t('review.title') },
    { id: 'history', label: t('books.history.title') },
  ];
  // The edition in the reader's language may bring its own blurb (e.g. the German one).
  // Order: the edition's own blurb (source data in the reader's language), then a community
  // translation, then the work description from the sources.
  const ownDescription = shown?.description.trim() ?? '';
  const translated = translation?.description.trim() ?? '';
  const description = ownDescription || translated || book.description.trim();
  const descriptionSource = ownDescription
    ? shown?.fieldSources.description
    : translated
      ? 'local'
      : book.provenance.fieldSources.description;
  // Fields the community filled or (locked) corrected; translations count when they exist.
  const communityFields = [
    ...Object.entries(book.provenance.fieldSources)
      .filter(
        ([field, source]) => source === 'local' && field !== 'coverId' && field !== 'translations',
      )
      .map(([field]) => field),
    ...(Object.keys(book.translations).length ? ['translations'] : []),
  ];
  // Rough reading time at about 40 pages per hour, only when the page count is known.
  const pageCount = shown?.pageCount ?? book.editions.find((item) => item.pageCount)?.pageCount;
  const readingHours = pageCount ? Math.max(1, Math.round(pageCount / 40)) : null;
  const friendItems = friends.data?.items ?? [];
  const openFriends = () => {
    if (tab !== 'overview') setTab('overview');
    setTimeout(
      () => document.getElementById('book-friends')?.scrollIntoView({ behavior: 'smooth' }),
      50,
    );
  };
  const proposeCharacters = session.user
    ? () => router.push('/books/' + id + '/edit?tab=characters')
    : null;
  const subtitle = (title === book.title ? book.subtitle : shown?.subtitle) ?? book.subtitle;
  return (
    <article className="book-detail">
      {cover && (
        <div className="book-banner" aria-hidden="true">
          <img src={cover.replace(/-[SML]\.jpg/, '-M.jpg')} alt="" />
          <div className="detail-banner-shade" />
        </div>
      )}
      <div className="container book-hero">
        <div className="book-hero-cover">
          <BookCover src={cover} title={title} size="L" priority />
        </div>
        <div className="book-hero-info">
          <p className="detail-kicker">{kicker.join(' · ')}</p>
          <h1>{title}</h1>
          {subtitle && <p className="book-subtitle">{subtitle}</p>}
          {title !== book.title && <p className="detail-original">{book.title}</p>}
          {book.seriesRef ? (
            <p className="book-series">
              <Link href={'/books/series/' + book.seriesRef.id} className="book-series-link">
                {book.seriesRef.position
                  ? book.seriesRef.total
                    ? t('books.series.ofTotal', {
                        position: book.seriesRef.position,
                        total: book.seriesRef.total,
                        series: book.seriesRef.name,
                      })
                    : t('books.seriesPart', {
                        series: book.seriesRef.name,
                        position: book.seriesRef.position,
                      })
                  : book.seriesRef.name}
              </Link>
            </p>
          ) : book.series ? (
            <p className="book-series">
              {book.series.position
                ? t('books.seriesPart', {
                    series: book.series.name,
                    position: book.series.position,
                  })
                : book.series.name}
            </p>
          ) : null}
          <p className="book-authors">
            {book.authorRefs.length ? (
              <>
                {t('books.byPrefix')}{' '}
                {book.authorRefs.map((author, index) => (
                  <Fragment key={author.id}>
                    {index > 0 && ', '}
                    <Link href={'/books/authors/' + author.id} className="book-author-link">
                      {author.name}
                    </Link>
                  </Fragment>
                ))}
              </>
            ) : book.authors.length ? (
              t('books.byAuthors', { authors: book.authors.join(', ') })
            ) : (
              t('books.unknownAuthor')
            )}
          </p>
          <EntryPanel
            book={book}
            entry={entry.data}
            pending={!!session.user && entry.isPending}
            // The editor preselects the default edition (reader's language, else the original).
            onEdit={(status) => setEditor({ editionId: null, status })}
          />
          {session.user && (
            <div className="book-hero-extra">
              <ListsButton bookId={book.id} />
            </div>
          )}
          <FriendsStrip friends={friendItems} onOpen={openFriends} />
        </div>
      </div>
      <div className="container">
        <nav className="detail-tabs" aria-label={t('detail.areas')}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>
      <div className="container book-body">
        {tab === 'overview' && (
          <div className="book-overview">
            <section className="book-description" aria-labelledby="book-about">
              <h2 id="book-about">{t('books.about')}</h2>
              {description ? (
                <>
                  <div className={'book-description-text' + (expanded ? ' is-open' : '')}>
                    {description}
                  </div>
                  {description.length > 700 && (
                    <button
                      type="button"
                      className="text-button"
                      aria-expanded={expanded}
                      onClick={() => setExpanded(!expanded)}
                    >
                      {expanded ? t('detail.less') : t('detail.more')}
                    </button>
                  )}
                  <Origin source={descriptionSource} />
                </>
              ) : (
                <p className="muted">{t('books.noDescription')}</p>
              )}
              {book.subjects.length > 0 && (
                <>
                  <h3 className="book-subjects-title">{t('books.subjects')}</h3>
                  <ul className="book-subjects">
                    {book.subjects.slice(0, 24).map((subject) => (
                      <li key={subject} className="chip">
                        {subject}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {book.characters.length > 0 && (
                <p className="book-characters-teaser">
                  <Users size={15} aria-hidden="true" />{' '}
                  {sortCharacters(book.characters)
                    .filter((item) => !item.spoiler)
                    .slice(0, 6)
                    .map((item) => item.name)
                    .join(', ')}
                  {book.characters.length > 6 && ' …'}{' '}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setTab('characters')}
                  >
                    {book.characters.length > 6
                      ? t('books.allCharacters', { count: book.characters.length })
                      : t('books.characterDetails')}
                  </button>
                </p>
              )}
              <FriendsSection friends={friendItems} />
              {book.seriesRef && <SeriesSection series={book.seriesRef} current={book.id} />}
              <BookAdaptations bookId={book.id} />
              {!book.seriesRef && related.data && book.series && (
                <RelatedShelf
                  title={t('books.moreInSeries', { series: book.series.name })}
                  items={related.data.series}
                  current={book.id}
                  series
                />
              )}
              {related.data && book.authors[0] && (
                <RelatedShelf
                  title={t('books.moreByAuthor', { author: book.authors[0] })}
                  items={related.data.author}
                  current={book.id}
                />
              )}
              <SimilarBooks bookId={book.id} />
              <TitleLists title={{ book: book.id }} />
              <ForumDiscussions book={book.id} />
              <MediaCommunities bookId={book.id} title={title} />
            </section>
            <aside className="detail-facts book-facts" aria-label={t('detail.data')}>
              <CommunityFacts book={book} stats={community.data} />
              <CriteriaCompare
                kind="BOOK"
                own={entry.data?.criteria}
                community={community.data?.criteria ?? []}
                threshold={community.data?.threshold ?? 5}
              />
              <dl>
                <Fact label={t('books.field.authors')}>{book.authors.join(', ') || null}</Fact>
                <Fact label={t('books.field.firstPublishedYear')}>{book.firstPublishedYear}</Fact>
                <Fact label={t('books.field.series')}>
                  {book.series
                    ? book.series.position
                      ? t('books.seriesPart', {
                          series: book.series.name,
                          position: book.series.position,
                        })
                      : book.series.name
                    : null}
                </Fact>
                {book.originalTitle && book.originalTitle !== title ? (
                  <Fact label={t('books.field.originalTitle')}>{book.originalTitle}</Fact>
                ) : null}
                {book.originalLanguage ? (
                  <Fact label={t('books.field.originalLanguage')}>
                    {bookLanguage(book.originalLanguage, intlLocales[locale])}
                  </Fact>
                ) : null}
                {book.audience ? (
                  <Fact label={t('books.field.audience')}>
                    {t(('books.audience.' + book.audience) as MessageKey)}
                  </Fact>
                ) : null}
                {book.awards.length ? (
                  <Fact label={t('books.field.awards')}>{book.awards.join(', ')}</Fact>
                ) : null}
                {book.contentWarnings.length ? (
                  <Fact label={t('books.field.contentWarnings')}>
                    <details className="book-warnings">
                      <summary>
                        {t('books.showWarnings', { count: book.contentWarnings.length })}
                      </summary>
                      {book.contentWarnings.join(', ')}
                    </details>
                  </Fact>
                ) : null}
                <Fact label={t('books.editions')}>{editionCount}</Fact>
                {book.lastChangedAt ? (
                  <Fact label={t('books.history.lastChangedLabel')}>
                    <button
                      type="button"
                      className="text-button small"
                      onClick={() => setTab('history')}
                    >
                      {f.date(book.lastChangedAt)}
                    </button>
                  </Fact>
                ) : null}
                {pageCount ? (
                  <Fact label={t('books.field.pageCount')}>
                    {t('books.pageCount', { count: pageCount })}
                  </Fact>
                ) : null}
                {readingHours ? (
                  <Fact label={t('books.readingTime')}>
                    <span className="book-reading-time">
                      <Clock size={13} aria-hidden="true" />{' '}
                      {t('books.readingHours', { count: readingHours })}
                    </span>
                  </Fact>
                ) : null}
                {shown?.publishers.length ? (
                  <Fact label={t('books.field.publishers')}>{shown.publishers.join(', ')}</Fact>
                ) : null}
                {shown?.language ? (
                  <Fact label={t('books.field.language')}>
                    {bookLanguage(shown.language, intlLocales[locale])}
                  </Fact>
                ) : null}
                {/* Community-created books consist only of local values; listing them all says nothing. */}
                {book.source !== 'LOCAL' && (
                  <Fact label={t('books.communityFields')}>
                    {communityFields.length
                      ? communityFields
                          .map(
                            (field) =>
                              t(('books.field.' + field) as MessageKey) +
                              (book.provenance.lockedFields.includes(field)
                                ? ' (' + t('books.locked') + ')'
                                : ''),
                          )
                          .join(', ')
                      : null}
                  </Fact>
                )}
                <Fact label={t('books.metadataUpdated')}>
                  {f.date(book.metadataUpdatedAt?.slice(0, 10))}
                </Fact>
              </dl>
              <SourcesPanel book={book} />
              {session.user ? (
                <Button asChild variant="secondary" size="sm" className="book-suggest">
                  <Link href={'/books/' + book.id + '/edit'}>
                    <Pencil size={14} /> {t('books.suggestFix')}
                  </Link>
                </Button>
              ) : null}
              <p className="book-credit">{t('books.creditDetail')}</p>
            </aside>
          </div>
        )}
        {tab === 'characters' && (
          <Characters characters={book.characters} onPropose={proposeCharacters} />
        )}
        {tab === 'editions' && (
          <EditionList
            book={book}
            entry={entry.data}
            onRead={(edition) => setEditor({ editionId: edition.id })}
            onPropose={propose}
          />
        )}
        {tab === 'history' && <ChangeHistory path={'/books/' + book.id + '/history'} />}
        {tab === 'reviews' && (
          <BookReviewsSection
            bookId={book.id}
            hasEntry={!!entry.data}
            onAddToLibrary={() => setEditor({ editionId: null })}
          />
        )}
      </div>
      {editor && (
        <BookEntryEditor
          book={{ ...book, title, coverUrl: cover }}
          editions={book.editions}
          editionId={editor.editionId}
          status={editor.status}
          reference={{
            referenceId: book.referenceEditionId,
            originalLanguage: book.originalLanguage,
          }}
          onClose={() => setEditor(null)}
        />
      )}
    </article>
  );
}
