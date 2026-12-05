import type { Metadata, Viewport } from 'next';
import { PortalProviders, SupportShell, portalBootScript } from '@filmary/portal';
import '@filmary/portal/base.css';
import '@filmary/portal/styles.css';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: { default: 'Filmary Support', template: '%s · Filmary Support' },
  description: 'Hilfe, Supportanfragen, Ideen, Roadmap und Versionshinweise für Filmary.',
};
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0e0f12' },
    { media: '(prefers-color-scheme: light)', color: '#f4f5f8' },
  ],
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: portalBootScript }} />
      </head>
      <body className="sp-body">
        <PortalProviders
          app="support"
          appOrigin={process.env.APP_ORIGIN ?? 'http://localhost:4180'}
          supportOrigin={process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185'}
        >
          <SupportShell>{children}</SupportShell>
        </PortalProviders>
      </body>
    </html>
  );
}
