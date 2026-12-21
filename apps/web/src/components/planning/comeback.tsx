'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, NotebookPen, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type {
  ComebackEpisodes,
  ComebackItem,
  ComebackState,
  MediaDetail,
  SeriesBookmark,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { episodeCode } from '../../lib/format';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { PosterImage } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { mediaHref } from '../../lib/links';

/** Days without a dated viewing after which the full re-entry card is shown. */
const PAUSE_DAYS = 14;
const FIELDS = [
  { key: 'recap', label: 'comeback.recap', hint: 'comeback.recapHint' },
  { key: 'curious', label: 'comeback.curious', hint: 'comeback.curiousHint' },
  { key: 'reason', label: 'comeback.reason', hint: 'comeback.reasonHint' },
] as const satisfies readonly { key: keyof SeriesBookmark; label: MessageKey; hint: MessageKey }[];
type Draft = Record<(typeof FIELDS)[number]['key'], string>;

const later = (
  a: { season: number; number: number },
  b: { season: number; number: number } | null,
) => !b || a.season > b.season || (a.season === b.season && a.number > b.number);

/**
 * TMDB's descriptions of the last watched episodes, loaded on demand. Only episodes with own
 * progress come back, so the refresher never reaches past the viewer's position.
 */
function EpisodeRefresher({ mediaId, watched }: { mediaId: string; watched: number }) {
  const { session } = useSession();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ['comeback-episodes', mediaId, session.user?.id, watched],
    enabled: open && !!session.user,
    staleTime: 300_000,
    queryFn: () => api<ComebackEpisodes>('/me/watch-tools/comeback/' + mediaId + '/episodes'),
  });
  const items = query.data?.items ?? [];
  return (
    <div className={'comeback-refresher' + (open ? ' is-open' : '')}>
      <button
        type="button"
        className="comeback-refresher-toggle"
        aria-expanded={open}
        aria-controls={'comeback-episodes-' + mediaId}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown size={15} aria-hidden="true" />
        {t('comeback.refresh')}
      </button>
      {open && (
        <div id={'comeback-episodes-' + mediaId}>
          {query.isError ? (
            <p className="muted small">{t('comeback.refreshError')}</p>
          ) : !query.data ? (
            <div className="skeleton skeleton-line" />
          ) : !items.length ? (
            <p className="muted small">{t('comeback.refreshEmpty')}</p>
          ) : (
            <ol className="comeback-episodes">
              {items.map((item) => (
                <li key={item.id}>
                  <h3>
                    <span className="comeback-episode-code">
                      {episodeCode(item.season, item.number)}
                    </span>{' '}
                    {item.title}
                  </h3>
                  {item.overview ? (
                    <p>{item.overview}</p>
                  ) : (
                    <p className="muted">{t('comeback.noOverview')}</p>
                  )}
                </li>
              ))}
            </ol>
          )}
          <p className="caption">{t('comeback.refreshSource')}</p>
        </div>
      )}
    </div>
  );
}

/**
 * "Where was I?" on a series page: last own viewing, the next episode and up to three private
 * notes. A slim prompt while the series runs normally, the full card after a pause.
 */
export function ComebackCard({
  media,
  watched,
  onEpisodes,
}: {
  media: MediaDetail;
  /** Own watched count; part of the query key so progress changes refresh the card. */
  watched: number | undefined;
  onEpisodes: () => void;
}) {
  const { session } = useSession();
  const { t, tp, f, error } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>({ recap: '', curious: '', reason: '' });
  const query = useQuery({
    queryKey: ['comeback', media.id, session.user?.id, watched ?? 0],
    enabled: !!session.user,
    queryFn: () => api<ComebackState>('/me/watch-tools/comeback/' + media.id),
  });
  const state = query.data;
  if (!session.user || !state) return null;
  const { bookmark } = state;
  const running = state.status === 'WATCHING' || state.status === 'REWATCHING';
  const paused = state.status === 'ON_HOLD' || (running && (state.pausedDays ?? 0) >= PAUSE_DAYS);
  // Nothing to get back into: no notes and either no progress or a finished/dropped series.
  if (!bookmark && (!state.furthest || !(running || state.status === 'ON_HOLD'))) return null;

  function edit() {
    setDraft({
      recap: bookmark?.recap ?? '',
      curious: bookmark?.curious ?? '',
      reason: bookmark?.reason ?? '',
    });
    setEditing(true);
  }
  async function send(method: 'PUT' | 'DELETE') {
    setBusy(true);
    try {
      await api(
        '/me/watch-tools/comeback/' + media.id,
        { method, ...(method === 'PUT' ? { body: JSON.stringify(draft) } : {}) },
        session.csrfToken,
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: ['comeback', media.id] }),
        client.invalidateQueries({ queryKey: ['comeback-list'] }),
      ]);
      toast(t(method === 'PUT' ? 'comeback.saved' : 'comeback.deleted'));
      setEditing(false);
      setDeleting(false);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }

  const dialog = (
    <>
      <Dialog
        open={editing}
        onOpenChange={setEditing}
        title={bookmark ? t('comeback.edit') : t('comeback.add')}
        description={t('comeback.dialogHint')}
      >
        <form
          className="dialog-form"
          onSubmit={(event) => {
            event.preventDefault();
            void send('PUT');
          }}
        >
          {FIELDS.map((field) => (
            <div className="field" key={field.key}>
              <label htmlFor={'comeback-' + field.key}>{t(field.label)}</label>
              <textarea
                id={'comeback-' + field.key}
                maxLength={1000}
                rows={3}
                placeholder={t(field.hint)}
                value={draft[field.key]}
                onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
              />
              <span className="caption">{draft[field.key].length}/1000</span>
            </div>
          ))}
          <div className="button-row end">
            <Button variant="ghost" onClick={() => setEditing(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={
                busy || !(draft.recap.trim() || draft.curious.trim() || draft.reason.trim())
              }
            >
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('comeback.deleteConfirm')}
        size="sm"
      >
        <div className="button-row end">
          <Button variant="ghost" onClick={() => setDeleting(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void send('DELETE')}>
            {t('common.remove')}
          </Button>
        </div>
      </Dialog>
    </>
  );

  if (!bookmark && !paused)
    return (
      <div className="comeback-prompt">
        <NotebookPen size={16} aria-hidden="true" />
        <p>
          <strong>{t('comeback.title')}</strong> {t('comeback.prompt')}
        </p>
        <Button size="sm" variant="secondary" onClick={edit}>
          {t('comeback.add')}
        </Button>
        {dialog}
      </div>
    );

  const filled = bookmark ? FIELDS.filter((field) => bookmark[field.key]) : [];
  const outdated =
    bookmark && state.furthest && later(state.furthest, bookmark.at) ? state.furthest : null;
  return (
    <section className="panel comeback-card" aria-labelledby="comeback-title">
      <div className="watch-tool-heading">
        <div>
          <h2 id="comeback-title">
            <RotateCcw size={18} />
            {t('comeback.title')}
          </h2>
          <p className="muted small">{t('comeback.intro')}</p>
        </div>
        <div className="button-row">
          {bookmark && (
            <button
              type="button"
              className="icon-button small is-danger"
              aria-label={t('comeback.delete')}
              title={t('comeback.delete')}
              onClick={() => setDeleting(true)}
            >
              <Trash2 size={14} />
            </button>
          )}
          <Button size="sm" variant="secondary" onClick={edit}>
            {bookmark ? <Pencil size={14} /> : <NotebookPen size={14} />}
            {bookmark ? t('comeback.edit') : t('comeback.add')}
          </Button>
        </div>
      </div>
      <dl className="comeback-facts">
        <div>
          <dt>{t('comeback.last')}</dt>
          <dd>
            {state.last ? (
              <>
                <strong>{episodeCode(state.last.season, state.last.number)}</strong>
                <span>{f.relative(state.last.watchedAt)}</span>
              </>
            ) : state.furthest ? (
              <strong>{episodeCode(state.furthest.season, state.furthest.number)}</strong>
            ) : (
              '–'
            )}
          </dd>
        </div>
        <div>
          <dt>{t('comeback.next')}</dt>
          <dd>
            {state.next ? (
              <button type="button" className="comeback-next" onClick={onEpisodes}>
                <strong>{episodeCode(state.next.season, state.next.number)}</strong>
                <span>
                  {t('comeback.toEpisodes')} <ArrowRight size={13} />
                </span>
              </button>
            ) : (
              <span className="muted">{t('comeback.noNext')}</span>
            )}
          </dd>
        </div>
        {state.pausedDays !== null && state.pausedDays >= PAUSE_DAYS && (
          <div className="comeback-paused">
            <dd>{tp('comeback.paused', state.pausedDays)}</dd>
          </div>
        )}
      </dl>
      {state.furthest && <EpisodeRefresher mediaId={media.id} watched={watched ?? 0} />}
      {bookmark ? (
        <>
          <div className="comeback-notes">
            {filled.map((field) => (
              <div key={field.key} className={'comeback-note is-' + field.key}>
                <h3>{t(field.label)}</h3>
                <p>{bookmark[field.key]}</p>
              </div>
            ))}
          </div>
          <p className="caption">
            {bookmark.at
              ? t('comeback.at', {
                  code: episodeCode(bookmark.at.season, bookmark.at.number),
                  date: f.date(bookmark.updatedAt) ?? '',
                })
              : t('comeback.atNone', { date: f.date(bookmark.updatedAt) ?? '' })}
          </p>
          {outdated && (
            <p className="notice">
              {t('comeback.outdated', { code: episodeCode(outdated.season, outdated.number) })}
            </p>
          )}
        </>
      ) : (
        <p className="comeback-empty">
          {t(state.status === 'ON_HOLD' ? 'comeback.promptPaused' : 'comeback.prompt')}
        </p>
      )}
      {dialog}
    </section>
  );
}

/** Home: paused series and ones without a viewing for two weeks; hidden when there are none. */
export function ComebackPanel() {
  const { t, f } = useI18n();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['comeback-list', session.user?.id],
    enabled: !!session.user,
    staleTime: 300000,
    queryFn: () => api<{ items: ComebackItem[] }>('/me/watch-tools/comeback'),
  });
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="panel comeback-panel" aria-labelledby="comeback-home-title">
      <div className="panel-head">
        <h2 id="comeback-home-title">{t('comeback.homeTitle')}</h2>
      </div>
      <p className="caption">{t('comeback.homeHint')}</p>
      <ul className="comeback-list">
        {items.map((item) => (
          <li key={item.media.id}>
            <Link href={mediaHref(item.media)}>
              <span className="comeback-poster">
                <PosterImage
                  path={item.media.posterPath}
                  title={item.media.title}
                  type="TV"
                  size="w92"
                />
              </span>
              <span className="comeback-text">
                <strong>{item.media.title}</strong>
                <span>
                  {item.next && (
                    <>
                      {t('comeback.next')}: {episodeCode(item.next.season, item.next.number)}
                    </>
                  )}
                  {item.last && (
                    <> · {t('comeback.lastShort', { when: f.relative(item.last.watchedAt) })}</>
                  )}
                </span>
              </span>
              {item.hasNotes && (
                <span className="comeback-flag" title={t('comeback.withNotes')}>
                  <NotebookPen size={13} aria-hidden="true" />
                  <span className="sr-only">{t('comeback.withNotes')}</span>
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
