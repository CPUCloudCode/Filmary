import Link from 'next/link';
import {
  Ban,
  EyeOff,
  Flag,
  Megaphone,
  MessagesSquare,
  Scale,
  ShieldCheck,
  Star,
  UserRound,
  HeartHandshake,
} from 'lucide-react';
import { createTranslator, type MessageKey } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('meta.guidelines');

const sections = [
  { id: 'respect', icon: HeartHandshake },
  { id: 'spoilers', icon: EyeOff },
  { id: 'honest', icon: Star },
  { id: 'piracy', icon: Ban },
  { id: 'spam', icon: Megaphone },
  { id: 'content', icon: ShieldCheck },
  { id: 'profiles', icon: UserRound },
  { id: 'communities', icon: MessagesSquare },
  { id: 'report', icon: Flag },
  { id: 'consequences', icon: Scale },
] as const;

export default async function Page() {
  const { t } = createTranslator(await getLocale());
  const key = (id: string, part: string) => ('guidelines.' + id + '.' + part) as MessageKey;
  return (
    <div className="container page narrow guidelines">
      <header className="guidelines-head">
        <h1>{t('guidelines.title')}</h1>
        <p className="lead">{t('guidelines.lead')}</p>
        <p className="muted small">{t('guidelines.updated')}</p>
      </header>
      <section className="panel guidelines-short" aria-labelledby="guidelines-short">
        <h2 id="guidelines-short">{t('guidelines.short')}</h2>
        <p>{t('guidelines.shortText')}</p>
      </section>
      <nav className="guidelines-toc" aria-label={t('guidelines.toc')}>
        <ol>
          {sections.map((section, index) => (
            <li key={section.id}>
              <a href={'#' + section.id}>
                <span>{index + 1}</span>
                {t(key(section.id, 'title'))}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      {sections.map((section, index) => {
        const points =
          section.id === 'consequences' ? [] : t(key(section.id, 'points')).split('\n');
        return (
          <section
            key={section.id}
            id={section.id}
            className="panel guidelines-section"
            aria-labelledby={section.id + '-title'}
          >
            <h2 id={section.id + '-title'}>
              <span className="guidelines-icon" aria-hidden="true">
                <section.icon size={17} />
              </span>
              <span className="guidelines-number">{index + 1}.</span>
              {t(key(section.id, 'title'))}
            </h2>
            <p>{t(key(section.id, 'text'))}</p>
            {points.length > 0 && (
              <ul>
                {points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <p className="guidelines-closing">
        {t('guidelines.closing')}{' '}
        <Link className="text-link" href="/community/c/feedback">
          {t('forum.sys.feedback.name')}
        </Link>
      </p>
      <p>
        <Link className="section-link" href="/community">
          {t('guidelines.toCommunity')}
        </Link>
      </p>
    </div>
  );
}
