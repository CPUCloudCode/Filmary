import { isLocale } from '@taleshelf/contracts';
import { RouteEditor } from '../../../components/routes/route-editor';
import { parseRouteSource } from '../../../lib/route-draft';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('routes.propose');

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Partial<Record<'replaces' | 'from' | 'to' | 'lang', string | string[]>>>;
}) {
  const { replaces, from, to, lang } = await searchParams;
  return (
    <RouteEditor
      replaces={typeof replaces === 'string' ? replaces : null}
      from={parseRouteSource(typeof from === 'string' ? from : null)}
      to={typeof to === 'string' && /^[0-9a-f-]{36}$/.test(to) ? to : null}
      textLanguage={isLocale(lang) ? lang : null}
    />
  );
}
