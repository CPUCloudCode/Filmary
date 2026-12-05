'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../i18n';
import { ErrorState } from './states';

/** Resolves a TMDB credit to the local title page, importing the title on first visit. */
export function OpenTitle({ type, tmdbId }: { type: string; tmdbId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let active = true;
    api<{ id: string }>(
      '/catalog/resolve/' + encodeURIComponent(type) + '/' + encodeURIComponent(tmdbId),
    )
      .then((result) => active && router.replace('/media/' + result.id))
      .catch((failure: unknown) => active && setError(failure));
    return () => {
      active = false;
    };
  }, [type, tmdbId, router]);
  return (
    <div className="container page">
      {error ? (
        <ErrorState error={error} />
      ) : (
        <p className="open-loading" role="status">
          <Loader2 size={18} className="spin" /> {t('open.loading')}
        </p>
      )}
    </div>
  );
}
