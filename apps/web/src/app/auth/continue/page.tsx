import { LogIn } from 'lucide-react';
import { createTranslator } from '../../../i18n/core';
import { getLocale, pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('auth.continueTitle');

export default async function Page() {
  const { t } = createTranslator(await getLocale());
  return (
    <div className="container page narrow">
      <div className="empty">
        <span className="empty-icon" aria-hidden="true">
          <LogIn size={22} strokeWidth={1.7} />
        </span>
        <h1 className="empty-title">{t('auth.continueTitle')}</h1>
        <div className="empty-text">
          <p>{t('auth.continueText')}</p>
        </div>
        <div className="empty-action">
          <a className="button button-primary" href="/api/auth/login?returnTo=/settings">
            {t('auth.continueButton')}
          </a>
        </div>
      </div>
    </div>
  );
}
