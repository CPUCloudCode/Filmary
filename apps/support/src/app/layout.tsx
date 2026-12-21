import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { localeCookie } from '@taleshelf/contracts';
import { PortalProviders, SupportShell } from '@taleshelf/portal';
import { portalBootScript } from '@taleshelf/portal/theme-boot';
import { resolvePortalLocale } from '@taleshelf/portal/locale';
import '@taleshelf/portal/base.css';
import '@taleshelf/portal/styles.css';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: { default: 'TaleShelf Support', template: '%s · TaleShelf Support' },
  description: 'Hilfe, Supportanfragen, Ideen, Roadmap und Versionshinweise für TaleShelf.',
};
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0e0f12' },
    { media: '(prefers-color-scheme: light)', color: '#f4f5f8' },
  ],
};
export default async function Layout({ children }: { children: React.ReactNode }) {
  const [list, store] = await Promise.all([headers(), cookies()]);
  const nonce = list.get('x-taleshelf-nonce') ?? undefined;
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
