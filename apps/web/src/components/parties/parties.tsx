'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { PartyPopper, Ticket, UsersRound } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { type MediaCard } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from '../shared/feedback/states';
import { useParties } from './party-actions';
import { PartyPlanner } from './party-form';
import { PartyCard } from './party-card';
import { useSeasonLabel } from './party-season';
import { OpenCosts } from './party-costs';

/** /parties: upcoming (incl. open suggestions) and past invitations. */
export function PartiesPage() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const query = useParties(scope);
  // The night a notice or the summary leads to; it may be among the past ones.
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    const read = () =>
      setTarget(/^#party-([0-9a-f-]{36})$/.exec(window.location.hash)?.[1] ?? null);
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const loaded = query.isPlaceholderData ? undefined : query.data;
  useEffect(() => {
    if (!target || !loaded) return;
    if (loaded.items.some((party) => party.id === target)) {
      window.location.replace('#party-' + target);
      setTarget(null);
    } else if (scope === 'upcoming') setScope('past');
    else setTarget(null);
  }, [target, loaded, scope]);
  if (!session.user && !loading)
    return (
      <div className="container page narrow">
        <LoginPrompt title={t('party.nav')} text={t('party.login')} returnTo="/parties" />
      </div>
    );
  return (
    <div className="container page">
      <PageHeader
        title={t('party.nav')}
        description={t('party.intro')}
        actions={
          <Button asChild variant="secondary">
            <Link href="/circles">
              <UsersRound size={15} /> {t('circle.nav')}
            </Link>
          </Button>
        }
      />
      <OpenCosts
        onOpen={(item) => {
          setScope(item.scope);
          setTarget(item.partyId);
        }}
      />
      <div className="segmented party-scope" role="group" aria-label={t('party.nav')}>
        {(['upcoming', 'past'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={scope === value}
            onClick={() => setScope(value)}
          >
            {t(value === 'upcoming' ? 'party.upcoming' : 'party.past')}
          </button>
        ))}
      </div>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : !query.data.items.length ? (
        <EmptyState
          icon={PartyPopper}
          title={t(scope === 'upcoming' ? 'party.empty' : 'party.emptyPast')}
        >
          {scope === 'upcoming' && <p>{t('party.emptyText')}</p>}
        </EmptyState>
      ) : (
        <ul className="party-list">
          {query.data.items.map((party) => (
            <PartyCard key={party.id} party={party} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Home and calendar: the next invitations. */
export function UpcomingParties({ limit = 2 }: { limit?: number }) {
  const { t } = useI18n();
  const query = useParties('upcoming');
  const items = query.data?.items.filter((party) => !party.cancelled) ?? [];
  if (!items.length) return null;
  return (
    <section className="panel reco-panel" aria-labelledby="upcoming-parties-title">
      <div className="panel-head">
        <h2 id="upcoming-parties-title">
          <PartyPopper size={17} aria-hidden="true" /> {t('party.nav')}
        </h2>
        <Link href="/parties" className="section-link">
          {t('party.all')}
        </Link>
      </div>
      <ul className="party-list is-compact">
        {items.slice(0, limit).map((party) => (
          <PartyCard key={party.id} party={party} compact />
        ))}
      </ul>
    </section>
  );
}

/** Title page: upcoming invitations for this title (as short lines) and the planner. */
export function TitleParties({
  media,
  planner = true,
}: {
  media: Pick<MediaCard, 'id' | 'title'>;
  /** False where the planner button sits elsewhere (title page action column). */
  planner?: boolean;
}) {
  const { t, f } = useI18n();
  const seasonLabel = useSeasonLabel();
  const { session } = useSession();
  const query = useParties('upcoming', media.id);
  const items = useMemo(
    () => query.data?.items.filter((party) => !party.cancelled) ?? [],
    [query.data],
  );
  if (!session.user || (!planner && !items.length)) return null;
  return (
    <div className="title-parties">
      {items.slice(0, 3).map((party) => {
        const coming = [...party.guests, ...party.invitees].filter(
          (guest) => guest.response === 'YES',
        ).length;
        const total = party.guests.length + party.invitees.length;
        return (
          <Link key={party.id} href={'/parties#party-' + party.id} className="title-party">
            {party.kind === 'CINEMA' ? (
              <Ticket size={15} aria-hidden="true" />
            ) : (
              <PartyPopper size={15} aria-hidden="true" />
            )}
            {party.season !== null && <span>{seasonLabel(party.season)}</span>}
            {party.startsAt ? (
              <time dateTime={party.startsAt}>{f.dateTime(party.startsAt)}</time>
            ) : party.options.length ? (
              <span>{t('party.pollCount', { count: party.options.length })}</span>
            ) : (
              <span>{t('party.noDate')}</span>
            )}
            <span className="muted">
              {party.isHost
                ? t('party.compactHost', { count: coming, total })
                : t('party.compactGuest', { name: party.host.displayName })}
            </span>
          </Link>
        );
      })}
      {planner && <PartyPlanner media={media} />}
    </div>
  );
}

export { useParties, usePartyActions, useFixDate, useVote, useCancelParty } from './party-actions';
export { localInput, eveningOf, type WhenMode } from './party-dates';
export { PartyPlanner, PartyDialog, ProposeDialog } from './party-form';
export { PartyEditDialog } from './party-editor';
export { PartyCard, PartyWhen } from './party-card';
