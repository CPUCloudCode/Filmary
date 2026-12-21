'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Mail, MailCheck, MailX } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type { InviteMailActionResult } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { EmptyState } from '../shared/feedback/states';

/**
 * Landing page of the links in a link guest's mails (/invite/mail). Nothing happens on opening:
 * mail scanners follow links, so the guest confirms or unsubscribes with the button.
 */
export function InviteMailPage({
  invitee,
  token,
  action,
}: {
  invitee: string;
  token: string;
  action: 'confirm' | 'stop';
}) {
  const { t, error } = useI18n();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<InviteMailActionResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const valid = !!invitee && !!token;
  const run = async () => {
    setBusy(true);
    setFailure(null);
    try {
      setResult(
        await api<InviteMailActionResult>('/invites/mail', {
          method: 'POST',
          body: JSON.stringify({ invitee, token, action }),
        }),
      );
    } catch (caught) {
      setFailure(error(caught));
    } finally {
      setBusy(false);
    }
  };
  if (!valid || (result && !result.ok))
    return (
      <div className="container page narrow">
        <EmptyState icon={MailX} title={t('inviteMail.invalid')}>
          <p>{t(action === 'stop' ? 'inviteMail.invalidStop' : 'inviteMail.invalidConfirm')}</p>
        </EmptyState>
      </div>
    );
  if (result)
    return (
      <div className="container page narrow">
        <EmptyState
          icon={action === 'stop' ? MailX : MailCheck}
          title={t(action === 'stop' ? 'inviteMail.stopped' : 'inviteMail.confirmed')}
        >
          <p>
            {t(action === 'stop' ? 'inviteMail.stoppedText' : 'inviteMail.confirmedText', {
              title: result.title ?? '',
            })}
          </p>
        </EmptyState>
      </div>
    );
  return (
    <div className="container page narrow invite-mail-page">
      <EmptyState
        icon={action === 'stop' ? MailX : Mail}
        title={t(action === 'stop' ? 'inviteMail.stopTitle' : 'inviteMail.confirmTitle')}
        action={
          <Button disabled={busy} onClick={() => void run()}>
            {action === 'stop' ? <MailX size={15} /> : <MailCheck size={15} />}{' '}
            {t(action === 'stop' ? 'inviteMail.stop' : 'inviteMail.confirm')}
          </Button>
        }
      >
        <p>{t(action === 'stop' ? 'inviteMail.stopText' : 'inviteMail.confirmText')}</p>
        {failure && (
          <p className="form-error" role="alert">
            {failure}
          </p>
        )}
      </EmptyState>
      <p className="muted small invite-privacy">
        <Link href="/about">{t('invite.about')}</Link>
      </p>
    </div>
  );
}
