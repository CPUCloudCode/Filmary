'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CalendarPlus, PartyPopper, Plus, Ticket, X } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { DateTimeField } from '../shared/forms/fields';
import {
  PARTY_GUEST_OPTIONS_MAX,
  PARTY_OPTIONS_MAX,
  type LibraryEntry,
  type MediaCard,
  type PartyKind,
  type UserRef,
  type WatchPartyItem,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { CompanionEditor } from '../library/editor/companions';
import { useFriendUsers, usePartyActions } from './party-actions';
import { SeasonField } from './party-season';
import { localInput, eveningOf, type WhenMode, pollStart, pollValid } from './party-dates';

export type People = { friends: string[]; names: string[] };

/** Two to six dates for a poll (more once guests added some); one datetime-local field each. */
function PollDates({
  options,
  setOptions,
  max,
  guestOptions,
  setGuestOptions,
}: {
  options: string[];
  setOptions: (value: string[]) => void;
  max: number;
  guestOptions: boolean;
  setGuestOptions?: (value: boolean) => void;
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
      {options.length < max && (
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
      {setGuestOptions && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={guestOptions}
            onChange={(event) => setGuestOptions(event.target.checked)}
          />
          <span>
            {t('party.guestOptions')}
            <small className="field-hint">
              {t('party.guestOptionsHint', { count: PARTY_GUEST_OPTIONS_MAX })}
            </small>
          </span>
        </label>
      )}
    </div>
  );
}

/** Fields shared by a new invitation and editing one. */
export function PartyFields({
  mediaId,
  season,
  setSeason,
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
  guestOptions,
  setGuestOptions,
  pollMax = PARTY_OPTIONS_MAX,
  extraPeople = [],
}: {
  mediaId: string;
  season: number | null;
  setSeason: (value: number | null) => void;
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
  guestOptions: boolean;
  setGuestOptions: (value: boolean) => void;
  /** Editing keeps the dates guests added, so a poll may hold more than six. */
  pollMax?: number;
  /** People on the list without being friends (circle members, guests who joined by link). */
  extraPeople?: UserRef[];
}) {
  const { t } = useI18n();
  const friends = useFriendUsers();
  const known = new Map(
    [...extraPeople, ...(friends.data ?? [])].map((friend) => [friend.username, friend]),
  );
  const chosen = people.friends
    .map((username) => known.get(username))
    .filter((friend): friend is UserRef => !!friend);
  return (
    <>
      <SeasonField mediaId={mediaId} value={season} onChange={setSeason} />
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
        {mode === 'POLL' && (
          <PollDates
            options={options}
            setOptions={setOptions}
            max={Math.max(pollMax, options.length)}
            guestOptions={guestOptions}
            setGuestOptions={setGuestOptions}
          />
        )}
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
  circle,
}: {
  media: Pick<MediaCard, 'id' | 'title'>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Local day (YYYY-MM-DD) to prefill at 20:00. */
  day?: string;
  /** Planned from a watch circle: its other members come preselected. */
  circle?: { id: string; members: UserRef[] };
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
  const [season, setSeason] = useState<number | null>(null);
  const [kind, setKind] = useState<PartyKind>('HOME');
  const [mode, setMode] = useState<WhenMode>('FIXED');
  const [when, setWhen] = useState(() => eveningOf(day));
  const [options, setOptions] = useState(() => pollStart(day));
  const [location, setLocation] = useState('');
  const [note, setNote] = useState('');
  const [people, setPeople] = useState<People | null>(null);
  const [link, setLink] = useState(false);
  const [guestOptions, setGuestOptions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  // Reset on every opening; companions arrive with the entry.
  const key = open ? media.id + (day ?? '') : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    if (key) {
      setSeason(null);
      setKind('HOME');
      setMode('FIXED');
      setWhen(eveningOf(day));
      setOptions(pollStart(day));
      setLocation('');
      setNote('');
      setPeople(null);
      setLink(false);
      setGuestOptions(false);
    }
  }
  const others = (circle?.members ?? []).filter(
    (member) => member.username !== session.user?.username,
  );
  const preset: People = circle
    ? { friends: others.map((member) => member.username), names: [] }
    : {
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
        season,
        startsAt: mode === 'FIXED' ? new Date(when).toISOString() : null,
        ...(mode === 'POLL'
          ? {
              options: options.map((value) => new Date(value).toISOString()),
              guestOptions,
            }
          : {}),
        kind,
        location,
        note,
        guests: chosen.friends,
        guestNames: chosen.names,
        link,
        ...(circle ? { circleId: circle.id } : {}),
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
          mediaId={media.id}
          season={season}
          setSeason={setSeason}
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
          guestOptions={guestOptions}
          setGuestOptions={setGuestOptions}
          extraPeople={others}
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
