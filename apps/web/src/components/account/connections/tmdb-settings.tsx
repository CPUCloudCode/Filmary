'use client';
import type { SyncConflictResolution } from '@taleshelf/contracts';
import { SyncConflicts, type ConflictChoice } from './sync-conflicts';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ExternalLink, Loader2, RefreshCw, ScanEye, X } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import {
  tmdbSettingsInput,
  type TmdbConnectionInfo,
  type TmdbSettings,
  type TmdbRunInfo,
  type TmdbOverview,
  type DataTransfer,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../../i18n';
import { useSession } from '../../shell/providers';
import { useToast } from '../../shared/feedback/toast';
import { useSettingsSave } from '../settings-save';
import { ProgressBar } from '../../shared/feedback/progress-bar';
import { useConfirm } from '../../shared/feedback/confirm';
import { TmdbBadge } from '../../shared/media/service-badge';
import { Avatar } from '../../shared/media/media';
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

const results = ['connected', 'denied', 'expired', 'failed', 'taken', 'busy'];
const listResults = ['denied', 'expired', 'failed', 'busy', 'mismatch'];
const fieldKeys = {
  rating: 'tmdb.ratings',
  favorite: 'tmdb.favorites',
  watchlist: 'tmdb.watchlist',
  review: 'tmdb.reviews',
} as const;
const reasonKeys: Record<string, MessageKey> = {
  CHANGED_AFTER_PREVIEW: 'tmdb.reason.stale',
  REVIEW_EDITED: 'tmdb.reason.review',
  REVIEW_LENGTH: 'tmdb.reason.length',
  RETRY_REQUIRED: 'tmdb.reason.retry',
};
function RunPanel({
  run,
  dirty,
  busy,
  needsReauth,
  action,
}: {
  run: TmdbRunInfo;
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
  // Which data kinds move in which direction, and what TMDB itself holds (older runs lack both).
  const { byField, remote } = run.summary;
  const flowFields = byField
    ? (['rating', 'favorite', 'watchlist'] as const).filter(
        (field) => byField[field].push + byField[field].pull > 0,
      )
    : [];
  const remoteEmpty = !!remote && remote.rating + remote.favorite + remote.watchlist === 0;
  const stateText = (value: TmdbRunInfo['samples'][number]['local']) =>
    [
      `${t('tmdb.ratings')}: ${value.rating === null ? t('tmdb.none') : f.number(value.rating)}`,
      ...(value.favorite ? [t('tmdb.favorites')] : []),
      ...(value.watchlist ? [t('tmdb.watchlist')] : []),
    ].join(' · ');
  return (
    <section className="tmdb-run" aria-labelledby="tmdb-preview-title">
      <div className="tmdb-run-head">
        <h3 id="tmdb-preview-title">{t('tmdb.previewTitle')}</h3>
        <span className="chip">{t(('tmdb.state.' + run.status) as MessageKey)}</span>
      </div>
      {run.status === 'PREPARING' ? (
        <p role="status">{t('tmdb.preparing', { total: run.total })}</p>
      ) : (
        <p className="muted small" role="status">
          {t('tmdb.progress', { done: run.processed, total: run.total })}
        </p>
      )}
      {active && (
        <ProgressBar
          label={t('tmdb.progress', { done: run.processed, total: run.total })}
          {...(run.status === 'RUNNING' ? { value: run.processed, max: run.total } : {})}
        />
      )}
      <dl className="tmdb-summary">
        {(
          [
            ['tmdb.count.imported', run.summary.imported, 'imported'],
            ['tmdb.count.updated', run.summary.updated, 'updated'],
            ['tmdb.count.pushed', run.summary.pushed, 'pushed'],
            ['tmdb.conflicts', run.summary.conflicts, null],
            ['tmdb.removals', run.summary.removals, null],
            ['tmdb.reviews', run.summary.reviews, null],
          ] as const
        ).map(([key, value, split]) => (
          <div key={key}>
            <dt>{t(key)}</dt>
            <dd>{f.number(value)}</dd>
            {split && value > 0 && run.summary.byType && (
              <dd className="tmdb-split">
                <span>
                  {t('tmdb.count.movies', { count: f.number(run.summary.byType.MOVIE[split]) })}
                </span>{' '}
                ·{' '}
                <span>
                  {t('tmdb.count.shows', { count: f.number(run.summary.byType.TV[split]) })}
                </span>
              </dd>
            )}
          </div>
        ))}
      </dl>
      {(byField || remote) && (
        <div className="tmdb-flow">
          {remote && (
            <p className="small">
              {t('tmdb.remoteFound', {
                ratings: f.number(remote.rating),
                favorites: f.number(remote.favorite),
                watchlist: f.number(remote.watchlist),
              })}
            </p>
          )}
          {byField && flowFields.length > 0 && (
            <dl aria-label={t('tmdb.flowTitle')}>
              {flowFields.map((field) => (
                <div key={field}>
                  <dt>{t(`tmdb.flow.${field}`)}</dt>
                  <dd>
                    {t('tmdb.flowCounts', {
                      push: f.number(byField[field].push),
                      pull: f.number(byField[field].pull),
                    })}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {remoteEmpty && run.status === 'PREVIEW' && run.summary.pushed > 0 && (
            <p className="field-hint">{t('tmdb.remoteEmpty')}</p>
          )}
        </div>
      )}
      <p className="muted small">
        {t('tmdb.unchanged', { count: run.summary.unchanged })}
        {run.summary.skipped > 0 && (
          <> · {t('hardcover.skipped', { count: run.summary.skipped })}</>
        )}
        {run.summary.unchanged > 0 && <>. {t('tmdb.unchangedHint')}</>}
      </p>
      {run.status !== 'PREPARING' && <ExtrasCounts extras={run.summary.extras} name="TMDB" />}
      {run.error && (
        <p className="form-error" role="alert">
          {run.error}
        </p>
      )}
      {run.status === 'PREVIEW' && (
        <p className="field-hint">{dirty ? t('tmdb.planChanged') : t('tmdb.previewHint')}</p>
      )}
      {run.status === 'PREVIEW' && run.summary.conflicts > 0 && (
        <SyncConflicts
          provider="TMDB"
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
                    .map((field) => t(fieldKeys[field as keyof typeof fieldKeys] ?? 'tmdb.ratings'))
                    .join(' · ')}
                </span>
                <span className="small">
                  <b>{t('tmdb.local')}:</b> {stateText(sample.local)}
                  {!sample.conflicts.length && <> → {stateText(sample.nextLocal)}</>}
                </span>
                <span className="small">
                  <b>{t('tmdb.remote')}:</b> {stateText(sample.remote)}
                  {!sample.conflicts.length && <> → {stateText(sample.nextRemote)}</>}
                </span>
                {sample.conflicts.length > 0 && (
                  <span className="form-error small">{t('tmdb.conflict.SKIP')}</span>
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
            <RefreshCw size={15} />
            {t('tmdb.execute')}
          </Button>
        )}
        {(run.status === 'FAILED' || (run.status === 'PARTIAL' && run.failed > 0)) && (
          <Button
            variant="secondary"
            disabled={busy || dirty || needsReauth}
            onClick={() => action('retry')}
          >
            {t('tmdb.retry')}
          </Button>
        )}
        {(active || run.status === 'PREVIEW') && (
          <Button variant="danger" disabled={busy} onClick={() => action('cancel')}>
            <X size={15} aria-hidden="true" />
            {t('tmdb.cancel')}
          </Button>
        )}
      </div>
      {active && <p className="field-hint">{t('tmdb.cancelHint')}</p>}
    </section>
  );
}

/** Per data type: totals on TMDB and in Taleshelf, plus the reviewable import of the rest. */
function OverviewPanel({ disabled }: { disabled: boolean }) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const cache = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const overview = useQuery({
    queryKey: ['tmdb-overview', session.user?.id],
    queryFn: () => api<TmdbOverview>('/tmdb/overview'),
    enabled,
  });
  async function fetchExtras() {
    setBusy(true);
    try {
      await api<DataTransfer>(
        '/tmdb/extras',
        { method: 'POST', body: JSON.stringify({}) },
        session.csrfToken,
      );
      await cache.invalidateQueries({ queryKey: ['data-transfers'] });
      toast(t('tmdb.extrasStarted'));
      router.push('/settings?section=data');
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="tmdb-overview" aria-labelledby="tmdb-overview-title">
      <div className="tmdb-run-head">
        <h3 id="tmdb-overview-title">{t('tmdb.overview')}</h3>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || overview.isFetching}
          onClick={() => (enabled ? void overview.refetch() : setEnabled(true))}
        >
          {overview.isFetching ? (
            <Loader2 size={14} className="spin" aria-hidden="true" />
          ) : (
            <RefreshCw size={14} aria-hidden="true" />
          )}
          {t('tmdb.overview.refresh')}
        </Button>
      </div>
      {overview.error && <p className="form-error">{error(overview.error)}</p>}
      {overview.data && (
        <>
          <div className="tmdb-overview-scroll">
            <table className="tmdb-overview-table">
              <thead>
                <tr>
                  <th scope="col">{t('tmdb.overview.kind')}</th>
                  <th scope="col">TMDB</th>
                  <th scope="col">Taleshelf</th>
                  <th scope="col">{t('tmdb.overview.direction')}</th>
                </tr>
              </thead>
              <tbody>
                {overview.data.items.map((item) => (
                  <tr key={item.kind}>
                    <th scope="row">{t(('tmdb.kind.' + item.kind) as MessageKey)}</th>
                    <td>{f.number(item.tmdb)}</td>
                    <td>{f.number(item.taleshelf)}</td>
                    <td>{t(('tmdb.dir.' + item.direction) as MessageKey)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            {t('tmdb.overview.checked', { date: f.relative(overview.data.checkedAt) })}
          </p>
        </>
      )}
      <p className="field-hint">{t('tmdb.extrasHint')}</p>
      <div className="settings-actions">
        <Button variant="secondary" disabled={disabled || busy} onClick={() => void fetchExtras()}>
          {busy ? (
            <Loader2 size={14} className="spin" aria-hidden="true" />
          ) : (
            <ArrowDownToLine size={14} aria-hidden="true" />
          )}
          {t('tmdb.extras')}
        </Button>
      </div>
    </section>
  );
}

export function TmdbSettingsSection() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ['tmdb-connection'],
    queryFn: () => api<TmdbConnectionInfo>('/tmdb'),
    refetchInterval: (query) =>
      query.state.data?.syncing ? 3000 : query.state.data?.connected ? 30000 : false,
  });
  const info = query.data;
  const [draft, setDraft] = useState<TmdbSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const baseline = useRef<string | null>(null);
  useEffect(() => {
    if (!info?.settings) {
      setDraft(null);
      baseline.current = null;
      return;
    }
    const settings = tmdbSettingsInput.parse(info.settings);
    const previous = baseline.current;
    setDraft((current) => (!current || JSON.stringify(current) === previous ? settings : current));
    baseline.current = JSON.stringify(settings);
  }, [info?.settings]);
  useEffect(() => {
    if (info?.lastSyncAt)
      void cache.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== 'tmdb-connection',
      });
  }, [info?.lastSyncAt, cache]);
  const returned = useConnectionResult('tmdb', 'tmdb.result.connected');
  const result = returned.error;
  const listsReturned = useConnectionResult('tmdbLists', 'tmdblists.result.connected');
  const listResult = listsReturned.error;
  const card = useCardCollapse(
    'tmdb',
    !!info?.connected,
    !!result ||
      !!listResult ||
      returned.justConnected ||
      listsReturned.justConnected ||
      !!info?.needsReauth ||
      !!info?.syncing ||
      info?.run?.status === 'PREVIEW',
  );
  const dirty =
    !!draft && !!info?.settings && JSON.stringify(draft) !== JSON.stringify(info.settings);
  useSettingsSave({
    label: 'TMDB',
    dirty,
    blocked: busy || !!info?.syncing,
    save: () => action('save'),
    discard: () => info?.settings && setDraft(tmdbSettingsInput.parse(info.settings)),
  });
  const set = <K extends keyof TmdbSettings>(key: K, value: TmdbSettings[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  async function saveBadge(value: boolean) {
    setBusy(true);
    try {
      const data = await api<TmdbConnectionInfo>(
        '/tmdb/badge',
        { method: 'PUT', body: JSON.stringify({ showBadge: value }) },
        session.csrfToken,
      );
      setDraft((current) => (current ? { ...current, showBadge: value } : current));
      cache.setQueryData(['tmdb-connection'], data);
      await cache.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== 'tmdb-connection',
      });
      toast(t('hardcover.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  /** TMDB v4 list approval: saves pending changes first, the approval page leaves the app. */
  async function lists(kind: 'approve' | 'revoke') {
    if (
      kind === 'revoke' &&
      !(await confirm({ message: t('tmdblists.revokeConfirm'), action: t('tmdblists.revoke') }))
    )
      return;
    setBusy(true);
    try {
      if (kind === 'revoke') {
        const data = await api<TmdbConnectionInfo>(
          '/tmdb/lists',
          { method: 'DELETE' },
          session.csrfToken,
        );
        cache.setQueryData(['tmdb-connection'], data);
        toast(t('tmdblists.revoked'));
        return;
      }
      if (dirty && draft)
        cache.setQueryData(
          ['tmdb-connection'],
          await api<TmdbConnectionInfo>(
            '/tmdb',
            { method: 'PUT', body: JSON.stringify(draft) },
            session.csrfToken,
          ),
        );
      const result = await api<{ url: string }>(
        '/tmdb/lists/connect',
        { method: 'POST' },
        session.csrfToken,
      );
      window.location.assign(result.url);
      return;
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function action(
    kind: 'connect' | 'disconnect' | 'save' | 'preview' | 'sync' | 'cancel' | 'retry',
    resolutions?: SyncConflictResolution[],
  ) {
    if (
      kind === 'disconnect' &&
      !(await confirm({ message: t('tmdb.disconnectConfirm'), action: t('tmdb.disconnect') }))
    )
      return;
    setBusy(true);
    try {
      if (kind === 'connect') {
        const result = await api<{ url: string }>(
          '/tmdb/connect',
          { method: 'POST' },
          session.csrfToken,
        );
        window.location.assign(result.url);
        return;
      }
      const runAction = kind === 'sync' || kind === 'cancel' || kind === 'retry';
      const data = await api<TmdbConnectionInfo | undefined>(
        kind === 'disconnect' || kind === 'save' ? '/tmdb' : '/tmdb/' + kind,
        {
          method: kind === 'save' ? 'PUT' : kind === 'disconnect' ? 'DELETE' : 'POST',
          ...(kind === 'save'
            ? { body: JSON.stringify(draft) }
            : runAction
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
      if (data) cache.setQueryData(['tmdb-connection'], data);
      else await query.refetch();
      if (kind === 'save' || kind === 'disconnect') {
        await cache.invalidateQueries({
          predicate: (query) => query.queryKey[0] !== 'tmdb-connection',
        });
        toast(t(kind === 'save' ? 'hardcover.saved' : 'tmdb.disconnected'));
      }
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  if (query.error)
    return (
      <section className="panel settings-section">
        <p className="form-error" role="alert">
          {error(query.error)}
        </p>
      </section>
    );
  if (!info) return <div className="skeleton skeleton-block" />;
  const disabled = busy || info.syncing;
  // A stopped sync or an expired preview leaves the card; the last result stays in the account row.
  const run = info.run?.status === 'CANCELLED' ? null : info.run;
  const state =
    !info.available || info.needsReauth
      ? 'unavailable'
      : info.syncing
        ? 'syncing'
        : info.connected
          ? 'connected'
          : 'disconnected';
  const select = <K extends keyof TmdbSettings>(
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
        onValueChange={(value) => set(key, value as TmdbSettings[K])}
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
      className="panel settings-section is-stacked hc-card tmdb-card"
      aria-labelledby="tmdb-title"
    >
      <ConnectionHead
        titleId="tmdb-title"
        title="TMDB"
        intro={t('tmdb.intro')}
        collapsed={card.collapsed}
        onToggle={card.toggle}
        bodyId={card.bodyId}
        brand={
          <span className="tmdb-settings-brand" aria-hidden="true">
            <img src="/brand/tmdb.svg" width={92} height={12} alt="" />
          </span>
        }
        status={
          <span className={'hc-status is-' + state}>
            {info.needsReauth ? t('tmdb.reconnect') : t(('hardcover.state.' + state) as MessageKey)}
          </span>
        }
      />
      <div className="hc-body" id={card.bodyId} hidden={card.collapsed}>
        {result && results.includes(result) && (
          <p className="form-error" role="status">
            {t(('tmdb.result.' + result) as MessageKey)}
          </p>
        )}
        {listResult && listResults.includes(listResult) && (
          <p className="form-error" role="status">
            {t(('tmdblists.result.' + listResult) as MessageKey)}
          </p>
        )}
        {!info.available && <p className="notice small">{t('tmdb.unavailable')}</p>}
        {!info.connected ? (
          info.available && (
            <div className="hc-connect">
              <p>{t('tmdb.details')}</p>
              <div className="hc-connect-cta">
                <Button disabled={busy} onClick={() => void action('connect')}>
                  {busy && <Loader2 size={15} className="spin" />}
                  {t('tmdb.connect')}
                </Button>
                <a
                  href="https://www.themoviedb.org"
                  target="_blank"
                  rel="noreferrer"
                  className="text-link small"
                >
                  themoviedb.org <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>
              <p className="field-hint">{t('tmdb.hint')}</p>
            </div>
          )
        ) : (
          <>
            <div className="hc-account">
              <Avatar name={info.username ?? 'TMDB'} size="md" />
              <div className="hc-account-main">
                <p className="hc-account-name">
                  <a
                    href={'https://www.themoviedb.org/u/' + encodeURIComponent(info.username ?? '')}
                    target="_blank"
                    rel="noreferrer"
                  >
                    @{info.username}
                  </a>
                  <TmdbBadge visible={!!draft?.showBadge && !info.needsReauth} />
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
                  {info.nextSyncAt && !info.syncing && draft?.mode !== 'OFF' && (
                    <> · {t('hardcover.nextSync', { date: f.dateTime(info.nextSyncAt) ?? '' })}</>
                  )}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={
                  disabled || dirty || draft?.mode === 'OFF' || !info.available || info.needsReauth
                }
                onClick={() => void action('preview')}
              >
                <ScanEye size={14} />
                {t('tmdb.preview')}
              </Button>
            </div>
            {dirty && <p className="field-hint">{t('connections.saveFirst')}</p>}
            {(info.needsReauth || (info.lastError && !run)) && (
              <div>
                <p className="form-error" role="alert">
                  {info.lastError}
                </p>
                <Button
                  variant="secondary"
                  disabled={disabled || !info.available || !info.needsReauth}
                  onClick={() => void action('connect')}
                >
                  {t('tmdb.reconnect')}
                </Button>
              </div>
            )}
            {run && (
              <RunPanel
                key={run.id}
                run={run}
                busy={busy}
                dirty={dirty}
                needsReauth={info.needsReauth}
                action={(kind, resolutions) => void action(kind, resolutions)}
              />
            )}
            <OverviewPanel disabled={busy || info.needsReauth} />
            {draft && (
              <form
                className="hc-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void action('save');
                }}
              >
                <ModeCards
                  name="tmdb-mode"
                  value={draft.mode}
                  disabled={disabled}
                  onChange={(mode) => set('mode', mode)}
                  title={(mode) =>
                    mode === 'EXPORT'
                      ? t('tmdb.export')
                      : t(('hardcover.mode.' + mode) as MessageKey)
                  }
                  hint={(mode) =>
                    t(('connections.modeHint.' + mode) as MessageKey, { name: 'TMDB' })
                  }
                >
                  <p className="field-hint">{t('tmdb.twoWayHint')}</p>
                </ModeCards>
                <ScheduleFields
                  name="tmdb-schedule"
                  schedule={draft.schedule}
                  interval={draft.intervalHours}
                  disabled={disabled || draft.mode === 'OFF'}
                  onSchedule={(value) => set('schedule', value)}
                  onInterval={(value) => set('intervalHours', value)}
                  manualHint={t('connections.scheduleHint.MANUAL')}
                  hint={t('tmdb.scheduleHint')}
                />
                <fieldset className="hc-group" disabled={disabled || draft.mode === 'OFF'}>
                  <legend>{t('hardcover.what')}</legend>
                  <div className="tmdb-fields">
                    {(
                      [
                        ['syncRatings', 'ratingsDirection', 'tmdb.ratings', null],
                        ['syncFavorites', 'favoritesDirection', 'tmdb.favorites', null],
                        ['syncWatchlist', 'watchlistDirection', 'tmdb.watchlist', null],
                        [
                          'syncEpisodeRatings',
                          'episodeRatingsDirection',
                          'syncextras.episodeRatings',
                          'syncextras.episodeRatingsHint',
                        ],
                        ['syncLists', 'listsDirection', 'syncextras.lists', 'syncextras.listsHint'],
                      ] as const
                    ).map(([enabled, dir, label, hint]) => (
                      <SyncKind
                        key={enabled}
                        label={t(label)}
                        hint={hint ? t(hint) : undefined}
                        checked={draft[enabled]}
                        onChange={(value) => set(enabled, value)}
                        direction={draft[dir]}
                        onDirection={(value) => set(dir, value)}
                        directions={(['INHERIT', 'IMPORT', 'EXPORT', 'TWO_WAY'] as const).map(
                          (value) => ({
                            value,
                            label: t(('tmdb.direction.' + value) as MessageKey),
                          }),
                        )}
                      />
                    ))}
                  </div>
                </fieldset>
                {(draft.syncLists || info.listAccess) && (
                  <div className="tmdb-list-access">
                    {info.listAccess ? (
                      <>
                        <span className="chip">{t('tmdblists.granted')}</span>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={disabled}
                          onClick={() => void lists('revoke')}
                        >
                          {t('tmdblists.revoke')}
                        </Button>
                      </>
                    ) : (
                      <>
                        <p className="field-hint">{t('tmdblists.needsApproval')}</p>
                        <Button
                          size="sm"
                          disabled={disabled || draft.mode === 'OFF'}
                          onClick={() => void lists('approve')}
                        >
                          <ExternalLink size={14} aria-hidden="true" />
                          {t('tmdblists.approve')}
                        </Button>
                      </>
                    )}
                  </div>
                )}
                <fieldset className="hc-group" disabled={disabled || draft.mode === 'OFF'}>
                  <legend>{t('traktsync.rules')}</legend>
                  {select(
                    'initialPolicy',
                    t('tmdb.initial'),
                    ['MERGE', 'TALESHELF', 'TMDB'],
                    'tmdb.initial.',
                  )}
                  {select(
                    'conflictPolicy',
                    t('tmdb.conflict'),
                    ['SKIP', 'TALESHELF', 'TMDB'],
                    'tmdb.conflict.',
                  )}
                  <p className="field-hint">{t('tmdb.priorityHint')}</p>
                  <div className="hc-switches">
                    <Toggle
                      label={t('tmdb.syncRemovals')}
                      hint={t('tmdb.removalsHint')}
                      checked={draft.syncRemovals}
                      onChange={(value) => set('syncRemovals', value)}
                    />
                  </div>
                </fieldset>
                <fieldset className="hc-group" disabled={disabled || draft.mode === 'OFF'}>
                  <legend>{t('tmdb.reviews')}</legend>
                  <div className="hc-switches">
                    <Toggle
                      label={t('tmdb.importReviews')}
                      hint={t('tmdb.reviewHint')}
                      checked={draft.importReviews}
                      onChange={(value) => set('importReviews', value)}
                    />
                  </div>
                  {draft.importReviews && (
                    <>
                      <div className="tmdb-select-row">
                        <span className="field-label">{t('tmdb.reviewLanguage')}</span>
                        <Select
                          label={t('tmdb.reviewLanguage')}
                          value={draft.reviewLanguage}
                          onValueChange={(value) =>
                            set('reviewLanguage', value as TmdbSettings['reviewLanguage'])
                          }
                        >
                          {(
                            [
                              ['de-DE', 'Deutsch'],
                              ['en-US', 'English'],
                              ['fr-FR', 'Français'],
                              ['es-ES', 'Español'],
                              ['it-IT', 'Italiano'],
                            ] as const
                          ).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="hc-switches">
                        <Toggle
                          label={t('tmdb.updateReviewDrafts')}
                          checked={draft.updateReviewDrafts}
                          onChange={(value) => set('updateReviewDrafts', value)}
                        />
                      </div>
                    </>
                  )}
                </fieldset>
                <fieldset className="hc-group" disabled={busy}>
                  <legend>{t('hardcover.badgeTitle')}</legend>
                  <div className="hc-switches">
                    <Toggle
                      label={t('tmdb.showBadge')}
                      hint={t('tmdb.badgeHint')}
                      checked={draft.showBadge}
                      onChange={(value) => void saveBadge(value)}
                    />
                  </div>
                </fieldset>
                <p className="field-hint">{t('tmdb.details')}</p>
                <p className="field-hint">{t('tmdb.statusHint')}</p>
                <ConnectionActions
                  disconnectLabel={t('tmdb.disconnect')}
                  onDisconnect={() => void action('disconnect')}
                  dirty={dirty}
                  disabled={disabled}
                />
              </form>
            )}
          </>
        )}
      </div>
    </section>
  );
}
