import { CirclePage } from '../../../components/circles/circle-page';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('circle.nav');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CirclePage id={id} />;
}
