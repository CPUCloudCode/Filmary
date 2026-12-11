'use client';
import { useState } from 'react';
import { CalendarPlus, Check, CircleHelp, Vote, X } from 'lucide-react';
import { Button } from '@filmary/ui';
import { type PartyVote, type WatchPartyItem } from '@filmary/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { usePartyActions, useFixDate, useVote } from './party-actions';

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

/** Date poll: every offered date with the votes; guests vote, the host picks one. */
export function PartyPoll({ party }: { party: WatchPartyItem }) {
  const { t, f } = useI18n();
  const fix = useFixDate();
  const vote = useVote();
  const [busy, setBusy] = useState(false);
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
    </div>
  );
}
