'use client';
import { Button } from '@taleshelf/ui';
import { EmptyState } from '../components/shared/feedback/states';
import { useI18n } from '../i18n';
export default function ErrorPage({ reset }: { reset: () => void }) {
  const { t } = useI18n();
  return (
    <div className="container page">
      <EmptyState
        title={t('state.pageError')}
        action={<Button onClick={reset}>{t('common.retry')}</Button>}
      >
        <p>{t('state.pageErrorText')}</p>
      </EmptyState>
    </div>
  );
}
