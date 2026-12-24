import { PublishedListEditor } from '../../../../../components/lists/list-editor';
import { pageTitle } from '../../../../../i18n/server';

export const generateMetadata = () => pageTitle('routes.editTitle');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PublishedListEditor proposalId={id} />;
}
