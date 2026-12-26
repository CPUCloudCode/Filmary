'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Button, Select } from '@taleshelf/ui';
import type { ViewingRouteMedia, ViewingRouteNotes } from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { TitleSearch } from '../circles/circle-search';
import { titleQuery } from './list-import';
import { NoteField, type NoteLanguages } from './note-fields';
import { routeHref, RoutePoster } from './route-view';
import { useTitleRoutes } from './title-routes';

export interface GoalDraft {
  media: ViewingRouteMedia;
  /** Null for films and whole series. */
  season: number | null;
  /** Per language, as typed. */
  notes: ViewingRouteNotes;
}
const WHOLE = 'all';

/** Where the route leads: one film, series or season, chosen before anything else. */
export function GoalField({
  goal,
  onChange,
  languages,
  except,
}: {
  goal: GoalDraft | null;
  onChange: (goal: GoalDraft | null) => void;
  languages: NoteLanguages;
  /** Routes that are being edited or replaced: they are not other routes to this goal. */
  except: (string | null | undefined)[];
}) {
  const { t, typeLabel } = useI18n();
  const id = goal?.media.id ?? '';
  const tv = goal?.media.type === 'TV';
  const title = useQuery({ ...titleQuery(id), enabled: tv });
  const others = (useTitleRoutes(id).data?.leading ?? []).filter(
    (route) => route.goal.season === goal?.season && !except.includes(route.id),
  );
  const seasons = [
    ...new Set([
      ...(goal?.season === null || goal?.season === undefined ? [] : [goal.season]),
      ...(title.data?.seasons.map(({ number }) => number) ?? []),
    ]),
  ].sort((a, b) => (a || Infinity) - (b || Infinity));
  return (
    <section className="route-goal" aria-labelledby="route-goal-title">
      <h2 id="route-goal-title">{t('routes.goalTitle')}</h2>
      {goal ? (
        <>
          <div className="route-edit-body">
            <div className="route-edit-head">
              <RoutePoster path={goal.media.posterPath} title={goal.media.title} />
              <span className="route-goal-name">
                <strong>{goal.media.title}</strong>
                <small>{typeLabel(goal.media.type)}</small>
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
                {t('routes.goalChange')}
              </Button>
            </div>
            {tv && (
              <div className="route-edit-selects">
                <Select
                  label={t('routes.goalScope')}
                  value={goal.season === null ? WHOLE : String(goal.season)}
                  onValueChange={(value) =>
                    onChange({ ...goal, season: value === WHOLE ? null : Number(value) })
                  }
                  disabled={title.isPending}
                  options={[
                    { value: WHOLE, label: t('routes.goalSeries') },
                    ...seasons.map((number) => ({
                      value: String(number),
                      label: number ? t('season.label', { number }) : t('routes.specials'),
                    })),
                  ]}
                />
              </div>
            )}
            <NoteField
              title={goal.media.title}
              notes={goal.notes}
              languages={languages}
              placeholder={t('routes.goalNote')}
              onChange={(notes) => onChange({ ...goal, notes })}
            />
          </div>
          {others.length > 0 && (
            <p className="field-hint">
              {t('routes.goalOthers')}{' '}
              {others.map((route, index) => (
                <span key={route.id}>
                  {index > 0 && ', '}
                  <Link href={routeHref(route.id)} className="text-link" target="_blank">
                    {route.title}
                  </Link>
                </span>
              ))}
            </p>
          )}
        </>
      ) : (
        <div className="route-edit-add">
          <TitleSearch
            label={t('routes.goalSearch')}
            onPick={(media) =>
              onChange({
                media: {
                  id: media.id,
                  title: media.title,
                  type: media.type,
                  posterPath: media.posterPath,
                },
                season: null,
                notes: {},
              })
            }
            taken={[]}
            autoFocus={false}
          />
          <p className="field-hint">
            {t('routes.goalHint')}{' '}
            <Link href="/lists/new" className="text-link">
              {t('routes.goalToLists')}
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}
