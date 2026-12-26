import Link from 'next/link';
import { LegalOperator } from '../../components/support/about';
import { createTranslator } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

/** Not for search engines: the page carries a private person's address. */
export async function generateMetadata() {
  return { ...(await pageTitle('meta.imprint')), robots: { index: false } };
}

/** Legal notice; the operator comes from the server configuration (LEGAL_*). */
export default async function Page() {
  const { t } = createTranslator(await getLocale());
  return (
    <div className="container page policy">
      <header className="policy-head">
        <h1>{t('imprint.title')}</h1>
        <p className="lead">{t('imprint.lead')}</p>
      </header>
      <div className="policy-sections">
        <section className="policy-section">
          <h2>{t('imprint.operator.title')}</h2>
          <p>{t('imprint.operator.text')}</p>
          <LegalOperator />
        </section>
        <section className="policy-section">
          <h2>{t('imprint.contact.title')}</h2>
          <p>{t('imprint.contact.text')}</p>
          <p className="policy-links">
            <Link href="/support">{t('imprint.contact.support')}</Link>
          </p>
        </section>
        <section className="policy-section">
          <h2>{t('imprint.content.title')}</h2>
          <p>{t('imprint.content.text')}</p>
        </section>
        <section className="policy-section">
          <h2>{t('imprint.dsa.title')}</h2>
          <p>{t('imprint.dsa.text')}</p>
        </section>
        <section className="policy-section">
          <h2>{t('imprint.reports.title')}</h2>
          <p>{t('imprint.reports.text')}</p>
          <p className="policy-links">
            <Link href="/copyright">{t('imprint.reports.copyright')}</Link>
            <Link href="/guidelines">{t('imprint.reports.guidelines')}</Link>
            <Link href="/privacy">{t('imprint.reports.privacy')}</Link>
          </p>
        </section>
      </div>
    </div>
  );
}
