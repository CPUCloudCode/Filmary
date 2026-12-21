'use client';
import { useState } from 'react';
import { CalendarPlus, Check, CircleHelp, Vote, X } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { type PartyVote, type WatchPartyItem } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { DateTimeField } from '../shared/forms/fields';
import { usePartyActions, useFixDate, useVote } from './party-actions';
import { HostTime, eveningOf, localInput } from './party-dates';

/** Host: guests' date suggestions with one click to take one over for everyone. */
export function Proposals({ party }: { party: WatchPartyItem }) {
  const { t, f, error } = useI18n();
  const actions = usePartyActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const proposals = [
    ...party.guests.flatMap((guest) =>
      guest.proposedAt
        ? [
            {
              key: guest.user.username,
              name: guest.user.displayName,
              avatarUrl: guest.user.avatarUrl,
              at: guest.proposedAt,
            },
          ]
        : [],
    ),
    ...party.invitees.flatMap((invitee) =>
      invitee.proposedAt
        ? [{ key: invitee.id, name: invitee.name, avatarUrl: null, at: invitee.proposedAt }]
        : [],
    ),
  ];
  if (!party.isHost || !proposals.length || party.cancelled) return null;
  const adopt = async (at: string) => {
    setBusy(true);
    try {
      await actions.update(party.id, { startsAt: at });
      toast(t('party.adopted'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="party-proposals" role="group" aria-label={t('party.proposals')}>
      <p className="field-label">
        <CalendarPlus size={13} aria-hidden="true" /> {t('party.proposals')}
      </p>
      <ul>
        {proposals.map((proposal) => (
          <li key={proposal.key}>
            <Avatar name={proposal.name} src={proposal.avatarUrl} size="xs" />
            <span>
              {t('party.proposalBy', {
                name: proposal.name,
                date: f.dateTime(proposal.at) ?? '',
              })}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void adopt(proposal.at)}
            >
              {t('party.adopt')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const voteIcon = { YES: Check, MAYBE: CircleHelp, NO: X } as const;

/** A guest's own date for the poll: a button that opens one date field. */
export function AddPollDate({
  after,
  busy,
  onAdd,
}: {
  /** The latest poll date; the field starts the evening after it. */
  after: string | undefined;
  busy: boolean;
  onAdd: (at: string) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState('');
  if (!open)
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          setWhen(
            after ? localInput(new Date(new Date(after).getTime() + 86_400_000)) : eveningOf(),
          );
          setOpen(true);
        }}
      >
        <CalendarPlus size={14} /> {t('party.pollGuestAdd')}
      </Button>
    );
  const submit = () => void onAdd(new Date(when).toISOString()).then((ok) => ok && setOpen(false));
  return (
    <div className="party-poll-add" role="group" aria-label={t('party.pollGuestAdd')}>
      <DateTimeField
        ariaLabel={t('party.pollGuestAdd')}
        value={when}
        min={localInput(new Date())}
        required
        autoFocus
        onValueChange={setWhen}
      />
      <span className="field-hint">{t('party.pollGuestAddHint')}</span>
      <div className="button-row">
        <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </Button>
        <Button type="button" size="sm" disabled={busy || !when} onClick={submit}>
          <CalendarPlus size={14} /> {t('party.pollGuestAddSend')}
        </Button>
      </div>
    </div>
  );
}

/** Date poll: every offered date with the votes; guests vote, the host picks one. */
export function PartyPoll({ party }: { party: WatchPartyItem }) {
  const { t, f, error } = useI18n();
  const fix = useFixDate();
  const vote = useVote();
  const actions = usePartyActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const addDate = async (at: string) => {
    setBusy(true);
    try {
      await actions.respond(party.id, { addOption: at });
      toast(t('party.pollGuestAdded'));
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!party.options.length) return null;
  const yes = (option: WatchPartyItem['options'][number]) =>
    option.votes.filter((entry) => entry.response === 'YES').length;
  const best = Math.max(...party.options.map(yes));
  const open = !party.cancelled;
  return (
    <div className="party-poll" role="group" aria-label={t('party.pollTitle')}>
      <p className="field-label">
        <Vote size={13} aria-hidden="true" /> {t('party.pollTitle')}
      </p>
      <ul>
        {party.options.map((option) => {
          const count = (response: PartyVote) =>
            option.votes.filter((entry) => entry.response === response).length;
          return (
            <li key={option.id} className={best > 0 && yes(option) === best ? 'is-best' : ''}>
              <div className="party-poll-head">
                <time dateTime={option.startsAt}>{f.dateTime(option.startsAt)}</time>
                {option.addedBy && (
                  <small className="muted">
                    {t('party.pollAddedBy', { name: option.addedBy })}
                  </small>
                )}
                {!party.isHost && (
                  <HostTime
                    at={option.startsAt}
                    zone={party.hostTimezone}
                    name={party.host.displayName}
                  />
                )}
                {best > 0 && yes(option) === best && (
                  <span className="chip chip-soft">{t('party.pollBest')}</span>
                )}
              </div>
              <p
                className="party-poll-votes"
                title={t('party.pollVoters', {
                  yes: count('YES'),
                  maybe: count('MAYBE'),
                  no: count('NO'),
                })}
              >
                {option.votes.length ? (
                  option.votes.map((entry) => {
                    const Icon = voteIcon[entry.response];
                    return (
                      <span
                        key={entry.name}
                        className={'party-poll-voter is-' + entry.response.toLowerCase()}
                        title={
                          entry.name + ': ' + t(('party.vote.' + entry.response) as MessageKey)
                        }
                      >
                        <Avatar name={entry.name} src={entry.avatarUrl} size="xs" />
                        <Icon size={10} aria-hidden="true" />
                        <span className="sr-only">
                          {entry.name}: {t(('party.vote.' + entry.response) as MessageKey)}
                        </span>
                      </span>
                    );
                  })
                ) : (
                  <span className="muted small">{t('party.pollNoVotes')}</span>
                )}
              </p>
              {open && party.isHost && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void fix(party, option.startsAt)}
                >
                  {t('party.pollFix')}
                </Button>
              )}
              {open && !party.isHost && (
                <div
                  className="segmented party-answer"
                  role="group"
                  aria-label={f.dateTime(option.startsAt) ?? ''}
                >
                  {(['YES', 'MAYBE', 'NO'] as const).map((response) => (
                    <button
                      key={response}
                      type="button"
                      aria-pressed={option.mine === response}
                      disabled={busy}
                      className={'is-' + response.toLowerCase()}
                      onClick={() => {
                        setBusy(true);
                        void vote(party, option.id, response).finally(() => setBusy(false));
                      }}
                    >
                      {t(('party.vote.' + response) as MessageKey)}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {party.canAddOption && (
        <AddPollDate
          after={party.options[party.options.length - 1]?.startsAt}
          busy={busy}
          onAdd={addDate}
        />
      )}
    </div>
  );
}
