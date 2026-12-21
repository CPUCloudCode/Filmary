'use client';
import { useEffect, useState } from 'react';
import { CircleCheck, Flag, LockKeyhole } from 'lucide-react';
import { composeReportReason, type ReportReason } from '@taleshelf/contracts';
import { PortalLink } from './links';
import { ReportReasonPicker, reportReady } from './report-fields';
import { useSupport } from './session';
import { EmptyState, Field, Loading, LoginPrompt, PageHeader } from './ui';
import { useT } from './i18n';

export function ReportUserPage() {
  const { session, ready, run, busy } = useSupport();
  const t = useT();
  const [username, setUsername] = useState('');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  useEffect(() => {
    setUsername(new URLSearchParams(window.location.search).get('user') ?? '');
  }, []);
  const header = (
    <PageHeader
      eyebrow={
        <>
          <Flag size={14} /> {t('Vertrauliche Meldung')}
        </>
      }
      title={t('Ein Profil melden')}
      description={t(
        'Verstößt ein Profil gegen die Community-Richtlinien? Die Moderation prüft deine Meldung vertraulich. Die gemeldete Person erfährt nicht, wer gemeldet hat.',
      )}
    />
  );
  if (!ready) return <Loading />;
  if (!session.user)
    return (
      <>
        {header}
        <LoginPrompt
          returnTo={'/report' + (username ? '?user=' + encodeURIComponent(username) : '')}
        />
      </>
    );
  if (sent)
    return (
      <>
        {header}
        <EmptyState
          icon={<CircleCheck size={22} />}
          title={t('Danke für deine Meldung.')}
          text={t('Die Moderation prüft den Vorgang. Den Stand findest du bei deinen Anfragen.')}
          action={
            <PortalLink className="sp-btn sp-btn-secondary" href={'/support/tickets/' + sent}>
              {t('Meldung ansehen')}
            </PortalLink>
          }
        />
      </>
    );
  return (
    <>
      {header}
      <form
        className="sp-card sp-form sp-narrow"
        onSubmit={(event) => {
          event.preventDefault();
          void run(
            '/support/reports/users/' + encodeURIComponent(username.trim().replace(/^@/, '')),
            { reason: reason ? composeReportReason(reason, details, 1000) : '' },
            { done: (data) => setSent((data as { id: string }).id) },
          );
        }}
      >
        <fieldset disabled={busy}>
          <Field label={t('Benutzername')}>
            <div className="sp-input-prefix">
              <span>@</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                maxLength={25}
                autoComplete="off"
              />
            </div>
          </Field>
          <div className="sp-field">
            <span className="sp-field-label">{t('Was stimmt mit dem Profil nicht?')}</span>
            <ReportReasonPicker
              target="profile"
              reason={reason}
              onReason={setReason}
              details={details}
              onDetails={setDetails}
              id="profile"
            />
          </div>
          <div className="sp-form-foot">
            <span className="sp-muted">
              <LockKeyhole size={14} /> {t('Nur für dich und die Moderation sichtbar')}
            </span>
            <button
              className="sp-btn sp-btn-danger-solid"
              type="submit"
              disabled={!reportReady(reason, details)}
            >
              {t('Meldung absenden')}
            </button>
          </div>
        </fieldset>
      </form>
    </>
  );
}
