import type { MetadataRoute } from 'next';
import { createTranslator } from '../i18n/core';
import { getLocale } from '../i18n/server';

/** Web app manifest: makes TaleShelf installable (desktop and mobile) and feeds store wrappers. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const locale = await getLocale();
  const { t } = createTranslator(locale);
  return {
    id: '/',
    name: 'TaleShelf',
    short_name: 'TaleShelf',
    description: t('meta.description'),
    lang: locale,
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    display_override: ['window-controls-overlay', 'standalone'],
    orientation: 'any',
    background_color: '#0e0f12',
    theme_color: '#0e0f12',
    categories: ['entertainment', 'lifestyle', 'social'],
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      {
        name: t('nav.library'),
        url: '/library',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      {
        name: t('nav.calendar'),
        url: '/calendar',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      {
        name: t('nav.browse'),
        url: '/search',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
    ],
  };
}
