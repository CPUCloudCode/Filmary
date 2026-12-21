import type { Metadata } from 'next';
import { PageContainer, ReleaseNotes } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Neuigkeiten' };
export default function Page() {
  return (
    <PageContainer width="wide">
      <ReleaseNotes />
    </PageContainer>
  );
}
