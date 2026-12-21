'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { ErrorState } from '../shared/feedback/states';
import { mediaHref } from '../../lib/links';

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
      .then(
        (result) =>
          active &&
          router.replace(
            mediaHref({
              ...result,
              type: type === 'TV' ? 'TV' : type === 'MOVIE' ? 'MOVIE' : null,
            }),
          ),
      )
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
