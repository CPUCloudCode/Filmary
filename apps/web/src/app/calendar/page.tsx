import { Suspense } from 'react';
import { CalendarPage } from '../../components/calendar';
import { PageFallback } from '../../components/page-fallback';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('calendar.title');

export default function Page() {
  return (
    <Suspense fallback={<PageFallback />}>
      <CalendarPage />
    </Suspense>
  );
}
