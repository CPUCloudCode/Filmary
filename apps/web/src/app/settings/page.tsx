import { Suspense } from 'react';
import { SettingsPage } from '../../components/settings';
import { pageTitle } from '../../i18n/server';
import { PageFallback } from '../../components/page-fallback';
export const generateMetadata = () => pageTitle('meta.settings');
export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <SettingsPage />
    </Suspense>
  );
}
