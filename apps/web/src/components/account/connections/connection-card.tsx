'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CalendarClock,
  ChevronDown,
  CirclePause,
  Hand,
  Unlink,
  type LucideIcon,
} from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import { syncIntervals, type SyncExtrasSummary, type SyncInterval } from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../../i18n';
import { useToast } from '../../shared/feedback/toast';

/**
 * Collapsible connection cards (TMDB, Hardcover, Trakt). Connected cards start collapsed so the
 * page stays short; the own choice is remembered per card on this device (no personal data).
 * A fresh connection result or work that needs attention opens the card until toggled.
 */
export function useCardCollapse(key: string, preferCollapsed: boolean, needsAttention: boolean) {
  const storageKey = 'taleshelf.connectionCard.' + key;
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

/** Radio group rendered as selectable cards with an icon and a short explanation. */
export function OptionCards<T extends string>({
  name,
  legend,
  value,
  options,
  onChange,
  disabled,
  children,
}: {
  name: string;
  legend: string;
  value: T;
  options: { value: T; icon: LucideIcon; title: string; hint?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <fieldset className="hc-group" disabled={disabled}>
      <legend>{legend}</legend>
      <div className={'hc-options is-' + options.length}>
        {options.map((option) => {
          const Icon = option.icon;
          return (
            <label
              key={option.value}
              className={'hc-option' + (value === option.value ? ' is-active' : '')}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={value === option.value}
                onChange={() => onChange(option.value)}
              />
              <span className="hc-option-icon" aria-hidden="true">
                <Icon size={17} />
              </span>
              <span className="hc-option-text">
                <strong>{option.title}</strong>
                {option.hint && <small>{option.hint}</small>}
              </span>
            </label>
          );
        })}
      </div>
      {children}
    </fieldset>
  );
}

const syncModes = ['IMPORT', 'EXPORT', 'TWO_WAY', 'OFF'] as const;
type SyncMode = (typeof syncModes)[number];
const modeIcon = {
  IMPORT: ArrowDownToLine,
  EXPORT: ArrowUpFromLine,
  TWO_WAY: ArrowLeftRight,
  OFF: CirclePause,
} as const;

/** Sync direction of a connection as option cards (same layout for every provider). */
export function ModeCards({
  name,
  value,
  onChange,
  title,
  hint,
  disabled,
  children,
}: {
  name: string;
  value: SyncMode;
  onChange(value: SyncMode): void;
  title(mode: SyncMode): string;
  hint(mode: SyncMode): string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <OptionCards
      name={name}
      legend={t('hardcover.mode')}
      value={value}
      disabled={disabled}
      onChange={onChange}
      options={syncModes.map((mode) => ({
        value: mode,
        icon: modeIcon[mode],
        title: title(mode),
        hint: hint(mode),
      }))}
    >
      {children}
    </OptionCards>
  );
}

/** Schedule of a connection: by hand, or automatically every 1–24 hours. */
export function ScheduleFields({
  name,
  schedule,
  interval,
  onSchedule,
  onInterval,
  manualHint,
  hint,
  disabled,
}: {
  name: string;
  schedule: 'MANUAL' | 'AUTO';
  interval: SyncInterval;
  onSchedule(value: 'MANUAL' | 'AUTO'): void;
  onInterval(value: SyncInterval): void;
  manualHint: string;
  hint?: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <OptionCards
      name={name}
      legend={t('hardcover.schedule')}
      value={schedule}
      disabled={disabled}
      onChange={onSchedule}
      options={[
        {
          value: 'AUTO',
          icon: CalendarClock,
          title: t('hardcover.schedule.AUTO'),
          hint: t('hardcover.scheduleHint.AUTO'),
        },
        {
          value: 'MANUAL',
          icon: Hand,
          title: t('hardcover.schedule.MANUAL'),
          hint: manualHint,
        },
      ]}
    >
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
    </OptionCards>
  );
}

/**
 * One kind of data in "What is synced": the switch, and while it is on, its own direction
 * (indented inside the same card).
 */
export function SyncKind<T extends string>({
  label,
  hint,
  checked,
  onChange,
  direction,
  directions,
  onDirection,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange(value: boolean): void;
  direction: T;
  directions: { value: T; label: string }[];
  onDirection(value: T): void;
}) {
  const { t } = useI18n();
  return (
    <div className={'tmdb-field' + (checked ? ' is-on' : '')}>
      <Toggle label={label} hint={hint} checked={checked} onChange={onChange} />
      {checked && (
        <div className="tmdb-direction">
          <Select
            label={t('tmdb.directionLabel', { field: label })}
            value={direction}
            onValueChange={(value) => onDirection(value as T)}
          >
            {directions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      )}
    </div>
  );
}

const extrasKeys = [
  'episodeRatingsIn',
  'episodeRatingsOut',
  'episodeRatingsRemoved',
  'episodeRatingConflicts',
  'episodeRatingsSkipped',
  'listsPaired',
  'listsCreatedHere',
  'listsCreatedThere',
  'listItemsIn',
  'listItemsOut',
  'listItemsRemoved',
  'listConflicts',
  'listItemsSkipped',
] as const satisfies readonly (keyof SyncExtrasSummary)[];

/** Own lists and episode ratings of a preview or finished run; only counts above zero. */
export function ExtrasCounts({ extras, name }: { extras?: SyncExtrasSummary; name: string }) {
  const { t, f } = useI18n();
  const shown = extras ? extrasKeys.filter((key) => extras[key] > 0) : [];
  if (!extras || !shown.length) return null;
  return (
    <div className="tmdb-flow">
      <p className="small">
        <strong>{t('syncextras.title')}</strong>
      </p>
      <dl aria-label={t('syncextras.title')}>
        {shown.map((key) => (
          <div key={key}>
            <dt>{t(`syncextras.count.${key}`, { name })}</dt>
            <dd>{f.number(extras[key])}</dd>
          </div>
        ))}
      </dl>
      {extras.episodeRatingConflicts + extras.listConflicts > 0 && (
        <p className="field-hint">{t('syncextras.conflictHint')}</p>
      )}
    </div>
  );
}

/** Save row of a connection form: disconnect (always red), unsaved note, save. */
export function ConnectionActions({
  disconnectLabel,
  onDisconnect,
  dirty,
  disabled,
  busy,
}: {
  disconnectLabel: string;
  onDisconnect(): void;
  dirty: boolean;
  disabled: boolean;
  busy?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="hc-actions">
      <Button variant="danger" disabled={disabled} onClick={onDisconnect}>
        <Unlink size={15} aria-hidden="true" />
        {disconnectLabel}
      </Button>
      <span className="muted small">{dirty ? t('hardcover.unsaved') : ''}</span>
      <Button type="submit" disabled={disabled || !dirty}>
        {busy}
        {t('common.save')}
      </Button>
    </div>
  );
}
