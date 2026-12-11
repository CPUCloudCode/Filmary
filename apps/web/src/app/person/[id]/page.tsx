import { PersonPage } from '../../../components/catalog/people/person';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('meta.person');
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PersonPage id={id} />;
}
