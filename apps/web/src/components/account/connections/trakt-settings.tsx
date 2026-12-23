'use client';
import type { SyncConflictResolution } from '@taleshelf/contracts';
import { SyncConflicts, type ConflictChoice } from './sync-conflicts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ExternalLink, Loader2, RefreshCw, ScanEye, X } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import {
  traktSettingsInput,
  traktTiers,
  type DataTransfer,
  type TraktAccountState,
  type TraktConnectionInfo,
  type TraktRunInfo,
  type TraktSettings,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useSession } from '../../shell/providers';
import { useI18n, type MessageKey } from '../../../i18n';
import { useToast } from '../../shared/feedback/toast';
import { useSettingsSave } from '../settings-save';
import { useConfirm } from '../../shared/feedback/confirm';
import { ProgressBar } from '../../shared/feedback/progress-bar';
import { Avatar } from '../../shared/media/media';
import { TraktBadge } from '../../shared/media/service-badge';
import {
  ConnectionActions,
  ConnectionHead,
  ExtrasCounts,
  ModeCards,
  ScheduleFields,
  SyncKind,
  Toggle,
  useCardCollapse,
  useConnectionResult,
} from './connection-card';

const results: Record<string, MessageKey> = {
  denied: 'traktc.result.denied',
  expired: 'traktc.result.expired',
  failed: 'traktc.result.failed',
  taken: 'traktc.result.taken',
  not_invited: 'traktc.result.notInvited',
};
const fieldKeys: Record<string, MessageKey> = {
  rating: 'traktsync.ratings',
  watchlist: 'traktsync.watchlist',
  favorite: 'traktsync.favorites',
};
const reasonKeys: Record<string, MessageKey> = {
  CHANGED_AFTER_PREVIEW: 'tmdb.reason.stale',
  NOT_FOUND: 'traktsync.reason.notFound',
  TRAKT_LIMIT: 'traktsync.reason.limit',
};
const kinds = [
  ['syncHistory', 'historyDirection', 'traktsync.history', 'traktsync.historyHint'],
  ['syncRatings', 'ratingsDirection', 'traktsync.ratings', 'traktsync.ratingsHint'],
  ['syncWatchlist', 'watchlistDirection', 'traktsync.watchlist', null],
  ['syncFavorites', 'favoritesDirection', 'traktsync.favorites', null],
  [
    'syncEpisodeRatings',
    'episodeRatingsDirection',
    'syncextras.episodeRatings',
    'syncextras.episodeRatingsHint',
  ],
  ['syncLists', 'listsDirection', 'syncextras.lists', 'syncextras.listsHint'],
] as const;
const directions = ['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY'] as const;

function RunPanel({
  run,
  dirty,
  busy,
  needsReauth,
  action,
}: {
  run: TraktRunInfo;
  dirty: boolean;
  busy: boolean;
  needsReauth: boolean;
  action(kind: 'sync' | 'cancel' | 'retry', resolutions?: SyncConflictResolution[]): void;
}) {
  const [choices, setChoices] = useState<ConflictChoice[]>([]);
  const incomplete = choices.some(
    (choice) => Object.keys(choice.fields).length !== choice.fieldCount,
  );
  const { t, f } = useI18n();
  const active = run.status === 'PREPARING' || run.status === 'RUNNING';
  const stateText = (value: TraktAccountState) =>
    [
      `${t('traktsync.ratings')}: ${value.rating === null ? t('tmdb.none') : f.number(value.rating)}`,
      ...(value.favorite ? [t('traktsync.favorites')] : []),
      ...(value.watchlist ? [t('traktsync.watchlist')] : []),
    ].join(' · ');
  const counts = [
    ['traktsync.count.imported', run.summary.imported],
    ['traktsync.count.updated', run.summary.updated],
    ['traktsync.count.pushed', run.summary.pushed],
    ['traktsync.count.historyIn', run.summary.historyIn],
    ['traktsync.count.historyOut', run.summary.historyOut],
    ['traktsync.count.conflicts', run.summary.conflicts],
    ['traktsync.count.removals', run.summary.removals],
  ] as const;
  return (
    <section className="tmdb-run" aria-labelledby="trakt-run-title">
      <div className="tmdb-run-head">
        <h3 id="trakt-run-title">
          {run.automatic ? t('traktsync.runAutomatic') : t('traktsync.runTitle')}
        </h3>
        <span className="chip">{t(('tmdb.state.' + run.status) as MessageKey)}</span>
      </div>
      {run.status === 'PREPARING' ? (
        <p role="status">{t('traktsync.preparing')}</p>
      ) : (
        active && (
          <p className="muted small" role="status">
            {t('tmdb.progress', { done: run.processed, total: run.total })}
          </p>
        )
      )}
      {active && (
        <ProgressBar
          label={t('traktsync.running')}
          {...(run.status === 'RUNNING' ? { value: run.processed, max: run.total } : {})}
        />
      )}
      {run.status !== 'PREPARING' && (
        <dl className="tmdb-summary">
          {counts.map(([key, value]) => (
            <div key={key}>
              <dt>{t(key)}</dt>
              <dd>{f.number(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {run.status !== 'PREPARING' && (
        <p className="muted small">
          {t('tmdb.unchanged', { count: run.summary.unchanged })}
          {run.summary.skipped > 0 && (
            <> · {t('hardcover.skipped', { count: run.summary.skipped })}</>
          )}
          {run.summary.historyInexact > 0 && (
            <> · {t('traktsync.inexact', { count: run.summary.historyInexact })}</>
          )}
        </p>
      )}
      {run.status !== 'PREPARING' && <ExtrasCounts extras={run.summary.extras} name="Trakt" />}
      {run.transferId && (
        <p className="field-hint">
          <Link href="/settings?section=data" className="text-link">
            {t('traktsync.transferLink')}
          </Link>
        </p>
      )}
      {run.error && (
        <p className={run.status === 'PARTIAL' ? 'notice small' : 'form-error'} role="alert">
          {run.error}
        </p>
      )}
      {run.status === 'PREVIEW' && (
        <p className="field-hint">{dirty ? t('tmdb.planChanged') : t('traktsync.previewHint')}</p>
      )}
      {run.status === 'PREVIEW' && run.summary.conflicts > 0 && (
        <SyncConflicts
          provider="Trakt"
          runId={run.id}
          disabled={busy || dirty || needsReauth}
          choices={choices}
          onChange={setChoices}
        />
      )}
      {run.samples.length > 0 && (
        <details className="tmdb-samples">
          <summary>{t('tmdb.sampleTitle')}</summary>
          <ul>
            {run.samples.map((sample, index) => (
              <li key={`${sample.type}:${sample.title}:${index}`}>
                <strong>{sample.title}</strong>
                <span className="muted small">
                  {[...new Set([...sample.fields, ...sample.conflicts])]
                    .map((field) => t(fieldKeys[field] ?? 'traktsync.ratings'))
                    .join(' · ')}
                </span>
                <span className="small">
                  <b>Taleshelf:</b> {stateText(sample.local)}
                  {!sample.conflicts.length && <> → {stateText(sample.nextLocal)}</>}
                </span>
                <span className="small">
                  <b>Trakt:</b> {stateText(sample.remote)}
                  {!sample.conflicts.length && <> → {stateText(sample.nextRemote)}</>}
                </span>
                {sample.conflicts.length > 0 && (
                  <span className="form-error small">{t('traktsync.conflictSkipped')}</span>
                )}
                {sample.reason && reasonKeys[sample.reason] && (
                  <span className="field-hint">{t(reasonKeys[sample.reason]!)}</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="button-row">
        {run.status === 'PREVIEW' && (
          <Button
            disabled={busy || dirty || needsReauth || incomplete}
            onClick={() =>
              action(
                'sync',
                choices.map(({ taskId, fields }) => ({ taskId, fields })),
              )
            }
          >
            <RefreshCw size={15} aria-hidden="true" />
            {t('traktsync.execute')}
          </Button>
        )}
        {run.status === 'FAILED' && (
          <Button
            variant="secondary"
            disabled={busy || dirty || needsReauth}
            onClick={() => action('retry')}
          >
            {t('traktsync.resume')}
          </Button>
        )}
        {(active || run.status === 'PREVIEW') && (
          <Button variant="danger" disabled={busy} onClick={() => action('cancel')}>
            <X size={15} aria-hidden="true" />
            {t('tmdb.cancel')}
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * Trakt account: an adjustable sync (directions per data kind, conflict rules, schedule) right
 * in the card, plus a one-time full import of everything else as a reviewable transfer.
 */
export function TraktSettingsSection() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const cache = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['trakt-connection', session.user?.id],
    queryFn: () => api<TraktConnectionInfo>('/me/trakt'),
    refetchInterval: (query) =>
      query.state.data?.syncing ? 3000 : query.state.data?.connected ? 30000 : false,
  });
  const info = query.data;
  const [draft, setDraft] = useState<TraktSettings | null>(null);
  const baseline = useRef<string | null>(null);
  useEffect(() => {
    if (!info?.settings) {
      setDraft(null);
      baseline.current = null;
      return;
    }
    const settings = traktSettingsInput.parse(info.settings);
    const previous = baseline.current;
    setDraft((current) => (!current || JSON.stringify(current) === previous ? settings : current));
    baseline.current = JSON.stringify(settings);
  }, [info?.settings]);
  // Synced changes show up everywhere (library, ratings, history).
  useEffect(() => {
    if (info?.lastSyncAt)
      void cache.invalidateQueries({
        predicate: (item) => item.queryKey[0] !== 'trakt-connection',
      });
  }, [info?.lastSyncAt, cache]);
  const returned = useConnectionResult('trakt', 'traktc.result.connected');
  const result = returned.error ? results[returned.error] : undefined;
  const card = useCardCollapse(
    'trakt',
    !!info?.connected,
    !!result ||
      returned.justConnected ||
      !!info?.needsReauth ||
      !!info?.syncing ||
      info?.run?.status === 'PREVIEW',
  );
  const dirty =
    !!draft && !!info?.settings && JSON.stringify(draft) !== JSON.stringify(info.settings);
  useSettingsSave({
    label: 'Trakt',
    dirty,
    blocked: !!busy || !!info?.syncing,
    save: () => action('save'),
    discard: () => info?.settings && setDraft(traktSettingsInput.parse(info.settings)),
  });
  if (query.error)
    return (
      <section className="panel settings-section">
        <p className="form-error">{error(query.error)}</p>
      </section>
    );
  if (!info) return <div className="skeleton skeleton-block" />;
  const set = <K extends keyof TraktSettings>(key: K, value: TraktSettings[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  const off = draft?.mode === 'OFF';
  const disabled = !!busy || info.syncing;
  async function action(
    kind: 'save' | 'preview' | 'sync' | 'cancel' | 'retry' | 'disconnect',
    resolutions?: SyncConflictResolution[],
  ) {
    if (
      kind === 'disconnect' &&
      !(await confirm({ message: t('traktc.disconnectConfirm'), action: t('traktc.disconnect') }))
    )
      return;
    setBusy(kind);
    try {
      const data = await api<TraktConnectionInfo | undefined>(
        kind === 'save' || kind === 'disconnect' ? '/me/trakt' : '/me/trakt/' + kind,
        {
          method: kind === 'save' ? 'PUT' : kind === 'disconnect' ? 'DELETE' : 'POST',
          ...(kind === 'save'
            ? { body: JSON.stringify(draft) }
            : kind === 'sync' || kind === 'cancel' || kind === 'retry'
              ? {
                  body: JSON.stringify({
                    runId: info?.run?.id,
                    resolutions: resolutions?.length ? resolutions : undefined,
                  }),
                }
              : {}),
        },
        session.csrfToken,
      );
      if (data) cache.setQueryData(['trakt-connection', session.user?.id], data);
      else await query.refetch();
      if (kind === 'save') toast(t('hardcover.saved'));
      if (kind === 'disconnect') toast(t('traktc.disconnected'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  async function saveBadge(showBadge: boolean) {
    setBusy('badge');
    try {
      const data = await api<TraktConnectionInfo>(
        '/me/trakt/badge',
        { method: 'PUT', body: JSON.stringify({ showBadge }) },
        session.csrfToken,
      );
      cache.setQueryData(['trakt-connection', session.user?.id], data);
      // The own profile shows the badge right away.
      await cache.invalidateQueries({
        predicate: (item) => item.queryKey[0] !== 'trakt-connection',
      });
      toast(t('hardcover.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  async function fullImport() {
    setBusy('import');
    try {
      await api<DataTransfer>(
        '/me/trakt/import',
        { method: 'POST', body: JSON.stringify({}) },
        session.csrfToken,
      );
      await cache.invalidateQueries({ queryKey: ['trakt-connection'] });
      await cache.invalidateQueries({ queryKey: ['data-transfers'] });
      toast(t('traktc.importStarted'));
      router.push('/settings?section=data');
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  // A stopped sync or an expired preview leaves the card; the last result stays in the account row.
  const run = info.run?.status === 'CANCELLED' ? null : info.run;
  const state = !info.available
    ? 'unavailable'
    : info.needsReauth
      ? 'reauth'
      : info.syncing
        ? 'syncing'
        : info.connected
          ? 'connected'
          : 'disconnected';
  const select = <K extends keyof TraktSettings>(
    key: K,
    label: string,
    values: readonly string[],
    prefix: string,
  ) => (
    <div className="tmdb-select-row">
      <span className="field-label">{label}</span>
      <Select
        label={label}
        value={String(draft?.[key] ?? '')}
        onValueChange={(value) => set(key, value as TraktSettings[K])}
      >
        {values.map((value) => (
          <option key={value} value={value}>
            {t((prefix + value) as MessageKey)}
          </option>
        ))}
      </Select>
    </div>
  );
  return (
    <section
      className="panel settings-section is-stacked hc-card trakt-card"
      aria-labelledby="trakt-title"
    >
      <ConnectionHead
        titleId="trakt-title"
        title={t('traktc.title')}
        intro={t('traktc.intro')}
        collapsed={card.collapsed}
        onToggle={card.toggle}
        bodyId={card.bodyId}
        brand={
          // Official Trakt Logo Mark, unmodified, with clear space (app.trakt.tv/branding).
          <span className="trakt-brand" aria-hidden="true">
            <img src="/brand/trakt-mark.svg" width={40} height={40} alt="" />
          </span>
        }
        status={
          <span className={'hc-status is-' + (state === 'reauth' ? 'unavailable' : state)}>
            {state === 'syncing' && <Loader2 size={12} className="spin" aria-hidden="true" />}
            {t(('traktc.state.' + state) as MessageKey)}
          </span>
        }
      />
      <div className="hc-body" id={card.bodyId} hidden={card.collapsed}>
        {result && (
          <p className="form-error" role="status">
            {t(result)}
          </p>
        )}
        {!info.available ? (
          <p className="notice small">{t('traktc.unavailable')}</p>
        ) : !info.connected ? (
          <div className="hc-connect">
            <p>{t('traktsync.connectIntro')}</p>
            <div className="hc-connect-cta">
              <Button asChild>
                <a href="/api/me/trakt/connect">{t('traktc.connect')}</a>
              </Button>
              <a
                href="https://trakt.tv"
                target="_blank"
                rel="noreferrer"
                className="text-link small"
              >
                trakt.tv <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : (
          <>
            <div className="hc-account">
              <Avatar name={info.username ?? 'Trakt'} size="md" />
              <div className="hc-account-main">
                <p className="hc-account-name">
                  <a
                    href={'https://trakt.tv/users/' + encodeURIComponent(info.username ?? '')}
                    target="_blank"
                    rel="noreferrer"
                  >
                    @{info.username}
                  </a>
                  <TraktBadge tier={info.showBadge && !info.needsReauth ? info.tier : null} />
                </p>
                <p className="muted small">
                  {info.syncing
                    ? t('traktsync.running')
                    : info.lastSyncAt
                      ? t('traktsync.lastSync', {
                          date: f.relative(info.lastSyncAt),
                          status: t(
                            ('traktsync.status.' + (info.lastSyncStatus ?? 'OK')) as MessageKey,
                          ),
                        })
                      : t('traktsync.never')}
                  {info.nextSyncAt && !info.syncing && !off && (
                    <> · {t('hardcover.nextSync', { date: f.dateTime(info.nextSyncAt) ?? '' })}</>
                  )}
                </p>
              </div>
              <Button
                variant={info.lastSyncAt ? 'secondary' : 'primary'}
                size="sm"
                disabled={disabled || dirty || off || info.needsReauth}
                onClick={() => void action('preview')}
              >
                {busy === 'preview' ? (
                  <Loader2 size={14} className="spin" aria-hidden="true" />
                ) : (
                  <ScanEye size={14} aria-hidden="true" />
                )}
                {t('tmdb.preview')}
              </Button>
            </div>
            {dirty && <p className="field-hint">{t('connections.saveFirst')}</p>}
            {info.needsReauth ? (
              <div className="trakt-reauth">
                <p className="form-error" role="alert">
                  {t('traktsync.reauth')}
                </p>
                <Button variant="secondary" size="sm" asChild>
                  <a href="/api/me/trakt/connect">{t('traktsync.reconnect')}</a>
                </Button>
              </div>
            ) : (
              info.lastError && !run && <p className="notice small">{info.lastError}</p>
            )}
            {!info.lastSyncAt && !run && <p className="field-hint">{t('traktsync.firstHint')}</p>}
            {run && (
              <RunPanel
                key={run.id}
                run={run}
                busy={!!busy}
                dirty={dirty}
                needsReauth={info.needsReauth}
                action={(kind, resolutions) => void action(kind, resolutions)}
              />
            )}
            {draft && (
              <form
                className="hc-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void action('save');
                }}
              >
                <ModeCards
                  name="trakt-mode"
                  value={draft.mode}
                  disabled={disabled}
                  onChange={(mode) => set('mode', mode)}
                  title={(mode) => t(('traktsync.mode.' + mode) as MessageKey)}
                  hint={(mode) =>
                    t(('connections.modeHint.' + mode) as MessageKey, { name: 'Trakt' })
                  }
                >
                  <p className="field-hint">{t('traktsync.modeHint')}</p>
                </ModeCards>
                <ScheduleFields
                  name="trakt-schedule"
                  schedule={draft.schedule}
                  interval={draft.intervalHours}
                  disabled={disabled || off}
                  onSchedule={(value) => set('schedule', value)}
                  onInterval={(value) => set('intervalHours', value)}
                  manualHint={t('connections.scheduleHint.MANUAL')}
                  hint={t('traktsync.scheduleHint')}
                />
                <fieldset className="hc-group" disabled={disabled || off}>
                  <legend>{t('hardcover.what')}</legend>
                  <div className="tmdb-fields">
                    {kinds.map(([enabled, dir, label, hint]) => (
                      <SyncKind
                        key={enabled}
                        label={t(label)}
                        hint={hint ? t(hint) : undefined}
                        checked={draft[enabled]}
                        onChange={(value) => set(enabled, value)}
                        direction={draft[dir]}
                        onDirection={(value) => set(dir, value)}
                        directions={directions.map((value) => ({
                          value,
                          label: t(('traktsync.direction.' + value) as MessageKey),
                        }))}
                      />
                    ))}
                  </div>
                </fieldset>
                <fieldset className="hc-group" disabled={disabled || off}>
                  <legend>{t('traktsync.rules')}</legend>
                  {select(
                    'initialPolicy',
                    t('tmdb.initial'),
                    ['MERGE', 'TALESHELF', 'TRAKT'],
                    'traktsync.initial.',
                  )}
                  {select(
                    'conflictPolicy',
                    t('tmdb.conflict'),
                    ['SKIP', 'TALESHELF', 'TRAKT'],
                    'traktsync.conflict.',
                  )}
                  <p className="field-hint">{t('traktsync.rulesHint')}</p>
                  <div className="hc-switches">
                    <Toggle
                      label={t('tmdb.syncRemovals')}
                      hint={t('traktsync.removalsHint')}
                      checked={draft.syncRemovals}
                      onChange={(value) => set('syncRemovals', value)}
                    />
                  </div>
                </fieldset>
                <fieldset className="hc-group" disabled={!!busy}>
                  <legend>{t('hardcover.badgeTitle')}</legend>
                  <div className="hc-badge-box">
                    <Toggle
                      label={t('trakt.showBadge')}
                      hint={t('trakt.badgeHint')}
                      checked={info.showBadge}
                      onChange={(value) => void saveBadge(value)}
                    />
                    <ul className="hc-tiers" aria-label={t('hardcover.tiersTitle')}>
                      {traktTiers.map((tier) => (
                        <li key={tier} className={tier === info.tier ? 'is-current' : undefined}>
                          <TraktBadge tier={tier} plain />
                          <span className="muted small">
                            {t(('trakt.tierHint.' + tier) as MessageKey)}
                          </span>
                          {tier === info.tier && (
                            <span className="hc-tier-you">
                              {info.showBadge
                                ? t('hardcover.tierYours')
                                : t('hardcover.tierHidden')}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                </fieldset>
                <ConnectionActions
                  disconnectLabel={t('traktc.disconnect')}
                  onDisconnect={() => void action('disconnect')}
                  dirty={dirty}
                  disabled={disabled}
                />
              </form>
            )}
            <section className="tmdb-overview" aria-labelledby="trakt-more-title">
              <div className="tmdb-run-head">
                <h3 id="trakt-more-title">{t('traktsync.moreTitle')}</h3>
              </div>
              <p className="field-hint">{t('traktsync.moreHint')}</p>
              <p className="muted small">
                {info.lastImportAt
                  ? t('traktc.lastImport', { date: f.relative(info.lastImportAt) })
                  : t('traktc.never')}
                {info.lastTransferId && (
                  <>
                    {' · '}
                    <Link href="/settings?section=data" className="text-link">
                      {t('traktc.openPreview')}
                    </Link>
                  </>
                )}
              </p>
              <div className="settings-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!!busy || info.needsReauth}
                  onClick={() => void fullImport()}
                >
                  {busy === 'import' ? (
                    <Loader2 size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <ArrowDownToLine size={14} aria-hidden="true" />
                  )}
                  {busy === 'import' ? t('traktc.importing') : t('traktc.import')}
                </Button>
              </div>
            </section>
          </>
        )}
        <p className="field-hint trakt-disclaimer">{t('traktc.disclaimer')}</p>
      </div>
    </section>
  );
}
