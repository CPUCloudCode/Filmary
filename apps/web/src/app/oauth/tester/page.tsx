import { DeveloperInteraction } from '../../../components/developer/developer-interaction';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = async () => ({
  ...(await pageTitle('developer.inviteTitle')),
  robots: { index: false, follow: false },
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string | string[] }>;
}) {
  const { invite } = await searchParams;
  return <DeveloperInteraction mode="tester" token={typeof invite === 'string' ? invite : ''} />;
}
