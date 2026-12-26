import { ExternalMediaSwitch } from '../../components/shared/media/external-media';
import { LegalOperator } from '../../components/support/about';
import { createTranslator, type MessageKey } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('meta.privacy');

/** Sections in reading order; which of title/text/points exist is defined per section. */
const sections: { id: string; text?: boolean; points?: boolean }[] = [
  { id: 'controller' },
  { id: 'summary', points: true },
  { id: 'account', text: true, points: true },
  { id: 'content', text: true, points: true },
  { id: 'visibility', text: true },
  { id: 'stats', text: true, points: true },
  { id: 'cookies', text: true, points: true },
  { id: 'external', text: true, points: true },
  { id: 'developer', text: true },
  { id: 'apps', text: true, points: true },
  { id: 'hosting', text: true, points: true },
  { id: 'emails', text: true },
  { id: 'logs', text: true },
  { id: 'retention', points: true },
  { id: 'rights', text: true, points: true },
  { id: 'changes', text: true },
];

/** "Name::Text" shows the name in bold; plain lines stay as they are. */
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
  const key = (id: string, part: string) => ('policy.' + id + '.' + part) as MessageKey;
  const note = t('policy.languageNote');
  return (
    <div className="container page policy">
      <header className="policy-head">
        <h1>{t('policy.title')}</h1>
        <p className="lead">{t('policy.lead')}</p>
        <p className="muted small">
          {t('policy.updated')}
          {note && <> · {note}</>}
        </p>
      </header>
      <div className="policy-layout">
        <nav className="policy-toc" aria-label={t('policy.toc')}>
          <p>{t('policy.toc')}</p>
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
              className={'policy-section' + (section.id === 'summary' ? ' is-summary' : '')}
              aria-labelledby={section.id + '-title'}
            >
              <h2 id={section.id + '-title'}>
                <span className="policy-number">{String(index + 1).padStart(2, '0')}</span>
                {t(key(section.id, 'title'))}
              </h2>
              {section.id === 'controller' && (
                <>
                  <p>{t('policy.controller.text')}</p>
                  <LegalOperator />
                </>
              )}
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
              {/* Withdrawing has to work as easily as agreeing, also without an account. */}
              {section.id === 'external' && <ExternalMediaSwitch />}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
