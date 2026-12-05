import { ForumReports } from '../../../components/forum';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('forum.queueTitle');
export default function Page() {
  return <ForumReports />;
}
