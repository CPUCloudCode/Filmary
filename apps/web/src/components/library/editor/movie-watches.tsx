'use client';
import { useId, useState } from 'react';
import { CalendarPlus, Lock, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { Button } from '@taleshelf/ui';
import type { WatchEntry, WatchPlace, WatchPrecision } from '@taleshelf/contracts';
import { useI18n } from '../../../i18n';
import { PlaceBadge, PlacePicker, ViewingDateField, WatchDetailsButton } from './watch-details';
import { viewingDateText, watchLabel } from './watch-label';
import { CompanionBadge } from './companions';
import { InfoTip } from '../../shared/feedback/info-tip';

/** Local calendar day of a stored viewing time. */
export function viewingDay(watchedAt: string) {
  const date = new Date(watchedAt);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** What saving the editor does with the film's viewings, derived from status and dates. */
export type WatchPlanState = {
  /** First viewing taken from "finished" (or "started") when the film has none yet. */
  auto: { day: string; from: 'finished' | 'started' } | null;
  /** Completed without any date: the server adds an undated catch-up viewing. */
  undated: boolean;
  /** The only viewing follows a changed "finished" date. */
  moveTo: string | null;
  /** Explicitly added extra viewing. */
  pending: { date: string; precision: WatchPrecision } | null;
  /** "Planned" again with the reset switched on. */
  removing: boolean;
};

/** "3 viewings · 2 rewatches": the same summary for films and series. */
function WatchSummary({ viewings, rewatches }: { viewings: number; rewatches: number }) {
  const { tp } = useI18n();
  if (!viewings && !rewatches) return null;
  return (
    <span className="editor-watch-meta">
      {[
        viewings ? tp('editor.watchSummary', viewings) : null,
        rewatches ? tp('editor.rewatchSummary', rewatches) : null,
      ]
        .filter(Boolean)
        .join(' · ')}
    </span>
  );
}

/**
 * Viewings of a film in the editor. The first one is built from the entry's dates on saving, so
 * the diary and "finished" agree without entering the day twice; more can be added by hand.
 */
export function MovieWatches({
  title,
  plan,
  watchCount,
  events,
  place,
  onPlace,
  onAdd,
  onDiscard,
  today,
  busy,
}: {
  title: string;
  plan: WatchPlanState;
  watchCount: number;
  events: WatchEntry[];
  place: WatchPlace | null;
  onPlace: (place: WatchPlace | null) => void;
  onAdd: (day: string, precision: WatchPrecision) => void;
  onDiscard: () => void;
  today: string;
  busy: boolean;
}) {
  const { t, f } = useI18n();
  const id = useId();
  const [adding, setAdding] = useState(false);
  // A film's rewatches follow from its viewings: every one after the first.
  const total = plan.removing
    ? 0
    : watchCount + (plan.auto || plan.undated ? 1 : 0) + (plan.pending ? 1 : 0);
  const [day, setDay] = useState(today);
  const [precision, setPrecision] = useState<WatchPrecision>('DAY');
  const field = (from: 'finished' | 'started') =>
    t(from === 'finished' ? 'entry.finished' : 'entry.started');
  const hints = [
    plan.removing
      ? t('editor.watchesRemoved')
      : plan.auto
        ? t('editor.autoWatch', { field: field(plan.auto.from) })
        : plan.undated
          ? t('editor.autoWatchUndated', { field: t('entry.finished') })
          : plan.moveTo
            ? t('editor.moveWatch', {
                date: f.date(plan.moveTo) ?? '',
                field: t('entry.finished'),
              })
            : watchCount
              ? null
              : !plan.pending
                ? t('editor.noWatchAuto', { field: t('entry.finished') })
                : null,
    plan.pending
      ? t('editor.pendingWatch', {
          date: viewingDateText(
            { watchedAt: plan.pending.date, datePrecision: plan.pending.precision },
            f,
          ),
        })
      : null,
  ].filter(Boolean);
  return (
    <section className="editor-watch-section" aria-labelledby={id + '-title'}>
      <div className="editor-watch-head">
        <h3 id={id + '-title'}>{t('editor.watches')}</h3>
        <InfoTip label={t('editor.watchesInfo')}>
          <p>{t('editor.watchesInfoWhat')}</p>
          <p>{t('editor.watchesInfoAuto')}</p>
          <p>{t('editor.watchesInfoMore')}</p>
          <p>{t('editor.watchesInfoDates')}</p>
        </InfoTip>
        <WatchSummary viewings={total} rewatches={Math.max(0, total - 1)} />
        {!adding && !plan.removing && (
          <Button
            variant="secondary"
            size="sm"
            className="editor-watch-add"
            onClick={() => {
              setDay(today);
              setPrecision('DAY');
              setAdding(true);
            }}
            disabled={busy}
          >
            <CalendarPlus size={15} />
            {t(
              watchCount || plan.auto || plan.pending
                ? 'editor.addAnotherWatch'
                : 'editor.addWatch',
            )}
          </Button>
        )}
      </div>
      {(plan.auto || plan.pending || (!plan.removing && events.length > 0)) && (
        <ul className="editor-watches" aria-label={t('editor.recentWatches')}>
          {plan.auto && (
            <li className="is-new">
              <span>{f.date(plan.auto.day)}</span>
              <span className="chip">{t('editor.watchNew')}</span>
            </li>
          )}
          {plan.pending && (
            <li className="is-new">
              <span>
                {viewingDateText(
                  { watchedAt: plan.pending.date, datePrecision: plan.pending.precision },
                  f,
                )}
              </span>
              <span className="chip">{t('editor.watchNew')}</span>
              <button
                type="button"
                className="icon-button small"
                aria-label={t('editor.discardWatch')}
                title={t('editor.discardWatch')}
                onClick={onDiscard}
              >
                <X size={15} />
              </button>
            </li>
          )}
          {!plan.removing &&
            events.slice(0, 3).map((item) => (
              <li key={item.id}>
                <span>
                  {item.backfill ? t('wdate.unknown') : viewingDateText(item, f)}
                  {plan.moveTo && events.length === 1 && <> → {f.date(plan.moveTo)}</>}
                </span>
                {item.place && <PlaceBadge place={item.place} />}
                {item.companions && <CompanionBadge companions={item.companions} />}
                {item.viewingContext && <span className="chip">{item.viewingContext}</span>}
                <WatchDetailsButton item={item} title={title} />
              </li>
            ))}
        </ul>
      )}
      {hints.length > 0 && <p className="field-hint">{hints.join(' ')}</p>}
      {adding && (
        <div className="editor-watch-form">
          <ViewingDateField
            id={id + '-date'}
            precision={precision}
            day={day}
            max={today}
            onChange={(nextPrecision, nextDay) => {
              setPrecision(nextPrecision as WatchPrecision);
              setDay(nextDay);
            }}
          />
          <div className="button-row">
            <Button
              size="sm"
              onClick={() => {
                onAdd(day || today, precision);
                setAdding(false);
              }}
            >
              {t('editor.addWatchApply')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
      {(plan.auto || plan.pending) && (
        <PlacePicker
          className="editor-place"
          value={place}
          onChange={onPlace}
          legend={
            <>
              {t('editor.placeWatch')}{' '}
              <span className="private-tag">
                <Lock size={12} /> {t('common.onlyYou')}
              </span>
            </>
          }
        />
      )}
    </section>
  );
}

/**
 * Viewings of a series in the editor, in the same frame as a film's. Episodes become viewings
 * through the progress; on top, completed runs are counted as rewatches (as on AniList).
 */
export function ShowWatches({
  title,
  events,
  rewatches,
  onRewatches,
  onRestart,
  canRestart,
  restarting,
  busy,
}: {
  title: string;
  events: WatchEntry[];
  rewatches: number;
  onRewatches: (value: number) => void;
  onRestart: () => void;
  canRestart: boolean;
  restarting: boolean;
  busy: boolean;
}) {
  const { t, tp, f } = useI18n();
  const id = useId();
  const hint = restarting
    ? t('editor.restartPending')
    : !events.length
      ? t('editor.noShowWatches')
      : events.length > 3
        ? t('editor.showWatchesMore')
        : null;
  const set = (value: number) => onRewatches(Math.max(0, Math.min(999, Math.round(value) || 0)));
  return (
    <section className="editor-watch-section" aria-labelledby={id + '-title'}>
      <div className="editor-watch-head">
        <h3 id={id + '-title'}>{t('editor.watches')}</h3>
        <InfoTip label={t('editor.showWatchesInfo')}>
          <p>{t('editor.showWatchesInfoWhat')}</p>
          <p>{t('editor.showWatchesInfoRewatch')}</p>
          <p>{t('editor.restartHint')}</p>
          <p>{t('editor.showWatchesInfoDetails')}</p>
        </InfoTip>
        <WatchSummary viewings={0} rewatches={rewatches} />
      </div>
      <div className="editor-rewatch-row">
        <label htmlFor="editor-rewatches">{t('editor.rewatch')}</label>
        <div className="stepper">
          <button
            type="button"
            aria-label={t('editor.rewatchLess')}
            onClick={() => set(rewatches - 1)}
            disabled={rewatches <= 0}
          >
            <Minus size={15} />
          </button>
          <input
            id="editor-rewatches"
            type="number"
            inputMode="numeric"
            min={0}
            max={999}
            value={rewatches}
            onChange={(event) => set(Number(event.target.value))}
          />
          <button
            type="button"
            aria-label={t('editor.rewatchMore')}
            onClick={() => set(rewatches + 1)}
            disabled={rewatches >= 999}
          >
            <Plus size={15} />
          </button>
        </div>
        <Button
          variant="secondary"
          size="sm"
          className="editor-watch-add"
          onClick={onRestart}
          disabled={busy || !canRestart || restarting}
        >
          <RotateCcw size={15} /> {t('editor.restart')}
        </Button>
      </div>
      {events.length > 0 ? (
        <ul className="editor-watches" aria-label={t('editor.recentWatches')}>
          {events.slice(0, 3).map((item) => (
            <li key={item.id}>
              <span>
                {watchLabel(item, t, tp)}
                <span className="editor-watch-date">
                  {item.backfill ? t('wdate.unknown') : viewingDateText(item, f)}
                </span>
              </span>
              {item.place && <PlaceBadge place={item.place} />}
              {item.companions && <CompanionBadge companions={item.companions} />}
              <WatchDetailsButton item={item} title={title} />
            </li>
          ))}
        </ul>
      ) : null}
      {hint && <p className="field-hint">{hint}</p>}
    </section>
  );
}
