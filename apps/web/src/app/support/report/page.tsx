import { supportRedirect } from '../../../lib/support-redirect';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  supportRedirect('/report', await searchParams);
}
