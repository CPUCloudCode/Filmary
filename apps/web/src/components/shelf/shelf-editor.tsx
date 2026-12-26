'use client';
import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Plus, Search, Trash2 } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  SHELF_NOTE_MAX,
  SHELF_PLACES,
  type BookLibraryEntry,
  type BookSearchResult,
  type Discovery,
  type LibraryPage,
  type PublishedListTitle,
  type ShelfBoard,
  type ShelfBoardKind,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useDebounced } from '../catalog/search/search-palette';
import { useRun } from '../circles/circle-search';
import { TitleCover, titleName } from '../lists/list-parts';
import { ErrorState } from '../shared/feedback/states';
import { useDiscard, useLeaveGuard } from '../shared/forms/form-exit';
import { useSession } from '../shell/providers';

interface Draft {
  /** Taleshelf id of the title or book. */
  id: string;
  title: PublishedListTitle;
  note: string;
  spoiler: boolean;
  noteHidden: boolean;
}
const titleId = (title: PublishedListTitle) =>
  title.kind === 'media' ? title.media.id : title.book.id;
const mediaTitle = (media: LibraryPage['items'][number]['media']): PublishedListTitle => ({
  kind: 'media',
  media: {
    id: media.id,
    type: media.type,
    title: media.title,
    posterPath: media.posterPath,
    releaseDate: media.releaseDate,
  },
});
const payload = (items: Draft[]) =>
  JSON.stringify({
    items: items.map(({ id, note, spoiler }) => ({ id, note: note.trim(), spoiler })),
  });

/** The own favourites of one kind in their order, as suggestions. */
async function favorites(username: string, kind: ShelfBoardKind): Promise<PublishedListTitle[]> {
  const base = (books: boolean) => (books ? '/books' : '') + '/users/' + username + '/library?';
  const page = { page: '1', pageSize: '60', sort: 'favorite' };
  if (kind === 'BOOK') {
    const { items } = await api<{ items: BookLibraryEntry[] }>(
      base(true) + new URLSearchParams({ ...page, favorite: '1' }),
    );
    return items.map(({ book, edition }) => ({
      kind: 'book',
      book: {
        id: book.id,
        title: edition?.title || book.title,
        authors: book.authors,
        coverUrl: edition?.coverUrl ?? book.coverUrl,
        year: book.firstPublishedYear,
      },
    }));
  }
  const { items } = await api<LibraryPage>(
    base(false) + new URLSearchParams({ ...page, favorite: 'true', type: kind }),
  );
  return items.map(({ media }) => mediaTitle(media));
}
async function search(
  kind: ShelfBoardKind,
  q: string,
  language: string,
): Promise<PublishedListTitle[]> {
  if (kind !== 'BOOK') {
    const { items } = await api<Discovery>('/catalog?' + new URLSearchParams({ type: kind, q }));
    return items.map(mediaTitle);
  }
  const { items } = await api<BookSearchResult>(
    '/books/search?' + new URLSearchParams({ q, source: 'local', language, page: '1' }),
  );
  return items.flatMap((item): PublishedListTitle[] =>
    item.bookId
      ? [
          {
            kind: 'book',
            book: {
              id: item.bookId,
              title: item.title,
              authors: item.authors,
              coverUrl: item.coverUrl,
              year: item.firstPublishedYear,
            },
          },
        ]
      : [],
  );
}

/** Favourites first, the whole catalogue as soon as something is typed. */
function Picker({
  kind,
  username,
  taken,
  onPick,
}: {
  kind: ShelfBoardKind;
  username: string;
  taken: ReadonlySet<string>;
  onPick: (title: PublishedListTitle) => void;
}) {
  const { t, locale } = useI18n();
  const [term, setTerm] = useState('');
  const q = useDebounced(term.trim(), 300);
  const searching = q.length >= 2;
  const query = useQuery({
    queryKey: ['shelf-picker', username, kind, locale, searching ? q : ''],
    staleTime: 60_000,
    queryFn: () => (searching ? search(kind, q, locale) : favorites(username, kind)),
  });
  return (
    <section className="shelf-picker">
      <label className="entity-search-input">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          value={term}
          maxLength={100}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={t(`shelf.search.${kind}`)}
          aria-label={t(`shelf.search.${kind}`)}
        />
      </label>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton shelf-picker-wait" aria-busy="true" />
      ) : (
        <>
          {query.data.length > 0 && (
            <h3>{t(searching ? 'shelf.results' : 'shelf.fromFavorites')}</h3>
          )}
          <ul className="shelf-picker-grid">
            {query.data.map((title) => {
              const id = titleId(title);
              const name = titleName(title);
              return (
                <li key={id}>
                  <button
                    type="button"
                    disabled={taken.has(id)}
                    title={name}
                    aria-label={
                      taken.has(id)
                        ? name + ', ' + t('shelf.onShelf')
                        : t('shelf.select', { title: name })
                    }
                    onClick={() => onPick(title)}
                  >
                    <TitleCover item={title} />
                  </button>
                </li>
              );
            })}
          </ul>
          {searching && !query.data.length && (
            <p className="field-hint" role="status">
              {t('shelf.noResults')}
            </p>
          )}
          {kind === 'BOOK' && <p className="field-hint">{t('shelf.bookHint')}</p>}
        </>
      )}
    </section>
  );
}

/** Fills one board: four places, and a fifth title only for one that leaves. */
export function ShelfEditor({
  board,
  select = null,
  username,
  onClose,
}: {
  board: ShelfBoard;
  /** Place that is open at first, for writing its text. */
  select?: string | null;
  username: string;
  onClose: () => void;
}) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const { busy, run } = useRun();
  const discard = useDiscard();
  const noteId = useId();
  const { kind } = board;
  const [start] = useState(() =>
    board.items.map(({ title, note, spoiler, noteHidden }): Draft => ({
      id: titleId(title),
      title,
      note,
      spoiler,
      noteHidden,
    })),
  );
  const [items, setItems] = useState(start);
  const [selected, setSelected] = useState<string | null>(() => {
    const place = board.items.find(({ id }) => id === select) ?? board.items[0];
    return board.items.length === SHELF_PLACES || select
      ? place
        ? titleId(place.title)
        : null
      : null;
  });
  /** A fifth title that waits for someone to leave. */
  const [incoming, setIncoming] = useState<PublishedListTitle | null>(null);
  const dirty = payload(items) !== payload(start);
  useLeaveGuard(dirty);
  const index = items.findIndex(({ id }) => id === selected);
  const current = items[index];
  const full = items.length === SHELF_PLACES;
  const fresh = (title: PublishedListTitle): Draft => ({
    id: titleId(title),
    title,
    note: '',
    spoiler: false,
    noteHidden: false,
  });
  const change = (patch: Partial<Draft>) =>
    setItems(items.map((item) => (item.id === selected ? { ...item, ...patch } : item)));
  const pick = (title: PublishedListTitle) => {
    if (full) return setIncoming(title);
    setItems([...items, fresh(title)]);
    // The last free place is taken: on to the texts.
    if (items.length + 1 === SHELF_PLACES) setSelected(titleId(title));
  };
  const swap = (id: string) => {
    if (!incoming) return;
    setItems(items.map((item) => (item.id === id ? fresh(incoming) : item)));
    setSelected(titleId(incoming));
    setIncoming(null);
  };
  const move = (to: number) => {
    const next = items.filter(({ id }) => id !== selected);
    next.splice(to, 0, current!);
    setItems(next);
  };
  const close = async () => {
    if (!dirty || (await discard())) onClose();
  };
  const save = async () => {
    const free = SHELF_PLACES - items.length;
    const saved = await run(
      async () => {
        await api('/me/shelf/' + kind, { method: 'PUT', body: payload(items) }, session.csrfToken);
        await client.invalidateQueries({ queryKey: ['shelf'] });
      },
      free ? tp('shelf.savedDraft', free) : t('shelf.savedFull'),
    );
    if (saved) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && void close()}
      title={t(`shelf.edTitle.${kind}`)}
      description={t('shelf.edText')}
      size="lg"
      dismissible={!busy}
      closeLabel={t('common.close')}
    >
      <div className="shelf-editor">
        {incoming && (
          <div className="shelf-swap" role="status">
            <span className="shelf-swap-cover">
              <TitleCover item={incoming} />
            </span>
            <div>
              <strong>{t('shelf.swapTitle', { title: titleName(incoming) })}</strong>
              <p>{t('shelf.swapText')}</p>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={() => setIncoming(null)}>
              {t('shelf.swapCancel')}
            </Button>
          </div>
        )}
        <ul className={'shelf-slots' + (incoming ? ' is-swap' : '')}>
          {items.map((item) => {
            const name = titleName(item.title);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  title={name}
                  aria-label={t(incoming ? 'shelf.swapOut' : 'shelf.select', { title: name })}
                  aria-pressed={incoming ? undefined : item.id === selected}
                  onClick={() => (incoming ? swap(item.id) : setSelected(item.id))}
                >
                  <TitleCover item={item.title} />
                </button>
              </li>
            );
          })}
          {Array.from({ length: SHELF_PLACES - items.length }, (_, free) => (
            <li key={'free-' + free}>
              <button
                type="button"
                className="is-free"
                aria-label={t('shelf.place')}
                onClick={() => setSelected(null)}
              >
                <Plus size={20} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {incoming ? null : current ? (
          <section className="shelf-text">
            <div className="field">
              <label htmlFor={noteId}>{t('shelf.note', { title: titleName(current.title) })}</label>
              <textarea
                id={noteId}
                rows={4}
                maxLength={SHELF_NOTE_MAX}
                value={current.note}
                placeholder={t('shelf.notePlaceholder')}
                onChange={(event) => change({ note: event.target.value })}
              />
              <div className="shelf-text-foot">
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={current.spoiler}
                    onChange={(event) => change({ spoiler: event.target.checked })}
                  />
                  {t('shelf.noteSpoiler')}
                </label>
                <span className="field-hint">
                  {current.note.length} / {SHELF_NOTE_MAX}
                </span>
              </div>
              {current.noteHidden && <p className="field-hint">{t('shelf.hidden')}</p>}
            </div>
            <div className="shelf-text-tools">
              <button
                type="button"
                className="icon-button"
                disabled={index === 0}
                aria-label={t('shelf.moveLeft', { title: titleName(current.title) })}
                onClick={() => move(index - 1)}
              >
                <ArrowLeft size={17} />
              </button>
              <button
                type="button"
                className="icon-button"
                disabled={index === items.length - 1}
                aria-label={t('shelf.moveRight', { title: titleName(current.title) })}
                onClick={() => move(index + 1)}
              >
                <ArrowRight size={17} />
              </button>
              <Button type="button" size="sm" variant="secondary" onClick={() => setSelected(null)}>
                {t(full ? 'shelf.exchange' : 'shelf.addMore')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="danger"
                onClick={() => {
                  setItems(items.filter(({ id }) => id !== selected));
                  setSelected(null);
                }}
              >
                <Trash2 size={14} /> {t('shelf.remove')}
              </Button>
            </div>
          </section>
        ) : (
          <Picker
            kind={kind}
            username={username}
            taken={new Set(items.map(({ id }) => id))}
            onPick={pick}
          />
        )}
        <div className="button-row end shelf-editor-foot">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void close()}>
            {t('common.cancel')}
          </Button>
          <Button type="button" disabled={busy || !dirty} onClick={() => void save()}>
            {t(busy ? 'common.saving' : 'common.save')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
