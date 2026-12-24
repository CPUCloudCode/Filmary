import { PublishedListEditor } from '../../../components/lists/list-editor';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('plist.new');

type Params = Record<'kind' | 'source' | 'list' | 'lang', string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : null);

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const { kind, source, list, lang } = await searchParams;
  return (
    <PublishedListEditor
      kind={one(kind) === 'official' ? 'OFFICIAL' : 'COMMUNITY'}
      source={one(source)}
      listId={one(list)}
      textLanguage={one(lang)}
    />
  );
}
