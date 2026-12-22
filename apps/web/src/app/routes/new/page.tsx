import { RouteEditor } from '../../../components/routes/route-editor';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('routes.propose');

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ replaces?: string | string[] }>;
}) {
  const { replaces } = await searchParams;
  return <RouteEditor replaces={typeof replaces === 'string' ? replaces : null} />;
}
