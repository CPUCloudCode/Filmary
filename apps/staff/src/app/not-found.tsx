export default function NotFound() {
  return (
    <div className="sp-empty">
      <strong>Bereich nicht gefunden</strong>
      <p>Der Link ist veraltet oder der Bereich existiert nicht.</p>
      <a className="sp-btn sp-btn-secondary" href="/staff">
        Zur Übersicht
      </a>
    </div>
  );
}
