'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Copy, ExternalLink, KeyRound } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type { CalendarFeedCreated, CalendarFeedState } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';

/**
 * Personal iCal subscription. The server stores only a hash of the secret, so the link is
 * shown once after creating it; a new link replaces (and invalidates) the previous one.
 */
export function CalendarFeedButton() {
  const { session } = useSession();
  const { t, f, error } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [movies, setMovies] = useState(true);
  const [created, setCreated] = useState<CalendarFeedCreated | null>(null);
  const query = useQuery({
    queryKey: ['calendar-feed', session.user?.id],
    enabled: !!session.user && open,
    queryFn: () => api<CalendarFeedState>('/calendar/feed'),
  });
  if (!session.user) return null;
  const state = query.data;

  async function create() {
    setBusy(true);
    try {
      const result = await api<CalendarFeedCreated>(
        '/calendar/feed',
        { method: 'POST', body: JSON.stringify({ includeMovies: movies }) },
        session.csrfToken,
      );
      setCreated(result);
      client.setQueryData(['calendar-feed', session.user?.id], result);
      toast(t('feed.created'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    setBusy(true);
    try {
      await api('/calendar/feed', { method: 'DELETE' }, session.csrfToken);
      setCreated(null);
      await client.invalidateQueries({ queryKey: ['calendar-feed'] });
      toast(t('feed.revoked'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast(t('feed.copied'));
    } catch {
      /* Clipboard denied: the field stays selectable. */
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <CalendarPlus size={15} /> {t('feed.button')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (!value) setCreated(null);
        }}
        title={t('feed.button')}
        description={t('feed.intro')}
      >
        <div className="dialog-form calendar-feed">
          {query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : !state ? (
            <div className="skeleton skeleton-block" />
          ) : created ? (
            <>
              <div className="field">
                <label htmlFor="calendar-feed-url">{t('feed.urlLabel')}</label>
                <div className="feed-url">
                  <input
                    id="calendar-feed-url"
                    readOnly
                    value={created.url}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button variant="secondary" onClick={() => void copy(created.url)}>
                    <Copy size={14} /> {t('feed.copy')}
                  </Button>
                </div>
              </div>
              <p className="notice">
                <KeyRound size={14} aria-hidden="true" /> {t('feed.once')}
              </p>
              <div className="button-row">
                <Button asChild>
                  <a href={created.url.replace(/^https?:/, 'webcal:')}>
                    <ExternalLink size={14} /> {t('feed.open')}
                  </a>
                </Button>
              </div>
            </>
          ) : state.active ? (
            <>
              <dl className="feed-status">
                <div>
                  <dt>{t('feed.active', { date: f.date(state.createdAt) ?? '' })}</dt>
                  <dd>
                    {state.lastUsedAt
                      ? t('feed.lastUsed', { when: f.relative(state.lastUsedAt) })
                      : t('feed.never')}
                    {' · '}
                    {state.includeMovies ? t('feed.withMovies') : t('feed.withoutMovies')}
                  </dd>
                </div>
              </dl>
              <p className="muted small">{t('feed.lost')}</p>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={movies}
                  onChange={(event) => setMovies(event.target.checked)}
                />
                {t('feed.movies')}
              </label>
              <div className="button-row">
                <Button variant="secondary" disabled={busy} onClick={() => void create()}>
                  {t('feed.rotate')}
                </Button>
                <Button variant="danger" disabled={busy} onClick={() => void revoke()}>
                  {t('feed.revoke')}
                </Button>
              </div>
              <p className="caption">{t('feed.rotateHint')}</p>
            </>
          ) : (
            <>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={movies}
                  onChange={(event) => setMovies(event.target.checked)}
                />
                {t('feed.movies')}
              </label>
              <div className="button-row">
                <Button disabled={busy} onClick={() => void create()}>
                  <CalendarPlus size={15} /> {t('feed.create')}
                </Button>
              </div>
            </>
          )}
          <p className="caption">{t('feed.secret')}</p>
          <p className="caption">{t('feed.details')}</p>
        </div>
      </Dialog>
    </>
  );
}
