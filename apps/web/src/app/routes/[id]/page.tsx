import { RoutePage } from '../../../components/routes/route-page';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('route.title');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RoutePage id={id} />;
}
