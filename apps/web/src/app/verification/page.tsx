import { VerificationView } from '../../components/profile/verification';
import { pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('verify.title');

export default function Page() {
  return <VerificationView />;
}
