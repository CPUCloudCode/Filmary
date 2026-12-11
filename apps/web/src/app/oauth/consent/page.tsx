import { DeveloperInteraction } from '../../../components/developer/developer-interaction';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = async () => ({
  ...(await pageTitle('developer.consentTitle')),
  robots: { index: false, follow: false },
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ request?: string | string[] }>;
}) {
  const { request } = await searchParams;
  return <DeveloperInteraction mode="consent" token={typeof request === 'string' ? request : ''} />;
}
