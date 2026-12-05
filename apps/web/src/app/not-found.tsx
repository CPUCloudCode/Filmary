import Link from 'next/link';
import { FileQuestion } from 'lucide-react';
import { createTranslator } from '../i18n/core';
import { getLocale } from '../i18n/server';
export default async function NotFound() {
  const { t } = createTranslator(await getLocale());
  return (
    <div className="container page">
      <div className="empty">
        <span className="empty-icon" aria-hidden="true">
          <FileQuestion size={22} strokeWidth={1.7} />
        </span>
        <h1 className="empty-title">{t('state.notFound')}</h1>
        <div className="empty-text">
          <p>{t('state.notFoundText')}</p>
        </div>
        <div className="empty-action">
          <Link className="button button-primary" href="/">
            {t('state.toHome')}
          </Link>
        </div>
      </div>
    </div>
  );
}
