'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { Select } from '@filmary/ui';
import { syncIntervals, type SyncInterval } from '@filmary/contracts';
import { useI18n, type MessageKey } from '../../../i18n';
import { useToast } from '../../shared/feedback/toast';

/**
 * Collapsible connection cards (TMDB, Hardcover, Trakt). Connected cards start collapsed so the
 * page stays short; the own choice is remembered per card on this device (no personal data).
 * A fresh connection result or work that needs attention opens the card until toggled.
 */
export function useCardCollapse(key: string, preferCollapsed: boolean, needsAttention: boolean) {
  const storageKey = 'filmary.connectionCard.' + key;
  const [stored, setStored] = useState<boolean | null>(null);
  const [override, setOverride] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const value = localStorage.getItem(storageKey);
      setStored(value === null ? null : value === '1');
    } catch {
      setStored(null);
    }
  }, [storageKey]);
  const collapsed = override ?? (needsAttention ? false : (stored ?? preferCollapsed));
  const toggle = () => {
    const next = !collapsed;
    setOverride(next);
    try {
      localStorage.setItem(storageKey, next ? '1' : '0');
    } catch {
      /* Private mode: the choice lasts for this visit. */
    }
  };
  return { collapsed, toggle, bodyId: 'connection-body-' + key };
}

/** Card header: mark, name, optional intro, status and the expand/collapse control. */
export function ConnectionHead({
  titleId,
  title,
  brand,
  intro,
  status,
  collapsed,
  onToggle,
  bodyId,
}: {
  titleId: string;
  title: string;
  brand: ReactNode;
  intro: string;
  status: ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  bodyId: string;
}) {
  const { t } = useI18n();
  return (
    <header className={'hc-head is-collapsible' + (collapsed ? ' is-collapsed' : '')}>
      {brand}
      <div className="hc-head-text">
        <h2 id={titleId}>{title}</h2>
        {!collapsed && <p className="muted">{intro}</p>}
      </div>
      {status}
      <button
        type="button"
        className="hc-toggle"
        aria-expanded={!collapsed}
        aria-controls={bodyId}
        aria-label={t(collapsed ? 'connections.expand' : 'connections.collapse', { name: title })}
        title={t(collapsed ? 'connections.expand' : 'connections.collapse', { name: title })}
        onClick={onToggle}
      >
        <ChevronDown size={18} aria-hidden="true" />
      </button>
    </header>
  );
}

/**
 * Return from a provider sign-in (?<param>=connected|denied|…). Success is a short toast, since
 * the status chip already says "Connected"; problems stay visible in the card. The parameter
 * leaves the address so a reload does not repeat it; the card stays open for this visit.
 */
export function useConnectionResult(param: string, connectedKey: MessageKey) {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const { t } = useI18n();
  const value = params.get(param);
  const handled = useRef(false);
  const [justConnected, setJustConnected] = useState(false);
  useEffect(() => {
    if (!value || handled.current) return;
    handled.current = true;
    if (value !== 'connected') return;
    setJustConnected(true);
    toast(t(connectedKey));
    const next = new URLSearchParams(params.toString());
    next.delete(param);
    router.replace('?' + next.toString(), { scroll: false });
  }, [value, param, params, router, toast, t, connectedKey]);
  return { error: value && value !== 'connected' ? value : null, justConnected };
}

/** Labelled on/off switch used in the connection forms. */
export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange(value: boolean): void;
}) {
  const id = useId();
  return (
    <label className="switch-row hc-switch">
      <span>
        <strong id={id + '-label'}>{label}</strong>
        {hint && (
          <span id={id + '-hint'} className="muted small">
            {hint}
          </span>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-labelledby={id + '-label'}
        aria-describedby={hint ? id + '-hint' : undefined}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="switch-track" aria-hidden="true" />
    </label>
  );
}

/** Schedule of a connection: by hand, or automatically every 1–24 hours. */
export function ScheduleFields({
  schedule,
  interval,
  onSchedule,
  onInterval,
  hint,
}: {
  schedule: 'MANUAL' | 'AUTO';
  interval: SyncInterval;
  onSchedule(value: 'MANUAL' | 'AUTO'): void;
  onInterval(value: SyncInterval): void;
  hint?: string;
}) {
  const { t } = useI18n();
  return (
    <>
      <div className="tmdb-select-row">
        <span className="field-label">{t('hardcover.schedule')}</span>
        <Select
          label={t('hardcover.schedule')}
          value={schedule}
          onValueChange={(value) => onSchedule(value as 'MANUAL' | 'AUTO')}
        >
          {(['MANUAL', 'AUTO'] as const).map((value) => (
            <option key={value} value={value}>
              {t(('hardcover.schedule.' + value) as MessageKey)}
            </option>
          ))}
        </Select>
      </div>
      {schedule === 'AUTO' && (
        <div className="tmdb-select-row">
          <span className="field-label">{t('connections.interval')}</span>
          <Select
            label={t('connections.interval')}
            value={String(interval)}
            onValueChange={(value) => onInterval(Number(value) as SyncInterval)}
          >
            {syncIntervals.map((hours) => (
              <option key={hours} value={String(hours)}>
                {t(hours === 1 ? 'connections.everyHour' : 'connections.everyHours', { hours })}
              </option>
            ))}
          </Select>
        </div>
      )}
      {hint && <p className="field-hint">{hint}</p>}
    </>
  );
}
