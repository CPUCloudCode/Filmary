import { ChannelsPage } from '../../../components/forum';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('forum.allChannels');
export default function Page() {
  return <ChannelsPage />;
}
