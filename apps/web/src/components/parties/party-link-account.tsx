'use client';
import { useState } from 'react';
import { Button, Dialog } from '@taleshelf/ui';
import type { WatchPartyItem } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { useFriendUsers, usePartyActions } from './party-actions';

/** A guest without an account: one who answered by link, or a name the host typed in. */
export type LinkTarget = { invitee: string | null; name: string };

/** Lists longer than this get a search field. */
const SEARCH_FROM = 7;

function LinkAccount({
  party,
  target,
  onClose,
}: {
  party: WatchPartyItem;
  target: LinkTarget;
  onClose: () => void;
}) {
  const { t, error } = useI18n();
  const friends = useFriendUsers();
  const actions = usePartyActions();
  const toast = useToast();
  const [chosen, setChosen] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);
  const listed = new Set(party.guests.map((guest) => guest.user.username));
  const people = [
    ...party.guests.map((guest) => guest.user),
    ...(friends.data ?? []).filter((friend) => !listed.has(friend.username)),
  ];
  const search = term.trim().toLocaleLowerCase();
  const shown = people.filter(
    (person) =>
      !search ||
      person.displayName.toLocaleLowerCase().includes(search) ||
      person.username.includes(search),
  );
  const save = async () => {
    const person = people.find((item) => item.username === chosen);
    if (!person) return;
    setBusy(true);
    try {
      if (target.invitee) await actions.linkInvitee(party.id, target.invitee, person.username);
      else
        await actions.update(party.id, {
          guestNames: party.guestNames.filter((name) => name !== target.name),
          ...(listed.has(person.username) ? {} : { addGuests: [person.username] }),
        });
      toast(t('party.linkAccountDone', { name: person.displayName }));
      onClose();
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="party-form party-link-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {people.length >= SEARCH_FROM && (
        <input
          type="search"
          value={term}
          placeholder={t('party.linkAccountSearch')}
          aria-label={t('party.linkAccountSearch')}
          onChange={(event) => setTerm(event.target.value)}
        />
      )}
      {friends.isPending ? (
        <div className="skeleton skeleton-block" />
      ) : people.length ? (
        <ul className="party-link-people">
          {shown.map((person) => (
            <li key={person.username}>
              <label>
                <input
                  type="radio"
                  name="party-link-account"
                  value={person.username}
                  checked={chosen === person.username}
                  onChange={() => setChosen(person.username)}
                />
                <Avatar name={person.displayName} src={person.avatarUrl} size="sm" />
                <span>
                  {person.displayName}
                  <small>
                    {listed.has(person.username)
                      ? t('party.linkAccountListed')
                      : '@' + person.username}
                  </small>
                </span>
              </label>
            </li>
          ))}
          {!shown.length && <li className="muted small">{t('party.linkAccountNoMatch')}</li>}
        </ul>
      ) : (
        <p>{t('party.linkAccountNobody')}</p>
      )}
      <p className="field-hint">{t('party.linkAccountHint')}</p>
      <div className="button-row end">
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy || !chosen}>
          {t('party.linkAccountAction')}
        </Button>
      </div>
    </form>
  );
}

/** Host: turns a guest without an account into an account guest who keeps the answer. */
export function LinkAccountDialog({
  party,
  target,
  onClose,
}: {
  party: WatchPartyItem;
  target: LinkTarget | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={!!target}
      onOpenChange={(open) => !open && onClose()}
      title={t('party.linkAccountTitle', { name: target?.name ?? '' })}
      description={t(target?.invitee ? 'party.linkAccountText' : 'party.linkAccountNameText')}
      closeLabel={t('common.close')}
    >
      {target && <LinkAccount party={party} target={target} onClose={onClose} />}
    </Dialog>
  );
}
