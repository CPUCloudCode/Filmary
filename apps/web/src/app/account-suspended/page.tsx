import { pageTitle } from '../../i18n/server';
import { SuspensionDetails } from './suspension-details';

export const generateMetadata = () => pageTitle('suspended.title');

export default function Page() {
  return (
    <div className="container page narrow">
      <SuspensionDetails />
    </div>
  );
}
