import { PublishedListPage } from '../../../components/lists/list-page';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('plist.title');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PublishedListPage id={id} />;
}
