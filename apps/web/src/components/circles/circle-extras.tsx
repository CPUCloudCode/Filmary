'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Bookmark, Copy, Link2, ListPlus, Plus, Trash2, Tv, UserCheck } from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  CIRCLE_LINK_DAYS_MAX,
  CIRCLE_SERIES_MAX,
  episodeCode,
  type CircleSeriesItem,
  type CircleSuggestionPage,
  type WatchCircleDetail,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { mediaHref } from '../../lib/links';
import { todayIso } from '../../lib/format';
import { useSession } from '../shell/providers';
import { PosterImage } from '../shared/media/media';
import { useConfirm } from '../shared/feedback/confirm';
import { useToast } from '../shared/feedback/toast';
import { ProviderLogo } from '../planning/streaming';
import { useCircleActions } from './circle-actions';
import { TitleSearch, useRun } from './circle-search';

type Actions = ReturnType<typeof useCircleActions>;
const code = (season: number, episode: number) => episodeCode({ season, episode });

/* ---------- series together ---------- */

function PositionDialog({
  circle,
  item,
  actions,
  onClose,
}: {
  circle: WatchCircleDetail;
  item: CircleSeriesItem;
  actions: Actions;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { busy, run } = useRun();
  const [season, setSeason] = useState(String(item.position?.season ?? 1));
  const [episode, setEpisode] = useState(String(item.position?.episode ?? 1));
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('circle.series.positionTitle', { title: item.media.title })}
      description={t('circle.series.positionHint')}
      closeLabel={t('common.close')}
    >
      <form
        className="party-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(
            () => actions.seriesPosition(circle.id, item.id, Number(season), Number(episode)),
            t('circle.series.moved'),
          ).then((ok) => ok && onClose());
        }}
      >
        <div className="circle-position-fields">
          <label className="field">
            <span className="field-label">{t('circle.series.season')}</span>
            <input
              type="number"
              min={1}
              max={500}
              value={season}
              onChange={(event) => setSeason(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">{t('circle.series.episode')}</span>
            <input
              type="number"
              min={1}
              max={5000}
              value={episode}
              onChange={(event) => setEpisode(event.target.value)}
              required
            />
          </label>
        </div>
        <div className="button-row end">
          {item.position && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(
                  () => actions.seriesPosition(circle.id, item.id, 0, 0),
                  t('circle.series.reset'),
                ).then((ok) => ok && onClose())
              }
            >
              {t('circle.series.resetAction')}
            </Button>
          )}
          <Button type="submit" disabled={busy}>
            {t('circle.series.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function SeriesCard({
  circle,
  item,
  actions,
}: {
  circle: WatchCircleDetail;
  item: CircleSeriesItem;
  actions: Actions;
}) {
  const { t, f } = useI18n();
  const { busy, run } = useRun();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const percent = item.aired ? Math.round((item.watched / item.aired) * 100) : 0;
  const nextAired = !!item.next && !!item.next.airDate && item.next.airDate <= todayIso();
  return (
    <li className="circle-series-card">
      <Link href={mediaHref(item.media)} className="circle-candidate-poster">
        <PosterImage
          path={item.media.posterPath}
          title={item.media.title}
          type={item.media.type}
          size="w154"
        />
      </Link>
      <div className="circle-series-body">
        <div className="circle-candidate-head">
          <h3>
            <Link href={mediaHref(item.media)}>{item.media.title}</Link>
          </h3>
          {item.canEdit && (
            <Button
              size="icon"
              variant="danger"
              aria-label={t('circle.series.remove', { title: item.media.title })}
              disabled={busy}
              onClick={async () => {
                if (
                  await confirm({
                    message: t('circle.series.removeConfirm', { title: item.media.title }),
                    action: t('circle.series.removeAction'),
                  })
                )
                  await run(() => actions.removeSeries(circle.id, item.id));
              }}
            >
              <Trash2 size={15} />
            </Button>
          )}
        </div>
        <p className="circle-series-position">
          {item.position
            ? t('circle.series.at', {
                code: code(item.position.season, item.position.episode),
                title: item.position.title,
              })
            : t('circle.series.notStarted')}
        </p>
        <div
          className="circle-series-bar"
          role="img"
          aria-label={t('circle.series.progress', { watched: item.watched, aired: item.aired })}
        >
          <span style={{ width: percent + '%' }} />
        </div>
        <p className="muted small">
          {t('circle.series.progress', { watched: item.watched, aired: item.aired })}
          {' · '}
          {t('circle.series.mine', { count: item.mine })}
          {item.updatedBy &&
            ' · ' +
              t('circle.series.updatedBy', {
                name: item.updatedBy.displayName,
                date: f.date(item.updatedAt.slice(0, 10)) ?? '',
              })}
        </p>
        <div className="button-row">
          {item.next && nextAired && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    actions.seriesPosition(
                      circle.id,
                      item.id,
                      item.next!.season,
                      item.next!.episode,
                    ),
                  t('circle.series.moved'),
                )
              }
            >
              {t('circle.series.watchedNext', { code: code(item.next.season, item.next.episode) })}
            </Button>
          )}
          {item.next && !nextAired && (
            <span className="muted small">
              {item.next.airDate
                ? t('circle.series.nextOn', {
                    code: code(item.next.season, item.next.episode),
                    date: f.date(item.next.airDate) ?? '',
                  })
                : t('circle.series.nextUnknown')}
            </span>
          )}
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            {t('circle.series.choose')}
          </Button>
          {item.position && item.mine < item.watched && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(
                  () => actions.adoptSeries(circle.id, item.id, item.media.id),
                  t('circle.series.adopted'),
                )
              }
            >
              <UserCheck size={14} /> {t('circle.series.adopt')}
            </Button>
          )}
        </div>
      </div>
      {editing && (
        <PositionDialog
          circle={circle}
          item={item}
          actions={actions}
          onClose={() => setEditing(false)}
        />
      )}
    </li>
  );
}

/** Series the circle watches together: one shared position, own progress only on request. */
export function CircleSeriesSection({
  circle,
  actions,
}: {
  circle: WatchCircleDetail;
  actions: Actions;
}) {
  const { t } = useI18n();
  const { busy, run } = useRun();
  const [adding, setAdding] = useState(false);
  const full = circle.series.length >= CIRCLE_SERIES_MAX;
  return (
    <section className="circle-section" aria-labelledby="circle-series-title">
      <div className="circle-section-head">
        <h2 id="circle-series-title">
          <Tv size={17} aria-hidden="true" /> {t('circle.series.title')}
        </h2>
        <Button size="sm" variant="secondary" disabled={full} onClick={() => setAdding(true)}>
          <Plus size={14} /> {t('circle.series.add')}
        </Button>
      </div>
      {circle.series.length ? (
        <ul className="circle-series">
          {circle.series.map((item) => (
            <SeriesCard key={item.id} circle={circle} item={item} actions={actions} />
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('circle.series.empty')}</p>
      )}
      <Dialog
        open={adding}
        onOpenChange={setAdding}
        title={t('circle.series.add')}
        description={t('circle.series.addHint')}
        closeLabel={t('common.close')}
      >
        <TitleSearch
          type="TV"
          taken={circle.series.map((item) => item.media.id)}
          takenLabel={t('circle.series.already')}
          onPick={(media) =>
            void run(
              () => actions.addSeries(circle.id, media.id),
              t('circle.series.added', { title: media.title }),
            ).then((ok) => ok && setAdding(false))
          }
        />
        {busy && <p className="muted small">{t('circle.series.loading')}</p>}
      </Dialog>
    </section>
  );
}

/* ---------- suggestions from shared watchlists ---------- */

export function CircleSuggestionsSection({
  circle,
  actions,
}: {
  circle: WatchCircleDetail;
  actions: Actions;
}) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const { busy, run } = useRun();
  const query = useQuery({
    queryKey: ['circle', circle.id, session.user?.id ?? null, 'suggestions', circle.sharing],
    queryFn: () => api<CircleSuggestionPage>('/circles/' + circle.id + '/suggestions'),
  });
  const data = query.data;
  return (
    <section className="circle-section" aria-labelledby="circle-suggestions-title">
      <div className="circle-section-head">
        <h2 id="circle-suggestions-title">
          <Bookmark size={17} aria-hidden="true" /> {t('circle.suggest.title')}
        </h2>
        {data && data.sharing > 0 && (
          <span className="muted small">{tp('circle.suggest.sharing', data.sharing)}</span>
        )}
      </div>
      <CircleSharing circle={circle} actions={actions} />
      {data && data.sharing === 0 && <p className="muted small">{t('circle.suggest.nobody')}</p>}
      {data && data.sharing > 0 && !data.items.length && (
        <p className="muted small">{t('circle.suggest.empty')}</p>
      )}
      {!!data?.items.length && (
        <ul className="circle-suggestions">
          {data.items.map((item) => (
            <li key={item.media.id}>
              <Link href={mediaHref(item.media)} className="circle-suggestion-poster">
                <PosterImage
                  path={item.media.posterPath}
                  title={item.media.title}
                  type={item.media.type}
                  size="w154"
                />
              </Link>
              <div>
                <strong>{item.media.title}</strong>
                <span className="muted small">{tp('circle.suggest.lists', item.lists)}</span>
                {item.providers.length > 0 && (
                  <span className="circle-providers">
                    {item.providers.map((provider) => (
                      <span key={provider.id} title={provider.name}>
                        <ProviderLogo provider={provider} size={18} />
                      </span>
                    ))}
                  </span>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      async () => {
                        await actions.propose(circle.id, item.media.id, '');
                        await query.refetch();
                      },
                      t('circle.proposed', { title: item.media.title }),
                    )
                  }
                >
                  <ListPlus size={14} /> {t('circle.suggest.propose')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Own opt-ins for this circle: planned titles for suggestions, services for the circle. */
function CircleSharing({ circle, actions }: { circle: WatchCircleDetail; actions: Actions }) {
  const { t } = useI18n();
  const { busy, run } = useRun();
  const toggle = (key: 'shareWatchlist' | 'shareServices', value: boolean) =>
    void run(() => actions.sharing(circle.id, { [key]: value }));
  return (
    <div className="circle-sharing">
      <label className="switch-row setting-switch">
        <span>
          {t('circle.share.watchlist')}
          <small className="switch-hint">{t('circle.share.watchlistHint')}</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={circle.sharing.watchlist}
          disabled={busy}
          onChange={(event) => toggle('shareWatchlist', event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true" />
      </label>
      <label className="switch-row setting-switch">
        <span>
          {t('circle.share.services')}
          <small className="switch-hint">{t('circle.share.servicesHint')}</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={circle.sharing.services}
          disabled={busy}
          onChange={(event) => toggle('shareServices', event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true" />
      </label>
    </div>
  );
}

/* ---------- vote link (in the settings dialog) ---------- */

export function CircleLinkPanel({
  circle,
  actions,
}: {
  circle: WatchCircleDetail;
  actions: Actions;
}) {
  const { t, tp, f } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const [days, setDays] = useState('7');
  const link = circle.link;
  const url =
    link && typeof window !== 'undefined' ? window.location.origin + '/vote/' + link.token : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast(t('circle.link.copied'));
    } catch {
      window.prompt(t('circle.link.copy'), url);
    }
  };
  return (
    <section className="circle-link-panel" aria-labelledby="circle-link-title">
      <h3 id="circle-link-title">
        <Link2 size={15} aria-hidden="true" /> {t('circle.link.title')}
      </h3>
      <p className="field-hint">{t('circle.link.hint')}</p>
      {link && (
        <>
          <div className="party-link-row">
            <input
              type="text"
              readOnly
              value={url}
              aria-label={t('circle.link.copy')}
              onFocus={(event) => event.target.select()}
            />
            <Button size="sm" variant="secondary" onClick={() => void copy()}>
              <Copy size={14} /> {t('circle.link.copy')}
            </Button>
          </div>
          <p className="muted small">
            {t('circle.link.until', { date: f.dateTime(link.expiresAt) ?? '' })} ·{' '}
            {tp('circle.link.guests', link.guests)}
          </p>
        </>
      )}
      <div className="button-row">
        <Select
          label={t('circle.link.days')}
          value={days}
          onValueChange={setDays}
          options={[1, 3, 7, 14, CIRCLE_LINK_DAYS_MAX].map((value) => ({
            value: String(value),
            label: tp('circle.link.dayCount', value),
          }))}
        />
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            void run(
              () => actions.setLink(circle.id, Number(days)),
              t(link ? 'circle.link.extended' : 'circle.link.created'),
            )
          }
        >
          {t(link ? 'circle.link.extend' : 'circle.link.create')}
        </Button>
        {link && (
          <Button
            size="sm"
            variant="danger"
            disabled={busy}
            onClick={async () => {
              if (
                await confirm({
                  message: t('circle.link.removeConfirm'),
                  action: t('circle.link.remove'),
                })
              )
                await run(() => actions.removeLink(circle.id), t('circle.link.removed'));
            }}
          >
            {t('circle.link.remove')}
          </Button>
        )}
      </div>
      {circle.canManage && (
        <div className="circle-services-from-members">
          <p className="field-hint">{t('circle.share.takeOverHint')}</p>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void run(() => actions.servicesFromMembers(circle.id), t('circle.share.takenOver'))
            }
          >
            {t('circle.share.takeOver')}
          </Button>
        </div>
      )}
    </section>
  );
}
