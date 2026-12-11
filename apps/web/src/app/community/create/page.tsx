import { CreateChannelPage } from '../../../components/community/forum-channel';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('forum.newChannel');
export default function Page() {
  return <CreateChannelPage />;
}
