import { NotificationsPage } from '../../components/shell/notifications';
import { pageTitle } from '../../i18n/server';
export const generateMetadata = () => pageTitle('notif.title');
export default function Page() {
  return <NotificationsPage />;
}
