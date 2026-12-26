'use client';
import { useState } from 'react';
import { Button, Dialog } from '@taleshelf/ui';
import { PARTY_POLL_MAX, type PartyKind, type WatchPartyItem } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useToast } from '../shared/feedback/toast';
import { usePartyActions } from './party-actions';
import { localInput, eveningOf, type WhenMode, pollStart, modeOf, pollValid } from './party-dates';
import { type People, PartyFields } from './party-form';
import { Proposals } from './party-poll';

function PartyEditor({ party, onClose }: { party: WatchPartyItem; onClose: () => void }) {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const toast = useToast();
  const initialWhen = party.startsAt ? localInput(new Date(party.startsAt)) : eveningOf();
  const initialOptions = party.options.map((option) => localInput(new Date(option.startsAt)));
  const [season, setSeason] = useState(party.season);
  const [kind, setKind] = useState<PartyKind>(party.kind);
  const [mode, setMode] = useState<WhenMode>(modeOf(party));
  const [when, setWhen] = useState(initialWhen);
  const [options, setOptions] = useState(initialOptions.length ? initialOptions : pollStart());
  const [location, setLocation] = useState(party.location);
  const [note, setNote] = useState(party.note);
  const [guestOptions, setGuestOptions] = useState(party.guestOptions);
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
  const guestOptionsChanged = mode === 'POLL' && guestOptions !== party.guestOptions;
  const unchanged =
    !timeChanged &&
    !guestOptionsChanged &&
    !optionsChanged &&
    season === party.season &&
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
        ...(guestOptionsChanged ? { guestOptions } : {}),
        ...(season !== party.season ? { season } : {}),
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
        mediaId={party.media.id}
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
        people={people}
        setPeople={setPeople}
        guestOptions={guestOptions}
        setGuestOptions={setGuestOptions}
        pollMax={PARTY_POLL_MAX}
        // Guests who joined through the link or a circle need not be friends.
        extraPeople={party.guests.map((guest) => guest.user)}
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
