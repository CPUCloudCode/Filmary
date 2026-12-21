'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Clock, Lock, Mail } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { VERIFICATION_RULE, type MyVerification } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { VerifiedMark } from './verified-badge';

/**
 * Entry to /verification from the settings: where the own verification stands and the one
 * next step (apply, confirm the mail code, look at the request, manage the badge).
 */
export function VerificationSettingsSection({ context }: { context: 'profile' | 'account' }) {
  const { t, f } = useI18n();
  const query = useQuery({
    queryKey: ['my-verification'],
    queryFn: () => api<MyVerification>('/me/verification'),
  });
  const data = query.data;
  const current = data?.current ?? null;
  const approved = current?.status === 'APPROVED';
  const waitingForMail =
    current?.status === 'PENDING' && current.method === 'EMAIL' && !current.email?.verifiedAt;
  const id = 'verification-settings-' + context;

  let icon = <VerifiedMark size={20} />;
  let state: string;
  let detail: string | null = null;
  let action: MessageKey = 'verify.settingsApply';
  if (!data) state = '';
  else if (approved) {
    state = t('verify.settingsApproved', {
      name: current!.publicName,
      date: f.date(current!.decidedAt ?? current!.createdAt) ?? '',
    });
    action = 'verify.settingsManage';
  } else if (current) {
    icon = waitingForMail ? <Mail size={18} /> : <Clock size={18} />;
    state = t('verify.settingsPending', { date: f.date(current.createdAt) ?? '' });
    detail = waitingForMail
      ? t('verify.settingsPendingEmail')
      : t('verify.reviewProgress', {
          approvals: data.approvals,
          moderators: VERIFICATION_RULE.moderators,
        });
    action = 'verify.settingsOpen';
  } else if (data.blocked) {
    icon = <Lock size={18} />;
    state = t(('verify.blocked.' + data.blocked) as MessageKey);
    detail = t(('verify.blockedText.' + data.blocked) as MessageKey, {
      date: data.until ? (f.date(data.until) ?? '') : '',
    });
  } else state = t('verify.settingsNone');

  return (
    <section className="panel settings-section" aria-labelledby={id}>
      <div className="settings-intro">
        <h2 id={id}>{t('verify.settingsTitle')}</h2>
        <p>{t(context === 'profile' ? 'verify.settingsText' : 'verify.settingsTextAccount')}</p>
      </div>
      <div className="settings-fields">
        {query.isPending ? (
          <div className="skeleton verify-settings-skeleton" />
        ) : (
          <div
            className={
              'verify-settings-state' + (approved ? ' is-approved' : current ? ' is-pending' : '')
            }
          >
            <span className="verify-settings-icon" aria-hidden="true">
              {icon}
            </span>
            <div>
              <strong>{state}</strong>
              {detail && <p>{detail}</p>}
              {data?.blocked === 'PRIVATE_PROFILE' && !current && (
                <Link href="/settings?section=privacy" className="section-link">
                  {t('verify.settingsPrivacy')}
                </Link>
              )}
            </div>
          </div>
        )}
        {data?.blocked && !current ? (
          <p className="field-hint">
            <Link href="/verification" className="text-link">
              {t('verify.settingsLearn')}
            </Link>
          </p>
        ) : (
          <div className="settings-actions">
            <Button asChild variant={current ? 'secondary' : 'primary'} size="sm">
              <Link href="/verification">
                {t(action)} <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
