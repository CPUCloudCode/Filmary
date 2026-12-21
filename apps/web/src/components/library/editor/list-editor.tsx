'use client';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  Info,
  Heart,
  ListPlus,
  Loader2,
  Lock,
  Minus,
  Plus,
  Settings2,
  SlidersHorizontal,
  Star,
  Trash2,
  UsersRound,
} from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  criteriaSuggestion,
  criteriaFocus,
  type LibraryEntry,
  type MediaCard,
  type CriteriaKind,
  type TitleCriteria,
  type CriterionKey,
  type TrackingState,
  type TrackingStatus,
  type Visibility,
  type WatchPlace,
  type WatchPrecision,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { countFromPosition, positionFromCount } from '../../../lib/episodes';
import { idempotencyKey, statusOrder, tmdbImage, todayIso, year } from '../../../lib/format';
import { useI18n } from '../../../i18n';
import { loginHref, useActions, useLists } from '../../../lib/hooks';
import { useScore } from '../../../lib/score';
import { useSession } from '../../shell/providers';
import { useToast } from '../../shared/feedback/toast';
import { useConfirm } from '../../shared/feedback/confirm';
import { CalendarField, VisibilityPicker } from '../../shared/forms/fields';
import { AudienceMenu } from '../../shared/forms/audience-menu';
import { PlanSection } from '../../planning/plan';
import { PlacePicker } from './watch-details';
import { MovieWatches, ShowWatches, viewingDay, type WatchPlanState } from './movie-watches';
import { InfoTip } from '../../shared/feedback/info-tip';
import { mediaHref } from '../../../lib/links';
import {
  knownCriteria,
  useCriteriaFields,
  useCriterionLabel,
  useKnownCriteria,
} from './criteria-fields';

/** `status` preselects a status once the entry is loaded (e.g. "planned" from a quick action). */
type EditorOptions = { status?: TrackingStatus };
const EditorContext = createContext<{ open: (media: MediaCard, options?: EditorOptions) => void }>({
  open: () => {},
});
export const useEditor = () => useContext(EditorContext);
export function EditorProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ media: MediaCard; options: EditorOptions } | null>(null);
  return (
    <EditorContext.Provider value={{ open: (media, options = {}) => setState({ media, options }) }}>
      {children}
      {state && (
        <ListEditor
          key={state.media.id}
          media={state.media}
          preset={state.options.status}
          onClose={() => setState(null)}
        />
      )}
    </EditorContext.Provider>
  );
}
function StarInput({
  value,
  onChange,
  id,
  label,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  id: string;
  label?: string;
}) {
  const { t } = useI18n();
  const score = useScore();
  const current = value === null ? null : score.value(value);
  const half = score.step < 1;
  const pick = (next: number) => onChange(current === next ? null : score.toStored(next));
  return (
    <div className="star-input" id={id} role="group" aria-label={label ?? t('editor.score')}>
      {[1, 2, 3, 4, 5].map((star) => {
        const fill = current === null ? 0 : current >= star ? 1 : current >= star - 0.5 ? 0.5 : 0;
        return (
          <span key={star} className="star-slot">
            <Star size={24} className="star-outline" aria-hidden="true" />
            <span className="star-fill" style={{ width: fill * 100 + '%' }} aria-hidden="true">
              <Star size={24} fill="currentColor" />
            </span>
            {half && (
              <button
                type="button"
                className="star-hit star-hit-half"
                aria-label={t('editor.starsValue', { value: score.label(star - 0.5) })}
                aria-pressed={current === star - 0.5}
                onClick={() => pick(star - 0.5)}
              />
            )}
            <button
              type="button"
              className={'star-hit' + (half ? ' star-hit-right' : '')}
              aria-label={t('editor.starsValue', { value: score.label(star) })}
              aria-pressed={current === star}
              onClick={() => pick(star)}
            />
          </span>
        );
      })}
      <span className="star-value">{current === null ? '–' : score.label(current)}</span>
    </div>
  );
}
/** Score entry on the personal scale; the value passed in and out is always 1–100. */
export function ScoreInput({
  value,
  onChange,
  id,
  label,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  id: string;
  /** Accessible name when the input is not the overall score (e.g. one criterion). */
  label?: string;
}) {
  const { t } = useI18n();
  const score = useScore();
  const current = value === null ? null : score.value(value);
  const [text, setText] = useState(current === null ? '' : score.label(current));
  useEffect(() => {
    const typed = Number(text.replace(',', '.'));
    if (current === null ? text !== '' : typed !== current)
      setText(current === null ? '' : score.label(current));
    // Only external changes (steps, reset) rewrite the field.
  }, [current]);
  if (score.stars) return <StarInput id={id} value={value} onChange={onChange} label={label} />;
  if (score.format === 'POINT_10')
    return (
      <div className="score-pills" id={id} role="group" aria-label={label ?? t('editor.score')}>
        {score.steps.map((step) => (
          <button
            key={step}
            type="button"
            aria-pressed={current === step}
            className={current !== null && current >= step ? 'is-on' : ''}
            onClick={() => onChange(current === step ? null : score.toStored(step))}
          >
            {step}
          </button>
        ))}
      </div>
    );
  const tens = Array.from({ length: 10 }, (_, index) => ((index + 1) * score.max) / 10);
  return (
    <div className="score-input">
      <div className="score-field">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={text}
          placeholder="–"
          onChange={(event) => {
            const raw = event.target.value.replace(/[^0-9.,]/g, '').slice(0, 5);
            setText(raw);
            if (raw === '') return onChange(null);
            const parsed = Number(raw.replace(',', '.'));
            if (!Number.isNaN(parsed) && parsed > 0)
              onChange(score.toStored(Math.min(score.max, parsed)));
          }}
          onBlur={() => setText(current === null ? '' : score.label(current))}
        />
        <span>{score.suffix}</span>
      </div>
      <div
        className="score-steps"
        role="group"
        aria-label={label ? label + ': ' + t('editor.scoreSteps') : t('editor.scoreSteps')}
      >
        {tens.map((step) => (
          <button
            key={step}
            type="button"
            className={current !== null && current >= step ? 'is-on' : ''}
            aria-label={t('editor.scoreStep', { value: score.label(step) })}
            aria-pressed={current === step}
            onClick={() => onChange(current === step ? null : score.toStored(step))}
          />
        ))}
      </div>
    </div>
  );
}
export const sameCriteria = (a: TitleCriteria, b: TitleCriteria) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as CriterionKey[]);
  return [...keys].every((key) => a[key] === b[key]);
};
/**
 * The weighted criteria mean snapped to the personal scale, like any score typed in by hand.
 * Only criteria the account still has count, with their own weights.
 */
function useSuggestion(type: CriteriaKind) {
  const score = useScore();
  const fields = useCriteriaFields(type);
  const weights = Object.fromEntries(fields.map((field) => [field.key, field.weight]));
  return (criteria: TitleCriteria, focus?: readonly CriterionKey[]) => {
    const mean = criteriaSuggestion(knownCriteria(criteria, fields), focus, weights);
    return mean === null ? null : score.toStored(score.value(mean));
  };
}
/**
 * Final overall rating at save time. With automatic scores on and the criteria changed in this
 * edit, a different existing rating is only replaced after asking; dismissing keeps it.
 */
export function useCriteriaScore(type: CriteriaKind) {
  const { t } = useI18n();
  const { session } = useSession();
  const confirm = useConfirm();
  const score = useScore();
  const suggest = useSuggestion(type);
  return async (criteria: TitleCriteria, before: TitleCriteria, rating: number | null) => {
    if (!session.user?.criteriaAutoScore || sameCriteria(criteria, before)) return rating;
    const suggestion = suggest(criteria);
    if (suggestion === null || rating === null || rating === suggestion) return rating;
    if (rating === suggest(criteria, criteriaFocus[type])) return rating;
    const values = { current: score.show(rating), next: score.show(suggestion) };
    const adopt = await confirm({
      message: t('criteria.confirm', values),
      action: t('criteria.confirmAdopt', values),
      cancel: t('criteria.confirmKeep', values),
      danger: false,
    });
    return adopt ? suggestion : rating;
  };
}
/** Account switch: derive the overall rating from the criteria automatically. */
export function CriteriaAutoSwitch({ compact = false }: { compact?: boolean }) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const stored = session.user?.criteriaAutoScore ?? false;
  const [enabled, setEnabled] = useState(stored);
  useEffect(() => setEnabled(stored), [stored]);
  return (
    <label className={'switch-row setting-switch' + (compact ? ' criteria-auto' : '')}>
      <span>
        {t('criteria.auto')}
        <small className="switch-hint">{t('criteria.autoHint')}</small>
      </span>
      <input
        role="switch"
        type="checkbox"
        checked={enabled}
        disabled={busy}
        onChange={(event) => {
          const criteriaAutoScore = event.target.checked;
          setEnabled(criteriaAutoScore);
          setBusy(true);
          void actions
            .preferences({ criteriaAutoScore })
            .catch((failure: unknown) => {
              setEnabled(!criteriaAutoScore);
              toast(error(failure), 'error');
            })
            .finally(() => setBusy(false));
        }}
      />
      <span className="switch-track" aria-hidden="true" />
    </label>
  );
}
/**
 * Optional, private ratings by criteria below the overall score. Collapsed unless used, so the
 * editor stays quick. The mean is a suggestion until it is taken over; with automatic scores it
 * fills an empty overall rating live and keeps following as long as nobody changed it by hand.
 */
export function CriteriaEditor({
  type,
  value,
  onChange,
  rating,
  onRating,
  audience,
}: {
  type: CriteriaKind;
  value: TitleCriteria;
  onChange: (value: TitleCriteria) => void;
  rating: number | null;
  onRating: (rating: number | null) => void;
  /** Who sees the criteria (see `AudienceMenu`); without it they are shown as private. */
  audience?: ReactNode;
}) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const score = useScore();
  const suggest = useSuggestion(type);
  const label = useCriterionLabel();
  const id = useId();
  // Hidden built-in criteria stay visible where they already carry a value.
  const fields = useCriteriaFields(type);
  const set = fields.filter((field) => !field.hidden || value[field.key] !== undefined);
  const auto = !!session.user?.criteriaAutoScore;
  const filled = set.filter((field) => value[field.key] !== undefined).length;
  const [open, setOpen] = useState(filled > 0);
  // Show the opened state as soon as stored criteria arrive.
  const [seen, setSeen] = useState(filled > 0);
  if (filled > 0 && !seen) {
    setSeen(true);
    setOpen(true);
  }
  // Last rating set automatically; the overall rating follows while it still equals this.
  const [followed, setFollowed] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const emphasis = criteriaFocus[type];
  const suggestion = suggest(value, focused ? emphasis : undefined);
  function change(next: TitleCriteria) {
    onChange(next);
    if (!auto || (rating !== null && rating !== followed)) return;
    const derived = suggest(next);
    setFollowed(derived);
    onRating(derived);
  }
  return (
    <section className={'criteria-editor' + (open ? ' is-open' : '')}>
      <div className="criteria-head">
        <button
          type="button"
          className="criteria-toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>{t('criteria.title')}</span>
          {filled > 0 && (
            <span className="criteria-count">
              {filled}/{set.length}
            </span>
          )}
          <ChevronDown size={16} className="criteria-chevron" aria-hidden="true" />
        </button>
        {audience ?? (
          <span className="private-tag">
            <Lock size={12} /> {t('common.onlyYou')}
          </span>
        )}
      </div>
      {open && (
        <div className="criteria-body" id={id}>
          <p className="field-hint">{t(auto ? 'criteria.hintAuto' : 'criteria.hint')}</p>
          <div className="criteria-grid">
            {set.map((field) => (
              <div className="criteria-row" key={field.key}>
                <label htmlFor={id + field.key}>
                  {label(field)}
                  {field.weight > 1 && (
                    <span
                      className="criteria-weight"
                      aria-hidden="true"
                      title={t('criteria.weightHint', { weight: field.weight })}
                    >
                      ×{field.weight}
                    </span>
                  )}
                </label>
                <ScoreInput
                  id={id + field.key}
                  label={label(field)}
                  value={value[field.key] ?? null}
                  onChange={(next) => {
                    const copy = { ...value };
                    if (next === null) delete copy[field.key];
                    else copy[field.key] = next;
                    change(copy);
                  }}
                />
              </div>
            ))}
          </div>
          <a
            className="criteria-customize small"
            href={'/settings?section=lists&criteria=' + type + '#criteria'}
          >
            <Settings2 size={14} aria-hidden="true" /> {t('criteria.customize')}
          </a>
          {suggestion !== null && (
            <>
              <label className="switch-row">
                <span>
                  {t(`criteria.focus.${type}`)}
                  <small className="switch-hint">
                    {t('criteria.focusHint', {
                      criteria: emphasis.map((criterion) => t(`criteria.${criterion}`)).join(', '),
                    })}
                  </small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={focused}
                  onChange={(event) => setFocused(event.target.checked)}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
              <div className="criteria-suggestion">
                <span role="status">
                  {tp('criteria.suggestion', filled, { value: score.show(suggestion) })}
                </span>
                {rating === suggestion ? (
                  <span className="muted small">{t('criteria.adopted')}</span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setFollowed(focused ? null : suggestion);
                      onRating(suggestion);
                    }}
                  >
                    {t('criteria.adopt')}
                  </Button>
                )}
              </div>
            </>
          )}
          <CriteriaAutoSwitch compact />
        </div>
      )}
    </section>
  );
}
/** Legend of the place chips: private like the diary details. */
function PlaceLegend({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <>
      {text}{' '}
      <span className="private-tag">
        <Lock size={12} /> {t('common.onlyYou')}
      </span>
    </>
  );
}
function ListPicker({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (value: string[]) => void;
}) {
  const { t, error: describe } = useI18n();
  const lists = useLists();
  const actions = useActions();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  async function create() {
    if (!name.trim()) return;
    setProblem('');
    try {
      const list = await actions.createList({ name: name.trim() });
      onChange([...selected, list.id]);
      setName('');
    } catch (failure) {
      setProblem(describe(failure));
    }
  }
  return (
    <fieldset className="field list-picker">
      <legend className="field-label">{t('editor.customLists')}</legend>
      {lists.data?.items.length ? (
        <ul>
          {lists.data.items.map((list) => (
            <li key={list.id}>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={selected.includes(list.id)}
                  onChange={(event) =>
                    onChange(
                      event.target.checked
                        ? [...selected, list.id]
                        : selected.filter((id) => id !== list.id),
                    )
                  }
                />
                {list.name}
                {list.shared && <UsersRound size={12} aria-label={t('sharedLists.shared')} />}
                {list.private && <Lock size={12} aria-label={t('lists.private')} />}
              </label>
            </li>
          ))}
        </ul>
      ) : lists.data ? (
        <p className="field-hint">{t('editor.noLists')}</p>
      ) : null}
      <div className="inline-field">
        <input
          type="text"
          value={name}
          maxLength={60}
          placeholder={t('lists.newPlaceholder')}
          aria-label={t('lists.new')}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void create();
            }
          }}
        />
        <Button
          variant="secondary"
          size="icon"
          aria-label={t('lists.new')}
          title={t('lists.new')}
          onClick={() => void create()}
          disabled={!name.trim()}
        >
          <ListPlus size={17} />
        </Button>
      </div>
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
    </fieldset>
  );
}
function ListEditor({
  media,
  preset,
  onClose,
}: {
  media: MediaCard;
  preset?: TrackingStatus;
  onClose: () => void;
}) {
  const { session } = useSession();
  const { t, tp, status: statusLabel, typeLabel, error: describe } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const entry = useQuery({
    queryKey: ['entry', media.id, session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<LibraryEntry | null>('/library/' + media.id),
  });
  const tracking = useQuery({
    queryKey: ['tracking', media.id, session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<TrackingState>('/tracking/' + media.id),
  });
  const membership = useQuery({
    queryKey: ['list-membership', media.id, session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<{ listIds: string[] }>('/lists/membership/' + media.id),
  });
  // '' = not on a list (favourite only).
  const [status, setStatus] = useState<TrackingStatus | ''>('');
  const [rating, setRating] = useState<number | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [notes, setNotes] = useState('');
  const [startedAt, setStartedAt] = useState('');
  const [completedAt, setCompletedAt] = useState('');
  const [progress, setProgress] = useState(0);
  // Season picked in the editor; keeps "season 6, episode 0" from snapping to the season 5 finale.
  const [pickedSeason, setPickedSeason] = useState<number | null>(null);
  // What the last status choice filled in on its own; undone when the choice changes again.
  const [filled, setFilled] = useState<{
    startedAt?: string;
    completedAt?: string;
    progress?: { from: number; to: number };
  }>({});
  // What the status was before entering progress switched it to "watching"; restored at 0.
  const [autoFrom, setAutoFrom] = useState<{
    status: TrackingStatus | '';
    startedAt: string;
  } | null>(null);
  // Retrying a failed save must not log the automatic first viewing twice.
  const [autoWatchKey] = useState(idempotencyKey);
  // Private place of the viewing logged here (film) or of newly marked episodes (series).
  const [place, setPlace] = useState<WatchPlace | null>(null);
  // Extra film viewing added with "Sichtung hinzufügen"; saved together with the entry.
  const [pendingWatch, setPendingWatch] = useState<{
    date: string;
    precision: WatchPrecision;
    key: string;
  } | null>(null);
  /**
   * "Planned" means not seen yet. Choosing it for a title with viewings resets it to unseen on
   * saving (film viewings removed, series progress to 0, dates cleared) unless switched off;
   * `before` restores the form when the reset is switched off or another status is chosen.
   */
  const [unwatch, setUnwatch] = useState<{
    on: boolean;
    before: { progress: number; startedAt: string; completedAt: string };
  } | null>(null);
  const [presetApplied, setPresetApplied] = useState(false);
  const [pendingRewatch, setPendingRewatch] = useState(false);
  const [rewatches, setRewatches] = useState(0);
  const [visibility, setVisibility] = useState<Visibility>();
  const visibleChoice =
    visibility ??
    entry.data?.visibility ??
    (session.user?.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC');
  const [criteria, setCriteria] = useState<TitleCriteria>({});
  // Who sees criteria and notes: undefined = unchanged, null = account default.
  const [criteriaAudience, setCriteriaAudience] = useState<Visibility | null>();
  const [notesAudience, setNotesAudience] = useState<Visibility | null>();
  const criteriaChoice =
    criteriaAudience !== undefined ? criteriaAudience : (entry.data?.criteriaVisibility ?? null);
  const notesChoice =
    notesAudience !== undefined ? notesAudience : (entry.data?.notesVisibility ?? null);
  const resolveScore = useCriteriaScore(media.type);
  const known = useKnownCriteria(media.type);
  const [listIds, setListIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded || entry.isPending || tracking.isPending || membership.isPending) return;
    const value = entry.data;
    setListIds(membership.data?.listIds ?? []);
    if (value) {
      setStatus(value.status ?? '');
      setRating(value.rating);
      setFavorite(value.favorite);
      setNotes(value.notes);
      setStartedAt(value.startedAt ?? '');
      setCompletedAt(value.completedAt ?? '');
      setRewatches(value.rewatchCount);
      setCriteria(value.criteria);
    }
    setProgress(tracking.data?.progress.watched ?? 0);
    setLoaded(true);
  }, [
    entry.isPending,
    entry.data,
    tracking.isPending,
    tracking.data,
    membership.isPending,
    membership.data,
    loaded,
  ]);
  const isTv = media.type === 'TV';
  const total = tracking.data?.progress.total ?? null;
  const seasons = tracking.data?.seasons ?? [];
  const position = positionFromCount(seasons, progress, pickedSeason);
  const currentSeason = seasons.find((season) => season.season === position.season);
  const clampProgress = (value: number) =>
    Math.max(0, total === null ? value : Math.min(total, value));
  /** Count-based changes (stepper, total field) follow the count instead of the picked season. */
  const setCount = (value: number) => {
    setPickedSeason(null);
    setProgress(clampProgress(value));
  };
  const today = todayIso();
  function changeStatus(next: TrackingStatus | '', options: { keepEdits?: boolean } = {}) {
    setStatus(next);
    if (next !== 'COMPLETED') setPendingWatch(null);
    if (next !== 'REWATCHING') setPendingRewatch(false);
    let started = startedAt;
    let ended = completedAt;
    let count = progress;
    const setTo = (value: number) => {
      count = clampProgress(value);
      setCount(value);
    };
    // Leaving "planned" undoes its reset to unseen, unless progress was just entered by hand.
    if (unwatch && next !== 'PLANNING') {
      if (unwatch.on && !options.keepEdits) {
        if (isTv) setTo(unwatch.before.progress);
        started = unwatch.before.startedAt;
        ended = unwatch.before.completedAt;
      }
      setUnwatch(null);
    }
    // A mis-click on "completed" must not leave its end date or full progress behind: undo what
    // the previous choice filled in, as long as it was not edited since.
    const auto: typeof filled = {};
    if (next !== 'COMPLETED') {
      if (filled.completedAt && ended === filled.completedAt) ended = '';
      if (filled.progress && count === filled.progress.to) setTo(filled.progress.from);
    } else if (filled.progress) auto.progress = filled.progress;
    if (next === '' || next === 'PLANNING') {
      if (filled.startedAt && started === filled.startedAt) started = '';
    } else if (filled.startedAt && started === filled.startedAt) auto.startedAt = started;
    // Same convenience as AniList: fill obvious dates and progress, always editable.
    if ((next === 'WATCHING' || next === 'REWATCHING') && !started) {
      started = today;
      auto.startedAt = today;
    }
    if (next === 'COMPLETED') {
      if (!ended) {
        ended = today;
        auto.completedAt = today;
      } else if (filled.completedAt && ended === filled.completedAt)
        auto.completedAt = filled.completedAt;
      if (isTv && total && count !== total) {
        auto.progress = { from: count, to: total };
        setTo(total);
      }
    }
    // "Planned" with viewings is contradictory: reset to unseen by default (see `unwatch`).
    if (next === 'PLANNING' && !unwatch) {
      const seen = isTv ? count > 0 : (tracking.data?.watchCount ?? 0) > 0;
      if (seen) {
        setUnwatch({
          on: true,
          before: { progress: count, startedAt: started, completedAt: ended },
        });
        if (isTv) setTo(0);
        started = '';
        ended = '';
      }
    }
    setStartedAt(started);
    setCompletedAt(ended);
    setFilled(auto);
  }
  /** Switch in the "planned" notice: reset to unseen on saving, or keep the viewings. */
  function toggleUnwatch(on: boolean) {
    if (!unwatch) return;
    if (isTv) setCount(on ? 0 : unwatch.before.progress);
    setStartedAt(on ? '' : unwatch.before.startedAt);
    setCompletedAt(on ? '' : unwatch.before.completedAt);
    setUnwatch({ ...unwatch, on });
  }
  useEffect(() => {
    if (!loaded || presetApplied) return;
    setPresetApplied(true);
    if (preset && preset !== status) changeStatus(preset);
    // Once, right after the entry is loaded.
  }, [loaded]);
  /** Progress entered by the user: episodes on an unstarted title mean it is being watched. */
  function editProgress(value: number, season: number | null = null) {
    const next = clampProgress(value);
    setPickedSeason(season);
    setProgress(next);
    if (next > 0 && (status === '' || status === 'PLANNING')) {
      setAutoFrom({ status, startedAt });
      changeStatus('WATCHING', { keepEdits: true });
    } else if (next === 0 && autoFrom && status === 'WATCHING') {
      setStatus(autoFrom.status);
      setStartedAt(autoFrom.startedAt);
      setAutoFrom(null);
      setFilled({});
    }
  }
  async function save() {
    if (!status && !favorite && rating === null) {
      setError(t('editor.chooseStatus'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const ownCriteria = known(criteria);
      const storedCriteria = known(entry.data?.criteria ?? {});
      const finalRating = await resolveScore(ownCriteria, storedCriteria, rating);
      setRating(finalRating);
      const value = {
        status: status || null,
        rating: finalRating,
        favorite,
        notes,
        // PRIVATE hides the title from others even when the profile is visible.
        visibility,
        ...(criteriaAudience !== undefined ? { criteriaVisibility: criteriaAudience } : {}),
        ...(notesAudience !== undefined ? { notesVisibility: notesAudience } : {}),
        startedAt: startedAt || null,
        completedAt: completedAt || null,
      };
      const newWatches = [
        ...(watchPlan.auto
          ? [{ date: watchPlan.auto.day, precision: 'DAY' as const, key: autoWatchKey }]
          : []),
        ...(pendingWatch ? [pendingWatch] : []),
      ];
      // Establish visibility before any viewing events can enter public feeds; logging them
      // before "completed" keeps the server from adding an undated catch-up viewing.
      await actions.save(media.id, {
        ...value,
        status: newWatches.length ? 'PLANNING' : value.status,
      });
      if (newWatches.length) {
        for (const watch of newWatches)
          await actions.logMovie(media.id, watch.date, watch.key, place, watch.precision);
        await actions.save(media.id, value);
      }
      if (single && watchPlan.moveTo)
        await actions.setWatchDetails(single.ids, single.place ?? null, single.note ?? '', {
          day: watchPlan.moveTo,
          precision: 'DAY',
        });
      // Planned again: the film's viewings go (series reset their progress below).
      if (!isTv && unwatch?.on && status === 'PLANNING') await actions.clearWatches(media.id);
      if (pendingRewatch) await actions.rewatch(media.id);
      if (
        isTv &&
        tracking.data &&
        status !== 'COMPLETED' &&
        progress !== (pendingRewatch ? 0 : tracking.data.progress.watched)
      )
        await actions.progress(media.id, progress, place);
      // Entered rewatches become catch-up viewings on the server (watch time).
      if (isTv && rewatches !== (entry.data?.rewatchCount ?? 0))
        await actions.rewatches(media.id, rewatches);
      // Criteria have their own endpoint, so no other way of saving the title drops them.
      if (!sameCriteria(ownCriteria, storedCriteria)) await actions.criteria(media.id, ownCriteria);
      const before = [...(membership.data?.listIds ?? [])].sort().join();
      if ([...listIds].sort().join() !== before) await actions.setMembership(media.id, listIds);
      toast(t('toast.saved', { title: media.title }));
      onClose();
    } catch (failure) {
      setError(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await actions.remove(media.id);
      toast(t('toast.removed', { title: media.title }));
      onClose();
    } catch (failure) {
      setError(describe(failure));
    } finally {
      setBusy(false);
    }
  }
  /** Extra viewing added by hand ("Sichtung hinzufügen"); saved together with the entry. */
  function logWatch(date: string, precision: WatchPrecision) {
    setError('');
    setPendingWatch({ date, precision, key: pendingWatch?.key ?? idempotencyKey() });
    if (status !== 'COMPLETED') {
      setStatus('COMPLETED');
      setAutoFrom(null);
      setUnwatch(null);
    }
    // The first viewing of a film is its completion: an empty or automatically filled "finished"
    // follows it, so the day is not entered twice. An inexact viewing ("2021") invents no day.
    const automatic = !completedAt || (!!filled.completedAt && completedAt === filled.completedAt);
    if (precision === 'DAY' && !filmViews && automatic) {
      setCompletedAt(date);
      if (startedAt > date) setStartedAt(date);
      setFilled({ ...filled, completedAt: undefined });
    }
  }
  /**
   * What saving does with a film's viewings. The first viewing is built from "finished" (else
   * "started") instead of a separate day; the only viewing follows a changed "finished" date.
   */
  const filmViews = isTv ? 0 : (tracking.data?.watchCount ?? 0);
  const firstDay = completedAt || startedAt;
  const firstWatch = !isTv && status === 'COMPLETED' && filmViews === 0;
  const coveredByPending =
    !!pendingWatch && pendingWatch.precision === 'DAY' && pendingWatch.date === firstDay;
  const single =
    filmViews === 1 && tracking.data?.events.length === 1 ? tracking.data.events[0] : null;
  const savedEnd = entry.data?.completedAt ?? '';
  const watchPlan: WatchPlanState = {
    auto:
      firstWatch && firstDay && !coveredByPending
        ? { day: firstDay, from: completedAt ? 'finished' : 'started' }
        : null,
    undated: firstWatch && !firstDay && !pendingWatch,
    moveTo:
      single &&
      status === 'COMPLETED' &&
      completedAt &&
      completedAt !== savedEnd &&
      (single.backfill ||
        ((single.datePrecision ?? 'DAY') === 'DAY' && viewingDay(single.watchedAt) === savedEnd))
        ? completedAt
        : null,
    pending: pendingWatch,
    removing: !!unwatch?.on,
  };
  async function startRewatch() {
    setError('');
    setPendingRewatch(true);
    setAutoFrom(null);
    setStatus('REWATCHING');
    setCount(0);
  }
  const backdrop = tmdbImage(media.backdropPath, 'w780');
  const poster = tmdbImage(media.posterPath, 'w185');
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('editor.title', { title: media.title })}
      description={t('editor.description')}
      size="lg"
      hideHeader
      className="editor"
      dismissible={!busy}
      closeLabel={t('common.close')}
    >
      <div
        className="editor-banner"
        style={backdrop ? { backgroundImage: 'url(' + backdrop + ')' } : undefined}
      >
        <div className="editor-banner-shade" />
      </div>
      <div className="editor-head">
        <span className="editor-poster">{poster && <img src={poster} alt="" />}</span>
        <div className="editor-title">
          <h2>{media.title}</h2>
          <p>
            {[typeLabel(media.type), year(media.releaseDate), media.genres[0]]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {session.user && (
          <div className="editor-head-actions">
            <button
              type="button"
              className={'favorite-toggle' + (favorite ? ' is-on' : '')}
              aria-pressed={favorite}
              aria-label={t('common.favorite')}
              onClick={() => setFavorite(!favorite)}
            >
              <Heart size={18} fill={favorite ? 'currentColor' : 'none'} />
            </button>
            <Button
              onClick={() => void save()}
              disabled={busy || !loaded || !!entry.error || !!tracking.error || !!membership.error}
            >
              {busy && <Loader2 size={15} className="spin" />}
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        )}
      </div>
      {!session.user ? (
        <div className="editor-body">
          <p className="muted">{t('editor.loginText')}</p>
          <Button asChild>
            <a href={loginHref(mediaHref(media))}>{t('nav.login')}</a>
          </Button>
        </div>
      ) : entry.error || tracking.error || membership.error ? (
        <div className="editor-body">
          <p className="form-error" role="alert">
            {describe(entry.error ?? tracking.error ?? membership.error)}
          </p>
        </div>
      ) : !loaded ? (
        <div className="editor-body" role="status">
          <div className="skeleton skeleton-block" />
        </div>
      ) : (
        <form
          className="editor-body"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="editor-grid is-paired">
            <div className="field">
              <label htmlFor="editor-status">{t('editor.status')}</label>
              <Select
                id="editor-status"
                value={status}
                onValueChange={(value) => {
                  setAutoFrom(null);
                  changeStatus(value as TrackingStatus | '');
                }}
                options={[
                  { value: '', label: t('editor.noStatus') },
                  ...statusOrder.map((value) => ({ value, label: statusLabel(value, media.type) })),
                ]}
              />
              {autoFrom && <p className="field-hint">{t('editor.autoWatching')}</p>}
            </div>
            {unwatch && (
              <div className="plan-reset" role="status">
                <Info size={17} aria-hidden="true" />
                <div className="plan-reset-body">
                  <p>
                    <strong>{t('editor.plannedSeenTitle')}</strong>{' '}
                    {isTv
                      ? tp('editor.plannedSeenTv', unwatch.before.progress)
                      : tp('editor.plannedSeenMovie', tracking.data?.watchCount ?? 0)}
                  </p>
                  <label className="switch-row">
                    <span>{t('editor.plannedReset')}</span>
                    <input
                      role="switch"
                      type="checkbox"
                      checked={unwatch.on}
                      onChange={(event) => toggleUnwatch(event.target.checked)}
                    />
                    <span className="switch-track" aria-hidden="true" />
                  </label>
                  <p className="field-hint">
                    {unwatch.on
                      ? t(isTv ? 'editor.plannedResetHintTv' : 'editor.plannedResetHintMovie')
                      : t('editor.plannedKeepHint', {
                          status: statusLabel('REWATCHING', media.type),
                        })}
                  </p>
                </div>
              </div>
            )}
            <div className="field editor-score">
              <label htmlFor="editor-score">{t('editor.score')}</label>
              <ScoreInput id="editor-score" value={rating} onChange={setRating} />
            </div>
            {isTv ? (
              <fieldset className="field editor-progress">
                <legend className="field-label">{t('editor.progress')}</legend>
                <div className="progress-inputs">
                  {seasons.length > 0 && (
                    <>
                      <div className="progress-part progress-season">
                        <label htmlFor="editor-season">{t('editor.season')}</label>
                        <Select
                          id="editor-season"
                          value={String(position.season)}
                          onValueChange={(value) =>
                            editProgress(
                              countFromPosition(seasons, {
                                season: Number(value),
                                episode: position.episode,
                              }),
                              Number(value),
                            )
                          }
                          options={seasons.map((season) => ({
                            value: String(season.season),
                            label: t('season.label', { number: season.season }),
                          }))}
                        />
                      </div>
                      <div className="progress-part">
                        <label htmlFor="editor-episode">{t('editor.episode')}</label>
                        <div className="stepper">
                          <button
                            type="button"
                            aria-label={t('editor.less')}
                            onClick={() => editProgress(progress - 1)}
                            disabled={progress <= 0}
                          >
                            <Minus size={15} />
                          </button>
                          <input
                            id="editor-episode"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={currentSeason?.episodes}
                            value={position.episode}
                            onChange={(event) =>
                              editProgress(
                                countFromPosition(seasons, {
                                  season: position.season,
                                  episode: Math.round(Number(event.target.value) || 0),
                                }),
                                position.season,
                              )
                            }
                          />
                          <button
                            type="button"
                            aria-label={t('editor.more')}
                            onClick={() => editProgress(progress + 1)}
                            disabled={total !== null && progress >= total}
                          >
                            <Plus size={15} />
                          </button>
                          <span className="stepper-total">/ {currentSeason?.episodes ?? '?'}</span>
                        </div>
                      </div>
                    </>
                  )}
                  <div className="progress-part">
                    <label htmlFor="editor-progress">{t('editor.episodesTotal')}</label>
                    <div className="stepper">
                      {seasons.length === 0 && (
                        <button
                          type="button"
                          aria-label={t('editor.less')}
                          onClick={() => editProgress(progress - 1)}
                          disabled={progress <= 0}
                        >
                          <Minus size={15} />
                        </button>
                      )}
                      <input
                        id="editor-progress"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={total ?? undefined}
                        value={progress}
                        onChange={(event) =>
                          editProgress(Math.round(Number(event.target.value) || 0))
                        }
                      />
                      {seasons.length === 0 && (
                        <button
                          type="button"
                          aria-label={t('editor.more')}
                          onClick={() => editProgress(progress + 1)}
                          disabled={total !== null && progress >= total}
                        >
                          <Plus size={15} />
                        </button>
                      )}
                      <span className="stepper-total">/ {total ?? '?'}</span>
                    </div>
                  </div>
                </div>
                {seasons.length > 0 && <p className="field-hint">{t('editor.progressHint')}</p>}
                {tracking.data && progress > tracking.data.progress.watched && !pendingRewatch && (
                  <PlacePicker
                    className="editor-place"
                    value={place}
                    onChange={setPlace}
                    legend={<PlaceLegend text={t('editor.placeEpisodes')} />}
                  />
                )}
              </fieldset>
            ) : null}
            <div className="field">
              <label htmlFor="editor-start">{t('entry.started')}</label>
              <CalendarField
                id="editor-start"
                max={completedAt || today}
                value={startedAt}
                onValueChange={setStartedAt}
              />
            </div>
            <div className="field">
              <label htmlFor="editor-end">{t('entry.finished')}</label>
              <CalendarField
                id="editor-end"
                min={startedAt || undefined}
                max={today}
                value={completedAt}
                onValueChange={setCompletedAt}
              />
            </div>
          </div>
          {isTv ? (
            <ShowWatches
              title={media.title}
              events={tracking.data?.events ?? []}
              rewatches={rewatches}
              onRewatches={setRewatches}
              onRestart={() => void startRewatch()}
              canRestart={!!tracking.data?.progress.watched}
              restarting={pendingRewatch}
              busy={busy}
            />
          ) : (
            <MovieWatches
              title={media.title}
              plan={watchPlan}
              watchCount={filmViews}
              events={tracking.data?.events ?? []}
              place={place}
              onPlace={setPlace}
              onAdd={logWatch}
              onDiscard={() => setPendingWatch(null)}
              today={today}
              busy={busy}
            />
          )}
          <CriteriaEditor
            type={media.type}
            value={criteria}
            onChange={setCriteria}
            rating={rating}
            onRating={setRating}
            audience={
              <AudienceMenu
                label={t('extras.criteriaAudience')}
                value={criteriaChoice}
                fallback={session.user?.criteriaVisibility ?? 'PRIVATE'}
                cap={visibleChoice}
                onChange={setCriteriaAudience}
                disabled={busy}
              />
            }
          />
          <div className="editor-extras">
            <ListPicker selected={listIds} onChange={setListIds} />
            <div className="field">
              <span className="editor-label-info">
                <span className="field-label">{t('editor.privacy')}</span>
                <InfoTip label={t('editor.privacyInfo')}>
                  <p>{t('privacy.entryHint')}</p>
                </InfoTip>
              </span>
              <VisibilityPicker
                label={t('editor.privacy')}
                value={visibleChoice}
                onChange={setVisibility}
                disabled={busy}
              />
            </div>
          </div>
          {entry.data?.status && <PlanSection entry={entry.data} type={media.type} />}
          <div className="field">
            <span className="notes-head">
              <label htmlFor="editor-notes">{t('editor.notes')}</label>
              <AudienceMenu
                label={t('extras.notesAudience')}
                value={notesChoice}
                fallback={session.user?.notesVisibility ?? 'PRIVATE'}
                cap={visibleChoice}
                onChange={setNotesAudience}
                disabled={busy}
              />
            </span>
            <textarea
              id="editor-notes"
              rows={3}
              maxLength={5000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={t('editor.notesPlaceholder')}
            />
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="editor-footer">
            {entry.data ? (
              <Button variant="danger" size="sm" onClick={() => void remove()} disabled={busy}>
                <Trash2 size={15} /> {t('common.remove')}
              </Button>
            ) : (
              <span className="field-hint">{t('editor.newEntry')}</span>
            )}
            <div className="button-row">
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 size={15} className="spin" />}
                {busy ? t('common.saving') : t('common.save')}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Dialog>
  );
}
