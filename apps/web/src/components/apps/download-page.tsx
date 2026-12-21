'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  MonitorDown,
} from 'lucide-react';
import type { AppDownloadAsset, AppDownloads, AppStore, DownloadKind } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { intlLocales } from '../../i18n/core';
import { useToast } from '../shared/feedback/toast';
import { AppIcon, Logo } from '../shell/brand';

type Platform = 'android' | 'ios' | 'windows' | 'macos' | 'linux';
const platformNames: Record<Platform, string> = {
  android: 'Android',
  ios: 'iOS',
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
};
const minimum: Record<Platform, MessageKey> = {
  android: 'download.minAndroid',
  ios: 'download.minIos',
  windows: 'download.minWindows',
  macos: 'download.minMacos',
  linux: 'download.minLinux',
};
/** Store and direct file per platform, in order of preference. */
const offers: Record<Platform, { store?: AppStore; files: DownloadKind[] }> = {
  ios: { store: 'appStore', files: [] },
  android: { store: 'playStore', files: ['android-apk'] },
  windows: { store: 'microsoftStore', files: ['windows-exe'] },
  macos: { files: ['macos-dmg'] },
  linux: { store: 'flathub', files: ['linux-appimage', 'linux-deb', 'linux-rpm'] },
};
const fileLabels: Record<DownloadKind, MessageKey> = {
  'android-apk': 'download.apk',
  'windows-exe': 'download.exe',
  'macos-dmg': 'download.dmg',
  'linux-appimage': 'download.appimage',
  'linux-deb': 'download.deb',
  'linux-rpm': 'download.rpm',
};

/** Client hints first, then the user agent; iPadOS reports itself as a Mac with touch. */
function detectPlatform(): Platform | null {
  const hint = (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform;
  const ua = navigator.userAgent;
  const source = (hint ?? '') + ' ' + ua;
  if (/Android/i.test(source)) return 'android';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1))
    return 'ios';
  if (/Windows/i.test(source)) return 'windows';
  if (/mac/i.test(source)) return 'macos';
  if (/Linux|X11|CrOS/i.test(source)) return 'linux';
  return null;
}

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> };

export function DownloadPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const [standalone, setStandalone] = useState(false);
  const query = useQuery({
    queryKey: ['apps', 'downloads'],
    queryFn: () => api<AppDownloads>('/apps/downloads'),
    staleTime: 600_000,
  });
  useEffect(() => {
    setPlatform(detectPlatform());
    setStandalone(window.matchMedia('(display-mode: standalone)').matches);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstall(event as InstallPrompt);
    };
    const onInstalled = () => {
      setInstall(null);
      setStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const data = query.data;
  const release = data?.release ?? null;
  const asset = (kind: DownloadKind) => release?.assets.find((item) => item.kind === kind) ?? null;
  const store = (name?: AppStore) => (name ? (data?.stores[name] ?? null) : null);
  const size = (bytes: number) =>
    new Intl.NumberFormat(intlLocales[locale], {
      style: 'unit',
      unit: 'megabyte',
      maximumFractionDigits: bytes < 10_000_000 ? 1 : 0,
    }).format(bytes / 1_000_000);
  const date = release
    ? new Intl.DateTimeFormat(intlLocales[locale], { dateStyle: 'long' }).format(
        new Date(release.publishedAt),
      )
    : null;
  const anything = !!release?.assets.length || Object.keys(data?.stores ?? {}).length > 0;

  async function copy(sum: string) {
    await navigator.clipboard?.writeText(sum).catch(() => undefined);
    toast(t('download.shaCopied'));
  }

  /** The one primary action for the detected platform. */
  function primary(): ReactNode {
    if (!platform) return null;
    const offer = offers[platform];
    const listing = store(offer.store);
    const file = offer.files.map(asset).find(Boolean) ?? null;
    if (!listing && !file)
      return (
        <div className="download-primary is-soon">
          <span className="button button-lg button-secondary" aria-disabled="true">
            {platformNames[platform]} · {t('download.soon')}
          </span>
        </div>
      );
    return (
      <div className="download-primary">
        <a
          className="button button-lg button-primary"
          href={listing ?? file!.url}
          {...(listing ? { target: '_blank', rel: 'noreferrer' } : {})}
        >
          {listing ? <ExternalLink size={18} /> : <Download size={18} />}
          {listing
            ? t(('download.store.' + offer.store) as MessageKey)
            : t('download.for', { platform: platformNames[platform] })}
        </a>
        <p className="download-meta">
          {[
            release && file && !listing ? 'v' + release.version : null,
            file && !listing ? size(file.size) : null,
            t(minimum[platform]),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    );
  }

  function fileLink(file: AppDownloadAsset, main: boolean) {
    return (
      <span className={'download-file' + (main ? ' is-main' : '')} key={file.kind}>
        <a href={file.url} className={main ? 'button button-sm button-secondary' : 'download-link'}>
          {main && <Download size={15} />} {t(fileLabels[file.kind])}
          <span className="download-size">{size(file.size)}</span>
        </a>
        {file.sha256 && (
          <button
            type="button"
            className="download-sha"
            onClick={() => void copy(file.sha256!)}
            title={file.sha256}
            aria-label={t('download.sha') + ' (' + file.name + ')'}
          >
            <Copy size={13} aria-hidden="true" /> SHA-256
          </button>
        )}
      </span>
    );
  }

  function row(target: Platform) {
    const offer = offers[target];
    const listing = store(offer.store);
    const files = offer.files.map(asset).filter((file): file is AppDownloadAsset => !!file);
    const available = !!listing || files.length > 0;
    return (
      <li className={'download-row' + (available ? '' : ' is-soon')} key={target}>
        <div className="download-row-name">
          <strong>
            {platformNames[target]}
            {platform === target && (
              <span className="download-badge">
                <Check size={12} aria-hidden="true" /> {t('download.recommended')}
              </span>
            )}
          </strong>
          <span>{t(minimum[target])}</span>
        </div>
        <div className="download-row-actions">
          {!available && <span className="download-soon">{t('download.soon')}</span>}
          {listing && (
            <a className="store-button" href={listing} target="_blank" rel="noreferrer">
              {t(('download.store.' + offer.store) as MessageKey)}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
          {files.map((file, index) => fileLink(file, index === 0 && !listing))}
        </div>
      </li>
    );
  }

  return (
    <div className="download">
      <section className="download-hero">
        <div className="container download-hero-inner">
          <div className="download-copy">
            <p className="download-eyebrow">{t('download.eyebrow')}</p>
            <h1>{t('download.title')}</h1>
            <p className="download-lead">{t('download.lead')}</p>
            {query.isPending ? (
              <div className="skeleton download-primary-skeleton" aria-hidden="true" />
            ) : (
              primary()
            )}
            <a className="download-all" href="#platforms">
              {t('download.all')} <ArrowDown size={15} aria-hidden="true" />
            </a>
          </div>
          <DeviceComposition />
        </div>
      </section>

      <div className="container download-body">
        {!query.isPending && !anything && (
          <p className="download-notice">{t('download.nothingYet')}</p>
        )}
        <div className="download-grid" id="platforms">
          <section className="panel download-card" aria-labelledby="download-mobile">
            <header>
              <h2 id="download-mobile">{t('download.mobile')}</h2>
              <p>{t('download.mobileText')}</p>
            </header>
            <ul>{(['ios', 'android'] as const).map(row)}</ul>
          </section>
          <section className="panel download-card" aria-labelledby="download-desktop">
            <header>
              <h2 id="download-desktop">{t('download.desktop')}</h2>
              <p>{t('download.desktopText')}</p>
            </header>
            <ul>{(['windows', 'macos', 'linux'] as const).map(row)}</ul>
          </section>
        </div>
        {release && (
          <p className="download-release">
            {t('download.version', { version: release.version, date: date ?? '' })} ·{' '}
            <a href={release.notesUrl} target="_blank" rel="noreferrer">
              {t('download.notes')}
            </a>
          </p>
        )}

        <section className="panel download-pwa" aria-labelledby="download-pwa">
          <MonitorDown size={22} aria-hidden="true" />
          <div>
            <h2 id="download-pwa">{t('download.browserTitle')}</h2>
            <p>{standalone ? t('download.installed') : t('download.browserText')}</p>
            {!standalone && !install && (
              <p className="download-hint">{t('download.browserHint')}</p>
            )}
          </div>
          {!standalone && install && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                void install.prompt();
                setInstall(null);
              }}
            >
              {t('download.browserButton')} <ArrowRight size={15} />
            </button>
          )}
        </section>

        <section className="download-faq" aria-labelledby="download-faq">
          <h2 id="download-faq">{t('download.faq')}</h2>
          {(['Updates', 'Account', 'Warn', 'Checksum'] as const).map((key) => (
            <details key={key}>
              <summary>{t(('download.faq' + key + 'Q') as MessageKey)}</summary>
              <p>{t(('download.faq' + key + 'A') as MessageKey)}</p>
            </details>
          ))}
        </section>
      </div>
    </div>
  );
}

/**
 * A phone and a desktop window drawn in CSS around the TaleShelf mark. Deliberately no fake
 * screenshots: the frames stand for "same account on every device" without inventing content.
 */
function DeviceComposition() {
  return (
    <div className="device-stage" aria-hidden="true">
      <div className="device-desktop">
        <div className="device-desktop-bar">
          <span />
          <span />
          <span />
        </div>
        <div className="device-desktop-screen">
          <Logo />
          <div className="device-rows">
            <i />
            <i />
            <i />
          </div>
        </div>
      </div>
      <div className="device-phone">
        <div className="device-phone-screen">
          <AppIcon size={30} />
          <div className="device-tiles">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="device-tabbar">
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
      </div>
    </div>
  );
}
