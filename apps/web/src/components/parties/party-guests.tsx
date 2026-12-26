'use client';
import { useState } from 'react';
import {
  CalendarClock,
  CalendarPlus,
  Check,
  CircleHelp,
  Copy,
  Link2,
  Mail,
  Plus,
  RefreshCw,
  UserRound,
  UserRoundCheck,
  X,
} from 'lucide-react';
import { Button } from '@taleshelf/ui';
import {
  PARTY_MAILS_MAX,
  type PartyResponse,
  type WatchPartyInviteeItem,
  type WatchPartyItem,
} from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';
import { usePartyActions } from './party-actions';
import { LinkAccountDialog, type LinkTarget } from './party-link-account';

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

export function GuestList({ party }: { party: WatchPartyItem }) {
  const { t, f, error } = useI18n();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const toast = useToast();
  const [linking, setLinking] = useState<LinkTarget | null>(null);
  const editable = party.isHost && !party.cancelled;
  const linkButton = (target: LinkTarget) => (
    <button
      type="button"
      className="party-link-account"
      aria-label={t('party.linkAccount', { name: target.name })}
      title={t('party.linkAccount', { name: target.name })}
      onClick={() => setLinking(target)}
    >
      <UserRoundCheck size={13} />
    </button>
  );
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
    <>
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
            {editable && linkButton({ invitee: invitee.id, name: invitee.name })}
            {editable && (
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
            {editable && linkButton({ invitee: null, name })}
          </li>
        ))}
      </ul>
      {editable && (
        <LinkAccountDialog party={party} target={linking} onClose={() => setLinking(null)} />
      )}
    </>
  );
}

/** Host: shared link and personal e-mail invitations for people without an account. */
export function InvitePanel({ party }: { party: WatchPartyItem }) {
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
