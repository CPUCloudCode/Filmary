import { OpenTitle } from '../../../../components/catalog/open-title';
export default async function Page({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  return <OpenTitle type={type} tmdbId={id} />;
}
