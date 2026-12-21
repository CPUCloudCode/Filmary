import Link from 'next/link';
import { Check, Download, X } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { BRAND } from '@taleshelf/ui/brand';
import { createTranslator, type MessageKey } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';

export const generateMetadata = () => pageTitle('meta.brandKit');

const BASE = '/brand/taleshelf/';
type Tone = 'light' | 'dark';
type Asset = { file: string; label: MessageKey; tone: Tone; wide?: boolean };

const logos: Asset[] = [
  { file: 'taleshelf-logo', label: 'brandKit.variant.standard', tone: 'light' },
  { file: 'taleshelf-logo-on-dark', label: 'brandKit.variant.dark', tone: 'dark' },
  { file: 'taleshelf-logo-black', label: 'brandKit.variant.black', tone: 'light' },
  { file: 'taleshelf-logo-white', label: 'brandKit.variant.white', tone: 'dark' },
  { file: 'taleshelf-logo-stacked', label: 'brandKit.variant.stacked', tone: 'light' },
  { file: 'taleshelf-logo-stacked-on-dark', label: 'brandKit.variant.stackedDark', tone: 'dark' },
];
const marks: Asset[] = [
  { file: 'taleshelf-mark', label: 'brandKit.variant.standard', tone: 'light' },
  { file: 'taleshelf-mark-on-dark', label: 'brandKit.variant.dark', tone: 'dark' },
  { file: 'taleshelf-mark-black', label: 'brandKit.variant.black', tone: 'light' },
  { file: 'taleshelf-mark-white', label: 'brandKit.variant.white', tone: 'dark' },
];
const icons: Asset[] = [
  { file: 'taleshelf-app-icon', label: 'brandKit.icon.violet', tone: 'light' },
  { file: 'taleshelf-app-icon-night', label: 'brandKit.icon.night', tone: 'light' },
  { file: 'taleshelf-app-icon-paper', label: 'brandKit.icon.paper', tone: 'dark' },
];
const wordmarks: Asset[] = [
  { file: 'taleshelf-wordmark', label: 'brandKit.variant.standard', tone: 'light' },
  { file: 'taleshelf-wordmark-white', label: 'brandKit.variant.white', tone: 'dark' },
];
const fileCount = (logos.length + marks.length + icons.length + wordmarks.length) * 2;

const colors: { key: string; hex: string; border?: boolean }[] = [
  { key: 'violet', hex: BRAND.colors.violet },
  { key: 'violetOnDark', hex: BRAND.colors.violetOnDark },
  { key: 'violetPale', hex: BRAND.colors.violetPale },
  { key: 'ink', hex: BRAND.colors.ink },
  { key: 'inkOnDark', hex: BRAND.colors.inkOnDark, border: true },
  { key: 'night', hex: BRAND.colors.night },
];
const rgb = (hex: string) =>
  [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)).join(', ');

const sections = ['logo', 'mark', 'icon', 'wordmark', 'colors', 'type', 'usage', 'name', 'about'];

function AssetCard({
  asset,
  t,
  kind,
}: {
  asset: Asset;
  t: (key: MessageKey) => string;
  kind: string;
}) {
  return (
    <figure className={'bk-asset is-' + kind}>
      <div className={'bk-preview is-' + asset.tone}>
        <img src={BASE + asset.file + '.svg'} alt="" loading="lazy" />
      </div>
      <figcaption>
        <span>{t(asset.label)}</span>
        <span className="bk-files">
          <a href={BASE + asset.file + '.svg'} download>
            SVG
          </a>
          <a href={BASE + asset.file + '.png'} download>
            PNG
          </a>
        </span>
      </figcaption>
    </figure>
  );
}

/** "Name::Text" shows the name in bold. */
function Point({ value }: { value: string }) {
  const [name, ...rest] = value.split('::');
  if (!rest.length) return <li>{value}</li>;
  return (
    <li>
      <strong>{name}</strong> {rest.join('::')}
    </li>
  );
}

export default async function Page() {
  const { t } = createTranslator(await getLocale());
  const k = (key: string) => ('brandKit.' + key) as MessageKey;
  const head = (id: string) => (
    <header className="bk-section-head">
      <h2>{t(k(id + '.title'))}</h2>
      {id !== 'usage' && id !== 'about' && <p>{t(k(id + '.text'))}</p>}
    </header>
  );
  return (
    <div className="container page bk-page">
      <header className="bk-hero">
        <div>
          <h1>{t('brandKit.title')}</h1>
          <p className="lead">{t('brandKit.lead')}</p>
        </div>
        <div className="bk-hero-actions">
          <Button asChild size="lg">
            <a href={BASE + 'taleshelf-media-kit.zip'} download>
              <Download size={16} aria-hidden="true" />
              {t('brandKit.downloadAll')}
            </a>
          </Button>
          <span className="muted small">{t('brandKit.downloadMeta', { count: fileCount })}</span>
        </div>
      </header>

      <nav className="bk-toc" aria-label={t('brandKit.toc')}>
        {sections.map((id) => (
          <a key={id} href={'#' + id}>
            {t(k(id + '.title'))}
          </a>
        ))}
      </nav>

      <section id="logo" className="bk-section">
        {head('logo')}
        <div className="bk-grid is-two">
          {logos.map((asset) => (
            <AssetCard key={asset.file} asset={asset} t={t} kind="logo" />
          ))}
        </div>
      </section>

      <section id="mark" className="bk-section">
        {head('mark')}
        <div className="bk-grid is-four">
          {marks.map((asset) => (
            <AssetCard key={asset.file} asset={asset} t={t} kind="mark" />
          ))}
        </div>
      </section>

      <section id="icon" className="bk-section">
        {head('icon')}
        <div className="bk-grid is-three">
          {icons.map((asset) => (
            <AssetCard key={asset.file} asset={asset} t={t} kind="icon" />
          ))}
        </div>
      </section>

      <section id="wordmark" className="bk-section">
        {head('wordmark')}
        <div className="bk-grid is-two">
          {wordmarks.map((asset) => (
            <AssetCard key={asset.file} asset={asset} t={t} kind="wordmark" />
          ))}
        </div>
      </section>

      <section id="colors" className="bk-section">
        {head('colors')}
        <ul className="bk-colors">
          {colors.map((color) => (
            <li key={color.key}>
              <span
                className={'bk-swatch' + (color.border ? ' has-border' : '')}
                style={{ background: color.hex }}
                aria-hidden="true"
              />
              <strong>{t(k('color.' + color.key))}</strong>
              <code>{color.hex}</code>
              <code>rgb({rgb(color.hex)})</code>
              <span className="muted small">{t(k('color.' + color.key + 'Use'))}</span>
            </li>
          ))}
        </ul>
      </section>

      <section id="type" className="bk-section">
        {head('type')}
        <div className="bk-type">
          <span className="bk-type-sample" aria-hidden="true">
            Aa
          </span>
          <div>
            <p className="bk-type-name">Figtree</p>
            <p className="muted">{t('brandKit.type.weights')}</p>
            <a href="https://fonts.google.com/specimen/Figtree" target="_blank" rel="noreferrer">
              {t('brandKit.type.link')}
            </a>
          </div>
        </div>
      </section>

      <section id="usage" className="bk-section">
        {head('usage')}
        <div className="bk-usage">
          <div className="bk-clearspace" aria-hidden="true">
            <img src={BASE + 'taleshelf-logo.svg'} alt="" />
          </div>
          <ul className="bk-points">
            {t('brandKit.usage.points')
              .split('\n')
              .map((point) => (
                <Point key={point} value={point} />
              ))}
          </ul>
        </div>
        <h3 className="bk-subhead">{t('brandKit.dont.title')}</h3>
        <ul className="bk-donts">
          {t('brandKit.dont.points')
            .split('\n')
            .map((point) => (
              <li key={point}>
                <X size={15} aria-hidden="true" />
                {point}
              </li>
            ))}
        </ul>
      </section>

      <section id="name" className="bk-section">
        {head('name')}
        <div className="bk-names">
          <p className="bk-name is-right">
            <Check size={15} aria-hidden="true" />
            <span className="sr-only">{t('brandKit.name.right')}: </span>
            TaleShelf
          </p>
          {['Taleshelf', 'Tale Shelf', 'TALESHELF', 'taleShelf'].map((wrong) => (
            <p key={wrong} className="bk-name is-wrong">
              <X size={15} aria-hidden="true" />
              <span className="sr-only">{t('brandKit.name.wrong')}: </span>
              {wrong}
            </p>
          ))}
        </div>
      </section>

      <section id="about" className="bk-section">
        {head('about')}
        <div className="bk-grid is-two">
          <div className="bk-copy">
            <h3>{t('brandKit.about.short')}</h3>
            <p>{t('brandKit.about.shortText')}</p>
          </div>
          <div className="bk-copy">
            <h3>{t('brandKit.about.long')}</h3>
            <p>{t('brandKit.about.longText')}</p>
          </div>
        </div>
        <p className="bk-contact muted">
          {t('brandKit.contact')} <Link href="/support">{t('brandKit.contactLink')}</Link>
        </p>
      </section>
    </div>
  );
}
