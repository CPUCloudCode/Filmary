import { LegalOperator } from '../../components/support/about';
import { createTranslator, type MessageKey } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('meta.copyright');

/** Copyright notices (DMCA) and EU DSA notice-and-action, in reading order. */
const sections: { id: string; text?: boolean; points?: boolean }[] = [
  { id: 'scope', text: true, points: true },
  { id: 'report', text: true, points: true },
  { id: 'process', points: true },
  { id: 'counter', text: true },
  { id: 'repeat', text: true },
  { id: 'contact', text: true },
];

/** "Name::Text" shows the name in bold. */
function Point({ value }: { value: string }) {
  const [name, ...rest] = value.split('::');
  if (!rest.length) return <li>{value}</li>;
  return (
    <li>
      <strong>{name}</strong> {rest.join('::')}
    </li>
  );
}

export default async function Page() {
  const { t } = createTranslator(await getLocale());
  const key = (id: string, part: string) => ('copyright.' + id + '.' + part) as MessageKey;
  return (
    <div className="container page policy">
      <header className="policy-head">
        <h1>{t('copyright.title')}</h1>
        <p className="lead">{t('copyright.lead')}</p>
        <p className="muted small">{t('copyright.updated')}</p>
      </header>
      <div className="policy-layout">
        <nav className="policy-toc" aria-label={t('copyright.toc')}>
          <p>{t('copyright.toc')}</p>
          <ol>
            {sections.map((section) => (
              <li key={section.id}>
                <a href={'#' + section.id}>{t(key(section.id, 'title'))}</a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="policy-sections">
          {sections.map((section, index) => (
            <section
              key={section.id}
              id={section.id}
              className="policy-section"
              aria-labelledby={section.id + '-title'}
            >
              <h2 id={section.id + '-title'}>
                <span className="policy-number">{String(index + 1).padStart(2, '0')}</span>
                {t(key(section.id, 'title'))}
              </h2>
              {section.text && <p>{t(key(section.id, 'text'))}</p>}
              {section.points && (
                <ul>
                  {t(key(section.id, 'points'))
                    .split('\n')
                    .map((point) => (
                      <Point key={point} value={point} />
                    ))}
                </ul>
              )}
              {section.id === 'contact' && <LegalOperator />}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
