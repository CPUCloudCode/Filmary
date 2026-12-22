import { RouteModeration } from '../../../components/routes/routes-page';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('routes.mod.title');

export default function Page() {
  return <RouteModeration />;
}
