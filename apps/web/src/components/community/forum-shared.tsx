'use client';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowBigDown,
  ArrowBigUp,
  AtSign,
  BadgeCheck,
  BarChart3,
  Bold,
  BookOpen,
  Bookmark,
  Check,
  Clapperboard,
  Code,
  EyeOff,
  ImagePlus,
  Italic,
  Link2,
  List,
  Lock,
  MessageSquare,
  Pin,
  Plus,
  Quote,
  Search,
  Share2,
  UserRound,
  X,
} from 'lucide-react';
import { Button, Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '@taleshelf/ui';
import { episodeCode } from '@taleshelf/contracts';
import type {
  BookSearchResult,
  Discovery,
  ForumPoll,
  ForumPost,
  ForumReference,
  ForumReferenceInput,
  PostFlair,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { directImage } from '../../lib/bio';
import { tmdbImage, year } from '../../lib/format';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { ChannelAvatar } from './channel-avatar';
import { Avatar } from '../shared/media/media';
import { Markdown } from '../shared/media/markdown';
import { useToast } from '../shared/feedback/toast';
import { EpisodeMarkPicker, SpoilerGateNotice, SpoilerMarkChip } from '../reviews/spoiler-gate';
import { accentProps } from '../../lib/community-accent';
import { bookCoverAt, bookHref, mediaHref } from '../../lib/links';

/* ---------- data ---------- */

export const threadHref = (post: { id: string; community: { slug: string } }) =>
  '/community/c/' + post.community.slug + '/' + post.id;

/** Where a post opens: the discussion of a list stands on the page of the list itself. */
export const postHref = (post: {
  id: string;
  listId: string | null;
  community: { slug: string };
}) => (post.listId ? '/lists/' + post.listId : threadHref(post));

/** Writes with CSRF and refreshes every forum view afterwards (plus badges). */
export function useForum() {
  const { session } = useSession();
  const client = useQueryClient();
  const csrf = session.csrfToken;
  return async function send<T>(path: string, method: string, body?: unknown) {
    const result = await api<T>(
      '/community' + path,
      {
        method,
        // Pictures go out as raw bytes; everything else as JSON.
        ...(body instanceof Blob
          ? { body, headers: { 'content-type': body.type } }
          : body === undefined
            ? {}
            : { body: JSON.stringify(body) }),
      },
      csrf,
    );
    await Promise.all([
      client.invalidateQueries({ queryKey: ['forum'] }),
      client.invalidateQueries({ queryKey: ['user-milestones'] }),
    ]);
    return result;
  };
}

export function referenceInput(item: ForumReference): ForumReferenceInput {
  return item.kind === 'media'
    ? { kind: 'media', id: item.media.id, ...(item.until ? { until: item.until } : {}) }
    : item.kind === 'book'
      ? { kind: 'book', id: item.book.id }
      : { kind: 'person', id: item.person.id };
}
export function referenceHref(item: ForumReference) {
  return item.kind === 'media'
    ? mediaHref(item.media)
    : item.kind === 'book'
      ? bookHref(item.book)
      : '/person/' + item.person.id;
}
export function referenceLabel(item: ForumReference) {
  return item.kind === 'media'
    ? item.media.title
    : item.kind === 'book'
      ? item.book.title
      : item.person.name;
}
function referenceImage(item: ForumReference, large: boolean) {
  return item.kind === 'media'
    ? tmdbImage(item.media.posterPath, large ? 'w185' : 'w92')
    : item.kind === 'book'
      ? bookCoverAt(item.book.coverUrl, large ? 'M' : 'S')
      : tmdbImage(item.person.profilePath, large ? 'w185' : 'w92');
}
function ReferenceFallback({ item, size }: { item: ForumReference; size: number }) {
  const Icon = item.kind === 'media' ? Clapperboard : item.kind === 'book' ? BookOpen : UserRound;
  return <Icon size={size} aria-hidden="true" />;
}
/** Second line of a reference: type and year, the author of a book, or "person". */
function useReferenceSub() {
  const { t } = useI18n();
  return (item: ForumReference) =>
    item.kind === 'media'
      ? [t(item.media.type === 'TV' ? 'common.show' : 'common.movie'), year(item.media.releaseDate)]
          .filter(Boolean)
          .join(' · ')
      : item.kind === 'book'
        ? [item.book.authors[0] ?? t('forum.bookTag'), item.book.year].filter(Boolean).join(' · ')
        : t('forum.peopleGroup');
}

/* ---------- small pieces ---------- */

export const flairIcon: Record<PostFlair, string> = {
  DISCUSSION: '💬',
  QUESTION: '❓',
  IDEA: '💡',
  RECOMMENDATION: '⭐',
  NEWS: '📰',
};
export function FlairChip({ flair }: { flair: PostFlair }) {
  const { t } = useI18n();
  return (
    <span className={'flair flair-' + flair.toLowerCase()}>
      <span aria-hidden="true">{flairIcon[flair]}</span> {t(('forum.flair' + flair) as MessageKey)}
    </span>
  );
}

export function UserLink({ user }: { user: ForumPost['author'] }) {
  const { t } = useI18n();
  if (!user) return <span className="forum-user is-gone">{t('forum.anonymous')}</span>;
  return (
    <Link href={'/u/' + user.username} className="forum-user">
      <Avatar name={user.displayName} src={user.avatarUrl} size="xs" />
      <span>{user.displayName}</span>
    </Link>
  );
}

/** Who started a thread. Official lists have no author, and withdrawn posts name nobody. */
export function PostAuthor({ post }: { post: ForumPost }) {
  const { t } = useI18n();
  if (post.state !== 'VISIBLE') return null;
  if (post.officialList)
    return (
      <span className="plist-official">
        <BadgeCheck size={15} aria-hidden="true" /> {t('plist.officialLong')}
      </span>
    );
  return <UserLink user={post.author} />;
}

/** Up/down vote with an optimistic result; own content shows the score only. */
export function VoteControl({
  score,
  myVote,
  vote,
  disabled,
  vertical = false,
}: {
  score: number;
  myVote: -1 | 0 | 1;
  vote: (value: -1 | 0 | 1) => Promise<{ score: number }>;
  disabled?: boolean;
  vertical?: boolean;
}) {
  const { t, f, error } = useI18n();
  const toast = useToast();
  const [state, setState] = useState({ score, myVote });
  const [busy, setBusy] = useState(false);
  useEffect(() => setState({ score, myVote }), [score, myVote]);
  const cast = (value: 1 | -1) => {
    if (disabled || busy) return;
    const next = state.myVote === value ? 0 : value;
    const previous = state;
    setState({ score: state.score + next - state.myVote, myVote: next });
    setBusy(true);
    vote(next)
      .then((result) => setState({ score: result.score, myVote: next }))
      .catch((failure: unknown) => {
        setState(previous);
        toast(error(failure), 'error');
      })
      .finally(() => setBusy(false));
  };
  return (
    <div
      className={
        'vote' +
        (vertical ? ' is-vertical' : '') +
        (state.myVote === 1 ? ' is-up' : state.myVote === -1 ? ' is-down' : '')
      }
    >
      <button
        type="button"
        className="vote-up"
        aria-label={t('forum.upvote')}
        aria-pressed={state.myVote === 1}
        disabled={disabled}
        onClick={() => cast(1)}
      >
        <ArrowBigUp size={20} />
      </button>
      <span className="vote-score" aria-live="polite">
        {f.number(state.score)}
      </span>
      <button
        type="button"
        className="vote-down"
        aria-label={t('forum.downvote')}
        aria-pressed={state.myVote === -1}
        disabled={disabled}
        onClick={() => cast(-1)}
      >
        <ArrowBigDown size={20} />
      </button>
    </div>
  );
}

export function ShareButton({ href, label }: { href: string; label?: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  return (
    <button
      type="button"
      className="forum-action"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(window.location.origin + href)
          .then(() => toast(t('forum.copied')));
      }}
    >
      <Share2 size={15} aria-hidden="true" />
      <span className={label === false ? 'sr-only' : undefined}>{t('forum.share')}</span>
    </button>
  );
}

/** Poster or portrait chips for linked titles and people. */
export function ReferenceChips({
  items,
  large = false,
  onRemove,
}: {
  items: ForumReference[];
  large?: boolean;
  onRemove?: (index: number) => void;
}) {
  const { t } = useI18n();
  const subOf = useReferenceSub();
  if (!items.length) return null;
  return (
    <ul className={'ref-chips' + (large ? ' is-large' : '')}>
      {items.map((item, index) => {
        const image = referenceImage(item, large);
        const sub = subOf(item);
        return (
          <li key={item.kind + referenceHref(item)}>
            <Link href={referenceHref(item)} className={'ref-chip is-' + item.kind}>
              <span className="ref-chip-image">
                {image ? (
                  <img src={image} alt="" loading="lazy" />
                ) : (
                  <ReferenceFallback item={item} size={16} />
                )}
              </span>
              <span className="ref-chip-text">
                <strong>{referenceLabel(item)}</strong>
                {large && <span>{sub}</span>}
              </span>
            </Link>
            {onRemove && (
              <button
                type="button"
                className="ref-chip-remove"
                aria-label={t('common.remove') + ': ' + referenceLabel(item)}
                onClick={() => onRemove(index)}
              >
                <X size={14} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- title / person search ---------- */

type PeopleResult = {
  items: { id: number; name: string; profilePath: string | null; department: string | null }[];
};
function useDebounced(value: string, delay = 250) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return current;
}
/** Search box for titles, books and people, shared by the reference picker and the link button. */
export function EntitySearch({
  onPick,
  onClose,
  titlesOnly = false,
  taken,
  takenLabel,
}: {
  onPick: (item: ForumReference) => void;
  onClose?: () => void;
  /** Films, series and books without people; part of a longer form, so it does not take focus. */
  titlesOnly?: boolean;
  /** Links (`referenceHref`) that are chosen already, marked with `takenLabel`. */
  taken?: Set<string>;
  takenLabel?: string;
}) {
  const { t, locale } = useI18n();
  const subOf = useReferenceSub();
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim());
  const titles = useQuery({
    queryKey: ['forum-search', 'titles', q],
    enabled: q.length >= 2,
    staleTime: 60_000,
    queryFn: () => api<Discovery>('/catalog?' + new URLSearchParams({ type: 'ALL', q })),
  });
  const people = useQuery({
    queryKey: ['forum-search', 'people', q],
    enabled: q.length >= 2 && !titlesOnly,
    staleTime: 60_000,
    queryFn: () => api<PeopleResult>('/people?' + new URLSearchParams({ q })),
  });
  // Books from the Taleshelf catalog; external hits would first need an import.
  const books = useQuery({
    queryKey: ['forum-search', 'books', locale, q],
    enabled: q.length >= 2,
    staleTime: 60_000,
    queryFn: () =>
      api<BookSearchResult>(
        '/books/search?' + new URLSearchParams({ q, source: 'local', language: locale, page: '1' }),
      ),
  });
  const options: ForumReference[] = [
    ...(titles.data?.items ?? []).slice(0, titlesOnly ? 12 : 6).map((item): ForumReference => ({
      kind: 'media',
      media: {
        id: item.id,
        type: item.type,
        title: item.title,
        posterPath: item.posterPath,
        releaseDate: item.releaseDate,
      },
      until: null,
    })),
    ...(books.data?.items ?? [])
      .filter((item) => !!item.bookId)
      .slice(0, titlesOnly ? 8 : 4)
      .map((item): ForumReference => ({
        kind: 'book',
        book: {
          id: item.bookId!,
          title: item.title,
          authors: item.authors,
          coverUrl: item.coverUrl,
          year: item.firstPublishedYear,
        },
      })),
    ...(people.data?.items ?? []).slice(0, 4).map((item): ForumReference => ({
      kind: 'person',
      person: { id: String(item.id), name: item.name, profilePath: item.profilePath },
    })),
  ];
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [q]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter' && options[active]) {
      event.preventDefault();
      onPick(options[active]!);
    } else if (event.key === 'Escape') onClose?.();
  };
  const loading = q.length >= 2 && (titles.isFetching || people.isFetching || books.isFetching);
  const label = t(titlesOnly ? 'plist.searchTitles' : 'forum.searchEntities');
  return (
    <div className="entity-search">
      <label className="entity-search-input">
        <Search size={16} aria-hidden="true" />
        <input
          autoFocus={!titlesOnly}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={label}
          aria-label={label}
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls="entity-results"
          aria-activedescendant={options[active] ? 'entity-' + active : undefined}
        />
      </label>
      {q.length >= 2 && (
        <ul className="entity-results" id="entity-results" role="listbox">
          {options.map((item, index) => {
            const first = index === 0 || options[index - 1]!.kind !== item.kind;
            const image = referenceImage(item, false);
            return (
              <li key={item.kind + referenceHref(item)} role="presentation">
                {first && (
                  <span className="entity-group" role="presentation">
                    {t(
                      item.kind === 'media'
                        ? 'forum.titlesGroup'
                        : item.kind === 'book'
                          ? 'forum.booksGroup'
                          : 'forum.peopleGroup',
                    )}
                  </span>
                )}
                <button
                  type="button"
                  id={'entity-' + index}
                  role="option"
                  aria-selected={index === active}
                  className={'entity-option is-' + item.kind}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => onPick(item)}
                >
                  <span className="entity-thumb">
                    {image ? (
                      <img src={image} alt="" />
                    ) : (
                      <ReferenceFallback item={item} size={15} />
                    )}
                  </span>
                  <span>
                    <strong>{referenceLabel(item)}</strong>
                    <small>
                      {subOf(item)}
                      {taken?.has(referenceHref(item)) && ' · ' + takenLabel}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
          {!loading && !options.length && <li className="entity-empty">{t('forum.noResults')}</li>}
        </ul>
      )}
    </div>
  );
}

/** Selected references with an add button; at most `max`. */
export function ReferencePicker({
  value,
  onChange,
  max,
  spoilerMarks = false,
}: {
  value: ForumReference[];
  onChange: (value: ForumReference[]) => void;
  max: number;
  /** Posts: each linked series can carry the episode the post presupposes. */
  spoilerMarks?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="ref-picker">
      <ReferenceChips
        items={value}
        large
        onRemove={(index) => onChange(value.filter((_, position) => position !== index))}
      />
      {spoilerMarks &&
        value.map((item, index) =>
          item.kind === 'media' && item.media.type === 'TV' ? (
            <div key={item.media.id} className="ref-spoiler">
              <span className="ref-spoiler-title">{item.media.title}</span>
              <EpisodeMarkPicker
                mediaId={item.media.id}
                value={item.until}
                onChange={(until) =>
                  onChange(
                    value.map((existing, position) =>
                      position === index && existing.kind === 'media'
                        ? { ...existing, until }
                        : existing,
                    ),
                  )
                }
              />
            </div>
          ) : null,
        )}
      {value.length < max && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className="button button-secondary ref-add">
              <Plus size={15} /> {t('forum.addReference')}
            </button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent align="start" sideOffset={8} className="entity-popover">
              <EntitySearch
                onClose={() => setOpen(false)}
                onPick={(item) => {
                  if (
                    !value.some(
                      (existing) =>
                        existing.kind === item.kind &&
                        referenceHref(existing) === referenceHref(item),
                    )
                  )
                    onChange([...value, item]);
                  setOpen(false);
                }}
              />
            </PopoverContent>
          </PopoverPortal>
        </Popover>
      )}
    </div>
  );
}

/* ---------- composer ---------- */

type Edit = (value: string, start: number, end: number) => [string, number, number];
const wrap =
  (before: string, after: string, sample: string): Edit =>
  (value, start, end) => {
    const inner = value.slice(start, end) || sample;
    return [
      value.slice(0, start) + before + inner + after + value.slice(end),
      start + before.length,
      start + before.length + inner.length,
    ];
  };
const prefix =
  (mark: string): Edit =>
  (value, start, end) => {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const next = value
      .slice(lineStart, end)
      .split('\n')
      .map((line) => mark + line)
      .join('\n');
    return [
      value.slice(0, lineStart) + next + value.slice(end),
      lineStart,
      lineStart + next.length,
    ];
  };
/** Markdown text area with formatting, in-app links to titles/people and a preview. */
/** Picture or GIF by link: direct image files or Giphy pages, shown before inserting. */
function ImageLinkPicker({
  onInsert,
  disabled,
}: {
  onInsert: (url: string) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState('');
  const [broken, setBroken] = useState(false);
  const url = directImage(link.trim());
  useEffect(() => setBroken(false), [url]);
  const insert = () => {
    if (!url || broken) return;
    onInsert(url);
    setLink('');
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="bio-tool"
          aria-label={t('forum.insertImage')}
          data-tip={t('forum.insertImage')}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
        >
          <ImagePlus size={16} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent align="start" sideOffset={8} className="entity-popover image-picker">
          <label className="entity-search-input">
            <ImagePlus size={16} aria-hidden="true" />
            <input
              autoFocus
              value={link}
              onChange={(event) => setLink(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  insert();
                }
              }}
              placeholder="https://…/bild.gif"
              aria-label={t('forum.imageLink')}
            />
          </label>
          <div className="image-picker-body">
            {url && !broken ? (
              <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
            ) : (
              <p className="muted small">
                {link.trim() && (broken || !url) ? t('forum.imageInvalid') : t('forum.imageHint')}
              </p>
            )}
            <div className="button-row end">
              <Button size="sm" disabled={!url || broken} onClick={insert}>
                {t('forum.imageInsert')}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

type MentionUser = { username: string; displayName: string; avatarUrl: string | null };
/** The handle being typed right before the caret, if any. */
function mentionAt(text: string, caret: number) {
  const match = /(?:^|[^\w@/.])@([a-zA-Z0-9_]{1,24})$/.exec(text.slice(0, caret));
  return match ? { query: match[1]!, start: caret - match[1]!.length - 1 } : null;
}

export function ForumComposer({
  value,
  onChange,
  placeholder,
  max,
  rows = 6,
  autoFocus = false,
  label,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  max: number;
  rows?: number;
  autoFocus?: boolean;
  label?: string;
  id?: string;
}) {
  const { t } = useI18n();
  const area = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const [linking, setLinking] = useState(false);
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const [active, setActive] = useState(0);
  const mentionQuery = useDebounced(mention?.query ?? '', 150);
  const people = useQuery({
    queryKey: ['forum-mention', mentionQuery],
    enabled: mentionQuery.length >= 1,
    staleTime: 60_000,
    queryFn: () =>
      api<{ items: MentionUser[] }>('/users?' + new URLSearchParams({ q: mentionQuery })),
  });
  const suggestions = mention ? (people.data?.items ?? []).slice(0, 6) : [];
  useEffect(() => setActive(0), [mentionQuery]);
  const sample = t('bio.sampleText');
  const apply = (edit: Edit) => {
    const node = area.current;
    if (!node) return;
    const [next, start, end] = edit(value, node.selectionStart, node.selectionEnd);
    if (next.length > max) return;
    onChange(next);
    requestAnimationFrame(() => {
      node.focus();
      node.setSelectionRange(start, end);
    });
  };
  const insertLink = (item: ForumReference) => {
    setLinking(false);
    const label = referenceLabel(item).replace(/[[\]]/g, '');
    apply((text, start, end) => {
      const chosen = text.slice(start, end).replace(/[[\]\n]/g, '') || label;
      const link = '[' + chosen + '](' + referenceHref(item) + ')';
      return [
        text.slice(0, start) + link + text.slice(end),
        start + link.length,
        start + link.length,
      ];
    });
  };
  const insertImage = (url: string) =>
    apply((text, start, end) => {
      // Own line, so it shows as a picture and never sticks to surrounding words.
      const before = text.slice(0, start);
      const lead = before && !before.endsWith('\n') ? '\n' : '';
      const rest = text.slice(end);
      const tail = rest.startsWith('\n') ? '' : '\n';
      const block = lead + url + tail;
      return [before + block + rest, start + block.length, start + block.length];
    });
  const chooseMention = (user: MentionUser) => {
    if (!mention) return;
    const node = area.current;
    const caret = node?.selectionStart ?? value.length;
    const handle = '@' + user.username + ' ';
    const next = value.slice(0, mention.start) + handle + value.slice(caret);
    if (next.length > max) return;
    onChange(next);
    setMention(null);
    const position = mention.start + handle.length;
    requestAnimationFrame(() => {
      node?.focus();
      node?.setSelectionRange(position, position);
    });
  };
  const track = (node: HTMLTextAreaElement) =>
    setMention(
      node.selectionStart === node.selectionEnd ? mentionAt(node.value, node.selectionStart) : null,
    );
  const tools: { key: MessageKey; icon: typeof Bold; edit: Edit }[] = [
    { key: 'bio.toolBold', icon: Bold, edit: wrap('**', '**', sample) },
    { key: 'bio.toolItalic', icon: Italic, edit: wrap('*', '*', sample) },
    { key: 'bio.toolSpoiler', icon: EyeOff, edit: wrap('||', '||', sample) },
    { key: 'bio.toolLink', icon: Link2, edit: wrap('[', '](https://)', sample) },
    { key: 'bio.toolQuote', icon: Quote, edit: prefix('> ') },
    { key: 'bio.toolBullet', icon: List, edit: prefix('- ') },
    { key: 'bio.toolCode', icon: Code, edit: wrap('`', '`', sample) },
  ];
  return (
    <div className="composer">
      <div className="composer-bar">
        <div className="composer-tools" role="toolbar" aria-label={t('bio.toolbar')}>
          {tools.map((tool) => (
            <button
              key={tool.key}
              type="button"
              className="bio-tool"
              aria-label={t(tool.key)}
              data-tip={t(tool.key)}
              disabled={preview}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => apply(tool.edit)}
            >
              <tool.icon size={16} aria-hidden="true" />
            </button>
          ))}
          <span className="bio-tools-sep" aria-hidden="true" />
          <ImageLinkPicker onInsert={insertImage} disabled={preview} />
          <Popover open={linking} onOpenChange={setLinking}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="bio-tool composer-mention"
                aria-label={t('forum.insertLink')}
                data-tip={t('forum.insertLink')}
                disabled={preview}
                onMouseDown={(event) => event.preventDefault()}
              >
                <Clapperboard size={16} aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent align="start" sideOffset={8} className="entity-popover">
                <EntitySearch onPick={insertLink} onClose={() => setLinking(false)} />
              </PopoverContent>
            </PopoverPortal>
          </Popover>
          <button
            type="button"
            className="bio-tool"
            aria-label={t('forum.insertMention')}
            data-tip={t('forum.insertMention')}
            disabled={preview}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() =>
              apply((text, start, end) => {
                const lead = start && !/\s/.test(text[start - 1]!) ? ' @' : '@';
                return [
                  text.slice(0, start) + lead + text.slice(end),
                  start + lead.length,
                  start + lead.length,
                ];
              })
            }
          >
            <AtSign size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="segmented small composer-mode" role="group">
          <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
            {t('forum.write')}
          </button>
          <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>
            {t('forum.preview')}
          </button>
        </div>
      </div>
      {preview ? (
        <div className="composer-preview">
          {value.trim() ? <Markdown own text={value} /> : <p className="muted">{placeholder}</p>}
        </div>
      ) : (
        <div className="composer-area">
          <textarea
            id={id}
            ref={area}
            value={value}
            rows={rows}
            maxLength={max}
            autoFocus={autoFocus}
            placeholder={placeholder}
            aria-label={label ?? placeholder}
            aria-autocomplete="list"
            aria-expanded={suggestions.length > 0}
            aria-controls={suggestions.length ? 'mention-list' : undefined}
            onChange={(event) => {
              onChange(event.target.value);
              track(event.target);
            }}
            onClick={(event) => track(event.currentTarget)}
            onBlur={() => window.setTimeout(() => setMention(null), 150)}
            onKeyDown={(event) => {
              if (suggestions.length) {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  setActive(
                    (index) =>
                      (index + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) %
                      suggestions.length,
                  );
                  return;
                }
                if (event.key === 'Enter' || event.key === 'Tab') {
                  event.preventDefault();
                  chooseMention(suggestions[active]!);
                  return;
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setMention(null);
                  return;
                }
              }
              if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
              const key = event.key.toLowerCase();
              if (key === 'b' || key === 'i') {
                event.preventDefault();
                apply(key === 'b' ? wrap('**', '**', sample) : wrap('*', '*', sample));
              }
            }}
          />
          {suggestions.length > 0 && (
            <ul className="mention-list" id="mention-list" role="listbox">
              {suggestions.map((user, index) => (
                <li key={user.username} role="option" aria-selected={index === active}>
                  <button
                    type="button"
                    className={index === active ? 'is-active' : ''}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => chooseMention(user)}
                  >
                    <Avatar name={user.displayName} src={user.avatarUrl} size="xs" />
                    <strong>{user.displayName}</strong>
                    <span>@{user.username}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- saving and polls ---------- */

export function SaveButton({ post }: { post: { id: string; saved: boolean } }) {
  const send = useForum();
  return (
    <SaveToggle
      saved={post.saved}
      save={(next) => send('/posts/' + post.id + '/save', next ? 'PUT' : 'DELETE')}
      savedToast="forum.savedToast"
      unsavedToast="forum.unsavedToast"
    />
  );
}
/** Saves something for oneself; the button answers at once and turns back on a failure. */
export function SaveToggle({
  saved: current,
  save,
  savedToast,
  unsavedToast,
}: {
  saved: boolean;
  save: (next: boolean) => Promise<unknown>;
  savedToast: MessageKey;
  unsavedToast: MessageKey;
}) {
  const { t, error } = useI18n();
  const toast = useToast();
  const [saved, setSaved] = useState(current);
  useEffect(() => setSaved(current), [current]);
  return (
    <button
      type="button"
      className={'forum-action' + (saved ? ' is-saved' : '')}
      aria-pressed={saved}
      onClick={() => {
        const next = !saved;
        setSaved(next);
        void save(next)
          .then(() => toast(t(next ? savedToast : unsavedToast)))
          .catch((failure: unknown) => {
            setSaved(!next);
            toast(error(failure), 'error');
          });
      }}
    >
      <Bookmark size={15} aria-hidden="true" />
      <span>{t(saved ? 'forum.savedLabel' : 'forum.save')}</span>
    </button>
  );
}

/** Answers with bars once results may be shown; a vote can be changed until the end. */
export function PollView({ postId, poll }: { postId: string; poll: ForumPoll }) {
  const { t, tp, f, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const [state, setState] = useState(poll);
  const [busy, setBusy] = useState(false);
  useEffect(() => setState(poll), [poll]);
  const reveal = state.options.some((option) => option.votes !== null);
  const canVote = !!session.user && !state.closed;
  const vote = (optionId: string) => {
    if (!canVote || busy || state.myVote === optionId) return;
    setBusy(true);
    send<ForumPoll>('/posts/' + postId + '/poll', 'PUT', { optionId })
      .then(setState)
      .catch((failure: unknown) => toast(error(failure), 'error'))
      .finally(() => setBusy(false));
  };
  return (
    <div className="poll" role="group" aria-label={t('forum.poll')}>
      <ul>
        {state.options.map((option) => {
          const share = reveal && state.total ? (option.votes ?? 0) / state.total : 0;
          const mine = state.myVote === option.id;
          return (
            <li key={option.id}>
              <button
                type="button"
                className={'poll-option' + (mine ? ' is-mine' : '') + (reveal ? ' is-result' : '')}
                aria-pressed={mine}
                disabled={!canVote || busy}
                onClick={() => vote(option.id)}
              >
                {reveal && (
                  <span className="poll-bar" style={{ width: Math.round(share * 100) + '%' }} />
                )}
                <span className="poll-label">
                  {mine && <Check size={14} aria-hidden="true" />} {option.label}
                </span>
                {reveal && <span className="poll-share">{f.percent(share)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="poll-meta">
        <BarChart3 size={13} aria-hidden="true" /> {tp('forum.pollVotes', state.total)}
        {' · '}
        {state.closed
          ? t('forum.pollClosed')
          : state.closesAt
            ? t('forum.pollEnds', { when: f.relative(state.closesAt) })
            : t('forum.pollOpen')}
        {!reveal && !state.closed && <> · {t('forum.pollHidden')}</>}
        {!session.user && !state.closed && <> · {t('forum.pollLogin')}</>}
      </p>
    </div>
  );
}

/* ---------- post card ---------- */

export function PostCard({
  post,
  showCommunity = true,
}: {
  post: ForumPost;
  showCommunity?: boolean;
}) {
  const { t, tp, f } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const href = postHref(post);
  const own = !!session.user && post.author?.username === session.user.username;
  const withheld = post.withheld.length > 0;
  const marks = post.references.flatMap((item) =>
    item.kind === 'media' && item.until ? [item.until] : [],
  );
  return (
    <article
      className={'post-card' + (post.pinned ? ' is-pinned' : '') + (withheld ? ' is-withheld' : '')}
      {...accentProps(post.community.accent)}
    >
      <VoteControl
        vertical
        score={post.score}
        myVote={post.myVote}
        disabled={!session.user || own}
        vote={(value) => send<{ score: number }>('/posts/' + post.id + '/vote', 'PUT', { value })}
      />
      <div className="post-card-body">
        <div className="post-meta">
          {showCommunity && (
            <Link href={'/community/c/' + post.community.slug} className="post-channel">
              <ChannelAvatar channel={post.community} size="sm" />
              c/{post.community.slug}
            </Link>
          )}
          <PostAuthor post={post} />
          <time dateTime={post.createdAt}>{f.relative(post.createdAt)}</time>
          {post.pinned && (
            <span className="post-badge is-pinned">
              <Pin size={12} aria-hidden="true" /> {t('forum.pinned')}
            </span>
          )}
          {post.locked && (
            <span className="post-badge">
              <Lock size={12} aria-hidden="true" /> {t('forum.locked')}
            </span>
          )}
        </div>
        <h3 className="post-title">
          <Link href={href}>
            {withheld
              ? t('spoiler.hiddenTitle', {
                  code: episodeCode(post.withheld[0]!.until),
                })
              : post.title}
          </Link>
        </h3>
        <div className="post-tags">
          {/* "Discussion" is the default and would only repeat on every post. */}
          {post.flair !== 'DISCUSSION' && <FlairChip flair={post.flair} />}
          {marks[0] && <SpoilerMarkChip mark={marks[0]} />}
          {post.poll && (
            <span className="flair flair-poll">
              <BarChart3 size={12} aria-hidden="true" /> {t('forum.poll')}
            </span>
          )}
          {post.spoiler && <span className="flair flair-spoiler">{t('forum.spoiler')}</span>}
        </div>
        {withheld && <SpoilerGateNotice gates={post.withheld} compact />}
        {post.excerpt && <p className="post-excerpt">{post.excerpt}</p>}
        {post.poll && <PollView postId={post.id} poll={post.poll} />}
        <ReferenceChips items={post.references} />
        <div className="post-actions">
          <Link href={href + '#comments'} className="forum-action">
            <MessageSquare size={15} aria-hidden="true" />
            {tp('forum.comments', post.commentCount)}
          </Link>
          <ShareButton href={href} />
          {session.user && <SaveButton post={post} />}
        </div>
      </div>
    </article>
  );
}
