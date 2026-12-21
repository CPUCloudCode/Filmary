import type { Metadata } from 'next';
import { StaffDashboard } from '@taleshelf/portal';
export const metadata: Metadata = { title: 'Übersicht' };
export default function Page() {
  return <StaffDashboard />;
}
