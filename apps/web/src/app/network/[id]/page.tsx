import { CompanyPage } from '../../../components/company';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('meta.network');
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CompanyPage kind="NETWORK" id={id} />;
}
