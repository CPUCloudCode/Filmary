'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type { DeveloperConsent } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { api } from '@taleshelf/ui/api';
import { useSession } from '../shell/providers';
import { ErrorState, LoginPrompt, PageHeader } from '../shared/feedback/states';
import { scopeHint, scopeLabel } from './developer-scopes';
import '../../app/styles/developer.css';

type Props = { mode: 'consent' | 'tester'; token: string };
type Invitation = { name: string; owner: string };

export function DeveloperInteraction({ mode, token }: Props) {
  const { t, error } = useI18n();
  const { session, loading } = useSession();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const title = t(mode === 'consent' ? 'developer.consentTitle' : 'developer.inviteTitle');
  const encoded = encodeURIComponent(token);
  const consent = useQuery({
    queryKey: ['oauth-consent', session.user?.id, token],
    queryFn: () => api<DeveloperConsent>('/oauth/consent?request=' + encoded),
    enabled: valid && mode === 'consent' && !!session.user,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const invite = useQuery({
    queryKey: ['developer-invitation', session.user?.id, token],
    queryFn: () => api<Invitation>('/developer/testers/invitation?invite=' + encoded),
    enabled: valid && mode === 'tester' && !!session.user && !accepted,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  async function submit(approved: boolean) {
    setBusy(true);
    setFailure(null);
    try {
      if (mode === 'consent') {
        const result = await api<{ redirectTo: string }>(
          '/oauth/consent',
          {
            method: 'POST',
            body: JSON.stringify({ request: token, approved }),
          },
          session.csrfToken,
        );
        window.location.replace(result.redirectTo);
        return;
      }
      await api(
        '/developer/testers/accept',
        { method: 'POST', body: JSON.stringify({ invite: token }) },
        session.csrfToken,
      );
      setAccepted(true);
    } catch (exception) {
      setFailure(error(exception));
    }
    setBusy(false);
  }

  return (
    <div className="container page narrow developer-interaction">
      <PageHeader title={title} />
      {!valid ? (
        <p role="alert">{t('developer.requestExpired')}</p>
      ) : loading ? (
        <div className="skeleton skeleton-block" role="status" aria-label={t('common.loading')} />
      ) : !session.user ? (
        <LoginPrompt
          title={title}
          text={t(mode === 'consent' ? 'developer.consentLogin' : 'developer.inviteLogin')}
          returnTo={
            mode === 'consent'
              ? '/api/oauth/continue?request=' + encoded
              : '/oauth/tester?invite=' + encoded
          }
        />
      ) : (
        <section className="panel developer-consent">
          {failure && (
            <p className="form-error" role="alert">
              {failure}
            </p>
          )}
          {mode === 'consent' ? (
            consent.error ? (
              <ErrorState error={consent.error} onRetry={() => void consent.refetch()} />
            ) : consent.data ? (
              <>
                <div className="developer-consent-head">
                  <span className="developer-consent-mark" aria-hidden="true">
                    {consent.data.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <div>
                    <h2>{t('developer.consentHeading', { name: consent.data.name })}</h2>
                    <p className="developer-meta">
                      {t('developer.consentBy', { owner: '@' + consent.data.owner })} ·{' '}
                      {t('developer.consentAccount', { username: '@' + consent.data.username })}
                    </p>
                  </div>
                </div>
                {consent.data.environment === 'DEV' && (
                  <p className="developer-warning">{t('developer.consentDev')}</p>
                )}
                <div className="developer-consent-block">
                  <h3>{t('developer.consentWants')}</h3>
                  <ul className="developer-consent-scopes">
                    {consent.data.scopes.map((scope) => (
                      <li key={scope}>
                        <Check size={16} aria-hidden="true" />
                        <span>
                          <strong>{t(scopeLabel[scope])}</strong>
                          <small>{t(scopeHint[scope])}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="field-hint">{t('developer.private')}</p>
                </div>
                <div className="developer-consent-block">
                  <h3>{t('developer.consentRedirect')}</h3>
                  <p className="developer-destination">
                    <bdi dir="ltr">{consent.data.redirectUri}</bdi>
                  </p>
                </div>
                <p className="developer-consent-note">
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span>{t('developer.consentNotes')}</span>
                </p>
                <div className="developer-form-actions">
                  <Button variant="secondary" disabled={busy} onClick={() => void submit(false)}>
                    {t('developer.deny')}
                  </Button>
                  <Button disabled={busy} onClick={() => void submit(true)}>
                    {t('developer.approve')}
                  </Button>
                </div>
              </>
            ) : (
              <div
                className="skeleton skeleton-block"
                role="status"
                aria-label={t('common.loading')}
              />
            )
          ) : accepted ? (
            <>
              <p role="status" className="form-success">
                <Check size={16} aria-hidden="true" /> {t('developer.accepted')}
              </p>
              <Button asChild variant="secondary">
                <Link href="/settings?section=developer">{t('developer.title')}</Link>
              </Button>
            </>
          ) : invite.error ? (
            <ErrorState error={invite.error} onRetry={() => void invite.refetch()} />
          ) : invite.data ? (
            <>
              <div className="developer-consent-head">
                <span className="developer-consent-mark" aria-hidden="true">
                  {invite.data.name.trim().charAt(0).toUpperCase()}
                </span>
                <div>
                  <h2>{invite.data.name}</h2>
                  <p className="developer-meta">
                    {t('developer.invited', {
                      owner: '@' + invite.data.owner,
                      name: invite.data.name,
                    })}
                  </p>
                </div>
              </div>
              <p className="developer-consent-note">
                <ShieldCheck size={16} aria-hidden="true" />
                <span>{t('developer.inviteNote')}</span>
              </p>
              <div className="developer-form-actions">
                <Button disabled={busy} onClick={() => void submit(true)}>
                  {t('developer.accept')}
                </Button>
              </div>
            </>
          ) : (
            <div
              className="skeleton skeleton-block"
              role="status"
              aria-label={t('common.loading')}
            />
          )}
        </section>
      )}
    </div>
  );
}
