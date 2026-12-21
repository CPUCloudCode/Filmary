import type { Metadata } from 'next';
import { IdeaDetailPage, RequirePermission } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Idee' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission={'ideas'}>
      <IdeaDetailPage id={id} staff />
    </RequirePermission>
  );
}
