'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { Image as ImageIcon, Play } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import { useI18n } from '../../../i18n';
import { setExternalMediaAlways, useExternalMediaAlways } from '../../../lib/external-media';
import { useToast } from '../feedback/toast';

/** One decision per text: loading shows every external image and video in it. */
export const ExternalMediaContext = createContext<{
  allowed: boolean;
  hosts: string[];
  load: () => void;
}>({ allowed: false, hosts: [], load: () => {} });

const MAX_HOSTS = 3;

/**
 * Stands in for an external image or video. The first one in a text explains and asks, the others
 * are small. Only phrasing content, because images also sit inside paragraphs and headings.
 */
export function ExternalMediaGate({
  first,
  kind,
  host,
  label,
}: {
  first: boolean;
  kind: 'image' | 'video';
  host: string;
  label?: string;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { hosts, load } = useContext(ExternalMediaContext);
  const Icon = kind === 'video' ? Play : ImageIcon;
  const source = t(kind === 'video' ? 'media.gateVideo' : 'media.gateImage', { host });
  if (!first)
    return (
      <button type="button" className="md-gate-small" title={source} onClick={load}>
        <Icon size={14} aria-hidden="true" />
        <span>{label || source}</span>
      </button>
    );
  const shown = hosts.slice(0, MAX_HOSTS).join(', ') + (hosts.length > MAX_HOSTS ? ' …' : '');
  return (
    <span className="md-gate" role="group" aria-label={t('media.gateTitle', { hosts: shown })}>
      <span className="md-gate-icon" aria-hidden="true">
        <Icon size={18} />
      </span>
      <span className="md-gate-text">
        <strong>{t('media.gateTitle', { hosts: shown })}</strong>
        <span>{t('media.gateText')}</span>
      </span>
      <span className="md-gate-actions">
        <Button variant="secondary" size="sm" onClick={load}>
          {t('media.gateLoad')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setExternalMediaAlways(true);
            toast(t('media.gateSaved'));
          }}
        >
          {t('media.gateAlways')}
        </Button>
      </span>
    </span>
  );
}

/** A link around an external image: buttons must not sit inside links, so it waits as well. */
export function ExternalMediaLink({ href, children }: { href: string; children: ReactNode }) {
  const { allowed } = useContext(ExternalMediaContext);
  if (!allowed) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
      {children}
    </a>
  );
}

/** Applies at once and only to this browser, also without an account. */
export function ExternalMediaSwitch() {
  const { t } = useI18n();
  const always = useExternalMediaAlways();
  return (
    <label className="switch-row setting-switch">
      <span>
        {t('media.settingLabel')}
        <small className="switch-hint">{t('media.settingHint')}</small>
      </span>
      <input
        role="switch"
        type="checkbox"
        checked={always}
        onChange={(event) => setExternalMediaAlways(event.target.checked)}
      />
      <span className="switch-track" aria-hidden="true" />
    </label>
  );
}

export function ExternalMediaSettings() {
  const { t } = useI18n();
  return (
    <section className="panel settings-section is-stacked">
      <div className="settings-intro">
        <h2>{t('media.settingTitle')}</h2>
        <p>{t('media.settingText')}</p>
      </div>
      <ExternalMediaSwitch />
    </section>
  );
}
