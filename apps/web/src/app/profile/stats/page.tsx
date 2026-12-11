import { MyProfileRedirect } from '../../../components/profile/profile';
import { pageTitle } from '../../../i18n/server';
export const generateMetadata = () => pageTitle('meta.stats');
export default function Page() {
  return <MyProfileRedirect suffix="/stats" />;
}
