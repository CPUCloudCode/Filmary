'use client';
import Link from 'next/link';
import { BookMarked, Clapperboard } from 'lucide-react';
import { useI18n } from '../../i18n';

/** Switch between the own film/series library and the own reading library (also on phones). */
export function LibrarySwitch({ current }: { current: 'screen' | 'books' }) {
  const { t } = useI18n();
  return (
    <nav className="library-switch" aria-label={t('nav.library')}>
      <Link href="/library" aria-current={current === 'screen' ? 'page' : undefined}>
        <Clapperboard size={15} aria-hidden="true" /> {t('nav.libraryScreen')}
      </Link>
      <Link href="/books/library" aria-current={current === 'books' ? 'page' : undefined}>
        <BookMarked size={15} aria-hidden="true" /> {t('nav.libraryBooks')}
      </Link>
    </nav>
  );
}
