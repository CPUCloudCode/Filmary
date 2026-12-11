'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Upload, LoaderCircle } from 'lucide-react';
import { Button, Select } from '@filmary/ui';
import {
  archiveAreas,
  exportFormat,
  exportFormatSections,
  type ArchiveArea,
  type ExportOptions,
  type ExportSection,
} from '@filmary/contracts';
import type {
  DataTransfer,
  ImportPreviewRow,
  TransferExtra,
  TransferOptions,
  TransferState,
} from '@filmary/contracts';
import { api, ApiError } from '@filmary/ui/api';
import { useSession } from '../shell/providers';
import { useI18n, type MessageKey } from '../../i18n';
import { ImportFileInput } from '../shared/forms/import-file-input';
import { VisibilityPicker } from '../shared/forms/fields';
import { useScore } from '../../lib/score';

const running = ['QUEUED', 'MATCHING', 'IMPORTING', 'UNDOING'];
const fields = [
  'ignore',
  'title',
  'year',
  'type',
  'tmdbId',
  'imdbId',
  'status',
  'rating',
  'watchedAt',
  'notes',
  'review',
  'favorite',
  'list',
  'season',
  'episode',
] as const;

function ExportForm({
  disabled,
  onExport,
}: {
  disabled: boolean;
  onExport: (options: ExportOptions) => void;
}) {
  const { t } = useI18n();
  const [format, setFormat] = useState<ExportOptions['format']>('archive');
  const [selections, setSelections] = useState<
    Partial<Record<ExportOptions['format'], ExportSection[]>>
  >({});
  const available: readonly ExportSection[] = exportFormatSections[format];
  const selected = selections[format] ?? available;
  const setSelected = (sections: ExportSection[]) =>
    setSelections((previous) => ({ ...previous, [format]: sections }));

  return (
    <div className="transfer-export">
      <h3>{t('transfer.exportTitle')}</h3>
      <label className="transfer-export-format">
        {t('transfer.exportFormat')}
        <Select
          label={t('transfer.exportFormat')}
          value={format}
          disabled={disabled}
          onValueChange={(value) => setFormat(exportFormat.parse(value))}
        >
          {exportFormat.options.map((value) => (
            <option key={value} value={value}>
              {t(`transfer.format.${value}`)}
            </option>
          ))}
        </Select>
      </label>
      <p className="small muted">{t(`transfer.hint.${format}`)}</p>
      <fieldset disabled={disabled} className="transfer-export-sections">
        <legend>{t('transfer.exportSections')}</legend>
        {available.length > 1 && (
          <div className="transfer-export-selection">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setSelected(selected.length === available.length ? [] : [...available])
              }
            >
              {t(
                selected.length === available.length ? 'transfer.exportNone' : 'transfer.exportAll',
              )}
            </Button>
          </div>
        )}
        <div className="transfer-export-choices">
          {available.map((section) => (
            <label key={section}>
              <input
                type="checkbox"
                checked={selected.includes(section)}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, section]
                      : selected.filter((item) => item !== section),
                  )
                }
              />
              <span>
                {format === 'letterboxd' && section === 'lists'
                  ? t('transfer.letterboxdLists')
                  : t(`transfer.section.${section}`)}
                {format === 'archive' && (
                  <small className="muted">{t(`transfer.description.${section}`)}</small>
                )}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <Button
        variant="secondary"
        disabled={disabled || selected.length === 0}
        onClick={() => onExport({ format, sections: [...selected] })}
      >
        <Download size={16} />
        {t('transfer.export')}
      </Button>
    </div>
  );
}

const fileHints = {
  letterboxd: 'transfer.fileHintLetterboxd',
  spreadsheet: 'transfer.fileHintSpreadsheet',
  trakt: 'transfer.fileHintTrakt',
  filmary: 'transfer.fileHintFilmary',
} as const satisfies Record<TransferOptions['source'], MessageKey>;

export function DataTransfersSection() {
  const { session } = useSession();
  const { t, error: describe, f } = useI18n();
  const client = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<TransferOptions['source']>('letterboxd');
  const [scale, setScale] = useState<TransferOptions['ratingScale']>('10');
  const [defaultStatus, setDefaultStatus] = useState<TransferOptions['defaultStatus']>('COMPLETED');
  const [visibility, setVisibility] = useState<TransferOptions['visibility']>('PRIVATE');
  const [mergePolicy, setMergePolicy] = useState<TransferOptions['mergePolicy']>('KEEP');
  const [mapping, setMapping] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [reviewOnly, setReviewOnly] = useState(true);
  const [skipUnresolved, setSkipUnresolved] = useState(false);
  const [areas, setAreas] = useState<ArchiveArea[]>([...archiveAreas]);
  const requestedExport = useRef<string | null>(null);
  const jobHeading = useRef<HTMLHeadingElement>(null);
  const transfers = useQuery({
    queryKey: ['data-transfers', session.user?.id],
    queryFn: () => api<{ items: DataTransfer[] }>('/me/transfers'),
    refetchInterval: (q) =>
      q.state.data?.items.some((j) => running.includes(j.status)) ? 3000 : 10000,
  });
  const items = transfers.data?.items ?? [];
  const active = items.find((j) => running.includes(j.status) || j.status === 'PREVIEW');
  const job = items.find((j) => j.id === selected) ?? active ?? items[0];
  const rows = useQuery({
    queryKey: ['transfer-rows', job?.id, page, reviewOnly, job?.status, job?.summary.processed],
    enabled: !!job && job.kind === 'IMPORT' && !running.includes(job.status),
    queryFn: () =>
      api<{ items: ImportPreviewRow[]; total: number }>(
        `/me/transfers/${job!.id}/rows?page=${page}&filter=${reviewOnly ? 'review' : 'all'}`,
      ),
  });
  useEffect(() => {
    setPage(1);
    setSkipUnresolved(false);
    setAreas([...archiveAreas]);
    setVisibility(job?.visibility ?? 'PRIVATE');
    setMergePolicy(job?.mergePolicy ?? 'KEEP');
  }, [job?.id]);
  useEffect(() => {
    if (job?.id && requestedExport.current === job.id) {
      requestedExport.current = null;
      jobHeading.current?.focus();
    }
  }, [job?.id]);
  useEffect(() => {
    if (job?.status === 'COMPLETED' || job?.status === 'UNDONE')
      void client.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== 'data-transfers' && q.queryKey[0] !== 'transfer-rows',
      });
  }, [job?.status, client]);
  const extrasSelected = Object.entries(job?.summary.extras ?? {}).some(
    ([area, counts]) => areas.includes(area as ArchiveArea) && counts.total > 0,
  );
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await client.invalidateQueries({ queryKey: ['data-transfers'] });
      await client.invalidateQueries({ queryKey: ['transfer-rows'] });
    } catch (failure) {
      setError(
        failure instanceof Error && !(failure instanceof ApiError)
          ? failure.message
          : describe(failure),
      );
    } finally {
      setBusy(false);
    }
  }
  const send = (path: string, method = 'POST', body?: unknown) =>
    api(
      '/me/transfers/' + path,
      { method, ...(body ? { body: JSON.stringify(body) } : {}) },
      session.csrfToken,
    );
  async function upload() {
    if (!file) return;
    const columns: TransferOptions['columns'] = {};
    for (const line of mapping.split('\n').filter((s) => s.trim())) {
      const [column, field] = line.split('=').map((s) => s.trim());
      if (!column || !fields.includes(field as (typeof fields)[number]))
        throw new Error(t('transfer.mappingError'));
      columns[column] = field as (typeof fields)[number];
    }
    const options: TransferOptions = {
      source,
      ratingScale: scale,
      defaultStatus,
      columns,
      visibility,
      mergePolicy,
    };
    const created = await api<DataTransfer>(
      '/me/transfers/import?filename=' +
        encodeURIComponent(file.name) +
        '&options=' +
        encodeURIComponent(JSON.stringify(options)),
      { method: 'POST', body: file, headers: { 'content-type': 'application/octet-stream' } },
      session.csrfToken,
    );
    setSelected(created.id);
  }
  const state = (status: TransferState) => t(('transfer.state.' + status) as MessageKey);
  // Transfers created by the account connections carry a readable name instead of a file name.
  const named: Record<string, MessageKey> = {
    'trakt-sync.json.gz': 'transfer.name.traktSync',
    'trakt-account.json.gz': 'transfer.name.traktAccount',
    'tmdb-account.json.gz': 'transfer.name.tmdbAccount',
  };
  const title = (filename: string) => (named[filename] ? t(named[filename]) : filename);
  const visibilityLabel = (value: TransferOptions['visibility']) =>
    t(
      value === 'PRIVATE'
        ? 'privacy.private'
        : value === 'FOLLOWERS'
          ? 'privacy.friends'
          : 'privacy.public',
    );
  const visibilityLocked =
    busy || (!!active && (active.status !== 'PREVIEW' || active.id !== job?.id));
  return (
    <section className="panel settings-section transfer-section" aria-labelledby="data-title">
      <div className="settings-intro">
        <h2 id="data-title">{t('transfer.title')}</h2>
      </div>
      <ExportForm
        disabled={busy || !!active}
        onExport={(options) =>
          void run(async () => {
            const created = await api<DataTransfer>(
              '/me/transfers/export',
              { method: 'POST', body: JSON.stringify(options) },
              session.csrfToken,
            );
            requestedExport.current = created.id;
            setSelected(created.id);
          })
        }
      />
      <h3 className="transfer-import-title">{t('transfer.importTitle')}</h3>
      <div className="transfer-form">
        <label className="transfer-source">
          {t('transfer.source')}
          <Select
            label={t('transfer.source')}
            disabled={busy || !!active}
            value={source}
            onValueChange={(value) => setSource(value as TransferOptions['source'])}
          >
            <option value="letterboxd">Letterboxd</option>
            <option value="trakt">Trakt</option>
            <option value="spreadsheet">{t('transfer.spreadsheet')}</option>
            <option value="filmary">{t('transfer.filmaryArchive')}</option>
          </Select>
        </label>
        {source === 'spreadsheet' && (
          <>
            <label>
              {t('transfer.scale')}
              <Select
                label={t('transfer.scale')}
                disabled={busy || !!active}
                value={scale}
                onValueChange={(value) => setScale(value as TransferOptions['ratingScale'])}
              >
                <option value="5">0–5</option>
                <option value="10">0–10</option>
                <option value="100">0–100</option>
              </Select>
            </label>
            <label>
              {t('transfer.defaultStatus')}
              <Select
                label={t('transfer.defaultStatus')}
                disabled={busy || !!active}
                value={defaultStatus}
                onValueChange={(value) =>
                  setDefaultStatus(value as TransferOptions['defaultStatus'])
                }
              >
                <option value="COMPLETED">{t('status.movieCOMPLETED')}</option>
                <option value="PLANNING">{t('status.PLANNING')}</option>
              </Select>
            </label>
            <details className="transfer-mapping">
              <summary>{t('transfer.mapping')}</summary>
              <p className="muted small">{t('transfer.mappingHint')}</p>
              <textarea
                aria-label={t('transfer.mapping')}
                disabled={busy || !!active}
                value={mapping}
                onChange={(e) => setMapping(e.target.value)}
                placeholder={'Filmtitel=title\nMein Score=rating'}
                rows={4}
              />
              <p className="small muted">{fields.join(', ')}</p>
            </details>
          </>
        )}
      </div>
      {source === 'trakt' && (
        <p className="small muted">
          <Link href="/settings?section=connections" className="text-link">
            {t('traktc.orConnect')}
          </Link>
        </p>
      )}
      <ImportFileInput
        file={file}
        disabled={busy || !!active}
        hint={t(fileHints[source])}
        onChange={(chosen) => {
          setFile(chosen);
          setError('');
          if (chosen && /\.xlsx$/i.test(chosen.name)) setSource('spreadsheet');
          else if (chosen && /^filmary(-export)?\.(zip|json)$/i.test(chosen.name))
            setSource('filmary');
        }}
      />
      <div className="transfer-visibility">
        <span className="field-label">{t('transfer.visibility')}</span>
        <VisibilityPicker
          label={t('transfer.visibility')}
          value={visibility}
          onChange={setVisibility}
          disabled={visibilityLocked}
        />
        <p className="small muted">{t('transfer.visibilityHint')}</p>
      </div>
      <div className="transfer-merge">
        <label>
          {t('transfer.mergePolicy')}
          <Select
            label={t('transfer.mergePolicy')}
            value={mergePolicy}
            onValueChange={(value) => setMergePolicy(value as TransferOptions['mergePolicy'])}
            disabled={visibilityLocked}
          >
            <option value="KEEP">{t('transfer.merge.KEEP')}</option>
            <option value="OVERWRITE">{t('transfer.merge.OVERWRITE')}</option>
          </Select>
        </label>
        <p className="small muted">
          {t(mergePolicy === 'KEEP' ? 'transfer.mergeKeepHint' : 'transfer.mergeOverwriteHint')}
        </p>
        <p className="small muted">{t('transfer.mergeSafety')}</p>
      </div>
      <p className="muted small">{t('transfer.rules')}</p>
      <details className="transfer-format-help">
        <summary>{t('transfer.formatHelp')}</summary>
        <p className="muted small">{t('transfer.formats')}</p>
        <p className="muted small">{t('transfer.formatsMore')}</p>
      </details>
      <div className="settings-actions">
        <Button
          variant="primary"
          disabled={busy || !!active || !file}
          onClick={() => void run(upload)}
        >
          <Upload size={16} />
          {t('transfer.preview')}
        </Button>
      </div>
      {(error || transfers.isError) && (
        <p className="form-error" role="alert">
          {error || describe(transfers.error)}
        </p>
      )}
      {!!items.length && (
        <label className="transfer-history">
          {t('transfer.history')}
          <Select label={t('transfer.history')} value={job?.id ?? ''} onValueChange={setSelected}>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {title(item.filename)} · {state(item.status)}
              </option>
            ))}
          </Select>
        </label>
      )}
      {job && (
        <div className="transfer-job">
          <div className="transfer-job-heading">
            <h3 ref={jobHeading} tabIndex={-1}>
              {title(job.filename)}
            </h3>
            <span role="status">
              {running.includes(job.status) && <LoaderCircle size={15} className="spin" />}
              {state(job.status)}
            </span>
          </div>
          <p className="muted small">
            {t('transfer.expiry', { date: f.date(job.expiresAt) ?? '' })}
          </p>
          {job.kind === 'IMPORT' && (
            <>
              <p className="transfer-visibility-summary">
                {t('transfer.visibilitySummary', {
                  visibility: visibilityLabel(
                    job.status === 'PREVIEW' ? visibility : job.visibility,
                  ),
                })}
              </p>
              <p className="small">
                {t('transfer.mergeSummary', {
                  policy: t(
                    (job.status === 'PREVIEW' ? mergePolicy : job.mergePolicy) === 'OVERWRITE'
                      ? 'transfer.merge.OVERWRITE'
                      : 'transfer.merge.KEEP',
                  ),
                })}
              </p>
              <p aria-live="polite">
                {t('transfer.counts', {
                  total: job.summary.total ?? 0,
                  ready: job.summary.ready ?? 0,
                  review: job.summary.review ?? 0,
                  applied: job.summary.applied ?? 0,
                  skipped: job.summary.skipped ?? 0,
                })}
              </p>
              {running.includes(job.status) && (
                <progress
                  max={Math.max(1, job.summary.total ?? 0)}
                  value={
                    job.status === 'MATCHING'
                      ? (job.summary.processed ?? 0)
                      : (job.summary.applied ?? 0)
                  }
                  aria-label={t('transfer.progress')}
                />
              )}
              {job.summary.extras && (
                <ArchiveExtras
                  job={job}
                  areas={areas}
                  onChange={setAreas}
                  disabled={busy || job.status !== 'PREVIEW'}
                />
              )}
              {!!job.summary.warnings?.length && (
                <details className="transfer-warnings">
                  <summary>
                    {t('transfer.warnings', { count: job.summary.warnings.length })}
                  </summary>
                  <ul>
                    {job.summary.warnings.map((warning, i) => (
                      <li key={i}>{warning}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          {job.error && (
            <p className="form-error" role="alert">
              {job.error}
            </p>
          )}
          {job.status === 'PREVIEW' && (
            <>
              <label className="transfer-checkbox">
                <input
                  type="checkbox"
                  checked={reviewOnly}
                  onChange={(e) => {
                    setReviewOnly(e.target.checked);
                    setPage(1);
                  }}
                />
                {t('transfer.onlyReview')}
              </label>
              {rows.isError && (
                <p className="form-error" role="alert">
                  {describe(rows.error)}
                </p>
              )}
              <div className="transfer-preview">
                {rows.data?.items.map((row) => (
                  <PreviewRow
                    key={row.id}
                    row={row}
                    disabled={busy}
                    resolve={(body) =>
                      void run(() => send(job.id + '/rows/' + row.id, 'PATCH', body))
                    }
                  />
                ))}
              </div>
              {rows.data && rows.data.total > 50 && (
                <div className="settings-actions">
                  <Button
                    variant="secondary"
                    disabled={page === 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    {t('common.back')}
                  </Button>
                  <span>
                    {page} / {Math.ceil(rows.data.total / 50)}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={page * 50 >= rows.data.total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    {t('common.next')}
                  </Button>
                </div>
              )}
              {job.summary.review > 0 && (
                <label className="transfer-checkbox">
                  <input
                    type="checkbox"
                    checked={skipUnresolved}
                    onChange={(e) => setSkipUnresolved(e.target.checked)}
                  />
                  {t('transfer.skipUnresolved', { count: job.summary.review })}
                </label>
              )}
              <p className="small muted">{t('transfer.confirmHint')}</p>
              <Button
                disabled={
                  busy ||
                  (!job.summary.ready && !extrasSelected) ||
                  (job.summary.review > 0 && !skipUnresolved)
                }
                onClick={() =>
                  void run(() =>
                    send(job.id + '/confirm', 'POST', {
                      skipUnresolved,
                      visibility,
                      mergePolicy,
                      ...(job.summary.extras ? { areas } : {}),
                    }),
                  )
                }
              >
                {job.summary.ready
                  ? t('transfer.confirm', { count: job.summary.ready })
                  : t('transfer.archive.confirmOnly')}
              </Button>
            </>
          )}
          <div className="settings-actions">
            {job.kind === 'EXPORT' && job.status === 'COMPLETED' && (
              <Button asChild variant="secondary">
                <a href={'/api/me/transfers/' + job.id + '/download'}>
                  <Download size={16} />
                  {t('transfer.download')}
                </a>
              </Button>
            )}
            {['QUEUED', 'MATCHING', 'PREVIEW', 'IMPORTING', 'FAILED'].includes(job.status) && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void run(() => send(job.id, 'DELETE'))}
              >
                {t('transfer.cancel')}
              </Button>
            )}
            {job.status === 'FAILED' && (
              <Button
                variant="secondary"
                disabled={busy || (!!active && active.id !== job.id)}
                onClick={() => void run(() => send(job.id + '/retry'))}
              >
                {t('transfer.retry')}
              </Button>
            )}
            {job.kind === 'IMPORT' &&
              ['COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status) &&
              (job.summary.applied > 0 ||
                Object.values(job.summary.extras ?? {}).some((area) => area.applied > 0)) && (
                <details className="transfer-undo">
                  <summary>{t('transfer.undo')}</summary>
                  <p className="small muted">{t('transfer.undoHint')}</p>
                  <Button
                    variant="secondary"
                    disabled={busy || !!active}
                    onClick={() => void run(() => send(job.id + '/undo'))}
                  >
                    {t('transfer.undoConfirm')}
                  </Button>
                </details>
              )}
          </div>
        </div>
      )}
    </section>
  );
}
/** Archive areas beyond titles: choose before the import, outcome afterwards. */
function ArchiveExtras({
  job,
  areas,
  onChange,
  disabled,
}: {
  job: DataTransfer;
  areas: ArchiveArea[];
  onChange: (areas: ArchiveArea[]) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const preview = job.status === 'PREVIEW';
  const items = useQuery({
    queryKey: ['transfer-extras', job.id, job.status, job.summary.extras],
    enabled: open,
    queryFn: () => api<{ items: TransferExtra[] }>(`/me/transfers/${job.id}/extras`),
  });
  const present = archiveAreas.filter((area) => (job.summary.extras?.[area]?.total ?? 0) > 0);
  return (
    <fieldset className="transfer-archive">
      <legend>{t('transfer.archive.title')}</legend>
      {preview && <p className="small muted">{t('transfer.archive.hint')}</p>}
      {present.map((area) => {
        const counts = job.summary.extras![area]!;
        return (
          <div key={area} className="transfer-archive-area">
            {preview ? (
              <label className="transfer-checkbox">
                <input
                  type="checkbox"
                  checked={areas.includes(area)}
                  disabled={disabled}
                  onChange={(e) =>
                    onChange(e.target.checked ? [...areas, area] : areas.filter((a) => a !== area))
                  }
                />
                <span>
                  <strong>{t(`transfer.archive.area.${area}`)}</strong> ·{' '}
                  {t('transfer.archive.count', { count: counts.total })}
                </span>
              </label>
            ) : (
              <p>
                <strong>{t(`transfer.archive.area.${area}`)}</strong> ·{' '}
                {t('transfer.archive.result', {
                  applied: counts.applied,
                  skipped: counts.skipped,
                })}
                {counts.undone > 0 &&
                  ' · ' + t('transfer.archive.undone', { count: counts.undone })}
              </p>
            )}
            {preview && <p className="small muted">{t(`transfer.archive.area.${area}.hint`)}</p>}
          </div>
        );
      })}
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{t('transfer.archive.details')}</summary>
        <ul className="transfer-archive-items">
          {items.data?.items.map((item) => (
            <li key={item.id}>
              <span>
                {item.kind === 'SETTINGS' ? t('transfer.archive.area.settings') : item.label}
              </span>
              <span className="muted small">
                {t(`transfer.archive.status.${item.status}`)}
                {item.message ? ' – ' + item.message : ''}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </fieldset>
  );
}

function PreviewRow({
  row,
  disabled,
  resolve,
}: {
  row: ImportPreviewRow;
  disabled: boolean;
  resolve: (body: { skip: true } | { tmdbId: string }) => void;
}) {
  const { t } = useI18n();
  const score = useScore();
  const [tmdbId, setTmdbId] = useState('');
  return (
    <article className="transfer-row">
      <div>
        <strong>{row.payload.title}</strong>{' '}
        <span className="muted">
          {row.payload.year} · {row.payload.type}
        </span>
        <p className="small muted">
          {row.message || t('transfer.matched')}
          {row.status === 'READY' && row.payload.tmdbId && (
            <>
              {' '}
              ·{' '}
              <a
                href={
                  'https://www.themoviedb.org/' +
                  (row.payload.type === 'MOVIE' ? 'movie/' : 'tv/') +
                  row.payload.tmdbId
                }
                target="_blank"
                rel="noreferrer"
              >
                {row.candidates[0]?.title} ({row.candidates[0]?.year ?? '?'}) · TMDB{' '}
                {row.payload.tmdbId}
              </a>
            </>
          )}
        </p>
        {!!(row.payload.episodes?.length || row.payload.episodeRatings?.length) && (
          <p className="small muted">
            {t('transfer.episodeSummary', {
              episodes: new Set(row.payload.episodes?.map((e) => e.season + 'x' + e.number)).size,
              ratings:
                (row.payload.episodeRatings?.length ?? 0) +
                (row.payload.seasonRatings?.length ?? 0),
            })}
          </p>
        )}
        {row.existingEntry && (
          <p className="transfer-existing small">
            {t('transfer.existingEntry', {
              existing: score.show(row.existingEntry.rating),
              incoming: score.show(row.payload.rating),
            })}
          </p>
        )}
      </div>
      {row.status === 'REVIEW' && (
        <div className="transfer-resolve">
          <label>
            {t('transfer.candidate')}
            <Select
              label={t('transfer.candidate')}
              value={tmdbId}
              onValueChange={setTmdbId}
              disabled={disabled}
              placeholder={t('transfer.select')}
            >
              <option value="">{t('transfer.select')}</option>
              {row.candidates.map((c) => (
                <option key={c.tmdbId} value={c.tmdbId}>
                  {c.title} ({c.year ?? '?'}) · {c.tmdbId}
                </option>
              ))}
            </Select>
          </label>
          <label>
            {t('transfer.tmdbId')}
            <input
              inputMode="numeric"
              value={tmdbId}
              onChange={(e) => setTmdbId(e.target.value)}
              placeholder="550"
            />
          </label>
          <Button
            size="sm"
            disabled={disabled || !/^[1-9]\d*$/.test(tmdbId)}
            onClick={() => resolve({ tmdbId })}
          >
            {t('transfer.assign')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={() => resolve({ skip: true })}
          >
            {t('transfer.skip')}
          </Button>
        </div>
      )}
    </article>
  );
}
