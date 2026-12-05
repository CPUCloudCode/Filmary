import { PageContainer } from '@filmary/portal';
export default function NotFound() {
  return (
    <PageContainer width="narrow">
      <div className="sp-empty">
        <strong>Seite nicht gefunden</strong>
        <p>Der Link ist veraltet oder die Seite wurde verschoben.</p>
        <a className="sp-btn sp-btn-secondary" href="/">
          Zur Hilfe
        </a>
      </div>
    </PageContainer>
  );
}
