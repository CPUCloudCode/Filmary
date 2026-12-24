import { OwnListProposals } from '../../../components/lists/proposal-page';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('plist.mine');

export default function Page() {
  return <OwnListProposals />;
}
