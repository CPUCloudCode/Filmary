import { ReleaseNotes } from '@filmary/portal';
export const metadata = { title: 'Versionen & Änderungen' };
export default function Page() {
  return (
    <div className="container page">
      <ReleaseNotes />
    </div>
  );
}
