import { OpenTitle } from '../../../../components/open-title';
export default async function Page({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  return <OpenTitle type={type} tmdbId={id} />;
}
