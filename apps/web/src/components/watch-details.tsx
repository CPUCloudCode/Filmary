'use client';
import { useId, useState, type ReactNode } from 'react';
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
import { Button, Dialog } from '@filmary/ui';
import { WATCH_NOTE_MAX, watchPlaces, type WatchEntry, type WatchPlace } from '@filmary/contracts';
import { useActions } from '../lib/hooks';
import { useI18n } from '../i18n';
import { useToast } from './toast';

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

/** Edits the private place and note of one diary entry (all its grouped viewings). */
export function WatchDetailsButton({ item, title }: { item: WatchEntry; title: string }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<WatchPlace | null>(item.place ?? null);
  const [note, setNote] = useState(item.note ?? '');
  const [busy, setBusy] = useState(false);
  const has = !!item.place || !!item.note;
  function show() {
    setPlace(item.place ?? null);
    setNote(item.note ?? '');
    setOpen(true);
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await actions.setWatchDetails(item.ids, place, note.trim());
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
          <PlacePicker value={place} onChange={setPlace} legend={t('wd.where')} />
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
