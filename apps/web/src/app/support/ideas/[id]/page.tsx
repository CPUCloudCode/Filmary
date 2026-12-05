import { supportRedirect } from '../../../../lib/support-redirect';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  supportRedirect('/ideas/' + (await params).id);
}
