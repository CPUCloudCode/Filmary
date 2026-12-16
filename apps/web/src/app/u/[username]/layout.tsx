import type { ReactNode } from 'react';
import { ProfileFrame } from '../../../components/profile/profile';

/** The profile header stays while its tabs (separate pages) load below it. */
export default async function Layout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ username: string }>;
}) {
  return <ProfileFrame username={(await params).username}>{children}</ProfileFrame>;
}
