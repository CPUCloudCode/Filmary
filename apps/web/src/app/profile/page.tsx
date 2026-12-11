import { MyProfileRedirect } from '../../components/profile/profile';
import { pageTitle } from '../../i18n/server';
export const generateMetadata = () => pageTitle('meta.profile');
export default function Page() {
  return <MyProfileRedirect />;
}
