import { ListModeration } from '../../../components/lists/proposal-page';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('plist.mod.title');

export default function Page() {
  return <ListModeration />;
}
