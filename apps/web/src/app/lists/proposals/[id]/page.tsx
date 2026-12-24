import { PublishedListProposal } from '../../../../components/lists/proposal-page';
import { pageTitle } from '../../../../i18n/server';

export const generateMetadata = () => pageTitle('plist.proposal');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PublishedListProposal id={id} />;
}
