'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { ErrorState } from '../shared/feedback/states';

/**
 * Opens an external book (search hit, trending, bestseller) on its Taleshelf page. Known books
 * resolve instantly; new ones are stored once from the sources, then served from Taleshelf.
 */
export function OpenBook({ provider, externalId }: { provider: string; externalId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const isbn = params.get('isbn');
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let active = true;
    api<{ id: string }>(
      '/books/resolve/' +
        encodeURIComponent(provider) +
        '/' +
        encodeURIComponent(externalId) +
        (isbn ? '?' + new URLSearchParams({ isbn }) : ''),
    )
      .then((result) => active && router.replace('/books/' + result.id))
      .catch((failure: unknown) => active && setError(failure));
    return () => {
      active = false;
    };
  }, [provider, externalId, isbn, router]);
  return (
    <div className="container page">
      {error ? (
        <ErrorState error={error} />
      ) : (
        <p className="open-loading" role="status">
          <Loader2 size={18} className="spin" /> {t('books.opening')}
        </p>
      )}
    </div>
  );
}
