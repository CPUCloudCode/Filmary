import { InviteMailPage } from '../../../components/parties/invite-mail';
import { pageTitle } from '../../../i18n/server';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata() {
  // The signed link is a key: keep it out of search engines and referrers.
  return { ...(await pageTitle('inviteMail.pageTitle')), robots: { index: false, follow: false } };
}
export default async function Page({ searchParams }: Props) {
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '');
  return (
    <InviteMailPage
      invitee={one(params.i)}
      token={one(params.t)}
      action={one(params.a) === 'stop' ? 'stop' : 'confirm'}
    />
  );
}
