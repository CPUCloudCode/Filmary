'use client';
import { useEffect, useId, useState, type ReactNode } from 'react';
import {
  Building2,
  Clapperboard,
  House,
  MapPin,
  NotebookPen,
  Plane,
  Ticket,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  WATCH_NOTE_MAX,
  WATCH_CONTEXT_MAX,
  watchPlaces,
  watchPrecisions,
  type WatchEntry,
  type WatchPlace,
  type WatchPrecision,
} from '@taleshelf/contracts';
import { useActions } from '../../../lib/hooks';
import { useI18n } from '../../../i18n';
import { useToast } from '../../shared/feedback/toast';
import { CalendarField } from '../../shared/forms/fields';
import { CompanionEditor } from './companions';

export const placeIcons: Record<WatchPlace, LucideIcon> = {
  CINEMA: Clapperboard,
  HOME: House,
  FRIENDS: Users,
  TRAVEL: Plane,
  EVENT: Ticket,
};

/** Small private label of where a viewing happened. */
export function PlaceBadge({ place }: { place: WatchPlace }) {
  const { t } = useI18n();
  const Icon = placeIcons[place];
  return (
    <span className={'place-badge is-' + place.toLowerCase()}>
      <Icon size={12} aria-hidden="true" /> {t(('wd.place.' + place) as 'wd.place.HOME')}
    </span>
  );
}

/** Own diary filter: all viewings or only those at one place. */
export function PlaceFilter({
  value,
  onChange,
}: {
  value: WatchPlace | null;
  onChange: (value: WatchPlace | null) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="place-filter" role="group" aria-label={t('wd.filter')}>
      <button type="button" aria-pressed={value === null} onClick={() => onChange(null)}>
        <Building2 size={13} aria-hidden="true" /> {t('wd.all')}
      </button>
      {watchPlaces.map((place) => {
        const Icon = placeIcons[place];
        return (
          <button
            key={place}
            type="button"
            aria-pressed={value === place}
            onClick={() => onChange(value === place ? null : place)}
          >
            <Icon size={13} aria-hidden="true" /> {t(('wd.place.' + place) as 'wd.place.HOME')}
          </button>
        );
      })}
    </div>
  );
}

/** Private place of a viewing as chips; a second click on the chosen place clears it. */
export function PlacePicker({
  value,
  onChange,
  legend,
  className,
}: {
  value: WatchPlace | null;
  onChange: (value: WatchPlace | null) => void;
  legend: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  const name = useId();
  return (
    <fieldset className={'place-picker' + (className ? ' ' + className : '')}>
      <legend>{legend}</legend>
      {watchPlaces.map((place) => {
        const Icon = placeIcons[place];
        return (
          <label key={place} className={value === place ? 'is-checked' : undefined}>
            <input
              type="radio"
              name={name}
              value={place}
              checked={value === place}
              onChange={() => onChange(place)}
              onClick={() => {
                if (value === place) onChange(null);
              }}
            />
            <Icon size={15} aria-hidden="true" />
            {t(('wd.place.' + place) as 'wd.place.HOME')}
          </label>
        );
      })}
    </fieldset>
  );
}

export type ViewingPrecision = WatchPrecision | 'UNKNOWN';
/**
 * A viewing date with its precision: an exact day, only a month or a year ("seen in 2021"),
 * or unknown. `day` always holds an ISO day; for MONTH/YEAR the first day of the period.
 */
export function ViewingDateField({
  id,
  precision,
  day,
  max,
  allowUnknown = false,
  onChange,
}: {
  id: string;
  precision: ViewingPrecision;
  day: string;
  max: string;
  allowUnknown?: boolean;
  onChange: (precision: ViewingPrecision, day: string) => void;
}) {
  const { t, f } = useI18n();
  const year = Number(day.slice(0, 4)) || Number(max.slice(0, 4));
  const month = Number(day.slice(5, 7)) || 1;
  const maxYear = Number(max.slice(0, 4));
  const monthName = f.pattern({ month: 'long', timeZone: 'UTC' });
  const iso = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-01`;
  const [yearText, setYearText] = useState(String(year));
  useEffect(() => setYearText(String(year)), [year]);
  return (
    <div className="viewing-date">
      <div className="segmented small" role="group" aria-label={t('wdate.precision')}>
        {[...watchPrecisions, ...(allowUnknown ? (['UNKNOWN'] as const) : [])].map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={precision === value}
            onClick={() => onChange(value, day)}
          >
            {t(`wdate.precision.${value}`)}
          </button>
        ))}
      </div>
      {precision === 'DAY' && (
        <div className="field">
          <label htmlFor={id}>{t('wdate.day')}</label>
          <CalendarField id={id} max={max} value={day} onValueChange={(v) => onChange('DAY', v)} />
        </div>
      )}
      {precision === 'MONTH' && (
        <div className="field">
          <span className="field-label">{t('wdate.month')}</span>
          <Select
            label={t('wdate.month')}
            value={String(month)}
            onValueChange={(value) => onChange('MONTH', iso(year, Number(value)))}
          >
            {Array.from({ length: 12 }, (_, i) => i + 1)
              .filter((m) => iso(year, m) <= max)
              .map((m) => (
                <option key={m} value={m}>
                  {monthName.format(new Date(Date.UTC(2000, m - 1, 15)))}
                </option>
              ))}
          </Select>
        </div>
      )}
      {(precision === 'MONTH' || precision === 'YEAR') && (
        <div className="field">
          <label htmlFor={id + '-year'}>{t('wdate.year')}</label>
          <input
            id={id + '-year'}
            type="number"
            inputMode="numeric"
            min={1900}
            max={maxYear}
            value={yearText}
            onChange={(event) => {
              setYearText(event.target.value);
              const next = Number(event.target.value);
              // Only complete, plausible years change the date; typing "20…" stays local.
              if (!/^\d{4}$/.test(event.target.value) || next < 1900 || next > maxYear) return;
              onChange(
                precision,
                precision === 'YEAR'
                  ? iso(next, 1)
                  : iso(next, Math.min(month, next === maxYear ? Number(max.slice(5, 7)) : 12)),
              );
            }}
          />
        </div>
      )}
      {precision !== 'DAY' && precision !== 'UNKNOWN' && (
        <p className="caption">{t('wdate.hint')}</p>
      )}
    </div>
  );
}

/** Edits the private place and note of one diary entry (all its grouped viewings). */
export function WatchDetailsButton({ item, title }: { item: WatchEntry; title: string }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<WatchPlace | null>(item.place ?? null);
  const [note, setNote] = useState(item.note ?? '');
  const [context, setContext] = useState(item.viewingContext ?? '');
  const initialCompanions = item.companions ?? { friends: [], names: [] };
  const [companions, setCompanions] = useState(initialCompanions);
  const initialPrecision: ViewingPrecision = item.backfill
    ? 'UNKNOWN'
    : (item.datePrecision ?? 'DAY');
  const initialDay = item.watchedAt.slice(0, 10);
  const [precision, setPrecision] = useState<ViewingPrecision>(initialPrecision);
  const [day, setDay] = useState(initialDay);
  const [busy, setBusy] = useState(false);
  const has =
    !!item.place ||
    !!item.note ||
    !!item.viewingContext ||
    !!initialCompanions.friends.length ||
    !!initialCompanions.names.length;
  const today = new Date().toISOString().slice(0, 10);
  function show() {
    setPlace(item.place ?? null);
    setNote(item.note ?? '');
    setContext(item.viewingContext ?? '');
    setCompanions(initialCompanions);
    setPrecision(initialPrecision);
    setDay(initialDay);
    setOpen(true);
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    // The dialog is portalled, but React still bubbles the submit to an enclosing form (the
    // title editor), which would save and close it as well.
    event.stopPropagation();
    setBusy(true);
    try {
      const changed = precision !== initialPrecision || day !== initialDay;
      const names = (list: { friends: { username: string }[]; names: string[] }) =>
        JSON.stringify([list.friends.map((friend) => friend.username), list.names]);
      await actions.setWatchDetails(
        item.ids,
        place,
        note.trim(),
        !changed ? undefined : precision === 'UNKNOWN' ? null : { day, precision },
        context.trim() === (item.viewingContext ?? '') ? undefined : context.trim() || null,
        names(companions) === names(initialCompanions)
          ? undefined
          : {
              friends: companions.friends.map((friend) => friend.username),
              names: companions.names,
            },
      );
      toast(t('wd.saved'));
      setOpen(false);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={'icon-button small' + (has ? ' is-active' : '')}
        aria-label={t('wd.edit', { title })}
        title={t('wd.editShort')}
        onClick={show}
      >
        {has ? <NotebookPen size={15} /> : <MapPin size={15} />}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('wd.title')}
        description={t('wd.text', { title })}
        size="sm"
        closeLabel={t('common.close')}
      >
        <form className="watch-details" onSubmit={(event) => void save(event)}>
          <fieldset className="viewing-date-group">
            <legend>{t('wdate.when')}</legend>
            <ViewingDateField
              id={'watch-date-' + item.id}
              precision={precision}
              day={day}
              max={today}
              allowUnknown
              onChange={(nextPrecision, nextDay) => {
                setPrecision(nextPrecision);
                setDay(nextDay);
              }}
            />
          </fieldset>
          <PlacePicker value={place} onChange={setPlace} legend={t('wd.where')} />
          <div className="field">
            <span className="field-label">{t('wd.with')}</span>
            <CompanionEditor
              id={'watch-with-' + item.id}
              value={companions}
              onChange={(next, profiles) => setCompanions({ friends: profiles, names: next.names })}
              hint={item.episode || item.range ? t('wd.withHintEpisodes') : t('wd.withHint')}
            />
          </div>
          <div className="field">
            <label htmlFor={'watch-context-' + item.id}>{t('wd.context')}</label>
            <input
              id={'watch-context-' + item.id}
              maxLength={WATCH_CONTEXT_MAX}
              value={context}
              placeholder={t('wd.contextPlaceholder')}
              onChange={(event) => setContext(event.target.value)}
            />
            <span className="caption">{t('wd.private')}</span>
          </div>
          <div className="field">
            <label htmlFor="watch-note">{t('wd.note')}</label>
            <textarea
              id="watch-note"
              rows={3}
              maxLength={WATCH_NOTE_MAX}
              value={note}
              placeholder={t('wd.notePlaceholder')}
              onChange={(event) => setNote(event.target.value)}
            />
            <span className="caption">
              {t('wd.private')} · {note.length}/{WATCH_NOTE_MAX}
            </span>
          </div>
          <div className="button-row end">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
