import type { Metadata } from 'next';
import { PageContainer, ReportUserPage } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Profil melden' };
export default function Page() {
  return (
    <PageContainer width="medium">
      <ReportUserPage />
    </PageContainer>
  );
}
