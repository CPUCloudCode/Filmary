'use client';
import Link from 'next/link';
import { useState } from 'react';
import { CalendarClock, CalendarPlus, MapPin, Pencil, Ticket } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { type WatchPartyItem } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { PosterImage } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { mediaHref } from '../../lib/links';
import { usePartyActions, useCancelParty } from './party-actions';
import { ProposeDialog } from './party-form';
import { Proposals, PartyPoll } from './party-poll';
import { GuestList, InvitePanel } from './party-guests';
import { PartyEditDialog } from './party-editor';
import { HostTime } from './party-dates';
import { useSeasonLabel } from './party-season';
import { OwnDebt, PartyCostsPanel } from './party-costs';

/** Date line of an invitation: the time, or "no date yet". */
export function PartyWhen({ party }: { party: WatchPartyItem }) {
  const { t, f } = useI18n();
  const Icon = party.kind === 'CINEMA' ? Ticket : CalendarClock;
  return (
    <p className="party-when">
      <Icon size={14} aria-hidden="true" />
      {party.startsAt ? (
        <>
          <time dateTime={party.startsAt}>{f.dateTime(party.startsAt)}</time>
          {!party.isHost && (
            <HostTime at={party.startsAt} zone={party.hostTimezone} name={party.host.displayName} />
          )}
        </>
      ) : party.options.length ? (
        <span className="party-undated-label">
          {t('party.pollCount', { count: party.options.length })}
        </span>
      ) : (
        <span className="party-undated-label">{t('party.noDate')}</span>
      )}
      {party.kind === 'CINEMA' && <span className="chip chip-soft">{t('party.kind.CINEMA')}</span>}
      {party.cancelled && (
        <span className="chip chip-soft is-cancelled">{t('party.cancelled')}</span>
      )}
    </p>
  );
}

/** One invitation: time, place, note, guests; answers for guests, edit/cancel for the host. */
export function PartyCard({
  party,
  compact = false,
}: {
  party: WatchPartyItem;
  compact?: boolean;
}) {
  const { t, f, error } = useI18n();
  const season = useSeasonLabel()(party.season);
  const actions = usePartyActions();
  const cancel = useCancelParty();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [proposing, setProposing] = useState(false);
  const [busy, setBusy] = useState(false);
  const past = !!party.startsAt && new Date(party.startsAt).getTime() < Date.now() - 4 * 3600_000;
  const answer = async (response: 'YES' | 'MAYBE' | 'NO') => {
    setBusy(true);
    try {
      await actions.respond(party.id, { response });
      toast(t(('party.answered.' + response) as MessageKey));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const coming = [...party.guests, ...party.invitees].filter(
    (guest) => guest.response === 'YES',
  ).length;
  const total = party.guests.length + party.invitees.length;
  return (
    <li
      id={'party-' + party.id}
      className={
        'party-card' +
        (party.cancelled ? ' is-cancelled' : '') +
        (compact ? ' is-compact' : '') +
        (party.startsAt ? '' : ' is-undated')
      }
    >
      <Link href={mediaHref(party.media)} className="party-poster" tabIndex={-1}>
        <PosterImage
          path={party.media.posterPath}
          title={party.media.title}
          type={party.media.type}
          size="w154"
        />
      </Link>
      <div className="party-body">
        <PartyWhen party={party} />
        <Link href={mediaHref(party.media)} className="party-title">
          {party.media.title}
        </Link>
        {season && <p className="party-season">{season}</p>}
        {!compact && party.location && (
          <p className="party-where">
            <MapPin size={13} aria-hidden="true" /> {party.location}
          </p>
        )}
        {!compact && party.note && <q className="reco-note">{party.note}</q>}
        {compact ? (
          <p className="muted small">
            {party.isHost
              ? t('party.compactHost', { count: coming, total })
              : t('party.compactGuest', { name: party.host.displayName })}
            <OwnDebt party={party} />
          </p>
        ) : (
          <GuestList party={party} />
        )}
        {!compact && <PartyPoll party={party} />}
        {!compact && <Proposals party={party} />}
        {!party.cancelled && !past && !compact && (
          <div className="party-actions">
            {party.isHost ? (
              <>
                <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil size={14} /> {t('party.edit')}
                </Button>
                <Button size="sm" variant="danger" onClick={() => void cancel(party)}>
                  {t('party.cancel')}
                </Button>
              </>
            ) : (
              <>
                {/* In a poll the votes are the answer; they become one when a date is fixed. */}
                {!party.options.length && (
                  <div
                    className="segmented party-answer"
                    role="group"
                    aria-label={t('party.answer')}
                  >
                    {(['YES', 'MAYBE', 'NO'] as const).map((response) => (
                      <button
                        key={response}
                        type="button"
                        aria-pressed={party.myResponse === response}
                        disabled={busy}
                        className={'is-' + response.toLowerCase()}
                        onClick={() => void answer(response)}
                      >
                        {t(('party.answer.' + response) as MessageKey)}
                      </button>
                    ))}
                  </div>
                )}
                <Button size="sm" variant="ghost" onClick={() => setProposing(true)}>
                  <CalendarPlus size={14} />
                  {party.myProposal
                    ? t('party.myProposal', { date: f.dateTime(party.myProposal) ?? '' })
                    : t(party.startsAt ? 'party.propose' : 'party.proposeFirst')}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      {!compact && <PartyCostsPanel party={party} past={past} />}
      {party.isHost && !party.cancelled && !past && !compact && <InvitePanel party={party} />}
      {party.isHost ? (
        <PartyEditDialog party={party} open={editing} onOpenChange={setEditing} />
      ) : (
        <ProposeDialog party={party} open={proposing} onOpenChange={setProposing} />
      )}
    </li>
  );
}
