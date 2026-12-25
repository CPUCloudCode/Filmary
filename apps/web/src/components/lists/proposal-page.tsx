'use client';
import Link from 'next/link';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ListChecks, Pencil, Shield, Undo2 } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  VIEWING_ROUTE_RULE,
  type Locale,
  type PublishedListProposalDetail,
  type PublishedListProposalPage,
  type PublishedListTitle,
} from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { useRun } from '../circles/circle-search';
import { UserLink } from '../community/forum-shared';
import { ReviewForm, ReviewHistory } from '../routes/route-page';
import { RouteStatus } from '../routes/route-view';
import { useConfirm } from '../shared/feedback/confirm';
import { EmptyState, ErrorState, LoadMore, LoginPrompt } from '../shared/feedback/states';
import {
  listHref,
  ProposalList,
  proposalHref,
  TitleCover,
  titleHref,
  titleName,
  useCountsText,
  useProposalKind,
  useTitleSub,
} from './list-parts';
import { ListTags } from './list-tags';
import { languageOrder } from './list-texts';
import { useListWrite } from './use-lists';

const LISTS = '/search?type=lists';
const MINE = '/lists/mine';

function countsOf(items: PublishedListTitle[]) {
  const shows = items.filter((item) => item.kind === 'media' && item.media.type === 'TV').length;
  const books = items.filter((item) => item.kind === 'book').length;
  return { movies: items.length - shows - books, shows, books };
}
/** Changed texts of one language against the published list. */
function useTextChanges() {
  const { t } = useI18n();
  return ({ content, current }: PublishedListProposalDetail, code: Locale) => {
    const [before, after] = [current?.texts[code], content.texts[code]];
    if (!current || (!before && !after)) return [];
    if (!before) return [t('plist.diff.translated')];
    if (!after) return [t('plist.diff.untranslated')];
    return [
      before.title !== after.title && t('plist.diff.title', { title: before.title }),
      before.description !== after.description &&
        (before.description
          ? t('plist.diff.description', { text: before.description })
          : t('plist.diff.descriptionNew')),
      before.sourceUrl !== after.sourceUrl &&
        (before.sourceUrl
          ? t('plist.diff.source', { url: before.sourceUrl })
          : t('plist.diff.sourceNew')),
    ].filter((row) => typeof row === 'string');
  };
}
/** What a proposal changes on the published list. */
function changesOf({ content, current }: PublishedListProposalDetail) {
  if (!current) return null;
  const before = current.items.map(titleHref);
  const after = content.items.map(titleHref);
  const [old, next] = [new Set(before), new Set(after)];
  return {
    added: new Set(after.filter((key) => !old.has(key))),
    removed: current.items.filter((item) => !next.has(titleHref(item))),
    // Only titles on both sides count, so a new one in the middle is no new order.
    reordered:
      before.filter((key) => next.has(key)).join() !== after.filter((key) => old.has(key)).join(),
    language: content.language !== current.language,
    ranked: content.ranked !== current.ranked,
    tags: content.tags.join() !== current.tags.join(),
  };
}

/** What the status means; a list that is to become official stays public in the meantime. */
function statusText({ status, archived, promotion }: PublishedListProposalDetail): MessageKey {
  if (status === 'APPROVED')
    return archived ? 'plist.takenDown' : promotion ? 'plist.promoted' : 'plist.approvedText';
  if (promotion && (status === 'PENDING' || status === 'REJECTED'))
    return `plist.promotion.${status}`;
  return ('routes.statusText.' + status) as MessageKey;
}
function StatusPanel({ detail }: { detail: PublishedListProposalDetail }) {
  const { t, tp } = useI18n();
  const { status, approvals, listId } = detail;
  return (
    <div className="route-state-panel">
      <RouteStatus status={detail.archived ? 'ARCHIVED' : status} />
      <div>
        <p>{t(statusText(detail))}</p>
        {status === 'PENDING' && approvals.admins + approvals.moderators > 0 && (
          <p className="muted">{tp('routes.approvals', approvals.admins + approvals.moderators)}</p>
        )}
        {detail.decisionReason && <q>{detail.decisionReason}</q>}
        {detail.outdated && <p>{t('plist.outdated')}</p>}
        {listId && !detail.archived && (
          <p>
            <Link href={listHref(listId)} className="text-link">
              {t('plist.toList')}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

function Changes({ detail }: { detail: PublishedListProposalDetail }) {
  const { t, tp, f } = useI18n();
  const textChanges = useTextChanges();
  const changes = changesOf(detail);
  if (!changes || !detail.current) return null;
  const { current } = detail;
  const rows = [
    detail.promotion && t('plist.diff.promotion'),
    changes.language &&
      t('plist.diff.language', { language: f.language(current.language) ?? current.language }),
    ...languageOrder(detail.content.language).flatMap((code) =>
      textChanges(detail, code).map((row) => f.language(code) + ' · ' + row),
    ),
    changes.added.size > 0 && tp('plist.diff.added', changes.added.size),
    changes.removed.length > 0 &&
      tp('plist.diff.removed', changes.removed.length) +
        ' ' +
        changes.removed.map(titleName).join(', '),
    changes.reordered && t('plist.diff.order'),
    changes.tags &&
      (current.tags.length
        ? t('plist.diff.tags', {
            tags: current.tags.map((tag) => t(`plist.tag.${tag}`)).join(', '),
          })
        : t('plist.diff.tagsNew')),
    changes.ranked && t(detail.content.ranked ? 'plist.diff.ranked' : 'plist.diff.unranked'),
  ].filter((row) => typeof row === 'string');
  return (
    <section className="plist-diff" aria-labelledby="plist-diff-title">
      <h2 id="plist-diff-title">{t('plist.diff.heading')}</h2>
      {rows.length ? (
        <ul>
          {rows.map((row) => (
            <li key={row}>{row}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t('plist.diff.none')}</p>
      )}
    </section>
  );
}

/** Name, description and source in every language of the proposal. */
function ProposalTexts({ detail }: { detail: PublishedListProposalDetail }) {
  const { t, f } = useI18n();
  const textChanges = useTextChanges();
  const { language, texts } = detail.content;
  return (
    <section className="plist-wording" aria-labelledby="plist-wording-title">
      <h2 id="plist-wording-title">{t('plist.texts')}</h2>
      <ul>
        {languageOrder(language).map((code) => {
          const text = texts[code];
          if (!text) return null;
          return (
            <li key={code}>
              <p className="plist-wording-language">
                <span>{f.language(code)}</span>
                {code === language && <span className="route-tag">{t('plist.tagOriginal')}</span>}
                {textChanges(detail, code).length > 0 && (
                  <span className="route-tag is-new">
                    {t(detail.current?.texts[code] ? 'plist.tagChanged' : 'routes.newStep')}
                  </span>
                )}
              </p>
              <div lang={code}>
                <strong>{text.title}</strong>
                {text.description && <p>{text.description}</p>}
                {text.sourceUrl && (
                  <a
                    href={text.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-link plist-source"
                  >
                    {text.sourceUrl}
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ProposalTitles({ detail }: { detail: PublishedListProposalDetail }) {
  const { t } = useI18n();
  const subOf = useTitleSub();
  const added = changesOf(detail)?.added;
  return (
    <section className="plist-titles" aria-labelledby="plist-proposal-titles">
      <h2 id="plist-proposal-titles">{t('plist.titles')}</h2>
      <ol className="plist-rows">
        {detail.content.items.map((item, index) => (
          <li key={titleHref(item)}>
            <Link href={titleHref(item)} className="plist-row">
              <span className="plist-row-number">{index + 1}</span>
              <span className="plist-edit-cover">
                <TitleCover item={item} small />
              </span>
              <span className="plist-edit-name">
                <strong>{titleName(item)}</strong>
                <small>{subOf(item)}</small>
              </span>
              {added?.has(titleHref(item)) && (
                <span className="route-tag is-new">{t('routes.newStep')}</span>
              )}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function PublishedListProposal({ id }: { id: string }) {
  const { t, f, locale } = useI18n();
  const { session, loading } = useSession();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const write = useListWrite();
  const kindOf = useProposalKind();
  const counts = useCountsText();
  const query = useQuery({
    queryKey: ['published-list', 'proposal', id, session.user?.id, locale],
    enabled: !loading && !!session.user,
    queryFn: () =>
      api<PublishedListProposalDetail>('/public-lists/proposals/' + encodeURIComponent(id)),
  });
  const detail = query.data;
  const own = !detail || detail.mine;
  const back = (
    <Link href={own ? MINE : '/moderation/lists'} className="thread-back">
      <ArrowLeft size={15} aria-hidden="true" /> {t(own ? 'routes.mine' : 'plist.mod.title')}
    </Link>
  );
  if (!loading && !session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('routes.mine')}
          text={t('plist.loginText')}
          returnTo={proposalHref(id)}
        />
      </div>
    );
  if (!detail)
    return (
      <div className="container page narrow">
        {back}
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <div className="skeleton skeleton-block" />
        )}
      </div>
    );
  const { content } = detail;
  return (
    <div className="container page narrow route-page">
      {back}
      <header className="route-page-head">
        <h1>{detail.title}</h1>
        <p className="route-byline">
          <UserLink user={detail.author} />
          <span>{kindOf(detail)}</span>
          <span>{counts(countsOf(content.items))}</span>
          <time dateTime={detail.submittedAt}>{f.relative(detail.submittedAt)}</time>
        </p>
        {detail.canEdit && (
          <div className="button-row">
            <Button asChild size="sm">
              <Link href={proposalHref(id) + '/edit'}>
                <Pencil size={15} aria-hidden="true" /> {t('common.edit')}
              </Link>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                if (
                  await confirm({
                    message: t('routes.withdrawConfirm'),
                    action: t('routes.withdraw'),
                  })
                )
                  void run(() => write('/proposals/' + id, 'DELETE'), t('routes.withdrawn'));
              }}
            >
              <Undo2 size={15} aria-hidden="true" /> {t('routes.withdraw')}
            </Button>
          </div>
        )}
      </header>
      <StatusPanel detail={detail} />
      {detail.reason && (
        <div className="plist-note">
          <strong>{t('plist.note')}</strong>
          <p>{detail.reason}</p>
        </div>
      )}
      {detail.similar.length > 0 && (
        <div className="plist-similar">
          <p>{t('plist.similar')}</p>
          <ul>
            {detail.similar.map((item) => (
              <li key={item.id}>
                <Link href={listHref(item.id)} className="text-link">
                  {item.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Changes detail={detail} />
      <ProposalTexts detail={detail} />
      {content.tags.length > 0 && (
        <section className="plist-titles" aria-labelledby="plist-proposal-tags">
          <h2 id="plist-proposal-tags">{t('plist.tags')}</h2>
          <ListTags tags={content.tags} plain />
        </section>
      )}
      <ProposalTitles detail={detail} />
      {detail.canReview && (
        <ReviewForm
          key={detail.revision}
          outdated={detail.outdated}
          send={(input) =>
            write('/proposals/' + id + '/reviews', 'POST', { ...input, revision: detail.revision })
          }
        />
      )}
      <ReviewHistory reviews={detail.reviews} />
    </div>
  );
}

function useProposals(scope: 'mine' | 'queue', enabled: boolean) {
  const { session } = useSession();
  return useInfiniteQuery({
    queryKey: ['published-list', scope, session.user?.id],
    enabled,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api<PublishedListProposalPage>('/public-lists/proposals/' + scope + '?page=' + pageParam),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
}
function Proposals({
  query,
  queue = false,
  empty,
}: {
  query: ReturnType<typeof useProposals>;
  queue?: boolean;
  empty: React.ReactNode;
}) {
  const { t } = useI18n();
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <div className="skeleton skeleton-block" />;
  const items = query.data.pages.flatMap((page) => page.items);
  if (!items.length) return empty;
  return (
    <>
      <ProposalList items={items} queue={queue} />
      <LoadMore
        hasMore={query.hasNextPage}
        loading={query.isFetchingNextPage}
        onLoad={() => void query.fetchNextPage()}
        label={t('common.loadMore')}
        loadingLabel={t('common.loading')}
      />
    </>
  );
}

export function OwnListProposals() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const query = useProposals('mine', !!session.user);
  return (
    <div className="container page narrow">
      <Link href={LISTS} className="thread-back">
        <ArrowLeft size={15} aria-hidden="true" /> {t('plist.all')}
      </Link>
      {!loading && !session.user ? (
        <LoginPrompt title={t('routes.mine')} text={t('plist.loginText')} returnTo={MINE} />
      ) : (
        <>
          <h1 className="plist-mine-title">{t('plist.mine')}</h1>
          <Proposals
            query={query}
            empty={
              <EmptyState
                icon={ListChecks}
                title={t('routes.mineEmpty')}
                action={
                  <Button asChild>
                    <Link href="/lists/new">{t('plist.new')}</Link>
                  </Button>
                }
              >
                <p>{t('plist.mineEmpty')}</p>
              </EmptyState>
            }
          />
        </>
      )}
    </div>
  );
}

export function ListModeration() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const allowed = session.roles.some((role) => role === 'admin' || role === 'moderator');
  const query = useProposals('queue', !loading && allowed);
  return (
    <div className="container page narrow review-page">
      <h1 className="mod-title">
        <span className="mod-title-icon" aria-hidden="true">
          <Shield size={20} />
        </span>
        {t('plist.mod.title')}
      </h1>
      <p>
        <Link href="/moderation" className="text-link">
          ← {t('review.moderation')}
        </Link>
      </p>
      {!loading && !allowed ? (
        <p>{t('error.403')}</p>
      ) : (
        <>
          <p className="field-hint">{t('routes.rule', VIEWING_ROUTE_RULE)}</p>
          <Proposals
            query={query}
            queue
            empty={<EmptyState icon={ListChecks} title={t('routes.mod.empty')} />}
          />
        </>
      )}
    </div>
  );
}
