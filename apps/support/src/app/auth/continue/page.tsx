import { PageContainer } from '@taleshelf/portal';
export default function Page() {
  return (
    <PageContainer width="narrow">
      <div className="sp-login-card">
        <strong>Anmeldung fortsetzen</strong>
        <p>Melde dich mit deinem Taleshelf-Konto an, um fortzufahren.</p>
        <a className="sp-btn sp-btn-primary" href="/api/auth/login?returnTo=/tickets">
          Mit Taleshelf anmelden
        </a>
      </div>
    </PageContainer>
  );
}
