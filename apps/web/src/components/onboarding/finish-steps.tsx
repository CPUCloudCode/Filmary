'use client';
import {
  ArrowRight,
  BookMarked,
  CalendarDays,
  Heart,
  Link2,
  Lock,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { Button } from '@taleshelf/ui';
import { useI18n, type MessageKey } from '../../i18n';
import { useActions } from '../../lib/hooks';
import { rememberStep } from '../../lib/onboarding';
import { useToast } from '../shared/feedback/toast';
import { NextLabel, StepActions, type StepProps } from './step-parts';

/** Imports and connections live in the settings; the setup waits there with a way back. */
export function BringStep({ onNext, onBack }: StepProps) {
  const { t } = useI18n();
  const ways = [
    {
      icon: Upload,
      title: 'onb.bring.import',
      names: 'Netflix, Letterboxd, Goodreads, Trakt, CSV, Excel',
      text: 'onb.bring.importText',
      go: 'onb.bring.importGo',
      href: '/settings?section=data',
    },
    {
      icon: Link2,
      title: 'onb.bring.connect',
      names: 'Trakt, TMDB, Hardcover',
      text: 'onb.bring.connectText',
      go: 'onb.bring.connectGo',
      href: '/settings?section=connections',
    },
  ] as const;
  return (
    <div className="panel onb-panel">
      <ul className="onb-ways">
        {ways.map((way) => (
          <li key={way.href}>
            <way.icon size={20} strokeWidth={1.8} aria-hidden="true" />
            <div>
              <h2>{t(way.title)}</h2>
              <p className="onb-way-names">{way.names}</p>
              <p>{t(way.text)}</p>
            </div>
            <Button asChild variant="secondary" size="sm">
              <Link href={way.href}>{t(way.go)}</Link>
            </Button>
          </li>
        ))}
      </ul>
      <p className="field-hint">{t('onb.bring.hint')}</p>
      <StepActions onBack={onBack}>
        <Button onClick={onNext}>
          <NextLabel />
        </Button>
      </StepActions>
    </div>
  );
}

type Tip = { icon: typeof Plus; title: MessageKey; text: MessageKey; href?: string };
const tips = {
  add: { icon: Plus, title: 'onb.tip.add', text: 'onb.tip.addText' },
  forYou: { icon: Heart, title: 'fy.title', text: 'onb.tip.forYouText', href: '/for-you' },
  calendar: {
    icon: CalendarDays,
    title: 'nav.calendar',
    text: 'onb.tip.calendarText',
    href: '/calendar',
  },
  search: { icon: Search, title: 'onb.tip.search', text: 'onb.tip.searchText', href: '/search' },
  books: {
    icon: BookMarked,
    title: 'books.nav',
    text: 'onb.tip.booksText',
    href: '/books/library',
  },
  privacy: {
    icon: Lock,
    title: 'privacy.title',
    text: 'onb.tip.privacyText',
    href: '/settings?section=privacy',
  },
} satisfies Record<string, Tip>;

export function DoneStep({ user, next, onBack }: StepProps) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const sent = useRef(false);
  const { onboarded } = user;
  useEffect(() => {
    // Reaching this page completes the setup, whatever is clicked next.
    if (onboarded || sent.current) return;
    sent.current = true;
    actions
      .finishOnboarding()
      .then(() => rememberStep(null))
      .catch((failure: unknown) => toast(error(failure), 'error'));
  }, [onboarded, actions, toast, error]);
  const kinds = user.interests.kinds;
  const shown: Tip[] =
    kinds.length === 1 && kinds[0] === 'BOOK'
      ? [tips.search, tips.books, tips.privacy]
      : [tips.add, tips.forYou, kinds.includes('BOOK') ? tips.books : tips.calendar];
  return (
    <div className="panel onb-panel">
      <ol className="onb-tips">
        {shown.map((tip) => (
          <li key={tip.title}>
            <tip.icon size={20} strokeWidth={1.8} aria-hidden="true" />
            <div>
              <h2>{tip.href ? <Link href={tip.href}>{t(tip.title)}</Link> : t(tip.title)}</h2>
              <p>{t(tip.text)}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="field-hint">{t('onb.done.again')}</p>
      <StepActions onBack={onBack}>
        <Button asChild>
          <Link href={next}>
            {t(next === '/' ? 'onb.done.home' : 'onb.done.continue')} <ArrowRight size={16} />
          </Link>
        </Button>
      </StepActions>
    </div>
  );
}
