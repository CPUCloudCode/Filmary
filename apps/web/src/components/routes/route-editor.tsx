'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ChevronDown, Plus, X } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  BASE_LANGUAGE,
  VIEWING_ROUTE_LIMITS as LIMITS,
  VIEWING_ROUTE_RULE,
  viewingRouteNoteGap,
  viewingRouteStepId,
  type Locale,
  type MediaCard,
  type SeasonDetail,
  type ViewingRouteDetail,
  type ViewingRouteMedia,
  type ViewingRouteNotes,
  type ViewingRouteStepInput,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { TitleSearch, useRun } from '../circles/circle-search';
import { FormBack, FormCancel, useLeaveGuard } from '../shared/forms/form-exit';
import { MoveButtons } from '../shared/forms/move-buttons';
import { PositionInput } from '../shared/forms/position-input';
import { useConfirm } from '../shared/feedback/confirm';
import { ErrorState, LoginPrompt } from '../shared/feedback/states';
import {
  draftsOf,
  languageOrder,
  moveOriginal,
  textsOf,
  useTextProblem,
  WordingFields,
} from '../shared/wording/wording-fields';
import { episodeCode } from '../../lib/format';
import { routeFromListHref, type PlannedStep, type RouteListSource } from '../../lib/route-draft';
import { ListImport, titleQuery } from './list-import';
import { routeHref, RoutePoster } from './route-view';

interface Draft {
  key: number;
  media: ViewingRouteMedia;
  kind: ViewingRouteStepInput['kind'];
  season: number;
  episode: number;
  optional: boolean;
  /** Per language, as typed. */
  notes: ViewingRouteNotes;
  /** Shows season, note and the rest; closed, a step is one line and quick to sort. */
  open: boolean;
}
let nextKey = 1;
const newDraft = (value: Omit<Draft, 'key'>): Draft => ({ ...value, key: nextKey++ });
/** Without languages nobody filled in. */
const notesOf = (notes: ViewingRouteNotes): ViewingRouteNotes =>
  Object.fromEntries(
    Object.entries(notes).flatMap(([code, note]) => (note.trim() ? [[code, note.trim()]] : [])),
  );
const toInput = ({
  media,
  kind,
  season,
  episode,
  optional,
  notes,
}: Draft): ViewingRouteStepInput => {
  const base = { mediaId: media.id, optional, notes: notesOf(notes) };
  return kind === 'movie'
    ? { kind, ...base }
    : kind === 'season'
      ? { kind, ...base, season }
      : { kind, ...base, season, episode };
};
const fromRoute = ({ route, wording }: ViewingRouteDetail) =>
  route.steps.flatMap((step) =>
    step.media
      ? [
          newDraft({
            media: step.media,
            kind: step.kind,
            season: step.season ?? 1,
            episode: step.episode ?? 1,
            optional: step.optional,
            notes: wording?.notes[step.id] ?? {},
            open: false,
          }),
        ]
      : [],
  );

/** Seasons in order, specials last. */
async function seasonsOf(client: QueryClient, id: string) {
  const { seasons } = await client.fetchQuery(titleQuery(id));
  return sortSeasons(seasons.map(({ number }) => number));
}
const sortSeasons = (numbers: number[]) =>
  [...numbers].sort((a, b) => (a || Infinity) - (b || Infinity));

function EpisodeSelect({ draft, onChange }: { draft: Draft; onChange: (value: number) => void }) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['route-season', draft.media.id, draft.season],
    staleTime: 10 * 60_000,
    queryFn: () => api<SeasonDetail>('/catalog/' + draft.media.id + '/seasons/' + draft.season),
  });
  const numbers = query.data?.episodes.map(({ number }) => number) ?? [];
  // A changed season may number its episodes differently.
  const options = numbers.includes(draft.episode) ? numbers : [draft.episode, ...numbers];
  return (
    <Select
      label={t('routes.episode')}
      value={String(draft.episode)}
      onValueChange={(value) => onChange(Number(value))}
      disabled={query.isPending}
      options={options.map((number) => ({
        value: String(number),
        label: t('routes.episodeNumber', { number }),
      }))}
    />
  );
}

/**
 * The note on a step: one field in the original language. Once it says something, English and the
 * other languages of the route follow, so that nobody has to translate notes that do not exist.
 */
function NoteFields({
  title,
  notes,
  language,
  translated,
  onChange,
}: {
  title: string;
  notes: ViewingRouteNotes;
  language: Locale;
  /** Languages the route has a name in. */
  translated: Locale[];
  onChange: (notes: ViewingRouteNotes) => void;
}) {
  const { t, f } = useI18n();
  const typed = Object.keys(notesOf(notes)) as Locale[];
  const shown = languageOrder(language).filter(
    (code) =>
      code === language ||
      typed.includes(code) ||
      (typed.length > 0 && (code === BASE_LANGUAGE || translated.includes(code))),
  );
  const label = t('routes.note', { title });
  return (
    <div className="route-notes">
      {shown.map((code) => (
        <label key={code}>
          {shown.length > 1 && <span aria-hidden="true">{f.language(code)}</span>}
          <input
            type="text"
            lang={code}
            value={notes[code] ?? ''}
            maxLength={LIMITS.note}
            onChange={(event) => onChange({ ...notes, [code]: event.target.value })}
            placeholder={t(
              code === language
                ? 'routes.notePlaceholder'
                : code === BASE_LANGUAGE
                  ? 'plist.tagRequired'
                  : 'forum.optional',
            )}
            aria-label={code === language ? label : label + ' (' + f.language(code) + ')'}
          />
        </label>
      ))}
    </div>
  );
}

function StepRow({
  draft,
  position,
  count,
  duplicate,
  used,
  language,
  translated,
  onChange,
  onMove,
  onRemove,
  onNextSeason,
}: {
  draft: Draft;
  position: number;
  count: number;
  duplicate: boolean;
  /** Seasons of this series that already have a step of their own. */
  used: number[];
  language: Locale;
  translated: Locale[];
  onChange: (value: Partial<Draft>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  onNextSeason: (season: number) => void;
}) {
  const { t, typeLabel } = useI18n();
  const { media, open } = draft;
  const tv = draft.kind !== 'movie';
  const title = useQuery({ ...titleQuery(media.id), enabled: tv && open });
  const seasons = sortSeasons(title.data?.seasons.map(({ number }) => number) ?? []);
  const options = seasons.includes(draft.season) ? seasons : [draft.season, ...seasons];
  const following = seasons.find(
    (number) => draft.season > 0 && number > draft.season && !used.includes(number),
  );
  const seasonLabel = (number: number) =>
    number ? t('season.label', { number }) : t('routes.specials');
  const summary = [
    draft.kind === 'movie'
      ? typeLabel(media.type)
      : draft.kind === 'season'
        ? seasonLabel(draft.season)
        : episodeCode(draft.season, draft.episode),
    draft.optional ? t('routes.optionalStep') : null,
    draft.notes[language]?.trim(),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className={'route-edit-step' + (draft.optional ? ' is-optional' : '')}>
      <div className="route-edit-body">
        <div className="route-edit-head">
          <PositionInput
            position={position}
            count={count}
            label={t('plist.position', { title: media.title })}
            onMove={onMove}
          />
          <button
            type="button"
            className="route-edit-toggle"
            aria-expanded={open}
            aria-label={t('routes.editStep', { title: media.title })}
            onClick={() => onChange({ open: !open })}
          >
            <RoutePoster path={media.posterPath} title={media.title} />
            <span>
              <strong>{media.title}</strong>
              <small>
                <span>{summary}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </small>
            </span>
          </button>
          <span className="route-edit-tools">
            <MoveButtons position={position} count={count} title={media.title} onMove={onMove} />
            <button
              type="button"
              className="icon-button small is-danger"
              onClick={onRemove}
              aria-label={t('routes.removeStep', { title: media.title })}
              title={t('common.remove')}
            >
              <X size={16} />
            </button>
          </span>
        </div>
        {open && (
          <>
            {tv && (
              <div className="route-edit-selects">
                <Select
                  label={t('routes.scope')}
                  value={draft.kind}
                  onValueChange={(kind) => onChange({ kind: kind as 'season' | 'episode' })}
                  options={[
                    { value: 'season', label: t('routes.wholeSeason') },
                    { value: 'episode', label: t('routes.singleEpisode') },
                  ]}
                />
                <Select
                  label={t('routes.season')}
                  value={String(draft.season)}
                  onValueChange={(value) => onChange({ season: Number(value), episode: 1 })}
                  disabled={title.isPending}
                  options={options.map((number) => ({
                    value: String(number),
                    label: seasonLabel(number),
                  }))}
                />
                {draft.kind === 'episode' && (
                  <EpisodeSelect draft={draft} onChange={(episode) => onChange({ episode })} />
                )}
              </div>
            )}
            <NoteFields
              title={media.title}
              notes={draft.notes}
              language={language}
              translated={translated}
              onChange={(notes) => onChange({ notes })}
            />
            <div className="route-edit-foot">
              <label className="check-row small">
                <input
                  type="checkbox"
                  checked={draft.optional}
                  onChange={(event) => onChange({ optional: event.target.checked })}
                />
                {t('routes.optionalStep')}
              </label>
              {draft.kind === 'season' && following !== undefined && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => onNextSeason(following)}
                >
                  <Plus size={14} aria-hidden="true" />{' '}
                  {t('routes.addSeason', { season: seasonLabel(following) })}
                </button>
              )}
            </div>
          </>
        )}
        {duplicate && <p className="field-error">{t('routes.duplicate')}</p>}
      </div>
    </li>
  );
}

function EditorForm({
  start,
  detail,
  replacesId,
  from,
  textLanguage,
}: {
  /** The content to start from. */
  start?: ViewingRouteDetail;
  /** Set when an own open proposal is edited. */
  detail?: ViewingRouteDetail;
  replacesId: string | null;
  /** List a new route starts with. */
  from: RouteListSource | null;
  /** Language whose texts are open at first, for adding a translation. */
  textLanguage: Locale | null;
}) {
  const { t, locale } = useI18n();
  const { session } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const { busy, run } = useRun();
  const confirm = useConfirm();
  const wording = start?.wording;
  const [language, setLanguage] = useState<Locale>(wording?.language ?? locale);
  const [drafts, setDrafts] = useState(() => draftsOf(wording?.texts ?? {}));
  const [tab, setTab] = useState<Locale>(
    textLanguage ?? (wording && !wording.texts[locale] ? wording.language : locale),
  );
  const [steps, setSteps] = useState<Draft[]>(() => (start ? fromRoute(start) : []));
  const [tried, setTried] = useState(false);
  const latest = useRef(steps);
  latest.current = steps;

  const texts = textsOf(drafts);
  const input = { language, texts, steps: steps.map(toInput) };
  const translated = Object.keys(texts) as Locale[];
  const [initial] = useState(() => JSON.stringify(input));
  const [saved, setSaved] = useState(false);
  const dirty = !saved && JSON.stringify(input) !== initial;
  useLeaveGuard(dirty);

  const ids = input.steps.map(viewingRouteStepId);
  const duplicate = (index: number) => ids.indexOf(ids[index]!) !== index;
  const wrong = useTextProblem()(input);
  const noteGap = viewingRouteNoteGap(input.steps);
  const problem =
    wrong?.message ??
    (steps.filter((step) => !step.optional).length < LIMITS.minSteps
      ? t('routes.errSteps')
      : new Set(ids).size !== ids.length
        ? t('routes.errDuplicate')
        : noteGap >= 0
          ? t('routes.errNote', { title: steps[noteGap]!.media.title })
          : null);
  const changeLanguage = (next: Locale) => {
    // What was typed belongs to the language it was written in, until other versions build on it.
    if (!start) {
      setDrafts((current) => moveOriginal(current, language, next));
      setSteps((list) =>
        list.map((step) => {
          const { [language]: note, [next]: taken, ...rest } = step.notes;
          return note && !taken?.trim() ? { ...step, notes: { ...rest, [next]: note } } : step;
        }),
      );
    }
    if (tab === language) setTab(next);
    setLanguage(next);
  };
  const back = detail ? routeHref(detail.route.id) : replacesId ? routeHref(replacesId) : '/routes';

  const add = (media: MediaCard) =>
    void run(async () => {
      const card = {
        id: media.id,
        title: media.title,
        type: media.type,
        posterPath: media.posterPath,
      };
      const base = { media: card, episode: 1, optional: false, notes: {}, open: true };
      if (media.type === 'MOVIE') {
        setSteps((list) => [...list, newDraft({ ...base, kind: 'movie', season: 1 })]);
        return;
      }
      const seasons = await seasonsOf(client, media.id);
      const used = usedSeasons(latest.current, media.id);
      const season = seasons.find((number) => !used.includes(number)) ?? seasons[0] ?? 1;
      setSteps((list) => [...list, newDraft({ ...base, kind: 'season', season })]);
    });
  const change = (key: number, value: Partial<Draft>) =>
    setSteps((list) => list.map((step) => (step.key === key ? { ...step, ...value } : step)));
  const move = (from: number, to: number) =>
    setSteps((list) => {
      const next = [...list];
      const [step] = next.splice(from, 1);
      next.splice(to, 0, step!);
      return next;
    });
  /** Steps of a list that the draft does not have yet. */
  const fresh = (planned: PlannedStep[]) => {
    const known = new Set(latest.current.map((step) => viewingRouteStepId(toInput(step))));
    return planned.filter(
      (step) => !known.has(viewingRouteStepId(toInput({ ...step, ...blank, key: 0 }))),
    );
  };
  const takeList = (planned: PlannedStep[], name: string) => {
    setSteps((list) =>
      [...list, ...planned.map((step) => newDraft({ ...step, ...blank }))].slice(
        0,
        LIMITS.maxSteps,
      ),
    );
    setDrafts((current) => {
      const draft = current[language] ?? { title: '', description: '', sourceUrl: '' };
      return draft.title.trim()
        ? current
        : { ...current, [language]: { ...draft, title: name.slice(0, LIMITS.title) } };
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (wrong) setTab(wrong.language);
    else if (noteGap >= 0) change(steps[noteGap]!.key, { open: true });
    if (problem) return;
    void run(
      async () => {
        const { id } = await api<{ id: string }>(
          '/viewing-routes' + (detail ? '/' + detail.route.id : ''),
          {
            method: detail ? 'PUT' : 'POST',
            body: JSON.stringify(
              detail ? { ...input, revision: detail.revision } : { ...input, replacesId },
            ),
          },
          session.csrfToken,
        );
        setSaved(true);
        await client.invalidateQueries({ queryKey: ['viewing-route'] });
        router.push(routeHref(id));
      },
      detail ? t('routes.updated') : t('routes.submitted'),
    );
  };

  return (
    <form className="container page narrow route-editor" onSubmit={submit}>
      <FormBack href={back} label={t('common.back')} />
      <h1>
        {detail
          ? t('routes.editTitle')
          : replacesId
            ? t('routes.changeTitle')
            : t('routes.propose')}
      </h1>
      <p className="lead">{t('routes.editorLead')}</p>
      {detail?.decisionReason && (
        <div className="route-state-panel">
          <div>
            <p>{t('routes.statusText.CHANGES_REQUESTED')}</p>
            <q>{detail.decisionReason}</q>
          </div>
        </div>
      )}
      <WordingFields
        language={language}
        onLanguageChange={changeLanguage}
        drafts={drafts}
        onChange={setDrafts}
        tab={tab}
        onTabChange={setTab}
        labels={{
          language: t('routes.languageHint'),
          title: t('routes.fieldTitle'),
          titlePlaceholder: t('routes.titlePlaceholder'),
          descriptionPlaceholder: t('routes.descriptionPlaceholder'),
          source: t('routes.sourceHint'),
        }}
      />

      <section
        className="route-edit-steps"
        aria-labelledby="route-steps-title"
        onKeyDown={(event) => {
          // Enter in the search or a note must not send the proposal.
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement)
            event.preventDefault();
        }}
      >
        <div className="plist-edit-head">
          <h2 id="route-steps-title">
            {t('routes.steps')}{' '}
            <span className="muted">
              {steps.length}/{LIMITS.maxSteps}
            </span>
          </h2>
          <div className="button-row">
            {steps.length > 1 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={async () => {
                  if (
                    await confirm({
                      message: t('routes.clearConfirm'),
                      action: t('routes.clear'),
                    })
                  )
                    setSteps([]);
                }}
              >
                {t('routes.clear')}
              </Button>
            )}
            <ListImport
              free={LIMITS.maxSteps - steps.length}
              initial={from}
              fresh={fresh}
              onTake={takeList}
            />
          </div>
        </div>
        {steps.length > 0 && (
          <ol>
            {steps.map((step, index) => (
              <StepRow
                key={step.key}
                draft={step}
                position={index}
                count={steps.length}
                duplicate={duplicate(index)}
                used={usedSeasons(steps, step.media.id)}
                language={language}
                translated={translated}
                onChange={(value) => change(step.key, value)}
                onMove={(to) => move(index, to)}
                onRemove={() => setSteps((list) => list.filter(({ key }) => key !== step.key))}
                onNextSeason={(season) =>
                  setSteps((list) =>
                    list.length >= LIMITS.maxSteps
                      ? list
                      : [
                          ...list.slice(0, index + 1),
                          newDraft({ ...step, season, episode: 1, notes: {}, open: true }),
                          ...list.slice(index + 1),
                        ],
                  )
                }
              />
            ))}
          </ol>
        )}
        {steps.length < LIMITS.maxSteps ? (
          <div className="route-edit-add">
            <p className="field-hint">{t('routes.addHint')}</p>
            <TitleSearch
              onPick={add}
              taken={steps.map((step) => step.media.id)}
              takenLabel={t('routes.taken')}
              autoFocus={false}
            />
          </div>
        ) : (
          <p className="field-hint">{t('routes.full', { count: LIMITS.maxSteps })}</p>
        )}
      </section>

      <div className="route-edit-submit">
        {tried && problem && (
          <p className="form-error" role="alert">
            {problem}
          </p>
        )}
        <p className="field-hint">
          {t('routes.rule', VIEWING_ROUTE_RULE)} {detail && t('routes.revisionHint')}{' '}
          <Link href="/guidelines" className="text-link">
            {t('footer.guidelines')}
          </Link>
        </p>
        <div className="button-row end">
          <FormCancel href={back} dirty={dirty} />
          <Button type="submit" disabled={busy}>
            {detail ? t('routes.resubmit') : t('routes.submit')}
          </Button>
        </div>
      </div>
    </form>
  );
}
/** What a list does not say about its steps. */
const blank = { episode: 1, optional: false, notes: {}, open: false };
const usedSeasons = (steps: Draft[], mediaId: string) =>
  steps.flatMap((step) =>
    step.kind === 'season' && step.media.id === mediaId ? [step.season] : [],
  );

/**
 * New proposal, optionally filled from a list (`from`), a new version of a published route
 * (`replaces`) or an own open proposal (`id`).
 */
export function RouteEditor({
  id,
  replaces,
  from = null,
  textLanguage = null,
}: {
  id?: string;
  replaces?: string | null;
  from?: RouteListSource | null;
  textLanguage?: Locale | null;
}) {
  const { t, locale } = useI18n();
  const { session, loading } = useSession();
  const source = id ?? replaces ?? null;
  const query = useQuery({
    queryKey: ['viewing-route', 'detail', source, session.user?.id, locale],
    enabled: !loading && !!session.user && !!source,
    // No background refresh while someone is typing.
    staleTime: Infinity,
    refetchOnMount: 'always',
    queryFn: () => api<ViewingRouteDetail>('/viewing-routes/' + encodeURIComponent(source!)),
  });
  if (!loading && !session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('routes.propose')}
          text={t('routes.loginText')}
          returnTo={id ? routeHref(id) + '/edit' : from ? routeFromListHref(from) : '/routes/new'}
        />
      </div>
    );
  if (loading || (source && query.isFetching && !query.data) || (source && query.isPending))
    return (
      <div className="container page narrow">
        <div className="skeleton skeleton-block" />
      </div>
    );
  if (source && query.error)
    return (
      <div className="container page narrow">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  const detail = query.data;
  if (detail && !(id ? detail.canEdit : detail.canPropose))
    return (
      <div className="container page narrow">
        <p>{t('routes.closed')}</p>
        <Link href={routeHref(detail.route.id)} className="text-link">
          {detail.route.title}
        </Link>
      </div>
    );
  return (
    <EditorForm
      // A cached copy may be older than the saved proposal: start over with the fresh one.
      key={id ? detail?.revision : 'new'}
      start={detail}
      detail={id ? detail : undefined}
      replacesId={id ? null : (replaces ?? null)}
      from={source ? null : from}
      textLanguage={textLanguage}
    />
  );
}
