'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowLeftRight,
  BadgeCheck,
  CalendarClock,
  CirclePause,
  ExternalLink,
  Hand,
  Library,
  ListChecks,
  Loader2,
  RefreshCw,
  Unlink,
} from 'lucide-react';
import { Button, Select } from '@filmary/ui';
import {
  hardcoverSettingsInput,
  syncIntervals,
  type HardcoverBadge as Badge,
  type HardcoverConnectionInfo,
  type HardcoverSettings,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { useBookActions } from '../../../lib/books';
import { useI18n, type MessageKey } from '../../../i18n';
import { Avatar } from '../../shared/media/media';
import { useToast } from '../../shared/feedback/toast';
import { useConfirm } from '../../shared/feedback/confirm';
import { ConnectionHead, useCardCollapse, useConnectionResult } from './connection-card';

const results: Record<string, { key: MessageKey; tone: 'ok' | 'error' }> = {
  connected: { key: 'hardcover.result.connected', tone: 'ok' },
  denied: { key: 'hardcover.result.denied', tone: 'error' },
  expired: { key: 'hardcover.result.expired', tone: 'error' },
  failed: { key: 'hardcover.result.failed', tone: 'error' },
  taken: { key: 'hardcover.result.taken', tone: 'error' },
};
const tiers: Badge[] = ['TEAM', 'LIBRARIAN', 'SUPPORTER', 'READER'];
const modeIcon = {
  OFF: CirclePause,
  IMPORT: ArrowDownToLine,
  EXPORT: ArrowUpFromLine,
  TWO_WAY: ArrowLeftRight,
} as const;
const scheduleIcon = { AUTO: CalendarClock, MANUAL: Hand } as const;

export function HardcoverLogo({ size = 16 }: { size?: number }) {
  return (
    <img
      src="/brand/hardcover.svg"
      alt=""
      width={size}
      height={size}
      className="hardcover-logo"
      aria-hidden="true"
    />
  );
}
/**
 * Hardcover chip next to a name (profile, settings). Every connected account is at least a
 * "Hardcover reader"; librarians, supporters and the Hardcover team get their own label.
 */
export function HardcoverBadge({ badge }: { badge: Badge | null }) {
  const { t } = useI18n();
  if (!badge) return null;
  return (
    <span
      className={'chip hardcover-badge is-' + badge.toLowerCase()}
      title={t(('hardcover.tierHint.' + badge) as MessageKey)}
    >
      <HardcoverLogo size={13} />
      {t(('hardcover.tier.' + badge) as MessageKey)}
    </span>
  );
}
function Switch({
  id,
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={'switch-row hc-switch' + (disabled ? ' is-disabled' : '')} htmlFor={id}>
      <span>
        <strong>{label}</strong>
        {hint && <span className="muted small">{hint}</span>}
      </span>
      <input
        id={id}
        role="switch"
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="switch-track" aria-hidden="true" />
    </label>
  );
}
/** Radio group rendered as selectable cards. */
function OptionCards<T extends string>({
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
  options: { value: T; icon: typeof Library; title: string; hint?: string }[];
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
/**
 * Settings → Verbindungen: connect a Hardcover account, choose one-way or two-way sync, manual or
 * automatic, what is synced, and whether the Hardcover badge shows on the profile.
 */
export function HardcoverSettingsSection() {
  const { t, f, error } = useI18n();
  const actions = useBookActions();
  const toast = useToast();
  const confirm = useConfirm();
  const [poll, setPoll] = useState(false);
  const query = useQuery({
    queryKey: ['hardcover'],
    queryFn: () => api<HardcoverConnectionInfo>('/books/hardcover'),
    refetchInterval: poll ? 3000 : false,
  });
  const info = query.data;
  const [draft, setDraft] = useState<HardcoverSettings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (info?.settings) setDraft(hardcoverSettingsInput.parse(info.settings));
    setPoll(!!info?.syncing);
  }, [info]);
  const returned = useConnectionResult('hardcover', 'hardcover.result.connected');
  const result = returned.error ? results[returned.error] : undefined;
  const card = useCardCollapse(
    'hardcover',
    !!info?.connected,
    !!result || returned.justConnected || !!info?.syncing,
  );
  if (query.error)
    return (
      <section className="panel settings-section">
        <p className="form-error">{error(query.error)}</p>
      </section>
    );
  if (!info) return <div className="skeleton skeleton-block" />;
  const set = <K extends keyof HardcoverSettings>(key: K, value: HardcoverSettings[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  const dirty =
    !!draft && !!info.settings && JSON.stringify(draft) !== JSON.stringify(info.settings);
  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      await actions.hardcoverSettings(draft);
      toast(t('hardcover.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function sync() {
    setBusy(true);
    try {
      await actions.hardcoverSync();
      setPoll(true);
      toast(t('hardcover.syncStarted'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function disconnect() {
    if (
      !(await confirm({
        message: t('hardcover.disconnectConfirm'),
        action: t('hardcover.disconnect'),
      }))
    )
      return;
    setBusy(true);
    try {
      await actions.hardcoverDisconnect();
      toast(t('hardcover.disconnected'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  const summary = info.lastSyncSummary;
  const off = draft?.mode === 'OFF';
  const state = !info.available
    ? 'unavailable'
    : info.connected
      ? info.syncing
        ? 'syncing'
        : 'connected'
      : 'disconnected';
  return (
    <section
      className="panel settings-section is-stacked hc-card"
      aria-labelledby="hardcover-title"
    >
      <ConnectionHead
        titleId="hardcover-title"
        title="Hardcover"
        intro={t('hardcover.intro')}
        collapsed={card.collapsed}
        onToggle={card.toggle}
        bodyId={card.bodyId}
        brand={
          <span className="hc-brand" aria-hidden="true">
            <HardcoverLogo size={30} />
          </span>
        }
        status={
          <span className={'hc-status is-' + state}>
            {state === 'syncing' && <Loader2 size={12} className="spin" aria-hidden="true" />}
            {t(('hardcover.state.' + state) as MessageKey)}
          </span>
        }
      />
      <div className="hc-body" id={card.bodyId} hidden={card.collapsed}>
        {result && (
          <p className="form-error" role="status">
            {t(result.key)}
          </p>
        )}
        {!info.available ? (
          <p className="notice small">{t('hardcover.unavailable')}</p>
        ) : !info.connected ? (
          <div className="hc-connect">
            <ul className="hc-features">
              {(
                [
                  [Library, 'hardcover.feature.library'],
                  [ArrowLeftRight, 'hardcover.feature.twoWay'],
                  [ListChecks, 'hardcover.feature.extras'],
                  [BadgeCheck, 'hardcover.feature.badge'],
                ] as const
              ).map(([Icon, key]) => (
                <li key={key}>
                  <span aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  {t(key)}
                </li>
              ))}
            </ul>
            <div className="hc-connect-cta">
              <Button asChild>
                <a href="/api/books/hardcover/connect">
                  <HardcoverLogo size={16} /> {t('hardcover.connect')}
                </a>
              </Button>
              <a
                href="https://hardcover.app"
                target="_blank"
                rel="noreferrer"
                className="text-link small"
              >
                hardcover.app <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
            <p className="field-hint">{t('hardcover.connectHint')}</p>
          </div>
        ) : (
          <>
            <div className="hc-account">
              <Avatar name={info.username ?? 'Hardcover'} src={info.avatarUrl} size="md" />
              <div className="hc-account-main">
                <p className="hc-account-name">
                  {info.username ? (
                    <a
                      href={'https://hardcover.app/@' + encodeURIComponent(info.username)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      @{info.username}
                    </a>
                  ) : (
                    <strong>Hardcover</strong>
                  )}
                  <HardcoverBadge badge={info.badge} />
                </p>
                <p className="muted small">
                  {info.syncing
                    ? t('hardcover.syncing')
                    : info.lastSyncAt
                      ? t('hardcover.lastSync', {
                          date: f.relative(info.lastSyncAt),
                          status: t(
                            ('hardcover.status.' + (info.lastSyncStatus ?? 'OK')) as MessageKey,
                          ),
                        })
                      : t('hardcover.neverSynced')}
                  {info.nextSyncAt && draft?.schedule === 'AUTO' && !off && !info.syncing && (
                    <> · {t('hardcover.nextSync', { date: f.dateTime(info.nextSyncAt) ?? '' })}</>
                  )}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || info.syncing || off}
                onClick={() => void sync()}
              >
                {info.syncing ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                {t('hardcover.syncNow')}
              </Button>
            </div>
            {summary && !info.syncing && (
              <dl className="hc-summary" aria-label={t('hardcover.summaryTitle')}>
                {(
                  [
                    ['hardcover.count.imported', summary.imported],
                    ['hardcover.count.updated', summary.updated],
                    ['hardcover.count.pushed', summary.pushed],
                    ['tmdb.conflicts', summary.conflicts ?? 0],
                    ['hardcover.sync.reviews', summary.reviews],
                    ['hardcover.count.lists', summary.lists],
                    ['hardcover.count.goals', summary.goals],
                  ] as const
                ).map(([key, value]) => (
                  <div key={key}>
                    <dd>{f.number(value)}</dd>
                    <dt>{t(key)}</dt>
                  </div>
                ))}
                {(summary.skipped > 0 || summary.partial) && (
                  <p className="muted small hc-summary-note">
                    {[
                      summary.skipped > 0
                        ? t('hardcover.skipped', { count: summary.skipped })
                        : null,
                      summary.partial ? t('hardcover.partial') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </dl>
            )}
            {info.lastError && (
              <p className={info.lastSyncStatus === 'PARTIAL' ? 'notice small' : 'form-error'}>
                {info.lastError}
              </p>
            )}
            {draft && (
              <form
                className="hc-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <OptionCards
                  name="hc-mode"
                  legend={t('hardcover.mode')}
                  value={draft.mode}
                  onChange={(mode) => set('mode', mode)}
                  options={(['IMPORT', 'EXPORT', 'TWO_WAY', 'OFF'] as const).map((mode) => ({
                    value: mode,
                    icon: modeIcon[mode],
                    title: t(('hardcover.mode.' + mode) as MessageKey),
                    hint: t(('hardcover.modeHint.' + mode) as MessageKey),
                  }))}
                />
                <OptionCards
                  name="hc-schedule"
                  legend={t('hardcover.schedule')}
                  value={draft.schedule}
                  disabled={off}
                  onChange={(schedule) => set('schedule', schedule)}
                  options={(['AUTO', 'MANUAL'] as const).map((schedule) => ({
                    value: schedule,
                    icon: scheduleIcon[schedule],
                    title: t(('hardcover.schedule.' + schedule) as MessageKey),
                    hint: t(('hardcover.scheduleHint.' + schedule) as MessageKey),
                  }))}
                />
                {draft.schedule === 'AUTO' && !off && (
                  <div className="tmdb-select-row">
                    <span className="field-label">{t('connections.interval')}</span>
                    <Select
                      label={t('connections.interval')}
                      value={String(draft.intervalHours)}
                      onValueChange={(value) =>
                        set('intervalHours', Number(value) as HardcoverSettings['intervalHours'])
                      }
                    >
                      {syncIntervals.map((hours) => (
                        <option key={hours} value={String(hours)}>
                          {t(hours === 1 ? 'connections.everyHour' : 'connections.everyHours', {
                            hours,
                          })}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                <fieldset className="hc-group" disabled={off}>
                  <legend>{t('hardcover.what')}</legend>
                  <div className="hc-switches">
                    {(
                      [
                        ['syncLibrary', 'libraryDirection', 'hardcover.reading', undefined],
                        ['syncRatings', 'ratingsDirection', 'tmdb.ratings', undefined],
                        [
                          'syncReviews',
                          'reviewsDirection',
                          'hardcover.sync.reviews',
                          'hardcover.reviewDirectionHint',
                        ],
                        [
                          'syncLists',
                          'listsDirection',
                          'hardcover.sync.lists',
                          'hardcover.sync.listsHint',
                        ],
                        [
                          'syncGoals',
                          'goalsDirection',
                          'hardcover.sync.goals',
                          'hardcover.sync.goalsHint',
                        ],
                        [
                          'syncFollows',
                          'followsDirection',
                          'hardcover.sync.follows',
                          'hardcover.sync.followsHint',
                        ],
                      ] as const
                    ).map(([enabled, direction, label, hint]) => (
                      <div key={enabled}>
                        <Switch
                          id={'hc-' + enabled}
                          label={t(label)}
                          hint={hint ? t(hint) : undefined}
                          checked={draft[enabled]}
                          onChange={(value) => set(enabled, value)}
                        />
                        {draft[enabled] && (
                          <Select
                            label={t('tmdb.directionLabel', { field: t(label) })}
                            value={draft[direction]}
                            onValueChange={(value) =>
                              set(direction, value as HardcoverSettings[typeof direction])
                            }
                          >
                            {(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY'] as const).map((value) => (
                              <option key={value} value={value}>
                                {t(
                                  value === 'IMPORT' || value === 'EXPORT'
                                    ? (('hardcover.direction.' + value) as MessageKey)
                                    : (('tmdb.direction.' + value) as MessageKey),
                                )}
                              </option>
                            ))}
                          </Select>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="tmdb-select-row">
                    <span className="field-label">{t('tmdb.conflict')}</span>
                    <Select
                      label={t('tmdb.conflict')}
                      value={draft.conflictPolicy}
                      onValueChange={(value) =>
                        set('conflictPolicy', value as HardcoverSettings['conflictPolicy'])
                      }
                    >
                      <option value="SKIP">{t('tmdb.conflict.SKIP')}</option>
                      <option value="FILMARY">{t('tmdb.conflict.FILMARY')}</option>
                      <option value="HARDCOVER">{t('hardcover.conflict.remote')}</option>
                    </Select>
                  </div>
                  <Switch
                    id="hc-removals"
                    label={t('hardcover.removals')}
                    checked={draft.syncRemovals}
                    onChange={(value) => set('syncRemovals', value)}
                  />
                </fieldset>
                <fieldset className="hc-group">
                  <legend>{t('hardcover.badgeTitle')}</legend>
                  <div className="hc-badge-box">
                    <Switch
                      id="hc-badge"
                      label={t('hardcover.showBadge')}
                      hint={t('hardcover.showBadgeHint')}
                      checked={draft.showBadge}
                      onChange={(value) => set('showBadge', value)}
                    />
                    <ul className="hc-tiers" aria-label={t('hardcover.tiersTitle')}>
                      {tiers.map((tier) => (
                        <li key={tier} className={tier === info.badge ? 'is-current' : undefined}>
                          <HardcoverBadge badge={tier} />
                          <span className="muted small">
                            {t(('hardcover.tierHint.' + tier) as MessageKey)}
                          </span>
                          {tier === info.badge && (
                            <span className="hc-tier-you">
                              {draft.showBadge
                                ? t('hardcover.tierYours')
                                : t('hardcover.tierHidden')}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                </fieldset>
                <p className="field-hint">{t('hardcover.privacyNote')}</p>
                <div className="hc-actions">
                  <Button variant="ghost" onClick={() => void disconnect()} disabled={busy}>
                    <Unlink size={15} /> {t('hardcover.disconnect')}
                  </Button>
                  <span className="muted small">{dirty ? t('hardcover.unsaved') : ''}</span>
                  <Button type="submit" disabled={busy || !dirty}>
                    {busy && <Loader2 size={15} className="spin" />}
                    {t('common.save')}
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </section>
  );
}
