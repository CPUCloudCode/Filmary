import { PageContainer } from '@filmary/portal';
export default function Page() {
  return (
    <PageContainer width="narrow">
      <div className="sp-login-card">
        <strong>Anmeldung fortsetzen</strong>
        <p>Melde dich mit deinem Filmary-Konto an, um fortzufahren.</p>
        <a className="sp-btn sp-btn-primary" href="/api/auth/login?returnTo=/tickets">
          Mit Filmary anmelden
        </a>
      </div>
    </PageContainer>
  );
}
