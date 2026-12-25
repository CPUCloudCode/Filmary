'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  isLocale,
  PUBLISHED_LIST_LIMITS as LIMITS,
  samePublishedListWording,
  VIEWING_ROUTE_RULE,
  type BookListDetail,
  type BookListSummary,
  type CustomListDetail,
  type CustomListPage,
  type ForumReference,
  type Locale,
  type PublishedListDetail,
  type PublishedListKind,
  type PublishedListProposalDetail,
  type PublishedListSubmitResult,
  type PublishedListTitle,
  type PublishedListVersion,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { useDebounced } from '../catalog/search/search-palette';
import { useRun } from '../circles/circle-search';
import { EntitySearch } from '../community/forum-shared';
import { FormBack, FormCancel, useLeaveGuard } from '../shared/forms/form-exit';
import { ErrorState, LoginPrompt } from '../shared/feedback/states';
import {
  listHref,
  proposalHref,
  TitleCover,
  titleHref,
  titleName,
  useTitleSub,
} from './list-parts';
import { draftsOf, ListTextFields, moveOriginal, textProblem, textsOf } from './list-texts';
import { ListTagPicker } from './list-tags';
import { useListWrite } from './use-lists';

type OwnList = { kind: 'media' | 'book'; id: string };
const keyOf = (item: PublishedListTitle) =>
  item.kind + ':' + (item.kind === 'media' ? item.media.id : item.book.id);
const entryOf = (item: PublishedListTitle) => ({
  kind: item.kind,
  id: item.kind === 'media' ? item.media.id : item.book.id,
});
const toTitle = (item: ForumReference): PublishedListTitle | null =>
  item.kind === 'media'
    ? { kind: 'media', media: item.media }
    : item.kind === 'book'
      ? { kind: 'book', book: item.book }
      : null;
/** Appends titles that are not on the list yet, up to the limit. */
function append(list: PublishedListTitle[], added: PublishedListTitle[]) {
  const known = new Set(list.map(keyOf));
  return [...list, ...added.filter((item) => !known.has(keyOf(item)))].slice(0, LIMITS.maxItems);
}

/** Content of an own list as a starting point. Its texts count as written in `language`. */
async function loadOwn({ kind, id }: OwnList, language: Locale): Promise<PublishedListVersion> {
  const wording = (list: { name: string; description: string }) => ({
    language,
    texts: {
      [language]: {
        title: list.name.slice(0, LIMITS.title),
        description: list.description.slice(0, LIMITS.description),
        sourceUrl: null,
      },
    },
  });
  if (kind === 'media') {
    const list = await api<CustomListDetail>('/lists/' + encodeURIComponent(id));
    return {
      ...wording(list),
      ranked: false,
      tags: [],
      items: list.items.map(({ media }) => ({
        kind: 'media',
        media: {
          id: media.id,
          type: media.type,
          title: media.title,
          posterPath: media.posterPath,
          releaseDate: media.releaseDate,
        },
      })),
    };
  }
  const list = await api<BookListDetail>('/books/lists/' + encodeURIComponent(id));
  return {
    ...wording(list),
    ranked: list.ranked,
    tags: [],
    items: list.items.map(({ book }) => ({
      kind: 'book',
      book: {
        id: book.id,
        title: book.title,
        authors: book.authors,
        coverUrl: book.coverUrl,
        year: book.firstPublishedYear,
      },
    })),
  };
}

/** Takes the titles of an own list over. */
function OwnListPicker({ onPick }: { onPick: (items: PublishedListTitle[]) => void }) {
  const { t, locale } = useI18n();
  const { session } = useSession();
  const { busy, run } = useRun();
  const { data } = useQuery({
    queryKey: ['published-list', 'own-lists', session.user?.id],
    queryFn: async () => {
      const [media, books] = await Promise.all([
        api<CustomListPage>('/lists'),
        api<{ items: BookListSummary[] }>('/books/lists'),
      ]);
      return [
        ...media.items
          .filter((list) => list.count && (!list.shared || list.shared.mine))
          .map((list) => ({ value: 'media:' + list.id, label: list.name })),
        ...books.items
          .filter((list) => list.count)
          .map((list) => ({ value: 'book:' + list.id, label: list.name })),
      ];
    },
  });
  if (!data?.length) return null;
  return (
    <Select
      label={t('plist.takeOver')}
      value=""
      disabled={busy}
      onValueChange={(value) =>
        void run(async () => {
          const source = parseSource(value);
          if (source) onPick((await loadOwn(source, locale)).items);
        })
      }
      placeholder={t('plist.takeOver')}
      options={data}
    />
  );
}

/** Official lists that exist already, while someone types the title of a new one. */
function SimilarLists({ title }: { title: string }) {
  const { t } = useI18n();
  const q = useDebounced(title.trim(), 350);
  const { data } = useQuery({
    queryKey: ['published-list', 'similar', q],
    enabled: q.length >= 3,
    staleTime: 60_000,
    queryFn: () =>
      api<{ items: { id: string; title: string }[] }>(
        '/public-lists/similar?' + new URLSearchParams({ title: q }),
      ),
  });
  if (q.length < 3 || !data?.items.length) return null;
  return (
    <div className="plist-similar" role="status">
      <p>{t('plist.similar')}</p>
      <ul>
        {data.items.map((item) => (
          <li key={item.id}>
            <Link href={listHref(item.id)} className="text-link" target="_blank">
              {item.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ItemRow({
  item,
  position,
  count,
  onMove,
  onRemove,
}: {
  item: PublishedListTitle;
  position: number;
  count: number;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const subOf = useTitleSub();
  const title = titleName(item);
  const [value, setValue] = useState<string | null>(null);
  const commit = () => {
    const to = Math.round(Number(value));
    if (value && Number.isFinite(to) && to >= 1) onMove(Math.min(count, to) - 1);
    setValue(null);
  };
  return (
    <li className="plist-edit-row">
      <input
        type="text"
        inputMode="numeric"
        className="plist-edit-position"
        value={value ?? String(position + 1)}
        maxLength={3}
        aria-label={t('plist.position', { title })}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setValue(event.target.value.replace(/\D/g, ''))}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && commit()}
      />
      <span className="plist-edit-cover">
        <TitleCover item={item} small />
      </span>
      <span className="plist-edit-name">
        <strong>{title}</strong>
        <small>{subOf(item)}</small>
      </span>
      <span className="route-edit-tools">
        <button
          type="button"
          className="icon-button small"
          disabled={position === 0}
          onClick={() => onMove(position - 1)}
          aria-label={t('routes.moveUp', { title })}
          title={t('routes.up')}
        >
          <ArrowUp size={16} />
        </button>
        <button
          type="button"
          className="icon-button small"
          disabled={position === count - 1}
          onClick={() => onMove(position + 1)}
          aria-label={t('routes.moveDown', { title })}
          title={t('routes.down')}
        >
          <ArrowDown size={16} />
        </button>
        <button
          type="button"
          className="icon-button small is-danger"
          onClick={onRemove}
          aria-label={t('routes.removeStep', { title })}
          title={t('common.remove')}
        >
          <X size={16} />
        </button>
      </span>
    </li>
  );
}

function EditorForm({
  start,
  initialKind,
  promotion,
  source,
  list,
  proposal,
  textLanguage,
}: {
  start: PublishedListVersion | null;
  initialKind: PublishedListKind;
  /** The own published list is to become an official one. */
  promotion: boolean;
  /** Own list a new publication belongs to. */
  source: OwnList | null;
  /** Published list that is changed. */
  list: PublishedListDetail | null;
  /** Own open proposal that is edited. */
  proposal: PublishedListProposalDetail | null;
  /** Language whose texts are open at first, for adding a translation. */
  textLanguage: Locale | null;
}) {
  const { t, tp, f, locale } = useI18n();
  const router = useRouter();
  const write = useListWrite();
  const { busy, run } = useRun();
  const [kind, setKind] = useState(initialKind);
  const [language, setLanguage] = useState<Locale>(start?.language ?? locale);
  const [drafts, setDrafts] = useState(() => draftsOf(start?.texts ?? {}));
  const [tab, setTab] = useState<Locale>(
    textLanguage ?? (start && !start.texts[locale] ? start.language : locale),
  );
  const [ranked, setRanked] = useState(start?.ranked ?? false);
  const [tags, setTags] = useState(start?.tags ?? []);
  const [items, setItems] = useState(() => (start?.items ?? []).slice(0, LIMITS.maxItems));
  const [reason, setReason] = useState(proposal?.reason ?? '');
  const [tried, setTried] = useState(false);
  const [saved, setSaved] = useState(false);

  const official = kind === 'OFFICIAL';
  const fresh = !list && !proposal;
  const input = {
    language,
    // Only official lists ask for a source; one typed before the kind changed stays behind.
    texts: textsOf(
      fresh && !official
        ? Object.fromEntries(
            Object.entries(drafts).map(([code, draft]) => [code, { ...draft, sourceUrl: '' }]),
          )
        : drafts,
    ),
    ranked,
    tags,
    items: items.map(entryOf),
    reason: reason.trim(),
  };
  const [initial] = useState(() => JSON.stringify(input));
  const dirty = !saved && JSON.stringify(input) !== initial;
  useLeaveGuard(dirty);

  // New titles, a new order and tags on an own list are live at once; only its texts are reviewed.
  const direct = !!list && !official && samePublishedListWording(list, input);
  const wrong = textProblem(input);
  const problem = wrong
    ? wrong.field === 'title'
      ? t('plist.errTitle', { language: f.language(wrong.language) ?? wrong.language })
      : wrong.field === 'description'
        ? t('plist.errDescription')
        : f.language(wrong.language) + ': ' + t('routes.errSource')
    : items.length < LIMITS.minItems
      ? tp('plist.errItems', LIMITS.minItems)
      : null;
  const changeLanguage = (next: Locale) => {
    // The text belongs to the language it was written in, until other versions build on it.
    if (fresh) setDrafts((current) => moveOriginal(current, language, next));
    if (tab === language) setTab(next);
    setLanguage(next);
  };
  const back = proposal
    ? proposalHref(proposal.id)
    : list
      ? listHref(list.id)
      : '/search?type=lists';
  const move = (from: number, to: number) =>
    setItems((current) => {
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item!);
      return next;
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (wrong) setTab(wrong.language);
    if (problem) return;
    void run(
      async () => {
        if (proposal) {
          await write('/proposals/' + proposal.id, 'PUT', {
            ...input,
            revision: proposal.revision,
          });
          setSaved(true);
          router.push(proposalHref(proposal.id));
          return;
        }
        const result = await write<PublishedListSubmitResult>('', 'POST', {
          ...input,
          kind,
          base: list && { listId: list.id, version: list.version },
          source: official || list ? null : source,
        });
        setSaved(true);
        router.push(result.listId ? listHref(result.listId) : proposalHref(result.proposalId!));
      },
      t(proposal ? 'routes.updated' : direct ? 'plist.savedLive' : 'routes.submitted'),
    );
  };

  return (
    <form className="container page narrow route-editor plist-editor" onSubmit={submit}>
      <FormBack href={back} label={t('common.back')} />
      <h1>
        {t(
          proposal
            ? 'routes.editTitle'
            : list
              ? promotion
                ? 'plist.promote'
                : official
                  ? 'routes.suggestChange'
                  : 'plist.editOwn'
              : official
                ? 'plist.proposeOfficial'
                : 'plist.new',
        )}
      </h1>
      {fresh && !source && (
        <fieldset className="plist-kinds">
          <legend className="sr-only">{t('plist.kindLabel')}</legend>
          {(['COMMUNITY', 'OFFICIAL'] as const).map((value) => (
            <label key={value} className={kind === value ? 'is-active' : ''}>
              <input
                type="radio"
                name="plist-kind"
                checked={kind === value}
                onChange={() => setKind(value)}
              />
              <span>
                <strong>{t(`plist.choose.${value}`)}</strong>
                <small>{t(`plist.chooseText.${value}`)}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {proposal?.decisionReason && (
        <div className="route-state-panel">
          <div>
            <p>{t('routes.statusText.CHANGES_REQUESTED')}</p>
            <q>{proposal.decisionReason}</q>
          </div>
        </div>
      )}
      {promotion && (
        <div className="plist-note">
          <strong>{t('plist.promoteHeading')}</strong>
          <p>{t('plist.promoteText')}</p>
          <p>{t('plist.promoteOpen')}</p>
        </div>
      )}
      <ListTextFields
        language={language}
        onLanguageChange={changeLanguage}
        drafts={drafts}
        onChange={setDrafts}
        tab={tab}
        onTabChange={setTab}
        official={official}
      />
      {((fresh && official) || promotion) && <SimilarLists title={drafts[tab]?.title ?? ''} />}

      <section
        className="route-edit-steps"
        aria-labelledby="plist-items-title"
        onKeyDown={(event) => {
          // Enter in the search or a position must not send the form.
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement)
            event.preventDefault();
        }}
      >
        <div className="plist-edit-head">
          <h2 id="plist-items-title">
            {t('plist.titles')}{' '}
            <span className="muted">
              {items.length}/{LIMITS.maxItems}
            </span>
          </h2>
          <OwnListPicker onPick={(added) => setItems((current) => append(current, added))} />
        </div>
        {items.length < LIMITS.maxItems ? (
          <div className="route-edit-add">
            <EntitySearch
              titlesOnly
              taken={new Set(items.map(titleHref))}
              takenLabel={t('plist.taken')}
              onPick={(item) => {
                const added = toTitle(item);
                if (added) setItems((current) => append(current, [added]));
              }}
            />
          </div>
        ) : (
          <p className="field-hint">{t('plist.full', { count: LIMITS.maxItems })}</p>
        )}
        {items.length > 0 && (
          <ol className="plist-edit-items">
            {items.map((item, index) => (
              <ItemRow
                key={keyOf(item)}
                item={item}
                position={index}
                count={items.length}
                onMove={(to) => move(index, to)}
                onRemove={() =>
                  setItems((current) => current.filter((other) => keyOf(other) !== keyOf(item)))
                }
              />
            ))}
          </ol>
        )}
        <label className="check-row">
          <input
            type="checkbox"
            checked={ranked}
            onChange={(event) => setRanked(event.target.checked)}
          />
          {t('plist.ranked')}
        </label>
      </section>

      <ListTagPicker tags={tags} onChange={setTags} />

      {!direct && (
        <label className="field">
          <span className="field-label">
            {t('plist.note')} <span className="muted">({t('forum.optional')})</span>
          </span>
          <textarea
            rows={2}
            value={reason}
            maxLength={LIMITS.reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <span className="field-hint">{t('plist.noteHint')}</span>
        </label>
      )}

      <div className="route-edit-submit">
        {tried && problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <p className="field-hint">
          {direct
            ? t('plist.directHint')
            : (fresh ? t('plist.publicHint') + ' ' : '') +
              t('routes.rule', VIEWING_ROUTE_RULE)}{' '}
          {proposal && t('routes.revisionHint')}{' '}
          <Link href="/guidelines" className="text-link">
            {t('footer.guidelines')}
          </Link>
        </p>
        <div className="button-row end">
          <FormCancel href={back} dirty={dirty} />
          <Button type="submit" disabled={busy}>
            {t(proposal ? 'routes.resubmit' : direct ? 'common.save' : 'routes.submit')}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** `media:<id>` or `book:<id>` from the address. */
export function parseSource(value: string | null | undefined): OwnList | null {
  const match = /^(media|book):([0-9a-f-]{36})$/.exec(value ?? '');
  return match ? { kind: match[1] as OwnList['kind'], id: match[2]! } : null;
}

/**
 * A new list, a change to a published one (`listId`) or an own open proposal (`proposalId`). With
 * the kind OFFICIAL, an own published list is submitted to become an official one.
 */
export function PublishedListEditor({
  kind = 'COMMUNITY',
  source: rawSource = null,
  listId = null,
  proposalId = null,
  textLanguage: rawLanguage = null,
}: {
  kind?: PublishedListKind;
  source?: string | null;
  listId?: string | null;
  proposalId?: string | null;
  textLanguage?: string | null;
}) {
  const { t, locale } = useI18n();
  const { session, loading } = useSession();
  const source = parseSource(rawSource);
  const needed = !!(source || listId || proposalId);
  const query = useQuery({
    queryKey: [
      'published-list',
      'editor',
      proposalId ?? listId,
      rawSource,
      session.user?.id,
      locale,
    ],
    enabled: !loading && !!session.user && needed,
    // Always the current version, but no background refresh while someone is typing.
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async () => {
      const [proposal, list, own] = await Promise.all([
        proposalId
          ? api<PublishedListProposalDetail>(
              '/public-lists/proposals/' + encodeURIComponent(proposalId),
            )
          : null,
        listId ? api<PublishedListDetail>('/public-lists/' + encodeURIComponent(listId)) : null,
        source && !proposalId ? loadOwn(source, locale) : null,
      ]);
      return { proposal, list, own };
    },
  });
  if (!loading && !session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('plist.new')}
          text={t('plist.loginText')}
          returnTo={proposalId ? proposalHref(proposalId) + '/edit' : '/lists/new'}
        />
      </div>
    );
  if (needed && query.error)
    return (
      <div className="container page narrow">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  if (loading || (needed && !query.data))
    return (
      <div className="container page narrow">
        <div className="skeleton skeleton-block" />
      </div>
    );
  const { proposal = null, list = null, own = null } = query.data ?? {};
  const closed = proposal
    ? !proposal.canEdit
    : list
      ? !list.canPropose || list.openProposalId
      : null;
  if (closed)
    return (
      <div className="container page narrow">
        <p>{t(list?.openProposalId ? 'plist.alreadyOpen' : 'routes.closed')}</p>
        <Link
          href={
            proposal
              ? proposalHref(proposal.id)
              : list!.openProposalId
                ? proposalHref(list!.openProposalId)
                : listHref(list!.id)
          }
          className="text-link"
        >
          {proposal?.title ?? list!.title}
        </Link>
      </div>
    );
  const promotion = proposal
    ? proposal.promotion
    : kind === 'OFFICIAL' && list?.kind === 'COMMUNITY';
  const start = proposal
    ? {
        ...proposal.content,
        // Languages others added in the meantime are kept instead of dropped by saving again.
        texts:
          proposal.outdated && proposal.current
            ? { ...proposal.current.texts, ...proposal.content.texts }
            : proposal.content.texts,
      }
    : list
      ? { ...list, items: own && list.mine ? own.items : list.items }
      : own;
  return (
    <EditorForm
      key={proposal ? proposal.revision : 'new'}
      start={start}
      initialKind={
        proposal?.kind ?? (promotion ? 'OFFICIAL' : (list?.kind ?? (source ? 'COMMUNITY' : kind)))
      }
      promotion={promotion}
      source={source}
      list={list}
      proposal={proposal}
      textLanguage={isLocale(rawLanguage) ? rawLanguage : null}
    />
  );
}
