import { RouteEditor } from '../../../components/routes/route-editor';
import { parseRouteSource } from '../../../lib/route-draft';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('routes.propose');

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ replaces?: string | string[]; from?: string | string[] }>;
}) {
  const { replaces, from } = await searchParams;
  return (
    <RouteEditor
      replaces={typeof replaces === 'string' ? replaces : null}
      from={parseRouteSource(typeof from === 'string' ? from : null)}
    />
  );
}
