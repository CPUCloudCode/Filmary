import type { Metadata } from 'next';
import { TeamPage, RequirePermission } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Team & Rollen' };
export default function Page() {
  return (
    <>
      <RequirePermission permission={'team'}>
        <TeamPage />
      </RequirePermission>
    </>
  );
}
