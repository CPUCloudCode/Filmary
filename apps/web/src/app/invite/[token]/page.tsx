import { InvitePage } from '../../../components/parties/invite';
import { pageTitle } from '../../../i18n/server';

type Props = { params: Promise<{ token: string }> };
export async function generateMetadata() {
  // The link is a key: keep it out of search engines and referrers.
  return { ...(await pageTitle('invite.pageTitle')), robots: { index: false, follow: false } };
}
export default async function Page({ params }: Props) {
  return <InvitePage token={(await params).token} />;
}
