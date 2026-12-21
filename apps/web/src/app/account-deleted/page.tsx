import { CircleCheck, KeyRound } from 'lucide-react';
import { createTranslator } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('account.deletedTitle');

/**
 * End of account deletion. TaleShelf data is already gone; `login=kept` means Keycloak's own
 * deletion step was cancelled or failed, so the sign-in identity still exists.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { t } = createTranslator(await getLocale());
  const kept = (await searchParams).login === 'kept';
  return (
    <div className="container page narrow">
      <div className="empty account-deleted">
        <span className="empty-icon" aria-hidden="true">
          {kept ? (
            <KeyRound size={22} strokeWidth={1.7} />
          ) : (
            <CircleCheck size={22} strokeWidth={1.7} />
          )}
        </span>
        <h1 className="empty-title">
          {t(kept ? 'account.deletedKeptTitle' : 'account.deletedTitle')}
        </h1>
        <div className="empty-text">
          <p>{t(kept ? 'account.deletedKeptText' : 'account.deletedText')}</p>
        </div>
        <div className="empty-action button-row">
          {kept ? (
            <>
              <a
                className="button button-danger"
                href="/api/auth/delete-login?returnTo=/account-deleted"
              >
                {t('account.deleteLogin')}
              </a>
              <a className="button button-secondary" href="/">
                {t('account.toHome')}
              </a>
            </>
          ) : (
            <a className="button button-secondary" href="/">
              {t('account.toHome')}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
