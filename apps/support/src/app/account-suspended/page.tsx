import type { Metadata } from 'next';
import { AccountSuspendedPage, PageContainer } from '@filmary/portal';
export const metadata: Metadata = { title: 'Konto gesperrt' };
export default function Page() {
  return (
    <PageContainer width="narrow">
      <AccountSuspendedPage />
    </PageContainer>
  );
}
