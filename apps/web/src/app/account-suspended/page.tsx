import Link from 'next/link';
import { Ban } from 'lucide-react';
import { createTranslator, intlLocales } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('suspended.title');

/** Landing page after a sign-in attempt with a suspended account. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await getLocale();
  const { t } = createTranslator(locale);
  const query = await searchParams;
  const reason = typeof query.reason === 'string' ? query.reason.slice(0, 500) : '';
  const until = typeof query.until === 'string' ? new Date(query.until) : null;
  const untilText =
    until && !Number.isNaN(until.getTime())
      ? t('restriction.until', {
          date: new Intl.DateTimeFormat(intlLocales[locale], {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Europe/Berlin',
          }).format(until),
        })
      : t('restriction.indefinite');
  return (
    <div className="container page narrow">
      <div className="empty account-deleted">
        <span className="empty-icon" aria-hidden="true">
          <Ban size={22} strokeWidth={1.7} />
        </span>
        <h1 className="empty-title">{t('suspended.title')}</h1>
        <div className="empty-text">
          <p>{t('suspended.text', { until: untilText })}</p>
          {reason && (
            <p>
              <strong>{t('suspended.reason')}:</strong> {reason}
            </p>
          )}
          <p>{t('suspended.help')}</p>
        </div>
        <div className="empty-action button-row">
          <Link className="button button-secondary" href="/guidelines">
            {t('suspended.guidelines')}
          </Link>
          <Link className="button button-ghost" href="/privacy">
            {t('suspended.privacy')}
          </Link>
        </div>
      </div>
    </div>
  );
}
