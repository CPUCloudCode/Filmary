import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { localeCookie } from '@filmary/contracts';
import { PortalProviders, SupportShell } from '@filmary/portal';
import { portalBootScript } from '@filmary/portal/theme-boot';
import { resolvePortalLocale } from '@filmary/portal/locale';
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
export default async function Layout({ children }: { children: React.ReactNode }) {
  const [list, store] = await Promise.all([headers(), cookies()]);
  const nonce = list.get('x-filmary-nonce') ?? undefined;
  const locale = resolvePortalLocale(store.get(localeCookie)?.value, list.get('accept-language'));
  return (
    <html lang={locale} data-theme="dark" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: portalBootScript }} />
      </head>
      <body className="sp-body">
        <PortalProviders
          app="support"
          locale={locale}
          appOrigin={process.env.APP_ORIGIN ?? 'http://localhost:4180'}
          supportOrigin={process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185'}
        >
          <SupportShell>{children}</SupportShell>
        </PortalProviders>
      </body>
    </html>
  );
}
