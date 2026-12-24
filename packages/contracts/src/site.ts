import type { Locale } from './index.js';

/**
 * What a link to Taleshelf shows in messengers and social networks. The web app and the password
 * page of the closed alpha (served by the API) both use it, so the preview is always the same.
 */
export const siteTexts: Record<Locale, { title: string; description: string }> = {
  de: {
    title: 'Taleshelf – Filme, Serien und Bücher verfolgen',
    description:
      'Filme, Serien und Bücher entdecken, sammeln, bewerten und Episode für Episode oder Seite für Seite verfolgen. Mit echten Daten, ohne Ballast.',
  },
  en: {
    title: 'Taleshelf – Track films, series and books',
    description:
      'Discover, collect and rate films, series and books and track them episode by episode or page by page. With real data, without the clutter.',
  },
  fr: {
    title: 'Taleshelf – Suivez vos films, séries et livres',
    description:
      'Découvrez, collectionnez et notez films, séries et livres, et suivez-les épisode par épisode ou page par page. Avec de vraies données, sans superflu.',
  },
  es: {
    title: 'Taleshelf – Sigue películas, series y libros',
    description:
      'Descubre, colecciona y valora películas, series y libros y síguelos episodio a episodio o página a página. Con datos reales y sin lastre.',
  },
  it: {
    title: 'Taleshelf – Segui film, serie e libri',
    description:
      'Scopri, colleziona e valuta film, serie e libri e seguili episodio per episodio o pagina per pagina. Con dati reali e senza fronzoli.',
  },
};
/** Drawn by scripts/brand-assets.mjs. `/icons/*.png` also loads during the closed alpha. */
export const SHARE_IMAGE = {
  path: '/icons/share-preview.png',
  width: 1200,
  height: 630,
  type: 'image/png',
  alt: 'Taleshelf',
} as const;
