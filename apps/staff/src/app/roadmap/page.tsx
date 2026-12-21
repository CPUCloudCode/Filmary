import type { Metadata } from 'next';
import { StaffRoadmapPage, RequirePermission } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Roadmap' };
export default function Page() {
  return (
    <>
      <RequirePermission permission={'roadmap'}>
        <StaffRoadmapPage />
      </RequirePermission>
    </>
  );
}
