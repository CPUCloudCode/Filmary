'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CircleHelp,
  Columns3,
  Download,
  FileSpreadsheet,
  ListChecks,
  LoaderCircle,
  ShieldCheck,
  TriangleAlert,
  Undo2,
  Upload,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  archiveAreas,
  canonicalIsbn,
  exportFormat,
  exportFormatSections,
  type ArchiveArea,
  type ExportOptions,
  type ExportSection,
} from '@taleshelf/contracts';
import type {
  DataTransfer,
  BookImportPreviewRow,
  ImportPreviewRow,
  TransferExtra,
  TransferOptions,
  TransferState,
} from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { useSession } from '../shell/providers';
import { useI18n, type MessageKey } from '../../i18n';
import { ImportFileInput } from '../shared/forms/import-file-input';
import { ProgressBar } from '../shared/feedback/progress-bar';
import { Disclosure } from '../shared/feedback/disclosure';
import { VisibilityPicker } from '../shared/forms/fields';
import { useScore } from '../../lib/score';
import { AppIcon } from '../shell/brand';

const running = ['QUEUED', 'MATCHING', 'IMPORTING', 'UNDOING'];
/** Colour of the job state: accent while working, amber when waiting for you, green when done. */
function stateTone(status: TransferState) {
  if (running.includes(status)) return 'running';
  if (status === 'PREVIEW') return 'review';
  if (status === 'COMPLETED') return 'done';
  if (status === 'FAILED') return 'failed';
  return 'neutral';
}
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
  netflix: 'transfer.fileHintNetflix',
  spreadsheet: 'transfer.fileHintSpreadsheet',
  trakt: 'transfer.fileHintTrakt',
  goodreads: 'transfer.fileHintGoodreads',
  taleshelf: 'transfer.fileHintTaleshelf',
} as const satisfies Record<TransferOptions['source'], MessageKey>;
type Source = TransferOptions['source'];
const sourceOrder: Source[] = [
  'letterboxd',
  'netflix',
  'trakt',
  'goodreads',
  'spreadsheet',
  'taleshelf',
];
const guideSteps: Record<Source, MessageKey[]> = {
  netflix: ['transfer.guide.netflix.1', 'transfer.guide.netflix.2', 'transfer.guide.netflix.3'],
  letterboxd: ['transfer.guide.letterboxd.1', 'transfer.guide.letterboxd.2'],
  trakt: ['transfer.guide.trakt.1', 'transfer.guide.trakt.2'],
  goodreads: [
    'transfer.guide.goodreads.1',
    'transfer.guide.goodreads.2',
    'transfer.guide.goodreads.3',
  ],
  spreadsheet: ['transfer.guide.spreadsheet.1', 'transfer.guide.spreadsheet.2'],
  taleshelf: ['transfer.guide.taleshelf.1', 'transfer.guide.taleshelf.2'],
};
const NETFLIX_HISTORY = 'https://www.netflix.com/settings/viewed';
const GOODREADS_EXPORT = 'https://www.goodreads.com/review/import';

function useSourceName() {
  const { t } = useI18n();
  return (source: Source) =>
    source === 'spreadsheet'
      ? t('transfer.spreadsheet')
      : source === 'taleshelf'
        ? t('transfer.taleshelfArchive')
        : { letterboxd: 'Letterboxd', netflix: 'Netflix', trakt: 'Trakt', goodreads: 'Goodreads' }[
            source
          ];
}
/**
 * Unmodified service logos where Taleshelf has them: Trakt from the brand folder, Netflix as the
 * provider logo TMDB serves for streaming. Letterboxd has no local asset, so it stays a neutral
 * monogram instead of a redrawn mark; own formats use icons.
 */
const sourceLogos: Partial<Record<Source, string>> = {
  trakt: '/brand/trakt-mark.svg',
  netflix: 'https://image.tmdb.org/t/p/w92/rK1KljqmbvO9HQa1PBFLILWah72.png',
};
function SourceMark({ source }: { source: Source }) {
  const [failed, setFailed] = useState(false);
  const logo = failed ? undefined : sourceLogos[source];
  return (
    <span
      className={
        'transfer-source-mark is-' + source + (logo || source === 'taleshelf' ? ' has-logo' : '')
      }
      aria-hidden="true"
    >
      {logo ? (
        <img src={logo} alt="" width={36} height={36} onError={() => setFailed(true)} />
      ) : source === 'spreadsheet' ? (
        <FileSpreadsheet size={18} />
      ) : source === 'taleshelf' ? (
        <AppIcon size={36} />
      ) : (
        { letterboxd: 'Lb', netflix: 'N', trakt: 'Tr', goodreads: 'Gr' }[source]
      )}
    </span>
  );
}
/** Sources as cards: native radios, so arrow keys and screen readers work as usual. */
function SourcePicker({
  value,
  onChange,
  disabled,
}: {
  value: Source;
  onChange: (source: Source) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const name = useId();
  const sourceName = useSourceName();
  return (
    <fieldset className="transfer-sources" disabled={disabled}>
      <legend className="field-label">{t('transfer.source')}</legend>
      <div className="transfer-source-grid">
        {sourceOrder.map((source) => (
          <label
            key={source}
            className={'transfer-source-card' + (value === source ? ' is-selected' : '')}
          >
            <input
              type="radio"
              name={name}
              value={source}
              checked={value === source}
              aria-label={sourceName(source)}
              aria-describedby={name + '-' + source}
              onChange={() => onChange(source)}
            />
            <SourceMark source={source} />
            <span className="transfer-source-text">
              <strong>{sourceName(source)}</strong>
              <span id={name + '-' + source}>{t(`transfer.sourceFormat.${source}`)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
/** How to get the file from the source, and what comes over. */
function SourceGuide({ source }: { source: Source }) {
  const { t } = useI18n();
  const marker = '\uE000';
  return (
    <div className="transfer-guide">
      <div>
        <h4>{t('transfer.howTo')}</h4>
        <ol>
          {guideSteps[source].map((key) => {
            const [before, after] = t(key, { link: marker }).split(marker);
            return (
              <li key={key}>
                {before}
                {after !== undefined && (
                  <>
                    <a
                      href={source === 'goodreads' ? GOODREADS_EXPORT : NETFLIX_HISTORY}
                      target="_blank"
                      rel="noreferrer"
                      className="text-link"
                    >
                      {source === 'goodreads'
                        ? 'goodreads.com/review/import'
                        : 'netflix.com/settings/viewed'}
                    </a>
                    {after}
                  </>
                )}
              </li>
            );
          })}
        </ol>
        {source === 'trakt' && (
          <Link href="/settings?section=connections" className="text-link small">
            {t('traktc.orConnect')}
          </Link>
        )}
      </div>
      <div>
        <h4>{t('transfer.takes')}</h4>
        <p>{t(fileHints[source])}</p>
      </div>
    </div>
  );
}
const steps = ['upload', 'match', 'review', 'apply'] as const;
/** Where an import stands: upload, match, review, import. */
function TransferSteps({ status }: { status: TransferState }) {
  const { t } = useI18n();
  const current =
    { QUEUED: 0, MATCHING: 1, PREVIEW: 2, IMPORTING: 3, COMPLETED: 4 }[status as string] ?? -1;
  if (current < 0) return null;
  return (
    <ol className={'transfer-steps' + (status === 'COMPLETED' ? ' is-complete' : '')}>
      {steps.map((step, index) => (
        <li
          key={step}
          className={index < current ? 'is-done' : index === current ? 'is-current' : undefined}
          aria-current={index === current ? 'step' : undefined}
        >
          <span aria-hidden="true">{index < current ? <Check size={13} /> : index + 1}</span>
          {t(`transfer.step.${step}`)}
        </li>
      ))}
    </ol>
  );
}

type Visibility = TransferOptions['visibility'];
type MergePolicy = TransferOptions['mergePolicy'];
/** A preview decision, kept in the browser until "apply" sends them all at once. */
type Decision =
  | { skip: true }
  | { tmdbId: string; type?: 'MOVIE' | 'TV' }
  | { bookCandidate: number }
  | { bookIsbn: string }
  | { bookId: string };
type Preview = ImportPreviewRow | BookImportPreviewRow;

/** Visibility of new entries and what wins for titles already in the library. */
function TransferChoices({
  netflix,
  goodreads,
  visibility,
  onVisibility,
  mergePolicy,
  onMergePolicy,
  disabled,
}: {
  netflix: boolean;
  goodreads: boolean;
  visibility: Visibility;
  onVisibility: (value: Visibility) => void;
  mergePolicy: MergePolicy;
  onMergePolicy: (value: MergePolicy) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const keep = mergePolicy === 'KEEP';
  return (
    <div className="transfer-options">
      <div className="transfer-visibility">
        <span className="field-label">{t('transfer.visibility')}</span>
        <VisibilityPicker
          label={t('transfer.visibility')}
          value={visibility}
          onChange={onVisibility}
          disabled={disabled}
        />
        <p className="small muted">{t('transfer.visibilityHint')}</p>
      </div>
      <div className="transfer-merge">
        <label>
          {t('transfer.mergePolicy')}
          <Select
            label={t('transfer.mergePolicy')}
            value={mergePolicy}
            onValueChange={(value) => onMergePolicy(value as MergePolicy)}
            disabled={disabled}
          >
            <option value="KEEP">{t('transfer.merge.KEEP')}</option>
            <option value="OVERWRITE">
              {t(netflix ? 'transfer.merge.netflixOVERWRITE' : 'transfer.merge.OVERWRITE')}
            </option>
          </Select>
        </label>
        <p className="small muted">
          {t(
            goodreads
              ? keep
                ? 'transfer.goodreads.keep'
                : 'transfer.goodreads.overwrite'
              : netflix
                ? keep
                  ? 'transfer.netflixKeepHint'
                  : 'transfer.netflixOverwriteHint'
                : keep
                  ? 'transfer.mergeKeepHint'
                  : 'transfer.mergeOverwriteHint',
          )}
        </p>
        {netflix ? (
          <p className="transfer-safety">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>{t('transfer.netflixSafety')}</span>
          </p>
        ) : (
          <p className="small muted">
            {t(goodreads ? 'transfer.goodreads.safety' : 'transfer.mergeSafety')}
          </p>
        )}
      </div>
    </div>
  );
}

export function DataTransfersSection({ profileVisibility }: { profileVisibility: Visibility }) {
  const { session } = useSession();
  const { t, tp, error: describe, f } = useI18n();
  const client = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<TransferOptions['source']>('letterboxd');
  const [scale, setScale] = useState<TransferOptions['ratingScale']>('10');
  const [defaultStatus, setDefaultStatus] = useState<TransferOptions['defaultStatus']>('COMPLETED');
  // Like a new library entry: private for a private profile, otherwise public.
  const defaultVisibility: Visibility = profileVisibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC';
  const [visibility, setVisibility] = useState<Visibility>(defaultVisibility);
  const [mergePolicy, setMergePolicy] = useState<TransferOptions['mergePolicy']>('KEEP');
  const [mapping, setMapping] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [reviewOnly, setReviewOnly] = useState(true);
  const [skipUnresolved, setSkipUnresolved] = useState(false);
  const [areas, setAreas] = useState<ArchiveArea[]>([...archiveAreas]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [overview, setOverview] = useState(false);
  const requestedExport = useRef<string | null>(null);
  const startedImport = useRef<string | null>(null);
  const jobHeading = useRef<HTMLHeadingElement>(null);
  const jobPanel = useRef<HTMLDivElement>(null);
  const transfers = useQuery({
    queryKey: ['data-transfers', session.user?.id],
    queryFn: () => api<{ items: DataTransfer[] }>('/me/transfers'),
    refetchInterval: (q) =>
      q.state.data?.items.some((j) => running.includes(j.status)) ? 3000 : 10000,
  });
  const items = transfers.data?.items ?? [];
  const active = items.find((j) => running.includes(j.status) || j.status === 'PREVIEW');
  const job = items.find((j) => j.id === selected) ?? active ?? items[0];
  const filterReview = reviewOnly && (job?.source !== 'goodreads' || job.status === 'PREVIEW');
  const rows = useQuery({
    queryKey: ['transfer-rows', job?.id, page, filterReview, job?.status, job?.summary.processed],
    enabled: !!job && job.kind === 'IMPORT' && !running.includes(job.status),
    queryFn: () =>
      api<{ items: Preview[]; total: number }>(
        `/me/transfers/${job!.id}/rows?page=${page}&filter=${filterReview ? 'review' : 'all'}`,
      ),
  });
  const reviewing = job?.kind === 'IMPORT' && job.status === 'PREVIEW';
  useEffect(() => {
    setPage(1);
    setSkipUnresolved(false);
    setAreas([...archiveAreas]);
    setDecisions({});
    setOverview(false);
  }, [job?.id]);
  // The preview edits the job's choices; otherwise every source starts from the profile again.
  useEffect(() => {
    setVisibility(reviewing ? job.visibility : defaultVisibility);
    setMergePolicy(reviewing ? job.mergePolicy : 'KEEP');
  }, [job?.id, reviewing, defaultVisibility]);
  useEffect(() => {
    if (job?.id && requestedExport.current === job.id) {
      requestedExport.current = null;
      jobHeading.current?.focus();
    }
  }, [job?.id]);
  // A running import stands above the form, a finished one below it: follow it to its new place.
  // Only for changes seen here, so that opening the page or an older entry never scrolls.
  const importPhase =
    job?.kind !== 'IMPORT'
      ? null
      : running.includes(job.status)
        ? 'running'
        : job.status === 'PREVIEW'
          ? 'preview'
          : 'done';
  const seenPhase = useRef<{ id: string; phase: string } | null>(null);
  useEffect(() => {
    const before = seenPhase.current;
    seenPhase.current = job && importPhase ? { id: job.id, phase: importPhase } : null;
    if (!job || !importPhase) return;
    const started = startedImport.current === job.id;
    if (started) startedImport.current = null;
    if (!started && (before?.id !== job.id || before.phase === importPhase)) return;
    jobHeading.current?.focus({ preventScroll: true });
    jobPanel.current?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [job?.id, importPhase]);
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
    for (const line of (source === 'spreadsheet' ? mapping : '')
      .split('\n')
      .filter((s) => s.trim())) {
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
    startedImport.current = created.id;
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
  const pending = Object.entries(decisions);
  const decide = (rowId: string, value: Decision | null) =>
    setDecisions((previous) => {
      const next = { ...previous };
      if (value) next[rowId] = value;
      else delete next[rowId];
      return next;
    });
  const confirm = (exclude: string[]) =>
    run(async () => {
      await send(job!.id + '/confirm', 'POST', {
        skipUnresolved,
        visibility,
        mergePolicy,
        ...(job!.summary.extras ? { areas } : {}),
        ...(exclude.length ? { exclude } : {}),
      });
      setOverview(false);
    });
  const jobView = job ? (
    <div ref={jobPanel} className="transfer-job">
      <div className="transfer-job-heading">
        <h3 ref={jobHeading} tabIndex={-1}>
          {title(job.filename)}
        </h3>
        <span role="status" className={'transfer-state is-' + stateTone(job.status)}>
          {running.includes(job.status) ? (
            <LoaderCircle size={14} className="spin" aria-hidden="true" />
          ) : job.status === 'COMPLETED' ? (
            <Check size={14} aria-hidden="true" />
          ) : null}
          {state(job.status)}
        </span>
      </div>
      {job.kind === 'IMPORT' && <TransferSteps status={job.status} />}
      <p className="muted small">{t('transfer.expiry', { date: f.date(job.expiresAt) ?? '' })}</p>
      {job.kind === 'IMPORT' && (
        <>
          {job.status === 'PREVIEW' ? (
            <TransferChoices
              netflix={job.source === 'netflix'}
              goodreads={job.source === 'goodreads'}
              visibility={visibility}
              onVisibility={setVisibility}
              mergePolicy={mergePolicy}
              onMergePolicy={setMergePolicy}
              disabled={busy}
            />
          ) : (
            <>
              <p className="transfer-visibility-summary">
                {t('transfer.visibilitySummary', { visibility: visibilityLabel(job.visibility) })}
              </p>
              <p className="small">
                {t('transfer.mergeSummary', {
                  policy: t(
                    job.mergePolicy === 'OVERWRITE'
                      ? job.source === 'netflix'
                        ? 'transfer.merge.netflixOVERWRITE'
                        : 'transfer.merge.OVERWRITE'
                      : 'transfer.merge.KEEP',
                  ),
                })}
              </p>
            </>
          )}
          <ul className="transfer-counts" aria-live="polite">
            {(['total', 'ready', 'review', 'skipped', 'applied'] as const).map((key) => (
              <li
                key={key}
                className={
                  'is-' + key + (key === 'review' && job.summary.review > 0 ? ' has-items' : '')
                }
              >
                <strong>{f.number(job.summary[key] ?? 0)}</strong>
                {t(`transfer.count.${key}`)}
              </li>
            ))}
          </ul>
          {running.includes(job.status) && (
            <ProgressBar
              label={t('transfer.progress')}
              max={job.summary.total ?? 0}
              value={
                job.status === 'MATCHING'
                  ? (job.summary.processed ?? 0)
                  : job.status === 'IMPORTING'
                    ? (job.summary.applied ?? 0)
                    : null
              }
              detail={
                job.summary.total && (job.status === 'MATCHING' || job.status === 'IMPORTING')
                  ? t(
                      job.status === 'MATCHING'
                        ? 'transfer.progressMatching'
                        : 'transfer.progressImporting',
                      {
                        done: f.number(
                          (job.status === 'MATCHING'
                            ? job.summary.processed
                            : job.summary.applied) ?? 0,
                        ),
                        total: f.number(job.summary.total),
                      },
                    )
                  : undefined
              }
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
            <Disclosure
              className="transfer-warnings"
              tone="warning"
              icon={TriangleAlert}
              title={tp('transfer.warnings', job.summary.warnings.length)}
            >
              <ul>
                {job.summary.warnings.map((warning, i) => (
                  <li key={i}>{warning}</li>
                ))}
              </ul>
            </Disclosure>
          )}
        </>
      )}
      {job.error && (
        <p className="form-error" role="alert">
          {job.error}
        </p>
      )}
      {job.source === 'goodreads' &&
        ['COMPLETED', 'UNDONE', 'CANCELLED', 'FAILED'].includes(job.status) &&
        !!job.summary.total && (
          <Disclosure icon={ListChecks} title={t('transfer.goodreads.results')}>
            <div className="transfer-preview">
              {rows.data?.items.map(
                (row) =>
                  'kind' in row && (
                    <GoodreadsPreviewRow
                      key={row.id}
                      row={row}
                      disabled
                      decision={undefined}
                      onDecide={() => undefined}
                      editable={false}
                    />
                  ),
              )}
            </div>
            {rows.isError && (
              <p className="form-error" role="alert">
                {describe(rows.error)}
              </p>
            )}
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
          </Disclosure>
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
            {rows.data?.items.map((row) =>
              'kind' in row ? (
                <GoodreadsPreviewRow
                  key={row.id}
                  row={row}
                  disabled={busy}
                  decision={decisions[row.id]}
                  onDecide={(value) => decide(row.id, value)}
                />
              ) : (
                <PreviewRow
                  key={row.id}
                  row={row}
                  disabled={busy}
                  decision={decisions[row.id]}
                  onDecide={(value) => decide(row.id, value)}
                />
              ),
            )}
          </div>
          {pending.length > 0 && (
            <div className="transfer-decisions" role="region" aria-label={t('transfer.decisions')}>
              <span>{tp('transfer.decisionsPending', pending.length)}</span>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDecisions({})}>
                {t('transfer.decisionsDiscard')}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await send(job.id + '/rows', 'PATCH', {
                      decisions: pending.map(([rowId, value]) => ({ rowId, ...value })),
                    });
                    setDecisions({});
                  })
                }
              >
                {t('transfer.decisionsApply')}
              </Button>
            </div>
          )}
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
          <p className="small muted">
            {t(pending.length ? 'transfer.decisionsFirst' : 'transfer.confirmHint')}
          </p>
          <Button
            disabled={
              busy ||
              pending.length > 0 ||
              (!job.summary.ready && !extrasSelected) ||
              (job.summary.review > 0 && !skipUnresolved)
            }
            onClick={() => (job.summary.ready ? setOverview(true) : void confirm([]))}
          >
            {job.summary.ready
              ? t('transfer.overview.open', { count: job.summary.ready })
              : t('transfer.archive.confirmOnly')}
          </Button>
          {overview && (
            <ImportOverview
              job={job}
              busy={busy}
              onClose={() => setOverview(false)}
              onConfirm={(exclude) => void confirm(exclude)}
            />
          )}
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
            <Disclosure className="transfer-undo" icon={Undo2} title={t('transfer.undo')}>
              <p className="small muted">
                {t(job.source === 'goodreads' ? 'transfer.goodreads.undo' : 'transfer.undoHint')}
              </p>
              <Button
                variant="secondary"
                disabled={busy || !!active}
                onClick={() => void run(() => send(job.id + '/undo'))}
              >
                {t('transfer.undoConfirm')}
              </Button>
            </Disclosure>
          )}
      </div>
    </div>
  ) : null;
  const isNetflix = source === 'netflix';
  const isExport = job?.kind === 'EXPORT';
  const activeView = active && active.id === job?.id;
  // While an import runs or waits for review, its job replaces the form.
  const importActive = active?.kind === 'IMPORT';
  const exportForm = (
    <div className="transfer-block">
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
    </div>
  );
  return (
    <>
      <section className="panel settings-section transfer-section" aria-labelledby="data-title">
        <div className="settings-intro">
          <h2 id="data-title">{t('transfer.importTitle')}</h2>
          <p className="muted">{t('transfer.lead')}</p>
        </div>
        {activeView && !isExport && jobView}
        {!importActive && (
          <div className="transfer-block transfer-import">
            <SourcePicker
              value={source}
              disabled={busy || !!active}
              onChange={(value) => {
                setSource(value);
                if (value === 'netflix') setMergePolicy('KEEP');
                if (value === 'goodreads' && file && !/\.csv$/i.test(file.name)) setFile(null);
              }}
            />
            <SourceGuide source={source} />
            {source === 'spreadsheet' && (
              <div className="transfer-form">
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
                <Disclosure
                  className="transfer-mapping"
                  icon={Columns3}
                  title={t('transfer.mapping')}
                >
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
                </Disclosure>
              </div>
            )}
            <ImportFileInput
              file={file}
              csvOnly={source === 'goodreads'}
              disabled={busy || !!active}
              onChange={(chosen) => {
                setFile(chosen);
                setError('');
                if (chosen && /\.xlsx$/i.test(chosen.name)) setSource('spreadsheet');
                else if (chosen && /^(taleshelf|filmary)(-export)?\.(zip|json)$/i.test(chosen.name))
                  setSource('taleshelf');
                else if (chosen && /^NetflixViewingHistory.*\.csv$/i.test(chosen.name)) {
                  setSource('netflix');
                  setMergePolicy('KEEP');
                } else if (chosen && /^goodreads_library_export.*\.csv$/i.test(chosen.name))
                  setSource('goodreads');
              }}
            />
            <TransferChoices
              netflix={isNetflix}
              goodreads={source === 'goodreads'}
              visibility={visibility}
              onVisibility={setVisibility}
              mergePolicy={mergePolicy}
              onMergePolicy={setMergePolicy}
              disabled={busy || !!active}
            />
            <Disclosure
              className="transfer-format-help"
              icon={CircleHelp}
              title={t('transfer.formatHelp')}
            >
              <p className="muted small">{t('transfer.rules')}</p>
              <p className="muted small">{t('transfer.formats')}</p>
              <p className="muted small">{t('transfer.formatsMore')}</p>
            </Disclosure>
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
          </div>
        )}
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
        {!activeView && !isExport && jobView}
      </section>
      <section
        className="panel settings-section transfer-section transfer-export-section"
        aria-labelledby="data-export-title"
      >
        <div className="settings-intro">
          <h2 id="data-export-title">{t('transfer.exportTitle')}</h2>
          <p className="muted">{t('transfer.exportLead')}</p>
        </div>
        {isExport && jobView}
        {exportForm}
      </section>
    </>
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
      <Disclosure icon={ListChecks} title={t('transfer.archive.details')} onToggle={setOpen}>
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
      </Disclosure>
    </fieldset>
  );
}

/** What a matched row brings: new viewings or episodes, and what the diary already has. */
function useRowFacts() {
  const { t, tp } = useI18n();
  const score = useScore();
  return (row: Preview) => {
    if ('kind' in row) {
      const { payload } = row;
      return [
        t(`books.status.${payload.status}`),
        payload.rating ? score.show(payload.rating) : null,
        payload.completedAt
          ? t('transfer.goodreads.readDate', { date: payload.completedAt })
          : null,
        payload.totalPages ? t('transfer.goodreads.pages', { count: payload.totalPages }) : null,
        payload.shelves.length ? payload.shelves.join(', ') : null,
        payload.review ? t('transfer.goodreads.review') : null,
        payload.notes ? t('transfer.goodreads.notes') : null,
      ].filter((fact): fact is string => !!fact);
    }
    const { payload } = row;
    if (!payload.skipLogged || row.status === 'REVIEW') return [];
    return [
      payload.type === 'MOVIE'
        ? payload.watches.length
          ? tp('transfer.newViewings', payload.watches.length)
          : null
        : payload.episodes?.length
          ? tp('transfer.newEpisodes', payload.episodes.length)
          : null,
      payload.alreadyLogged ? t('transfer.alreadyLogged', { count: payload.alreadyLogged }) : null,
      row.existingEntry?.status === 'PLANNING' && payload.providedFields?.includes('status')
        ? t('transfer.plannedMoves')
        : null,
    ].filter((fact): fact is string => !!fact);
  };
}

function GoodreadsPreviewRow({
  row,
  disabled,
  decision,
  onDecide,
  editable = true,
}: {
  row: BookImportPreviewRow;
  disabled: boolean;
  decision: Decision | undefined;
  onDecide: (value: Decision | null) => void;
  editable?: boolean;
}) {
  const { t } = useI18n();
  const score = useScore();
  const facts = useRowFacts()(row);
  const [manual, setManual] = useState('');
  const { payload } = row;
  const skipping = !!decision && 'skip' in decision;
  const chosen = decision && 'bookCandidate' in decision ? String(decision.bookCandidate) : '';
  const state = decision ? (skipping ? 'willSkip' : 'willMatch') : row.status;
  const matched = row.status === 'READY' || row.status === 'APPLIED';
  return (
    <article
      className={'transfer-row is-' + row.status.toLowerCase() + (decision ? ' has-decision' : '')}
    >
      <div className="transfer-row-main">
        <div className="transfer-row-head">
          <strong>{payload.title}</strong>
          <span className="chip">{t('transfer.goodreads.book')}</span>
          <span
            className={
              'transfer-row-state is-' +
              (skipping ? 'skipped' : decision ? 'decided' : row.status.toLowerCase())
            }
          >
            {t(('transfer.row.' + state) as MessageKey)}
          </span>
        </div>
        <p className="small muted">
          {[payload.author, payload.year, ...payload.isbns].filter(Boolean).join(' · ')}
        </p>
        <p className="small muted">
          {row.message || (matched ? t('transfer.matched') : null)}
          {matched && payload.workId && row.candidates[0] && (
            <>
              {' · '}
              <Link href={'/books/' + payload.workId} target="_blank">
                {row.candidates[0].title}
              </Link>
            </>
          )}
        </p>
        <p className="transfer-row-facts small">{facts.join(' · ')}</p>
        {editable && row.existingEntry && (
          <p className="transfer-existing small">
            {t('transfer.existingEntry', {
              existing: score.show(row.existingEntry.rating),
              incoming: score.show(payload.rating),
            })}
          </p>
        )}
      </div>
      {editable && (row.status === 'REVIEW' || row.status === 'READY') && (
        <div className="transfer-resolve">
          <label>
            {t('transfer.goodreads.candidate')}
            <Select
              label={t('transfer.goodreads.candidate')}
              value={chosen}
              disabled={disabled}
              onValueChange={(value) => {
                setManual('');
                onDecide(value ? { bookCandidate: Number(value) } : null);
              }}
            >
              <option value="">{t('transfer.select')}</option>
              {row.candidates.map((candidate, index) => (
                <option key={index} value={String(index)}>
                  {candidate.title} · {candidate.authors.join(', ')}
                  {candidate.firstPublishedYear ? ` (${candidate.firstPublishedYear})` : ''}
                </option>
              ))}
            </Select>
          </label>
          <label>
            {t('transfer.goodreads.manual')}
            <input
              value={skipping ? '' : manual}
              disabled={disabled}
              placeholder="9780545010221"
              onChange={(event) => {
                const value = event.target.value;
                setManual(value);
                const isbn = canonicalIsbn(value);
                onDecide(
                  isbn
                    ? { bookIsbn: isbn }
                    : /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.trim())
                      ? { bookId: value.trim() }
                      : null,
                );
              }}
            />
          </label>
          <Button
            size="sm"
            variant={skipping ? 'primary' : 'secondary'}
            aria-pressed={skipping}
            disabled={disabled}
            onClick={() => onDecide(skipping ? null : { skip: true })}
          >
            {t('transfer.skip')}
          </Button>
        </div>
      )}
    </article>
  );
}

function PreviewRow({
  row,
  disabled,
  decision,
  onDecide,
}: {
  row: ImportPreviewRow;
  disabled: boolean;
  decision: Decision | undefined;
  onDecide: (value: Decision | null) => void;
}) {
  const { t, tp } = useI18n();
  const score = useScore();
  const factsOf = useRowFacts();
  const chosen = decision && 'tmdbId' in decision ? decision.tmdbId : '';
  const [typed, setTyped] = useState(chosen);
  const { payload } = row;
  const matched = row.status === 'READY' || row.status === 'APPLIED';
  const candidate = row.candidates[0];
  const skipping = !!decision && 'skip' in decision;
  const stateKey = (
    decision
      ? skipping
        ? 'transfer.row.willSkip'
        : 'transfer.row.willMatch'
      : ['READY', 'REVIEW', 'SKIPPED', 'APPLIED', 'PENDING', 'UNDONE'].includes(row.status)
        ? 'transfer.row.' + row.status
        : 'transfer.row.PENDING'
  ) as MessageKey;
  const stateClass = decision
    ? skipping
      ? 'is-skipped'
      : 'is-decided'
    : 'is-' + row.status.toLowerCase();
  const facts = factsOf(row);
  const choose = (tmdbId: string) => {
    if (!/^[1-9]\d*$/.test(tmdbId)) return onDecide(null);
    const type = row.candidates.find((c) => c.tmdbId === tmdbId)?.type;
    onDecide(type && type !== payload.type ? { tmdbId, type } : { tmdbId });
  };
  return (
    <article
      className={'transfer-row is-' + row.status.toLowerCase() + (decision ? ' has-decision' : '')}
    >
      <div className="transfer-row-main">
        <div className="transfer-row-head">
          <strong>{payload.title}</strong>
          <span className="chip">{t(payload.type === 'TV' ? 'common.show' : 'common.movie')}</span>
          {payload.year && <span className="muted small">{payload.year}</span>}
          {payload.autoPicked && matched && (
            <span className="transfer-row-auto">{t('transfer.row.auto')}</span>
          )}
          <span className={'transfer-row-state ' + stateClass}>{t(stateKey)}</span>
        </div>
        <p className="small muted">
          {payload.autoPicked && matched
            ? t(`transfer.autoPicked.${payload.autoPicked}`)
            : row.message || (matched ? t('transfer.matched') : null)}
          {matched && payload.tmdbId && candidate && (
            <>
              {' · '}
              <a
                href={
                  'https://www.themoviedb.org/' +
                  (payload.type === 'MOVIE' ? 'movie/' : 'tv/') +
                  payload.tmdbId
                }
                target="_blank"
                rel="noreferrer"
              >
                {candidate.title} ({candidate.year ?? '?'}) · TMDB {payload.tmdbId}
              </a>
            </>
          )}
        </p>
        {facts.length > 0 && <p className="transfer-row-facts small">{facts.join(' · ')}</p>}
        {!payload.skipLogged && !!(payload.episodes?.length || payload.episodeRatings?.length) && (
          <p className="small muted">
            {t('transfer.episodeSummary', {
              episodes: new Set(payload.episodes?.map((e) => e.season + 'x' + e.number)).size,
              ratings: (payload.episodeRatings?.length ?? 0) + (payload.seasonRatings?.length ?? 0),
            })}
          </p>
        )}
        {!!payload.unmatchedEpisodes?.length && (
          <details className="transfer-row-missing small">
            <summary>{tp('transfer.unmatchedEpisodes', payload.unmatchedEpisodes.length)}</summary>
            <ul>
              {payload.unmatchedEpisodes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        )}
        {row.existingEntry && !payload.skipLogged && (
          <p className="transfer-existing small">
            {t('transfer.existingEntry', {
              existing: score.show(row.existingEntry.rating),
              incoming: score.show(payload.rating),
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
              value={skipping ? '' : chosen}
              onValueChange={(value) => {
                setTyped(value);
                choose(value);
              }}
              disabled={disabled}
              placeholder={t('transfer.select')}
            >
              <option value="">{t('transfer.select')}</option>
              {row.candidates.map((c) => (
                <option key={(c.type ?? '') + c.tmdbId} value={c.tmdbId}>
                  {c.title} ({c.year ?? '?'}) ·{' '}
                  {c.type === 'TV' ? t('transfer.candidateShow') + ' · ' : ''}
                  {c.tmdbId}
                </option>
              ))}
            </Select>
          </label>
          <label>
            {t('transfer.tmdbId')}
            <input
              inputMode="numeric"
              value={skipping ? '' : typed}
              disabled={disabled}
              onChange={(e) => {
                setTyped(e.target.value);
                choose(e.target.value.trim());
              }}
              placeholder="550"
            />
          </label>
          <Button
            size="sm"
            variant={skipping ? 'primary' : 'secondary'}
            aria-pressed={skipping}
            disabled={disabled}
            onClick={() => onDecide(skipping ? null : { skip: true })}
          >
            {t('transfer.skip')}
          </Button>
        </div>
      )}
    </article>
  );
}

/**
 * Last look before importing: every matched title with what it brings; unticked titles stay
 * out of the import (skipped in the same confirmation).
 */
function ImportOverview({
  job,
  busy,
  onClose,
  onConfirm,
}: {
  job: DataTransfer;
  busy: boolean;
  onClose: () => void;
  onConfirm: (exclude: string[]) => void;
}) {
  const { t, f } = useI18n();
  const factsOf = useRowFacts();
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [onlyAuto, setOnlyAuto] = useState(false);
  const ready = useQuery({
    queryKey: ['transfer-rows', job.id, 'ready-all', job.summary.ready],
    queryFn: async () => {
      const items: Preview[] = [];
      for (let page = 1; page <= 100; page++) {
        const result = await api<{ items: Preview[]; total: number }>(
          `/me/transfers/${job.id}/rows?page=${page}&filter=ready`,
        );
        items.push(...result.items);
        if (items.length >= result.total || !result.items.length) break;
      }
      return items;
    },
  });
  const items = ready.data ?? [];
  const isAuto = (row: Preview) => !('kind' in row) && row.payload.autoPicked;
  const autoCount = items.filter(isAuto).length;
  const shown = onlyAuto ? items.filter(isAuto) : items;
  const included = items.length - excluded.size;
  const toggle = (id: string, on: boolean) =>
    setExcluded((previous) => {
      const next = new Set(previous);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="lg"
      title={t('transfer.overview.title')}
      description={t('transfer.overview.lead')}
      closeLabel={t('common.close')}
    >
      <div className="transfer-overview">
        {ready.isPending ? (
          <div className="skeleton skeleton-block" />
        ) : ready.isError ? (
          <p className="form-error" role="alert">
            {t('transfer.overview.error')}
          </p>
        ) : (
          <>
            <div className="transfer-overview-tools">
              <span>
                {t('transfer.overview.selected', {
                  count: f.number(included),
                  total: f.number(items.length),
                })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setExcluded(excluded.size ? new Set() : new Set(items.map((row) => row.id)))
                }
              >
                {t(excluded.size ? 'transfer.exportAll' : 'transfer.exportNone')}
              </Button>
              {autoCount > 0 && (
                <label className="transfer-checkbox">
                  <input
                    type="checkbox"
                    checked={onlyAuto}
                    onChange={(event) => setOnlyAuto(event.target.checked)}
                  />
                  {t('transfer.overview.onlyAuto', { count: autoCount })}
                </label>
              )}
            </div>
            <ul className="transfer-overview-list">
              {shown.map((row) => {
                const match = row.candidates[0];
                const year =
                  match && ('firstPublishedYear' in match ? match.firstPublishedYear : match.year);
                const facts = factsOf(row);
                return (
                  <li key={row.id} className={excluded.has(row.id) ? 'is-excluded' : undefined}>
                    <label>
                      <input
                        type="checkbox"
                        checked={!excluded.has(row.id)}
                        onChange={(event) => toggle(row.id, event.target.checked)}
                      />
                      <span className="transfer-overview-text">
                        <span className="transfer-overview-title">
                          <strong>{row.payload.title}</strong>
                          <span className="chip">
                            {t(
                              'kind' in row
                                ? 'transfer.goodreads.book'
                                : row.payload.type === 'TV'
                                  ? 'common.show'
                                  : 'common.movie',
                            )}
                          </span>
                          {isAuto(row) && (
                            <span className="transfer-row-auto">{t('transfer.row.auto')}</span>
                          )}
                        </span>
                        <span className="small muted">
                          {[match ? match.title + ' (' + (year ?? '?') + ')' : null, ...facts]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <div className="transfer-overview-actions">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.back')}
          </Button>
          <Button
            disabled={busy || ready.isPending || included === 0}
            onClick={() => onConfirm([...excluded])}
          >
            {t('transfer.confirm', { count: included })}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
