import { CreateChannelPage } from '../../../components/forum';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('forum.newChannel');
export default function Page() {
  return <CreateChannelPage />;
}
