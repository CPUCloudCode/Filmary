import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Providers } from '../components/shell/providers';
import { Shell } from '../components/shell/shell';
import { accentBootScript, storageRenameScript, themeBootScript } from '../lib/appearance-boot';
import { createTranslator } from '../i18n/core';
import { getLocale } from '../i18n/server';
import './globals.css';
import './milestones.css';
import './aura.css';
import './notifications.css';
import '../components/community/forum.css';
import './overview.css';
import './reviews.css';
import './analytics.css';
import './insights.css';
import './title-rankings.css';
import './about.css';
import './brand.css';
import './watch-tools.css';
import './routes.css';
import './lists.css';
import './streaming.css';
import './roadmap.css';
import '../components/calendar/calendar.css';
import '../components/calendar/my-calendar.css';
import './comeback.css';
import './year-review.css';
import './year-story.css';
import './taste-value.css';
import './spoilers.css';
import '../components/planning/plan.css';
import '../components/circles/circles.css';
import '../components/books/books.css';
import './for-you.css';
import './onboarding.css';
import './watch-details.css';
import './people.css';
import './versus.css';
import './profile-stats.css';
import './shelf.css';
import './shelf-styles.css';
import './color-picker.css';
import './media-sources.css';
import './verification.css';
import '@taleshelf/portal/styles.css';
import { PortalLinksProvider } from '@taleshelf/portal';
import { parseAppShell, SHARE_IMAGE, tmdbLanguages } from '@taleshelf/contracts';
import { AppShellProvider } from '../lib/native/shell-context';
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const { t } = createTranslator(locale);
  const { path, ...image } = SHARE_IMAGE;
  return {
    metadataBase: new URL(process.env.APP_ORIGIN ?? 'http://localhost:4180'),
    title: { default: t('meta.default'), template: '%s · Taleshelf' },
    description: t('meta.description'),
    applicationName: 'Taleshelf',
    // Link previews in messengers and social networks. Next.js fills in the title and description
    // of the page itself, so they are not repeated here.
    openGraph: {
      type: 'website',
      siteName: 'Taleshelf',
      locale: tmdbLanguages[locale].replace('-', '_'),
      images: [{ url: path, ...image }],
    },
    twitter: { card: 'summary_large_image' },
    appleWebApp: { capable: true, title: 'Taleshelf', statusBarStyle: 'black-translucent' },
    // Setting `icons` replaces the automatic link to app/icon.svg, so list the favicon here too.
    icons: {
      icon: [
        { url: '/icon.svg', type: 'image/svg+xml' },
        { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      ],
      apple: '/icons/apple-touch-icon.png',
    },
  };
}
export const viewport: Viewport = {
  // Edge to edge: safe-area insets (notch, gesture bar) become available to CSS.
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0e0f12' },
    { media: '(prefers-color-scheme: light)', color: '#f4f5f8' },
  ],
};
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [locale, requestHeaders] = await Promise.all([getLocale(), headers()]);
  // Inside the Taleshelf app the layout starts in app mode (no footer, edge-to-edge insets).
  const shell = parseAppShell(requestHeaders.get('user-agent'));
  return (
    <html
      lang={locale}
      data-theme="dark"
      data-shell={shell?.kind}
      data-platform={shell?.platform}
      suppressHydrationWarning
    >
      <head>
        <script
          nonce={requestHeaders.get('x-taleshelf-nonce') ?? undefined}
          dangerouslySetInnerHTML={{
            __html: storageRenameScript + themeBootScript + accentBootScript,
          }}
        />
      </head>
      <body>
        <Providers locale={locale}>
          <PortalLinksProvider
            appOrigin={process.env.APP_ORIGIN ?? 'http://localhost:4180'}
            supportOrigin={process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185'}
          >
            <AppShellProvider shell={shell}>
              <Shell>{children}</Shell>
            </AppShellProvider>
          </PortalLinksProvider>
        </Providers>
      </body>
    </html>
  );
}
