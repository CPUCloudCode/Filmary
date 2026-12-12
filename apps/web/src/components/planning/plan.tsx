'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { AlarmClock, CalendarClock, ChevronDown, Flag, Layers, RotateCcw } from 'lucide-react';
import {
  planPriorities,
  snoozableStatuses,
  type LibraryEntry,
  type PlanInput,
  type PlanPriority,
} from '@filmary/contracts';
import { api } from '@filmary/ui/api';
import { todayIso } from '../../lib/format';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { TagBadges, TagEditor } from '../library/editor/tags';
import { CompanionBadge, CompanionEditor } from '../library/editor/companions';
import { eveningOf, localInput } from '../parties/parties';
import { CalendarField, DateTimeField } from '../shared/forms/fields';

const addDays = (day: string, days: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
const addMonths = (day: string, months: number) => {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
};
/** "Back again": a snooze that ended within the last week. */
export function cameBack(entry: Pick<LibraryEntry, 'snoozedUntil'>) {
  if (!entry.snoozedUntil) return false;
  const today = todayIso();
  return entry.snoozedUntil <= today && entry.snoozedUntil > addDays(today, -7);
}
export function snoozed(entry: Pick<LibraryEntry, 'snoozedUntil'>) {
  return !!entry.snoozedUntil && entry.snoozedUntil > todayIso();
}

/** Small private markers on own library rows and tiles. */
export function PlanBadges({ entry }: { entry: LibraryEntry }) {
  const { t, f } = useI18n();
  return (
    <>
      {entry.priority > 0 && (
        <span className={'plan-badge is-p' + entry.priority}>
          <Flag size={11} aria-hidden="true" />
          {t(('plan.p' + entry.priority) as MessageKey)}
        </span>
      )}
      {entry.bingeWait && (
        <span className="plan-badge is-wait">
          <Layers size={11} aria-hidden="true" />
          {t('plan.waiting')}
        </span>
      )}
      {snoozed(entry) ? (
        <span className="plan-badge is-snoozed">
          <AlarmClock size={11} aria-hidden="true" />
          {t('plan.until', { date: f.date(entry.snoozedUntil) ?? '' })}
        </span>
      ) : cameBack(entry) ? (
        <span className="plan-badge is-back">
          <RotateCcw size={11} aria-hidden="true" />
          {t('plan.back')}
        </span>
      ) : null}
      {entry.plannedAt && (
        <span className="plan-badge is-planned">
          <CalendarClock size={11} aria-hidden="true" />
          {t('plan.plannedBadge', { date: f.dateTime(entry.plannedAt) ?? '' })}
        </span>
      )}
      <CompanionBadge companions={entry.companions} />
      <TagBadges tags={entry.tags} />
    </>
  );
}

/** Own calendar: when to watch the title; saved separately, movable in the calendar. */
function PlannedAt({
  entry,
  save,
}: {
  entry: LibraryEntry;
  save: (value: PlanInput) => Promise<void>;
}) {
  const { t, f } = useI18n();
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState('');
  const start = () => {
    setWhen(entry.plannedAt ? localInput(new Date(entry.plannedAt)) : eveningOf());
    setEditing(true);
  };
  if (editing)
    return (
      <div className="plan-snoozed">
        <DateTimeField
          ariaLabel={t('plan.plannedAt')}
          value={when}
          defaultOpen
          onValueChange={setWhen}
        />
        <button
          type="button"
          className="plan-chip"
          disabled={!when}
          onClick={() =>
            void save({ plannedAt: new Date(when).toISOString() }).then(() => setEditing(false))
          }
        >
          {t('common.save')}
        </button>
        <button type="button" className="text-button" onClick={() => setEditing(false)}>
          {t('common.cancel')}
        </button>
      </div>
    );
  return entry.plannedAt ? (
    <div className="plan-snoozed">
      <span className="plan-badge is-planned">
        <CalendarClock size={12} aria-hidden="true" />
        {f.dateTime(entry.plannedAt)}
      </span>
      <button type="button" className="text-button" onClick={start}>
        {t('common.edit')}
      </button>
      <button type="button" className="text-button" onClick={() => void save({ plannedAt: null })}>
        {t('plan.unplan')}
      </button>
    </div>
  ) : (
    <div className="plan-snooze-options">
      <button type="button" className="plan-chip" onClick={start}>
        <CalendarClock size={13} aria-hidden="true" /> {t('plan.pickDateTime')}
      </button>
    </div>
  );
}

/** Priority and snooze inside the entry editor; saved immediately and separately. */
export function PlanSection({ entry, type }: { entry: LibraryEntry; type: 'MOVIE' | 'TV' }) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState(false);
  const snoozeId = useId();
  const bodyId = useId();
  const today = todayIso();
  const open = !!entry.status && (snoozableStatuses as readonly string[]).includes(entry.status);
  // Planning matters for what is still ahead: folded for watching and completed titles, and
  // folded again whenever the status changes to one of them.
  const folded = entry.status === 'WATCHING' || entry.status === 'COMPLETED';
  const [expanded, setExpanded] = useState(!folded);
  useEffect(() => setExpanded(!folded), [folded]);
  const summary = [
    entry.priority > 0 ? t(('plan.p' + entry.priority) as MessageKey) : null,
    entry.tags.length ? entry.tags.map((tag) => '#' + tag).join(' ') : null,
    snoozed(entry) ? t('plan.until', { date: f.date(entry.snoozedUntil) ?? '' }) : null,
  ].filter(Boolean);
  const save = async (value: PlanInput) => {
    setBusy(true);
    try {
      const next = await api<LibraryEntry>(
        '/library/' + entry.mediaId + '/plan',
        { method: 'PUT', body: JSON.stringify(value) },
        session.csrfToken,
      );
      client.setQueryData(['entry', entry.mediaId, session.user?.id], next);
      await Promise.all(
        ['library', 'library-facets', 'tonight', 'continue', 'comeback-list', 'cal-mine'].map(
          (key) => client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast(t('plan.saved'));
      setCustom(false);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  const presets: [MessageKey, string][] = [
    ['plan.week', addDays(today, 7)],
    ['plan.month', addMonths(today, 1)],
    ['plan.quarter', addMonths(today, 3)],
  ];
  return (
    <section className={'plan-section' + (expanded ? ' is-open' : '')}>
      <button
        type="button"
        className="plan-toggle"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="plan-toggle-title">{t('plan.title')}</span>
        {!expanded && summary.length > 0 && (
          <span className="plan-toggle-summary">{summary.join(' · ')}</span>
        )}
        <ChevronDown size={16} aria-hidden="true" className="plan-toggle-icon" />
      </button>
      {expanded && (
        <fieldset className="plan-body" id={bodyId} disabled={busy}>
          <legend className="sr-only">{t('plan.title')}</legend>
          <div className="plan-row">
            <span className="field-label">{t('plan.priority')}</span>
            <div className="segmented plan-priorities" role="group" aria-label={t('plan.priority')}>
              {planPriorities.map((value: PlanPriority) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={entry.priority === value}
                  className={'is-p' + value}
                  onClick={() => void save({ priority: value })}
                >
                  {t(('plan.p' + value) as MessageKey)}
                </button>
              ))}
            </div>
          </div>
          <div className="plan-row is-top">
            <span className="field-label">{t('tags.title')}</span>
            <TagEditor tags={entry.tags} onChange={(tags) => void save({ tags })} />
          </div>
          <div className="plan-row is-top">
            <span className="field-label">{t('with.title')}</span>
            <CompanionEditor
              value={entry.companions}
              onChange={(companions) => void save({ companions })}
            />
          </div>
          <div className="plan-row">
            <span className="field-label">{t('plan.plannedAt')}</span>
            <PlannedAt entry={entry} save={save} />
          </div>
          <p className="field-hint">{t('plan.plannedAtHint')}</p>
          <div className="plan-row">
            <span className="field-label">{t('plan.snooze')}</span>
            {snoozed(entry) ? (
              <div className="plan-snoozed">
                <span className="plan-badge is-snoozed">
                  <AlarmClock size={12} aria-hidden="true" />
                  {t('plan.until', { date: f.date(entry.snoozedUntil) ?? '' })}
                </span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => void save({ snoozedUntil: null })}
                >
                  {t('plan.unsnooze')}
                </button>
              </div>
            ) : open ? (
              <div className="plan-snooze-options">
                {presets.map(([key, day]) => (
                  <button
                    key={key}
                    type="button"
                    className="plan-chip"
                    onClick={() => void save({ snoozedUntil: day })}
                  >
                    {t(key)}
                  </button>
                ))}
                {custom ? (
                  <CalendarField
                    id={snoozeId}
                    ariaLabel={t('plan.pickDate')}
                    value=""
                    min={addDays(today, 1)}
                    max={addDays(today, 730)}
                    defaultOpen
                    onValueChange={(day) => {
                      if (day > today) void save({ snoozedUntil: day });
                    }}
                  />
                ) : (
                  <button type="button" className="plan-chip" onClick={() => setCustom(true)}>
                    {t('plan.pickDate')}
                  </button>
                )}
              </div>
            ) : (
              <span className="field-hint">{t('plan.onlyOpen')}</span>
            )}
          </div>
          <p className="field-hint">{t('plan.snoozeHint')}</p>
          {type === 'TV' && (
            <>
              <label className="switch-row plan-wait">
                <span>
                  <Layers size={14} aria-hidden="true" /> {t('plan.wait')}
                </span>
                <input
                  role="switch"
                  type="checkbox"
                  checked={entry.bingeWait}
                  onChange={(event) => void save({ bingeWait: event.target.checked })}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
              <p className="field-hint">{t('plan.waitHint')}</p>
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
