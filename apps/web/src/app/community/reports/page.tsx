import { ForumReports } from '../../../components/community/forum-reports';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('forum.queueTitle');
export default function Page() {
  return <ForumReports />;
}
