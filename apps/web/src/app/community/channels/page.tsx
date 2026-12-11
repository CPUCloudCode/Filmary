import { ChannelsPage } from '../../../components/community/forum-discovery';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('forum.allChannels');
export default function Page() {
  return <ChannelsPage />;
}
