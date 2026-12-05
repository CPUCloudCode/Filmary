import type { Metadata } from 'next';
import { PageContainer, ReportUserPage } from '@filmary/portal';
export const metadata: Metadata = { title: 'Profil melden' };
export default function Page() {
  return (
    <PageContainer width="medium">
      <ReportUserPage />
    </PageContainer>
  );
}
