import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { parseAppShell } from '@taleshelf/contracts';
import { pageTitle } from '../../i18n/server';
import { DownloadPage } from '../../components/apps/download-page';

export const generateMetadata = () => pageTitle('download.meta');

export default async function Page() {
  // Inside an app the download page has nothing to offer; its version lives in Settings.
  if (parseAppShell((await headers()).get('user-agent'))) redirect('/settings?section=about');
  return <DownloadPage />;
}
