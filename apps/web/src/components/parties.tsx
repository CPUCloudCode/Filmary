'use client';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarPlus,
  Check,
  CircleHelp,
  Copy,
  Link2,
  Mail,
  MapPin,
  PartyPopper,
  Pencil,
  Plus,
  RefreshCw,
  Ticket,
  UserRound,
  Vote,
  X,
} from 'lucide-react';
import { Button, Dialog } from '@filmary/ui';
import { DateTimeField } from './fields';
import {
  PARTY_MAILS_MAX,
  PARTY_OPTIONS_MAX,
  type FriendItem,
  type LibraryEntry,
  type MediaCard,
  type PartyKind,
  type PartyResponse,
  type PartyVote,
  type UserRef,
  type WatchPartyInviteeItem,
  type WatchPartyItem,
  type WatchPartyPage,
} from '@filmary/contracts';
import { api } from '../lib/api';
import { useI18n, type MessageKey } from '../i18n';
import { Avatar, PosterImage } from './media';
import { useSession } from './providers';
import { EmptyState, ErrorState, LoginPrompt, PageHeader } from './states';
import { useToast } from './toast';
import { useConfirm } from './confirm';
import { CompanionEditor } from './companions';
import { mediaHref } from '../lib/links';

export function useParties(scope: 'upcoming' | 'past' = 'upcoming', media?: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['parties', session.user?.id ?? null, scope, media ?? 'all'],
    enabled: !!session.user,
    queryFn: () =>
      api<WatchPartyPage>(
        '/parties?' + new URLSearchParams({ scope, ...(media ? { media } : {}) }),
      ),
  });
}
function useFriendUsers() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['friends', session.user?.id ?? null],
    enabled: !!session.user,
    queryFn: () => api<{ items: FriendItem[] }>('/me/friends'),
    select: (data) =>
      data.items.filter((item) => item.state === 'FRIENDS').map((item) => item.user),
  });
}
/** "2026-11-20T20:00" in the browser's time zone, for datetime-local inputs. */
export function localInput(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  );
}
/** A local day (YYYY-MM-DD) at 20:00, or tomorrow evening. */
export function eveningOf(day?: string) {
  const date = day ? new Date(day + 'T20:00:00') : new Date();
  if (!day) {
    date.setDate(date.getDate() + 1);
    date.setHours(20, 0, 0, 0);
  }
  return localInput(date);
}

/** Every write refreshes invitations and the own calendar. */
export function usePartyActions() {
  const { session } = useSession();
  const client = useQueryClient();
  return useMemo(() => {
    const send = async (path: string, method: string, body: unknown) => {
      const result = await api<WatchPartyItem>(
        '/parties' + path,
        { method, body: JSON.stringify(body) },
        session.csrfToken,
      );
      await Promise.all(
        ['parties', 'cal-mine'].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
      return result;
    };
    return {
      create: (body: Record<string, unknown>) => send('', 'POST', body),
      update: (id: string, body: Record<string, unknown>) => send('/' + id, 'PATCH', body),
      respond: (
        id: string,
        body: {
          response?: string;
          proposedAt?: string | null;
          votes?: Record<string, PartyVote>;
        },
      ) => send('/' + id + '/response', 'POST', body),
      mail: (id: string, invites: { name: string; email: string }[]) =>
        send('/' + id + '/mail', 'POST', { invites }),
      cancel: (id: string) => send('/' + id + '/cancel', 'POST', {}),
    };
  }, [session.csrfToken, client]);
}

type People = { friends: string[]; names: string[] };
export type WhenMode = 'FIXED' | 'POLL' | 'OPEN';
/** Two evenings to start a poll with: the given day (or tomorrow) and the day after. */
const pollStart = (day?: string) => {
  const first = eveningOf(day);
  return [first, localInput(new Date(new Date(first).getTime() + 86_400_000))];
};
const modeOf = (party: WatchPartyItem): WhenMode =>
  party.startsAt ? 'FIXED' : party.options.length ? 'POLL' : 'OPEN';

/** Two to six dates for a poll; each one a datetime-local field. */
function PollDates({
  options,
  setOptions,
}: {
  options: string[];
  setOptions: (value: string[]) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="party-poll-dates">
      <ol>
        {options.map((value, index) => (
          <li key={index}>
            <DateTimeField
              value={value}
              min={localInput(new Date())}
              required
              ariaLabel={t('party.pollOption', { n: index + 1 })}
              onValueChange={(next) =>
                setOptions(options.map((other, at) => (at === index ? next : other)))
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={options.length <= 2}
              aria-label={t('party.pollRemove', { n: index + 1 })}
              onClick={() => setOptions(options.filter((_, at) => at !== index))}
            >
              <X size={15} />
            </Button>
          </li>
        ))}
      </ol>
      {options.length < PARTY_OPTIONS_MAX && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            const last = options[options.length - 1];
            const next = last ? new Date(new Date(last).getTime() + 86_400_000) : null;
            setOptions([...options, next ? localInput(next) : eveningOf()]);
          }}
        >
          <Plus size={14} /> {t('party.pollAdd')}
        </Button>
      )}
      <p className="field-hint">{t('party.pollHint')}</p>
    </div>
  );
}
/** Poll dates are valid when there are two to six different, filled ones. */
const pollValid = (options: string[]) =>
  options.length >= 2 &&
  options.every(Boolean) &&
  new Set(options.map((value) => new Date(value).getTime())).size === options.length;

/** Fields shared by a new invitation and editing one. */
function PartyFields({
  kind,
  setKind,
  mode,
  setMode,
  when,
  setWhen,
  options,
  setOptions,
  location,
  setLocation,
  note,
  setNote,
  people,
  setPeople,
}: {
  kind: PartyKind;
  setKind: (value: PartyKind) => void;
  mode: WhenMode;
  setMode: (value: WhenMode) => void;
  when: string;
  setWhen: (value: string) => void;
  options: string[];
  setOptions: (value: string[]) => void;
  location: string;
  setLocation: (value: string) => void;
  note: string;
  setNote: (value: string) => void;
  people: People;
  setPeople: (value: People) => void;
}) {
  const { t } = useI18n();
  const friends = useFriendUsers();
  const known = new Map((friends.data ?? []).map((friend) => [friend.username, friend]));
  const chosen = people.friends
    .map((username) => known.get(username))
    .filter((friend): friend is UserRef => !!friend);
  return (
    <>
      <div className="field">
        <span className="field-label">{t('party.kind')}</span>
        <div className="segmented party-kind" role="group" aria-label={t('party.kind')}>
          {(['HOME', 'CINEMA'] as const).map((value) => {
            const Icon = value === 'CINEMA' ? Ticket : PartyPopper;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
              >
                <Icon size={14} aria-hidden="true" /> {t(('party.kind.' + value) as MessageKey)}
              </button>
            );
          })}
        </div>
      </div>
      <div className="field">
        <span className="field-label" id="party-when-label">
          {t('party.mode')}
        </span>
        <div className="segmented party-mode" role="group" aria-labelledby="party-when-label">
          {(['FIXED', 'POLL', 'OPEN'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
            >
              {t(('party.mode.' + value) as MessageKey)}
            </button>
          ))}
        </div>
        {mode === 'FIXED' && (
          <DateTimeField
            id="party-when"
            value={when}
            min={localInput(new Date())}
            required
            ariaLabel={t('party.when')}
            onValueChange={setWhen}
          />
        )}
        {mode === 'POLL' && <PollDates options={options} setOptions={setOptions} />}
        {mode === 'OPEN' && <p className="field-hint">{t('party.undatedHint')}</p>}
      </div>
      <label className="field">
        <span className="field-label">
          {t('party.where')} <span className="muted">({t('forum.optional')})</span>
        </span>
        <input
          type="text"
          value={location}
          maxLength={120}
          placeholder={t(
            kind === 'CINEMA' ? 'party.wherePlaceholderCinema' : 'party.wherePlaceholder',
          )}
          onChange={(event) => setLocation(event.target.value)}
        />
      </label>
      <label className="field">
        <span className="field-label">
          {t('party.note')} <span className="muted">({t('forum.optional')})</span>
        </span>
        <textarea
          value={note}
          rows={2}
          maxLength={500}
          placeholder={t('party.notePlaceholder')}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <div className="field">
        <span className="field-label">{t('party.guests')}</span>
        <CompanionEditor
          value={{ friends: chosen, names: people.names }}
          onChange={setPeople}
          hint={t('party.peopleHint')}
        />
      </div>
    </>
  );
}

/**
 * New invitation for one title, optionally on a given day (calendar). Friends and names the
 * person wants to watch it with come preselected.
 */
export function PartyDialog({
  media,
  open,
  onOpenChange,
  day,
}: {
  media: Pick<MediaCard, 'id' | 'title'>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Local day (YYYY-MM-DD) to prefill at 20:00. */
  day?: string;
}) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = usePartyActions();
  const toast = useToast();
  const entry = useQuery({
    queryKey: ['entry', media.id, session.user?.id],
    enabled: !!session.user && open,
    queryFn: () => api<LibraryEntry | null>('/library/' + media.id),
  });
  const [kind, setKind] = useState<PartyKind>('HOME');
  const [mode, setMode] = useState<WhenMode>('FIXED');
  const [when, setWhen] = useState(() => eveningOf(day));
  const [options, setOptions] = useState(() => pollStart(day));
  const [location, setLocation] = useState('');
  const [note, setNote] = useState('');
  const [people, setPeople] = useState<People | null>(null);
  const [link, setLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  // Reset on every opening; companions arrive with the entry.
  const key = open ? media.id + (day ?? '') : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    if (key) {
      setKind('HOME');
      setMode('FIXED');
      setWhen(eveningOf(day));
      setOptions(pollStart(day));
      setLocation('');
      setNote('');
      setPeople(null);
      setLink(false);
    }
  }
  const preset: People = {
    friends: entry.data?.companions.friends.map((friend) => friend.username) ?? [],
    names: entry.data?.companions.names ?? [],
  };
  const chosen = people ?? preset;
  const count = chosen.friends.length + chosen.names.length;
  const ready =
    (count > 0 || link) &&
    (mode === 'FIXED' ? !!when : mode === 'POLL' ? pollValid(options) : true);
  const submit = async () => {
    setBusy(true);
    try {
      await actions.create({
        mediaId: media.id,
        startsAt: mode === 'FIXED' ? new Date(when).toISOString() : null,
        ...(mode === 'POLL'
          ? { options: options.map((value) => new Date(value).toISOString()) }
          : {}),
        kind,
        location,
        note,
        guests: chosen.friends,
        guestNames: chosen.names,
        link,
      });
      toast(t(mode === 'FIXED' ? 'party.created' : 'party.createdUndated'));
      onOpenChange(false);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('party.planTitle')}
      description={media.title}
      closeLabel={t('common.close')}
    >
      <form
        className="party-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <PartyFields
          kind={kind}
          setKind={setKind}
          mode={mode}
          setMode={setMode}
          when={when}
          setWhen={setWhen}
          options={options}
          setOptions={setOptions}
          location={location}
          setLocation={setLocation}
          note={note}
          setNote={setNote}
          people={chosen}
          setPeople={setPeople}
        />
        <label className="check-row party-link-check">
          <input
            type="checkbox"
            checked={link}
            onChange={(event) => setLink(event.target.checked)}
          />
          <span>
            {t('party.linkCreate')}
            <small className="field-hint">{t('party.linkHint')}</small>
          </span>
        </label>
        <div className="button-row end">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !ready}>
            <PartyPopper size={15} />{' '}
            {count ? t('party.invite', { count }) : t('party.createInvite')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** "Invite to watch" on a title page. */
export function PartyPlanner({
  media,
  wide = false,
}: {
  media: Pick<MediaCard, 'id' | 'title'>;
  /** Full-size button for the action column of the title page. */
  wide?: boolean;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  if (!session.user) return null;
  return (
    <>
      <Button
        variant="secondary"
        size={wide ? undefined : 'sm'}
        className={wide ? 'party-plan-wide' : undefined}
        title={wide ? t('party.plan') : undefined}
        aria-label={wide ? t('party.plan') : undefined}
        onClick={() => setOpen(true)}
      >
        <PartyPopper size={15} /> <span>{t(wide ? 'party.planShort' : 'party.plan')}</span>
      </Button>
      <PartyDialog media={media} open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Guest: suggest another date (or withdraw the own suggestion). */
export function ProposeDialog({
  party,
  open,
  onOpenChange,
}: {
  party: WatchPartyItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, f, error } = useI18n();
  const actions = usePartyActions();
  const toast = useToast();
  const initial = () =>
    party.myProposal
      ? localInput(new Date(party.myProposal))
      : party.startsAt
        ? localInput(new Date(new Date(party.startsAt).getTime() + 86_400_000))
        : eveningOf();
  const [when, setWhen] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState(false);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) setWhen(initial());
  }
  const send = async (proposedAt: string | null) => {
    setBusy(true);
    try {
      await actions.respond(party.id, { proposedAt });
      toast(t(proposedAt ? 'party.proposed' : 'party.proposalWithdrawn'));
      onOpenChange(false);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('party.proposeTitle')}
      description={party.media.title}
      size="sm"
      closeLabel={t('common.close')}
    >
      <form
        className="party-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send(new Date(when).toISOString());
        }}
      >
        {party.startsAt && (
          <p className="muted small">
            {t('party.currentDate', { date: f.dateTime(party.startsAt) ?? '' })}
          </p>
        )}
        <div className="field">
          <span className="field-label">{t('party.when')}</span>
          <DateTimeField
            ariaLabel={t('party.when')}
            value={when}
            min={localInput(new Date())}
            required
            autoFocus
            onValueChange={setWhen}
          />
        </div>
        <p className="field-hint">{t('party.proposeHint', { name: party.host.displayName })}</p>
        <div className="button-row end">
          {party.myProposal && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void send(null)}>
              {t('party.withdrawProposal')}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !when}>
            <CalendarPlus size={15} /> {t('party.proposeSend')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const responseIcon = { YES: Check, MAYBE: CircleHelp, NO: X, PENDING: CalendarClock } as const;

function ResponseMark({ response }: { response: PartyResponse }) {
  const { t } = useI18n();
  const Icon = responseIcon[response];
  return (
    <span
      className={'party-response is-' + response.toLowerCase()}
      title={t(('party.response.' + response) as MessageKey)}
    >
      <Icon size={12} aria-hidden="true" />
      <span className="sr-only">{t(('party.response.' + response) as MessageKey)}</span>
    </span>
  );
}

function GuestList({ party }: { party: WatchPartyItem }) {
  const { t, f, error } = useI18n();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const toast = useToast();
  const removeInvitee = async (invitee: WatchPartyInviteeItem) => {
    const ok = await confirm({
      message: t('party.removeInviteeQuestion', { name: invitee.name }),
      action: t('party.removeInviteeAction'),
      danger: true,
    });
    if (!ok) return;
    try {
      await actions.update(party.id, { removeInvitees: [invitee.id] });
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
  return (
    <ul className="party-guests" aria-label={t('party.guests')}>
      <li className="is-host" title={t('party.hostLabel')}>
        <Avatar name={party.host.displayName} src={party.host.avatarUrl} size="xs" />
        {party.host.displayName}
        <span className="party-response is-host">{t('party.hostLabel')}</span>
      </li>
      {party.guests.map((guest) => (
        <li key={guest.user.username}>
          <Avatar name={guest.user.displayName} src={guest.user.avatarUrl} size="xs" />
          {guest.user.displayName}
          <ResponseMark response={guest.response} />
          {guest.proposedAt && (
            <span className="party-proposal-chip" title={t('party.proposalChip')}>
              <CalendarPlus size={11} aria-hidden="true" /> {f.dateTime(guest.proposedAt)}
            </span>
          )}
        </li>
      ))}
      {party.invitees.map((invitee) => (
        <li key={invitee.id} className="is-name is-invitee">
          <span className="party-name-avatar" aria-hidden="true">
            {invitee.viaMail ? <Mail size={12} /> : <Link2 size={12} />}
          </span>
          {invitee.name}
          <span className="party-via">
            {t(invitee.viaMail ? 'party.viaMail' : 'party.viaLink')}
          </span>
          <ResponseMark response={invitee.response} />
          {invitee.proposedAt && (
            <span className="party-proposal-chip" title={t('party.proposalChip')}>
              <CalendarPlus size={11} aria-hidden="true" /> {f.dateTime(invitee.proposedAt)}
            </span>
          )}
          {party.isHost && !party.cancelled && (
            <button
              type="button"
              className="party-remove"
              aria-label={t('party.removeInvitee', { name: invitee.name })}
              title={t('party.removeInvitee', { name: invitee.name })}
              onClick={() => void removeInvitee(invitee)}
            >
              <X size={12} />
            </button>
          )}
        </li>
      ))}
      {party.guestNames.map((name) => (
        <li key={'n' + name} className="is-name" title={t('party.nameGuest')}>
          <span className="party-name-avatar" aria-hidden="true">
            <UserRound size={12} />
          </span>
          {name}
        </li>
      ))}
    </ul>
  );
}

/** Host: guests' date suggestions with one click to take one over for everyone. */
function Proposals({ party }: { party: WatchPartyItem }) {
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

/** Asks the host before fixing a poll date and turns the votes for it into answers. */
export function useFixDate() {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const toast = useToast();
  return async (party: WatchPartyItem, at: string) => {
    if (!(await confirm({ message: t('party.pollFixQuestion'), action: t('party.pollFix') })))
      return;
    try {
      await actions.update(party.id, { startsAt: at });
      toast(t('party.pollFixed'));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
}
/** Guest: vote on one poll date. */
export function useVote() {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const toast = useToast();
  return async (party: WatchPartyItem, optionId: string, vote: PartyVote) => {
    try {
      await actions.respond(party.id, { votes: { [optionId]: vote } });
      toast(t('party.voted'));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
}
const voteIcon = { YES: Check, MAYBE: CircleHelp, NO: X } as const;

/** Date poll: every offered date with the votes; guests vote, the host picks one. */
function PartyPoll({ party }: { party: WatchPartyItem }) {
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

/** Host: shared link and personal e-mail invitations for people without an account. */
function InvitePanel({ party }: { party: WatchPartyItem }) {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [mailing, setMailing] = useState(false);
  const [rows, setRows] = useState([{ name: '', email: '' }]);
  const setLink = async (link: 'on' | 'renew' | 'off') => {
    if (link !== 'on') {
      const ok = await confirm({
        message: t(link === 'renew' ? 'party.linkRenewQuestion' : 'party.linkOffQuestion'),
        action: t(link === 'renew' ? 'party.linkRenewAction' : 'party.linkOffAction'),
        danger: link === 'off',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await actions.update(party.id, { link });
      if (link === 'off') toast(t('party.linkOffDone'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!party.inviteUrl) return;
    try {
      await navigator.clipboard.writeText(party.inviteUrl);
      toast(t('party.linkCopied'));
    } catch {
      window.prompt(t('party.linkCopy'), party.inviteUrl);
    }
  };
  const filled = rows.filter((row) => row.name.trim() || row.email.trim());
  const valid =
    filled.length > 0 &&
    filled.every((row) => row.name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim()));
  const send = async () => {
    setBusy(true);
    try {
      await actions.mail(
        party.id,
        filled.map((row) => ({ name: row.name.trim(), email: row.email.trim() })),
      );
      toast(t('party.mailSent'));
      setRows([{ name: '', email: '' }]);
      setMailing(false);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="party-invite-panel" role="group" aria-label={t('party.outsiders')}>
      <p className="field-label">
        <Link2 size={13} aria-hidden="true" /> {t('party.link')}
      </p>
      {party.inviteUrl ? (
        <div className="party-link-row">
          <input
            type="text"
            readOnly
            value={party.inviteUrl}
            aria-label={t('party.link')}
            onFocus={(event) => event.target.select()}
          />
          <Button size="sm" variant="secondary" onClick={() => void copy()}>
            <Copy size={14} /> {t('party.linkCopy')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setLink('renew')}>
            <RefreshCw size={14} /> {t('party.linkRenew')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setLink('off')}>
            {t('party.linkOff')}
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void setLink('on')}>
          <Link2 size={14} /> {t('party.linkOn')}
        </Button>
      )}
      <p className="field-hint">{t('party.linkHint')}</p>
      {!party.canMail ? (
        <p className="notice small">{t('party.mailUnavailable')}</p>
      ) : !mailing ? (
        <Button size="sm" variant="ghost" onClick={() => setMailing(true)}>
          <Mail size={14} /> {t('party.mail')}
        </Button>
      ) : (
        <form
          className="party-mail"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {rows.map((row, index) => (
            <div key={index} className="party-mail-row">
              <input
                type="text"
                value={row.name}
                maxLength={40}
                placeholder={t('party.mailName')}
                aria-label={t('party.mailName')}
                autoFocus={index === 0}
                onChange={(event) =>
                  setRows(
                    rows.map((other, at) =>
                      at === index ? { ...other, name: event.target.value } : other,
                    ),
                  )
                }
              />
              <input
                type="email"
                value={row.email}
                maxLength={254}
                placeholder={t('party.mailEmail')}
                aria-label={t('party.mailEmail')}
                onChange={(event) =>
                  setRows(
                    rows.map((other, at) =>
                      at === index ? { ...other, email: event.target.value } : other,
                    ),
                  )
                }
              />
              {rows.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('party.mailRemove')}
                  onClick={() => setRows(rows.filter((_, at) => at !== index))}
                >
                  <X size={15} />
                </Button>
              )}
            </div>
          ))}
          <p className="field-hint">{t('party.mailHint')}</p>
          <div className="button-row">
            {rows.length < PARTY_MAILS_MAX && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setRows([...rows, { name: '', email: '' }])}
              >
                <Plus size={14} /> {t('party.mailAdd')}
              </Button>
            )}
            <Button type="button" size="sm" variant="secondary" onClick={() => setMailing(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={busy || !valid}>
              <Mail size={14} /> {t('party.mailSend')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function PartyEditor({ party, onClose }: { party: WatchPartyItem; onClose: () => void }) {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const toast = useToast();
  const initialWhen = party.startsAt ? localInput(new Date(party.startsAt)) : eveningOf();
  const initialOptions = party.options.map((option) => localInput(new Date(option.startsAt)));
  const [kind, setKind] = useState<PartyKind>(party.kind);
  const [mode, setMode] = useState<WhenMode>(modeOf(party));
  const [when, setWhen] = useState(initialWhen);
  const [options, setOptions] = useState(initialOptions.length ? initialOptions : pollStart());
  const [location, setLocation] = useState(party.location);
  const [note, setNote] = useState(party.note);
  const current = party.guests.map((guest) => guest.user.username);
  const [people, setPeople] = useState<People>({ friends: current, names: party.guestNames });
  const [busy, setBusy] = useState(false);
  const added = people.friends.filter((name) => !current.includes(name));
  const removed = current.filter((name) => !people.friends.includes(name));
  const namesChanged = JSON.stringify(people.names) !== JSON.stringify(party.guestNames);
  const timeChanged =
    mode === 'FIXED'
      ? !party.startsAt || when !== localInput(new Date(party.startsAt))
      : !!party.startsAt;
  const optionsChanged =
    mode === 'POLL'
      ? JSON.stringify(options) !== JSON.stringify(initialOptions)
      : party.options.length > 0 && !party.startsAt && mode === 'OPEN';
  const unchanged =
    !timeChanged &&
    !optionsChanged &&
    kind === party.kind &&
    location === party.location &&
    note === party.note &&
    !added.length &&
    !removed.length &&
    !namesChanged;
  const others =
    party.invitees.length + (party.inviteUrl ? 1 : 0) + people.friends.length + people.names.length;
  const save = async () => {
    setBusy(true);
    try {
      await actions.update(party.id, {
        ...(timeChanged
          ? { startsAt: mode === 'FIXED' ? new Date(when).toISOString() : null }
          : {}),
        ...(optionsChanged
          ? {
              options: mode === 'POLL' ? options.map((value) => new Date(value).toISOString()) : [],
            }
          : {}),
        ...(kind !== party.kind ? { kind } : {}),
        ...(location !== party.location ? { location } : {}),
        ...(note !== party.note ? { note } : {}),
        ...(added.length ? { addGuests: added } : {}),
        ...(removed.length ? { removeGuests: removed } : {}),
        ...(namesChanged ? { guestNames: people.names } : {}),
      });
      toast(t('party.saved'));
      onClose();
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="party-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Proposals party={party} />
      <PartyFields
        kind={kind}
        setKind={setKind}
        mode={mode}
        setMode={setMode}
        when={when}
        setWhen={setWhen}
        options={options}
        setOptions={setOptions}
        location={location}
        setLocation={setLocation}
        note={note}
        setNote={setNote}
        people={people}
        setPeople={setPeople}
      />
      <p className="field-hint">{t('party.changeHint')}</p>
      <div className="button-row end">
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          type="submit"
          disabled={
            busy ||
            unchanged ||
            others === 0 ||
            (mode === 'FIXED' && !when) ||
            (mode === 'POLL' && !pollValid(options))
          }
        >
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

/** Host: edit dialog, also opened from the calendar. */
export function PartyEditDialog({
  party,
  open,
  onOpenChange,
}: {
  party: WatchPartyItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('party.editTitle')}
      description={party.media.title}
      closeLabel={t('common.close')}
    >
      {open && <PartyEditor party={party} onClose={() => onOpenChange(false)} />}
    </Dialog>
  );
}

/** Asks before calling a night off; guests are told. */
export function useCancelParty() {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const toast = useToast();
  return async (party: WatchPartyItem) => {
    if (!(await confirm({ message: t('party.cancelQuestion'), action: t('party.cancel') }))) return;
    try {
      await actions.cancel(party.id);
      toast(t('party.cancelledToast'));
    } catch (failure) {
      toast(error(failure), 'error');
    }
  };
}

/** Date line of an invitation: the time, or "no date yet". */
export function PartyWhen({ party }: { party: WatchPartyItem }) {
  const { t, f } = useI18n();
  const Icon = party.kind === 'CINEMA' ? Ticket : CalendarClock;
  return (
    <p className="party-when">
      <Icon size={14} aria-hidden="true" />
      {party.startsAt ? (
        <time dateTime={party.startsAt}>{f.dateTime(party.startsAt)}</time>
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
        {party.isHost && !party.cancelled && !past && !compact && <InvitePanel party={party} />}
      </div>
      {party.isHost ? (
        <PartyEditDialog party={party} open={editing} onOpenChange={setEditing} />
      ) : (
        <ProposeDialog party={party} open={proposing} onOpenChange={setProposing} />
      )}
    </li>
  );
}

/** /parties: upcoming (incl. open suggestions) and past invitations. */
export function PartiesPage() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const query = useParties(scope);
  if (!session.user && !loading)
    return (
      <div className="container page narrow">
        <LoginPrompt title={t('party.nav')} text={t('party.login')} returnTo="/parties" />
      </div>
    );
  return (
    <div className="container page">
      <PageHeader title={t('party.nav')} description={t('party.intro')} />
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
  const items = query.data?.items ?? [];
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
  const { session } = useSession();
  const query = useParties('upcoming', media.id);
  const items = useMemo(() => query.data?.items ?? [], [query.data]);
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
