import { VerificationModeration } from '../../../components/profile/verification';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('verify.mod.title');

export default function Page() {
  return <VerificationModeration />;
}
